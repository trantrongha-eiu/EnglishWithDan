const mongoose = require('mongoose');

// 🏫 Đấu lớp — two classes race on the 🔥 their students earn from studying
// over a few VN days (services/classDuelService.js). Score = 🔥 per member
// (VocabActivity.streakBonusEarned, the daily-capped tally), so a big class
// has no edge over a small one. Settled lazily once the last day is over:
// every member of the winning class gets `reward` 🔥 (a tie: half each side).
const SideSchema = new mongoose.Schema({
  classId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
  name:    { type: String, required: true },
  total:   { type: Number, default: 0 },   // filled when settled
  members: { type: Number, default: 0 },
  avg:     { type: Number, default: 0 },
}, { _id: false });

const ClassDuelSchema = new mongoose.Schema({
  a:         { type: SideSchema, required: true },
  b:         { type: SideSchema, required: true },
  startDay:  { type: Date, required: true },   // VN day (UTC midnight), first day counted
  endDay:    { type: Date, required: true },   // VN day, last day counted
  reward:    { type: Number, default: 10, min: 0, max: 500 },
  note:      { type: String, default: '', maxlength: 200 },
  status:    { type: String, enum: ['scheduled', 'settling', 'done', 'cancelled'], default: 'scheduled' },
  winner:    { type: String, enum: ['', 'a', 'b', 'tie'], default: '' },
  settledAt: { type: Date, default: null },
  createdBy: { type: String, default: '' },
}, { timestamps: true });

ClassDuelSchema.index({ status: 1, endDay: 1 });
ClassDuelSchema.index({ 'a.classId': 1, status: 1 });
ClassDuelSchema.index({ 'b.classId': 1, status: 1 });

module.exports = mongoose.model('ClassDuel', ClassDuelSchema);
