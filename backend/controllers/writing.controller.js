'use strict';

// Preserves routes/writing.js's original error-response shapes, except
// guard()'s message (site-wide error-message audit, 2026-08-26): every
// guard()-wrapped route here used to leak the raw err.message straight
// to the client on any uncaught error (a Mongoose validation error, a
// DB timeout, whatever) — this file's own students-only routes have no
// legitimate reason to throw a custom user-facing Error, so there was
// nothing intentional being preserved by showing it. Now generic, same
// as every other migrated controller in this phase already does.
// getUnreadFeedbackCount/markFeedbackRead below still return a shape
// that omits `message` entirely on error — unrelated, left as-is.
const writingService = require('../services/writingService');
const { isStaff } = require('../utils/roles');

function guard(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`[Writing] ${req.method} ${req.originalUrl}:`, err);
      res.status(500).json({ success: false, message: 'Lỗi server' });
    }
  };
}

exports.startExam = async (req, res) => {
  try {
    const result = await writingService.startExam(req.body?.examId, req.user._id, req.body?.mode);
    if (result.status === 'no_task1') return res.status(404).json({ success: false, message: 'Chưa có câu hỏi Task 1 nào. Vui lòng liên hệ giáo viên.' });
    if (result.status === 'no_task2') return res.status(404).json({ success: false, message: 'Chưa có câu hỏi Task 2 nào. Vui lòng liên hệ giáo viên.' });
    res.json({ success: true, exam: result.exam, attemptId: result.attemptId, mode: result.mode });
  } catch (err) {
    // Test Simulation cooldown after a 5-strike disqualification — same
    // convention mockTest.controller.js's own cooldown handling uses.
    if (err && err.statusCode === 429 && err.cooldownSeconds != null) {
      return res.status(429).json({ success: false, code: 'SIMULATION_COOLDOWN', cooldownSeconds: err.cooldownSeconds, message: err.message });
    }
    console.error(`[Writing] ${req.method} ${req.originalUrl}:`, err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.submitExam = guard(async (req, res) => {
  const { examId } = req.body;
  if (!examId) return res.status(400).json({ success: false, message: 'Thiếu examId' });
  // body.disqualified: sent right after the proctor voided the attempt —
  // see writingService.submitExam.
  const result = await writingService.submitExam(req.user, req.body);
  if (!result?.attemptId) {
    // Distinguish "no such exam" (practice/exam mode) from "this Simulation
    // run was disqualified or already submitted" (attemptId was given but
    // the atomic claim in submitExam() matched nothing) — see
    // writingService.submitExam's Simulation branch.
    if (req.body.attemptId) return res.status(409).json({ success: false, message: 'Bài làm này đã bị huỷ hoặc đã nộp trước đó.' });
    return res.status(404).json({ success: false, message: 'Không tìm thấy đề' });
  }
  res.status(201).json({ success: true, attemptId: result.attemptId, newlyUnlocked: result.newlyUnlocked });
});

exports.listPracticeTasks = guard(async (req, res) => {
  const taskType = parseInt(req.query.taskType);
  if (taskType !== 1 && taskType !== 2) return res.status(400).json({ success: false, message: 'taskType phải là 1 hoặc 2' });
  const tasks = await writingService.listPracticeTasks(taskType);
  res.json({ success: true, tasks, taskType });
});

exports.getPracticeTask = guard(async (req, res) => {
  const taskType = parseInt(req.query.taskType);
  if (taskType !== 1 && taskType !== 2) return res.status(400).json({ success: false, message: 'taskType phải là 1 hoặc 2' });

  const task = await writingService.getPracticeTask(taskType);
  if (!task) return res.status(404).json({ success: false, message: 'Chưa có đề bài. Vui lòng liên hệ giáo viên.' });
  res.json({ success: true, task, taskType });
});

exports.submitPractice = guard(async (req, res) => {
  const { taskType, taskId, attemptId } = req.body; // wordCount ignored — server counts it
  const answer = typeof req.body.answer === 'string' ? req.body.answer : '';
  const disqualified = req.body.disqualified === true;
  const tNum = parseInt(taskType);
  if (tNum !== 1 && tNum !== 2) return res.status(400).json({ success: false, message: 'taskType phải là 1 hoặc 2' });
  if (!answer.trim()) return res.status(400).json({ success: false, message: 'Bài làm không được để trống' });

  const result = await writingService.submitPractice(req.user, { taskType: tNum, taskId, answer, attemptId, disqualified });
  if (!result) {
    // Only reachable via the Test Simulation update path (attemptId given
    // but disqualified/already submitted) — see writingService.submitPractice.
    return res.status(409).json({ success: false, message: 'Bài làm này đã bị huỷ hoặc đã nộp trước đó.' });
  }
  res.status(201).json({ success: true, attemptId: result.attemptId, newlyUnlocked: result.newlyUnlocked });
});

// POST /api/writing/cancel-simulation   body: { attemptId }
// Called from both the full-exam and per-task-practice "Thoát" flows — same
// WritingAttempt collection either way, so one endpoint covers both (BUG-109).
exports.cancelSimulationAttempt = guard(async (req, res) => {
  await writingService.cancelSimulationAttempt(req.user._id, req.body.attemptId);
  res.json({ success: true });
});

// POST /api/writing/practice/start-simulation   body: { taskType, taskId }
exports.startPracticeSimulation = async (req, res) => {
  try {
    const { taskType, taskId } = req.body;
    const tNum = parseInt(taskType);
    if (tNum !== 1 && tNum !== 2) return res.status(400).json({ success: false, message: 'taskType phải là 1 hoặc 2' });
    if (!taskId) return res.status(400).json({ success: false, message: 'Thiếu taskId' });
    const result = await writingService.startPracticeSimulation(req.user, { taskType: tNum, taskId });
    if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy đề bài' });
    res.status(201).json({ success: true, attemptId: result.attemptId, duration: result.duration });
  } catch (err) {
    if (err && err.statusCode === 429 && err.cooldownSeconds != null) {
      return res.status(429).json({ success: false, code: 'SIMULATION_COOLDOWN', cooldownSeconds: err.cooldownSeconds, message: err.message });
    }
    console.error('[Writing] practice/start-simulation:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getPracticeHistory = guard(async (req, res) => {
  const attempts = await writingService.getPracticeHistory(req.user._id);
  res.json({ success: true, attempts });
});

exports.getDrafts = guard(async (req, res) => {
  const drafts = await writingService.getDrafts(req.user._id);
  res.json({ success: true, drafts });
});

exports.saveDraft = guard(async (req, res) => {
  const { taskType, task } = req.body;
  if (!task || !task._id || !taskType) return res.status(400).json({ success: false, message: 'Thiếu dữ liệu' });
  const r = await writingService.saveDraft(req.user._id, req.body);
  if (r && r.status === 'bad_request') return res.status(400).json({ success: false, message: 'Dữ liệu nháp không hợp lệ' });
  if (r && r.status === 'too_large') return res.status(413).json({ success: false, message: 'Bản nháp quá lớn' });
  res.json({ success: true });
});

exports.deleteDraft = guard(async (req, res) => {
  const { taskType, taskId } = req.body;
  if (!taskType || !taskId) return res.status(400).json({ success: false, message: 'Thiếu dữ liệu' });
  await writingService.deleteDraft(req.user._id, taskType, taskId);
  res.json({ success: true });
});

exports.getUnreadFeedbackCount = async (req, res) => {
  try {
    const count = await writingService.getUnreadFeedbackCount(req.user._id);
    res.json({ success: true, count });
  } catch (err) {
    res.status(500).json({ success: false, count: 0 });
  }
};

exports.getPracticeNavCounts = async (req, res) => {
  try {
    const counts = await writingService.getPracticeNavCounts(req.user._id);
    res.json({ success: true, counts });
  } catch (err) {
    res.status(500).json({ success: false, counts: { 1: 0, 2: 0 } });
  }
};

exports.markFeedbackRead = async (req, res) => {
  try {
    const result = await writingService.markFeedbackRead(req.params.id, req.user._id);
    if (result.status === 'not_found') return res.status(404).json({ success: false });
    if (result.status === 'forbidden') return res.status(403).json({ success: false });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false });
  }
};

exports.getMyHistory = guard(async (req, res) => {
  const attempts = await writingService.getMyHistory(req.user._id);
  res.json({ success: true, attempts });
});

exports.getAttempt = guard(async (req, res) => {
  const result = await writingService.getAttempt(req.params.id, req.user);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  if (result.status === 'forbidden') return res.status(403).json({ success: false, message: 'Không có quyền' });
  res.json({ success: true, attempt: result.attempt });
});

exports.getPendingRewrites = guard(async (req, res) => {
  // Admin/teacher never owe a rewrite — nothing to list or nag about.
  const data = isStaff(req.user) ? { count: 0, items: [] } : await writingService.getPendingRewrites(req.user._id);
  res.json({
    success: true, ...data, max: writingService.MAX_PENDING_REWRITES,
    // Admin/teacher are never gated (middleware/requireRewriteComplete).
    blocked: !isStaff(req.user) && data.count >= writingService.MAX_PENDING_REWRITES,
  });
});

// GET /api/writing/attempt/:id/samples — "Bài mẫu từ Daniel" in the rewrite modal.
exports.getRewriteSamples = guard(async (req, res) => {
  const r = await writingService.getRewriteSamples(req.params.id, req.user);
  if (r.status === 'not_found')     return res.status(404).json({ success: false, message: 'Không tìm thấy bài' });
  if (r.status === 'forbidden')     return res.status(403).json({ success: false, message: 'Không có quyền' });
  if (r.status === 'not_confirmed') return res.status(409).json({ success: false, message: 'Bài chưa được chấm xong.' });
  res.json({ success: true, samples: r.samples });
});

exports.submitRewrite = guard(async (req, res) => {
  const { task1 = '', task2 = '' } = req.body || {};
  const r = await writingService.submitRewrite(req.user._id, req.params.id, { task1, task2 });
  if (r.status === 'not_found')     return res.status(404).json({ success: false, message: 'Không tìm thấy bài' });
  if (r.status === 'forbidden')     return res.status(403).json({ success: false, message: 'Không có quyền' });
  if (r.status === 'not_confirmed') return res.status(409).json({ success: false, message: 'Bài chưa được chấm xong nên chưa thể viết lại.' });
  if (r.status === 'too_short')     return res.status(400).json({ success: false, message: `Task ${r.task}: cần tối thiểu ${r.need} từ (hiện ${r.got} từ).`, task: r.task, need: r.need, got: r.got });
  res.json({ success: true, attempt: r.attempt });
});

exports.listSamples = guard(async (req, res) => {
  const samples = await writingService.listSamples(req.query);
  res.json({ success: true, samples });
});

exports.getSampleFilters = guard(async (req, res) => {
  const { quarters, topics } = await writingService.getSampleFilters();
  res.json({ success: true, quarters, topics });
});
