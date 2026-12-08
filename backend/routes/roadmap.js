'use strict';

const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const roadmapService = require('../services/roadmapService');

// 🗺️ Lộ trình của tôi (/app/lo-trinh) — login only, every plan (free too):
// planning is not a Premium practice page. Always the signed-in student's
// own roadmap; a userId in the request is never read.

const handle = (fn) => async (req, res) => {
  try {
    res.json({ success: true, ...(await fn(req)) });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ success: false, message: err.message });
    console.error('[Roadmap] error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/roadmap?week=YYYY-MM-DD — settings, automatic priorities, and
// the week (default: this one) with every block's done / todo / missed
router.get('/', auth, handle((req) => roadmapService.getRoadmap(req.user, { week: req.query.week })));

// GET /api/roadmap/today — today's blocks (home card, once-a-day popup)
router.get('/today', auth, handle((req) => roadmapService.getToday(req.user)));

// POST /api/roadmap/suggest { weights?, tracks? } — a timetable from the
// goal + priorities; NOT saved (the page shows it, the student edits, PUTs)
router.post('/suggest', auth, handle((req) => roadmapService.suggest(req.user, req.body || {})));

// PUT /api/roadmap { weights?, tracks?, blocks?, week? } — save the timetable
router.put('/', auth, handle((req) => roadmapService.save(req.user, req.body || {})));

// PATCH /api/roadmap/week { weekStart, blockId, moveTo? | removed? | done? | reset? }
// — this week only: move a block, skip it, tick it by hand
router.patch('/week', auth, handle((req) => roadmapService.changeWeek(req.user, req.body || {})));

// DELETE /api/roadmap — start over
router.delete('/', auth, handle((req) => roadmapService.reset(req.user)));

module.exports = router;
