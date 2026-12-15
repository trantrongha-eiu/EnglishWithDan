'use strict';

// 🔔 "Cần nhắc hôm nay" (admin /remind-today, user request 2026-12-15): one
// list of the teacher's students who need a nudge today, each with WHY —
//
//   vocab          the class's daily vocab session is owed right now
//                  (vocabDailyService.gateFor: the skill pages are locked)
//   hw_overdue     homework past its deadline, not done
//   hw_today       homework due today, not done yet
//   roadmap_none   no Lộ trình yet (practice pages stay locked without one)
//   roadmap_missed ≥ 2 roadmap blocks missed this week
//   inactive       not on the site for ≥ 3 days
//
// …and one button that sends each picked student a Hộp thư message listing
// their own reasons (+ the teacher's note). New messages are also pushed to
// the student's phone (models/Message.js → pushService).
//
// A teacher sees the active classes they run; an admin every active class.
// Heavy per student (homework is recomputed from the attempt history), so it
// is computed on demand only, a few students at a time.
const mongoose = require('mongoose');
const ClassGroup = require('../models/ClassGroup');
const ClassEnrollment = require('../models/ClassEnrollment');
const Message = require('../models/Message');
const User = require('../models/User');
const { hasFullAccess } = require('../utils/plan');

const VN_OFFSET = 7 * 3600 * 1000;
const DAY = 864e5;
const INACTIVE_DAYS = 3;
const MISSED_MIN = 2;
const CONCURRENCY = 4;
const SEND_MAX = 100;
const REMIND_SUBJECT = '⏰ Nhắc học hôm nay';

const vnDate = (t = Date.now()) => new Date(new Date(t).getTime() + VN_OFFSET).toISOString().slice(0, 10);
const vnDayStart = (t = Date.now()) => Math.floor((t + VN_OFFSET) / DAY) * DAY - VN_OFFSET;

const REASONS = {
  vocab:          { label: 'Chưa học từ vựng', tone: 'red' },
  hw_overdue:     { label: 'Bài tập quá hạn', tone: 'red' },
  hw_today:       { label: 'Bài tập hạn hôm nay', tone: 'orange' },
  roadmap_none:   { label: 'Chưa lập lộ trình', tone: 'orange' },
  roadmap_missed: { label: 'Lỡ buổi lộ trình', tone: 'orange' },
  inactive:       { label: 'Lâu không vào web', tone: 'gray' },
};

function badInput(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

const nameOf = (u) => [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || '';

// The active classes this staff member may look at
async function classesFor(actor) {
  const q = { status: 'active' };
  if (actor.role !== 'admin') q.teacherId = actor._id;
  return ClassGroup.find(q).select('name teacherId').sort({ name: 1 }).lean();
}

// { userId → [classNames] } for students of these classes (current enrollments)
async function rosterOf(classes) {
  const byId = new Map(classes.map((c) => [String(c._id), c.name]));
  const ens = await ClassEnrollment.find({
    classId: { $in: classes.map((c) => c._id) }, removedAt: null, status: { $nin: ['completed', 'dropped'] },
  }).select('classId studentId').lean();
  const out = new Map();
  for (const e of ens) {
    const k = String(e.studentId);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(byId.get(String(e.classId)));
  }
  return out;
}

// One student's reasons (pure-ish: every source best-effort — a failure in
// one never hides the others)
async function reasonsFor(user, now = Date.now()) {
  const reasons = [];
  const add = (key, detail, extra = {}) => reasons.push({ key, ...REASONS[key], detail, ...extra });
  const full = hasFullAccess(user);

  if (full) {
    try {
      const gate = await require('./vocabDailyService').gateFor(user, now);
      if (gate.locked) add('vocab', `Phiên ${gate.completed + 1}/${gate.need} hôm nay`);
    } catch { /* skip */ }
  }

  try {
    const { assignments } = await require('./assignmentService').getStudentAssignments(user._id, new Date(now), { readOnly: true });
    const overdue = assignments.filter((a) => a.status === 'overdue');
    const today = vnDate(now);
    const dueToday = assignments.filter((a) => a.status !== 'completed' && a.status !== 'overdue'
      && a.deadline && vnDate(new Date(a.deadline).getTime()) === today);
    if (overdue.length) add('hw_overdue', overdue.slice(0, 3).map((a) => a.title).join(' · ') + (overdue.length > 3 ? '…' : ''), { count: overdue.length });
    if (dueToday.length) add('hw_today', dueToday.slice(0, 3).map((a) => a.title).join(' · '), { count: dueToday.length });
  } catch { /* skip */ }

  if (full) {
    try {
      const rm = require('./roadmapService');
      const st = await rm.status(user);
      if (!st.setupDone) add('roadmap_none', 'Các trang luyện tập đang khoá');
      else {
        const t = await rm.getToday(user);
        const missed = t.week?.missed || 0;
        if (missed >= MISSED_MIN) add('roadmap_missed', `${missed} buổi tuần này`, { count: missed });
      }
    } catch { /* skip */ }
  }

  const seen = user.lastSeen ? new Date(user.lastSeen).getTime() : null;
  if (!seen || now - seen >= INACTIVE_DAYS * DAY) {
    const days = seen ? Math.floor((now - seen) / DAY) : null;
    add('inactive', days == null ? 'Chưa vào web lần nào' : `${days} ngày chưa vào`, { days });
  }
  return reasons;
}

// Students reminded today (by anyone), with the time
async function remindedToday(userIds, now = Date.now()) {
  const rows = await Message.find({
    toId: { $in: userIds }, type: 'reminder', subject: REMIND_SUBJECT, createdAt: { $gte: new Date(vnDayStart(now)) },
  }).select('toId createdAt fromName').sort({ createdAt: 1 }).lean();
  const out = new Map();
  for (const r of rows) out.set(String(r.toId), { at: r.createdAt, by: r.fromName });
  return out;
}

async function pool(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return out;
}

// GET — { classes, students: [{ id, name, username, classes, lastSeen, reasons, reminded }], counts }
async function list(actor, { classId } = {}, now = Date.now()) {
  const all = await classesFor(actor);
  if (classId && !mongoose.isValidObjectId(classId)) throw badInput('Lớp không hợp lệ');
  const classes = classId ? all.filter((c) => String(c._id) === String(classId)) : all;
  if (classId && !classes.length) throw badInput('Bạn không phụ trách lớp này', 403);
  const roster = await rosterOf(classes);
  const users = await User.find({ _id: { $in: [...roster.keys()] }, role: 'student', isBanned: { $ne: true } }).lean();
  const reasons = await pool(users, (u) => reasonsFor(u, now));
  const reminded = await remindedToday(users.map((u) => u._id), now);
  const students = users.map((u, i) => ({
    id: String(u._id), name: nameOf(u), username: u.username, avatar: u.avatar || '',
    classes: roster.get(String(u._id)) || [], lastSeen: u.lastSeen || null,
    reasons: reasons[i], reminded: reminded.get(String(u._id)) || null,
  }))
    .filter((s) => s.reasons.length)
    .sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name, 'vi'));
  const counts = Object.fromEntries(Object.keys(REASONS).map((k) => [k, students.filter((s) => s.reasons.some((r) => r.key === k)).length]));
  return {
    classes: all.map((c) => ({ id: String(c._id), name: c.name })),
    students, counts, total: roster.size, reasons: REASONS,
  };
}

const LINE = {
  vocab: (r) => `📚 Học phiên từ vựng hôm nay (${r.detail}) — các bài Reading/Listening/Writing/Speaking đang khoá tới khi học xong: /app/vocab-daily`,
  hw_overdue: (r) => `⏰ ${r.count} bài tập đã quá hạn: ${r.detail} — làm bù ở Lớp học: /app/classroom`,
  hw_today: (r) => `📌 Hạn hôm nay: ${r.detail} — /app/classroom`,
  roadmap_none: () => '🗺️ Lập lộ trình học (1–2 phút) để mở các trang luyện tập: /app/lo-trinh',
  roadmap_missed: (r) => `🗺️ Tuần này em lỡ ${r.count} buổi lộ trình — học bù hoặc dời buổi cho vừa sức: /app/lo-trinh`,
  inactive: (r) => (r.days == null ? '👋 Em chưa vào web lần nào — vào học ngay hôm nay nhé!' : `👋 Đã ${r.days} ngày em chưa vào web — quay lại học đều nhé!`),
};

function messageBody(name, reasons, note) {
  const lines = reasons.map((r) => `• ${LINE[r.key](r)}`);
  return [
    `Chào ${name || 'em'},`,
    '',
    'Hôm nay em còn mấy việc cần làm:',
    ...lines,
    ...(note ? ['', note] : []),
    '',
    'Cố lên nhé! 💪',
  ].join('\n');
}

// POST — send the reminder to these students (each their own reasons,
// recomputed now). Only students of classes the actor may see.
async function send(actor, { studentIds, note } = {}, now = Date.now()) {
  const ids = [...new Set((Array.isArray(studentIds) ? studentIds : []).map(String))].filter((id) => mongoose.isValidObjectId(id));
  if (!ids.length) throw badInput('Chưa chọn học sinh nào');
  if (ids.length > SEND_MAX) throw badInput(`Tối đa ${SEND_MAX} học sinh mỗi lần`);
  const text = String(note || '').trim();
  if (text.length > 500) throw badInput('Lời nhắn tối đa 500 ký tự');
  const roster = await rosterOf(await classesFor(actor));
  const mine = ids.filter((id) => roster.has(id));
  if (mine.length !== ids.length) throw badInput('Có học sinh không thuộc lớp bạn phụ trách', 403);
  const users = await User.find({ _id: { $in: mine }, role: 'student' }).lean();
  const reasons = await pool(users, (u) => reasonsFor(u, now));
  const fromName = nameOf(actor) || 'Giáo viên';
  const docs = [];
  const skipped = [];
  users.forEach((u, i) => {
    if (!reasons[i].length) { skipped.push(String(u._id)); return; }
    docs.push({
      fromId: actor._id, fromName, toId: u._id, subject: REMIND_SUBJECT,
      body: messageBody(u.firstName || nameOf(u), reasons[i], text), type: 'reminder',
    });
  });
  if (docs.length) await Message.insertMany(docs);
  return { sent: docs.length, skipped: skipped.length };
}

module.exports = { list, send, reasonsFor, messageBody, REASONS, REMIND_SUBJECT };
