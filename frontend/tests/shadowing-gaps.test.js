/**
 * Shadowing "🧩 Điền từ" (/app/shadowing?mode=gapfill): the blanks are worked
 * out on the page (student-src/src/pages/shadowing/gaps.js), so check them on
 * every seeded lesson.
 */
'use strict';

const { loadEsm } = require('./helpers/esm');
const lessons = require('../../backend/scripts/data/shadowingLessons.json');

const words = loadEsm('student-src/src/pages/shadowing/words.js');
const { buildGaps, gapRight, gapText, GAP_LEVELS, lettersShown } = loadEsm('student-src/src/pages/shadowing/gaps.js', words);

test('every sentence of every lesson has a blank its own answer fills, on every level', () => {
  const bad = [];
  for (const l of lessons) {
    l.segments.forEach((s, i) => {
      for (const [level] of GAP_LEVELS) {
        const { parts, answers } = buildGaps(s, i, level);
        if (!answers.length || answers.some((a) => !gapRight(a, a))) bad.push(`${l.slug} #${i} ${level}`);
        if (s.answer) continue;
        const back = parts.map((p) => (p.text != null ? p.text : p.pre + answers[p.gap] + p.post)).join(' ');
        if (back !== s.text.split(/\s+/).filter(Boolean).join(' ')) bad.push(`${l.slug} #${i} ${level}: text changed`);
      }
    });
  }
  expect(bad).toEqual([]);
});

test('levels: 1 content word, then more; the same blanks every time', () => {
  const seg = { text: 'For instance, last year I invited my best friend and my sisters to play a board game.' };
  const n = (level) => buildGaps(seg, 4, level).answers.length;
  expect(n('easy')).toBe(1);
  expect(n('medium')).toBeGreaterThan(1);
  expect(n('hard')).toBeGreaterThan(n('medium'));
  expect(buildGaps(seg, 4, 'medium')).toEqual(buildGaps(seg, 4, 'medium'));
  expect(['for', 'i', 'my', 'and', 'to', 'a']).not.toContain(buildGaps(seg, 4, 'easy').answers[0].toLowerCase());
});

test('a spelled-out name shows only its blanks, never the letters', () => {
  const g = buildGaps({ text: "Name one. That's E-T-H-A-N for Ethan.", answer: 'Ethan Barrow' }, 0, 'easy');
  expect(g.answers).toEqual(['Ethan', 'Barrow']);
  expect(gapText(g)).toBe('____ ____');
  expect(buildGaps({ text: 'x', answer: '525 4333' }, 0, 'easy').answers).toEqual(['5254333']);
});

test('typing: case, spaces, punctuation and US / UK spelling do not matter; the word does', () => {
  expect(gapRight(' Colour. ', 'color')).toBe(true);
  expect(gapRight('525 4333', '5254333')).toBe(true);
  expect(gapRight('don’t', "don't")).toBe(true);
  expect(gapRight('friends', 'friend')).toBe(false);
  expect(gapRight('', 'friend')).toBe(false);
  expect(lettersShown("don't", 2)).toBe("do_'_");
});
