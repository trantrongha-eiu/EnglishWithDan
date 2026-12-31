'use strict';

// Teacher class-management + attendance. See the approved plan and
// services/classAttendanceService.js for the attendance math. Authorization
// model: staffOnly (teacher|admin) on every route, then loadOwnedClass —
// a teacher may only touch a class whose teacherId is their own id; an
// admin bypasses that check. Students only reach the /my/* read routes.

const mongoose = require('mongoose');
const ClassGroup = require('../models/ClassGroup');
const ClassEnrollment = require('../models/ClassEnrollment');
const ClassSession = require('../models/ClassSession');
const AttendanceRecord = require('../models/AttendanceRecord');
const AttendanceCheckIn = require('../models/AttendanceCheckIn');
const User = require('../models/User');
const svc = require('../services/classAttendanceService');
const assignmentService = require('../services/assignmentService');
const classMessageService = require('../services/classMessageService');
const { staffOnly, loadOwnedClass, displayName: studentName } = require('../middleware/classAccess');
const logger = require('../utils/logger');
const { computeClassProgress, classSchedule, vnTodayKey } = require('../utils/classProgress');
const { autoMarkDueSessions } = require('../services/classAutoAttendanceService');
const ParentLink = require('../models/ParentLink');
const { LEVEL_KEYS } = require('../utils/levelVocabBooks');
const parentNotifyService = require('../services/parentNotifyService');

// Lazy "tới giờ học → tự điểm danh có mặt" on reads, on top of the 5-minute
// cron — the server may have been asleep at class time. Never blocks a read.
function autoMark(classIds) {
  return autoMarkDueSessions({ classIds }).catch((e) => logger.error('cron', 'AutoAttendance (lazy) failed', { errorMessage: e.message }));
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
function cleanTime(v) {
  const t = String(v || '').trim();
  return TIME_RE.test(t) ? t : '';
}

const PROGRESS_SESSION_FIELDS = 'classId sessionNumber date topic type status startTime autoMarkedAt';

// classId → [sessions] for computeClassProgress, one query for many classes.
async function sessionsByClass(classIds) {
  const rows = await ClassSession.find({ classId: { $in: classIds } }).select(PROGRESS_SESSION_FIELDS).lean();
  const map = new Map();
  for (const s of rows) {
    const k = String(s.classId);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(s);
  }
  return map;
}

const ATT_STATUSES = ['present', 'absent', 'excused', 'late'];
const MANUAL_ENROLLMENT_STATUSES = ['active', 'completed', 'dropped'];

// Session dates are stored as UTC midnight of the VIETNAM school day (see
// generateSessions / utils/classProgress.js), so "today" has to be the
// Vietnam calendar day expressed the same way. The previous UTC-day version
// still lagged by a day between 00:00–07:00 ICT: today's session (D 00:00Z)
// sat after the UTC "end of today" ((D-1) 23:59Z), so a teacher got "chưa thể
// điểm danh cho buổi học trong tương lai" and the student check-in found no
// session for today.
function vnDayRange(now = new Date()) {
  const key = vnTodayKey(now);
  return { start: new Date(`${key}T00:00:00.000Z`), end: new Date(`${key}T23:59:59.999Z`) };
}

function endOfToday() {
  return vnDayRange().end;
}

// ── middleware ──────────────────────────────────────────────────────────
// staffOnly + loadOwnedClass now live in middleware/classAccess.js (shared
// with the assignments feature); re-exported below so routes/classAttendance.js
// keeps referencing them as c.staffOnly / c.loadOwnedClass.

async function loadSession(req, res, next) {
  try {
    const s = await ClassSession.findOne({ _id: req.params.sessionId, classId: req.classGroup._id });
    if (!s) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    req.classSession = s;
    next();
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
}

// ── validation helpers ─────────────────────────────────────────────────

function sanitizePolicy(input = {}, base = {}) {
  const out = { ...base };
  // A non-numeric value ("abc") used to become NaN → Math.max(…, NaN) = NaN
  // → a CastError 500 on save; treat it as "not given" instead.
  const num = (v) => {
    if (v === '' || v === null || v === undefined) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  if (num(input.maxAbsencesAllowed) !== undefined) out.maxAbsencesAllowed = Math.max(0, num(input.maxAbsencesAllowed));
  if (num(input.warnThreshold) !== undefined) out.warnThreshold = Math.max(0, num(input.warnThreshold));
  if (input.excusedCountsAsAbsence !== undefined) out.excusedCountsAsAbsence = !!input.excusedCountsAsAbsence;
  if (num(input.lateToAbsenceRatio) !== undefined) out.lateToAbsenceRatio = Math.max(1, num(input.lateToAbsenceRatio));
  if (num(input.lateThresholdMinutes) !== undefined) out.lateThresholdMinutes = Math.max(0, num(input.lateThresholdMinutes));
  if (input.failOnExceed !== undefined) out.failOnExceed = !!input.failOnExceed;
  if (num(input.homeworkMissThreshold) !== undefined) out.homeworkMissThreshold = Math.max(1, num(input.homeworkMissThreshold));
  if (num(input.homeworkWarnThreshold) !== undefined) out.homeworkWarnThreshold = Math.max(1, num(input.homeworkWarnThreshold));
  if (num(input.homeworkFailThreshold) !== undefined) out.homeworkFailThreshold = Math.max(1, num(input.homeworkFailThreshold));
  if (num(input.homeworkLockThreshold) !== undefined) out.homeworkLockThreshold = Math.max(0, num(input.homeworkLockThreshold));
  // The admin form only has "Ngưỡng cảnh báo" (homeworkWarnThreshold), but the
  // student dashboard's warning banner + reminder message read
  // homeworkMissThreshold — so a teacher lowering the warning to 2 still had
  // students warned at 4. Owner's rule is one number for both: follow the
  // warning threshold
  // unless the reminder one was explicitly changed in this same request.
  const missChanged = num(input.homeworkMissThreshold) !== undefined
    && base.homeworkMissThreshold !== undefined && num(input.homeworkMissThreshold) !== base.homeworkMissThreshold;
  if (num(input.homeworkWarnThreshold) !== undefined && !missChanged) out.homeworkMissThreshold = out.homeworkWarnThreshold;
  return out;
}

function validateClassBody(body, { partial = false } = {}) {
  const errs = [];
  if (!partial || body.name !== undefined) {
    if (!body.name || !String(body.name).trim()) errs.push('Tên lớp là bắt buộc');
  }
  if (body.totalSessions !== undefined && body.totalSessions !== null && body.totalSessions !== '') {
    if (!(Number(body.totalSessions) >= 1)) errs.push('Tổng số buổi phải >= 1');
  }
  if (body.startDate && body.endDate && new Date(body.endDate) < new Date(body.startDate)) {
    errs.push('Ngày kết thúc phải sau ngày bắt đầu');
  }
  if (body.vocabLevelKey !== undefined && body.vocabLevelKey !== null && !['', ...LEVEL_KEYS].includes(body.vocabLevelKey)) {
    errs.push('Sổ từ vựng không hợp lệ');
  }
  return errs;
}

// ── class CRUD ─────────────────────────────────────────────────────────

exports.staffOnly = staffOnly;
exports.loadOwnedClass = loadOwnedClass;
exports.loadSession = loadSession;

// POST /:classId/messages { studentIds, subject, body } — private message to
// each picked student on the roster (classMessageService).
exports.sendClassMessages = async (req, res) => {
  try {
    const r = await classMessageService.sendToClassStudents(req.classGroup, req.user, req.body || {});
    if (r.status === 'empty') return res.status(400).json({ success: false, message: 'Nội dung không được để trống' });
    if (r.status === 'too_long') return res.status(400).json({ success: false, message: 'Nội dung quá dài' });
    if (r.status === 'no_recipients') return res.status(400).json({ success: false, message: 'Chưa chọn học viên nào trong lớp' });
    res.status(201).json({ success: true, sent: r.sent });
  } catch (err) {
    logger.error('classes', 'sendClassMessages failed', { errorMessage: err.message });
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listClasses = async (req, res) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { teacherId: req.user._id };
    if (req.query.status) filter.status = req.query.status;
    const classes = await ClassGroup.find(filter).sort({ status: 1, createdAt: -1 }).lean();
    const ids = classes.map((c) => c._id);
    await autoMark(ids);
    const sessMap = await sessionsByClass(ids);

    const grouped = await ClassEnrollment.aggregate([
      { $match: { classId: { $in: ids }, removedAt: null } },
      { $group: { _id: { classId: '$classId', status: '$status' }, n: { $sum: 1 } } },
    ]);
    const countMap = {};
    for (const g of grouped) {
      const k = String(g._id.classId);
      countMap[k] = countMap[k] || { total: 0, active: 0, warning: 0, failed: 0, completed: 0, dropped: 0 };
      countMap[k][g._id.status] = g.n;
      countMap[k].total += g.n;
    }

    let teacherMap = {};
    if (req.user.role === 'admin') {
      const tids = [...new Set(classes.map((c) => String(c.teacherId)))];
      const teachers = await User.find({ _id: { $in: tids } }).select('username firstName lastName').lean();
      teachers.forEach((t) => { teacherMap[String(t._id)] = { _id: t._id, name: studentName(t), username: t.username }; });
    }

    res.json({
      success: true,
      classes: classes.map((c) => ({
        ...c,
        enrollmentCounts: countMap[String(c._id)] || { total: 0, active: 0, warning: 0, failed: 0, completed: 0, dropped: 0 },
        teacher: teacherMap[String(c.teacherId)] || null,
        progress: computeClassProgress(c, sessMap.get(String(c._id)) || []),
      })),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /students — every live (not soft-removed) enrollment across the classes
// the caller can see, flattened with class + student info. Backs the clickable
// "Tổng học viên" / "Cảnh báo / Rớt" KPI tiles on the class list.
exports.listClassStudents = async (req, res) => {
  try {
    const filter = req.user.role === 'admin' ? {} : { teacherId: req.user._id };
    const classes = await ClassGroup.find(filter).select('name status').lean();
    const cMap = {};
    classes.forEach((c) => { cMap[String(c._id)] = c; });
    const enrollments = await ClassEnrollment.find({ classId: { $in: classes.map((c) => c._id) }, removedAt: null })
      .select('classId studentId status statusReason stats')
      .lean();
    const students = await User.find({ _id: { $in: [...new Set(enrollments.map((e) => String(e.studentId)))] } })
      .select('username firstName lastName email')
      .lean();
    const sMap = {};
    students.forEach((s) => { sMap[String(s._id)] = s; });

    res.json({
      success: true,
      students: enrollments.map((e) => {
        const s = sMap[String(e.studentId)];
        const c = cMap[String(e.classId)];
        return {
          enrollmentId: e._id,
          status: e.status,
          statusReason: e.statusReason || '',
          stats: e.stats || {},
          class: { _id: e.classId, name: c?.name || '', status: c?.status || '' },
          student: s
            ? { _id: s._id, name: studentName(s), username: s.username, email: s.email }
            : { _id: e.studentId, name: '(đã xoá tài khoản)', username: '', email: '' },
        };
      }),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.createClass = async (req, res) => {
  try {
    const errs = validateClassBody(req.body);
    if (errs.length) return res.status(400).json({ success: false, message: errs.join('. ') });

    let teacherId = req.user._id;
    if (req.user.role === 'admin' && req.body.teacherId) {
      if (!mongoose.isValidObjectId(req.body.teacherId)) {
        return res.status(400).json({ success: false, message: 'teacherId không hợp lệ' });
      }
      const t = await User.findById(req.body.teacherId).select('role');
      if (!t || !['teacher', 'admin'].includes(t.role)) {
        return res.status(400).json({ success: false, message: 'teacherId phải là một giáo viên' });
      }
      teacherId = t._id;
    }

    const cls = await ClassGroup.create({
      name: String(req.body.name).trim(),
      courseId: mongoose.isValidObjectId(req.body.courseId) ? req.body.courseId : null,
      courseName: (req.body.courseName || '').trim(),
      teacherId,
      createdBy: req.user._id,
      startDate: req.body.startDate || undefined,
      endDate: req.body.endDate || undefined,
      durationMonths: req.body.durationMonths || undefined,
      totalSessions: req.body.totalSessions || undefined,
      sessionsPerWeek: req.body.sessionsPerWeek || undefined,
      sessionsPerMonth: req.body.sessionsPerMonth || undefined,
      startTime: cleanTime(req.body.startTime),
      vocabLevelKey: req.body.vocabLevelKey || '',
      policy: sanitizePolicy(req.body.policy || {}),
    });
    logger.security('Class created', { actorId: String(req.user._id), classId: String(cls._id), teacherId: String(teacherId) });
    res.status(201).json({ success: true, class: cls });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// How fresh the on-open recompute must be, and how long the page waits for it.
const OPEN_REFRESH_MAX_AGE_MS = 60 * 1000;
const OPEN_REFRESH_BUDGET_MS = 3000;

// Resolves when `promise` settles or after `ms`, whichever comes first — the
// promise itself keeps running either way.
function waitAtMost(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => { timer = setTimeout(resolve, ms); }),
  ]).finally(() => clearTimeout(timer));
}

exports.getClass = async (req, res) => {
  try {
    const cls = req.classGroup;
    // The roster's BT THIẾU / status columns read the cached enrollment.stats,
    // which otherwise only move on an attendance/assignment edit or the
    // nightly sweep — a deadline passing or a student finishing late work
    // mid-day left the teacher looking at stale numbers, so recompute on open.
    // That recompute scans every student's homework and could take long
    // enough on a big class that the admin request timed out (shown as
    // "Không tìm thấy lớp"): it's skipped if one ran in the last minute, and
    // the page waits at most a few seconds for it — past that it answers with
    // the cached numbers while the refresh finishes in the background.
    if (cls.status === 'active') {
      const refresh = autoMark([cls._id])
        .then(() => svc.refreshClassIfStale(cls._id, OPEN_REFRESH_MAX_AGE_MS))
        .catch((e) => logger.error('classes', 'refresh on open failed', { classId: String(cls._id), errorMessage: e.message }));
      await waitAtMost(refresh, OPEN_REFRESH_BUDGET_MS);
    }
    const [enrollments, sessions] = await Promise.all([
      ClassEnrollment.find({ classId: cls._id }).sort({ removedAt: 1, createdAt: 1 }).lean(),
      ClassSession.find({ classId: cls._id }).select(PROGRESS_SESSION_FIELDS).lean(),
    ]);
    const studentIds = enrollments.map((e) => e.studentId);
    const students = await User.find({ _id: { $in: studentIds } })
      .select('username firstName lastName email avatar studyReminderCount')
      .lean();
    const sMap = {};
    students.forEach((s) => { sMap[String(s._id)] = s; });

    const shape = (e) => ({
      ...e,
      // The admin roster UI keys rows by `enrollmentId` and uses it for the
      // remove / set-status calls (DELETE .../students/:enrollmentId). Every
      // other roster builder in this controller sets it explicitly; this one
      // only spread the raw doc (which has `_id`, not `enrollmentId`), so the
      // trash button sent `.../students/undefined` → "enrollmentId không hợp lệ".
      enrollmentId: e._id,
      student: sMap[String(e.studentId)]
        ? { _id: e.studentId, name: studentName(sMap[String(e.studentId)]), username: sMap[String(e.studentId)].username, email: sMap[String(e.studentId)].email, avatar: sMap[String(e.studentId)].avatar, studyReminderCount: sMap[String(e.studentId)].studyReminderCount || 0 }
        : { _id: e.studentId, name: '(đã xoá tài khoản)', username: '', email: '' },
    });

    res.json({
      success: true,
      class: cls.toObject(),
      progress: computeClassProgress(cls, sessions),
      roster: enrollments.filter((e) => !e.removedAt).map(shape),
      formerStudents: enrollments.filter((e) => e.removedAt).map(shape),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.updateClass = async (req, res) => {
  try {
    const cls = req.classGroup;
    const errs = validateClassBody(req.body, { partial: true });
    if (errs.length) return res.status(400).json({ success: false, message: errs.join('. ') });

    const fields = ['name', 'courseName', 'startDate', 'endDate', 'durationMonths', 'totalSessions', 'sessionsPerWeek', 'sessionsPerMonth'];
    for (const f of fields) if (req.body[f] !== undefined) cls[f] = req.body[f] === '' ? undefined : req.body[f];
    if (req.body.courseId !== undefined) cls.courseId = mongoose.isValidObjectId(req.body.courseId) ? req.body.courseId : null;
    if (req.body.name !== undefined) cls.name = String(req.body.name).trim();
    if (req.body.startTime !== undefined) cls.startTime = cleanTime(req.body.startTime);
    if (req.body.vocabLevelKey !== undefined) cls.vocabLevelKey = req.body.vocabLevelKey || '';

    let policyChanged = false;
    if (req.body.policy && typeof req.body.policy === 'object') {
      cls.policy = sanitizePolicy(req.body.policy, cls.policy.toObject ? cls.policy.toObject() : cls.policy);
      policyChanged = true;
    }
    await cls.save();
    if (policyChanged) await svc.refreshClass(cls._id);
    res.json({ success: true, class: cls });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.setClassStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'archived'].includes(status)) {
      return res.status(400).json({ success: false, message: 'status phải là active hoặc archived' });
    }
    req.classGroup.status = status;
    await req.classGroup.save();
    res.json({ success: true, class: req.classGroup });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── roster ────────────────────────────────────────────────────────────

exports.addStudents = async (req, res) => {
  try {
    const cls = req.classGroup;
    let users = [];
    if (req.body.email) {
      const u = await User.findOne({ email: String(req.body.email).trim().toLowerCase() }).select('role username firstName lastName email');
      if (!u) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản với email này' });
      users = [u];
    } else {
      const ids = Array.isArray(req.body.studentIds) ? req.body.studentIds : (req.body.userId ? [req.body.userId] : []);
      const valid = ids.filter((id) => mongoose.isValidObjectId(id));
      if (!valid.length) return res.status(400).json({ success: false, message: 'Cần email hoặc studentIds' });
      users = await User.find({ _id: { $in: valid } }).select('role username firstName lastName email');
    }

    const added = [];
    const skipped = [];
    for (const u of users) {
      if (u.role !== 'student') { skipped.push({ id: u._id, reason: 'không phải học viên' }); continue; }
      const active = await ClassEnrollment.findOne({ classId: cls._id, studentId: u._id, removedAt: null });
      if (active) { skipped.push({ id: u._id, reason: 'đã ở trong lớp' }); continue; }
      const enrollment = await ClassEnrollment.create({
        classId: cls._id, studentId: u._id, enrolledBy: req.user._id,
      });
      await svc.refreshEnrollment(enrollment._id);
      added.push({ enrollmentId: enrollment._id, studentId: u._id, name: studentName(u) });
    }

    if (!added.length && skipped.length) {
      return res.status(409).json({ success: false, message: skipped.map((s) => s.reason).join(', '), skipped });
    }
    res.json({ success: true, added, skipped });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.removeStudent = async (req, res) => {
  try {
    const e = await ClassEnrollment.findOne({ _id: req.params.enrollmentId, classId: req.classGroup._id, removedAt: null });
    if (!e) return res.status(404).json({ success: false, message: 'Không tìm thấy học viên trong lớp' });
    e.removedAt = new Date();
    e.removedBy = req.user._id;
    await e.save();
    // Attendance history for this (classId, studentId) is intentionally left in place.
    res.json({ success: true, message: 'Đã xoá khỏi lớp (lịch sử điểm danh vẫn được giữ)' });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.setEnrollmentStatus = async (req, res) => {
  try {
    const { status, reason = '' } = req.body;
    if (!MANUAL_ENROLLMENT_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `status phải là một trong: ${MANUAL_ENROLLMENT_STATUSES.join(', ')}` });
    }
    const e = await ClassEnrollment.findOne({ _id: req.params.enrollmentId, classId: req.classGroup._id });
    if (!e) return res.status(404).json({ success: false, message: 'Không tìm thấy học viên trong lớp' });
    e.status = status;
    e.statusReason = reason;
    e.statusAuto = false;
    e.statusUpdatedAt = new Date();
    await e.save();
    // Setting back to "active" hands control back to the auto-math, which may
    // immediately re-derive warning/failed from the attendance already logged.
    if (status === 'active') await svc.refreshEnrollment(e._id);
    const fresh = await ClassEnrollment.findById(e._id).lean();
    res.json({ success: true, enrollment: fresh });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── sessions ──────────────────────────────────────────────────────────

exports.listSessions = async (req, res) => {
  try {
    if (req.classGroup.status === 'active') await autoMark([req.classGroup._id]);
    const sessions = await ClassSession.find({ classId: req.classGroup._id }).sort({ sessionNumber: 1 }).lean();
    const ids = sessions.map((s) => s._id);
    const marked = await AttendanceRecord.aggregate([
      { $match: { sessionId: { $in: ids } } },
      { $group: { _id: '$sessionId', n: { $sum: 1 } } },
    ]);
    const mMap = {};
    marked.forEach((m) => { mMap[String(m._id)] = m.n; });
    res.json({
      success: true,
      sessions: sessions.map((s) => ({ ...s, markedCount: mMap[String(s._id)] || 0 })),
      progress: computeClassProgress(req.classGroup, sessions),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.createSession = async (req, res) => {
  try {
    const cls = req.classGroup;
    if (!req.body.date) return res.status(400).json({ success: false, message: 'Ngày buổi học là bắt buộc' });
    const type = req.body.type === 'makeup' ? 'makeup' : 'regular';
    let makeupForSessionId = null;
    if (type === 'makeup') {
      if (!mongoose.isValidObjectId(req.body.makeupForSessionId)) {
        return res.status(400).json({ success: false, message: 'Buổi học bù phải chọn buổi gốc' });
      }
      const orig = await ClassSession.findOne({ _id: req.body.makeupForSessionId, classId: cls._id });
      if (!orig) return res.status(400).json({ success: false, message: 'Buổi gốc không thuộc lớp này' });
      makeupForSessionId = orig._id;
    }

    let sessionNumber = Number(req.body.sessionNumber);
    if (!Number.isInteger(sessionNumber) || sessionNumber < 1) {
      const last = await ClassSession.findOne({ classId: cls._id }).sort({ sessionNumber: -1 }).select('sessionNumber').lean();
      sessionNumber = (last?.sessionNumber || 0) + 1;
    }

    // A session that hasn't happened yet can't already be "Đã học".
    let status = ['scheduled', 'held', 'cancelled'].includes(req.body.status) ? req.body.status : 'scheduled';
    if (status === 'held' && new Date(req.body.date) > endOfToday()) status = 'scheduled';

    const session = await ClassSession.create({
      classId: cls._id,
      sessionNumber,
      date: req.body.date,
      topic: (req.body.topic || '').trim(),
      note: (req.body.note || '').trim(),
      startTime: cleanTime(req.body.startTime),
      type,
      makeupForSessionId,
      status,
      createdBy: req.user._id,
    });
    res.status(201).json({ success: true, session });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: 'Buổi học số này đã tồn tại' });
    res.status(400).json({ success: false, message: err.message });
  }
};

// POST /:classId/sessions/generate — bulk-create every 'regular' session
// between two dates that falls on one of the given weekdays (teacher just
// ticks the class's fixed meeting days, e.g. Tue/Thu/Sat), so a whole term
// doesn't have to be added one session at a time. Sessions land as
// 'scheduled' (not 'held') since they haven't happened yet — the teacher
// marks each 'Đã học' from the Buổi học tab as the term progresses, same as
// a manually-created future session already works. Idempotent-ish: a date
// that already has a 'regular' session (from a prior run, or a manual add)
// is skipped rather than duplicated, so re-running after adding a weekday
// mid-term is safe.
const MAX_GENERATE_DAYS = 730; // ~2 years — sanity cap against a bad date range
exports.generateSessions = async (req, res) => {
  try {
    const cls = req.classGroup;
    const weekdays = Array.isArray(req.body.weekdays)
      ? [...new Set(req.body.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))]
      : [];
    if (!weekdays.length) return res.status(400).json({ success: false, message: 'Chọn ít nhất một ngày trong tuần' });

    const startRaw = req.body.startDate || cls.startDate;
    const endRaw = req.body.endDate || cls.endDate;
    if (!startRaw || !endRaw) return res.status(400).json({ success: false, message: 'Cần ngày bắt đầu và kết thúc' });
    const start = new Date(startRaw);
    const end = new Date(endRaw);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    if (start > end) return res.status(400).json({ success: false, message: 'Ngày bắt đầu phải trước ngày kết thúc' });
    if ((end - start) / 864e5 > MAX_GENERATE_DAYS) return res.status(400).json({ success: false, message: 'Khoảng thời gian quá dài (tối đa 2 năm)' });

    const weekdaySet = new Set(weekdays);
    // Number after EVERY session (makeup ones too) — sessionNumber is unique
    // per class, so counting only regular ones collided with a makeup session
    // and the whole insert failed with a duplicate-key error.
    const existing = await ClassSession.find({ classId: cls._id }).select('date sessionNumber type').lean();
    const existingDateKeys = new Set(existing.filter((s) => s.type !== 'makeup').map((s) => new Date(s.date).toISOString().slice(0, 10)));
    let nextNumber = existing.reduce((max, s) => Math.max(max, s.sessionNumber), 0) + 1;

    const topic = (req.body.topic || '').trim();
    const toCreate = [];
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      if (!weekdaySet.has(d.getUTCDay())) continue;
      const key = d.toISOString().slice(0, 10);
      if (existingDateKeys.has(key)) continue;
      toCreate.push({
        classId: cls._id, sessionNumber: nextNumber++, date: new Date(d),
        topic, type: 'regular', status: 'scheduled', createdBy: req.user._id,
      });
    }
    if (!toCreate.length) return res.json({ success: true, created: 0, sessions: [] });
    const sessions = await ClassSession.insertMany(toCreate);
    res.status(201).json({ success: true, created: sessions.length, sessions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Lỗi server' });
  }
};

// Bulk-remove sessions so a teacher can wipe a wrong auto-schedule and
// regenerate. scope 'scheduled' (default) only touches 'Dự kiến' sessions —
// the safe common case, since those carry no attendance. scope 'all' also
// removes held/cancelled sessions AND their AttendanceRecords/CheckIns, for
// a full reset. Every deleteMany here is scoped to this class's session ids.
exports.deleteSessions = async (req, res) => {
  try {
    const cls = req.classGroup;
    const scope = req.body.scope === 'all' ? 'all' : 'scheduled';
    const filter = { classId: cls._id };
    if (scope === 'scheduled') filter.status = 'scheduled';

    const targets = await ClassSession.find(filter).select('_id').lean();
    if (!targets.length) return res.json({ success: true, deleted: 0, attendanceDeleted: 0, scope });
    const ids = targets.map((s) => s._id);

    const [att, chk] = await Promise.all([
      AttendanceRecord.deleteMany({ sessionId: { $in: ids } }),
      AttendanceCheckIn.deleteMany({ sessionId: { $in: ids } }),
    ]);
    const del = await ClassSession.deleteMany({ _id: { $in: ids } });
    await svc.refreshClass(cls._id);

    res.json({
      success: true,
      deleted: del.deletedCount,
      attendanceDeleted: att.deletedCount + chk.deletedCount,
      scope,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Lỗi server' });
  }
};

exports.updateSession = async (req, res) => {
  try {
    const s = req.classSession;
    const before = { status: s.status, date: +new Date(s.date), type: s.type };
    for (const f of ['topic', 'note']) if (req.body[f] !== undefined) s[f] = String(req.body[f]).trim();
    if (req.body.startTime !== undefined) s.startTime = cleanTime(req.body.startTime);
    if (req.body.date) s.date = req.body.date;
    if (['scheduled', 'held', 'cancelled'].includes(req.body.status)) s.status = req.body.status;
    if (req.body.type && ['regular', 'makeup'].includes(req.body.type)) s.type = req.body.type;
    if (req.body.makeupForSessionId !== undefined) {
      if (s.type === 'makeup') {
        if (!mongoose.isValidObjectId(req.body.makeupForSessionId)) {
          return res.status(400).json({ success: false, message: 'Buổi học bù phải chọn buổi gốc' });
        }
        const orig = await ClassSession.findOne({ _id: req.body.makeupForSessionId, classId: s.classId });
        if (!orig) return res.status(400).json({ success: false, message: 'Buổi gốc không thuộc lớp này' });
        s.makeupForSessionId = orig._id;
      } else {
        s.makeupForSessionId = null;
      }
    }
    await s.save();

    // Marking a session "held" from this Buổi học shortcut (as opposed to
    // going through Điểm danh, which already creates a record per student —
    // see saveSessionAttendance) used to leave the session with ZERO
    // AttendanceRecords: computeEnrollmentStats only counts a held session
    // toward "Buổi đã học" once a record exists for that student (by design
    // — see that file's header comment), so a session could show "Đã học"
    // here while every enrolled student's stats kept silently ignoring it
    // until someone separately took attendance. Default everyone to
    // 'present' the moment a session flips to held here too, so both entry
    // points behave the same; the teacher can still correct individual
    // students afterwards on Điểm danh (editing an existing record there
    // works exactly as if it had been marked normally).
    // Not for a makeup session: only the students who actually came to it
    // should be marked, and "present" there cancels their absence on the
    // original session — defaulting the whole class would forgive everyone.
    if (before.status !== 'held' && s.status === 'held' && s.type !== 'makeup') {
      const enrollments = await ClassEnrollment.find({ classId: s.classId, removedAt: null }).select('_id studentId').lean();
      const existing = await AttendanceRecord.find({ sessionId: s._id }).select('studentId').lean();
      const already = new Set(existing.map((r) => String(r.studentId)));
      const toCreate = enrollments
        .filter((e) => !already.has(String(e.studentId)))
        .map((e) => ({
          sessionId: s._id, classId: s.classId, enrollmentId: e._id, studentId: e.studentId,
          status: 'present', markedBy: req.user._id, markedAt: new Date(),
        }));
      if (toCreate.length) await AttendanceRecord.insertMany(toCreate);
    }
    if (before.status !== 'held' && s.status === 'held' && !s.attendanceTakenAt) {
      s.attendanceTakenAt = new Date(); s.attendanceTakenBy = req.user._id; await s.save();
    }

    const changed = before.status !== s.status || before.date !== +new Date(s.date) || before.type !== s.type;
    if (changed) await svc.refreshClass(s.classId);
    res.json({ success: true, session: s });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// ── attendance ────────────────────────────────────────────────────────

async function buildRoster(classId, sessionId) {
  const [enrollments, records, checkins] = await Promise.all([
    ClassEnrollment.find({ classId }).lean(),
    AttendanceRecord.find({ sessionId }).lean(),
    AttendanceCheckIn.find({ sessionId }).lean(),
  ]);
  // Records are unique per (session, student) and saveSessionAttendance
  // matches them by student, so key them that way too — keyed by enrollment,
  // a removed-then-re-added student showed up twice (old row with the mark,
  // new row blank) and the two rows overwrote each other on save.
  const recMap = {};
  records.forEach((r) => { recMap[String(r.studentId)] = r; });
  const checkinMap = {};
  checkins.forEach((c) => { checkinMap[String(c.studentId)] = c; });

  // One row per student: the live enrollment, else the latest removed one.
  const byStudent = new Map();
  for (const e of enrollments) {
    const k = String(e.studentId);
    const prev = byStudent.get(k);
    if (!prev || (prev.removedAt && (!e.removedAt || e.createdAt > prev.createdAt))) byStudent.set(k, e);
  }
  const students = await User.find({ _id: { $in: [...byStudent.values()].map((e) => e.studentId) } })
    .select('username firstName lastName avatar').lean();
  const sMap = {};
  students.forEach((s) => { sMap[String(s._id)] = s; });

  // Active roster + anyone already marked for this session (even if since removed).
  return [...byStudent.values()]
    .filter((e) => !e.removedAt || recMap[String(e.studentId)])
    .map((e) => {
      const r = recMap[String(e.studentId)];
      const ci = checkinMap[String(e.studentId)];
      return {
        enrollmentId: e._id,
        studentId: e.studentId,
        student: { _id: e.studentId, name: studentName(sMap[String(e.studentId)]), username: sMap[String(e.studentId)]?.username || '' },
        enrollmentStatus: e.status,
        removed: !!e.removedAt,
        status: r?.status || null,
        lateMinutes: r?.lateMinutes ?? null,
        note: r?.note || '',
        edited: !!(r?.editHistory && r.editHistory.length),
        autoMarked: !!r?.autoMarked,
        // Student's own "tôi có mặt" self-report — informational only until
        // this session's attendance is (re)saved, see saveSessionAttendance.
        checkin: ci ? { status: ci.status, checkedInAt: ci.checkedInAt } : null,
      };
    });
}

exports.getSessionAttendance = async (req, res) => {
  try {
    const roster = await buildRoster(req.classGroup._id, req.classSession._id);
    res.json({ success: true, session: req.classSession.toObject(), roster });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// Phụ huynh alerts for this save (vắng / vắng có phép), only for students
// who have a parent linked. Runs after refreshClass so the "buổi nghỉ tính
// đến nay" count includes this session. Never fails the save itself.
async function alertParents(cls, session, marks, eMap) {
  try {
    const studentIds = marks.map((m) => eMap[String(m.enrollmentId)]?.studentId).filter(Boolean);
    const linked = new Set((await ParentLink.find({ studentId: { $in: studentIds } }).select('studentId').lean())
      .map((l) => String(l.studentId)));
    if (!linked.size) return;
    const enrollments = await ClassEnrollment.find({ classId: cls._id, studentId: { $in: [...linked] }, removedAt: null })
      .select('studentId stats').lean();
    await parentNotifyService.notifyAttendance({
      cls,
      session,
      marks: marks
        .map((m) => ({ studentId: eMap[String(m.enrollmentId)]?.studentId, status: m.status }))
        .filter((m) => m.studentId && linked.has(String(m.studentId))),
      statsByStudent: new Map(enrollments.map((e) => [String(e.studentId), e.stats || {}])),
      policy: svc.withPolicyDefaults(cls.policy),
    });
  } catch (err) {
    logger.error('parent', 'Absence alert failed', { errorMessage: err.message, classId: String(cls._id) });
  }
}

exports.saveSessionAttendance = async (req, res) => {
  try {
    const cls = req.classGroup;
    const session = req.classSession;
    if (session.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'Buổi học đã huỷ — không thể điểm danh' });
    }
    if (new Date(session.date) > endOfToday()) {
      return res.status(400).json({ success: false, message: 'Chưa thể điểm danh cho buổi học trong tương lai' });
    }
    const marks = Array.isArray(req.body.marks) ? req.body.marks : [];
    if (!marks.length) return res.status(400).json({ success: false, message: 'Không có dữ liệu điểm danh' });

    const enrollments = await ClassEnrollment.find({ classId: cls._id }).lean();
    const eMap = {};
    enrollments.forEach((e) => { eMap[String(e._id)] = e; });

    // Validate every row BEFORE writing any — a bad row half-way through used
    // to 400 after the rows before it were already saved (and the session
    // never flipped to "held" / stats never refreshed).
    for (const m of marks) {
      if (!m || typeof m !== 'object' || !ATT_STATUSES.includes(m.status)) {
        return res.status(400).json({ success: false, message: `Trạng thái điểm danh không hợp lệ: ${m && m.status}` });
      }
      if (!eMap[String(m.enrollmentId)]) return res.status(400).json({ success: false, message: 'Học viên không thuộc lớp này' });
    }

    for (const m of marks) {
      const e = eMap[String(m.enrollmentId)];

      const existing = await AttendanceRecord.findOne({ sessionId: session._id, studentId: e.studentId });
      const lateMinutes = m.status === 'late' && Number.isFinite(Number(m.lateMinutes)) ? Math.max(0, Number(m.lateMinutes)) : undefined;
      const note = String(m.note == null ? '' : m.note).trim().slice(0, 500);

      if (existing) {
        if (existing.status !== m.status || (existing.note || '') !== note) {
          existing.editHistory.push({ from: existing.status, to: m.status, byId: req.user._id, at: new Date() });
          existing.lastEditedBy = req.user._id;
          existing.lastEditedAt = new Date();
        }
        existing.status = m.status;
        existing.autoMarked = false; // the teacher has now reviewed it
        existing.lateMinutes = lateMinutes;
        existing.note = note;
        await existing.save();
      } else {
        await AttendanceRecord.create({
          sessionId: session._id,
          classId: cls._id,
          enrollmentId: e._id,
          studentId: e.studentId,
          status: m.status,
          lateMinutes,
          note,
          markedBy: req.user._id,
          markedAt: new Date(),
        });
      }

      // Resolve a pending self-check-in now that a teacher has actually
      // reviewed this student for this session — confirmed if the teacher
      // agreed they were there (present/late), rejected otherwise (student
      // ticked "có mặt" but the teacher marked them absent/excused). Only
      // touches 'pending' so a prior confirm/reject is never silently
      // re-flipped by a later, unrelated re-save of the same session.
      await AttendanceCheckIn.updateOne(
        { sessionId: session._id, studentId: e.studentId, status: 'pending' },
        { $set: {
          status: ['present', 'late'].includes(m.status) ? 'confirmed' : 'rejected',
          reviewedBy: req.user._id, reviewedAt: new Date(),
        } },
      );
    }

    if (session.status !== 'held') session.status = 'held';
    session.attendanceTakenAt = new Date();
    session.attendanceTakenBy = req.user._id;
    await session.save();

    await svc.refreshClass(cls._id);
    await alertParents(cls, session, marks, eMap);
    const roster = await buildRoster(cls._id, session._id);
    res.json({ success: true, session: session.toObject(), roster });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── dashboard ─────────────────────────────────────────────────────────

exports.getDashboard = async (req, res) => {
  try {
    const cls = req.classGroup;
    const { status, studentId, from, to, includeRemoved } = req.query;

    const eFilter = { classId: cls._id };
    if (!includeRemoved) eFilter.removedAt = null;
    if (studentId && mongoose.isValidObjectId(studentId)) eFilter.studentId = studentId;
    let enrollments = await ClassEnrollment.find(eFilter).lean();

    // Optional date-range recompute: filter sessions to [from, to] and run the
    // pure stats fn in memory. Without from/to, use the cached enrollment.stats.
    let rangeSessions = null;
    let recMapByStudent = null;
    if (from || to) {
      const dFilter = { classId: cls._id };
      if (from) dFilter.date = { ...(dFilter.date || {}), $gte: new Date(from) };
      if (to) dFilter.date = { ...(dFilter.date || {}), $lte: new Date(to) };
      rangeSessions = await ClassSession.find(dFilter).lean();
      const sessIds = rangeSessions.map((s) => s._id);
      const recs = await AttendanceRecord.find({ sessionId: { $in: sessIds } }).lean();
      recMapByStudent = new Map();
      for (const r of recs) {
        const k = String(r.studentId);
        if (!recMapByStudent.has(k)) recMapByStudent.set(k, []);
        recMapByStudent.get(k).push(r);
      }
    }

    const students = await User.find({ _id: { $in: enrollments.map((e) => e.studentId) } })
      .select('username firstName lastName avatar').lean();
    const sMap = {};
    students.forEach((s) => { sMap[String(s._id)] = s; });

    let rows = enrollments.map((e) => {
      let st = e.stats || {};
      let effStatus = e.status;
      if (rangeSessions) {
        const computed = svc.computeEnrollmentStats({
          enrollment: e, policy: cls.policy, sessions: rangeSessions,
          records: recMapByStudent.get(String(e.studentId)) || [],
        });
        st = computed;
        effStatus = computed.derivedStatus;
      }
      return {
        enrollmentId: e._id,
        studentId: e.studentId,
        student: { _id: e.studentId, name: studentName(sMap[String(e.studentId)]), username: sMap[String(e.studentId)]?.username || '', avatar: sMap[String(e.studentId)]?.avatar || '' },
        heldSessions: st.heldSessions || 0,
        attendedCount: st.attendedCount || 0,
        absentTotal: (st.absentUnexcused || 0) + (st.absentExcused || 0),
        absentUnexcused: st.absentUnexcused || 0,
        absentExcused: st.absentExcused || 0,
        lateCount: st.lateCount || 0,
        absenceEquivalent: st.absenceEquivalent || 0,
        attendanceRate: st.attendanceRate || 0,
        remainingAllowed: st.remainingAllowed ?? Math.max(0, svc.withPolicyDefaults(cls.policy).maxAbsencesAllowed - (st.absenceEquivalent || 0)),
        status: effStatus,
        removed: !!e.removedAt,
      };
    });
    if (status) rows = rows.filter((r) => r.status === status);
    rows.sort((a, b) => b.absenceEquivalent - a.absenceEquivalent);

    res.json({
      success: true,
      class: { _id: cls._id, name: cls.name, policy: cls.policy, totalSessions: cls.totalSessions },
      rows,
    });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── student self-view ─────────────────────────────────────────────────

exports.myAttendanceStatus = async (req, res) => {
  try {
    const enrollments = await ClassEnrollment.find({ studentId: req.user._id, removedAt: null }).lean();
    if (!enrollments.length) return res.json({ success: true, classes: [] });
    const clsMap = {};
    const classes = await ClassGroup.find({ _id: { $in: enrollments.map((e) => e.classId) } })
      .select('name status policy').lean();
    classes.forEach((c) => { clsMap[String(c._id)] = c; });

    const out = enrollments
      .map((e) => {
        const c = clsMap[String(e.classId)];
        if (!c || c.status !== 'active') return null;
        const st = e.stats || {};
        const p = svc.withPolicyDefaults(c.policy);
        return {
          classId: e.classId,
          className: c.name,
          status: e.status,
          statusReason: e.statusReason || '',
          // Which cause is behind a warning/failed status — nav.js must not
          // show the ABSENCE banner ("Bạn đã nghỉ 0 buổi…") to a student who
          // is only in "warning" because of missed homework.
          attendanceLevel: svc.attendanceLevel(st.absenceEquivalent || 0, c.policy),
          homeworkLevel: svc.homeworkLevel(st.homeworkMissedCount || 0, c.policy),
          homeworkMissedCount: st.homeworkMissedCount || 0,
          homeworkLateCount: st.homeworkLateCount || 0,
          homeworkFailThreshold: p.homeworkFailThreshold,
          absenceEquivalent: st.absenceEquivalent || 0,
          absentTotal: (st.absentUnexcused || 0) + (st.absentExcused || 0),
          lateCount: st.lateCount || 0,
          heldSessions: st.heldSessions || 0,
          attendanceRate: st.attendanceRate || 0,
          maxAbsencesAllowed: p.maxAbsencesAllowed,
          warnThreshold: p.warnThreshold,
          remaining: st.remainingAllowed ?? Math.max(0, p.maxAbsencesAllowed - (st.absenceEquivalent || 0)),
        };
      })
      .filter(Boolean);
    res.json({ success: true, classes: out });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// Per-class enrollment + per-session marks for one student. Shared by the
// student's own /my/enrollments and the parent view (routes/parent.js).
async function enrollmentsForStudent(studentId) {
  const enrollments = await ClassEnrollment.find({ studentId }).sort({ createdAt: -1 }).lean();
  if (!enrollments.length) return [];
  const classes = await ClassGroup.find({ _id: { $in: enrollments.map((e) => e.classId) } })
    .select('name courseName status policy totalSessions').lean();
  const clsMap = {};
  classes.forEach((c) => { clsMap[String(c._id)] = c; });

  const sessions = await ClassSession.find({ classId: { $in: enrollments.map((e) => e.classId) } })
    .sort({ sessionNumber: 1 }).lean();
  const records = await AttendanceRecord.find({ studentId }).lean();
  const recMap = {};
  records.forEach((r) => { recMap[`${r.classId}:${r.sessionId}`] = r; });

  const out = enrollments.map((e) => {
    const c = clsMap[String(e.classId)];
    const clsSessions = sessions
      .filter((s) => String(s.classId) === String(e.classId) && s.type === 'regular')
      .map((s) => {
        const r = recMap[`${e.classId}:${s._id}`];
        return { sessionNumber: s.sessionNumber, date: s.date, sessionStatus: s.status, mark: r?.status || null };
      });
    return {
      enrollmentId: e._id,
      class: c ? { _id: c._id, name: c.name, courseName: c.courseName, status: c.status, totalSessions: c.totalSessions, policy: svc.withPolicyDefaults(c.policy) } : null,
      status: e.status,
      statusReason: e.statusReason || '',
      stats: e.stats || {},
      sessions: clsSessions,
    };
  });
  return out;
}
exports.enrollmentsForStudent = enrollmentsForStudent;

exports.myEnrollments = async (req, res) => {
  try {
    res.json({ success: true, enrollments: await enrollmentsForStudent(req.user._id) });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// Richer per-class summary for the student dashboard homepage (sĩ số lớp,
// tổng buổi học, số buổi nghỉ, số lần thiếu bài tập, ...) — deliberately its
// own endpoint rather than folded into myAttendanceStatus, which nav.js polls
// on EVERY page for EVERY logged-in student and should stay cheap; this one
// is only fetched once by dashboard.html.
// Shared by the student's own /my/overview and the parent view
// (routes/parent.js) — returns the per-class summary array.
// `archived`: the classes the teacher archived instead ("Xem lại lớp đã lưu
// trữ") — read-only: no auto-attendance, no status refresh.
async function overviewForStudent(studentId, { archived = false } = {}) {
  let enrollments = await ClassEnrollment.find({ studentId, removedAt: null }).lean();
  if (!enrollments.length) return [];

  const classIds = enrollments.map((e) => e.classId);
  const [classes, sizeAgg] = await Promise.all([
    ClassGroup.find({ _id: { $in: classIds } })
      .select('name courseName status policy totalSessions startDate endDate startTime teacherId').lean(),
    ClassEnrollment.aggregate([
      { $match: { classId: { $in: classIds }, removedAt: null } },
      { $group: { _id: '$classId', count: { $sum: 1 } } },
    ]),
  ]);
  const activeClasses = classes.filter((c) => (archived ? c.status === 'archived' : c.status === 'active'));
  if (!activeClasses.length) return [];
  if (archived) {
    // newest archived class first
    const order = new Map(activeClasses.map((c) => [String(c._id), new Date(c.endDate || c.startDate || 0).getTime()]));
    enrollments = enrollments.filter((e) => order.has(String(e.classId)))
      .sort((a, b) => order.get(String(b.classId)) - order.get(String(a.classId)));
  }

  const sizeMap = new Map(sizeAgg.map((r) => [String(r._id), r.count]));
  if (!archived) await autoMark(activeClasses.map((c) => c._id));
  const sessMap = await sessionsByClass(activeClasses.map((c) => c._id));
  const teachers = await User.find({ _id: { $in: activeClasses.map((c) => c.teacherId) } })
    .select('username firstName lastName').lean();
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t]));
  const clsMap = new Map(activeClasses.map((c) => [String(c._id), c]));

  // Live homework misses (archived-but-missed included) — the cached
  // stats.homeworkMissedCount only moves on a refresh (attendance edit,
  // assignment edit, nightly sweep), but a deadline passing mid-day must
  // show up here (and in the warning popup) right away. When the live
  // number disagrees with the cache, refresh that enrollment so its
  // warning/failed status catches up too. Same when the stored status no
  // longer matches the current rules (e.g. written under an older policy
  // reading) — the badge on the card must not say "Cảnh báo" for nothing.
  const missedByClass = archived
    ? await assignmentService.getMissedAssignmentsByClass(studentId, null, { readOnly: true, includeArchivedClasses: true })
    : await assignmentService.getMissedAssignmentsByClass(studentId);
  for (let i = 0; !archived && i < enrollments.length; i += 1) {
    const e = enrollments[i];
    const c = clsMap.get(String(e.classId));
    if (!c) continue;
    const m = missedByClass.get(String(e.classId));
    const live = m ? m.count : 0;
    const liveLate = m ? m.late.length : 0;
    const st = e.stats || {};
    const expected = svc.deriveCombinedStatus({ absenceEquivalent: st.absenceEquivalent || 0, derivedStatus: e.status }, live, c.policy);
    if (live !== (st.homeworkMissedCount || 0) || liveLate !== (st.homeworkLateCount || 0) || expected !== e.status) {
      const fresh = await svc.refreshEnrollment(e._id).catch(() => null);
      if (fresh) enrollments[i] = fresh.toObject();
    }
  }

  const out = enrollments
    .map((e) => {
      const c = clsMap.get(String(e.classId));
      if (!c) return null;
      const p = svc.withPolicyDefaults(c.policy);
      const st = e.stats || {};
      const hw = missedByClass.get(String(e.classId)) || { count: 0, missed: [], late: [] };
      const missed = hw.missed;
      const absenceEquivalent = st.absenceEquivalent || 0;
      return {
        classId: e.classId,
        className: c.name,
        courseName: c.courseName || '',
        teacherName: studentName(teacherMap.get(String(c.teacherId))) || '',
        startDate: c.startDate || null,
        endDate: c.endDate || null,
        totalSessions: c.totalSessions || 0,
        classSize: sizeMap.get(String(e.classId)) || 0,
        status: e.status,
        statusReason: e.statusReason || '',
        heldSessions: st.heldSessions || 0,
        absentTotal: (st.absentUnexcused || 0) + (st.absentExcused || 0),
        absentExcused: st.absentExcused || 0,
        absentUnexcused: st.absentUnexcused || 0,
        lateCount: st.lateCount || 0,
        absenceEquivalent,
        attendanceLevel: svc.attendanceLevel(absenceEquivalent, c.policy),
        homeworkLevel: svc.homeworkLevel(hw.count, c.policy),
        attendanceRate: st.attendanceRate || 0,
        maxAbsencesAllowed: p.maxAbsencesAllowed,
        warnThreshold: p.warnThreshold,
        remainingAbsences: Math.max(0, Math.round((p.maxAbsencesAllowed - absenceEquivalent) * 10) / 10),
        excusedCountsAsAbsence: p.excusedCountsAsAbsence,
        lateToAbsenceRatio: p.lateToAbsenceRatio,
        failOnExceed: p.failOnExceed,
        // what the thresholds see: overdue + floor(late / 2)
        homeworkMissedCount: hw.count,
        homeworkOverdueCount: missed.length,
        homeworkLateCount: hw.late.length,
        homeworkWarnThreshold: p.homeworkWarnThreshold,
        homeworkFailThreshold: p.homeworkFailThreshold,
        // fail triggers AT the threshold (>=), so one fewer is the most a
        // student can still miss and pass
        homeworkRemaining: Math.max(0, p.homeworkFailThreshold - 1 - hw.count),
        missedAssignments: missed.map((m) => ({ _id: m._id, title: m.title, deadline: m.deadline, archived: m.archived, done: m.done, total: m.total })),
        lateAssignments: hw.late.map((m) => ({ _id: m._id, title: m.title, deadline: m.deadline, archived: m.archived })),
        progress: computeClassProgress(c, sessMap.get(String(e.classId)) || []),
      };
    })
    .filter(Boolean);
  return out;
}
exports.overviewForStudent = overviewForStudent;

exports.myOverview = async (req, res) => {
  try {
    const classes = await overviewForStudent(req.user._id);
    res.json({ success: true, hasClasses: classes.length > 0, classes });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/classes/my/classroom — the student's "Lớp học" page: everything in
// /my/overview plus each class's full timetable with this student's own
// attendance mark on every session. Classmates' names are not included.
// ?archived=1 → the archived classes instead (read-only "Xem lại"); the
// normal answer carries archivedCount so the page can offer that button.
async function archivedClassCount(studentId) {
  const ids = await ClassEnrollment.distinct('classId', { studentId, removedAt: null });
  return ids.length ? ClassGroup.countDocuments({ _id: { $in: ids }, status: 'archived' }) : 0;
}
exports.myClassroom = async (req, res) => {
  try {
    const archived = req.query.archived === '1';
    const [classes, archivedCount] = await Promise.all([
      overviewForStudent(req.user._id, { archived }),
      archived ? null : archivedClassCount(req.user._id),
    ]);
    if (!classes.length) return res.json({ success: true, hasClasses: false, classes: [], archivedCount: archivedCount || 0 });
    const classIds = classes.map((c) => c.classId);
    const [sessMap, records] = await Promise.all([
      sessionsByClass(classIds),
      AttendanceRecord.find({ studentId: req.user._id, classId: { $in: classIds } }).select('sessionId status').lean(),
    ]);
    const markOf = new Map(records.map((r) => [String(r.sessionId), r.status]));
    res.json({
      success: true,
      hasClasses: true,
      ...(archived ? { archived: true } : { archivedCount }),
      classes: classes.map((c) => ({
        ...c,
        startTime: c.progress?.startTime || '',
        sessions: classSchedule(
          { startDate: c.progress?.startDate, startTime: c.progress?.startTime },
          sessMap.get(String(c.classId)) || [],
        ).map((s) => ({ ...s, mark: markOf.get(String(s._id)) || null })),
      })),
    });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── student self-check-in ("tôi có mặt") ────────────────────────────────
// A student ticks in from their own dashboard for TODAY's session; this
// only ever creates a 'pending' AttendanceCheckIn (see that model's header)
// — it never touches AttendanceRecord/stats directly. A teacher reviewing
// that session on Điểm danh sees the self-report (buildRoster's `checkin`
// field) and resolves it, confirmed or rejected, the moment they save real
// attendance (saveSessionAttendance above).

// GET /api/classes/my/checkin — for every active class, today's session (if
// any) + this student's current check-in state for it, so the dashboard can
// show "chưa điểm danh" / "chờ xác nhận" / "đã xác nhận có mặt" / etc.
exports.myCheckinStatus = async (req, res) => {
  try {
    const enrollments = await ClassEnrollment.find({ studentId: req.user._id, removedAt: null }).lean();
    if (!enrollments.length) return res.json({ success: true, classes: [] });
    const classIds = enrollments.map((e) => e.classId);
    const classes = await ClassGroup.find({ _id: { $in: classIds }, status: 'active' }).select('name').lean();
    const clsMap = new Map(classes.map((c) => [String(c._id), c]));

    const { start, end } = vnDayRange();
    const sessions = await ClassSession.find({
      classId: { $in: classIds }, date: { $gte: start, $lte: end }, status: { $ne: 'cancelled' },
    }).lean();
    const sessionByClass = new Map(sessions.map((s) => [String(s.classId), s]));

    const [checkins, records] = await Promise.all([
      AttendanceCheckIn.find({ sessionId: { $in: sessions.map((s) => s._id) }, studentId: req.user._id }).lean(),
      AttendanceRecord.find({ sessionId: { $in: sessions.map((s) => s._id) }, studentId: req.user._id }).select('sessionId status autoMarked').lean(),
    ]);
    const checkinBySession = new Map(checkins.map((c) => [String(c.sessionId), c]));
    const recordBySession = new Map(records.map((r) => [String(r.sessionId), r]));

    const out = enrollments
      .map((e) => {
        const c = clsMap.get(String(e.classId));
        if (!c) return null;
        const session = sessionByClass.get(String(e.classId)) || null;
        const ci = session ? checkinBySession.get(String(session._id)) : null;
        const rec = session ? recordBySession.get(String(session._id)) : null;
        return {
          classId: e.classId,
          className: c.name,
          session: session ? { _id: session._id, date: session.date, sessionNumber: session.sessionNumber, topic: session.topic } : null,
          checkin: ci ? { status: ci.status, checkedInAt: ci.checkedInAt } : null,
          // The real mark for today, once one exists (teacher's or the
          // automatic "có mặt" at class time) — the widget shows it instead
          // of the self-check-in button.
          record: rec ? { status: rec.status, autoMarked: !!rec.autoMarked } : null,
        };
      })
      .filter(Boolean);
    res.json({ success: true, classes: out });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/classes/my/sessions/:sessionId/checkin — the tick itself.
// Re-tickable while still 'pending' (idempotent); once a teacher has
// reviewed it (confirmed/rejected), locked — the student can't quietly
// re-flip a rejection back to pending by tapping the button again.
exports.submitCheckin = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.sessionId)) {
      return res.status(400).json({ success: false, message: 'ID buổi học không hợp lệ' });
    }
    const session = await ClassSession.findById(req.params.sessionId).lean();
    if (!session) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    if (session.status === 'cancelled') return res.status(400).json({ success: false, message: 'Buổi học đã huỷ' });

    const enrollment = await ClassEnrollment.findOne({ classId: session.classId, studentId: req.user._id, removedAt: null });
    if (!enrollment) return res.status(403).json({ success: false, message: 'Bạn không thuộc lớp này' });

    const { start, end } = vnDayRange();
    const sessionDate = new Date(session.date);
    if (sessionDate < start || sessionDate > end) {
      return res.status(400).json({ success: false, message: 'Chỉ có thể điểm danh cho buổi học hôm nay' });
    }

    const existing = await AttendanceCheckIn.findOne({ sessionId: session._id, studentId: req.user._id });
    if (existing && existing.status !== 'pending') {
      return res.status(409).json({ success: false, message: 'Giáo viên đã điểm danh buổi này rồi, không thể tự điểm danh lại.' });
    }

    if (existing) {
      existing.checkedInAt = new Date();
      await existing.save();
    } else {
      await AttendanceCheckIn.create({
        sessionId: session._id, classId: session.classId, enrollmentId: enrollment._id,
        studentId: req.user._id, status: 'pending', checkedInAt: new Date(),
      });
    }
    res.json({ success: true, checkin: { status: 'pending', checkedInAt: new Date() } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Lỗi server' });
  }
};
