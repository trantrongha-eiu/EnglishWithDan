const mongoose = require('mongoose');

// "📅 Học từ vựng bắt buộc" (services/vocabDailyService.js) — singleton,
// edited on admin /vocab-daily → "Cài đặt".
//   gateEnabled      lock Reading/Listening/Writing/Speaking/Mock Test for
//                    class students until today's vocab session is done
//   newPerSession    new words per session (30–50)
//   sessionTimes     fixed opening time (VN, "HH:MM") of each session of the
//                    day — one entry per session, 1–3 (default 04:00 + 12:30;
//                    user 2026-12-11). Session N is due from its time on; the
//                    lock comes back then until it is done.
//   sessionsPerDay   kept = sessionTimes.length (older readers)
//   maxReviewPerSession  cap on golden-time reviews (due words) per session,
//                    on top of last session's mistakes
const VocabDailySettingsSchema = new mongoose.Schema({
  _singleton:     { type: String, default: 'main', unique: true },
  gateEnabled:    { type: Boolean, default: true },
  newPerSession:  { type: Number, default: 30, min: 5, max: 50 },
  sessionsPerDay: { type: Number, default: 2, min: 1, max: 3 },
  sessionTimes:   { type: [String], default: () => ['04:00', '12:30'] },
  maxReviewPerSession: { type: Number, default: 40, min: 0, max: 100 },
}, { timestamps: true });

let cached = null;
let cachedAt = 0;

VocabDailySettingsSchema.statics.getSingleton = async function () {
  let doc = await this.findOne({ _singleton: 'main' });
  if (!doc) {
    try { doc = await this.create({ _singleton: 'main' }); }
    catch (err) {
      if (err && err.code === 11000) doc = await this.findOne({ _singleton: 'main' }); // lost a create race
      else throw err;
    }
  }
  return doc;
};

// Read on every gated request — cached 30 s (the admin save clears it).
VocabDailySettingsSchema.statics.getCached = async function () {
  if (cached && Date.now() - cachedAt < 30000) return cached;
  cached = (await this.getSingleton()).toObject();
  cachedAt = Date.now();
  return cached;
};
VocabDailySettingsSchema.statics.clearCache = function () { cached = null; };

module.exports = mongoose.model('VocabDailySettings', VocabDailySettingsSchema);
