const { sanitizeAnswerReviews, sanitizeCriteriaSummary, quoteFound } = require('../../../services/speakingSessionReview');

const session = [
  { n: 1, index: 0, transcript: 'I am currently live in a high-rise building.', hasAudio: true },
  { n: 3, index: 2, transcript: 'There are many skyscrapers companies near me.', hasAudio: false },
];

test('quoteFound ignores case and punctuation but needs whole words', () => {
  expect(quoteFound('I am currently live, here.', 'Currently LIVE')).toBe(true);
  expect(quoteFound('I am currently live here.', 'rently liv')).toBe(false);
  expect(quoteFound('anything', '')).toBe(false);
});

test('per-answer bands snapped, overall computed, edits verified against THAT answer', () => {
  const { reviews, droppedEdits } = sanitizeAnswerReviews([
    { n: 1, bands: { fluency: 6.3, lexical: '7', grammar: 6, pronunciation: 7.8 }, comment: '  Khá   tốt  ',
      edits: [
        { quote: 'am currently live', fix: 'currently live', type: 'error', note: 'thừa am' },
        { quote: 'skyscrapers companies', fix: 'x', type: 'error' }, // from answer 3, not 1
        { quote: 'am currently live', fix: 'dup' },                  // duplicate
        { quote: 'uh', fix: '' },                                     // filler — never an edit
      ] },
    { n: 'A3', bands: { fluency: 5, lexical: 5.5, grammar: 5, pronunciation: 9 },
      edits: [{ quote: 'skyscrapers companies', fix: 'skyscrapers and companies', type: 'Unnatural' }] },
    { n: 7, bands: { fluency: 9 } }, // not in the session
  ], session);

  expect(reviews).toHaveLength(2);
  expect(reviews[0]).toMatchObject({
    index: 0, n: 1, comment: 'Khá tốt',
    bands: { fluency: 6.5, vocabulary: 7, grammar: 6, pronunciation: 8 },
    edits: [{ quote: 'am currently live', fix: 'currently live', type: 'error', note: 'thừa am' }],
  });
  expect(reviews[0].overall).toBe(7);           // (6.5+7+6+8)/4 = 6.875 → 7
  expect(reviews[1].bands.pronunciation).toBeNull(); // no recording heard for A3
  expect(reviews[1].overall).toBe(5);           // (5+5.5+5)/3 = 5.17 → 5
  expect(reviews[1].edits[0].type).toBe('unnatural');
  expect(droppedEdits).toBe(1);
});

test('garbage in → empty, never throws', () => {
  expect(sanitizeAnswerReviews(null, session).reviews).toEqual([]);
  expect(sanitizeAnswerReviews([{ n: 1, bands: {} }], session).reviews).toEqual([]);
  expect(sanitizeCriteriaSummary('x')).toBeNull();
});

test('criteria summary: pronunciation only when heard, topicDevelopment only with Part 2/3', () => {
  const raw = {
    fluencyCoherence: { comment: 'Ổn', pauses: 6.4, linkers: 8, topicDevelopment: 7 },
    pronunciation: { comment: 'Rõ', clarity: 7, wordEndings: 6, stressIntonation: null },
    lexicalResource: { comment: '', range: 'n/a' },
  };
  expect(sanitizeCriteriaSummary(raw, { heardAudio: false, hasLongTurn: false })).toEqual({
    fluencyCoherence: { comment: 'Ổn', sub: { pauses: 6.5, linkers: 8 } },
  });
  expect(sanitizeCriteriaSummary(raw, { heardAudio: true, hasLongTurn: true })).toEqual({
    fluencyCoherence: { comment: 'Ổn', sub: { pauses: 6.5, linkers: 8, topicDevelopment: 7 } },
    pronunciation: { comment: 'Rõ', sub: { clarity: 7, wordEndings: 6 } },
  });
});
