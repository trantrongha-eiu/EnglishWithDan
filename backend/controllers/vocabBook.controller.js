'use strict';

const mongoose = require('mongoose');
const vocabBookService = require('../services/vocabBookService');
const streakBonusService = require('../services/streakBonusService');
const vocabDailyService = require('../services/vocabDailyService');

function guard(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      console.error('[VocabBook] error:', err);
      res.status(500).json({ success: false, message: 'Lỗi server' });
    }
  };
}

// Level books (utils/levelVocabBooks.js): the word list is the site's
const LEVEL_LOCK_MSG = 'Các sổ IELTS 0–4.0 / 4–6+ / 6–7+ là sổ cố định của hệ thống — không thêm, sửa, xoá hay chuyển từ được. Bạn chỉ cần học phiên mỗi ngày, hệ thống tự chấm mức độ nhớ của từng từ.';
const isLevelLocked = (r) => !!r && (r.status === 'level_book' || r.status2 === 'level_book');
const levelLocked = (res) => res.status(403).json({ success: false, levelBook: true, message: LEVEL_LOCK_MSG });
const RESERVED_NAME_MSG = 'Tên này dành cho các sổ mặc định (Sổ Reading, Listening, Writing, Speaking, Tổng hợp, IELTS 0–4.0 / 4–6+ / 6–7+) — hãy đặt tên khác';

exports.listBooks = guard(async (req, res) => {
  const [books, daily] = await Promise.all([
    vocabBookService.listBooks(req.user),
    // which IELTS book is the daily one: the class's (required) or the one
    // the target band suggests (self-study) — the sidebar tags it
    vocabDailyService.assignedFor(req.user).catch(() => null),
  ]);
  if (daily) {
    for (const b of books) {
      if (b.levelBook !== daily.key) continue;
      b.dailyBook = daily.fromClass ? 'class' : 'suggested';
      if (daily.className) b.dailyClassName = daily.className;
    }
  }
  res.json({ success: true, books });
});

exports.reorderBooks = guard(async (req, res) => {
  const { order } = req.body;
  if (!Array.isArray(order)) return res.status(400).json({ success: false, message: 'Invalid order' });
  await vocabBookService.reorderBooks(req.user._id, order);
  res.json({ success: true });
});

exports.completePractice = guard(async (req, res) => {
  const { wordsAnswered = 0, correctAnswered = 0, unitId = null, unitType = null, sessionId = null } = req.body;
  // Must be a plain string (not e.g. a Mongo query-operator object) — it's
  // used as an exact-match filter value in vocabBookService.
  const safeSessionId = typeof sessionId === 'string' && sessionId ? sessionId.slice(0, 100) : null;
  // Counts come from the client: coerce to sane integers (a string or NaN
  // used to slip past the "< 5" check and into the streak maths), never more
  // correct than answered. A bad unitId used to throw a CastError → 500.
  const toCount = (v) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, vocabBookService.MAX_WORDS_PER_BOOK) : 0; };
  const words = toCount(wordsAnswered);
  const correct = Math.min(toCount(correctAnswered), words);
  const safeUnitId = unitId && mongoose.isValidObjectId(unitId) ? unitId : null;
  const safeUnitType = unitType === 'paraphrase' ? 'paraphrase' : null;
  const result = await vocabBookService.completePractice(req.user, { wordsAnswered: words, correctAnswered: correct, unitId: safeUnitId, unitType: safeUnitType, sessionId: safeSessionId });
  if (result.status === 'not_student') return res.json({ success: true });
  if (result.status === 'too_few') return res.json({ success: false, message: 'Cần ít nhất 5 từ để tính streak' });
  res.json({
    success: true,
    streak: result.streak,
    bonusApplied: result.bonusApplied,
    hammerEarned: result.hammerEarned,
    streakHammers: result.streakHammers,
    newlyUnlocked: result.newlyUnlocked,
  });
});

exports.getDueWords = guard(async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const words = await vocabBookService.getDueWords(req.user._id, limit);
  res.json({ success: true, words });
});

exports.getVocabStats = guard(async (req, res) => {
  const stats = await vocabBookService.getVocabStats(req.user._id);
  res.json({ success: true, stats });
});

// GET /api/vocabbook/daily-goal — today's vocab word target (scales with
// the student's IELTS target band) + how many they've done so far. Powers
// the "học đủ N từ hôm nay" nudge shown on every page load. Free students
// included — the reminder is universal.
exports.getDailyGoal = guard(async (req, res) => {
  const targetBand = req.user.targetBand || null;
  const target = streakBonusService.dailyWordTargetForBand(targetBand);
  const [studied, dueForReview] = await Promise.all([
    streakBonusService.vocabStudiedToday(req.user._id),
    vocabBookService.countDueWords(req.user._id),
  ]);
  res.json({
    success: true,
    target,
    studied,
    remaining: Math.max(0, target - studied),
    met: studied >= target,
    targetBand,
    // MochiMochi-style "giờ vàng": words whose SRS nextReviewAt has come up
    // (or never reviewed). The frontend gates the "Ôn ngay" action on
    // premium since the review quiz is a full-access feature.
    dueForReview,
  });
});

exports.getWeakWords = guard(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const words = await vocabBookService.getWeakWords(req.user._id, limit);
  res.json({ success: true, words });
});

// POST /practice-results { sid, results: [{ bookId, wordId, correct, sid? }] }
exports.recordPracticeResults = guard(async (req, res) => {
  const { results, sid } = req.body || {};
  if (!Array.isArray(results) || !results.length) return res.status(400).json({ success: false, message: 'Thiếu kết quả luyện tập' });
  const out = await vocabBookService.recordPracticeResults(
    req.user._id,
    results.map((r) => ({ bookId: r && r.bookId, wordId: r && r.wordId, correct: !!(r && r.correct === true), sid: r && r.sid })),
    typeof sid === 'string' && sid ? sid.slice(0, 64) : null,
  );
  res.json({
    success: true, recorded: out.recorded, skipped: out.skipped, newlyUnlocked: out.newlyUnlocked,
    words: out.words.map(({ bookId, word }) => ({
      bookId, _id: word._id, status: word.status, srsBox: word.srsBox, nextReviewAt: word.nextReviewAt,
      lastReviewedAt: word.lastReviewedAt, wrongCount: word.wrongCount, correctCount: word.correctCount,
      lastPracticedAt: word.lastPracticedAt, lastPracticeCorrect: word.lastPracticeCorrect,
    })),
  });
});

exports.recordPracticeResult = guard(async (req, res) => {
  const correct = req.body.correct === true;
  const sid = typeof req.body.sid === 'string' && req.body.sid ? req.body.sid.slice(0, 64) : null;
  const result = await vocabBookService.recordPracticeResult(req.params.id, req.params.wordId, req.user._id, correct, sid);
  if (result.status2 === 'book_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  if (result.status2 === 'word_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy từ' });
  res.json({ success: true, word: result.word, newlyUnlocked: result.newlyUnlocked });
});

exports.getBook = guard(async (req, res) => {
  const book = await vocabBookService.getBook(req.params.id, req.user._id);
  if (!book) return res.status(404).json({ success: false, message: 'Không tìm thấy sổ' });
  res.json({ success: true, book });
});

exports.createBook = guard(async (req, res) => {
  const { name, emoji = '📘', color = '#3d8bff' } = req.body;
  if (!name?.trim()) {
    return res.status(400).json({ success: false, message: 'Tên sổ không được để trống' });
  }
  const result = await vocabBookService.createBook(req.user._id, { name, emoji, color });
  if (result.status === 'empty_name') {
    return res.status(400).json({ success: false, message: 'Tên sổ không được để trống' });
  }
  if (result.status === 'reserved_name') {
    return res.status(400).json({ success: false, message: RESERVED_NAME_MSG });
  }
  if (result.status === 'limit_reached') {
    return res.status(400).json({ success: false, message: `Bạn đã có đủ ${result.max} sổ (tối đa ${result.max}). Hãy gộp hoặc xoá bớt một sổ tự tạo trước.` });
  }
  res.status(201).json({ success: true, book: result.book });
});

exports.moveAllWords = guard(async (req, res) => {
  const { destId } = req.body || {};
  if (!destId || !mongoose.isValidObjectId(destId) || !mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ success: false, message: 'Chưa chọn sổ đích' });
  }
  const result = await vocabBookService.moveAllWords(req.params.id, destId, req.user._id);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'same_book') return res.status(400).json({ success: false, message: 'Sổ đích phải khác sổ hiện tại' });
  if (result.status === 'source_not_found' || result.status === 'dest_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy sổ' });
  if (result.status === 'empty') return res.status(400).json({ success: false, message: 'Sổ này chưa có từ nào để chuyển' });
  if (result.status === 'dest_full') return res.status(400).json({ success: false, message: `Sổ đích đã đầy (${vocabBookService.MAX_WORDS_PER_BOOK} từ) — không chuyển được từ nào` });
  const parts = [`Đã chuyển ${result.movedCount} từ từ "${result.sourceName}" sang "${result.destName}"`];
  if (result.duplicateCount) parts.push(`${result.duplicateCount} từ đã có sẵn trong sổ đích`);
  if (result.skippedLimit) parts.push(`${result.skippedLimit} từ còn lại vì sổ đích đã đủ ${vocabBookService.MAX_WORDS_PER_BOOK} từ`);
  res.json({ success: true, ...result, message: parts.join(' · ') });
});

exports.updateBook = guard(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy sổ' });
  // same clean-up as createBook: a non-string name used to throw (500), and a
  // rename had no length cap nor colour check
  const b = req.body || {};
  const fields = {
    name: typeof b.name === 'string' ? b.name.trim().slice(0, 40) : undefined,
    emoji: typeof b.emoji === 'string' && b.emoji.trim() ? b.emoji.trim().slice(0, 8) : undefined,
    color: typeof b.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(b.color) ? b.color : undefined,
  };
  const book = await vocabBookService.updateBook(req.params.id, req.user._id, fields);
  if (!book) return res.status(404).json({ success: false, message: 'Không tìm thấy sổ' });
  if (isLevelLocked(book)) return res.status(403).json({ success: false, levelBook: true, message: 'Các sổ IELTS 0–4.0 / 4–6+ / 6–7+ là sổ cố định — không đổi tên hay biểu tượng được.' });
  if (book.status === 'default_rename') return res.status(400).json({ success: false, message: 'Không thể đổi tên sổ mặc định' });
  if (book.status === 'reserved_name') return res.status(400).json({ success: false, message: RESERVED_NAME_MSG });
  res.json({ success: true, book });
});

exports.mergeBooks = guard(async (req, res) => {
  const { sourceIds } = req.body || {};
  // a string / object here used to throw (sourceIds.filter) and a malformed id
  // hit a CastError — both a 500
  if (!Array.isArray(sourceIds) || !sourceIds.length) {
    return res.status(400).json({ success: false, message: 'Chưa chọn sổ nào để gộp' });
  }
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy sổ đích' });
  const validIds = sourceIds.filter((id) => typeof id === 'string' && mongoose.isValidObjectId(id)).slice(0, 50);
  if (!validIds.length) return res.status(400).json({ success: false, message: 'Không có sổ hợp lệ để gộp' });
  const result = await vocabBookService.mergeBooks(req.params.id, req.user._id, validIds);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'dest_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy sổ đích' });
  if (result.status === 'no_valid_sources') return res.status(400).json({ success: false, message: 'Không có sổ hợp lệ để gộp' });
  const parts = [`Đã gộp ${result.addedCount} từ vào "${result.book.name}"`];
  if (result.skippedLimit) {
    parts.push(`${result.skippedLimit} từ chưa chuyển được vì sổ đích đã đủ ${vocabBookService.MAX_WORDS_PER_BOOK} từ — ${result.keptBooks} sổ nguồn được giữ lại với các từ đó`);
  }
  res.json({
    success: true, addedCount: result.addedCount, mergedCount: result.mergedCount, book: result.book,
    skippedLimit: result.skippedLimit || 0, keptBooks: result.keptBooks || 0, message: parts.join(' · '),
  });
});

exports.deleteBook = guard(async (req, res) => {
  const result = await vocabBookService.deleteBook(req.params.id, req.user._id);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  if (result.status === 'is_default') return res.status(400).json({ success: false, message: 'Không thể xoá sổ mặc định' });
  res.json({ success: true });
});

exports.addWord = guard(async (req, res) => {
  const { word } = req.body;
  if (!word?.trim()) {
    return res.status(400).json({ success: false, message: 'Thiếu từ vựng' });
  }
  const result = await vocabBookService.addWord(req.params.id, req.user, req.body);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy sổ' });
  if (result.status === 'limit_reached') {
    return res.status(400).json({ success: false, message: `Sổ "${result.bookName}" đã đạt giới hạn ${vocabBookService.MAX_WORDS_PER_BOOK} từ. Hãy chuyển sang sổ khác hoặc xóa bớt từ cũ.` });
  }
  if (result.status === 'duplicate') return res.json({ success: false, message: `"${word}" đã có trong sổ này` });
  res.status(201).json({ success: true, message: `Đã lưu "${word}" vào "${result.bookName}"`, word: result.word });
});

exports.updateWord = guard(async (req, res) => {
  const result = await vocabBookService.updateWord(req.params.id, req.params.wordId, req.user._id, req.user, req.body);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status2 === 'book_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  if (result.status2 === 'word_not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy từ' });
  if (result.status2 === 'duplicate') return res.status(409).json({ success: false, message: 'Từ này đã có trong sổ' });
  res.json({ success: true, word: result.word, newlyUnlocked: result.newlyUnlocked });
});

exports.deleteWord = guard(async (req, res) => {
  const result = await vocabBookService.deleteWord(req.params.id, req.params.wordId, req.user._id);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  res.json({ success: true });
});

exports.bulkAddWords = guard(async (req, res) => {
  const { words } = req.body;
  if (!Array.isArray(words) || !words.length) {
    return res.status(400).json({ success: false, message: 'Danh sách từ không hợp lệ' });
  }
  const result = await vocabBookService.bulkAddWords(req.params.id, req.user, words);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy sổ' });

  const parts = [`Đã thêm ${result.addedCount} từ`];
  if (result.skippedDup > 0) parts.push(`${result.skippedDup} từ trùng`);
  if (result.skippedLimit > 0) parts.push(`${result.skippedLimit} từ vượt giới hạn ${vocabBookService.MAX_WORDS_PER_BOOK}`);
  res.json({ success: true, addedCount: result.addedCount, skippedDup: result.skippedDup, skippedLimit: result.skippedLimit, message: parts.join(' · ') });
});

const WORD_STATUSES = new Set(['chua-thuoc', 'nho-so-so', 'da-thuoc']);

exports.bulkUpdateStatus = guard(async (req, res) => {
  const { wordIds, status } = req.body;
  if (!WORD_STATUSES.has(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái không hợp lệ' });
  }
  if (!Array.isArray(wordIds) || !wordIds.length || wordIds.length > 1000 || wordIds.some(id => typeof id !== 'string')) {
    return res.status(400).json({ success: false, message: 'wordIds phải là một mảng chuỗi ID' });
  }
  const result = await vocabBookService.bulkUpdateStatus(req.params.id, req.user._id, wordIds, status);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  res.json({ success: true, updated: result.updated, newlyUnlocked: result.newlyUnlocked });
});

exports.deleteWords = guard(async (req, res) => {
  // wordIds:null (not just undefined) used to reach vocabBookService's
  // wordIds.includes(...) filter and throw — the `= []` default only ever
  // fires for undefined, not an explicit null (audit finding BUG-019). Any
  // non-array, or an array with a non-string entry, is rejected the same
  // way; an array containing a malformed/non-ObjectId string is left alone
  // — the filter below just won't match it against any real word, a
  // harmless no-op, not a crash risk.
  const { wordIds } = req.body;
  if (wordIds !== undefined && (!Array.isArray(wordIds) || wordIds.some(id => typeof id !== 'string'))) {
    return res.status(400).json({ success: false, message: 'wordIds phải là một mảng chuỗi ID' });
  }
  const safeWordIds = wordIds || [];
  const result = await vocabBookService.deleteWords(req.params.id, req.user._id, safeWordIds);
  if (isLevelLocked(result)) return levelLocked(res);
  if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Không tìm thấy' });
  res.json({ success: true, message: `Đã xoá ${safeWordIds.length} từ` });
});

// ── 📅 Học từ vựng bắt buộc (services/vocabDailyService.js) ──
const DAILY_ERRORS = {
  not_found:    [404, 'Không tìm thấy phiên học'],
  closed:       [409, 'Phiên học này đã kết thúc'],
  expired:      [409, 'Phiên học của ngày hôm trước đã đóng — bắt đầu phiên mới nhé'],
  review_first: [409, 'Hãy ôn lại các từ sai của phiên trước trước đã'],
  learn_first:  [409, 'Hãy học từ mới này trước khi làm bài kiểm tra'],
  test_first:   [409, 'Làm xong bài kiểm tra từ mới trước, rồi mới làm lại các câu sai'],
  bad_choice:   [400, 'Câu trả lời không hợp lệ'],
  no_book:      [404, 'Không tìm thấy sổ từ vựng'],
  not_locked:   [409, 'Hiện không có phiên từ vựng nào đang khóa bài — không cần bỏ qua'],
  skip_used:    [409, 'Hôm nay bạn đã dùng lượt bỏ qua rồi — học phiên từ vựng để mở lại các bài nhé'],
};
const dailyError = (res, status) => {
  const [code, message] = DAILY_ERRORS[status] || [400, 'Không thực hiện được'];
  return res.status(code).json({ success: false, code: status, message });
};

// GET /daily/gate — light check for the page guards / nav lock icons
exports.dailyGate = guard(async (req, res) => {
  const gate = await vocabDailyService.gateFor(req.user);
  res.json({
    success: true, locked: !!gate.locked, required: !!gate.required, completed: gate.completed || 0, need: gate.need || 0,
    nextSessionAt: gate.nextSessionAt || null, book: gate.key || null,
    skippedUntil: gate.skippedUntil || null, canSkip: !!(gate.locked && gate.canSkip), skipUsedToday: !!gate.skipUsedToday, skipHours: vocabDailyService.SKIP_MS / 3600e3,
  });
});

// POST /daily/skip — "Bỏ qua phiên này": once per VN day, opens the locked
// pages for 3 h (the session stays owed)
exports.dailySkip = guard(async (req, res) => {
  const r = await vocabDailyService.skip(req.user);
  if (r.status === 'ok' || r.status === 'skipping') return res.json({ success: true, until: r.until, hours: vocabDailyService.SKIP_MS / 3600e3 });
  return dailyError(res, r.status);
});

exports.dailyStatus = guard(async (req, res) => {
  res.json({ success: true, ...(await vocabDailyService.status(req.user)) });
});

// POST /daily/start { book?: 'ielts4'|'ielts6'|'ielts7', extra?: bool }
exports.dailyStart = guard(async (req, res) => {
  const { book, extra } = req.body || {};
  const r = await vocabDailyService.start(req.user, { book: typeof book === 'string' ? book : undefined, extra: extra === true });
  if (r.status === 'ok') return res.json({ success: true, session: r.session });
  if (r.status === 'wait' || r.status === 'done_today') return res.json({ success: true, session: null, ...r });
  return dailyError(res, r.status);
});

exports.dailySession = guard(async (req, res) => {
  const session = await vocabDailyService.getSession(req.user, req.params.id);
  if (!session) return dailyError(res, 'not_found');
  res.json({ success: true, session });
});

// POST /daily/session/:id/seen { wordIds: [...] }
exports.dailySeen = guard(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return dailyError(res, 'not_found');
  const r = await vocabDailyService.markSeen(req.user, req.params.id, (req.body || {}).wordIds);
  if (r.status !== 'ok') return dailyError(res, r.status);
  res.json({ success: true, ...r });
});

// POST /daily/session/:id/answer { qid, choice } | { qid, text } — graded here
exports.dailyAnswer = guard(async (req, res) => {
  const { qid, choice, text } = req.body || {};
  const r = await vocabDailyService.answer(req.user, req.params.id, { qid, choice, text });
  if (r.status !== 'ok') return dailyError(res, r.status);
  // a finished session counts for the streak / vocab activity, from the
  // server's own numbers
  if (r.completed && !r.repeat) {
    const answered = r.session.counts.answered;
    r.practice = await vocabBookService.completePractice(req.user, {
      wordsAnswered: Math.max(1, answered), correctAnswered: r.session.counts.correct, sessionId: String(r.session._id),
      dayDone: !!r.session.counted,
    }).catch(() => null);
  }
  res.json({ success: true, ...r, status: undefined });
});

exports.dailyWord = guard(async (req, res) => {
  const r = await vocabDailyService.wordHistory(req.user, req.params.bookId, req.params.wordId);
  if (!r) return dailyError(res, 'not_found');
  res.json({ success: true, ...r });
});
