const express = require('express');
const router  = express.Router();
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const multer  = require('multer');
const auth    = require('../middleware/auth');
const requirePremium = require('../middleware/requirePremium');
const dailyVocab = require('../middleware/requireDailyVocab')();
const ctrl    = require('../controllers/wt1.controller');
const logger  = require('../utils/logger');

// speaking_response can carry the student's recording (multipart 'audio')
// so Gemini grades Pronunciation from real audio. Optional — plain JSON
// still works (transcript-only). Same shape as routes/speaking.js.
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
const optionalAudio = (field) => (req, res, next) => {
  audioUpload.single(field)(req, res, (err) => {
    if (err) { logger.ai('wt1/submit-speaking: audio upload rejected, grading transcript-only', { errorMessage: err.message }); req.file = undefined; }
    next();
  });
};

const premiumOnly = requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.');

// /submit-writing calls Gemini (real per-call cost) for paragraph_writing /
// full_task1 — cap runaway loops. Keyed by user id, IPv6-normalised fallback.
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu chấm bài, vui lòng thử lại sau 15 phút.' });
  },
  skip: req => req.user?.role === 'admin',
});

// /check calls Gemini too now, but only for sentence_transform exercises
// authored autoGrade:false (see wt1GradingService.needsAiGrading) — most
// /check calls (mcq/gap_fill/matching/...) are still free, instant local
// grading, so this must NOT hard-block like writeLimiter does. Same
// graceful-degrade pattern as task2Practice.js's checkLimiter: past the
// cap, skip Gemini and fall back to local grading instead of a 429 —
// worse grading for the rare AI-graded item, never a blocked student.
const checkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res, next) => {
    logger.security('WT1 AI check rate limit hit — falling back to local grading', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    req.skipAIGrading = true;
    next();
  },
  skip: req => req.user?.role === 'admin',
});

// ── course content + practice (auth + premium) ──────────────────────
router.get('/overview',        auth, premiumOnly, ctrl.getOverview);
router.get('/lesson/:code',    auth, premiumOnly, dailyVocab, ctrl.getLesson);
router.post('/check',          auth, premiumOnly, checkLimiter, ctrl.check);
router.post('/submit-writing', auth, premiumOnly, writeLimiter, ctrl.submitWriting);
// ✍️ Rewrite of a graded full essay (full_task1) — gate check + hand-in;
// the hand-in is AI-graded, so it shares the writing rate limit.
router.get('/rewrite-gate', auth, ctrl.getRewriteGate);
router.post('/attempt/:attemptId/rewrite', auth, premiumOnly, writeLimiter, ctrl.submitRewrite);
// speaking_response exercises (Speaking course) — also a real per-call
// Gemini cost, so it shares /submit-writing's hard rate limit.
router.post('/submit-speaking', auth, premiumOnly, writeLimiter, optionalAudio('audio'), ctrl.submitSpeaking);

// ── Mindset midterm / final tests (one timed sitting, courseExamService) ──
// Starting a NEW sitting is "new work" (daily vocab lock); resuming the one
// already running never is — a lock arriving mid-test must not stop it.
const examCtrl = require('../controllers/courseExam.controller');
const examDailyVocab = async (req, res, next) => {
  try {
    const CourseExamSession = require('../models/CourseExamSession');
    const running = await CourseExamSession.exists({ userId: req.user._id, lessonCode: String(req.params.code || ''), status: 'active' });
    if (running) return next();
  } catch { /* fall through to the normal gate */ }
  return dailyVocab(req, res, next);
};
router.get('/exam/:code',                    auth, premiumOnly, examCtrl.info);
// Wrong access codes count against a small budget (guessing); a start that
// works doesn't.
const examStartLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  message: { success: false, message: 'Nhập sai mã quá nhiều lần. Thử lại sau 15 phút.' },
});
router.post('/exam/:code/start',             auth, premiumOnly, examStartLimiter, examDailyVocab, examCtrl.start);
router.put('/exam/:code/answers',            auth, premiumOnly, examCtrl.save);
// The Writing part is AI-graded in the background — same hard cap as /submit-writing.
router.post('/exam/:code/submit',            auth, premiumOnly, writeLimiter, examCtrl.submit);
router.get('/exam/:code/result/:sessionId',  auth, examCtrl.result);
// 🎤 The test's separate Speaking part (no access code): its questions for the
// Speaking page's run (/app/speaking?mindsetExam=<code>) — courseExamSpeakingService.
router.get('/exam-speaking/history',       auth, examCtrl.speakingHistory);
router.get('/exam/:code/speaking',           auth, premiumOnly, dailyVocab, examCtrl.speaking);

// ── progress / review (auth only) ──────────────────────────────────
router.get('/progress',            auth, ctrl.getProgress);
router.get('/attempt/:attemptId',  auth, ctrl.getAttempt);
router.get('/exercise/:code/history', auth, ctrl.getExerciseHistory);
router.get('/history',             auth, ctrl.getCourseHistory);

module.exports = router;
