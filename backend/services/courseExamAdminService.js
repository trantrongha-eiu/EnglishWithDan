'use strict';

// Admin / teacher side of the Mindset midterm / final tests
// (courseExamService; admin page /admin/mindset-exams).
//
//   listExams      every test lesson (WT1Lesson with `exam`) + counts:
//                  sittings, handed in, running, average %, Writing still
//                  waiting for the teacher
//   listSessions   the sittings of one test: student, scores per part,
//                  Writing status — by class (+ who has NOT handed it in),
//                  status, student name
//   detail         one sitting: the student's answers with key + "why"
//                  (submitted), or how far a running one has got
//   preview        the test itself with the key + transcripts
//   forceSubmit    hand in a running sitting now (its autosaved answers)
//   extend         give a running sitting more minutes
//   remove         delete a sitting (its WT1Submissions stay in history)
//   setAccess      🔑 the test's access code (CourseExamAccess): set one
//                  (typed or random) to open the test, clear it to lock it
//   closeExpired   hands in sittings left open past their time (tab closed,
//                  never came back) — run on every list, so the page never
//                  shows "đang làm · hết giờ" for good and the score lands
//
// The Writing part is graded in the usual queue (admin "Chấm bài khóa học"
// — teacherReviewService); rows here link there.
const mongoose = require('mongoose');
const WT1Lesson = require('../models/WT1Lesson');
const WT1Module = require('../models/WT1Module');
const WT1Submission = require('../models/WT1Submission');
const CourseExamSession = require('../models/CourseExamSession');
const CourseExamAccess = require('../models/CourseExamAccess');
const ClassGroup = require('../models/ClassGroup');
const ClassEnrollment = require('../models/ClassEnrollment');
const Assignment = require('../models/Assignment');
const User = require('../models/User');
const exam = require('./courseExamService');
const grading = require('./wt1GradingService');
const { userIdsMatching } = require('../utils/userSearch');
const { NotFoundError, ValidationError } = require('../errors/AppError');

const MAX_EXTEND_MIN = 120;
const isId = (v) => mongoose.isValidObjectId(String(v || ''));
const nameOf = (u) => (u ? [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || u.email || '–' : '–');

async function writingCodesOf(lessonCodes) {
  const WT1Exercise = require('../models/WT1Exercise');
  const rows = await WT1Exercise.find({ lessonCode: { $in: lessonCodes }, examPart: 'writing' }).select('code lessonCode').lean();
  return rows;
}

// Sittings whose time (+ grace) ran out while nobody was on the page: hand
// them in with what was autosaved, exactly as the student's next visit
// would (courseExamService.start). Capped per call; the claim inside
// submit() makes a race with the student harmless.
async function closeExpired(filter = {}, max = 30) {
  const stale = await CourseExamSession.find({ ...filter, status: 'active', endsAt: { $lt: new Date(Date.now() - exam.GRACE_MS) } })
    .select('userId lessonCode').limit(max).lean();
  for (const s of stale) {
    try { await exam.submit(s.userId, s.lessonCode, { sessionId: String(s._id), auto: true }); } catch { /* next list retries */ }
  }
  return stale.length;
}

// Classes that have each test as an active homework (Lớp học) — their
// students start without a code (courseExamService.assignedTo).
// type 'mindset_exam_speaking' = classes given the 🎤 Speaking part instead.
async function assignedClassesOf(lessons, type = 'mindset_course_lesson') {
  const idToCode = new Map(lessons.map((l) => [String(l._id), l.code]));
  const codes = lessons.map((l) => l.code);
  const asgs = await Assignment.find({
    status: 'active',
    resources: { $elemMatch: { kind: 'internal', resourceType: type, $or: [{ resourceId: { $in: lessons.map((l) => l._id) } }, { resourceCode: { $in: codes } }] } },
  }).select('classId resources').lean();
  const cls = await ClassGroup.find({ _id: { $in: asgs.map((a) => a.classId) } }).select('name').lean();
  const nameBy = new Map(cls.map((c) => [String(c._id), c.name]));
  const out = new Map();
  for (const a of asgs) {
    for (const r of a.resources || []) {
      if (r.kind !== 'internal' || r.resourceType !== type) continue;
      const code = idToCode.get(String(r.resourceId)) || (codes.includes(r.resourceCode) ? r.resourceCode : '');
      if (!code || !nameBy.has(String(a.classId))) continue;
      const list = out.get(code) || [];
      if (!list.some((c) => c.id === String(a.classId))) list.push({ id: String(a.classId), name: nameBy.get(String(a.classId)) });
      out.set(code, list);
    }
  }
  return out;
}

async function listExams() {
  const lessons = await WT1Lesson.find({ published: true, exam: { $exists: true, $ne: null } })
    .select('code title moduleCode exam').sort({ moduleCode: 1 }).lean();
  if (!lessons.length) return { exams: [] };
  const codes = lessons.map((l) => l.code);
  await closeExpired({ lessonCode: { $in: codes } });
  const mods = await WT1Module.find({ code: { $in: lessons.map((l) => l.moduleCode) } }).select('code courseCode order').lean();
  const modBy = new Map(mods.map((m) => [m.code, m]));
  const stats = await CourseExamSession.aggregate([
    { $match: { lessonCode: { $in: codes } } },
    { $group: {
      _id: '$lessonCode',
      sittings: { $sum: 1 },
      submitted: { $sum: { $cond: [{ $eq: ['$status', 'submitted'] }, 1, 0] } },
      running: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
      students: { $addToSet: '$userId' },
      avg: { $avg: { $cond: [{ $eq: ['$status', 'submitted'] }, '$result.percent', null] } },
    } },
  ]);
  const statBy = new Map(stats.map((s) => [s._id, s]));
  const wcodes = await writingCodesOf(codes);
  const pending = wcodes.length ? await WT1Submission.aggregate([
    { $match: { exerciseCode: { $in: wcodes.map((w) => w.code) }, awaitingTeacher: true, 'teacherReview.reviewedAt': null } },
    { $group: { _id: '$lessonCode', n: { $sum: 1 } } },
  ]) : [];
  const pendBy = new Map(pending.map((p) => [p._id, p.n]));
  const access = await CourseExamAccess.find({ lessonCode: { $in: codes } }).select('lessonCode code updatedAt').lean();
  const accBy = new Map(access.map((a) => [a.lessonCode, a]));
  const [assignedBy, speakingAssignedBy] = await Promise.all([
    assignedClassesOf(lessons), assignedClassesOf(lessons, 'mindset_exam_speaking')]);
  // 🎤 the separate Speaking part: on / off + tries + average AI band
  const speakingBy = await require('./courseExamSpeakingService').statsByExam(codes);
  return {
    exams: lessons.map((l) => {
      const st = statBy.get(l.code) || {};
      const m = modBy.get(l.moduleCode) || {};
      return {
        code: l.code, title: l.title, courseCode: m.courseCode || '', order: m.order || 0,
        kind: l.exam.kind || 'midterm', units: l.exam.units || [], minutes: l.exam.minutes || 0,
        parts: (l.exam.parts || []).map((p) => ({ key: p.key, title: p.title, icon: p.icon || '' })),
        sittings: st.sittings || 0, submitted: st.submitted || 0, running: st.running || 0,
        students: (st.students || []).length,
        avgPercent: st.avg == null ? null : Math.round(st.avg),
        writingPending: pendBy.get(l.code) || 0,
        accessCode: (accBy.get(l.code) || {}).code || '',
        accessUpdatedAt: (accBy.get(l.code) || {}).updatedAt || null,
        assignedClasses: (assignedBy.get(l.code) || []).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
        speaking: speakingBy.get(l.code) || null,
        speakingAssignedClasses: (speakingAssignedBy.get(l.code) || []).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
      };
    }).sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.order - b.order),
  };
}

// No 0/O/1/I/L — read aloud or written on the board without mix-ups.
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function randomCode(n = 6) {
  const bytes = require('crypto').randomBytes(n);
  return Array.from(bytes, (b) => CODE_ABC[b % CODE_ABC.length]).join('');
}

// body: { code: 'ABC123' } sets it, { random: true } makes one, { code: '' } locks.
async function setAccess(lessonCode, body = {}, user = null) {
  const lesson = await WT1Lesson.findOne({ code: String(lessonCode || ''), exam: { $exists: true, $ne: null } }).select('code').lean();
  if (!lesson) throw new NotFoundError('Không tìm thấy bài thi');
  let code = body.random ? randomCode() : exam.normCode(body.code);
  if (code && !/^[A-Z0-9]{4,12}$/.test(code)) throw new ValidationError('Mã vào thi gồm 4–12 chữ cái hoặc chữ số, không dấu');
  if (!code) code = '';
  const doc = await CourseExamAccess.findOneAndUpdate(
    { lessonCode: lesson.code },
    { $set: { code, updatedBy: (user && user._id) || null } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  return { lessonCode: lesson.code, accessCode: doc.code, accessUpdatedAt: doc.updatedAt };
}

async function classStudentIds(classId) {
  // current members only — a student removed from the class (removedAt) is
  // no longer "chưa nộp"
  const rows = await ClassEnrollment.find({ classId, removedAt: null, status: { $nin: ['dropped'] } }).select('studentId').lean();
  return rows.map((r) => r.studentId);
}

async function listSessions(q = {}) {
  const lessonCode = String(q.lesson || '');
  if (!lessonCode) throw new ValidationError('Thiếu mã bài thi');
  await closeExpired({ lessonCode });
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const filter = { lessonCode };
  if (['active', 'submitted'].includes(q.status)) filter.status = q.status;
  let classIds = null;
  if (q.classId) {
    if (!isId(q.classId)) throw new ValidationError('Lớp không hợp lệ');
    classIds = await classStudentIds(q.classId);
    filter.userId = { $in: classIds };
  }
  if (q.search && String(q.search).trim()) {
    const ids = await userIdsMatching(String(q.search).trim(), { limit: 500 });
    if (ids) filter.userId = classIds ? { $in: ids.filter((id) => classIds.some((c) => String(c) === String(id))) } : { $in: ids };
  }
  // "best" = each student's best handed-in sitting only
  const best = q.view === 'best';
  if (best) filter.status = 'submitted';
  const [rowsAll, total] = await Promise.all([
    CourseExamSession.find(filter).sort({ createdAt: -1 }).lean(),
    CourseExamSession.countDocuments(filter),
  ]);
  let rows = rowsAll;
  if (best) {
    const by = new Map();
    for (const r of rowsAll) {
      const k = String(r.userId);
      const cur = by.get(k);
      if (!cur || ((r.result && r.result.percent) || 0) > ((cur.result && cur.result.percent) || 0)) by.set(k, r);
    }
    rows = [...by.values()].sort((a, b) => ((b.result && b.result.percent) || 0) - ((a.result && a.result.percent) || 0));
  }
  const count = best ? rows.length : total;
  rows = rows.slice((page - 1) * limit, page * limit);

  const users = await User.find({ _id: { $in: rows.map((r) => r.userId) } }).select('firstName lastName username email').lean();
  const userBy = new Map(users.map((u) => [String(u._id), u]));
  const subIds = rows.flatMap((r) => (r.writing || []).map((w) => w.submissionId)).filter(Boolean);
  const subs = subIds.length ? await WT1Submission.find({ _id: { $in: subIds } })
    .select('responses teacherReview aiFeedback.bandEstimate createdAt awaitingTeacher').lean() : [];
  const subBy = new Map(subs.map((s) => [String(s._id), s]));

  const out = rows.map((r) => {
    const w = (r.writing || [])[0];
    const sub = w && subBy.get(String(w.submissionId));
    const wv = r.status === 'submitted' ? exam.writingView(sub) : null;
    return {
      ...exam.sessionSummary(r),
      userId: String(r.userId), studentName: nameOf(userBy.get(String(r.userId))),
      username: (userBy.get(String(r.userId)) || {}).username || '',
      answeredExercises: r.status === 'active' ? Object.keys(r.answers || {}).length : undefined,
      writing: wv ? {
        status: wv.status, words: wv.words || 0, band: wv.band ?? null,
        aiBand: (sub && sub.aiFeedback && sub.aiFeedback.bandEstimate) ?? null,
        submissionId: w ? String(w.submissionId) : null,
      } : null,
    };
  });

  // a class picked: its students with no handed-in sitting
  let notTaken;
  if (classIds) {
    const done = await CourseExamSession.distinct('userId', { lessonCode, status: 'submitted', userId: { $in: classIds } });
    const doneSet = new Set(done.map(String));
    const running = new Set((await CourseExamSession.distinct('userId', { lessonCode, status: 'active', userId: { $in: classIds } })).map(String));
    const missing = classIds.filter((id) => !doneSet.has(String(id)));
    const mu = await User.find({ _id: { $in: missing } }).select('firstName lastName username').lean();
    notTaken = mu.map((u) => ({ userId: String(u._id), studentName: nameOf(u), username: u.username || '', running: running.has(String(u._id)) }))
      .sort((a, b) => a.studentName.localeCompare(b.studentName, 'vi'));
  }
  return { sessions: out, total: count, page, limit, notTaken };
}

async function findSession(id) {
  if (!isId(id)) throw new ValidationError('Mã lượt thi không hợp lệ');
  const s = await CourseExamSession.findById(id).lean();
  if (!s) throw new NotFoundError('Không tìm thấy lượt thi (lịch sử chỉ lưu 3 tháng)');
  return s;
}

async function detail(id) {
  const s = await findSession(id);
  const user = await User.findById(s.userId).select('firstName lastName username email').lean();
  const student = { id: String(s.userId), name: nameOf(user), username: (user && user.username) || '' };
  if (s.status === 'submitted') {
    return { student, ...(await exam.result(null, s.lessonCode, String(s._id), { staff: true })) };
  }
  // running: how far it has got (no grading — the student is still on it)
  const { lesson, exercises } = await exam.loadExam(s.lessonCode);
  const answers = s.answers || {};
  const parts = {};
  for (const ex of exercises) {
    const k = ex.examPart || 'other';
    parts[k] = parts[k] || { answered: 0, total: 0 };
    if (grading.OBJECTIVE_TYPES.has(ex.type)) {
      const a = answers[ex.code] || {};
      for (const it of ex.items || []) {
        parts[k].total++;
        const v = a[it.id];
        if (Array.isArray(v) ? v.some((x) => String(x || '').trim()) : v != null && v !== '') parts[k].answered++;
      }
    } else {
      parts[k].total++;
      if (String(answers[ex.code] || '').trim()) parts[k].answered++;
    }
  }
  return {
    student, lesson: { code: lesson.code, title: lesson.title },
    session: { ...exam.sessionSummary(s), plays: s.plays || {} }, progress: parts,
  };
}

async function preview(lessonCode) {
  const { lesson, courseCode, exercises } = await exam.loadExam(String(lessonCode || ''));
  return {
    lesson: { code: lesson.code, title: lesson.title, courseCode },
    exam: exam.publicExam(lesson, { transcripts: true }),
    exercises: exam.reviewExercises(exercises).map((ex) => ({ ...ex, writing: undefined })),
  };
}

async function forceSubmit(id) {
  const s = await findSession(id);
  if (s.status !== 'active') throw new ValidationError('Lượt thi này không còn đang làm');
  const r = await exam.submit(s.userId, s.lessonCode, { sessionId: String(s._id), auto: true });
  return { session: r.session };
}

async function extend(id, minutes) {
  const n = Math.round(Number(minutes));
  if (!Number.isFinite(n) || n < 1 || n > MAX_EXTEND_MIN) throw new ValidationError(`Số phút phải từ 1 đến ${MAX_EXTEND_MIN}`);
  const s = await findSession(id);
  if (s.status !== 'active') throw new ValidationError('Chỉ gia hạn được lượt đang làm');
  // a sitting already past its time gets the minutes from now
  const base = Math.max(new Date(s.endsAt).getTime(), Date.now());
  const endsAt = new Date(base + n * 60000);
  await CourseExamSession.updateOne({ _id: s._id, status: 'active' }, { $set: { endsAt } });
  return { endsAt };
}

async function remove(id) {
  const s = await findSession(id);
  await CourseExamSession.deleteOne({ _id: s._id });
  return { removed: true };
}

async function classes(user) {
  const q = { status: 'active' };
  if (user && user.role !== 'admin') q.teacherId = user._id;
  const rows = await ClassGroup.find(q).select('name').sort({ name: 1 }).lean();
  return { classes: rows.map((c) => ({ id: String(c._id), name: c.name })) };
}

module.exports = { listExams, listSessions, detail, preview, forceSubmit, extend, remove, classes, setAccess, closeExpired };
