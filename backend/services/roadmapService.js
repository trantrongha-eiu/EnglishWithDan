'use strict';

// 🗺️ Lộ trình của tôi — the student's own weekly timetable over six
// categories (Reading · Listening · Writing · Speaking · Từ vựng · Ngữ pháp).
//
//   suggest   goal (study days, minutes) + priorities → a block timetable.
//             Priorities: studyPlanService.computeCategoryPriorities for the
//             4 skills + vocab (reused, not re-derived) + grammarPriority
//             below; a weight the student set by hand replaces the automatic
//             one (0 = "không học mục này").
//   save      the student's edited timetable (repeats every week).
//   week      that timetable laid on one real week + this week's one-off
//             changes, each block marked done / todo / missed. "Done" is
//             worked out from the practice history (activityByDay) — a block
//             ticks itself once the student practised that category that
//             day; a manual tick is the fallback.
//
// This replaces the read-only "Kế hoạch học tuần này" (Hồ sơ › Mục tiêu) and
// the "Today's Learning" popup as the one answer to "hôm nay học gì".
const mongoose = require('mongoose');
const StudyRoadmap = require('../models/StudyRoadmap');
const goalService = require('./goalService');
const studyPlanService = require('./studyPlanService');
const weaknessService = require('./weaknessService');
const vocabDailyService = require('./vocabDailyService');
const { CATEGORIES, DAYS, CATEGORY_META, TRACKS, LIMITS, trackOf } = require('../constants/roadmap');

const VN_OFFSET = 7 * 3600 * 1000;
const DAY_MS = 86400000;
const vnDate = (t = Date.now()) => new Date(t + VN_OFFSET).toISOString().slice(0, 10);

// Monday (YYYY-MM-DD, VN) of the week holding `dateStr` (default: today)
function weekStartOf(dateStr = vnDate()) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const dow = d.getUTCDay(); // 0 = Sun
  const back = dow === 0 ? 6 : dow - 1;
  return new Date(d.getTime() - back * DAY_MS).toISOString().slice(0, 10);
}
const addDays = (dateStr, n) => new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + n * DAY_MS).toISOString().slice(0, 10);
const isDateStr = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());

// ── Priorities ──────────────────────────────────────────────────────────

const NEUTRAL = 30; // no evidence either way — same idea as studyPlanService's neutral gap

// Ngữ pháp: GRA of graded Writing, the grammar criterion of Speaking, and
// the accuracy of the last 60 days of Essential Grammar — whichever exist.
async function grammarPriority(userId, profile) {
  const signals = [];
  const gra = (profile.writing || []).find((c) => c.criterion === 'gra');
  if (gra) signals.push(((9 - gra.avgScore) / 9) * 100);
  const spk = (profile.speaking || []).find((c) => c.criterion === 'grammar');
  if (spk) signals.push(((9 - spk.avgScore) / 9) * 100);
  const EGLog = mongoose.model('EssentialGrammarAttemptLog');
  const since = new Date(Date.now() - 60 * DAY_MS);
  const [eg] = await EGLog.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), createdAt: { $gte: since }, total: { $gt: 0 } } },
    { $group: { _id: null, correct: { $sum: '$correct' }, total: { $sum: '$total' } } },
  ]);
  if (eg && eg.total) signals.push((1 - eg.correct / eg.total) * 100);
  if (!signals.length) return { score: NEUTRAL, dataStatus: 'insufficient_data' };
  const score = signals.reduce((a, b) => a + b, 0) / signals.length;
  return { score: Math.max(0, Math.min(100, score)), dataStatus: 'estimated' };
}

const REASON_FALLBACK = {
  vocabulary: 'Ôn từ vựng đều đặn để không quên từ đã học.',
  grammar: 'Ngữ pháp chắc là nền cho Writing và Speaking.',
};

// { reading: { score 0–100, dataStatus, reason, action }, … } — automatic
async function autoPriorities(userId, targetBand) {
  // only the Writing / Speaking criteria are read again here (cheap) — the
  // full weakness profile is already inside computeCategoryPriorities
  const [cats, writing, speaking] = await Promise.all([
    studyPlanService.computeCategoryPriorities(userId, targetBand),
    weaknessService.getWritingWeakness(userId),
    weaknessService.getSpeakingWeakness(userId),
  ]);
  const grammar = await grammarPriority(userId, { writing, speaking });
  const out = {};
  for (const key of CATEGORIES) {
    const c = key === 'grammar' ? grammar : cats[key];
    const rec = c.recommendation || null;
    let reason = rec?.reason || REASON_FALLBACK[key] || null;
    if (!reason) {
      if (c.dataStatus === 'insufficient_data') reason = `Chưa đủ bài ${CATEGORY_META[key].label} để đánh giá — đây là thời gian luyện nền.`;
      else if (c.gapBands > 0) reason = `Band ${CATEGORY_META[key].label} ước tính (${c.currentEstimate}) còn thấp hơn mục tiêu (${c.targetBand}).`;
      else reason = `Giữ vững trình độ ${CATEGORY_META[key].label} hiện tại.`;
    }
    out[key] = {
      score: Math.round(Math.max(0, Math.min(100, c.score || 0))),
      dataStatus: c.dataStatus || 'insufficient_data',
      reason,
      // a recommendation's own deep link (e.g. ?qtype= of the weakest type)
      action: rec?.action?.href ? { label: rec.action.label, href: rec.action.href } : null,
    };
  }
  return out;
}

// The weight each category is planned with: the student's own when set
function effectiveWeights(auto, own = {}) {
  const w = {};
  for (const key of CATEGORIES) {
    const mine = own[key];
    w[key] = (typeof mine === 'number' && mine >= 0) ? mine : (auto[key]?.score ?? NEUTRAL);
  }
  return w;
}

// ── Suggestion ──────────────────────────────────────────────────────────

const DEFAULT_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const BASELINE_SHARE = 0.06; // every category the student keeps (> 0) gets at least this
const URGENCY_EXPONENT = { critical: 1.6, high: 1.4, moderate: 1.2, low: 1.0 };
const round5 = (n) => Math.max(5, Math.round(n / 5) * 5);

function newId() {
  return Math.random().toString(36).slice(2, 10);
}

// Pure: the timetable for these study days / minutes / weights.
function buildBlocks({ studyDays, sessionMinutes, weeklyMinutes, weights, tracks = {}, urgency = null }) {
  const days = DAYS.filter((d) => (studyDays?.length ? studyDays : DEFAULT_DAYS).includes(d));
  const session = Math.min(LIMITS.maxDayMinutes, Math.max(15, sessionMinutes || 45));
  const weekly = Math.max(15, weeklyMinutes || days.length * session);
  const dayBudget = Math.min(session, round5(weekly / days.length));
  const total = dayBudget * days.length;

  const keep = CATEGORIES.filter((k) => (weights[k] ?? 0) > 0);
  if (!keep.length || !days.length) return [];
  const exp = URGENCY_EXPONENT[urgency] || 1.0;
  const baseline = Math.round(total * BASELINE_SHARE);
  const pool = Math.max(0, total - baseline * keep.length);
  const pw = Object.fromEntries(keep.map((k) => [k, Math.pow(weights[k] + 1, exp)]));
  const sum = Object.values(pw).reduce((a, b) => a + b, 0);
  const remaining = Object.fromEntries(keep.map((k) => [k, baseline + pool * (pw[k] / sum)]));

  // chunks of about half a session (15–60 min), never the same category
  // twice in one day while another still has time left
  const chunk = Math.min(60, Math.max(15, round5(dayBudget / 2)));
  const blocks = [];
  for (const day of days) {
    let left = dayBudget;
    const used = new Set();
    while (left >= 10) {
      const order = keep.filter((k) => remaining[k] >= 5).sort((a, b) => remaining[b] - remaining[a]);
      if (!order.length) break;
      const pick = order.find((k) => !used.has(k)) || order[0];
      const minutes = Math.min(left, Math.max(10, round5(Math.min(chunk, remaining[pick]))));
      blocks.push({ id: newId(), day, category: pick, minutes, track: tracks[pick] || null, note: '' });
      used.add(pick);
      remaining[pick] -= minutes;
      left -= minutes;
    }
  }
  return blocks;
}

// ── Done-detection: practice per VN day and category ───────────────────

// One row per practice record that counts as "studied <category>". Dates:
// the moment a run was submitted where the model keeps one, else creation.
const COURSE_CATEGORY = [
  [/^IELTS-W-T[12]$/, 'writing'], [/^IELTS-SPEAKING$/, 'speaking'], [/^MINDSET-/, 'reading'],
];
const SOURCES = [
  { model: 'ReadingPracticeAttempt', date: 'submittedAt', cats: ['reading'] },
  { model: 'TestAttempt', date: 'endTime', match: { status: { $in: ['completed', 'timeout'] } }, cats: ['reading'] },
  { model: 'ListeningAttempt', date: 'submittedAt', cats: ['listening'] },
  { model: 'ListeningPracticeAttempt', date: 'submittedAt', cats: ['listening'] },
  { model: 'DictationAttempt', date: 'submittedAt', cats: ['listening'] },
  { model: 'WritingAttempt', date: 'submittedAt', cats: ['writing'] },
  { model: 'Task2Attempt', date: 'createdAt', cats: ['writing'] },
  { model: 'Task2TemplateAttempt', date: 'createdAt', cats: ['writing'] },
  { model: 'SpeakingAttempt', date: 'createdAt', cats: ['speaking'] },
  { model: 'ShadowingAttempt', date: 'submittedAt', cats: ['speaking'] },
  { model: 'SpeakingPart2Progress', date: 'updatedAt', cats: ['speaking'] },
  { model: 'VocabDailySession', date: 'completedAt', match: { status: 'completed' }, cats: ['vocabulary'] },
  { model: 'VocabPracticeSession', date: 'createdAt', cats: ['vocabulary'] },
  { model: 'VocabularyLessonAttemptLog', date: 'createdAt', cats: ['vocabulary'] },
  { model: 'EssentialGrammarAttemptLog', date: 'createdAt', cats: ['grammar'] },
  { model: 'Task1Attempt', date: 'createdAt', cats: ['grammar'] },
  { model: 'WritingPracticeAttempt', date: 'createdAt', user: 'studentId', cats: ['grammar'] },
  { model: 'AdvSentenceAttempt', date: 'createdAt', cats: ['grammar'] },
  { model: 'MockTestAttempt', date: 'createdAt', cats: ['reading', 'listening', 'writing', 'speaking'] },
  { model: 'WT1Progress', date: 'updatedAt', course: true },
];

function loadModel(name) {
  try { return mongoose.model(name); } catch { /* not registered yet */ }
  try { return require(`../models/${name}`); } catch { return null; }
}

// { 'YYYY-MM-DD': { reading: n, … } } for VN days [from, to)
async function activityByDay(userId, fromDate, toDate) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const from = new Date(new Date(`${fromDate}T00:00:00Z`).getTime() - VN_OFFSET);
  const to = new Date(new Date(`${toDate}T00:00:00Z`).getTime() - VN_OFFSET);
  const out = {};
  const add = (day, cat, n) => {
    out[day] = out[day] || {};
    out[day][cat] = (out[day][cat] || 0) + n;
  };
  await Promise.all(SOURCES.map(async (src) => {
    const Model = loadModel(src.model);
    if (!Model) return;
    const dayExpr = { $dateToString: { format: '%Y-%m-%d', date: `$${src.date}`, timezone: '+07:00' } };
    const rows = await Model.aggregate([
      { $match: { [src.user || 'userId']: uid, [src.date]: { $gte: from, $lt: to }, ...(src.match || {}) } },
      { $group: { _id: src.course ? { d: dayExpr, c: '$courseCode' } : dayExpr, n: { $sum: 1 } } },
    ]).catch(() => []);
    for (const r of rows) {
      if (src.course) {
        const hit = COURSE_CATEGORY.find(([re]) => re.test(r._id.c || ''));
        if (hit) add(r._id.d, hit[1], r.n);
      } else {
        for (const cat of src.cats) add(r._id, cat, r.n);
      }
    }
  }));
  return out;
}

// ── Read / write ────────────────────────────────────────────────────────

function publicBlock(b) {
  return { id: b.id, day: b.day, category: b.category, minutes: b.minutes, track: b.track || null, note: b.note || '' };
}

function options() {
  return { categories: CATEGORIES.map((key) => ({ key, ...CATEGORY_META[key] })), tracks: TRACKS, days: DAYS, limits: LIMITS };
}

// Lays the timetable on the week starting `weekStart`
async function buildWeek(user, doc, weekStart, auto) {
  const today = vnDate();
  const dates = DAYS.map((d, i) => ({ day: d, date: addDays(weekStart, i) }));
  const changes = new Map(((doc?.weeks || []).find((w) => w.weekStart === weekStart)?.changes || []).map((c) => [c.blockId, c]));

  const byDay = Object.fromEntries(DAYS.map((d) => [d, []]));
  const skipped = []; // "bỏ tuần này" — listed so the page can put them back
  for (const b of doc?.blocks || []) {
    const ch = changes.get(b.id);
    if (ch?.removed) { skipped.push({ ...publicBlock(b), date: addDays(weekStart, DAYS.indexOf(b.day)) }); continue; }
    const day = ch?.moveTo || b.day;
    byDay[day].push({ ...publicBlock(b), movedFrom: ch?.moveTo && ch.moveTo !== b.day ? b.day : null, manualDone: ch?.done ?? null });
  }

  const weekEnd = addDays(weekStart, 7);
  const activity = (weekStart <= today) ? await activityByDay(user._id, weekStart, weekEnd) : {};

  // 📅 Học từ vựng mỗi ngày when the student's class requires it: a fixed
  // block every day (it locks the skill pages until done — vocabDailyService)
  let vocabDaily = null;
  try {
    const settings = await vocabDailyService.getSettings();
    const state = await vocabDailyService.dailyState(user, settings);
    if (state.required) {
      const VocabDailySession = loadModel('VocabDailySession');
      const rows = await VocabDailySession.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(String(user._id)), studyDate: { $gte: weekStart, $lt: weekEnd }, counted: true, status: 'completed' } },
        { $group: { _id: '$studyDate', n: { $sum: 1 } } },
      ]);
      vocabDaily = { need: state.need, className: state.className, done: Object.fromEntries(rows.map((r) => [r._id, r.n])) };
    }
  } catch { /* the fixed block is a nicety — never fail the page */ }

  const days = dates.map(({ day, date }) => {
    const left = { ...(activity[date] || {}) };
    const blocks = byDay[day].map((b) => {
      let autoDone = false;
      if (left[b.category] > 0) { autoDone = true; left[b.category] -= 1; }
      const done = b.manualDone != null ? b.manualDone : autoDone;
      const status = done ? 'done' : (date < today ? 'missed' : 'todo');
      const track = trackOf(b.category, b.track || doc?.tracks?.[b.category]);
      const rec = auto?.[b.category]?.action;
      return {
        ...b, date, status, autoDone,
        trackLabel: track?.label || null,
        // the default "luyện đề" track goes straight to the weakest type when
        // a recommendation knows it; a course / page track opens that page
        href: (track?.key === 'practice' && rec?.href) ? rec.href : (track?.href || null),
        reason: auto?.[b.category]?.reason || null,
      };
    });
    const fixed = [];
    if (vocabDaily) {
      const n = vocabDaily.done[date] || 0;
      fixed.push({
        id: `vocab-daily-${date}`, fixed: true, category: 'vocabulary', minutes: null,
        title: `Từ vựng bắt buộc của lớp (${n}/${vocabDaily.need} phiên)`,
        href: '/app/vocab-daily', date,
        status: n >= vocabDaily.need ? 'done' : (date < today ? 'missed' : 'todo'),
      });
    }
    const planned = blocks.reduce((t, b) => t + b.minutes, 0);
    return { day, date, isToday: date === today, isPast: date < today, plannedMinutes: planned, blocks, fixed, practiced: activity[date] || {} };
  });

  const all = days.flatMap((d) => d.blocks);
  const due = all.filter((b) => b.date <= today);
  return {
    weekStart, weekEnd: addDays(weekStart, 6), today,
    days,
    skipped,
    summary: {
      blocks: all.length,
      done: all.filter((b) => b.status === 'done').length,
      dueSoFar: due.length,
      doneSoFar: due.filter((b) => b.status === 'done').length,
      missed: all.filter((b) => b.status === 'missed').length,
      plannedMinutes: all.reduce((t, b) => t + b.minutes, 0),
      doneMinutes: all.filter((b) => b.status === 'done').reduce((t, b) => t + b.minutes, 0),
    },
  };
}

async function getRoadmap(user, { week } = {}) {
  const weekStart = weekStartOf(isDateStr(week) ? week : vnDate());
  const [doc, goal] = await Promise.all([
    StudyRoadmap.findOne({ userId: user._id }).lean(),
    goalService.getGoal(user._id),
  ]);
  const auto = await autoPriorities(user._id, goal.targetBand);
  const weekView = await buildWeek(user, doc, weekStart, auto);
  return {
    roadmap: {
      setupDone: !!doc?.setupDone,
      weights: Object.fromEntries(CATEGORIES.map((k) => [k, doc?.weights?.[k] ?? null])),
      tracks: Object.fromEntries(CATEGORIES.map((k) => [k, doc?.tracks?.[k] || null])),
      blocks: (doc?.blocks || []).map(publicBlock),
      updatedAt: doc?.updatedAt || null,
    },
    goal, auto, week: weekView, options: options(),
  };
}

// Today's blocks only — the home card and the once-a-day popup
async function getToday(user) {
  const doc = await StudyRoadmap.findOne({ userId: user._id }).lean();
  if (!doc?.setupDone) return { setupDone: false, today: vnDate(), blocks: [], fixed: [] };
  const today = vnDate();
  const week = await buildWeek(user, doc, weekStartOf(today), null);
  const d = week.days.find((x) => x.date === today);
  return { setupDone: true, today, blocks: d?.blocks || [], fixed: d?.fixed || [] };
}

// Throws { status: 400, message } on bad input
function badInput(message) {
  const e = new Error(message);
  e.status = 400;
  return e;
}

function cleanWeights(input) {
  const out = {};
  for (const k of CATEGORIES) {
    const v = input?.[k];
    if (v === null || v === undefined || v === '') out[k] = null;
    else if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) out[k] = Math.round(v);
    else throw badInput(`Mức ưu tiên ${CATEGORY_META[k].label} phải từ 0 đến 100`);
  }
  return out;
}

function cleanTracks(input) {
  const out = {};
  for (const k of CATEGORIES) {
    const v = input?.[k];
    if (v == null || v === '') out[k] = null;
    else if (TRACKS[k].some((t) => t.key === v)) out[k] = v;
    else throw badInput(`Lộ trình ${CATEGORY_META[k].label} không hợp lệ`);
  }
  return out;
}

function cleanBlocks(input) {
  if (!Array.isArray(input)) throw badInput('Lịch học không hợp lệ');
  if (input.length > LIMITS.maxBlocks) throw badInput(`Tối đa ${LIMITS.maxBlocks} buổi mỗi tuần`);
  const seen = new Set();
  const perDay = {};
  const out = input.map((b) => {
    if (!b || !DAYS.includes(b.day) || !CATEGORIES.includes(b.category)) throw badInput('Có buổi học sai ngày hoặc sai mục');
    const minutes = Number(b.minutes);
    if (!Number.isFinite(minutes) || minutes < LIMITS.minBlockMinutes || minutes > LIMITS.maxBlockMinutes) {
      throw badInput(`Mỗi buổi từ ${LIMITS.minBlockMinutes} đến ${LIMITS.maxBlockMinutes} phút`);
    }
    if (b.track != null && b.track !== '' && !TRACKS[b.category].some((t) => t.key === b.track)) throw badInput('Có buổi học chọn sai bài học');
    let id = typeof b.id === 'string' && /^[a-z0-9-]{4,24}$/i.test(b.id) ? b.id : newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    perDay[b.day] = (perDay[b.day] || 0) + Math.round(minutes);
    return {
      id, day: b.day, category: b.category, minutes: Math.round(minutes),
      track: b.track || null, note: String(b.note || '').trim().slice(0, LIMITS.maxNote),
    };
  });
  const over = Object.entries(perDay).find(([, m]) => m > LIMITS.maxDayMinutes);
  if (over) throw badInput(`Một ngày tối đa ${LIMITS.maxDayMinutes} phút`);
  return out;
}

async function suggest(user, { weights, tracks } = {}) {
  const goal = await goalService.getGoal(user._id);
  const auto = await autoPriorities(user._id, goal.targetBand);
  const own = weights ? cleanWeights(weights) : ((await StudyRoadmap.findOne({ userId: user._id }).select('weights').lean())?.weights || {});
  const blocks = buildBlocks({
    studyDays: goal.studyDays,
    sessionMinutes: goal.preferredSessionMinutes,
    weeklyMinutes: goal.weeklyStudyMinutes,
    weights: effectiveWeights(auto, own),
    tracks: tracks ? cleanTracks(tracks) : {},
    urgency: goal.isPastExamDate ? null : goal.examUrgency,
  });
  return { blocks, auto };
}

async function save(user, body = {}) {
  const set = { setupDone: true };
  if (body.weights !== undefined) set.weights = cleanWeights(body.weights);
  if (body.tracks !== undefined) set.tracks = cleanTracks(body.tracks);
  if (body.blocks !== undefined) set.blocks = cleanBlocks(body.blocks);
  await StudyRoadmap.updateOne({ userId: user._id }, { $set: set, $setOnInsert: { userId: user._id } }, { upsert: true });
  return getRoadmap(user, { week: body.week });
}

// One block, one week: { weekStart, blockId, moveTo?, removed?, done? }
async function changeWeek(user, { weekStart, blockId, moveTo, removed, done, reset } = {}) {
  if (!isDateStr(weekStart) || weekStartOf(weekStart) !== weekStart) throw badInput('Tuần không hợp lệ');
  const doc = await StudyRoadmap.findOne({ userId: user._id });
  if (!doc) throw badInput('Bạn chưa lập lộ trình');
  if (!doc.blocks.some((b) => b.id === blockId)) throw badInput('Không tìm thấy buổi học này');
  if (moveTo !== undefined && moveTo !== null && !DAYS.includes(moveTo)) throw badInput('Ngày không hợp lệ');

  let week = doc.weeks.find((w) => w.weekStart === weekStart);
  if (!week) {
    doc.weeks.push({ weekStart, changes: [] });
    week = doc.weeks[doc.weeks.length - 1];
  }
  let ch = week.changes.find((c) => c.blockId === blockId);
  if (!ch) {
    week.changes.push({ blockId });
    ch = week.changes[week.changes.length - 1];
  }
  if (reset) { ch.moveTo = null; ch.removed = false; ch.done = null; }
  if (moveTo !== undefined) {
    const original = doc.blocks.find((b) => b.id === blockId).day;
    ch.moveTo = moveTo && moveTo !== original ? moveTo : null;
  }
  if (removed !== undefined) ch.removed = !!removed;
  if (done !== undefined) ch.done = done === null ? null : !!done;
  week.changes = week.changes.filter((c) => c.moveTo || c.removed || c.done != null);
  doc.weeks = doc.weeks
    .filter((w) => w.changes.length)
    .sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1))
    .slice(0, LIMITS.keepWeeks);
  await doc.save();
  return getRoadmap(user, { week: weekStart });
}

async function reset(user) {
  await StudyRoadmap.deleteOne({ userId: user._id });
  return getRoadmap(user);
}

module.exports = {
  getRoadmap, getToday, suggest, save, changeWeek, reset,
  buildBlocks, effectiveWeights, activityByDay, weekStartOf, grammarPriority,
};
