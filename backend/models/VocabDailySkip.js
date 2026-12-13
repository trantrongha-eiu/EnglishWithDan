const mongoose = require('mongoose');

// 📅 Học từ vựng bắt buộc — a student's "Bỏ qua phiên này" (user 2026-12-13):
// once per VN day a locked student may skip the owed session; the skill
// pages then stay open for 3 h (`until`), after which the lock comes back
// if a session is still owed. The session itself is NOT marked done.
// services/vocabDailyService.js skip() / dailyState().
// One per student per VN day (unique index = the "1 lần / ngày" rule, also
// under a double click). Kept 3 months like every practice history.
const VocabDailySkipSchema = new mongoose.Schema({
  userId:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  studyDate:     { type: String, required: true },   // VN day, YYYY-MM-DD
  levelKey:      { type: String, default: null },
  sessionNumber: { type: Number, default: null },    // the session that was owed
  skippedAt:     { type: Date, required: true },
  until:         { type: Date, required: true },
}, { timestamps: false });

VocabDailySkipSchema.index({ userId: 1, studyDate: 1 }, { unique: true });
VocabDailySkipSchema.index({ userId: 1, until: -1 });
VocabDailySkipSchema.index({ skippedAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

module.exports = mongoose.model('VocabDailySkip', VocabDailySkipSchema);
