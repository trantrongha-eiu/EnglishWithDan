// 2026-12-06 debug pass — Vocab menu (Sổ từ vựng, Học từ vựng mỗi ngày,
// Paraphrase, Vocab Topics) + their admin pages.
const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const { createVocabBook, createVocabUnit } = require('../factories/contentFactory');
const VocabBook = require('../../models/VocabBook');
const VocabUnit = require('../../models/VocabUnit');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const VocabDailySession = require('../../models/VocabDailySession');
const { MAX_WORDS_PER_BOOK } = require('../../services/vocabBookService');
const { vnDate } = require('../../services/vocabDailyService');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const words = (prefix, n) => Array.from({ length: n }, (_, i) => ({ word: `${prefix}${i}`, meaning: `m${i}` }));

describe('POST /api/vocabbook/:id/merge — a full destination never loses words', () => {
  test('a source whose words do not all fit is kept with the leftovers', async () => {
    const user = await createPremiumStudent();
    const dest = await createVocabBook({ userId: user._id, words: words('d', MAX_WORDS_PER_BOOK - 2) });
    const fits = await createVocabBook({ userId: user._id, words: words('a', 1) });
    const over = await createVocabBook({ userId: user._id, words: words('b', 3) });

    const res = await request(app).post(`/api/vocabbook/${dest._id}/merge`).set(H(user))
      .send({ sourceIds: [String(fits._id), String(over._id)] });
    expect(res.status).toBe(200);
    expect(res.body.addedCount).toBe(2);
    expect(res.body.skippedLimit).toBe(2);
    expect(res.body.keptBooks).toBe(1);
    expect(res.body.mergedCount).toBe(1);

    const d = await VocabBook.findById(dest._id).lean();
    expect(d.words).toHaveLength(MAX_WORDS_PER_BOOK);
    expect(await VocabBook.findById(fits._id)).toBeNull(); // emptied → deleted
    const kept = await VocabBook.findById(over._id).lean();
    expect(kept).not.toBeNull();
    // the 2 words that didn't fit stay; the one that moved left the source
    const inDest = new Set(d.words.map(w => w.word));
    expect(kept.words).toHaveLength(2);
    for (const w of kept.words) expect(inDest.has(w.word)).toBe(false);
    expect(inDest.has('b0') || kept.words.some(w => w.word === 'b0')).toBe(true);
  });

  test('a duplicate word counts as moved (destination keeps its own copy)', async () => {
    const user = await createPremiumStudent();
    const dest = await createVocabBook({ userId: user._id, words: [{ word: 'Apple', meaning: 'táo' }] });
    const src = await createVocabBook({ userId: user._id, words: [{ word: 'apple', meaning: 'x' }, { word: 'pear', meaning: 'lê' }] });
    const res = await request(app).post(`/api/vocabbook/${dest._id}/merge`).set(H(user)).send({ sourceIds: [String(src._id)] });
    expect(res.status).toBe(200);
    expect(res.body.addedCount).toBe(1);
    expect(await VocabBook.findById(src._id)).toBeNull();
  });

  test('bad sourceIds → 400, not a 500', async () => {
    const user = await createPremiumStudent();
    const dest = await createVocabBook({ userId: user._id, words: [] });
    const url = `/api/vocabbook/${dest._id}/merge`;
    expect((await request(app).post(url).set(H(user)).send({ sourceIds: 'abc' })).status).toBe(400);
    expect((await request(app).post(url).set(H(user)).send({ sourceIds: ['not-an-id'] })).status).toBe(400);
    expect((await request(app).post(url).set(H(user)).send({ sourceIds: [{ $ne: null }] })).status).toBe(400);
  });
});

describe('vocabbook — malformed ids are a 404, not "Lỗi server"', () => {
  test('book / word ids', async () => {
    const user = await createPremiumStudent();
    const book = await createVocabBook({ userId: user._id, words: [{ word: 'a', meaning: 'b' }] });
    expect((await request(app).get('/api/vocabbook/zzz').set(H(user))).status).toBe(404);
    expect((await request(app).delete('/api/vocabbook/zzz').set(H(user))).status).toBe(404);
    expect((await request(app).post('/api/vocabbook/zzz/words').set(H(user)).send({ word: 'x' })).status).toBe(404);
    expect((await request(app).patch(`/api/vocabbook/${book._id}/words/zzz`).set(H(user)).send({ note: 'n' })).status).toBe(404);
    expect((await request(app).get('/api/vocabbook/daily/word/zzz/yyy').set(H(user))).status).toBe(404);
    // routes without an id still work
    expect((await request(app).get('/api/vocabbook/stats').set(H(user))).status).toBe(200);
  });
});

describe('PUT /api/vocabbook/:id — rename is cleaned like create', () => {
  test('non-string name → no 500; long name capped; bad colour ignored', async () => {
    const user = await createPremiumStudent();
    const book = await createVocabBook({ userId: user._id, name: 'Sổ riêng', words: [] });
    const r1 = await request(app).put(`/api/vocabbook/${book._id}`).set(H(user)).send({ name: { $gt: '' } });
    expect(r1.status).toBe(200);
    expect((await VocabBook.findById(book._id).lean()).name).toBe('Sổ riêng');

    const r2 = await request(app).put(`/api/vocabbook/${book._id}`).set(H(user)).send({ name: 'x'.repeat(200), color: 'red;background:url(x)' });
    expect(r2.status).toBe(200);
    const after = await VocabBook.findById(book._id).lean();
    expect(after.name).toHaveLength(40);
    expect(after.color).toBe('#3d8bff');
  });
});

describe('admin Paraphrase unit words — addressed by index, checked by word', () => {
  test('edit / delete refuse when the row now holds another word', async () => {
    const admin = await createAdmin();
    const unit = await createVocabUnit({ words: [{ word: 'alpha', meaning: 'a' }, { word: 'beta', meaning: 'b' }] });
    const base = `/api/vocab/admin/units/${unit._id}/words`;

    // someone else deleted "alpha" → index 0 is now "beta"
    await VocabUnit.updateOne({ _id: unit._id }, { $pull: { words: { word: 'alpha' } } });

    const put = await request(app).put(`${base}/0`).set(H(admin)).send({ word: 'alpha2', expectWord: 'alpha' });
    expect(put.status).toBe(409);
    const del = await request(app).delete(`${base}/0?word=alpha`).set(H(admin));
    expect(del.status).toBe(409);
    expect((await VocabUnit.findById(unit._id).lean()).words.map(w => w.word)).toEqual(['beta']);

    // matching word (any case) goes through
    const ok = await request(app).put(`${base}/0`).set(H(admin)).send({ meaning: 'bb', expectWord: 'BETA' });
    expect(ok.status).toBe(200);
    expect((await VocabUnit.findById(unit._id).lean()).words[0].meaning).toBe('bb');
    // expectWord itself is never stored on the word
    expect((await VocabUnit.findById(unit._id).lean()).words[0].expectWord).toBeUndefined();
    const okDel = await request(app).delete(`${base}/0?word=beta`).set(H(admin));
    expect(okDel.status).toBe(200);
  });
});

describe('admin /vocab-daily/students', () => {
  test('shows the real name and only the last 7 days', async () => {
    const teacher = await createTeacher();
    const student = await createPremiumStudent({ extra: { firstName: 'Lan', lastName: 'Nguyễn', targetBand: 6 } });
    const cls = await ClassGroup.create({ name: 'Lớp debug', teacherId: teacher._id, vocabLevelKey: 'ielts6' });
    await ClassEnrollment.create({ classId: cls._id, studentId: student._id });
    const day = (n) => vnDate(Date.now() - n * 864e5);
    const base = { userId: student._id, levelKey: 'ielts6', counted: true, status: 'completed', sessionNumber: 1, bookId: cls._id };
    await VocabDailySession.create([
      { ...base, studyDate: day(1) },
      { ...base, studyDate: day(20) },
    ]).catch(async () => {
      // the model may require more fields — insert raw then
      await VocabDailySession.collection.insertMany([{ ...base, studyDate: day(1) }, { ...base, studyDate: day(20) }]);
    });

    const res = await request(app).get(`/api/admin/vocab-daily/students?classId=${cls._id}`).set(H(teacher));
    expect(res.status).toBe(200);
    const row = res.body.students.find(s => String(s._id) === String(student._id));
    expect(row.name).toBe('Lan Nguyễn');
    expect(row.week.map(d => d.date)).toEqual([day(1)]);
  });
});
