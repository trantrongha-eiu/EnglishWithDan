'use strict';

// Teacher review queue — "Chấm bài khoá học & Speaking" (admin
// /submission-reviews). Every open-ended submission a student makes is
// AI-graded on submit; what happens next depends on the kind:
//
//  - kind 'writing'  = course writing (WT1Submission whose exercise is
//    sentence_writing / paragraph_writing / full_task1 — every course on the
//    WT1 stack, Mindset included). Since 2026-11-14 the AI/rubric grade is
//    HELD (WT1Submission.awaitingTeacher): the student only sees "chờ giáo
//    viên xác nhận" until the teacher, who sees the AI band here, confirms
//    or corrects it (can also re-run the AI). Confirming releases the
//    teacher's band + note AND the AI feedback to the student. These are
//    the "chờ chấm" rows (sidebar badge).
//  - kind 'speaking' = course speaking_response + standalone Speaking
//    practice (SpeakingAttempt, minus the course mirrors tagged
//    source:'course'). The AI grade goes straight to the student, so an
//    AI-graded answer never counts as "chờ chấm" (the teacher can still
//    listen and add a grade/comment from the tab). The only speaking rows
//    that wait on the teacher are the ones the AI could NOT grade — status
//    'error', or still 'pending' after STUCK_PENDING_MS (mock test with no
//    transcript, crashed grade): the student got nothing, and a mock run
//    waits on that band. Course speaking never ends up there (an AI failure
//    503s and stores nothing). EXCEPTION (2026-12-21): the Mindset exam
//    Speaking part (SpeakingAttempt.awaitingTeacher, utils/speakingHeld.js)
//    is HELD like course writing — the student sees nothing until the
//    teacher confirms, so those rows are "chờ chấm" too.
//
// Confirming writes `teacherReview` on the row (models/shared/
// teacherReviewSchema.js) and sends the student an inbox message; the
// student also sees the comment in that attempt's Lịch sử view.
//
// The IELTS Writing tests (WritingAttempt) keep their own grading page
// (admin "Chấm bài Writing", routes/admin/writingGrading.js).
//
// Only rows created on/after QUEUE_CUTOFF are queued, so the ~3 months of
// history from before this feature existed doesn't flood the queue.

const mongoose = require('mongoose');
const { userIdsMatching } = require('../utils/userSearch');
const WT1Submission = require('../models/WT1Submission');
const WT1Exercise = require('../models/WT1Exercise');
const WT1Lesson = require('../models/WT1Lesson');
const WT1Module = require('../models/WT1Module');
const WT1Course = require('../models/WT1Course');
const SpeakingAttempt = require('../models/SpeakingAttempt');
const SpeakingQuestion = require('../models/SpeakingQuestion');
const User = require('../models/User');
const Message = require('../models/Message');
const wt1Service = require('./wt1Service');
const grading = require('./wt1GradingService');
const geminiService = require('./geminiService');
const logger = require('../utils/logger');
const speakingHeld = require('../utils/speakingHeld');
const { NotFoundError, ValidationError, AppError } = require('../errors/AppError');

const QUEUE_CUTOFF = new Date('2026-11-12T00:00:00+07:00');
const WRITING_TYPES = ['sentence_writing', 'paragraph_writing', 'full_task1'];
const SPEAKING_TYPES = ['speaking_response'];
const SOURCES = new Set(['course', 'speaking']);
const KINDS = new Set(['writing', 'speaking']);

const SCORE_KEYS = {
  writing: ['taskAchievement', 'coherence', 'lexical', 'grammar'],
  speaking: ['fluency', 'vocabulary', 'grammar', 'pronunciation'],
};
const SCORE_LABELS = {
  taskAchievement: 'Task Achievement', coherence: 'Coherence & Cohesion', lexical: 'Lexical Resource',
  grammar: 'Grammar', fluency: 'Fluency & Coherence', vocabulary: 'Lexical Resource', pronunciation: 'Pronunciation',
};

// Student-facing course page, for the "xem lại ở đâu" line of the message.
const COURSE_PAGES = {
  'IELTS-W-T1': '/app/writing-task1', 'IELTS-W-T2': '/app/writing-task2-course',
  'SPEAKING-1': '/app/speaking-1', 'SPEAKING-2': '/app/speaking-2', 'SPEAKING-3': '/app/speaking-3',
  'WRITING-1': '/app/writing-1', 'WRITING-2': '/app/writing-2', 'WRITING-3': '/app/writing-3',
  'MINDSET-0': '/app/mindset-0', 'MINDSET-1': '/app/mindset-1', 'MINDSET-2': '/app/mindset-2',
};

const NOTE_MAX = 4000;

function displayName(u) {
  if (!u) return '–';
  return [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || '–';
}

function reviewedFilter(status) {
  if (status === 'pending') return { 'teacherReview.reviewedAt': null };
  if (status === 'done') return { 'teacherReview.reviewedAt': { $ne: null } };
  return {};
}

async function exercisesOfTypes(types) {
  return WT1Exercise.find({ type: { $in: types } }).select('code title type lessonCode').lean();
}

// full name in any order, accents optional (utils/userSearch)
async function studentIdsMatching(search) {
  return userIdsMatching(search, { limit: 500 });
}

function courseQuery(codes, status, userIds) {
  return {
    exerciseCode: { $in: codes }, status: { $ne: 'draft' }, createdAt: { $gte: QUEUE_CUTOFF },
    ...reviewedFilter(status),
    ...(userIds ? { userId: { $in: userIds } } : {}),
  };
}

// An attempt still 'pending' this long after it was made never got an AI
// grade — the mock test's Speaking step saved with no transcript/recording,
// or the server restarted mid-grade. It used to be left out of the queue
// for good, so nobody ever graded it (and the mock run waited forever).
const STUCK_PENDING_MS = 10 * 60 * 1000;

function speakingQuery(status, userIds) {
  const noAiGrade = [
    { status: 'error' },
    { status: 'pending', createdAt: { $lt: new Date(Date.now() - STUCK_PENDING_MS) } },
  ];
  // a Mindset exam try held for the teacher (awaitingTeacher) waits even
  // with its AI grade (reviewedFilter adds "not reviewed yet")
  const heldExam = { status: 'analyzed', awaitingTeacher: true };
  return {
    source: { $ne: 'course' },
    // "pending" = the answers the AI couldn't grade + held exam tries (see top).
    $or: status === 'pending' ? [...noAiGrade, heldExam] : [{ status: 'analyzed' }, ...noAiGrade],
    'aiFeedback.noGenuineAnswer': { $ne: true }, createdAt: { $gte: QUEUE_CUTOFF },
    ...reviewedFilter(status),
    ...(userIds ? { userId: { $in: userIds } } : {}),
  };
}

// lessonCode → { lessonTitle, courseCode, courseTitle }
async function lessonContext(lessonCodes) {
  const codes = [...new Set(lessonCodes.filter(Boolean))];
  if (!codes.length) return {};
  const lessons = await WT1Lesson.find({ code: { $in: codes } }).select('code title moduleCode').lean();
  const mods = await WT1Module.find({ code: { $in: [...new Set(lessons.map((l) => l.moduleCode))] } }).select('code courseCode').lean();
  const courseOfMod = Object.fromEntries(mods.map((m) => [m.code, m.courseCode]));
  const courses = await WT1Course.find({ code: { $in: [...new Set(mods.map((m) => m.courseCode))] } }).select('code title').lean();
  const courseTitle = Object.fromEntries(courses.map((c) => [c.code, c.title]));
  return Object.fromEntries(lessons.map((l) => {
    const cc = courseOfMod[l.moduleCode] || '';
    return [l.code, { lessonTitle: l.title || l.code, courseCode: cc, courseTitle: courseTitle[cc] || cc }];
  }));
}

const wordCount = (arr) => (arr || []).join(' ').split(/\s+/).filter(Boolean).length;

async function courseRows(subs, exByCode) {
  const ctx = await lessonContext(subs.map((s) => s.lessonCode));
  return subs.map((s) => {
    const ex = exByCode[s.exerciseCode] || {};
    const c = ctx[s.lessonCode] || {};
    const items = s.itemResults || [];
    return {
      source: 'course', id: s._id, createdAt: s.createdAt,
      student: { id: s.userId?._id, name: displayName(s.userId), username: s.userId?.username || '' },
      title: ex.title || s.exerciseCode,
      context: [c.courseTitle, c.lessonTitle].filter(Boolean).join(' · '),
      exerciseType: ex.type || '', attempt: s.attempt,
      aiBand: s.aiFeedback?.bandEstimate ?? null,
      score: s.aiFeedback ? null : (s.score ?? null),
      aiUnavailable: !!(s.localFeedback && s.localFeedback.aiUnavailable),
      // The student hasn't seen any grade yet — waiting on this confirm.
      held: !!s.awaitingTeacher && !s.teacherReview?.reviewedAt,
      words: ex.type === 'speaking_response' ? null : wordCount(s.responses),
      hasAudio: !!(s.audioUrl || items.some((r) => r.audioUrl)),
      teacherBand: s.teacherReview?.band ?? null,
      reviewedAt: s.teacherReview?.reviewedAt || null, reviewerName: s.teacherReview?.reviewerName || '',
    };
  });
}

// "Luyện Speaking · Part 2 · Topic" / "Mock Test" / "Bài thi Mindset · M0-FIN-L1"
function speakingContext(a) {
  if (a.courseExam) return `🎤 Bài thi Mindset · Speaking · ${a.courseExam}`;
  return a.topic === 'Full Mock Test' ? 'Luyện Speaking · Mock Test' : `Luyện Speaking · Part ${a.part}${a.topic ? ` · ${a.topic}` : ''}`;
}

function speakingRows(attempts) {
  return attempts.map((a) => ({
    source: 'speaking', id: a._id, createdAt: a.createdAt,
    student: { id: a.userId?._id, name: displayName(a.userId), username: a.userId?.username || '' },
    title: a.question || a.topic || 'Speaking',
    context: speakingContext(a),
    exerciseType: 'speaking', attempt: null,
    held: speakingHeld.isHeld(a),
    aiBand: a.aiFeedback?.overallBand || null, score: null, aiUnavailable: a.status !== 'analyzed',
    words: null, hasAudio: !!(a.audioUrl || (a.audioClips || []).length),
    teacherBand: a.teacherReview?.band ?? null,
    reviewedAt: a.teacherReview?.reviewedAt || null, reviewerName: a.teacherReview?.reviewerName || '',
  }));
}

const USER_FIELDS = 'username firstName lastName';
const COURSE_LIST_FIELDS = 'userId exerciseCode lessonCode attempt createdAt score responses aiFeedback.bandEstimate localFeedback.aiUnavailable audioUrl itemResults.audioUrl teacherReview awaitingTeacher';
const SPEAKING_LIST_FIELDS = 'userId topic part question createdAt status audioUrl audioClips.url aiFeedback.overallBand teacherReview courseExam awaitingTeacher';

async function list({ kind = 'writing', status = 'pending', search, page = 1, limit = 30 } = {}) {
  if (!KINDS.has(kind)) throw new ValidationError('kind phải là writing hoặc speaking');
  const pg = Math.max(1, parseInt(page, 10) || 1);
  const lim = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
  const userIds = await studentIdsMatching(search);
  const exs = await exercisesOfTypes(kind === 'writing' ? WRITING_TYPES : SPEAKING_TYPES);
  const exByCode = Object.fromEntries(exs.map((e) => [e.code, e]));
  const cq = courseQuery(Object.keys(exByCode), status, userIds);

  if (kind === 'writing') {
    const [subs, total, aiReady] = await Promise.all([
      WT1Submission.find(cq).select(COURSE_LIST_FIELDS).populate('userId', USER_FIELDS)
        .sort({ createdAt: -1 }).skip((pg - 1) * lim).limit(lim).lean(),
      WT1Submission.countDocuments(cq),
      // pending rows with an AI band = what "Gửi tất cả" would send
      countAiReady(Object.keys(exByCode), userIds),
    ]);
    return { rows: await courseRows(subs, exByCode), total, aiReady, page: pg, limit: lim };
  }

  // Speaking spans two collections: take the newest (page × limit) of each,
  // merge by date and cut the requested page out of the merged list.
  // Course speaking always has its AI grade (a failed grade stores
  // nothing), so it's never in the "pending" (AI couldn't grade) list.
  const sq = speakingQuery(status, userIds);
  const upto = pg * lim;
  const withCourse = status !== 'pending';
  const [subs, attempts, totalA, totalB] = await Promise.all([
    withCourse ? WT1Submission.find(cq).select(COURSE_LIST_FIELDS).populate('userId', USER_FIELDS).sort({ createdAt: -1 }).limit(upto).lean() : [],
    SpeakingAttempt.find(sq).select(SPEAKING_LIST_FIELDS).populate('userId', USER_FIELDS).sort({ createdAt: -1 }).limit(upto).lean(),
    withCourse ? WT1Submission.countDocuments(cq) : 0,
    SpeakingAttempt.countDocuments(sq),
  ]);
  const merged = [...(await courseRows(subs, exByCode)), ...speakingRows(attempts)]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice((pg - 1) * lim, upto);
  return { rows: merged, total: totalA + totalB, page: pg, limit: lim };
}

// Pending counts per tab (+ the sidebar badge, which is their sum):
// course writing held for the teacher + speaking the AI couldn't grade.
async function counts() {
  const wEx = await exercisesOfTypes(WRITING_TYPES);
  const [writing, speaking] = await Promise.all([
    WT1Submission.countDocuments(courseQuery(wEx.map((e) => e.code), 'pending', null)),
    SpeakingAttempt.countDocuments(speakingQuery('pending', null)),
  ]);
  return { writing, speaking };
}

function assertSource(source, id) {
  if (!SOURCES.has(source)) throw new ValidationError('Nguồn bài không hợp lệ');
  if (!mongoose.isValidObjectId(id)) throw new NotFoundError('Không tìm thấy bài làm');
}

// Everything the grading modal needs for one submission.
async function getDetail(source, id) {
  assertSource(source, id);
  if (source === 'course') {
    const data = await wt1Service.getSubmissionReview(id);
    if (!data || !data.ex || data.review.kind === 'objective') throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
    const ctx = (await lessonContext([data.sub.lessonCode]))[data.sub.lessonCode] || {};
    const rubric = data.ex.rubric || {};
    return {
      source, kind: data.review.kind,
      student: { id: data.sub.userId?._id, name: displayName(data.sub.userId), username: data.sub.userId?.username || '' },
      context: [ctx.courseTitle, ctx.lessonTitle].filter(Boolean).join(' · '),
      review: data.review,
      rubric: { minWords: rubric.minWords || null, maxWords: rubric.maxWords || null, targetStructures: rubric.targetStructures || [] },
      teacherReview: data.sub.teacherReview?.reviewedAt ? data.sub.teacherReview : null,
      held: wt1Service.heldForTeacher(data.sub),
      scoreKeys: SCORE_KEYS[data.review.kind === 'speaking' ? 'speaking' : 'writing'],
    };
  }
  const a = await SpeakingAttempt.findById(id).populate('userId', `${USER_FIELDS} email`).lean();
  if (!a) throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
  return {
    source, kind: 'speaking',
    student: { id: a.userId?._id, name: displayName(a.userId), username: a.userId?.username || '' },
    context: speakingContext(a),
    attempt: { ...a, userId: undefined },
    teacherReview: a.teacherReview?.reviewedAt ? a.teacherReview : null,
    held: speakingHeld.isHeld(a),
    scoreKeys: SCORE_KEYS.speaking,
  };
}

function cleanBand(v, label) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 9 || Math.round(n * 2) !== n * 2) {
    throw new ValidationError(`${label}: band phải từ 0 đến 9, bước 0.5`);
  }
  return n;
}

function cleanReview(kind, body) {
  const b = body || {};
  const band = cleanBand(b.band, 'Band tổng');
  let scores;
  if (b.scores && typeof b.scores === 'object') {
    scores = {};
    for (const k of SCORE_KEYS[kind]) {
      const v = cleanBand(b.scores[k], SCORE_LABELS[k] || k);
      if (v != null) scores[k] = v;
    }
    if (!Object.keys(scores).length) scores = undefined;
  }
  const note = String(b.note == null ? '' : b.note).trim();
  if (note.length > NOTE_MAX) throw new ValidationError(`Nhận xét tối đa ${NOTE_MAX} ký tự`);
  const highlights = cleanHighlights(b.highlights);
  if (band == null && !note && !highlights.length) throw new ValidationError('Hãy cho band hoặc viết nhận xét trước khi gửi');
  return { band, scores, note, highlights };
}

const HIGHLIGHTS_MAX = 40;
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

// [{ quote, type, fix, note }] — junk/empty rows dropped, capped.
function cleanHighlights(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const h of arr) {
    if (!h || typeof h !== 'object') continue;
    const quote = clip(h.quote, 300);
    if (!quote) continue;
    out.push({ quote, type: h.type === 'unnatural' ? 'unnatural' : 'error', fix: clip(h.fix, 300), note: clip(h.note, 400) });
    if (out.length >= HIGHLIGHTS_MAX) break;
  }
  return out;
}

const fmtBand = (n) => (n == null ? '–' : Number(n).toFixed(1));

function messageBody({ title, context, review, page, updated, released, rewrite }) {
  const lines = [
    updated
      ? `💬 Giáo viên đã cập nhật nhận xét cho bài "${title}".`
      : `💬 Giáo viên đã chấm bài "${title}" của bạn.`,
  ];
  if (context) lines.push(`(${context})`);
  lines.push('');
  if (review.band != null) lines.push(`• Band giáo viên chấm: ${fmtBand(review.band)}`);
  const sc = review.scores || {};
  const scoreLine = Object.keys(sc).map((k) => `${SCORE_LABELS[k] || k}: ${fmtBand(sc[k])}`).join(' · ');
  if (scoreLine) lines.push(`• ${scoreLine}`);
  if (review.note) lines.push('', 'Nhận xét của giáo viên:', review.note);
  const hs = review.highlights || [];
  if (hs.length) {
    const nErr = hs.filter((h) => h.type !== 'unnatural').length;
    lines.push('', `Giáo viên đã đánh dấu ${nErr} lỗi sai và ${hs.length - nErr} cụm chưa tự nhiên trong bài nói (tô màu ngay trong transcript):`);
    hs.slice(0, 12).forEach((h, i) => lines.push(`${i + 1}. ${h.type === 'unnatural' ? '🟡' : '🔴'} "${h.quote}"${h.fix ? ` → "${h.fix}"` : ''}${h.note ? ` — ${h.note}` : ''}`));
    if (hs.length > 12) lines.push(`… và ${hs.length - 12} chỗ nữa trong bài làm.`);
  }
  if (released) lines.push('', 'Nhận xét chi tiết (lỗi cần sửa, cấu trúc đã dùng) cũng đã mở trong bài làm.');
  if (rewrite) {
    lines.push('', '✍️ Bài dưới Band 6.0 — bước tiếp theo: VIẾT LẠI bài này theo nhận xét (mở lại bài trong khoá học → "Viết lại bài này"). ' +
      'Phải viết lại xong mới làm được bài viết hoàn chỉnh mới.');
  }
  lines.push('', page
    ? `Xem lại bài làm: mở ${page} → nút "Lịch sử" của bài này.`
    : 'Xem lại bài làm ở tab "Lịch sử" trang Luyện Speaking.');
  return lines.join('\n');
}

async function notifyStudent(actor, toId, subject, body) {
  try {
    await Message.create({ fromId: actor._id, fromName: displayName(actor) === '–' ? 'EnglishWithDan' : displayName(actor), toId, subject, body, type: 'personal' });
  } catch (err) {
    logger.error('teacher-review', 'notify failed', { toId: String(toId), errorMessage: err.message });
  }
}

// Save the teacher's grade/comment and message the student. Re-saving an
// already-reviewed row updates it (and tells the student it was updated).
async function submitReview(source, id, body, actor) {
  assertSource(source, id);
  const now = new Date();
  if (source === 'course') {
    const sub = await WT1Submission.findOne({ _id: id, status: { $ne: 'draft' } });
    if (!sub) throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
    const ex = await WT1Exercise.findOne({ code: sub.exerciseCode }).select('code title type').lean();
    if (!ex || grading.OBJECTIVE_TYPES.has(ex.type)) throw new ValidationError('Bài này chấm tự động, không cần giáo viên chấm');
    const kind = ex.type === 'speaking_response' ? 'speaking' : 'writing';
    const review = cleanReview(kind, body);
    const updated = !!sub.teacherReview?.reviewedAt;
    // First confirm of a held course-writing grade: the AI/rubric feedback
    // opens for the student together with the teacher's grade.
    const released = !updated && !!sub.awaitingTeacher && !!(sub.aiFeedback || sub.localFeedback);
    sub.teacherReview = { ...review, reviewedBy: actor._id, reviewerName: displayName(actor), reviewedAt: now };
    await sub.save();
    const ctx = (await lessonContext([sub.lessonCode]))[sub.lessonCode] || {};
    await notifyStudent(actor, sub.userId, `💬 Giáo viên đã chấm: ${ex.title || ex.code}`, messageBody({
      title: ex.title || ex.code, context: [ctx.courseTitle, ctx.lessonTitle].filter(Boolean).join(' · '),
      review, page: COURSE_PAGES[ctx.courseCode] || '', updated, released,
      // first confirm of a full essay → it now owes a rewrite
      rewrite: !updated && wt1Service.needsRewrite(sub) && await wt1Service.isRewriteExercise(ex.code),
    }));
    return { teacherReview: sub.teacherReview.toObject ? sub.teacherReview.toObject() : sub.teacherReview };
  }
  const a = await SpeakingAttempt.findById(id);
  if (!a) throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
  const review = cleanReview('speaking', body);
  const updated = !!a.teacherReview?.reviewedAt;
  // first confirm of a held exam try: the AI feedback opens with it
  const released = !updated && speakingHeld.isHeld(a) && a.status === 'analyzed';
  a.teacherReview = { ...review, reviewedBy: actor._id, reviewerName: displayName(actor), reviewedAt: now };
  await a.save();
  if (a.courseExam) {
    const title = `${a.question || 'Bài thi Mindset — Speaking'}`;
    await notifyStudent(actor, a.userId, `💬 Đã có điểm bài thi Speaking${review.band != null ? `: Band ${fmtBand(review.band)}` : ''}`, messageBody({
      title, context: '', review, page: `/app/mindset-exam?lesson=${a.courseExam}`, updated, released,
    }).replace(/→ nút "Lịch sử" của bài này\./, '→ phần 🎤 Speaking → "Xem nhận xét".'));
  } else {
    const title = a.topic === 'Full Mock Test' ? 'Speaking Mock Test' : (a.question || a.topic || 'Speaking');
    await notifyStudent(actor, a.userId, `💬 Giáo viên đã chấm bài Speaking`, messageBody({
      title, context: a.topic && a.topic !== 'Full Mock Test' ? `Part ${a.part} · ${a.topic}` : '', review, page: '', updated,
    }));
  }
  return { teacherReview: a.teacherReview.toObject ? a.teacherReview.toObject() : a.teacherReview };
}

// ── "Gửi tất cả bài AI đã chấm" (user request 2026-12-14) ─────────────────
// Course writing rows still waiting on the teacher that already HAVE an AI
// band: confirm each with that band — exactly what one click on the modal's
// "Gửi" does (AI band rounded to .5, no criteria, no note) — so the student
// gets the grade + AI feedback + the inbox message. Rows with no AI band
// yet ("–", AI busy / cron not run) stay in the queue. Follows the list's
// search box, so the teacher can send one student's rows only.
const BULK_MAX = 300;

function aiReadyQuery(codes, userIds) {
  return { ...courseQuery(codes, 'pending', userIds), 'aiFeedback.bandEstimate': { $gt: 0 } };
}

async function countAiReady(codes, userIds) {
  return WT1Submission.countDocuments(aiReadyQuery(codes, userIds));
}

async function confirmAllAi({ search } = {}, actor) {
  const userIds = await studentIdsMatching(search);
  const codes = (await exercisesOfTypes(WRITING_TYPES)).map((e) => e.code);
  const subs = await WT1Submission.find(aiReadyQuery(codes, userIds))
    .select('_id aiFeedback.bandEstimate').sort({ createdAt: 1 }).limit(BULK_MAX).lean();
  let sent = 0;
  const failed = [];
  for (const s of subs) {
    const band = Math.min(9, Math.max(0, Math.round(Number(s.aiFeedback.bandEstimate) * 2) / 2));
    try {
      await submitReview('course', String(s._id), { band }, actor);
      sent += 1;
    } catch (err) {
      failed.push({ id: s._id, message: err.message });
      logger.error('teacher-review', 'bulk confirm failed', { id: String(s._id), errorMessage: err.message });
    }
  }
  const remaining = await countAiReady(codes, userIds);
  return { sent, failed: failed.length, remaining };
}

// Store a fresh AI grade on a course writing row. Clears the "AI bận lúc
// nộp" flag (the queue's "AI lỗi/bận" tag) and the auto-retry bookkeeping.
async function saveAiFeedback(sub, ai) {
  const { graded, ...aiFeedback } = ai;
  sub.aiFeedback = aiFeedback;
  if (sub.localFeedback && sub.localFeedback.aiUnavailable) {
    sub.localFeedback = { ...sub.localFeedback, aiUnavailable: false, aiRegradedAt: new Date() };
  }
  sub.aiRetry = undefined;
  await sub.save();
}

// Re-run the AI grader on a course writing submission (e.g. Gemini was busy
// at submit time and the student only got the rubric fallback, or the
// exercise is sentence_writing which is AI-graded by the cron, not on submit). Replaces
// aiFeedback on that row; the lesson gate isn't touched (it already counted
// the submission when it was made).
async function aiRegrade(id) {
  assertSource('course', id);
  const sub = await WT1Submission.findOne({ _id: id, status: { $ne: 'draft' } });
  if (!sub) throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
  const ex = await WT1Exercise.findOne({ code: sub.exerciseCode }).lean();
  if (!ex || !WRITING_TYPES.includes(ex.type)) throw new ValidationError('Chỉ chấm lại AI được cho bài viết');
  if (!(sub.responses || []).some((r) => String(r || '').trim())) throw new ValidationError('Bài viết trống');
  let ai;
  try {
    ai = await grading.gradeWritingAI(ex, sub.responses);
  } catch (err) {
    throw new AppError(err.isOverloaded ? 'AI đang quá tải, thử lại sau ít phút.' : `AI chấm lỗi: ${err.message}`, 503);
  }
  await saveAiFeedback(sub, ai);
  return getDetail('course', id);
}

// ── Auto re-grade (cron/courseWritingAutoGrade.js, every 10 minutes) ──────
// Course writing rows still without an AI band: paragraph_writing /
// full_task1 submitted while Gemini was busy (the student only got the
// rubric fallback — "AI lỗi/bận" in the queue), and every sentence_writing
// ("Viết câu") row — those are rubric-graded instantly on submit and get
// their AI grade here, so the teacher only has to confirm it (user request
// 2026-12-13; ~25 a week, well inside the Gemini quota). Same idea as the IELTS Writing
// tests' cron/writingAutoGrade.js: a few per tick, one at a time, stop on
// an overload (it'll be there next tick). A row that keeps failing for a
// non-overload reason is given up on after AUTO_MAX_TRIES ticks (the
// teacher's "Chấm bằng AI" / external-AI paste still work).
const AI_WRITING_TYPES = WRITING_TYPES;
const AUTO_BATCH = 5;
const AUTO_MAX_TRIES = 6;
const AUTO_DELAY_MS = 3000;
let autoRunning = false;
let systemSenderCache = null;

async function systemSender() {
  if (systemSenderCache) return systemSenderCache;
  const admin = await User.findOne({ role: 'admin' }).sort({ createdAt: 1 }).select('_id').lean();
  if (admin) systemSenderCache = { _id: admin._id, firstName: 'EnglishWithDan' };
  return systemSenderCache;
}

async function notifyAiGraded(sub, ex) {
  const sender = await systemSender();
  if (!sender) return;
  const ctx = (await lessonContext([sub.lessonCode]))[sub.lessonCode] || {};
  const page = COURSE_PAGES[ctx.courseCode] || '';
  const band = sub.aiFeedback?.bandEstimate;
  const title = ex.title || ex.code;
  const body = [
    `🤖 AI đã chấm xong bài "${title}".`,
    ...([ctx.courseTitle, ctx.lessonTitle].filter(Boolean).length ? [`(${[ctx.courseTitle, ctx.lessonTitle].filter(Boolean).join(' · ')})`] : []),
    '',
    `• Band AI: ${fmtBand(band)}`,
    '',
    'Lúc bạn nộp AI đang bận nên bạn mới nhận điểm sơ bộ theo rubric — giờ đã có nhận xét chi tiết và lỗi cần sửa.',
    page ? `Xem lại: mở ${page} → nút "Lịch sử" của bài này.` : 'Xem lại ở nút "Lịch sử" của bài này.',
  ].join('\n');
  await notifyStudent(sender, sub.userId, `🤖 AI đã chấm: ${title} — Band ${fmtBand(band)}`, body);
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function autoRegradePending({ limit = AUTO_BATCH, delayMs = AUTO_DELAY_MS } = {}) {
  if (autoRunning) return { skipped: true };
  autoRunning = true;
  let graded = 0, failed = 0, overloaded = false;
  try {
    const exs = await WT1Exercise.find({ type: { $in: AI_WRITING_TYPES } }).lean();
    const exByCode = Object.fromEntries(exs.map((e) => [e.code, e]));
    if (!exs.length) return { graded, failed, overloaded };
    const subs = await WT1Submission.find({
      exerciseCode: { $in: Object.keys(exByCode) }, status: { $ne: 'draft' }, createdAt: { $gte: QUEUE_CUTOFF },
      'aiFeedback.bandEstimate': null, 'teacherReview.reviewedAt': null,
      'aiRetry.tries': { $not: { $gte: AUTO_MAX_TRIES } },
    }).sort({ createdAt: 1 }).limit(limit);

    for (let i = 0; i < subs.length; i++) {
      const sub = subs[i];
      const ex = exByCode[sub.exerciseCode];
      if (!(sub.responses || []).some((r) => String(r || '').trim())) {
        sub.aiRetry = { tries: AUTO_MAX_TRIES, lastError: 'empty', lastAt: new Date() };
        await sub.save();
        continue;
      }
      try {
        const ai = await grading.gradeWritingAI(ex, sub.responses);
        const wasBusy = !!(sub.localFeedback && sub.localFeedback.aiUnavailable);
        await saveAiFeedback(sub, ai);
        graded++;
        // A held grade (awaitingTeacher) goes to the teacher, not the
        // student — they hear about it when the teacher confirms. Only rows
        // from before the hold (student already saw the rubric fallback)
        // still get the "AI đã chấm xong" message.
        if (wasBusy && !sub.awaitingTeacher) await notifyAiGraded(sub, ex);
      } catch (err) {
        if (err.isOverloaded) { overloaded = true; break; } // next tick
        failed++;
        sub.aiRetry = { tries: ((sub.aiRetry && sub.aiRetry.tries) || 0) + 1, lastError: String(err.message || 'error').slice(0, 300), lastAt: new Date() };
        await sub.save().catch(() => {});
        logger.error('teacher-review', 'auto AI re-grade failed', { id: String(sub._id), errorMessage: err.message });
      }
      if (i < subs.length - 1 && delayMs) await sleep(delayMs);
    }
  } finally {
    autoRunning = false;
  }
  if (graded || failed || overloaded) logger.info('teacher-review', 'auto AI re-grade run', { graded, failed, overloaded });
  return { graded, failed, overloaded };
}

// ── "📋 Copy prompt" — grade with an outside AI (ChatGPT, Claude…) ─────────
// The full grading prompt + question + the student's answer as one text the
// teacher pastes into another AI; its reply is pasted back into the modal
// (parsed client-side into the teacher's band/criteria/comment).
// Extra block for the outside AI (the in-app grader doesn't use it): mark
// every mistake AND every unnatural phrase so the student sees them
// highlighted on their own transcript (teacherReview.highlights).
const HIGHLIGHT_INSTRUCTIONS = `═══════════════════════════════════════════
EXTRA KEY — "highlights" (REQUIRED; this overrides "these keys, no others")
Add one more top-level key to the JSON:
  "highlights": [
    { "quote": "", "type": "error", "fix": "", "note": "" }
  ]
Go through the candidate's answer sentence by sentence and list:
- type "error": every real mistake — grammar (tense, agreement, articles, prepositions, word form, plurals, word order), wrong word choice, wrong collocation, missing/extra words.
- type "unnatural": phrases that are understandable but NOT what a fluent English speaker would say — literal translations from Vietnamese ("Vietglish"), awkward or stiff phrasing, over-formal/written language in speech, odd collocations, overused fillers or textbook clichés ("In my opinion I think", "very very", "nowadays, with the development of…").
Rules for highlights:
- quote: copied VERBATIM from the candidate's answer (never from a question line), the SHORTEST stretch that shows the problem (usually 1-8 words), so it can be found and highlighted in the transcript. One problem per item; do not repeat the same quote.
- fix: the corrected / natural version of exactly that stretch (what a fluent speaker would say).
- note: a short explanation in Vietnamese (1 sentence) of why it is wrong or unnatural.
- Order the items as they appear in the answer. Up to 25 items; include every error that matters for the band, then the most noticeable unnatural phrases. Use [] only if the answer is genuinely error-free and natural.
- Ignore speech-to-text artefacts that are clearly not the candidate's fault (missing punctuation, capitalisation).`;

// A full test (Part 1 + 2 + 3 in one run — the 4-skill mock's Speaking
// step, the Speaking page's "Thi thử đầy đủ"): grade it as ONE test.
const FULL_TEST_NOTE = `═══════════════════════════════════════════
FULL SPEAKING TEST
This is a complete IELTS Speaking test — Part 1 (interview), Part 2 (long turn on the cue card, shown under its question line) and Part 3 (discussion). Grade it the way an examiner grades a whole test: ONE set of criterion bands for the entire performance, judging every answer against its own Part's expectations (short natural answers in Part 1, a sustained ~2-minute turn in Part 2, developed and justified opinions in Part 3). Fill "partAnalysis" with one comment per Part.`;

function speakingExternalPrompt(question, transcript, part, durationSec, { fullTest = false } = {}) {
  const body = geminiService.buildSpeakingGradingPrompt(question, transcript, part, false, durationSec, { compact: true }) || '';
  return [
    geminiService.SPEAKING_SYSTEM || '', body, fullTest ? FULL_TEST_NOTE : '', HIGHLIGHT_INSTRUCTIONS,
    'Write every feedback/comment/note string in Vietnamese (quotes and fixes stay in English). Reply with the JSON only, inside one ```json code block. It must be valid JSON: to mention a word inside a string use single quotes (\'dream of\'), never an unescaped double quote.',
  ].filter(Boolean).join('\n\n');
}

// A multi-question run (Part 1 topic, Part 2 + 3, a full 3-part test):
// every question with the student's answer, Part by Part, the Part 2 cue
// card's bullet points under its question — so the outside AI sees the
// whole test, not one Part. null = a single-question attempt.
async function sessionPromptParts(a) {
  const answers = (Array.isArray(a.sessionAnswers) ? a.sessionAnswers : [])
    .filter((x) => x && String(x.question || '').trim())
    .sort((x, y) => (Number(x.index) || 0) - (Number(y.index) || 0));
  if (answers.length < 2) return null;
  const cueIds = answers.filter((x) => Number(x.part) === 2 && mongoose.isValidObjectId(x.questionId)).map((x) => x.questionId);
  const cues = cueIds.length ? await SpeakingQuestion.find({ _id: { $in: cueIds } }).select('cueCard').lean() : [];
  const cueById = new Map(cues.map((q) => [String(q._id), String(q.cueCard || '').trim()]));
  const parts = [...new Set(answers.map((x) => Number(x.part) || 1))].sort();
  const said = answers.some((x) => String(x.transcript || '').trim());
  const transcript = said
    ? answers.map((x, i) => {
      const n = (Number(x.index) || i) + 1;
      const q = String(x.question).trim();
      const cue = cueById.get(String(x.questionId)) || '';
      const cueLines = cue && cue !== q ? `\n${cue.replace(/^/gm, '   ')}` : '';
      return `Q${n} (Part ${Number(x.part) || 1}): ${q}${cueLines}\nA${n}: ${String(x.transcript || '').trim() || '(không trả lời)'}`;
    }).join('\n\n')
    : String(a.transcript || '');
  const fullTest = parts.length === 3;
  const label = a.question || a.topic || '';
  const question = [label, fullTest
    ? `Full IELTS Speaking test — Part 1, Part 2, Part 3 (${answers.length} questions; each question is in the transcript above its answer).`
    : `${answers.length} questions (Part ${parts.join(' + ')}); each question is in the transcript above its answer.`].filter(Boolean).join('\n');
  return { question, transcript, part: parts.join(' + '), fullTest };
}

async function externalPrompt(source, id) {
  assertSource(source, id);
  if (source === 'course') {
    const sub = await WT1Submission.findOne({ _id: id, status: { $ne: 'draft' } }).lean();
    if (!sub) throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
    const ex = await WT1Exercise.findOne({ code: sub.exerciseCode }).lean();
    if (!ex || grading.OBJECTIVE_TYPES.has(ex.type)) throw new ValidationError('Bài này chấm tự động, không cần AI ngoài');
    if (ex.type !== 'speaking_response') {
      return {
        kind: 'writing', prompt: grading.buildExternalPrompt(ex, sub.responses || []),
        question: ex.instruction || '', transcript: (sub.responses || []).filter((r) => String(r || '').trim()).join('\n\n'),
      };
    }
    const prompts = (ex.items || []).map((it) => it.prompt).filter(Boolean);
    const part = ex.speakingPart || 1;
    const items = (sub.itemResults || []).filter((r) => String(r.transcript || '').trim());
    let question, transcript;
    if (items.length > 1) {
      question = [ex.instruction, ...items.map((r, i) => `Q${i + 1}: ${r.prompt || prompts[r.itemIndex ?? i] || ''}`)].filter(Boolean).join('\n');
      transcript = items.map((r, i) => `Q${i + 1} (Part ${part}): ${r.prompt || prompts[r.itemIndex ?? i] || ''}\nA${i + 1}: ${r.transcript}`).join('\n\n');
    } else {
      question = [ex.instruction, ...prompts].filter(Boolean).join('\n');
      transcript = items.length ? items[0].transcript : (sub.responses || []).join('\n');
    }
    return { kind: 'speaking', prompt: speakingExternalPrompt(question, transcript, part, sub.timeSpentSeconds || 0), question, transcript };
  }
  const a = await SpeakingAttempt.findById(id).select('question topic part transcript duration sessionAnswers').lean();
  if (!a) throw new NotFoundError('Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)');
  const session = await sessionPromptParts(a);
  if (session) {
    return {
      kind: 'speaking', fullTest: session.fullTest,
      prompt: speakingExternalPrompt(session.question, session.transcript, session.part, a.duration || 0, { fullTest: session.fullTest }),
      question: session.question, transcript: session.transcript,
    };
  }
  const question = a.question || a.topic || '';
  return {
    kind: 'speaking', prompt: speakingExternalPrompt(question, a.transcript || '', a.part || 1, a.duration || 0),
    question, transcript: a.transcript || '',
  };
}

module.exports = {
  QUEUE_CUTOFF, WRITING_TYPES, AUTO_MAX_TRIES, list, counts, getDetail, submitReview, aiRegrade, autoRegradePending, externalPrompt,
  saveAiFeedback, confirmAllAi,
  _messageBody: messageBody, _cleanReview: cleanReview, _speakingExternalPrompt: speakingExternalPrompt,
};
