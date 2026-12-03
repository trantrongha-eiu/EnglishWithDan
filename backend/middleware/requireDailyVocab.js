/**
 * backend/middleware/requireDailyVocab.js
 * 📅 Học từ vựng bắt buộc: a student in an active class can't START new
 * Reading / Listening / Writing / Speaking / Mock Test work while today's
 * vocab session is owed (session 1, or session 2 once `minGapHours` have
 * passed since session 1 — services/vocabDailyService.js dailyState).
 * Put it on the routes that open new work only, never on submit/save
 * routes, so nothing already started is lost when the lock comes back.
 * A mock test already under way is never interrupted.
 * Same response shape as requirePremium / requireReviewComplete.
 * Must be used after middleware `auth` (needs req.user).
 * Fails open: a DB hiccup here must not lock every student out.
 */
const vocabDailyService = require('../services/vocabDailyService');
const { isStaff } = require('../utils/roles');

function requireDailyVocab() {
  return async (req, res, next) => {
    if (!req.user || isStaff(req.user) || req.user.role !== 'student') return next();
    try {
      const gate = await vocabDailyService.gateFor(req.user);
      if (!gate.locked) return next(); // incl. a mock test under way (gateFor)
      const second = gate.completed > 0;
      return res.status(403).json({
        success: false,
        code: 'VOCAB_DAILY_REQUIRED',
        message: second
          ? `Đến giờ học phiên từ vựng thứ ${gate.completed + 1} hôm nay — học xong để mở lại các bài khác nhé.`
          : 'Hoàn thành phiên học từ vựng hôm nay để mở Reading, Listening, Writing, Speaking và Mock Test.',
        gate: { completed: gate.completed, need: gate.need, book: gate.key },
      });
    } catch (err) {
      console.error('[requireDailyVocab]', err.message);
      return next();
    }
  };
}

module.exports = requireDailyVocab;
