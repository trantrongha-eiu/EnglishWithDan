/**
 * "Nghe lại đoạn này" / "Đọc lại đoạn này" on the review screens
 * (student-src/src/utils/evidence.js): finding the quoted source of an answer.
 */
'use strict';

const { loadEsm } = require('./helpers/esm');

const { quotesOf, locateQuotes, clipFor } = loadEsm('student-src/src/utils/evidence.js');
const toks = (s) => s.split(/\s+/).filter(Boolean);
const LONG = Array.from({ length: 300 }, (_, i) => `w${i}`);
const eachSecond = (n) => Array.from({ length: n }, (_, i) => [i, i + 0.8]);

describe('quotesOf', () => {
  test('takes the Transcript / Trích quotes, not the ones in the analysis', () => {
    expect(quotesOf('Dịch: abc\n\nVị trí: Đầu bài.\n\nTranscript: “the final boat trip” … “made record profits”\n\nPhân tích: “raised most funds of all” = lợi nhuận → B'))
      .toEqual(['the final boat trip', 'made record profits']);
    expect(quotesOf('Vị trí: Đoạn 7.\n\nTrích: “the first works by Cézanne to go on display”\n\nPhân tích: x'))
      .toEqual(['the first works by Cézanne to go on display']);
  });
  test('Vietnamese quotes and empty notes give nothing', () => {
    expect(quotesOf('Trích: “lợi nhuận kỷ lục của hội”')).toEqual([]);
    expect(quotesOf(undefined)).toEqual([]);
  });
});

describe('locateQuotes', () => {
  test('ignores case, punctuation and curly apostrophes', () => {
    expect(locateQuotes(toks("Well, we’ve decided to plant a tree. OK"), ["We've decided to plant"])).toEqual([[1, 4]]);
  });
  test('a slightly different quote still matches its longest run; nonsense does not', () => {
    const t = toks('they said it was built by local people in 1902 for the king');
    expect(locateQuotes(t, ['it was built by local persons'])).toEqual([[2, 6]]);
    expect(locateQuotes(t, ['nothing here is the same'])).toEqual([]);
  });
});

describe('clipFor', () => {
  const text = LONG.join(' ');
  test('covers the quotes with a little room, never before the start', () => {
    expect(clipFor(text, eachSecond(300), 'Transcript: “w10 w11 w12” … “w20 w21”')).toEqual({ from: 8, to: 23.3 });
    expect(clipFor(text, eachSecond(300), 'Transcript: “w0 w1 w2”').from).toBe(0);
  });
  test('quotes far apart: the group with most quotes', () => {
    const c = clipFor(text, eachSecond(300), 'Transcript: “w10 w11 w12” … “w200 w201” … “w210 w211”');
    expect(c.from).toBe(198);
    expect(c.to).toBeCloseTo(213.3);
  });
  test('no timing, stale timing or no quote → no clip', () => {
    expect(clipFor(text, null, 'Transcript: “w10 w11 w12”')).toBeNull();
    expect(clipFor(text, eachSecond(5), 'Transcript: “w10 w11 w12”')).toBeNull();
    expect(clipFor(text, eachSecond(300), '')).toBeNull();
  });
});
