// Debug pass 2026-12-06 — Listening (student side). Malformed ids / answers
// used to end in a server error (500), and a full test left open past the
// 2-hour sweep (Practice mode has no clock and can be paused) could never be
// handed in again: every retry 404'd while the local backup kept offering
// the same attempt back.
const request = require('supertest');
const app = require('../../app');
const ListeningAttempt = require('../../models/ListeningAttempt');
const ListeningPracticeAttempt = require('../../models/ListeningPracticeAttempt');
const { createPremiumStudent, signTokenFor } = require('../factories/userFactory');
const { createListeningSection, createListeningTest } = require('../factories/contentFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const HOURS = 60 * 60 * 1000;

describe('full test — start / submit', () => {
  test('a malformed test id is "not found" (404), not a server error', async () => {
    const user = await createPremiumStudent();
    const start = await request(app).post('/api/listening/tests/not-an-id/start').set(auth(user)).send({ mode: 'practice' });
    expect(start.status).toBe(404);
    const submit = await request(app).post('/api/listening/tests/not-an-id/submit').set(auth(user)).send({ answers: {} });
    expect(submit.status).toBe(404);
  });

  test('a malformed attemptId or answers: null is handled, not a 500', async () => {
    const t = await createListeningTest();
    const user = await createPremiumStudent();
    const bad = await request(app).post(`/api/listening/tests/${t._id}/submit`).set(auth(user)).send({ answers: { 1: 'sunny' }, attemptId: 'xyz' });
    expect(bad.status).toBe(404);
    const start = await request(app).post(`/api/listening/tests/${t._id}/start`).set(auth(user)).send({ mode: 'practice' });
    expect(start.status).toBe(200);
    const res = await request(app).post(`/api/listening/tests/${t._id}/submit`).set(auth(user)).send({ answers: null, attemptId: start.body.test.attemptId });
    expect(res.status).toBe(200);
    expect(res.body.result.correctCount).toBe(0);
  });

  test('an attempt the 2-hour sweep marked "timeout" can still be handed in (once)', async () => {
    const t = await createListeningTest();
    const user = await createPremiumStudent();
    const start = await request(app).post(`/api/listening/tests/${t._id}/start`).set(auth(user)).send({ mode: 'practice' });
    const attemptId = start.body.test.attemptId;
    // what cron/attemptTimeoutSweep does to a row started > 2 h ago
    await ListeningAttempt.updateOne({ _id: attemptId }, { status: 'timeout', startTime: new Date(Date.now() - 3 * HOURS), submittedAt: new Date() });

    const res = await request(app).post(`/api/listening/tests/${t._id}/submit`).set(auth(user)).send({ answers: { 1: 'sunny' }, attemptId });
    expect(res.status).toBe(200);
    expect(res.body.result.correctCount).toBe(1);
    expect((await ListeningAttempt.findById(attemptId).lean()).status).toBe('completed');

    const again = await request(app).post(`/api/listening/tests/${t._id}/submit`).set(auth(user)).send({ answers: { 1: 'sunny' }, attemptId });
    expect(again.status).toBe(404);
  });

  test('a disqualified attempt still cannot be handed in as completed', async () => {
    const t = await createListeningTest();
    const user = await createPremiumStudent();
    const start = await request(app).post(`/api/listening/tests/${t._id}/start`).set(auth(user)).send({ mode: 'practice' });
    const attemptId = start.body.test.attemptId;
    await ListeningAttempt.updateOne({ _id: attemptId }, { status: 'disqualified' });
    const res = await request(app).post(`/api/listening/tests/${t._id}/submit`).set(auth(user)).send({ answers: { 1: 'sunny' }, attemptId });
    expect(res.status).toBe(404);
    expect((await ListeningAttempt.findById(attemptId).lean()).status).toBe('disqualified');
  });

  test('history detail with a malformed id is a 404', async () => {
    const user = await createPremiumStudent();
    const res = await request(app).get('/api/listening/history/abc').set(auth(user));
    expect(res.status).toBe(404);
  });
});

describe('Bài lẻ (one section) — practice save', () => {
  test('a malformed section id is a 404, not a server error', async () => {
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/listening/practice/save').set(auth(user)).send({ sectionId: 'nope', answers: [] });
    expect(res.status).toBe(404);
    const sim = await request(app).post('/api/listening/practice/start-simulation').set(auth(user)).send({ sectionId: 'nope' });
    expect(sim.status).toBe(404);
  });

  test('null rows, number answers and a text timeTaken are saved, not a 500', async () => {
    const s = await createListeningSection();
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/listening/practice/save').set(auth(user)).send({
      sectionId: String(s._id), answers: [null, { questionNumber: 1, userAnswer: 7 }, 'x'], timeTaken: 'abc',
    });
    expect(res.status).toBe(200);
    const row = await ListeningPracticeAttempt.findById(res.body.attemptId).lean();
    expect(row.timeTaken).toBe(0);
    expect(row.answers[0].userAnswer).toBe('7');
  });

  test('a Simulation run the sweep marked "abandoned" can still be saved', async () => {
    const s = await createListeningSection();
    const user = await createPremiumStudent();
    const sim = await request(app).post('/api/listening/practice/start-simulation').set(auth(user)).send({ sectionId: String(s._id) });
    expect(sim.status).toBe(201);
    await ListeningPracticeAttempt.updateOne({ _id: sim.body.attemptId }, { status: 'abandoned' });
    const res = await request(app).post('/api/listening/practice/save').set(auth(user)).send({
      sectionId: String(s._id), attemptId: sim.body.attemptId, answers: [{ questionNumber: 1, userAnswer: 'sunny' }], timeTaken: 300,
    });
    expect(res.status).toBe(200);
    const row = await ListeningPracticeAttempt.findById(sim.body.attemptId).lean();
    expect(row).toMatchObject({ status: 'completed', correctCount: 1 });
  });

  test('the content routes answer 404 to a malformed id', async () => {
    const user = await createPremiumStudent();
    for (const url of ['/api/listening/practice/by-id/x', '/api/listening/practice/answer-key/x', '/api/listening/gapfill/section/x',
      '/api/listening/gapfill/section/x/glossary', '/api/listening/warmup/section/x', '/api/listening/dictation/section/x/translations',
      '/api/listening/practice/history/x']) {
      const res = await request(app).get(url).set(auth(user));
      expect([url, res.status]).toEqual([url, 404]);
    }
  });
});

describe('Dictation / Gap-fill saves', () => {
  test('null rows in a dictation save are skipped, not a 500', async () => {
    const s = await createListeningSection({ extra: { dictationSentences: [{ text: 'It was sunny.', start: 0, end: 1 }] } });
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/listening/dictation/save-attempt').set(auth(user)).send({
      sectionId: String(s._id), answers: [null, { sentenceIndex: 0, isCorrect: true, matchedWords: 3, totalWords: 3 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.totalSentences).toBe(1);
  });

  test('a gap-fill save with a malformed id is a 404 and null rows are skipped', async () => {
    const s = await createListeningSection({ extra: { gapFillPublished: true, gapFillTemplate: 'a {{0}}', gapFillAnswers: ['sunny'] } });
    const user = await createPremiumStudent();
    const bad = await request(app).post('/api/listening/gapfill/save-attempt').set(auth(user)).send({ sectionId: 'x', answers: [{ blankIndex: 0, userAnswer: 'a' }] });
    expect(bad.status).toBe(404);
    const res = await request(app).post('/api/listening/gapfill/save-attempt').set(auth(user)).send({
      sectionId: String(s._id), answers: [null, { blankIndex: 0, userAnswer: 'sunny' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.correctCount).toBe(1);
  });
});

describe('admin — Listening attempts list', () => {
  test('?page=abc and a malformed testId give a list, not a server error', async () => {
    const { createAdmin } = require('../factories/userFactory');
    const admin = await createAdmin();
    const a = await request(app).get('/api/admin/listening/attempts?page=abc&limit=xyz').set(auth(admin));
    expect(a.status).toBe(200);
    const b = await request(app).get('/api/admin/listening/attempts?testId=nope').set(auth(admin));
    expect(b.status).toBe(200);
    expect(b.body.attempts).toEqual([]);
  });
});
