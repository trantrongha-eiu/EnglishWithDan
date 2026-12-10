'use strict';
// 📝 Bài thi Mindset (midterm / final) — admin page /admin/mindset-exams.
// Logic: services/courseExamAdminService.js. Teachers manage sittings;
// deleting a sitting is admin-only.

const express = require('express');
const auth = require('../../middleware/auth');
const { teacherOnly, adminOnly } = require('./_shared');
const svc = require('../../services/courseExamAdminService');

const router = express.Router();

const wrap = (fn) => async (req, res) => {
  try {
    res.json({ success: true, ...(await fn(req)) });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    console.error('[admin/course-exams]', err.message);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/admin/course-exams — the tests + counts, and the classes to filter by
router.get('/course-exams', auth, teacherOnly, wrap(async (req) => ({
  ...(await svc.listExams()), ...(await svc.classes(req.user)),
})));
// GET /api/admin/course-exams/sessions?lesson=&classId=&status=&search=&view=best&page=&limit=
router.get('/course-exams/sessions', auth, teacherOnly, wrap((req) => svc.listSessions(req.query)));
// GET /api/admin/course-exams/preview/:code — the test with key + transcripts
router.get('/course-exams/preview/:code', auth, teacherOnly, wrap((req) => svc.preview(req.params.code)));
// GET /api/admin/course-exams/sessions/:id — one sitting (answers + key, or progress)
router.get('/course-exams/sessions/:id', auth, teacherOnly, wrap((req) => svc.detail(req.params.id)));
// POST /api/admin/course-exams/sessions/:id/submit — hand in a running sitting now
router.post('/course-exams/sessions/:id/submit', auth, teacherOnly, wrap((req) => svc.forceSubmit(req.params.id)));
// POST /api/admin/course-exams/sessions/:id/extend { minutes }
router.post('/course-exams/sessions/:id/extend', auth, teacherOnly, wrap((req) => svc.extend(req.params.id, (req.body || {}).minutes)));
// PUT /api/admin/course-exams/:code/access { code } | { random: true } | { code: '' } (= lock)
router.put('/course-exams/:code/access', auth, teacherOnly, wrap((req) => svc.setAccess(req.params.code, req.body || {}, req.user)));
// DELETE /api/admin/course-exams/sessions/:id
router.delete('/course-exams/sessions/:id', auth, adminOnly, wrap((req) => svc.remove(req.params.id)));

module.exports = router;
