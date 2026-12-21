'use strict';

// 🎤 Speaking part of the Mindset midterm / final tests.
//
// A SEPARATE short test next to the 80-minute sitting (courseExamService):
// 3–5 minutes (user rule 2026-12-21: never more than 5), Part 1 → Part 2
// cue card → Part 3, NO access code. It runs on the Speaking page's
// multi-question engine — the same one as the mock test ("Thi thử")
// Speaking step (/app/speaking?mindsetExam=<lessonCode>: examiner voice, one
// recording per question, Whisper transcripts), with the TIMING caps below
// so every answer stops on its own. It is AI-graded like any full test
// (POST /api/speaking/analyze with answers[] → session review), but the
// grade is HELD for the teacher (SpeakingAttempt.awaitingTeacher,
// utils/speakingHeld.js): admin confirms it (ReviewGradeModal, or
// "Duyệt tất cả theo AI" = confirmAllAi) and only then does the student see
// band + feedback (inbox message). The attempt is a SpeakingAttempt tagged
// `courseExam: <lessonCode>`, so it is in the student's Speaking history too.
//
//   configOf      the test's questions: a teacher's copy (CourseExamSpeaking)
//                 or the default set (data/mindsetExamSpeaking.js)
//   queue         the questions in the engine's shape, for the student
//   studentInfo   the card on /app/mindset-exam: parts, minutes, past tries
//   isExamCode    is this a test that has a Speaking part (analyze checks it)
//   adminView / save / reset / listAttempts — /admin/mindset-exams
const mongoose = require('mongoose');
const DEFAULTS = require('../data/mindsetExamSpeaking');
const CourseExamSpeaking = require('../models/CourseExamSpeaking');
const SpeakingAttempt = require('../models/SpeakingAttempt');
const WT1Lesson = require('../models/WT1Lesson');
const User = require('../models/User');
const ClassEnrollment = require('../models/ClassEnrollment');
const { userIdsMatching } = require('../utils/userSearch');
const speakingHeld = require('../utils/speakingHeld');
const { NotFoundError, ValidationError, AuthorizationError } = require('../errors/AppError');

const MAX_TOPICS = 4;
const MAX_QUESTIONS = 8;

// Seconds a student may talk per answer (the engine stops the recording and
// moves on), Part 2's preparation time (2 minutes — user 2026-12-21; can be
// skipped), and roughly how long the examiner voice takes to read a
// question. The SPEAKING time's worst case (everyone talks to every cap,
// examiner included, prep NOT counted) must stay ≤ MAX_SECONDS — save()
// refuses a longer set. Students see "3–5 phút nói + tối đa 2 phút chuẩn bị".
const TIMING = { part1: 25, part2Prep: 120, part2Speak: 60, part3: 40, examiner: 4 };
const MAX_SECONDS = 5 * 60;
const MAX_LEN = 300;
const ATTEMPTS_SHOWN = 10;

const isId = (v) => mongoose.isValidObjectId(String(v || ''));
const nameOf = (u) => (u ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || u.email || '–' : '–');
const text = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, MAX_LEN);
const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map(text).filter(Boolean);

// ── the test's questions ────────────────────────────────────────────────
async function lessonOf(code) {
  const lesson = await WT1Lesson.findOne({ code, published: true, exam: { $exists: true, $ne: null } }).select('code title exam').lean();
  if (!lesson) throw new NotFoundError('Không tìm thấy bài thi');
  return lesson;
}

async function configOf(code) {
  const def = DEFAULTS[code] || null;
  const own = await CourseExamSpeaking.findOne({ lessonCode: code }).lean();
  if (!def && !own) return null;
  const pick = (k) => (own && own[k] != null ? own[k] : def ? def[k] : null);
  return {
    enabled: own ? own.enabled !== false : true,
    custom: !!own && ['part1', 'part2', 'part3'].some((k) => own[k] != null),
    part1: pick('part1') || [], part2: pick('part2') || null, part3: pick('part3') || { topic: '', questions: [] },
    updatedAt: own ? own.updatedAt : null,
    hasDefault: !!def,
  };
}

const cueCardOf = (p2) => {
  const bullets = lines(p2.bullets);
  return 'You should say:\n' + bullets.map((b) => '- ' + b).join('\n') + (p2.explain ? '\nand explain ' + text(p2.explain) + '.' : '');
};

// The run, in the Speaking engine's queue shape ({ part, topic, question,
// cueCard }). No question _id: these aren't in the Speaking bank.
function queueOf(cfg) {
  const q = [];
  for (const t of cfg.part1 || []) for (const s of t.questions || []) q.push({ part: 1, topic: t.topic, question: s, cueCard: '' });
  if (cfg.part2 && cfg.part2.question) q.push({ part: 2, topic: cfg.part2.topic || '', question: cfg.part2.question, cueCard: cueCardOf(cfg.part2) });
  for (const s of (cfg.part3 && cfg.part3.questions) || []) q.push({ part: 3, topic: cfg.part3.topic || '', question: s, cueCard: '' });
  return q;
}

// Worst-case SPEAKING time (every answer runs to its cap, examiner voice
// included; Part 2's preparation time is not counted — see TIMING).
function maxSecondsOf(cfg) {
  const p1 = (cfg.part1 || []).reduce((n, t) => n + (t.questions || []).length, 0);
  const p3 = ((cfg.part3 && cfg.part3.questions) || []).length;
  const T = TIMING;
  return p1 * (T.part1 + T.examiner) + (cfg.part2 && cfg.part2.question ? T.part2Speak + T.examiner : 0) + p3 * (T.part3 + T.examiner);
}

// The "N–M phút" (speaking) the students see: M = the worst case, N = about
// 60% of it (most answers end before the cap) — 3–5′ for the default sets.
function minutesOf(cfg) {
  const sec = maxSecondsOf(cfg);
  return { min: Math.max(1, Math.round((sec * 0.6) / 60)), max: Math.max(2, Math.ceil(sec / 60)) };
}

function summaryOf(cfg) {
  const p1 = (cfg.part1 || []).reduce((n, t) => n + (t.questions || []).length, 0);
  return {
    enabled: cfg.enabled, minutes: minutesOf(cfg), maxSeconds: maxSecondsOf(cfg),
    prepSeconds: cfg.part2 && cfg.part2.question ? TIMING.part2Prep : 0, timing: { ...TIMING },
    parts: [
      { part: 1, title: 'Part 1', count: p1, topics: (cfg.part1 || []).map((t) => t.topic) },
      { part: 2, title: 'Part 2', count: cfg.part2 ? 1 : 0, topics: cfg.part2 ? [cfg.part2.topic] : [] },
      { part: 3, title: 'Part 3', count: ((cfg.part3 && cfg.part3.questions) || []).length, topics: cfg.part3 && cfg.part3.topic ? [cfg.part3.topic] : [] },
    ],
  };
}

async function isExamCode(code) {
  if (typeof code !== 'string' || !/^M\d+-[A-Z]+-L\d+$/.test(code)) return false;
  const cfg = await configOf(code);
  return !!(cfg && cfg.enabled);
}

// ── student ─────────────────────────────────────────────────────────────
// `student`: the student's own card — an AI band held for the teacher is
// left out (held: true → "chờ giáo viên duyệt").
function attemptView(a, { student = false } = {}) {
  const ai = a.aiFeedback || {};
  const tr = a.teacherReview || {};
  const held = speakingHeld.isHeld(a);
  const visible = a.status === 'analyzed' && !ai.noGenuineAnswer && !(student && held);
  const crit = (o) => {
    const out = {};
    for (const k of ['fluency', 'vocabulary', 'grammar', 'pronunciation']) if (o && o[k] != null && Number(o[k]) > 0) out[k] = Number(o[k]);
    return Object.keys(out).length ? out : null;
  };
  return {
    id: String(a._id), createdAt: a.createdAt, status: a.status, duration: a.duration || 0,
    band: visible ? (ai.overallBand ?? null) : null,
    // the AI's 4 criteria — for the student only once released
    scores: visible ? crit(ai) : null,
    teacherBand: tr.reviewedAt ? (tr.band ?? null) : null,
    // the teacher's own grade + comment (student card: "feedback rõ ràng")
    review: tr.reviewedAt ? { band: tr.band ?? null, scores: crit(tr.scores), note: tr.note || '', reviewerName: tr.reviewerName || '', reviewedAt: tr.reviewedAt } : null,
    queued: !!a.gradingQueued,
    held,
  };
}

async function queue(code) {
  const lesson = await lessonOf(code);
  const cfg = await configOf(code);
  if (!cfg) throw new NotFoundError('Bài thi này chưa có phần Speaking');
  if (!cfg.enabled) throw new AuthorizationError('Phần thi Speaking của bài này đang tắt. Hỏi giáo viên nhé.');
  return { lesson: { code: lesson.code, title: lesson.title }, ...summaryOf(cfg), questions: queueOf(cfg) };
}

// For courseExamService.info — never throws (the written test still opens).
async function studentInfo(userId, code) {
  try {
    const cfg = await configOf(code);
    if (!cfg || !cfg.enabled) return null;
    const rows = await SpeakingAttempt.find({ userId, courseExam: code })
      .sort({ createdAt: -1 }).limit(ATTEMPTS_SHOWN)
      .select('createdAt status duration awaitingTeacher aiFeedback.overallBand aiFeedback.fluency aiFeedback.vocabulary aiFeedback.grammar aiFeedback.pronunciation aiFeedback.noGenuineAnswer teacherReview.band teacherReview.scores teacherReview.note teacherReview.reviewerName teacherReview.reviewedAt gradingQueued').lean();
    return { ...summaryOf(cfg), attempts: rows.map((a) => attemptView(a, { student: true })) };
  } catch (err) {
    console.warn('[CourseExamSpeaking] info:', err.message);
    return null;
  }
}

// Hồ sơ → Lịch sử: the student's own tries across EVERY Mindset exam
// (newest first; band held for the teacher stays hidden).
async function myHistory(userId, { limit = 60 } = {}) {
  const rows = await SpeakingAttempt.find({ userId, courseExam: { $type: 'string' } })
    .sort({ createdAt: -1 }).limit(Math.min(Math.max(Number(limit) || 60, 1), 200))
    .select('courseExam createdAt status duration awaitingTeacher aiFeedback.overallBand aiFeedback.fluency aiFeedback.vocabulary aiFeedback.grammar aiFeedback.pronunciation aiFeedback.noGenuineAnswer teacherReview.band teacherReview.scores teacherReview.note teacherReview.reviewerName teacherReview.reviewedAt gradingQueued').lean();
  const lessons = await WT1Lesson.find({ code: { $in: [...new Set(rows.map((r) => r.courseExam))] } }).select('code title').lean();
  const titleBy = new Map(lessons.map((l) => [l.code, l.title]));
  return rows.map((a) => ({
    ...attemptView(a, { student: true }),
    lesson: { code: a.courseExam, title: titleBy.get(a.courseExam) || a.courseExam },
  }));
}

// ── admin ───────────────────────────────────────────────────────────────
async function adminView(code) {
  await lessonOf(code);
  const cfg = await configOf(code);
  if (!cfg) return { speaking: null };
  return { speaking: { ...cfg, ...summaryOf(cfg), questions: queueOf(cfg) } };
}

function cleanPart1(v) {
  if (!Array.isArray(v)) throw new ValidationError('Part 1 không hợp lệ');
  const out = v.slice(0, MAX_TOPICS).map((t) => ({ topic: text(t && t.topic), questions: lines(t && t.questions).slice(0, MAX_QUESTIONS) }))
    .filter((t) => t.questions.length);
  if (!out.length) throw new ValidationError('Part 1 cần ít nhất 1 câu hỏi');
  if (out.some((t) => !t.topic)) throw new ValidationError('Mỗi chủ đề Part 1 cần có tên');
  return out;
}
function cleanPart2(v) {
  const p = v || {};
  const out = { topic: text(p.topic), question: text(p.question), bullets: lines(p.bullets).slice(0, 6), explain: text(p.explain).replace(/^and explain\s+/i, '').replace(/\.$/, '') };
  if (!out.question) throw new ValidationError('Part 2 cần đề cue card (Describe …)');
  if (!out.bullets.length) throw new ValidationError('Part 2 cần ít nhất 1 gợi ý (You should say …)');
  return out;
}
function cleanPart3(v) {
  const p = v || {};
  const out = { topic: text(p.topic), questions: lines(p.questions).slice(0, MAX_QUESTIONS) };
  if (!out.questions.length) throw new ValidationError('Part 3 cần ít nhất 1 câu hỏi');
  return out;
}

// body: { enabled?, part1?, part2?, part3? } — a part left out keeps what it has.
async function save(code, body = {}, user = null) {
  await lessonOf(code);
  const set = { updatedBy: user ? user._id : null };
  if (typeof body.enabled === 'boolean') set.enabled = body.enabled;
  if (body.part1 !== undefined) set.part1 = cleanPart1(body.part1);
  if (body.part2 !== undefined) set.part2 = cleanPart2(body.part2);
  if (body.part3 !== undefined) set.part3 = cleanPart3(body.part3);
  // never longer than MAX_SECONDS (user rule 2026-12-21: 3–5 minutes)
  if (['part1', 'part2', 'part3'].some((k) => set[k] !== undefined)) {
    const cur = (await configOf(code)) || {};
    const next = { part1: set.part1 || cur.part1, part2: set.part2 || cur.part2, part3: set.part3 || cur.part3 };
    const sec = maxSecondsOf(next);
    if (sec > MAX_SECONDS) {
      throw new ValidationError(`Đề quá dài: nếu học sinh nói hết giờ mỗi câu sẽ mất ${Math.ceil(sec / 60)} phút nói (tối đa ${MAX_SECONDS / 60} phút, chưa tính ${TIMING.part2Prep / 60} phút chuẩn bị Part 2). `
        + `Mỗi câu Part 1 tối đa ${TIMING.part1}″, Part 2 nói tối đa ${TIMING.part2Speak}″, mỗi câu Part 3 tối đa ${TIMING.part3}″ — bớt câu Part 1 / Part 3 nhé.`);
    }
  }
  if (!DEFAULTS[code]) {
    // a test with no default set needs all three parts the first time
    const own = await CourseExamSpeaking.findOne({ lessonCode: code }).lean();
    for (const k of ['part1', 'part2', 'part3']) {
      if (set[k] === undefined && !(own && own[k])) throw new ValidationError('Bài thi này chưa có đề mặc định: cần nhập đủ Part 1, 2, 3');
    }
  }
  await CourseExamSpeaking.updateOne({ lessonCode: code }, { $set: set }, { upsert: true });
  return adminView(code);
}

// Back to the default questions (the on / off switch is kept).
async function reset(code) {
  await lessonOf(code);
  if (!DEFAULTS[code]) throw new ValidationError('Bài thi này không có đề mặc định');
  await CourseExamSpeaking.updateOne({ lessonCode: code }, { $set: { part1: null, part2: null, part3: null } });
  return adminView(code);
}

// q: { lesson, userId, classId, search, status, page, limit } — one test
// (admin /mindset-exams), or every test of one student (userId: admin
// "Hồ sơ học sinh" › 🎤 Thi Speaking Mindset); at least one of the two.
async function listAttempts(q = {}) {
  const code = String(q.lesson || '');
  const userId = q.userId && isId(q.userId) ? String(q.userId) : '';
  if (!code && !userId) throw new ValidationError('Thiếu mã bài thi');
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const filter = code ? { courseExam: code } : { courseExam: { $type: 'string' } };
  if (userId) filter.userId = new mongoose.Types.ObjectId(userId);
  if (q.status === 'held') Object.assign(filter, speakingHeld.HELD);
  let classIds = null;
  if (q.classId) {
    if (!isId(q.classId)) throw new ValidationError('Lớp không hợp lệ');
    const rows = await ClassEnrollment.find({ classId: q.classId, removedAt: null, status: { $nin: ['dropped'] } }).select('studentId').lean();
    classIds = rows.map((r) => r.studentId);
    filter.userId = { $in: classIds };
  }
  if (q.search && String(q.search).trim()) {
    const ids = await userIdsMatching(String(q.search).trim(), { limit: 500 });
    if (ids) filter.userId = classIds ? { $in: ids.filter((id) => classIds.some((c) => String(c) === String(id))) } : { $in: ids };
  }
  const [rows, total] = await Promise.all([
    SpeakingAttempt.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .select('userId courseExam createdAt status duration gradingQueued awaitingTeacher audioClips.url aiFeedback.overallBand aiFeedback.fluency aiFeedback.vocabulary aiFeedback.grammar aiFeedback.pronunciation aiFeedback.noGenuineAnswer teacherReview.band teacherReview.reviewedAt teacherReview.reviewerName')
      .lean(),
    SpeakingAttempt.countDocuments(filter),
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r.userId) } }).select('firstName lastName username email').lean();
  const lessons = await WT1Lesson.find({ code: { $in: [...new Set(rows.map((r) => r.courseExam))] } }).select('code title moduleCode').lean();
  const lessonBy = new Map(lessons.map((l) => [l.code, l]));
  const userBy = new Map(users.map((u) => [String(u._id), u]));
  const attempts = rows.map((a) => {
    const ai = a.aiFeedback || {};
    const graded = a.status === 'analyzed' && !ai.noGenuineAnswer;
    return {
      ...attemptView(a),
      userId: String(a.userId), studentName: nameOf(userBy.get(String(a.userId))),
      lesson: { code: a.courseExam, title: (lessonBy.get(a.courseExam) || {}).title || a.courseExam },
      username: (userBy.get(String(a.userId)) || {}).username || '',
      clips: (a.audioClips || []).length,
      scores: graded ? { fluency: ai.fluency, vocabulary: ai.vocabulary, grammar: ai.grammar, pronunciation: ai.pronunciation } : null,
      reviewerName: (a.teacherReview && a.teacherReview.reviewedAt && a.teacherReview.reviewerName) || '',
    };
  });

  // a class picked: its students with no Speaking attempt yet
  let notTaken;
  if (classIds) {
    const done = new Set((await SpeakingAttempt.distinct('userId', { courseExam: code, userId: { $in: classIds } })).map(String));
    const mu = await User.find({ _id: { $in: classIds.filter((id) => !done.has(String(id))) } }).select('firstName lastName username').lean();
    notTaken = mu.map((u) => ({ userId: String(u._id), studentName: nameOf(u), username: u.username || '' }))
      .sort((a, b) => a.studentName.localeCompare(b.studentName, 'vi'));
  }
  return { attempts, total, page, limit, notTaken };
}

// "✅ Duyệt tất cả theo AI": every try of this test still held for the
// teacher that HAS an AI grade is confirmed with that grade (band rounded to
// .5 + the 4 criteria) — exactly one "Xác nhận & gửi" click each in the
// review modal, so each student gets band + AI feedback + the inbox
// message. Tries the AI couldn't grade stay for the teacher's ear.
// opts.classId / opts.search follow the page's filters.
const BULK_MAX = 300;
async function confirmAllAi(code, opts = {}, actor) {
  await lessonOf(code);
  const { attempts } = await listAttempts({ lesson: code, classId: opts.classId, search: opts.search, status: 'held', limit: 200 });
  const ids = attempts.filter((a) => a.band != null).map((a) => a.id);
  const more = await SpeakingAttempt.find({ _id: { $in: ids } }).select('aiFeedback').limit(BULK_MAX).lean();
  const review = require('./teacherReviewService');
  const half = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0 ? undefined : Math.min(9, Math.round(Number(v) * 2) / 2));
  let sent = 0, failed = 0;
  for (const a of more) {
    const ai = a.aiFeedback || {};
    const scores = {};
    for (const k of ['fluency', 'vocabulary', 'grammar', 'pronunciation']) { const v = half(ai[k]); if (v != null) scores[k] = v; }
    try {
      await review.submitReview('speaking', String(a._id), { band: half(ai.overallBand), scores }, actor);
      sent += 1;
    } catch (err) {
      failed += 1;
      console.warn('[CourseExamSpeaking] bulk confirm failed', String(a._id), err.message);
    }
  }
  return { sent, failed, left: attempts.length - sent };
}

// Per test: how many tries / students / average AI band (admin test cards).
async function statsByExam(codes) {
  const rows = await SpeakingAttempt.aggregate([
    { $match: { courseExam: { $in: codes } } },
    { $group: {
      _id: '$courseExam', attempts: { $sum: 1 }, students: { $addToSet: '$userId' },
      held: { $sum: { $cond: [{ $and: [{ $eq: ['$awaitingTeacher', true] }, { $not: [{ $ifNull: ['$teacherReview.reviewedAt', false] }] }] }, 1, 0] } },
      avg: { $avg: { $cond: [{ $and: [{ $eq: ['$status', 'analyzed'] }, { $ne: ['$aiFeedback.noGenuineAnswer', true] }] }, '$aiFeedback.overallBand', null] } },
    } },
  ]);
  const own = await CourseExamSpeaking.find({ lessonCode: { $in: codes } }).select('lessonCode enabled').lean();
  const ownBy = new Map(own.map((o) => [o.lessonCode, o]));
  const statBy = new Map(rows.map((r) => [r._id, r]));
  const out = new Map();
  for (const c of codes) {
    if (!DEFAULTS[c] && !ownBy.has(c)) continue;
    const s = statBy.get(c) || {};
    out.set(c, {
      enabled: (ownBy.get(c) || {}).enabled !== false,
      attempts: s.attempts || 0, students: (s.students || []).length, held: s.held || 0,
      avgBand: s.avg == null ? null : Math.round(s.avg * 2) / 2,
    });
  }
  return out;
}

module.exports = { configOf, queueOf, queue, studentInfo, myHistory, isExamCode, adminView, save, reset, listAttempts, statsByExam, minutesOf, maxSecondsOf, confirmAllAi, TIMING, MAX_SECONDS };
