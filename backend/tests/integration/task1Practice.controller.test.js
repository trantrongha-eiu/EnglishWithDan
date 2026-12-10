// Integration tests for controllers/task1Practice.controller.js
// (routes/task1Practice.js): the premium gate on the actual practice
// content routes, checkAnswer/checkTest grading, saveBatch's server-side
// re-grade, and ownership scoping on history/progress.
const request = require('supertest');
const app = require('../../app');
const { createStudent, createPremiumStudent, signTokenFor } = require('../factories/userFactory');
const { createTask1Exercise } = require('../factories/contentFactory');

describe('GET /api/task1/meta', () => {
  test('is public (no auth) and returns counts + totalExercises', async () => {
    await createTask1Exercise({ level: 'beginner', skillType: 'overview' });
    const res = await request(app).get('/api/task1/meta');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.totalExercises).toBeGreaterThanOrEqual(1);
  });
});

describe('GET /api/task1/exercises (premium gate)', () => {
  test('a free-plan student whose 24h trial has expired is blocked with 403 PLAN_REQUIRED', async () => {
    const user = await createStudent({ extra: { createdAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000) } });
    const token = signTokenFor(user);
    const res = await request(app).get('/api/task1/exercises').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PLAN_REQUIRED');
  });

  test('unauthenticated requests are rejected (401)', async () => {
    const res = await request(app).get('/api/task1/exercises');
    expect(res.status).toBe(401);
  });

  test('a premium student gets the exercise list, with sampleAnswers/correctOptionIndex stripped', async () => {
    await createTask1Exercise({ level: 'beginner', skillType: 'overview', type: 'fill_blank', sentenceWithBlanks: 'The chart ___.', extra: { primaryAnswer: 'shows', sampleAnswers: ['shows'] } });
    const user = await createPremiumStudent();
    const token = signTokenFor(user);
    const res = await request(app).get('/api/task1/exercises').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.exercises.length).toBeGreaterThanOrEqual(1);
    expect(res.body.exercises[0].sampleAnswers).toBeUndefined();
    expect(res.body.exercises[0].primaryAnswer).toBeUndefined();
  });
});

describe('POST /api/task1/check', () => {
  test('rejects a request missing exerciseId/userAnswer (400)', async () => {
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/check')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({});
    expect(res.status).toBe(400);
  });

  test('returns 404 for a nonexistent exerciseId', async () => {
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/check')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ exerciseId: '000000000000000000000000', userAnswer: 'x' });
    expect(res.status).toBe(404);
  });

  test('grades a correct fill_blank answer', async () => {
    const ex = await createTask1Exercise({
      type: 'fill_blank', extra: { primaryAnswer: 'increased', sampleAnswers: ['increased'], xpReward: 10 },
    });
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/check')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ exerciseId: String(ex._id), userAnswer: 'increased' });
    expect(res.status).toBe(200);
    expect(res.body.isCorrect).toBe(true);
    expect(res.body.xpEarned).toBe(10);
  });

  test('grades an incorrect answer with reduced xp', async () => {
    const ex = await createTask1Exercise({
      type: 'fill_blank', extra: { primaryAnswer: 'increased', sampleAnswers: ['increased'], xpReward: 10 },
    });
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/check')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ exerciseId: String(ex._id), userAnswer: 'totally wrong' });
    expect(res.status).toBe(200);
    expect(res.body.isCorrect).toBe(false);
    expect(res.body.xpEarned).toBe(1);
  });
});

describe('GET /api/task1/test-questions (premium gate)', () => {
  test('a premium student gets a hint-free question set', async () => {
    await createTask1Exercise({ type: 'fill_blank', extra: { primaryAnswer: 'x', sampleAnswers: ['x'] } });
    const user = await createPremiumStudent();
    const res = await request(app)
      .get('/api/task1/test-questions?count=5')
      .set('Authorization', `Bearer ${signTokenFor(user)}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.exercises)).toBe(true);
  });
});

describe('POST /api/task1/check-test', () => {
  test('rejects an empty answers array (400)', async () => {
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/check-test')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ answers: [] });
    expect(res.status).toBe(400);
  });

  test('grades a batch and returns an aggregate score', async () => {
    const ex = await createTask1Exercise({ type: 'fill_blank', extra: { primaryAnswer: 'right', sampleAnswers: ['right'] } });
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/check-test')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ answers: [{ exerciseId: String(ex._id), userAnswer: 'right' }] });
    expect(res.status).toBe(200);
    expect(res.body.correct).toBe(1);
    expect(res.body.score).toBe(100);
  });
});

describe('POST /api/task1/save-batch (server-side re-grading)', () => {
  test('ignores a client-forged isCorrect/xpEarned and re-grades against the real answer key', async () => {
    const ex = await createTask1Exercise({ type: 'fill_blank', extra: { primaryAnswer: 'right', sampleAnswers: ['right'], xpReward: 20 } });
    const user = await createPremiumStudent();
    const token = signTokenFor(user);

    const res = await request(app)
      .post('/api/task1/save-batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ attempts: [{ exerciseId: String(ex._id), userAnswer: 'totally wrong', isCorrect: true, xpEarned: 9999 }] });
    expect(res.status).toBe(200);
    expect(res.body.saved).toBe(1);

    const historyRes = await request(app).get('/api/task1/history').set('Authorization', `Bearer ${token}`);
    expect(historyRes.body.attempts[0].isCorrect).toBe(false);
    expect(historyRes.body.attempts[0].xpEarned).not.toBe(9999);
  });

  test('an empty attempts array returns saved:0 without error', async () => {
    const user = await createPremiumStudent();
    const res = await request(app)
      .post('/api/task1/save-batch')
      .set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ attempts: [] });
    expect(res.status).toBe(200);
    expect(res.body.saved).toBe(0);
  });
});

describe('GET /api/task1/history and /api/task1/progress (ownership scoping)', () => {
  test('history only returns the requesting student\'s own attempts', async () => {
    const ex = await createTask1Exercise({ type: 'fill_blank', extra: { primaryAnswer: 'a', sampleAnswers: ['a'] } });
    const studentA = await createPremiumStudent();
    const studentB = await createPremiumStudent();

    await request(app).post('/api/task1/save-batch').set('Authorization', `Bearer ${signTokenFor(studentA)}`)
      .send({ attempts: [{ exerciseId: String(ex._id), userAnswer: 'a' }] });
    await request(app).post('/api/task1/save-batch').set('Authorization', `Bearer ${signTokenFor(studentB)}`)
      .send({ attempts: [{ exerciseId: String(ex._id), userAnswer: 'a' }] });

    const res = await request(app).get('/api/task1/history').set('Authorization', `Bearer ${signTokenFor(studentA)}`);
    expect(res.status).toBe(200);
    expect(res.body.attempts).toHaveLength(1);
  });

  test('progress aggregates only the requesting student\'s own XP', async () => {
    const ex = await createTask1Exercise({ type: 'fill_blank', extra: { primaryAnswer: 'a', sampleAnswers: ['a'], xpReward: 10 } });
    const studentA = await createPremiumStudent();
    const studentB = await createPremiumStudent();

    await request(app).post('/api/task1/save-batch').set('Authorization', `Bearer ${signTokenFor(studentA)}`)
      .send({ attempts: [{ exerciseId: String(ex._id), userAnswer: 'a' }] });
    await request(app).post('/api/task1/save-batch').set('Authorization', `Bearer ${signTokenFor(studentB)}`)
      .send({ attempts: [{ exerciseId: String(ex._id), userAnswer: 'a' }] });

    const res = await request(app).get('/api/task1/progress').set('Authorization', `Bearer ${signTokenFor(studentA)}`);
    expect(res.status).toBe(200);
    expect(res.body.totalXP).toBe(10);
  });

  test('progress and history require auth (401) but not premium', async () => {
    expect((await request(app).get('/api/task1/history')).status).toBe(401);
    expect((await request(app).get('/api/task1/progress')).status).toBe(401);
  });
});

// 2026-12-10: practice answers are saved as they are graded, the page reads
// back "đã làm" per exercise / skill / set to offer "Làm tiếp".
describe('Task 1 Grammar progress (save per answer + /my-progress)', () => {
  const Task1Attempt = require('../../models/Task1Attempt');
  const auth = (user) => ({ Authorization: `Bearer ${signTokenFor(user)}` });

  test('/check with save:true stores the graded answer once, with its session id', async () => {
    const ex = await createTask1Exercise({
      type: 'fill_blank', sentenceWithBlanks: 'The figure ___ Japan was higher than ___ for Korea.', extra: { blanksCount: 2, primaryAnswer: 'for, that', sampleAnswers: ['for, that'] },
    });
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/task1/check').set(auth(user))
      .send({ exerciseId: String(ex._id), userAnswer: 'for, that', save: true, sessionId: 's-1' });
    expect(res.status).toBe(200);
    expect(res.body.isCorrect).toBe(true);
    expect(res.body.saved).toBe(true);
    expect(res.body.filledSentence).toBe('The figure for Japan was higher than that for Korea.');
    const rows = await Task1Attempt.find({ userId: user._id }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isCorrect: true, sessionId: 's-1', userAnswer: 'for, that' });
  });

  test('/check without save stores nothing (Thi thử / old clients)', async () => {
    const ex = await createTask1Exercise({ extra: { primaryAnswer: 'rose', sampleAnswers: ['rose'] } });
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/task1/check').set(auth(user)).send({ exerciseId: String(ex._id), userAnswer: 'rose' });
    expect(res.body.saved).toBe(false);
    expect(await Task1Attempt.countDocuments({ userId: user._id })).toBe(0);
  });

  test('/my-progress counts answered exercises per skill and set, the last answer deciding "right"', async () => {
    const a = await createTask1Exercise({ skillType: 'comparison', extra: { tags: ['set1'], primaryAnswer: 'while', sampleAnswers: ['while'] } });
    const b = await createTask1Exercise({ skillType: 'comparison', extra: { tags: ['set2'], primaryAnswer: 'whereas', sampleAnswers: ['whereas'] } });
    const off = await createTask1Exercise({ skillType: 'comparison', isActive: false, extra: { tags: ['set1'], primaryAnswer: 'x', sampleAnswers: ['x'] } });
    await createTask1Exercise({ skillType: 'comparison', extra: { tags: ['set1'], primaryAnswer: 'y', sampleAnswers: ['y'] } });
    const user = await createPremiumStudent();
    const other = await createPremiumStudent();
    const check = (who, ex, ans) => request(app).post('/api/task1/check').set(auth(who)).send({ exerciseId: String(ex._id), userAnswer: ans, save: true, sessionId: 's' });
    await check(user, a, 'nope');
    await check(user, a, 'while'); // wrong, then right → right
    await check(user, b, 'nope');
    await check(user, off, 'x'); // inactive: not counted
    await check(other, a, 'while');

    const res = await request(app).get('/api/task1/my-progress').set(auth(user));
    expect(res.status).toBe(200);
    expect(res.body.answered).toEqual({ [String(a._id)]: { ok: true, n: 2 }, [String(b._id)]: { ok: false, n: 1 } });
    expect(res.body.done.all).toMatchObject({ comparison: 2, _total: 2 });
    expect(res.body.done.set1).toMatchObject({ comparison: 1, _total: 1 });
    expect(res.body.done.set2).toMatchObject({ comparison: 1, _total: 1 });
    expect(res.body.right.all).toMatchObject({ comparison: 1, _total: 1 });
    expect(res.body.right.set2._total).toBe(0);
  });

  test('/my-progress needs a login', async () => {
    const res = await request(app).get('/api/task1/my-progress');
    expect(res.status).toBe(401);
  });

  test('a save-batch with the session id of saved answers does not duplicate them', async () => {
    const ex = await createTask1Exercise({ type: 'translation', extra: { primaryAnswer: 'Sales rose.', sampleAnswers: ['Sales rose.'] } });
    const user = await createPremiumStudent();
    await request(app).post('/api/task1/save-batch').set(auth(user))
      .send({ sessionId: 's-2', attempts: [{ exerciseId: String(ex._id), userAnswer: '' }] });
    const rows = await Task1Attempt.find({ userId: user._id }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isCorrect: false, sessionId: 's-2', userAnswer: '-' });
  });
});

describe('Task 1 Grammar content rules (scripts/addTask1GrammarSet2.js checkExercise)', () => {
  const { checkExercise } = require('../../scripts/addTask1GrammarSet2');
  const base = { skillType: 'noun_phrase', orderIndex: 1, instruction: 'Điền:', type: 'fill_blank', sentenceWithBlanks: 'The ___ of users rose.', blanksCount: 1, primaryAnswer: 'number', sampleAnswers: ['number', 'quantity'] };
  test('hints that are only the accepted answers are refused; a choice with a distractor is fine', () => {
    expect(checkExercise({ ...base, hints: ['number', 'quantity'] }).join()).toMatch(/give the answer away/);
    expect(checkExercise({ ...base, hints: ['number', 'amount'] })).toEqual([]);
    expect(checkExercise({ ...base, hints: ['"users" đếm được'] })).toEqual([]);
  });
  test('instructions may not ask for comma-separated answers', () => {
    expect(checkExercise({ ...base, instruction: 'Điền 2 từ, cách nhau bằng dấu phẩy:' }).join()).toMatch(/commas/);
  });
});

describe('Task 1 Grammar word order: more than one right order', () => {
  const { localCheck } = require('../../services/task1PracticeService');
  const ok = (answers, user) => localCheck({ type: 'rearrange', sampleAnswers: answers, primaryAnswer: answers[0] }, user).isCorrect;
  test('a time phrase may open the sentence or close it', () => {
    expect(ok(['There was a sharp increase in the number of tourists in 2010.'], 'In 2010, there was a sharp increase in the number of tourists.')).toBe(true);
    expect(ok(['The amount of electricity consumed in the UK increased from 2000 to 2010.'], 'From 2000 to 2010, the amount of electricity consumed in the UK increased.')).toBe(true);
    expect(ok(['In 2010, around $750 was allocated for mobile phones by Swedish consumers.'], 'Around $750 was allocated for mobile phones by Swedish consumers in 2010.')).toBe(true);
  });
  test('but not into the middle, not with a second year, not before "The line graph"', () => {
    expect(ok(['There was a sharp increase in the number of tourists in 2010.'], 'There was a sharp increase in 2010 in the number of tourists.')).toBe(false);
    expect(ok(['The number declined to 1,500 in 2015 before rising in 2016.'], 'In 2016, the number declined to 1,500 in 2015 before rising.')).toBe(false);
    expect(ok(['The line graph shows how many people graduated between 1992 and 2007.'], 'Between 1992 and 2007, the line graph shows how many people graduated.')).toBe(false);
  });
  test('listed alternatives count (the reported "Japan\'s renewable energy …" order)', () => {
    const answers = ["Renewable energy accounted for 20% of Japan's total electricity in 2020.", "Japan's renewable energy accounted for 20% of total electricity in 2020."];
    expect(ok(answers, "Japan's renewable energy accounted for 20% of total electricity in 2020")).toBe(true);
  });
});
