/**
 * backend/routes/shadowing.js
 * Shadowing / Dictation on YouTube clips (frontend/shadowing.html).
 * Same access posture as Listening dictation (routes/listening.js): the
 * picker list is open to any signed-in student, opening a lesson and
 * saving a session need full access (premium / staff / first-24h trial).
 * No requireReviewComplete — an ungraded drill that never creates a
 * pending review.
 */
const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const requirePremium = require('../middleware/requirePremium');
const dailyVocab = require('../middleware/requireDailyVocab')();
const { userRateLimiter } = require('../middleware/rateLimit');
const shadowingController = require('../controllers/shadowing.controller');

const PREMIUM_MSG = 'Bạn cần nâng cấp lên Premium để luyện tập.';
const contentLimiter = userRateLimiter({
  max: 60,
  message: 'Bạn đang tải nội dung quá nhanh, vui lòng chậm lại và thử lại sau ít phút.',
  name: 'shadowing:content',
});

// 🎙️ Nói theo on devices whose browser speech-to-text can't hear the student
// (iPhone/iPad, in-app browsers, no SpeechRecognition) or heard nothing of a
// voiced take: one sentence's recording → Whisper text, graded on the page.
// Same as Part 2's /speaking-part2/transcribe — the audio is never stored.
const multer = require('multer');
const clipUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });
const withClip = (req, res, next) => clipUpload.single('audio')(req, res, (err) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, message: 'Bản ghi âm quá dài — hãy nói từng câu một.' });
  if (err) return res.status(400).json({ success: false, message: 'Không đọc được bản ghi âm — thử ghi lại nhé.' });
  next();
});
// A long lesson is 100+ sentences with retries — generous, but caps loops.
const transcribeLimiter = userRateLimiter({
  max: 200,
  message: 'Bạn nói theo hơi nhanh quá — nghỉ vài phút rồi thử lại nhé.',
  skipRoles: ['admin'],
  name: 'shadowing:transcribe',
});

router.get('/lessons', auth, contentLimiter, shadowingController.listLessons);
router.get('/history', auth, contentLimiter, shadowingController.history);
router.get('/lessons/:slug', auth, contentLimiter, requirePremium(PREMIUM_MSG), dailyVocab, shadowingController.getLesson);
router.post('/lessons/:slug/attempt', auth, requirePremium(PREMIUM_MSG), shadowingController.saveAttempt);
router.post('/transcribe', auth, requirePremium(PREMIUM_MSG), transcribeLimiter, withClip, require('../controllers/speakingPart2.controller').transcribe);

module.exports = router;
