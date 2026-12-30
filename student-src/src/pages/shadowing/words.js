// Word comparison shared by every scored mode of the Shadowing page.

// British spellings in the captions vs. what en-US recognition writes back
const SPELLING = {
  ok: 'okay', centre: 'center', realise: 'realize', realised: 'realized', programme: 'program',
  practise: 'practice', favourite: 'favorite', colour: 'color', neighbour: 'neighbor',
  theatre: 'theater', behaviour: 'behavior', travelling: 'traveling', organise: 'organize',
};
export function normWord(w) {
  const n = w.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');
  return SPELLING[n] || n;
}
// Hyphenated words are scored as their parts. joinDigits (a number `answer`):
// "1387 9645" and "13879645" are the same number.
export function tokens(text, joinDigits = false) {
  const words = (text || '').replace(/[-–—]/g, ' ').split(/\s+/).filter((w) => normWord(w) !== '');
  if (!joinDigits) return words;
  const out = [];
  let joinNext = false;
  for (const w of words) {
    const digits = /^\d+$/.test(normWord(w));
    if (digits && joinNext) out[out.length - 1] += w; else out.push(w);
    joinNext = digits && !/[,;.?!]$/.test(w);
  }
  return out;
}
