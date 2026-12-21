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

// 🎤 The separate Speaking part (courseExamSpeakingService): questions + on/off,
// and the students' AI-graded tries (each opens in the usual "Chấm" modal).
const speaking = require('../../services/courseExamSpeakingService');
// GET /api/admin/course-exams/:code/speaking — questions (teacher copy or default)
router.get('/course-exams/:code/speaking', auth, teacherOnly, wrap((req) => speaking.adminView(req.params.code)));
// PUT /api/admin/course-exams/:code/speaking { enabled?, part1?, part2?, part3? }
router.put('/course-exams/:code/speaking', auth, teacherOnly, wrap((req) => speaking.save(req.params.code, req.body || {}, req.user)));
// POST /api/admin/course-exams/:code/speaking/reset — back to the default questions
// (POST, not DELETE: teachers may not DELETE on admin routes)
router.post('/course-exams/:code/speaking/reset', auth, teacherOnly, wrap((req) => speaking.reset(req.params.code)));
// GET /api/admin/course-exams/speaking-attempts?lesson=&classId=&search=&status=held&page=&limit=
router.get('/course-exams/speaking-attempts', auth, teacherOnly, wrap((req) => speaking.listAttempts(req.query)));
// POST /api/admin/course-exams/:code/speaking/confirm-ai { classId?, search? } —
// confirm every held try that has an AI grade with that grade (the students
// get band + feedback + an inbox message). The AI grade is HELD until then.
router.post('/course-exams/:code/speaking/confirm-ai', auth, teacherOnly, wrap((req) => speaking.confirmAllAi(req.params.code, req.body || {}, req.user)));

module.exports = router;
