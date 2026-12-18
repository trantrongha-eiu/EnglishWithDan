const router         = require('express').Router();
const rateLimit      = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const auth           = require('../middleware/auth');
const logger         = require('../utils/logger');
const ctrl           = require('../controllers/dictionary.controller');


// Rate-limited like every other Gemini-backed route (speaking.js's
// analyzeLimiter/sampleAnswerLimiter) — most requests are cache hits (a
// plain DB read, effectively free), but the limiter guards the cache-MISS
// path, which is a real per-call Gemini cost.
const collocationsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút.' });
  },
  skip: req => req.user?.role === 'admin',
});

// The single-word example fires while the student types in the add-word
// modal, so it needs more headroom than collocations; the bulk endpoint
// does up to 40 AI calls per request internally, so it gets less.
const exampleLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 80,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút.' });
  },
  skip: req => req.user?.role === 'admin',
});

const exampleBulkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút.' });
  },
  skip: req => req.user?.role === 'admin',
});

// "Tra từ vựng" panel (Writing practice screens) — typed lookups, so more
// headroom than collocations; cache hits are a plain DB read.
const phraseLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Bạn tra hơi nhiều, vui lòng thử lại sau ít phút.' });
  },
  skip: req => req.user?.role === 'admin',
});

// "Nghĩa của bạn" sync — plain DB reads/writes, no AI. Every edit in the
// popup is one small POST, so the limit only stops runaway clients.
const myMeaningsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  keyGenerator: req => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, userId: req.user?._id?.toString(), ip: req.ip });
    res.status(429).json({ success: false, message: 'Quá nhiều yêu cầu, vui lòng thử lại sau ít phút.' });
  },
});

router.get('/my-meanings',        auth, myMeaningsLimiter,  ctrl.listMyMeanings);
router.post('/my-meanings',       auth, myMeaningsLimiter,  ctrl.saveMyMeanings);
router.post('/phrase-lookup',     auth, phraseLimiter,      ctrl.lookupPhrase);
router.get('/:word/collocations', auth, collocationsLimiter, ctrl.getCollocations);
router.post('/examples',          auth, exampleBulkLimiter, ctrl.getExamples);
router.get('/:word/example',      auth, exampleLimiter,     ctrl.getExample);

module.exports = router;
