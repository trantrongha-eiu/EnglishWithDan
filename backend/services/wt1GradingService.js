'use strict';

// Grading for the WT1 course (WT1Exercise). 8 objective types are graded
// locally here; the two full-essay types (paragraph_writing / full_task1)
// go through geminiService.checkEssay; sentence_writing is graded locally
// against its rubric on submit, then by the same AI from the cron
// (teacherReviewService.autoRegradePending) for the teacher to confirm. Reuses the shared normalize/levenshtein helpers.
const { levenshtein } = require('../utils/textMatch');
const geminiService = require('./geminiService');
const { TASK1_MIN_WORDS, task1TaDescriptors, SHARED_DESCRIPTORS, bandFromCriteria } = require('../utils/ieltsWritingRubric');

function normalize(str) {
  return String(str == null ? '' : str)
    .toLowerCase()
    .replace(/[.,!?;:'"()‘’“”–—-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// near-equal for a single blank / short answer
function fuzzyEqual(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.max(x.length, y.length) > 3 && levenshtein(x, y) <= 1) return true;
  return false;
}

function ratio(a, b) {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length, 1);
}

function contentWords(s) {
  return normalize(s).split(' ').filter((w) => w.length > 3);
}

// Like normalize() but punctuation INSIDE the sentence is kept (commas,
// semicolons, colons) — only case, curly quotes, spacing and the final
// full stop are ignored. Used where the fix itself may be punctuation
// ("Well I usually…" → "Well, I usually…").
function strictNorm(str) {
  return String(str == null ? '' : str)
    .toLowerCase()
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/\s+([,;:.!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?]+$/, '')
    .trim();
}
function strictDist(a, b) { return levenshtein(strictNorm(a), strictNorm(b)); }

// error_correction candidates: the answer + its `accept` list. An accept
// that is only the corrected word(s) ("amount", "is located") is turned into
// a full sentence by swapping it in for the item's errorSpan — the student
// always rewrites the whole sentence, so a bare fragment never matched.
function correctionCandidates(it) {
  const prompt = String(it.prompt || '');
  const span = String(it.errorSpan || '');
  const out = [it.answer];
  for (const acc of it.accept || []) {
    const short = String(acc).trim().split(/\s+/).length <= 3 && String(it.answer || '').split(/\s+/).length > 4;
    if (short && span && prompt.includes(span)) out.push(prompt.replace(span, String(acc).replace(/[.]+$/, '')));
    else out.push(acc);
  }
  return [...new Set(out.filter(Boolean))];
}

// One rewritten sentence vs the key. Near-misses (a typo) still pass, but
// the answer has to be strictly closer to the correction than to the
// original mistake: the 0.92 similarity alone let a student copy the WRONG
// sentence unchanged and get it marked right on any short sentence
// ("It help me relax." vs "It helps me relax." is 0.94 similar).
function correctionMatches(it, a) {
  if (a == null || !String(a).trim()) return false;
  const prompt = String(it.prompt || '');
  return correctionCandidates(it).some((c) => {
    const close = strictNorm(a) === strictNorm(c) || normalize(a) === normalize(c) || ratio(a, c) >= 0.92;
    // "Some sentences are already correct" items (Mindset) have key = prompt.
    if (!prompt || strictNorm(prompt) === strictNorm(c)) return close;
    return close && strictDist(a, c) < strictDist(a, prompt);
  });
}

// ── error_correction with exactMatch (Speaking + Writing book courses) ────────────
// The 0.92 similarity above also passes a long sentence whose fix is still
// wrong ("it starts to rain" for "it started to rain"). Here every word the
// student had to CHANGE must be exact; only words copied from the prompt may
// carry a one-letter typo. Short and full forms count as the same.
const NEGATIVES = { "won't": 'will not', "can't": 'can not', "shan't": 'shall not', cannot: 'can not' };
const ENDINGS = { "n't": 'not', "'m": 'am', "'re": 'are', "'ve": 'have', "'ll": 'will' };
// → one list of words per possible reading: "'s" = is / has, "'d" = would /
// had. The key itself has one meaning ("'s been" = has, otherwise is).
function correctionReadings(sentence, isKey) {
  const words = String(sentence == null ? '' : sentence).toLowerCase()
    .replace(/[‘’`´]/g, "'").replace(/[–—-]/g, ' ').replace(/[^\p{L}\p{N}' ]/gu, ' ')
    .split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
  let out = [[]];
  const push = (...options) => { out = out.flatMap((r) => options.map((o) => [...r, ...o])).slice(0, 64); };
  words.forEach((w, i) => {
    if (NEGATIVES[w]) { push(NEGATIVES[w].split(' ')); return; }
    const m = /^(.+?)(n't|'m|'re|'ve|'ll|'s|'d)$/.exec(w);
    if (!m) { push([w]); return; }
    if (ENDINGS[m[2]]) { push([m[1], ENDINGS[m[2]]]); return; }
    const [usual, other] = m[2] === "'s" ? ['is', 'has'] : ['would', 'had'];
    if (!isKey) push([m[1], usual], [m[1], other]);
    else push([m[1], /^(been|got|become|better)$/.test(words[i + 1] || '') ? other : usual]);
  });
  return out;
}
// Same words, other punctuation ("…from home, it reduces…" → "…from home. It
// reduces…"): the words alone can't tell the fix from the mistake, so the
// punctuation must be closer to the fix. ";" joins two sentences like ".".
function onlyPunctuationDiffers(prompt, c) {
  return strictNorm(prompt) !== strictNorm(c) && normalize(prompt) === normalize(c);
}
function hasThatPunctuation(prompt, c, a) {
  const typed = String(a).replace(/;/g, '.');
  return strictDist(typed, c) < strictDist(typed, prompt);
}
function correctionMatchesExactly(it, a) {
  if (a == null || !String(a).trim()) return false;
  const given = new Set(correctionReadings(it.prompt, true)[0]);
  const typed = correctionReadings(a, false);
  return correctionCandidates(it).some((c) => {
    const key = correctionReadings(c, true)[0];
    if (onlyPunctuationDiffers(it.prompt, c) && !hasThatPunctuation(it.prompt, c, a)) return false;
    return typed.some((words) => words.length === key.length && words.every((w, i) =>
      w === key[i] || (key[i].length > 3 && given.has(key[i]) && !given.has(w) && levenshtein(w, key[i]) <= 1)));
  });
}

// Pieces of a rubric target like "S + saw / witnessed / experienced + …":
// "…" / "+" separate parts that must ALL appear, " / " separates
// alternatives (any one will do). Formula placeholders (S, V, adj, noun…)
// and Vietnamese labels ("Chất rắn: …") are dropped.
const PLACEHOLDERS = new Set([
  's', 'v', 'o', 'n', 'x', 'y', 'adj', 'adv', 'adverb', 'adjective', 'noun', 'verb', 'ing', 'v3', 'v2', 'ved', 'sth', 'sb',
  'clause', 'n1', 'n2', 'a', 'an', 'direction', 'place', 'position', 'location', 'object', 'participle',
]);
const VI_CHARS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
function targetParts(t) {
  let s = String(t || '');
  const colon = s.indexOf(':');
  if (colon > 0 && colon < 30 && VI_CHARS.test(s.slice(0, colon))) s = s.slice(colon + 1);
  // "[Số liệu]" / "[location]" are slots, like "…"
  return s.split(/…|\.\.\.|\+|\[[^\]]*\]/)
    .map((part) => part.split(/\s*\/\s*/)
      .map((alt) => normalize(alt).split(' ').filter((w) => w && !PLACEHOLDERS.has(w) && !VI_CHARS.test(w)).join(' '))
      .filter((alt) => alt.replace(/\s/g, '').length > 2))
    .filter((alts) => alts.length);
}
// Was this target structure / word used in the (normalized) text? A long
// literal part (4+ words) also counts when all its content words are there,
// so one changed article doesn't hide a correctly used structure.
function targetUsed(t, norm) {
  const parts = targetParts(t);
  if (!parts.length) return false;
  const padded = ` ${norm} `;
  return parts.every((alts) => alts.some((alt) => {
    if (padded.includes(` ${alt} `) || norm.includes(alt)) return true;
    const words = alt.split(' ');
    const cw = words.filter((w) => w.length > 3);
    return words.length >= 4 && cw.length > 0 && cw.every((w) => padded.includes(` ${w} `));
  }));
}

const OBJECTIVE_TYPES = new Set([
  'mcq', 'gap_fill', 'error_correction', 'word_form',
  'categorize', 'matching', 'ordering', 'sentence_transform',
]);
const AI_TYPES = new Set(['paragraph_writing', 'full_task1']);

// ── objective grading ─────────────────────────────────────────────────
// `answers` is keyed by item id. Shapes per type:
//   mcq:               { q1: "A" }
//   gap_fill:          { q1: ["amount"] }              (one string per ____ marker)
//   error_correction:  { q1: "The number ... was ..." }
//   word_form:         { q1: "rose" }
//   categorize:        { q1: "amount" }               (category id)
//   matching:          { q1: "r3" }                   (chosen right-side id)
//   ordering:          { q1: ["b","a","c"] }          (token strings, reordered)
//   sentence_transform:{ q1: "..." }
function gradeObjective(exercise, answers = {}) {
  const items = exercise.items || [];
  const out = [];
  let got = 0;
  // exactMatch (Mindset tests): no 1-typo tolerance — "move" ≠ "moved".
  const same = exercise.exactMatch ? (x, y) => !!normalize(x) && normalize(x) === normalize(y) : fuzzyEqual;

  for (const it of items) {
    const a = answers[it.id];
    let correct = false;
    let correctAnswer = '';

    switch (exercise.type) {
      case 'mcq': {
        const opt = (it.options || []).find((o) => o.id === it.answer);
        correctAnswer = opt ? `${it.answer}. ${opt.text}` : String(it.answer || '');
        correct = a != null && String(a) === String(it.answer);
        break;
      }
      case 'gap_fill': {
        const blanks = it.blanks || [];
        const arr = Array.isArray(a) ? a : [a];
        correctAnswer = blanks.map((b) => (b.accept || [])[0] || '').join(' | ');
        correct = blanks.length > 0 && blanks.every((b, k) =>
          (b.accept || []).some((acc) => same(arr[k], acc)));
        break;
      }
      case 'error_correction': {
        correctAnswer = it.answer || '';
        correct = exercise.exactMatch ? correctionMatchesExactly(it, a) : correctionMatches(it, a);
        break;
      }
      case 'word_form': {
        const cands = [it.answer, ...(it.accept || [])].filter(Boolean);
        correctAnswer = it.answer || cands[0] || '';
        correct = cands.some((c) => same(a, c));
        break;
      }
      case 'categorize': {
        const cat = (exercise.categories || []).find((c) => c.id === it.category);
        correctAnswer = cat ? cat.label : String(it.category || '');
        correct = a != null && String(a) === String(it.category);
        break;
      }
      case 'matching': {
        // items carry the correct pairing in order; the right column is
        // shuffled client-side and sends back the chosen right-side text.
        correctAnswer = it.right || '';
        correct = a != null && normalize(a) === normalize(it.right);
        break;
      }
      case 'ordering': {
        const want = (it.answer || []).map(normalize);
        const gotArr = (Array.isArray(a) ? a : []).map(normalize);
        correctAnswer = (it.answer || []).join(' → ');
        correct = want.length > 0 && want.length === gotArr.length &&
          want.every((w, i) => w === gotArr[i]);
        break;
      }
      case 'sentence_transform': {
        // Most items carry `sampleAnswers`, but a few were authored in the
        // error_correction/word_form shape (`answer` + `accept`) — accept
        // either so a mis-shaped item isn't graded against an empty key
        // (which marked every submission wrong — e.g. T1-L04-E03).
        const samples = [
          ...(it.sampleAnswers || []),
          ...(it.answer ? [it.answer] : []),
          ...(it.accept || []),
        ].filter(Boolean);
        correctAnswer = samples[0] || '';
        const best = samples.reduce((m, s) => Math.max(m, ratio(a, s)), 0);
        if (best >= 0.85) correct = true;
        else {
          // keyword coverage of the closest sample
          const cw = contentWords(correctAnswer);
          const u = normalize(a);
          const cov = cw.length ? cw.filter((w) => u.includes(w)).length / cw.length : 0;
          correct = cw.length > 0 && cov >= 0.8;
        }
        break;
      }
      default:
        break;
    }

    if (correct) got += 1;
    out.push({ id: it.id, correct, correctAnswer, explanation: it.explanation || '' });
  }

  const maxScore = items.length;
  return {
    score: maxScore ? Math.round((got / maxScore) * 100) : 0,
    correctCount: got,
    maxScore,
    items: out,
  };
}

// ── AI batch grading for open-ended sentence_transform exercises ───────
// Content authors already mark a free-composition sentence_transform
// exercise (e.g. "viết một câu hoàn chỉnh cho mỗi gợi ý, dùng cấu trúc
// yêu cầu" — many valid phrasings) with autoGrade:false, vs. the narrower
// one-answer translation drills left autoGrade:true/unset — that flag was
// authored with intent but silently ignored by /check (BUG-091: every
// sentence_transform exercise, autoGrade flag or not, went through the
// exact-ish Levenshtein/keyword check above, which a free-composition
// answer can legitimately fail while being completely correct). Honour it:
// autoGrade:false routes through Gemini (batched, all items in the
// exercise in one call — the runner always submits them together), same
// "grade fairly by meaning, not exact wording" grading Task 2's weekly
// Dịch câu practice already uses (task2PracticeService/gradeT2Question).
function needsAiGrading(exercise) {
  return exercise.type === 'sentence_transform' && exercise.autoGrade === false;
}

async function gradeSentenceTransformBatch(exercise, answers = {}) {
  const items = exercise.items || [];
  // The frontend now guides most students through an exact-copy typing
  // drill (WbwDrill — see writing-task1.html/writing-task2-course.html)
  // rather than free composition, so most submissions already match
  // sampleAnswers exactly/near-exactly. Run the fast local check FIRST and
  // only spend a Gemini call on the items it actually rejects — a
  // genuinely different phrasing, or free-typed text that bypassed the
  // drill. The common case (drill completed) never leaves the server at
  // all: no latency, no API cost, for a verdict AI would reach anyway.
  const local = gradeObjective(exercise, answers);
  // A freeWrite `free` item is the student's own sentence: the local
  // similarity-to-sample check means nothing there, so every non-blank one
  // goes to AI (a blank one is simply wrong).
  const freeIds = new Set(items.filter((it) => isFreeItem(exercise, it)).map((it) => it.id));
  const disputedIds = new Set(local.items
    .filter((r) => (freeIds.has(r.id) ? String(answers[r.id] || '').trim() : !r.correct))
    .map((r) => r.id));
  if (!disputedIds.size) return { ...local, aiGraded: false };
  const disputed = items.filter((it) => disputedIds.has(it.id));

  try {
    const batchInput = disputed.map((it) => ({
      id: it.id, prompt: it.prompt, cue: it.cue, free: freeIds.has(it.id),
      sampleAnswers: it.sampleAnswers, userAnswer: String(answers[it.id] || ''),
    }));
    const graded = await geminiService.gradeSentenceBatch(batchInput);
    const byId = new Map(graded.map((g) => [g.id, g]));
    let got = 0;
    const out = items.map((it) => {
      if (!disputedIds.has(it.id)) {
        const row = local.items.find((r) => r.id === it.id);
        got += 1; // only non-disputed (i.e. locally correct) items reach here
        return row;
      }
      const g = byId.get(it.id);
      const correct = !!(g && g.isCorrect);
      if (correct) got += 1;
      return {
        id: it.id,
        correct,
        correctAnswer: (it.sampleAnswers || [])[0] || '',
        explanation: (g && g.feedbackVi) || it.explanation || '',
      };
    });
    const maxScore = items.length;
    return {
      score: maxScore ? Math.round((got / maxScore) * 100) : 0,
      correctCount: got,
      maxScore,
      items: out,
      aiGraded: true,
    };
  } catch (err) {
    // Gemini unavailable/timeout/quota/malformed response — a student must
    // never be blocked from checking their work over an AI hiccup. Fall
    // back to the local verdict (the disputed items stay marked wrong,
    // same as before AI grading existed at all). Own sentences can't be
    // compared with a sample, so they get the offline check instead.
    if (!freeIds.size) return { ...local, aiGraded: false, aiError: err.message };
    let got = 0;
    const out = local.items.map((r) => {
      const it = items.find((x) => x.id === r.id) || {};
      if (!freeIds.has(r.id)) { if (r.correct) got += 1; return r; }
      const v = offlineFreeCheck(it, answers[r.id]);
      if (v.correct) got += 1;
      return { ...r, correct: v.correct, explanation: v.note + (it.explanation ? ' ' + it.explanation : '') };
    });
    const maxScore = items.length;
    return {
      score: maxScore ? Math.round((got / maxScore) * 100) : 0,
      correctCount: got, maxScore, items: out, aiGraded: false, aiError: err.message,
    };
  }
}

function isFreeItem(exercise, it) {
  return !!(exercise && exercise.freeWrite && it && it.free);
}

// "It is … that" / "not only ... but also" → the parts, which must appear in
// that order; a plain phrase is one part. Whole-word match, case-insensitive.
function phraseUsed(sentence, phrase) {
  const s = ' ' + normalize(sentence) + ' ';
  const parts = String(phrase || '').split(/…|\.\.\./).map((p) => normalize(p)).filter(Boolean);
  if (!parts.length) return false;
  let from = 0;
  for (const p of parts) {
    const i = s.indexOf(' ' + p + ' ', from);
    if (i < 0) return false;
    from = i + p.length + 1;
  }
  return true;
}

// Own-sentence check without AI: long enough to be a real sentence and uses
// one of the item's `useAny` phrases (falls back to the cue's "/"-separated
// alternatives). Lenient on purpose: it only runs when AI grading is down.
function offlineFreeCheck(it, answer) {
  const a = String(answer || '').trim();
  const words = a.split(/\s+/).filter(Boolean).length;
  if (words < 5) return { correct: false, note: 'Câu quá ngắn — hãy viết một câu hoàn chỉnh (ít nhất 5 từ).' };
  // useAny: [] = no phrase to look for (participle clauses, tenses…)
  const want = Array.isArray(it.useAny)
    ? it.useAny
    : String(it.cue || '').split('/').map((x) => x.trim()).filter(Boolean);
  if (want.length && !want.some((p) => phraseUsed(a, p))) {
    return { correct: false, note: `Câu chưa dùng ${want.map((p) => '"' + p + '"').join(' / ')}.` };
  }
  return { correct: true, note: 'AI đang bận nên mới kiểm tra câu có dùng đúng từ yêu cầu; hãy so với câu mẫu.' };
}

// ── local grading for sentence_writing (rubric-based, no AI) ───────────
function gradeWritingLocal(exercise, responses = []) {
  const text = (Array.isArray(responses) ? responses : [responses]).join('\n').trim();
  const norm = normalize(text);
  const rubric = exercise.rubric || {};
  const words = text.split(/\s+/).filter(Boolean).length;

  // A pure formula with no literal words left ("S + V + adverb + by … to …")
  // can't be spotted in text — it isn't counted for or against the student.
  const targets = [...(rubric.targetStructures || []), ...(rubric.targetVocab || [])].filter((t) => targetParts(t).length);
  // The old key ("first two 4+-letter words of the target") could never
  // match targets like "aged 65 and over" or "their … counterparts" — the
  // two words are never side by side in a real sentence.
  const used = targets.filter((t) => targetUsed(t, norm));
  // mustUse can't exceed the number of targets (T1-L14-E04 asked for 8 of 2,
  // so even a perfect answer topped out at 2/8).
  const mustUse = Math.max(1, Math.min(rubric.mustUse || 3, targets.length));
  const enoughWords = !rubric.minWords || words >= rubric.minWords;

  let score = 0;
  if (targets.length) score += Math.round((Math.min(used.length, mustUse) / mustUse) * 60);
  else score += 40;
  if (enoughWords) score += 25;
  if (words > 0) score += 15;
  score = Math.min(100, score);

  const checklist = [
    { label: `Đủ độ dài (${rubric.minWords || '—'} từ)`, ok: enoughWords, detail: `${words} từ` },
    ...(targets.length ? [{ label: `Dùng ≥ ${mustUse} cấu trúc/từ mục tiêu`, ok: used.length >= mustUse, detail: `${used.length} phát hiện được` }] : []),
    ...(rubric.checklist || []).map((c) => ({ label: c, ok: null })),
  ];
  return {
    graded: 'local',
    score,
    isCorrect: score >= 60,
    feedbackVi: score >= 80 ? '✅ Bài viết đạt yêu cầu — bám sát rubric.'
      : score >= 60 ? '📝 Tạm ổn — còn thiếu một vài cấu trúc/từ mục tiêu, xem checklist.'
        : '❌ Chưa đạt — đọc lại rubric và bổ sung các cấu trúc mục tiêu.',
    checklist,
    sampleAnswer: rubric.sampleAnswer || '',
  };
}

// ── AI grading for paragraph_writing / full_task1 ─────────────────────
const IMG_RE = /^https?:\/\/\S+\.(png|jpe?g|webp|gif)(\?\S*)?$/i;
const MAX_IMAGES = 4;
const SAMPLE_MAX = 5000;

// Chart images the student wrote about: stimulus.imageUrl plus image links
// sitting in a table stimulus (e.g. "Graph 1 | <topic> | <chart url>" rows —
// a homework covering several charts). Capped so one call stays small.
function exerciseImageUrls(exercise) {
  const st = exercise.stimulus || {};
  const urls = [];
  if (st.imageUrl) urls.push(st.imageUrl);
  for (const row of st.rows || []) {
    for (const cell of row || []) if (IMG_RE.test(String(cell || '').trim())) urls.push(String(cell).trim());
  }
  return [...new Set(urls)].slice(0, MAX_IMAGES);
}

// The question exactly as the student saw it: title, instruction, stimulus
// (caption / text / table — image links replaced by "[ảnh n]"), sub-prompts.
// Before this the grader only got `instruction`, so e.g. "write the Body
// paragraphs for the 4 graphs of Buổi 9" reached the AI without the 4 graphs.
function questionText(exercise) {
  const st = exercise.stimulus || {};
  const urls = exerciseImageUrls(exercise);
  const lines = [];
  if (exercise.title) lines.push(`Tên bài: ${exercise.title}`);
  if (exercise.instruction) lines.push(`Đề bài / yêu cầu: ${exercise.instruction}`);
  if (st.caption) lines.push(`Tư liệu: ${st.caption}`);
  if (st.text) lines.push(String(st.text).trim());
  if (st.headers && st.headers.length) lines.push(st.headers.join(' | '));
  for (const row of st.rows || []) {
    lines.push((row || []).map((c) => {
      const u = String(c || '').trim();
      if (!IMG_RE.test(u)) return u;
      const n = urls.indexOf(u);
      return n >= 0 ? `[ảnh ${n + 1}]` : '[ảnh]';
    }).filter(Boolean).join(' | '));
  }
  if (st.note) lines.push(`Ghi chú: ${st.note}`);
  const prompts = (exercise.items || []).map((it) => it.prompt).filter(Boolean);
  if (prompts.length) lines.push('Các câu hỏi:\n' + prompts.map((q, i) => `${i + 1}. ${q}`).join('\n'));
  if (exercise.wordBank && exercise.wordBank.length) lines.push(`Từ gợi ý: ${exercise.wordBank.join(', ')}`);
  return lines.filter(Boolean).join('\n');
}

// The student's answer, one block per answer box, labelled with the
// question/chart it belongs to when the counts line up.
function formatResponses(exercise, responses = []) {
  const arr = (Array.isArray(responses) ? responses : [responses]).map((r) => String(r || '').trim());
  if (arr.length <= 1) return arr.join('').trim();
  const prompts = (exercise.items || []).map((it) => it.prompt).filter(Boolean);
  const rows = (exercise.stimulus && exercise.stimulus.rows) || [];
  const labelOf = (i) => {
    if (prompts.length === arr.length) return prompts[i];
    if (rows.length === arr.length) return (rows[i] || []).filter((c) => !IMG_RE.test(String(c || '').trim())).slice(0, 2).join(' — ');
    return '';
  };
  return arr.map((r, i) => {
    const label = labelOf(i);
    return `[Ô ${i + 1}${label ? ` — ${label}` : ''}]\n${r || '(bỏ trống)'}`;
  }).join('\n\n');
}

const JSON_SHAPE =
  '{"scores":{"taskAchievement":<0-9>,"coherence":<0-9>,"lexical":<0-9>,"grammar":<0-9>},' +
  '"overallBand":<0-9, bội số của 0.5>,' +
  '"feedbackVi":"<nhận xét tiếng Việt 3–5 câu: làm tốt gì, cần sửa gì, theo đúng yêu cầu đề>",' +
  '"corrections":[{"original":"<cụm sai trích nguyên văn>","corrected":"<cách sửa>","note":"<giải thích ngắn tiếng Việt>"}],' +
  '"usedStructures":["<cấu trúc/từ mục tiêu đã dùng>"],"missingStructures":["<cấu trúc/từ mục tiêu còn thiếu>"],' +
  '"sentenceFeedback":[{"sentence":"<câu>","comment":"<nhận xét tiếng Việt>"}]}';

// A handful of separate sentences can't show the range / organisation that
// bands 8–9 describe, however correct they are (user decision 2026-12-31).
const SENTENCE_MAX_BAND = 7;

const countWords = (responses) => (Array.isArray(responses) ? responses : [responses])
  .join(' ').trim().split(/\s+/).filter(Boolean).length;

// Band descriptors + strictness rules — the same text the standalone Task 1
// / Task 2 grader uses. Without them the model just handed out 8–9 for any
// tidy answer.
function bandStandard(exercise, responses) {
  const st = exercise.stimulus || {};
  const lines = ['\n=== CHUẨN CHẤM BAND (bắt buộc) ==='];
  if (exercise.type === 'full_task1') {
    const canCheckData = !!(exerciseImageUrls(exercise).length || (st.rows || []).length || st.text);
    lines.push(task1TaDescriptors({ wordCount: countWords(responses), canCheckData }), '');
  }
  lines.push(SHARED_DESCRIPTORS);
  if (exercise.type === 'sentence_writing') {
    lines.push(`TRẦN ĐIỂM: bài viết câu rời — mỗi tiêu chí TỐI ĐA ${SENTENCE_MAX_BAND}.0 dù không có lỗi nào. Câu đúng nhưng đơn giản / chép theo mẫu là khoảng 5–6; chỉ cho ${SENTENCE_MAX_BAND} khi các câu đa dạng cấu trúc, từ vựng chính xác và gần như không lỗi.`);
  }
  lines.push('Điểm phải khớp với các lỗi trong "corrections": nhiều lỗi ngữ pháp thì grammar không thể cao. Làm đúng yêu cầu bài tập KHÔNG đồng nghĩa với band 8–9.');
  lines.push('overallBand = trung bình cộng 4 tiêu chí, làm tròn XUỐNG 0.5.');
  return lines.join('\n');
}

function buildAiPrompt(exercise, responses = []) {
  const r = exercise.rubric || {};
  const lines = [
    'Bạn là giám khảo IELTS Writing nghiêm khắc, chấm một bài tập trong giáo trình theo ĐÚNG đề dưới đây. Cho điểm đúng với những gì học sinh viết ra: không châm chước, không đoán ý, không nâng điểm vì học sinh cố gắng.',
    '\n=== ĐỀ BÀI ===',
    questionText(exercise),
  ];
  const imgs = exerciseImageUrls(exercise);
  if (imgs.length) lines.push(`\nĐính kèm ${imgs.length} ảnh biểu đồ (theo thứ tự [ảnh 1]…[ảnh ${imgs.length}]) — đối chiếu số liệu học sinh viết với ảnh.`);
  lines.push('\n=== TIÊU CHÍ ===');
  if (r.minWords) lines.push(`Độ dài mục tiêu: ≥ ${r.minWords} từ${r.maxWords ? ` (≤ ${r.maxWords})` : ''}.`);
  if (r.targetStructures && r.targetStructures.length) {
    lines.push(`Cấu trúc mục tiêu cần xuất hiện (ít nhất ${r.mustUse || 3}): ${r.targetStructures.join('; ')}.`);
  }
  if (r.checklist && r.checklist.length) {
    lines.push(`Yêu cầu cụ thể:\n- ${r.checklist.join('\n- ')}`);
  }
  if (exercise.type === 'sentence_writing') {
    lines.push('Đây là bài VIẾT CÂU RỜI (mỗi ô / mỗi dòng là một câu riêng), KHÔNG phải đoạn văn — chấm từng câu: đúng ngữ pháp, dùng đúng từ/cấu trúc đề yêu cầu, đúng nội dung/số liệu đề cho. Chấm 4 tiêu chí IELTS (0–9) theo mức độ các câu làm được điều đó: taskAchievement = các câu có làm đúng yêu cầu đề không; coherence chỉ xét từng câu có rõ ý, mạch lạc (không trừ điểm vì các câu không nối thành đoạn, không có mở bài/kết bài). Liệt kê MỌI lỗi sai trong "corrections" (trích nguyên văn), câu nào sai thì nêu rõ trong "feedbackVi".');
  } else if (exercise.type === 'full_task1') {
    lines.push('Đây là một bài IELTS Writing Task 1 hoàn chỉnh — chấm theo 4 tiêu chí (Task Achievement, Coherence & Cohesion, Lexical Resource, Grammatical Range & Accuracy), mỗi tiêu chí 0–9.');
  } else {
    lines.push('Đây là bài luyện MỘT PHẦN của bài viết — chấm theo 4 tiêu chí IELTS (0–9) nhưng CHỈ đánh giá phần đề yêu cầu: không trừ điểm vì thiếu phần đề không yêu cầu (VD đề chỉ yêu cầu Body thì không trừ vì thiếu Introduction/Overview), bỏ qua mục checklist không áp dụng cho phần này. Nếu có nhiều ô/biểu đồ, xét từng ô rồi cho một band chung.');
  }
  if (r.commonErrors && r.commonErrors.length) {
    lines.push(`Đối chiếu với các lỗi hay gặp: ${r.commonErrors.join('; ')}.`);
  }
  if (r.bandFocus && r.bandFocus.length) {
    lines.push(`Trình độ người học: ${r.bandFocus.join(', ')} — chấm theo band descriptors nhưng nhận xét phù hợp trình độ này (KHÔNG nâng band vì trình độ thấp).`);
  }
  lines.push(bandStandard(exercise, responses));
  if (r.sampleAnswer) {
    const sample = String(r.sampleAnswer);
    lines.push(`\n=== BÀI MẪU (chỉ để đối chiếu ý/số liệu — KHÔNG bắt học sinh viết giống) ===\n${sample.length > SAMPLE_MAX ? `${sample.slice(0, SAMPLE_MAX)} …` : sample}`);
  }
  // checkEssay's system instruction only says "respond in JSON" — without the
  // shape spelled out the model invents its own keys and gradeWritingAI below
  // reads nulls (no bands, no feedback, no corrections on screen).
  lines.push(`\nTrả về DUY NHẤT một object JSON đúng cấu trúc sau:\n${JSON_SHAPE}`);
  return lines.filter(Boolean).join('\n');
}

// Gemini's JSON (or one pasted from an outside AI) → the aiFeedback shape
// WT1Submission stores; tolerates a few alternative key names.
// A band as a number 0–9 ("6.5", "Band 6", 7 → 6.5, 6, 7), else null
function toBand(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number((String(v).match(/\d+(?:[.,]\d+)?/) || [''])[0].replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 9 ? n : null;
}

// `exercise` + `responses` given: the caps the prompt asks for are enforced
// here too, in case the model ignores them.
function normalizeAiResult(raw, model = 'gemini', exercise = null, responses = []) {
  const scores = raw.scores || raw.bandScores || {};
  const criteria = {
    taskAchievement: toBand(scores.taskAchievement ?? scores.task ?? scores.ta),
    coherence: toBand(scores.coherence ?? scores.cc),
    lexical: toBand(scores.lexical ?? scores.lr),
    grammar: toBand(scores.grammar ?? scores.gra),
  };
  const type = exercise && exercise.type;
  if (type === 'full_task1' && criteria.taskAchievement != null && countWords(responses) < TASK1_MIN_WORDS) {
    criteria.taskAchievement = Math.min(criteria.taskAchievement, 5);
  }
  const maxBand = type === 'sentence_writing' ? SENTENCE_MAX_BAND : 9;
  for (const k of Object.keys(criteria)) {
    if (criteria[k] != null) criteria[k] = Math.min(criteria[k], maxBand);
  }
  // The band is computed from the criteria (rounded down, like the
  // standalone essays), not taken from the model; its own overall band only
  // counts when a criterion is missing. (A null band kept the row in the
  // cron's "no AI band yet" query: re-graded every 10 minutes forever.)
  const have = Object.values(criteria).filter((x) => x != null);
  let band = have.length === 4 ? null : toBand(raw.overallBand ?? raw.bandEstimate ?? raw.overall);
  if (band == null && have.length) band = bandFromCriteria(have);
  if (band != null) band = Math.min(Math.floor(band * 2) / 2, maxBand);
  return {
    graded: 'ai',
    model,
    scores: criteria,
    bandEstimate: band,
    feedbackVi: raw.feedbackVi || raw.overallFeedback || raw.feedback || '',
    corrections: Array.isArray(raw.corrections) ? raw.corrections : [],
    usedStructures: Array.isArray(raw.usedStructures) ? raw.usedStructures : [],
    missingStructures: Array.isArray(raw.missingStructures) ? raw.missingStructures : [],
  };
}

async function gradeWritingAI(exercise, responses = []) {
  const imgs = exerciseImageUrls(exercise);
  const raw = await geminiService.checkEssay(
    buildAiPrompt(exercise, responses), formatResponses(exercise, responses),
    imgs.length > 1 ? imgs : (imgs[0] || undefined),
  );
  const out = normalizeAiResult(raw, 'gemini', exercise, responses);
  // every caller falls back on a throw (rubric grade on submit, a counted
  // retry in cron/courseWritingAutoGrade) — never store a band-less grade
  if (out.bandEstimate == null) throw new Error('AI không trả về band điểm');
  return out;
}

// Everything an outside AI (ChatGPT, Claude…) needs to grade the same
// submission — the admin "📋 Copy prompt" button. Chart links are listed
// since a pasted prompt can't carry the image files.
function buildExternalPrompt(exercise, responses = []) {
  const imgs = exerciseImageUrls(exercise);
  return [
    buildAiPrompt(exercise, responses),
    imgs.length ? `\nLink ảnh biểu đồ:\n${imgs.map((u, i) => `[ảnh ${i + 1}] ${u}`).join('\n')}` : '',
    `\n**Bài làm của học sinh:**\n<<<STUDENT_ESSAY_START>>>\n${formatResponses(exercise, responses)}\n<<<STUDENT_ESSAY_END>>>`,
  ].filter(Boolean).join('\n');
}

module.exports = {
  OBJECTIVE_TYPES, AI_TYPES,
  normalize, fuzzyEqual, ratio,
  gradeObjective, needsAiGrading, gradeSentenceTransformBatch, offlineFreeCheck, phraseUsed,
  gradeWritingLocal, gradeWritingAI, buildAiPrompt,
  buildExternalPrompt, normalizeAiResult, exerciseImageUrls, formatResponses, questionText,
};
