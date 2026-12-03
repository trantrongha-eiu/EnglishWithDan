'use strict';

// IELTS 6+ / IELTS 7+ (utils/levelVocabBooks.js): the 2 site word lists
// every student gets on GET /vocabbook — read-only word list, status only
// from graded practice, unstarted words not "due", version bumps append.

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

describe('IELTS 6+ / 7+ level books', () => {
  test('word lists: ~2000 words each, no word in both', () => {
    const six = levelWords('ielts6');
    const seven = levelWords('ielts7');
    expect(six.length).toBeGreaterThanOrEqual(2000);
    expect(seven.length).toBeGreaterThanOrEqual(2000);
    const key = (w) => w.word.toLowerCase().replace(/\s+/g, ' ').trim();
    const inSix = new Set(six.map(key));
    expect(new Set(six.map(key)).size).toBe(six.length);
    expect(seven.filter((w) => inSix.has(key(w)))).toEqual([]);
    expect([...six, ...seven].every((w) => w.word && w.meaning)).toBe(true);
  });

  test('created once for every account, listed first, lean storage', async () => {
    const { student, books, six } = await setup();
    expect(books.slice(0, 2).map((b) => [b.name, b.levelBadge, b.totalWords, b.startedCount, b.dueCount]))
      .toEqual([['IELTS 6+', '6+', levelWords('ielts6').length, 0, 0], ['IELTS 7+', '7+', levelWords('ielts7').length, 0, 0]]);
    await request(app).get('/api/vocabbook').set(authH(student));
    expect(await VocabBook.countDocuments({ userId: student._id, levelBook: { $type: 'string' } })).toBe(2);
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

  test('graded practice moves the Leitner box; unstarted words are not "due"', async () => {
    const { student, six } = await setup();
    expect(await vocabBookService.countDueWords(String(student._id))).toBe(0);
    expect((await vocabBookService.getVocabStats(String(student._id))).totalWords).toBe(0);

    const [a, b] = six.words;
    const res = await request(app).post('/api/vocabbook/practice-results').set(authH(student))
      .send({ results: [{ bookId: String(six._id), wordId: String(a._id), correct: true }, { bookId: String(six._id), wordId: String(b._id), correct: false }], sid: 's1' });
    expect(res.status).toBe(200);
    const doc = await VocabBook.findById(six._id).lean();
    expect(doc.words[0]).toMatchObject({ srsBox: 1, status: 'nho-so-so', lastPracticeCorrect: true });
    expect(doc.words[1]).toMatchObject({ srsBox: 0, status: 'chua-thuoc', lastPracticeCorrect: false });
    // saving the book did not write defaults into the 2000 untouched words
    const raw = await VocabBook.collection.findOne({ _id: six._id }, { projection: { words: { $slice: [2, 1] } } });
    expect(raw.words[0].srsBox).toBeUndefined();

    expect(await vocabBookService.countDueWords(String(student._id))).toBe(1); // the missed one
    expect((await vocabBookService.getVocabStats(String(student._id))).totalWords).toBe(2);
    const list = await request(app).get('/api/vocabbook').set(authH(student));
    expect(list.body.books[0]).toMatchObject({ startedCount: 2, dueCount: 1, practicedToday: 2 });
  });

  test('not counted in the 10-book cap', async () => {
    const { student } = await setup();
    for (let i = 1; i <= 5; i++) {
      expect((await vocabBookService.createBook(student._id, { name: `Own ${i}` })).status).toBe('ok');
    }
    expect((await vocabBookService.createBook(student._id, { name: 'Own 6' })).status).toBe('limit_reached');
  });

  test('a newer list version appends the missing words, progress kept', async () => {
    const { student, six } = await setup();
    const first = six.words[0];
    // simulate an old version: drop the last 5 words, mark the first one practised
    await VocabBook.updateOne({ _id: six._id }, { $set: { levelVersion: 0, 'words.0.srsBox': 3, 'words.0.status': 'da-thuoc' } });
    await VocabBook.updateOne({ _id: six._id }, { $push: { words: { $each: [], $slice: six.words.length - 5 } } });
    expect((await VocabBook.findById(six._id).lean()).words).toHaveLength(six.words.length - 5);
    await request(app).get('/api/vocabbook').set(authH(student));
    const doc = await VocabBook.findById(six._id).lean();
    expect(doc.words).toHaveLength(levelWords('ielts6').length);
    expect(doc.levelVersion).toBe(LEVEL_BOOKS[0].version);
    expect(doc.words[0]).toMatchObject({ word: first.word, srsBox: 3, status: 'da-thuoc' });
  });
});
