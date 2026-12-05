// Multi-question Speaking session graded as a session (2026-12-02):
// POST /analyze with `answers` → 202 { grading, attemptId } → graded in the
// background in ONE AI call (every answer's recording attached) → per-answer
// review (bands, comment, verified strike-through edits) + criterion summary
// saved on the attempt → GET /api/speaking/attempts/:id serves it.
jest.mock('../../services/r2Service', () => {
  const host = 'https://media.test';
  return {
    isConfigured: jest.fn(() => true),
    keyOf: jest.fn((u) => (typeof u === 'string' && u.startsWith(host + '/') ? u.slice(host.length + 1) : null)),
    uploadAudio: jest.fn(async (buf, { folder, public_id, ext }) => ({ secure_url: `${host}/${folder}/${public_id}.${ext}`, duration: 0 })),
    deleteObjects: jest.fn(async (keys) => keys.length),
    listOldKeys: jest.fn(async () => []),
  };
});
jest.mock('../../services/geminiService');

const request = require('supertest');
const app = require('../../app');
const geminiService = require('../../services/geminiService');
const SpeakingAttempt = require('../../models/SpeakingAttempt');
const SpeakingGradeJob = require('../../models/SpeakingGradeJob');
const { createPremiumStudent, signTokenFor } = require('../factories/userFactory');

const realFetch = global.fetch;

const ANSWER_0 = 'Well honestly I dont own a tablet so I usually use my mobile phone to play it.';
const ANSWER_1 = 'I spend around five hours daily because I am a teacher.';
const WORDS_0 = ANSWER_0.split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.3 }));

function sessionFeedback(overrides = {}) {
  return {
    fluency: 6.5, vocabulary: 6.5, grammar: 6, pronunciation: 6.5, overallFeedback: 'Khá tốt',
    strengths: ['Trả lời đúng trọng tâm'], mistakes: [], vocabUpgrades: [], improvements: [],
    answers: [
      { n: 1, bands: { fluency: 6, lexical: 6, grammar: 7, pronunciation: 7 }, comment: 'Trả lời đúng ý.',
        edits: [
          { quote: 'play it', fix: 'play them', type: 'error', note: 'games số nhiều' },
          { quote: 'words I never said', fix: 'x', type: 'error', note: 'bịa' },
          { quote: 'uh', fix: '', type: 'error', note: 'filler' },
        ] },
      { n: 2, bands: { fluency: 7, lexical: 7, grammar: 7, pronunciation: 8 }, comment: 'Tốt.', edits: [] },
    ],
    criteriaSummary: {
      fluencyCoherence: { comment: 'Ít ngập ngừng.', pauses: 6.5, linkers: 8, topicDevelopment: 7 },
      pronunciation: { comment: 'Rõ ràng.', clarity: 7, wordEndings: 6, stressIntonation: 7 },
    },
    ...overrides,
  };
}

async function uploadClip(token, index) {
  const res = await request(app).post('/api/speaking/clip').set('Authorization', `Bearer ${token}`)
    .field('index', String(index))
    .attach('audio', Buffer.from('fake-opus'), { filename: 'a.webm', contentType: 'audio/webm' });
  return res.body.url;
}

async function waitForStatus(id, statuses = ['analyzed', 'error'], ms = 4000) {
  const until = Date.now() + ms;
  for (;;) {
    const a = await SpeakingAttempt.findById(id).lean();
    if (!a || statuses.includes(a.status)) return a;
    if (Date.now() > until) return a;
    await new Promise(r => setTimeout(r, 50));
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  geminiService.checkSpeaking.mockReset();
  geminiService.checkSpeakingLite.mockReset();
  geminiService.checkSpeaking.mockResolvedValue(sessionFeedback());
  // fetchForGrading downloads each clip back from R2.
  global.fetch = jest.fn(async () => ({
    ok: true, headers: { get: () => 'audio/webm' }, arrayBuffer: async () => Buffer.from('fake-opus-audio'),
  }));
});
afterAll(() => { global.fetch = realFetch; });

async function startSession(user, extra = {}) {
  const token = signTokenFor(user);
  const url0 = await uploadClip(token, 0);
  const res = await request(app).post('/api/speaking/analyze').set('Authorization', `Bearer ${token}`).send({
    question: 'PART 1 — Tablets (2 câu hỏi)', topic: 'Tablets', part: 1, duration: 40,
    transcript: 'ignored for sessions',
    audioClips: [{ index: 0, question: 'Do you play games on a tablet?', url: url0 }],
    answers: [
      { index: 0, part: 1, question: 'Do you play games on a tablet?', transcript: ANSWER_0, words: WORDS_0 },
      { index: 1, part: 1, question: 'How many hours do you spend at a computer?', transcript: ANSWER_1, words: [] },
    ],
    ...extra,
  });
  return { token, res };
}

describe('POST /api/speaking/analyze — multi-question session', () => {
  test('answers 202 at once, then grades in the background with every recording + per-answer review', async () => {
    const user = await createPremiumStudent();
    const { res } = await startSession(user);
    expect(res.status).toBe(202);
    expect(res.body.grading).toBe(true);

    const a = await waitForStatus(res.body.attemptId);
    expect(a.status).toBe('analyzed');

    // ONE call, the recording attached with its answer label, session opts passed
    expect(geminiService.checkSpeaking).toHaveBeenCalledTimes(1);
    const [, transcript, , audio, , , , opts] = geminiService.checkSpeaking.mock.calls[0];
    expect(transcript).toContain('A1: ' + ANSWER_0);
    expect(transcript).toContain('Q2 (Part 1): How many hours');
    expect(audio).toEqual([expect.objectContaining({ label: 'A1', data: expect.any(String) })]);
    expect(opts.session.map(s => [s.n, s.hasAudio])).toEqual([[1, true], [2, false]]);
    expect(opts.session[0].metrics.words).toBeGreaterThan(5);

    const r = a.aiFeedback.answerReviews;
    expect(r).toHaveLength(2);
    // only the edit quoting words really said survives; fillers never edits
    expect(r[0].edits).toEqual([{ quote: 'play it', fix: 'play them', type: 'error', note: 'games số nhiều' }]);
    expect(r[0].bands.pronunciation).toBe(7);
    expect(r[1].bands.pronunciation).toBeNull(); // no recording for answer 2
    expect(r[0].overall).toBe(6.5);
    expect(a.aiFeedback.criteriaSummary.fluencyCoherence.sub.topicDevelopment).toBeUndefined(); // Part 1 only
    expect(a.aiFeedback.criteriaSummary.pronunciation.sub).toEqual({ clarity: 7, wordEndings: 6, stressIntonation: 7 });
    expect(a.aiFeedback.fluencyMetrics.answers).toBe(1);

    expect(a.sessionAnswers[0].words[0]).toEqual({ w: 'Well', s: 0, e: 0.3 });
    expect(a.sessionAnswers[0].audioUrl).toMatch(/^https:\/\/media\.test\//);
    expect(a.sessionAnswers[1].audioUrl).toBe('');
  });

  test('GET /attempts/:id serves the full attempt to its owner only; history omits word timings', async () => {
    const user = await createPremiumStudent();
    const other = await createPremiumStudent();
    const { token, res } = await startSession(user);
    await waitForStatus(res.body.attemptId);

    const mine = await request(app).get(`/api/speaking/attempts/${res.body.attemptId}`).set('Authorization', `Bearer ${token}`);
    expect(mine.status).toBe(200);
    expect(mine.body.attempt.sessionAnswers[0].words.length).toBe(WORDS_0.length);

    const theirs = await request(app).get(`/api/speaking/attempts/${res.body.attemptId}`).set('Authorization', `Bearer ${signTokenFor(other)}`);
    expect(theirs.status).toBe(404);

    const hist = await request(app).get('/api/speaking/history').set('Authorization', `Bearer ${token}`);
    const row = hist.body.attempts.find(x => String(x._id) === String(res.body.attemptId));
    expect(row.sessionAnswers[0].words).toBeUndefined();
    expect(row.sessionAnswers[0].transcript).toBe(ANSWER_0);
  });

  test('AI busy on every engine → the session is queued for a later grade (not lost)', async () => {
    const busy = Object.assign(new Error('AI đang quá tải'), { isOverloaded: true });
    geminiService.checkSpeaking.mockRejectedValue(busy);
    geminiService.checkSpeakingLite.mockRejectedValue(busy);
    const user = await createPremiumStudent();
    const { res } = await startSession(user);
    expect(res.status).toBe(202);
    let job = null;
    for (let i = 0; i < 80 && !job; i++) {
      job = await SpeakingGradeJob.findOne({ attemptId: res.body.attemptId }).lean();
      if (!job) await new Promise(r => setTimeout(r, 50));
    }
    expect(job).toBeTruthy();
    expect(job.session).toBe(true);
    // speakingGradeQueueService creates the job FIRST, then flags the attempt
    // — wait for the second write too (it raced on CI).
    let a = null;
    for (let i = 0; i < 80 && !(a && a.gradingQueued); i++) {
      a = await SpeakingAttempt.findById(res.body.attemptId).lean();
      if (!a.gradingQueued) await new Promise(r => setTimeout(r, 50));
    }
    expect(a.status).toBe('pending');
    expect(a.gradingQueued).toBe(true);
  });

  test('mock test step: "no genuine answer" keeps the attempt (as error) so the mock can advance', async () => {
    geminiService.checkSpeaking.mockResolvedValue({ noGenuineAnswer: true, fluency: 0, vocabulary: 0, grammar: 0, pronunciation: 0 });
    const user = await createPremiumStudent();
    const { res } = await startSession(user, { mock: true });
    const a = await waitForStatus(res.body.attemptId, ['error']);
    expect(a).toBeTruthy();
    expect(a.status).toBe('error');
  });

  test('no answers at all → 400', async () => {
    const user = await createPremiumStudent();
    const res = await request(app).post('/api/speaking/analyze').set('Authorization', `Bearer ${signTokenFor(user)}`)
      .send({ question: 'x', part: 1, answers: [null, 'junk'] });
    expect(res.status).toBe(400);
  });
});
