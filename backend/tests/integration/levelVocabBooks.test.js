'use strict';

// IELTS 0–4.0 / 4–6+ / 6–7+ (utils/levelVocabBooks.js): the 3 site word
// lists every student gets on GET /vocabbook — read-only word list, levels
// only from the server-graded daily session (tests/integration/vocabDaily),
// unstarted words not "due", version bumps re-lay the list.

const request = require('supertest');
const app = require('../../app');
const { createStudent, signTokenFor } = require('../factories/userFactory');
const { createVocabBook } = require('../factories/contentFactory');
const VocabBook = require('../../models/VocabBook');
const vocabBookService = require('../../services/vocabBookService');
const { LEVEL_BOOKS, levelWords } = require('../../utils/levelVocabBooks');

const authH = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

async function setup() {
  const student = await createStudent();
  const res = await request(app).get('/api/vocabbook').set(authH(student));
  expect(res.status).toBe(200);
  const six = await VocabBook.findOne({ userId: student._id, levelBook: 'ielts6' });
  const seven = await VocabBook.findOne({ userId: student._id, levelBook: 'ielts7' });
  return { student, books: res.body.books, six, seven };
}

describe('IELTS level books', () => {
  test('word lists: ~2000 words each, a word in one book only', () => {
    const lists = ['ielts4', 'ielts6', 'ielts7'].map(levelWords);
    for (const l of lists) expect(l.length).toBeGreaterThanOrEqual(1800);
    const key = (w) => w.word.toLowerCase().replace(/\s+/g, ' ').trim();
    const all = lists.flat();
    expect(new Set(all.map(key)).size).toBe(all.length);
    expect(all.every((w) => w.word && w.meaning)).toBe(true);
    // words everyone knows (basic/too-easy.txt) are in no book
    const words = new Set(all.map(key));
    for (const w of ['hi', 'hello', 'yes', 'no', 'mother', 'one', 'red', 'dog']) expect(words.has(w)).toBe(false);
    // 0–4.0 starts with the high-frequency basics after those
    expect(lists[0].slice(0, 3).map((w) => w.word)).toEqual(['parent', 'son', 'daughter']);
  });

  test('created once for every account, listed first, lean storage', async () => {
    const { student, books, six } = await setup();
    expect(books.slice(0, 3).map((b) => [b.name, b.levelBadge, b.totalWords, b.startedCount, b.dueCount]))
      .toEqual([
        ['IELTS 0–4.0', '4.0', levelWords('ielts4').length, 0, 0],
        ['IELTS 4–6+', '6+', levelWords('ielts6').length, 0, 0],
        ['IELTS 6–7+', '7+', levelWords('ielts7').length, 0, 0],
      ]);
    await request(app).get('/api/vocabbook').set(authH(student));
    expect(await VocabBook.countDocuments({ userId: student._id, levelBook: { $type: 'string' } })).toBe(3);
    // raw words only carry content fields — Mongoose fills defaults on read
    const raw = await VocabBook.collection.findOne({ _id: six._id }, { projection: { words: { $slice: 1 } } });
    expect(Object.keys(raw.words[0]).sort()).toEqual(expect.not.arrayContaining(['srsBox', 'nextReviewAt', 'wrongCount']));
    expect(six.words[0].srsBox).toBe(0);
  });

  test('students cannot add, edit, delete, move words or rename/delete the book', async () => {
    const { student, six, seven } = await setup();
    const w = six.words[0];
    const H = authH(student);
    const own = await createVocabBook({ userId: student._id, name: 'Mine', words: [{ word: 'x', meaning: 'y' }] });
    const calls = [
      request(app).post(`/api/vocabbook/${six._id}/words`).set(H).send({ word: 'new word' }),
      request(app).post(`/api/vocabbook/${six._id}/words/bulk`).set(H).send({ words: [{ word: 'a' }] }),
      request(app).delete(`/api/vocabbook/${six._id}/words/${w._id}`).set(H),
      request(app).delete(`/api/vocabbook/${six._id}/words`).set(H).send({ wordIds: [String(w._id)] }),
      request(app).patch(`/api/vocabbook/${six._id}/words/${w._id}`).set(H).send({ status: 'da-thuoc' }),
      request(app).patch(`/api/vocabbook/${six._id}/words/${w._id}`).set(H).send({ meaning: 'hacked' }),
      request(app).patch(`/api/vocabbook/${six._id}/words`).set(H).send({ wordIds: [String(w._id)], status: 'da-thuoc' }),
      request(app).post(`/api/vocabbook/${six._id}/move-words`).set(H).send({ destId: String(own._id) }),
      request(app).post(`/api/vocabbook/${own._id}/move-words`).set(H).send({ destId: String(seven._id) }),
      request(app).post(`/api/vocabbook/${six._id}/merge`).set(H).send({ sourceIds: [String(own._id)] }),
      request(app).put(`/api/vocabbook/${six._id}`).set(H).send({ name: 'Renamed' }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(403);
      expect(res.body.levelBook).toBe(true);
    }
    expect((await request(app).delete(`/api/vocabbook/${six._id}`).set(H)).status).toBe(400);
    // merging a level book INTO an own book is refused too (it is not a valid source)
    const merge = await request(app).post(`/api/vocabbook/${own._id}/merge`).set(H).send({ sourceIds: [String(six._id)] });
    expect(merge.status).toBe(400);
    const after = await VocabBook.findById(six._id).lean();
    expect(after.words).toHaveLength(levelWords('ielts6').length);
    expect(after.words[0]).toMatchObject({ word: w.word, meaning: w.meaning, status: 'chua-thuoc' });
    // the student's own note is still allowed
    const note = await request(app).patch(`/api/vocabbook/${six._id}/words/${w._id}`).set(H).send({ note: 'nhớ dùng trong Speaking' });
    expect(note.status).toBe(200);
  });

  test('client-reported practice never moves a level-book word; level books are not in the old "due" list', async () => {
    const { student, six } = await setup();
    expect(await vocabBookService.countDueWords(String(student._id))).toBe(0);
    expect((await vocabBookService.getVocabStats(String(student._id))).totalWords).toBe(0);

    const [a, b] = six.words;
    const res = await request(app).post('/api/vocabbook/practice-results').set(authH(student))
      .send({ results: [{ bookId: String(six._id), wordId: String(a._id), correct: true }, { bookId: String(six._id), wordId: String(b._id), correct: false }], sid: 's1' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ recorded: 0, skipped: 2 });
    const doc = await VocabBook.findById(six._id).lean();
    expect(doc.words[0].srsBox ?? 0).toBe(0);
    expect(doc.words[0].status).toBe('chua-thuoc');
    expect(doc.words[0].lastPracticedAt == null).toBe(true);

    // a word practised in the daily session: level 1, due in 10 min — still
    // not in the old cross-book "due" list (the daily session reviews it)
    await VocabBook.updateOne({ _id: six._id }, { $set: { 'words.0.lastPracticedAt': new Date(), 'words.0.srsBox': 1, 'words.0.nextReviewAt': new Date(Date.now() - 1000) } });
    expect(await vocabBookService.countDueWords(String(student._id))).toBe(0);
    expect((await vocabBookService.getVocabStats(String(student._id))).totalWords).toBe(1);
    const list = await request(app).get('/api/vocabbook').set(authH(student));
    expect(list.body.books[1]).toMatchObject({ startedCount: 1, dueCount: 1, practicedToday: 1 });
  });

  test('not counted in the 10-book cap', async () => {
    const { student } = await setup();
    for (let i = 1; i <= 5; i++) {
      expect((await vocabBookService.createBook(student._id, { name: `Own ${i}` })).status).toBe('ok');
    }
    expect((await vocabBookService.createBook(student._id, { name: 'Own 6' })).status).toBe('limit_reached');
  });

  test('a newer list version re-lays the book: list order, progress kept, unstarted dropped words removed', async () => {
    const { student, six } = await setup();
    const list = levelWords('ielts6');
    const first = six.words[0];
    // an old version: the first word practised, the list reversed, plus one
    // practised and one unstarted word no longer in the list
    const old = await VocabBook.collection.findOne({ _id: six._id });
    const words = [...old.words].reverse();
    const fi = words.findIndex((w) => w.word === first.word);
    Object.assign(words[fi], { srsBox: 3, status: 'nho-so-so', lastPracticedAt: new Date() });
    words.push({ _id: new (require('mongoose').Types.ObjectId)(), word: 'gone practised', meaning: 'x', lastPracticedAt: new Date(), srsBox: 2 });
    words.push({ _id: new (require('mongoose').Types.ObjectId)(), word: 'gone unstarted', meaning: 'x' });
    words.splice(5, 3); // 3 listed words missing
    await VocabBook.collection.updateOne({ _id: six._id }, { $set: { words, levelVersion: 0, name: 'IELTS 6+' } });

    await request(app).get('/api/vocabbook').set(authH(student));
    const doc = await VocabBook.findById(six._id).lean();
    expect(doc.name).toBe('IELTS 4–6+');
    expect(doc.levelVersion).toBe(LEVEL_BOOKS.find((d) => d.key === 'ielts6').version);
    expect(doc.words).toHaveLength(list.length + 1);
    expect(doc.words.slice(0, list.length).map((w) => w.word)).toEqual(list.map((w) => w.word));
    expect(doc.words[0]).toMatchObject({ word: first.word, srsBox: 3, _id: first._id });
    expect(doc.words[list.length].word).toBe('gone practised');
  });

  test('level-book words never show up in "Ôn từ yếu" (studied only in the daily session, Mixed)', async () => {
    const { student, seven } = await setup();
    await VocabBook.collection.updateOne({ _id: seven._id }, { $set: { 'words.0.wrongCount': 5, 'words.0.lastPracticedAt': new Date() } });
    await createVocabBook({ userId: student._id, name: 'Mine', words: [{ word: 'own weak', meaning: 'y', wrongCount: 4 }] });
    const weak = await vocabBookService.getWeakWords(student._id);
    expect(weak.map((x) => x.word.word)).toEqual(['own weak']);
    const stats = await vocabBookService.getVocabStats(student._id);
    expect(stats.weak).toBe(1);
  });

  test('the advanced books carry the common IELTS academic words', () => {
    const has = (key, w) => levelWords(key).some((x) => x.word === w);
    for (const w of ['aspiration', 'detrimental', 'alleviate', 'exacerbate']) expect(has('ielts7', w)).toBe(true);
    for (const w of ['analyse', 'significant', 'hypothesis', 'allocate']) expect(has('ielts6', w) || has('ielts7', w)).toBe(true);
  });
  // GET /vocabbook/:id of a level book: progress from the DB, word content
  // from the static list (the DB copy is never shipped whole)
  test('book page: level book content comes from the list, progress from the DB', async () => {
    const { student, six } = await setup();
    const list = levelWords('ielts6');
    await VocabBook.updateOne({ _id: six._id }, { $set: { 'words.1.status': 'nho-so-so', 'words.1.srsBox': 2, 'words.1.lastPracticedAt': new Date(), 'words.1.note': 'mine' } });
    // a practised word no longer on the list keeps its own content
    await VocabBook.updateOne({ _id: six._id }, { $push: { words: { word: 'zzqword', meaning: 'nghĩa riêng', example: 'ví dụ riêng', status: 'nho-so-so', lastPracticedAt: new Date() } } });
    const res = await request(app).get(`/api/vocabbook/${six._id}`).set(authH(student));
    expect(res.status).toBe(200);
    const ws = res.body.book.words;
    expect(ws.length).toBe(six.words.length + 1);
    expect(res.body.book.levelBook).toBe('ielts6');
    for (const k of [0, 1, 50]) {
      expect(ws[k]).toMatchObject({ word: list[k].word, meaning: list[k].meaning });
      if (list[k].example) expect(ws[k].example).toBe(list[k].example);
    }
    expect(ws[0].status).toBe('chua-thuoc');
    expect(ws[1]).toMatchObject({ status: 'nho-so-so', srsBox: 2, note: 'mine' });
    expect(ws[1].lastPracticedAt).toBeTruthy();
    expect(ws[0].source).toBeUndefined();
    expect(ws[ws.length - 1]).toMatchObject({ word: 'zzqword', meaning: 'nghĩa riêng', example: 'ví dụ riêng' });
  });

  // homework "học N từ" checks: a level book brings only the words that can
  // count (practised since the goal, or on a class list) + its size — never
  // its ~2000 words (Atlas free-tier transfer, 2026-12-05)
  test('loadBooksForGoal: level books ship only practised/listed words, keep their size', async () => {
    const { student, six } = await setup();
    const vgs = require('../../services/vocabGoalService');
    const since = new Date(Date.now() - 3600e3);
    const [a, b, c] = six.words;
    await VocabBook.updateOne({ _id: six._id }, { $set: {
      [`words.0.lastPracticedAt`]: new Date(), [`words.0.lastPracticeCorrect`]: true,
      [`words.1.lastPracticedAt`]: new Date(Date.now() - 864e5),
    } });
    const books = await vgs.loadBooksForGoal(student._id, null, { since, listWords: [{ word: ` ${c.word.toUpperCase()} ` }] });
    const lb = books.find((x) => String(x._id) === String(six._id));
    expect(lb.size).toBe(six.words.length);
    expect(lb.words.map((w) => w.word).sort()).toEqual([a.word, c.word].sort());
    expect(lb.words.some((w) => w.word === b.word)).toBe(false);
    expect(Object.keys(lb.words[0]).sort()).toEqual(expect.arrayContaining(['_id', 'word']));
    expect(lb.words[0].meaning).toBeUndefined();
    // quota mode still sees the full book size
    const r = vgs.evaluateBooks([{ ...lb, slot: null }], since, 1);
    expect(r).toMatchObject({ mode: 'quota', completed: true, practiced: 1, bookSize: six.words.length });
    // ordinary books are unchanged: every word
    const own = await createVocabBook({ userId: student._id, name: 'Own', words: [{ word: 'apple', meaning: 'táo' }, { word: 'pear', meaning: 'lê' }] });
    const again = await vgs.loadBooksForGoal(student._id, null, { since });
    expect(again.find((x) => String(x._id) === String(own._id)).words.map((w) => w.word)).toEqual(['apple', 'pear']);
  });
});
