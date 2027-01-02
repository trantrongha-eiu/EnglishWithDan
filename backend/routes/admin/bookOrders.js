'use strict';
// Admin → Tài chính → Đơn đặt sách (services/bookOrderService.js)

const express = require('express');
const auth = require('../../middleware/auth');
const { adminOnly } = require('./_shared');
const bookOrderService = require('../../services/bookOrderService');

const router = express.Router();
const guard = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

// GET /api/admin/book-orders?status=new&page=1
router.get('/book-orders', auth, adminOnly, guard(async (req, res) => {
  res.json({ success: true, ...(await bookOrderService.listOrders(req.query)) });
}));

// PUT /api/admin/book-orders/:id { status }
router.put('/book-orders/:id', auth, adminOnly, guard(async (req, res) => {
  res.json({ success: true, order: await bookOrderService.setStatus(req.params.id, req.body?.status, req.user) });
}));

module.exports = router;
