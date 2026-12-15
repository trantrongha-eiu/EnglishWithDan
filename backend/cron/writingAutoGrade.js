const cron = require('node-cron');
const WritingAttempt = require('../models/WritingAttempt');
const {
  gradeTaskWithAI, findTask1ChartData, saveAiGrade, saveRewriteAiGrade, notifyRewriteGraded,
  REWRITE_AI_CUTOFF, REWRITE_MAX_RETRY, ESSAY_MAX_RETRY,
} = require('../services/writingGradingService');
const logger = require('../utils/logger');

// Teachers previously had to click "Chấm bài bằng AI" by hand for every
// Task 1/Task 2 submission — fine for a handful a day, but a real time sink
// once submissions pile up. This runs the exact same gradeTaskWithAI() the
// manual button uses, just automatically, so the AI suggestion is already
// waiting whenever a teacher opens a submission. It only fills in
// aiGrading.taskN (gradingStatus → 'ai_done') — identical to what "ai-grade"
// does. It deliberately does NOT touch grading/gradingStatus:'confirmed' or
// email the student: that publish step is confirm-grade's job, a teacher
// still has to review the AI's suggestion (and can edit it) before a
// student ever sees a grade or gets notified.
//
// gradingStatus alone can't tell us which TASK still needs grading — it
// flips to 'ai_done' the moment EITHER task is graded (see ai-grade route),
// so an attempt sitting at 'ai_done' with only Task 1 graded still needs
// Task 2. Filter in JS per-task instead of trusting gradingStatus alone.
function needsGrading(attempt, taskNum) {
  const answer = taskNum === 1 ? attempt.task1Answer : attempt.task2Answer;
  const already = taskNum === 1 ? attempt.aiGrading?.task1?.bandScore : attempt.aiGrading?.task2?.bandScore;
  return !!answer?.trim() && !already;
}

// ── Rewrites ("Viết lại", 2026-12-09) ────────────────────────────────
// The student's hand-written Draft 2 of a confirmed essay gets the same AI
// grade (rewrite.aiGrading.taskN). Unlike the original essay there is NO
// teacher confirm step: the student sees it at once and gets an inbox
// message when every rewritten task is graded (notifyRewriteGraded).
// Essays come first each run; rewrites are capped per run so a burst can't
// eat the shared Gemini daily quota, and only rewrites submitted from
// REWRITE_AI_CUTOFF are graded (no backlog of old ones).
const REWRITE_MAX_PER_RUN = 10;

function rewriteNeedsGrading(attempt, taskNum) {
  const rw = attempt.rewrite || {};
  const text = taskNum === 1 ? rw.task1 : rw.task2;
  const already = rw.aiGrading?.['task' + taskNum]?.bandScore;
  return !!text?.trim() && already == null;
}

async function findRewriteJobs() {
  const attempts = await WritingAttempt.find({
    'rewrite.done': true,
    'rewrite.submittedAt': { $gte: REWRITE_AI_CUTOFF },
    'rewrite.aiRetry': { $not: { $gte: REWRITE_MAX_RETRY } },
    $or: [
      { 'rewrite.task1': { $gt: '' }, 'rewrite.aiGrading.task1.bandScore': null },
      { 'rewrite.task2': { $gt: '' }, 'rewrite.aiGrading.task2.bandScore': null },
    ],
  }).sort({ 'rewrite.submittedAt': 1 })
    .select('rewrite task1Id task1Snapshot task2Snapshot')
    .lean();
  const jobs = [];
  for (const attempt of attempts) {
    for (const taskNum of [1, 2]) {
      if (rewriteNeedsGrading(attempt, taskNum) && jobs.length < REWRITE_MAX_PER_RUN) jobs.push({ attempt, taskNum, rewrite: true });
    }
  }
  return jobs;
}

// Sequential with a delay between calls (not Promise.all) — same
// conservative approach used for other bulk AI-calling jobs in this
// codebase: one 45s-capable Gemini call at a time, so a burst of pending
// submissions can't hammer the API, and an overload/quota error can be
// caught and the whole run stopped cleanly rather than mid-flight.
const DELAY_MS = 3000;
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

// Guards against the 20-minute cron tick and an overload retry (below)
// overlapping — a run can take a while (sequential grading + DELAY_MS
// between calls), so without this a slow run could still be in flight when
// the next tick fires.
let isRunning = false;
let retryTimer = null;

async function runAutoGrade() {
  if (isRunning) {
    logger.info('cron', 'WritingAutoGrade: previous run still in progress, skipping this tick');
    return;
  }
  isRunning = true;
  try {
    // Anything already 'confirmed' has a teacher-finalized grade and is
    // never touched again. 'pending' and 'ai_done' are the only states
    // where an ungraded task could still be sitting there.
    // Real submissions only — a voided (disqualified) or still-open
    // Simulation row isn't worth a Gemini call from the shared daily quota;
    // a teacher can still grade one by hand with "Chấm AI".
    const attempts = await WritingAttempt.find({
      gradingStatus: { $in: ['pending', 'ai_done'] }, status: { $in: ['completed', 'timeout'] },
      aiAutoTries: { $not: { $gte: ESSAY_MAX_RETRY } },
    })
      .select('task1Answer task2Answer wordCount1 wordCount2 task1Id task1Snapshot task2Snapshot aiGrading examName')
      .lean();

    const jobs = [];
    for (const attempt of attempts) {
      if (needsGrading(attempt, 1)) jobs.push({ attempt, taskNum: 1 });
      if (needsGrading(attempt, 2)) jobs.push({ attempt, taskNum: 2 });
    }
    jobs.push(...await findRewriteJobs());

    if (!jobs.length) {
      logger.info('cron', 'WritingAutoGrade: nothing pending, skipping run');
      return;
    }

    const rewriteCount = jobs.filter(j => j.rewrite).length;
    logger.info('cron', 'WritingAutoGrade: tasks to grade', { taskCount: jobs.length, rewriteTasks: rewriteCount, candidateAttempts: attempts.length });

    let graded = 0, failed = 0;
    for (let i = 0; i < jobs.length; i++) {
      const { attempt, taskNum } = jobs[i];
      const isTask1 = taskNum === 1;
      try {
        if (jobs[i].rewrite) {
          const rw = attempt.rewrite;
          const prompt = (isTask1 ? attempt.task1Snapshot?.prompt : attempt.task2Snapshot?.prompt) || '';
          const answer = (isTask1 ? rw.task1 : rw.task2) || '';
          const wordCount = (isTask1 ? rw.wordCount1 : rw.wordCount2) || 0;
          const imageUrl = isTask1 ? (attempt.task1Snapshot?.imageUrl || '') : '';
          const chartData = isTask1 ? await findTask1ChartData(attempt) : '';
          const gradeResult = await gradeTaskWithAI(taskNum, prompt, answer, wordCount, imageUrl, chartData);
          const saved = await saveRewriteAiGrade(attempt._id, taskNum, gradeResult, rw.submittedAt);
          graded++;
          if (saved) {
            await notifyRewriteGraded(attempt._id, rw.submittedAt)
              .catch(e => logger.error('cron', 'WritingAutoGrade: rewrite notify failed', { attemptId: String(attempt._id), errorMessage: e.message }));
          }
          if (i < jobs.length - 1) await sleep(DELAY_MS);
          continue;
        }
        const prompt = isTask1 ? (attempt.task1Snapshot?.prompt || '') : (attempt.task2Snapshot?.prompt || '');
        const answer = isTask1 ? (attempt.task1Answer || '') : (attempt.task2Answer || '');
        const wordCount = isTask1 ? (attempt.wordCount1 || 0) : (attempt.wordCount2 || 0);
        const imageUrl = isTask1 ? (attempt.task1Snapshot?.imageUrl || '') : '';

        const chartData = isTask1 ? await findTask1ChartData(attempt) : '';
        const gradeResult = await gradeTaskWithAI(taskNum, prompt, answer, wordCount, imageUrl, chartData);

        // Never moves a teacher-confirmed grade back to 'ai_done' (the
        // teacher may confirm while this run is mid-way) — see saveAiGrade.
        await saveAiGrade(attempt._id, taskNum, gradeResult);
        graded++;
        // An Entrance Test essay: pull the new band into the attempt so it
        // moves into the admin's "chờ duyệt" review queue right away.
        if (attempt.examName === 'IELTS Entrance Test') {
          await require('../services/entranceTestService').syncWritingBandByWritingAttemptId(attempt._id)
            .catch(e => logger.error('cron', 'WritingAutoGrade: entrance test band sync failed', { attemptId: String(attempt._id), errorMessage: e.message }));
        }
      } catch (err) {
        if (err.isOverloaded) {
          // Gemini is overloaded/out of quota right now — every remaining
          // call this run would fail the same way. Stop this run, but
          // don't just wait for the next 20-minute tick: schedule a
          // one-off retry sooner (5 minutes) so a temporary overload
          // doesn't sit ungraded for most of the normal interval.
          logger.error('cron', 'WritingAutoGrade stopped — Gemini overloaded/quota reached', {
            errorMessage: err.message, tasksRemaining: jobs.length - i, retryMinutes: RETRY_MS / 60000,
          });
          scheduleRetry();
          break;
        }
        failed++;
        logger.error('cron', 'WritingAutoGrade task failed', { taskNum, rewrite: !!jobs[i].rewrite, attemptId: String(attempt._id), errorMessage: err.message });
        await WritingAttempt.updateOne(
          { _id: attempt._id }, { $inc: { [jobs[i].rewrite ? 'rewrite.aiRetry' : 'aiAutoTries']: 1 } },
        ).catch(() => {});
      }
      if (i < jobs.length - 1) await sleep(DELAY_MS);
    }

    logger.info('cron', 'WritingAutoGrade run complete', { graded, failed });
  } catch (e) {
    logger.error('cron', 'WritingAutoGrade run error', { errorMessage: e.message });
  } finally {
    isRunning = false;
  }
}

const RETRY_MS = 5 * 60 * 1000; // 5 minutes

function scheduleRetry() {
  if (retryTimer) return; // an overload retry is already pending
  retryTimer = setTimeout(() => {
    retryTimer = null;
    runAutoGrade();
  }, RETRY_MS);
}

let task = null;

function start() {
  // Every 20 minutes.
  task = cron.schedule('*/20 * * * *', runAutoGrade);
  logger.startup('WritingAutoGrade cron scheduled (every 20 minutes)');
}

function stop() {
  if (task) task.stop();
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
}

module.exports = { start, stop, runAutoGrade, REWRITE_AI_CUTOFF, REWRITE_MAX_PER_RUN, REWRITE_MAX_RETRY };
