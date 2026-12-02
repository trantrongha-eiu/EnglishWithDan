'use strict';

/**
 * speechWordTiming — per-word timings of one Speaking answer (Whisper's
 * verbose_json words, see groqService.transcribeSpeechGroqTimed) turned into
 *   - tokens [{ w, s, e }]: the word as displayed (punctuation kept) + start/
 *     end seconds — drives the karaoke transcript in the review screen;
 *   - fluency metrics measured from the timings (speech rate, long pauses,
 *     micro-pauses, fillers, repeats) — handed to the grading AI as facts so
 *     Fluency is judged on what was measured, and shown to the student.
 *
 * Pure functions (no I/O) — unit-tested in tests/unit/services/speechWordTiming.test.js.
 */

const MAX_TOKENS = 1500;          // ~10 minutes of speech — far above a 2-minute long turn
const MAX_SECONDS = 60 * 30;
const LONG_PAUSE_SEC = 1.0;       // a silence the examiner notices
const MICRO_PAUSE_SEC = 0.4;      // a brief hesitation inside a sentence
const FILLER_RE = /^(u+h+|u+m+|uhm+|e+r+|e+r+m+|a+h+|h+m+|m+m+|e+h+)$/i;

function round2(n) {
  return Math.round(n * 100) / 100;
}

function bare(w) {
  return String(w || '').toLowerCase().replace(/[^a-z0-9']/g, '');
}

// Whisper words ({ word, start, end }) OR already-built tokens ({ w, s, e },
// e.g. echoed back by the client) → clean tokens. Drops anything malformed;
// never throws.
function toTokens(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let last = 0;
  for (const item of raw.slice(0, MAX_TOKENS)) {
    if (!item || typeof item !== 'object') continue;
    const w = String(item.w != null ? item.w : item.word || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    let s = Number(item.s != null ? item.s : item.start);
    let e = Number(item.e != null ? item.e : item.end);
    if (!w || !Number.isFinite(s) || !Number.isFinite(e)) continue;
    s = Math.max(0, Math.min(MAX_SECONDS, s));
    e = Math.max(s, Math.min(MAX_SECONDS, e));
    if (s < last - 0.25) continue; // starts well before the previous word — not a real timing
    last = Math.max(last, s);
    out.push({ w, s: round2(s), e: round2(e) });
  }
  return out;
}

function textOf(tokens) {
  return (tokens || []).map(t => t.w).join(' ').replace(/\s+([,.!?;:])/g, '$1').trim();
}

// Whisper's words tend to absorb a hesitation into the word before it
// ("weekend." 1.7→2.44s) instead of leaving a gap, so a pause is the gap to
// the next word PLUS how much longer the word lasted than a word of its
// length normally does.
function pauseAfter(tok, next) {
  const gap = Math.max(0, next.s - tok.e);
  const letters = bare(tok.w).length || 1;
  const expected = 0.12 + letters * 0.07;
  const stretch = Math.max(0, (tok.e - tok.s) - expected - 0.35);
  return gap + stretch;
}

/**
 * Metrics for one answer. `durationSec` (optional) = the recording length;
 * otherwise the span of the words is used.
 */
function fluencyMetrics(tokens) {
  const toks = Array.isArray(tokens) ? tokens : [];
  const words = toks.filter(t => bare(t.w));
  if (!words.length) return null;
  const speechSec = Math.max(0.1, words[words.length - 1].e - words[0].s);
  let longPauses = 0, microPauses = 0, fillers = 0, repeats = 0, longestPause = 0;
  for (let i = 0; i < words.length; i++) {
    const b = bare(words[i].w);
    if (FILLER_RE.test(b)) fillers++;
    if (i > 0 && b && b === bare(words[i - 1].w) && !FILLER_RE.test(b)) repeats++;
    if (i < words.length - 1) {
      const p = pauseAfter(words[i], words[i + 1]);
      if (p >= LONG_PAUSE_SEC) longPauses++;
      else if (p >= MICRO_PAUSE_SEC) microPauses++;
      if (p > longestPause) longestPause = p;
    }
  }
  const wordCount = words.length - fillers;
  const minutes = speechSec / 60;
  return {
    words: wordCount,
    speechSec: round2(speechSec),
    wpm: Math.round(wordCount / minutes),
    longPauses,
    microPauses,
    fillers,
    repeats,
    longestPause: round2(longestPause),
    // per minute, so a 10s and a 2-minute answer compare fairly
    longPausesPerMin: round2(longPauses / minutes),
    fillersPerMin: round2(fillers / minutes),
  };
}

// Several answers → one session-level summary (sums + overall rates).
function combineMetrics(list) {
  const ms = (list || []).filter(Boolean);
  if (!ms.length) return null;
  const sum = k => ms.reduce((a, m) => a + (m[k] || 0), 0);
  const speechSec = sum('speechSec');
  const words = sum('words');
  const minutes = Math.max(speechSec, 0.1) / 60;
  return {
    answers: ms.length,
    words,
    speechSec: round2(speechSec),
    wpm: Math.round(words / minutes),
    longPauses: sum('longPauses'),
    microPauses: sum('microPauses'),
    fillers: sum('fillers'),
    repeats: sum('repeats'),
    longestPause: round2(Math.max(...ms.map(m => m.longestPause || 0))),
    longPausesPerMin: round2(sum('longPauses') / minutes),
    fillersPerMin: round2(sum('fillers') / minutes),
  };
}

// Whisper on near-silence tends to "hear" the prompt or a stock phrase.
const HALLUCINATIONS = [
  /^thank(s| you)( (so much|very much))?( for watching)?[.!]?$/i,
  /^(you|bye|okay|ok)[.!]?$/i,
];
function looksHallucinated(text, prompt) {
  const t = String(text || '').trim();
  if (!t) return true;
  if (HALLUCINATIONS.some(re => re.test(t))) return true;
  if (prompt) {
    const norm = s => String(s).toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
    const nt = norm(t), np = norm(prompt);
    if (nt && (np.includes(nt) || nt.includes(np))) return true;
  }
  const real = t.split(/\s+/).map(bare).filter(w => w && !FILLER_RE.test(w));
  return real.length === 0;
}

module.exports = {
  toTokens, textOf, fluencyMetrics, combineMetrics, looksHallucinated,
  LONG_PAUSE_SEC, MICRO_PAUSE_SEC, MAX_TOKENS,
};
