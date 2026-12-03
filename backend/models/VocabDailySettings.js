const mongoose = require('mongoose');

// "📅 Học từ vựng bắt buộc" (services/vocabDailyService.js) — singleton,
// edited on admin /vocab-daily → "Cài đặt".
//   gateEnabled      lock Reading/Listening/Writing/Speaking/Mock Test for
//                    class students until today's vocab session is done
//   newPerSession    new words per session (30–50)
//   sessionsPerDay   sessions a day needs (2)
//   minGapHours      wait after session 1 before session 2 is due; the lock
//                    comes back then until session 2 is done
//   maxReviewPerSession  cap on golden-time reviews (due words) per session,
//                    on top of last session's mistakes
const VocabDailySettingsSchema = new mongoose.Schema({
  _singleton:     { type: String, default: 'main', unique: true },
  gateEnabled:    { type: Boolean, default: true },
  newPerSession:  { type: Number, default: 30, min: 5, max: 50 },
  sessionsPerDay: { type: Number, default: 2, min: 1, max: 3 },
  minGapHours:    { type: Number, default: 4, min: 0, max: 12 },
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
