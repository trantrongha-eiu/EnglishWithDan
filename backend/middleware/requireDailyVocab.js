/**
 * backend/middleware/requireDailyVocab.js
 * 📅 Học từ vựng bắt buộc: a student in an active class can't START new
 * Reading / Listening / Writing / Speaking / Mock Test work while today's
 * vocab session is owed (session 1 from 04:00, session 2 from 12:30 VN —
 * settings.sessionTimes, services/vocabDailyService.js dailyState).
 * Put it on the routes that open new work only, never on submit/save
 * routes, so nothing already started is lost when the lock comes back.
 * A mock test already under way is never interrupted, and neither is a
 * student running today's one "Bỏ qua phiên này" (3 h, vocabDailyService.skip).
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
      // "Bỏ qua phiên này" (1 lần / ngày, 3 h) lives on the Học từ vựng page
      const skipHint = gate.canSkip ? ' Đang bận? Bạn có thể bỏ qua 1 lần mỗi ngày (mở các bài trong 3 giờ) ở trang Học từ vựng.' : '';
      return res.status(403).json({
        success: false,
        code: 'VOCAB_DAILY_REQUIRED',
        message: (second
          ? `Đến giờ học phiên từ vựng thứ ${gate.completed + 1} hôm nay — học xong để mở lại các bài khác nhé.`
          : 'Hoàn thành phiên học từ vựng hôm nay để mở Reading, Listening, Writing, Speaking và Mock Test.') + skipHint,
        gate: { completed: gate.completed, need: gate.need, book: gate.key, canSkip: !!gate.canSkip },
      });
    } catch (err) {
      console.error('[requireDailyVocab]', err.message);
      return next();
    }
  };
}

module.exports = requireDailyVocab;
