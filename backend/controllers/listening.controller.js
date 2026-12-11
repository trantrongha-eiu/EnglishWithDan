'use strict';

// Preserves each original route's own status-code/message choice exactly —
// this file mixes three different error-response styles inherited from
// routes/listening.js (plain err.message at 500, err.message at 400 for
// create/update, 'Upload thất bại: '+err.message for upload routes, and
// generic 'Lỗi server' + console.error for the three practice/* routes) —
// none of that was unified, since doing so would change client-visible
// error text.
const mongoose = require('mongoose');
const listeningService = require('../services/listeningService');
const attemptHistoryService = require('../services/attemptHistoryService');
const { isImageDataUri } = require('../utils/validation');
const { protectListeningAudio } = require('../utils/protectMediaUrls');
const { hasFullAccess } = require('../utils/plan');
const { stripReviewAnswerKey } = require('../utils/reviewAnswerKey');

// ── Admin – CRUD Tests ──────────────────────────────────────────────────
exports.listAdminTests = async (req, res) => {
  try {
    const tests = await listeningService.listAdminTests();
    res.json({ success: true, tests });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

// getAdminTest throws NotFoundError (errors/AppError.js) instead of
// returning null — err.statusCode here produces the exact same 404 +
// message the old manual null-check used to return.
exports.getAdminTest = async (req, res) => {
  try {
    const test = await listeningService.getAdminTest(req.params.id);
    res.json({ success: true, test });
  } catch (err) { res.status(err.statusCode || 500).json({ success: false, message: err.message }); }
};

exports.createAdminTest = async (req, res) => {
  try {
    const test = await listeningService.createAdminTest(req.body);
    res.status(201).json({ success: true, test });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
};

exports.updateAdminTest = async (req, res) => {
  try {
    const test = await listeningService.updateAdminTest(req.params.id, req.body);
    if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
    res.json({ success: true, test });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
};

exports.hideAdminTest = async (req, res) => {
  try {
    await listeningService.hideAdminTest(req.params.id);
    res.json({ success: true, message: 'Đã ẩn đề nghe' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

// PUT /api/admin/listening/tests/bulk-active  { ids: [], isActive: bool }
exports.bulkSetTestsActive = async (req, res) => {
  try {
    const { ids, isActive } = req.body;
    if (!Array.isArray(ids) || ids.length === 0)
      return res.status(400).json({ success: false, message: 'Thiếu danh sách id' });
    if (typeof isActive !== 'boolean')
      return res.status(400).json({ success: false, message: 'isActive phải là boolean' });
    const r = await listeningService.bulkSetTestsActive(ids, isActive);
    res.json({ success: true, matched: r.matchedCount, modified: r.modifiedCount });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
};

// deleteAdminTestPermanent throws NotFoundError instead of returning null —
// same reasoning as getAdminTest above.
exports.deleteAdminTestPermanent = async (req, res) => {
  try {
    await listeningService.deleteAdminTestPermanent(req.params.id);
    res.json({ success: true, message: 'Đã xóa vĩnh viễn đề nghe' });
  } catch (err) { res.status(err.statusCode || 500).json({ success: false, message: err.message }); }
};

// ── Admin – Uploads ──────────────────────────────────────────────────────
exports.uploadTestAudio = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Không có file audio' });
    const { audioUrl, audioDuration } = await listeningService.uploadTestAudio(req.params.id, req.file);
    res.json({ success: true, message: 'Upload audio thành công', audioUrl, audioDuration });
  } catch (err) { res.status(500).json({ success: false, message: 'Upload thất bại: ' + err.message }); }
};

exports.uploadStandaloneAudio = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Không có file audio' });
    const result = await listeningService.uploadStandaloneAudio(req.file);
    res.json({ success: true, ...result });
  } catch (err) { res.status(500).json({ success: false, message: 'Upload thất bại: ' + err.message }); }
};

exports.uploadMapImage = async (req, res) => {
  try {
    const { imageBase64 } = req.body;
    if (!imageBase64) return res.status(400).json({ success: false, message: 'Thiếu imageBase64' });
    if (!isImageDataUri(imageBase64)) return res.status(400).json({ success: false, message: 'Dữ liệu ảnh không hợp lệ' });
    const url = await listeningService.uploadMapImage(imageBase64);
    res.json({ success: true, url });
  } catch (err) { res.status(500).json({ success: false, message: 'Upload thất bại: ' + err.message }); }
};

// ── Admin – Transcript ───────────────────────────────────────────────────
exports.updateTranscript = async (req, res) => {
  try {
    const { sectionTranscripts } = req.body;
    if (!Array.isArray(sectionTranscripts)) {
      return res.status(400).json({ success: false, message: 'sectionTranscripts phải là array' });
    }
    const test = await listeningService.updateTranscript(req.params.id, sectionTranscripts);
    if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
    res.json({ success: true, message: 'Đã cập nhật transcript' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

// ── Admin – Attempts history / stats ─────────────────────────────────────
exports.listAdminAttempts = async (req, res) => {
  try {
    const { testId, userId, page = 1, limit = 50 } = req.query;
    const { attempts, total } = await listeningService.listAdminAttempts({ testId, userId, page, limit });
    res.json({ success: true, attempts, total, page: Number(page), limit: Number(limit) });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

exports.getAdminAttemptsStats = async (req, res) => {
  try {
    const stats = await listeningService.getAdminAttemptsStats(req.query.testId);
    res.json({ success: true, ...stats });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

// ── Student – practice sections ──────────────────────────────────────────
exports.listPracticeSections = async (req, res) => {
  try {
    const { sections, doneMap, total } = await listeningService.listPracticeSections(req.query, req.user._id);
    res.json({ success: true, sections, doneMap, total });
  } catch (err) { console.error('[Listening]', err); res.status(err.status || 500).json({ success: false, message: 'Lỗi server' }); }
};

exports.getPracticeSectionById = async (req, res) => {
  try {
    const section = await listeningService.getPracticeSectionById(req.params.id);
    if (!section) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, section: protectListeningAudio(section, req.user._id) });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

// Answer key only — called at submit time, not on opening the section. See
// listeningService.getSectionAnswerKey's own comment for why this exists
// as a separate endpoint instead of just being part of the fetch above.
exports.getSectionAnswerKey = async (req, res) => {
  try {
    const answerKey = await listeningService.getSectionAnswerKey(req.params.id);
    if (!answerKey) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, answerKey });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.listDictationSections = async (req, res) => {
  try {
    const [sections, drills, reportConfig] = await Promise.all([
      listeningService.listDictationSections(),
      listeningService.listDictationDrills(),
      // "🚩 Báo lỗi câu" button on/off + its reasons (admin /dictation-reports)
      require('../services/dictationReportService').getSettings().catch(() => null),
    ]);
    res.json({ success: true, sections, drills, reportConfig });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.getDictationTranslations = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    const translations = await listeningService.getDictationTranslations(req.params.id);
    if (!translations) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, translations });
  } catch (err) {
    console.error('[Dictation translations]', err);
    res.status(500).json({ success: false, message: 'Không tải được nghĩa của câu' });
  }
};

exports.getDictationDrill = async (req, res) => {
  try {
    const drill = await listeningService.getDictationDrill(req.params.slug);
    if (!drill) return res.status(404).json({ success: false, message: 'Không tìm thấy bài' });
    res.json({ success: true, drill });
  } catch (err) { console.error('[Dictation drill]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.saveDictationAttempt = async (req, res) => {
  try {
    const { sectionId, drillSlug, answers, sessionId } = req.body || {};
    if ((!sectionId && !drillSlug) || !Array.isArray(answers) || !answers.length) {
      return res.status(400).json({ success: false, message: 'Thiếu dữ liệu' });
    }
    const result = await listeningService.saveDictationAttempt({ sectionId, drillSlug, answers, sessionId }, req.user._id);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Dictation save]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /dictation/progress?sectionId=|drillSlug= — the unfinished session to continue
exports.getDictationProgress = async (req, res) => {
  try {
    const { sectionId, drillSlug } = req.query || {};
    if (!sectionId && !drillSlug) return res.status(400).json({ success: false, message: 'Thiếu dữ liệu' });
    const result = await listeningService.getDictationProgress({ sectionId, drillSlug }, req.user._id);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy bài' });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Dictation progress]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getDictationMistakeStats = async (req, res) => {
  try {
    const stats = await listeningService.getDictationMistakeStats(req.user._id);
    res.json({ success: true, ...stats });
  } catch (err) {
    console.error('[Dictation mistakes]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.listGapFillSections = async (req, res) => {
  try {
    const sections = await listeningService.listGapFillSections();
    res.json({ success: true, sections });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.getWarmUpSectionById = async (req, res) => {
  try {
    const section = await listeningService.getWarmUpSectionById(req.params.id);
    res.json({ success: true, section });
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ success: false, message: err.message });
    console.error('[Listening warm-up]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getGapFillSectionById = async (req, res) => {
  try {
    const section = await listeningService.getGapFillSectionById(req.params.id);
    if (!section) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, section: protectListeningAudio(section, req.user._id) });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.getGapFillGlossary = async (req, res) => {
  try {
    const wordBank = await listeningService.getGapFillGlossary(req.params.id);
    if (!wordBank) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, wordBank });
  } catch (err) {
    console.error('[GapFill glossary]', err);
    res.status(err.status || 500).json({ success: false, message: 'Không tải được nghĩa của từ' });
  }
};

exports.saveGapFillAttempt = async (req, res) => {
  try {
    const { sectionId, sectionTitle, partNumber, answers } = req.body;
    if (!sectionId || !Array.isArray(answers) || !answers.length) {
      return res.status(400).json({ success: false, message: 'Thiếu dữ liệu' });
    }
    const result = await listeningService.saveGapFillAttempt({ sectionId, sectionTitle, partNumber, answers }, req.user._id);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[GapFill save]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── Admin CRUD for practice sections ─────────────────────────────────────
exports.listAdminSections = async (req, res) => {
  try {
    const sections = await listeningService.listAdminSections();
    res.json({ success: true, sections });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

exports.getAdminSection = async (req, res) => {
  try {
    const s = await listeningService.getAdminSection(req.params.id);
    if (!s) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
    res.json({ success: true, section: s });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

exports.createAdminSection = async (req, res) => {
  try {
    const s = await listeningService.createAdminSection(req.body);
    res.json({ success: true, section: s });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
};

exports.updateAdminSection = async (req, res) => {
  try {
    const s = await listeningService.updateAdminSection(req.params.id, req.body);
    res.json({ success: true, section: s });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
};

exports.generateSectionGapFill = async (req, res) => {
  try {
    const result = await listeningService.generateSectionGapFill(req.params.id);
    res.json({ success: true, ...result });
  } catch (err) { res.status(err.status || 500).json({ success: false, message: err.message }); }
};

exports.updateSectionGapFill = async (req, res) => {
  try {
    const { gapFillTemplate, gapFillAnswers, gapFillPublished } = req.body;
    const section = await listeningService.updateSectionGapFill(req.params.id, { gapFillTemplate, gapFillAnswers, gapFillPublished });
    res.json({ success: true, section });
  } catch (err) { res.status(err.status || 500).json({ success: false, message: err.message }); }
};

// Warm-up answer key — teacher/admin only (routes/admin/listening.js).
exports.getSectionWarmUp = async (req, res) => {
  try {
    const warmUp = await listeningService.getSectionWarmUp(req.params.id);
    res.json({ success: true, warmUp });
  } catch (err) { res.status(err.status || err.statusCode || 500).json({ success: false, message: err.message }); }
};

exports.generateSectionWarmUp = async (req, res) => {
  try {
    const result = await listeningService.generateSectionWarmUp(req.params.id, { quality: req.body?.quality === true });
    res.json({ success: true, ...result });
  } catch (err) { res.status(err.status || err.statusCode || 500).json({ success: false, message: err.message }); }
};

exports.updateSectionWarmUp = async (req, res) => {
  try {
    const warmUp = await listeningService.updateSectionWarmUp(req.params.id, req.body);
    res.json({ success: true, warmUp });
  } catch (err) { res.status(err.status || err.statusCode || 500).json({ success: false, message: err.message }); }
};

exports.hideAdminSection = async (req, res) => {
  try {
    await listeningService.hideAdminSection(req.params.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

// PUT /api/admin/listening/sections/bulk-active  { ids: [], isActive: bool }
exports.bulkSetSectionsActive = async (req, res) => {
  try {
    const { ids, isActive } = req.body;
    if (!Array.isArray(ids) || ids.length === 0)
      return res.status(400).json({ success: false, message: 'Thiếu danh sách id' });
    if (typeof isActive !== 'boolean')
      return res.status(400).json({ success: false, message: 'isActive phải là boolean' });
    const r = await listeningService.bulkSetSectionsActive(ids, isActive);
    res.json({ success: true, matched: r.matchedCount, modified: r.modifiedCount });
  } catch (err) { res.status(400).json({ success: false, message: err.message }); }
};

// deleteAdminSectionPermanent throws NotFoundError instead of returning
// null — same reasoning as deleteAdminTestPermanent above.
exports.deleteAdminSectionPermanent = async (req, res) => {
  try {
    await listeningService.deleteAdminSectionPermanent(req.params.id);
    res.json({ success: true, message: 'Đã xóa vĩnh viễn section' });
  } catch (err) { res.status(err.statusCode || 500).json({ success: false, message: err.message }); }
};

exports.uploadSectionAudio = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Không có file audio' });
    const result = await listeningService.uploadSectionAudio(req.params.id, req.file);
    res.json({ success: true, ...result });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
};

// ── Admin – Assemble test from 4 sections ────────────────────────────────
exports.assembleTest = async (req, res) => {
  try {
    const { name } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Tên đề không được để trống' });
    const test = await listeningService.assembleTest(req.body);
    res.json({ success: true, test, message: 'Đã tạo đề Listening từ bài lẻ. Upload audio tại trang Đề Listening.' });
  } catch (err) { res.status(err.status || 500).json({ success: false, message: err.message }); }
};

// ── Student – test list / start / submit ─────────────────────────────────
exports.listStudentTests = async (req, res) => {
  try {
    res.set('Cache-Control', 'private, max-age=120');
    const tests = await listeningService.listStudentTests(req.user._id || req.user.id);
    res.json({ success: true, tests, userPlan: req.user.plan || 'free', planExpiresAt: req.user.planExpiresAt || null });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.startTest = async (req, res) => {
  try {
    const test = await listeningService.startTest(req.params.id, req.user._id || req.user.id, req.body && req.body.mode, req.body && req.body.parts);
    if (!test) return res.status(404).json({ success: false, message: 'Không tìm thấy đề' });
    if (test.partsUnavailable) return res.status(400).json({ success: false, code: 'PARTS_UNAVAILABLE', message: 'Đề này chưa có audio riêng từng section — hãy làm cả bài' });
    res.json({ success: true, test: protectListeningAudio(test, req.user._id) });
  } catch (err) {
    // Test Simulation cooldown after a 5-strike disqualification — same
    // convention mockTest.controller.js's own cooldown handling uses.
    if (err && err.statusCode === 429 && err.cooldownSeconds != null) {
      return res.status(429).json({ success: false, code: 'SIMULATION_COOLDOWN', cooldownSeconds: err.cooldownSeconds, message: err.message });
    }
    console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.submitTest = async (req, res) => {
  try {
    // disqualified: sent right after the proctor voided the attempt — see
    // listeningService.submitTest.
    const result = await listeningService.submitTest(req.params.id, req.body, req.user, { disqualified: req.body.disqualified === true });
    // Also returned when attemptId was given but no longer matches an
    // in-progress attempt (already submitted, or belongs to someone else) —
    // same generic phrasing readingService's equivalent path uses, since
    // it's accurate for both "test not found" and "not in progress".
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy bài thi đang làm' });
    res.json({ success: true, result: protectListeningAudio(result, req.user._id) });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

// ── Student – history ─────────────────────────────────────────────────────
exports.getHistory = async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
    const { attempts, total } = await listeningService.getHistory(req.user._id || req.user.id, limit);
    res.json({ success: true, attempts, total, hasMore: attempts.length < total });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.getCombinedHistory = async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
    const { items, total } = await attemptHistoryService.getListeningHistory(req.user._id, limit);
    res.json({ success: true, items, total, hasMore: items.length < total && limit < 200 }); // 200 = the cap above: past it "Tải thêm" would fetch the same rows
  } catch (err) { console.error('[Listening combined history]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

exports.getHistoryDetail = async (req, res) => {
  try {
    // A teacher/admin opens this exact route from the mock-test monitor's
    // "Xem lại" deep link (MockTests.jsx SkillCell) as THEMSELVES, not the
    // student — scoping strictly by userId there always 404'd. Any other
    // student's attemptId is still just as unguessable (Mongo ObjectId) as
    // before, and teacher/admin already see all student attempt data via
    // the other admin monitoring surfaces.
    const isStaff = ['teacher', 'admin'].includes(req.user.role);
    const { status, result } = await listeningService.getHistoryDetail(req.params.attemptId, isStaff ? null : (req.user._id || req.user.id));
    if (status === 'attempt_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
    if (status === 'test_not_found') return res.status(404).json({ success: false, message: 'Đề thi không tồn tại' });
    // This route is auth-only (no requirePremium) so a lapsed user can
    // still review their own past results — but a user without full access
    // must NOT get (a) a fresh audio token minted (P2) or (b) the answer
    // key (correctAnswer + explanation). Server-side plan check; never
    // trust the client. Scores / band / right-wrong flags stay.
    const full = hasFullAccess(req.user);
    const safe = protectListeningAudio(result, req.user._id, full);
    if (!full) stripReviewAnswerKey(safe);
    res.json({ success: true, result: safe, answerKeyWithheld: !full });
  } catch (err) { console.error('[Listening]', err); res.status(500).json({ success: false, message: 'Lỗi server' }); }
};

// ── Practice attempts ──────────────────────────────────────────────────────
exports.savePractice = async (req, res) => {
  try {
    const { sectionId, sectionTitle, partNumber, answers, timeTaken, clientKey, attemptId, highlights } = req.body;
    const disqualified = req.body.disqualified === true;
    if (!sectionId || !Array.isArray(answers)) {
      return res.status(400).json({ success: false, message: 'Thiếu dữ liệu' });
    }
    const result = await listeningService.savePractice({ sectionId, sectionTitle, partNumber, answers, timeTaken, clientKey, attemptId, highlights, disqualified }, req.user._id);
    if (!result) {
      // null means either "section not found" or — only possible when the
      // request carried a Simulation attemptId — "disqualified/already
      // submitted" (see listeningService.savePractice's update branch).
      if (attemptId) return res.status(409).json({ success: false, message: 'Bài làm này đã bị huỷ hoặc đã nộp trước đó.' });
      return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    }
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Listening practice save]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/listening/practice/start-simulation   body: { sectionId, sectionTitle, partNumber }
exports.startPracticeSimulation = async (req, res) => {
  try {
    const { sectionId, sectionTitle, partNumber } = req.body;
    if (!sectionId) return res.status(400).json({ success: false, message: 'Thiếu sectionId' });
    const result = await listeningService.startPracticeSimulation(sectionId, sectionTitle, partNumber, req.user._id);
    if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy section' });
    res.status(201).json({ success: true, attemptId: result.attemptId });
  } catch (err) {
    if (err && err.statusCode === 429 && err.cooldownSeconds != null) {
      return res.status(429).json({ success: false, code: 'SIMULATION_COOLDOWN', cooldownSeconds: err.cooldownSeconds, message: err.message });
    }
    console.error('[Listening practice start-simulation]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getPracticeHistory = async (req, res) => {
  try {
    const attempts = await listeningService.getPracticeHistory(req.user._id);
    res.json({ success: true, attempts });
  } catch (err) {
    console.error('[Listening practice history]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

exports.getPracticeHistoryDetail = async (req, res) => {
  try {
    // Staff open a student's attempt from admin history (listening.html?practiceReview=).
    const isStaff = ['teacher', 'admin'].includes(req.user.role);
    const result = await listeningService.getPracticeHistoryDetail(req.params.attemptId, isStaff ? null : req.user._id);
    if (!result) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
    // The section backing this attempt was permanently deleted since — the
    // service already auto-resolved any pending review for it (it can never
    // load again); tell the client explicitly so it stops treating this as
    // a generic transient failure (previously silently returned
    // success:true/section:null, which the frontend only surfaced as a
    // dead-end "Không tải được bài" toast with no path forward).
    if (!result.section) {
      return res.status(410).json({ success: false, code: 'CONTENT_REMOVED', message: 'Bài nghe này đã bị gỡ khỏi hệ thống nên không thể xem lại.' });
    }
    // Same as getHistoryDetail — auth-only route, so withhold a fresh
    // audio token from a lapsed user while keeping the rest of the review.
    const safe = protectListeningAudio({ attempt: result.attempt, section: result.section }, req.user._id, hasFullAccess(req.user));
    res.json({ success: true, attempt: safe.attempt, section: safe.section });
  } catch (err) {
    console.error('[Listening practice history detail]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};
