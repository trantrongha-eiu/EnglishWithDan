// Integration tests for a representative slice of the Writing API: /start
// (gated by the free-plan 24h trial, same as every other skill — see
// backend/utils/plan.js's hasFullAccess), ownership scoping on
// /my-history, and the forbidden-vs-not-found split on GET /attempt/:id
// (writingService.getAttempt).
const request = require('supertest');
const app = require('../../app');
const WritingAttempt = require('../../models/WritingAttempt');
const { createStudent, signTokenFor } = require('../factories/userFactory');
const { createWritingTask1, createWritingTask2, createWritingExam, createWritingAttempt } = require('../factories/contentFactory');

const DAY_MS = 24 * 60 * 60 * 1000;

describe('POST /api/writing/start', () => {
  test('a freshly-created free-plan student can start (still inside the 24h trial)', async () => {
    await createWritingTask1();
    await createWritingTask2();
    const user = await createStudent({ plan: 'free', extra: { createdAt: new Date() } });
    const token = signTokenFor(user);
    const res = await request(app).post('/api/writing/start').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.exam.task1).toBeTruthy();
    expect(res.body.exam.task2).toBeTruthy();
  });

  test('a free-plan student whose 24h trial has expired is blocked', async () => {
    await createWritingTask1();
    await createWritingTask2();
    const user = await createStudent({ plan: 'free', extra: { createdAt: new Date(Date.now() - 4 * DAY_MS) } });
    const token = signTokenFor(user);
    const res = await request(app).post('/api/writing/start').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PLAN_REQUIRED');
  });

  test('a premium student can start regardless of account age', async () => {
    await createWritingTask1();
    await createWritingTask2();
    const user = await createStudent({ plan: 'premium', extra: { createdAt: new Date(Date.now() - 30 * DAY_MS) } });
    const token = signTokenFor(user);
    const res = await request(app).post('/api/writing/start').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
  });

  test('requires authentication', async () => {
    const res = await request(app).post('/api/writing/start');
    expect(res.status).toBe(401);
  });
});

// BUG-A02: POST /api/writing/submit used to run with `auth` only — a
// lapsed-trial user could create a WritingAttempt (which then feeds the
// auto-grade cron + a teacher grading slot). It now carries the same
// `fullAccess` gate as /start and /practice/submit.
describe('POST /api/writing/submit (full-access gate — BUG-A02)', () => {
  test('a free-plan student whose 24h trial has expired is blocked with 403 PLAN_REQUIRED', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'free', extra: { createdAt: new Date(Date.now() - 4 * DAY_MS) } });
    const token = signTokenFor(user);

    const res = await request(app)
      .post('/api/writing/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ examId: String(exam._id), task1Answer: 'x', task2Answer: 'y' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PLAN_REQUIRED');
    expect(res.body.requiresPremium).toBe(true);
  });

  test('the blocked request creates no WritingAttempt (nothing reaches grading)', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'free', extra: { createdAt: new Date(Date.now() - 4 * DAY_MS) } });
    const token = signTokenFor(user);

    await request(app)
      .post('/api/writing/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ examId: String(exam._id), task1Answer: 'x', task2Answer: 'y' });

    expect(await WritingAttempt.countDocuments({ userId: user._id })).toBe(0);
  });

  test('a premium student is allowed through and the attempt is persisted', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'premium', extra: { createdAt: new Date(Date.now() - 30 * DAY_MS) } });
    const token = signTokenFor(user);

    const res = await request(app)
      .post('/api/writing/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ examId: String(exam._id), task1Answer: 'x', task2Answer: 'y' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.attemptId).toBeTruthy();
    expect(await WritingAttempt.countDocuments({ userId: user._id })).toBe(1);
  });

  test('a freshly-created free-plan student can still submit (inside the 24h trial)', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'free', extra: { createdAt: new Date() } });
    const token = signTokenFor(user);

    const res = await request(app)
      .post('/api/writing/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ examId: String(exam._id), task1Answer: 'x', task2Answer: 'y' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  test('requires authentication', async () => {
    const res = await request(app).post('/api/writing/submit').send({ examId: 'x' });
    expect(res.status).toBe(401);
  });
});

// BUG-A03: /api/writing/submit triggers TWO Gemini essay grades downstream
// (Task 1 + Task 2), /practice/submit one — neither had a rate limiter,
// unlike speaking.js's /analyze (20/15min) or reading.js's /start (10/15min).
// examSubmitLimiter = 10/15min, practiceSubmitLimiter = 20/15min, keyed per
// authenticated user, admin-exempt, hard 429 with the shared message.
describe('POST /api/writing/submit — rate limit (BUG-A03)', () => {
  const submit = (token, exam) => request(app)
    .post('/api/writing/submit')
    .set('Authorization', `Bearer ${token}`)
    .send({ examId: String(exam._id), task1Answer: 'x', task2Answer: 'y' });

  test('a normal submit is not rate-limited', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'premium' });
    const res = await submit(signTokenFor(user), exam);
    expect(res.status).toBe(201);
  });

  test('the 11th submit in the window returns 429 with the shared message', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'premium' });
    const token = signTokenFor(user);

    for (let i = 0; i < 10; i++) {
      const ok = await submit(token, exam);
      expect(ok.status).toBe(201);
    }
    const blocked = await submit(token, exam);
    expect(blocked.status).toBe(429);
    expect(blocked.body.success).toBe(false);
    expect(blocked.body.message).toMatch(/Quá nhiều yêu cầu/);
  });

  test('a rate-limited submit never persists an attempt (so it never reaches grading)', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'premium' });
    const token = signTokenFor(user);

    for (let i = 0; i < 10; i++) await submit(token, exam);
    await submit(token, exam); // 11th — 429

    // submitExam() (the only path that writes a WritingAttempt, and the only
    // thing the auto-grade cron ever reads) ran exactly 10 times.
    expect(await WritingAttempt.countDocuments({ userId: user._id })).toBe(10);
  });

  test('exhausting the exam limiter does not affect other skills or the separate practice limiter', async () => {
    const exam = await createWritingExam();
    const user = await createStudent({ plan: 'premium' });
    const token = signTokenFor(user);

    for (let i = 0; i < 11; i++) await submit(token, exam); // exam limiter now tripped

    const listening = await request(app).get('/api/listening/tests').set('Authorization', `Bearer ${token}`);
    expect(listening.status).not.toBe(429);

    const practice = await request(app)
      .post('/api/writing/practice/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ taskType: 1, answer: 'a short practice answer' });
    expect(practice.status).not.toBe(429);
    expect(practice.status).toBe(201);
  });
});

describe('GET /api/writing/my-history (ownership scoping)', () => {
  test("only returns the requesting student's own attempts", async () => {
    const studentA = await createStudent();
    const studentB = await createStudent();
    await createWritingAttempt({ userId: studentA._id, examName: 'Mine' });
    await createWritingAttempt({ userId: studentB._id, examName: 'NotMine' });

    const token = signTokenFor(studentA);
    const res = await request(app).get('/api/writing/my-history').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.attempts.length).toBe(1);
    expect(res.body.attempts[0].examName).toBe('Mine');
  });

  // BUG-109: an exited-not-submitted Simulation attempt sat at
  // status:'in-progress' forever with wordCount 0 — the frontend history
  // table only ever reads gradingStatus (defaults to 'pending' regardless
  // of `status`), so it rendered exactly like a real submission stuck at
  // "Chờ chấm". Same for 'cancelled' (what /cancel-simulation now sets it
  // to). 'completed'/'timeout'/'disqualified' are real attempts and must
  // still show.
  test('excludes in-progress and cancelled Simulation placeholders, keeps every real outcome', async () => {
    const student = await createStudent();
    await createWritingAttempt({ userId: student._id, examName: 'Real submit', status: 'completed' });
    await createWritingAttempt({ userId: student._id, examName: 'Timed out', status: 'timeout' });
    await createWritingAttempt({ userId: student._id, examName: 'Disqualified', status: 'disqualified', extra: { mode: 'simulation' } });
    await createWritingAttempt({ userId: student._id, examName: 'Still open', status: 'in-progress', extra: { mode: 'simulation' } });
    await createWritingAttempt({ userId: student._id, examName: 'Cancelled', status: 'cancelled', extra: { mode: 'simulation' } });

    const token = signTokenFor(student);
    const res = await request(app).get('/api/writing/my-history').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const names = res.body.attempts.map((a) => a.examName).sort();
    expect(names).toEqual(['Disqualified', 'Real submit', 'Timed out']);
  });
});

describe('POST /api/writing/cancel-simulation (BUG-109)', () => {
  test('cancels an in-progress Simulation attempt the caller owns', async () => {
    const student = await createStudent();
    const attempt = await createWritingAttempt({
      userId: student._id, status: 'in-progress', extra: { mode: 'simulation' },
    });
    const token = signTokenFor(student);

    const res = await request(app)
      .post('/api/writing/cancel-simulation')
      .set('Authorization', `Bearer ${token}`)
      .send({ attemptId: attempt._id });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const fresh = await WritingAttempt.findById(attempt._id).lean();
    expect(fresh.status).toBe('cancelled');
  });

  test('never touches an already-completed attempt (a late/duplicate cancel call must not clobber a real submission)', async () => {
    const student = await createStudent();
    const attempt = await createWritingAttempt({
      userId: student._id, status: 'completed', extra: { mode: 'simulation' },
    });
    const token = signTokenFor(student);

    const res = await request(app)
      .post('/api/writing/cancel-simulation')
      .set('Authorization', `Bearer ${token}`)
      .send({ attemptId: attempt._id });

    expect(res.status).toBe(200);
    const fresh = await WritingAttempt.findById(attempt._id).lean();
    expect(fresh.status).toBe('completed');
  });

  test("cannot cancel another student's attempt", async () => {
    const owner = await createStudent();
    const attacker = await createStudent();
    const attempt = await createWritingAttempt({
      userId: owner._id, status: 'in-progress', extra: { mode: 'simulation' },
    });
    const token = signTokenFor(attacker);

    const res = await request(app)
      .post('/api/writing/cancel-simulation')
      .set('Authorization', `Bearer ${token}`)
      .send({ attemptId: attempt._id });

    expect(res.status).toBe(200); // always-200 no-op, same as an unknown id — never leaks whether it exists
    const fresh = await WritingAttempt.findById(attempt._id).lean();
    expect(fresh.status).toBe('in-progress');
  });

  test('a missing attemptId is a harmless no-op, not a 500', async () => {
    const student = await createStudent();
    const token = signTokenFor(student);
    const res = await request(app)
      .post('/api/writing/cancel-simulation')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(res.status).toBe(200);
  });
});

describe('GET /api/writing/attempt/:id (ownership)', () => {
  test('the owner can fetch their own attempt', async () => {
    const owner = await createStudent();
    const attempt = await createWritingAttempt({ userId: owner._id });
    const token = signTokenFor(owner);
    const res = await request(app).get(`/api/writing/attempt/${attempt._id}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(String(res.body.attempt._id)).toBe(String(attempt._id));
  });

  test('a non-owner student is forbidden (403), not shown a 404', async () => {
    const owner = await createStudent();
    const intruder = await createStudent();
    const attempt = await createWritingAttempt({ userId: owner._id });
    const token = signTokenFor(intruder);
    const res = await request(app).get(`/api/writing/attempt/${attempt._id}`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });
});

describe('rewrite gate — requireRewriteComplete + POST /attempt/:id/rewrite', () => {
  const words = n => Array(n).fill('word').join(' ');
  const confirmedAttempt = (userId) => createWritingAttempt({
    userId,
    extra: {
      gradingStatus: 'confirmed',
      task1Snapshot: { prompt: 'p1' }, task2Snapshot: { prompt: 'p2' },
      grading: { overallBand: 6, confirmedAt: new Date(), task1: { bandScore: 6 }, task2: { bandScore: 6 } },
    },
  });

  test('2+ un-rewritten confirmed essays block a new /submit with 403 REWRITE_REQUIRED', async () => {
    const student = await createStudent();
    const token = signTokenFor(student);
    for (let i = 0; i < 2; i++) await confirmedAttempt(student._id);
    const exam = await createWritingExam();

    const blocked = await request(app).post('/api/writing/submit')
      .set('Authorization', `Bearer ${token}`)
      .send({ examId: String(exam._id), task1Answer: 'a', task2Answer: 'b', wordCount1: 10, wordCount2: 10 });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('REWRITE_REQUIRED');
    expect(blocked.body.count).toBe(2);
    expect(blocked.body.items).toHaveLength(2);
  });

  test('1 un-rewritten essay is not blocked; 2 block starting a new exam or practice simulation', async () => {
    const student = await createStudent();
    const token = signTokenFor(student);
    await confirmedAttempt(student._id);
    await createWritingExam();

    const one = await request(app).get('/api/writing/pending-rewrites').set('Authorization', `Bearer ${token}`);
    expect(one.body).toMatchObject({ count: 1, max: 2, blocked: false });

    await confirmedAttempt(student._id);
    const two = await request(app).get('/api/writing/pending-rewrites').set('Authorization', `Bearer ${token}`);
    expect(two.body).toMatchObject({ count: 2, blocked: true });

    const start = await request(app).post('/api/writing/start')
      .set('Authorization', `Bearer ${token}`).send({ mode: 'practice' });
    expect(start.status).toBe(403);
    expect(start.body.code).toBe('REWRITE_REQUIRED');

    const sim = await request(app).post('/api/writing/practice/start-simulation')
      .set('Authorization', `Bearer ${token}`).send({ taskType: 1, taskId: '000000000000000000000000' });
    expect(sim.status).toBe(403);
    expect(sim.body.code).toBe('REWRITE_REQUIRED');
  });

  test('rewriting one essay (both tasks, min words) drops the count and re-opens submit', async () => {
    const student = await createStudent();
    const token = signTokenFor(student);
    const attempts = [];
    for (let i = 0; i < 2; i++) attempts.push(await confirmedAttempt(student._id));

    const short = await request(app).post(`/api/writing/attempt/${attempts[0]._id}/rewrite`)
      .set('Authorization', `Bearer ${token}`)
      .send({ task1: words(160), task2: words(50) });
    expect(short.status).toBe(400);
    expect(short.body.task).toBe(2);

    const ok = await request(app).post(`/api/writing/attempt/${attempts[0]._id}/rewrite`)
      .set('Authorization', `Bearer ${token}`)
      .send({ task1: words(160), task2: words(260) });
    expect(ok.status).toBe(200);
    expect(ok.body.attempt.rewrite.done).toBe(true);

    const pending = await request(app).get('/api/writing/pending-rewrites').set('Authorization', `Bearer ${token}`);
    expect(pending.body.count).toBe(1);
    expect(pending.body.blocked).toBe(false);
  });

  test("the rewrite's AI grade goes straight to the student; a re-submit clears it for the cron to redo", async () => {
    const student = await createStudent();
    const token = signTokenFor(student);
    const a = await confirmedAttempt(student._id);
    const first = await request(app).post(`/api/writing/attempt/${a._id}/rewrite`)
      .set('Authorization', `Bearer ${token}`).send({ task1: words(160), task2: words(260) });
    expect(first.body.attempt.rewrite.aiPending).toBe(true); // "AI đang chấm bài viết lại"
    await WritingAttempt.updateOne({ _id: a._id }, { $set: {
      'rewrite.aiGrading.task1': { bandScore: 6, sentenceFeedback: [{ type: 'ok', original: 'x' }] },
      'rewrite.aiGrading.task2': { bandScore: 6.5, sentenceFeedback: [{ type: 'ok', original: 'x' }] },
      'rewrite.aiRetry': 2 } });

    const view = await request(app).get(`/api/writing/attempt/${a._id}`).set('Authorization', `Bearer ${token}`);
    expect(view.status).toBe(200);
    expect(view.body.attempt.rewrite.aiGrading.task2.bandScore).toBe(6.5);
    expect(view.body.attempt.rewrite.aiGrading.task2.sentenceFeedback).toHaveLength(1);
    expect(view.body.attempt.rewrite.aiPending).toBe(false);
    expect(view.body.attempt.rewrite.aiRetry).toBeUndefined();

    // History rows: bands only, not the detailed feedback.
    const hist = await request(app).get('/api/writing/my-history').set('Authorization', `Bearer ${token}`);
    expect(hist.status).toBe(200);
    const row = hist.body.attempts.find(x => String(x._id) === String(a._id));
    expect(row.rewrite.aiGrading.task2.bandScore).toBe(6.5);
    expect(row.rewrite.aiGrading.task2.sentenceFeedback).toBeUndefined();
    expect(row.rewrite.task2).toBeUndefined();

    const again = await request(app).post(`/api/writing/attempt/${a._id}/rewrite`)
      .set('Authorization', `Bearer ${token}`).send({ task1: words(170), task2: words(270) });
    expect(again.status).toBe(200);
    expect(again.body.attempt.rewrite.aiPending).toBe(true);
    const fresh = await WritingAttempt.findById(a._id).lean();
    expect(fresh.rewrite.aiGrading?.task2?.bandScore).toBeUndefined();
    expect(fresh.rewrite.aiRetry).toBe(0);
  });
});

describe('GET /api/writing/attempt/:id/samples — "Bài mẫu từ Daniel" in the rewrite modal', () => {
  const WritingTask1 = require('../../models/WritingTask1');
  const WritingTask2 = require('../../models/WritingTask2');
  const sample = (t) => [{ title: 'Introduction', content: t + ' intro.' }, { title: 'Body 1', content: '' }];

  test('returns each task\'s model answer (by id, else by prompt) to the owner, graded or not', async () => {
    const student = await createStudent();
    const token = signTokenFor(student);
    const t1 = await createWritingTask1();
    await WritingTask1.updateOne({ _id: t1._id }, { sampleSections: sample('T1'), bandExplanation: [{ title: 'TA', content: 'why' }] });
    // Task 2 has no id on the attempt — found through its prompt text.
    const t2 = await createWritingTask2({ prompt: 'Some people think cities are better.' });
    await WritingTask2.updateOne({ _id: t2._id }, { sampleSections: sample('T2') });

    const a = await createWritingAttempt({
      userId: student._id,
      extra: {
        gradingStatus: 'confirmed', task1Id: t1._id,
        task1Snapshot: { prompt: t1.prompt }, task2Snapshot: { prompt: 'Some people think cities are better.' },
        grading: { overallBand: 6, confirmedAt: new Date(), task1: { bandScore: 6 }, task2: { bandScore: 6 } },
      },
    });
    const res = await request(app).get(`/api/writing/attempt/${a._id}/samples`).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.samples.task1.sections).toEqual([{ title: 'Introduction', content: 'T1 intro.' }]);
    expect(res.body.samples.task1.bandExplanation).toEqual([{ title: 'TA', content: 'why' }]);
    expect(res.body.samples.task2.sections[0].content).toBe('T2 intro.');

    const other = await createStudent();
    const forbidden = await request(app).get(`/api/writing/attempt/${a._id}/samples`).set('Authorization', `Bearer ${signTokenFor(other)}`);
    expect(forbidden.status).toBe(403);

    const pending = await createWritingAttempt({ userId: student._id, extra: { gradingStatus: 'pending', task1Id: t1._id } });
    // History shows the sample for every submitted essay, not only graded ones
    const notYet = await request(app).get(`/api/writing/attempt/${pending._id}/samples`).set('Authorization', `Bearer ${token}`);
    expect(notYet.status).toBe(200);
    expect(notYet.body.samples.task1.sections[0].content).toBe('T1 intro.');
    expect(notYet.body.samples.task2).toBeNull();
  });

  test('a graded task with no model answer comes back null', async () => {
    const student = await createStudent();
    const t1 = await createWritingTask1();
    const a = await createWritingAttempt({
      userId: student._id,
      extra: { gradingStatus: 'confirmed', task1Id: t1._id, task1Snapshot: { prompt: t1.prompt },
        grading: { overallBand: 6, confirmedAt: new Date(), task1: { bandScore: 6 } } },
    });
    const res = await request(app).get(`/api/writing/attempt/${a._id}/samples`).set('Authorization', `Bearer ${signTokenFor(student)}`);
    expect(res.status).toBe(200);
    expect(res.body.samples).toEqual({ task1: null, task2: null });
  });
});
