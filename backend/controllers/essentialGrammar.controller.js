'use strict';

const essentialGrammarService = require('../services/essentialGrammarService');

exports.listLessons = async (req, res) => {
  try {
    // Auth-gated (see routes/essentialGrammar.js) — `private` so a shared
    // cache/CDN can't hand a copy to an unauthenticated client and undo the
    // gate. Still cacheable per-browser since the content is identical for
    // every user.
    res.set('Cache-Control', 'private, max-age=120');
    const lessons = await essentialGrammarService.listLessons();
    res.json({ success: true, lessons });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /lessons/:id — one lesson's full content (blocks). The list route
// deliberately omits `blocks`; the student page calls this when a lesson
// is opened so the answer-carrying content is fetched one lesson at a
// time (rate-limited) instead of the whole handbook at once.
exports.getLesson = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getActiveLessonWithBlocks(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.set('Cache-Control', 'private, max-age=120');
    res.json({ success: true, lesson });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── Student progress ────────────────────────────────────────────
exports.getAttempt = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getLessonById(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const attempt = await essentialGrammarService.getAttempt(req.user._id, req.params.id);
    res.json({ success: true, attempt: attempt || null });
  } catch (err) {
    console.error('[EssentialGrammar]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.submitAttempt = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getLessonById(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const { timeSpent, answers } = req.body || {};
    // `answers` = per-question picks, graded server-side (the only shape —
    // a bare correctCount/totalCount is no longer trusted).
    if (!Array.isArray(answers) || answers.length > 500) {
      return res.status(400).json({ success: false, message: 'answers không hợp lệ' });
    }
    const attempt = await essentialGrammarService.submitAttempt(req.user._id, req.params.id, { timeSpent, answers });
    res.json({ success: true, attempt });
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ success: false, message: err.message });
    console.error('[EssentialGrammar]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /my-progress — best score per lesson for the logged-in student.
exports.getMyProgress = async (req, res) => {
  try {
    const progress = await essentialGrammarService.listMyProgress(req.user._id);
    res.set('Cache-Control', 'private, no-store');
    res.json({ success: true, progress });
  } catch (err) {
    console.error('[EssentialGrammar]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getMyAttemptHistory = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getLessonById(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const history = await essentialGrammarService.getAttemptHistory(req.user._id, req.params.id, 20);
    res.json({ success: true, history });
  } catch (err) {
    console.error('[EssentialGrammar]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getLessonLeaderboard = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getLessonById(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const board = await essentialGrammarService.getLessonBoard(lesson._id, req.user._id);
    res.json({ success: true, ...board });
  } catch (err) {
    console.error('[EssentialGrammar]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── Admin: CRUD ───────────────────────────────────────────────────
exports.listAdminLessons = async (req, res) => {
  try {
    const lessons = await essentialGrammarService.listAdminLessons();
    res.json({ success: true, lessons });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getAdminLesson = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateLessonMeta = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.updateLessonMeta(req.params.id, req.body);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.deleteLesson = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.deleteLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, message: 'Đã xoá bài học' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.setActive = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.setActive(req.params.id, req.body.isActive);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson, message: lesson.isActive ? 'Đã hiện bài học' : 'Đã ẩn bài học' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Admin: Analytics (per-lesson student breakdown, per-student history,
// most-missed questions, CSV export) ──────────────────────────────
exports.getLessonStudentBreakdown = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const students = await essentialGrammarService.getLessonStudentBreakdown(req.params.id);
    res.json({ success: true, students });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getStudentAttemptHistoryAdmin = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const history = await essentialGrammarService.getAttemptHistory(req.params.userId, req.params.id, 50);
    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getMostMissedQuestions = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const questions = await essentialGrammarService.getMostMissedQuestions(req.params.id, 10);
    res.json({ success: true, questions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.exportLessonStudentsCsv = async (req, res) => {
  try {
    const lesson = await essentialGrammarService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const { title, csv } = await essentialGrammarService.exportLessonStudentsCsv(req.params.id);
    // Strip to a filesystem/header-safe filename — the lesson title is
    // seed-authored but treat it the same as user content for safety.
    const safeName = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().slice(0, 60) || 'lesson';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
    res.send('﻿' + csv); // BOM so Excel opens UTF-8 (Vietnamese names) correctly
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
