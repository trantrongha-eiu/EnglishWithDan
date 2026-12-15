'use strict';

// 🔔 Cần nhắc hôm nay (services/remindTodayService.js) — teacher: the active
// classes they run; admin: every active class.
//   GET  /api/admin/remind-today?classId=   students needing a nudge + why
//   POST /api/admin/remind-today/send { studentIds, note }   Hộp thư (+ push)
const express = require('express');
const router = express.Router();
const auth = require('../../middleware/auth');
const { staffOnly } = require('../../middleware/classAccess');
const svc = require('../../services/remindTodayService');

const fail = (res, err) => {
  const code = err.statusCode || 500;
  if (code >= 500) console.error('[RemindToday] error:', err);
  res.status(code).json({ success: false, message: code >= 500 ? 'Lỗi server' : err.message });
};

router.get('/remind-today', auth, staffOnly, async (req, res) => {
  try { res.json({ success: true, ...(await svc.list(req.user, { classId: req.query.classId || null })) }); } catch (err) { fail(res, err); }
});

router.post('/remind-today/send', auth, staffOnly, async (req, res) => {
  try { res.json({ success: true, ...(await svc.send(req.user, req.body || {})) }); } catch (err) { fail(res, err); }
});

module.exports = router;
