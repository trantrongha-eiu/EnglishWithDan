// Course writing is graded to the same standard as standalone essays
// (2026-12-31: every course answer was coming back 8.0–9.0).
jest.mock('../../../services/geminiService');
const { buildAiPrompt, normalizeAiResult, buildExternalPrompt } = require('../../../services/wt1GradingService');
const { SHARED_DESCRIPTORS } = require('../../../utils/ieltsWritingRubric');

const nine = { scores: { taskAchievement: 9, coherence: 9, lexical: 9, grammar: 9 }, overallBand: 9 };
const ex = (type, extra = {}) => ({ type, title: 'T', instruction: 'Write.', rubric: {}, ...extra });
const words = (n) => ['word '.repeat(n).trim() + '.'];

test('every writing type carries the shared band descriptors, also in the external prompt', () => {
  for (const type of ['sentence_writing', 'paragraph_writing', 'full_task1']) {
    expect(buildAiPrompt(ex(type), words(160))).toContain(SHARED_DESCRIPTORS);
  }
  expect(buildExternalPrompt(ex('full_task1'), words(160))).toContain('No overview anywhere in the essay');
});

test('only full essays get the Task Achievement caps; length follows the answer', () => {
  expect(buildAiPrompt(ex('paragraph_writing'), words(60))).not.toContain('MANDATORY PENALTIES');
  expect(buildAiPrompt(ex('full_task1'), words(100))).toContain('this essay: 100 words');
  expect(buildAiPrompt(ex('full_task1'), words(160))).toContain('MEETS the 150-word minimum');
  expect(buildAiPrompt(ex('full_task1'), words(160))).not.toContain('DATA ACCURACY');
  expect(buildAiPrompt(ex('full_task1', { stimulus: { rows: [['a', '1']] } }), words(160))).toContain('DATA ACCURACY');
});

test('separate sentences are capped at 7.0', () => {
  const r = normalizeAiResult(nine, 'gemini', ex('sentence_writing'), words(50));
  expect(r.bandEstimate).toBe(7);
  expect(r.scores.grammar).toBe(7);
  expect(normalizeAiResult({ overallBand: 9 }, 'gemini', ex('sentence_writing')).bandEstimate).toBe(7);
  expect(normalizeAiResult(nine, 'gemini', ex('paragraph_writing'), words(50)).bandEstimate).toBe(9);
});

test('a full essay under 150 words: Task Achievement at most 5', () => {
  expect(normalizeAiResult(nine, 'gemini', ex('full_task1'), words(100)).scores.taskAchievement).toBe(5);
  expect(normalizeAiResult(nine, 'gemini', ex('full_task1'), words(150)).scores.taskAchievement).toBe(9);
});

test('the band is the criteria mean rounded down, not the number the model gives', () => {
  const scores = { taskAchievement: 6, coherence: 6, lexical: 6, grammar: 5 };
  expect(normalizeAiResult({ scores, overallBand: 8 }).bandEstimate).toBe(5.5);
});
