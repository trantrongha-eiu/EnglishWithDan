'use strict';
// Admin CRUD for ReviewBypassCode — codes a teacher hands a student to
// unlock something they can't unlock themselves. Two kinds:
//  - 'review-bypass': skips the mandatory post-test Review gate
//    (see backend/services/reviewService.redeemBypassCode)
//  - 'wt1-test-unlock': opens one specific WT1 course `isTest` lesson

const express = require('express');
const mongoose = require('mongoose');
const auth = require('../../middleware/auth');
const { teacherOnly, adminOnly } = require('./_shared');
const ReviewBypassCode = require('../../models/ReviewBypassCode');
const WT1Lesson = require('../../models/WT1Lesson');

const router = express.Router();

function genCode() {
  // Avoid look-alike chars (0/O, 1/I) so a code read off a screen is safe.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

// <input type="date"> sends "2026-12-10": new Date() of that is UTC
// midnight = 07:00 in Vietnam, so a code "hết hạn 10/12" died at 7am that
// day. A bare date now means the END of that day, VN time.
function parseExpiry(v) {
  if (v === undefined) return undefined;
  if (!v) return null;
  const s = String(v).trim();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T23:59:59.999+07:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) {
    const err = new Error('Ngày hết hạn không hợp lệ.');
    err.statusCode = 400;
    throw err;
  }
  return d;
}

function publicShape(d) {
  return {
    _id: String(d._id),
    code: d.code,
    label: d.label || '',
    kind: d.kind || 'review-bypass',
    targetLessonCode: d.targetLessonCode || null,
    targetCourseCode: d.targetCourseCode || null,
    maxUses: d.maxUses,
    usedCount: d.usedCount,
    remaining: d.maxUses === 0 ? null : Math.max(0, d.maxUses - d.usedCount),
    active: d.active,
    expiresAt: d.expiresAt || null,
    redemptions: (d.redemptions || []).length,
    redeemable: typeof d.isRedeemable === 'function' ? d.isRedeemable() : undefined,
    createdAt: d.createdAt,
  };
}

// GET /api/admin/review-bypass-codes
router.get('/review-bypass-codes', auth, teacherOnly, async (req, res) => {
  try {
    const docs = await ReviewBypassCode.find().sort({ createdAt: -1 }).limit(500);
    res.json({ success: true, codes: docs.map(publicShape) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/admin/review-bypass-codes   { label?, maxUses?, expiresAt?, code?, kind?, targetLessonCode?, targetCourseCode? }
router.post('/review-bypass-codes', auth, teacherOnly, async (req, res) => {
  try {
    const { label = '', maxUses, expiresAt } = req.body || {};
    const kind = req.body.kind === 'wt1-test-unlock' ? 'wt1-test-unlock' : 'review-bypass';

    let targetLessonCode = null;
    if (kind === 'wt1-test-unlock') {
      targetLessonCode = String(req.body.targetLessonCode || '').trim();
      if (!targetLessonCode) {
        return res.status(400).json({ success: false, message: 'Chọn buổi kiểm tra cần mở khoá.' });
      }
      const lesson = await WT1Lesson.findOne({ code: targetLessonCode }).select('isTest').lean();
      if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học này.' });
      if (!lesson.isTest) return res.status(400).json({ success: false, message: 'Buổi này không phải bài kiểm tra.' });
    }
    const targetCourseCode = null;

    let code = String(req.body.code || '').trim().toUpperCase();
    if (code && !/^[A-Z0-9]{4,16}$/.test(code)) {
      return res.status(400).json({ success: false, message: 'Mã chỉ gồm chữ và số, 4–16 ký tự.' });
    }
    // Auto-generate a unique code if none supplied.
    if (!code) {
      for (let i = 0; i < 6; i++) {
        const c = genCode();
        if (!(await ReviewBypassCode.exists({ code: c }))) { code = c; break; }
      }
      if (!code) return res.status(500).json({ success: false, message: 'Không tạo được mã, thử lại.' });
    } else if (await ReviewBypassCode.exists({ code })) {
      return res.status(409).json({ success: false, message: 'Mã này đã tồn tại.' });
    }

    // A test-unlock code is normally handed to one specific student — 1
    // use is the sensible default, same as review-bypass's own default.
    const mu = maxUses === undefined || maxUses === null || maxUses === '' ? 1 : Math.max(0, parseInt(maxUses, 10) || 0);
    const doc = await ReviewBypassCode.create({
      code,
      label: String(label || '').slice(0, 120),
      kind, targetLessonCode, targetCourseCode,
      maxUses: mu,
      expiresAt: parseExpiry(expiresAt) ?? null,
      createdBy: req.user._id,
    });
    res.status(201).json({ success: true, code: publicShape(doc) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// PATCH /api/admin/review-bypass-codes/:id   { active?, label?, maxUses?, expiresAt? }
router.patch('/review-bypass-codes/:id', auth, teacherOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy mã.' });
    const doc = await ReviewBypassCode.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: 'Không tìm thấy mã.' });
    const { active, label, maxUses, expiresAt } = req.body || {};
    if (active !== undefined) doc.active = !!active;
    if (label !== undefined) doc.label = String(label || '').slice(0, 120);
    if (maxUses !== undefined) doc.maxUses = Math.max(0, parseInt(maxUses, 10) || 0);
    if (expiresAt !== undefined) doc.expiresAt = parseExpiry(expiresAt);
    await doc.save();
    res.json({ success: true, code: publicShape(doc) });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// DELETE /api/admin/review-bypass-codes/:id  (admin only — teachers deactivate instead)
router.delete('/review-bypass-codes/:id', auth, adminOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy mã.' });
    const r = await ReviewBypassCode.findByIdAndDelete(req.params.id);
    if (!r) return res.status(404).json({ success: false, message: 'Không tìm thấy mã.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
