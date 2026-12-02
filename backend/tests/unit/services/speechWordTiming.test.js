const t = require('../../../services/speechWordTiming');

const W = (list) => list.map(([word, start, end]) => ({ word, start, end }));

describe('toTokens', () => {
  test('keeps word + timings, drops malformed / out-of-order items', () => {
    const toks = t.toTokens([
      { word: ' Well,', start: 0, end: 0.3 },
      { word: '', start: 0.3, end: 0.4 },
      { word: 'I', start: 'x', end: 1 },
      { word: 'think', start: 0.5, end: 0.9 },
      { word: 'late', start: -3, end: -2 }, // clamped to 0 → far before the previous word
      { w: 'so.', s: 1.0, e: 1.234567 },     // already-built token shape
    ]);
    expect(toks).toEqual([
      { w: 'Well,', s: 0, e: 0.3 },
      { w: 'think', s: 0.5, e: 0.9 },
      { w: 'so.', s: 1, e: 1.23 },
    ]);
    expect(t.textOf(toks)).toBe('Well, think so.');
  });

  test('non-arrays → []', () => {
    expect(t.toTokens(null)).toEqual([]);
    expect(t.toTokens('words')).toEqual([]);
  });
});

describe('fluencyMetrics', () => {
  test('counts long pauses, micro-pauses, fillers and repeats', () => {
    const toks = t.toTokens(W([
      ['I', 0, 0.2], ['think', 0.2, 0.5],
      ['uh', 1.8, 2.0],                 // 1.3s gap → long pause
      ['I', 2.0, 2.1], ['I', 2.1, 2.2], // repeat
      ['like', 2.7, 3.0],               // 0.5s gap → micro-pause
      ['it.', 3.0, 3.2],
    ]));
    const m = t.fluencyMetrics(toks);
    expect(m.longPauses).toBe(1);
    expect(m.microPauses).toBe(1);
    expect(m.fillers).toBe(1);
    expect(m.repeats).toBe(1);
    expect(m.words).toBe(6);         // fillers don't count as words
    expect(m.speechSec).toBe(3.2);
    expect(m.wpm).toBe(Math.round(6 / (3.2 / 60)));
  });

  test('a hesitation absorbed into a stretched word still counts as a pause', () => {
    const toks = t.toTokens(W([['so', 0, 1.8], ['yes', 1.8, 2.1]]));
    expect(t.fluencyMetrics(toks).longPauses).toBe(1);
  });

  test('nothing said → null; combineMetrics sums answers', () => {
    expect(t.fluencyMetrics([])).toBeNull();
    const a = t.fluencyMetrics(t.toTokens(W([['one', 0, 0.3], ['two', 0.3, 0.6]])));
    const both = t.combineMetrics([a, null, a]);
    expect(both.answers).toBe(2);
    expect(both.words).toBe(4);
    expect(t.combineMetrics([])).toBeNull();
  });
});

describe('looksHallucinated', () => {
  test.each(['', 'Thank you.', 'Thanks for watching!', 'uh um', 'Bye.'])('%j is not a real answer', (s) => {
    expect(t.looksHallucinated(s)).toBe(true);
  });
  test('the prompt echoed back is rejected; a real answer is kept', () => {
    const prompt = 'Umm, let me think, like, hmm... Okay, uh, here is what I, I mean, what I think.';
    expect(t.looksHallucinated('Okay, uh, here is what I, I mean, what I think.', prompt)).toBe(true);
    expect(t.looksHallucinated('I usually cook dinner at weekends.', prompt)).toBe(false);
  });
});
