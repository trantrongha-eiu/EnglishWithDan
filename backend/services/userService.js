'use strict';

// Extracted from controllers/user.controller.js, verbatim logic.
const mongoose = require('mongoose');
const User = require('../models/User');
const TestAttempt = require('../models/TestAttempt');
const ListeningAttempt = require('../models/ListeningAttempt');
const WritingAttempt = require('../models/WritingAttempt');
const SpeakingAttempt = require('../models/SpeakingAttempt');
const VocabActivity = require('../models/VocabActivity');
const bcrypt = require('bcryptjs');
const { signToken } = require('./authService');
const { DEVICE_TYPES } = require('../utils/deviceSession');
const mediaStore = require('./mediaStore');
const r2Service = require('./r2Service');
const { COUNTABLE_ATTEMPT } = require('./attemptVisibility');
const { effectiveStreak, coverMissedDaysWithShields } = require('../utils/streak');
const shopService = require('./shopService');
const { todayVNDate } = require('./streakBonusService');
const { FLAME_ROLES, isFlameRole, petPower } = require('../constants/shop');
const { NOT_HELD: NOT_HELD_SPEAKING } = require('../utils/speakingHeld'); // a band held for the teacher isn't the student's yet

// targetBand/targetExamDate are the SAME underlying User fields
// goalService.js's /api/goals validates (see that file's own comment) —
// but goalService deliberately enforces a STRICTER product-scope band
// range there (4.0-7.5) than the field's own schema bound (models/User.js:
// min 4, max 9), specifically so that stricter rule wouldn't risk breaking
// this older, more permissive profile.html path or any pre-existing value.
// So this validates against the schema's own bound, not goalService's —
// reusing goalService's range here would be an unauthorized business-rule
// change to this endpoint, not a bug fix. What WAS a real gap: nothing
// enforced even the schema bound before writing (findByIdAndUpdate below
// never passed runValidators), so out-of-range/malformed values saved
// silently (audit finding BUG-003) — a crafted targetBand:15 round-tripped
// straight back on the next GET.
const MIN_TARGET_BAND = 4;
const MAX_TARGET_BAND = 9;

// Returns an array of human-readable errors — empty means valid. Only
// validates fields actually present in `input`; null/'' clear the field
// (existing, intentional behavior — see updateProfile below) and are not
// errors. Mirrors goalService.validateGoalInput's shape/conventions.
const NAME_MAX = 50;

function validateProfileInput({ firstName, lastName, bio, studyMotto, targetBand, targetExamDate }) {
  const errors = [];
  // A non-string here (crafted request) used to reach .trim() and 500.
  // The first error is shown to the student as is (Hồ sơ → Chỉnh sửa): Vietnamese.
  const FIELD_LABEL = { firstName: 'Họ', lastName: 'Tên', bio: 'Giới thiệu', studyMotto: 'Motto' };
  for (const [k, v] of Object.entries({ firstName, lastName, bio, studyMotto })) {
    if (v !== undefined && v !== null && typeof v !== 'string') errors.push(`${FIELD_LABEL[k]} không hợp lệ`);
  }
  if (typeof firstName === 'string' && firstName.trim().length > NAME_MAX) errors.push(`Họ tối đa ${NAME_MAX} ký tự`);
  if (typeof lastName === 'string' && lastName.trim().length > NAME_MAX) errors.push(`Tên tối đa ${NAME_MAX} ký tự`);
  if (targetBand !== undefined && targetBand !== null && targetBand !== '') {
    if (typeof targetBand !== 'number' || Number.isNaN(targetBand) || targetBand < MIN_TARGET_BAND || targetBand > MAX_TARGET_BAND) {
      errors.push(`Band mục tiêu phải từ ${MIN_TARGET_BAND} đến ${MAX_TARGET_BAND}`);
    }
  }
  if (targetExamDate !== undefined && targetExamDate !== null && targetExamDate !== '') {
    const d = (typeof targetExamDate === 'string' || typeof targetExamDate === 'number') ? new Date(targetExamDate) : new Date(NaN);
    if (Number.isNaN(d.getTime())) errors.push('Ngày thi dự kiến không hợp lệ');
    // Same "past" definition as goalService's identical examDate check —
    // the exam-date field is jointly owned by Profile and Goals, so a past
    // date must be rejected here too or a student could set one by going
    // through Profile instead of Goals.
    else if (d < todayVNDate()) errors.push('Ngày thi dự kiến đã qua — hãy chọn ngày từ hôm nay trở đi');
  }
  return errors;
}

// Hồ sơ → Chỉnh sửa sends every field back on each save, so an exam date
// that has gone by since it was saved comes back unchanged. That is the
// stored value, not a new choice: dropped before validation, as
// goalService.setGoal does — otherwise once the exam day passed the
// student could no longer save their name or bio.
function sameDay(a, b) {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return false;
  return da.toISOString().slice(0, 10) === db.toISOString().slice(0, 10);
}

// What GET/PUT /api/user/profile send back. Besides the secrets, this
// leaves out internal bookkeeping (device-session ids + IPs, badge/hammer
// tallies) and savedVocab — an unbounded array the profile page never
// reads, which profile.js used to copy into localStorage on every visit.
const PROFILE_SELECT = '-password -resetOTP -resetOTPExpires -resetOTPAttempts -emailVerifyTokenHash '
  + '-savedVocab -activeSessions -tokenValidAfter -hammerAwardedUnits -earnedBadgeIds -badgeTally';

// Social-only accounts (Google/Facebook sign-up) have an empty password —
// profile.html then offers "Đặt mật khẩu" without asking for a current one.
function hasPasswordSet(userId) {
  return User.exists({ _id: userId, password: { $nin: ['', null] } }).then(Boolean);
}

async function getProfile(userId, currentPlan) {
  const [user, hasPassword] = await Promise.all([
    User.findById(userId).select(PROFILE_SELECT).lean(),
    hasPasswordSet(userId),
  ]);
  if (!user) return null;
  // Use plan from req.user (already auto-expired by auth middleware) to avoid race with fire-and-forget updateOne
  user.plan = currentPlan;
  user.hasPassword = hasPassword;
  return user;
}

async function updateProfile(userId, { firstName, lastName, bio, studyMotto, targetBand, targetExamDate }) {
  if (typeof targetExamDate === 'string' && targetExamDate) {
    const stored = await User.findById(userId).select('targetExamDate').lean();
    if (stored && sameDay(targetExamDate, stored.targetExamDate)) targetExamDate = undefined;
  }
  const errors = validateProfileInput({ firstName, lastName, bio, studyMotto, targetBand, targetExamDate });
  if (errors.length) return { status: 'invalid', errors };

  const update = {};
  if (firstName != null) update.firstName = firstName.trim();
  if (lastName != null) update.lastName = lastName.trim();
  if (bio != null) update.bio = bio.trim().slice(0, 200);
  if (studyMotto != null) update.studyMotto = studyMotto.trim().slice(0, 80);
  if (targetBand !== undefined) update.targetBand = targetBand === '' || targetBand === null ? null : Number(targetBand);
  if (targetExamDate !== undefined) update.targetExamDate = targetExamDate === '' || targetExamDate === null ? null : new Date(targetExamDate);

  const [user, hasPassword] = await Promise.all([
    User.findByIdAndUpdate(userId, update, { returnDocument: 'after' }).select(PROFILE_SELECT).lean(),
    hasPasswordSet(userId),
  ]);
  if (user) user.hasPassword = hasPassword;
  return { status: 'ok', user };
}

// `session` = the caller's device slot (req.authSession), carried into the
// fresh token so this device stays signed in while every other one is cut.
async function changePassword(userId, currentPassword, newPassword, session) {
  const user = await User.findById(userId).select('+password');
  if (!user) return { status: 'invalid' };
  // Free every other device slot too, so the cut doesn't hinge on
  // tokenValidAfter's whole-second precision.
  const keepOnlyThisDevice = () => {
    for (const t of DEVICE_TYPES) {
      if (!session || t !== session.dt) user.set(`activeSessions.${t}`, undefined);
    }
  };
  // Social account with no password yet: this SETS one — there is no
  // current password to check. (This used to also require an empty
  // currentPassword, but profile.html always demanded one, so "Mật khẩu
  // hiện tại không đúng" blocked every Google user from setting a password.)
  if (!user.password) {
    user.password = await bcrypt.hash(newPassword, 10);
    // BUG-023: revoke every token issued before now (all devices), then
    // hand back a freshly-signed one so the session that just made this
    // change keeps working without an extra forced re-login — see
    // middleware/auth.js's same-second truncation for why signing the
    // fresh token right after this is safe.
    user.tokenValidAfter = new Date();
    keepOnlyThisDevice();
    await user.save();
    return { status: 'set', token: signToken(user._id, session) };
  }

  // bcrypt.compare throws on a non-string — that was a 500, not a 400.
  if (typeof currentPassword !== 'string' || !currentPassword) return { status: 'invalid' };
  const valid = await bcrypt.compare(currentPassword, user.password);
  if (!valid) return { status: 'invalid' };

  user.password = await bcrypt.hash(newPassword, 10);
  user.tokenValidAfter = new Date();
  user.mustChangePassword = false;
  keepOnlyThisDevice();
  await user.save();
  return { status: 'changed', token: signToken(user._id, session) };
}

async function uploadAvatar(userId, imageBase64) {
  const result = await mediaStore.uploadAvatar(imageBase64);

  // returnDocument 'before': the avatar being replaced, deleted below
  const before = await User.findByIdAndUpdate(
    userId,
    { avatar: result.url },
    { returnDocument: 'before' }
  ).select('avatar').lean();
  const user = await User.findById(userId).select(PROFILE_SELECT).lean();

  // Every change used to leave the old picture on R2 for good. Only our own
  // avatar uploads (avatars/<random id>.webp, one per upload) are removed,
  // and only when no other account points at the same file.
  const old = before && before.avatar;
  const oldKey = old && old !== result.url ? r2Service.keyOf(old) : null;
  if (oldKey && oldKey.startsWith('avatars/')) {
    User.exists({ avatar: old })
      .then((inUse) => (inUse ? 0 : mediaStore.destroy([old])))
      .catch(() => { /* best effort: a leftover file is harmless */ });
  }

  return { avatar: result.url, user };
}

// Recent-history list size for each skill — feeds both the profile.html
// "recent activity" list and the band-trend chart, which wants more than a
// handful of points to be a meaningful trend. The average/total below are
// computed separately via aggregation over the WHOLE history, not this
// bounded list, so bumping this only affects chart resolution, never accuracy.
// Depth of the per-skill history list returned by GET /api/user/stats.
// Feeds profile.html's history tables (collapsed to the most recent few,
// "Xem thêm" reveals the rest) + its band-trend chart. Bumped 30 -> 60 so
// a moderately active student can actually scroll back through a term's
// worth of attempts from their profile; the per-skill pages still hold the
// fully-paginated history beyond this.
const STATS_HISTORY_LIMIT = 60;

async function getStats(userId) {
  // Cửa hàng lửa: a Khiên Băng covers a missed day and yesterday's Búa Hi
  // Vọng bet is settled BEFORE the user is read below, so resetIfStale()
  // and the returned streak both see the outcome.
  await coverMissedDaysWithShields(User, userId).catch(() => 0);
  await shopService.settleHopeHammer(userId).catch(() => null);
  const [
    readingAttempts,
    listeningAttempts,
    writingAttempts,
    speakingAttempts,
    readingAgg,
    listeningAgg,
    writingAgg,
    writingTotal,
    speakingAgg,
    user
  ] = await Promise.all([
    TestAttempt.find({ userId, status: 'completed' })
      .select('bandScore createdAt')
      .sort({ createdAt: -1 })
      .limit(STATS_HISTORY_LIMIT)
      .lean(),
    ListeningAttempt.find({ userId, status: 'completed' })
      .select('bandScore createdAt')
      .sort({ createdAt: -1 })
      .limit(STATS_HISTORY_LIMIT)
      .lean(),
    WritingAttempt.find({ userId, ...COUNTABLE_ATTEMPT })
      .select('wordCount1 wordCount2 timeTaken createdAt grading.overallBand')
      .sort({ createdAt: -1 })
      .limit(STATS_HISTORY_LIMIT)
      .lean(),
    SpeakingAttempt.find({ userId, status: 'analyzed', ...NOT_HELD_SPEAKING })
      .select('aiFeedback.overallBand createdAt')
      .sort({ createdAt: -1 })
      .limit(STATS_HISTORY_LIMIT)
      .lean(),
    // Average/total computed over the FULL history via aggregation, not the
    // bounded .find() above — a long-history student's average used to
    // silently only reflect their most recent 10 attempts.
    TestAttempt.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), status: 'completed' } },
      { $group: { _id: null, avg: { $avg: '$bandScore' }, count: { $sum: 1 } } },
    ]),
    ListeningAttempt.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), status: 'completed' } },
      { $group: { _id: null, avg: { $avg: '$bandScore' }, count: { $sum: 1 } } },
    ]),
    // Same "only teacher-confirmed bands count" rule as before, expressed as
    // a $match instead of a post-fetch .filter().
    WritingAttempt.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), 'grading.overallBand': { $ne: null } } },
      { $group: { _id: null, avg: { $avg: '$grading.overallBand' }, count: { $sum: 1 } } },
    ]),
    // Writing's total is deliberately every submission (graded or still
    // pending review) — unlike the average above, which only makes sense
    // over graded attempts. Badges like "Cây viết" (>=3 bài Writing) and the
    // peer-profile count should reflect submissions made, not just how many
    // a teacher has gotten to grading yet.
    WritingAttempt.countDocuments({ userId, ...COUNTABLE_ATTEMPT }),
    SpeakingAttempt.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), status: 'analyzed', ...NOT_HELD_SPEAKING } },
      { $group: { _id: null, avg: { $avg: '$aiFeedback.overallBand' }, count: { $sum: 1 } } },
    ]),
    // NOT leaned: resetIfStale()/save() below need a real Mongoose document.
    User.findById(userId).select('learningStreak previousStreak lastActivityDate totalStudyMinutes streakHammers streakLostAt')
  ]);

  // Reset streak nếu học sinh bỏ lỡ >= 2 ngày, để hiển thị đúng khi mở trang.
  //
  // This used to be a plain `user.save()` (fire-and-forget, unawaited), which
  // raced with a concurrent updateStreak() write (vocabBookService, e.g. the
  // student opens this page right as a qualifying study session finishes
  // elsewhere): whichever save landed in Mongo LAST won, and if the stale
  // reset landed after the study session's write, it silently stomped the
  // just-earned streak back to 0 — "I studied today but my streak reset"
  // reports were this. Guard the write with the exact lastActivityDate we
  // read: it only applies if nothing else has advanced it since (i.e.
  // nobody studied in between). If the guard fails, re-fetch instead of
  // trusting our now-stale in-memory reset.
  const wasReset = user.resetIfStale();
  if (wasReset) {
    const result = await User.updateOne(
      { _id: userId, lastActivityDate: user.lastActivityDate },
      { $set: { learningStreak: user.learningStreak, previousStreak: user.previousStreak, streakLostAt: user.streakLostAt } }
    );
    if (result.modifiedCount !== 1) {
      const fresh = await User.findById(userId).select('learningStreak previousStreak lastActivityDate streakHammers streakLostAt');
      if (fresh) {
        user.learningStreak = fresh.learningStreak;
        user.previousStreak = fresh.previousStreak;
        user.lastActivityDate = fresh.lastActivityDate;
        user.streakLostAt = fresh.streakLostAt;
      }
    }
  }

  // Note: "only teacher-confirmed bands count" for the writing AVERAGE
  // (grading.overallBand) — an AI-only grade (aiGrading, gradingStatus
  // 'pending'/'ai_done') isn't treated as a real score anywhere else in the
  // app either (see routes/admin/stats.js's recent-attempts: `bandScore:
  // h.grading?.overallBand ?? null`), so an attempt awaiting review is
  // excluded from the average — enforced by writingAgg's $match above
  // instead of a post-fetch .filter(). writingTotal deliberately counts
  // every submission regardless of grading status (see its query above).
  const avgReading   = readingAgg[0]   ? readingAgg[0].avg.toFixed(1)   : null;
  const avgListening = listeningAgg[0] ? listeningAgg[0].avg.toFixed(1) : null;
  const avgWriting   = writingAgg[0]   ? writingAgg[0].avg.toFixed(1)   : null;
  const avgSpeaking  = speakingAgg[0]  ? speakingAgg[0].avg.toFixed(1)  : null;

  return {
    streak: user.learningStreak || 0,
    previousStreak: user.previousStreak || 0,
    lastActivity: user.lastActivityDate,
    totalStudyMinutes: user.totalStudyMinutes || 0,
    streakHammers: user.streakHammers || 0,
    canUseHammer: user.canUseHammer(),
    reading: { total: readingAgg[0] ? readingAgg[0].count : 0, avgBand: avgReading, history: readingAttempts },
    listening: { total: listeningAgg[0] ? listeningAgg[0].count : 0, avgBand: avgListening, history: listeningAttempts },
    writing: { total: writingTotal, avgBand: avgWriting, history: writingAttempts },
    speaking: { total: speakingAgg[0] ? speakingAgg[0].count : 0, avgBand: avgSpeaking, history: speakingAttempts }
  };
}

// Daily activity counts (Reading/Listening/Writing/Speaking attempts +
// vocab practice merged) for the last `days` days — powers the streak
// heatmap on profile.html and the weekly-progress banner on dashboard.html.
async function getActivityHeatmap(userId, days = 365) {
  const uid = new mongoose.Types.ObjectId(userId);
  // Midnight in Vietnam `days` days ago (todayVNDate = today's VN date at
  // 00:00 UTC, so -7h = 00:00 VN). setHours() used the server's own clock
  // (UTC on Render): the oldest day only counted from 07:00 VN.
  const since = new Date(todayVNDate().getTime() - days * 86400000 - 7 * 3600000);

  // timezone: '+07:00' — bucket by Vietnam calendar day, same convention as
  // effectiveStreak() in routes/admin/_shared.js. Without it, Mongo groups by
  // UTC day, so anything studied 00:00–07:00 VN time lands on the wrong date.
  const byDay = { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: '+07:00' } }, count: { $sum: 1 } } };
  // VocabActivity is already one pre-aggregated doc per (user, day) — count
  // real study actions (wordsStudied/wordsAdded), not viewCount, so merely
  // opening the vocab page doesn't light up the calendar (matches what
  // actually drives learningStreak — see vocabBookService.completePractice).
  const vocabByDay = {
    $group: {
      _id: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: '+07:00' } },
      count: { $sum: { $add: ['$wordsStudied', '$wordsAdded'] } }
    }
  };

  const [reading, listening, writing, speaking, vocab] = await Promise.all([
    TestAttempt.aggregate([{ $match: { userId: uid, status: 'completed', createdAt: { $gte: since } } }, byDay]),
    ListeningAttempt.aggregate([{ $match: { userId: uid, status: 'completed', createdAt: { $gte: since } } }, byDay]),
    // COUNTABLE_ATTEMPT: Test Simulation writes a placeholder row the moment a
    // Writing test is OPENED — merely opening one used to light up the day.
    WritingAttempt.aggregate([{ $match: { userId: uid, ...COUNTABLE_ATTEMPT, createdAt: { $gte: since } } }, byDay]),
    SpeakingAttempt.aggregate([{ $match: { userId: uid, createdAt: { $gte: since } } }, byDay]),
    VocabActivity.aggregate([{ $match: { userId: uid, date: { $gte: since } } }, vocabByDay])
  ]);

  const counts = {};
  for (const arr of [reading, listening, writing, speaking, vocab]) {
    for (const { _id, count } of arr) {
      if (count > 0) counts[_id] = (counts[_id] || 0) + count;
    }
  }
  return Object.entries(counts)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Top N students by current streak, for the student-facing leaderboard
// widget. Uses effectiveStreak() (read-only) rather than the raw
// learningStreak field — that field only gets zeroed lazily by
// resetIfStale() whenever a student happens to load /user/stats, so a
// student who lost their streak days ago but hasn't opened the app since
// would otherwise still show their old count here.
// Every student/teacher with a live streak, longest first.
//
// Each row also carries its Cửa hàng lửa decorations (shopService.boardDecor:
// linh thú, crown, Áo Tàng Hình, cake). A cloaked student's number is
// blanked out here, server-side — for everyone but themselves (`viewerId`)
// — so it can't be read back out of the response either.
async function rankedStreaks(viewerId) {
  await shopService.settleAllHopeHammers().catch(() => 0);
  const [candidates, viewer] = await Promise.all([
    // Banned accounts stay off the board (and so out of 🎂 / 🔍 / ⚔️ reach),
    // same as the gift / duel recipient search.
    User.find({ role: { $in: FLAME_ROLES }, learningStreak: { $gt: 0 }, isBanned: { $ne: true } })
      .select(`firstName lastName username avatar learningStreak lastActivityDate shopItems ${shopService.DECOR_FIELDS}`)
      .lean(),
    viewerId ? User.findById(viewerId).select('activePet').lean() : null,
  ]);
  // Mắt Cáo (Cáo Lửa, Hồ Ly Cửu Vĩ out walking): the viewer sees through
  // every Áo Tàng Hình — the row keeps its number, flagged `revealed`.
  const seeHidden = !!(viewer && (petPower(viewer.activePet) || {}).seeHidden);

  return candidates
    .map(u => ({
      _id: u._id,
      name: (`${u.firstName || ''} ${u.lastName || ''}`.trim()) || u.username,
      avatar: u.avatar || '',
      streak: effectiveStreak(u.learningStreak, u.lastActivityDate, u.shopItems && u.shopItems.iceShield),
      ...shopService.boardDecor(u),
    }))
    .filter(u => u.streak > 0)
    .sort((a, b) => b.streak - a.streak)
    .map(u => {
      if (!u.hidden || String(u._id) === String(viewerId)) return u;
      return seeHidden ? { ...u, revealed: true } : { ...u, streak: null };
    });
}

async function getStreakLeaderboard(limit = 10, viewerId = null) {
  return (await rankedStreaks(viewerId)).slice(0, limit);
}

// Top `limit` plus the caller's own standing (BXH vocab page), so a
// student outside the top 10 still sees their rank and the gap to the
// next place. `me` is null for admins — they never appear on the board
// (teachers do: isFlameRole).
async function getStreakStanding(userId, limit = 10) {
  const all = await rankedStreaks(userId);
  const leaderboard = all.slice(0, limit);
  const total = all.length; // whole board size — drives the page's "Xem thêm"
  const user = await User.findById(userId).select(`role ${shopService.DECOR_FIELDS}`).lean();
  if (!user || !isFlameRole(user.role)) return { leaderboard, total, me: null };
  const decor = shopService.boardDecor(user);
  const idx = all.findIndex(u => String(u._id) === String(userId));
  if (idx === -1) return { leaderboard, total, me: { rank: null, streak: 0, total, ...decor } };
  // Streak of the next place up (first entry with a strictly longer
  // streak) — unknown when that student is wearing an Áo Tàng Hình.
  const above = all.slice(0, idx).reverse().find(u => u.streak === null || u.streak > all[idx].streak);
  return {
    leaderboard,
    total,
    me: {
      rank: idx + 1,
      streak: all[idx].streak,
      total,
      nextStreak: (above && above.streak) || null,
      ...decor,
    },
  };
}

// Búa Daniel: spend 1 hammer to restore the streak lost within the last 3
// days. NOT leaned — useHammerToRestore()/save() need a real document.
async function useHammer(userId) {
  const user = await User.findById(userId).select('learningStreak previousStreak streakLostAt streakHammers');
  if (!user) return { status: 'not_eligible' };
  const restored = user.useHammerToRestore();
  if (!restored) return { status: 'not_eligible' };
  await user.save();
  return { status: 'ok', streak: user.learningStreak, streakHammers: user.streakHammers };
}

module.exports = { getProfile, updateProfile, validateProfileInput, changePassword, uploadAvatar, getStats, getActivityHeatmap, getStreakLeaderboard, getStreakStanding, useHammer };
