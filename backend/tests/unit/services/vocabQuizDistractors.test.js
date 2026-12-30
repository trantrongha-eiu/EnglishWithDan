// A quiz question must have exactly one right option (services/vocabDailyService.js)
const { buildQuestion, buildQuestionFrom } = require('../../../services/vocabDailyService');

const W = (i, word, meaning) => ({ _id: String(i).padStart(24, '0'), word, meaning });
const achieve = W(1, 'achieve', 'đạt được');
const synonyms = [W(2, 'obtain', 'đạt được, có được'), W(3, 'attain', 'giành được, đạt được'), W(4, 'Achieve', 'hoàn thành')];
const others = [W(5, 'media', 'phương tiện truyền thông'), W(6, 'advocate', 'ủng hộ, chủ trương'), W(7, 'support', 'ủng hộ'), W(8, 'river', 'con sông')];
const words = [achieve, ...synonyms, ...others];

const builders = {
  buildQuestion: (kind) => buildQuestion(words, 0, 'retry', kind),
  buildQuestionFrom: (kind) => buildQuestionFrom(achieve, synonyms, words, 'test', kind),
};
describe.each(Object.entries(builders))('%s', (_, build) => {
  test.each(['meaning', 'listen'])('%s: no second right meaning, wrong ones differ', (kind) => {
    for (let n = 0; n < 60; n++) {
      const q = build(kind);
      expect(q.options).toHaveLength(4);
      expect(q.options[q.answerIdx]).toBe('đạt được');
      for (const s of synonyms) expect(q.options).not.toContain(s.meaning);
      expect(q.options.filter((o) => o.startsWith('ủng hộ'))).toHaveLength(1);
    }
  });
  test('word: no synonym of the asked meaning', () => {
    for (let n = 0; n < 60; n++) {
      const q = build('word');
      expect(q.options).toHaveLength(4);
      expect(q.options[q.answerIdx]).toBe('achieve');
      for (const s of synonyms) expect(q.options).not.toContain(s.word);
    }
  });
});
