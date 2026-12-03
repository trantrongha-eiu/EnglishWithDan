const router         = require('express').Router();
const rateLimit      = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const multer         = require('multer');
const auth           = require('../middleware/auth');
// 📅 Học từ vựng bắt buộc: lớp học phải xong phiên từ vựng hôm nay mới mở bài mới
const dailyVocab = require('../middleware/requireDailyVocab')();
const requirePremium = require('../middleware/requirePremium');
const speakCtrl      = require('../controllers/speaking.controller');
const logger         = require('../utils/logger');

// /analyze can now carry the student's recording (multipart) so Gemini
// grades Pronunciation from the real audio. Optional — a plain JSON body
// (no recording) still works and grades transcript-only. memoryStorage: the
// buffer goes straight to Gemini as a base64 inlineData part, never to disk.
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 }, // ~12MB — minutes of opus; well clear of a real answer
});
// Wrap so a multer error (file too large, etc.) doesn't 500 — the audio is
// optional, so just drop it and let grading proceed transcript-only.
const optionalAudio = (field) => (req, res, next) => {
  audioUpload.single(field)(req, res, (err) => {
    if (err) {
      logger.ai('speaking/analyze: audio upload rejected, grading transcript-only', { errorMessage: err.message });
      req.file = undefined;
    }
    next();
  });
};

// Chỉ premium / teacher / admin mới được dùng speaking
const premiumOnly = requirePremium('Tính năng Speaking chỉ dành cho thành viên Premium.');

// /analyze calls the Gemini API (real per-call cost) — cap abuse/runaway
// client loops without affecting normal practice usage.
const analyzeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu phân tích, vui lòng thử lại sau 15 phút.' });
  },
  skip: req => req.user?.role === 'admin'
});

// /clip: one upload per question of a multi-question run (a full mock is
// ~15) — generous, it only stores a file (+ Whisper on audio-only devices).
const clipLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều bản ghi âm, vui lòng thử lại sau 15 phút.' });
  },
  skip: req => req.user?.role === 'admin'
});

// /sample-answer also calls Gemini — its own cap, separate from /analyze's
// quota, so generating sample answers doesn't eat into a student's
// analyze budget for the same session.
const sampleAnswerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau 15 phút.' });
  },
  skip: req => req.user?.role === 'admin'
});

// /hints also calls Gemini (only on a cache miss — see getSpeakingHints) —
// own cap, same reasoning as /sample-answer above.
const hintsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau 15 phút.' });
  },
  skip: req => req.user?.role === 'admin'
});

// /improve also calls Gemini — its own cap for the same reason as
// /sample-answer above. It's opt-in (button click), so a lower ceiling than
// /analyze is fine — a student isn't expected to hit "Improve" 20x/15min.
const improveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau 15 phút.' });
  },
  skip: req => req.user?.role === 'admin'
});

router.get('/topics',           auth, premiumOnly, speakCtrl.getTopics);
router.get('/random',           auth, premiumOnly, dailyVocab, speakCtrl.getRandom);
router.get('/questions',        auth, premiumOnly, dailyVocab, speakCtrl.getQuestions);
router.get('/topic-set/:questionId', auth, premiumOnly, dailyVocab, speakCtrl.getTopicSet);
router.post('/analyze',         auth, premiumOnly, analyzeLimiter, optionalAudio('audio'), speakCtrl.analyze);
router.post('/mock-submit',     auth, premiumOnly, analyzeLimiter, optionalAudio('audio'), speakCtrl.mockSubmit);
router.post('/clip',           auth, premiumOnly, clipLimiter, optionalAudio('audio'), speakCtrl.clip);
router.post('/:attemptId/retry', auth, premiumOnly, analyzeLimiter, speakCtrl.retry);
router.post('/sample-answer',   auth, premiumOnly, sampleAnswerLimiter, speakCtrl.sampleAnswer);
router.post('/hints',           auth, premiumOnly, hintsLimiter, speakCtrl.hints);
router.post('/improve',         auth, premiumOnly, improveLimiter, speakCtrl.improveAnswer);
router.get('/history',          auth,              speakCtrl.getHistory);   // free users vẫn xem được lịch sử cũ
router.get('/attempts/:attemptId', auth,            speakCtrl.getAttempt);
router.get('/materials',        auth, premiumOnly, speakCtrl.getMaterials);
router.get('/material-filters', auth, premiumOnly, speakCtrl.getMaterialFilters);

module.exports = router;
