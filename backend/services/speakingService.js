'use strict';

// Extracted from controllers/speaking.controller.js, verbatim logic.
const mongoose = require('mongoose');
const SpeakingQuestion = require('../models/SpeakingQuestion');
const SpeakingMaterial = require('../models/SpeakingMaterial');
const SpeakingAttempt = require('../models/SpeakingAttempt');
const { checkSpeaking, checkSpeakingLite, generateSampleAnswer, generateImprovedAnswer, PART2_FULL_DURATION_SEC } = require('./geminiService');
const {
  checkSpeakingGroq, generateSampleAnswerGroq, generateImprovedAnswerGroq, transcribeSpeechGroq,
  VERBATIM_PROMPT,
} = require('./groqService');
const speechWordTiming = require('./speechWordTiming');
const { sanitizeAnswerReviews, sanitizeCriteriaSummary } = require('./speakingSessionReview');
const { checkSpeakingMistral, _voxtralFormat } = require('./mistralService');
const { isV2, normalizeSpeakingV2, candidateText } = require('./speakingScoringV2');
const badgeService = require('./badgeService');
const { awardPracticeFlames } = require('./streakBonusService');
const { isFlameRole } = require('../constants/shop');
const speakingHeld = require('../utils/speakingHeld');

// Daniel's Speaking textbook's 7 Part 2 cue-card groups — same taxonomy
// the first Speaking course's Part 2 module (retired 2026-12-29) already
// teaches. Order here drives display order everywhere groups are listed.
const SPEAKING_GROUPS = [
  { code: 'people', label: 'Nhóm 1: People (Người)' },
  { code: 'places', label: 'Nhóm 2: Places (Địa điểm)' },
  { code: 'objects', label: 'Nhóm 3: Objects (Đồ vật)' },
  { code: 'events', label: 'Nhóm 4: Events (Sự kiện)' },
  { code: 'activities_skills', label: 'Nhóm 5: Activities / Skills' },
  { code: 'nature_science', label: 'Nhóm 6: Nature / Animals / Science' },
  { code: 'culture_media', label: 'Nhóm 7: Culture / Media / Stories' },
];

// `topics`: flat sorted list (unchanged shape, still used by any caller that
// just wants the plain list). `groups`: only populated for part 2/3 — each
// topic bucketed into one of the 7 SPEAKING_GROUPS above (plus a trailing
// "Khác" bucket for any topic not yet tagged with a group, so a new topic
// added before someone assigns it a group still shows up rather than
// silently disappearing from the grouped view).
async function listTopics(part) {
  const filter = applyPartFilter({ isActive: true }, part);
  const topics = await SpeakingQuestion.distinct('topic', filter);
  topics.sort();

  let groups = [];
  if (Number(part) === 2 || Number(part) === 3) {
    const rows = await SpeakingQuestion.find(filter).select('topic group').lean();
    const groupByTopic = new Map();
    for (const r of rows) if (!groupByTopic.has(r.topic)) groupByTopic.set(r.topic, r.group || null);
    const topicsByGroup = new Map(SPEAKING_GROUPS.map(g => [g.code, []]));
    const ungrouped = [];
    for (const [topic, g] of groupByTopic) {
      if (g && topicsByGroup.has(g)) topicsByGroup.get(g).push(topic);
      else ungrouped.push(topic);
    }
    groups = SPEAKING_GROUPS
      .map(g => ({ ...g, topics: topicsByGroup.get(g.code).sort() }))
      .filter(g => g.topics.length);
    if (ungrouped.length) groups.push({ code: null, label: 'Khác', topics: ungrouped.sort() });
  }

  return { topics, groups };
}

// Excluded from both student-facing listing queries below (security audit
// finding BUG-006): sampleAnswer/hints are cached directly on the question
// doc the first time ANY student reveals them (see getSampleAnswer/
// getSpeakingHints below, backing the dedicated POST /sample-answer and
// POST /hints reveal endpoints frontend/js/speaking.js already exclusively
// uses) — so once even one student had revealed a question, every future
// listing of it leaked the answer/hints to every other student before they
// ever attempted it. The reveal endpoints' own .select('sampleAnswer'/
// 'hints') cache reads are intentional and untouched; only these two
// listing paths were ever a leak.
const LISTING_EXCLUDED_FIELDS = '-sampleAnswer -hints';

// ?part= from the query string: 1/2/3, or absent/'all' (no filter). Anything
// else (?part=abc) matches nothing — Number('abc') used to reach Mongo as
// NaN and 500 the topic list, the question list and "Câu ngẫu nhiên".
function applyPartFilter(filter, part) {
  if (part == null || part === '' || part === 'all') return filter;
  const n = Number(part);
  filter.part = [1, 2, 3].includes(n) ? n : -1;
  return filter;
}

// What the client sends with an answer, made safe to store: a malformed
// duration ("abc") or questionId used to fail the attempt's save — the
// student still got a band, but nothing reached History or homework, and the
// mock test's Speaking step got attemptId null and could not move on.
function cleanDuration(d) {
  const n = Number(d);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 24 * 3600) : 0;
}
function cleanQuestionId(id) {
  if (!id || !mongoose.isValidObjectId(id)) return null;
  return String(new mongoose.Types.ObjectId(String(id))) === String(id) ? id : null;
}
const asText = (v) => (typeof v === 'string' ? v : '');

async function getRandomQuestion({ topic, part }) {
  const filter = { isActive: true };
  if (topic && topic !== 'all') filter.topic = topic;
  applyPartFilter(filter, part);

  const count = await SpeakingQuestion.countDocuments(filter);
  if (count === 0) return null;

  const skip = Math.floor(Math.random() * count);
  return SpeakingQuestion.findOne(filter).select(LISTING_EXCLUDED_FIELDS).skip(skip).lean();
}

// Single question by id — used by the full mock test's Speaking step, which
// assigns one specific Part 2 cue card at start and must re-fetch exactly
// that one when the student reaches the Speaking sitting. sampleAnswer/hints
// stay excluded (same leak concern as the listing queries — the student is
// about to attempt it).
async function getQuestionById(id) {
  return SpeakingQuestion.findOne({ _id: id, isActive: true }).select(LISTING_EXCLUDED_FIELDS).lean();
}

// ── Topic sets (homework "Speaking (Theo topic)") ─────────────────────────
// One assignable set per Part 1 topic (all its questions) and per Part 2 cue
// card (the card + every Part 3 question of the same topic). A set is
// identified by an "anchor" question id: the topic's first Part 1 question,
// or the Part 2 card itself — so it fits Assignment's ObjectId resourceId.
// Questions come in bank order (_id) so a topic's follow-ups stay in order.
function topicSetLabel(anchor) {
  return anchor.part === 2 ? `Part 2+3 · ${anchor.topic}` : `Part ${anchor.part} · ${anchor.topic}`;
}

// The anchor's whole set: { anchorId, part, topic, label, questions }.
// Inactive questions are left out; null when the anchor itself is gone.
async function getTopicSet(anchorId, { select = LISTING_EXCLUDED_FIELDS } = {}) {
  const anchor = await SpeakingQuestion.findById(anchorId).select('topic part').lean();
  if (!anchor) return null;
  const sets = await topicSetsFor([anchor], { select });
  return sets.get(String(anchor._id)) || null;
}

// Many anchors at once (completion checks) — one query for every set.
// anchors: [{ _id, topic, part }] → Map<anchorId, set>.
async function topicSetsFor(anchors, { select = LISTING_EXCLUDED_FIELDS } = {}) {
  const out = new Map();
  if (!anchors.length) return out;
  const topics = [...new Set(anchors.map((a) => a.topic))];
  const rows = await SpeakingQuestion.find({ isActive: true, topic: { $in: topics } })
    .select(select).sort({ _id: 1 }).lean();
  for (const a of anchors) {
    const sameTopic = rows.filter((q) => q.topic === a.topic);
    let questions;
    if (a.part === 2) {
      const card = sameTopic.find((q) => String(q._id) === String(a._id));
      questions = [...(card ? [card] : []), ...sameTopic.filter((q) => q.part === 3)];
    } else {
      questions = sameTopic.filter((q) => q.part === a.part);
    }
    out.set(String(a._id), { anchorId: a._id, part: a.part, topic: a.topic, label: topicSetLabel(a), questions });
  }
  return out;
}

// Admin picker rows: every Part 1 topic + every Part 2 card.
// part: 1 | 2 | null (both). words: RegExps that must all match topic or wording.
async function listTopicSets({ part = null, words = [] } = {}) {
  const parts = part === 1 ? [1] : part === 2 ? [2, 3] : [1, 2, 3];
  const rows = await SpeakingQuestion.find({ isActive: true, part: { $in: parts } })
    .select('topic part question group').sort({ _id: 1 }).lean();
  const p1 = new Map(); // topic -> questions
  const p3Count = new Map(); // topic -> Part 3 count
  const cards = [];
  for (const q of rows) {
    if (q.part === 1) { if (!p1.has(q.topic)) p1.set(q.topic, []); p1.get(q.topic).push(q); }
    else if (q.part === 2) cards.push(q);
    else p3Count.set(q.topic, (p3Count.get(q.topic) || 0) + 1);
  }
  const groupLabel = new Map(SPEAKING_GROUPS.map((g) => [g.code, g.label]));
  const items = [];
  for (const [topic, qs] of p1) {
    items.push({ _id: qs[0]._id, label: topicSetLabel(qs[0]), meta: `${qs.length} câu`, part: 1, topic,
      _text: `${topic} ${qs.map((q) => q.question).join(' ')}` });
  }
  for (const c of cards) {
    const n3 = p3Count.get(c.topic) || 0;
    items.push({ _id: c._id, label: topicSetLabel(c), part: 2, topic: c.topic,
      meta: [n3 ? `Cue card + ${n3} câu Part 3` : 'Cue card (chưa có Part 3)', groupLabel.get(c.group)].filter(Boolean).join(' · '),
      _text: `${c.topic} ${c.question}` });
  }
  return items
    .filter((it) => words.every((re) => re.test(it._text)))
    .sort((a, b) => a.part - b.part || a.topic.localeCompare(b.topic))
    .map(({ _text, ...it }) => it);
}

// A whole-topic run's question ids from the client, cleaned: valid ids
// only, no repeats, capped; answered ⊆ session. Undefined when absent.
const MAX_SESSION_QUESTIONS = 60;
function cleanSessionIds(sessionQuestionIds, answeredQuestionIds) {
  if (!Array.isArray(sessionQuestionIds) || !sessionQuestionIds.length) return {};
  const ok = (x) => mongoose.isValidObjectId(x) && String(new mongoose.Types.ObjectId(String(x))) === String(x);
  const session = [...new Set(sessionQuestionIds.map(String).filter(ok))].slice(0, MAX_SESSION_QUESTIONS);
  if (!session.length) return {};
  const inSession = new Set(session);
  const answered = Array.isArray(answeredQuestionIds)
    ? [...new Set(answeredQuestionIds.map(String))].filter((x) => inSession.has(x))
    : [];
  return { sessionQuestionIds: session, answeredQuestionIds: answered };
}

// userId is optional (some callers may not have an authenticated user), in
// which case every question is simply reported as not-yet-attempted.
// `group` (part 2/3 only, see SPEAKING_GROUPS) narrows to one of the 7
// cue-card groups — combines with `topic` the same way `part` does.
async function listQuestions({ topic, part, group, userId }) {
  const filter = { isActive: true };
  if (topic && topic !== 'all') filter.topic = topic;
  applyPartFilter(filter, part);
  if (group && group !== 'all') filter.group = group;
  const questions = await SpeakingQuestion.find(filter).select(LISTING_EXCLUDED_FIELDS).sort({ part: 1, topic: 1, _id: 1 }).lean();

  let attemptedIds = new Set();
  if (userId && questions.length) {
    const qIds = questions.map(q => q._id);
    // Single-question attempts + questions answered inside a whole-topic run.
    const [ids, inRuns] = await Promise.all([
      SpeakingAttempt.distinct('questionId', { userId, questionId: { $in: qIds } }),
      SpeakingAttempt.distinct('answeredQuestionIds', { userId, answeredQuestionIds: { $in: qIds } }),
    ]);
    attemptedIds = new Set([...ids, ...inRuns].filter(Boolean).map(id => id.toString()));
  }
  for (const q of questions) q.attempted = attemptedIds.has(q._id.toString());
  return questions;
}

// Lets AI errors (including .isOverloaded) propagate — the controller
// decides the HTTP status for those, since that's a request-flow decision.
// Falls back to Groq (same prompt/schema as Gemini, see groqService.js) on
// ANY Gemini failure — overloaded/out of quota, network error, or a
// JSON-parse failure that survived Gemini's own retry — not just the
// overload case. A second engine attempt costs nothing extra on the happy
// path (Gemini succeeding), and a failure this app can recover from beats
// one it can't, regardless of why Gemini specifically failed. If Groq
// isn't configured, or also fails, the student sees Gemini's original
// error message rather than a confusing second one. Used by the non-grading
// Speaking AI calls (sample answer, hints, improve). Grading has its own
// three-tier chain — see _gradeSpeakingFallback.
async function _withGroqFallback(geminiFn, groqFn, label, args) {
  try {
    return await geminiFn(...args);
  } catch (geminiErr) {
    if (!process.env.GROQ_API_KEY) throw geminiErr;
    try {
      console.warn(`[Speaking] Gemini failed (${geminiErr.message}) — falling back to Groq (${label})`);
      return await groqFn(...args);
    } catch (groqErr) {
      console.error(`[Speaking] Groq fallback also failed (${label}):`, groqErr.message);
      throw geminiErr;
    }
  }
}

// Grading fallback chain, tried in order after BOTH Gemini models fail
// (gemini-3.8-flash, then Flash-Lite — see _gradeOnce):
//   1. Mistral / Voxtral — opt-in via MISTRAL_API_KEY (free "Experiment"
//      tier). Audio-native, so on this tier Pronunciation can still be
//      graded from the recording (unlike Groq). Skipped if the key is unset.
//   2. Groq — opt-in via GROQ_API_KEY. Llama, transcript-only.
// If neither is configured (or both also fail) the caller re-throws
// Gemini's original error. Each engine tags the result with `_heardAudio`
// so gradeSpeaking knows whether Pronunciation was really heard.
//
// An engine that can't hear the recording AND has no transcript is skipped:
// it would grade an empty answer and report "no genuine answer" for a real
// recording (confirmed 2026-10-07 — students whose browser has no working
// speech-to-text, e.g. Cốc Cốc / Edge / Firefox, got that message every time
// Gemini was busy, because webm audio reaches neither Voxtral nor Groq).
// Re-throwing Gemini's error instead lets the caller queue a re-grade or
// tell the student the AI is busy.
async function _gradeSpeakingFallback(question, transcript, part, audioIn, primaryErr, durationSec = 0) {
  // A multi-question session's clip list is Gemini-only — the fallbacks
  // grade its transcript alone (Pronunciation then not assessed).
  const audio = Array.isArray(audioIn) ? null : audioIn;
  const hasTranscript = !!String(transcript || '').trim();
  const mistralHearsAudio = !!(audio && audio.data && _voxtralFormat(audio.mimeType));
  if (process.env.MISTRAL_API_KEY && (hasTranscript || mistralHearsAudio)) {
    try {
      console.warn(`[Speaking] Gemini failed (${primaryErr.message}) — trying Mistral/Voxtral`);
      const out = await checkSpeakingMistral(question, transcript, part, audio, durationSec);
      if (out && typeof out === 'object' && Array.isArray(audioIn)) out._heardAudio = false;
      return out;
    } catch (mistralErr) {
      console.warn('[Speaking] Mistral fallback failed:', mistralErr.message);
    }
  }
  if (process.env.GROQ_API_KEY && hasTranscript) {
    try {
      console.warn('[Speaking] falling back to Groq (transcript-only)');
      const out = await checkSpeakingGroq(question, transcript, part, audio, durationSec);
      if (out && typeof out === 'object') out._heardAudio = false;
      return out;
    } catch (groqErr) {
      console.error('[Speaking] Groq fallback also failed:', groqErr.message);
    }
  }
  throw primaryErr;
}

// Turn an uploaded recording (multer memoryStorage buffer + its browser
// mimetype) into the { data, mimeType } shape checkSpeaking() feeds Gemini
// as an inlineData part. Returns null when there's nothing usable.
//
// Gemini's inline audio types are wav/mp3/aac/ogg/flac/aiff; it does NOT
// take audio/webm. Chrome's MediaRecorder almost always produces
// webm/opus, so that (and any mp4/m4a) is handed to Gemini as *video* —
// its video pipeline reads the audio track fine and this is the reliable
// cross-browser path. Firefox's real ogg/opus goes through as audio/ogg.
// If the format is genuinely unknown we still try video/webm rather than
// dropping the audio; the controller falls back to transcript-only grading
// if Gemini rejects it anyway.
function normalizeAudioForGemini(buffer, mimetype) {
  if (!buffer || !buffer.length) return null;
  const m = String(mimetype || '').toLowerCase();
  let mimeType;
  if (m.includes('ogg')) mimeType = 'audio/ogg';
  else if (m.includes('wav')) mimeType = 'audio/wav';
  else if (m.includes('mpeg') || m.includes('mp3')) mimeType = 'audio/mp3';
  else if (m.includes('flac')) mimeType = 'audio/flac';
  else if (m.includes('aac')) mimeType = 'audio/aac';
  else if (m.includes('mp4') || m.includes('m4a')) mimeType = 'video/mp4';
  else mimeType = 'video/webm'; // webm/opus (Chrome) + unknown
  return { data: buffer.toString('base64'), mimeType };
}

// Same rounding convention as Writing's server-side recompute (see
// backend/routes/admin/writingGrading.js: "bandScore in JSON is ignored —
// server recalculates from (ta+cc+lr+gra)/4 rounded to nearest 0.5").
// Gemini is asked to self-report overallBand as the average of the 4
// sub-scores, but nothing enforces that arithmetic on its side — a slip
// there (band 0 despite valid sub-scores) previously persisted straight to
// the DB and rendered as a real "0.0" band everywhere it was read. Applied
// once here, immediately after grading succeeds, so the live response
// returned to the student and the version later persisted by
// mapFeedbackToAiFeedback are always the same number — never two
// different "overall band"s for the same attempt.
function roundToHalfBand(n) {
  return Math.round(n * 2) / 2;
}

// Deterministic backstop for the MINIMUM BAND FLOOR rules that
// geminiService.buildSpeakingGradingPrompt already asks the AI to apply
// itself — confirmed on 2026-09-17 (real student "MlemQueen", two Part 2
// answers at 2m03s/2m01s, both well past the 110s threshold) that the AI
// doesn't reliably follow that instruction: both scored 5.0 instead of the
// promised 5.5 floor. A prompt rule is advisory; this makes it actually
// hold, by adjusting the sub-scores in code once grading returns.
// - Part 2: floor applies once durationSec clears PART2_FULL_DURATION_SEC.
// - Part 1/3: no duration signal (short Q&A), so this approximates "3+
//   on-topic sentences" with a word-count threshold rather than splitting
//   on sentence punctuation — real speech-to-text transcripts here
//   routinely carry ZERO periods/question marks at all (confirmed from
//   production data), so a punctuation split silently never fires for a
//   normal single-question answer. Word count is punctuation-independent.
//   Imperfect (can't judge "on-topic" the way the AI can), but a floor
//   that sometimes fires a little early beats one that never fires.
// - Escape hatch: mirrors the prompt's own "no genuine answer" rule — when
//   ALL FOUR of strengths/mistakes/vocabUpgrades/improvements come back
//   empty, the AI is telling us it already judged this as no real answer
//   (that's the only condition under which the prompt allows all four to be
//   empty for a real attempt), so the floor is skipped.
// The grading prompt's own contract (see geminiService.buildSpeakingGradingPrompt):
// strengths/mistakes/vocabUpgrades/improvements are ALL left empty ONLY when
// the AI judged there was no real answer to assess — never for a genuine
// attempt, however weak. Shared by applyMinimumBandFloor (skips the floor)
// and gradeSpeaking (tags the result so the frontend can tell "no content
// detected" apart from "a real Band 0 attempt").
function hasRealContent(feedback) {
  return [feedback.strengths, feedback.mistakes, feedback.vocabUpgrades, feedback.improvements]
    .some(arr => Array.isArray(arr) && arr.length > 0);
}

function floorQualifies(partNum, transcript, durationSec) {
  const partN = Number(partNum);
  let qualifies = false;
  if (partN === 2) {
    qualifies = Number(durationSec) >= PART2_FULL_DURATION_SEC;
  } else if (partN === 1 || partN === 3) {
    // Strip echoed "Qn (Part n): ...?" question lines — the standalone
    // practice page's grouped 3-question format prepends these — so only
    // the student's own spoken words are counted.
    const ownWordCount = String(transcript || '')
      .split('\n')
      .filter(line => !/^Q\d+\s*\(Part/i.test(line.trim()))
      .join(' ')
      .split(/\s+/)
      .filter(Boolean).length;
    qualifies = ownWordCount >= 25; // ~3 short spoken sentences worth
  }
  return qualifies;
}

// Lifts the ASSESSED criteria (a null Pronunciation — not assessable
// without audio — is left out, never invented) to the floor: none below 5,
// average at least 5.5.
function floorBands(bands, partNum, transcript, durationSec) {
  if (!floorQualifies(partNum, transcript, durationSec)) return;
  const KEYS = ['fluency', 'vocabulary', 'grammar', 'pronunciation'].filter(k => bands[k] != null);
  if (!KEYS.length) return;
  for (const k of KEYS) bands[k] = Math.max(bands[k] || 0, 5);
  const avgOf = () => KEYS.reduce((s, k) => s + bands[k], 0) / KEYS.length;
  let guard = 0;
  while (avgOf() < 5.5 && guard++ < 20) {
    const lowestKey = KEYS.reduce((a, b) => (bands[a] <= bands[b] ? a : b));
    bands[lowestKey] += 0.5;
  }
}

function applyMinimumBandFloor(feedback, partNum, transcript, durationSec) {
  if (!hasRealContent(feedback)) return;
  floorBands(feedback, partNum, transcript, durationSec);
}

// `audio` (optional): { data: <base64>, mimeType } — the student's real
// recording. Fed to the multimodal engines (Gemini 3.8 Flash / Flash-Lite,
// or Mistral/Voxtral on the fallback path) so Pronunciation is graded from
// what's actually heard. Groq (last-resort fallback) is transcript-only.
// `durationSec` (optional): real elapsed recording seconds from the client's
// live timer — feeds the MINIMUM BAND FLOOR rules in
// geminiService.buildSpeakingGradingPrompt (same prompt on every engine).
//
// Every engine's raw output goes through _finalizeGrade before it is
// returned: a "speaking-v2" analysis is validated/normalised by
// speakingScoringV2 (quotes checked, Pronunciation only when heard, overall
// computed here); an unusable v2 analysis from Gemini falls through to the
// next engine exactly like an API failure would.
async function gradeSpeaking(questionText, transcript, partNum, audio = null, durationSec = 0, opts = {}) {
  const fb = await _gradeOnce(questionText, transcript, partNum, audio, durationSec, opts);
  // Silent recording + a real speech-to-text transcript: on Android Chrome
  // the page runs MediaRecorder and SpeechRecognition on the mic at the same
  // time, and the OS hands the mic to only one of them — the uploaded audio
  // is then silence while the transcript holds the actual answer. The prompt
  // tells the AI to trust the audio over the transcript, so it reported
  // "no genuine answer" on every submission from those devices (confirmed
  // 2026-10-07: some accounts could never get a Speaking grade). Re-grade
  // from the transcript alone; Pronunciation is then simply not assessed.
  if (fb.noGenuineAnswer && _hasAudio(audio) && _candidateWordCount(transcript) >= MIN_TRANSCRIPT_WORDS) {
    // A failed re-grade throws (caller queues it / says the AI is busy)
    // rather than falling back to the false "no answer" result.
    console.warn('[Speaking] audio judged empty but transcript has content — re-grading transcript-only');
    const retry = await _gradeOnce(questionText, transcript, partNum, null, durationSec, opts);
    if (!retry.noGenuineAnswer) {
      retry.audioUnusable = true;
      if (retry.criteria && retry.criteria.pronunciation) retry.criteria.pronunciation.reason = SILENT_AUDIO_REASON;
      return retry;
    }
  }
  return fb;
}

const MIN_TRANSCRIPT_WORDS = 5; // same "at least one sentence" bar the submit endpoints use
const SILENT_AUDIO_REASON = 'Bản ghi âm gửi lên không nghe được tiếng nói (micro có thể đang bị trình duyệt dùng cho nhận diện giọng nói) — phát âm chưa được chấm, các tiêu chí khác chấm theo bản ghi lời nói.';

// The candidate's own words only — echoed "Qn (Part n): …" question lines
// (grouped practice / mock transcripts) don't count as an answer.
function _candidateWordCount(transcript) {
  return candidateText(transcript).split(/\s+/).filter(Boolean).length;
}

// Engine order: gemini-3.8-flash (geminiService MODEL_SPEAKING) → Gemini Flash-Lite (separate, much larger
// free quota; still hears the recording) → _gradeSpeakingFallback's
// non-Google engines. Before those, an answer with no transcript gets one
// from Whisper (_fallbackTranscript) so they have something to grade.
async function _gradeOnce(questionText, transcript, partNum, audio, durationSec, opts = {}) {
  const ctx = { transcript, partNum, audio, durationSec, session: opts.session || null };
  // Only a session carries the extra options — the single-answer call keeps
  // its original (positional) shape.
  const extra = opts.session ? [0, undefined, { session: opts.session }] : [];
  const liteExtra = opts.session ? [{ session: opts.session }] : [];
  try {
    return _finalizeGrade(await checkSpeaking(questionText, transcript, partNum, audio, durationSec, ...extra), ctx);
  } catch (primaryErr) {
    try {
      console.warn(`[Speaking] Gemini failed (${primaryErr.message}) — trying Gemini Flash-Lite`);
      const raw = await checkSpeakingLite(questionText, transcript, partNum, audio, durationSec, ...liteExtra);
      if (!raw || typeof raw !== 'object') throw new Error('Flash-Lite returned no result', { cause: primaryErr });
      // Finalized here (not after the chain) so an unusable v2 analysis from
      // Flash-Lite falls through to the next engine like an API failure.
      return _finalizeGrade(raw, ctx);
    } catch (liteErr) {
      console.warn('[Speaking] Gemini Flash-Lite fallback failed:', liteErr.message);
    }
    const fbTranscript = await _fallbackTranscript(transcript, audio);
    const graded = _finalizeGrade(
      await _gradeSpeakingFallback(questionText, fbTranscript, partNum, audio, primaryErr, durationSec),
      { ...ctx, transcript: fbTranscript }
    );
    // Whisper's transcript goes back to the student like Gemini's own does —
    // without it the answer showed (and was saved) as "no transcript".
    if (fbTranscript !== transcript && !graded.transcript) graded.transcript = fbTranscript;
    return graded;
  }
}

// The transcript the non-Google engines grade from. The browser's own one
// when it has a real answer; otherwise (no SpeechRecognition — Cốc Cốc /
// Edge / Firefox — or only echoed question lines) a Whisper transcript of
// the recording. Whisper output under MIN_TRANSCRIPT_WORDS is discarded: on
// silence it tends to invent a stock phrase ("Thank you."), which would be
// graded as a real answer.
async function _fallbackTranscript(transcript, audio) {
  if (_candidateWordCount(transcript) >= MIN_TRANSCRIPT_WORDS) return transcript;
  if (!process.env.GROQ_API_KEY || !audio || Array.isArray(audio) || !audio.data) return transcript;
  try {
    const heard = await transcribeSpeechGroq(audio);
    if (heard.split(/\s+/).filter(Boolean).length >= MIN_TRANSCRIPT_WORDS) {
      console.warn('[Speaking] no browser transcript — grading the fallback from a Whisper transcript');
      return heard;
    }
  } catch (err) {
    console.warn('[Speaking] Whisper transcription failed:', err.message);
  }
  return transcript;
}

function _finalizeGrade(raw, { transcript, partNum, audio, durationSec, session = null }) {
  const feedback = raw && typeof raw === 'object' ? raw : {};
  // Whether Pronunciation was actually heard: audio was provided AND the
  // engine that graded it took the recording (Gemini always; Mistral only
  // for non-webm; never Groq). Each engine reports this as `_heardAudio`;
  // fall back to "audio present" when a mocked/older result omits it.
  const hasAudio = _hasAudio(audio);
  const heard = hasAudio && (feedback._heardAudio === undefined ? true : feedback._heardAudio !== false);
  delete feedback._heardAudio; // internal signal — don't leak it in the API response
  // Multi-question session: the per-answer review + criterion summary are
  // taken off the raw result before the v2 normaliser (which keeps only its
  // own keys) and re-attached, validated, to the final feedback.
  const rawAnswers = feedback.answers;
  const rawSummary = feedback.criteriaSummary;
  delete feedback.answers;
  delete feedback.criteriaSummary;
  const withSession = (fb) => (session ? _attachSessionReview(fb, session, rawAnswers, rawSummary, heard) : fb);

  if (isV2(feedback)) {
    const floorTranscript = String(transcript || '').trim() || String(feedback.transcript || '');
    const fb = normalizeSpeakingV2(feedback, {
      transcript,
      heardAudio: heard,
      applyFloor: bands => floorBands(bands, partNum, floorTranscript, durationSec),
    });
    fb.pronunciationFromAudio = fb.pronunciationAssessable;
    return withSession(fb);
  }

  // Legacy flat shape ("speaking-v1") — kept for any engine/mocked result
  // that still returns it.
  feedback.fluency = feedback.fluency || 0;
  feedback.vocabulary = feedback.vocabulary || 0;
  feedback.grammar = feedback.grammar || 0;
  feedback.pronunciation = feedback.pronunciation || 0;
  // Surfaced to the frontend so it can show a clear "we couldn't detect an
  // answer" message instead of a numeric Band 0.0 that reads as a real (and
  // devastating) assessment of the student's spoken English — confirmed as
  // the actual cause behind reports of students getting a 0.0 band after
  // what they believed was a normal recording (silent mic, permissions
  // issue, a flaky capture — the AI correctly graded "nothing to assess",
  // but that got displayed exactly like a genuine low score).
  feedback.noGenuineAnswer = !hasRealContent(feedback);
  applyMinimumBandFloor(feedback, partNum, transcript, durationSec);
  feedback.overallBand = roundToHalfBand((feedback.fluency + feedback.vocabulary + feedback.grammar + feedback.pronunciation) / 4);
  feedback.pronunciationFromAudio = heard;
  feedback.scoringVersion = 'speaking-v1';
  return withSession(feedback);
}

function _hasAudio(audio) {
  return Array.isArray(audio) ? audio.some(c => c && c.data) : !!(audio && audio.data);
}

// See _finalizeGrade. session = [{ n, index, part, transcript, hasAudio, metrics }].
function _attachSessionReview(fb, session, rawAnswers, rawSummary, heard) {
  const graded = session.map(a => ({ ...a, hasAudio: !!(heard && a.hasAudio) }));
  const { reviews, droppedEdits } = sanitizeAnswerReviews(rawAnswers, graded);
  fb.answerReviews = reviews;
  fb.criteriaSummary = sanitizeCriteriaSummary(rawSummary, {
    heardAudio: heard,
    hasLongTurn: session.some(a => Number(a.part) === 2 || Number(a.part) === 3),
  });
  fb.fluencyMetrics = speechWordTiming.combineMetrics(session.map(a => a.metrics));
  if (fb.qualityCheck && typeof fb.qualityCheck === 'object') fb.qualityCheck.droppedEdits = droppedEdits;
  return fb;
}

// Cache-aside against SpeakingQuestion.sampleAnswer: serves a pre-generated
// (or previously auto-cached) answer with zero Gemini calls whenever one
// exists; only calls Gemini the first time a given question is ever
// requested, then persists the result so every later view (any student,
// any time) is instant and free. questionId is optional — falls back to a
// plain, uncached generation for e.g. ad-hoc questions with no bank entry.
// The same generation call also returns `vocab` (see buildSampleAnswerPrompt)
// — cached alongside the sample so getSpeakingHints below never needs its
// own separate AI call.
async function getSampleAnswer(questionIdIn, questionText, partNum, cueCard) {
  // A malformed id is just "no cached copy" — it used to throw a CastError
  // that the controller reported as "AI không thể tạo câu trả lời mẫu".
  const questionId = cleanQuestionId(questionIdIn);
  if (questionId) {
    const cached = await SpeakingQuestion.findById(questionId).select('sampleAnswer').lean();
    if (cached?.sampleAnswer) return { sampleAnswer: cached.sampleAnswer };
  }

  const data = await _withGroqFallback(
    generateSampleAnswer, generateSampleAnswerGroq, 'sampleAnswer', [questionText, partNum, cueCard]
  );

  if (questionId && data.sampleAnswer) {
    // Fire-and-forget — a failed cache write must never fail the response
    // the student is already waiting on.
    const $set = { sampleAnswer: data.sampleAnswer };
    if (data.vocab?.length) $set['hints.vocab'] = data.vocab;
    SpeakingQuestion.updateOne({ _id: questionId }, { $set })
      .catch(err => console.error('[Speaking] sampleAnswer cache write failed:', err.message));
  }

  return data;
}

// Stage 2 — opt-in only, called from POST /api/speaking/improve, never from
// the automatic analyze flow. Same error-propagation contract as above.
async function getImprovedAnswer(questionText, partNum, transcript) {
  return _withGroqFallback(
    generateImprovedAnswer, generateImprovedAnswerGroq, 'improve', [questionText, partNum, transcript]
  );
}

// Cache-aside against SpeakingQuestion.hints.vocab — vocab rides along on
// the SAME sample-answer generation call (see getSampleAnswer above and
// buildSampleAnswerPrompt's schema), never a separate "extract hints from
// the sample" AI call, so opening Hints is free once either button has ever
// been clicked for this question. Never persists/exposes the full sample
// text if it wasn't already cached — a student who's only opened "Hints"
// still never sees the sample answer unless they separately click that
// button too. A question whose sampleAnswer was cached before vocab
// existed on this schema self-heals here (one extra generation, then
// cached forever), same pattern as authService's createdAt self-heal.
async function getSpeakingHints(questionIdIn, questionText, partNum, cueCard) {
  const questionId = cleanQuestionId(questionIdIn); // see getSampleAnswer
  let cached = null;
  if (questionId) {
    cached = await SpeakingQuestion.findById(questionId).select('sampleAnswer hints').lean();
    if (cached?.hints?.vocab?.length) return { hints: { vocab: cached.hints.vocab } };
  }

  const data = await _withGroqFallback(
    generateSampleAnswer, generateSampleAnswerGroq, 'sampleAnswer', [questionText, partNum, cueCard]
  );

  if (questionId) {
    const $set = {};
    if (data.vocab?.length) $set['hints.vocab'] = data.vocab;
    if (!cached?.sampleAnswer && data.sampleAnswer) $set.sampleAnswer = data.sampleAnswer;
    if (Object.keys($set).length) {
      SpeakingQuestion.updateOne({ _id: questionId }, { $set })
        .catch(err => console.error('[Speaking] hints cache write failed:', err.message));
    }
  }

  return { hints: { vocab: data.vocab || [] } };
}

// The prompt asks for strengths/improvements as plain text strings, but the
// model occasionally returns objects instead (e.g. {"phrase":"...","reason":
// "..."}) — likely because the strengths rule mentions "quoting a specific
// word/phrase", which reads similarly to the mistakes/vocabUpgrades rules
// that DO want structured objects. The frontend renders these with a bare
// `${s}`, so an object silently became the literal text "[object Object]"
// instead of throwing anywhere. Coerce defensively so bad output degrades
// to *some* readable string rather than corrupting the UI.
function coerceToStringItems(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.map(item => {
    if (typeof item === 'string') return item.trim();
    if (item && typeof item === 'object') {
      const candidate = item.text || item.phrase || item.point || item.strength
        || item.suggestion || item.content || item.description
        || Object.values(item).find(v => typeof v === 'string');
      return (candidate || '').trim();
    }
    return item == null ? '' : String(item);
  }).filter(Boolean);
}

// overallBand is already recomputed by gradeSpeaking() above by the time
// this runs — trust it as-is rather than a second, potentially-divergent
// recompute here.
function mapFeedbackToAiFeedback(feedback) {
  return {
    overallBand: feedback.overallBand || 0,
    fluency: feedback.fluency || 0,
    vocabulary: feedback.vocabulary || 0,
    grammar: feedback.grammar || 0,
    // null = not assessable (speaking-v2 without a heard recording) — kept
    // null rather than coerced to a fake 0.
    pronunciation: feedback.pronunciation === null ? null : (feedback.pronunciation || 0),
    pronunciationFromAudio: !!feedback.pronunciationFromAudio,
    noGenuineAnswer: !!feedback.noGenuineAnswer,
    overallFeedback: feedback.overallFeedback || '',
    correctedVersion: '', // Stage 1 no longer generates this — stays empty unless a caller later chooses to persist a fetched improved answer
    todaysFocus: feedback.todaysFocus || '',
    strengths: coerceToStringItems(feedback.strengths),
    corrections: (feedback.mistakes || []).map(m => ({
      original: m.original,
      corrected: m.corrected,
      explanation: m.reason
    })),
    vocabUpgrades: feedback.vocabUpgrades || [],
    suggestions: coerceToStringItems(feedback.improvements),
    // speaking-v2 detailed analysis (see speakingScoringV2.js).
    scoringVersion: feedback.scoringVersion || 'speaking-v1',
    criteria: feedback.criteria || null,
    priorityImprovements: coerceToStringItems(feedback.priorityImprovements),
    memorisedLanguage: Array.isArray(feedback.memorisedLanguage) ? feedback.memorisedLanguage : [],
    partAnalysis: Array.isArray(feedback.partAnalysis) ? feedback.partAnalysis : [],
    provisional: !!feedback.provisional,
    pronunciationAssessable: typeof feedback.pronunciationAssessable === 'boolean' ? feedback.pronunciationAssessable : null,
    qualityCheck: feedback.qualityCheck || null,
    // Multi-question session review (speaking-session-v1).
    answerReviews: Array.isArray(feedback.answerReviews) ? feedback.answerReviews : [],
    criteriaSummary: feedback.criteriaSummary || null,
    fluencyMetrics: feedback.fluencyMetrics || null,
    analyzedAt: feedback.analyzedAt || new Date(),
  };
}

// Persistence failure here is logged but must never fail the request —
// the student still gets their feedback even if saving the attempt fails.
// Returns the saved attempt's _id (or null on failure) so the frontend can
// key a locally-stored (IndexedDB) audio recording to this exact attempt.
// `user` is the full req.user Mongoose document (not just an id) — needed
// to advance the streak below, same convention as reading/listeningService.
async function saveAttempt(user, { questionId, topic, part, questionText, transcript, duration, feedback, sessionQuestionIds, answeredQuestionIds, source, audioUrl, audioClips }) {
  try {
    const attempt = new SpeakingAttempt({
      userId: user._id,
      questionId: cleanQuestionId(questionId),
      ...cleanSessionIds(sessionQuestionIds, answeredQuestionIds),
      ...(source ? { source } : {}),
      ...(audioUrl ? { audioUrl } : {}),
      ...(audioClips && audioClips.length ? { audioClips } : {}),
      topic: asText(topic),
      part,
      question: asText(questionText),
      transcript: asText(transcript),
      duration: cleanDuration(duration),
      status: 'analyzed',
      aiFeedback: mapFeedbackToAiFeedback(feedback)
    });
    await attempt.save();
    const newlyUnlocked = await _creditStreakForAnalyzedAttempt(user, attempt);
    return { attemptId: attempt._id, newlyUnlocked };
  } catch (saveErr) {
    console.error('[Speaking] Save attempt error:', saveErr.message);
    return { attemptId: null, newlyUnlocked: [] };
  }
}

// Speaking (like Writing) is graded by AI, not right-vs-wrong, so there's
// no accuracy to tier 🔥 off — each analyzed answer earns a flat 1 🔥, once
// per question per day, inside the shared daily cap. This was previously missing entirely: the
// activity heatmap already counts SpeakingAttempt docs (userService.
// getActivityHeatmap), so a student who only practiced Speaking that day
// saw the day marked "done" there yet had their streak quietly die anyway.
async function _creditStreakForAnalyzedAttempt(user, attempt) {
  if (!user || !isFlameRole(user.role)) return [];
  await awardPracticeFlames(user._id, `speaking:${(attempt && (attempt.questionId || attempt._id)) || ''}`, 1);
  const { newlyUnlocked } = await badgeService.checkAndAwardNewBadges(user._id);
  return newlyUnlocked;
}

// ── Multi-question sessions (Part 1 topic run, Part 2+3, full mock) ─────

// POST /clip: one answer's recording → verbatim Whisper text + word timings
// ({ text, words: [{ w, s, e }] }), or null (no Groq key, Groq down / rate
// limited, or Whisper only "heard" silence). Never throws.
async function transcribeClipTimed(file) {
  if (!process.env.GROQ_API_KEY || !file || !file.buffer || !file.buffer.length) return null;
  try {
    const audio = normalizeAudioForGemini(file.buffer, file.mimetype);
    // via the module object (not the destructured import) so tests can spy on it
    const r = await require('./groqService').transcribeSpeechGroqTimed(audio);
    const words = speechWordTiming.toTokens(r.words);
    const text = words.length ? speechWordTiming.textOf(words) : r.text;
    if (speechWordTiming.looksHallucinated(text, VERBATIM_PROMPT)) return null;
    return { text, words };
  } catch (err) {
    console.warn('[Speaking] clip timed transcription failed:', err.message);
    return null;
  }
}

const MAX_SESSION_ANSWERS = 40;
const MAX_SESSION_AUDIO_BYTES = 13 * 1024 * 1024; // inline request cap is 20MB after base64

// The client's per-answer list → what is stored on the attempt
// (SpeakingAttempt.sessionAnswers). `clips` = the already-verified
// audioClips (speakingRecordingService.cleanClips) — an answer only keeps a
// recording URL that is one of this student's own uploads.
function buildSessionAnswers(raw, clips = []) {
  let list = raw;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { return []; } }
  if (!Array.isArray(list)) return [];
  const urlByIndex = new Map((clips || []).map(c => [Number(c.index), c.url]));
  const seen = new Set();
  const out = [];
  for (const a of list.slice(0, MAX_SESSION_ANSWERS)) {
    if (!a || typeof a !== 'object') continue;
    const index = Math.max(0, Math.min(MAX_SESSION_ANSWERS, Number(a.index) || 0));
    if (seen.has(index)) continue;
    seen.add(index);
    const words = speechWordTiming.toTokens(a.words);
    const part = [1, 2, 3].includes(Number(a.part)) ? Number(a.part) : 1;
    out.push({
      index,
      part,
      questionId: mongoose.isValidObjectId(a.questionId) ? String(a.questionId) : '',
      question: String(a.question || '').slice(0, 1000),
      transcript: String(a.transcript || '').replace(/\s+/g, ' ').trim().slice(0, 6000),
      words,
      metrics: speechWordTiming.fluencyMetrics(words),
      audioUrl: urlByIndex.get(index) || '',
    });
  }
  return out.sort((x, y) => x.index - y.index);
}

function sessionTranscript(answers) {
  return answers.map(a =>
    `Q${a.index + 1} (Part ${a.part}): ${a.question}\nA${a.index + 1}: ${a.transcript || '(không trả lời)'}`
  ).join('\n\n');
}

async function _fetchSessionAudio(graded) {
  const fetchForGrading = require('./speakingRecordingService').fetchForGrading;
  const files = await Promise.all(graded.map(a => (a.audioUrl ? fetchForGrading(a.audioUrl) : null)));
  const clips = [];
  let total = 0;
  graded.forEach((a, i) => {
    const f = files[i];
    if (!f || total + f.buffer.length > MAX_SESSION_AUDIO_BYTES) return;
    total += f.buffer.length;
    const norm = normalizeAudioForGemini(f.buffer, f.mimetype);
    if (norm) clips.push({ ...norm, label: `A${a.index + 1}`, index: a.index });
  });
  return clips;
}

/**
 * Grade a whole session in ONE AI call: the whole-performance analysis
 * (speaking-v2) + a short review of every answer (bands, comment,
 * strike-through edits) + criterion summary, from the verbatim transcripts,
 * the measured fluency metrics and every answer's recording.
 */
async function gradeSpeakingSession(questionText, answers, partNum, durationSec = 0) {
  const all = Array.isArray(answers) ? answers : [];
  const graded = all.filter(a => _candidateWordCount(a.transcript) > 0);
  const transcript = sessionTranscript(all);
  const clips = await _fetchSessionAudio(graded);
  const heardIdx = new Set(clips.map(c => c.index));
  const session = graded.map(a => ({
    n: a.index + 1, index: a.index, part: a.part, transcript: a.transcript,
    hasAudio: heardIdx.has(a.index), metrics: a.metrics || speechWordTiming.fluencyMetrics(a.words),
  }));
  const audio = clips.length ? clips.map(({ data, mimeType, label }) => ({ data, mimeType, label })) : null;
  return gradeSpeaking(questionText, transcript, partNum, audio, durationSec, { session });
}

// Persisted BEFORE calling Gemini so the submission is visible to the
// student and admin immediately (status: 'pending') instead of only
// appearing once grading finishes — Part 2/3's longer transcripts are the
// ones most likely to hit Gemini's JSON-truncation retry path (up to ~60s)
// or fail outright, and previously nothing was saved until grading
// succeeded, so a slow/failed grade meant the attempt was invisible or
// silently lost. Same never-throw contract as saveAttempt.
async function createPendingAttempt(userId, { questionId, topic, part, questionText, transcript, duration, sessionQuestionIds, answeredQuestionIds, audioClips, sessionAnswers, courseExam, awaitingTeacher }) {
  try {
    const attempt = new SpeakingAttempt({
      userId,
      questionId: cleanQuestionId(questionId),
      ...cleanSessionIds(sessionQuestionIds, answeredQuestionIds),
      ...(audioClips && audioClips.length ? { audioClips } : {}),
      ...(sessionAnswers && sessionAnswers.length ? { sessionAnswers } : {}),
      ...(courseExam ? { courseExam } : {}),
      ...(awaitingTeacher ? { awaitingTeacher: true } : {}), // utils/speakingHeld.js
      topic: asText(topic),
      part,
      question: asText(questionText),
      transcript: asText(transcript),
      duration: cleanDuration(duration),
      status: 'pending'
    });
    await attempt.save();
    return attempt._id;
  } catch (err) {
    console.error('[Speaking] Create pending attempt error:', err.message);
    return null;
  }
}

// Fills in a pending attempt once grading succeeds. Returns the attempt's
// _id (or null on failure) — same contract as saveAttempt. `user` (the full
// req.user document) is optional — retryGrading()'s only caller always has
// it, but pass-through call sites shouldn't be forced to fetch one just to
// finalize a grade.
async function finalizeAttempt(attemptId, feedback, user, resolvedTranscript) {
  try {
    const update = { status: 'analyzed', aiFeedback: mapFeedbackToAiFeedback(feedback) };
    // The audio path (mobile with no client speech-to-text) transcribes
    // server-side — write that back so the attempt + History show real text
    // instead of the empty string createPendingAttempt() stored.
    if (typeof resolvedTranscript === 'string' && resolvedTranscript.trim()) {
      update.transcript = resolvedTranscript.trim();
    }
    const updated = await SpeakingAttempt.findByIdAndUpdate(
      attemptId,
      update,
      { returnDocument: 'after', runValidators: true }
    );
    const newlyUnlocked = updated ? await _creditStreakForAnalyzedAttempt(user, updated) : [];
    return { attemptId: updated ? updated._id : null, newlyUnlocked };
  } catch (err) {
    console.error('[Speaking] Finalize attempt error:', err.message);
    return { attemptId: null, newlyUnlocked: [] };
  }
}

// Marks a pending attempt as failed grading — keeps the transcript on
// record (visible to admin as "grading failed") instead of vanishing.
// Best-effort: never throws.
async function markAttemptError(attemptId) {
  try {
    await SpeakingAttempt.findByIdAndUpdate(attemptId, { status: 'error' });
  } catch (err) {
    console.error('[Speaking] Mark attempt error failed:', err.message);
  }
}

// Discards a pending attempt whose grading came back "no genuine answer"
// (see hasRealContent) — deleted rather than finalized/error'd, since
// neither status fits: it isn't a technical grading failure, and finalizing
// it would persist a phantom Band 0.0 (polluting history, streak credit,
// and any average-score views) for a recording that had nothing to grade
// in the first place. Best-effort: never throws.
async function discardPendingAttempt(attemptId) {
  try {
    await SpeakingAttempt.findByIdAndDelete(attemptId);
  } catch (err) {
    console.error('[Speaking] Discard pending attempt failed:', err.message);
  }
}

// Re-grades an already-submitted attempt against its own stored transcript
// — no new recording/transcript needed from the client. Used by the
// history tab's "Thử chấm lại" button for attempts stuck 'pending' (swept
// to 'error' after a while by attemptTimeoutSweep.js) or that already
// failed grading once. Refuses to touch an 'analyzed' row — retrying a
// successful grade isn't a "retry", it's a silent re-grade a student never
// asked for. AI errors propagate the same way analyze()'s do, so the
// controller can apply the same isOverloaded -> 503 handling.
//
// The saved recording (audioUrl, R2) is graded too when there is one: an
// answer recorded on a browser with no speech-to-text (iOS, Cốc Cốc,
// Firefox…) has an EMPTY stored transcript, and re-grading that alone came
// back "no genuine answer" — which was then saved as a real Band 0.0.
// Nothing to grade (no transcript, no recording) → 'no_content'; the AI
// still hearing no answer → 'no_answer' (left as 'error', never a fake 0).
async function retryGrading(attemptId, user) {
  if (!mongoose.isValidObjectId(attemptId)) return { status: 'not_found' };
  const attempt = await SpeakingAttempt.findOne({ _id: attemptId, userId: user._id });
  if (!attempt) return { status: 'not_found' };
  if (attempt.status === 'analyzed') return { status: 'already_analyzed' };

  // A multi-question session is re-graded as a session (per-answer review
  // + every answer's recording), from the answers stored on the attempt.
  if (Array.isArray(attempt.sessionAnswers) && attempt.sessionAnswers.length) {
    const answers = attempt.sessionAnswers.map(a => (a && a.toObject ? a.toObject() : a));
    if (!answers.some(a => _candidateWordCount(a.transcript) > 0)) {
      await markAttemptError(attempt._id);
      return { status: 'no_content' };
    }
    try {
      const feedback = await gradeSpeakingSession(attempt.question, answers, attempt.part, attempt.duration);
      if (feedback.noGenuineAnswer) {
        await markAttemptError(attempt._id);
        return { status: 'no_answer' };
      }
      await finalizeAttempt(attempt._id, feedback, user, sessionTranscript(answers));
      // held for the teacher: graded, but the student doesn't see it yet
      if (speakingHeld.isHeld(attempt)) return { status: 'ok', held: true, feedback: null, attemptId: attempt._id };
      return { status: 'ok', feedback, attemptId: attempt._id };
    } catch (aiErr) {
      await markAttemptError(attempt._id);
      throw aiErr;
    }
  }

  const stored = String(attempt.transcript || '').trim();
  const file = attempt.audioUrl ? await require('./speakingRecordingService').fetchForGrading(attempt.audioUrl) : null;
  const audio = file ? normalizeAudioForGemini(file.buffer, file.mimetype) : null;
  if (!audio && _candidateWordCount(stored) === 0) {
    await markAttemptError(attempt._id);
    return { status: 'no_content' };
  }

  try {
    let feedback;
    try {
      feedback = await gradeSpeaking(attempt.question, stored, attempt.part, audio, attempt.duration);
    } catch (err) {
      // Same fallback as the live route: the audio part tripped grading.
      if (!audio || !stored || err.isOverloaded) throw err;
      feedback = await gradeSpeaking(attempt.question, stored, attempt.part, null, attempt.duration);
    }
    if (feedback.noGenuineAnswer) {
      await markAttemptError(attempt._id);
      return { status: 'no_answer' };
    }
    const resolved = stored || (typeof feedback.transcript === 'string' ? feedback.transcript.trim() : '');
    await finalizeAttempt(attempt._id, feedback, user, resolved);
    return { status: 'ok', feedback, attemptId: attempt._id };
  } catch (aiErr) {
    await markAttemptError(attempt._id);
    throw aiErr;
  }
}

// Audit finding BUG-013: same fix as readingService/listeningService's
// getHistory. Return shape changed (was a bare array) — the one caller
// (speaking.controller.js) is updated alongside this.
async function getHistory(userId, limit = 30) {
  const filter = { userId };
  const [attempts, total] = await Promise.all([
    // Per-word timings are only needed once an attempt is opened
    // (getAttempt) — they would make the list many times heavier.
    SpeakingAttempt.find(filter).sort({ createdAt: -1 }).limit(limit).select('-sessionAnswers.words').lean(),
    SpeakingAttempt.countDocuments(filter),
  ]);
  // a grade held for the teacher (Mindset exam Speaking) stays hidden
  return { attempts: attempts.map(speakingHeld.studentView), total };
}

// One attempt, owner-only, with everything the review screen needs (word
// timings included) — the session review polls this while grading runs.
async function getAttempt(attemptId, userId) {
  if (!mongoose.isValidObjectId(attemptId)) return null;
  const a = await SpeakingAttempt.findOne({ _id: attemptId, userId }).lean();
  return a ? speakingHeld.studentView(a) : null;
}

async function listMaterials({ quarter, topic }) {
  const filter = { isActive: true };
  if (quarter && quarter !== 'all') filter.quarter = quarter;
  if (topic && topic !== 'all') filter.topic = topic;
  return SpeakingMaterial.find(filter).sort({ createdAt: -1 }).lean();
}

async function getMaterialFilters() {
  const [quarters, topics] = await Promise.all([
    SpeakingMaterial.distinct('quarter', { isActive: true }),
    SpeakingMaterial.distinct('topic', { isActive: true })
  ]);
  return { quarters: quarters.sort().reverse(), topics: topics.sort() };
}

module.exports = {
  listTopics, SPEAKING_GROUPS, getRandomQuestion, getQuestionById, listQuestions, gradeSpeaking, saveAttempt,
  getTopicSet, topicSetsFor, listTopicSets, topicSetLabel, cleanSessionIds,
  createPendingAttempt, finalizeAttempt, markAttemptError, discardPendingAttempt, retryGrading,
  getHistory, listMaterials, getMaterialFilters, getSampleAnswer, getImprovedAnswer,
  getSpeakingHints, normalizeAudioForGemini,
  transcribeClipTimed, buildSessionAnswers, gradeSpeakingSession, sessionTranscript, getAttempt,
};
