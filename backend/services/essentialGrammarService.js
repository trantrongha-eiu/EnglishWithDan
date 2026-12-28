'use strict';

const mongoose = require('mongoose');
const EssentialGrammarLesson = require('../models/EssentialGrammarLesson');
const EssentialGrammarAttempt = require('../models/EssentialGrammarAttempt');
const EssentialGrammarAttemptLog = require('../models/EssentialGrammarAttemptLog');
const { awardPracticeFlames, drillBonusForAccuracy } = require('./streakBonusService');
const quizBoard = require('./quizBoard');

const MAX_WRONG_QUESTIONS_LOGGED = 50; // a lesson realistically has far fewer than this many gradeable items

// List view = metadata ONLY, no `blocks`. `blocks` carries the quiz/
// practice answer keys (graded client-side), and shipping every lesson's
// blocks in one response made the whole handbook — answers included —
// scrapable in a single request. The student page now lazy-loads one
// lesson's blocks at a time via getActiveLessonWithBlocks() when it's
// opened, so a bulk pull costs one rate-limited request per lesson.
async function listLessons() {
  return EssentialGrammarLesson.find({ isActive: true })
    .sort({ orderIndex: 1 })
    .select('category lessonKey title icon summary orderIndex isActive createdAt updatedAt')
    .lean();
}

// ══════════════════════════════════════════════════════
// Student-facing reads
// ══════════════════════════════════════════════════════

// A malformed id (typo'd / truncated deep link) is "not found", not a
// CastError → 500.
const validId = (id) => mongoose.isValidObjectId(id);

async function getLessonById(id) {
  if (!validId(id)) return null;
  return EssentialGrammarLesson.findOne({ _id: id, isActive: true }).select('-__v').lean();
}

// One active lesson WITH its blocks — the per-lesson detail fetch the
// student page makes when a lesson is opened. Returns null for a missing
// or hidden lesson (same contract as getLessonById).
async function getActiveLessonWithBlocks(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  return EssentialGrammarLesson.findOne({ _id: id, isActive: true }).select('-__v').lean();
}

// ══════════════════════════════════════════════════════
// Student progress — one aggregate row per (userId, lessonId), same
// pattern as vocabularyLessonService's getAttempt/submitAttempt.
// ══════════════════════════════════════════════════════

async function getAttempt(userId, lessonId) {
  return EssentialGrammarAttempt.findOne({ userId, lessonId }).lean();
}

// Every auto-graded item in a lesson, in page order: each 'quiz' block's
// questions + each multiple_choice item of a 'practice_exercises' block —
// the same set essential-grammar.js counts as the lesson's total. `ref` is
// positional (blocks have no _id) and is what the page sends back.
function gradeableItems(lesson) {
  const items = [];
  (lesson?.blocks || []).forEach((b, bi) => {
    if (b.type === 'quiz') {
      (b.data?.questions || []).forEach((q, qi) => items.push({ ref: `q:${bi}:${qi}`, q }));
    } else if (b.type === 'practice_exercises') {
      (b.data?.exercises || []).forEach((ex, i) => {
        if (ex.type === 'multiple_choice') items.push({ ref: `ex:${bi}:${i}`, q: ex });
      });
    }
  });
  return items;
}

// Grades the student's picks against the lesson's own answer keys. Any
// gradeable item without a valid pick counts as wrong (left blank).
function gradeAnswers(lesson, answers) {
  const picks = new Map();
  for (const a of Array.isArray(answers) ? answers : []) {
    const ref = typeof a?.ref === 'string' ? a.ref : '';
    if (!ref || picks.has(ref)) continue;
    const n = Number(a.chosen);
    if (Number.isInteger(n) && n >= 0) picks.set(ref, n);
  }
  const clip = (s) => String(s ?? '').slice(0, 300);
  const rows = gradeableItems(lesson).map(({ ref, q }) => {
    const options = Array.isArray(q.options) ? q.options : [];
    const chosen = picks.has(ref) && picks.get(ref) < options.length ? picks.get(ref) : null;
    const correctIndex = Number.isInteger(q.answerIndex) ? q.answerIndex : null;
    return {
      ref,
      question: clip(q.question),
      chosen,
      chosenText: chosen != null ? clip(options[chosen]) : '',
      correctIndex,
      correctText: correctIndex != null ? clip(options[correctIndex]) : '',
      isCorrect: chosen != null && chosen === correctIndex,
    };
  });
  return {
    rows,
    total: rows.length,
    correct: rows.filter(r => r.isCorrect).length,
    answered: rows.filter(r => r.chosen != null).length,
  };
}

// `answers` present → graded here from the lesson (the stored score and the
// homework 70% bar never trust the browser's count). The bare
// correctCount/totalCount path is internal only (scripts / tests): since
// 2026-11-14 the HTTP route requires `answers` — anyone could post
// { correctCount: 10, totalCount: 10 } and tick a grammar homework.
async function submitAttempt(userId, lessonId, { correctCount, totalCount, timeSpent, wrongQuestions, answers }) {
  let total, correct, answered = null, graded = 'client', answerRows;
  let safeWrongQuestions;
  if (Array.isArray(answers)) {
    const lesson = await EssentialGrammarLesson.findById(lessonId).select('blocks').lean();
    const g = gradeAnswers(lesson, answers);
    if (!g.total) throw Object.assign(new Error('Bài học không có câu chấm điểm'), { status: 400 });
    ({ total, correct, answered } = g);
    graded = 'server';
    answerRows = g.rows;
    safeWrongQuestions = g.rows.filter(r => !r.isCorrect).map(r => r.question.slice(0, 200)).slice(0, MAX_WRONG_QUESTIONS_LOGGED);
  } else {
    total = Math.max(0, Number(totalCount) || 0);
    correct = Math.max(0, Math.min(Number(correctCount) || 0, total));
    safeWrongQuestions = Array.isArray(wrongQuestions)
      ? wrongQuestions.slice(0, MAX_WRONG_QUESTIONS_LOGGED).map(q => String(q).slice(0, 200))
      : [];
  }
  const wrong = total - correct;
  const score = total > 0 ? Math.round((correct / total) * 100) : 0;
  const spent = Math.max(0, Math.round(Number(timeSpent) || 0));

  const existing = await EssentialGrammarAttempt.findOne({ userId, lessonId }).select('bestScore bestTime').lean();
  const best = await quizBoard.nextBest(EssentialGrammarAttemptLog, { userId, lessonId, existing, score, spent });

  const [attempt] = await Promise.all([
    EssentialGrammarAttempt.findOneAndUpdate(
      { userId, lessonId },
      {
        $set: { score, completed: true, ...best, lastAttempt: new Date() },
        $inc: { attemptCount: 1, timeSpent: spent },
      },
      { upsert: true, returnDocument: 'after' }
    ),
    EssentialGrammarAttemptLog.create({
      userId, lessonId, score, correct, wrong, total, timeSpent: spent, wrongQuestions: safeWrongQuestions,
      answered, graded, ...(answerRows ? { answers: answerRows } : {}),
    }),
  ]);
  // >=70% +1 🔥, >=90% +2 🔥 for a quiz of at least 5 questions.
  await awardPracticeFlames(userId, `grammar:${lessonId}`, total >= 5 ? drillBonusForAccuracy(correct / total) : 0);
  return attempt;
}

// Every lesson this student has submitted at least once, from the permanent
// aggregate rows (no TTL — survives the 90-day attempt-log expiry). The
// student page merges this into its local score cache so ticks / best
// scores follow the student across devices instead of living only in one
// browser's localStorage. Hidden/deleted lessons are filtered client-side
// (they're simply absent from the lesson list).
async function listMyProgress(userId) {
  return EssentialGrammarAttempt.find({ userId })
    .select('lessonId score bestScore attemptCount lastAttempt -_id')
    .lean();
}

// Shared by the student's own "past attempts" view and the admin's
// per-student drill-down — same shape either way, just different callers.
async function getAttemptHistory(userId, lessonId, limit = 20) {
  if (!validId(userId) || !validId(lessonId)) return [];
  return EssentialGrammarAttemptLog.find({ userId, lessonId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('-wrongQuestions -__v -userId -lessonId')
    .lean();
}

// "Bảng xếp hạng bài này": best score, then time (services/quizBoard.js)
async function getLessonBoard(lessonId, userId = null, limit = 50) {
  return quizBoard.getQuizBoard({
    Attempt: EssentialGrammarAttempt, Log: EssentialGrammarAttemptLog, resourceType: 'grammar', lessonId, userId, limit,
  });
}

// ══════════════════════════════════════════════════════
// Admin reads
// ══════════════════════════════════════════════════════

async function listAdminLessons() {
  return EssentialGrammarLesson.aggregate([
    { $project: { category: 1, lessonKey: 1, title: 1, icon: 1, summary: 1, orderIndex: 1, isActive: 1, createdAt: 1, updatedAt: 1 } },
    { $sort: { category: 1, orderIndex: 1 } },
    {
      $lookup: {
        from: EssentialGrammarAttempt.collection.name,
        localField: '_id',
        foreignField: 'lessonId',
        as: '_attempts',
      },
    },
    {
      $addFields: {
        completedCount: { $size: { $filter: { input: '$_attempts', as: 'a', cond: { $eq: ['$$a.completed', true] } } } },
        averageScore: {
          $cond: [
            { $gt: [{ $size: '$_attempts' }, 0] },
            { $round: [{ $avg: '$_attempts.bestScore' }, 0] },
            null,
          ],
        },
        lastActivity: { $max: '$_attempts.lastAttempt' },
      },
    },
    { $project: { _attempts: 0 } },
  ]);
}

async function getAdminLesson(id) {
  if (!validId(id)) return null;
  // No isActive filter — admin must be able to see/manage hidden lessons.
  return EssentialGrammarLesson.findById(id).lean();
}

// Metadata-only edit — does NOT touch category/lessonKey/blocks. Those are
// the seed script's upsert-matching keys / seed-authored content; changing
// them here would silently break the next seed run's {category,lessonKey}
// matching (see seedEssentialGrammar.js).
async function updateLessonMeta(id, payload) {
  if (!validId(id)) return null;
  const lesson = await EssentialGrammarLesson.findById(id);
  if (!lesson) return null;

  if (payload.title != null) {
    if (!String(payload.title).trim()) throw new Error('Thiếu "title"');
    lesson.title = String(payload.title).trim();
  }
  if (payload.summary != null) lesson.summary = String(payload.summary).trim();
  if (payload.icon != null) lesson.icon = String(payload.icon).trim() || '📘';
  if (payload.orderIndex != null) {
    if (String(payload.orderIndex).trim() === '' || Number.isNaN(Number(payload.orderIndex))) throw new Error('"orderIndex" phải là số');
    lesson.orderIndex = Number(payload.orderIndex);
  }
  if (typeof payload.isActive === 'boolean') lesson.isActive = payload.isActive;

  await lesson.save();
  return lesson;
}

async function deleteLesson(id) {
  if (!validId(id)) return null;
  const lesson = await EssentialGrammarLesson.findByIdAndDelete(id);
  if (lesson) {
    await Promise.all([
      EssentialGrammarAttempt.deleteMany({ lessonId: id }),
      EssentialGrammarAttemptLog.deleteMany({ lessonId: id }),
    ]);
  }
  return lesson;
}

async function setActive(id, isActive) {
  if (!validId(id)) return null;
  return EssentialGrammarLesson.findByIdAndUpdate(id, { isActive: !!isActive }, { returnDocument: 'after' });
}

// ══════════════════════════════════════════════════════
// Admin analytics — per-lesson student breakdown, per-student history, and
// "most missed questions". All read-only, derived from
// EssentialGrammarAttempt / EssentialGrammarAttemptLog only.
// ══════════════════════════════════════════════════════

async function getLessonStudentBreakdown(lessonId) {
  const rows = await EssentialGrammarAttempt.find({ lessonId })
    .populate('userId', 'username firstName lastName')
    .sort({ lastAttempt: -1 })
    .lean();
  return rows
    .filter(r => r.userId) // drop rows whose user was since deleted
    .map(r => ({
      userId:       r.userId._id,
      username:     r.userId.username,
      firstName:    r.userId.firstName,
      lastName:     r.userId.lastName,
      score:        r.score,
      bestScore:    r.bestScore,
      attemptCount: r.attemptCount,
      lastAttempt:  r.lastAttempt,
      timeSpent:    r.timeSpent,
    }));
}

async function getMostMissedQuestions(lessonId, limit = 10) {
  return EssentialGrammarAttemptLog.aggregate([
    { $match: { lessonId: new mongoose.Types.ObjectId(lessonId) } },
    { $unwind: '$wrongQuestions' },
    { $group: { _id: { $toLower: '$wrongQuestions' }, count: { $sum: 1 }, sample: { $first: '$wrongQuestions' } } },
    { $sort: { count: -1 } },
    { $limit: limit },
    { $project: { _id: 0, question: '$sample', count: 1 } },
  ]);
}

function csvField(v) {
  const s = String(v ?? '');
  // OWASP CSV-injection guard: a field opened by Excel/Sheets that starts
  // with =, +, -, or @ can be interpreted as a formula. Student
  // names/usernames are user-controlled (registration), so neutralize
  // before quoting.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function exportLessonStudentsCsv(lessonId) {
  const lesson = await EssentialGrammarLesson.findById(lessonId).select('title').lean();
  const rows = await getLessonStudentBreakdown(lessonId);
  const header = ['Student', 'Username', 'Last Score', 'Best Score', 'Attempts', 'Time Spent (s)', 'Last Attempt'].map(csvField).join(',');
  const body = rows.map(r => {
    const name = [r.firstName, r.lastName].filter(Boolean).join(' ') || r.username || '';
    return [
      csvField(name), csvField(r.username), r.score, r.bestScore, r.attemptCount, r.timeSpent,
      csvField(r.lastAttempt ? new Date(r.lastAttempt).toISOString() : ''),
    ].join(',');
  });
  return {
    title: lesson?.title || 'lesson',
    csv: [header, ...body].join('\r\n'),
  };
}

module.exports = {
  listLessons,
  getActiveLessonWithBlocks,
  getLessonById,
  getAttempt,
  submitAttempt,
  listMyProgress,
  getAttemptHistory,
  getLessonBoard,
  listAdminLessons,
  getAdminLesson,
  updateLessonMeta,
  deleteLesson,
  setActive,
  getLessonStudentBreakdown,
  getMostMissedQuestions,
  exportLessonStudentsCsv,
};
