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
