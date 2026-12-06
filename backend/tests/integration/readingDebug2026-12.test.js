// Debug pass 2026-12-06 — Reading (student + admin). Malformed ids / answers
// used to end in a server error (500) — and on submit, AFTER the attempt was
// claimed, leaving it "completed" with no score. A full test left open past
// the 2-hour sweep (the clock stalled in a background tab) could never be
// handed in again, and a Simulation bài lẻ the sweep marked "abandoned" got
// a 409 on save.
const request = require('supertest');
const app = require('../../app');
const TestAttempt = require('../../models/TestAttempt');
const ReadingPracticeAttempt = require('../../models/ReadingPracticeAttempt');
const ReadingTest = require('../../models/ReadingTest');
const { createPremiumStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const { createPassage, createReadingTest } = require('../factories/contentFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const HOURS = 60 * 60 * 1000;

// One fixed test: 3 passages, Q1 of passage 1 = "blue".
async function fixedTest() {
  const p1 = await createPassage({ category: 'passage1', isActualTest: true, questionGroups: [{ questions: [{ questionNumber: 1, type: 'sentence-completion', questionText: 'w', correctAnswer: 'blue' }] }] });
  const p2 = await createPassage({ category: 'passage2', isActualTest: true, questionGroups: [{ questions: [{ questionNumber: 14, type: 'sentence-completion', questionText: 'x', correctAnswer: 'red' }] }] });
  const p3 = await createPassage({ category: 'passage3', isActualTest: true, questionGroups: [{ questions: [{ questionNumber: 27, type: 'sentence-completion', questionText: 'y', correctAnswer: 'green' }] }] });
  return createReadingTest({ passageIds: [p1._id, p2._id, p3._id] });
}

async function passageWithQuestions() {
  return createPassage({
    questionGroups: [{
      groupType: 'plain', interchangeableAnswers: false,
      questions: [
        { questionNumber: 1, type: 'sentence-completion', questionText: 'Q1', correctAnswer: 'blue' },
        { questionNumber: 2, type: 'sentence-completion', questionText: 'Q2', correctAnswer: '12' },
      ],
    }],
  });
}

describe('Full đề — start / submit / review', () => {
  test('a malformed test id or attempt id is "not found" (404), not a server error', async () => {
    const user = await createPremiumStudent();
    const start = await request(app).post('/api/reading/start').set(auth(user)).send({ testId: 'not-an-id', mode: 'practice' });
    expect(start.status).toBe(404);
    const submit = await request(app).post('/api/reading/submit').set(auth(user)).send({ attemptId: 'xyz', answers: {} });
    expect(submit.status).toBe(404);
    const review = await request(app).get('/api/reading/attempt/abc/review').set(auth(user));
    expect(review.status).toBe(404);
  });

  test('an unknown mode starts a Practice attempt instead of a 500', async () => {
    const t = await fixedTest();
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/reading/start').set(auth(user)).send({ testId: t._id, mode: 'foo' });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('practice');
  });

  test('an object as an answer is ignored — the attempt still gets its score (was: completed with no score)', async () => {
    const t = await fixedTest();
    const user = await createPremiumStudent();
    const start = await request(app).post('/api/reading/start').set(auth(user)).send({ testId: t._id, mode: 'practice' });
    const attemptId = start.body.attemptId;
    const res = await request(app).post('/api/reading/submit').set(auth(user))
      .send({ attemptId, answers: { 1: 'blue', 14: { $gt: '' }, 27: ['green'] } });
    expect(res.status).toBe(200);
    expect(res.body.result.correctCount).toBe(1);
    const saved = await TestAttempt.findById(attemptId).lean();
    expect(saved.status).toBe('completed');
    expect(saved.correctCount).toBe(1);
    expect(saved.bandScore).not.toBeUndefined();
  });

  test('an attempt the 2-hour sweep marked "timeout" can still be handed in (once)', async () => {
    const t = await fixedTest();
    const user = await createPremiumStudent();
    const start = await request(app).post('/api/reading/start').set(auth(user)).send({ testId: t._id, mode: 'practice' });
    const attemptId = start.body.attemptId;
    // what cron/attemptTimeoutSweep does to a row started > 2 h ago
    await TestAttempt.updateOne({ _id: attemptId }, { status: 'timeout', startTime: new Date(Date.now() - 3 * HOURS), endTime: new Date() });

    const res = await request(app).post('/api/reading/submit').set(auth(user)).send({ attemptId, answers: { 1: 'blue' } });
    expect(res.status).toBe(200);
    expect(res.body.result.correctCount).toBe(1);
    expect((await TestAttempt.findById(attemptId).lean()).status).toBe('completed');

    const again = await request(app).post('/api/reading/submit').set(auth(user)).send({ attemptId, answers: { 1: 'blue' } });
    expect(again.status).toBe(404);
  });

  test('a disqualified attempt still cannot be handed in as completed', async () => {
    const t = await fixedTest();
    const user = await createPremiumStudent();
    const start = await request(app).post('/api/reading/start').set(auth(user)).send({ testId: t._id, mode: 'practice' });
    const attemptId = start.body.attemptId;
    await TestAttempt.updateOne({ _id: attemptId }, { status: 'disqualified' });
    const res = await request(app).post('/api/reading/submit').set(auth(user)).send({ attemptId, answers: { 1: 'blue' } });
    expect(res.status).toBe(404);
    expect((await TestAttempt.findById(attemptId).lean()).status).toBe('disqualified');
  });
});

describe('Bài lẻ (one passage)', () => {
  test('malformed ids are 404s, not server errors', async () => {
    const user = await createPremiumStudent();
    for (const path of ['/api/reading/practice/by-id/nope', '/api/reading/practice/answer-key/nope', '/api/reading/practice/history/nope']) {
      const res = await request(app).get(path).set(auth(user));
      expect([path, res.status]).toEqual([path, 404]);
    }
    const sim = await request(app).post('/api/reading/practice/start-simulation').set(auth(user)).send({ passageId: 'nope' });
    expect(sim.status).toBe(404);
    const save = await request(app).post('/api/reading/practice/save').set(auth(user)).send({ passageId: 'nope', answers: [] });
    expect(save.status).toBe(404);
  });

  test('junk rows / number answers / a text timeTaken / an object title still save, graded by the server', async () => {
    const p = await passageWithQuestions();
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/reading/practice/save').set(auth(user)).send({
      passageId: String(p._id),
      passageTitle: { evil: true },
      category: 'passage1',
      answers: [null, 'x', { questionNumber: 1, userAnswer: 'blue' }, { questionNumber: 2, userAnswer: 12 }, { questionNumber: 'a', userAnswer: 'z' }],
      timeTaken: 'abc',
      correctCount: 99,
    });
    expect(res.status).toBe(200);
    const saved = await ReadingPracticeAttempt.findById(res.body.attemptId).lean();
    expect(saved.correctCount).toBe(2);
    expect(saved.totalQuestions).toBe(2);
    expect(saved.timeTaken).toBe(0);
    expect(saved.passageTitle).toBe('');
  });

  test('a passage that no longer exists is a 404 — the client\'s own counts are not saved', async () => {
    const user = await createPremiumStudent();
    const ghost = '64b000000000000000000001';
    const res = await request(app).post('/api/reading/practice/save').set(auth(user))
      .send({ passageId: ghost, answers: [{ questionNumber: 1, userAnswer: 'x' }], correctCount: 40 });
    expect(res.status).toBe(404);
    expect(await ReadingPracticeAttempt.countDocuments({ userId: user._id })).toBe(0);
  });

  test('a Simulation run the sweep marked "abandoned" still saves (was 409)', async () => {
    const p = await passageWithQuestions();
    const user = await createPremiumStudent();
    const sim = await request(app).post('/api/reading/practice/start-simulation').set(auth(user)).send({ passageId: String(p._id), passageTitle: 'P', category: 'passage1' });
    expect(sim.status).toBe(201);
    await ReadingPracticeAttempt.updateOne({ _id: sim.body.attemptId }, { status: 'abandoned' });

    const res = await request(app).post('/api/reading/practice/save').set(auth(user))
      .send({ passageId: String(p._id), attemptId: sim.body.attemptId, answers: [{ questionNumber: 1, userAnswer: 'blue' }], timeTaken: 300 });
    expect(res.status).toBe(200);
    const saved = await ReadingPracticeAttempt.findById(sim.body.attemptId).lean();
    expect(saved.status).toBe('completed');
    expect(saved.correctCount).toBe(1);
  });
});

describe('Admin — Bài lẻ Reading / Full đề Reading / Thống kê', () => {
  test('passage list with ?page=abc&limit=0 is a normal page, not a 500', async () => {
    const teacher = await createTeacher();
    await createPassage();
    const res = await request(app).get('/api/admin/passages?page=abc&limit=0').set(auth(teacher));
    expect(res.status).toBe(200);
    expect(res.body.passages.length).toBeGreaterThan(0);
    const inj = await request(app).get('/api/admin/passages?category[$ne]=zzz').set(auth(teacher));
    expect(inj.status).toBe(200);
  });

  test('malformed passage / test ids are 404s (were 500s)', async () => {
    const admin = await createAdmin();
    const checks = [
      ['get', '/api/admin/passages/abc'], ['delete', '/api/admin/passages/abc'], ['delete', '/api/admin/passages/abc/permanent'],
      ['get', '/api/admin/tests/abc'], ['put', '/api/admin/tests/abc'], ['delete', '/api/admin/tests/abc/permanent'],
    ];
    for (const [m, path] of checks) {
      const res = await request(app)[m](path).set(auth(admin)).send({});
      expect([m, path, res.status]).toEqual([m, path, 404]);
    }
    // a well-formed id that doesn't exist: "hide" no longer says it worked
    const hide = await request(app).delete('/api/admin/passages/64b000000000000000000002').set(auth(admin));
    expect(hide.status).toBe(404);
  });

  test('a test with 1–2 pinned passages is refused (it silently became a random test)', async () => {
    const teacher = await createTeacher();
    const t = await fixedTest();
    const p = await createPassage();
    const res = await request(app).put(`/api/admin/tests/${t._id}`).set(auth(teacher)).send({ passageIds: [String(p._id), String(p._id)] });
    expect(res.status).toBe(400);
    expect((await ReadingTest.findById(t._id).lean()).passageIds).toHaveLength(3);
    const clear = await request(app).put(`/api/admin/tests/${t._id}`).set(auth(teacher)).send({ passageIds: [] });
    expect(clear.status).toBe(200);
  });

  test('attempts list with ?page=abc / a malformed testId is not a 500', async () => {
    const teacher = await createTeacher();
    const res = await request(app).get('/api/admin/reading-tests/attempts?page=abc&limit=xyz&testId=nope').set(auth(teacher));
    expect(res.status).toBe(200);
    expect(res.body.attempts).toEqual([]);
    const ok = await request(app).get('/api/admin/reading-tests/attempts?page=abc').set(auth(teacher));
    expect(ok.status).toBe(200);
  });
});
