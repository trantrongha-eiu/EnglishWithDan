const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const bookOrderService = require('../services/bookOrderService');
const { isHoneypotTripped } = require('../utils/honeypot');
const logger = require('../utils/logger');

// Public and it sends an email: same protection as routes/contact.js
const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.security('Rate limit exceeded', { path: req.path, ip: req.ip });
    res.status(429).json({ success: false, message: 'Bạn gửi quá nhiều đơn, vui lòng thử lại sau hoặc nhắn Zalo cho thầy.' });
  }
});

// A signed-in student's order is tied to their account. Only a label for the
// admin, so a stale token just means "visitor", never an error.
function buyerId(req) {
  try {
    const decoded = jwt.verify((req.header('Authorization') || '').replace('Bearer ', ''), process.env.JWT_SECRET);
    return !decoded.purpose && /^[a-f0-9]{24}$/i.test(decoded.id) ? decoded.id : null;
  } catch {
    return null;
  }
}

// POST /api/books/orders { name, phone, delivery: 'class' | 'ship', address, note, items: [{ id, qty }], hp_check }
router.post('/orders', orderLimiter, async (req, res) => {
  if (isHoneypotTripped(req, 'book-order')) return res.json({ success: true, code: 'S00000000', total: 0 });
  try {
    const order = await bookOrderService.createOrder(req.body || {}, buyerId(req));
    res.status(201).json({ success: true, code: order.code, total: order.total });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, message: err.message });
    console.error('[BookOrder]', err);
    res.status(500).json({ success: false, message: 'Chưa gửi được đơn, vui lòng thử lại.' });
  }
});

module.exports = router;
