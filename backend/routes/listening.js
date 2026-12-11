/**
 * backend/routes/listening.js
 * Student làm bài — admin CRUD routes moved to routes/admin/listening.js
 * (2026-07-25, admin panel audit finding #7: this file used to mix admin
 * and student routes under /api/listening, so the admin ones were reachable
 * at the inconsistent /api/listening/admin/* shape instead of /api/admin/*
 * like every other content type's admin routes).
 */
const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
// 📅 Học từ vựng bắt buộc: lớp học phải xong phiên từ vựng hôm nay mới mở bài mới
const dailyVocab = require('../middleware/requireDailyVocab')();
const requirePremium = require('../middleware/requirePremium');
const requireReviewComplete = require('../middleware/requireReviewComplete');
const { userRateLimiter } = require('../middleware/rateLimit');
const listeningController = require('../controllers/listening.controller');
const dictationReportService = require('../services/dictationReportService');

// Mirrors routes/reading.js. See middleware/rateLimit.js — per-user key,
// IP fallback, staff bypass, 429 { success:false, message }. These are a
// scraping speed bump layered on top of the existing auth / requirePremium
// / requireReviewComplete gates, not a replacement for any of them.
//   - content   60/15min : one fetch per section OPENED (+ reloads/retries)
//   - answerKey  30/15min : one fetch per practice completed; no human does 30/15min
//   - start      10/15min : full-test payload; matches reading's /start (admin-only bypass)
const contentLimiter = userRateLimiter({
  max: 60,
  message: 'Bạn đang tải nội dung quá nhanh, vui lòng chậm lại và thử lại sau ít phút.',
  name: 'listening:content',
});
// Bài lẻ card lists (cached catalogue, no transcript/answers): the list
// screen asks for a tab's first page (?limit=) next to the whole list and
// warms the other tabs' first pages — own budget, not the content one.
const listLimiter = userRateLimiter({
  max: 300,
  message: 'Bạn đang tải nội dung quá nhanh, vui lòng chậm lại và thử lại sau ít phút.',
  name: 'listening:list',
});
const answerKeyLimiter = userRateLimiter({
  max: 30,
  message: 'Bạn đang tải nội dung quá nhanh, vui lòng chậm lại và thử lại sau ít phút.',
  name: 'listening:answer-key',
});
const startLimiter = userRateLimiter({
  max: 10,
  message: 'Quá nhiều yêu cầu, thử lại sau 15 phút.',
  skipRoles: ['admin'],
  name: 'listening:start',
});

// ══════════════════════════════════════════════════════════════════════════════
// STUDENT – Danh sách đề (kèm lịch sử làm bài của user)
// STUDENT – Bài lẻ practice
// ══════════════════════════════════════════════════════════════════════════════
router.get('/practice/list', auth, listLimiter,listeningController.listPracticeSections);
router.get('/practice/by-id/:id', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), requireReviewComplete('listening'), dailyVocab, listeningController.getPracticeSectionById);
router.get('/practice/answer-key/:id', auth, answerKeyLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), listeningController.getSectionAnswerKey);

// STUDENT – Dictation practice (chép chính tả từng câu) — lists whichever
// sections have already been through scripts/bulkAlignListeningDictation.js.
router.get('/dictation/list', auth, contentLimiter, listeningController.listDictationSections);
// "🎯 Bạn hay nghe sai" on the Dictation page: the student's own mistakes by type
router.get('/dictation/my-mistakes', auth, contentLimiter, listeningController.getDictationMistakeStats);
// Fetch one section's full data (audioUrl + dictationSentences + transcript)
// for the dictation player. Dedicated route — same content + premium gate as
// /practice/by-id/:id, but WITHOUT requireReviewComplete: dictation is an
// ungraded transcription drill that never creates a pending review, so the
// mandatory-review pile-up gate must not apply. Previously this was
// /practice/by-id/:id?purpose=dictation, i.e. a client-supplied query param
// switching off the gate — replaced so nothing turns the gate off from the
// request side (audit finding BUG-A01).
router.get('/dictation/section/:id', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), dailyVocab, listeningController.getPracticeSectionById);
// Vietnamese meaning per sentence (shown once a sentence is typed correctly);
// generated + cached on first request — listeningService.getDictationTranslations.
// One "Đánh vần tên & số dài" lesson (DictationDrill) — same gate as a section.
router.get('/dictation/drill/:slug', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), dailyVocab, listeningController.getDictationDrill);
router.get('/dictation/section/:id/translations', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), listeningController.getDictationTranslations);
// requirePremium added (audit finding BUG-A11) — this creates a real
// DictationAttempt (feeds admin's "Lịch sử làm bài" + dictation stats), yet
// was the one practice-save route with no plan gate. Same posture as
// reading/listening /practice/save (BUG-009) and the section-fetch route
// just above: full access for a free account's first 24h, then locked.
// "Làm tiếp": the latest unfinished session of one lesson (listeningService.getDictationProgress)
router.get('/dictation/progress', auth, contentLimiter, listeningController.getDictationProgress);
router.post('/dictation/save-attempt', auth, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), listeningController.saveDictationAttempt);

// "🚩 Báo lỗi câu này" — a student reports one dictation sentence as wrong
// (services/dictationReportService.js, handled on admin /dictation-reports).
// The button + reasons come with GET /dictation/list (reportConfig).
const reportLimiter = userRateLimiter({
  max: 30,
  message: 'Bạn đã gửi nhiều báo lỗi quá, thử lại sau ít phút nhé.',
  name: 'listening:dictation-report',
});
const REPORT_ERRORS = {
  disabled:   [403, 'Tính năng báo lỗi đang tạm tắt.'],
  bad_reason: [400, 'Vui lòng chọn lý do báo lỗi.'],
  need_note:  [400, 'Vui lòng ghi rõ lỗi ở ô mô tả.'],
  not_found:  [404, 'Không tìm thấy câu này.'],
};
router.post('/dictation/report', auth, reportLimiter, async (req, res) => {
  try {
    const r = await dictationReportService.submitReport(req.user, req.body || {});
    if (r.status !== 'ok') {
      const [code, message] = REPORT_ERRORS[r.status] || [400, 'Không gửi được báo lỗi.'];
      return res.status(code).json({ success: false, message });
    }
    res.json({ success: true, updated: r.updated, message: r.updated ? 'Đã cập nhật báo lỗi của bạn.' : 'Đã gửi báo lỗi — cảm ơn bạn! Thầy cô sẽ kiểm tra câu này.' });
  } catch (err) { console.error('[Dictation report]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
});

// STUDENT – Gap-fill practice (điền từ vào chỗ trống trên toàn bộ transcript
// trong khi nghe liên tục) — cùng shape review-exempt drill với Dictation ở
// trên: chỉ list/fetch những section admin đã duyệt & publish
// (gapFillPublished), không có requireReviewComplete vì đây là bài luyện bổ
// trợ không tạo pending review.
router.get('/gapfill/list', auth, contentLimiter, listeningController.listGapFillSections);
router.get('/gapfill/section/:id', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), dailyVocab, listeningController.getGapFillSectionById);
// Nghĩa tiếng Việt cho word bank bên trái bài làm — Gemini sinh 1 lần/section
// rồi cache trong gapFillGlossary, lần sau chỉ là 1 lần đọc DB.
router.get('/gapfill/section/:id/glossary', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), listeningController.getGapFillGlossary);
router.post('/gapfill/save-attempt', auth, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), listeningController.saveGapFillAttempt);

// STUDENT – Warm-up trước khi nghe (Synonym Hunt + Paraphrase Detectives) —
// optional, ungraded drill opened from the section card like gap-fill, so
// the same review-exempt shape. Only published warm-ups; no answers.
router.get('/warmup/section/:id', auth, contentLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), dailyVocab, listeningController.getWarmUpSectionById);

// ══════════════════════════════════════════════════════════════════════════════
router.get('/tests', auth, listeningController.listStudentTests);

// ══════════════════════════════════════════════════════════════════════════════
// STUDENT – Lấy full đề để làm bài (yêu cầu Premium)
// ══════════════════════════════════════════════════════════════════════════════
router.post('/tests/:id/start', auth, startLimiter, requirePremium('Bạn cần nâng cấp lên Premium để làm bài thi này'), requireReviewComplete('listening'), dailyVocab, listeningController.startTest);

// ══════════════════════════════════════════════════════════════════════════════
// STUDENT – Nộp bài, chấm điểm & lưu attempt
// ══════════════════════════════════════════════════════════════════════════════
router.post('/tests/:id/submit', auth, requirePremium('Bạn cần nâng cấp lên Premium để làm bài thi này'), listeningController.submitTest);

// ══════════════════════════════════════════════════════════════════════════════
// STUDENT – Lịch sử làm bài của bản thân
// ══════════════════════════════════════════════════════════════════════════════
router.get('/history', auth, listeningController.getHistory);

// GET /api/listening/history/combined?limit= — Full đề + Bài lẻ in one
// newest-first list (must stay above /history/:attemptId).
router.get('/history/combined', auth, listeningController.getCombinedHistory);

// ══════════════════════════════════════════════════════════════════════════════
// STUDENT – Chi tiết 1 attempt (xem lại bài cũ)
// ══════════════════════════════════════════════════════════════════════════════
router.get('/history/:attemptId', auth, listeningController.getHistoryDetail);

// ─────────────────────────────────────────────────────────────────────────────
// requirePremium added (audit finding BUG-009) — this creates a real
// ListeningPracticeAttempt (feeding history + the mandatory-review system),
// yet had no premium check at all: a lapsed-trial user could call it
// directly with any sectionId, including one they never legitimately
// fetched (practice/by-id/:id, already premium-gated).
router.post('/practice/save', auth, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), listeningController.savePractice);

// POST /api/listening/practice/start-simulation — Test Simulation mode
// only, see listeningService.startPracticeSimulation.
router.post('/practice/start-simulation', auth, startLimiter, requirePremium('Bạn cần nâng cấp lên Premium để luyện tập.'), requireReviewComplete('listening'), dailyVocab, listeningController.startPracticeSimulation);

router.get('/practice/history', auth, listeningController.getPracticeHistory);
router.get('/practice/history/:attemptId', auth, listeningController.getPracticeHistoryDetail);

module.exports = router;
