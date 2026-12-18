'use strict';

// "Nghĩa tự sửa" — meanings students typed themselves in the dictionary popup
// ("Nghĩa của bạn", models/DictMyMeaning.js), for teachers to read: spot
// wrong meanings, see which words students struggle with. Read-only.
// Admin: Theo dõi luyện tập ?tab=meanings + StudentDetail "Từ vựng" tab.

const express  = require('express');
const mongoose = require('mongoose');
const auth     = require('../../middleware/auth');
const { teacherOnly } = require('./_shared');
const SearchMatch = require('../../utils/searchMatch');
const { userIdsMatching } = require('../../utils/userSearch');
const DictMyMeaning = require('../../models/DictMyMeaning');
const User = require('../../models/User');

const router = express.Router();

/**
 * GET /api/admin/dict-my-meanings
 * Query: userId (one student), search (word / meaning), student (name),
 *        page, limit (≤ 100). Newest edit first.
 * → { rows: [{ _id, word, meaning, updatedAt, user }], total, students }
 *   students = how many students have at least one row matching the filter.
 */
router.get('/dict-my-meanings', auth, teacherOnly, async (req, res) => {
  try {
    const { userId, search = '', student = '' } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

    const filter = {};
    if (userId) {
      if (!mongoose.isValidObjectId(userId)) {
        return res.status(400).json({ success: false, message: 'userId không hợp lệ' });
      }
      filter.userId = new mongoose.Types.ObjectId(String(userId));
    } else if (String(student).trim()) {
      const ids = await userIdsMatching(String(student), { extra: { role: 'student' } });
      filter.userId = { $in: ids || [] };
    }
    Object.assign(filter, SearchMatch.mongoFilter(String(search), ['word', 'meaning']) || {});

    const [rows, total, studentIds] = await Promise.all([
      DictMyMeaning.find(filter).sort({ updatedAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit)
        .select('userId word meaning updatedAt').lean(),
      DictMyMeaning.countDocuments(filter),
      DictMyMeaning.distinct('userId', filter),
    ]);

    const users = await User.find({ _id: { $in: [...new Set(rows.map(r => String(r.userId)))] } })
      .select('username firstName lastName avatar').lean();
    const byId = new Map(users.map(u => [String(u._id), u]));

    res.json({
      success: true,
      total,
      students: studentIds.length,
      page,
      rows: rows.map(r => ({
        _id: r._id, word: r.word, meaning: r.meaning, updatedAt: r.updatedAt,
        user: byId.get(String(r.userId)) || { _id: r.userId },
      })),
    });
  } catch (err) {
    console.error('[admin/dict-my-meanings]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
