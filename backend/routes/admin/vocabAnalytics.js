'use strict';
// Extracted from backend/routes/admin.js — Vocab Student Analytics section.

const express  = require('express');
const { userSearchFilter } = require('../../utils/userSearch');
const mongoose = require('mongoose');
const auth     = require('../../middleware/auth');
const { teacherOnly, effectiveStreak } = require('./_shared');
const { getVNDay } = require('../../utils/streak');

const VocabBook     = require('../../models/VocabBook');
const VocabActivity = require('../../models/VocabActivity');
const User          = require('../../models/User');

const router = express.Router();

// A malformed student id is "not found", not a CastError → 500.
router.param('userId', (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
  next();
});

// ══════════════════════════════════════════════════
// VOCAB STUDENT ANALYTICS
// ══════════════════════════════════════════════════

/**
 * GET /api/admin/vocab-books/:userId
 * Trả về chi tiết từng sổ từ vựng của 1 học sinh (dùng trong modal).
 */
router.get('/vocab-books/:userId', auth, teacherOnly, async (req, res) => {
  try {
    const books = await VocabBook.find({ userId: req.params.userId })
      .select('name emoji color isDefault levelBook words.status words.lastPracticedAt')
      .sort({ createdAt: 1 })
      .lean();

    const result = books.map(b => ({
      _id:           b._id,
      name:          b.name,
      emoji:         b.emoji,
      color:         b.color,
      isDefault:     b.isDefault,
      levelBook:     b.levelBook || null,
      // IELTS 6+ / 7+: how many of the site's words the student has started
      startedCount:  b.levelBook ? b.words.filter(w => w.lastPracticedAt).length : null,
      totalWords:    b.words.length,
      daThucCount:   b.words.filter(w => w.status === 'da-thuoc').length,
      nhoSoSoCount:  b.words.filter(w => w.status === 'nho-so-so').length,
      chuaThuocCount:b.words.filter(w => w.status === 'chua-thuoc').length,
    }));

    res.json({ success: true, books: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * GET /api/admin/vocab-students
 * Trả về danh sách học sinh kèm tổng thống kê từ vựng.
 * Query: search (string), sort (words-desc|views-desc|recent|name)
 */
router.get('/vocab-students', auth, teacherOnly, async (req, res) => {
  try {
    const { search = '', sort = 'words-desc', page, limit, userId } = req.query;
    // ?userId= scopes to ONE student (StudentDetail) — it used to fetch this
    // whole-roster aggregate and .find() its single row client-side.
    if (userId && !mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ success: false, message: 'userId không hợp lệ' });
    }

    // 1. Lấy tất cả user (không lọc role để admin/teacher cũng thấy – nhưng ưu tiên student)
    // full name in any order, accents optional (utils/userSearch)
    const searchFilter = userSearchFilter(search) || {};

    const users = await User.find({ role: 'student', ...searchFilter, ...(userId && { _id: userId }) })
      .select('username email firstName lastName createdAt learningStreak lastActivityDate shopItems.iceShield previousStreak isBanned studyReminderCount streakHammers')
      .lean();

    const userIds = users.map(u => u._id);

    // 2 & 3. VocabBook and VocabActivity aggregates both only depend on
    // userIds (already resolved above), not on each other — run in parallel.
    const [bookStats, actStats] = await Promise.all([
    // Tổng hợp VocabBook: số sổ + số từ + phân loại trạng thái
    VocabBook.aggregate([
      { $match: { userId: { $in: userIds } } },
      // IELTS 6+ / 7+: only the words the student has practised count
      { $project: { userId: 1, words: { $cond: [
        { $eq: [{ $type: '$levelBook' }, 'string'] },
        { $filter: { input: '$words', as: 'w', cond: { $gt: ['$w.lastPracticedAt', null] } } },
        '$words',
      ] } } },
      {
        $group: {
          _id:          '$userId',
          totalBooks:   { $sum: 1 },
          totalWords:   { $sum: { $size: '$words' } },
          daThuoc:   { $sum: { $size: { $filter: { input: '$words', as: 'w', cond: { $eq: ['$$w.status', 'da-thuoc']   } } } } },
          nhoSoSo:   { $sum: { $size: { $filter: { input: '$words', as: 'w', cond: { $eq: ['$$w.status', 'nho-so-so'] } } } } },
          chuaThuoc: { $sum: { $size: { $filter: { input: '$words', as: 'w', cond: { $eq: ['$$w.status', 'chua-thuoc']} } } } },
        },
      },
    ]),

    // Tổng hợp VocabActivity: tổng view, từ thêm, từ ôn, ngày hoạt động cuối
    VocabActivity.aggregate([
      { $match: { userId: { $in: userIds } } },
      {
        $group: {
          _id:          '$userId',
          totalViews:   { $sum: '$viewCount'    },
          totalAdded:   { $sum: '$wordsAdded'   },
          totalStudied: { $sum: '$wordsStudied' },
          lastActivity: { $max: '$date'         },
          activeDays:   { $sum: { $cond: [{ $gt: ['$viewCount', 0] }, 1, 0] } },
        },
      },
    ])
    ]);

    // 4. Map thành object theo userId
    const bookMap = {};
    bookStats.forEach(s => { bookMap[s._id.toString()] = s; });
    const actMap  = {};
    actStats.forEach(s => { actMap[s._id.toString()] = s; });

    // 5. Ghép kết quả
    let result = users.map(u => {
      const uid = u._id.toString();
      const b   = bookMap[uid]  || {};
      const a   = actMap[uid]   || {};
      return {
        _id:          u._id,
        username:     u.username,
        email:        u.email,
        firstName:    u.firstName,
        lastName:     u.lastName,
        createdAt:    u.createdAt,
        isBanned:     u.isBanned,
        learningStreak: effectiveStreak(u.learningStreak, u.lastActivityDate, u.shopItems && u.shopItems.iceShield),
        previousStreak: u.previousStreak || 0,
        studyReminderCount: u.studyReminderCount || 0,
        streakHammers: u.streakHammers || 0,
        // Vocab book stats
        totalBooks:   b.totalBooks  || 0,
        totalWords:   b.totalWords  || 0,
        daThuoc:      b.daThuoc     || 0,
        nhoSoSo:      b.nhoSoSo     || 0,
        chuaThuoc:    b.chuaThuoc   || 0,
        // Activity stats
        totalViews:   a.totalViews  || 0,
        totalAdded:   a.totalAdded  || 0,
        totalStudied: a.totalStudied || 0,
        activeDays:   a.activeDays  || 0,
        lastVocabActivity: a.lastActivity || null,
      };
    });

    // 6. Sắp xếp
    const displayName = u => [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username || '';
    const sortFns = {
      'words-desc':  (a, b) => b.totalWords - a.totalWords,
      'views-desc':  (a, b) => b.totalViews - a.totalViews,
      'streak-desc': (a, b) => (b.learningStreak || 0) - (a.learningStreak || 0),
      'recent':      (a, b) => {
        const da = a.lastVocabActivity ? new Date(a.lastVocabActivity) : new Date(0);
        const db = b.lastVocabActivity ? new Date(b.lastVocabActivity) : new Date(0);
        return db - da;
      },
      // Was comparing `username` — the admin UI's "Tên A → Z" shows the
      // composed first+last name (falling back to username), so this needs
      // to match what's actually displayed.
      'name': (a, b) => displayName(a).localeCompare(displayName(b), 'vi', { numeric: true }),
    };
    result.sort(sortFns[sort] || sortFns['words-desc']);

    // Pagination is opt-in (page/limit both provided) so the existing
    // full-list caller (VocabActivity.jsx, which computes summary stat
    // cards from the whole list) is unaffected. Sliced post-sort since
    // sort keys (totalWords/totalViews) are computed after the join and
    // aren't stored fields the DB can paginate on directly.
    const pageNum  = parseInt(page);
    const limitNum = parseInt(limit);
    if (pageNum > 0 && limitNum > 0) {
      const total = result.length;
      const start = (pageNum - 1) * limitNum;
      const paged = result.slice(start, start + limitNum);
      // Summary stat cards must reflect the whole (search-filtered) set, not
      // just this page — compute them here so the paginated caller doesn't
      // need the full list.
      const totals = {
        activeCount:  result.filter(s => s.totalWords > 0).length,
        totalWords:   result.reduce((n, s) => n + s.totalWords, 0),
        totalViews:   result.reduce((n, s) => n + s.totalViews, 0),
        totalStudied: result.reduce((n, s) => n + s.totalStudied, 0),
      };
      return res.json({ success: true, students: paged, total, totals, page: pageNum, totalPages: Math.max(1, Math.ceil(total / limitNum)) });
    }

    res.json({ success: true, students: result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * POST /api/admin/vocab-students/:userId/reset-streak
 * Xóa (zero) streak hiện tại của học sinh, đồng thời lưu giá trị cũ vào
 * previousStreak/streakLostAt để "Phục hồi streak" có thể hoàn tác — cùng
 * cơ chế snapshot mà resetIfStale()/useHammerToRestore() (User.js) đã dùng
 * cho việc mất streak tự nhiên, chỉ khác là admin bấm tay thay vì tự động.
 */
router.post('/vocab-students/:userId/reset-streak', auth, teacherOnly, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('learningStreak previousStreak streakLostAt');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
    if (user.learningStreak > 0) {
      user.previousStreak = user.learningStreak;
      user.learningStreak = 0;
      user.streakLostAt = getVNDay(new Date());
      await user.save();
    }
    res.json({ success: true, learningStreak: user.learningStreak, previousStreak: user.previousStreak });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * POST /api/admin/vocab-students/:userId/restore-streak
 * Khôi phục streak từ snapshot previousStreak — giống useHammerToRestore()
 * nhưng không tốn búa và không giới hạn cửa sổ 3 ngày (chủ động của admin,
 * ví dụ khi lỗi hệ thống làm mất streak oan hoặc vừa "Xóa streak" nhầm).
 */
router.post('/vocab-students/:userId/restore-streak', auth, teacherOnly, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('learningStreak previousStreak streakLostAt lastActivityDate');
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
    if (!user.previousStreak || user.previousStreak <= 0) {
      return res.status(400).json({ success: false, message: 'Không có streak nào để khôi phục' });
    }
    user.learningStreak = user.previousStreak;
    user.previousStreak = 0;
    user.streakLostAt = null;
    user.lastActivityDate = getVNDay(new Date());
    await user.save();
    res.json({ success: true, learningStreak: user.learningStreak });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

/**
 * GET /api/admin/vocab-activity/:userId
 * Chi tiết hoạt động từ vựng của 1 học sinh, phân theo ngày/tháng/năm.
 * Query: view=day|month|year, year=YYYY, month=MM (1-12)
 */
router.get('/vocab-activity/:userId', auth, teacherOnly, async (req, res) => {
  try {
    const { view = 'day', year, month } = req.query;
    const userId  = req.params.userId;

    const uid = new mongoose.Types.ObjectId(userId);

    let pipeline = [];
    let labels   = [];

    if (view === 'day') {
      // Hiển thị từng ngày trong tháng được chọn
      const y = parseInt(year)  || new Date().getUTCFullYear();
      const m = parseInt(month) || (new Date().getUTCMonth() + 1); // 1-12
      const from = new Date(Date.UTC(y, m - 1, 1));
      const to   = new Date(Date.UTC(y, m, 1));

      pipeline = [
        { $match: { userId: uid, date: { $gte: from, $lt: to } } },
        {
          $group: {
            _id:          { $dayOfMonth: '$date' },
            viewCount:    { $sum: '$viewCount'    },
            wordsAdded:   { $sum: '$wordsAdded'   },
            wordsStudied: { $sum: '$wordsStudied' },
          },
        },
        { $sort: { '_id': 1 } },
      ];

      // Số ngày trong tháng
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let d = 1; d <= daysInMonth; d++) labels.push(String(d));

    } else if (view === 'month') {
      // Hiển thị từng tháng trong năm được chọn
      const y    = parseInt(year) || new Date().getUTCFullYear();
      const from = new Date(Date.UTC(y, 0, 1));
      const to   = new Date(Date.UTC(y + 1, 0, 1));

      pipeline = [
        { $match: { userId: uid, date: { $gte: from, $lt: to } } },
        {
          $group: {
            _id:          { $month: '$date' },
            viewCount:    { $sum: '$viewCount'    },
            wordsAdded:   { $sum: '$wordsAdded'   },
            wordsStudied: { $sum: '$wordsStudied' },
          },
        },
        { $sort: { '_id': 1 } },
      ];

      labels = ['T1','T2','T3','T4','T5','T6','T7','T8','T9','T10','T11','T12'];

    } else {
      // Hiển thị từng năm (tất cả dữ liệu)
      pipeline = [
        { $match: { userId: uid } },
        {
          $group: {
            _id:          { $year: '$date' },
            viewCount:    { $sum: '$viewCount'    },
            wordsAdded:   { $sum: '$wordsAdded'   },
            wordsStudied: { $sum: '$wordsStudied' },
          },
        },
        { $sort: { '_id': 1 } },
      ];
    }

    const raw = await VocabActivity.aggregate(pipeline);

    // Chuyển thành mảng đủ cho mọi slot (ngày/tháng/năm)
    let data;
    if (view === 'day') {
      const map = {};
      raw.forEach(r => { map[r._id] = r; });
      data = labels.map((lbl, i) => {
        const r = map[i + 1] || {};
        return { label: lbl, viewCount: r.viewCount || 0, wordsAdded: r.wordsAdded || 0, wordsStudied: r.wordsStudied || 0 };
      });
    } else if (view === 'month') {
      const map = {};
      raw.forEach(r => { map[r._id] = r; });
      data = labels.map((lbl, i) => {
        const r = map[i + 1] || {};
        return { label: lbl, viewCount: r.viewCount || 0, wordsAdded: r.wordsAdded || 0, wordsStudied: r.wordsStudied || 0 };
      });
    } else {
      data = raw.map(r => ({
        label: String(r._id), viewCount: r.viewCount || 0, wordsAdded: r.wordsAdded || 0, wordsStudied: r.wordsStudied || 0,
      }));
    }

    res.json({ success: true, view, data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
