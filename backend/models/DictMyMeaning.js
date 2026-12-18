const mongoose = require('mongoose');
const guardAgainstMassDelete = require('../utils/guardAgainstMassDelete');

// "Nghĩa của bạn" — a student's own meaning for a word, typed in the
// double-click dictionary popup (frontend/js/shared/dictionary-lookup.js).
// One row per (student, word). The student's own content, so no TTL, unlike
// practice history.
const DictMyMeaningSchema = new mongoose.Schema({
  userId:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  word:    { type: String, required: true },   // lower-cased, trimmed
  meaning: { type: String, required: true },
}, { timestamps: true });

DictMyMeaningSchema.index({ userId: 1, word: 1 }, { unique: true });

DictMyMeaningSchema.plugin(guardAgainstMassDelete);

module.exports = mongoose.model('DictMyMeaning', DictMyMeaningSchema);
