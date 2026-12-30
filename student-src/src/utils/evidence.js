/* ══════════════════════════════════════════════════════════════════════
   Where a question's answer is, found from its explanation — for the
   "Nghe lại đoạn này" (Listening) and "Đọc lại đoạn này" (Reading) buttons
   next to "Review lỗi này" on the review screens.

   Explanations quote the source word for word ("Transcript: “…” … “…”" /
   "Trích: “…”"), so the quotes are looked up in the transcript / passage
   words. Pure functions, no DOM: tests in frontend/tests/evidence.test.js.
══════════════════════════════════════════════════════════════════════ */

export const normWord = (w) => String(w).toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');
const wordsOf = (s) => String(s).split(/[\s—–/]+/).map(normWord).filter(Boolean);

// Vietnamese-only letters: é, è, ô, ç… also occur in English texts (Cézanne).
const VI_RE = /[ạảầấậẩẫăằắặẳẵẹẻẽềếệểễịỉĩọỏõồốộổỗơờớợởỡụủũưừứựửữỳýỵỷỹđ]/i;
const SOURCE_RE = /(?:Transcript|Trích(?: dẫn)?|Dẫn chứng|Audio)\s*:\s*([\s\S]*?)(?=\n\s*(?:Phân tích|Giải thích|Dịch|Vị trí|Kết luận)\s*:|\n\s*\n|$)/i;

// The English pieces an explanation quotes, in the order it gives them.
export function quotesOf(explanation) {
  const text = String(explanation || '');
  const src = SOURCE_RE.exec(text);
  const pick = (s, min) => (s.match(/“[^”]+”|"[^"]+"/g) || [])
    .flatMap((q) => q.slice(1, -1).split(/…|\.{3,}|\[[^\]]*\]/))
    .filter((q) => !VI_RE.test(q) && wordsOf(q).length >= min);
  let out = src ? pick(src[1], 2) : [];
  // A label without quote marks: its whole English text is the quote.
  if (!out.length && src) {
    out = src[1].split(/…|\.{3,}|\n/).filter((q) => !VI_RE.test(q) && wordsOf(q).length >= 3);
  }
  // Older notes with no label: only quotes long enough to be a sentence part.
  if (!out.length) out = pick(text, 4);
  return out;
}

// First exact run of `need` in `words` (blank tokens such as "–" skipped).
function findRun(words, idx, need) {
  outer: for (let i = 0; i + need.length <= words.length; i++) {
    for (let j = 0; j < need.length; j++) if (words[i + j] !== need[j]) continue outer;
    return [idx[i], idx[i + need.length - 1]];
  }
  return null;
}

// Each quote's [first, last] token index in `tokens` (raw words, in order).
// A quote that isn't word for word there still counts through its longest
// matching run, when that run is long enough not to be a coincidence.
export function locateQuotes(tokens, quotes) {
  const words = [];
  const idx = [];
  tokens.forEach((t, i) => { wordsOf(t).forEach((w) => { words.push(w); idx.push(i); }); });
  const spans = [];
  quotes.forEach((q) => {
    const need = wordsOf(q);
    let hit = findRun(words, idx, need);
    for (let len = need.length - 1; !hit && len >= Math.max(4, Math.ceil(need.length * 0.4)); len--) {
      for (let s = 0; !hit && s + len <= need.length; s++) hit = findRun(words, idx, need.slice(s, s + len));
    }
    if (hit) spans.push(hit);
  });
  return spans.sort((a, b) => a[0] - b[0]);
}

const LEAD = 2;        // seconds before the first quoted word
const TAIL = 1.5;      // …and after the last one
const MAX_CLIP = 75;   // quotes further apart than this are not one passage

// The stretch of audio to play again: { from, to } in seconds, or null.
// `times` = TranscriptSync.decode(transcriptTiming), one entry per token.
export function clipFor(transcript, times, explanation) {
  const tokens = String(transcript || '').split(/\s+/).filter(Boolean);
  if (!times || times.length !== tokens.length) return null;
  const parts = locateQuotes(tokens, quotesOf(explanation)).map(([a, b]) => {
    const timed = times.slice(a, b + 1).filter(Boolean);
    return timed.length ? [timed[0][0], timed[timed.length - 1][1]] : null;
  }).filter((p) => p && p[1] > p[0]).sort((a, b) => a[0] - b[0]);
  if (!parts.length) return null;
  // Usually every quote is in one short exchange. When they are spread out,
  // keep the group with the most quotes (the first one on a tie).
  const groups = [];
  parts.forEach((p) => {
    const g = groups[groups.length - 1];
    if (g && p[1] - g.from <= MAX_CLIP) { g.to = Math.max(g.to, p[1]); g.n++; }
    else groups.push({ from: p[0], to: p[1], n: 1 });
  });
  const best = groups.reduce((x, g) => (g.n > x.n ? g : x));
  return { from: Math.max(0, best.from - LEAD), to: best.to + TAIL };
}
