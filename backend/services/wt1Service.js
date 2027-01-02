'use strict';

// WT1 course service — the mini-LMS over WT1Course/Module/Lesson/Exercise.
// Reads: overview (modules → lessons with done/unlocked/score), one lesson
// (+ sanitized exercises), submission recording + per-lesson progress, and
// one saved attempt for review. All ordinary lessons are freely accessible
// (no sequential gate). Only isTest lessons stay locked until a teacher
// issues a 'wt1-test-unlock' code (ReviewBypassCode, targetLessonCode =
// this lesson) — one code per test per student.
const mongoose = require('mongoose');
const WT1Course = require('../models/WT1Course');
const WT1Module = require('../models/WT1Module');
const WT1Lesson = require('../models/WT1Lesson');
const WT1Exercise = require('../models/WT1Exercise');
const WT1Submission = require('../models/WT1Submission');
const { awardPracticeFlames, drillBonusForAccuracy } = require('./streakBonusService');
const WT1Progress = require('../models/WT1Progress');
const ReviewBypassCode = require('../models/ReviewBypassCode');
const { NotFoundError, AuthorizationError } = require('../errors/AppError');
const grading = require('./wt1GradingService');
const coursePractice = require('./coursePracticeService');

const COURSE_CODE = 'IELTS-W-T1';
// The WT1 stack is course-agnostic — the same models / routes / grading /
// page shell serve every course built on it (Task 1 Writing, Task 2 Writing,
// and the 3 Speaking courses, which add the speaking_response exercise type —
// see wt1.controller.submitSpeaking). Add a code here to spin up a new one.
// Anything not in this set falls back to Task 1.
const COURSES = new Set(['IELTS-W-T1', 'IELTS-W-T2', 'SPEAKING-1', 'SPEAKING-2', 'SPEAKING-3', 'WRITING-1', 'WRITING-2', 'WRITING-3', 'MINDSET-0', 'MINDSET-1', 'MINDSET-2']);
function resolveCourse(code) { return COURSES.has(code) ? code : COURSE_CODE; }

// Mindset lesson's Reading/Listening tests: 'reading' | 'listening' | 'mixed' | null
// Writing books: 'writing' (full essays on the Đề lẻ screen)
const PRACTICE_KINDS = new Set(['reading', 'listening', 'writing']);
function practiceKindOf(links) {
  const kinds = new Set((links || []).map((p) => p.kind).filter((k) => PRACTICE_KINDS.has(k)));
  return kinds.size === 0 ? null : kinds.size > 1 ? 'mixed' : [...kinds][0];
}

function gateDefaults(g = {}) {
  return {
    requireObjectiveCompletion: g.requireObjectiveCompletion ?? true,
    minObjectiveScorePercent: g.minObjectiveScorePercent ?? 70,
    minWritingSubmissions: g.minWritingSubmissions ?? 1,
  };
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Strip everything that would leak the answer key before submission.
// `courseCode` only matters for gap_fill: the Speaking course renders it as
// drag-and-drop from a word bank instead of free typing (typing the correct
// spelling is an unrelated barrier for a drill about picking the right
// linking word/filler), which needs the exercise's correct answers sent up
// front the same way `matching`'s rightOptions already are below. Every
// other course keeps free typing.
// printed page(s) in the Student's Book, for lessons / exercises that have one
const bookPage = (x) => (x.page ? { page: x.page, pageEnd: x.pageEnd || x.page } : {});

function sanitizeExercise(ex, courseCode) {
  const rubric = ex.rubric
    ? {
      minWords: ex.rubric.minWords, maxWords: ex.rubric.maxWords,
      mustUse: ex.rubric.mustUse, targetStructures: ex.rubric.targetStructures || [],
      targetVocab: ex.rubric.targetVocab || [], checklist: ex.rubric.checklist || [],
      scoring: ex.rubric.scoring || [], bandFocus: ex.rubric.bandFocus || [],
    }
    : undefined;

  // speaking_response has no auto-graded answer key to protect — the
  // student records a spoken answer and Gemini bands it — so the Band 7
  // model answer and the common-errors list stay visible as learning aids
  // (same call the frontend's "Xem bài mẫu Band 7" panel reads).
  if (rubric && ex.type === 'speaking_response') {
    rubric.sampleAnswer = ex.rubric.sampleAnswer || '';
    rubric.commonErrors = ex.rubric.commonErrors || [];
  }

  const items = (ex.items || []).map((it) => {
    const base = { id: it.id, prompt: it.prompt };
    if (ex.type === 'mcq') base.options = it.options || [];
    if (ex.type === 'gap_fill') base.blankCount = (String(it.prompt || '').match(/____/g) || []).length;
    if (ex.type === 'sentence_transform') {
      base.cue = it.cue || ''; base.starter = it.starter || '';
      // Optional Vietnamese target sentence, shown above the keyword prompt
      // for the "gợi ý từ khóa → viết câu" style items (e.g. T1-L13-E02) so
      // the student knows exactly what sentence to produce. Display-only —
      // grading still re-checks against the DB copy on submit.
      base.promptVi = it.promptVi || '';
      // Deliberately relaxes "never expose the answer before submission" —
      // the frontend's word-by-word typing drill (WbwDrill, same one Task 2
      // weekly Dịch câu and "Viết câu nâng cao" use) validates per keystroke
      // client-side, which needs the target string in the browser. Same
      // exception, same field name, as translationAnswer everywhere else
      // in the app (task2PracticeService/task1PracticeService/
      // writingPracticeService) — see docs/EXERCISE_SYSTEMS.md and
      // [[task2_practice_dich_cau_wbw]]. Grading always re-checks against
      // the DB copy on submit, so this doesn't weaken grading integrity —
      // there's no separate "exam, no hints" mode in this course to leak
      // into either.
      // Falls back to answer/accept for items authored in the
      // error_correction shape (no sampleAnswers) so the typing drill still
      // has a target string — grading (wt1GradingService) accepts the same
      // union on submit.
      // freeWrite: the student composes freely, so there is nothing to type
      // along to, and the model answer stays hidden until the check.
      if (!ex.freeWrite) base.translationAnswer = (it.sampleAnswers || [])[0] || it.answer || (it.accept || [])[0] || '';
      if (it.free) base.free = true;
    }
    if (ex.type === 'categorize') base.text = it.text || '';
    if (ex.type === 'matching') base.left = it.left || '';
    if (ex.type === 'ordering') base.tokens = shuffle(it.tokens || []);
    // Per-question model answer — same "learning aid, nothing to protect"
    // reasoning as rubric.sampleAnswer above.
    if (ex.type === 'speaking_response') {
      base.sampleAnswer = it.sampleAnswer || '';
      base.sampleNote = it.sampleNote || '';
      base.sampleSource = it.sampleSource || '';
    }
    if (ex.type === 'word_form') { /* prompt is enough */ }
    return base;
  });

  const out = {
    code: ex.code, lessonCode: ex.lessonCode, order: ex.order, type: ex.type,
    title: ex.title, titleEn: ex.titleEn, instruction: ex.instruction,
    ...bookPage(ex),
    difficulty: ex.difficulty, estimatedMinutes: ex.estimatedMinutes, points: ex.points,
    autoGrade: ex.autoGrade, timerMinutes: ex.timerMinutes, freeWrite: !!ex.freeWrite,
    // Mindset midterm / final: the test's part + recording (courseExamService)
    ...(ex.examPart ? { examPart: ex.examPart, examAudio: ex.examAudio || '' } : {}),
    speakingPart: ex.speakingPart || null, speakingPrepSeconds: ex.speakingPrepSeconds || 0,
    stimulus: ex.stimulus || null, wordBank: ex.wordBank || [],
    categories: ex.categories || [], responseSlots: ex.responseSlots || 0,
    items, rubric,
  };
  if (ex.type === 'matching') {
    out.rightOptions = shuffle((ex.items || []).map((it) => it.right).filter(Boolean));
  }
  // One chip per blank across the whole exercise (not deduped — two blanks
  // that both want "and" need two chips or the drag-drop is unsolvable).
  if (ex.type === 'gap_fill' && /^(SPEAKING|WRITING)-/.test(courseCode || '') && !ex.exactMatch) {
    out.gapBank = shuffle((ex.items || []).flatMap((it) => (it.blanks || []).map((b) => (b.accept || [])[0] || '')).filter(Boolean));
  }
  return out;
}

// Only the asked lessons (index lessonCode): this runs on every overview,
// lesson and submit, and used to read the exercises of every course.
async function lessonExerciseCounts(lessonCodes) {
  const rows = await WT1Exercise.aggregate([
    { $match: { lessonCode: { $in: lessonCodes }, published: true } },
    { $group: { _id: '$lessonCode', n: { $sum: 1 }, codes: { $push: '$code' }, types: { $push: '$type' } } },
  ]);
  const map = {};
  for (const r of rows) map[r._id] = { count: r.n, codes: r.codes, types: r.types };
  return map;
}

// per-lesson done / score from the student's submissions
function summariseSubmissions(subs, lessonCodesByExercise, exMeta) {
  // subs: [{exerciseCode, lessonCode, score, maxScore, aiFeedback, status}]
  const byLesson = {};
  const bestByExercise = {};
  for (const s of subs) {
    const cur = bestByExercise[s.exerciseCode];
    if (!cur || (s.score || 0) >= (cur.score || 0)) bestByExercise[s.exerciseCode] = s;
  }
  for (const [code, s] of Object.entries(bestByExercise)) {
    const lc = lessonCodesByExercise[code];
    if (!lc) continue;
    byLesson[lc] = byLesson[lc] || { doneCodes: new Set(), objScores: [], writingCount: 0 };
    byLesson[lc].doneCodes.add(code);
    const t = (exMeta.typeByCode || {})[code];
    if (grading.OBJECTIVE_TYPES.has(t)) byLesson[lc].objScores.push(s.score || 0);
    else byLesson[lc].writingCount += 1;
  }
  return byLesson;
}

// ── durable progress (survives the 3-month history TTL) ─────────────
// WT1Submission rows expire after 3 months (data-retention policy), but a
// finished exercise must stay finished and an opened lesson must stay open.
// WT1Progress.exerciseBest is the durable copy: { code: best score }.
// Legacy progress rows written before exerciseBest existed only kept the
// list of completed codes + the lesson average, so that average stands in
// for each code's score.
function durableBest(p) {
  if (!p) return {};
  if (p.exerciseBest && typeof p.exerciseBest === 'object') return p.exerciseBest;
  const out = {};
  for (const c of p.completedExercises || []) out[c] = p.objectiveScorePercent || 0;
  return out;
}

// Real submissions + one pseudo-submission per durably-recorded exercise.
// summariseSubmissions keeps the best score per exercise, so an
// exerciseBest entry never lowers anything; legacy (average-based) entries
// only fill in codes that have no real submission left.
function withDurableProgress(subs, progressRows) {
  const seen = new Set(subs.map((s) => s.exerciseCode));
  const out = subs.slice();
  for (const p of progressRows) {
    const legacy = !(p.exerciseBest && typeof p.exerciseBest === 'object');
    for (const [code, score] of Object.entries(durableBest(p))) {
      if (legacy && seen.has(code)) continue;
      out.push({ exerciseCode: code, score: Number(score) || 0 });
    }
  }
  return out;
}

// Every non-draft submission of this student, plus durable progress.
async function loadDoneSubs(userId) {
  const [subs, progress] = await Promise.all([
    WT1Submission.find({ userId, status: { $ne: 'draft' } }).select('exerciseCode score').lean(),
    WT1Progress.find({ userId }).select('exerciseBest completedExercises objectiveScorePercent').lean(),
  ]);
  return withDurableProgress(subs, progress);
}

// Admin/teacher accounts get every test lesson open automatically.
const ALL_LESSONS = { has: () => true };
async function getCodeUnlocks(userId, opts = {}) {
  if (opts.staff) return { testLessons: ALL_LESSONS };
  const rows = await ReviewBypassCode.find({
    kind: 'wt1-test-unlock',
    'redemptions.userId': userId,
  }).select('targetLessonCode').lean();
  const testLessons = new Set(rows.map((r) => r.targetLessonCode));
  return { testLessons };
}

// Lesson status for ONE module's lessons (already sorted by order) —
// shared by getOverview (display) and assertLessonUnlocked (enforcement),
// so the two can never drift apart. All ordinary lessons are always
// unlocked; only isTest lessons require an admin-issued code.
function computeLessonStatuses(mlessons, counts, perLesson, unlockedTestLessons) {
  return mlessons.map((l) => {
    const cnt = counts[l.code] || { count: 0 };
    const sum = perLesson[l.code] || { doneCodes: new Set(), objScores: [], writingCount: 0 };
    const doneCount = sum.doneCodes.size;
    const done = cnt.count > 0 && doneCount >= cnt.count;
    const objAvg = sum.objScores.length
      ? Math.round(sum.objScores.reduce((x, y) => x + y, 0) / sum.objScores.length) : 0;
    const hasTestCode = !!l.isTest && unlockedTestLessons.has(l.code);
    const needsTestCode = !!l.isTest && !hasTestCode;
    const unlocked = hasTestCode || !needsTestCode;
    return {
      code: l.code, title: l.title, titleEn: l.titleEn, order: l.order,
      isTest: !!l.isTest, exerciseCount: cnt.count, doneCount,
      objectives: l.objectives || [], durationMinutes: l.durationMinutes, ...bookPage(l),
      done, scorePercent: objAvg, unlocked, needsTestCode,
      // Mindset: Reading/Listening tests linked from the lesson (done on
      // reading.html / listening.html, not counted in exerciseCount)
      // (a "choose one" group of essays counts once)
      practiceCount: new Set((l.practiceLinks || []).filter((p) => PRACTICE_KINDS.has(p.kind)).map((p, i) => p.group || i)).size,
      // 'reading' | 'listening' | 'mixed' — the overview says "bài Listening"
      // instead of a generic "bài Reading/Listening"
      practiceKind: practiceKindOf(l.practiceLinks),
      // Mindset midterm / final — the card opens the timed exam page
      ...(l.exam ? { exam: { kind: l.exam.kind || 'midterm', minutes: l.exam.minutes || 0, units: l.exam.units || [] } } : {}),
    };
  });
}

// What a lesson LIST needs. Never the theory / model answers / word lists:
// those are most of a lesson's size (whole books of text), only getLesson
// sends them.
const LESSON_ROW = 'code moduleCode title titleEn order isTest objectives durationMinutes page pageEnd ' +
  'practiceLinks.kind practiceLinks.url practiceLinks.group practiceLinks.title practiceLinks.label ' +
  'exam.kind exam.minutes exam.units';

async function getOverview(userId, courseCode, opts = {}) {
  const cc = resolveCourse(courseCode);
  // subs: 'draft' = a multi-item speaking_response attempt still mid-recording
  // (see recordSpeakingItem) — must never count toward a lesson's done/
  // score state until every item has actually been graded.
  const [course, [modules, lessons, counts], subs, unlocks] = await Promise.all([
    WT1Course.findOne({ code: cc }).lean(),
    WT1Module.find({ courseCode: cc }).sort({ order: 1 }).lean().then(async (mods) => {
      const rows = await WT1Lesson.find({ published: true, moduleCode: { $in: mods.map((m) => m.code) } }).select(LESSON_ROW).sort({ order: 1 }).lean();
      return [mods, rows, await lessonExerciseCounts(rows.map((l) => l.code))];
    }),
    loadDoneSubs(userId),
    getCodeUnlocks(userId, opts),
  ]);

  const lessonCodesByExercise = {};
  const typeByCode = {};
  for (const [lc, meta] of Object.entries(counts)) {
    meta.codes.forEach((c, i) => { lessonCodesByExercise[c] = lc; typeByCode[c] = meta.types[i]; });
  }

  const perLesson = summariseSubmissions(
    subs.map((s) => ({ ...s, lessonCode: lessonCodesByExercise[s.exerciseCode] })),
    lessonCodesByExercise, { typeByCode },
  );

  const lessonsByModule = {};
  for (const l of lessons) {
    (lessonsByModule[l.moduleCode] = lessonsByModule[l.moduleCode] || []).push(l);
  }

  const outModules = modules.map((m) => {
    const mlessons = (lessonsByModule[m.code] || []).sort((a, b) => a.order - b.order);
    const outLessons = computeLessonStatuses(mlessons, counts, perLesson, unlocks.testLessons);
    return {
      code: m.code, title: m.title, titleEn: m.titleEn, order: m.order,
      outcomes: m.outcomes || [], lessons: outLessons,
    };
  });

  // `done` = every exercise handed in. A done lesson that misses the
  // homework bar (quiz average ≥70% + Mindset: each Reading/Listening test
  // ≥70%, resourceCompletionService) is flagged `belowPass`, so the course
  // page stops saying "Hoàn thành" while the homework stays unticked.
  const srcByCode = new Map(lessons.map((l) => [l.code, l]));
  const refsByCode = new Map();
  for (const m of outModules) {
    for (const l of m.lessons) {
      const src = srcByCode.get(l.code);
      if (src && !src.exam) refsByCode.set(l.code, coursePractice.practiceRefs(src.practiceLinks));
    }
  }
  const allRefs = [...refsByCode.values()].flat();
  const best = allRefs.length ? await coursePractice.bestScores(userId, allRefs) : new Map();
  for (const m of outModules) {
    for (const l of m.lessons) {
      const src = srcByCode.get(l.code);
      // tests / essays of the lesson that reached the bar ("choose one" counts once)
      if (l.practiceCount) {
        l.practiceDone = coursePractice.onePerGroup(refsByCode.get(l.code) || [])
          .filter((r) => (best.get(r.id) || { percent: 0 }).percent >= coursePractice.PASS_PERCENT).length;
      }
      // a lesson of essays only (Writing Quyển 2, Phụ lục B) has no exercise to count
      if (src && !src.exam && !l.exerciseCount) {
        const own = refsByCode.get(l.code) || [];
        l.done = own.length > 0 && own.every((r) => (best.get(r.id) || { percent: 0 }).percent >= coursePractice.PASS_PERCENT);
      }
      if (!l.done || !src || src.exam) continue;
      const scored = ((counts[l.code] || {}).types || []).some((t) => grading.OBJECTIVE_TYPES.has(t));
      const rl = coursePractice.onePerGroup(refsByCode.get(l.code) || []).map((r) => (best.get(r.id) || { percent: 0 }).percent);
      const quizOk = !scored || l.scorePercent >= coursePractice.PASS_PERCENT;
      const rlOk = rl.every((p) => p >= coursePractice.PASS_PERCENT);
      if (quizOk && rlOk) continue;
      l.belowPass = true;
      if (rl.length) { l.practicePassed = rl.filter((p) => p >= coursePractice.PASS_PERCENT).length; l.practiceTotal = rl.length; }
    }
  }

  return {
    course: course ? { code: course.code, title: course.title, targetBand: course.targetBand, description: course.description } : null,
    modules: outModules,
  };
}

// Throws AuthorizationError (403) if `lessonCode` isn't currently open for
// this student — called from getLesson and (via the lesson code on each
// exercise) from wt1.controller's check/submitWriting/submitSpeaking, so a
// locked lesson can neither be viewed nor graded, not just hidden behind a
// dimmed card in the UI. `err.code` lets the frontend tell "finish the
// previous lesson" apart from "needs an admin code" without string-matching
// the Vietnamese message.
async function assertLessonUnlocked(userId, lessonCode, opts = {}) {
  const lesson = await WT1Lesson.findOne({ code: lessonCode, published: true }).select('code moduleCode').lean();
  if (!lesson) throw new NotFoundError('Không tìm thấy buổi học');
  if (opts.staff) return; // admin/teacher: never locked

  const mlessons = await WT1Lesson.find({ moduleCode: lesson.moduleCode, published: true }).select(LESSON_ROW).sort({ order: 1 }).lean();
  const counts = await lessonExerciseCounts(mlessons.map((l) => l.code));
  const lessonCodesByExercise = {};
  const typeByCode = {};
  for (const [lc, meta] of Object.entries(counts)) {
    meta.codes.forEach((c, i) => { lessonCodesByExercise[c] = lc; typeByCode[c] = meta.types[i]; });
  }
  const subs = await loadDoneSubs(userId);
  const perLesson = summariseSubmissions(
    subs.map((s) => ({ ...s, lessonCode: lessonCodesByExercise[s.exerciseCode] })),
    lessonCodesByExercise, { typeByCode },
  );
  const unlocks = await getCodeUnlocks(userId);
  const statuses = computeLessonStatuses(mlessons, counts, perLesson, unlocks.testLessons);
  const st = statuses.find((s) => s.code === lessonCode);
  if (!st || st.unlocked) return;

  const err = new AuthorizationError(
    st.needsTestCode
      ? 'Buổi kiểm tra này cần mã mở khoá từ giáo viên.'
      : 'Bạn cần hoàn thành buổi học trước đó (đạt yêu cầu điểm), hoặc nhập mã mở khoá do giáo viên cấp.',
  );
  err.code = st.needsTestCode ? 'TEST_CODE_REQUIRED' : 'LESSON_LOCKED';
  throw err;
}

// Every exercise handed in + the homework bar of a course lesson
// (resourceCompletionService: quiz average of the best scores ≥70%, and each
// Reading/Listening test linked from a Mindset lesson ≥70%).
// → { done, passed, need, quizPercent|null, lowExercises: [{ code, percent }], lowPractice: n, practiceTotal }
function lessonPassStatus(exercises, subs, durable, practiceLinks) {
  const best = {};
  for (const [c, sc] of Object.entries(durable || {})) best[c] = Number(sc) || 0;
  for (const sub of subs) if (!(sub.exerciseCode in best) || (sub.score || 0) > best[sub.exerciseCode]) best[sub.exerciseCode] = sub.score || 0;
  const done = exercises.length > 0 && exercises.every((e) => e.code in best);
  const obj = exercises.filter((e) => grading.OBJECTIVE_TYPES.has(e.type) && e.code in best);
  const quizPercent = obj.length ? Math.round(obj.reduce((a, e) => a + best[e.code], 0) / obj.length) : null;
  const P = coursePractice.PASS_PERCENT;
  const rl = coursePractice.onePerGroup(practiceLinks.filter((p) => coursePractice.practiceRefs([p]).length));
  const lowPractice = rl.filter((p) => !(p.result && p.result.percent >= P)).length;
  const quizOk = quizPercent == null || quizPercent >= P;
  return {
    done, need: P, quizPercent,
    passed: done && quizOk && !lowPractice,
    lowExercises: quizOk ? [] : obj.filter((e) => best[e.code] < P).map((e) => ({ code: e.code, percent: Math.round(best[e.code]) })),
    lowPractice, practiceTotal: rl.length,
  };
}

async function getLesson(code, userId, opts = {}) {
  const lesson = await WT1Lesson.findOne({ code, published: true }).lean();
  if (!lesson) return null;
  // One round trip for everything that only needs the lesson. A locked lesson
  // still answers 403: assertLessonUnlocked rejects the whole group.
  const [, exercises, prog, mod, practiceLinks] = await Promise.all([
    assertLessonUnlocked(userId, code, opts),
    WT1Exercise.find({ lessonCode: code, published: true }).sort({ order: 1 }).lean(),
    WT1Progress.findOne({ userId, lessonCode: code }).select('exerciseBest completedExercises objectiveScorePercent').lean(),
    WT1Module.findOne({ code: lesson.moduleCode }).select('courseCode').lean(),
    coursePractice.withResults(userId, lesson.practiceLinks || []),
  ]);
  const subs = await WT1Submission.find({ userId, exerciseCode: { $in: exercises.map((e) => e.code) }, status: { $ne: 'draft' } })
    .select('exerciseCode score maxScore aiFeedback status createdAt awaitingTeacher teacherReview.reviewedAt teacherReview.band rewrite.done').sort({ createdAt: -1 }).lean();
  const lastByCode = {};
  for (const s of subs) if (!lastByCode[s.exerciseCode]) lastByCode[s.exerciseCode] = s;
  // Exercises whose submissions have all expired (3-month TTL) still show
  // as done, from durable progress.
  const durable = durableBest(prog);
  // Needed only to gate gap_fill's drag-drop word bank (Speaking course) vs
  // free typing (every other course) in sanitizeExercise — see COURSES above.
  const courseCode = (mod && mod.courseCode) || COURSE_CODE;

  return {
    lesson: {
      code: lesson.code, moduleCode: lesson.moduleCode, title: lesson.title, titleEn: lesson.titleEn,
      order: lesson.order, isTest: !!lesson.isTest, durationMinutes: lesson.durationMinutes, ...bookPage(lesson),
      objectives: lesson.objectives || [], keyLanguage: lesson.keyLanguage || [],
      theory: lesson.theory || [],
      bookModels: lesson.bookModels || [],
      vocabSave: lesson.vocabSave && lesson.vocabSave.words && lesson.vocabSave.words.length ? lesson.vocabSave : null,
      // Reading/Listening links carry the student's best result (Mindset).
      practiceLinks,
      // done but under the homework bar → the lesson page says what to redo
      passStatus: lesson.exam ? null : lessonPassStatus(exercises, subs, durable, practiceLinks),
      images: lesson.images || [],
      totalPoints: lesson.totalPoints,
      // Midterm / final: taken on the exam page, never transcripts here
      exam: lesson.exam ? require('./courseExamService').publicExam(lesson) : null,
    },
    exercises: exercises.map((ex) => {
      const s = sanitizeExercise(ex, courseCode);
      const last = lastByCode[ex.code];
      // A course-writing grade still held for the teacher isn't shown —
      // the card is ticked as done ("chờ giáo viên chấm"), with no score.
      s.lastAttempt = last
        ? (heldForTeacher(last)
          ? { score: null, hasAi: false, pendingReview: true, at: last.createdAt }
          : { score: last.score ?? null, hasAi: !!last.aiFeedback, at: last.createdAt })
        : (ex.code in durable ? { score: Number(durable[ex.code]) || 0, hasAi: false, at: null } : null);
      // graded full essay: 'needed' until rewritten (the card's ✍️ pill)
      if (last && s.lastAttempt && REWRITE_TYPES.includes(ex.type) && !ex.examPart && !lesson.isTest) {
        if (last.rewrite && last.rewrite.done) s.lastAttempt.rewrite = 'done';
        else if (needsRewrite(last)) { s.lastAttempt.rewrite = 'needed'; s.lastAttempt.id = String(last._id); }
      }
      return s;
    }),
  };
}

// ── submission ───────────────────────────────────────────────────────
async function _recompute(userId, lessonCode) {
  const exs = await WT1Exercise.find({ lessonCode, published: true }).select('code type').lean();
  const codeType = Object.fromEntries(exs.map((e) => [e.code, e.type]));
  const [subs, prog] = await Promise.all([
    WT1Submission.find({ userId, exerciseCode: { $in: exs.map((e) => e.code) }, status: { $ne: 'draft' } })
      .select('exerciseCode score status').lean(),
    WT1Progress.findOne({ userId, lessonCode }).select('exerciseBest completedExercises objectiveScorePercent').lean(),
  ]);
  // Start from the durable record (submissions older than 3 months are
  // gone — see durableBest), then raise with whatever submissions remain.
  // Legacy entries only fill codes with no surviving submission.
  const best = {};
  const legacy = !(prog && prog.exerciseBest && typeof prog.exerciseBest === 'object');
  const withSub = new Set(subs.map((s) => s.exerciseCode));
  for (const [c, sc] of Object.entries(durableBest(prog))) {
    if (!(legacy && withSub.has(c))) best[c] = Number(sc) || 0;
  }
  for (const s of subs) if (!(s.exerciseCode in best) || (s.score || 0) > best[s.exerciseCode]) best[s.exerciseCode] = s.score || 0;

  // Codes no longer in the lesson stay in exerciseBest (content may be
  // re-published) but don't count toward this lesson's numbers.
  const doneCodes = Object.keys(best).filter((c) => c in codeType);
  const objScores = doneCodes.filter((c) => grading.OBJECTIVE_TYPES.has(codeType[c])).map((c) => best[c]);
  const writingSubmissions = doneCodes.filter((c) => !grading.OBJECTIVE_TYPES.has(codeType[c])).length;
  const objectiveScorePercent = objScores.length ? Math.round(objScores.reduce((a, b) => a + b, 0) / objScores.length) : 0;
  const allDone = exs.length > 0 && doneCodes.length >= exs.length;

  const lesson = await WT1Lesson.findOne({ code: lessonCode }).select('gate moduleCode').lean();
  const g = gateDefaults(lesson && lesson.gate);
  const met = objectiveScorePercent >= g.minObjectiveScorePercent && writingSubmissions >= g.minWritingSubmissions;
  const mod = lesson && await WT1Module.findOne({ code: lesson.moduleCode }).select('courseCode').lean();
  const courseCode = (mod && mod.courseCode) || COURSE_CODE;

  await WT1Progress.findOneAndUpdate(
    { userId, lessonCode },
    {
      $set: {
        courseCode, completedExercises: doneCodes, exerciseBest: best,
        objectiveScorePercent, writingSubmissions, unlocked: met,
        completedAt: allDone ? new Date() : null,
      },
    },
    { upsert: true },
  );
}

// Creates the next attempt row for this student + exercise. `attempt` is
// "highest so far + 1" under a unique index, so two submissions racing
// (two tabs, a resend on a slow network) used to make the second one fail
// with E11000 — a 500, and that finished work was never saved. Re-read the
// number and retry instead.
async function createNextAttempt(userId, exercise, fields) {
  for (let tries = 0; ; tries++) {
    const last = await WT1Submission.findOne({ userId, exerciseCode: exercise.code })
      .sort({ attempt: -1 }).select('attempt').lean();
    try {
      return await WT1Submission.create({
        userId, exerciseCode: exercise.code, lessonCode: exercise.lessonCode,
        attempt: (last?.attempt || 0) + 1, ...fields,
      });
    } catch (err) {
      if (err && err.code === 11000 && tries < 4) continue;
      throw err;
    }
  }
}

async function recordSubmission(userId, exercise, payload) {
  // payload: { answers, score, maxScore } | { responses, score } | { responses, aiFeedback }
  const saved = await createNextAttempt(userId, exercise, { status: 'graded', ...payload });
  await _recompute(userId, exercise.lessonCode);
  // Scored exercises: >=70% +1 🔥, >=90% +2 🔥. Writing (AI feedback, no
  // score) earns a flat 1 🔥. Once per exercise per day.
  const max = Number(payload && payload.maxScore);
  const target = max > 0 ? drillBonusForAccuracy((Number(payload.score) || 0) / max) : 1;
  await awardPracticeFlames(userId, `wt1:${exercise.code}`, target);
  return saved;
}

// One item (sub-question) of a multi-item speaking_response exercise has
// just been recorded and AI-graded (by the caller, via speakingService —
// this function only persists the already-graded result, it never calls
// Gemini itself). Accumulates into an in-progress ('draft') WT1Submission
// for this exercise; once every item has a result, computes the aggregate
// (averaged 4-criteria scores, merged corrections) FROM THE SERVER'S OWN
// STORED itemResults — never from client-supplied numbers, so a tampered
// client can't fake a band score by editing a "finalize" payload — marks
// the submission 'graded', and runs the normal gate recompute exactly like
// recordSubmission does.
//
// itemIndex === 0 always starts a FRESH draft (a new attempt number, same
// as recordSubmission) rather than resuming any stale one — resuming a
// half-finished recording across a lost session/reload is out of scope;
// the student just starts that exercise over from item 1. Any other index
// pushes into the current draft, falling back to starting fresh if none
// exists (e.g. the client reloaded mid-sequence and skipped item 0).
//
// BUG (found before this shipped): re-recording an already-graded item
// ("Ghi âm lại câu này" on anything but the first question) used to
// $push a SECOND entry for the same itemIndex instead of replacing the
// first — itemResults.length then reached totalItems one item early, on
// a duplicate rather than the real remaining question, silently
// finalizing the exercise with the LAST question never actually asked.
// Replacing any existing entry for this itemIndex before appending (and
// re-sorting by itemIndex, since a replace-by-filter-then-push can
// reorder the array) keeps exactly one result per item regardless of how
// many times any single one was retried.
//
// Returns the aggregate feedback object (same shape speakingService.
// gradeSpeaking returns, so the frontend can reuse showSpeakingFeedback
// unchanged for the finished-exercise summary screen) once `itemPayload`
// completes the set, or null while items are still outstanding.
async function recordSpeakingItem(userId, exercise, itemIndex, itemPayload, totalItems) {
  function startFreshDraft() {
    return createNextAttempt(userId, exercise, { status: 'draft', itemResults: [itemPayload] });
  }

  let doc;
  if (itemIndex === 0) {
    doc = await startFreshDraft();
  } else {
    doc = await WT1Submission.findOne({ userId, exerciseCode: exercise.code, status: 'draft' }).sort({ attempt: -1 });
    if (!doc) {
      doc = await startFreshDraft();
    } else {
      doc.itemResults = doc.itemResults.filter((r) => r.itemIndex !== itemIndex);
      doc.itemResults.push(itemPayload);
      doc.itemResults.sort((a, b) => a.itemIndex - b.itemIndex);
      await doc.save();
    }
  }

  if (doc.itemResults.length < totalItems) return null;

  const KEYS = ['fluency', 'vocabulary', 'grammar', 'pronunciation'];
  const results = doc.itemResults;
  const scores = {};
  const half = (x) => Math.round(x * 2) / 2;
  const raw = {};
  // Pronunciation not assessed on a question (graded by an engine that can't
  // hear the recording) is null, or 0 on rows saved before 2026-12-29: leave
  // it out — counted as 0 it pulled the whole exercise's band down.
  for (const k of KEYS) {
    const bands = results.map((r) => Number(r.feedback?.scores?.[k]) || 0).filter((b) => b > 0 || k !== 'pronunciation');
    raw[k] = bands.length ? bands.reduce((s, b) => s + b, 0) / bands.length : null;
  }
  const assessed = KEYS.filter((k) => raw[k] != null);
  const bandEstimate = half(assessed.reduce((s, k) => s + raw[k], 0) / assessed.length);
  // Criterion averages to the nearest half band, like the overall — a raw
  // mean of 3 questions showed as "Fluency 6.333333333333333".
  for (const k of KEYS) scores[k] = raw[k] == null ? null : half(raw[k]);
  const corrections = results.flatMap((r) => r.feedback?.corrections || []);
  const feedbackVi = results
    .map((r, i) => (r.feedback?.feedbackVi ? `Câu ${i + 1}: ${r.feedback.feedbackVi}` : ''))
    .filter(Boolean).join(' ');
  const strengths = results.flatMap((r) => r.feedback?.strengths || []);
  const improvements = results.flatMap((r) => r.feedback?.improvements || []);

  doc.status = 'graded';
  doc.responses = results.map((r) => r.transcript || '');
  doc.aiFeedback = { model: 'gemini', scores, bandEstimate, feedbackVi, corrections, strengths, improvements };
  await doc.save();
  await _recompute(userId, exercise.lessonCode);
  // A fully graded speaking exercise: flat 1 🔥, once per exercise per day.
  await awardPracticeFlames(userId, `wt1:${exercise.code}`, 1);

  return {
    fluency: scores.fluency, vocabulary: scores.vocabulary, grammar: scores.grammar, pronunciation: scores.pronunciation,
    pronunciationFromAudio: scores.pronunciation != null,
    overallBand: bandEstimate, overallFeedback: feedbackVi, strengths, improvements,
    duration: results.reduce((s, r) => s + (r.duration || 0), 0),
    mistakes: corrections.map((c) => ({ original: c.original, corrected: c.corrected, reason: c.note })),
    // Every question's transcript, in order — the Speaking-history mirror
    // keeps the whole answer, not just the last question's.
    transcripts: results.map((r) => r.transcript || ''),
    // Each question's recording (R2), so the Speaking-history mirror can be
    // listened to question by question.
    audioClips: results.filter((r) => r.audioUrl).map((r) => ({ index: r.itemIndex, question: r.prompt || '', url: r.audioUrl })),
  };
}

// List of past attempts for ONE exercise (newest first) — powers the
// "Lịch sử" button on the exercise runner. Summary fields only (score,
// band if AI-graded, date); a row's full detail (answers/responses/full
// aiFeedback) is fetched on demand via the existing getAttemptDetail/
// GET /wt1/attempt/:id, same as clicking into one attempt already works.
const HISTORY_FIELDS = 'exerciseCode lessonCode attempt score maxScore correctCount status aiFeedback.bandEstimate teacherReview.band teacherReview.reviewedAt awaitingTeacher createdAt rewrite.done';
function clampLimit(limit) { return Math.min(Math.max(Number(limit) || 50, 1), 200); }

// Course writing whose grade is held until the teacher confirms it (admin
// "Chấm bài khoá học", teacherReviewService.submitReview). Student-facing
// reads hide its score / band / AI feedback while this is true.
function heldForTeacher(s) {
  return !!(s && s.awaitingTeacher && !(s.teacherReview && s.teacherReview.reviewedAt));
}
// Band the student sees: for a held-then-confirmed row the teacher's band
// wins over the AI's (the teacher may have corrected it).
function shownBand(s) {
  const ai = s.aiFeedback?.bandEstimate ?? null;
  if (!s.awaitingTeacher) return ai;
  if (heldForTeacher(s)) return null;
  return s.teacherReview?.band ?? ai;
}

// ── "Viết lại" a graded full essay (user request 2026-12-20) ─────────
// A full_task1 essay whose grade has reached the student (teacher
// confirmed) BELOW Band 6.0 (user rule 2026-12-20) must be rewritten
// before any other full essay is submitted —
// the course twin of writingService's rewrite gate, but strict: one
// un-rewritten essay already blocks. Only each exercise's latest attempt
// counts, and only essays handed in from the cutoff on (no backlog).
const REWRITE_TYPES = ['full_task1'];
const COURSE_REWRITE_CUTOFF = new Date('2026-12-20T00:00:00+07:00');
const REWRITE_DEFAULT_MIN_WORDS = 150;
const REWRITE_BELOW_BAND = 6; // shown band (teacher's, else AI's) < 6.0 → rewrite

function countWords(s) { return String(s || '').trim().split(/\s+/).filter(Boolean).length; }

// This submission (the exercise's latest) still owes a rewrite.
function needsRewrite(s) {
  if (!s || heldForTeacher(s)) return false;
  if (!(s.createdAt && new Date(s.createdAt) >= COURSE_REWRITE_CUTOFF)) return false;
  const band = shownBand(s);
  if (band == null || Number(band) >= REWRITE_BELOW_BAND) return false;
  return !(s.rewrite && s.rewrite.done);
}

let _rwCodes = { at: 0, codes: null };
async function rewriteExerciseCodes() {
  if (_rwCodes.codes && Date.now() - _rwCodes.at < 5 * 60 * 1000) return _rwCodes.codes;
  // Timed-exam essays (examPart) are graded with the exam, and test lessons'
  // Part B essays (isTest, unlock code) are class tests: neither is gated
  // nor owes a rewrite.
  const testLessons = await WT1Lesson.distinct('code', { isTest: true });
  const codes = await WT1Exercise.distinct('code', {
    type: { $in: REWRITE_TYPES }, examPart: { $in: [null, ''] }, lessonCode: { $nin: testLessons },
  });
  _rwCodes = { at: Date.now(), codes };
  return codes;
}

async function isRewriteExercise(code) { return (await rewriteExerciseCodes()).includes(code); }

async function getPendingCourseRewrites(userId) {
  const codes = await rewriteExerciseCodes();
  if (!codes.length) return { count: 0, items: [] };
  const subs = await WT1Submission.find({
    userId, exerciseCode: { $in: codes }, status: { $ne: 'draft' }, createdAt: { $gte: COURSE_REWRITE_CUTOFF },
  }).select('exerciseCode lessonCode attempt createdAt awaitingTeacher teacherReview.reviewedAt teacherReview.band aiFeedback.bandEstimate rewrite.done')
    .sort({ createdAt: -1 }).lean();
  const latest = new Map();
  for (const s of subs) if (!latest.has(s.exerciseCode)) latest.set(s.exerciseCode, s);
  const owed = [...latest.values()].filter(needsRewrite).reverse(); // oldest first
  if (!owed.length) return { count: 0, items: [] };
  const [exs, lessons] = await Promise.all([
    WT1Exercise.find({ code: { $in: owed.map((s) => s.exerciseCode) } }).select('code title').lean(),
    WT1Lesson.find({ code: { $in: owed.map((s) => s.lessonCode).filter(Boolean) } }).select('code title').lean(),
  ]);
  const exTitle = new Map(exs.map((e) => [e.code, e.title || e.code]));
  const lsTitle = new Map(lessons.map((l) => [l.code, l.title || l.code]));
  const items = owed.map((s) => ({
    id: String(s._id), exerciseCode: s.exerciseCode, lessonCode: s.lessonCode || '',
    title: exTitle.get(s.exerciseCode) || s.exerciseCode, lessonTitle: lsTitle.get(s.lessonCode) || '',
    band: shownBand(s), submittedAt: s.createdAt,
  }));
  return { count: items.length, items };
}

// The student hands in the rewrite of one graded essay. AI-graded right
// away (falls back to "saved, AI busy" — the rewrite still counts).
// Re-submitting replaces the earlier rewrite.
async function submitCourseRewrite(userId, submissionId, text) {
  if (!mongoose.isValidObjectId(submissionId)) return { status: 'not_found' };
  const sub = await WT1Submission.findOne({ _id: submissionId, userId, status: { $ne: 'draft' } });
  if (!sub) return { status: 'not_found' };
  const ex = await WT1Exercise.findOne({ code: sub.exerciseCode }).lean();
  if (!ex || !(await isRewriteExercise(ex.code))) return { status: 'not_rewritable' };
  if (heldForTeacher(sub)) return { status: 'not_graded' };
  const clean = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim().slice(0, 20000);
  const wc = countWords(clean);
  const need = (ex.rubric && ex.rubric.minWords) || REWRITE_DEFAULT_MIN_WORDS;
  if (wc < need) return { status: 'too_short', need, got: wc };

  let ai = null;
  let aiUnavailable = false;
  try { ai = await grading.gradeWritingAI(ex, [clean]); }
  catch { aiUnavailable = true; }
  sub.rewrite = { text: clean, wordCount: wc, submittedAt: new Date(), done: true, aiFeedback: ai || undefined, aiUnavailable };
  sub.markModified('rewrite');
  await sub.save();
  const left = await getPendingCourseRewrites(userId);
  return {
    status: 'ok', rewrite: rewriteView(sub.rewrite), originalBand: shownBand(sub),
    sampleAnswer: (ex.rubric && ex.rubric.sampleAnswer) || '', pending: left,
  };
}

function rewriteView(rw) {
  if (!rw || !rw.submittedAt) return null;
  const ai = rw.aiFeedback;
  return {
    text: rw.text || '', wordCount: rw.wordCount || 0, submittedAt: rw.submittedAt, aiUnavailable: !!rw.aiUnavailable,
    ai: ai ? {
      scores: ai.scores || {}, band: ai.bandEstimate ?? null, feedbackVi: ai.feedbackVi || '',
      corrections: ai.corrections || [], usedStructures: ai.usedStructures || [], missingStructures: ai.missingStructures || [],
    } : null,
  };
}

function historyRow(s) {
  const held = heldForTeacher(s);
  return {
    id: s._id, attempt: s.attempt, score: held ? null : (s.score ?? null), maxScore: s.maxScore ?? null,
    correctCount: s.correctCount ?? null, band: shownBand(s),
    awaitingTeacher: held,
    status: s.status, createdAt: s.createdAt,
    // A teacher graded/commented this attempt (admin review queue) — the
    // list shows a "💬 GV" chip; the detail view shows the comment itself.
    teacherReviewed: !!s.teacherReview?.reviewedAt, teacherBand: s.teacherReview?.band ?? null,
    rewritten: !!s.rewrite?.done,
  };
}

async function getExerciseHistory(userId, exerciseCode, limit = 50) {
  const subs = await WT1Submission.find({ userId, exerciseCode, status: { $ne: 'draft' } })
    .select(HISTORY_FIELDS)
    .sort({ attempt: -1 })
    .limit(clampLimit(limit))
    .lean();
  return subs.map(historyRow);
}

// Every attempt across ONE course (newest first) — the course-wide
// "Lịch sử luyện tập" button on the overview page. Only the last 3 months
// exist (WT1Submission TTL), which is exactly what the student is promised.
async function getCourseHistory(userId, courseCode, { limit, skip } = {}) {
  const cc = resolveCourse(courseCode);
  const modCodes = (await WT1Module.find({ courseCode: cc }).select('code').lean()).map((m) => m.code);
  const lessons = await WT1Lesson.find({ moduleCode: { $in: modCodes } }).select('code title').lean();
  const lessonTitle = Object.fromEntries(lessons.map((l) => [l.code, l.title]));
  const q = { userId, status: { $ne: 'draft' }, lessonCode: { $in: Object.keys(lessonTitle) } };
  const lim = clampLimit(limit);
  const sk = Math.max(0, parseInt(skip, 10) || 0);
  const [subs, total] = await Promise.all([
    WT1Submission.find(q).select(HISTORY_FIELDS).sort({ createdAt: -1 }).skip(sk).limit(lim).lean(),
    WT1Submission.countDocuments(q),
  ]);
  const exs = await WT1Exercise.find({ code: { $in: [...new Set(subs.map((s) => s.exerciseCode))] } })
    .select('code title type').lean();
  const exByCode = Object.fromEntries(exs.map((e) => [e.code, e]));
  const rows = subs.map((s) => ({
    ...historyRow(s),
    exerciseCode: s.exerciseCode, exerciseTitle: exByCode[s.exerciseCode]?.title || s.exerciseCode,
    exerciseType: exByCode[s.exerciseCode]?.type || null,
    lessonCode: s.lessonCode, lessonTitle: lessonTitle[s.lessonCode] || s.lessonCode,
  }));
  return { rows, total, hasMore: sk + subs.length < total };
}

// ── review of one saved attempt (student "Lịch sử" + admin) ──────────
// The student's raw answer, rendered the way the exercise displayed it.
function formatAnswer(ex, it, a) {
  if (a == null || a === '') return '';
  switch (ex.type) {
    case 'mcq': {
      const o = (it.options || []).find((x) => String(x.id) === String(a));
      return o ? `${o.id}. ${o.text}` : String(a);
    }
    case 'categorize': {
      const c = (ex.categories || []).find((x) => String(x.id) === String(a));
      return c ? c.label : String(a);
    }
    case 'gap_fill':
      return (Array.isArray(a) ? a : [a]).map((x) => String(x == null ? '' : x).trim() || '___').join(' | ');
    case 'ordering':
      return (Array.isArray(a) ? a : [a]).join(' → ');
    default:
      return Array.isArray(a) ? a.join(' | ') : String(a);
  }
}
function itemPrompt(ex, it) {
  if (ex.type === 'categorize') return it.text || it.prompt || '';
  if (ex.type === 'matching') return it.left || it.prompt || '';
  if (ex.type === 'sentence_transform') {
    const p = it.promptVi || it.prompt || '';
    return it.cue ? `${p} (${it.cue})` : p;
  }
  return it.prompt || '';
}

// One normalised, render-ready shape for every exercise type, so the 3
// course pages and the admin panel share one renderer. Objective items use
// the verdict saved at grading time (`results`); rows saved before that
// field existed are re-graded locally against the current answer key.
//
// `opts.student`: the student's own view — a course-writing grade still held
// for the teacher (heldForTeacher) comes back with no score / band / AI or
// rubric feedback, just `awaitingTeacher: true`. Admin views see it all.
function buildReview(sub, ex, lessonTitle, opts = {}) {
  const held = !!opts.student && heldForTeacher(sub);
  const type = ex ? ex.type : null;
  const kind = type === 'speaking_response' ? 'speaking' : (grading.OBJECTIVE_TYPES.has(type) ? 'objective' : 'writing');
  const review = {
    id: sub._id, attempt: sub.attempt, createdAt: sub.createdAt, status: sub.status,
    exerciseCode: sub.exerciseCode, lessonCode: sub.lessonCode, lessonTitle: lessonTitle || sub.lessonCode || '',
    exercise: ex
      ? { code: ex.code, title: ex.title, type: ex.type, instruction: ex.instruction || '' }
      : { code: sub.exerciseCode, title: sub.exerciseCode, type: null, instruction: '' },
    kind, score: held ? null : (sub.score ?? null), maxScore: sub.maxScore ?? null, correctCount: sub.correctCount ?? null,
    band: opts.student ? shownBand(sub) : (sub.aiFeedback?.bandEstimate ?? null),
    awaitingTeacher: held,
    // Teacher's grade + comment from the admin review queue (null until one
    // is given) — shown above the AI feedback in Lịch sử, student + admin.
    teacher: sub.teacherReview?.reviewedAt ? {
      band: sub.teacherReview.band ?? null, scores: sub.teacherReview.scores || null,
      note: sub.teacherReview.note || '', highlights: sub.teacherReview.highlights || [],
      reviewerName: sub.teacherReview.reviewerName || '', reviewedAt: sub.teacherReview.reviewedAt,
    } : null,
  };

  if (kind === 'objective') {
    const answers = sub.answers || {};
    const graded = grading.gradeObjective(ex, answers);
    const stored = new Map((sub.results || []).map((r) => [r.id, r]));
    review.items = (ex.items || []).map((it, i) => {
      const g = graded.items[i] || {};
      const st = stored.get(it.id);
      return {
        prompt: itemPrompt(ex, it), answer: formatAnswer(ex, it, answers[it.id]),
        correct: st ? !!st.correct : !!g.correct, correctAnswer: g.correctAnswer || '',
        explanation: (st && st.explanation) || g.explanation || '',
      };
    });
    return review;
  }

  const ai = held ? null : sub.aiFeedback;
  review.responses = sub.responses || [];
  review.rewrite = rewriteView(sub.rewrite);
  review.prompts = ex ? (ex.items || []).map((it) => it.prompt).filter(Boolean) : [];
  review.ai = ai ? {
    scores: ai.scores || {}, band: ai.bandEstimate ?? null, feedbackVi: ai.feedbackVi || '',
    corrections: ai.corrections || [], usedStructures: ai.usedStructures || [],
    missingStructures: ai.missingStructures || [], strengths: ai.strengths || [], improvements: ai.improvements || [],
  } : null;
  review.local = held ? null : (sub.localFeedback || null);
  review.sampleAnswer = (ex && ex.rubric && ex.rubric.sampleAnswer) || '';
  if (kind === 'speaking') {
    review.audioUrl = sub.audioUrl || '';
    const exItems = (ex && ex.items) || [];
    review.speakingItems = (sub.itemResults || []).map((r, i) => {
      const it = exItems[r.itemIndex ?? i] || {};
      return {
        prompt: r.prompt || '', transcript: r.transcript || '', audioUrl: r.audioUrl || '',
        band: r.feedback?.bandEstimate ?? null, scores: r.feedback?.scores || {},
        feedbackVi: r.feedback?.feedbackVi || '', corrections: r.feedback?.corrections || [],
        sampleAnswer: it.sampleAnswer || '', sampleNote: it.sampleNote || '',
      };
    });
  }
  return review;
}

// `filter` scopes the lookup: { userId } for a student (own attempts only),
// {} for admin/teacher. Drafts (half-recorded speaking) are never shown.
async function getSubmissionReview(id, filter = {}, opts = {}) {
  if (!mongoose.isValidObjectId(id)) return null;
  const sub = await WT1Submission.findOne({ _id: id, status: { $ne: 'draft' }, ...filter })
    .populate('userId', 'username firstName lastName email').lean();
  if (!sub) return null;
  const [ex, lesson] = await Promise.all([
    WT1Exercise.findOne({ code: sub.exerciseCode }).lean(),
    sub.lessonCode ? WT1Lesson.findOne({ code: sub.lessonCode }).select('title').lean() : null,
  ]);
  return { sub, ex, review: buildReview(sub, ex, lesson && lesson.title, opts) };
}

async function getAttemptDetail(userId, id) {
  const data = await getSubmissionReview(id, { userId }, { student: true });
  if (!data) return null;
  const submission = { ...data.sub };
  delete submission.userId;
  if (heldForTeacher(data.sub)) {
    delete submission.score; delete submission.aiFeedback; delete submission.localFeedback; delete submission.aiRetry;
  }
  return { submission, exercise: data.ex ? sanitizeExercise(data.ex) : null, review: data.review };
}

async function getProgress(userId) {
  const rows = await WT1Progress.find({ userId }).lean();
  return rows.map((r) => ({
    lessonCode: r.lessonCode, completed: (r.completedExercises || []).length,
    objectiveScorePercent: r.objectiveScorePercent || 0, writingSubmissions: r.writingSubmissions || 0,
    unlocked: !!r.unlocked, completedAt: r.completedAt || null,
  }));
}

module.exports = {
  COURSE_CODE, sanitizeExercise, gateDefaults,
  getOverview, getLesson, recordSubmission, recordSpeakingItem, getAttemptDetail, getExerciseHistory, getProgress,
  getCourseHistory, getSubmissionReview, assertLessonUnlocked, heldForTeacher,
  getPendingCourseRewrites, submitCourseRewrite, needsRewrite, isRewriteExercise, REWRITE_TYPES, COURSE_REWRITE_CUTOFF, REWRITE_BELOW_BAND,
};
