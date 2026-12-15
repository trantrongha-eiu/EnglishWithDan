// Coverage for the two behavior changes to the auto-grade cron: interval
// dropped from 3h to 20min (start() only, not exercised here — it's just a
// cron.schedule() call), and an overload/quota error now schedules a 5-minute
// retry instead of silently waiting for the next tick. Also guards against
// overlapping runs, which matters more now that ticks are far more frequent.
//
// Uses a real test-DB round trip (like the rest of this suite), so a poll
// loop is used instead of asserting immediately after awaiting a promise —
// the mocked gradeTaskWithAI call happens after a real (if fast) Mongo query
// resolves, not on the next microtask.
const { runAutoGrade, stop } = require('../../../cron/writingAutoGrade');
const { createStudent } = require('../../factories/userFactory');
const { createWritingAttempt } = require('../../factories/contentFactory');
const writingGradingService = require('../../../services/writingGradingService');

// Only the AI call (gradeTaskWithAI) and the chart lookup are mocked; the
// DB writers, notifier and rewrite constants stay real.
jest.mock('../../../services/writingGradingService', () => {
  const actual = jest.requireActual('../../../services/writingGradingService');
  return {
    ...jest.createMockFromModule('../../../services/writingGradingService'),
    saveAiGrade: actual.saveAiGrade,
    saveRewriteAiGrade: actual.saveRewriteAiGrade,
    notifyRewriteGraded: actual.notifyRewriteGraded,
    rewriteAiPending: actual.rewriteAiPending,
    REWRITE_AI_CUTOFF: actual.REWRITE_AI_CUTOFF,
    REWRITE_MAX_RETRY: actual.REWRITE_MAX_RETRY,
    ESSAY_MAX_RETRY: actual.ESSAY_MAX_RETRY,
  };
});

async function waitFor(conditionFn, timeoutMs = 2000) {
  const start = Date.now();
  while (!conditionFn()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: condition never became true');
    await new Promise(r => setTimeout(r, 5));
  }
}

afterEach(() => {
  stop(); // clears any pending retry timer between tests
  jest.restoreAllMocks();
  jest.clearAllMocks(); // restoreAllMocks doesn't reset an automock's call history
});

describe('writingAutoGrade.runAutoGrade — overlap guard', () => {
  test('a second concurrent call is skipped while a run is in flight', async () => {
    const student = await createStudent();
    await createWritingAttempt({ userId: student._id, extra: { gradingStatus: 'pending', task1Answer: 'Some answer here', wordCount1: 50, task1Snapshot: { prompt: 'p' } } });

    let resolveGrade;
    writingGradingService.gradeTaskWithAI.mockImplementation(() => new Promise(r => { resolveGrade = r; }));

    const first = runAutoGrade();
    const second = runAutoGrade(); // should return immediately, isRunning guard
    await second;

    await waitFor(() => writingGradingService.gradeTaskWithAI.mock.calls.length > 0);
    expect(writingGradingService.gradeTaskWithAI).toHaveBeenCalledTimes(1);

    resolveGrade({ bandScore: 6, feedback: 'ok' });
    await first;
  });
});

describe('writingAutoGrade.runAutoGrade — overload retry', () => {
  test('schedules a retry 5 minutes after an overload error, not the full 20-minute interval', async () => {
    const student = await createStudent();
    await createWritingAttempt({ userId: student._id, extra: { gradingStatus: 'pending', task1Answer: 'Some answer here', wordCount1: 50, task1Snapshot: { prompt: 'p' } } });

    const overloadErr = new Error('quota exceeded');
    overloadErr.isOverloaded = true;
    writingGradingService.gradeTaskWithAI.mockRejectedValue(overloadErr);

    // Intercept only the 5-minute retry timer (recording it without actually
    // scheduling it) so the test can fire it deterministically instead of
    // leaving a real 5-minute Node timer running past the test — every other
    // delay (the real DB query, this suite's own waitFor polling) still goes
    // through the real setTimeout.
    const original = global.setTimeout;
    let capturedRetryFn = null;
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation((fn, delay, ...rest) => {
      if (delay === 5 * 60 * 1000) { capturedRetryFn = fn; return 0; }
      return original(fn, delay, ...rest);
    });

    await runAutoGrade();
    expect(writingGradingService.gradeTaskWithAI).toHaveBeenCalledTimes(1);
    expect(capturedRetryFn).toBeInstanceOf(Function);

    // Firing the captured callback should re-invoke runAutoGrade — verified
    // by the mock being called again (still overloaded, so it stops after
    // one attempt, same as the first run).
    writingGradingService.gradeTaskWithAI.mockClear();
    capturedRetryFn();
    await waitFor(() => writingGradingService.gradeTaskWithAI.mock.calls.length > 0);
    expect(writingGradingService.gradeTaskWithAI).toHaveBeenCalledTimes(1);

    setTimeoutSpy.mockRestore();
  });
});

describe('writingAutoGrade.runAutoGrade — essay retry cap', () => {
  test('a non-overload failure counts toward aiAutoTries; past the cap the essay is left to "Chấm AI" by hand', async () => {
    const WritingAttempt = require('../../../models/WritingAttempt');
    const student = await createStudent();
    const a = await createWritingAttempt({ userId: student._id, extra: { gradingStatus: 'pending', task1Answer: 'Some answer here', wordCount1: 50, task1Snapshot: { prompt: 'p' } } });
    writingGradingService.gradeTaskWithAI.mockRejectedValue(new Error('AI không trả đủ điểm 4 tiêu chí'));

    await runAutoGrade();
    expect((await WritingAttempt.findById(a._id).lean()).aiAutoTries).toBe(1);

    await WritingAttempt.updateOne({ _id: a._id }, { $set: { aiAutoTries: writingGradingService.ESSAY_MAX_RETRY } });
    writingGradingService.gradeTaskWithAI.mockClear();
    await runAutoGrade();
    expect(writingGradingService.gradeTaskWithAI).not.toHaveBeenCalled();
  });
});

describe('writingAutoGrade.runAutoGrade — rewrites ("Viết lại")', () => {
  const WritingAttempt = require('../../../models/WritingAttempt');
  const Message = require('../../../models/Message');
  const { createAdmin } = require('../../factories/userFactory');
  const { REWRITE_AI_CUTOFF, REWRITE_MAX_RETRY } = jest.requireActual('../../../services/writingGradingService');
  const after = () => new Date(Math.max(Date.now(), REWRITE_AI_CUTOFF.getTime() + 1000));
  const confirmedWithRewrite = (userId, rewrite) => createWritingAttempt({ userId, extra: {
    gradingStatus: 'confirmed',
    task1Answer: 'orig 1', task2Answer: 'orig 2',
    task1Snapshot: { prompt: 'p1' }, task2Snapshot: { prompt: 'p2' },
    aiGrading: { task1: { bandScore: 5.5 }, task2: { bandScore: 6 } },
    grading: { overallBand: 6, confirmedAt: new Date(), task1: { bandScore: 5.5 }, task2: { bandScore: 6 } },
    rewrite: { done: true, ...rewrite },
  } });

  test('grades both rewritten tasks into rewrite.aiGrading, leaving the confirmed grade alone', async () => {
    await createAdmin(); // the inbox message's sender
    const student = await createStudent();
    const a = await confirmedWithRewrite(student._id, { task1: 'rw one', task2: 'rw two', wordCount1: 160, wordCount2: 260, submittedAt: after() });
    writingGradingService.gradeTaskWithAI.mockImplementation(async (taskNum) => ({ bandScore: taskNum === 1 ? 6 : 7 }));
    const realSetTimeout = global.setTimeout; // skip the 3s DELAY_MS between calls only
    jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...rest) => (ms === 3000 ? realSetTimeout(fn, 0) : realSetTimeout(fn, ms, ...rest)));

    await runAutoGrade();

    expect(writingGradingService.gradeTaskWithAI).toHaveBeenCalledWith(1, 'p1', 'rw one', 160, '', undefined);
    expect(writingGradingService.gradeTaskWithAI).toHaveBeenCalledWith(2, 'p2', 'rw two', 260, '', '');
    const fresh = await WritingAttempt.findById(a._id).lean();
    expect(fresh.rewrite.aiGrading.task1.bandScore).toBe(6);
    expect(fresh.rewrite.aiGrading.task2.bandScore).toBe(7);
    expect(fresh.gradingStatus).toBe('confirmed');
    expect(fresh.grading.overallBand).toBe(6);
    expect(fresh.rewrite.aiNotifiedAt).toBeTruthy();

    // Straight to the student: one inbox message with both bands vs the original.
    const msgs = await Message.find({ toId: student._id }).lean();
    expect(msgs).toHaveLength(1);
    expect(msgs[0].subject).toContain('6.0/7.0');
    expect(msgs[0].body).toContain('Task 1: 6.0 (bài gốc 5.5, +0.5)');
    expect(msgs[0].body).toContain('Task 2: 7.0 (bài gốc 6.0, +1.0)');

    // A later run doesn't message again.
    await runAutoGrade();
    expect(await Message.countDocuments({ toId: student._id })).toBe(1);
  });

  test('skips rewrites before the cutoff, already graded, empty, or past the retry cap', async () => {
    const student = await createStudent();
    await confirmedWithRewrite(student._id, { task2: 'old', wordCount2: 260, submittedAt: new Date(REWRITE_AI_CUTOFF.getTime() - 1000) });
    await confirmedWithRewrite(student._id, { task2: 'done', wordCount2: 260, submittedAt: after(), aiGrading: { task2: { bandScore: 6 } } });
    await confirmedWithRewrite(student._id, { bypassed: true, submittedAt: after() });
    await confirmedWithRewrite(student._id, { task2: 'stuck', wordCount2: 260, submittedAt: after(), aiRetry: REWRITE_MAX_RETRY });

    await runAutoGrade();
    expect(writingGradingService.gradeTaskWithAI).not.toHaveBeenCalled();
  });

  test('a re-submit while the AI call is in flight is not overwritten with the old grade', async () => {
    const student = await createStudent();
    const a = await confirmedWithRewrite(student._id, { task2: 'first', wordCount2: 260, submittedAt: after() });
    writingGradingService.gradeTaskWithAI.mockImplementation(async () => {
      await WritingAttempt.updateOne({ _id: a._id }, { $set: { 'rewrite.task2': 'second', 'rewrite.submittedAt': new Date(Date.now() + 5000) } });
      return { bandScore: 5 };
    });

    await runAutoGrade();
    const fresh = await WritingAttempt.findById(a._id).lean();
    expect(fresh.rewrite.aiGrading?.task2?.bandScore).toBeUndefined();
  });

  test('a non-overload failure counts toward rewrite.aiRetry', async () => {
    const student = await createStudent();
    const a = await confirmedWithRewrite(student._id, { task2: 'x', wordCount2: 260, submittedAt: after() });
    writingGradingService.gradeTaskWithAI.mockRejectedValue(new Error('bad json'));

    await runAutoGrade();
    const fresh = await WritingAttempt.findById(a._id).lean();
    expect(fresh.rewrite.aiRetry).toBe(1);
  });
});
