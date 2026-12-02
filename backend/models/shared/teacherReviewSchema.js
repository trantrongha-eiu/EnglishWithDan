// Shared "teacherReview" sub-document — a teacher/admin's own grade + comment
// on a student's open-ended submission, given from the admin "Chấm bài khoá
// học & Speaking" queue (services/teacherReviewService.js). Embedded into
// WT1Submission (course writing + course speaking) and SpeakingAttempt
// (standalone Speaking practice). It sits ALONGSIDE the AI grade, never
// replaces it: the student still gets the instant AI feedback, and this is
// the human layer on top.
//
// `reviewedAt` is the queue key — a submission with no reviewedAt (created
// on/after teacherReviewService.QUEUE_CUTOFF) is "chờ duyệt".
const { Schema } = require('mongoose');

module.exports = {
  // Overall band the teacher gives (0–9, .5 steps). null = comment only.
  band: { type: Number, default: null },
  // Per-criterion bands — speaking: { fluency, vocabulary, grammar,
  // pronunciation }; writing: { taskAchievement, coherence, lexical, grammar }.
  scores: { type: Schema.Types.Mixed, default: undefined },
  note: { type: String, default: '', maxlength: 4000 },
  // Phrases marked on the student's transcript/answer (usually pasted back
  // from an outside AI): type 'error' = wrong grammar/word, 'unnatural' =
  // correct-ish but not how a fluent speaker says it. The student sees them
  // highlighted in place (frontend/js/shared/speech-marks.js).
  highlights: {
    type: [{
      _id: false,
      quote: { type: String, maxlength: 300 },
      type: { type: String, enum: ['error', 'unnatural'], default: 'error' },
      fix: { type: String, default: '', maxlength: 300 },
      note: { type: String, default: '', maxlength: 400 },
    }],
    default: undefined,
  },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewerName: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },
};
