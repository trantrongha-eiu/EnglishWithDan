'use strict';

// 🎤 Speaking part of the Mindset midterm / final tests.
//
// A SEPARATE short test next to the 80-minute sitting (courseExamService):
// ~6–8 minutes, Part 1 (2 topics) → Part 2 cue card (1′ prep, up to 2′) →
// Part 3, NO access code. It runs on the Speaking page's multi-question
// engine (/app/speaking?mindsetExam=<lessonCode>: examiner voice, one
// recording per question, Whisper transcripts) and is AI-graded there like
// any Speaking full test (POST /api/speaking/analyze with answers[] →
// session review). The attempt is an ordinary SpeakingAttempt tagged
// `courseExam: <lessonCode>`, so it shows in the student's Speaking history
// and the teacher can open / re-grade it (admin "Chấm" = ReviewGradeModal).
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
const { NotFoundError, ValidationError, AuthorizationError } = require('../errors/AppError');

const MAX_TOPICS = 4;
const MAX_QUESTIONS = 8;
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

// ~30″ a Part 1 answer, Part 2 = 1′ prep + up to 2′, ~45″ a Part 3 answer
// (examiner voice included) → the "~N phút" the students see (6–8′ for the
// default sets).
function minutesOf(cfg) {
  const p1 = (cfg.part1 || []).reduce((n, t) => n + (t.questions || []).length, 0);
  const p3 = ((cfg.part3 && cfg.part3.questions) || []).length;
  const sec = p1 * 30 + (cfg.part2 ? 180 : 0) + p3 * 45;
  return { min: Math.max(1, Math.floor(sec / 60) - 1), max: Math.max(2, Math.ceil(sec / 60)) };
}

function summaryOf(cfg) {
  const p1 = (cfg.part1 || []).reduce((n, t) => n + (t.questions || []).length, 0);
  return {
    enabled: cfg.enabled, minutes: minutesOf(cfg),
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
function attemptView(a) {
  const ai = a.aiFeedback || {};
  const tr = a.teacherReview || {};
  return {
    id: String(a._id), createdAt: a.createdAt, status: a.status, duration: a.duration || 0,
    band: a.status === 'analyzed' && !ai.noGenuineAnswer ? (ai.overallBand ?? null) : null,
    teacherBand: tr.reviewedAt ? (tr.band ?? null) : null,
    queued: !!a.gradingQueued,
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
      .select('createdAt status duration aiFeedback.overallBand aiFeedback.noGenuineAnswer teacherReview.band teacherReview.reviewedAt gradingQueued').lean();
    return { ...summaryOf(cfg), attempts: rows.map(attemptView) };
  } catch (err) {
    console.warn('[CourseExamSpeaking] info:', err.message);
    return null;
  }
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

// q: { lesson, classId, search, page, limit }
async function listAttempts(q = {}) {
  const code = String(q.lesson || '');
  if (!code) throw new ValidationError('Thiếu mã bài thi');
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const filter = { courseExam: code };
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
      .select('userId createdAt status duration gradingQueued audioClips.url aiFeedback.overallBand aiFeedback.fluency aiFeedback.vocabulary aiFeedback.grammar aiFeedback.pronunciation aiFeedback.noGenuineAnswer teacherReview.band teacherReview.reviewedAt teacherReview.reviewerName')
      .lean(),
    SpeakingAttempt.countDocuments(filter),
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r.userId) } }).select('firstName lastName username email').lean();
  const userBy = new Map(users.map((u) => [String(u._id), u]));
  const attempts = rows.map((a) => {
    const ai = a.aiFeedback || {};
    const graded = a.status === 'analyzed' && !ai.noGenuineAnswer;
    return {
      ...attemptView(a),
      userId: String(a.userId), studentName: nameOf(userBy.get(String(a.userId))),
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

// Per test: how many tries / students / average AI band (admin test cards).
async function statsByExam(codes) {
  const rows = await SpeakingAttempt.aggregate([
    { $match: { courseExam: { $in: codes } } },
    { $group: {
      _id: '$courseExam', attempts: { $sum: 1 }, students: { $addToSet: '$userId' },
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
      attempts: s.attempts || 0, students: (s.students || []).length,
      avgBand: s.avg == null ? null : Math.round(s.avg * 2) / 2,
    });
  }
  return out;
}

module.exports = { configOf, queueOf, queue, studentInfo, isExamCode, adminView, save, reset, listAttempts, statsByExam, minutesOf };
