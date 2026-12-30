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

// The home card / once-a-day popup read the priorities' deep links on every
// load: a short per-user cache keeps that off the weakness aggregations
// (Atlas transfer throttle). The roadmap page itself always recomputes and
// refreshes it.
const AUTO_TTL_MS = 10 * 60 * 1000;
const AUTO_MAX = 2000;
const autoCache = new Map(); // `${userId}|${targetBand}` -> { at, value }

async function autoPrioritiesCached(userId, targetBand, { fresh = false } = {}) {
  const key = `${userId}|${targetBand ?? ''}`;
  const hit = autoCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < AUTO_TTL_MS) return hit.value;
  const value = await autoPriorities(userId, targetBand);
  if (autoCache.size >= AUTO_MAX) autoCache.delete(autoCache.keys().next().value);
  autoCache.set(key, { at: Date.now(), value });
  return value;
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
  [/^(IELTS-W-T[12]|WRITING-\d)$/, 'writing'], [/^SPEAKING-/, 'speaking'], [/^MINDSET-/, 'reading'],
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
  // Luyện đề tuần ①–⑤ (brainstorm, Dịch câu, Mở bài…) saves only this
  // per-topic doc until the essay is handed in — its last edit day counts
  { model: 'Task2LessonWork', date: 'updatedAt', cats: ['writing'] },
  { model: 'SpeakingAttempt', date: 'createdAt', cats: ['speaking'] },
  { model: 'ShadowingAttempt', date: 'submittedAt', cats: ['speaking'] },
  { model: 'SpeakingPart2Progress', date: 'updatedAt', cats: ['speaking'] },
  { model: 'VocabDailySession', date: 'completedAt', match: { status: 'completed' }, cats: ['vocabulary'] },
  { model: 'VocabPracticeSession', date: 'createdAt', cats: ['vocabulary'] },
  { model: 'VocabularyLessonAttemptLog', date: 'createdAt', cats: ['vocabulary'] },
  { model: 'EssentialGrammarAttemptLog', date: 'createdAt', cats: ['grammar'] },
  { model: 'Task1Attempt', date: 'createdAt', cats: ['grammar'] },
  { model: 'WritingPracticeAttempt', date: 'createdAt', user: 'studentId', cats: ['grammar'] },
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

// Lays the timetable on the week starting `weekStart`. `light` skips the
// class vocab-daily block (class roster overviews, week-before comparisons).
async function buildWeek(user, doc, weekStart, auto, { light = false } = {}) {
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
    const settings = light ? null : await vocabDailyService.getSettings();
    const state = light ? { required: false } : await vocabDailyService.dailyState(user, settings);
    if (state.required) {
      const VocabDailySession = loadModel('VocabDailySession');
      const rows = await VocabDailySession.aggregate([
        { $match: { userId: new mongoose.Types.ObjectId(String(user._id)), studyDate: { $gte: weekStart, $lt: weekEnd }, counted: true, status: 'completed' } },
        { $group: { _id: '$studyDate', n: { $sum: 1 } } },
      ]);
      vocabDaily = { need: state.need, className: state.className, done: Object.fromEntries(rows.map((r) => [r._id, r.n])) };
    }
  } catch { /* the fixed block is a nicety — never fail the page */ }

  const since = doc?.createdAt ? vnDate(new Date(doc.createdAt).getTime()) : null;
  const days = dates.map(({ day, date }) => {
    const left = { ...(activity[date] || {}) };
    const blocks = byDay[day].map((b) => {
      let autoDone = false;
      if (left[b.category] > 0) { autoDone = true; left[b.category] -= 1; }
      const done = b.manualDone != null ? b.manualDone : autoDone;
      // a day before the roadmap was made had no plan: never "missed"
      const beforeStart = !!(since && date < since);
      const status = done ? 'done' : (date < today && !beforeStart ? 'missed' : 'todo');
      const track = trackOf(b.category, b.track || doc?.tracks?.[b.category]);
      const rec = auto?.[b.category]?.action;
      const useRec = !!(track?.key === 'practice' && rec?.href);
      return {
        ...b, date, status, autoDone, beforeStart,
        trackLabel: track?.label || null,
        // the default "luyện đề" track goes straight to the weakest type when
        // a recommendation knows it; a course / page track opens that page
        href: useRec ? rec.href : (track?.href || null),
        // what that link practises ("Luyện dạng Matching Headings"), shown
        // as today's concrete suggestion
        suggestion: useRec ? (rec.label || null) : null,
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

  const all = days.flatMap((d) => d.blocks).filter((b) => !b.beforeStart);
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
  const [auto, classTemplates] = await Promise.all([
    autoPrioritiesCached(user._id, goal.targetBand, { fresh: true }),
    classTemplatesFor(user._id),
  ]);
  const weekView = await buildWeek(user, doc, weekStart, auto);
  return {
    roadmap: publicRoadmap(doc),
    goal, auto, week: weekView, options: options(), classTemplates,
  };
}

function publicRoadmap(doc) {
  return {
    setupDone: isSetUp(doc),
    weights: Object.fromEntries(CATEGORIES.map((k) => [k, doc?.weights?.[k] ?? null])),
    tracks: Object.fromEntries(CATEGORIES.map((k) => [k, doc?.tracks?.[k] || null])),
    blocks: (doc?.blocks || []).map(publicBlock),
    fromTemplate: doc?.fromTemplate?.classId
      ? { classId: String(doc.fromTemplate.classId), appliedAt: doc.fromTemplate.appliedAt || null }
      : null,
    updatedAt: doc?.updatedAt || null,
  };
}

// ── Lộ trình mẫu của lớp (ClassGroup.roadmapTemplate) ─────────────────

// The templates of the active classes this student is in (not dropped)
async function classTemplatesFor(userId) {
  const ClassEnrollment = loadModel('ClassEnrollment');
  const ClassGroup = loadModel('ClassGroup');
  if (!ClassEnrollment || !ClassGroup) return [];
  const enrolls = await ClassEnrollment.find({ studentId: userId, removedAt: null, status: { $ne: 'dropped' } })
    .select('classId').lean();
  if (!enrolls.length) return [];
  const classes = await ClassGroup.find({
    _id: { $in: enrolls.map((e) => e.classId) }, status: 'active', 'roadmapTemplate.blocks.0': { $exists: true },
  }).select('name roadmapTemplate teacherId').populate('teacherId', 'firstName lastName username').lean();
  return classes.map((c) => {
    const t = c.teacherId;
    const teacher = t ? ([t.firstName, t.lastName].filter(Boolean).join(' ').trim() || t.username || '') : '';
    return {
      classId: String(c._id), className: c.name, teacher,
      message: c.roadmapTemplate.message || '',
      updatedAt: c.roadmapTemplate.updatedAt || null,
      blocks: c.roadmapTemplate.blocks.map(publicBlock),
      totalMinutes: c.roadmapTemplate.blocks.reduce((s, b) => s + b.minutes, 0),
    };
  });
}

function getClassTemplate(cls) {
  const t = cls.roadmapTemplate || {};
  return {
    template: {
      blocks: (t.blocks || []).map(publicBlock),
      message: t.message || '',
      updatedAt: t.updatedAt || null,
    },
    options: options(),
  };
}

// Teacher saves (or clears, with blocks: []) the class template
async function saveClassTemplate(cls, staff, { blocks, message } = {}) {
  const clean = cleanBlocks(blocks ?? []);
  const msg = String(message ?? '').trim();
  if (msg.length > 300) throw badInput('Lời nhắn tối đa 300 ký tự');
  cls.roadmapTemplate = { blocks: clean, message: msg, updatedAt: new Date(), updatedBy: staff._id };
  await cls.save();
  return getClassTemplate(cls);
}

// Each student of the class: roadmap set up? from the template? this week
const ROSTER_CONCURRENCY = 5;
async function classProgress(cls) {
  const ClassEnrollment = loadModel('ClassEnrollment');
  const enrolls = await ClassEnrollment.find({ classId: cls._id, removedAt: null })
    .populate('studentId', 'firstName lastName username avatar role')
    .select('studentId status').lean();
  const students = enrolls.map((e) => e.studentId).filter((u) => u && u.role === 'student');
  const docs = await StudyRoadmap.find({ userId: { $in: students.map((u) => u._id) } }).lean();
  const byUser = new Map(docs.map((d) => [String(d.userId), d]));
  const weekStart = weekStartOf();
  const rows = new Array(students.length);
  let next = 0;
  async function worker() {
    while (next < students.length) {
      const i = next++;
      const u = students[i];
      const doc = byUser.get(String(u._id));
      const row = {
        studentId: String(u._id), username: u.username,
        name: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username,
        setupDone: isSetUp(doc),
        fromTemplate: !!(doc?.fromTemplate?.classId && String(doc.fromTemplate.classId) === String(cls._id)),
        weeklyMinutes: (doc?.blocks || []).reduce((s, b) => s + b.minutes, 0),
        updatedAt: doc?.updatedAt || null,
        summary: null,
      };
      if (isSetUp(doc)) {
        const since = doc.createdAt ? vnDate(new Date(doc.createdAt).getTime()) : null;
        row.summary = weekFrom(await buildWeek(u, doc, weekStart, null, { light: true }), since).summary;
      }
      rows[i] = row;
    }
  }
  await Promise.all(Array.from({ length: Math.min(ROSTER_CONCURRENCY, students.length) }, worker));
  return { weekStart, weekEnd: addDays(weekStart, 6), students: rows };
}

// ── 📊 Tổng kết tuần ────────────────────────────────────────────────────

const DAY_NAME = { mon: 'Thứ 2', tue: 'Thứ 3', wed: 'Thứ 4', thu: 'Thứ 5', fri: 'Thứ 6', sat: 'Thứ 7', sun: 'Chủ nhật' };

// The week a review is about by default: this week on Sunday (it is
// ending), otherwise the week that just ended
function defaultReviewWeek(today = vnDate()) {
  const ws = weekStartOf(today);
  return new Date(`${today}T00:00:00Z`).getUTCDay() === 0 ? ws : addDays(ws, -7);
}

async function onlineMinutes(userId, fromDate, toDate) {
  const OnlineSession = loadModel('OnlineSession');
  if (!OnlineSession) return 0;
  const [r] = await OnlineSession.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), day: { $gte: fromDate, $lte: toDate } } },
    { $group: { _id: null, s: { $sum: '$activeSeconds' } } },
  ]).catch(() => []);
  return Math.round((r?.s || 0) / 60);
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// A built week with only the blocks dated from `since` on (the day the
// roadmap was made: the days before it had no plan to keep), and its
// summary recounted in buildWeek's shape
function weekFrom(week, since) {
  const days = week.days.map((d) => ({
    ...d,
    blocks: d.blocks.map((b) => ({ ...b, date: b.date || d.date })).filter((b) => !since || b.date >= since),
  }));
  const all = days.flatMap((d) => d.blocks);
  const done = all.filter((b) => b.status === 'done');
  const due = all.filter((b) => b.date <= week.today);
  return {
    ...week, days,
    summary: {
      blocks: all.length, done: done.length,
      dueSoFar: due.length, doneSoFar: due.filter((b) => b.status === 'done').length,
      missed: all.filter((b) => b.status === 'missed').length,
      plannedMinutes: all.reduce((t, b) => t + b.minutes, 0),
      doneMinutes: done.reduce((t, b) => t + b.minutes, 0),
    },
  };
}

// Pure: the review's figures + plain-language lines from two built weeks
function summarizeWeek(rawWeek, rawPrev, { online = 0, prevOnline = 0, since = null } = {}) {
  const week = weekFrom(rawWeek, since);
  const prevWeek = rawPrev ? (rawPrev.days ? weekFrom(rawPrev, since) : rawPrev) : null;
  const blocks = week.days.flatMap((d) => d.blocks);
  const byCategory = CATEGORIES.map((key) => {
    const mine = blocks.filter((b) => b.category === key);
    const done = mine.filter((b) => b.status === 'done');
    return {
      key, ...CATEGORY_META[key],
      plannedBlocks: mine.length, doneBlocks: done.length,
      plannedMinutes: mine.reduce((s, b) => s + b.minutes, 0),
      doneMinutes: done.reduce((s, b) => s + b.minutes, 0),
      practiced: week.days.reduce((s, d) => s + (d.practiced?.[key] || 0), 0),
      daysPracticed: week.days.filter((d) => (d.practiced?.[key] || 0) > 0).length,
    };
  });
  // a week still running is judged on the blocks due so far
  const finished = week.today > week.weekEnd;
  const s0 = week.summary;
  const s = finished ? s0 : { ...s0, blocks: s0.dueSoFar, done: s0.doneSoFar };
  const soFar = finished ? '' : ' tính tới hôm nay';
  const rate = pct(s.done, s.blocks);
  const prevRate = prevWeek?.summary.blocks ? pct(prevWeek.summary.done, prevWeek.summary.blocks) : null;
  const fixed = week.days.flatMap((d) => d.fixed || []).filter((f) => f.status !== 'todo');
  const vocabDaily = fixed.length ? { done: fixed.filter((f) => f.status === 'done').length, due: fixed.length } : null;
  const activeDays = week.days.filter((d) => Object.values(d.practiced || {}).some((n) => n > 0)).length;

  const lines = [];
  let mood = 'none';
  if (s.blocks) {
    if (rate >= 90) { mood = 'great'; lines.push(`🏆 Xuất sắc! Bạn hoàn thành ${s.done}/${s.blocks} buổi (${rate}%)${soFar}.`); }
    else if (rate >= 70) { mood = 'good'; lines.push(`👏 Tốt lắm — ${s.done}/${s.blocks} buổi (${rate}%)${soFar}. Chỉ còn chút nữa là trọn tuần.`); }
    else if (rate >= 40) { mood = 'ok'; lines.push(`💪 Bạn làm được ${s.done}/${s.blocks} buổi (${rate}%)${soFar}. Tuần tới cố gắng đều hơn nhé.`); }
    else { mood = 'low'; lines.push(`🌱 Mới xong ${s.done}/${s.blocks} buổi (${rate}%)${soFar}. Lịch có thể đang quá dày — thử bớt số phút mỗi buổi cho vừa sức.`); }
  } else if (activeDays) {
    lines.push(`Bạn luyện tập ${activeDays} ngày trong tuần, nhưng lịch tuần này chưa có buổi nào.`);
  }
  if (prevRate != null && s.blocks) {
    const diff = rate - prevRate;
    if (diff >= 10) lines.push(`📈 Tăng ${diff} điểm % so với tuần trước (${prevRate}%).`);
    else if (diff <= -10) lines.push(`📉 Giảm ${-diff} điểm % so với tuần trước (${prevRate}%).`);
  }
  const planned = byCategory.filter((c) => c.plannedBlocks > 0);
  const best = planned.filter((c) => c.doneBlocks === c.plannedBlocks).map((c) => c.label);
  if (best.length && best.length < planned.length) lines.push(`✅ Hoàn thành trọn: ${best.join(', ')}.`);
  const behind = planned
    .filter((c) => c.doneBlocks < c.plannedBlocks)
    .sort((a, b) => (b.plannedBlocks - b.doneBlocks) - (a.plannedBlocks - a.doneBlocks));
  if (behind.length && s.blocks && rate < 90) {
    const c = behind[0];
    lines.push(`⚠️ ${c.label} lỡ nhiều nhất: ${c.doneBlocks}/${c.plannedBlocks} buổi — ưu tiên mục này đầu tuần tới.`);
  }
  const extra = byCategory.filter((c) => !c.plannedBlocks && c.practiced > 0).map((c) => c.label);
  if (extra.length) lines.push(`➕ Bạn còn tự luyện thêm ${extra.join(', ')} ngoài lịch — tuyệt!`);
  const missedByDay = week.days
    .map((d) => ({ day: d.day, n: d.blocks.filter((b) => b.status === 'missed').length, total: d.blocks.length }))
    .filter((d) => d.total >= 2 && d.n === d.total);
  if (missedByDay.length === 1) lines.push(`📅 ${DAY_NAME[missedByDay[0].day]} bị lỡ trọn cả ngày — nếu hôm đó bận, hãy dời buổi học sang ngày khác trong lịch.`);
  if (vocabDaily && vocabDaily.done < vocabDaily.due) lines.push(`📚 Từ vựng bắt buộc của lớp: xong ${vocabDaily.done}/${vocabDaily.due} ngày.`);

  return {
    weekStart: week.weekStart, weekEnd: week.weekEnd,
    finished,
    mood, rate, prevRate,
    summary: s0,
    byCategory,
    activeDays,
    onlineMinutes: online, prevOnlineMinutes: prevOnline,
    vocabDaily,
    lines,
  };
}

async function weekReview(user, { week } = {}) {
  const weekStart = isDateStr(week) ? weekStartOf(week) : defaultReviewWeek();
  if (weekStart > vnDate()) throw badInput('Tuần này chưa bắt đầu');
  const doc = await StudyRoadmap.findOne({ userId: user._id }).lean();
  if (!isSetUp(doc)) return { review: null };
  const prevStart = addDays(weekStart, -7);
  const [w, prev, online, prevOnline] = await Promise.all([
    buildWeek(user, doc, weekStart, null),
    buildWeek(user, doc, prevStart, null, { light: true }),
    onlineMinutes(user._id, weekStart, addDays(weekStart, 6)),
    onlineMinutes(user._id, prevStart, addDays(prevStart, 6)),
  ]);
  const since = doc.createdAt ? vnDate(new Date(doc.createdAt).getTime()) : null;
  return { review: summarizeWeek(w, prev, { online, prevOnline, since }) };
}

// Teacher view (admin Chi tiết học sinh › Lộ trình): the student's roadmap
// for one week + that week's review, read-only
async function staffView(userId, { week } = {}) {
  const User = loadModel('User');
  const user = await User.findById(userId).select('_id role className targetBand').lean();
  if (!user) return null;
  const data = await getRoadmap(user, { week });
  const reviewWeek = data.week.weekStart <= vnDate() ? data.week.weekStart : null;
  const review = reviewWeek && data.roadmap.setupDone ? (await weekReview(user, { week: reviewWeek })).review : null;
  return { ...data, review };
}

// A roadmap counts as set up once it was saved with at least one block
const isSetUp = (doc) => !!(doc?.setupDone && doc.blocks?.length);

// Today's blocks only — the home card and the daily reminder popup. Also:
// this week's missed blocks from earlier days (học bù, newest first) and
// the week's progress so far. Each block carries its deep link + today's
// concrete suggestion (the weakest question type / criterion).
const MAKE_UP_MAX = 3;
async function getToday(user) {
  const today = vnDate();
  const doc = await StudyRoadmap.findOne({ userId: user._id }).lean();
  if (!isSetUp(doc)) return { setupDone: false, today, blocks: [], fixed: [], makeUp: [], week: null };
  const goal = await goalService.getGoal(user._id).catch(() => null);
  const auto = await autoPrioritiesCached(user._id, goal?.targetBand ?? null).catch(() => null);
  const week = await buildWeek(user, doc, weekStartOf(today), auto);
  const d = week.days.find((x) => x.date === today);
  const makeUp = week.days
    .filter((x) => x.date < today)
    .flatMap((x) => x.blocks.filter((b) => b.status === 'missed'))
    .reverse()
    .slice(0, MAKE_UP_MAX);
  return {
    setupDone: true, today,
    blocks: d?.blocks || [], fixed: d?.fixed || [], makeUp,
    week: { done: week.summary.done, blocks: week.summary.blocks, missed: week.summary.missed },
    examPast: !!goal?.isPastExamDate,
  };
}

// Cheap check for the practice-page lock (components/VocabGate.jsx): a
// student must build their roadmap before practising. Staff never.
async function status(user) {
  const required = user.role === 'student';
  const doc = await StudyRoadmap.findOne({ userId: user._id }).select('setupDone blocks.id').lean();
  return { required, setupDone: isSetUp(doc) };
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
  const auto = await autoPrioritiesCached(user._id, goal.targetBand, { fresh: true });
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
  const set = {};
  if (body.weights !== undefined) set.weights = cleanWeights(body.weights);
  if (body.tracks !== undefined) set.tracks = cleanTracks(body.tracks);
  if (body.blocks !== undefined) {
    set.blocks = cleanBlocks(body.blocks);
    // the roadmap is required (practice pages stay locked without one) and
    // drives the daily reminder: an empty week is not a roadmap
    if (!set.blocks.length) throw badInput('Lộ trình cần ít nhất 1 buổi học mỗi tuần');
    set.setupDone = true;
  }
  // saved from the class's lộ trình mẫu: remembered so the page stops
  // offering it until the teacher changes it (only a class the student is in)
  if (body.fromClassId) {
    const mine = await classTemplatesFor(user._id);
    if (mine.some((t) => t.classId === String(body.fromClassId))) {
      set.fromTemplate = { classId: body.fromClassId, appliedAt: new Date() };
    }
  }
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
  getRoadmap, getToday, status, suggest, save, changeWeek, reset,
  weekReview, staffView, getClassTemplate, saveClassTemplate, classProgress, classTemplatesFor,
  buildBlocks, effectiveWeights, activityByDay, weekStartOf, grammarPriority, summarizeWeek, defaultReviewWeek,
};
