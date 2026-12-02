// Find a teacher's highlight quotes inside a student's transcript — the ES
// module twin of frontend/js/shared/speech-marks.js findSpans() (the student
// pages paint the same marks), keep the two in step.
//
// A highlight is { quote, type: 'error' | 'unnatural', fix, note }. Matching
// ignores case, punctuation and curly apostrophes, whole words only; each
// quote marks its first occurrence not already taken.

const WORD = /[\p{L}\p{N}']+/gu;
const LETTER = /[\p{L}\p{N}]/u;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s) => String(s ?? '').replace(/[‘’ʼ`]/g, "'");

// → [{ start, end, idx }] sorted, non-overlapping; idx = index in highlights.
export function findSpans(text, highlights) {
  const t = norm(text);
  const spans = [];
  (highlights || []).forEach((h, idx) => {
    const words = norm(h?.quote).match(WORD);
    if (!words?.length) return;
    const re = new RegExp(words.map(reEsc).join("[^\\p{L}\\p{N}']+"), 'giu');
    let m;
    while ((m = re.exec(t))) {
      const s = m.index, e = s + m[0].length;
      if (!m[0].length) { re.lastIndex++; continue; }
      if ((s > 0 && LETTER.test(t[s - 1])) || (e < t.length && LETTER.test(t[e]))) continue;
      if (spans.some(o => s < o.end && e > o.start)) continue;
      spans.push({ start: s, end: e, idx });
      break;
    }
  });
  return spans.sort((a, b) => a.start - b.start);
}

// [{ text, idx? }] — plain runs and marked runs, in order.
export function segments(text, highlights) {
  const src = String(text ?? '');
  const out = [];
  let pos = 0;
  for (const sp of findSpans(src, highlights)) {
    if (sp.start > pos) out.push({ text: src.slice(pos, sp.start) });
    out.push({ text: src.slice(sp.start, sp.end), idx: sp.idx });
    pos = sp.end;
  }
  if (pos < src.length) out.push({ text: src.slice(pos) });
  return out;
}

// Indexes of highlights found in none of `texts`.
export function unmatched(texts, highlights) {
  const found = new Set();
  (texts || []).forEach(t => findSpans(t, highlights).forEach(s => found.add(s.idx)));
  return (highlights || []).map((_, i) => i).filter(i => !found.has(i));
}
