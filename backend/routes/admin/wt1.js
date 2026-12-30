'use strict';

// Admin CRUD for the WT1 course (WT1Module / WT1Lesson / WT1Exercise).
// Content is authored in backend/scripts/data/writingTask1/*.json and seeded
// via scripts/seedCourse.js; edits here write straight to the DB and a
// re-seed would overwrite them (surfaced in the admin UI).
// teacherOnly for reads + create/update; adminOnly for delete.
const express = require('express');
const auth = require('../../middleware/auth');
const { teacherOnly, adminOnly } = require('./_shared');

const WT1Course = require('../../models/WT1Course');
const WT1Module = require('../../models/WT1Module');
const WT1Lesson = require('../../models/WT1Lesson');
const WT1Exercise = require('../../models/WT1Exercise');
const { EXERCISE_TYPES } = WT1Exercise;
const wt1Service = require('../../services/wt1Service');

const router = express.Router();
const COURSE = 'IELTS-W-T1';
// The WT1 admin CRUD is course-agnostic too — same models/routes serve
// every course built on the stack (Task 1 Writing, Task 2 Writing, Speaking).
const COURSES = new Set(['IELTS-W-T1', 'IELTS-W-T2', 'SPEAKING-1', 'SPEAKING-2', 'SPEAKING-3', 'WRITING-1', 'WRITING-2', 'WRITING-3', 'MINDSET-0', 'MINDSET-1', 'MINDSET-2']);
function resolveCourse(code) { return COURSES.has(code) ? code : COURSE; }

// ── validation (mirrors scripts/seedCourse.js's validate()) ───────
function validateExercise(ex) {
  const errs = [];
  if (!ex.code || !String(ex.code).trim()) errs.push('Thiếu code');
  if (!ex.lessonCode) errs.push('Thiếu lessonCode');
  if (!EXERCISE_TYPES.includes(ex.type)) errs.push(`type "${ex.type}" không hợp lệ`);
  if (ex.autoGrade && (!ex.items || !ex.items.length)) errs.push('autoGrade nhưng không có items');
  if (!ex.autoGrade && !ex.rubric && !(ex.items && ex.items.length)) errs.push('bài AI/local chấm nhưng thiếu rubric');
  if (ex.type === 'gap_fill') {
    for (const it of ex.items || []) {
      const markers = (String(it.prompt || '').match(/____/g) || []).length;
      const blanks = (it.blanks || []).length;
      if (markers !== blanks) errs.push(`${it.id}: ${markers} marker "____" nhưng ${blanks} blanks`);
    }
  }
  if (ex.type === 'mcq') {
    for (const it of ex.items || []) {
      if (!(it.options || []).some((o) => o.id === it.answer)) errs.push(`${it.id}: answer "${it.answer}" không có trong options`);
    }
  }
  if (ex.type === 'categorize') {
    const ids = new Set((ex.categories || []).map((c) => c.id));
    for (const it of ex.items || []) if (!ids.has(it.category)) errs.push(`${it.id}: category "${it.category}" chưa khai báo`);
  }
  return errs;
}

// ── tree: course + modules + lessons (with exercise counts) ──────────
router.get('/wt1/tree', auth, teacherOnly, async (req, res) => {
  try {
    const course = resolveCourse(req.query.course);
    // Only this course's lessons, only the fields the tree shows — every
    // lesson of every course with its theory/book content took ~20s.
    const modules = await WT1Module.find({ courseCode: course }).sort({ order: 1 }).lean();
    const lessons = await WT1Lesson.find({ moduleCode: { $in: modules.map((m) => m.code) } })
      .select('code title isTest published order moduleCode').sort({ order: 1 }).lean();
    const counts = await WT1Exercise.aggregate([
      { $match: { lessonCode: { $in: lessons.map((l) => l.code) } } },
      { $group: { _id: '$lessonCode', n: { $sum: 1 }, published: { $sum: { $cond: ['$published', 1, 0] } } } },
    ]);
    const cnt = Object.fromEntries(counts.map((c) => [c._id, { total: c.n, published: c.published }]));
    const byModule = {};
    for (const l of lessons) (byModule[l.moduleCode] = byModule[l.moduleCode] || []).push({ ...l, exercises: cnt[l.code] || { total: 0, published: 0 } });
    res.json({
      success: true,
      modules: modules.map((m) => ({ ...m, lessons: (byModule[m.code] || []).sort((a, b) => a.order - b.order) })),
    });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// GET /api/admin/wt1/test-lessons — every `isTest` lesson across ALL 3
// courses on the WT1 stack, with enough course/module context for a
// dropdown label, plus the course list itself. Powers the "which test does
// this code unlock" / "which course's lessons" pickers on the Review Bypass
// admin page (ReviewBypassCode kind:'wt1-test-unlock' / 'wt1-all-lessons').
router.get('/wt1/test-lessons', auth, teacherOnly, async (req, res) => {
  try {
    const [courses, modules, lessons] = await Promise.all([
      WT1Course.find({ code: { $in: [...COURSES] } }).select('code title').lean(),
      WT1Module.find({ courseCode: { $in: [...COURSES] } }).select('code title courseCode').lean(),
      WT1Lesson.find({ isTest: true }).select('code title moduleCode').sort({ order: 1 }).lean(),
    ]);
    const courseTitleByCode = Object.fromEntries(courses.map((c) => [c.code, c.title]));
    const moduleById = Object.fromEntries(modules.map((m) => [m.code, m]));
    const rows = lessons
      .map((l) => {
        const mod = moduleById[l.moduleCode];
        if (!mod) return null; // orphaned lesson (module deleted/renamed) — skip rather than show a broken label
        return {
          code: l.code, title: l.title,
          courseCode: mod.courseCode, courseTitle: courseTitleByCode[mod.courseCode] || mod.courseCode,
          moduleTitle: mod.title,
        };
      })
      .filter(Boolean);
    const courseList = [...COURSES].map((code) => ({ code, title: courseTitleByCode[code] || code }));
    res.json({ success: true, lessons: rows, courses: courseList });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── module CRUD ────────────────────────────────────────────────────
router.post('/wt1/modules', auth, teacherOnly, async (req, res) => {
  try {
    const m = await WT1Module.create({ ...req.body, courseCode: resolveCourse(req.body.courseCode) });
    res.status(201).json({ success: true, module: m });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
});
router.put('/wt1/modules/:id', auth, teacherOnly, async (req, res) => {
  try {
    const { lessons, ...body } = req.body;
    const m = await WT1Module.findByIdAndUpdate(req.params.id, body, { returnDocument: 'after', runValidators: true });
    if (!m) return res.status(404).json({ success: false, message: 'Không tìm thấy module' });
    res.json({ success: true, module: m });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
});
router.delete('/wt1/modules/:id', auth, adminOnly, async (req, res) => {
  try {
    const m = await WT1Module.findByIdAndDelete(req.params.id);
    if (!m) return res.status(404).json({ success: false, message: 'Không tìm thấy module' });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── lesson CRUD ────────────────────────────────────────────────────
router.get('/wt1/lessons/:code', auth, teacherOnly, async (req, res) => {
  try {
    const l = await WT1Lesson.findOne({ code: req.params.code }).lean();
    if (!l) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    res.json({ success: true, lesson: l });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
router.post('/wt1/lessons', auth, teacherOnly, async (req, res) => {
  try {
    const l = await WT1Lesson.create(req.body);
    res.status(201).json({ success: true, lesson: l });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
});
router.put('/wt1/lessons/:code', auth, teacherOnly, async (req, res) => {
  try {
    const { _id, code, ...body } = req.body;
    const l = await WT1Lesson.findOneAndUpdate({ code: req.params.code }, body, { returnDocument: 'after', runValidators: true });
    if (!l) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    res.json({ success: true, lesson: l });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
});
router.delete('/wt1/lessons/:code', auth, adminOnly, async (req, res) => {
  try {
    const l = await WT1Lesson.findOneAndDelete({ code: req.params.code });
    if (!l) return res.status(404).json({ success: false, message: 'Không tìm thấy buổi học' });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// ── exercise CRUD ─────────────────────────────────────────────────
router.get('/wt1/exercises', auth, teacherOnly, async (req, res) => {
  try {
    const q = req.query.lesson ? { lessonCode: req.query.lesson } : {};
    // ?full=1 (one lesson only) = whole docs, for the "Prompt soạn đề in"
    // copy box that needs passages, questions and keys of every exercise.
    const full = req.query.full === '1' && !!req.query.lesson;
    let find = WT1Exercise.find(q).sort({ lessonCode: 1, order: 1 });
    if (!full) find = find.select('code lessonCode order type title points published autoGrade needsAsset');
    const rows = await find.lean();
    res.json({ success: true, exercises: rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
router.get('/wt1/exercises/:code', auth, teacherOnly, async (req, res) => {
  try {
    const ex = await WT1Exercise.findOne({ code: req.params.code }).lean();
    if (!ex) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    res.json({ success: true, exercise: ex });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
router.post('/wt1/validate', auth, teacherOnly, (req, res) => {
  res.json({ success: true, errors: validateExercise(req.body || {}) });
});
router.post('/wt1/exercises', auth, teacherOnly, async (req, res) => {
  try {
    const errs = validateExercise(req.body);
    if (errs.length) return res.status(400).json({ success: false, message: errs.join('; ') });
    const ex = await WT1Exercise.create(req.body);
    res.status(201).json({ success: true, exercise: ex });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
});
router.put('/wt1/exercises/:code', auth, teacherOnly, async (req, res) => {
  try {
    const { _id, ...body } = req.body;
    body.code = req.params.code;
    const errs = validateExercise(body);
    if (errs.length) return res.status(400).json({ success: false, message: errs.join('; ') });
    const ex = await WT1Exercise.findOneAndReplace({ code: req.params.code }, body, { returnDocument: 'after', runValidators: true });
    if (!ex) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    res.json({ success: true, exercise: ex });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
});
router.delete('/wt1/exercises/:code', auth, adminOnly, async (req, res) => {
  try {
    const ex = await WT1Exercise.findOneAndDelete({ code: req.params.code });
    if (!ex) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});


// ── student attempt review ─────────────────────────────────────────
// GET /api/admin/wt1/submissions/:id — one student's saved attempt at a
// WT1-stack course exercise (Task 1 / Task 2 / Speaking), in the same
// render-ready shape the student's own "Lịch sử" view gets
// (wt1Service.buildReview), plus who submitted it. Rows in the
// /admin/recent-attempts feed link here. History older than 3 months is
// gone (WT1Submission TTL), so a stale link answers 404.
router.get('/wt1/submissions/:id', auth, teacherOnly, async (req, res) => {
  try {
    const data = await wt1Service.getSubmissionReview(req.params.id);
    if (!data) return res.status(404).json({ success: false, message: 'Không tìm thấy bài làm (lịch sử chỉ lưu 3 tháng)' });
    const u = data.sub.userId || {};
    const displayName = [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || '–';
    res.json({ success: true, student: { _id: u._id, username: u.username, displayName }, review: data.review });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

module.exports = router;
