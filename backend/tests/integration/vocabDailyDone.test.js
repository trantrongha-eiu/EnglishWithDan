'use strict';

// 📅 Học từ vựng bắt buộc — the answer that completes a counted session
// carries where today stands (`today`), so the done screen can say "xong hết
// hôm nay — dừng được rồi", "phiên sau mở lúc …" or "phiên sau đã đến giờ"
// instead of always "đã mở các bài" (2026-12-11).

const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const VocabBook = require('../../models/VocabBook');
const VocabDailySettings = require('../../models/VocabDailySettings');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const { bookKeyForBand } = require('../../utils/levelVocabBooks');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const DAY = 864e5;
const VN = 7 * 3600e3;

// 10:00 Vietnam time today: session 1 is open and session 2 is not yet,
// whichever rule decides when session 2 opens
const realNow = Date.now.bind(Date);
beforeEach(() => {
  VocabDailySettings.clearCache();
  const at10 = Math.floor((realNow() + VN) / DAY) * DAY - VN + 10 * 3600e3;
  const offset = at10 - realNow();
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
});
afterAll(() => jest.restoreAllMocks());

async function classStudent() {
  const teacher = await createTeacher();
  const student = await createPremiumStudent({ extra: { targetBand: 4 } });
  const cls = await ClassGroup.create({ name: `Lớp ${realNow()}`, teacherId: teacher._id, vocabLevelKey: bookKeyForBand(4) });
  await ClassEnrollment.create({ classId: cls._id, studentId: student._id });
  return student;
}

async function answerAll(user, session) {
  const book = await VocabBook.findById(session.bookId).lean();
  const words = new Map(book.words.map((w) => [String(w._id), w]));
  const right = (q) => {
    const w = words.get(String(q.wordId));
    if (q.kind === 'type') return { qid: q.qid, text: w.word };
    return { qid: q.qid, choice: q.options.indexOf(q.kind === 'word' ? w.word : w.meaning) };
  };
  const bodies = [];
  for (const q of session.review) bodies.push((await request(app).post(`/api/vocabbook/daily/session/${session._id}/answer`).set(H(user)).send(right(q))).body);
  if (session.learn.length) {
    await request(app).post(`/api/vocabbook/daily/session/${session._id}/seen`).set(H(user)).send({ wordIds: session.learn.map((c) => c.wordId) });
  }
  for (const q of session.test) {
    const r = await request(app).post(`/api/vocabbook/daily/session/${session._id}/answer`).set(H(user)).send(right(q));
    expect(r.status).toBe(200);
    bodies.push(r.body);
  }
  return bodies;
}

test('the completing answer of a counted session says where today stands; earlier answers and extra sessions do not', async () => {
  const student = await classStudent();
  const s1 = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({})).body.session;
  expect(s1).toMatchObject({ counted: true, sessionNumber: 1 });
  const bodies = await answerAll(student, s1);
  const last = bodies[bodies.length - 1];
  expect(last.completed).toBe(true);
  expect(bodies.slice(0, -1).every((b) => b.today == null)).toBe(true);
  // 1 of 2 done, session 2 not open yet → nothing owed, a time to come back
  expect(last.today).toMatchObject({ completed: 1, need: 2, available: false, locked: false, required: true });
  expect(new Date(last.today.nextSessionAt).getTime()).toBeGreaterThan(Date.now());
  // 🔥: today's studied words vs the target come back with the streak, so
  // the screen can explain a 0 instead of calling it "chuỗi ngày học"
  // a finished mandatory session earns 🔥 even under the 35-word bar (30
  // new words by default) — all right first time → the top tier, 3
  const fire = last.practice;
  expect(fire).toMatchObject({ status: 'ok', wordTarget: 35, wordsToday: s1.review.length + s1.test.length });
  expect(fire.wordsToday).toBeLessThan(35);
  expect(fire).toMatchObject({ bonusApplied: 3, streak: 3 });

  const extra = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({ extra: true })).body.session;
  expect(extra).toMatchObject({ counted: false });
  const xb = await answerAll(student, extra);
  expect(xb[xb.length - 1].completed).toBe(true);
  expect(xb[xb.length - 1].today).toBeNull();
  // an extra session doesn't get the free pass, but by now the day's words
  // are past the bar anyway
  expect(xb[xb.length - 1].practice.wordsToday).toBeGreaterThanOrEqual(35);
});
