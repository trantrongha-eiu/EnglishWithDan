// "Điền từ": which words of a sentence become blanks. Worked out on the page
// from the sentence itself, so all the lessons (and new ones) have the drill
// without any extra data. The same sentence + level always gives the same
// blanks: a score kept from an earlier session is about the same words.
import { normWord, tokens } from './words';

export const GAP_LEVELS = [['easy', 'Dễ', '1 từ mỗi câu'], ['medium', 'Vừa', 'khoảng 1/5 số từ'], ['hard', 'Khó', 'gần nửa câu']];

// Words that carry little meaning: blanks only on "Khó", or when a short
// sentence has nothing else
const FUNCTION_WORDS = new Set(`a an the and or but so if as at by for from in into of off on onto out over to up with than then that this these those
  i you he she it we they me him her us them my your his its our their mine yours is am are was were be been being do does did have has had
  will would can could shall should may might must not no yes oh um uh er okay ok well just very too also there here what who which how when where why
  i'm you're he's she's it's we're they're i've you've we've they've i'd you'd he'd she'd we'd they'd i'll you'll he'll she'll we'll they'll it'll
  that's there's here's what's let's don't doesn't didn't isn't aren't wasn't weren't can't couldn't won't wouldn't haven't hasn't hadn't shouldn't`.split(/\s+/));

const WORD = /^([^\p{L}\p{N}]*)([A-Za-z][A-Za-z'’-]*[A-Za-z])([^\p{L}\p{N}]*)$/u;
const NUMBER = /^([^\p{L}\p{N}]*)(\d[\d.,:]*\d|\d)([^\p{L}\p{N}]*)$/u;
const ANY = /^([^\p{L}\p{N}]*)(.*[\p{L}\p{N}])([^\p{L}\p{N}]*)$/u;

// 0–1, always the same for the same text
function noise(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function pick(words, index, level) {
  const cores = words.map((w) => WORD.exec(w));
  const seen = {};
  for (const m of cores) if (m) seen[normWord(m[2])] = (seen[normWord(m[2])] || 0) + 1;
  const pool = [];
  cores.forEach((m, i) => {
    if (!m || (m[2].match(/-/g) || []).length > 1) return; // "E-T-H-A-N" spelled out
    const word = m[2];
    const key = normWord(word);
    const small = FUNCTION_WORDS.has(key);
    const newSentence = i === 0 || /[.?!:]["”’')]*$/.test(words[i - 1]);
    let weight = noise(`${index}:${i}:${key}`) + (small ? 0 : 2);
    if (key.length < 4) weight -= 0.4;
    if (/^[A-Z]/.test(word) && !newSentence) weight -= 1.5; // a name: spelling it is not listening
    if (/['’-]/.test(word)) weight -= 0.5;
    if (seen[key] > 1) weight -= 1; // its twin in the sentence gives it away
    pool.push({ i, small, weight });
  });
  const content = pool.filter((c) => !c.small);
  const from = level === 'hard' || !content.length ? pool : content;
  const n = words.length;
  const want = level === 'easy' ? 1
    : level === 'hard' ? Math.min(10, Math.max(2, Math.round(n * 0.45)))
      : Math.min(4, Math.max(2, Math.round(n / 5)));
  const chosen = new Set();
  const run = level === 'hard' ? 2 : 1; // blanks allowed side by side
  for (const c of [...from].sort((a, b) => b.weight - a.weight)) {
    if (chosen.size >= want) break;
    let left = 0;
    let right = 0;
    while (chosen.has(c.i - left - 1)) left++;
    while (chosen.has(c.i + right + 1)) right++;
    if (left + right + 1 <= run) chosen.add(c.i);
  }
  return { chosen, cores };
}

// → { parts: [{ text } | { gap, pre, post }], answers: [word] }
export function buildGaps(seg, index, level) {
  const parts = [];
  const answers = [];
  const add = (m) => { parts.push({ gap: answers.length, pre: m[1], post: m[3] }); answers.push(m[2]); };

  // A name / number to write down (Listening spelling drills): only that. The
  // sentence spells it letter by letter, so showing it would give it away.
  if (seg.answer) {
    for (const w of tokens(seg.answer, true)) {
      const m = WORD.exec(w) || NUMBER.exec(w) || ANY.exec(w);
      if (m) add(m); else parts.push({ text: w });
    }
    return { parts, answers };
  }

  const words = (seg.text || '').split(/\s+/).filter(Boolean);
  const { chosen, cores } = pick(words, index, level);
  // "1, 2, 3.": numbers are the only thing there is to hear
  if (!chosen.size) {
    const k = words.findIndex((w) => /\d/.test(w) && ANY.test(w));
    if (k >= 0) { chosen.add(k); cores[k] = NUMBER.exec(words[k]) || ANY.exec(words[k]); }
  }
  words.forEach((w, i) => { if (chosen.has(i)) add(cores[i]); else parts.push({ text: w }); });
  return { parts, answers };
}

export const gapRight = (typed, answer) => {
  const said = normWord((typed || '').replace(/\s+/g, ''));
  return !!said && said === normWord(answer);
};
export const gapText = ({ parts }) => parts.map((p) => (p.text != null ? p.text : `${p.pre}____${p.post}`)).join(' ');
export const lettersShown = (word, n) => word.slice(0, n) + word.slice(n).replace(/[\p{L}\p{N}]/gu, '_');
