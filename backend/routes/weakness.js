const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const weaknessController = require('../controllers/weakness.controller');

// Free for every user (2026-12-06 plan model, backend/utils/plan.js): only
// the Reading/Listening/Writing/Speaking areas and Full Mock Test lock after
// the 3-day trial, so this route has no requirePremium.

// GET /api/weakness  – điểm cần cải thiện theo dạng câu hỏi (Reading/
// Listening) và tiêu chí chấm điểm (Writing/Speaking), tổng hợp từ lịch sử
// luyện tập đã có sẵn.
router.get('/', auth, weaknessController.getWeaknessProfile);

module.exports = router;
