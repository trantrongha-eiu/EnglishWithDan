'use strict';

const vocabularyLessonService = require('../services/vocabularyLessonService');

// ── Student-facing ──────────────────────────────────────────────
exports.listPublicLessons = async (req, res) => {
  try {
    const lessons = await vocabularyLessonService.listPublicLessons(req.user.className);
    res.json({ success: true, lessons });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getPublicLesson = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getPublicLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    await vocabularyLessonService.fillExampleTranslations(lesson);
    res.json({ success: true, lesson });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getQuizLeaderboard = async (req, res) => {
  try {
    // ?limit= — the BXH page's "Xem thêm" button asks for more rows (10–200).
    const limit = Math.min(200, Math.max(10, parseInt(req.query.limit, 10) || 10));
    const { leaderboard, me, total } = await vocabularyLessonService.getQuizStanding(req.user._id, limit);
    res.json({ success: true, leaderboard, me, total });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getAttempt = async (req, res) => {
  try {
    // Progress is only meaningful for a lesson the student can actually see.
    const lesson = await vocabularyLessonService.getPublicLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const attempt = await vocabularyLessonService.getAttempt(req.user._id, req.params.id);
    res.json({ success: true, attempt: attempt || null });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getLessonLeaderboard = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getPublicLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const leaderboard = await vocabularyLessonService.getLessonAttemptLeaderboard(req.params.id);
    res.json({ success: true, leaderboard });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.submitAttempt = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getPublicLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const { correctCount, totalCount, timeSpent, wrongWords } = req.body;
    if (typeof totalCount !== 'number' || totalCount <= 0) {
      return res.status(400).json({ success: false, message: 'Thiếu totalCount' });
    }
    // Security/data-integrity audit finding BUG-002: the quiz queue is
    // always exactly one question per word (buildQuizQueue() in
    // dashboard-lesson.js maps 1:1 over lesson.words), so a real submission
    // can never exceed the lesson's own word count — but nothing enforced
    // that server-side, so a crafted request (e.g. totalCount:9999) was
    // accepted verbatim and fed straight into the public quiz leaderboard.
    // correctCount<=totalCount, correctCount>=0, and timeSpent>=0 are
    // already clamped in vocabularyLessonService.submitAttempt().
    const maxQuestions = (lesson.words || []).length;
    if (totalCount > maxQuestions) {
      return res.status(400).json({ success: false, message: 'totalCount vượt quá số từ của bài học' });
    }
    const attempt = await vocabularyLessonService.submitAttempt(req.user._id, req.params.id, { correctCount, totalCount, timeSpent, wrongWords }, req.user);
    res.json({ success: true, attempt });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getMyAttemptHistory = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getPublicLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const history = await vocabularyLessonService.getAttemptHistory(req.user._id, req.params.id, 20);
    res.json({ success: true, history });
  } catch (err) {
    console.error('[VocabularyLesson]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── Admin: parse / import ────────────────────────────────────────
exports.parseText = async (req, res) => {
  try {
    const { text } = req.body;
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ success: false, message: 'Thiếu nội dung lesson' });
    }
    const result = vocabularyLessonService.parseText(text);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.importLesson = async (req, res) => {
  try {
    const { text } = req.body;
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ success: false, message: 'Thiếu nội dung lesson' });
    }
    const lesson = await vocabularyLessonService.importLesson(req.user._id, text);
    res.status(201).json({ success: true, lesson, message: `Đã import "${lesson.title}" (${lesson.words.length} từ)` });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message, errors: err.validationErrors });
  }
};

exports.reimportLesson = async (req, res) => {
  try {
    const { text } = req.body;
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ success: false, message: 'Thiếu nội dung lesson' });
    }
    const lesson = await vocabularyLessonService.reimportLesson(req.params.id, req.user._id, text);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson, message: `Đã cập nhật "${lesson.title}" (${lesson.words.length} từ)` });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message, errors: err.validationErrors });
  }
};

// ── Admin: CRUD ───────────────────────────────────────────────────
exports.listAdminLessons = async (req, res) => {
  try {
    const lessons = await vocabularyLessonService.listAdminLessons();
    res.json({ success: true, lessons });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getAdminLesson = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateLessonMeta = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.updateLessonMeta(req.params.id, req.body);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

exports.deleteLesson = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.deleteLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, message: 'Đã xoá bài học' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.setPublished = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.setPublished(req.params.id, req.body.published);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.json({ success: true, lesson, message: lesson.published ? 'Đã publish bài học' : 'Đã unpublish bài học' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.duplicateLesson = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.duplicateLesson(req.params.id, req.user._id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    res.status(201).json({ success: true, lesson, message: `Đã nhân bản thành "${lesson.title}"` });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
};

// ── Admin: Import History ────────────────────────────────────────
exports.listImportHistory = async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const history = await vocabularyLessonService.listImportHistory(limit);
    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getImportHistoryEntry = async (req, res) => {
  try {
    const entry = await vocabularyLessonService.getImportHistoryEntry(req.params.id);
    if (!entry) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
    res.json({ success: true, entry });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// ── Admin: Analytics (per-lesson class breakdown, per-student history,
// most-missed words, CSV export) ──────────────────────────────────
exports.getLessonStudentBreakdown = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const students = await vocabularyLessonService.getLessonStudentBreakdown(req.params.id);
    res.json({ success: true, students });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getStudentAttemptHistoryAdmin = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const history = await vocabularyLessonService.getAttemptHistory(req.params.userId, req.params.id, 50);
    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.getMostMissedWords = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const words = await vocabularyLessonService.getMostMissedWords(req.params.id, 10);
    res.json({ success: true, words });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

exports.exportLessonStudentsCsv = async (req, res) => {
  try {
    const lesson = await vocabularyLessonService.getAdminLesson(req.params.id);
    if (!lesson) return res.status(404).json({ success: false, message: 'Không tìm thấy bài học' });
    const { title, csv } = await vocabularyLessonService.exportLessonStudentsCsv(req.params.id);
    // Strip to a filesystem/header-safe filename — the lesson title is
    // admin-authored free text and must never flow raw into a header value.
    const safeName = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim().slice(0, 60) || 'lesson';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
    res.send('﻿' + csv); // BOM so Excel opens UTF-8 (Vietnamese names) correctly
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
