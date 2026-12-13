'use strict';

// Extracted from routes/writing.js, verbatim logic. The anti-spam
// pending-attempt check was duplicated twice with different Mongoose
// projections (one .select()+.lean(), one full fetch) — verified that the
// full-fetch call site only ever checked truthiness and never read any
// field beyond what the slim projection already includes, so unifying to
// the slim version is a safe, output-identical simplification (unlike the
// grading-logic cases elsewhere, this was incidental over-fetching, not
// divergent business logic).
const mongoose = require('mongoose');
const WritingExam = require('../models/WritingExam');
const WritingTask1 = require('../models/WritingTask1');
const WritingTask2 = require('../models/WritingTask2');
const Task2Topic = require('../models/Task2Topic');
const WritingAttempt = require('../models/WritingAttempt');
const WritingSample = require('../models/WritingSample');
const WritingDraft = require('../models/WritingDraft');
const badgeService = require('./badgeService');
const { awardPracticeFlames } = require('./streakBonusService');

// An essay counts for 🔥 once it's a real attempt (well under the exam's
// 150/250-word floor, so a slow writer still earns): 2 🔥 per task,
// 3 🔥 for a full Task 1 + Task 2 exam. Once per prompt/exam per day.
const FLAME_MIN_WORDS = { 1: 100, 2: 150 };
const examSimulationService = require('./examSimulationService');
const { rewriteAiPending } = require('./writingGradingService');
const { disqualifiedAnswerFilter } = require('./proctorPolicy');
const { toCardThumbnail } = require('../utils/cardThumbnail');
const { isFlameRole } = require('../constants/shop');

async function randomDoc(Model) {
  const count = await Model.countDocuments({ isActive: true });
  if (!count) return null;
  return Model.findOne({ isActive: true }).skip(Math.floor(Math.random() * count)).lean();
}

// Count words server-side from the actual answer text — never trust the
// client's number. The homework completion gate for Task 1/2 essays
// (resourceCompletionService.wordCountGate) is purely "wrote at least the
// minimum", so a spoofed wordCount would mark a 5-word essay complete.
// Same tokeniser the grading path already uses (fillWritingAnalysis).
function countWords(s) {
  return String(s || '').trim().split(/\s+/).filter(Boolean).length;
}

// Request-body hygiene (debug pass 2026-12-06). An essay must never be lost
// to a junk field: a non-numeric timeTaken used to fail the Number cast and
// throw away the whole attempt (500), a non-string answer did the same.
// Answers are capped far above any real essay (~5,000 words).
const MAX_ANSWER_CHARS = 30000;
const isId = (v) => v != null && mongoose.isValidObjectId(v);
function cleanAnswer(v) {
  return (typeof v === 'string' ? v : (v == null ? '' : String(v))).slice(0, MAX_ANSWER_CHARS);
}
function cleanSeconds(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 24 * 3600) : 0;
}

function buildTask1Snapshot(t1) {
  return t1 ? { imageUrl: t1.imageUrl || '', instructions: t1.instructions || '', prompt: t1.prompt || '' } : {};
}
function buildTask2Snapshot(t2) {
  return t2 ? { instructions: t2.instructions || '', prompt: t2.prompt || '' } : {};
}

// examId (optional): the full mock test assigns one specific WritingExam at
// start and passes it here so the Writing sitting opens exactly that exam
// instead of "the newest one". Ignored (falls back to default) if the id
// doesn't resolve to an active exam.
//
// `userId`/`mode`: Test Simulation only. Unlike Reading/Listening's full
// test, a standalone Writing exam persists nothing at all until /submit —
// Simulation needs a row to exist from the START (a strike has to attach
// to something, and the placeholder makes an abandoned/voided run visible
// instead of leaving no trace, same reasoning as Reading/Listening's own
// start-time persistence). `attemptId` is returned only when mode is
// 'simulation'; submitExam() below must be given it back so it updates
// this same row instead of creating a second one.
async function startExam(examId, userId, mode = 'practice') {
  if (mode === 'simulation') await examSimulationService.assertNotOnCooldown(userId);

  // A teacher's "đề tự ghép" opens by its id even after it was hidden in
  // admin Full đề Writing: it is homework-only (never listed to students),
  // and falling back to the default exam sent the student to a different
  // pair that never ticked the homework.
  let exam = isId(examId)
    ? await WritingExam.findOne({ _id: examId, $or: [{ isActive: true }, { isCustom: true }] }).lean()
    : null;
  // The no-examId default never lands on a teacher's custom pair ("đề tự ghép").
  const NOT_CUSTOM = { isCustom: { $ne: true } };
  if (!exam) exam = await WritingExam.findOne({ isActive: true, ...NOT_CUSTOM }).sort({ createdAt: -1 }).lean();
  if (!exam) exam = await WritingExam.findOne(NOT_CUSTOM).sort({ createdAt: -1 }).lean();
  if (!exam) exam = await WritingExam.create({ name: 'Writing Practice', duration: 60, isActive: true });

  // A custom pair opens exactly its own Task 1 + Task 2 (even if one was
  // later hidden from the practice list); a prompt deleted since → random.
  const [task1, task2] = await Promise.all([
    (exam.task1Id && await WritingTask1.findById(exam.task1Id).lean()) || randomDoc(WritingTask1),
    (exam.task2Id && await WritingTask2.findById(exam.task2Id).lean()) || randomDoc(WritingTask2),
  ]);
  if (!task1) return { status: 'no_task1' };
  if (!task2) return { status: 'no_task2' };

  let attemptId = null;
  if (mode === 'simulation') {
    const placeholder = await WritingAttempt.create({
      userId, examId: exam._id, examName: exam.name,
      task1Id: task1._id, task2Id: task2._id,
      task1Snapshot: buildTask1Snapshot(task1), task2Snapshot: buildTask2Snapshot(task2),
      status: 'in-progress', mode: 'simulation',
    });
    attemptId = placeholder._id;
  }

  return { status: 'ok', exam: { _id: exam._id, name: exam.name, duration: exam.duration, task1, task2 }, attemptId, mode };
}

// `user` is the full req.user Mongoose document (not just an id) — needed
// to advance the streak below, same convention as reading/listeningService.
async function submitExam(user, body) {
  const {
    examId, task1Id: rawT1Id, task2Id: rawT2Id,
    timeTaken: rawTimeTaken = 0, status = 'completed',
    // Test Simulation mode only — the placeholder row's _id from
    // startExam(). When present this UPDATES that same in-progress row
    // instead of inserting a second one. Practice/exam mode never sends
    // this, so the branch below is unreachable for them.
    attemptId: simulationAttemptId
  } = body; // wordCount1/2 from the client are ignored — recomputed below
  if (!isId(examId)) return null;
  const task1Id = isId(rawT1Id) ? rawT1Id : null;
  const task2Id = isId(rawT2Id) ? rawT2Id : null;
  const task1Answer = cleanAnswer(body.task1Answer);
  const task2Answer = cleanAnswer(body.task2Answer);
  const timeTaken = cleanSeconds(rawTimeTaken);
  // The client only ever ends an exam as 'completed' or 'timeout'. Anything
  // else ('cancelled', 'in-progress' …) would hide a real essay from every
  // history view (HISTORY_VISIBLE_STATUSES) or leave it looking unsubmitted.
  const finalStatus = status === 'timeout' ? 'timeout' : 'completed';
  // The proctor just voided this attempt: save the essay written so far for
  // the teacher, but leave it 'disqualified' with no streak/badges. One time
  // only — see proctorPolicy.disqualifiedAnswerFilter. A Full Mock Test
  // Writing step has no placeholder row, so it is inserted already voided.
  const disqualified = body.disqualified === true;

  // exam/task1/task2 lookups are independent — run in parallel. (In the rare
  // case the exam doesn't exist, this does two now-unneeded lookups instead of
  // short-circuiting, but that's strictly an internal cost, not an observable
  // behavior change — the response is identical either way.)
  const [exam, t1, t2] = await Promise.all([
    WritingExam.findById(examId).select('name'),
    task1Id ? WritingTask1.findById(task1Id).lean() : Promise.resolve(null),
    task2Id ? WritingTask2.findById(task2Id).lean() : Promise.resolve(null)
  ]);
  if (!exam) return null;

  let attempt;
  if (simulationAttemptId) {
    if (!isId(simulationAttemptId)) return null;
    // Atomic claim, same pattern as Reading/Listening's own Simulation
    // submit path — a late strike report flipping status to 'disqualified'
    // right before this lands makes the update match nothing, so a voided
    // run can't still be submitted for a real result.
    // 'cancelled' is claimable too: a run left via "Thoát" (older clients
    // cancelled it there) or swept by cron/attemptTimeoutSweep after 2h is
    // still on the student's device for "Tiếp tục" — refusing it lost the
    // essay at submit (409). Only 'disqualified' stays final.
    attempt = await WritingAttempt.findOneAndUpdate(
      disqualified
        ? { _id: simulationAttemptId, userId: user._id, ...disqualifiedAnswerFilter() }
        : { _id: simulationAttemptId, userId: user._id, status: { $in: ['in-progress', 'cancelled'] }, mode: 'simulation' },
      {
        task1Answer, task2Answer,
        wordCount1: countWords(task1Answer), wordCount2: countWords(task2Answer),
        timeTaken,
        submittedAt: new Date(),
        ...(disqualified
          ? { status: 'disqualified', 'proctor.answersSavedAt': new Date() }
          : { status: finalStatus }),
      },
      { returnDocument: 'after' }
    );
    if (!attempt) return null; // disqualified (or a duplicate submit) — nothing to save
  } else {
    attempt = new WritingAttempt({
      userId: user._id, examId, examName: exam.name,
      task1Id: task1Id || undefined, task2Id: task2Id || undefined,
      task1Snapshot: buildTask1Snapshot(t1), task2Snapshot: buildTask2Snapshot(t2),
      task1Answer, task2Answer,
      wordCount1: countWords(task1Answer), wordCount2: countWords(task2Answer),
      timeTaken,
      submittedAt: new Date(),
      ...(disqualified
        ? { status: 'disqualified', proctor: { answersSavedAt: new Date() } }
        : { status: finalStatus }),
    });
    await attempt.save();
  }
  if (disqualified) return { attemptId: attempt._id, newlyUnlocked: [], disqualified: true };

  // Writing isn't auto-graded at submission time (a teacher may score it
  // days later), so 🔥 go by effort: see FLAME_MIN_WORDS. Below that the
  // day-chain is still kept alive, with no 🔥.
  let newlyUnlocked = [];
  if (isFlameRole(user.role)) {
    const done = [countWords(task1Answer) >= FLAME_MIN_WORDS[1], countWords(task2Answer) >= FLAME_MIN_WORDS[2]].filter(Boolean).length;
    await awardPracticeFlames(user._id, `writing-exam:${examId || attempt._id}`, done === 2 ? 3 : done === 1 ? 2 : 0);
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(user._id)).newlyUnlocked;
  }

  return { attemptId: attempt._id, newlyUnlocked };
}

async function listPracticeTasks(taskType) {
  const Model = taskType === 1 ? WritingTask1 : WritingTask2;
  // Newest upload first.
  const tasks = await Model.find({ isActive: true }).sort({ createdAt: -1 }).lean();
  if (taskType === 2) await attachTask2Vocab(tasks);
  // Task 2 card cover: a small 2:1 crop (Task 1 cards show the chart itself, imageUrl).
  return tasks.map(({ thumbnailUrl, ...t }) => ({ ...t, thumbnail: toCardThumbnail(thumbnailUrl) }));
}

const normEssayPrompt = (s) => (s || '').toLowerCase().replace(/\s+/g, ' ').replace(/[."'’,\s]+$/g, '').trim();

// "Từ vựng chủ đề" under "Phân tích đề" (writing.html Task 2). A task's own
// vocabularyList wins; otherwise it borrows the list of the weekly-course
// Task2Topic for the same prompt — linked via writingTask2Id, or, for a
// topic no student has opened since seeding (task2PracticeService.
// ensureTopicEssayLinks hasn't linked it yet), by identical prompt text.
// Mutates `tasks` in place. Best-effort: a failure just leaves no vocab.
async function attachTask2Vocab(tasks) {
  const need = tasks.filter(t => !(t.vocabularyList || []).length);
  if (!need.length) return;
  try {
    const topics = await Task2Topic.find({ 'vocabularyList.0': { $exists: true } })
      .sort({ isActive: -1, orderIndex: 1 })
      .select('writingTask2Id prompt vocabularyList').lean();
    const byLink = new Map(), byPrompt = new Map();
    for (const tp of topics) {
      if (tp.writingTask2Id && !byLink.has(String(tp.writingTask2Id))) byLink.set(String(tp.writingTask2Id), tp.vocabularyList);
      const k = normEssayPrompt(tp.prompt);
      if (k && !byPrompt.has(k)) byPrompt.set(k, tp.vocabularyList);
    }
    for (const t of need) {
      const list = byLink.get(String(t._id)) || byPrompt.get(normEssayPrompt(t.prompt));
      if (list) t.vocabularyList = list;
    }
  } catch (e) {
    console.error('[writing] attachTask2Vocab:', e.message);
  }
}

async function getPracticeTask(taskType) {
  const Model = taskType === 1 ? WritingTask1 : WritingTask2;
  return randomDoc(Model);
}

// Test Simulation mode only — per-task practice otherwise never persists
// anything until submitPractice() below. See startExam()'s identical
// reasoning. `duration` (seconds) is the IELTS-standard per-task time
// budget (Task 1 = 20min, Task 2 = 40min) — informational for the client's
// countdown; the server doesn't itself enforce a hard cutoff beyond the
// attempt existing (same as every other exam timer on this platform, all
// of which are client-driven with the server as the source of truth for
// strikes/disqualification, not for auto-submitting on timeout).
async function startPracticeSimulation(user, { taskType, taskId }) {
  await examSimulationService.assertNotOnCooldown(user._id);
  const tNum = taskType;
  const Model = tNum === 1 ? WritingTask1 : WritingTask2;
  const task = isId(taskId) ? await Model.findById(taskId).lean() : null;
  if (!task) return { status: 'not_found' };

  const attempt = await WritingAttempt.create({
    userId: user._id, submissionType: 'practice', examName: `Luyện Task ${tNum} (Simulation)`,
    status: 'in-progress', mode: 'simulation',
    ...(tNum === 1
      ? { task1Id: taskId, task1Snapshot: buildTask1Snapshot(task) }
      : { task2Id: taskId, task2Snapshot: buildTask2Snapshot(task) }),
  });
  const duration = examSimulationService.WRITING_TASK_DURATION_SEC[tNum] || examSimulationService.WRITING_TASK_DURATION_SEC[2];
  return { status: 'ok', attemptId: attempt._id, duration };
}

// Called when a student exits (via "Thoát") a Simulation attempt — full
// exam or per-task practice, same WritingAttempt collection either way —
// without submitting. Only ever touches an 'in-progress' row owned by this
// user, so it's a no-op (not an error) if the attempt already resolved
// (submitted, timed out, disqualified) or never existed — a stray/late
// cancel call racing a submit must never clobber a real result.
async function cancelSimulationAttempt(userId, attemptId) {
  if (!isId(attemptId)) return { status: 'ok' };
  await WritingAttempt.updateOne(
    { _id: attemptId, userId, status: 'in-progress', mode: 'simulation' },
    { status: 'cancelled' }
  );
  return { status: 'ok' };
}

async function submitPractice(user, { taskType, taskId: rawTaskId, answer: rawAnswer, attemptId: simulationAttemptId, disqualified: dqFlag }) {
  // The proctor just voided this attempt — see submitExam()'s `disqualified`.
  const disqualified = dqFlag === true && !!simulationAttemptId;
  if (simulationAttemptId && !isId(simulationAttemptId)) return null;
  const tNum = taskType;
  const Model = tNum === 1 ? WritingTask1 : WritingTask2;
  const taskId = isId(rawTaskId) ? rawTaskId : null;
  const answer = cleanAnswer(rawAnswer);
  const task = taskId ? await Model.findById(taskId).lean() : null;
  const wc = countWords(answer); // server-side, not the client's wordCount

  let attempt;
  if (simulationAttemptId) {
    const final = disqualified
      ? { status: 'disqualified', 'proctor.answersSavedAt': new Date() }
      : { status: 'completed' };
    attempt = await WritingAttempt.findOneAndUpdate(
      disqualified
        ? { _id: simulationAttemptId, userId: user._id, ...disqualifiedAnswerFilter() }
        : { _id: simulationAttemptId, userId: user._id, status: 'in-progress', mode: 'simulation' },
      tNum === 1
        ? { task1Answer: answer, wordCount1: wc, submittedAt: new Date(), ...final }
        : { task2Answer: answer, wordCount2: wc, submittedAt: new Date(), ...final },
      { returnDocument: 'after' }
    );
    if (!attempt) return null; // disqualified (or a duplicate submit) — nothing to save
    if (disqualified) return { attemptId: attempt._id, newlyUnlocked: [], disqualified: true };
  } else {
    attempt = new WritingAttempt({
      userId: user._id, submissionType: 'practice', examName: `Luyện Task ${tNum}`,
      ...(tNum === 1 ? {
        task1Id: taskId || undefined,
        task1Snapshot: buildTask1Snapshot(task),
        task1Answer: answer,
        wordCount1: wc,
      } : {
        task2Id: taskId || undefined,
        task2Snapshot: buildTask2Snapshot(task),
        task2Answer: answer,
        wordCount2: wc,
      }),
      submittedAt: new Date(), status: 'completed'
    });
    await attempt.save();
  }

  // See submitExam()'s comment above — 2 🔥 for a real single-task essay.
  let newlyUnlocked = [];
  if (isFlameRole(user.role)) {
    await awardPracticeFlames(user._id, `writing:t${tNum}:${taskId || attempt._id}`, wc >= FLAME_MIN_WORDS[tNum] ? 2 : 0);
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(user._id)).newlyUnlocked;
  }

  return { attemptId: attempt._id, newlyUnlocked };
}

// Excludes 'in-progress' (a session still literally open elsewhere right
// now — or, pre-BUG-109-fix, one abandoned via "Thoát" that never got
// marked 'cancelled') and 'cancelled' itself — neither is a real
// submission, but the frontend history table only ever looks at
// gradingStatus (defaults to 'pending' for every doc regardless of
// `status`), so either one rendered exactly like a genuine essay sitting
// at "Chờ chấm" with 0 words. 'completed'/'timeout'/'disqualified' stay
// visible — all three represent a real attempt that actually happened.
const HISTORY_VISIBLE_STATUSES = { $nin: ['in-progress', 'cancelled'] };
// History rows: no essay/rewrite bodies; of the rewrite's AI grade only the
// bands are needed (the row shows "Đã viết lại · 🤖 6.5").
const HISTORY_EXCLUDE = ['-task1Answer', '-task2Answer', '-rewrite.task1', '-rewrite.task2', '-rewrite.aiRetry',
  ...[1, 2].flatMap(n => ['sentenceFeedback', 'logicFeedback', 'draft2Plan', 'corrections', 'suggestions']
    .map(f => `-rewrite.aiGrading.task${n}.${f}`))].join(' ');

async function getPracticeHistory(userId) {
  return WritingAttempt.find({ userId, submissionType: 'practice', status: HISTORY_VISIBLE_STATUSES })
    .sort({ submittedAt: -1 }).limit(20)
    .select(HISTORY_EXCLUDE).lean();
}

async function getDrafts(userId) {
  return WritingDraft.find({ userId }).sort({ savedAt: -1 }).lean();
}

// Up to 2 drafts per {userId, taskType} — upserts by exact task, then evicts
// the oldest beyond 2 for that type so a student can have two different
// Task 1 essays (or two Task 2s) in progress at once without one silently
// overwriting the other, but can't accumulate an unbounded number.
//
// A student who opens a task and leaves without typing anything (or types
// something then deletes it all) has nothing worth resuming — saving that
// as a draft only produced a false "bài luyện tập chưa nộp" banner on their
// next visit. Skip the write entirely in that case, and delete any earlier
// draft for this exact task that's now been emptied out, instead of upserting
// blank content over it.
// The draft keeps a copy of the task (the restore banner renders from it);
// capped so a client can't park megabytes per draft.
const MAX_DRAFT_TASK_BYTES = 256 * 1024;
async function saveDraft(userId, { taskType: rawType, task, answer: rawAnswer = '', wordCount: rawWc = 0, seconds: rawSec = 0 }) {
  const taskType = Number(rawType);
  if (taskType !== 1 && taskType !== 2) return { status: 'bad_request' };
  if (!task || typeof task !== 'object' || Array.isArray(task) || task._id == null) return { status: 'bad_request' };
  const taskId = String(task._id).slice(0, 64);
  if (Buffer.byteLength(JSON.stringify(task)) > MAX_DRAFT_TASK_BYTES) return { status: 'too_large' };
  const answer = cleanAnswer(rawAnswer);
  const wordCount = Math.min(cleanSeconds(rawWc), 100000);
  const seconds = cleanSeconds(rawSec);
  if (!wordCount && !answer.trim()) {
    await WritingDraft.deleteOne({ userId, taskType, taskId });
    return { status: 'ok' };
  }
  await WritingDraft.findOneAndUpdate(
    { userId, taskType, taskId },
    { taskType, taskId, task, answer, wordCount, seconds, savedAt: new Date() },
    { upsert: true, returnDocument: 'after' }
  );

  const drafts = await WritingDraft.find({ userId, taskType }).sort({ savedAt: -1 }).select('_id').lean();
  if (drafts.length > 2) {
    const staleIds = drafts.slice(2).map(d => d._id);
    await WritingDraft.deleteMany({ _id: { $in: staleIds } });
  }
  return { status: 'ok' };
}

async function deleteDraft(userId, taskType, taskId) {
  await WritingDraft.deleteOne({ userId, taskType: Number(taskType) || 0, taskId: String(taskId) });
}

async function getUnreadFeedbackCount(userId) {
  return WritingAttempt.countDocuments({ userId, gradingStatus: 'confirmed', feedbackRead: { $ne: true } });
}

// Per-taskType count for the nav dropdown's Task 1 / Task 2 badges: unfinished
// drafts + unread graded feedback, combined into one number per type (a
// student doesn't need to know which of the two reasons the badge is for —
// either way there's something waiting for them under that nav item).
// `full` = unread graded feedback on full-exam ("Full đề") submissions, so the
// dropdown's "Full đề" row can carry its own badge — before 2026-11-19 those
// lit the parent "Writing" badge (unread-feedback-count counts every
// submissionType) with no child row showing where the number came from.
async function getPracticeNavCounts(userId) {
  const [drafts, unreadAttempts] = await Promise.all([
    WritingDraft.find({ userId }).select('taskType').lean(),
    WritingAttempt.find({
      userId, gradingStatus: 'confirmed', feedbackRead: { $ne: true },
    }).select('submissionType task1Id task2Id').lean(),
  ]);
  const counts = { 1: 0, 2: 0, full: 0 };
  drafts.forEach(d => { if (counts[d.taskType] != null) counts[d.taskType]++; });
  unreadAttempts.forEach(a => {
    if (a.submissionType !== 'practice') { counts.full++; return; }
    if (a.task1Id) counts[1]++;
    if (a.task2Id) counts[2]++;
  });
  return counts;
}

async function markFeedbackRead(attemptId, userId) {
  if (!isId(attemptId)) return { status: 'not_found' };
  const attempt = await WritingAttempt.findById(attemptId).select('userId gradingStatus').lean();
  if (!attempt) return { status: 'not_found' };
  if (attempt.userId.toString() !== userId.toString()) return { status: 'forbidden' };
  if (attempt.gradingStatus === 'confirmed') {
    await WritingAttempt.updateOne({ _id: attempt._id }, { $set: { feedbackRead: true } });
  }
  return { status: 'ok' };
}

async function getMyHistory(userId) {
  // Exclude the big answer/rewrite bodies — the history table only needs
  // counts + rewrite.done. Full text comes from GET /attempt/:id.
  // status filter: see getPracticeHistory's comment (same reasoning,
  // covers the full-exam Simulation placeholder too).
  return WritingAttempt.find({ userId, status: HISTORY_VISIBLE_STATUSES }).sort({ submittedAt: -1 }).limit(50)
    .select(HISTORY_EXCLUDE).lean();
}

async function getAttempt(attemptId, requestingUser) {
  if (!isId(attemptId)) return { status: 'not_found' };
  const attempt = await WritingAttempt.findById(attemptId).lean();
  if (!attempt) return { status: 'not_found' };
  const isOwner = attempt.userId.toString() === requestingUser._id.toString();
  const isAdmin = ['teacher', 'admin'].includes(requestingUser.role);
  if (!isOwner && !isAdmin) return { status: 'forbidden' };
  // Before the teacher confirms, the band/feedback is a draft (AI's, or the
  // teacher's half-finished edit) — the student page only ever renders
  // grading once gradingStatus is 'confirmed', but the raw JSON still
  // carried it, so the "official" score could be read off the Network tab
  // before the teacher had checked it.
  if (!isAdmin && attempt.gradingStatus !== 'confirmed') {
    delete attempt.grading;
    delete attempt.aiGrading;
  }
  // The rewrite's AI grade (writingAutoGrade cron) goes straight to the
  // student; aiPending = still waiting for it ("AI đang chấm bài viết lại").
  if (attempt.rewrite) {
    attempt.rewrite.aiPending = rewriteAiPending(attempt.rewrite);
    if (!isAdmin) delete attempt.rewrite.aiRetry;
  }
  return { status: 'ok', attempt };
}

// "Bài mẫu từ Daniel" in the history "Xem" modal and the rewrite modal: the
// model answer (sampleSections + bandExplanation) of each task of this
// attempt. A submitted essay can't be changed, so any status is fine.
// The task is found by task1Id/task2Id, falling back to the prompt text
// (older/custom attempts without the id).
async function getRewriteSamples(attemptId, requestingUser) {
  if (!isId(attemptId)) return { status: 'not_found' };
  const attempt = await WritingAttempt.findById(attemptId)
    .select('userId task1Id task2Id task1Snapshot.prompt task2Snapshot.prompt').lean();
  if (!attempt) return { status: 'not_found' };
  const isOwner = String(attempt.userId) === String(requestingUser._id);
  const isAdmin = ['teacher', 'admin'].includes(requestingUser.role);
  if (!isOwner && !isAdmin) return { status: 'forbidden' };
  // 2026-12-13: the history "Xem" modal shows the sample too — for every
  // submitted essay, graded or not (only the timed exam itself hides it).
  // Any task the attempt was set (id or prompt), not only graded ones.
  const pick = async (n) => {
    if (!attempt['task' + n + 'Id'] && !((attempt['task' + n + 'Snapshot'] || {}).prompt || '').trim()) return null;
    const Model = n === 1 ? WritingTask1 : WritingTask2;
    const fields = 'sampleSections bandExplanation';
    let task = attempt['task' + n + 'Id'] ? await Model.findById(attempt['task' + n + 'Id']).select(fields).lean() : null;
    const prompt = (attempt['task' + n + 'Snapshot'] || {}).prompt;
    if (!(task && hasSample(task)) && prompt && prompt.trim()) {
      const byPrompt = await Model.find({ prompt: prompt.trim() }).select(fields).limit(5).lean();
      task = byPrompt.find(hasSample) || task;
    }
    if (!task || !hasSample(task)) return null;
    return {
      sections: task.sampleSections.filter(s => s && (s.content || '').trim()),
      bandExplanation: (task.bandExplanation || []).filter(s => s && (s.content || '').trim()),
    };
  };
  const [task1, task2] = await Promise.all([pick(1), pick(2)]);
  return { status: 'ok', samples: { task1, task2 } };
}
function hasSample(t) {
  return Array.isArray(t.sampleSections) && t.sampleSections.some(s => s && (s.content || '').trim());
}

// ── "Viết lại" (rewrite) ─────────────────────────────────────────────
const MAX_PENDING_REWRITES = 2;        // gate: 2+ un-rewritten confirmed essays => can't start/submit a new one
const REWRITE_MIN_WORDS = { 1: 150, 2: 250 }; // same minimums as the original task
// The rewrite requirement only applies going forward — essays graded
// BEFORE this date are grandfathered (not counted toward the gate).
// Keep in sync with REWRITE_CUTOFF in frontend/js/writing.js.
const REWRITE_CUTOFF = new Date('2026-08-29T00:00:00+07:00');

// Which tasks of this attempt were actually graded (a confirmed practice
// attempt has just one; a confirmed exam normally has both).
function gradedTasksOf(a) {
  const g = a.grading || {};
  return {
    t1: g.task1 && g.task1.bandScore != null,
    t2: g.task2 && g.task2.bandScore != null,
  };
}

// The student's confirmed essays that still need a rewrite (not done, not
// bypassed). Oldest first — that's the order the gate modal nudges them in.
async function getPendingRewrites(userId) {
  const docs = await WritingAttempt.find({
    userId,
    gradingStatus: 'confirmed',
    'grading.confirmedAt': { $gte: REWRITE_CUTOFF }, // grandfather older essays
    'rewrite.done': { $ne: true },
    'rewrite.bypassed': { $ne: true },
  }).sort({ submittedAt: 1 }).select('examName submissionType submittedAt grading.overallBand grading.task1.bandScore grading.task2.bandScore').lean();

  const items = docs.map(a => {
    const gt = gradedTasksOf(a);
    return {
      _id: String(a._id),
      examName: a.examName || '',
      submissionType: a.submissionType || 'exam',
      submittedAt: a.submittedAt,
      overallBand: a.grading && a.grading.overallBand != null ? a.grading.overallBand : null,
      gradedTasks: [gt.t1 && 1, gt.t2 && 2].filter(Boolean),
    };
  });
  return { count: items.length, items };
}

// Student submitted (or re-submitted) a hand-written rewrite. Recorded +
// marked done once every graded task meets its minimum. Replacing `rewrite`
// clears any earlier rewrite.aiGrading, so the writingAutoGrade cron grades
// the new text on its next run (student sees it + gets an inbox message).
async function submitRewrite(userId, attemptId, { task1 = '', task2 = '' } = {}) {
  let attempt;
  try { attempt = await WritingAttempt.findById(attemptId); }
  catch (e) { return { status: 'not_found' }; }
  if (!attempt) return { status: 'not_found' };
  if (String(attempt.userId) !== String(userId)) return { status: 'forbidden' };
  if (attempt.gradingStatus !== 'confirmed') return { status: 'not_confirmed' };

  const graded = gradedTasksOf(attempt);
  const t1 = cleanAnswer(task1).trim();
  const t2 = cleanAnswer(task2).trim();
  const wc1 = countWords(t1);
  const wc2 = countWords(t2);

  if (graded.t1 && wc1 < REWRITE_MIN_WORDS[1]) return { status: 'too_short', task: 1, need: REWRITE_MIN_WORDS[1], got: wc1 };
  if (graded.t2 && wc2 < REWRITE_MIN_WORDS[2]) return { status: 'too_short', task: 2, need: REWRITE_MIN_WORDS[2], got: wc2 };

  attempt.rewrite = {
    task1: graded.t1 ? t1 : '',
    task2: graded.t2 ? t2 : '',
    wordCount1: graded.t1 ? wc1 : 0,
    wordCount2: graded.t2 ? wc2 : 0,
    submittedAt: new Date(),
    done: true,
    bypassed: false,
    bypassCode: '',
    aiGrading: {},
    aiRetry: 0,
    aiNotifiedAt: null,
  };
  await attempt.save();
  const out = attempt.toObject();
  if (out.rewrite) { delete out.rewrite.aiRetry; out.rewrite.aiPending = rewriteAiPending(out.rewrite); }
  return { status: 'ok', attempt: out };
}

async function listSamples({ quarter, topic, taskType }) {
  const filter = { isActive: true };
  if (quarter && quarter !== 'all') filter.quarter = quarter;
  if (topic && topic !== 'all') filter.topic = topic;
  if (taskType && taskType !== 'all') filter.taskType = taskType;
  return WritingSample.find(filter).sort({ createdAt: -1 }).lean();
}

async function getSampleFilters() {
  const [quarters, topics] = await Promise.all([
    WritingSample.distinct('quarter', { isActive: true }),
    WritingSample.distinct('topic', { isActive: true })
  ]);
  return { quarters: quarters.sort().reverse(), topics: topics.sort() };
}

module.exports = {
  startExam, submitExam, listPracticeTasks, getPracticeTask, submitPractice, startPracticeSimulation, cancelSimulationAttempt,
  getPracticeHistory, getDrafts, saveDraft, deleteDraft, getUnreadFeedbackCount, getPracticeNavCounts, markFeedbackRead,
  getMyHistory, getAttempt, listSamples, getSampleFilters,
  getPendingRewrites, submitRewrite, getRewriteSamples, MAX_PENDING_REWRITES, REWRITE_MIN_WORDS, REWRITE_CUTOFF,
  MAX_ANSWER_CHARS,
};
