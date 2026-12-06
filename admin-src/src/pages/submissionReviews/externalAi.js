// Parse what an outside AI (ChatGPT, Claude…) replied to the "📋 Copy
// prompt" text into the teacher form: { band, scores, note }. The prompt asks
// for the same JSON our own grader uses (writing: scores/overallBand/
// feedbackVi/corrections…; speaking: criteria.*.band/overallFeedback…), but
// a reply that isn't JSON still works — it simply becomes the comment.

const NOTE_MAX = 4000;

// Every balanced {...} block in `s`, in order (braces inside JSON strings
// don't count). The old single greedy /\{[\s\S]*\}/ spanned from the first
// "{" to the last "}", so any brace in the AI's chatter around the JSON
// ("{band}", a second example object) made the whole reply unparseable.
function objectBlocks(s) {
  const out = [];
  for (let i = s.indexOf('{'); i !== -1; i = s.indexOf('{', i + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { out.push(s.slice(i, j + 1)); break; }
    }
  }
  return out;
}

// Chat UIs often hand back “smart quotes” and trailing commas — retried
// with those repaired before giving up.
function tryParse(block) {
  try { return JSON.parse(block); } catch { /* repair below */ }
  const fixed = block.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(fixed); } catch { return null; }
}

// Lenient repair of an AI's broken JSON, starting at its first "{": the
// slips outside AIs make in long replies — an unescaped " inside a string
// (`"note": "Dùng "dream of" thay vì…"` — ONE of these used to drop the whole
// grade and fall back to the first inner object, so the teacher saw Band –,
// 0 lỗi and only the Fluency comment), raw line breaks in strings, // comments,
// trailing commas, and a reply cut off mid-way (closed at its last complete
// item). A " inside a string counts as the closing quote only when what
// follows fits the JSON grammar (`,` + next key/value, `:`, `}`, `]`).
function repairJson(src) {
  const s = String(src)
    .replace(/([{[,:]\s*)[“”]/g, '$1"').replace(/[“”](\s*[:,}\]])/g, '"$1');
  const start = s.indexOf('{');
  if (start === -1) return null;
  const nextNonSpace = (i) => { while (i < s.length && /\s/.test(s[i])) i++; return i; };
  // s[i] === '"' inside a string; `inObject`: the string sits in an object
  // (after the comma comes a key `"…":`), else in an array (a value).
  const closesString = (i, inObject) => {
    const n = nextNonSpace(i + 1);
    const c = s[n];
    if (c === undefined || c === '}' || c === ']' || c === ':') return true;
    if (c !== ',') return false;
    const m = nextNonSpace(n + 1);
    if (m >= s.length) return true;
    if (!inObject) return /^(?:["{[\d-]|true\b|false\b|null\b)/.test(s.slice(m, m + 6));
    if (s[m] !== '"') return false;
    const end = s.indexOf('"', m + 1);
    return end !== -1 && !s.slice(m + 1, end).includes('\n') && s[nextNonSpace(end + 1)] === ':';
  };
  let out = '';
  const stack = [];
  let inStr = false, esc = false;
  let safe = null; // { len, stack } after the last complete item — for cut-off replies
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) { out += c; esc = false; } else if (c === '\\') { out += c; esc = true; } else if (c === '"') {
        if (closesString(i, stack[stack.length - 1] === '}')) { out += c; inStr = false; } else out += '\\"';
      } else if (c === '\n') out += '\\n';
      else if (c === '\r' || c === '\t') out += ' ';
      else out += c;
      continue;
    }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '{' || c === '[') { stack.push(c === '{' ? '}' : ']'); out += c; continue; }
    if (c === '}' || c === ']') {
      out = out.replace(/,\s*$/, '');
      stack.pop();
      out += c;
      if (!stack.length) break; // the top-level object is complete
      safe = { len: out.length, stack: [...stack] };
      continue;
    }
    if (c === ',') safe = { len: out.length, stack: [...stack] };
    out += c;
  }
  const close = (body, st) => body.replace(/[,:\s]+$/, '') + [...st].reverse().join('');
  const attempts = [];
  if (!stack.length) attempts.push(out);
  else {
    attempts.push(close(inStr ? `${out}"` : out, stack));
    if (safe) attempts.push(close(out.slice(0, safe.len), safe.stack));
  }
  for (const a of attempts) {
    try {
      const j = JSON.parse(a);
      if (j && typeof j === 'object' && !Array.isArray(j)) return j;
    } catch { /* next attempt */ }
  }
  return null;
}

const KNOWN_KEYS = ['scores', 'bandScores', 'overallBand', 'bandEstimate', 'criteria', 'feedbackVi', 'overallFeedback', 'highlights'];
const isGrade = (j) => !!j && typeof j === 'object' && !Array.isArray(j) && KNOWN_KEYS.some(k => k in j);

function extractJson(text) {
  const s = String(text || '');
  const fences = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1]);
  // A reply cut off before its closing ``` still starts a fence.
  const open = s.match(/```(?:json)?\s*([\s\S]*)$/i);
  const bodies = [...fences, ...(open && !fences.length ? [open[1]] : []), s];
  let first = null;
  for (const body of bodies) {
    for (const block of objectBlocks(body)) {
      const j = tryParse(block);
      if (!j || typeof j !== 'object' || Array.isArray(j)) continue;
      if (isGrade(j)) return j; // the grading object itself
      if (!first) first = j;
    }
  }
  // No valid grading object: the AI's JSON is broken somewhere — repair it
  // rather than settle for an inner object (one criterion's {band, feedback}).
  for (const body of bodies) {
    // the grade is the outermost object — a few starts are plenty (each try
    // scans the rest of the reply)
    for (let i = body.indexOf('{'), n = 0; i !== -1 && n < 12; i = body.indexOf('{', i + 1), n++) {
      const j = repairJson(body.slice(i));
      if (isGrade(j)) return j;
    }
  }
  return first;
}

// A band as a number or text ("6.5", "Band 6.5", "6,5").
function half(v) {
  if (v === null || v === undefined || v === '') return '';
  const m = typeof v === 'number' ? [String(v)] : String(v).replace(',', '.').match(/\d+(?:\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 9) return '';
  return Math.round(n * 2) / 2;
}

const bullets = (title, arr) => (arr.length ? `\n\n${title}\n${arr.map(x => `• ${x}`).join('\n')}` : '');

function writingResult(j, keys) {
  const sc = j.scores || j.bandScores || {};
  const pick = { taskAchievement: sc.taskAchievement ?? sc.task ?? sc.ta, coherence: sc.coherence ?? sc.cc, lexical: sc.lexical ?? sc.lr, grammar: sc.grammar ?? sc.gra };
  const scores = {};
  keys.forEach(k => { scores[k] = half(pick[k]); });
  const fixes = (Array.isArray(j.corrections) ? j.corrections : [])
    .filter(c => c && (c.original || c.corrected))
    .map(c => `${c.original || ''} → ${c.corrected || ''}${c.note ? ` (${c.note})` : ''}`);
  const missing = Array.isArray(j.missingStructures) ? j.missingStructures.filter(Boolean) : [];
  const note = String(j.feedbackVi || j.overallFeedback || j.feedback || '').trim()
    + bullets('Lỗi cần sửa:', fixes)
    + (missing.length ? `\n\nCấu trúc còn thiếu: ${missing.join('; ')}` : '');
  return { band: half(j.overallBand ?? j.bandEstimate ?? j.overall), scores, note };
}

const SPEAKING_CRITERIA = { fluency: 'fluencyCoherence', vocabulary: 'lexicalResource', grammar: 'grammaticalRangeAccuracy', pronunciation: 'pronunciation' };

function speakingResult(j, keys) {
  const cr = j.criteria || {};
  const scores = {};
  keys.forEach(k => { scores[k] = half(cr[SPEAKING_CRITERIA[k]]?.band ?? j[k]); });
  const perCrit = Object.entries(SPEAKING_CRITERIA)
    .map(([, ck]) => cr[ck]?.feedback)
    .filter(Boolean);
  const fixes = Object.values(cr).flatMap(c => (Array.isArray(c?.limitations) ? c.limitations : []))
    .filter(l => l && l.studentQuote && l.correction)
    .slice(0, 8)
    .map(l => `${l.studentQuote} → ${l.correction}${l.explanation ? ` (${l.explanation})` : ''}`);
  const prio = Array.isArray(j.priorityImprovements) ? j.priorityImprovements.filter(Boolean) : [];
  const note = String(j.overallFeedback || j.feedbackVi || j.feedback || '').trim()
    + bullets('Nhận xét theo tiêu chí:', perCrit)
    + bullets('Lỗi cần sửa:', fixes)
    + bullets('Ưu tiên cải thiện:', prio);
  return { band: half(j.overallBand), scores, note };
}

// "highlights" the prompt asks for (teacherReviewService HIGHLIGHT_INSTRUCTIONS):
// [{ quote, type: 'error'|'unnatural', fix, note }]. Replies that skipped it
// fall back to the speaking criteria's limitations (errors) and lexical
// features marked natural:false (unnatural).
const HL_MAX = 40;
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const UNNATURAL = /unnatural|awkward|tự nhiên|style|vietglish|phrasing/i;

function toHighlight(h) {
  if (!h || typeof h !== 'object') return null;
  const quote = str(h.quote ?? h.studentQuote ?? h.original ?? h.text).slice(0, 300);
  if (!quote) return null;
  const type = UNNATURAL.test(String(h.type ?? h.kind ?? h.category ?? '')) ? 'unnatural' : 'error';
  return {
    quote, type,
    fix: str(h.fix ?? h.correction ?? h.corrected ?? h.suggestion ?? h.better).slice(0, 300),
    note: str(h.note ?? h.explanation ?? h.reason ?? h.assessment).slice(0, 400),
  };
}

function highlightsOf(j) {
  const raw = j.highlights ?? j.marks ?? j.mistakes ?? j.errors;
  let list = Array.isArray(raw) ? raw.map(toHighlight).filter(Boolean) : [];
  if (!list.length && j.criteria) {
    const cr = j.criteria;
    const errs = Object.values(cr).flatMap(c => (Array.isArray(c?.limitations) ? c.limitations : []))
      .filter(l => l?.studentQuote && l?.correction)
      .map(l => toHighlight({ quote: l.studentQuote, fix: l.correction, note: l.explanation, type: 'error' }));
    const feats = cr.lexicalResource?.features || {};
    const odd = Object.values(feats).flatMap(v => (Array.isArray(v) ? v : []))
      .filter(f => f?.studentQuote && f.natural === false)
      .map(f => toHighlight({ quote: f.studentQuote, note: f.assessment, type: 'unnatural' }));
    list = [...errs, ...odd].filter(Boolean);
  }
  const seen = new Set();
  return list.filter(h => {
    const k = h.quote.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, HL_MAX);
}

// → { band, scores, note, highlights, parsed } ; band/scores entries are '' when absent.
export function parseExternalFeedback(text, kind, keys = []) {
  const j = extractJson(text);
  if (!j || typeof j !== 'object') {
    const scores = {};
    keys.forEach(k => { scores[k] = ''; });
    return { band: '', scores, note: String(text || '').trim().slice(0, NOTE_MAX), highlights: [], parsed: false };
  }
  const r = kind === 'speaking' ? speakingResult(j, keys) : writingResult(j, keys);
  return { ...r, note: r.note.trim().slice(0, NOTE_MAX), highlights: highlightsOf(j), parsed: true };
}
