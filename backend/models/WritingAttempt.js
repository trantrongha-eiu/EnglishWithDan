const mongoose = require('mongoose');
const proctorSchema = require('./shared/proctorSchema');

const taskGradeSubSchema = {
  bandScore: { type: Number },
  ta:  { score: { type: Number }, comment: { type: String, default: '' } },
  cc:  { score: { type: Number }, comment: { type: String, default: '' } },
  lr:  { score: { type: Number }, comment: { type: String, default: '' } },
  gra: { score: { type: Number }, comment: { type: String, default: '' } },
  overallFeedback: { type: String, default: '' },
  // Each entry: { type:'ok'|'issue', original, errors:[{wrong,fix,criterion,
  // category,why}], better, upgrades:[{from,to,why}] } — see
  // services/writingGradingService.normalizeFeedback.
  sentenceFeedback: [{ type: mongoose.Schema.Types.Mixed }],
  // Paragraph-level logic / relevance / overview problems:
  // [{ paragraph, criterion, quote, problem, suggestion }]
  logicFeedback: [{ type: mongoose.Schema.Types.Mixed }],
  // What to change in the rewrite ("Viết lại" = Draft 2), most important first.
  draft2Plan: [{ type: String }],
  // legacy fields kept for backward compat
  corrections: [{
    original:    { type: String, default: '' },
    corrected:   { type: String, default: '' },
    explanation: { type: String, default: '' }
  }],
  suggestions: [{ type: String }]
};

const WritingAttemptSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  submissionType: {
    type: String,
    enum: ['exam', 'practice'],
    default: 'exam',
    index: true
  },
  examId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'WritingExam'
  },
  examName: { type: String, default: '' },

  task1Id: { type: mongoose.Schema.Types.ObjectId, ref: 'WritingTask1' },
  task2Id: { type: mongoose.Schema.Types.ObjectId, ref: 'WritingTask2' },

  task1Snapshot: {
    imageUrl:     { type: String, default: '' },
    instructions: { type: String, default: '' },
    prompt:       { type: String, default: '' }
  },
  task2Snapshot: {
    instructions: { type: String, default: '' },
    prompt:       { type: String, default: '' }
  },

  task1Answer: { type: String, default: '' },
  task2Answer: { type: String, default: '' },
  wordCount1:  { type: Number, default: 0 },
  wordCount2:  { type: Number, default: 0 },

  startTime:   { type: Date, default: Date.now },
  submittedAt: { type: Date, default: Date.now },
  timeTaken:   { type: Number, default: 0 },

  status: {
    type: String,
    // 'in-progress'/'disqualified'/'cancelled' are Test Simulation mode
    // only — that mode persists a placeholder attempt at START (unlike
    // every other submissionType, which only ever writes at submit time),
    // so a strike has somewhere to attach and an unfinished/voided run is
    // visible rather than leaving no trace. 'disqualified' = 3 strikes
    // (examSimulationService.recordViolation) voided the run. 'cancelled'
    // = the student exited via "Thoát" without submitting (BUG-109 —
    // exiting without cancelling left the placeholder stuck at
    // 'in-progress' with wordCount 0, which the history views then showed
    // exactly like a real submission awaiting grading).
    enum: ['in-progress', 'completed', 'timeout', 'disqualified', 'cancelled'],
    default: 'completed'
  },

  mode: { type: String, enum: ['practice', 'simulation'], default: 'practice' },
  proctor: { type: proctorSchema, default: () => ({}) },

  gradingStatus: {
    type: String,
    enum: ['pending', 'ai_done', 'confirmed'],
    default: 'pending'
  },

  aiGrading: {
    task1: taskGradeSubSchema,
    task2: taskGradeSubSchema,
    generatedAt: { type: Date }
  },
  // Non-overload AI failures in cron/writingAutoGrade (either task); the
  // cron gives up at ESSAY_MAX_RETRY (writingGradingService) instead of
  // calling Gemini on the same essay every 20 minutes forever.
  aiAutoTries: { type: Number, default: 0 },

  grading: {
    task1: taskGradeSubSchema,
    task2: taskGradeSubSchema,
    overallBand:  { type: Number },
    adminNote:    { type: String, default: '' },
    confirmedAt:  { type: Date },
    confirmedBy:  { type: String, default: '' }
  },

  feedbackRead: { type: Boolean, default: false, index: true },

  // "Viết lại" — after a graded (gradingStatus 'confirmed') essay is
  // returned, the student rewrites it by hand on the site (see
  // frontend screen-rewrite + POST /api/writing/attempt/:id/rewrite).
  // No teacher grade — this is a self-improvement exercise the teacher
  // monitors (the cron adds an AI grade for the teacher, see aiGrading). `done` = every graded task has been rewritten to its
  // minimum word count. `bypassed` = an admin-issued ReviewBypassCode
  // cleared it (same mechanism reading/listening reviews use — see
  // reviewService.redeemBypassCode). The requireRewriteComplete gate
  // blocks a new submit once 3+ confirmed essays sit un-rewritten.
  rewrite: {
    task1:       { type: String, default: '' },
    task2:       { type: String, default: '' },
    wordCount1:  { type: Number, default: 0 },
    wordCount2:  { type: Number, default: 0 },
    submittedAt: { type: Date },
    done:        { type: Boolean, default: false },
    bypassed:    { type: Boolean, default: false },
    bypassCode:  { type: String, default: '' },
    bypassedAt:  { type: Date },
    // 2026-12-09: the writingAutoGrade cron also AI-grades the rewrite
    // (same gradeTaskWithAI as the original) so student + teacher see whether
    // Draft 2 improved. Goes to the student straight away — no teacher
    // confirm step (user decision). Cleared when the student re-submits
    // (submitRewrite replaces `rewrite`).
    aiGrading: {
      task1: taskGradeSubSchema,
      task2: taskGradeSubSchema,
      generatedAt: { type: Date }
    },
    // Non-overload AI failures for this rewrite; the cron gives up at
    // REWRITE_MAX_RETRY so a text Gemini can't grade isn't retried forever.
    aiRetry:     { type: Number, default: 0 },
    // Inbox message "AI đã chấm bài viết lại" sent (once per submit).
    aiNotifiedAt: { type: Date }
  }

}, { timestamps: true });

WritingAttemptSchema.index({ userId: 1, submittedAt: -1 });
WritingAttemptSchema.index({ examId: 1, submittedAt: -1 });
// requireRewriteComplete gate + getPendingRewrites: "this student's
// confirmed essays that still need a rewrite".
WritingAttemptSchema.index({ userId: 1, gradingStatus: 1, 'rewrite.done': 1 });
// Retention: auto-delete 3 months after the attempt was created, no
// exception for gradingStatus/feedbackRead (confirmed decision — a
// submission still pending/unread at 3 months is deleted like any other).
// Student practice/exam history isn't kept indefinitely (unlike VocabBook,
// the personal saved-word notebooks, which have no expiry).
WritingAttemptSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

// Admin sidebar violations badge (routes/admin/sidebarBadges.js, polled every
// 60s): only flagged runs are indexed, so the count no longer scans every attempt.
WritingAttemptSchema.index({ mode: 1 }, { partialFilterExpression: { 'proctor.violated': true } });
// Same badge: essays waiting for a grade (gradingStatus pending / ai_done).
WritingAttemptSchema.index({ gradingStatus: 1 });

module.exports = mongoose.model('WritingAttempt', WritingAttemptSchema);
