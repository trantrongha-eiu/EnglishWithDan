'use strict';

// 📊 Báo cáo tuần (user request 2026-12-15) — every Sunday 19:00 (VN) each
// student who studied this week or is in a running class gets a summary of
// the week in Hộp thư (also pushed to their phone, models/Message.js), and
// their linked phụ huynh get the same figures (parent page bell + email,
// parentNotifyService). cron/weeklyReport.js.
//
//   time        OnlineSession minutes, days with practice
//   roadmap     Lộ trình blocks done / due (roadmapService.weekReview)
//   vocab       class daily vocab: days with every session done
//   practice    runs per category (roadmapService.activityByDay)
//   bands       Reading / Listening full tests, Writing (teacher-confirmed),
//               Speaking (AI) graded this week
//   homework    overdue / still open
//
// Sent once per student per week (Message lookup / ParentNotification key).
const mongoose = require('mongoose');
const Message = require('../models/Message');
const User = require('../models/User');
const ClassEnrollment = require('../models/ClassEnrollment');
const ClassGroup = require('../models/ClassGroup');
const roadmapService = require('./roadmapService');
const { CATEGORIES, CATEGORY_META } = require('../constants/roadmap');
const logger = require('../utils/logger');

const VN_OFFSET = 7 * 3600 * 1000;
const DAY = 864e5;
const vnDate = (t = Date.now()) => new Date(t + VN_OFFSET).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
const instant = (d) => new Date(new Date(`${d}T00:00:00Z`).getTime() - VN_OFFSET); // VN midnight
const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const nameOf = (u) => [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || '';
const oid = (id) => new mongoose.Types.ObjectId(String(id));

function subjectFor(weekStart) {
  return `📊 Báo cáo tuần ${dm(weekStart)} – ${dm(addDays(weekStart, 6))}`;
}

function model(name) {
  try { return mongoose.model(name); } catch { return require(`../models/${name}`); }
}

async function onlineMinutes(userId, from, to) {
  const [r] = await model('OnlineSession').aggregate([
    { $match: { userId: oid(userId), day: { $gte: from, $lte: to } } },
    { $group: { _id: null, s: { $sum: '$activeSeconds' } } },
  ]).catch(() => []);
  return Math.round((r?.s || 0) / 60);
}

const round1 = (n) => Math.round(n * 10) / 10;
const avg = (xs) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
// IELTS band shown to .5 (an average of several tests)
const band = (x) => (x == null ? null : Math.round(x * 2) / 2);

async function bandsOf(userId, from, to) {
  const uid = oid(userId);
  const [rd, ls, wr, sp] = await Promise.all([
    model('TestAttempt').find({ userId: uid, status: { $in: ['completed', 'timeout'] }, endTime: { $gte: from, $lt: to }, bandScore: { $gt: 0 } }).select('bandScore').lean(),
    model('ListeningAttempt').find({ userId: uid, status: { $in: ['completed', 'timeout'] }, submittedAt: { $gte: from, $lt: to }, bandScore: { $gt: 0 } }).select('bandScore').lean(),
    model('WritingAttempt').find({ userId: uid, gradingStatus: 'confirmed', 'grading.confirmedAt': { $gte: from, $lt: to }, 'grading.overallBand': { $gt: 0 } }).select('grading.overallBand').lean(),
    model('SpeakingAttempt').find({ userId: uid, createdAt: { $gte: from, $lt: to }, 'aiFeedback.overallBand': { $gt: 0 }, ...require('../utils/speakingHeld').NOT_HELD }).select('aiFeedback.overallBand teacherReview.band').lean(),
  ].map((p) => p.catch(() => [])));
  const pack = (xs) => (xs.length ? { band: band(avg(xs)), n: xs.length } : null);
  return {
    reading: pack(rd.map((a) => a.bandScore)),
    listening: pack(ls.map((a) => a.bandScore)),
    writing: pack(wr.map((a) => a.grading.overallBand)),
    speaking: pack(sp.map((a) => a.teacherReview?.band || a.aiFeedback.overallBand)),
  };
}

async function vocabDays(user, weekStart, weekEnd) {
  const vocabDaily = require('./vocabDailyService');
  const settings = await vocabDaily.getSettings();
  const state = await vocabDaily.dailyState(user, settings);
  if (!state.required) return null;
  const rows = await model('VocabDailySession').aggregate([
    { $match: { userId: oid(user._id), studyDate: { $gte: weekStart, $lt: weekEnd }, counted: true, status: 'completed' } },
    { $group: { _id: '$studyDate', n: { $sum: 1 } } },
  ]);
  const today = vnDate();
  const due = Math.max(0, Math.min(7, Math.round((instant(today < weekEnd ? addDays(today, 1) : weekEnd) - instant(weekStart)) / DAY)));
  return { full: rows.filter((r) => r.n >= settings.sessionsPerDay).length, due };
}

async function homeworkOf(userId) {
  const { assignments } = await require('./assignmentService').getStudentAssignments(userId, new Date(), { readOnly: true });
  return {
    overdue: assignments.filter((a) => a.status === 'overdue').length,
    open: assignments.filter((a) => a.status !== 'completed' && a.status !== 'overdue').length,
  };
}

// The figures for one student and one week (Monday YYYY-MM-DD)
async function build(user, weekStart) {
  const weekEnd = addDays(weekStart, 7);
  const from = instant(weekStart);
  const to = instant(weekEnd);
  const safe = (p, fallback = null) => p.catch((err) => {
    logger.error('weekly-report', 'part failed', { userId: String(user._id), errorMessage: err.message });
    return fallback;
  });
  const [activity, minutes, review, bands, vocab, homework] = await Promise.all([
    safe(roadmapService.activityByDay(user._id, weekStart, weekEnd), {}),
    safe(onlineMinutes(user._id, weekStart, addDays(weekStart, 6)), 0),
    safe(roadmapService.weekReview(user, { week: weekStart }).then((r) => r.review)),
    safe(bandsOf(user._id, from, to), {}),
    safe(vocabDays(user, weekStart, weekEnd)),
    safe(homeworkOf(user._id)),
  ]);
  const practice = Object.fromEntries(CATEGORIES.map((k) => [k, Object.values(activity).reduce((s, d) => s + (d[k] || 0), 0)]));
  const activeDays = Object.values(activity).filter((d) => Object.values(d).some((n) => n > 0)).length;
  return {
    weekStart, weekEnd: addDays(weekStart, 6),
    minutes, activeDays, practice, bands, vocab, homework,
    roadmap: review && review.summary ? { done: review.finished ? review.summary.done : review.summary.doneSoFar, due: review.finished ? review.summary.blocks : review.summary.dueSoFar, rate: review.rate } : null,
  };
}

function hm(min) {
  if (!min) return '0 phút';
  const h = Math.floor(min / 60);
  return h ? `${h} giờ${min % 60 ? ` ${min % 60} phút` : ''}` : `${min} phút`;
}

// Plain text (Hộp thư + parent page + email) — `forParent` says "con"
function text(r, { forParent = false } = {}) {
  const who = forParent ? 'Con' : 'Em';
  const lines = [];
  lines.push(`⏱ Thời gian học trên web: ${hm(r.minutes)} · có luyện tập ${r.activeDays}/7 ngày`);
  if (r.roadmap && r.roadmap.due) lines.push(`🗺️ Lộ trình: xong ${r.roadmap.done}/${r.roadmap.due} buổi (${r.roadmap.rate}%)`);
  if (r.vocab && r.vocab.due) lines.push(`📚 Từ vựng bắt buộc của lớp: đủ phiên ${r.vocab.full}/${r.vocab.due} ngày`);
  const done = CATEGORIES.filter((k) => r.practice[k] > 0).map((k) => `${CATEGORY_META[k].label} ${r.practice[k]}`);
  lines.push(`✏️ Đã luyện: ${done.length ? done.join(' · ') : 'chưa có bài nào'}`);
  const b = ['reading', 'listening', 'writing', 'speaking']
    .filter((k) => r.bands[k]).map((k) => `${CATEGORY_META[k].label} ${r.bands[k].band.toFixed(1)}${r.bands[k].n > 1 ? ` (${r.bands[k].n} bài)` : ''}`);
  if (b.length) lines.push(`🎯 Band trong tuần: ${b.join(' · ')}`);
  if (r.homework && (r.homework.overdue || r.homework.open)) {
    lines.push(`📌 Bài tập: ${[r.homework.overdue ? `${r.homework.overdue} bài quá hạn` : '', r.homework.open ? `${r.homework.open} bài đang làm` : ''].filter(Boolean).join(', ')}`);
  }
  // one plain-language comment
  let note;
  if (r.activeDays >= 5) note = `🏆 ${who} học rất đều — ${r.activeDays}/7 ngày có luyện tập. Giữ vững nhé!`;
  else if (r.activeDays >= 3) note = `👍 ${who} học khá đều (${r.activeDays}/7 ngày). Cố thêm 1–2 ngày nữa là tuyệt.`;
  else if (r.activeDays >= 1) note = `⚠️ ${who} mới luyện tập ${r.activeDays}/7 ngày — tuần tới cần đều hơn, mỗi ngày một chút.`;
  else note = `❗ Cả tuần ${forParent ? 'con' : 'em'} chưa luyện tập trên web.`;
  if (r.homework?.overdue) note += ` Còn ${r.homework.overdue} bài tập quá hạn cần làm bù.`;
  lines.push('', note);
  return lines.join('\n');
}

// Students the report is for: in a running class, or practised this week
async function recipients(weekStart) {
  const classes = await ClassGroup.find({ status: 'active' }).select('_id').lean();
  const ens = await ClassEnrollment.find({
    classId: { $in: classes.map((c) => c._id) }, removedAt: null, status: { $nin: ['completed', 'dropped'] },
  }).distinct('studentId');
  const online = await model('OnlineSession').distinct('userId', { day: { $gte: weekStart, $lte: addDays(weekStart, 6) } }).catch(() => []);
  const ids = [...new Set([...ens, ...online].map(String))];
  return User.find({ _id: { $in: ids }, role: 'student', isBanned: { $ne: true } }).lean();
}

// Sends one student's report (once per week). Returns { student, parents }.
async function sendFor(user, weekStart, sender) {
  const subject = subjectFor(weekStart);
  const out = { student: false, parents: 0 };
  const already = await Message.exists({ toId: user._id, subject, type: 'reminder' });
  const r = await build(user, weekStart);
  if (!already) {
    await Message.create({
      fromId: sender._id, fromName: 'EnglishWithDan', toId: user._id, subject, type: 'reminder',
      body: `Chào ${user.firstName || nameOf(user)}, đây là kết quả tuần này của em:\n\n${text(r)}\n\nChúc em tuần mới học tốt! 💪`,
    });
    out.student = true;
  }
  out.parents = await require('./parentNotifyService').notify(user._id, [{
    kind: 'weekly_report', key: `weekly:${weekStart}`,
    title: `📊 Báo cáo tuần của ${nameOf(user)} (${dm(weekStart)} – ${dm(addDays(weekStart, 6))})`,
    body: text(r, { forParent: true }),
  }]);
  return out;
}

// The week a Sunday-evening run is about: this week (Mon … today)
function currentWeekStart(now = Date.now()) {
  const today = vnDate(now);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDays(today, -(dow === 0 ? 6 : dow - 1));
}

async function runWeek(weekStart = currentWeekStart()) {
  const sender = await User.findOne({ role: 'admin' }).select('_id').lean();
  if (!sender) return { students: 0, parents: 0 };
  const users = await recipients(weekStart);
  let students = 0, parents = 0;
  for (const u of users) {
    try {
      const r = await sendFor(u, weekStart, sender);
      if (r.student) students += 1;
      parents += r.parents;
    } catch (err) {
      logger.error('weekly-report', 'student failed', { userId: String(u._id), errorMessage: err.message });
    }
  }
  return { students, parents, total: users.length };
}

module.exports = { build, text, sendFor, runWeek, recipients, currentWeekStart, subjectFor };
