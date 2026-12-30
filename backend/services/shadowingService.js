'use strict';

const mongoose = require('mongoose');
const ShadowingLesson = require('../models/ShadowingLesson');
const ShadowingAttempt = require('../models/ShadowingAttempt');
const { NotFoundError, ValidationError } = require('../errors/AppError');
const { MIN_STREAK_SENTENCES } = require('../utils/streak');
const { awardPracticeFlames, drillBonusForAccuracy } = require('./streakBonusService');

const MODES = ['dictation', 'gapfill', 'shadowing'];

// Picker list — no segments (that's the whole lesson; segmentCount /
// playDuration are stored on the lesson for this), plus this student's
// progress per mode for the cards.
async function listLessons(userId) {
  const lessons = await ShadowingLesson.find({ isPublished: true })
    .select('slug title description youtubeId channel category level segmentCount playDuration order')
    .sort({ order: 1, createdAt: 1 })
    .lean();

  // A lesson saved before the stats existed: fill them in once.
  const stale = lessons.filter((l) => !l.segmentCount);
  if (stale.length) {
    const full = await ShadowingLesson.find({ _id: { $in: stale.map((l) => l._id) } }).select('segments').lean();
    for (const f of full) {
      const { segmentCount, playDuration } = ShadowingLesson.withStats(f);
      Object.assign(lessons.find((l) => String(l._id) === String(f._id)), { segmentCount, playDuration });
      await ShadowingLesson.updateOne({ _id: f._id }, { $set: { segmentCount, playDuration } });
    }
  }

  const { score, answered } = await lessonProgress(userId, lessons);
  return lessons.map(({ playDuration, ...l }) => ({
    ...l,
    duration: playDuration,
    progress: score[String(l._id)] || {},   // { mode: % of the whole lesson }
    answered: answered[String(l._id)] || {}, // { mode: sentences tried }
  }));
}

// Progress per lesson + mode = the best score each sentence has ever got
// (across every saved session), averaged over ALL the lesson's sentences —
// a sentence never tried counts 0. So 5 easy sentences of a 144-sentence
// lesson show 3%, not 100%.
async function lessonProgress(userId, lessons) {
  const total = new Map(lessons.map((l) => [String(l._id), l.segmentCount]));
  const rows = await ShadowingAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), lessonId: { $in: lessons.map((l) => l._id) } } },
    { $unwind: '$answers' },
    { $group: { _id: { lessonId: '$lessonId', mode: '$mode', seg: '$answers.segmentIndex' }, best: { $max: '$answers.score' } } },
  ]);
  const score = {};
  const answered = {};
  for (const r of rows) {
    const key = String(r._id.lessonId);
    const n = total.get(key);
    if (!n || r._id.seg >= n) continue; // lesson re-cut since: drop stale indexes
    const { mode } = r._id;
    (score[key] = score[key] || {})[mode] = (score[key][mode] || 0) + r.best / n;
    (answered[key] = answered[key] || {})[mode] = (answered[key][mode] || 0) + 1;
  }
  for (const modes of Object.values(score)) {
    for (const mode of Object.keys(modes)) modes[mode] = Math.round(modes[mode]);
  }
  return { score, answered };
}

// The student's best score per sentence and mode, over every saved session
// (the 90-day window): { shadowing: { [segmentIndex]: score }, gapfill: {…}, dictation: {…} }.
// The player starts from it, so "Cả bài: x%" counts earlier sessions too.
async function myBest(userId, lesson) {
  const out = { shadowing: {}, gapfill: {}, dictation: {} };
  if (!userId) return out;
  const n = (lesson.segments || []).length;
  const rows = await ShadowingAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), lessonId: lesson._id } },
    { $unwind: '$answers' },
    { $group: { _id: { mode: '$mode', seg: '$answers.segmentIndex' }, best: { $max: '$answers.score' } } },
  ]);
  for (const r of rows) {
    if (out[r._id.mode] && r._id.seg < n) out[r._id.mode][r._id.seg] = r.best;
  }
  return out;
}

async function getLesson(slug, userId) {
  const lesson = await ShadowingLesson.findOne({ slug: String(slug), isPublished: true }).lean();
  if (!lesson) throw new NotFoundError('Không tìm thấy bài luyện này');
  lesson.myBest = await myBest(userId, lesson);
  lesson.homeworkPass = HOMEWORK_PASS;
  return lesson;
}

// ── homework (resourceCompletionService `shadowing`) ─────────────────────
// Passed once the lesson's Shadowing score — best score per sentence across
// every session, averaged over ALL its sentences (an untried one counts 0),
// the same % as the card's 🎙️ pill — reaches HOMEWORK_PASS. Practice from
// before the assignment counts (like Part 2 stories). completedAt = the save
// that first took the lesson over the bar.
const HOMEWORK_PASS = 70;
async function homeworkCompletion(userId, lessonIds) {
  const out = new Map();
  if (!lessonIds.length) return out;
  const [lessons, attempts] = await Promise.all([
    ShadowingLesson.find({ _id: { $in: lessonIds } }).select('_id segmentCount segments.start').lean(),
    ShadowingAttempt.find({ userId, lessonId: { $in: lessonIds }, mode: 'shadowing' })
      .select('lessonId answers.segmentIndex answers.score submittedAt').sort({ submittedAt: 1 }).lean(),
  ]);
  for (const l of lessons) {
    const n = l.segmentCount || (l.segments || []).length;
    if (!n) continue;
    const best = new Map();
    let sum = 0;
    let passedAt = null;
    let last = null;
    for (const a of attempts) {
      if (String(a.lessonId) !== String(l._id)) continue;
      last = a.submittedAt;
      for (const ans of a.answers || []) {
        if (!(ans.segmentIndex >= 0 && ans.segmentIndex < n)) continue;
        const prev = best.get(ans.segmentIndex) || 0;
        if (ans.score > prev) { sum += ans.score - prev; best.set(ans.segmentIndex, ans.score); }
      }
      if (!passedAt && sum / n >= HOMEWORK_PASS) passedAt = a.submittedAt;
    }
    if (!last) continue;
    out.set(String(l._id), {
      completed: !!passedAt, completedAt: passedAt || last, scorePercent: Math.round(sum / n),
      answered: best.size, total: n,
    });
  }
  return out;
}

// Answers come from the client, so every number is re-derived/clamped here
// against the lesson's real segment list rather than trusted as sent.
async function saveAttempt(slug, { mode, answers, sessionId }, userId) {
  if (!MODES.includes(mode)) throw new ValidationError('Chế độ luyện không hợp lệ');
  const lesson = await ShadowingLesson.findOne({ slug: String(slug), isPublished: true })
    .select('_id title segments').lean();
  if (!lesson) throw new NotFoundError('Không tìm thấy bài luyện này');

  const seen = new Set();
  const safeAnswers = (Array.isArray(answers) ? answers : [])
    .map(a => {
      const segmentIndex = Number(a && a.segmentIndex);
      const totalWords = Math.max(0, Math.floor(Number(a && a.totalWords) || 0));
      const matchedWords = Math.min(totalWords, Math.max(0, Math.floor(Number(a && a.matchedWords) || 0)));
      return { segmentIndex, matchedWords, totalWords,
        score: totalWords ? Math.round((matchedWords / totalWords) * 100) : 0 };
    })
    .filter(a => Number.isInteger(a.segmentIndex) && a.segmentIndex >= 0 &&
      a.segmentIndex < lesson.segments.length && a.totalWords > 0 &&
      !seen.has(a.segmentIndex) && seen.add(a.segmentIndex));
  if (!safeAnswers.length) throw new ValidationError('Chưa có câu nào được chấm');

  // avgScore covers the whole lesson (unanswered sentences count 0);
  // accuracy is over the sentences done in this session.
  const scoreSum = safeAnswers.reduce((n, a) => n + a.score, 0);
  const avgScore = Math.round(scoreSum / lesson.segments.length);
  const accuracy = Math.round(scoreSum / safeAnswers.length);
  const fields = {
    lessonTitle: lesson.title,
    answers: safeAnswers,
    totalSegments: lesson.segments.length,
    avgScore,
    accuracy,
    submittedAt: new Date(),
  };
  // Same session saved again (tab hidden, then back to the list): update
  // its row — a new row each time would inflate the session count (badges).
  const sid = typeof sessionId === 'string' && /^[\w-]{8,64}$/.test(sessionId) ? sessionId : null;
  const attempt = sid
    ? await ShadowingAttempt.findOneAndUpdate(
      { userId, lessonId: lesson._id, mode, sessionId: sid },
      { $set: fields },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    )
    : await ShadowingAttempt.create({ userId, lessonId: lesson._id, mode, ...fields });
  // Accuracy >=70% +1 🔥, >=90% +2 🔥 once at least 5 câu are scored (once
  // per lesson + mode per day; a later save of the same lesson only tops up).
  if (safeAnswers.length >= MIN_STREAK_SENTENCES) {
    await awardPracticeFlames(userId, `shadowing:${lesson._id}:${mode}`, drillBonusForAccuracy(accuracy / 100));
  }
  return { attemptId: attempt._id, avgScore, accuracy, answered: safeAnswers.length, totalSegments: lesson.segments.length };
}

// "Lịch sử" on the Shadowing list: this student's saved sessions, newest
// first (the 90-day window), each with the lesson it belongs to so a row
// can reopen it. A lesson since unpublished still shows, without a link.
const HISTORY_PAGE = 30;
async function history(userId, { skip = 0, limit = HISTORY_PAGE } = {}) {
  const from = Math.max(0, Math.floor(Number(skip) || 0));
  const size = Math.min(100, Math.max(1, Math.floor(Number(limit) || HISTORY_PAGE)));
  const filter = { userId };
  const [rows, total] = await Promise.all([
    ShadowingAttempt.find(filter)
      .select('lessonId lessonTitle mode answers.segmentIndex totalSegments avgScore accuracy submittedAt')
      .sort({ submittedAt: -1 }).skip(from).limit(size).lean(),
    ShadowingAttempt.countDocuments(filter),
  ]);
  const lessons = await ShadowingLesson.find({ _id: { $in: [...new Set(rows.map((r) => String(r.lessonId)))] } })
    .select('slug title youtubeId category level isPublished').lean();
  const byId = new Map(lessons.map((l) => [String(l._id), l]));
  const items = rows.map((r) => {
    const l = byId.get(String(r.lessonId));
    const open = l && l.isPublished;
    return {
      _id: r._id,
      slug: open ? l.slug : null,
      title: (l && l.title) || r.lessonTitle || 'Bài đã bị gỡ',
      youtubeId: open ? l.youtubeId : null,
      category: l ? l.category : '',
      level: l ? l.level : '',
      mode: r.mode,
      answered: (r.answers || []).length,
      totalSegments: r.totalSegments || 0,
      avgScore: r.avgScore || 0,
      accuracy: r.accuracy || 0,
      submittedAt: r.submittedAt,
    };
  });
  return { items, total, hasMore: from + rows.length < total };
}

module.exports = { listLessons, getLesson, saveAttempt, history, homeworkCompletion, HOMEWORK_PASS };
