// ✍️ Course "Viết lại" gate (user request 2026-12-20): a full_task1 essay
// whose grade reached the student (teacher confirmed) must be rewritten
// before another full essay can be submitted. The rewrite is AI-graded at
// once. Gemini is mocked.
jest.mock('../../services/geminiService');

const request = require('supertest');
const app = require('../../app');
const geminiService = require('../../services/geminiService');
const { createPremiumStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const WT1Course = require('../../models/WT1Course');
const WT1Module = require('../../models/WT1Module');
const WT1Lesson = require('../../models/WT1Lesson');
const WT1Exercise = require('../../models/WT1Exercise');
const WT1Submission = require('../../models/WT1Submission');
const Message = require('../../models/Message');
const wt1Service = require('../../services/wt1Service');

const bearer = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

// the test setup empties every collection after each test
beforeEach(async () => {
  await WT1Course.findOneAndUpdate({ code: 'IELTS-W-T1' }, { code: 'IELTS-W-T1', title: 'IELTS Task 1 Writing', skill: 'writing' }, { upsert: true });
  await WT1Module.findOneAndUpdate({ code: 'RW-M1' }, { code: 'RW-M1', courseCode: 'IELTS-W-T1', order: 1, title: 'Module 1' }, { upsert: true });
  await WT1Lesson.findOneAndUpdate({ code: 'RW-L1' }, { code: 'RW-L1', moduleCode: 'RW-M1', order: 1, title: 'Buổi 9', published: true }, { upsert: true });
  await WT1Lesson.findOneAndUpdate({ code: 'RW-L2' }, { code: 'RW-L2', moduleCode: 'RW-M1', order: 2, title: 'Buổi 10', published: true }, { upsert: true });
  await WT1Exercise.deleteMany({ lessonCode: { $in: ['RW-L1', 'RW-L2'] } });
  await WT1Exercise.create([
    { code: 'RW-L1-E', lessonCode: 'RW-L1', order: 1, type: 'full_task1', title: 'Practice — Complete the essay', published: true,
      autoGrade: false, rubric: { minWords: 150, sampleAnswer: 'The graph shows…' } },
    { code: 'RW-L1-P', lessonCode: 'RW-L1', order: 2, type: 'paragraph_writing', title: 'Body paragraph', published: true,
      autoGrade: false, rubric: { minWords: 40 } },
    { code: 'RW-L2-E', lessonCode: 'RW-L2', order: 1, type: 'full_task1', title: 'Homework — Full essay', published: true,
      autoGrade: false, rubric: { minWords: 150 } },
    { code: 'RW-T-B', lessonCode: 'RW-T', order: 1, type: 'full_task1', title: 'Part B — Full essay', published: true,
      autoGrade: false, rubric: { minWords: 150 } },
  ]);
  await WT1Lesson.findOneAndUpdate({ code: 'RW-T' }, { code: 'RW-T', moduleCode: 'RW-M1', order: 3, title: 'Test 2', published: true, isTest: true }, { upsert: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  geminiService.checkEssay.mockResolvedValue({
    overallBand: 6, scores: { taskAchievement: 6, coherence: 6, lexical: 6, grammar: 6 }, feedbackVi: 'Ổn', corrections: [],
  });
});

const submit = (u, code, n = 160) => request(app).post('/api/wt1/submit-writing').set(bearer(u)).send({ exerciseCode: code, responses: [words(n)] });
async function confirm(teacher, subId, band = 5.5) {
  const r = await request(app).put(`/api/admin/submission-reviews/course/${subId}`).set(bearer(teacher)).send({ band, note: 'Sửa lỗi thì.' });
  expect(r.status).toBe(200);
}

describe('full essay rewrite gate', () => {
  test('Band 6.0 or above from the teacher → no rewrite owed (the teacher band wins over the AI one)', async () => {
    const student = await createPremiumStudent();
    const teacher = await createTeacher();
    geminiService.checkEssay.mockResolvedValueOnce({ overallBand: 5, scores: {}, feedbackVi: 'x', corrections: [] });
    await submit(student, 'RW-L1-E');
    const sub = await WT1Submission.findOne({ userId: student._id, exerciseCode: 'RW-L1-E' }).lean();
    await confirm(teacher, sub._id, 6);
    const msg = await Message.findOne({ toId: student._id }).sort({ createdAt: -1 }).lean();
    expect(msg.body).not.toContain('VIẾT LẠI');
    expect((await request(app).get('/api/wt1/rewrite-gate').set(bearer(student))).body.count).toBe(0);
    const lesson = await request(app).get('/api/wt1/lesson/RW-L1').set(bearer(student));
    expect(lesson.body.exercises.find((e) => e.code === 'RW-L1-E').lastAttempt.rewrite).toBeUndefined();
    expect((await submit(student, 'RW-L2-E')).status).toBe(200);
  });

  test('graded essay blocks the next full essay until rewritten', async () => {
    const student = await createPremiumStudent();
    const teacher = await createTeacher();

    expect((await submit(student, 'RW-L1-E')).status).toBe(200);
    const sub = await WT1Submission.findOne({ userId: student._id, exerciseCode: 'RW-L1-E' }).lean();

    // still held for the teacher → nothing owed yet, another essay is fine
    let gate = await request(app).get('/api/wt1/rewrite-gate').set(bearer(student));
    expect(gate.body).toMatchObject({ count: 0 });

    await confirm(teacher, sub._id, 5.5);
    const msg = await Message.findOne({ toId: student._id }).sort({ createdAt: -1 }).lean();
    expect(msg.body).toContain('VIẾT LẠI');

    gate = await request(app).get('/api/wt1/rewrite-gate').set(bearer(student));
    expect(gate.body.count).toBe(1);
    expect(gate.body.items[0]).toMatchObject({ id: String(sub._id), exerciseCode: 'RW-L1-E', lessonCode: 'RW-L1', band: 5.5, lessonTitle: 'Buổi 9' });

    const lesson = await request(app).get('/api/wt1/lesson/RW-L1').set(bearer(student));
    expect(lesson.body.exercises.find((e) => e.code === 'RW-L1-E').lastAttempt).toMatchObject({ rewrite: 'needed', id: String(sub._id) });

    // another full essay → blocked; a paragraph exercise isn't
    const blocked = await submit(student, 'RW-L2-E');
    expect(blocked.status).toBe(403);
    expect(blocked.body).toMatchObject({ code: 'REWRITE_REQUIRED', count: 1 });
    expect((await submit(student, 'RW-L1-P', 50)).status).toBe(200);

    // too short → refused, nothing saved
    const short = await request(app).post(`/api/wt1/attempt/${sub._id}/rewrite`).set(bearer(student)).send({ text: words(100) });
    expect(short.status).toBe(400);
    expect(short.body).toMatchObject({ code: 'TOO_SHORT', need: 150, got: 100 });

    geminiService.checkEssay.mockResolvedValueOnce({ overallBand: 6.5, scores: { taskAchievement: 7 }, feedbackVi: 'Tốt hơn', corrections: [] });
    const rw = await request(app).post(`/api/wt1/attempt/${sub._id}/rewrite`).set(bearer(student)).send({ text: words(170) });
    expect(rw.status).toBe(200);
    expect(rw.body).toMatchObject({ originalBand: 5.5, pending: { count: 0 }, rewrite: { wordCount: 170, ai: { band: 6.5 } } });

    const saved = await WT1Submission.findById(sub._id).lean();
    expect(saved.rewrite).toMatchObject({ done: true, wordCount: 170 });
    expect(saved.rewrite.aiFeedback.bandEstimate).toBe(6.5);

    // history + review show it
    const hist = await request(app).get('/api/wt1/exercise/RW-L1-E/history').set(bearer(student));
    expect(hist.body.history[0]).toMatchObject({ rewritten: true });
    const detail = await request(app).get(`/api/wt1/attempt/${sub._id}`).set(bearer(student));
    expect(detail.body.review.rewrite).toMatchObject({ wordCount: 170, ai: { band: 6.5 } });

    expect((await submit(student, 'RW-L2-E')).status).toBe(200);
  });

  test('rewrite AI busy still counts; held essays cannot be rewritten; others\' essays are not found', async () => {
    const student = await createPremiumStudent();
    const other = await createPremiumStudent();
    const teacher = await createTeacher();
    await submit(student, 'RW-L1-E');
    const sub = await WT1Submission.findOne({ userId: student._id, exerciseCode: 'RW-L1-E' }).lean();

    const early = await request(app).post(`/api/wt1/attempt/${sub._id}/rewrite`).set(bearer(student)).send({ text: words(170) });
    expect(early.status).toBe(409);

    await confirm(teacher, sub._id);
    const foreign = await request(app).post(`/api/wt1/attempt/${sub._id}/rewrite`).set(bearer(other)).send({ text: words(170) });
    expect(foreign.status).toBe(404);

    geminiService.checkEssay.mockRejectedValueOnce(new Error('overloaded'));
    const rw = await request(app).post(`/api/wt1/attempt/${sub._id}/rewrite`).set(bearer(student)).send({ text: words(170) });
    expect(rw.status).toBe(200);
    expect(rw.body.rewrite).toMatchObject({ aiUnavailable: true, ai: null });
    expect((await request(app).get('/api/wt1/rewrite-gate').set(bearer(student))).body.count).toBe(0);
  });

  test('only the latest attempt counts, older essays are grandfathered, staff never gated', async () => {
    const student = await createPremiumStudent();
    const teacher = await createTeacher();
    const admin = await createAdmin();
    await submit(student, 'RW-L1-E');
    const sub = await WT1Submission.findOne({ userId: student._id, exerciseCode: 'RW-L1-E' }).lean();
    await confirm(teacher, sub._id);
    // handed in before the cutoff → no rewrite owed
    await WT1Submission.collection.updateOne({ _id: sub._id }, { $set: { createdAt: new Date(wt1Service.COURSE_REWRITE_CUTOFF.getTime() - 1000) } });
    expect((await request(app).get('/api/wt1/rewrite-gate').set(bearer(student))).body.count).toBe(0);

    expect((await submit(admin, 'RW-L1-E')).status).toBe(200);
    const asub = await WT1Submission.findOne({ userId: admin._id, exerciseCode: 'RW-L1-E' }).lean();
    await confirm(teacher, asub._id);
    expect((await request(app).get('/api/wt1/rewrite-gate').set(bearer(admin))).body.count).toBe(0);
    expect((await submit(admin, 'RW-L2-E')).status).toBe(200);
    // class tests' Part B essays are never part of it
    expect(await wt1Service.isRewriteExercise('RW-T-B')).toBe(false);
    expect(await wt1Service.isRewriteExercise('RW-L2-E')).toBe(true);
  });
});
