'use strict';
// Extracted from backend/routes/admin.js — Plan Management and Upgrade Requests sections.
// Named billing.js until 2026-07-25 (admin panel audit finding #8) — renamed
// because it handles zero actual payment/invoice records despite the name;
// this file only ever mutates User.plan/planExpiresAt (premium subscription
// status) and the UpgradeRequest queue. Real tuition/fee billing is a
// completely separate, unrelated system: TuitionFee/TuitionSettings models,
// backend/routes/tuition.js, backend/services/tuitionService.js.

const express = require('express');
const mongoose = require('mongoose');
const auth    = require('../../middleware/auth');
const { adminOnly } = require('./_shared');
const { computePlanExpiry } = require('../../utils/plan');

const User           = require('../../models/User');
const UpgradeRequest = require('../../models/UpgradeRequest');
const Message        = require('../../models/Message');
const affiliateService = require('../../services/affiliateService');

const router = express.Router();

const validId = (id) => mongoose.Types.ObjectId.isValid(String(id || ''));
const STATUSES = ['pending', 'approved', 'rejected'];
const monthLabel = (m) => (m === 12 ? '1 năm' : m === 36 ? '3 năm' : `${m} tháng`);
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// The student hears back in Hộp thư — before 2026-12-06 nothing told them
// the request was approved or rejected, and the admin's "lý do từ chối"
// (labelled "hiện cho học viên") was shown nowhere. Never fails the action.
async function notifyStudent(toId, actor, subject, body) {
  try {
    await Message.create({ fromId: actor._id, fromName: actor.username || 'Admin', toId, subject, body, type: 'personal' });
  } catch (err) {
    console.error('[Premium] notify failed:', err.message);
  }
}

// Applies `months` of premium to a user, stacking on remaining time if their
// plan hasn't expired yet (via computePlanExpiry). Shared by the direct
// admin-grant route below and the upgrade-request approval route further
// down — previously each hand-rolled its own findByIdAndUpdate with the
// same {plan, planExpiresAt, planStartedAt} shape, which could drift.
async function grantPremium(userId, months) {
  const existing = await User.findById(userId).select('planExpiresAt');
  if (!existing) return null;
  const planExpiresAt = computePlanExpiry(existing.planExpiresAt, months);
  return User.findByIdAndUpdate(
    userId,
    { plan: 'premium', planExpiresAt, planStartedAt: new Date() },
    { returnDocument: 'after' }
  ).select('username email plan planExpiresAt role');
}

// ══════════════════════════════════════════════════════════════════════════════
// PLAN MANAGEMENT (admin only)
// ══════════════════════════════════════════════════════════════════════════════

// PUT /api/admin/users/:id/plan — nâng/hạ plan của user
router.put('/users/:id/plan', auth, adminOnly, async (req, res) => {
  try {
    const { plan, months } = req.body;
    if (!['free', 'premium'].includes(plan)) {
      return res.status(400).json({ success: false, message: 'Plan không hợp lệ' });
    }
    if (!validId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy user' });
    // "abc" / -3 / 2.5 months used to reach computePlanExpiry → Invalid Date
    // (500) or an expiry already in the past
    const hasMonths = !!months; // as before: no/0 months = plan flag only
    if (plan === 'premium' && hasMonths && !(Number.isInteger(Number(months)) && Number(months) >= 1 && Number(months) <= 120)) {
      return res.status(400).json({ success: false, message: 'Số tháng phải là số nguyên từ 1 đến 120' });
    }

    let user;
    if (plan === 'premium' && hasMonths) {
      user = await grantPremium(req.params.id, Number(months));
    } else {
      const update = plan === 'free' ? { plan, planExpiresAt: null, planStartedAt: null } : { plan };
      user = await User.findByIdAndUpdate(req.params.id, update, { returnDocument: 'after' })
        .select('username email plan planExpiresAt role');
    }
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy user' });
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// UPGRADE REQUESTS (admin only)
// ══════════════════════════════════════════════════════════════════════════════

// GET /api/admin/upgrade-requests
router.get('/upgrade-requests', auth, adminOnly, async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    if (STATUSES.includes(status)) filter.status = status;
    // page=0 / limit=-5 used to 500 (negative skip); limit=0 returned every row
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const [requests, total] = await Promise.all([
      UpgradeRequest.find(filter)
        .populate('userId', 'username email firstName lastName plan planExpiresAt')
        .populate('reviewedBy', 'username')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      UpgradeRequest.countDocuments(filter)
    ]);
    res.json({ success: true, requests, total });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/admin/upgrade-requests/:id/approve
router.put('/upgrade-requests/:id/approve', auth, adminOnly, async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu' });
    const adminNote = clean(req.body?.adminNote, 500);
    // Atomically claim the request — status:'pending' in the FILTER means
    // only the first of two concurrent approve calls (a double-click, or
    // two admin sessions racing) actually flips it to 'approved' here; the
    // loser gets null back and never reaches grantPremium() below, closing
    // a race that could otherwise grant `months` of premium twice for one
    // paid request (the old findById-then-save-later shape had no such
    // guard). Only username is used below — field-limit the populate so it
    // doesn't pull the full User document (password hash, resetOTP, etc.)
    const request = await UpgradeRequest.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { status: 'approved', adminNote, reviewedBy: req.user._id, reviewedAt: new Date() },
      { returnDocument: 'after' }
    ).populate('userId', 'username');
    if (!request) {
      const exists = await UpgradeRequest.exists({ _id: req.params.id });
      return res.status(exists ? 400 : 404).json({
        success: false,
        message: exists ? 'Yêu cầu đã được xử lý' : 'Không tìm thấy yêu cầu'
      });
    }

    let updatedUser;
    try {
      updatedUser = await grantPremium(request.userId._id, request.months);
      if (!updatedUser) throw new Error('Không tìm thấy tài khoản học sinh');
    } catch (grantErr) {
      // Grant failed after the request was already claimed as 'approved' —
      // roll it back to 'pending' so it isn't stuck approved with no
      // premium actually applied, and the admin can just retry.
      await UpgradeRequest.findByIdAndUpdate(request._id, { status: 'pending', reviewedBy: null, reviewedAt: null });
      throw grantErr;
    }

    // Referred buyer → the referrer earns a commission (never fails the approval)
    await affiliateService.onPremiumApproved(request, req.user);

    const until = updatedUser.planExpiresAt.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    await notifyStudent(request.userId._id, req.user, '⭐ Tài khoản đã được nâng cấp Premium',
      `Yêu cầu nâng cấp gói Premium ${monthLabel(request.months)} của bạn đã được duyệt.\n\nPremium có hiệu lực đến hết ngày ${until}. Chúc bạn học tốt! 🎉${adminNote ? `\n\nGhi chú: ${adminNote}` : ''}`);

    res.json({ success: true, message: `Đã nâng cấp Premium cho ${updatedUser.username} đến ${updatedUser.planExpiresAt.toLocaleDateString('vi-VN')}` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/admin/upgrade-requests/:id/reject
router.put('/upgrade-requests/:id/reject', auth, adminOnly, async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu' });
    const adminNote = clean(req.body?.adminNote, 500);
    // Atomic like approve: the old findById → check → save let a reject that
    // had read 'pending' overwrite an approve landing in between — the
    // request then said "Từ chối" while Premium (and the affiliate
    // commission) had already been granted.
    const request = await UpgradeRequest.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { status: 'rejected', adminNote, reviewedBy: req.user._id, reviewedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!request) {
      const exists = await UpgradeRequest.exists({ _id: req.params.id });
      return res.status(exists ? 400 : 404).json({
        success: false,
        message: exists ? 'Yêu cầu đã được xử lý' : 'Không tìm thấy yêu cầu'
      });
    }
    await notifyStudent(request.userId, req.user, 'Yêu cầu nâng cấp Premium chưa được duyệt',
      `Yêu cầu nâng cấp gói Premium ${monthLabel(request.months)} (${Number(request.amount || 0).toLocaleString('vi-VN')}đ) của bạn chưa được duyệt.${adminNote ? `\nLý do: ${adminNote}` : ''}\n\nNếu bạn đã chuyển khoản, hãy nhắn thầy/cô kèm ảnh chụp giao dịch, hoặc gửi lại yêu cầu ở mục Nâng cấp Premium.`);
    res.json({ success: true, message: 'Đã từ chối yêu cầu' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
