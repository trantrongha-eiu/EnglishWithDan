'use strict';
// "Nghi chia sẻ tài khoản" — student accounts whose logins look like several
// people (many devices / networks, logins kicking each other out). Data:
// LoginEvent, written at every student login (utils/deviceSession.js).

const express = require('express');
const mongoose = require('mongoose');
const User = require('../../models/User');
const logger = require('../../utils/logger');
const auth = require('../../middleware/auth');
const { teacherOnly } = require('./_shared');
const sharing = require('../../services/accountSharingService');

const router = express.Router();

// GET /api/admin/account-sharing?days=30&level=low|medium|high&search=&page=&limit=
router.get('/account-sharing', auth, teacherOnly, async (req, res) => {
  try {
    const { days, level, search, page, limit } = req.query;
    const data = await sharing.listSuspicious({ days, minLevel: level, search, page, limit });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/account-sharing/:userId?days=30
router.get('/account-sharing/:userId', auth, teacherOnly, async (req, res) => {
  try {
    const data = await sharing.userDetail(req.params.userId, { days: req.query.days });
    if (!data) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/admin/account-sharing/:userId/logout-all — signs the student out
// of every device (same effect as an admin password reset, password kept).
router.post('/account-sharing/:userId/logout-all', auth, teacherOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
    }
    const r = await User.updateOne(
      { _id: req.params.userId, role: 'student' },
      { $set: { tokenValidAfter: new Date() }, $unset: { 'activeSessions.desktop': 1, 'activeSessions.mobile': 1 } }
    );
    if (!r.matchedCount) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
    logger.security('Admin signed a student out of every device', { actorId: String(req.user._id), targetId: req.params.userId });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
