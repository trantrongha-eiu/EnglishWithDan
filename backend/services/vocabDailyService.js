'use strict';

// 📅 Học từ vựng bắt buộc — the daily vocab sessions on the 3 level books
// (utils/levelVocabBooks.js), Mochi-style 5 memory levels + "giờ vàng".
//
// Every day a student does `sessionsPerDay` (2) sessions of the book their
// class assigned (ClassGroup.vocabLevelKey; without one: the book their
// target band suggests, self-study only); each opens at a fixed VN time
// (`sessionTimes`, default 04:00 and 12:30).
// One session:
//   ① review   — every word missed in the last session (carried until
//                answered right in a later one) + golden-time words due now
//   ② learn    — `newPerSession` (30) new words, in the book's order
//   ③ test     — one question per new word
//   ④ retry    — every miss of ①/③ is asked again until right
// Questions are built here and kept server-side with their key; the client
// sends only the option it picked / the text it typed, and each answer
// moves the word's level (vocabBookService.applyLevelAnswer). Steps are
// enforced in order (no test before learning, no learning before ①).
//
// Gate (middleware/requireDailyVocab.js): for students of a running class
// (active, endDate not passed) that assigned a book,
// Reading / Listening / Writing / Speaking / Mock Test refuse to START new
// work while a session is owed: from 04:00 until session 1 is done, and from
// 12:30 until session 2 is done (a student who starts late owes both). Anything already under way (a running
// mock test, submitting an answer) is never blocked. Once per VN day the
// student may "Bỏ qua phiên này": the lock lifts for 3 h (skip()).

const mongoose = require('mongoose');
const VocabBook = require('../models/VocabBook');
const VocabDailySession = require('../models/VocabDailySession');
const VocabDailySettings = require('../models/VocabDailySettings');
const VocabDailySkip = require('../models/VocabDailySkip');
const ClassEnrollment = require('../models/ClassEnrollment');
const ClassGroup = require('../models/ClassGroup');
const MockTestAttempt = require('../models/MockTestAttempt');
const vocabBookService = require('./vocabBookService');
const badgeService = require('./badgeService');
const { LEVEL_KEYS, levelBookDef, bookKeyForBand, levelWords, wordKey } = require('../utils/levelVocabBooks');
const { isStaff } = require('../utils/roles');
const { hasFullAccess } = require('../utils/plan');

const { applyLevelAnswer, memLevel, ensureLevelBooks, LEVEL_NAMES } = vocabBookService;
const HOUR = 3600e3;
const VN_OFFSET = 7 * HOUR;
const DUE_AHEAD_MS = 2 * HOUR; // golden time: due now or within 2 h
const NO_WORK_SESSION = 20;    // book finished & nothing due: quick review size
// A session started late in the evening can still be finished after midnight
// (it counts for the day it was started); only older ones expire.
const SESSION_GRACE_MS = 4 * HOUR;
// "Bỏ qua phiên này" (user 2026-12-13): once per VN day a locked student may
// skip the owed session; everything stays open for SKIP_MS, then the lock
// comes back if a session is still owed. The session is NOT marked done.
const SKIP_MS = 3 * HOUR;

const vnDate = (t = Date.now()) => new Date(t + VN_OFFSET).toISOString().slice(0, 10);
const vnDayStart = (t = Date.now()) => Math.floor((t + VN_OFFSET) / 864e5) * 864e5 - VN_OFFSET;
const idStr = (x) => String(x);

// ── Settings ──
const DEFAULT_TIMES = ['04:00', '12:30'];
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
// "HH:MM" list → valid, ascending, 1–3 entries (else the defaults)
function cleanTimes(v) {
  const t = [...new Set((Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter((x) => HHMM.test(x)))].sort().slice(0, 3);
  return t.length ? t : [...DEFAULT_TIMES];
}
const minutesOf = (hhmm) => { const m = HHMM.exec(hhmm); return m ? +m[1] * 60 + +m[2] : 0; };
// when session `n` (1-based) of the VN day containing `now` opens
const sessionOpensAt = (settings, n, now = Date.now()) => vnDayStart(now) + minutesOf(settings.sessionTimes[n - 1]) * 60e3;

async function getSettings() {
  const s = await VocabDailySettings.getCached();
  const sessionTimes = cleanTimes(s.sessionTimes);
  return {
    gateEnabled: s.gateEnabled !== false,
    newPerSession: s.newPerSession || 30,
    sessionTimes,
    sessionsPerDay: sessionTimes.length,
    maxReviewPerSession: s.maxReviewPerSession ?? 40,
  };
}

// ── Who must do it ──
// The book a class the student is in has assigned (ClassGroup.vocabLevelKey),
// or null. Only classes still running count: archived ("Lưu trữ") classes and
// those whose endDate has passed (VN day) ask nothing any more, and neither
// do enrollments that ended (completed / dropped / removed). Several classes
// with a book → the most recently started one wins.
async function classRequirement(userId, now = Date.now()) {
  const ens = await ClassEnrollment.find({
    studentId: userId, removedAt: null, status: { $nin: ['completed', 'dropped'] },
  }).select('classId').lean();
  if (!ens.length) return null;
  const today = vnDate(now);
  const classes = await ClassGroup.find({
    _id: { $in: ens.map((e) => e.classId) }, status: 'active', vocabLevelKey: { $in: LEVEL_KEYS },
  }).select('name vocabLevelKey startDate endDate createdAt').lean();
  const open = classes
    .filter((c) => !c.endDate || vnDate(new Date(c.endDate).getTime()) >= today)
    .sort((a, b) => new Date(b.startDate || b.createdAt) - new Date(a.startDate || a.createdAt));
  const c = open[0];
  return c ? { key: c.vocabLevelKey, classId: c._id, className: c.name } : null;
}

async function isInActiveClass(userId) {
  return !!(await classRequirement(userId));
}

// The book the student's daily session uses: their class's book when a class
// assigned one, otherwise the one their target band suggests (self-study —
// never required).
async function assignedFor(user, now = Date.now()) {
  const cls = user && user.role === 'student' ? await classRequirement(user._id, now) : null;
  return cls ? { ...cls, fromClass: true } : { key: bookKeyForBand(user && user.targetBand), fromClass: false };
}

// Today's requirement on the student's book. `locked` is only ever true when
// the gate applies to them (a running class assigned a book, gate on).
async function dailyState(user, settings, now = Date.now()) {
  const assigned = await assignedFor(user, now);
  const { key } = assigned;
  const studyDate = vnDate(now);
  const done = await VocabDailySession.find({
    userId: user._id, levelKey: key, studyDate, counted: true, status: 'completed',
  }).select('sessionNumber completedAt').sort({ sessionNumber: 1 }).lean();
  const required = user.role === 'student' && settings.gateEnabled && assigned.fromClass;
  // today's skip, or one from late yesterday still running past midnight
  const skips = required ? await VocabDailySkip.find({
    userId: user._id, $or: [{ studyDate }, { until: { $gt: new Date(now) } }],
  }).select('studyDate until').lean() : [];
  const skipUsedToday = skips.some((k) => k.studyDate === studyDate);
  const skipUntil = skips.map((k) => new Date(k.until).getTime()).filter((t) => t > now).sort((a, b) => b - a)[0] || null;
  const completed = done.length;
  const need = settings.sessionsPerDay;
  let available = true;
  let nextSessionAt = null;
  if (completed >= need) available = false;
  else {
    // fixed opening times (VN): session N is due from sessionTimes[N-1] on
    const opensAt = sessionOpensAt(settings, completed + 1, now);
    if (now < opensAt) { available = false; nextSessionAt = new Date(opensAt); }
  }
  // locked: a session is owed right now (its opening time has passed)
  const owed = completed < need && available;
  return {
    key, studyDate, required, completed, need, available, nextSessionAt,
    fromClass: assigned.fromClass, className: assigned.className || null, classId: assigned.classId || null,
    locked: required && owed && !skipUntil,
    // skippedUntil: a skip is running (pages open until then);
    // canSkip: the lock is on and today's one skip is still unused
    skippedUntil: required && owed && skipUntil ? new Date(skipUntil) : null,
    skipUsedToday, canSkip: required && owed && !skipUntil && !skipUsedToday,
    sessions: done.map((d) => ({ sessionNumber: d.sessionNumber, completedAt: d.completedAt })),
  };
}

// The lock as the gated APIs and the pages' guards see it. A mock test
// already under way is never interrupted (its steps open Reading/Listening/
// Writing/Speaking pages one after another).
async function gateFor(user, now = Date.now()) {
  if (!user || isStaff(user) || user.role !== 'student') return { locked: false };
  // the session itself needs full access (Premium / trial): a lock the
  // student could never open would only shut them out of everything
  if (!hasFullAccess(user)) return { locked: false };
  const settings = await getSettings();
  if (!settings.gateEnabled) return { locked: false };
  const state = await dailyState(user, settings, now);
  if (state.locked && await MockTestAttempt.exists({ userId: user._id, status: 'in-progress', progress: { $ne: 'done' } })) {
    return { ...state, locked: false, inMockTest: true };
  }
  return state;
}

// "Bỏ qua phiên này": once per VN day, only while the lock is actually on.
// Opens every gated page for SKIP_MS; the owed session stays owed (it can
// still be done any time, and locks again when the skip runs out).
async function skip(user, now = Date.now()) {
  const gate = await gateFor(user, now);
  if (!gate.locked) return { status: gate.skippedUntil ? 'skipping' : 'not_locked', until: gate.skippedUntil || null };
  if (gate.skipUsedToday) return { status: 'skip_used' };
  const until = new Date(now + SKIP_MS);
  try {
    await VocabDailySkip.create({
      userId: user._id, studyDate: gate.studyDate, levelKey: gate.key,
      sessionNumber: gate.completed + 1, skippedAt: new Date(now), until,
    });
  } catch (err) {
    if (err && err.code === 11000) return { status: 'skip_used' }; // double click / two tabs
    throw err;
  }
  return { status: 'ok', until, hours: SKIP_MS / HOUR };
}

// ── Golden time numbers for one level book ──
async function bookStats(bookId, now = Date.now()) {
  const endOfDay = new Date(vnDayStart(now) + 864e5);
  const [r] = await VocabBook.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(idStr(bookId)) } },
    { $unwind: '$words' },
    { $project: {
      started: { $gt: ['$words.lastPracticedAt', null] },
      level: { $min: [5, { $max: [1, { $ifNull: ['$words.srsBox', 1] }] }] },
      next: '$words.nextReviewAt',
    } },
    { $group: {
      _id: null,
      total: { $sum: 1 },
      fresh: { $sum: { $cond: ['$started', 0, 1] } },
      l1: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 1] }] }, 1, 0] } },
      l2: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 2] }] }, 1, 0] } },
      l3: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 3] }] }, 1, 0] } },
      l4: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 4] }] }, 1, 0] } },
      l5: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 5] }] }, 1, 0] } },
      dueNow: { $sum: { $cond: [{ $and: ['$started', { $lte: ['$next', new Date(now)] }] }, 1, 0] } },
      dueToday: { $sum: { $cond: [{ $and: ['$started', { $lte: ['$next', endOfDay] }] }, 1, 0] } },
      overdue: { $sum: { $cond: [{ $and: ['$started', { $lte: ['$next', new Date(now - 864e5)] }] }, 1, 0] } },
      d1: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 1] }, { $lte: ['$next', endOfDay] }] }, 1, 0] } },
      d2: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 2] }, { $lte: ['$next', endOfDay] }] }, 1, 0] } },
      d3: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 3] }, { $lte: ['$next', endOfDay] }] }, 1, 0] } },
      d4: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 4] }, { $lte: ['$next', endOfDay] }] }, 1, 0] } },
      d5: { $sum: { $cond: [{ $and: ['$started', { $eq: ['$level', 5] }, { $lte: ['$next', endOfDay] }] }, 1, 0] } },
      nextAt: { $min: { $cond: [{ $and: ['$started', { $gt: ['$next', new Date(now)] }] }, '$next', null] } },
    } },
  ]);
  const z = r || {};
  return {
    total: z.total || 0,
    fresh: z.fresh || 0,
    started: (z.total || 0) - (z.fresh || 0),
    byLevel: [z.l1 || 0, z.l2 || 0, z.l3 || 0, z.l4 || 0, z.l5 || 0],
    dueByLevel: [z.d1 || 0, z.d2 || 0, z.d3 || 0, z.d4 || 0, z.d5 || 0],
    dueNow: z.dueNow || 0,
    dueToday: z.dueToday || 0,
    overdue: z.overdue || 0,
    nextReviewAt: z.nextAt || null,
  };
}

// Words the next session must review first, from a (possibly unfinished)
// session: every word answered wrong at least once + carried words not yet
// answered right. Never shrinks a word's history — only who's asked next.
function carryOf(session) {
  if (session.status === 'completed') return (session.carryWordIds || []).map(idStr);
  const wrong = new Set();
  const rightOnFirst = new Set();
  for (const q of session.questions || []) {
    if (q.correct === false) wrong.add(idStr(q.wordId));
    else if (q.correct === true && q.phase !== 'retry') rightOnFirst.add(idStr(q.wordId));
  }
  const out = new Set(wrong);
  for (const id of session.reviewWordIds || []) {
    const k = idStr(id);
    if (!rightOnFirst.has(k)) out.add(k);
  }
  return [...out];
}

// ── Questions ──
const normType = (s) => String(s || '').normalize('NFC').toLowerCase()
  .replace(/[’‘`]/g, "'").replace(/[-‐–—_/]/g, ' ').replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();

// Typing is asked only of plain words / short phrases (no "sb/sth", no
// brackets) — a 6-word idiom is tested by picking instead.
function typable(word) {
  const w = String(word || '').trim();
  if (!w || w.length > 24 || /[()/\\….,;:!?]|\bsb\b|\bsth\b|\bsomebody\b|\bsomething\b/i.test(w)) return false;
  return w.split(/\s+/).length <= 3 && /^[a-zA-Z' -]+$/.test(w);
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 3 distractors near the word in the book's list (same difficulty band),
// distinct from the right answer and from each other.
function makeOptions(words, idx, field) {
  const right = String(words[idx][field] || '').trim();
  const seen = new Set([right.toLowerCase()]);
  const picks = [];
  const lo = Math.max(0, idx - 150);
  const hi = Math.min(words.length, idx + 150);
  for (let tries = 0; tries < 60 && picks.length < 3; tries++) {
    const j = lo + Math.floor(Math.random() * (hi - lo));
    const v = String(words[j][field] || '').trim();
    if (j === idx || !v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    picks.push(v);
  }
  for (let j = 0; j < words.length && picks.length < 3; j++) {
    const v = String(words[j][field] || '').trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    picks.push(v);
  }
  const options = shuffle([right, ...picks]);
  return { options, answerIdx: options.indexOf(right) };
}

function buildQuestion(words, idx, phase, kind) {
  const w = words[idx];
  if (kind === 'type' && !typable(w.word)) kind = 'word';
  const q = { wordId: w._id, phase, kind, options: [], answerIdx: null };
  if (kind === 'type') return q;
  const field = kind === 'word' ? 'word' : 'meaning';
  return { ...q, ...makeOptions(words, idx, field) };
}

// Same question, distractors drawn from `near` (the word's own neighbours in
// the book) first, then from `rest` (other loaded words) if those run short.
function buildQuestionFrom(w, near, rest, phase, kind) {
  if (kind === 'type' && !typable(w.word)) kind = 'word';
  const q = { wordId: w._id, phase, kind, options: [], answerIdx: null };
  if (kind === 'type') return q;
  const field = kind === 'word' ? 'word' : 'meaning';
  const right = String(w[field] || '').trim();
  const seen = new Set([right.toLowerCase()]);
  const picks = [];
  for (const list of [shuffle([...near]), shuffle([...rest])]) {
    for (const x of list) {
      if (picks.length >= 3) break;
      const v = String((x && x[field]) || '').trim();
      if (!v || seen.has(v.toLowerCase()) || idStr(x._id) === idStr(w._id)) continue;
      seen.add(v.toLowerCase());
      picks.push(v);
    }
  }
  const options = shuffle([right, ...picks]);
  return { ...q, options, answerIdx: options.indexOf(right) };
}

// review/due: harder formats as the word climbs; test: recognition first.
function kindFor(phase, level, i) {
  if (phase === 'test') return i % 3 === 2 ? 'listen' : 'meaning';
  if (phase === 'review') return ['word', 'type', 'meaning'][i % 3];
  if (level <= 2) return i % 2 ? 'listen' : 'meaning';
  return i % 2 ? 'type' : 'word';
}

const retryKind = (prev) => (prev === 'meaning' || prev === 'listen' ? 'word' : 'meaning');

// ── Public shapes (never the key) ──
function hint(word) {
  return String(word || '').split(/(\s+)/).map((p) => (/\s/.test(p) ? p : p.length > 1 ? p[0] + '_'.repeat(p.length - 1) : p)).join('');
}

function publicQuestion(q, w) {
  const out = { qid: q._id, wordId: q.wordId, phase: q.phase, kind: q.kind, options: q.options || [] };
  if (q.kind === 'meaning') Object.assign(out, { word: w.word, phonetic: w.phonetic || '', partOfSpeech: w.partOfSpeech || '' });
  if (q.kind === 'listen') Object.assign(out, { audio: w.word });
  if (q.kind === 'word') Object.assign(out, { meaning: w.meaning });
  if (q.kind === 'type') Object.assign(out, { meaning: w.meaning, hint: hint(w.word), partOfSpeech: w.partOfSpeech || '' });
  if (q.correct !== null && q.correct !== undefined) {
    Object.assign(out, { answered: true, correct: q.correct, given: q.given, answer: answerText(q, w), word: w.word });
  }
  return out;
}

function answerText(q, w) {
  if (q.kind === 'type') return w.word;
  return q.options[q.answerIdx];
}

// Word content (example, IPA, part of speech) as the site's list has it now
// (data/levelBooks — same source as the book page, vocabBookService.
// getLevelBookView): a fix there reaches every student at once, without
// rewriting ~120 level books in the database. The meaning stays the
// student's copy — the questions' options were built from it.
const contentMaps = new Map();
function contentFor(levelKey, word) {
  if (!LEVEL_KEYS.includes(levelKey)) return null;
  if (!contentMaps.has(levelKey)) contentMaps.set(levelKey, new Map(levelWords(levelKey).map((x) => [wordKey(x.word), x])));
  return contentMaps.get(levelKey).get(wordKey(word)) || null;
}
function withContent(w, levelKey) {
  const c = w && contentFor(levelKey, w.word);
  if (!c) return w;
  const out = { ...w };
  for (const f of ['example', 'phonetic', 'partOfSpeech']) if (c[f]) out[f] = c[f];
  return out;
}

const learnCard = (w) => ({
  wordId: w._id, word: w.word, meaning: w.meaning, example: w.example || '', phonetic: w.phonetic || '',
  partOfSpeech: w.partOfSpeech || '',
});

function stepOf(s) {
  const qs = s.questions || [];
  if (s.status === 'completed') return 'done';
  if (qs.some((q) => (q.phase === 'review' || q.phase === 'due') && q.correct == null)) return 'review';
  if ((s.seenIds || []).length < (s.newWordIds || []).length) return 'learn';
  if (qs.some((q) => q.phase === 'test' && q.correct == null)) return 'test';
  return 'retry';
}

// Starting a session never ships the whole book (~2000 words, ~500 KB) out of
// the database: the free Atlas tier caps transfer per week and slows every
// query once it's over (2026-12-05 — a full book took 5 s to read). Step 1
// lets MongoDB pick the session's words and return only their positions;
// step 2 fetches those words plus a few random neighbours as distractors.
const DISTRACTOR_WINDOW = 150; // distractors come from this far around the word (same difficulty band)
const DISTRACTOR_CANDIDATES = 8;

async function pickSessionPlan(bookId, carryIds, settings, now) {
  const carryOids = carryIds.filter((x) => mongoose.isValidObjectId(x)).map((x) => new mongoose.Types.ObjectId(x));
  const ahead = new Date(now + DUE_AHEAD_MS);
  const epoch = new Date(0);
  const [r] = await VocabBook.collection.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(idStr(bookId)) } },
    { $project: { items: { $map: {
      input: { $range: [0, { $size: { $ifNull: ['$words', []] } }] },
      as: 'i',
      in: { $let: { vars: { w: { $arrayElemAt: ['$words', '$$i'] } }, in: {
        i: '$$i',
        id: '$$w._id',
        p: { $gt: ['$$w.lastPracticedAt', null] },
        t: { $ifNull: ['$$w.nextReviewAt', epoch] },
        lvl: { $min: [5, { $max: [1, { $ifNull: ['$$w.srsBox', 1] }] }] },
      } } },
    } } } },
    { $project: {
      n: { $size: '$items' },
      carry: { $filter: { input: '$items', as: 'x', cond: { $in: ['$$x.id', carryOids] } } },
      fresh: { $slice: [{ $filter: { input: '$items', as: 'x', cond: { $not: ['$$x.p'] } } }, Math.max(0, settings.newPerSession)] },
      due: { $slice: [{ $sortArray: { input: { $filter: { input: '$items', as: 'x', cond: { $and: [
        '$$x.p', { $lte: ['$$x.t', ahead] }, { $not: [{ $in: ['$$x.id', carryOids] }] },
      ] } } }, sortBy: { lvl: 1, t: 1 } } }, Math.max(0, settings.maxReviewPerSession)] },
      soonest: { $slice: [{ $sortArray: { input: '$items', sortBy: { t: 1 } } }, NO_WORK_SESSION] },
    } },
    { $project: { n: 1, 'carry.i': 1, 'carry.id': 1, 'fresh.i': 1, 'due.i': 1, 'due.lvl': 1, 'soonest.i': 1, 'soonest.lvl': 1 } },
  ]).toArray();
  return r || null;
}

// Full words at `mainIdx` + {_id, word, meaning} at `poolIdx`, in that order.
async function loadWordsAt(bookId, mainIdx, poolIdx) {
  const [r] = await VocabBook.collection.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(idStr(bookId)) } },
    { $project: {
      levelBook: 1, name: 1,
      main: { $map: { input: mainIdx, as: 'i', in: { $arrayElemAt: ['$words', '$$i'] } } },
      pool: { $map: { input: poolIdx, as: 'i', in: { $let: { vars: { w: { $arrayElemAt: ['$words', '$$i'] } }, in: {
        _id: '$$w._id', word: '$$w.word', meaning: '$$w.meaning',
      } } } } },
    } },
  ]).toArray();
  return r || null;
}

// Random positions near each picked word, for its distractors.
function neighbourIdx(picked, n) {
  const out = new Map(); // picked idx -> [neighbour idx]
  for (const idx of picked) {
    const lo = Math.max(0, idx - DISTRACTOR_WINDOW);
    const hi = Math.min(n, idx + DISTRACTOR_WINDOW + 1);
    const want = Math.min(DISTRACTOR_CANDIDATES, hi - lo - 1);
    const set = new Set();
    for (let tries = 0; tries < want * 6 && set.size < want; tries++) {
      const j = lo + Math.floor(Math.random() * (hi - lo));
      if (j !== idx) set.add(j);
    }
    out.set(idx, [...set]);
  }
  return out;
}

// Only the words a session asks about (~30–60, in the book's order) — not the
// whole ~2000-word book. Reading + parsing the full book on every answer made
// the ✅/❌ come back noticeably late (2026-12-04).
async function loadSessionWords(s) {
  const ids = new Set();
  for (const k of ['reviewWordIds', 'dueWordIds', 'newWordIds']) for (const x of s[k] || []) ids.add(idStr(x));
  for (const q of s.questions || []) ids.add(idStr(q.wordId));
  const oids = [...ids].filter((x) => mongoose.isValidObjectId(x)).map((x) => new mongoose.Types.ObjectId(x));
  const [book] = await VocabBook.collection.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(idStr(s.bookId)) } },
    { $project: { levelBook: 1, name: 1, words: { $filter: { input: '$words', as: 'w', cond: { $in: ['$$w._id', oids] } } } } },
  ]).toArray();
  return book || null;
}

// Distractor pool for a retry question: the session's own words (same
// stretch of the book) — the whole book's word/meaning only when the session
// is too small to give 3 distinct wrong options.
const RETRY_POOL_MIN = 12;
async function retryPool(book) {
  if ((book.words || []).length >= RETRY_POOL_MIN) return book.words;
  const full = await VocabBook.collection.findOne({ _id: book._id }, { projection: { 'words._id': 1, 'words.word': 1, 'words.meaning': 1 } });
  return full?.words?.length ? full.words : book.words;
}

function publicSession(s, book) {
  const words = (book ? book.words : []).map((w) => withContent(w, s.levelKey));
  const byId = new Map(words.map((w) => [idStr(w._id), w]));
  const qs = (s.questions || []).map((q) => publicQuestion(q, byId.get(idStr(q.wordId)) || { word: '?', meaning: '?' }));
  const firstAnswered = (s.questions || []).filter((q) => q.phase !== 'retry' && q.correct != null);
  const def = levelBookDef(s.levelKey) || {};
  return {
    _id: s._id,
    levelKey: s.levelKey,
    bookId: s.bookId,
    bookName: def.name || book?.name || '',
    badge: def.badge || '',
    studyDate: s.studyDate,
    counted: !!s.counted,
    sessionNumber: s.sessionNumber || 0,
    status: s.status,
    step: stepOf(s),
    review: qs.filter((q) => q.phase === 'review' || q.phase === 'due'),
    learn: (s.newWordIds || []).map((id) => byId.get(idStr(id))).filter(Boolean).map(learnCard),
    seenIds: (s.seenIds || []).map(idStr),
    test: qs.filter((q) => q.phase === 'test'),
    retry: qs.filter((q) => q.phase === 'retry'),
    counts: {
      review: (s.reviewWordIds || []).length,
      due: (s.dueWordIds || []).length,
      fresh: (s.newWordIds || []).length,
      correct: s.correctCount || 0,
      wrong: s.wrongCount || 0,
      answered: firstAnswered.length,
    },
    carryCount: s.status === 'completed' ? (s.carryWordIds || []).length : null,
    startedAt: s.startedAt,
    completedAt: s.completedAt,
  };
}

// ── Start / resume ──
async function getLevelBookDoc(userId, key) {
  let book = await VocabBook.findOne({ userId, levelBook: key }).select('_id').lean();
  if (!book) {
    await ensureLevelBooks(userId);
    book = await VocabBook.findOne({ userId, levelBook: key }).select('_id').lean();
  }
  return book;
}

async function start(user, { book: wantKey, extra = false } = {}, now = Date.now()) {
  const settings = await getSettings();
  const mine = (await assignedFor(user, now)).key;
  const key = LEVEL_KEYS.includes(wantKey) ? wantKey : mine;
  const studyDate = vnDate(now);

  // resume today's open session of this book; older open ones are closed
  const open = await VocabDailySession.find({ userId: user._id, levelKey: key, status: 'active' }).sort({ createdAt: -1 });
  for (const s of open) {
    if (s.studyDate === studyDate) {
      const book = await loadSessionWords(s);
      return { status: 'ok', session: publicSession(s, book) };
    }
    s.status = 'abandoned';
    await s.save();
  }

  let counted = false;
  let sessionNumber = 0;
  if (key === mine) {
    const st = await dailyState(user, settings, now);
    if (st.available) { counted = true; sessionNumber = st.completed + 1; }
    else if (!extra) {
      return { status: st.completed >= st.need ? 'done_today' : 'wait', nextSessionAt: st.nextSessionAt, completed: st.completed, need: st.need };
    }
  }

  const ref = await getLevelBookDoc(user._id, key);
  if (!ref) return { status: 'no_book' };
  // ① last session's mistakes
  const last = await VocabDailySession.findOne({ userId: user._id, levelKey: key, status: { $ne: 'active' } })
    .sort({ createdAt: -1 }).lean();
  const carryIds = last ? carryOf(last) : [];

  // MongoDB picks the words (see pickSessionPlan): ① carried mistakes (in
  // the carry order), ① golden time — due now / within 2 h, lowest level
  // first, then most overdue — and ② the next new words in the book's order.
  const plan = await pickSessionPlan(ref._id, carryIds, settings, now);
  if (!plan) return { status: 'no_book' };
  const carryPos = new Map((plan.carry || []).map((x) => [idStr(x.id), x.i]));
  const carry = carryIds.filter((id) => carryPos.has(id)).map((id) => carryPos.get(id));
  let due = (plan.due || []).map((x) => ({ i: x.i, lvl: x.lvl }));
  const fresh = (plan.fresh || []).map((x) => x.i);
  if (!carry.length && !due.length && !fresh.length) {
    // whole book learnt and nothing due — a short review of the soonest ones
    due = (plan.soonest || []).map((x) => ({ i: x.i, lvl: x.lvl }));
  }

  const picked = [...new Set([...carry, ...due.map((d) => d.i), ...fresh])];
  const near = neighbourIdx(picked, plan.n);
  const pickedSet = new Set(picked);
  const poolIdx = [...new Set([...near.values()].flat())].filter((j) => !pickedSet.has(j));
  const book = await loadWordsAt(ref._id, picked, poolIdx);
  if (!book) return { status: 'no_book' };
  const at = new Map();
  picked.forEach((i, k) => at.set(i, book.main[k]));
  poolIdx.forEach((i, k) => { if (!at.has(i)) at.set(i, book.pool[k]); });
  const all = [...book.main, ...book.pool].filter(Boolean);
  const question = (i, phase, kind) => buildQuestionFrom(at.get(i), (near.get(i) || []).map((j) => at.get(j)).filter(Boolean), all, phase, kind);

  const questions = [];
  carry.forEach((i, n) => questions.push(question(i, 'review', kindFor('review', 0, n))));
  due.forEach((d, n) => questions.push(question(d.i, 'due', kindFor('due', d.lvl, n))));
  fresh.forEach((i, n) => questions.push(question(i, 'test', kindFor('test', 0, n))));

  const doc = {
    userId: user._id, bookId: ref._id, levelKey: key, studyDate, counted, sessionNumber,
    reviewWordIds: carry.map((i) => at.get(i)._id),
    dueWordIds: due.map((d) => at.get(d.i)._id),
    newWordIds: fresh.map((i) => at.get(i)._id),
    questions, startedAt: new Date(now),
  };
  book.words = book.main; // publicSession reads the session's words only
  let s;
  try {
    s = await VocabDailySession.create(doc);
  } catch (err) {
    if (err.code !== 11000) throw err;
    // another tab created today's session N first — resume that one
    s = await VocabDailySession.findOne({ userId: user._id, levelKey: key, studyDate, counted: true, sessionNumber });
    if (!s || s.status !== 'active') return start(user, { book: wantKey, extra: true }, now);
  }
  return { status: 'ok', session: publicSession(s, book) };
}

async function getSession(user, id) {
  if (!mongoose.isValidObjectId(id)) return null;
  const s = await VocabDailySession.findOne({ _id: id, userId: user._id });
  if (!s) return null;
  const book = await loadSessionWords(s);
  return publicSession(s, book);
}

// ── Step ②: the new words the student opened ──
async function markSeen(user, id, wordIds) {
  const s = await VocabDailySession.findOne({ _id: id, userId: user._id });
  if (!s) return { status: 'not_found' };
  if (s.status !== 'active') return { status: 'closed' };
  if (stepOf(s) === 'review') return { status: 'review_first' };
  const allowed = new Set(s.newWordIds.map(idStr));
  const have = new Set(s.seenIds.map(idStr));
  let added = 0;
  for (const w of Array.isArray(wordIds) ? wordIds.slice(0, 100) : []) {
    const k = idStr(w);
    if (allowed.has(k) && !have.has(k)) { s.seenIds.push(k); have.add(k); added++; }
  }
  if (added) await s.save();
  return { status: 'ok', seen: s.seenIds.length, total: s.newWordIds.length, step: stepOf(s) };
}

// ── Answer (graded here) ──
async function answer(user, id, { qid, choice, text } = {}, now = Date.now()) {
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(qid)) return { status: 'not_found' };
  const s = await VocabDailySession.findOne({ _id: id, userId: user._id });
  if (!s) return { status: 'not_found' };
  const q = s.questions.id(qid);
  if (!q) return { status: 'not_found' };

  const book = await loadSessionWords(s);
  const word = (book?.words || []).find((w) => idStr(w._id) === idStr(q.wordId));
  if (!word) return { status: 'not_found' };

  // already answered: same result again (double click / replay)
  if (q.correct != null) {
    return { status: 'ok', correct: q.correct, answer: answerText(q, word), question: publicQuestion(q, withContent(word, s.levelKey)), session: publicSession(s, book), repeat: true };
  }
  if (s.status !== 'active') return { status: 'closed' };
  if (s.studyDate !== vnDate(now) && now - new Date(s.startedAt || 0).getTime() > SESSION_GRACE_MS) {
    s.status = 'abandoned';
    await s.save();
    return { status: 'expired' };
  }
  const step = stepOf(s);
  if (q.phase === 'test' && step === 'review') return { status: 'review_first' };
  if (q.phase === 'test' && !s.seenIds.some((x) => idStr(x) === idStr(q.wordId))) return { status: 'learn_first' };
  if (q.phase === 'retry' && (step === 'review' || step === 'learn' || step === 'test')) {
    // retries come after the main steps; a review-step retry is fine
    const fromReview = s.questions.some((x) => idStr(x.wordId) === idStr(q.wordId) && (x.phase === 'review' || x.phase === 'due'));
    if (!fromReview) return { status: 'test_first' };
  }

  let correct;
  if (q.kind === 'type') {
    const given = String(text || '').slice(0, 120);
    correct = !!given && normType(given) === normType(word.word);
    q.given = given;
  } else {
    const c = Number(choice);
    if (!Number.isInteger(c) || c < 0 || c >= q.options.length) return { status: 'bad_choice' };
    correct = c === q.answerIdx;
    q.given = q.options[c];
  }
  q.correct = correct;
  q.answeredAt = new Date(now);

  // the word's level (one move per word per session — applyLevelAnswer)
  const wasMastered = word.status === 'da-thuoc';
  const mv = applyLevelAnswer(word, correct, idStr(s._id), now);
  q.levelFrom = mv.from;
  q.levelTo = mv.to;
  let wordWrite = null;
  if (mv.changed) {
    const set = {};
    for (const f of ['srsBox', 'nextReviewAt', 'lastReviewedAt', 'lastPracticedAt', 'lastPracticeCorrect', 'status',
      'practiceSid', 'practicePrevBox', 'correctCount', 'wrongCount']) set[`words.$.${f}`] = word[f] ?? null;
    wordWrite = VocabBook.collection.updateOne({ _id: book._id, 'words._id': word._id }, { $set: set });
  }

  if (q.phase !== 'retry') {
    if (correct) s.correctCount += 1;
    else s.wrongCount += 1;
  }
  let retry = null;
  if (!correct) {
    const pool = await retryPool(book);
    const wIdx = pool.findIndex((w) => idStr(w._id) === idStr(word._id));
    s.questions.push(buildQuestion(pool, wIdx, 'retry', retryKind(q.kind)));
    retry = s.questions[s.questions.length - 1];
  }

  let completed = false;
  if (s.questions.every((x) => x.correct != null) && s.seenIds.length >= s.newWordIds.length) {
    s.status = 'completed';
    s.completedAt = new Date(now);
    s.carryWordIds = carryOf({ ...s.toObject(), status: 'active' });
    completed = true;
  }
  // the word's level and the session are separate documents — write both at once
  await Promise.all([s.save(), wordWrite]);

  let newlyUnlocked = [];
  if (!wasMastered && word.status === 'da-thuoc') {
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(user._id).catch(() => ({ newlyUnlocked: [] }))).newlyUnlocked || [];
  }
  // Just finished a counted session: where today stands now, so the done
  // screen says "xong hết — dừng được rồi", "phiên sau mở lúc …" or "phiên
  // sau đã đến giờ (vẫn khóa)" instead of always "đã mở các bài".
  // Skipped when it was finished in the grace period past midnight (it
  // counted for yesterday; today's state would say something else).
  let today = null;
  if (completed && s.counted && s.studyDate === vnDate(now)) {
    const st = await dailyState(user, await getSettings(), now).catch(() => null);
    if (st) today = { completed: st.completed, need: st.need, available: st.available, nextSessionAt: st.nextSessionAt, locked: st.locked, required: st.required };
  }
  const shown = withContent(word, s.levelKey);
  return {
    status: 'ok',
    correct,
    answer: answerText(q, word),
    word: learnCard(shown),
    levelFrom: mv.from,
    levelTo: mv.to,
    question: publicQuestion(q, shown),
    retry: retry ? publicQuestion(retry, shown) : null,
    completed,
    today,
    session: publicSession(s, book),
    newlyUnlocked,
  };
}

// ── Status page ──
async function status(user, now = Date.now()) {
  const settings = await getSettings();
  await ensureLevelBooks(user._id);
  const state = await dailyState(user, settings, now);
  const books = await VocabBook.find({ userId: user._id, levelBook: { $in: LEVEL_KEYS } }).select('_id levelBook').lean();
  const statsByKey = {};
  for (const b of books) statsByKey[b.levelBook] = { bookId: b._id, ...(await bookStats(b._id, now)) };
  const active = await VocabDailySession.find({ userId: user._id, status: 'active', studyDate: vnDate(now) })
    .select('levelKey counted sessionNumber').lean();
  const history = await VocabDailySession.find({ userId: user._id })
    .select('levelKey studyDate counted sessionNumber status correctCount wrongCount newWordIds reviewWordIds dueWordIds carryWordIds startedAt completedAt')
    .sort({ createdAt: -1 }).limit(20).lean();
  const last = history.find((h) => h.levelKey === state.key && h.status !== 'active');
  return {
    settings: { newPerSession: settings.newPerSession, sessionsPerDay: settings.sessionsPerDay, sessionTimes: settings.sessionTimes, gateEnabled: settings.gateEnabled },
    assigned: { key: state.key, ...(levelBookDef(state.key) || {}), targetBand: user.targetBand || null, fromClass: state.fromClass, className: state.className },
    today: {
      studyDate: state.studyDate, required: state.required, locked: state.locked,
      skippedUntil: state.skippedUntil, skipUsedToday: state.skipUsedToday, canSkip: state.canSkip, skipHours: SKIP_MS / HOUR,
      completed: state.completed, need: state.need, available: state.available,
      nextSessionAt: state.nextSessionAt, sessions: state.sessions,
    },
    carryCount: last ? carryOf(last).length : 0,
    books: LEVEL_KEYS.map((k) => ({ key: k, ...(levelBookDef(k) || {}), ...(statsByKey[k] || {}) })),
    levelNames: LEVEL_NAMES,
    active: active.map((a) => ({ _id: a._id, levelKey: a.levelKey, counted: a.counted, sessionNumber: a.sessionNumber })),
    history: history.map((h) => ({
      _id: h._id, levelKey: h.levelKey, studyDate: h.studyDate, counted: h.counted, sessionNumber: h.sessionNumber,
      status: h.status, correct: h.correctCount, wrong: h.wrongCount,
      fresh: (h.newWordIds || []).length, reviewed: (h.reviewWordIds || []).length + (h.dueWordIds || []).length,
      carry: (h.carryWordIds || []).length, startedAt: h.startedAt, completedAt: h.completedAt,
    })),
  };
}

// Word list of a level book with each word's level + its review history
// (the answers kept in the last 3 months of sessions).
async function wordHistory(user, bookId, wordId) {
  if (!mongoose.isValidObjectId(bookId) || !mongoose.isValidObjectId(wordId)) return null;
  const book = await VocabBook.findOne({ _id: bookId, userId: user._id, levelBook: { $type: 'string' } }, { words: { $elemMatch: { _id: wordId } } }).lean();
  const w = book?.words?.[0];
  if (!w) return null;
  const sessions = await VocabDailySession.find({ userId: user._id, bookId, 'questions.wordId': w._id })
    .select('studyDate questions').sort({ createdAt: -1 }).limit(30).lean();
  const events = [];
  for (const s of sessions) {
    for (const q of s.questions) {
      if (idStr(q.wordId) !== idStr(w._id) || q.correct == null) continue;
      events.push({ at: q.answeredAt, phase: q.phase, kind: q.kind, correct: q.correct, levelFrom: q.levelFrom, levelTo: q.levelTo });
    }
  }
  events.sort((a, b) => new Date(b.at) - new Date(a.at));
  return {
    word: w.word, meaning: w.meaning, level: memLevel(w), levelName: LEVEL_NAMES[memLevel(w)],
    correctCount: w.correctCount || 0, wrongCount: w.wrongCount || 0,
    lastReviewedAt: w.lastReviewedAt || null, nextReviewAt: w.lastPracticedAt ? w.nextReviewAt : null,
    events,
  };
}

module.exports = {
  getSettings, isInActiveClass, dailyState, gateFor, skip, SKIP_MS, bookStats, carryOf, start, getSession, markSeen, answer, status,
  wordHistory, vnDate, normType, typable, assignedFor, classRequirement, cleanTimes, sessionOpensAt,
};
