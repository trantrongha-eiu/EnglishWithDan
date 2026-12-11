'use strict';

// 📅 Học từ vựng bắt buộc (services/vocabDailyService.js): 5 memory levels,
// golden-time reviews, 2 server-graded sessions a day on the level book the
// student's class assigned, and the gate on Reading/Listening/Writing/
// Speaking/Mock Test for students of such a class.

const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const VocabBook = require('../../models/VocabBook');
const VocabDailySession = require('../../models/VocabDailySession');
const VocabDailySettings = require('../../models/VocabDailySettings');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const vocabBookService = require('../../services/vocabBookService');
const svc = require('../../services/vocabDailyService');
const MockTestAttempt = require('../../models/MockTestAttempt');
const { bookKeyForBand, levelWords } = require('../../utils/levelVocabBooks');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const MIN = 60e3;
const DAY = 864e5;

// A student in a class that assigned a book — by default the one matching
// the student's target band, so the band tests below read naturally.
async function classStudent(extra = {}, clsExtra = {}) {
  const teacher = await createTeacher();
  const student = await createPremiumStudent({ extra });
  const cls = await ClassGroup.create({
    name: `Lớp ${Date.now()}`, teacherId: teacher._id, vocabLevelKey: bookKeyForBand(extra.targetBand), ...clsExtra,
  });
  await ClassEnrollment.create({ classId: cls._id, studentId: student._id });
  return { student, teacher, cls };
}

// Answers a public question right or wrong, the way a student would: the
// right option is found from the book's own data (never sent by the server).
async function answerQ(user, session, q, right, bookWords) {
  const w = bookWords.get(String(q.wordId));
  let body;
  if (q.kind === 'type') body = { qid: q.qid, text: right ? w.word : 'zzz' };
  else {
    const key = q.kind === 'word' ? w.word : w.meaning;
    const idx = q.options.indexOf(key);
    body = { qid: q.qid, choice: right ? idx : (idx + 1) % q.options.length };
  }
  return request(app).post(`/api/vocabbook/daily/session/${session._id}/answer`).set(H(user)).send(body);
}

async function wordsOf(bookId) {
  const b = await VocabBook.findById(bookId).lean();
  return new Map(b.words.map((w) => [String(w._id), w]));
}

// Runs a whole session: review answered right (except `wrongReview` ids),
// all new words seen, the first `wrongTest` test questions missed, then
// every retry answered right. Returns the last answer's body.
async function runSession(user, session, { wrongTest = 0, wrongReview = new Set() } = {}) {
  const words = await wordsOf(session.bookId);
  let last;
  for (const q of session.review) {
    last = await answerQ(user, session, q, !wrongReview.has(String(q.wordId)), words);
    expect(last.status).toBe(200);
  }
  if (session.learn.length) {
    const seen = await request(app).post(`/api/vocabbook/daily/session/${session._id}/seen`).set(H(user))
      .send({ wordIds: session.learn.map((c) => c.wordId) });
    expect(seen.status).toBe(200);
  }
  let i = 0;
  for (const q of session.test) {
    last = await answerQ(user, session, q, i++ >= wrongTest, words);
    expect(last.status).toBe(200);
  }
  for (;;) {
    const s = (await request(app).get(`/api/vocabbook/daily/session/${session._id}`).set(H(user))).body.session;
    const pending = s.retry.filter((q) => !q.answered);
    if (!pending.length) break;
    for (const q of pending) last = await answerQ(user, session, q, true, words);
  }
  return last.body;
}

// Sessions open at fixed VN times (default 04:00 / 12:30, user 2026-12-11):
// pin the clock to a VN time of today so results don't depend on when the
// suite runs. The pinned clock keeps ticking with the real one.
const realNow = Date.now.bind(Date);
const VN = 7 * 3600e3;
const vnTodayAt = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Math.floor((realNow() + VN) / DAY) * DAY - VN + (h * 60 + m) * MIN;
};
let clockOffset = 0;
const setClock = (hhmm) => { clockOffset = vnTodayAt(hhmm) - realNow(); };

beforeEach(() => {
  VocabDailySettings.clearCache();
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffset);
  setClock('13:00'); // both sessions open
});
afterAll(() => jest.restoreAllMocks());

describe('5 memory levels (level books)', () => {
  const fresh = () => ({ word: 'x', srsBox: 0, lastPracticedAt: null, nextReviewAt: null, correctCount: 0, wrongCount: 0, lastPracticeCorrect: null });

  test('new word: right → L2 (1 day), wrong → L1 (10 min)', () => {
    const now = Date.now();
    const a = fresh();
    expect(vocabBookService.applyLevelAnswer(a, true, 's1', now)).toMatchObject({ from: 0, to: 2 });
    expect(a.nextReviewAt.getTime() - now).toBe(DAY);
    expect(a.status).toBe('nho-so-so');
    const b = fresh();
    vocabBookService.applyLevelAnswer(b, false, 's1', now);
    expect(b).toMatchObject({ srsBox: 1, status: 'chua-thuoc', wrongCount: 1 });
    expect(b.nextReviewAt.getTime() - now).toBe(10 * MIN);
  });

  test('a right answer before the word is due keeps its level (no 5 quick reps to Mastered)', () => {
    const now = Date.now();
    const w = { ...fresh(), srsBox: 3, lastPracticedAt: new Date(now - DAY), nextReviewAt: new Date(now + 2 * DAY) };
    expect(vocabBookService.applyLevelAnswer(w, true, 's1', now)).toMatchObject({ from: 3, to: 3 });
    expect(w.nextReviewAt.getTime()).toBe(now + 2 * DAY);
    expect(w.correctCount).toBe(1);
  });

  test('due reviews climb one level each; L5 then waits 30 days; misses drop 1–2 levels', () => {
    let now = Date.now();
    const w = fresh();
    const steps = [];
    for (let i = 0; i < 6; i++) {
      vocabBookService.applyLevelAnswer(w, true, `s${i}`, now);
      steps.push([w.srsBox, Math.round((w.nextReviewAt.getTime() - now) / DAY)]);
      now = w.nextReviewAt.getTime() + MIN;
    }
    expect(steps).toEqual([[2, 1], [3, 3], [4, 7], [5, 14], [5, 30], [5, 30]]);
    expect(w.status).toBe('da-thuoc');
    vocabBookService.applyLevelAnswer(w, false, 'x1', now);
    expect(w.srsBox).toBe(3);
    vocabBookService.applyLevelAnswer(w, false, 'x2', now);
    expect(w.srsBox).toBe(2);
    vocabBookService.applyLevelAnswer(w, false, 'x3', now);
    expect(w.srsBox).toBe(1);
    vocabBookService.applyLevelAnswer(w, false, 'x4', now);
    expect(w.srsBox).toBe(1);
  });

  test('one move per word per session: right then wrong = wrong', () => {
    const now = Date.now();
    const w = fresh();
    vocabBookService.applyLevelAnswer(w, true, 's1', now);
    expect(vocabBookService.applyLevelAnswer(w, true, 's1', now).changed).toBe(false);
    vocabBookService.applyLevelAnswer(w, false, 's1', now);
    expect(w).toMatchObject({ srsBox: 1, correctCount: 0, wrongCount: 1, lastPracticeCorrect: false });
  });

  test('band → book', () => {
    expect([null, 4, 4.5, 5, 5.5, 6, 6.5, 7, 8].map(bookKeyForBand))
      .toEqual(['ielts6', 'ielts4', 'ielts6', 'ielts6', 'ielts6', 'ielts6', 'ielts7', 'ielts7', 'ielts7']);
  });
});

describe('daily sessions', () => {
  test('session 1: steps in order, graded on the server, unlocks the gate', async () => {
    setClock('10:00'); // session 1 open (04:00), session 2 not yet (12:30)
    const { student } = await classStudent({ targetBand: 4 });
    const gate0 = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(gate0.body).toMatchObject({ locked: true, required: true, completed: 0, need: 2, book: 'ielts4' });
    const rd = await request(app).post('/api/reading/start').set(H(student)).send({});
    expect(rd.status).toBe(403);
    expect(rd.body.code).toBe('VOCAB_DAILY_REQUIRED');
    // everything in the four skill menus opens behind the same lock —
    // courses, shadowing, grammar, Task 1/2 drills, tips (2026-12-08)
    for (const url of [
      '/api/wt1/lesson/T1-L1', '/api/shadowing/lessons/x',
      '/api/task1/exercises', '/api/task2/questions/topic/x', '/api/task2/exam',
      '/api/task2template/guide-quiz', '/api/adv-sentence/group/x', '/api/adv-sentence/exam',
      '/api/essential-grammar/lessons/x', '/api/writing-practice/exercises', '/api/writing-practice/test-questions',
      '/api/reading-tips/x/practice', '/api/listening-tips/x/practice',
    ]) {
      const r = await request(app).get(url).set(H(student));
      expect([url, r.body.code]).toEqual([url, 'VOCAB_DAILY_REQUIRED']);
    }
    // …but saved work and history stay readable
    expect((await request(app).get('/api/wt1/progress').set(H(student))).body.code).not.toBe('VOCAB_DAILY_REQUIRED');
    // Part 2 "Xem full bài mẫu" is reading material — never vocab-locked (2026-12-10)
    expect((await request(app).get('/api/speaking-part2/full/people').set(H(student))).body.code).not.toBe('VOCAB_DAILY_REQUIRED');

    const st =await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({});
    expect(st.status).toBe(200);
    const s = st.body.session;
    expect(s).toMatchObject({ levelKey: 'ielts4', counted: true, sessionNumber: 1, step: 'learn' });
    expect(s.learn).toHaveLength(30);
    expect(s.learn[0].word).toBe(levelWords('ielts4')[0].word); // book order, easy first
    expect(s.test).toHaveLength(30);
    // the key never leaves the server
    expect(JSON.stringify(s)).not.toMatch(/answerIdx/);
    // a second start resumes, not a new session
    const again = await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({});
    expect(String(again.body.session._id)).toBe(String(s._id));

    // no test before the word was opened
    const words = await wordsOf(s.bookId);
    const early = await answerQ(student, s, s.test[0], true, words);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('learn_first');
    // fabricated fields are ignored — only the choice counts
    await request(app).post(`/api/vocabbook/daily/session/${s._id}/seen`).set(H(student)).send({ wordIds: [s.learn[0].wordId] });
    const forged = await request(app).post(`/api/vocabbook/daily/session/${s._id}/answer`).set(H(student))
      .send({ qid: s.test[0].qid, choice: 99, correct: true, correctCount: 30 });
    expect(forged.status).toBe(400);

    const last = await runSession(student, s, { wrongTest: 3 });
    expect(last.completed).toBe(true);
    expect(last.session).toMatchObject({ status: 'completed', step: 'done', carryCount: 3, counts: { correct: 27, wrong: 3, answered: 30 } });
    const book = await VocabBook.findById(s.bookId).lean();
    expect(book.words.slice(0, 30).every((w) => w.lastPracticedAt)).toBe(true);
    expect(book.words.slice(0, 3).map((w) => w.srsBox)).toEqual([1, 1, 1]);
    expect(book.words[3].srsBox).toBe(2);
    expect(book.words[30].lastPracticedAt == null).toBe(true);

    const gate1 = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(gate1.body).toMatchObject({ locked: false, completed: 1 });
    expect((await request(app).post('/api/reading/start').set(H(student)).send({})).body.code).not.toBe('VOCAB_DAILY_REQUIRED');
    // session 2 waits for 12:30
    const wait = await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({});
    expect(wait.body).toMatchObject({ session: null, status: 'wait' });
    expect(new Date(wait.body.nextSessionAt).getTime()).toBe(vnTodayAt('12:30'));
  });

  test('session 2: due at 12:30 (gate locks again), starts with last session\'s mistakes', async () => {
    setClock('09:00');
    const { student } = await classStudent({ targetBand: 7 });
    const s1 = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({})).body.session;
    expect(s1.levelKey).toBe('ielts7');
    await runSession(student, s1, { wrongTest: 2 });
    const missed = s1.test.slice(0, 2).map((q) => String(q.wordId)).sort();

    expect((await request(app).get('/api/vocabbook/daily/gate').set(H(student))).body).toMatchObject({ locked: false, completed: 1 });
    setClock('12:30');
    const gate = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(gate.body).toMatchObject({ locked: true, completed: 1 });
    const mk = await request(app).post('/api/mock-test/start').set(H(student)).send({});
    expect(mk.body.code).toBe('VOCAB_DAILY_REQUIRED');

    const s2 = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({})).body.session;
    expect(s2).toMatchObject({ sessionNumber: 2, counted: true, step: 'review' });
    const reviewIds = s2.review.filter((q) => q.phase === 'review').map((q) => String(q.wordId)).sort();
    expect(reviewIds).toEqual(missed);
    // the 2 missed words (L1, due in 10 min) are not also served as golden-time reviews
    expect(s2.review.filter((q) => q.phase === 'due').some((q) => missed.includes(String(q.wordId)))).toBe(false);
    // can't learn new words before the mistakes are reviewed
    const skip = await request(app).post(`/api/vocabbook/daily/session/${s2._id}/seen`).set(H(student)).send({ wordIds: [s2.learn[0].wordId] });
    expect(skip.body.code).toBe('review_first');
    // the new words are the next 30 of the book
    const book = await VocabBook.findById(s2.bookId).lean();
    expect(s2.learn.map((c) => String(c.wordId))).toEqual(book.words.slice(30, 60).map((w) => String(w._id)));

    // one carried word missed again → carried on to the next session
    const last = await runSession(student, s2, { wrongReview: new Set([missed[0]]) });
    expect(last.session.status).toBe('completed');
    const done = await VocabDailySession.findById(s2._id).lean();
    expect(done.carryWordIds.map(String)).toEqual([missed[0]]);

    const st = await request(app).get('/api/vocabbook/daily/status').set(H(student));
    expect(st.body.today).toMatchObject({ completed: 2, need: 2, locked: false, available: false });
    expect(st.body.carryCount).toBe(1);
    const b7 = st.body.books.find((b) => b.key === 'ielts7');
    expect(b7.started).toBe(60);
    expect(b7.byLevel.reduce((a, n) => a + n, 0)).toBe(60);
    // extra session (not counted) allowed after 2/2
    const done2 = await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({});
    expect(done2.body.status).toBe('done_today');
    const extra = await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({ extra: true });
    expect(extra.body.session).toMatchObject({ counted: false, sessionNumber: 0 });
  });

  test('two tabs racing can\'t make two "phiên 1"; another student can\'t touch the session', async () => {
    const { student } = await classStudent();
    const [a, b] = await Promise.all([
      request(app).post('/api/vocabbook/daily/start').set(H(student)).send({}),
      request(app).post('/api/vocabbook/daily/start').set(H(student)).send({}),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await VocabDailySession.countDocuments({ userId: student._id, counted: true, sessionNumber: 1 })).toBe(1);
    const other = await createPremiumStudent();
    const s = a.body.session;
    const r = await request(app).post(`/api/vocabbook/daily/session/${s._id}/answer`).set(H(other)).send({ qid: s.test[0].qid, choice: 0 });
    expect(r.status).toBe(404);
  });

  test('cards show the word content of data/levelBooks (IPA, example) even when the DB copy lacks it; book list tags the daily book', async () => {
    const { student } = await classStudent({ targetBand: 6 });
    const s = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({})).body.session;
    // wipe the student's copy: the session still shows the list's content
    await VocabBook.updateOne({ _id: s.bookId }, { $unset: { 'words.$[].phonetic': '', 'words.$[].example': '' } });
    const again = (await request(app).get(`/api/vocabbook/daily/session/${s._id}`).set(H(student))).body.session;
    const list = new Map(levelWords(s.levelKey).map((w) => [w.word.toLowerCase(), w]));
    const card = again.learn.find((c) => list.get(c.word.toLowerCase())?.phonetic);
    expect(card).toBeTruthy();
    expect(card.phonetic).toBe(list.get(card.word.toLowerCase()).phonetic);
    const books = (await request(app).get('/api/vocabbook').set(H(student))).body.books;
    const daily = books.filter((b) => b.dailyBook);
    expect(daily).toHaveLength(1);
    expect(daily[0]).toMatchObject({ levelBook: s.levelKey, dailyBook: 'class' });
  });

  test('a session started late can be finished after midnight (Vietnam time), up to 4 h after it started', async () => {
    const { student } = await classStudent();
    const s = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({})).body.session;
    await request(app).post(`/api/vocabbook/daily/session/${s._id}/seen`).set(H(student)).send({ wordIds: s.learn.map((c) => c.wordId) });
    // started "yesterday" 30 min ago: still answerable
    await VocabDailySession.updateOne({ _id: s._id }, { $set: { studyDate: '2000-01-01', startedAt: new Date(Date.now() - 30 * 60e3) } });
    const ok = await request(app).post(`/api/vocabbook/daily/session/${s._id}/answer`).set(H(student)).send({ qid: s.test[0].qid, choice: 0 });
    expect(ok.status).toBe(200);
    // started 5 h ago on another day: closed
    await VocabDailySession.updateOne({ _id: s._id }, { $set: { startedAt: new Date(Date.now() - 5 * 3600e3) } });
    const r = await request(app).post(`/api/vocabbook/daily/session/${s._id}/answer`).set(H(student)).send({ qid: s.test[1].qid, choice: 0 });
    expect(r.body.code).toBe('expired');
    expect(svc.vnDate(Date.UTC(2026, 0, 1, 16, 59))).toBe('2026-01-01');
    expect(svc.vnDate(Date.UTC(2026, 0, 1, 17, 0))).toBe('2026-01-02');
  });
});

describe('gate', () => {
  test('fixed opening times: nothing owed before 04:00; a late student owes both sessions', async () => {
    setClock('03:30');
    const { student } = await classStudent();
    expect(await svc.gateFor(student)).toMatchObject({ locked: false, required: true, completed: 0, available: false });
    const early = await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({});
    expect(early.body).toMatchObject({ session: null, status: 'wait' });
    expect(new Date(early.body.nextSessionAt).getTime()).toBe(vnTodayAt('04:00'));
    const st = await request(app).get('/api/vocabbook/daily/status').set(H(student));
    expect(st.body.settings).toMatchObject({ sessionTimes: ['04:00', '12:30'], sessionsPerDay: 2 });
    setClock('04:00');
    expect((await svc.gateFor(student)).locked).toBe(true);
    // session 1 done after 12:30 → session 2 is owed straight away
    setClock('14:00');
    const settings = await svc.getSettings();
    const fake = { userId: student._id, levelKey: (await svc.gateFor(student)).key, studyDate: svc.vnDate(Date.now()), counted: true, sessionNumber: 1, status: 'completed', completedAt: new Date() };
    await VocabDailySession.collection.insertOne({ ...fake, bookId: student._id, questions: [] });
    expect(await svc.dailyState(student, settings)).toMatchObject({ completed: 1, available: true, locked: true });
  });

  test('students without a class, teachers and admins are never locked', async () => {
    const solo = await createPremiumStudent();
    expect((await request(app).get('/api/vocabbook/daily/gate').set(H(solo))).body.locked).toBe(false);
    for (const u of [await createTeacher(), await createAdmin()]) {
      expect((await request(app).get('/api/vocabbook/daily/gate').set(H(u))).body.locked).toBe(false);
    }
  });

  test('a class student without full access (Premium / trial) is not locked — they could never open the session', async () => {
    const { student } = await classStudent();
    await student.constructor.updateOne({ _id: student._id }, { $set: { plan: 'free', planExpiresAt: null, emailVerified: false } });
    const g = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(g.body.locked).toBe(false);
  });

  test('removed from the class / gate turned off → unlocked; settings are admin-only', async () => {
    const { student, cls, teacher } = await classStudent();
    expect((await svc.gateFor(student)).locked).toBe(true);
    const off = await request(app).put('/api/admin/vocab-daily/settings').set(H(teacher)).send({ gateEnabled: false });
    expect(off.status).toBe(403);
    const admin = await createAdmin();
    const ok = await request(app).put('/api/admin/vocab-daily/settings').set(H(admin)).send({ gateEnabled: false, newPerSession: 80 });
    expect(ok.body.settings).toMatchObject({ gateEnabled: false, newPerSession: 50 });
    // opening times: valid "HH:MM" only, sorted, 1–3
    const times = await request(app).put('/api/admin/vocab-daily/settings').set(H(admin)).send({ sessionTimes: ['13:00', '5:00', 'x', '05:00'] });
    expect(times.body.settings.sessionTimes).toEqual(['05:00', '13:00']);
    await request(app).put('/api/admin/vocab-daily/settings').set(H(admin)).send({ sessionTimes: ['04:00', '12:30'] });
    expect((await svc.gateFor(student)).locked).toBe(false);
    await request(app).put('/api/admin/vocab-daily/settings').set(H(admin)).send({ gateEnabled: true, newPerSession: 30 });
    expect((await svc.gateFor(student)).locked).toBe(true);
    await ClassEnrollment.updateOne({ classId: cls._id, studentId: student._id }, { $set: { removedAt: new Date() } });
    expect((await svc.gateFor(student)).locked).toBe(false);
  });

  test('the class picks the book, not the band; no book / archived / ended class → not required', async () => {
    const { student, cls } = await classStudent({ targetBand: 7 }, { vocabLevelKey: 'ielts4' });
    let g = await svc.gateFor(student);
    expect(g).toMatchObject({ locked: true, required: true, key: 'ielts4', fromClass: true, className: cls.name });
    const st = await request(app).get('/api/vocabbook/daily/status').set(H(student));
    expect(st.body.assigned).toMatchObject({ key: 'ielts4', fromClass: true, className: cls.name });
    const s = (await request(app).post('/api/vocabbook/daily/start').set(H(student)).send({})).body.session;
    expect(s).toMatchObject({ levelKey: 'ielts4', counted: true, sessionNumber: 1 });

    await ClassGroup.updateOne({ _id: cls._id }, { $set: { vocabLevelKey: '' } });
    g = await svc.gateFor(student);
    expect(g).toMatchObject({ locked: false, required: false, key: 'ielts7', fromClass: false });

    await ClassGroup.updateOne({ _id: cls._id }, { $set: { vocabLevelKey: 'ielts6', status: 'archived' } });
    expect((await svc.gateFor(student)).locked).toBe(false);

    await ClassGroup.updateOne({ _id: cls._id }, { $set: { status: 'active', endDate: new Date(Date.now() - 2 * DAY) } });
    expect((await svc.gateFor(student)).locked).toBe(false);
    await ClassGroup.updateOne({ _id: cls._id }, { $set: { endDate: new Date(Date.now() + 2 * DAY) } });
    expect((await svc.gateFor(student))).toMatchObject({ locked: true, key: 'ielts6' });

    await ClassEnrollment.updateOne({ classId: cls._id, studentId: student._id }, { $set: { status: 'completed' } });
    expect((await svc.gateFor(student)).locked).toBe(false);
  });

  test('student without a class: not required, can still study the band book', async () => {
    const solo = await createPremiumStudent({ extra: { targetBand: 4 } });
    const st = await request(app).get('/api/vocabbook/daily/status').set(H(solo));
    expect(st.body.assigned).toMatchObject({ key: 'ielts4', fromClass: false });
    expect(st.body.today).toMatchObject({ required: false, locked: false, available: true });
    const s = (await request(app).post('/api/vocabbook/daily/start').set(H(solo)).send({})).body.session;
    expect(s.levelKey).toBe('ielts4');
  });

  test('two classes with a book → the most recently started one', async () => {
    const { student, teacher } = await classStudent({}, { vocabLevelKey: 'ielts4', startDate: new Date(Date.now() - 60 * DAY) });
    const newer = await ClassGroup.create({ name: 'Lớp mới', teacherId: teacher._id, vocabLevelKey: 'ielts7', startDate: new Date(Date.now() - 5 * DAY) });
    await ClassEnrollment.create({ classId: newer._id, studentId: student._id });
    expect((await svc.gateFor(student))).toMatchObject({ key: 'ielts7', className: 'Lớp mới' });
  });

  test('teacher sets the class book (vocab-daily page and class form); others can\'t', async () => {
    const { cls, teacher } = await classStudent({}, { vocabLevelKey: '' });
    const list = await request(app).get('/api/admin/vocab-daily/classes').set(H(teacher));
    expect(list.body.classes[0]).toMatchObject({ vocabLevelKey: '' });
    const bad = await request(app).put(`/api/admin/vocab-daily/classes/${cls._id}`).set(H(teacher)).send({ vocabLevelKey: 'ielts9' });
    expect(bad.status).toBe(400);
    const other = await createTeacher();
    const no = await request(app).put(`/api/admin/vocab-daily/classes/${cls._id}`).set(H(other)).send({ vocabLevelKey: 'ielts6' });
    expect(no.status).toBe(404);
    const ok = await request(app).put(`/api/admin/vocab-daily/classes/${cls._id}`).set(H(teacher)).send({ vocabLevelKey: 'ielts6' });
    expect(ok.status).toBe(200);
    expect((await ClassGroup.findById(cls._id).lean()).vocabLevelKey).toBe('ielts6');

    const put = await request(app).put(`/api/classes/${cls._id}`).set(H(teacher)).send({ vocabLevelKey: 'ielts7' });
    expect(put.status).toBe(200);
    expect((await ClassGroup.findById(cls._id).lean()).vocabLevelKey).toBe('ielts7');
    const putBad = await request(app).put(`/api/classes/${cls._id}`).set(H(teacher)).send({ vocabLevelKey: 'x' });
    expect(putBad.status).toBe(400);
    const created = await request(app).post('/api/classes').set(H(teacher)).send({ name: 'Lớp có sổ', vocabLevelKey: 'ielts4' });
    expect(created.status).toBe(201);
    expect(created.body.class.vocabLevelKey).toBe('ielts4');
  });

  test('teacher sees the class students\' day', async () => {
    const { student, teacher, cls } = await classStudent({ targetBand: 6.5 });
    const r = await request(app).get(`/api/admin/vocab-daily/students?classId=${cls._id}`).set(H(teacher));
    expect(r.status).toBe(200);
    expect(r.body.students).toHaveLength(1);
    expect(r.body.students[0]).toMatchObject({ book: { key: 'ielts7' }, today: { completed: 0, need: 2, locked: true } });
    expect(String(r.body.students[0]._id)).toBe(String(student._id));
  });
});
