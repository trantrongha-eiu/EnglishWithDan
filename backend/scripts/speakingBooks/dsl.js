// Short helpers for practice1|2|3.js — each returns { stage, type, title,
// instruction, … } in the WT1Exercise shape (build.js adds codes, order,
// points). stage: vocab | lang | gram | pron | speak | p3.
'use strict';

const MORE = require('./accept');

// Deterministic shuffle, so a rebuild never reorders options for nothing.
function shuffled(arr, seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    const j = Math.floor((h / 4294967296) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// never hands the pieces over already in the right order
function mixed(answer, seed) {
  let t = shuffled(answer, seed);
  for (let k = 1; t.join('|') === answer.join('|') && k < 20; k++) t = shuffled(answer, `${seed}#${k}`);
  return t;
}
const base = (stage, type, title, instruction, items, more) => ({ stage, type, title, instruction, autoGrade: true, items, ...more });

// multiple choice: [prompt, correct, [wrong…], explanation]
const mcqItems = (rows, salt = '') => rows.map(([prompt, right, wrong, explanation], i) => {
  const opts = shuffled([right, ...wrong], prompt + i + salt);
  const options = opts.map((text, k) => ({ id: 'ABCDEF'[k], text }));
  return { id: `q${i + 1}`, prompt, options, answer: options[opts.indexOf(right)].id, explanation };
});
const M = (stage, title, instruction, rows) => {
  let items = mcqItems(rows);
  // not "A" all the way down
  for (let k = 1; items.length > 2 && new Set(items.map((x) => x.answer)).size === 1; k++) items = mcqItems(rows, `#${k}`);
  return base(stage, 'mcq', title, instruction, items);
};
const gaps = (rows) => rows.map(([prompt, blanks, explanation], i) => ({
  id: `g${i + 1}`, prompt, blanks: blanks.map((b) => ({ accept: b.split('|') })), explanation,
}));
// word bank (drag & drop — wt1Service sends the chips): [prompt, [answer…], explanation].
// opts.pairs: "It's hot and humid" = "humid and hot", so both orders count.
const G = (stage, title, instruction, rows, opts = {}) => {
  const items = gaps(rows);
  if (opts.pairs) for (const it of items) {
    if (it.blanks.length === 2) { const [a, b] = it.blanks.map((x) => x.accept[0]); it.blanks = [{ accept: [a, b] }, { accept: [b, a] }]; }
  }
  return base(stage, 'gap_fill', title, instruction, items);
};
// typed verb forms etc.: exactMatch, no one-letter tolerance ("score" ≠ "scored")
const T = (stage, title, instruction, rows) => base(stage, 'gap_fill', title, instruction, gaps(rows), { exactMatch: true });
// rewrite the sentence: [wrong, right, explanation, [also accepted…]].
// exactMatch: the corrected words must be right ("it starts" ≠ "it started");
// short / full forms are the same, so list only really different answers.
const E = (stage, title, instruction, rows) => base(stage, 'error_correction', title, instruction,
  rows.map(([prompt, answer, explanation, own], i) => {
    const accept = [...(own || []), ...(MORE[prompt] || [])];
    return { id: `q${i + 1}`, prompt, answer, ...(accept.length ? { accept } : {}), explanation };
  }), { exactMatch: true });
// sort into columns: { id: label }, [[text, id, explanation]…]
const C = (stage, title, instruction, cats, rows) => base(stage, 'categorize', title, instruction,
  shuffled(rows, title).map(([text, category, explanation], i) => ({ id: `c${i + 1}`, text, category, explanation })),
  { categories: Object.entries(cats).map(([id, label]) => ({ id, label })) });
// match: [left, right, explanation]
const X = (stage, title, instruction, rows) => base(stage, 'matching', title, instruction,
  rows.map(([left, right, explanation], i) => ({ id: `m${i + 1}`, left, right, explanation })));
// put in order: [prompt, [pieces in the right order], explanation]
const O = (stage, title, instruction, rows) => base(stage, 'ordering', title, instruction,
  rows.map(([prompt, answer, explanation], i) => ({ id: `o${i + 1}`, prompt, tokens: mixed(answer, prompt), answer, explanation })));

module.exports = { M, G, T, E, C, X, O, shuffled };
