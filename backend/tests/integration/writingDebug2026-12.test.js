// 2026-12-06 debug pass — Writing (student /app/writing + admin Full đề
// Writing / Chấm bài Writing): a junk timeTaken lost the whole essay, a
// Simulation run left via "Thoát" could not be handed in after "Tiếp tục",
// a hidden "đề tự ghép" sent its homework link to another exam, and voided
// (disqualified) essays sat under "Chờ chấm" forever.
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../app');
const WritingExam = require('../../models/WritingExam');
const WritingTask1 = require('../../models/WritingTask1');
const WritingTask2 = require('../../models/WritingTask2');
const WritingAttempt = require('../../models/WritingAttempt');
const WritingDraft = require('../../models/WritingDraft');
const { createPremiumStudent, createAdmin, signTokenFor } = require('../factories/userFactory');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const essay = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

async function seedExam(extra = {}) {
  const [t1, t2] = await Promise.all([
    WritingTask1.create({ prompt: 'The chart shows sales.', isActive: true }),
    WritingTask2.create({ prompt: 'Some people think cities are better.', isActive: true }),
  ]);
  const exam = await WritingExam.create({ name: 'Writing Test 1', duration: 60, isActive: true, ...extra });
  return { exam, t1, t2 };
}

describe('POST /api/writing/submit — the essay is always kept', () => {
  test('a non-numeric timeTaken saves the essay with 0 s instead of a 500', async () => {
    const u = await createPremiumStudent();
    const { exam, t1, t2 } = await seedExam();
    const res = await request(app).post('/api/writing/submit').set(H(u)).send({
      examId: exam._id, task1Id: t1._id, task2Id: t2._id,
      task1Answer: essay(160), task2Answer: essay(260), timeTaken: 'abc',
    });
    expect(res.status).toBe(201);
    const a = await WritingAttempt.findById(res.body.attemptId).lean();
    expect(a.timeTaken).toBe(0);
    expect(a.wordCount1).toBe(160);
    expect(a.wordCount2).toBe(260);
  });

  test('a malformed task id is ignored, a malformed exam id is a 404 (not 500)', async () => {
    const u = await createPremiumStudent();
    const { exam } = await seedExam();
    const ok = await request(app).post('/api/writing/submit').set(H(u))
      .send({ examId: exam._id, task1Id: 'nope', task2Id: 'nope', task1Answer: essay(20), task2Answer: essay(20) });
    expect(ok.status).toBe(201);
    const bad = await request(app).post('/api/writing/submit').set(H(u))
      .send({ examId: 'nope', task1Answer: essay(20) });
    expect(bad.status).toBe(404);
  });

  test('a Simulation run left via "Thoát" (cancelled) can still be handed in; a voided one cannot', async () => {
    const u = await createPremiumStudent();
    const { exam } = await seedExam();
    const start = await request(app).post('/api/writing/start').set(H(u)).send({ examId: exam._id, mode: 'simulation' });
    expect(start.status).toBe(200);
    const attemptId = start.body.attemptId;
    // older clients cancelled the placeholder on "Thoát"; cron sweeps do too after 2h
    await request(app).post('/api/writing/cancel-simulation').set(H(u)).send({ attemptId });
    expect((await WritingAttempt.findById(attemptId).lean()).status).toBe('cancelled');

    const res = await request(app).post('/api/writing/submit').set(H(u)).send({
      examId: exam._id, attemptId, task1Answer: essay(150), task2Answer: essay(250), timeTaken: 1800,
    });
    expect(res.status).toBe(201);
    const a = await WritingAttempt.findById(attemptId).lean();
    expect(a.status).toBe('completed');
    expect(a.wordCount2).toBe(250);

    await WritingAttempt.updateOne({ _id: attemptId }, { status: 'disqualified' });
    const again = await request(app).post('/api/writing/submit').set(H(u))
      .send({ examId: exam._id, attemptId, task1Answer: essay(10) });
    expect(again.status).toBe(409);
  });

  test('a non-string practice answer is a 400, not a 500', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/writing/practice/submit').set(H(u))
      .send({ taskType: 2, answer: { text: 'x' } });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/writing/start — "đề tự ghép"', () => {
  test('a hidden custom pair still opens by its id (homework link), with its own prompts', async () => {
    const u = await createPremiumStudent();
    const { t1, t2 } = await seedExam(); // a normal default exam exists too
    const custom = await WritingExam.create({ name: 'Lớp A – tự ghép', isCustom: true, isActive: false, task1Id: t1._id, task2Id: t2._id });
    const res = await request(app).post('/api/writing/start').set(H(u)).send({ examId: custom._id });
    expect(res.status).toBe(200);
    expect(String(res.body.exam._id)).toBe(String(custom._id));
    expect(String(res.body.exam.task1._id)).toBe(String(t1._id));
  });

  test('a hidden normal exam still falls back to the default one', async () => {
    const u = await createPremiumStudent();
    const { exam } = await seedExam();
    const hidden = await WritingExam.create({ name: 'Old', isActive: false });
    const res = await request(app).post('/api/writing/start').set(H(u)).send({ examId: hidden._id });
    expect(res.status).toBe(200);
    expect(String(res.body.exam._id)).toBe(String(exam._id));
  });
});

describe('drafts + attempt lookups', () => {
  test('a draft with a bad taskType is a 400 and nothing is stored', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/writing/practice/draft').set(H(u))
      .send({ taskType: 7, task: { _id: 'abc' }, answer: 'hello there' });
    expect(res.status).toBe(400);
    expect(await WritingDraft.countDocuments({ userId: u._id })).toBe(0);
  });

  test('a normal draft still saves', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/writing/practice/draft').set(H(u))
      .send({ taskType: 2, task: { _id: 'abc', prompt: 'p' }, answer: 'hello there', wordCount: 'x', seconds: 42 });
    expect(res.status).toBe(200);
    const d = await WritingDraft.findOne({ userId: u._id }).lean();
    expect(d).toMatchObject({ taskType: 2, taskId: 'abc', answer: 'hello there', seconds: 42 });
  });

  test('a malformed attempt id is a 404 everywhere (was a 500)', async () => {
    const u = await createPremiumStudent();
    for (const [method, path] of [['get', '/api/writing/attempt/nope'], ['patch', '/api/writing/attempt/nope/mark-read'], ['get', '/api/writing/attempt/nope/samples']]) {
      const res = await request(app)[method](path).set(H(u));
      expect(res.status).toBe(404);
    }
  });
});

describe('admin Chấm bài Writing', () => {
  async function seedRows(student) {
    const base = { userId: student._id, examName: 'Writing Test 1', task2Answer: essay(250), wordCount2: 250 };
    await WritingAttempt.create([
      { ...base, status: 'completed', gradingStatus: 'pending' },
      { ...base, status: 'disqualified', mode: 'simulation', gradingStatus: 'pending' },
    ]);
  }

  test('a voided (disqualified) essay is not counted or listed as "Chờ chấm", and has its own filter', async () => {
    const admin = await createAdmin();
    const student = await createPremiumStudent();
    await seedRows(student);

    const counts = await request(app).get('/api/admin/writing-history/counts').set(H(admin));
    expect(counts.body.counts).toMatchObject({ pending: 1, disqualified: 1 });

    const pending = await request(app).get('/api/admin/writing-history?status=pending').set(H(admin));
    expect(pending.body.total).toBe(1);
    expect(pending.body.attempts[0].status).toBe('completed');

    const voided = await request(app).get('/api/admin/writing-history?status=disqualified').set(H(admin));
    expect(voided.body.total).toBe(1);

    const all = await request(app).get('/api/admin/writing-history').set(H(admin));
    expect(all.body.total).toBe(2); // still readable by the teacher

    const badge = await request(app).get('/api/admin/sidebar-badges').set(H(admin));
    if (badge.status === 200) expect(badge.body.pendingGrades).toBe(1);
  });

  test('confirm-grade refuses a band that is not 0–9 in 0.5 steps', async () => {
    const admin = await createAdmin();
    const student = await createPremiumStudent();
    const a = await WritingAttempt.create({ userId: student._id, examName: 'X', task2Answer: essay(250), gradingStatus: 'ai_done' });
    for (const overallBand of ['<b>9</b>', 12, 6.3, '']) {
      const res = await request(app).put(`/api/admin/writing-attempts/${a._id}/confirm-grade`).set(H(admin))
        .send({ task2: { bandScore: 6 }, overallBand });
      expect(res.status).toBe(400);
    }
    const ok = await request(app).put(`/api/admin/writing-attempts/${a._id}/confirm-grade`).set(H(admin))
      .send({ task2: { bandScore: 6 }, overallBand: '6.5' });
    expect(ok.status).toBe(200);
    expect((await WritingAttempt.findById(a._id).lean()).grading.overallBand).toBe(6.5);
  });

  test('an unknown id is still a 404 when the band is valid', async () => {
    const admin = await createAdmin();
    const res = await request(app).put(`/api/admin/writing-attempts/${new mongoose.Types.ObjectId()}/confirm-grade`).set(H(admin))
      .send({ overallBand: 5 });
    expect(res.status).toBe(404);
  });
});
