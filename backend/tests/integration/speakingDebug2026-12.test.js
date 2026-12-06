// 2026-12-06 debug pass — Speaking (student page + admin): answers with a
// malformed duration/questionId were graded but never saved, junk query
// params / ids / bodies that 500'd, the admin history's student name, and
// hidden questions the admin could never show again. Gemini is mocked.
jest.mock('../../services/geminiService');

const request = require('supertest');
const app = require('../../app');
const geminiService = require('../../services/geminiService');
const SpeakingAttempt = require('../../models/SpeakingAttempt');
const SpeakingQuestion = require('../../models/SpeakingQuestion');
const { createPremiumStudent, createAdmin, signTokenFor } = require('../factories/userFactory');
const { createSpeakingQuestion, createSpeakingAttempt } = require('../factories/contentFactory');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const ANSWER = 'I work as a teacher and I really like it because every day is different and fun';
const graded = () => ({
  fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6, overallFeedback: 'ok',
  strengths: ['Clear'], mistakes: [], vocabUpgrades: [], improvements: ['More detail'],
});

beforeEach(() => {
  jest.clearAllMocks();
  geminiService.checkSpeaking.mockResolvedValue(graded());
  geminiService.generateSampleAnswer.mockResolvedValue({ sampleAnswer: 'Sample.', vocab: [{ word: 'w', meaning: 'm' }] });
});

describe('an answer is always saved, whatever duration / questionId the client sends', () => {
  test('/analyze with duration "abc" and a malformed questionId → graded AND in History', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/speaking/analyze').set(H(u))
      .send({ transcript: ANSWER, question: 'Do you work?', questionId: 'xyz', part: 1, duration: 'abc' });
    expect(res.status).toBe(200);
    expect(res.body.attemptId).toBeTruthy();
    const a = await SpeakingAttempt.findById(res.body.attemptId).lean();
    expect(a.status).toBe('analyzed');
    expect(a.duration).toBe(0);
    expect(a.questionId == null).toBe(true);
  });

  test('/mock-submit with a junk duration still returns an attempt id (the mock can move on)', async () => {
    const u = await createPremiumStudent();
    const res = await request(app).post('/api/speaking/mock-submit').set(H(u)).send({ duration: 'abc', part: 2 });
    expect(res.status).toBe(200);
    expect(res.body.attemptId).toBeTruthy();
  });
});

describe('junk input is a clean answer, not "Lỗi server"', () => {
  test('?part=abc on topics / questions / random → 200 with nothing', async () => {
    const u = await createPremiumStudent();
    await createSpeakingQuestion({ part: 1, topic: 'Work' });
    const t = await request(app).get('/api/speaking/topics?part=abc').set(H(u));
    expect(t.status).toBe(200);
    expect(t.body.topics).toEqual([]);
    const q = await request(app).get('/api/speaking/questions?part=abc').set(H(u));
    expect(q.status).toBe(200);
    expect(q.body.questions).toEqual([]);
    expect((await request(app).get('/api/speaking/random?part=abc').set(H(u))).status).toBe(200);
    // a real part still filters
    expect((await request(app).get('/api/speaking/questions?part=1').set(H(u))).body.questions).toHaveLength(1);
  });

  test('sample answer / hints with a malformed questionId still answer; a non-string question is 400', async () => {
    const u = await createPremiumStudent();
    const s = await request(app).post('/api/speaking/sample-answer').set(H(u)).send({ questionId: 'xyz', question: 'Do you work?', part: 1 });
    expect(s.status).toBe(200);
    expect(s.body.sampleAnswer).toBe('Sample.');
    const h = await request(app).post('/api/speaking/hints').set(H(u)).send({ questionId: 'xyz', question: 'Do you work?', part: 1 });
    expect(h.status).toBe(200);
    expect((await request(app).post('/api/speaking/sample-answer').set(H(u)).send({ question: { a: 1 }, part: 1 })).status).toBe(400);
    expect((await request(app).post('/api/speaking/hints').set(H(u)).send({ question: ['x'], part: 1 })).status).toBe(400);
    expect((await request(app).post('/api/speaking/improve').set(H(u)).send({ transcript: ['x'], part: 1 })).status).toBe(400);
  });
});

describe('admin Speaking', () => {
  test('malformed / unknown ids → 404 on delete and edit', async () => {
    const admin = await createAdmin();
    const ghost = '64b000000000000000000000';
    for (const path of ['questions/xyz', 'questions/xyz/permanent', `questions/${ghost}`, `questions/${ghost}/permanent`,
      'materials/xyz', 'materials/xyz/permanent', `materials/${ghost}`, `materials/${ghost}/permanent`]) {
      const r = await request(app).delete(`/api/admin/speaking/${path}`).set(H(admin));
      expect([path, r.status]).toEqual([path, 404]);
    }
    expect((await request(app).put('/api/admin/speaking/materials/xyz').set(H(admin)).send({ title: 'x' })).status).toBe(404);
  });

  test('history: the student\'s name comes back, and a repeated ?search= is not a 500', async () => {
    const admin = await createAdmin();
    const u = await createPremiumStudent({ firstName: 'Lan', lastName: 'Nguyen' });
    await createSpeakingAttempt({ userId: u._id });
    const r = await request(app).get('/api/admin/speaking/history').set(H(admin));
    expect(r.status).toBe(200);
    const row = r.body.attempts.find((a) => String(a.userId._id) === String(u._id));
    expect(row.userId).toMatchObject({ firstName: 'Lan', lastName: 'Nguyen' });
    const d = await request(app).get(`/api/admin/speaking/attempts/${row._id}`).set(H(admin));
    expect(d.body.attempt.userId).toMatchObject({ firstName: 'Lan', lastName: 'Nguyen' });
    expect((await request(app).get('/api/admin/speaking/history?search=a&search=b').set(H(admin))).status).toBe(200);
  });

  test('a hidden question can be found (?hidden=1) and shown again', async () => {
    const admin = await createAdmin();
    const shown = await createSpeakingQuestion({ part: 1, topic: 'Shown' });
    const hidden = await createSpeakingQuestion({ part: 1, topic: 'Hidden' });
    await SpeakingQuestion.updateOne({ _id: hidden._id }, { isActive: false });

    const list = await request(app).get('/api/admin/speaking/questions?hidden=1').set(H(admin));
    expect(list.body.questions.map((q) => String(q._id))).toEqual([String(hidden._id)]);
    const normal = await request(app).get('/api/admin/speaking/questions').set(H(admin));
    expect(normal.body.questions.map((q) => String(q._id))).toEqual([String(shown._id)]);

    const put = await request(app).put(`/api/admin/speaking/questions/${hidden._id}`).set(H(admin)).send({ isActive: true });
    expect(put.status).toBe(200);
    expect((await SpeakingQuestion.findById(hidden._id).lean()).isActive).toBe(true);
  });
});
