'use strict';

// 📅 Học từ vựng bắt buộc (services/vocabDailyService.js) — admin side:
//   GET /vocab-daily/settings   PUT /vocab-daily/settings (admin)
//   GET /vocab-daily/classes    active classes for the picker (+ their book)
//   PUT /vocab-daily/classes/:id { vocabLevelKey }  the book the class must
//       study ('' = none); the class's teacher or an admin
//   GET /vocab-daily/students?classId=…  each student's day: band book,
//       sessions done today, locked or not, 5-level distribution, last session

const express = require('express');
const mongoose = require('mongoose');
const auth = require('../../middleware/auth');
const { teacherOnly, adminOnly } = require('./_shared');
const VocabDailySettings = require('../../models/VocabDailySettings');
const VocabDailySession = require('../../models/VocabDailySession');
const VocabBook = require('../../models/VocabBook');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const User = require('../../models/User');
const svc = require('../../services/vocabDailyService');
const { levelBookDef, LEVEL_KEYS } = require('../../utils/levelVocabBooks');

const router = express.Router();

const wrap = (fn) => async (req, res) => {
  try {
    res.json({ success: true, ...(await fn(req, res)) });
  } catch (err) {
    console.error('[admin vocab-daily]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

const FIELDS = {
  gateEnabled: (v) => v === true || v === false ? v : undefined,
  newPerSession: (v) => (Number.isFinite(+v) ? Math.min(50, Math.max(5, Math.round(+v))) : undefined),
  // fixed opening time of each session (VN "HH:MM", 1–3, ascending)
  sessionTimes: (v) => (Array.isArray(v) ? svc.cleanTimes(v) : undefined),
  maxReviewPerSession: (v) => (Number.isFinite(+v) ? Math.min(100, Math.max(0, Math.round(+v))) : undefined),
};

const pick = (d) => ({
  gateEnabled: d.gateEnabled !== false, newPerSession: d.newPerSession,
  sessionTimes: svc.cleanTimes(d.sessionTimes), maxReviewPerSession: d.maxReviewPerSession,
});

router.get('/vocab-daily/settings', auth, teacherOnly, wrap(async () => ({ settings: pick(await VocabDailySettings.getSingleton()) })));

router.put('/vocab-daily/settings', auth, adminOnly, wrap(async (req) => {
  const doc = await VocabDailySettings.getSingleton();
  for (const [k, clean] of Object.entries(FIELDS)) {
    const v = clean((req.body || {})[k]);
    if (v !== undefined) doc[k] = v;
  }
  doc.sessionsPerDay = svc.cleanTimes(doc.sessionTimes).length;
  await doc.save();
  VocabDailySettings.clearCache();
  return { settings: pick(doc) };
}));

router.get('/vocab-daily/classes', auth, teacherOnly, wrap(async (req) => {
  const q = { status: 'active' };
  if (req.user.role !== 'admin') q.teacherId = req.user._id;
  const today = svc.vnDate();
  const classes = (await ClassGroup.find(q).select('name vocabLevelKey endDate').sort({ name: 1 }).lean())
    .map((c) => ({ ...c, ended: !!c.endDate && svc.vnDate(new Date(c.endDate).getTime()) < today }));
  return { classes };
}));

router.put('/vocab-daily/classes/:id', auth, teacherOnly, async (req, res) => {
  try {
    const key = (req.body || {}).vocabLevelKey ?? '';
    if (!['', ...LEVEL_KEYS].includes(key)) return res.status(400).json({ success: false, message: 'Sổ từ vựng không hợp lệ' });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ success: false, message: 'Không tìm thấy lớp' });
    const cls = await ClassGroup.findById(req.params.id);
    if (!cls || (req.user.role !== 'admin' && String(cls.teacherId) !== String(req.user._id))) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy lớp' });
    }
    cls.vocabLevelKey = key;
    await cls.save();
    res.json({ success: true, class: { _id: cls._id, name: cls.name, vocabLevelKey: cls.vocabLevelKey } });
  } catch (err) {
    console.error('[admin vocab-daily]', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.get('/vocab-daily/students', auth, teacherOnly, wrap(async (req, res) => {
  const { classId } = req.query;
  if (!mongoose.isValidObjectId(classId)) return { students: [] };
  const cls = await ClassGroup.findById(classId).select('teacherId name vocabLevelKey').lean();
  if (!cls) return { students: [] };
  if (req.user.role !== 'admin' && String(cls.teacherId) !== String(req.user._id)) return { students: [] };
  const ens = await ClassEnrollment.find({ classId, removedAt: null }).select('studentId status').lean();
  const users = await User.find({ _id: { $in: ens.map((e) => e.studentId) } })
    .select('firstName lastName email username role targetBand avatar').lean();
  const settings = await svc.getSettings();
  const today = svc.vnDate();
  // '7 ngày' = the last 7 VN days, today included (was: the last 7 days the
  // student ever studied, however long ago)
  const weekStart = svc.vnDate(Date.now() - 6 * 864e5);
  // one student's row; the rows are built in parallel (a class used to wait
  // for ~5 queries x every student, one after another)
  const rowFor = async (u) => {
    const state = await svc.dailyState(u, settings);
    const book = await VocabBook.findOne({ userId: u._id, levelBook: state.key }).select('_id').lean();
    const stats = book ? await svc.bookStats(book._id) : null;
    const last = await VocabDailySession.findOne({ userId: u._id, levelKey: state.key })
      .select('studyDate status counted sessionNumber correctCount wrongCount newWordIds completedAt startedAt')
      .sort({ createdAt: -1 }).lean();
    const days = await VocabDailySession.aggregate([
      { $match: { userId: u._id, counted: true, status: 'completed', studyDate: { $gte: weekStart } } },
      { $group: { _id: '$studyDate', n: { $sum: 1 } } },
      { $sort: { _id: -1 } }, { $limit: 7 },
    ]);
    return {
      _id: u._id, name: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.username || u.email, targetBand: u.targetBand || null,
      book: { key: state.key, name: levelBookDef(state.key)?.name || state.key, fromClass: state.fromClass, className: state.className },
      today: {
        completed: state.completed, need: state.need, locked: state.locked, required: state.required, nextSessionAt: state.nextSessionAt,
        skippedUntil: state.skippedUntil, skipUsedToday: state.skipUsedToday,
      },
      stats,
      last: last && {
        studyDate: last.studyDate, status: last.status, sessionNumber: last.sessionNumber, counted: last.counted,
        correct: last.correctCount, wrong: last.wrongCount, fresh: (last.newWordIds || []).length,
        at: last.completedAt || last.startedAt,
      },
      week: days.map((d) => ({ date: d._id, sessions: d.n })),
    };
  };
  const out = await Promise.all(users.map(rowFor));
  out.sort((a, b) => a.today.completed - b.today.completed || String(a.name).localeCompare(String(b.name)));
  return { today, className: cls.name, vocabLevelKey: cls.vocabLevelKey || '', settings, students: out };
}));

module.exports = router;
