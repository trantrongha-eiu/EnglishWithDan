'use strict';

// 🔔 Web Push — the signed-in user's own devices only (services/pushService.js)
const express = require('express');
const router = express.Router();
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const auth = require('../middleware/auth');
const push = require('../services/pushService');

const handle = (fn) => async (req, res) => {
  try {
    res.json({ success: true, ...(await fn(req)) });
  } catch (err) {
    const code = err.statusCode || 500;
    if (code >= 500 && code !== 503) console.error('[Push] error:', err);
    res.status(code).json({ success: false, message: code === 500 ? 'Lỗi server' : err.message });
  }
};

const testLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => req.user?._id?.toString() || ipKeyGenerator(req.ip),
  message: { success: false, message: 'Bạn gửi thử nhiều quá — đợi vài phút nhé.' },
});

// GET /api/push/status — { enabled, publicKey, devices, prefs }
router.get('/status', auth, handle((req) => push.status(req.user)));
// POST /api/push/subscribe { subscription } — this browser's PushSubscription JSON
router.post('/subscribe', auth, handle((req) => push.subscribe(req.user, req.body?.subscription, req.get('user-agent'))));
// POST /api/push/unsubscribe { endpoint }
router.post('/unsubscribe', auth, handle((req) => push.unsubscribe(req.user, req.body?.endpoint)));
// PUT /api/push/prefs { reminders?, messages? }
router.put('/prefs', auth, handle((req) => push.setPrefs(req.user, req.body || {})));
// POST /api/push/test — a notification to my devices now
router.post('/test', auth, testLimiter, handle((req) => push.sendTest(req.user)));

module.exports = router;
