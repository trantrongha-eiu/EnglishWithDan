const mongoose = require('mongoose');
const { Schema } = mongoose;

// 🎤 A teacher's own copy of a Mindset midterm / final test's Speaking
// questions (admin /admin/mindset-exams → "Speaking"). Without a row the
// test uses its default set in data/mindsetExamSpeaking.js; "Khôi phục mặc
// định" deletes the row. `enabled: false` hides the Speaking part from
// students.
//
// Kept apart from WT1Lesson (like CourseExamAccess): seedCourse.js rewrites
// the lesson from the built JSON, which must not wipe a teacher's edits.
// Config, not history — no TTL. The attempts themselves are ordinary
// SpeakingAttempts tagged `courseExam: <lessonCode>`.
const courseExamSpeakingSchema = new Schema({
  lessonCode: { type: String, required: true, unique: true, trim: true },
  enabled: { type: Boolean, default: true },
  // null = this part keeps the default set's questions
  part1: { type: Schema.Types.Mixed, default: null }, // [{ topic, questions[] }]
  part2: { type: Schema.Types.Mixed, default: null }, // { topic, question, bullets[], explain }
  part3: { type: Schema.Types.Mixed, default: null }, // { topic, questions[] }
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('CourseExamSpeaking', courseExamSpeakingSchema);
