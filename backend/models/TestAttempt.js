const mongoose = require('mongoose');
const { bandScoreTable } = require('../utils/bandScore');
const proctorSchema = require('./shared/proctorSchema');

const AnswerSchema = new mongoose.Schema({
  questionNumber: Number,
  userAnswer:    String,
  correctAnswer: String,
  isCorrect:     Boolean
}, { _id: false });

const TestAttemptSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  testId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ReadingTest',
    required: true
  },

  // 3 passage IDs đã được random cho lần thi này
  passagesUsed: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Passage'
  }],

  // Immutable snapshot of the 3 passages (content + question groups + question
  // text / options / correctAnswer / explanation) exactly as they were when
  // this attempt was submitted. Before this field, only per-question
  // correctAnswer was snapshotted (AnswerSchema.correctAnswer), so an admin
  // editing a live Passage doc afterwards silently retro-changed the passage
  // text and question wording every past review of that passage showed.
  // Absent on attempts finished before this existed — getAttemptReview()
  // falls back to reading the live Passage docs for those.
  passagesSnapshot: { type: [mongoose.Schema.Types.Mixed], default: undefined },

  // Highlights the student made on this attempt (while taking it and while
  // reviewing it), so a review opened on another device/browser — or after
  // the browser cleared its storage — still shows them. Compact shape
  // { ts, parts: { <passage/part idx>: { p: [[start,end,color,text]], q: [text|{text,colorKey}] } } }
  // — see services/attemptHighlightService.js. Absent until the first save.
  highlights: { type: mongoose.Schema.Types.Mixed, default: undefined },

  answers: [AnswerSchema],

  // Kết quả tổng hợp
  totalQuestions: { type: Number, default: 40 },
  correctCount:   { type: Number, default: 0 },
  wrongCount:     { type: Number, default: 0 },
  skippedCount:   { type: Number, default: 0 },
  bandScore:      { type: Number, default: 0 },

  // Thời gian
  startTime: { type: Date, default: Date.now },
  endTime:   { type: Date },
  duration:  { type: Number, default: 0 }, // giây

  status: {
    type: String,
    // 'disqualified' = Test Simulation mode only — the student left the exam
    // screen 5+ times (examSimulationService.recordViolation) and the run
    // was voided; see `proctor` below and User.simulationCooldownUntil.
    enum: ['in-progress', 'completed', 'timeout', 'disqualified'],
    default: 'in-progress'
  },

  // 'practice' (default, today's only behavior — dictionary/translation
  // allowed, no monitoring) vs 'simulation' (Test Simulation mode — no
  // hints, proctor armed, 3 strikes voids the run). See
  // backend/services/examSimulationService.js.
  mode: { type: String, enum: ['practice', 'simulation'], default: 'practice' },
  // Passage numbers (1–3) the student picked when doing only part of the
  // test ("Chọn phần làm"); absent = the whole test. See utils/partSelection.js.
  parts: { type: [Number], default: undefined },
  proctor: { type: proctorSchema, default: () => ({}) }
}, { timestamps: true });

// ─── Indexes ───────────────────────────────────────────────────────────────
TestAttemptSchema.index({ status: 1, endTime: -1 });
TestAttemptSchema.index({ userId: 1, status: 1 });
// BUG-029: every sibling attempt model (ListeningAttempt, WritingAttempt,
// SpeakingAttempt, etc.) has a {userId, <dateField>} index backing its own
// "my history, newest first" query — this one didn't, even though
// readingService.getHistory()/listAdminAttempts() run exactly that shape
// (find({userId,status}).sort({endTime:-1})) on every reading-history page
// view, and weaknessService (the recommendation engine) reads from the
// same collection. Without this, that sort ran in-memory after an
// index-only-partial-match instead of being satisfied directly by the index.
TestAttemptSchema.index({ userId: 1, endTime: -1 });
TestAttemptSchema.index({ testId: 1, status: 1 });
// Retention: auto-delete 3 months after the attempt was created — student
// practice/exam history isn't kept indefinitely (unlike VocabBook, the
// personal saved-word notebooks, which have no expiry).
TestAttemptSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

// ─── Tính band score theo thang IELTS chính thức ───────────────────────────
TestAttemptSchema.methods.calculateBandScore = function () {
  return bandScoreTable('reading', this.correctCount);
};

// Admin sidebar violations badge (routes/admin/sidebarBadges.js, polled every
// 60s): only flagged runs are indexed, so the count no longer scans every attempt.
TestAttemptSchema.index({ mode: 1 }, { partialFilterExpression: { 'proctor.violated': true } });

module.exports = mongoose.model('TestAttempt', TestAttemptSchema);