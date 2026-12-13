const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const vocabBookController = require('../controllers/vocabBook.controller');

// Free for every user (2026-12-06 plan model, backend/utils/plan.js): only
// the Reading/Listening/Writing/Speaking areas and Full Mock Test lock after
// the 3-day trial, so this route has no requirePremium.

// A malformed :id / :wordId used to reach Mongoose as a CastError → 500
// "Lỗi server"; it is simply a book / word that doesn't exist.
const mongoose = require('mongoose');
for (const p of ['id', 'wordId', 'bookId']) {
  router.param(p, (req, res, next, value) => (mongoose.isValidObjectId(value)
    ? next()
    : res.status(404).json({ success: false, message: 'Không tìm thấy' })));
}

// GET /api/vocabbook/  – lấy tất cả sổ của user (kèm số từ)
router.get('/', auth, vocabBookController.listBooks);

// PUT /api/vocabbook/reorder  – lưu thứ tự sổ sau khi kéo thả
router.put('/reorder', auth, vocabBookController.reorderBooks);

// POST /api/vocabbook/practice-complete
router.post('/practice-complete', auth, vocabBookController.completePractice);

// POST /api/vocabbook/practice-results  – kết quả luyện tập gửi theo lô ngay
// trong lúc học ({ sid, results: [{ bookId, wordId, correct }] }) — phiên bỏ
// dở giữa chừng vẫn được tính cho bài tập "học N từ". Above /:id.
router.post('/practice-results', auth, vocabBookController.recordPracticeResults);

// GET /api/vocabbook/review/due  – từ cần ôn tập hôm nay (spaced repetition)
// — must stay above /:id, same reason as /reorder and /practice-complete.
router.get('/review/due', auth, vocabBookController.getDueWords);

// GET /api/vocabbook/stats  – tổng số từ/đã thuộc/cần ôn/yếu trên TẤT CẢ sổ
// — must stay above /:id, same reason as /reorder and /review/due.
router.get('/stats', auth, vocabBookController.getVocabStats);

// GET /api/vocabbook/weak  – top N từ yếu (wrongCount>=3) trên TẤT CẢ sổ,
// dùng cho Weakness card + tile "Từ yếu" trên dashboard — must stay above /:id.
router.get('/weak', auth, vocabBookController.getWeakWords);

// GET /api/vocabbook/daily-goal  – số từ cần học hôm nay (theo band mục tiêu)
// + đã học bao nhiêu. Cho MỌI học sinh (kể cả free) — nudge nhắc mỗi lần
// truy cập. Above /:id.
router.get('/daily-goal', auth, vocabBookController.getDailyGoal);

// 📅 Học từ vựng bắt buộc — phiên học mỗi ngày trên sổ IELTS theo band
// mục tiêu (services/vocabDailyService.js). Câu hỏi được tạo + chấm trên
// server. /daily/gate mở cho mọi tài khoản (trang khóa / menu cần biết).
// Above /:id.
router.get('/daily/gate', auth, vocabBookController.dailyGate);
router.get('/daily/status', auth, vocabBookController.dailyStatus);
router.post('/daily/start', auth, vocabBookController.dailyStart);
router.post('/daily/skip', auth, vocabBookController.dailySkip);
router.get('/daily/session/:id', auth, vocabBookController.dailySession);
router.post('/daily/session/:id/seen', auth, vocabBookController.dailySeen);
router.post('/daily/session/:id/answer', auth, vocabBookController.dailyAnswer);
router.get('/daily/word/:bookId/:wordId', auth, vocabBookController.dailyWord);

// GET /api/vocabbook/:id  – lấy chi tiết 1 sổ (có words)
router.get('/:id', auth, vocabBookController.getBook);

// POST /api/vocabbook/  – tạo sổ mới
router.post('/', auth, vocabBookController.createBook);

// PUT /api/vocabbook/:id  – đổi tên / emoji / màu sổ
router.put('/:id', auth, vocabBookController.updateBook);

// POST /api/vocabbook/:id/merge  – gộp nhiều sổ vào sổ này
router.post('/:id/merge', auth, vocabBookController.mergeBooks);

// POST /api/vocabbook/:id/move-words  – chuyển toàn bộ từ của sổ này sang sổ { destId }
router.post('/:id/move-words', auth, vocabBookController.moveAllWords);

// DELETE /api/vocabbook/:id  – xoá sổ (không xoá sổ default)
router.delete('/:id', auth, vocabBookController.deleteBook);

// POST /api/vocabbook/:id/words  – thêm từ vào sổ
router.post('/:id/words', auth, vocabBookController.addWord);

// PATCH /api/vocabbook/:id/words/:wordId  – cập nhật trạng thái / ghi chú / nội dung từ
router.patch('/:id/words/:wordId', auth, vocabBookController.updateWord);

// POST /api/vocabbook/:id/words/:wordId/practice-result  – ghi nhận 1 câu trả
// lời đúng/sai từ bất kỳ chế độ luyện tập nào (Flashcard/Quiz/Listen/
// Translate/Mixed/Review-due) — SRS box + status được server tính lại từ
// bằng chứng thật, không phải client tự báo "đã thuộc".
router.post('/:id/words/:wordId/practice-result', auth, vocabBookController.recordPracticeResult);

// DELETE /api/vocabbook/:id/words/:wordId  – xoá 1 từ
router.delete('/:id/words/:wordId', auth, vocabBookController.deleteWord);

// POST /api/vocabbook/:id/words/bulk  – thêm nhiều từ cùng lúc
router.post('/:id/words/bulk', auth, vocabBookController.bulkAddWords);

// PATCH /api/vocabbook/:id/words  – đổi trạng thái nhiều từ cùng lúc
router.patch('/:id/words', auth, vocabBookController.bulkUpdateStatus);

// DELETE /api/vocabbook/:id/words  – xoá nhiều từ cùng lúc
router.delete('/:id/words', auth, vocabBookController.deleteWords);

module.exports = router;
