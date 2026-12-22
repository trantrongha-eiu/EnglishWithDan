'use strict';

// Mindset midterm / final tests — one timed sitting over a WT1 lesson that
// carries `exam` (scripts/mindset/buildMindset.js buildExam). The page is
// /app/mindset-exam?lesson=<code> (student-src pages/MindsetExam.jsx).
//
//   info    → the test card: parts, minutes, this student's past sittings
//   start   → opens (or resumes) a sitting: server clock (endsAt), the
//             exercises WITHOUT answers, the autosaved draft
//   save    → autosave of the draft answers + audio play counts
//   submit  → grades every exercise and records it as a normal
//             WT1Submission (history, progress, homework, admin "Xem bài");
//             the Writing part is held for the teacher like any course
//             writing, its AI grade is fetched in the background (and by
//             cron/courseWritingAutoGrade if Gemini is busy)
//   result  → the score sheet + per-question review (answer, key, why) +
//             the recordings' transcripts — only once submitted
//
// 🔑 Access code (CourseExamAccess, set on /admin/mindset-exams): a test is
// locked until a teacher sets a code; starting a NEW sitting needs it
// (case / spaces ignored). Resuming a running sitting never does. Staff
// (teacher / admin) start without one, to try the test.
// 📚 A test given through Lớp học needs no code: a student whose class has it
// as an active assignment (a mindset_course_lesson item, given after they
// joined) starts straight away — the assignment is the teacher's "open".
//
// The exam's exercises are never graded by /wt1/check or /submit-writing
// (wt1.controller refuses examPart exercises) — those return the key.
const WT1Lesson = require('../models/WT1Lesson');
const WT1Module = require('../models/WT1Module');
const WT1Exercise = require('../models/WT1Exercise');
const WT1Submission = require('../models/WT1Submission');
const CourseExamSession = require('../models/CourseExamSession');
const CourseExamAccess = require('../models/CourseExamAccess');
const ClassEnrollment = require('../models/ClassEnrollment');
const Assignment = require('../models/Assignment');
const wt1 = require('./wt1Service');
const grading = require('./wt1GradingService');
const { NotFoundError, ValidationError, AuthorizationError } = require('../errors/AppError');

// Answers saved / submitted this long after endsAt still count (a slow
// network, the auto-submit firing at 0:00). Later than that, the sitting is
// closed with whatever was autosaved before the deadline.
const GRACE_MS = 2 * 60 * 1000;
const MAX_ANSWERS_JSON = 60000;
const MAX_WRITING_CHARS = 6000;
const HISTORY_LIMIT = 10;

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const wordCount = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

async function loadExam(code) {
  const lesson = await WT1Lesson.findOne({ code, published: true }).lean();
  if (!lesson || !lesson.exam) throw new NotFoundError('Không tìm thấy bài thi');
  const mod = await WT1Module.findOne({ code: lesson.moduleCode }).select('courseCode title').lean();
  const exercises = await WT1Exercise.find({ lessonCode: code, published: true }).sort({ order: 1 }).lean();
  return { lesson, courseCode: (mod && mod.courseCode) || '', exercises };
}

// The exam block as the student may see it — transcripts only after submit.
function publicExam(lesson, { transcripts = false } = {}) {
  const x = lesson.exam || {};
  return {
    kind: x.kind || 'midterm', units: x.units || [], minutes: x.minutes || 0,
    parts: (x.parts || []).map((p) => ({ key: p.key, title: p.title, icon: p.icon || '', minutes: p.minutes || 0, intro: p.intro || '' })),
    audio: (x.audio || []).map((a) => ({
      key: a.key, title: a.title, url: a.url, maxPlays: a.maxPlays || 2,
      ...(transcripts ? { transcript: a.transcript || '' } : {}),
    })),
  };
}

function lessonHead(lesson, courseCode) {
  return { code: lesson.code, title: lesson.title, titleEn: lesson.titleEn || '', courseCode };
}

function sessionSummary(s) {
  return {
    id: String(s._id), attempt: s.attempt, status: s.status,
    startedAt: s.startedAt, endsAt: s.endsAt, submittedAt: s.submittedAt || null,
    autoSubmitted: !!s.autoSubmitted, result: s.result && s.result.total != null ? s.result : null,
  };
}

// Keep only answers to this exam's exercises, in the shapes the graders read.
function cleanAnswers(raw, exercises) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const ex of exercises) {
    const a = raw[ex.code];
    if (a == null) continue;
    if (grading.OBJECTIVE_TYPES.has(ex.type)) {
      if (isObj(a)) out[ex.code] = a;
    } else {
      const text = Array.isArray(a) ? a.map((x) => String(x == null ? '' : x)).join('\n\n') : String(a);
      out[ex.code] = text.slice(0, MAX_WRITING_CHARS);
    }
  }
  return out;
}

function cleanPlays(raw, lesson) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const a of (lesson.exam && lesson.exam.audio) || []) {
    const n = Number(raw[a.key]);
    if (Number.isFinite(n) && n > 0) out[a.key] = Math.min(Math.floor(n), a.maxPlays || 2);
  }
  return out;
}

const normCode = (v) => String(v == null ? '' : v).toUpperCase().replace(/\s+/g, '');

async function accessCodeOf(lessonCode) {
  const a = await CourseExamAccess.findOne({ lessonCode }).select('code').lean();
  return normCode(a && a.code);
}

// Is this test given to this student as homework in one of their classes?
// Same rules as their homework list: current enrollment, assignment still
// active (archiving it closes the test again), not given before they joined.
async function assignedTo(userId, lesson) {
  if (!userId) return false;
  const enrollments = await ClassEnrollment.find({ studentId: userId, removedAt: null })
    .select('classId studentId enrolledAt createdAt').lean();
  if (!enrollments.length) return false;
  const byClass = new Map(enrollments.map((e) => [String(e.classId), e]));
  const asgs = await Assignment.find({
    classId: { $in: enrollments.map((e) => e.classId) },
    status: 'active',
    resources: { $elemMatch: {
      kind: 'internal', resourceType: 'mindset_course_lesson',
      $or: [{ resourceId: lesson._id }, { resourceCode: lesson.code }],
    } },
  }).select('classId createdAt requiredStudentIds').lean();
  // lazy: assignmentService pulls in the whole homework stack
  const { assignedBeforeEnrollment } = require('./assignmentService');
  return asgs.some((a) => !assignedBeforeEnrollment(a, byClass.get(String(a.classId))));
}

// Throws unless this new sitting may begin.
async function checkAccess(lesson, given, staff, userId) {
  if (staff) return;
  const lessonCode = lesson.code;
  const want = await accessCodeOf(lessonCode);
  if (await assignedTo(userId, lesson)) return;
  if (!want) throw Object.assign(new AuthorizationError('Bài thi chưa mở. Chờ giáo viên cho mã vào thi rồi thử lại.'), { code: 'EXAM_LOCKED' });
  if (normCode(given) !== want) throw Object.assign(new AuthorizationError('Mã vào thi không đúng. Kiểm tra lại mã giáo viên đưa.'), { code: 'EXAM_CODE_WRONG' });
}

async function info(userId, code, { staff = false } = {}) {
  const { lesson, courseCode, exercises } = await loadExam(code);
  const sessions = await CourseExamSession.find({ userId, lessonCode: code })
    .sort({ createdAt: -1 }).limit(HISTORY_LIMIT).lean();
  const counts = exercises.reduce((a, e) => {
    const k = e.examPart || 'other';
    a[k] = (a[k] || 0) + (grading.OBJECTIVE_TYPES.has(e.type) ? (e.items || []).length : 1);
    return a;
  }, {});
  return {
    lesson: lessonHead(lesson, courseCode),
    exam: { ...publicExam(lesson), questionCounts: counts },
    sessions: sessions.map(sessionSummary),
    access: await accessView(lesson, staff, userId),
    // 🎤 the separate Speaking part (no code) + this student's tries; null = none / off
    speaking: await require('./courseExamSpeakingService').studentInfo(userId, code),
  };
}

// Students never get the code itself — only whether one is needed / set.
// Staff (who start without one) see the current code, so a teacher trying
// the test can tell whether the class's sitting is open.
async function accessView(lesson, staff, userId) {
  const current = await accessCodeOf(lesson.code);
  if (!staff) {
    if (await assignedTo(userId, lesson)) return { needCode: false, open: true, assigned: true };
    return { needCode: true, open: !!current };
  }
  return { needCode: false, open: true, staff: true, code: current, studentsOpen: !!current };
}

async function start(userId, code, { accessCode = '', staff = false } = {}) {
  const { lesson, courseCode, exercises } = await loadExam(code);
  let session = await CourseExamSession.findOne({ userId, lessonCode: code, status: 'active' });
  // A sitting left open past its time (tab closed) is handed in with what
  // was autosaved; the student lands on its result, not on a fresh test.
  if (session && Date.now() > session.endsAt.getTime() + GRACE_MS) {
    const done = await submit(userId, code, { sessionId: String(session._id), auto: true });
    return { expired: true, sessionId: done.session.id };
  }
  if (!session) {
    await checkAccess(lesson, accessCode, staff, userId);
    const last = await CourseExamSession.findOne({ userId, lessonCode: code }).sort({ attempt: -1 }).select('attempt').lean();
    const now = new Date();
    try {
      session = await CourseExamSession.create({
        userId, lessonCode: code, courseCode, attempt: ((last && last.attempt) || 0) + 1,
        startedAt: now, endsAt: new Date(now.getTime() + (lesson.exam.minutes || 80) * 60000),
      });
    } catch (err) {
      // two tabs pressing "Bắt đầu" at once — the other one won, resume it
      if (err && err.code === 11000) session = await CourseExamSession.findOne({ userId, lessonCode: code, status: 'active' });
      else throw err;
    }
  }
  return {
    lesson: lessonHead(lesson, courseCode),
    exam: publicExam(lesson),
    session: { ...sessionSummary(session), answers: session.answers || {}, plays: session.plays || {}, now: new Date() },
    exercises: exercises.map((ex) => ({
      ...wt1.sanitizeExercise(ex, courseCode),
      examPart: ex.examPart || '', examAudio: ex.examAudio || '',
    })),
  };
}

async function activeSession(userId, code, sessionId) {
  if (!sessionId || !/^[a-f0-9]{24}$/i.test(String(sessionId))) throw new ValidationError('Thiếu mã lượt thi');
  const s = await CourseExamSession.findOne({ _id: sessionId, userId, lessonCode: code });
  if (!s) throw new NotFoundError('Không tìm thấy lượt thi');
  return s;
}

async function save(userId, code, { sessionId, answers, plays } = {}) {
  if (JSON.stringify(answers || {}).length > MAX_ANSWERS_JSON) throw new ValidationError('Bài làm quá dài');
  const s = await activeSession(userId, code, sessionId);
  if (s.status !== 'active') return { saved: false, status: s.status };
  if (Date.now() > s.endsAt.getTime() + GRACE_MS) return { saved: false, expired: true };
  const { lesson, exercises } = await loadExam(code);
  const set = { answers: cleanAnswers(answers, exercises) };
  // play counts only ever go up (a reload must not give the plays back)
  const p = cleanPlays(plays, lesson);
  for (const [k, n] of Object.entries(s.plays || {})) if (!(p[k] >= n)) p[k] = n;
  set.plays = p;
  await CourseExamSession.updateOne({ _id: s._id, status: 'active' }, { $set: set });
  return { saved: true, endsAt: s.endsAt };
}

// Background AI grade of the exam's Writing — the cron picks it up again
// if Gemini is busy now. Never throws (the student already has a result).
function gradeWritingLater(ex, submissionId, text) {
  setImmediate(async () => {
    try {
      const ai = await grading.gradeWritingAI(ex, [text]);
      const sub = await WT1Submission.findById(submissionId);
      if (sub && !(sub.aiFeedback && sub.aiFeedback.bandEstimate != null)) {
        await require('./teacherReviewService').saveAiFeedback(sub, ai);
      }
    } catch (err) {
      console.warn('[CourseExam] AI writing grade deferred to cron:', err.message);
    }
  });
}

async function submit(userId, code, { sessionId, answers, plays, auto = false } = {}) {
  if (answers != null && JSON.stringify(answers).length > MAX_ANSWERS_JSON) throw new ValidationError('Bài làm quá dài');
  const s = await activeSession(userId, code, sessionId);
  if (s.status === 'submitted') return result(userId, code, String(s._id));
  // Claim the sitting first: a manual submit racing the 0:00 auto-submit
  // (or two tabs) grades it exactly once.
  const claimed = await CourseExamSession.findOneAndUpdate(
    { _id: s._id, status: 'active' }, { $set: { status: 'grading' } }, { returnDocument: 'after' },
  );
  if (!claimed) {
    const again = await CourseExamSession.findById(s._id).lean();
    if (again && again.status === 'submitted') return result(userId, code, String(s._id));
    throw new ValidationError('Bài thi đang được chấm, thử lại sau vài giây');
  }
  try {
    const { lesson, exercises } = await loadExam(code);
    const late = Date.now() > s.endsAt.getTime() + GRACE_MS;
    // After the deadline only the autosaved draft counts.
    const final = late || answers == null ? cleanAnswers(s.answers, exercises) : cleanAnswers(answers, exercises);
    const parts = {};
    let correct = 0, total = 0;
    const writing = [];
    for (const ex of exercises) {
      const key = ex.examPart || 'other';
      if (grading.OBJECTIVE_TYPES.has(ex.type)) {
        const a = final[ex.code] || {};
        const r = grading.gradeObjective(ex, a);
        await wt1.recordSubmission(userId, ex, {
          answers: a, score: r.score, correctCount: r.correctCount, maxScore: r.maxScore,
          results: r.items.map((it) => ({ id: it.id, correct: !!it.correct })),
        });
        parts[key] = parts[key] || { correct: 0, total: 0 };
        parts[key].correct += r.correctCount;
        parts[key].total += r.maxScore;
        correct += r.correctCount;
        total += r.maxScore;
      } else {
        const text = String(final[ex.code] || '').trim();
        const local = text ? grading.gradeWritingLocal(ex, [text]) : { score: 0, feedbackVi: '', checklist: [] };
        const sub = await wt1.recordSubmission(userId, ex, {
          responses: [text], score: local.score,
          // Held for the teacher (admin "Chấm bài khoá học"); a blank answer
          // has nothing to wait for.
          ...(text ? { awaitingTeacher: true } : {}),
          localFeedback: { feedbackVi: local.feedbackVi, checklist: local.checklist, aiUnavailable: !!text, exam: true },
        });
        writing.push({ exerciseCode: ex.code, submissionId: sub._id, words: wordCount(text) });
        if (text) gradeWritingLater(ex, sub._id, text);
      }
    }
    await CourseExamSession.updateOne({ _id: s._id }, {
      $set: {
        status: 'submitted', submittedAt: new Date(), autoSubmitted: !!auto || late,
        answers: final, plays: { ...(s.plays || {}), ...cleanPlays(plays, lesson) },
        result: { correct, total, percent: total ? Math.round((correct / total) * 100) : 0, parts },
        writing,
      },
    });
  } catch (err) {
    // put it back so the student can hand it in again
    await CourseExamSession.updateOne({ _id: s._id, status: 'grading' }, { $set: { status: 'active' } });
    throw err;
  }
  return result(userId, code, String(s._id));
}

function writingView(sub) {
  if (!sub) return { status: 'missing' };
  const text = (sub.responses || []).join('\n\n');
  const base = { text, words: wordCount(text), submittedAt: sub.createdAt };
  if (!text.trim()) return { ...base, status: 'blank' };
  if (sub.teacherReview && sub.teacherReview.reviewedAt) {
    return {
      ...base, status: 'reviewed',
      band: sub.teacherReview.band ?? (sub.aiFeedback && sub.aiFeedback.bandEstimate) ?? null,
      note: sub.teacherReview.note || '',
      reviewerName: sub.teacherReview.reviewerName || '',
      feedbackVi: (sub.aiFeedback && sub.aiFeedback.feedbackVi) || '',
      corrections: (sub.aiFeedback && sub.aiFeedback.corrections) || [],
    };
  }
  return { ...base, status: 'pending' };
}

async function result(userId, code, sessionId, { staff = false } = {}) {
  if (!sessionId || !/^[a-f0-9]{24}$/i.test(String(sessionId))) throw new ValidationError('Thiếu mã lượt thi');
  const s = await CourseExamSession.findOne({ _id: sessionId, lessonCode: code, ...(staff ? {} : { userId }) }).lean();
  if (!s) throw new NotFoundError('Không tìm thấy lượt thi (lịch sử chỉ lưu 3 tháng)');
  if (s.status !== 'submitted') throw new AuthorizationError('Lượt thi này chưa nộp');
  const { lesson, courseCode, exercises } = await loadExam(code);
  const subIds = (s.writing || []).map((w) => w.submissionId).filter(Boolean);
  const subs = subIds.length ? await WT1Submission.find({ _id: { $in: subIds } }).lean() : [];
  const subById = new Map(subs.map((x) => [String(x._id), x]));
  return {
    lesson: lessonHead(lesson, courseCode),
    exam: publicExam(lesson, { transcripts: true }),
    session: sessionSummary(s),
    exercises: reviewExercises(exercises, s.answers || {}, s.writing || [], subById),
  };
}

// Every exercise with the key, the "why" and (for a sitting) the student's
// answers / Writing status — the result page, the admin "Xem bài" and the
// admin "Xem đề + đáp án" (no answers) all read this.
function reviewExercises(exercises, answers = {}, writing = [], subById = new Map()) {
  return exercises.map((ex) => {
    const base = {
      code: ex.code, type: ex.type, title: ex.title, instruction: ex.instruction,
      examPart: ex.examPart || '', examAudio: ex.examAudio || '', stimulus: ex.stimulus || null,
    };
    if (!grading.OBJECTIVE_TYPES.has(ex.type)) {
      const w = writing.find((x) => x.exerciseCode === ex.code);
      const sampleAnswer = (ex.rubric && ex.rubric.sampleAnswer) || '';
      return {
        ...base, rubric: { minWords: ex.rubric && ex.rubric.minWords, maxWords: ex.rubric && ex.rubric.maxWords },
        sampleAnswer, writing: writingView(w && subById.get(String(w.submissionId))),
        ...(w && w.submissionId ? { submissionId: String(w.submissionId) } : {}),
      };
    }
    const a = answers[ex.code] || {};
    const r = grading.gradeObjective(ex, a);
    return {
      ...base,
      items: (ex.items || []).map((it, i) => ({
        id: it.id, prompt: it.prompt || '', left: it.left || '',
        options: ex.type === 'mcq' ? (it.options || []) : undefined,
        answer: a[it.id] == null ? null : a[it.id],
        correct: !!(r.items[i] && r.items[i].correct),
        correctAnswer: (r.items[i] && r.items[i].correctAnswer) || '',
        explanation: it.explanation || '',
      })),
    };
  });
}

module.exports = { GRACE_MS, normCode, info, start, save, submit, result, publicExam, loadExam, reviewExercises, writingView, sessionSummary };
