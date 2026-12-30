'use strict';
// Extracted from backend/routes/admin.js — User Management and Online Users sections.

const express = require('express');
const mongoose = require('mongoose');
const bcrypt  = require('bcryptjs');
const auth    = require('../../middleware/auth');
const { teacherOnly, adminOnly } = require('./_shared');
const { userSearchFilter } = require('../../utils/userSearch');
const logger  = require('../../utils/logger');
// namespace import (not destructured) so tests can spy on the size check
const validation = require('../../utils/validation');
// BUG-025: same cap and reasoning as the student-facing upload — see
// controllers/user.controller.js's comment (5MB decoded stays safely
// under app.js's global 20mb JSON body limit, which is measured on the
// larger base64-encoded string, not decoded bytes).
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const mediaStore = require('../../services/mediaStore');
const badgeService = require('../../services/badgeService');

const User = require('../../models/User');
const Message = require('../../models/Message');

const router = express.Router();

// A malformed :id threw a CastError → 500 "Cast to ObjectId failed…" on
// every /users/:id route (Chi tiết học sinh showed "Lỗi server" instead of
// "Không tìm thấy học sinh").
router.param('id', (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
  next();
});

// Roles an admin can create/assign here. 'parent' accounts are made from
// Chi tiết học sinh (routes/admin/parents.js: phone login + link), 'guest'
// only by the Entrance Test.
const ASSIGNABLE_ROLES = ['student', 'teacher', 'admin'];

// Same minimum the student's own change-password enforces
// (controllers/user.controller.js) — the admin forms used to accept anything.
const MIN_PASSWORD = 8;
function passwordError(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `Mật khẩu phải có ít nhất ${MIN_PASSWORD} ký tự`;
  return null;
}
// A lost race / edited-into-collision username or email surfaced as the raw
// "E11000 duplicate key error collection: ..." text in the admin toast.
function duplicateMessage(err) {
  if (!err || err.code !== 11000) return null;
  const field = Object.keys(err.keyPattern || err.keyValue || {})[0];
  return field === 'email' ? 'Email này đã được dùng cho tài khoản khác.'
    : field === 'username' ? 'Username này đã được dùng cho tài khoản khác.'
    : 'Username hoặc email đã tồn tại.';
}

// ══════════════════════════════════════════════════
// USER MANAGEMENT
// ══════════════════════════════════════════════════

// Server-side sort keys for the admin user table (whitelisted — never pass
// a client string straight into .sort()).
const USER_SORTS = {
  newest:   { createdAt: -1 },
  oldest:   { createdAt: 1 },
  lastSeen: { lastSeen: -1, createdAt: -1 },
  name:     { username: 1 },
};

// GET /api/admin/users – danh sách user (search, lọc, sort, phân trang)
router.get('/users', auth, teacherOnly, async (req, res) => {
  try {
    const { search, role, isBanned, plan, sort } = req.query;
    // Clamp paging: `limit` used to be unbounded (?limit=100000 returned the
    // whole user collection in one response).
    const page  = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
    const filter = {};
    // Every word must hit username/email/first/last name, accents optional:
    // "nguyen van an" finds firstName "Nguyễn Văn" + lastName "An".
    if (search) Object.assign(filter, userSearchFilter(search) || {});
    // Guests (no-login Entrance Test takers) only show when asked for —
    // they're not site accounts; the Entrance Test page lists them.
    filter.role = role || { $ne: 'guest' };
    if (isBanned !== undefined) filter.isBanned = isBanned === 'true';
    if (plan === 'premium') filter.plan = 'premium';
    if (plan === 'free')    filter.plan = { $ne: 'premium' };

    const [users, total] = await Promise.all([
      User.find(filter)
        .select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts -hammerAwardedUnits -earnedBadgeIds -badgeTally')
        .sort(USER_SORTS[sort] || USER_SORTS.newest)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter)
    ]);
    res.json({ success: true, users, total, page, limit });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/users/:id – lấy thông tin chi tiết 1 user
router.get('/users/:id', auth, teacherOnly, async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/users/:id/badges – huy hiệu thành tích của 1 học sinh, cho
// StudentDetail.jsx (PLATFORM_AUDIT_2026-08-22 "làm ngay" #4). Trước đây
// GET /api/badges chỉ đọc req.user._id (chỉ học sinh tự xem được huy hiệu
// của chính mình) — badgeService.getBadges() đã nhận userId bất kỳ sẵn, chỉ
// thiếu 1 route admin gọi tới nó với req.params.id.
router.get('/users/:id/badges', auth, teacherOnly, async (req, res) => {
  try {
    const result = await badgeService.getBadges(req.params.id);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/admin/users – tạo tài khoản mới (chỉ admin)
router.post('/users', auth, adminOnly, async (req, res) => {
  try {
    const b = req.body || {};
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    const username = str(b.username);
    const email = str(b.email).toLowerCase();
    const { password } = b;
    const role = b.role === undefined ? 'student' : b.role;
    const firstName = str(b.firstName), lastName = str(b.lastName), className = str(b.className);
    if (!username || !email || !password)
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ username, email và mật khẩu.' });
    if (!ASSIGNABLE_ROLES.includes(role)) return res.status(400).json({ success: false, message: 'Vai trò không hợp lệ' });
    const pwErr = passwordError(password);
    if (pwErr) return res.status(400).json({ success: false, message: pwErr });
    const existing = await User.findOne({ $or: [{ email }, { username }] });
    if (existing)
      return res.status(400).json({ success: false, message: 'Username hoặc email đã tồn tại.' });
    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({ username, email, password: hashed, role, firstName, lastName, className });
    logger.security('Admin created a user account', { actorId: String(req.user._id), targetId: String(user._id), role });
    const safe = user.toObject();
    delete safe.password;
    res.json({ success: true, user: safe, message: 'Đã tạo tài khoản thành công.' });
  } catch (err) {
    const dup = duplicateMessage(err);
    if (dup) return res.status(400).json({ success: false, message: dup });
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/admin/users/:id – sửa thông tin user (chỉ admin)
router.put('/users/:id', auth, adminOnly, async (req, res) => {
  try {
    const { username, email, firstName, lastName, role, isBanned, newPassword, className } = req.body || {};
    // Changing someone INTO a parent/guest here makes a broken account (no
    // ParentLink / no entrance run); keeping their current one is fine.
    if (role !== undefined && !ASSIGNABLE_ROLES.includes(role)) {
      const current = await User.findById(req.params.id).select('role').lean();
      if (!current || current.role !== role) return res.status(400).json({ success: false, message: 'Vai trò không hợp lệ' });
    }
    // An admin demoting or banning their OWN account locks them out of the
    // panel with no way back (only DELETE had a self-guard before).
    if (req.params.id === String(req.user._id) && ((role !== undefined && role !== 'admin') || isBanned === true)) {
      return res.status(400).json({ success: false, message: 'Không thể tự hạ quyền hoặc tự cấm tài khoản của chính mình' });
    }
    const update = { username, email, firstName, lastName, role };
    if (className !== undefined) update.className = className;
    if (isBanned !== undefined) update.isBanned = isBanned;
    if (newPassword) {
      const pwErr = passwordError(newPassword);
      if (pwErr) return res.status(400).json({ success: false, message: pwErr });
      update.password = await bcrypt.hash(newPassword, 10);
      update.mustChangePassword = false;
      // Resetting someone else's password must also sign out every device
      // still holding a token from before (same rule as the student's own
      // change-password) — otherwise a reset meant to lock out whoever got
      // into the account changes nothing for them. Not for the admin's own
      // account: that would log out the very session making the change.
      if (req.params.id !== String(req.user._id)) {
        update.tokenValidAfter = new Date();
        update.$unset = { 'activeSessions.desktop': 1, 'activeSessions.mobile': 1 };
      }
    }
    const user = await User.findByIdAndUpdate(req.params.id, update, { returnDocument: 'after', runValidators: true })
      .select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    // Role changes are a privilege-escalation-relevant event — no audit
    // trail existed for this before (production-readiness audit finding).
    if (role !== undefined) {
      logger.security('Admin changed a user role', { actorId: String(req.user._id), targetId: String(user._id), newRole: role });
    }
    if (newPassword) {
      logger.security('Admin reset a user password', { actorId: String(req.user._id), targetId: String(user._id) });
    }
    res.json({ success: true, user });
  } catch (err) {
    res.status(400).json({ success: false, message: duplicateMessage(err) || err.message });
  }
});

// POST /api/admin/users/:id/avatar – admin đặt/thay avatar cho user (chỉ admin)
router.post('/users/:id/avatar', auth, adminOnly, async (req, res) => {
  try {
    // Express 5 leaves req.body undefined when the body parser didn't run
    // (empty body, wrong content-type, a parse that bailed under load) —
    // destructuring it directly would throw into the catch and 500 what
    // should be a clean 400. Guard so a malformed request always 400s.
    const { imageBase64 } = req.body || {};
    if (!imageBase64) return res.status(400).json({ success: false, message: 'Thiếu ảnh' });
    if (!validation.isImageDataUri(imageBase64)) return res.status(400).json({ success: false, message: 'Dữ liệu ảnh không hợp lệ' });
    if (validation.getBase64PayloadByteSize(imageBase64) > MAX_AVATAR_BYTES) {
      return res.status(400).json({ success: false, message: 'Ảnh quá lớn, vui lòng chọn ảnh dưới 5MB' });
    }

    const result = await mediaStore.uploadAvatar(imageBase64);
    const user = await User.findByIdAndUpdate(req.params.id, { avatar: result.url }, { returnDocument: 'after' })
      .select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    logger.security('Admin changed a user avatar', { actorId: String(req.user._id), targetId: String(user._id) });
    res.json({ success: true, user, message: 'Đã cập nhật avatar' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/admin/users/:id/avatar – xóa avatar của user, về mặc định (chỉ admin)
router.delete('/users/:id/avatar', auth, adminOnly, async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(req.params.id, { avatar: '' }, { returnDocument: 'after' })
      .select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    logger.security('Admin removed a user avatar', { actorId: String(req.user._id), targetId: String(user._id) });
    res.json({ success: true, user, message: 'Đã xóa avatar' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/admin/users/:id/ban – cấm / bỏ cấm user (chỉ admin)
router.put('/users/:id/ban', auth, adminOnly, async (req, res) => {
  try {
    const { isBanned, banReason = '' } = req.body;
    if (isBanned && req.params.id === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'Không thể tự cấm tài khoản của chính mình' });
    }
    const update = { isBanned };
    if (isBanned) update.banReason = banReason;
    else          update.banReason = '';

    const user = await User.findByIdAndUpdate(req.params.id, update, { returnDocument: 'after' })
      .select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    logger.security(isBanned ? 'Admin banned a user' : 'Admin unbanned a user', { actorId: String(req.user._id), targetId: String(user._id) });
    res.json({ success: true, user, message: isBanned ? 'Đã cấm tài khoản' : 'Đã mở khóa tài khoản' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/admin/users/:id/remind – nhắc nhở học tập (vocab/bài tập thiếu),
// gửi qua hộp thư + cộng dồn studyReminderCount cho cảnh báo nổi ở nav.js.
// This is the ONE tracked reminder endpoint in the app — every "nudge a
// student" admin button (Users.jsx, VocabActivity.jsx) should route through
// here (with its own subject/body preset) rather than hitting the generic
// POST /admin/messages directly, so studyReminderCount/the escalation
// banner stay accurate regardless of which page sent the reminder.
router.post('/users/:id/remind', auth, teacherOnly, async (req, res) => {
  try {
    const { message, subject } = req.body;
    const student = await User.findById(req.params.id);
    if (!student) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });

    student.studyReminderCount = (student.studyReminderCount || 0) + 1;
    await student.save();

    const body = message?.trim() ||
      'Thầy/Cô nhận thấy bạn chưa hoàn thành đủ bài tập từ vựng/bài tập gần đây. Hãy dành thời gian ôn tập và làm bài đầy đủ để không bị tụt lại nhé!';
    await Message.create({
      fromId:   req.user._id,
      fromName: req.user.username,
      toId:     student._id,
      subject:  subject?.trim() || '⚠️ Nhắc nhở học tập',
      body,
      type: 'reminder',
    });

    res.json({ success: true, studyReminderCount: student.studyReminderCount });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/admin/users/:id/reset-reminders – xóa cảnh báo nhắc nhở tích lũy
// (dùng khi học sinh đã bắt kịp bài, tắt banner cảnh báo trên mọi trang)
router.post('/users/:id/reset-reminders', auth, teacherOnly, async (req, res) => {
  try {
    const student = await User.findByIdAndUpdate(req.params.id, { studyReminderCount: 0, studyReminderSkippedAt: 0 }, { returnDocument: 'after' })
      .select('-password -savedVocab -resetOTP -resetOTPExpires -resetOTPAttempts');
    if (!student) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
    res.json({ success: true, user: student });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/admin/users/:id – xóa vĩnh viễn user (chỉ admin)
router.delete('/users/:id', auth, adminOnly, async (req, res) => {
  try {
    // Không cho phép tự xóa chính mình
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ success: false, message: 'Không thể xóa tài khoản của chính mình' });
    }
    await User.findByIdAndDelete(req.params.id);
    logger.security('Admin deleted a user account', { actorId: String(req.user._id), targetId: req.params.id });
    res.json({ success: true, message: 'Đã xóa tài khoản' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ══════════════════════════════════════════════════
// ONLINE USERS
// ══════════════════════════════════════════════════

// GET /api/admin/online-users  – ai đang online (lastSeen trong 5 phút gần nhất)
router.get('/online-users', auth, teacherOnly, async (req, res) => {
  try {
    const since = new Date(Date.now() - 5 * 60 * 1000);
    const users = await User.find({ lastSeen: { $gte: since } })
      .select('username role lastSeen')
      .lean();
    res.json({ success: true, count: users.length, users });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
