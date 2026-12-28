'use strict';

const User = require('../models/User');
const { FLAME_ROLES } = require('../constants/shop');

// "Bảng xếp hạng bài này" of one quiz lesson (Vocabulary Lesson + Essential
// Grammar, the two quiz types given as homework): best score first, then the
// fastest run that reached that score, then fewer attempts.
//
// Both quiz types keep one aggregate row per user+lesson (`Attempt`) and one
// 90-day log per run (`Log`). The time lives on the aggregate row as
// `bestTime`; rows saved before 2026-12-28 don't have it and are read from
// the logs instead (null once those expired → ranked last among equal scores).

// Seconds of the fastest logged run at `score`, or null
async function loggedBestTime(Log, { userId, lessonId, score }) {
  const row = await Log.findOne({ userId, lessonId, score, timeSpent: { $gt: 0 } })
    .sort({ timeSpent: 1 }).select('timeSpent').lean();
  return row ? row.timeSpent : null;
}

// { bestScore, bestTime } after a run. Call before the run's own log is saved.
async function nextBest(Log, { userId, lessonId, existing, score, spent }) {
  const time = spent > 0 ? spent : null; // 0 = the client sent no time
  if (!existing || score > existing.bestScore) return { bestScore: score, bestTime: time };
  const before = existing.bestTime ?? await loggedBestTime(Log, { userId, lessonId, score: existing.bestScore });
  if (score < existing.bestScore) return { bestScore: existing.bestScore, bestTime: before };
  const times = [before, time].filter(t => t != null);
  return { bestScore: score, bestTime: times.length ? Math.min(...times) : null };
}

const byRank = (a, b) => b.bestScore - a.bestScore
  || (a.bestTime ?? Number.MAX_SAFE_INTEGER) - (b.bestTime ?? Number.MAX_SAFE_INTEGER)
  || a.attemptCount - b.attemptCount;

// { leaderboard: top `limit`, total, me: the caller's row + rank, or null }
async function getQuizBoard({ Attempt, Log, lessonId, userId = null, limit = 50 }) {
  const rows = await Attempt.find({ lessonId }).select('userId bestScore bestTime attemptCount').lean();
  if (!rows.length) return { leaderboard: [], total: 0, me: null };

  const old = rows.filter(r => r.bestTime == null);
  const [users, logs] = await Promise.all([
    // students + teachers race; admin test runs and banned accounts stay out
    User.find({ _id: { $in: rows.map(r => r.userId) }, role: { $in: FLAME_ROLES }, isBanned: { $ne: true } })
      .select('username firstName lastName avatar').lean(),
    old.length
      ? Log.find({ lessonId, userId: { $in: old.map(r => r.userId) }, timeSpent: { $gt: 0 } })
        .select('userId score timeSpent -_id').lean()
      : [],
  ]);
  const userOf = new Map(users.map(u => [String(u._id), u]));
  const oldTime = new Map(); // 'user|score' → fastest logged time
  for (const l of logs) {
    const k = `${l.userId}|${l.score}`;
    if (!(oldTime.get(k) <= l.timeSpent)) oldTime.set(k, l.timeSpent);
  }

  const board = rows.filter(r => userOf.has(String(r.userId))).map((r) => {
    const u = userOf.get(String(r.userId));
    return {
      userId: u._id,
      name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
      username: u.username,
      avatar: u.avatar,
      bestScore: r.bestScore,
      bestTime: r.bestTime ?? oldTime.get(`${r.userId}|${r.bestScore}`) ?? null,
      attemptCount: r.attemptCount,
    };
  }).sort(byRank).map((r, i) => ({ ...r, rank: i + 1 }));

  return {
    leaderboard: board.slice(0, limit),
    total: board.length,
    me: (userId && board.find(r => String(r.userId) === String(userId))) || null,
  };
}

module.exports = { nextBest, getQuizBoard };
