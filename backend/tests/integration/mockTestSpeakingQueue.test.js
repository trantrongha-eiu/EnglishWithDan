// The full mock test's Speaking step is a whole 3-part test (2026-12-02):
// GET /api/mock-test/current/speaking-queue → Part 1 (Study → Accommodation →
// 2 other topics, 3-4 each, 2026-12-03) → the
// run's Part 2 cue card → 4-5 Part 3 questions on that card's topic, fixed on
// first open so a reload asks the same questions.
const request = require('supertest');
const app = require('../../app');
const MockTestAttempt = require('../../models/MockTestAttempt');
const { createPremiumStudent, signTokenFor } = require('../factories/userFactory');
const { createListeningTest, createReadingTest, createWritingExam, createSpeakingQuestion } = require('../factories/contentFactory');

async function seed() {
  await Promise.all([createListeningTest(), createReadingTest(), createWritingExam()]);
  const cue = await createSpeakingQuestion({ part: 2, topic: 'Buildings', question: 'Describe a building you like.', cueCard: 'Describe a building you like.' });
  for (const topic of ['Food', 'Music', 'Home / Accommodation', 'Hometown']) {
    for (let i = 1; i <= 5; i++) await createSpeakingQuestion({ part: 1, topic, question: `${topic} question ${i}?` });
  }
  // "Work / Study": only its study questions are asked.
  for (let i = 1; i <= 6; i++) {
    await createSpeakingQuestion({ part: 1, topic: 'Work / Study', question: i % 2 ? `What do you study ${i}?` : `Your work ${i}?` });
  }
  for (let i = 1; i <= 7; i++) await createSpeakingQuestion({ part: 3, topic: 'Buildings', question: `Buildings P3 ${i}?` });
  await createSpeakingQuestion({ part: 3, topic: 'Other', question: 'Unrelated P3?' });
  return cue;
}

async function startAtSpeaking(user) {
  const token = signTokenFor(user);
  const res = await request(app).post('/api/mock-test/start').set('Authorization', `Bearer ${token}`);
  await MockTestAttempt.updateOne({ _id: res.body.attempt._id }, { $set: { progress: 'speaking' } });
  return token;
}

test('Part 1 → the cue card → Part 3 on its topic, stable across reloads', async () => {
  await seed();
  const token = await startAtSpeaking(await createPremiumStudent());
  const get = () => request(app).get('/api/mock-test/current/speaking-queue').set('Authorization', `Bearer ${token}`);

  const first = await get();
  expect(first.status).toBe(200);
  const qs = first.body.questions;
  const parts = qs.map(q => q.part);
  const p1 = qs.filter(q => q.part === 1);
  const p3 = qs.filter(q => q.part === 3);
  // ordered Part 1 … Part 2 … Part 3
  expect(parts).toEqual([...parts].sort());
  expect(qs.filter(q => q.part === 2)).toHaveLength(1);
  expect(qs.find(q => q.part === 2).topic).toBe('Buildings');
  // Study → Accommodation → 2 others (not Hometown), 3-4 questions each,
  // starting with the topic's opener and kept in bank order
  const topics = [...new Set(p1.map(q => q.topic))];
  expect(topics).toHaveLength(4);
  expect(topics.slice(0, 2)).toEqual(['Work / Study', 'Home / Accommodation']);
  expect([...topics.slice(2)].sort()).toEqual(['Food', 'Music']);
  expect(p1.filter(q => q.topic === 'Work / Study').every(q => /study/.test(q.question))).toBe(true);
  for (const t of topics) {
    const nums = p1.filter(q => q.topic === t).map(q => Number(q.question.match(/(\d)\?$/)[1]));
    expect(nums.length >= 3 && nums.length <= 4).toBe(true);
    expect(nums[0]).toBe(1);
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
  }
  // Part 3: only the cue card's topic, 4-5 questions
  expect(p3.length >= 4 && p3.length <= 5).toBe(true);
  expect(p3.every(q => q.topic === 'Buildings')).toBe(true);

  const again = await get();
  expect(again.body.questions.map(q => q._id)).toEqual(qs.map(q => q._id));
});

test('404 when the run is not on its Speaking step', async () => {
  await seed();
  const token = signTokenFor(await createPremiumStudent());
  await request(app).post('/api/mock-test/start').set('Authorization', `Bearer ${token}`);
  const res = await request(app).get('/api/mock-test/current/speaking-queue').set('Authorization', `Bearer ${token}`);
  expect(res.status).toBe(404);
});

// 2026-12-05: the Speaking step is ALWAYS the full test — never a lone cue card.
describe('full 3 parts everywhere', () => {
  const mockTestService = require('../../services/mockTestService');
  const SpeakingQuestion = require('../../models/SpeakingQuestion');

  test('a hand-picked cue card without Part 3 on its topic is refused', async () => {
    await seed();
    const lonely = await createSpeakingQuestion({ part: 2, topic: 'Lonely', cueCard: 'Describe a lonely place.' });
    await expect(mockTestService.resolveMockBundle({ speakingQuestionId: String(lonely._id) }))
      .rejects.toThrow(/Part 3/);
  });

  test('random draws only land on a cue card that has Part 3', async () => {
    await seed(); // "Buildings" has Part 3
    for (let i = 0; i < 5; i++) await createSpeakingQuestion({ part: 2, topic: `NoP3 ${i}`, cueCard: `Describe thing ${i}.` });
    for (let i = 0; i < 8; i++) {
      const b = await mockTestService.resolveMockBundle({});
      expect(b.speakingTopic).toBe('Buildings');
    }
  });

  test('a run whose cue card lost its Part 3 borrows another topic\'s Part 3', async () => {
    await seed();
    await SpeakingQuestion.updateMany({ part: 3, topic: 'Buildings' }, { $set: { isActive: false } });
    const token = await startAtSpeaking(await createPremiumStudent());
    const res = await request(app).get('/api/mock-test/current/speaking-queue').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect([1, 2, 3].map(p => res.body.questions.filter(q => q.part === p).length).every(n => n > 0)).toBe(true);
    expect(res.body.questions.filter(q => q.part === 3).every(q => q.topic === 'Other')).toBe(true);
  });

  test('no Part 1 in the bank → 400 instead of a partial test', async () => {
    await seed();
    await SpeakingQuestion.updateMany({ part: 1 }, { $set: { isActive: false } });
    const token = await startAtSpeaking(await createPremiumStudent());
    const res = await request(app).get('/api/mock-test/current/speaking-queue').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Part 1/);
  });

  test('admin run detail lists the 3 parts asked + the speaking attempt to grade', async () => {
    const { createTeacher } = require('../factories/userFactory');
    const { createSpeakingAttempt } = require('../factories/contentFactory');
    await seed();
    const student = await createPremiumStudent();
    const token = await startAtSpeaking(student);
    await request(app).get('/api/mock-test/current/speaking-queue').set('Authorization', `Bearer ${token}`);
    const run = await MockTestAttempt.findOne({ userId: student._id });
    const sa = await createSpeakingAttempt({ userId: student._id, extra: {
      sessionAnswers: [{ index: 0, part: 1, question: 'Q?', transcript: 'A.' }, { index: 1, part: 2, question: 'Describe.', transcript: 'B.' }],
    } });
    run.steps.speaking = { attemptId: sa._id, completedAt: new Date() };
    await run.save();
    const res = await request(app).get(`/api/admin/mock-tests/${run._id}`).set('Authorization', `Bearer ${signTokenFor(await createTeacher())}`);
    expect(res.status).toBe(200);
    const sp = res.body.attempt.speaking;
    expect(sp.part1.length).toBeGreaterThan(0);
    expect(sp.part2.topic).toBe('Buildings');
    expect(sp.part3.length >= 4).toBe(true);
    expect(sp.attempt._id).toBe(String(sa._id));
    expect(sp.attempt.parts).toEqual([1, 2]);
  });
});
