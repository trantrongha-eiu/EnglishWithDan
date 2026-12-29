// Unit tests for services/speakingService.js.
const speakingService = require('../../../services/speakingService');
const SpeakingAttempt = require('../../../models/SpeakingAttempt');
const SpeakingMaterial = require('../../../models/SpeakingMaterial');
const { createStudent } = require('../../factories/userFactory');
const { createSpeakingQuestion } = require('../../factories/contentFactory');

// gradeSpeaking()/retryGrading() delegate to these — mocked so tests never
// make a real network call, and so both the overallBand-recompute and the
// broadened Groq-fallback trigger can be exercised deterministically.
jest.mock('../../../services/geminiService');
jest.mock('../../../services/groqService');
jest.mock('../../../services/mistralService');
const geminiService = require('../../../services/geminiService');
const groqService = require('../../../services/groqService');
const mistralService = require('../../../services/mistralService');

// The sampleAnswer/hints cache writes in speakingService are deliberately
// fire-and-forget (SpeakingQuestion.updateOne(...).catch(...), never
// awaited) so the response isn't delayed by the DB write. Waiting a fixed
// setTimeout for that write to land is inherently racy — it passed on a
// fast machine but flaked under `--coverage`'s heavier instrumentation
// (a real failure seen 2026-08-21). Poll instead of sleeping a fixed amount.
async function waitFor(predicate, { timeoutMs = 1000, intervalMs = 10 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const result = await predicate();
    if (result) return result;
    if (Date.now() >= deadline) throw new Error(`waitFor: condition not met within ${timeoutMs}ms`);
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}

describe('speakingService.listTopics', () => {
  test('returns sorted distinct topics, filtered by part when given', async () => {
    await createSpeakingQuestion({ topic: 'Zebra', part: 1 });
    await createSpeakingQuestion({ topic: 'Apple', part: 1 });
    await createSpeakingQuestion({ topic: 'Mango', part: 2 });
    await createSpeakingQuestion({ topic: 'Inactive', part: 1, isActive: false });

    const part1 = await speakingService.listTopics(1);
    expect(part1.topics).toEqual(['Apple', 'Zebra']);
    expect(part1.groups).toEqual([]); // groups are part 2/3 only

    const all = await speakingService.listTopics('all');
    expect(all.topics.sort()).toEqual(['Apple', 'Mango', 'Zebra'].sort());
  });

  test('part 2/3 bucket topics into the 7 cue-card groups, with an ungrouped topic landing in a trailing "Khác" bucket', async () => {
    await createSpeakingQuestion({ topic: 'A famous person to meet', part: 2, group: 'people' });
    await createSpeakingQuestion({ topic: 'A city you enjoy visiting', part: 2, group: 'places' });
    await createSpeakingQuestion({ topic: 'Not yet tagged', part: 2 }); // group left null

    const { groups } = await speakingService.listTopics(2);
    const byCode = Object.fromEntries(groups.map(g => [g.code, g.topics]));
    expect(byCode.people).toEqual(['A famous person to meet']);
    expect(byCode.places).toEqual(['A city you enjoy visiting']);
    expect(byCode[null]).toEqual(['Not yet tagged']);
    expect(groups[groups.length - 1].label).toBe('Khác');
  });
});

describe('speakingService.getRandomQuestion', () => {
  test('returns null when no question matches the filter', async () => {
    await createSpeakingQuestion({ topic: 'Travel', part: 1 });
    const result = await speakingService.getRandomQuestion({ topic: 'NoSuchTopic', part: 'all' });
    expect(result).toBeNull();
  });

  test('returns a question matching the topic/part filter', async () => {
    const q = await createSpeakingQuestion({ topic: 'Travel', part: 2, question: 'Describe a trip.' });
    await createSpeakingQuestion({ topic: 'Food', part: 2 });

    const result = await speakingService.getRandomQuestion({ topic: 'Travel', part: 2 });
    expect(result).not.toBeNull();
    expect(result._id.toString()).toBe(q._id.toString());
  });

  test('ignores inactive questions', async () => {
    await createSpeakingQuestion({ topic: 'OnlyInactive', part: 1, isActive: false });
    const result = await speakingService.getRandomQuestion({ topic: 'OnlyInactive', part: 1 });
    expect(result).toBeNull();
  });
});

describe('speakingService.listQuestions', () => {
  test('filters by topic and part, "all" means no filter', async () => {
    await createSpeakingQuestion({ topic: 'Travel', part: 1 });
    await createSpeakingQuestion({ topic: 'Travel', part: 2 });
    await createSpeakingQuestion({ topic: 'Food', part: 1 });

    const travelOnly = await speakingService.listQuestions({ topic: 'Travel', part: 'all' });
    expect(travelOnly.length).toBe(2);

    const all = await speakingService.listQuestions({ topic: 'all', part: 'all' });
    expect(all.length).toBe(3);

    const travelPart1 = await speakingService.listQuestions({ topic: 'Travel', part: 1 });
    expect(travelPart1.length).toBe(1);
  });

  test('marks attempted:false for every question when no userId is given', async () => {
    await createSpeakingQuestion({ topic: 'Travel', part: 1 });
    const result = await speakingService.listQuestions({ topic: 'all', part: 'all' });
    expect(result.every(q => q.attempted === false)).toBe(true);
  });

  test('marks attempted:true only for questions this user has an attempt on', async () => {
    const student = await createStudent();
    const attempted = await createSpeakingQuestion({ topic: 'Travel', part: 1 });
    const untouched = await createSpeakingQuestion({ topic: 'Food', part: 1 });
    await SpeakingAttempt.create({ userId: student._id, questionId: attempted._id, topic: 'Travel', part: 1 });

    const result = await speakingService.listQuestions({ topic: 'all', part: 'all', userId: student._id });
    const byId = Object.fromEntries(result.map(q => [q._id.toString(), q.attempted]));
    expect(byId[attempted._id.toString()]).toBe(true);
    expect(byId[untouched._id.toString()]).toBe(false);
  });

  test("does not leak one user's attempts onto another user's attempted flag", async () => {
    const studentA = await createStudent();
    const studentB = await createStudent();
    const q = await createSpeakingQuestion({ topic: 'Travel', part: 1 });
    await SpeakingAttempt.create({ userId: studentA._id, questionId: q._id, topic: 'Travel', part: 1 });

    const resultB = await speakingService.listQuestions({ topic: 'all', part: 'all', userId: studentB._id });
    expect(resultB[0].attempted).toBe(false);
  });

  // Regression coverage for BUG-006 (2026-08-27 audit): sampleAnswer/hints
  // are cached on the question doc the first time ANY student reveals them
  // via POST /sample-answer or /hints — once cached, every future listing
  // of that question leaked the answer/hints to every other student before
  // they'd ever attempted it.
  test('never includes sampleAnswer/hints even once they are cached on the question', async () => {
    const q = await createSpeakingQuestion({
      topic: 'Travel', part: 1,
      sampleAnswer: 'This is the model answer.', hints: { vocab: ['itinerary', 'excursion'] },
    });

    const listed = await speakingService.listQuestions({ topic: 'all', part: 'all' });
    const found = listed.find(item => item._id.toString() === q._id.toString());
    expect(found.sampleAnswer).toBeUndefined();
    expect(found.hints).toBeUndefined();
    expect(found.question).toBe(q.question); // real content still present

    const random = await speakingService.getRandomQuestion({ topic: 'Travel', part: 1 });
    expect(random.sampleAnswer).toBeUndefined();
    expect(random.hints).toBeUndefined();
  });
});

describe('speakingService.saveAttempt', () => {
  test('maps the feedback object onto aiFeedback fields, including mistake->correction mapping', async () => {
    const student = await createStudent();
    const feedback = {
      overallBand: 7,
      fluency: 6.5,
      vocabulary: 7,
      grammar: 6,
      pronunciation: 7.5,
      overallFeedback: 'Good performance overall.',
      todaysFocus: 'Work on subject-verb agreement.',
      strengths: ['Clear pronunciation'],
      mistakes: [
        { original: 'He go to school', corrected: 'He goes to school', reason: 'Subject-verb agreement' },
      ],
      improvements: ['Use more linking words'],
    };

    const { attemptId } = await speakingService.saveAttempt(student, {
      questionId: null, topic: 'Travel', part: 2,
      questionText: 'Describe a memorable trip.', transcript: 'He go to school yesterday for a trip',
      duration: 45, feedback,
    });

    expect(attemptId).not.toBeNull();
    const saved = await SpeakingAttempt.findOne({ userId: student._id }).lean();
    expect(saved).not.toBeNull();
    expect(saved.status).toBe('analyzed');
    expect(saved.aiFeedback.overallBand).toBe(7);
    expect(saved.aiFeedback.fluency).toBe(6.5);
    expect(saved.aiFeedback.overallFeedback).toBe('Good performance overall.');
    expect(saved.aiFeedback.todaysFocus).toBe('Work on subject-verb agreement.');
    // Stage 1 no longer generates a corrected version — stays empty on save.
    expect(saved.aiFeedback.correctedVersion).toBe('');
    expect(saved.aiFeedback.strengths).toEqual(['Clear pronunciation']);
    expect(saved.aiFeedback.suggestions).toEqual(['Use more linking words']);
    // corrections is a subdocument array (not {_id:false}), so each entry
    // carries a Mongo-assigned _id alongside the mapped fields.
    expect(saved.aiFeedback.corrections).toEqual([
      expect.objectContaining({ original: 'He go to school', corrected: 'He goes to school', explanation: 'Subject-verb agreement' }),
    ]);
  });

  test('coerces object-shaped strengths/improvements to plain strings instead of "[object Object]"', async () => {
    // Regression test: the AI occasionally returns {"phrase":..,"reason":..}
    // instead of a plain string for strengths/improvements (the prompt's
    // "quoting a specific word/phrase" wording reads similarly to the
    // structured mistakes/vocabUpgrades rules). The frontend renders these
    // with a bare `${s}`, so an un-coerced object silently rendered as the
    // literal text "[object Object]" in the student UI.
    const student = await createStudent();
    const feedback = {
      overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      overallFeedback: 'ok', todaysFocus: 'ok',
      strengths: [
        { phrase: "Used 'largely because' correctly", reason: 'adds reasoning' },
        'Already a plain string',
      ],
      mistakes: [],
      improvements: [{ suggestion: 'Use more linking words' }],
    };

    await speakingService.saveAttempt(student, {
      questionId: null, topic: 'Travel', part: 2,
      questionText: 'Describe a memorable trip.', transcript: 'Some transcript',
      duration: 45, feedback,
    });

    const saved = await SpeakingAttempt.findOne({ userId: student._id }).lean();
    expect(saved.aiFeedback.strengths).toEqual([
      "Used 'largely because' correctly", 'Already a plain string',
    ]);
    expect(saved.aiFeedback.suggestions).toEqual(['Use more linking words']);
  });

  test('never throws even when persistence fails (invalid part enum) — resolves null', async () => {
    const student = await createStudent();
    const feedback = { overallBand: 5, mistakes: [], strengths: [], improvements: [] };

    const result = await speakingService.saveAttempt(student, {
      questionId: null, topic: 'Travel', part: 99, // not in enum [1,2,3] -> save() validation fails
      questionText: 'Q', transcript: 'T', duration: 10, feedback,
    });
    expect(result.attemptId).toBeNull();
    expect(result.newlyUnlocked).toEqual([]);

    const count = await SpeakingAttempt.countDocuments({ userId: student._id });
    expect(count).toBe(0); // the failed save left nothing behind
  });
});

describe('speakingService pending attempt flow', () => {
  // Regression coverage for the bug where a Part 2/3 submission that hit
  // Gemini's JSON-truncation retry (or failed outright) never appeared in
  // admin/student history at all — analyze() used to call gradeSpeaking()
  // and only ever save an attempt AFTER it succeeded.
  test('createPendingAttempt persists immediately with status pending, before any feedback exists', async () => {
    const student = await createStudent();
    const pendingId = await speakingService.createPendingAttempt(student._id, {
      questionId: null, topic: 'Travel', part: 2,
      questionText: 'Describe a memorable trip.', transcript: 'Some long part 2 transcript...',
      duration: 90,
    });

    expect(pendingId).not.toBeNull();
    const saved = await SpeakingAttempt.findById(pendingId).lean();
    expect(saved.status).toBe('pending');
    expect(saved.transcript).toBe('Some long part 2 transcript...');
    expect(saved.aiFeedback.overallBand).toBe(0);
  });

  test('finalizeAttempt fills in feedback and flips status to analyzed on the SAME document', async () => {
    const student = await createStudent();
    const pendingId = await speakingService.createPendingAttempt(student._id, {
      questionId: null, topic: 'Travel', part: 2,
      questionText: 'Describe a memorable trip.', transcript: 'transcript', duration: 90,
    });

    const { attemptId: finalId } = await speakingService.finalizeAttempt(pendingId, {
      overallBand: 6.5, fluency: 6, vocabulary: 7, grammar: 6, pronunciation: 6.5,
      overallFeedback: 'Solid attempt.', strengths: ['Good range'], mistakes: [], improvements: [],
    });

    expect(String(finalId)).toBe(String(pendingId));
    const count = await SpeakingAttempt.countDocuments({ userId: student._id });
    expect(count).toBe(1); // finalize updates in place, does not create a second row

    const saved = await SpeakingAttempt.findById(pendingId).lean();
    expect(saved.status).toBe('analyzed');
    expect(saved.aiFeedback.overallBand).toBe(6.5);
    expect(saved.aiFeedback.overallFeedback).toBe('Solid attempt.');
  });

  test('markAttemptError flips a pending attempt to error instead of leaving/deleting it', async () => {
    const student = await createStudent();
    const pendingId = await speakingService.createPendingAttempt(student._id, {
      questionId: null, topic: 'Travel', part: 2,
      questionText: 'Describe a memorable trip.', transcript: 'transcript', duration: 90,
    });

    await speakingService.markAttemptError(pendingId);

    const saved = await SpeakingAttempt.findById(pendingId).lean();
    expect(saved.status).toBe('error');
    expect(saved.transcript).toBe('transcript'); // the student's answer is not lost
  });
});

describe('speakingService.gradeSpeaking', () => {
  const ORIGINAL_GROQ_KEY = process.env.GROQ_API_KEY;
  const ORIGINAL_MISTRAL_KEY = process.env.MISTRAL_API_KEY;
  beforeEach(() => { delete process.env.MISTRAL_API_KEY; }); // opt-in; off unless a test sets it
  afterEach(() => {
    jest.clearAllMocks();
    if (ORIGINAL_GROQ_KEY === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = ORIGINAL_GROQ_KEY;
    if (ORIGINAL_MISTRAL_KEY === undefined) delete process.env.MISTRAL_API_KEY;
    else process.env.MISTRAL_API_KEY = ORIGINAL_MISTRAL_KEY;
  });

  test('recomputes overallBand as the rounded average of the 4 sub-scores, ignoring a divergent self-reported value', async () => {
    // Gemini reports overallBand: 0 despite valid, non-zero sub-scores —
    // exactly the "band 0.0 despite a real grade" bug from the audit.
    geminiService.checkSpeaking.mockResolvedValue({
      overallBand: 0, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      overallFeedback: 'ok', strengths: [], mistakes: [], improvements: [],
    });
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1);
    expect(result.overallBand).toBe(6);
  });

  test('rounds a mixed average to the nearest 0.5 (same convention as Writing grading)', async () => {
    geminiService.checkSpeaking.mockResolvedValue({
      overallBand: 9, fluency: 6, vocabulary: 7, grammar: 6, pronunciation: 6.5, // avg 6.375 -> 6.5
      overallFeedback: '', strengths: [], mistakes: [], improvements: [],
    });
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1);
    expect(result.overallBand).toBe(6.5);
  });

  test('passes the audio part through to Gemini and flags pronunciationFromAudio', async () => {
    geminiService.checkSpeaking.mockResolvedValue({
      overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      overallFeedback: '', strengths: [], mistakes: [], improvements: [],
    });
    const audio = { data: 'YmFzZTY0', mimeType: 'video/webm' };
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1, audio);
    expect(geminiService.checkSpeaking).toHaveBeenCalledWith('Q', 'transcript', 1, audio, 0);
    expect(result.pronunciationFromAudio).toBe(true);
  });

  test('pronunciationFromAudio is false when audio was provided but grading fell back to Groq (no audio input)', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    geminiService.checkSpeaking.mockRejectedValue(new Error('gemini down'));
    groqService.checkSpeakingGroq.mockResolvedValue({
      overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      overallFeedback: 'from groq', strengths: [], mistakes: [], improvements: [],
    });
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1, { data: 'x', mimeType: 'video/webm' });
    expect(result.overallFeedback).toBe('from groq');
    expect(result.pronunciationFromAudio).toBe(false);
  });

  test('pronunciationFromAudio is false for a transcript-only grade', async () => {
    geminiService.checkSpeaking.mockResolvedValue({
      overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      overallFeedback: '', strengths: [], mistakes: [], improvements: [],
    });
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1);
    expect(result.pronunciationFromAudio).toBe(false);
  });

  test('normalizeAudioForGemini maps browser mimetypes to Gemini-friendly ones', () => {
    const buf = Buffer.from('hello');
    expect(speakingService.normalizeAudioForGemini(buf, 'audio/webm;codecs=opus').mimeType).toBe('video/webm');
    expect(speakingService.normalizeAudioForGemini(buf, 'audio/ogg;codecs=opus').mimeType).toBe('audio/ogg');
    expect(speakingService.normalizeAudioForGemini(buf, 'audio/mp4').mimeType).toBe('video/mp4');
    expect(speakingService.normalizeAudioForGemini(buf, 'audio/wav').mimeType).toBe('audio/wav');
    expect(speakingService.normalizeAudioForGemini(buf, 'audio/mpeg').mimeType).toBe('audio/mp3');
    expect(speakingService.normalizeAudioForGemini(buf, 'weird/thing').mimeType).toBe('video/webm');
    expect(speakingService.normalizeAudioForGemini(null, 'audio/webm')).toBeNull();
    expect(speakingService.normalizeAudioForGemini(Buffer.alloc(0), 'audio/webm')).toBeNull();
    expect(speakingService.normalizeAudioForGemini(buf, 'audio/webm').data).toBe(buf.toString('base64'));
  });

  test('Mistral is tried before Groq on a Gemini failure, and can still report audio was heard', async () => {
    process.env.MISTRAL_API_KEY = 'test-key';
    process.env.GROQ_API_KEY = 'test-key';
    geminiService.checkSpeaking.mockRejectedValue(new Error('gemini down'));
    mistralService.checkSpeakingMistral.mockResolvedValue({
      overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      overallFeedback: 'from mistral', strengths: [], mistakes: [], improvements: [],
      _heardAudio: true,
    });
    const audio = { data: 'x', mimeType: 'audio/ogg' };
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1, audio);

    expect(mistralService.checkSpeakingMistral).toHaveBeenCalledWith('Q', 'transcript', 1, audio, 0);
    expect(groqService.checkSpeakingGroq).not.toHaveBeenCalled();
    expect(result.overallFeedback).toBe('from mistral');
    expect(result.pronunciationFromAudio).toBe(true);
  });

  test('falls through Mistral to Groq when Mistral also fails', async () => {
    process.env.MISTRAL_API_KEY = 'test-key';
    process.env.GROQ_API_KEY = 'test-key';
    geminiService.checkSpeaking.mockRejectedValue(new Error('gemini down'));
    mistralService.checkSpeakingMistral.mockRejectedValue(new Error('mistral down'));
    groqService.checkSpeakingGroq.mockResolvedValue({
      overallBand: 5, fluency: 5, vocabulary: 5, grammar: 5, pronunciation: 5,
      overallFeedback: 'from groq', strengths: [], mistakes: [], improvements: [],
    });
    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1, { data: 'x', mimeType: 'audio/ogg' });
    expect(result.overallFeedback).toBe('from groq');
    expect(result.pronunciationFromAudio).toBe(false); // Groq never hears audio
  });

  test('Mistral is skipped entirely when MISTRAL_API_KEY is unset', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    geminiService.checkSpeaking.mockRejectedValue(new Error('gemini down'));
    groqService.checkSpeakingGroq.mockResolvedValue({
      overallBand: 5, fluency: 5, vocabulary: 5, grammar: 5, pronunciation: 5,
      overallFeedback: 'from groq', strengths: [], mistakes: [], improvements: [],
    });
    await speakingService.gradeSpeaking('Q', 'transcript', 1);
    expect(mistralService.checkSpeakingMistral).not.toHaveBeenCalled();
    expect(groqService.checkSpeakingGroq).toHaveBeenCalled();
  });

  test('falls back to Groq on a plain (non-overloaded) Gemini error when GROQ_API_KEY is set', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    const plainErr = new Error('Malformed JSON response');
    geminiService.checkSpeaking.mockRejectedValue(plainErr);
    groqService.checkSpeakingGroq.mockResolvedValue({
      overallBand: 0, fluency: 7, vocabulary: 7, grammar: 7, pronunciation: 7,
      overallFeedback: 'from groq', strengths: [], mistakes: [], improvements: [],
    });

    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1);
    expect(groqService.checkSpeakingGroq).toHaveBeenCalled();
    expect(result.overallFeedback).toBe('from groq');
    expect(result.overallBand).toBe(7); // recomputed after the fallback result too
  });

  test('falls back to Groq on an isOverloaded Gemini error (existing behavior preserved)', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    const overloadedErr = new Error('AI đang quá tải');
    overloadedErr.isOverloaded = true;
    geminiService.checkSpeaking.mockRejectedValue(overloadedErr);
    groqService.checkSpeakingGroq.mockResolvedValue({
      overallBand: 5, fluency: 5, vocabulary: 5, grammar: 5, pronunciation: 5,
      overallFeedback: 'from groq', strengths: [], mistakes: [], improvements: [],
    });

    const result = await speakingService.gradeSpeaking('Q', 'transcript', 1);
    expect(groqService.checkSpeakingGroq).toHaveBeenCalled();
    expect(result.overallBand).toBe(5);
  });

  test('propagates the original Gemini error when GROQ_API_KEY is not set (no fallback attempted)', async () => {
    delete process.env.GROQ_API_KEY;
    const plainErr = new Error('Malformed JSON response');
    geminiService.checkSpeaking.mockRejectedValue(plainErr);

    await expect(speakingService.gradeSpeaking('Q', 'transcript', 1)).rejects.toThrow('Malformed JSON response');
    expect(groqService.checkSpeakingGroq).not.toHaveBeenCalled();
  });

  test('propagates the ORIGINAL Gemini error (not the Groq one) when Groq fallback also fails', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    geminiService.checkSpeaking.mockRejectedValue(new Error('Gemini failed'));
    groqService.checkSpeakingGroq.mockRejectedValue(new Error('Groq also failed'));

    await expect(speakingService.gradeSpeaking('Q', 'transcript', 1)).rejects.toThrow('Gemini failed');
  });
});

describe('speakingService.gradeSpeaking — speaking-v2 analysis', () => {
  const T = 'I usually go jogging in the park near my house because it helps me clear my head after work.';
  const crit = (band, extra = {}) => ({
    band, descriptorMatch: ['Able to keep going'], strengths: ['Trả lời trực tiếp'], weaknesses: [],
    evidence: [{ studentQuote: 'it helps me clear my head', feature: 'idiomatic language', evaluation: 'Tự nhiên', positive: true }],
    limitations: [], rangeLevel: 'moderate', accuracyLevel: 'high', flexibilityLevel: 'moderate', appropriacyLevel: 'high',
    feedback: 'Giải thích band.', nextStep: 'Bước tiếp.', ...extra,
  });
  const v2 = (overrides = {}) => ({
    noGenuineAnswer: false,
    criteria: {
      fluencyCoherence: crit(6), lexicalResource: crit(6.5), grammaticalRangeAccuracy: crit(6),
      pronunciation: { ...crit(7), assessable: true },
    },
    overallFeedback: 'Ổn.', priorityImprovements: ['A', 'B', 'C'], memorisedLanguage: [], partAnalysis: [],
    ...overrides,
  });
  const ORIGINAL_GROQ_KEY = process.env.GROQ_API_KEY;
  afterEach(() => {
    jest.clearAllMocks();
    if (ORIGINAL_GROQ_KEY === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = ORIGINAL_GROQ_KEY;
  });

  test('transcript-only: pronunciation is NOT assessed (null) and the overall is the provisional mean of 3', async () => {
    geminiService.checkSpeaking.mockResolvedValue(v2());
    const fb = await speakingService.gradeSpeaking('Q', T, 1);
    expect(fb.scoringVersion).toBe('speaking-v2');
    expect(fb.pronunciation).toBeNull();
    expect(fb.pronunciationFromAudio).toBe(false);
    expect(fb.provisional).toBe(true);
    expect(fb.overallBand).toBe(6); // (6 + 6.5 + 6) / 3 = 6.17 → 6
  });

  test('with the recording heard: pronunciation assessed, overall is the mean of 4', async () => {
    geminiService.checkSpeaking.mockResolvedValue(v2());
    const fb = await speakingService.gradeSpeaking('Q', T, 1, { data: 'eA==', mimeType: 'video/webm' });
    expect(fb.pronunciation).toBe(7);
    expect(fb.pronunciationFromAudio).toBe(true);
    expect(fb.provisional).toBe(false);
    expect(fb.overallBand).toBe(6.5); // 25.5 / 4 = 6.375 → 6.5
  });

  test('an unusable v2 analysis from Gemini (core band missing) falls through to the next engine', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    const broken = v2();
    broken.criteria.lexicalResource.band = null;
    geminiService.checkSpeaking.mockResolvedValue(broken);
    groqService.checkSpeakingGroq.mockResolvedValue(v2());
    const fb = await speakingService.gradeSpeaking('Q', T, 1);
    expect(groqService.checkSpeakingGroq).toHaveBeenCalledTimes(1);
    expect(fb.vocabulary).toBe(6.5);
  });

  test('the persisted attempt keeps the detailed criteria, null pronunciation and the scoring version', async () => {
    geminiService.checkSpeaking.mockResolvedValue(v2());
    const fb = await speakingService.gradeSpeaking('Q', T, 1);
    const user = await createStudent();
    const { attemptId } = await speakingService.saveAttempt(user, { part: 1, questionText: 'Q', transcript: T, duration: 30, feedback: fb });
    const saved = await SpeakingAttempt.findById(attemptId).lean();
    expect(saved.aiFeedback.scoringVersion).toBe('speaking-v2');
    expect(saved.aiFeedback.pronunciation).toBeNull();
    expect(saved.aiFeedback.provisional).toBe(true);
    expect(saved.aiFeedback.criteria.lexicalResource.evidence[0].studentQuote).toBe('it helps me clear my head');
    expect(saved.aiFeedback.priorityImprovements).toEqual(['A', 'B', 'C']);
  });

  // Android Chrome: MediaRecorder + SpeechRecognition share the mic and the
  // uploaded audio comes back silent while the transcript has the answer.
  const silent = () => v2({
    noGenuineAnswer: true,
    criteria: {
      fluencyCoherence: crit(0, { evidence: [], strengths: [] }), lexicalResource: crit(0, { evidence: [], strengths: [] }),
      grammaticalRangeAccuracy: crit(0, { evidence: [], strengths: [] }), pronunciation: { ...crit(0, { evidence: [], strengths: [] }), assessable: true },
    },
  });

  test('silent audio + a real transcript: re-grades transcript-only instead of "no genuine answer"', async () => {
    geminiService.checkSpeaking.mockResolvedValueOnce(silent()).mockResolvedValueOnce(v2());
    const fb = await speakingService.gradeSpeaking('Q', T, 1, { data: 'eA==', mimeType: 'video/webm' });
    expect(geminiService.checkSpeaking).toHaveBeenCalledTimes(2);
    expect(geminiService.checkSpeaking.mock.calls[1][3]).toBeNull(); // 2nd call has no audio
    expect(fb.noGenuineAnswer).toBe(false);
    expect(fb.audioUnusable).toBe(true);
    expect(fb.pronunciation).toBeNull();
    expect(fb.overallBand).toBe(6);
  });

  test('silent audio + a real transcript, re-grade fails: throws instead of reporting "no genuine answer"', async () => {
    geminiService.checkSpeaking.mockResolvedValueOnce(silent()).mockRejectedValueOnce(new Error('Gemini overloaded'));
    await expect(speakingService.gradeSpeaking('Q', T, 1, { data: 'eA==', mimeType: 'video/webm' }))
      .rejects.toThrow('Gemini overloaded');
  });

  test('silent audio and no transcript: stays "no genuine answer", no re-grade', async () => {
    geminiService.checkSpeaking.mockResolvedValue(silent());
    const fb = await speakingService.gradeSpeaking('Q', '', 1, { data: 'eA==', mimeType: 'video/webm' });
    expect(geminiService.checkSpeaking).toHaveBeenCalledTimes(1);
    expect(fb.noGenuineAnswer).toBe(true);
  });

  test('Gemini fails on an audio-only (no transcript) webm answer: fallbacks that cannot hear it are skipped', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    process.env.MISTRAL_API_KEY = 'test-key';
    geminiService.checkSpeaking.mockRejectedValue(new Error('Gemini overloaded'));
    groqService.checkSpeakingGroq.mockResolvedValue(silent());
    mistralService.checkSpeakingMistral.mockResolvedValue(silent());
    await expect(speakingService.gradeSpeaking('Q', '', 1, { data: 'eA==', mimeType: 'video/webm' }))
      .rejects.toThrow('Gemini overloaded');
    expect(groqService.checkSpeakingGroq).not.toHaveBeenCalled();
    expect(mistralService.checkSpeakingMistral).not.toHaveBeenCalled();
    delete process.env.MISTRAL_API_KEY;
  });

  describe('Gemini Flash-Lite + Whisper fallbacks', () => {
    const webm = { data: 'eA==', mimeType: 'video/webm' };
    const WHISPER = 'Well I usually go jogging in the park because it helps me relax.';
    afterEach(() => {
      geminiService.checkSpeakingLite.mockReset();
      groqService.transcribeSpeechGroq.mockReset();
      groqService.checkSpeakingGroq.mockReset();
    });

    test('2.5 Flash fails → Flash-Lite grades it, still hearing the recording; Groq untouched', async () => {
      process.env.GROQ_API_KEY = 'test-key';
      geminiService.checkSpeaking.mockRejectedValue(new Error('429 quota'));
      geminiService.checkSpeakingLite.mockResolvedValue(v2());
      const fb = await speakingService.gradeSpeaking('Q', T, 1, webm);
      expect(geminiService.checkSpeakingLite).toHaveBeenCalledWith('Q', T, 1, webm, 0);
      expect(groqService.checkSpeakingGroq).not.toHaveBeenCalled();
      expect(fb.pronunciation).toBe(7);
      expect(fb.pronunciationFromAudio).toBe(true);
    });

    test('an unusable analysis from Flash-Lite falls through to Groq', async () => {
      process.env.GROQ_API_KEY = 'test-key';
      const broken = v2();
      broken.criteria.fluencyCoherence.band = null;
      geminiService.checkSpeaking.mockRejectedValue(new Error('429 quota'));
      geminiService.checkSpeakingLite.mockResolvedValue(broken);
      groqService.checkSpeakingGroq.mockResolvedValue(v2());
      const fb = await speakingService.gradeSpeaking('Q', T, 1);
      expect(groqService.checkSpeakingGroq).toHaveBeenCalledTimes(1);
      expect(fb.fluency).toBe(6);
    });

    test('both Gemini models fail on an answer with no transcript → Whisper transcript is graded by Groq', async () => {
      process.env.GROQ_API_KEY = 'test-key';
      geminiService.checkSpeaking.mockRejectedValue(new Error('429 quota'));
      geminiService.checkSpeakingLite.mockRejectedValue(new Error('503 overloaded'));
      groqService.transcribeSpeechGroq.mockResolvedValue(WHISPER);
      const graded = v2();
      graded.criteria.lexicalResource.evidence[0].studentQuote = 'it helps me relax';
      groqService.checkSpeakingGroq.mockResolvedValue(graded);
      const fb = await speakingService.gradeSpeaking('Q', '', 1, webm);
      expect(groqService.transcribeSpeechGroq).toHaveBeenCalledWith(webm);
      expect(fb.transcript).toBe(WHISPER); // shown to and saved for the student
      expect(groqService.checkSpeakingGroq).toHaveBeenCalledWith('Q', WHISPER, 1, webm, 0);
      expect(fb.noGenuineAnswer).toBe(false);
      expect(fb.pronunciation).toBeNull(); // Groq never heard the recording
      expect(fb.pronunciationFromAudio).toBe(false);
    });

    test('Whisper is not called when the browser already sent a real transcript', async () => {
      process.env.GROQ_API_KEY = 'test-key';
      geminiService.checkSpeaking.mockRejectedValue(new Error('429 quota'));
      geminiService.checkSpeakingLite.mockRejectedValue(new Error('503 overloaded'));
      groqService.checkSpeakingGroq.mockResolvedValue(v2());
      await speakingService.gradeSpeaking('Q', T, 1, webm);
      expect(groqService.transcribeSpeechGroq).not.toHaveBeenCalled();
      expect(groqService.checkSpeakingGroq).toHaveBeenCalledWith('Q', T, 1, webm, 0);
    });

    test('a near-empty Whisper result (silence → "Thank you.") is discarded: original Gemini error re-thrown', async () => {
      process.env.GROQ_API_KEY = 'test-key';
      geminiService.checkSpeaking.mockRejectedValue(new Error('Gemini overloaded'));
      geminiService.checkSpeakingLite.mockRejectedValue(new Error('lite overloaded'));
      groqService.transcribeSpeechGroq.mockResolvedValue('Thank you.');
      await expect(speakingService.gradeSpeaking('Q', '', 1, webm)).rejects.toThrow('Gemini overloaded');
      expect(groqService.checkSpeakingGroq).not.toHaveBeenCalled();
    });
  });

  test('question lines alone do not count as a transcript worth re-grading', async () => {
    geminiService.checkSpeaking.mockResolvedValue(silent());
    const fb = await speakingService.gradeSpeaking('Q', 'Q1 (Part 1): Why do you study English at school?\nA1: ', 1, { data: 'eA==', mimeType: 'video/webm' });
    expect(geminiService.checkSpeaking).toHaveBeenCalledTimes(1);
    expect(fb.noGenuineAnswer).toBe(true);
  });
});

describe('speakingService.getSampleAnswer', () => {
  afterEach(() => jest.clearAllMocks());

  test('serves a cached sampleAnswer with zero Gemini calls', async () => {
    const q = await createSpeakingQuestion({ sampleAnswer: 'Already cached answer.' });
    const result = await speakingService.getSampleAnswer(q._id.toString(), q.question, q.part, '');
    expect(result.sampleAnswer).toBe('Already cached answer.');
    expect(geminiService.generateSampleAnswer).not.toHaveBeenCalled();
  });

  test('generates and caches sampleAnswer + vocab together on a cache miss', async () => {
    const q = await createSpeakingQuestion({ sampleAnswer: '' });
    geminiService.generateSampleAnswer.mockResolvedValue({
      sampleAnswer: 'Fresh answer.', vocab: ['strike a balance', 'take a keen interest'],
    });

    const result = await speakingService.getSampleAnswer(q._id.toString(), q.question, q.part, '');
    expect(result.sampleAnswer).toBe('Fresh answer.');

    const SpeakingQuestion = require('../../../models/SpeakingQuestion');
    const saved = await waitFor(async () => {
      const doc = await SpeakingQuestion.findById(q._id).lean();
      return doc.sampleAnswer ? doc : null;
    });
    expect(saved.sampleAnswer).toBe('Fresh answer.');
    expect(saved.hints.vocab).toEqual(['strike a balance', 'take a keen interest']);
  });
});

describe('speakingService.getSpeakingHints', () => {
  afterEach(() => jest.clearAllMocks());

  test('serves cached hints.vocab with zero AI calls when already cached', async () => {
    const q = await createSpeakingQuestion({
      sampleAnswer: 'Cached sample.',
      hints: { vocab: ['a great way to unwind'] },
    });
    const result = await speakingService.getSpeakingHints(q._id.toString(), q.question, q.part, '');
    expect(result.hints.vocab).toEqual(['a great way to unwind']);
    expect(geminiService.generateSampleAnswer).not.toHaveBeenCalled();
  });

  test('never needs a separate hints-extraction AI call — vocab rides on the sample generation', async () => {
    const q = await createSpeakingQuestion({ sampleAnswer: '' });
    geminiService.generateSampleAnswer.mockResolvedValue({
      sampleAnswer: 'Freshly generated sample.', vocab: ['make a lasting impression'],
    });

    const result = await speakingService.getSpeakingHints(q._id.toString(), q.question, q.part, '');
    expect(result.hints.vocab).toEqual(['make a lasting impression']);
    expect(geminiService.generateSampleAnswer).toHaveBeenCalledTimes(1);

    const SpeakingQuestion = require('../../../models/SpeakingQuestion');
    const saved = await waitFor(async () => {
      const doc = await SpeakingQuestion.findById(q._id).lean();
      return doc.sampleAnswer ? doc : null;
    });
    expect(saved.hints.vocab).toEqual(['make a lasting impression']);
    expect(saved.sampleAnswer).toBe('Freshly generated sample.'); // no sampleAnswer was cached yet, so this regen's is kept
  });

  test('self-heals a legacy question that has a cached sampleAnswer but no vocab yet, without overwriting the existing sampleAnswer', async () => {
    const q = await createSpeakingQuestion({ sampleAnswer: 'Original curated answer.', hints: { vocab: [] } });
    geminiService.generateSampleAnswer.mockResolvedValue({
      sampleAnswer: 'A different regenerated answer.', vocab: ['a specific time you did this'],
    });

    const result = await speakingService.getSpeakingHints(q._id.toString(), q.question, q.part, '');
    expect(result.hints.vocab).toEqual(['a specific time you did this']);

    const SpeakingQuestion = require('../../../models/SpeakingQuestion');
    const saved = await waitFor(async () => {
      const doc = await SpeakingQuestion.findById(q._id).lean();
      return doc.hints.vocab.length ? doc : null;
    });
    expect(saved.sampleAnswer).toBe('Original curated answer.'); // untouched — never clobbered
    expect(saved.hints.vocab).toEqual(['a specific time you did this']);
  });

  test('falls back to Groq for vocab generation on a plain Gemini error', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    const q = await createSpeakingQuestion({ sampleAnswer: '' });
    geminiService.generateSampleAnswer.mockRejectedValue(new Error('Gemini failed'));
    groqService.generateSampleAnswerGroq.mockResolvedValue({
      sampleAnswer: 'From groq.', vocab: ['from groq vocab'],
    });

    const result = await speakingService.getSpeakingHints(q._id.toString(), q.question, q.part, '');
    expect(result.hints.vocab).toEqual(['from groq vocab']);
    expect(groqService.generateSampleAnswerGroq).toHaveBeenCalled();
  });
});

describe('speakingService.retryGrading', () => {
  afterEach(() => jest.clearAllMocks());

  test('returns not_found for a nonexistent attempt or one belonging to a different user', async () => {
    const student = await createStudent();
    const other = await createStudent();
    const attempt = await SpeakingAttempt.create({ userId: other._id, part: 1, question: 'Q', transcript: 't', status: 'error' });

    const result = await speakingService.retryGrading(attempt._id, student);
    expect(result.status).toBe('not_found');
  });

  test('refuses to re-grade an already-analyzed attempt', async () => {
    const student = await createStudent();
    const attempt = await SpeakingAttempt.create({
      userId: student._id, part: 1, question: 'Q', transcript: 't', status: 'analyzed',
      aiFeedback: { overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6 },
    });

    const result = await speakingService.retryGrading(attempt._id, student);
    expect(result.status).toBe('already_analyzed');
    expect(geminiService.checkSpeaking).not.toHaveBeenCalled();
  });

  test('re-grades a pending/error attempt against its own stored transcript and finalizes it', async () => {
    process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || 'test-key';
    const student = await createStudent();
    const attempt = await SpeakingAttempt.create({
      userId: student._id, part: 2, question: 'Describe a trip.', transcript: 'my stored transcript', status: 'error',
    });
    geminiService.checkSpeaking.mockResolvedValue({
      overallBand: 0, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6,
      // A real grade has content — all-empty lists mean "no genuine answer",
      // which retryGrading leaves as an error (see the no_answer test).
      overallFeedback: 'retried ok', strengths: ['Clear structure'], mistakes: [], improvements: [],
    });

    const result = await speakingService.retryGrading(attempt._id, student);
    expect(result.status).toBe('ok');
    // 4th arg is the optional audio (null on a stored-transcript re-grade); 5th is the stored duration.
    expect(geminiService.checkSpeaking).toHaveBeenCalledWith('Describe a trip.', 'my stored transcript', 2, null, 0);

    const saved = await SpeakingAttempt.findById(attempt._id).lean();
    expect(saved.status).toBe('analyzed');
    expect(saved.aiFeedback.overallBand).toBe(6);
  });

  test('marks the attempt error again (not deleted) when the re-grade also fails', async () => {
    delete process.env.GROQ_API_KEY;
    const student = await createStudent();
    const attempt = await SpeakingAttempt.create({
      userId: student._id, part: 1, question: 'Q', transcript: 't', status: 'pending',
    });
    geminiService.checkSpeaking.mockRejectedValue(new Error('still failing'));

    await expect(speakingService.retryGrading(attempt._id, student)).rejects.toThrow('still failing');

    const saved = await SpeakingAttempt.findById(attempt._id).lean();
    expect(saved.status).toBe('error');
  });
});

describe('speakingService.getHistory', () => {
  test('returns only the requesting user\'s attempts, most recent first', async () => {
    const student = await createStudent();
    const other = await createStudent();

    await SpeakingAttempt.create({ userId: other._id, part: 1, question: 'Other', transcript: 't' });
    const first = await SpeakingAttempt.create({ userId: student._id, part: 1, question: 'First', transcript: 't' });
    await new Promise(r => setTimeout(r, 5));
    const second = await SpeakingAttempt.create({ userId: student._id, part: 1, question: 'Second', transcript: 't' });

    const { attempts, total } = await speakingService.getHistory(student._id);
    expect(attempts.length).toBe(2);
    expect(attempts[0]._id.toString()).toBe(second._id.toString());
    expect(attempts[1]._id.toString()).toBe(first._id.toString());
    expect(total).toBe(2);
  });

  // Regression coverage for BUG-013 (2026-08-27 audit): same fix as
  // reading/listening — an honest total independent of the requested limit.
  test('getHistory() reports an honest total independent of the limit', async () => {
    const student = await createStudent();
    for (let i = 0; i < 4; i++) {
      await SpeakingAttempt.create({ userId: student._id, part: 1, question: `Q${i}`, transcript: 't' });
    }

    const page = await speakingService.getHistory(student._id, 2);
    expect(page.attempts).toHaveLength(2);
    expect(page.total).toBe(4);
  });
});

describe('speakingService.listMaterials / getMaterialFilters', () => {
  async function seedMaterials() {
    await SpeakingMaterial.create([
      { title: 'M1', quarter: 'Q1 2025', topic: 'Environment', pdfUrl: 'a.pdf' },
      { title: 'M2', quarter: 'Q2 2025', topic: 'Technology', pdfUrl: 'b.pdf' },
      { title: 'M3', quarter: 'Q1 2025', topic: 'Technology', pdfUrl: 'c.pdf' },
    ]);
  }

  test('listMaterials filters by quarter/topic, "all" means no filter', async () => {
    await seedMaterials();
    const q1 = await speakingService.listMaterials({ quarter: 'Q1 2025', topic: 'all' });
    expect(q1.length).toBe(2);

    const techOnly = await speakingService.listMaterials({ quarter: 'all', topic: 'Technology' });
    expect(techOnly.length).toBe(2);

    const combined = await speakingService.listMaterials({ quarter: 'Q1 2025', topic: 'Technology' });
    expect(combined.length).toBe(1);
    expect(combined[0].title).toBe('M3');
  });

  test('getMaterialFilters returns distinct quarters (desc) and topics (asc)', async () => {
    await seedMaterials();
    const filters = await speakingService.getMaterialFilters();
    expect(filters.quarters).toEqual(['Q2 2025', 'Q1 2025']);
    expect(filters.topics).toEqual(['Environment', 'Technology']);
  });
});
