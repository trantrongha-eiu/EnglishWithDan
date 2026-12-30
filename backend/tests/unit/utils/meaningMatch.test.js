const fs = require('fs');
const path = require('path');
const { senses, sameMeaning } = require('../../../utils/meaningMatch');

test('senses: splits, drops brackets and numbering', () => {
  expect(senses('1. Đạt được, có được; giành (chiến thắng).')).toEqual(['đạt được', 'có được', 'giành']);
  expect(senses('(thuộc) y tế')).toEqual(['y tế']);
  expect(senses('(viết tắt)')).toEqual(['viết tắt']);
  expect(senses('')).toEqual([]);
});

test.each([
  ['đạt được, có được', 'đạt được', true],
  ['giành được, đạt được', 'có được / Đạt được', true],
  ['đạt được', 'đạt được mục tiêu', true],
  ['làm', 'làm phiền', false],
  ['ủng hộ, chủ trương', 'đạt được', false],
  ['nghĩa 1', 'nghĩa 12', false],
  ['', '', false],
])('%s ~ %s → %s', (a, b, want) => {
  expect(sameMeaning(a, b)).toBe(want);
  expect(sameMeaning(b, a)).toBe(want);
});

test('the browser copy has the same code', () => {
  const code = (p) => {
    const s = fs.readFileSync(path.join(__dirname, '../../../..', p), 'utf8').replace(/\r\n/g, '\n');
    return s.slice(s.indexOf('function senses') === -1 ? 0 : s.search(/(export )?function senses/))
      .replace(/^export /gm, '').replace(/^module\.exports.*$/m, '').trim();
  };
  expect(code('student-src/src/utils/meaningMatch.js')).toBe(code('backend/utils/meaningMatch.js'));
});
