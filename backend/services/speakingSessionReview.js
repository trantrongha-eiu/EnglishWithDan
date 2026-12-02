'use strict';

/**
 * speakingSessionReview — validates the per-answer review the grading AI
 * returns for a multi-question Speaking session (geminiService
 * sessionReviewSchema: `answers` + `criteriaSummary`) before it is saved or
 * shown. Same discipline as speakingScoringV2:
 *  - bands snapped to whole/half bands in 0–9; an answer's pronunciation is
 *    null unless that answer's recording was actually heard;
 *  - every strike-through edit must quote words the candidate really said in
 *    THAT answer — anything not found is dropped, never shown;
 *  - the overall per-answer band is computed here, not taken from the model.
 *
 * Pure functions — unit-tested in tests/unit/services/speakingSessionReview.test.js.
 */

const MAX_EDITS = 6;

function str(v, max) {
  if (v == null) return '';
  const s = (typeof v === 'string' ? v : String(v)).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

function toBand(v) {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.max(0, Math.min(9, Math.round(n * 2) / 2));
}

function roundHalf(n) {
  return Math.round(n * 2) / 2;
}

function norm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Where the quote sits in the answer text (case/punctuation-insensitive).
// Returns true when the candidate really said it.
function quoteFound(answerText, quote) {
  const q = norm(quote);
  if (!q) return false;
  return (' ' + norm(answerText) + ' ').includes(' ' + q + ' ');
}

const FILLER_ONLY = /^(?:(?:u+h+|u+m+|uhm+|e+r+|e+r+m+|a+h+|h+m+)\s*)+$/i;

function cleanEdits(raw, answerText) {
  if (!Array.isArray(raw)) return { edits: [], dropped: 0 };
  const out = [];
  const seen = new Set();
  let dropped = 0;
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue;
    const quote = str(e.quote, 120);
    // One replacement only — "a / b" alternatives can't be shown inline.
    const fix = str(String(e.fix == null ? '' : e.fix).split(/\s+\/\s+/)[0], 160);
    if (!quote || FILLER_ONLY.test(norm(quote)) || norm(quote) === norm(fix)) continue;
    if (!quoteFound(answerText, quote)) { dropped++; continue; }
    const key = norm(quote);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      quote,
      fix,
      type: String(e.type || '').toLowerCase().startsWith('unnat') ? 'unnatural' : 'error',
      note: str(e.note, 160),
    });
    if (out.length >= MAX_EDITS) break;
  }
  return { edits: out, dropped };
}

/**
 * raw: the model's `answers` list. session: [{ n, index, transcript, hasAudio }]
 * — the answers that were graded. Returns [{ index, n, bands, overall,
 * comment, edits }] in session order (answers with nothing usable omitted).
 */
function sanitizeAnswerReviews(raw, session) {
  const list = Array.isArray(raw) ? raw : [];
  const byN = new Map();
  list.forEach((item, i) => {
    if (!item || typeof item !== 'object') return;
    const n = Number(String(item.n != null ? item.n : '').replace(/^A/i, '')) || (i + 1);
    if (!byN.has(n)) byN.set(n, item);
  });
  const out = [];
  let dropped = 0;
  for (const a of session || []) {
    const item = byN.get(a.n);
    if (!item) continue;
    const b = item.bands && typeof item.bands === 'object' ? item.bands : {};
    const bands = {
      fluency: toBand(b.fluency),
      vocabulary: toBand(b.lexical != null ? b.lexical : b.vocabulary),
      grammar: toBand(b.grammar),
      pronunciation: a.hasAudio ? toBand(b.pronunciation) : null,
    };
    const assessed = Object.values(bands).filter(v => v != null);
    if (!assessed.length) continue;
    const { edits, dropped: d } = cleanEdits(item.edits, a.transcript);
    dropped += d;
    out.push({
      index: a.index,
      n: a.n,
      bands,
      overall: roundHalf(assessed.reduce((x, y) => x + y, 0) / assessed.length),
      comment: str(item.comment, 240),
      edits,
    });
  }
  return { reviews: out, droppedEdits: dropped };
}

const SUMMARY_KEYS = {
  fluencyCoherence: ['pauses', 'linkers', 'topicDevelopment'],
  lexicalResource: ['range', 'collocation', 'precision'],
  grammaticalRangeAccuracy: ['range', 'accuracy'],
  pronunciation: ['clarity', 'wordEndings', 'stressIntonation'],
};

// Per-criterion one-liner + sub-scores. Pronunciation's sub-scores are
// dropped unless a recording was heard; topicDevelopment only with Part 2/3.
function sanitizeCriteriaSummary(raw, { heardAudio = false, hasLongTurn = false } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const [crit, keys] of Object.entries(SUMMARY_KEYS)) {
    const c = raw[crit];
    if (!c || typeof c !== 'object') continue;
    const sub = {};
    for (const k of keys) {
      if (crit === 'pronunciation' && !heardAudio) continue;
      if (k === 'topicDevelopment' && !hasLongTurn) continue;
      const v = toBand(c[k]);
      if (v != null) sub[k] = v;
    }
    const comment = crit === 'pronunciation' && !heardAudio ? '' : str(c.comment, 280);
    if (comment || Object.keys(sub).length) out[crit] = { comment, sub };
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { sanitizeAnswerReviews, sanitizeCriteriaSummary, quoteFound, MAX_EDITS };
