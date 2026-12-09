const mongoose = require('mongoose');
const { Schema } = mongoose;

// One sitting of a Mindset midterm / final test (a WT1Lesson with `exam`),
// taken on /app/mindset-exam in ONE timed run (courseExamService).
//
// The clock is the server's: endsAt = startedAt + exam.minutes, so a reload
// or a second tab resumes the same sitting with the same time left, and an
// answer saved after the deadline (+ a short grace for a slow network) is
// ignored. `answers` is the autosaved draft ({ [exerciseCode]: answers }),
// `plays` how many times each recording was started (maxPlays).
//
// On submit every exercise is graded and recorded as a normal
// WT1Submission (history, admin "Xem bài", lesson progress, homework) — the
// Writing one held for the teacher like any course writing. `result` is the
// score sheet of this sitting.
//
// History, so the same 3-month TTL as every attempt model (data retention
// rule); the durable record of the test is WT1Progress (exerciseBest) like
// any lesson.
const CourseExamSessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    lessonCode: { type: String, required: true },
    courseCode: { type: String, default: '' },
    attempt: { type: Number, default: 1 },
    status: { type: String, enum: ['active', 'grading', 'submitted'], default: 'active' },
    startedAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    submittedAt: Date,
    autoSubmitted: { type: Boolean, default: false },
    answers: { type: Schema.Types.Mixed, default: {} },
    plays: { type: Schema.Types.Mixed, default: {} },
    result: {
      correct: Number,
      total: Number,
      percent: Number,
      // { listening: { correct, total }, reading: …, language: … }
      parts: { type: Schema.Types.Mixed, default: undefined },
    },
    // The Writing part's WT1Submission(s) — graded later (AI + teacher).
    writing: [{ _id: false, exerciseCode: String, submissionId: Schema.Types.ObjectId, words: Number }],
  },
  { timestamps: true },
);

CourseExamSessionSchema.index({ userId: 1, lessonCode: 1, createdAt: -1 });
// One running sitting per student per test.
CourseExamSessionSchema.index(
  { userId: 1, lessonCode: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } },
);
CourseExamSessionSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('CourseExamSession', CourseExamSessionSchema);
