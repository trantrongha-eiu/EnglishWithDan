import { describe, it, expect } from 'vitest';
import { findSpans, segments, unmatched } from './speechMarks';

// Same cases as backend/tests/unit/utils/speechMarks.test.js (the student
// pages' copy, frontend/js/shared/speech-marks.js) — keep both in step.
describe('speechMarks', () => {
  const text = "Well, I am agree with you. I don’t like it very much, it make me very very tired.";

  it('loose match: case, punctuation and curly apostrophes ignored', () => {
    const spans = findSpans(text, [{ quote: 'i AM agree' }, { quote: "I don't like it" }, { quote: 'it make me' }]);
    expect(spans.map(s => text.slice(s.start, s.end))).toEqual(['I am agree', 'I don’t like it', 'it make me']);
  });

  it('whole words only, no overlaps, missing quotes skipped', () => {
    expect(findSpans(text, [{ quote: 'am agree with' }, { quote: 'agree' }, { quote: 'ver' }, { quote: 'nowhere' }]))
      .toEqual([{ start: 8, end: 21, idx: 0 }]);
  });

  it('segments + unmatched', () => {
    expect(segments('a b c', [{ quote: 'b' }])).toEqual([{ text: 'a ' }, { text: 'b', idx: 0 }, { text: ' c' }]);
    expect(unmatched(['a b c', 'd'], [{ quote: 'd' }, { quote: 'zz' }])).toEqual([1]);
  });
});
