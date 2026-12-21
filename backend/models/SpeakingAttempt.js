const mongoose = require('mongoose');

const SpeakingAttemptSchema = new mongoose.Schema({
  userId:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  questionId:   { type: mongoose.Schema.Types.ObjectId, ref: 'SpeakingQuestion' },
  // Whole-topic runs (several questions in one go, graded as ONE attempt):
  // every question the run asked, and the ones the student really answered.
  // Homework "Speaking (Theo topic)" ticks off these — see
  // resourceCompletionService.checkSpeakingTopicSets. Empty on single-question attempts.
  sessionQuestionIds:  { type: [mongoose.Schema.Types.ObjectId], default: undefined },
  answeredQuestionIds: { type: [mongoose.Schema.Types.ObjectId], default: undefined },
  topic:        { type: String, default: '' },
  part:         { type: Number, enum: [1, 2, 3], default: 1 },
  question:     { type: String, default: '' },
  transcript:   { type: String, default: '' },
  aiFeedback: {
    overallBand:      { type: Number, default: 0 },
    fluency:          { type: Number, default: 0 },
    vocabulary:       { type: Number, default: 0 },
    grammar:          { type: Number, default: 0 },
    // null when Pronunciation was not assessable (speaking-v2 grades it
    // only from a heard recording — never guessed from a transcript).
    pronunciation:    { type: Number, default: 0 },
    // true when Pronunciation was graded from the student's real audio
    // recording (multimodal). false = not heard (speaking-v2: not assessed;
    // older speaking-v1 rows: a transcript-only estimate).
    pronunciationFromAudio: { type: Boolean, default: false },
    // true when the AI judged there was no real answer to assess (silent
    // recording, mic issue, nothing actually said) — the 4 scores above are
    // all 0 in this case too, but that's NOT a genuine Band 0 assessment;
    // history/admin views should show "Không phát hiện nội dung" instead of
    // a bare 0.0. See speakingService.hasRealContent.
    noGenuineAnswer: { type: Boolean, default: false },
    overallFeedback:  { type: String, default: '' },
    correctedVersion: { type: String, default: '' }, // Stage 1 (analyze) no longer populates this — kept for old attempts + optional future use
    todaysFocus:      { type: String, default: '' },
    strengths:        [String],
    corrections:      [{ original: String, corrected: String, explanation: String }],
    vocabUpgrades:    [{ original: String, upgrade: String, reason: String }],
    suggestions:      [String],
    feedback:         { type: String, default: '' },  // legacy field

    // ── speaking-v2 (see services/speakingScoringV2.js) ──
    // The flat bands above stay the source for stats/history/other skills;
    // these hold the detailed, evidence-backed analysis behind them.
    // 'speaking-v1' = the older flat-only grade (criteria null).
    scoringVersion:   { type: String, default: '' },
    // { fluencyCoherence, lexicalResource, grammaticalRangeAccuracy,
    //   pronunciation } — each { band, descriptorMatch, strengths,
    //   weaknesses, evidence[], limitations[], range/accuracy/flexibility/
    //   appropriacyLevel, feedback, nextStep } (+ lexical features, grammar
    //   structures / errorDensity, pronunciation assessable/reason).
    criteria:         { type: mongoose.Schema.Types.Mixed, default: null },
    priorityImprovements: { type: [String], default: [] },
    memorisedLanguage:    { type: mongoose.Schema.Types.Mixed, default: [] },
    partAnalysis:         { type: mongoose.Schema.Types.Mixed, default: [] },
    // true = Pronunciation could not be assessed (no recording heard), so
    // overallBand is the mean of the other three criteria only.
    provisional:      { type: Boolean, default: false },
    pronunciationAssessable: { type: Boolean, default: null },
    qualityCheck:     { type: mongoose.Schema.Types.Mixed, default: null }, // { verifiedQuotes, droppedQuotes }
    // Multi-question session review (services/speakingSessionReview.js):
    // [{ index, n, bands{fluency,vocabulary,grammar,pronunciation}, overall, comment, edits[{quote,fix,type,note}] }]
    answerReviews:    { type: mongoose.Schema.Types.Mixed, default: [] },
    // { fluencyCoherence|lexicalResource|grammaticalRangeAccuracy|pronunciation: { comment, sub{…bands} } }
    criteriaSummary:  { type: mongoose.Schema.Types.Mixed, default: null },
    // Session totals measured from Whisper word timings (services/speechWordTiming.js).
    fluencyMetrics:   { type: mongoose.Schema.Types.Mixed, default: null },
    analyzedAt:       { type: Date },
  },
  duration:     { type: Number, default: 0 }, // seconds
  // The student's recording on R2 (speaking-recordings/), replayable from
  // History on any device. '' = no recording saved. Deleted after 3 months
  // with the attempt — see services/speakingRecordingService.js.
  audioUrl:     { type: String, default: '' },
  // Multi-question runs (a Part 1 topic, Part 2 + 3, the full mock, a course
  // exercise with several questions): one recording per question, same R2
  // folder + same 3-month purge. audioUrl stays '' on those.
  audioClips:   {
    type: [new mongoose.Schema({
      index:      { type: Number, default: 0 },
      questionId: { type: String, default: '' },
      question:   { type: String, default: '' },
      url:        { type: String, required: true },
    }, { _id: false })],
    default: [],
  },
  // Multi-question run, one entry per question asked (answered or not):
  // { index, part, questionId, question, transcript (verbatim Whisper text
  // when available — what was graded), words [{w,s,e}] (karaoke timings),
  // metrics (pause/filler counts), audioUrl }. Built by
  // speakingService.buildSessionAnswers; the review screen reads it.
  sessionAnswers: { type: mongoose.Schema.Types.Mixed, default: undefined },
  // 'course' = mirrored from a course speaking_response (wt1.controller
  // submitSpeaking) — the WT1Submission is the copy the teacher reviews, so
  // the admin review queue skips these. '' = standalone Speaking practice.
  source:       { type: String, default: '' },
  // 🎤 Speaking part of a Mindset midterm / final test: that test's lesson
  // code (M0-MID-L1 …) — admin /admin/mindset-exams lists these
  // (services/courseExamSpeakingService.js). Unset on ordinary practice.
  courseExam:   { type: String, default: undefined },
  // true = the AI grade is HELD for the teacher (Mindset exam Speaking,
  // 2026-12-21): the student sees "chờ giáo viên duyệt" — no band, no AI
  // feedback — until teacherReview.reviewedAt is set (admin "Duyệt").
  // utils/speakingHeld.js; unset everywhere else.
  awaitingTeacher: { type: Boolean, default: undefined },
  // Teacher's own grade + comment from the admin review queue — see
  // models/shared/teacherReviewSchema.js + services/teacherReviewService.js.
  teacherReview: require('./shared/teacherReviewSchema'),
  status:       { type: String, enum: ['pending', 'analyzed', 'error'], default: 'pending' },
  // true while a 'pending' attempt waits in the AI re-grade queue
  // (SpeakingGradeJob — AI was overloaded at submit time). Keeps
  // attemptTimeoutSweep from flipping it to 'error' in the meantime.
  gradingQueued: { type: Boolean, default: false }
}, { timestamps: true });

// getHistory()/admin history both filter by userId sorted by recency —
// previously unindexed.
SpeakingAttemptSchema.index({ userId: 1, createdAt: -1 });
SpeakingAttemptSchema.index({ courseExam: 1, createdAt: -1 }, { partialFilterExpression: { courseExam: { $type: 'string' } } });
// Retention: auto-delete 3 months after the attempt was created — student
// practice history isn't kept indefinitely (unlike VocabBook, the personal
// saved-word notebooks, which have no expiry).
SpeakingAttemptSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('SpeakingAttempt', SpeakingAttemptSchema);
