// frontend/js/shared/speech-marks.js — teacher highlights painted on the
// student's transcript (speaking.js / course-engine.js Lịch sử). The admin
// twin (admin-src/src/utils/speechMarks.js) must find the same spans.
const SM = require('../../../../frontend/js/shared/speech-marks.js');

describe('SpeechMarks.findSpans', () => {
  const text = "Well, I am agree with you. I don’t like it very much, it make me very very tired.";

  test('loose match: case, punctuation and curly apostrophes ignored', () => {
    const hs = [{ quote: 'i AM agree' }, { quote: "I don't like it" }, { quote: 'it make me' }];
    const spans = SM.findSpans(text, hs);
    expect(spans.map((s) => text.slice(s.start, s.end))).toEqual(['I am agree', 'I don’t like it', 'it make me']);
  });

  test('whole words only, no overlaps, missing quotes skipped', () => {
    const spans = SM.findSpans(text, [{ quote: 'am agree with' }, { quote: 'agree' }, { quote: 'ver' }, { quote: 'nowhere to be found' }]);
    expect(spans).toEqual([{ start: 8, end: 21, idx: 0 }]);
  });

  test('the same quote twice marks two occurrences', () => {
    const spans = SM.findSpans(text, [{ quote: 'very' }, { quote: 'very' }]);
    expect(spans).toHaveLength(2);
  });

  test('markHtml escapes and wraps; listHtml numbers items', () => {
    const html = SM.markHtml('a <b> I am agree', [{ quote: 'I am agree', type: 'error', fix: 'I agree', note: '"x"' }]);
    expect(html).toContain('a &lt;b&gt; <mark class="sm-mark sm-error"');
    expect(html).toContain('title="Lỗi → I agree — &quot;x&quot;"');
    expect(SM.listHtml([{ quote: 'q', type: 'unnatural', fix: 'f' }])).toContain('sm-item unnatural');
  });
});
