'use strict';

// Do two Vietnamese meanings say the same thing? Used so a quiz never offers
// two right answers ("đạt được" next to "đạt được, có được").
// student-src/src/utils/meaningMatch.js is the browser copy of the two
// functions — tests/unit/utils/meaningMatch.test.js fails if they drift.

// "(v) đạt được, có được; giành" → ['đạt được', 'có được', 'giành']
function senses(meaning) {
  const text = String(meaning || '').normalize('NFC').toLowerCase();
  const split = (s) => s.split(/[,;/|\n]+/)
    .map((x) => x.replace(/^[\s\d.:–-]+|[\s.!?:…–-]+$/g, '').replace(/\s+/g, ' '))
    .filter(Boolean);
  const out = split(text.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
  return out.length ? out : split(text.replace(/[()[\]]/g, ' '));
}

// True when they share a sense, or a sense of 2+ syllables sits whole inside
// the other's ("đạt được" / "đạt được mục tiêu"). One syllable is too little
// to go on: "làm" is not "làm phiền".
function sameMeaning(a, b) {
  const y = senses(b);
  return senses(a).some((p) => y.some((q) => {
    if (p === q) return true;
    const [short, long] = p.length <= q.length ? [p, q] : [q, p];
    return short.includes(' ') && ` ${long} `.includes(` ${short} `);
  }));
}

module.exports = { senses, sameMeaning };
