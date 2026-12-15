const mongoose = require('mongoose');

// 🔔 "This reminder already went out" — one row per user + reminder key
// (e.g. vocab:2026-12-15:2, evening:2026-12-15), so the reminder cron can
// run every few minutes and survive restarts without sending twice.
// Kept 3 days: keys carry the date, older ones are never asked about again.
const PushLogSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  key:    { type: String, required: true },
  sent:   { type: Number, default: 0 }, // devices it reached
  at:     { type: Date, default: Date.now },
});

PushLogSchema.index({ userId: 1, key: 1 }, { unique: true });
PushLogSchema.index({ at: 1 }, { expireAfterSeconds: 3 * 24 * 3600 });

module.exports = mongoose.model('PushLog', PushLogSchema);
