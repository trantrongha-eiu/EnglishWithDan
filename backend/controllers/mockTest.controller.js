'use strict';

const catchAsync = require('../middleware/catchAsync');
const mockTestService = require('../services/mockTestService');
const { STAFF_NO_STRIKE } = require('../services/proctorPolicy');
const { isStaff } = require('../utils/roles');
const assignmentService = require('../services/assignmentService');
const ClassEnrollment = require('../models/ClassEnrollment');
const Assignment = require('../models/Assignment');

// POST /api/mock-test/start   body (optional): { assignmentId, itemId }
// With a homework item → the class's fixed bundle (same tests for every
// student); without → a random bundle as before.
exports.start = catchAsync(async (req, res) => {
  try {
    const { assignmentId, itemId } = req.body || {};
    let assigned = null;
    if (assignmentId || itemId) {
      assigned = await assignmentService.getAssignedMock(req.user._id, assignmentId, itemId);
      if (assigned.error) return res.status(assigned.error).json({ success: false, code: assigned.code, message: assigned.message });
    }
    const { resumed, attempt } = await mockTestService.startMockTest(req.user._id, { assigned });
    res.status(resumed ? 200 : 201).json({ success: true, resumed, attempt });
  } catch (e) {
    if (e && (e.code === 'MOCK_OPEN_OTHER' || e.code === 'MOCK_BUNDLE_BROKEN')) {
      return res.status(409).json({ success: false, code: e.code, message: e.message });
    }
    // Proctoring cooldown after a disqualified run — surface a machine-
    // readable code + the remaining seconds so the dashboard can explain it.
    if (e && e.statusCode === 429 && e.cooldownSeconds != null) {
      return res.status(429).json({
        success: false, code: 'MOCK_COOLDOWN',
        cooldownSeconds: e.cooldownSeconds, message: e.message
      });
    }
    throw e;
  }
});

// GET /api/mock-test/class
// The class mock tests (Assignment mock_test items with a fixed bundle) this
// student still has to sit — shown on the Full Mock Test page as "Bài thi
// Full Mock Test của lớp" above the self-practice random mock. Done ones drop
// off unless their run is still open (Speaking left). Read-only.
exports.classMocks = catchAsync(async (req, res) => {
  // Most students have no class mock at all: say so from two small queries
  // instead of the full homework computation below (every /app/mock-test open).
  const classIds = await ClassEnrollment.distinct('classId', { studentId: req.user._id, removedAt: null });
  const anyMock = classIds.length && await Assignment.exists({
    classId: { $in: classIds }, status: { $in: ['active', 'archived'] },
    resources: { $elemMatch: { resourceType: 'mock_test', 'mockBundle.listeningTestId': { $ne: null } } },
  });
  if (!anyMock) return res.json({ success: true, mocks: [] });
  const { assignments } = await assignmentService.getStudentAssignments(req.user._id, new Date(), { readOnly: true });
  const mocks = [];
  for (const a of assignments || []) {
    if (a.archived) continue;
    for (const r of a.resources || []) {
      if (!r.fixedMock || r.removed) continue;
      const m = r.mock || null;
      const open = !!(m && m.progress && m.progress !== 'done' && ['in-progress', 'awaiting-grading'].includes(m.status));
      if (r.completed && !open) continue;
      mocks.push({
        assignmentId: a._id, itemId: r.itemId, title: a.title, instruction: a.instruction || '',
        className: a.className, teacherName: a.teacherName || '', deadline: a.deadline || null,
        status: a.status, locked: !!a.locked, requiredBand: r.requiredBand || null,
        parts: r.mockParts || null, mock: m, open,
      });
    }
  }
  res.json({ success: true, mocks });
});

// GET /api/mock-test/current
exports.current = catchAsync(async (req, res) => {
  const attempt = await mockTestService.getCurrent(req.user._id);
  res.json({ success: true, attempt });
});

// DELETE /api/mock-test/current — discard the still-open run so the student
// can start a fresh mock test from the dashboard.
// The run's Speaking step: Part 1 → Part 2 → Part 3 questions, in order.
exports.speakingQueue = catchAsync(async (req, res) => {
  const data = await mockTestService.speakingQueue(req.user._id);
  res.json({ success: true, ...data });
});

exports.abandon = catchAsync(async (req, res) => {
  const result = await mockTestService.abandonCurrent(req.user._id);
  res.json({ success: true, ...result });
});

// POST /api/mock-test/:id/violation   body: { type, skill }
// The exam tab reported a tab-switch / focus-loss / close attempt.
exports.violation = catchAsync(async (req, res) => {
  if (isStaff(req.user)) return res.json({ success: true, ...STAFF_NO_STRIKE });
  const { type, skill, capture } = req.body || {};
  const result = await mockTestService.recordViolation(req.user._id, req.params.id, { type, skill, capture });
  res.json({ success: true, maxViolations: mockTestService.MAX_VIOLATIONS, ...result });
});

// POST /api/mock-test/:id/advance   body: { skill, attemptId }
exports.advance = catchAsync(async (req, res) => {
  const { skill, attemptId } = req.body || {};
  const { attempt, nav } = await mockTestService.advance(req.user._id, req.params.id, { skill, attemptId });
  res.json({ success: true, attempt, nav });
});

// POST /api/mock-test/:id/disqualified-step   body: { skill, attemptId }
// After a disqualification the skill page saved the answers so far as a
// voided sub-attempt — link it to the run for the teacher's monitor.
exports.disqualifiedStep = catchAsync(async (req, res) => {
  const { skill, attemptId } = req.body || {};
  const result = await mockTestService.attachDisqualifiedStep(req.user._id, req.params.id, { skill, attemptId });
  res.json({ success: true, ...result });
});

// GET /api/mock-test/history?page=&limit=
exports.history = catchAsync(async (req, res) => {
  const { page, limit } = req.query;
  const data = await mockTestService.getHistory(req.user._id, { page, limit });
  res.json({ success: true, ...data });
});

// GET /api/mock-test/history/:id
exports.historyDetail = catchAsync(async (req, res) => {
  const attempt = await mockTestService.getHistoryDetail(req.user._id, req.params.id);
  if (!attempt) return res.status(404).json({ success: false, message: 'Không tìm thấy bài thi thử' });
  res.json({ success: true, attempt });
});
