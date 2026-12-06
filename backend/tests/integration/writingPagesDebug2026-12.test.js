// Debug pass 2026-12-06 — the other Writing-menu pages: Viết câu giao tiếp
// (/api/writing-practice), Task 1 Grammar (/api/task1) and Task 2
// Templates (/api/task2template). Wrongly-typed input used to end in a
// server error (500) or a stored score above 100%.
const request = require('supertest');
const app = require('../../app');
const Task2TemplateAttempt = require('../../models/Task2TemplateAttempt');
const WritingPracticeAttempt = require('../../models/WritingPracticeAttempt');
const { createPremiumStudent, signTokenFor } = require('../factories/userFactory');
const { createWPExercise, createTask1Exercise } = require('../factories/contentFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

describe('Viết câu giao tiếp — /api/writing-practice', () => {
  test('/check with a non-string answer is a 400, not a server error', async () => {
    const ex = await createWPExercise({ type: 'fill_blank', sampleAnswer: 'grew', extra: { blankAnswer: 'grew' } });
    const user = await createPremiumStudent();
    for (const userAnswer of [5, { a: 1 }, ['grew']]) {
      const res = await request(app).post('/api/writing-practice/check').set(auth(user)).send({ exerciseId: String(ex._id), userAnswer });
      expect(res.status).toBe(400);
    }
  });

  test('/check with a malformed exercise id is "not found" (404)', async () => {
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/writing-practice/check').set(auth(user)).send({ exerciseId: 'abc', userAnswer: 'x' });
    expect(res.status).toBe(404);
  });

  test('/check-test grades the good answers even with a bad id, a null entry and a number answer in the list', async () => {
    const ex = await createWPExercise({ type: 'fill_blank', sampleAnswer: 'grew', extra: { blankAnswer: 'grew' } });
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/writing-practice/check-test').set(auth(user)).send({
      answers: [{ exerciseId: String(ex._id), userAnswer: 'grew' }, { exerciseId: 'nope', userAnswer: 'x' }, null, { exerciseId: String(ex._id), userAnswer: 7 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.correct).toBe(1);
    expect(res.body.results.filter((r) => !r.error)).toHaveLength(2);
  });

  test('/save-batch keeps the valid answers when one row is malformed', async () => {
    const ex = await createWPExercise({ type: 'fill_blank', sampleAnswer: 'grew', extra: { blankAnswer: 'grew' } });
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/writing-practice/save-batch').set(auth(user)).send({
      attempts: [{ exerciseId: String(ex._id), userAnswer: 'grew' }, { exerciseId: 'bad-id', userAnswer: 'x' }, null, { exerciseId: String(ex._id), userAnswer: { x: 1 } }],
    });
    expect(res.status).toBe(200);
    expect(res.body.saved).toBe(2);
    const rows = await WritingPracticeAttempt.find({ studentId: user._id }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ totalItems: 2, correctItems: 1 });
  });

  test('/save with a malformed id is a 404', async () => {
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/writing-practice/save').set(auth(user)).send({ exerciseId: 'x', userAnswer: 'y' });
    expect(res.status).toBe(404);
  });

  test('/exercises with ?limit=abc&skip=-5 still lists, and /test-questions?count=abc gives a test', async () => {
    await createWPExercise({ type: 'fill_blank', sampleAnswer: 'grew', extra: { blankAnswer: 'grew' } });
    const user = await createPremiumStudent();
    const list = await request(app).get('/api/writing-practice/exercises?limit=abc&skip=-5').set(auth(user));
    expect(list.status).toBe(200);
    expect(list.body.exercises).toHaveLength(1);
    const test = await request(app).get('/api/writing-practice/test-questions?count=abc').set(auth(user));
    expect(test.status).toBe(200);
    expect(test.body.exercises).toHaveLength(1);
  });
});

describe('Task 1 Grammar — /api/task1/exercises', () => {
  test('?module=abc is an empty list, not a server error', async () => {
    await createTask1Exercise();
    const user = await createPremiumStudent();
    const res = await request(app).get('/api/task1/exercises?module=abc').set(auth(user));
    expect(res.status).toBe(200);
    expect(res.body.exercises).toEqual([]);
  });
});

describe('Task 2 Templates — POST /api/task2template/save', () => {
  test('a text count or an unknown mode is a 400, not a server error', async () => {
    const user = await createPremiumStudent();
    for (const body of [
      { templateType: 'type01', totalItems: 'ten', correctItems: 3 },
      { templateType: 'type01', totalItems: 10, correctItems: 3, mode: 'hack' },
      { templateType: { $ne: 1 }, totalItems: 10, correctItems: 3 },
    ]) {
      const res = await request(app).post('/api/task2template/save').set(auth(user)).send(body);
      expect(res.status).toBe(400);
    }
    expect(await Task2TemplateAttempt.countDocuments({ userId: user._id })).toBe(0);
  });

  test('right answers are capped at the total (no 120% runs)', async () => {
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/task2template/save').set(auth(user))
      .send({ templateType: 'type01', templateName: 'x', totalItems: 10, correctItems: 12, mode: 'path', timeTakenSec: 'abc' });
    expect(res.status).toBe(200);
    const row = await Task2TemplateAttempt.findOne({ userId: user._id }).lean();
    expect(row).toMatchObject({ totalItems: 10, correctItems: 10, mode: 'path' });
    expect(row.timeTakenSec).toBeUndefined();
  });
});
