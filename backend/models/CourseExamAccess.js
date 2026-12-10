const mongoose = require('mongoose');
const { Schema } = mongoose;

// 🔑 Access code of a Mindset midterm / final test (courseExamService).
//
// A test is LOCKED until a teacher / admin sets a code on /admin/mindset-exams
// ("Mã vào thi"); students then need that code to START a sitting (resuming
// the sitting they already have running never asks for it). Clearing the
// code locks the test again — e.g. right after a class has finished, so
// the next class can't see it early.
//
// Kept apart from WT1Lesson on purpose: seedCourse.js rewrites the lesson
// (and its `exam` block) from the built JSON, which must not wipe the code.
// Config, not history — no TTL.
const courseExamAccessSchema = new Schema({
  lessonCode: { type: String, required: true, unique: true, trim: true },
  code: { type: String, default: '', trim: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

module.exports = mongoose.model('CourseExamAccess', courseExamAccessSchema);
