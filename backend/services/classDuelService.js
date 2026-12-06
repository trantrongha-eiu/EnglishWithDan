'use strict';

// 🏫 Đấu lớp (models/ClassDuel.js): an admin pairs two classes for a few
// days; each side scores the 🔥 its members earn from studying, per member.
// Standings are computed on read; a duel whose last VN day is over is
// settled the next time anyone reads duels (settleDue), once — guarded by
// the scheduled → settling status flip.
const mongoose = require('mongoose');
const ClassDuel = require('../models/ClassDuel');
const ClassGroup = require('../models/ClassGroup');
const ClassEnrollment = require('../models/ClassEnrollment');
const VocabActivity = require('../models/VocabActivity');
const User = require('../models/User');
const Message = require('../models/Message');
const { todayVNDate } = require('./streakBonusService');

const DAY = 86400000;
const LIVE = ['active', 'warning'];
const MAX_DAYS = 31;

// 'YYYY-MM-DD' → that VN day (UTC midnight, VocabActivity.date convention)
function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

async function memberIds(classId) {
  const rows = await ClassEnrollment.find({ classId, removedAt: null, status: { $in: LIVE } }).select('studentId').lean();
  return rows.map(r => r.studentId);
}

// 🔥 earned by these students on VN days startDay..endDay (inclusive)
async function earned(ids, startDay, endDay) {
  if (!ids.length) return 0;
  const [r] = await VocabActivity.aggregate([
    { $match: { userId: { $in: ids }, date: { $gte: startDay, $lte: endDay } } },
    { $group: { _id: null, n: { $sum: '$streakBonusEarned' } } },
  ]);
  return (r && r.n) || 0;
}

async function sideScore(side, d) {
  const ids = await memberIds(side.classId);
  const total = await earned(ids, d.startDay, d.endDay);
  return { members: ids.length, total, avg: ids.length ? Math.round((total / ids.length) * 10) / 10 : 0, ids };
}

function phase(d, today = todayVNDate()) {
  if (d.status === 'cancelled') return 'cancelled';
  if (d.status === 'done' || d.status === 'settling') return 'done';
  if (today < d.startDay) return 'upcoming';
  if (today > d.endDay) return 'due';
  return 'live';
}

async function view(d, withScores = true) {
  const p = phase(d);
  const base = {
    _id: String(d._id), phase: p, reward: d.reward, note: d.note,
    startDay: d.startDay, endDay: d.endDay, winner: d.winner, settledAt: d.settledAt,
  };
  if (p === 'done') return { ...base, a: pick(d.a), b: pick(d.b) };
  if (!withScores || p === 'upcoming' || p === 'cancelled') return { ...base, a: { classId: String(d.a.classId), name: d.a.name }, b: { classId: String(d.b.classId), name: d.b.name } };
  const [a, b] = await Promise.all([sideScore(d.a, d), sideScore(d.b, d)]);
  return { ...base, a: { ...pick(d.a), ...strip(a) }, b: { ...pick(d.b), ...strip(b) } };
}
const pick = (s) => ({ classId: String(s.classId), name: s.name, total: s.total, members: s.members, avg: s.avg });
const strip = ({ ids, ...rest }) => rest; // eslint-disable-line no-unused-vars

// Settle every duel whose last day is over. Best-effort per duel.
async function settleDue() {
  const today = todayVNDate();
  const due = await ClassDuel.find({ status: 'scheduled', endDay: { $lt: today } }).lean();
  for (const d of due) {
    try { await settleOne(d); } catch (err) { console.error('[class-duel] settle failed:', err.message); }
  }
  return due.length;
}

async function settleOne(d) {
  const claimed = await ClassDuel.findOneAndUpdate({ _id: d._id, status: 'scheduled' }, { $set: { status: 'settling' } }, { returnDocument: 'after' }).lean();
  if (!claimed) return null;
  const [a, b] = await Promise.all([sideScore(d.a, d), sideScore(d.b, d)]);
  const winner = a.avg === b.avg ? 'tie' : a.avg > b.avg ? 'a' : 'b';
  const pay = winner === 'tie' ? Math.floor(d.reward / 2) : d.reward;
  const paid = winner === 'tie' ? [...a.ids, ...b.ids] : (winner === 'a' ? a.ids : b.ids);
  if (pay > 0 && paid.length) {
    await User.updateMany({ _id: { $in: paid }, role: { $in: ['student', 'teacher'] } }, { $inc: { flameWallet: pay } });
  }
  await ClassDuel.updateOne({ _id: d._id }, {
    $set: {
      status: 'done', winner, settledAt: new Date(),
      'a.total': a.total, 'a.members': a.members, 'a.avg': a.avg,
      'b.total': b.total, 'b.members': b.members, 'b.avg': b.avg,
    },
  });
  // A note to every member of both classes
  try {
    const line = `${d.a.name}: ${a.avg} 🔥/người · ${d.b.name}: ${b.avg} 🔥/người.`;
    const rows = [];
    for (const [side, ids, other] of [['a', a.ids, d.b.name], ['b', b.ids, d.a.name]]) {
      const won = winner === side, tie = winner === 'tie';
      for (const id of ids) {
        rows.push({
          fromId: id, fromName: '🏫 Đấu lớp', toId: id,
          subject: tie ? `🤝 Đấu lớp với ${other}: hòa!` : won ? `🏆 Lớp bạn thắng trận đấu lớp với ${other}!` : `💪 Lớp bạn thua sát nút ${other}`,
          body: `${line} ${tie ? `Hai lớp hòa — mỗi bạn nhận ${pay} 🔥.` : won ? `Mỗi bạn được thưởng ${pay} 🔥 vào ví lửa!` : 'Lần sau cả lớp cùng học đều hơn nhé!'}`,
          type: 'personal',
        });
      }
    }
    if (rows.length) await Message.insertMany(rows);
  } catch (err) {
    console.error('[class-duel] notify failed:', err.message);
  }
  return winner;
}

// ── Admin ─────────────────────────────────────────────────────────
async function create(body = {}, by = '') {
  const { classA, classB, startDay: s, endDay: e } = body;
  if (!mongoose.isValidObjectId(classA) || !mongoose.isValidObjectId(classB) || String(classA) === String(classB)) {
    return { status: 'invalid', message: 'Chọn hai lớp khác nhau.' };
  }
  const startDay = parseDay(s), endDay = parseDay(e);
  if (!startDay || !endDay || endDay < startDay) return { status: 'invalid', message: 'Ngày kết thúc phải từ ngày bắt đầu trở đi.' };
  if ((endDay - startDay) / DAY + 1 > MAX_DAYS) return { status: 'invalid', message: `Một trận đấu lớp dài tối đa ${MAX_DAYS} ngày.` };
  if (endDay < todayVNDate()) return { status: 'invalid', message: 'Trận đấu phải còn ít nhất một ngày chưa qua.' };
  const reward = Number(body.reward ?? 10);
  if (!Number.isInteger(reward) || reward < 0 || reward > 500) return { status: 'invalid', message: 'Thưởng từ 0 đến 500 🔥 mỗi người.' };
  const [ca, cb] = await Promise.all([ClassGroup.findById(classA).lean(), ClassGroup.findById(classB).lean()]);
  if (!ca || !cb) return { status: 'invalid', message: 'Không tìm thấy lớp.' };
  const [ma, mb] = await Promise.all([memberIds(ca._id), memberIds(cb._id)]);
  if (!ma.length || !mb.length) return { status: 'invalid', message: 'Mỗi lớp cần ít nhất 1 học viên đang học.' };
  // A class runs one duel at a time
  const busy = await ClassDuel.exists({
    status: 'scheduled', startDay: { $lte: endDay }, endDay: { $gte: startDay },
    $or: [{ 'a.classId': { $in: [ca._id, cb._id] } }, { 'b.classId': { $in: [ca._id, cb._id] } }],
  });
  if (busy) return { status: 'invalid', message: 'Một trong hai lớp đã có trận đấu lớp trùng thời gian.' };
  const d = await ClassDuel.create({
    a: { classId: ca._id, name: ca.name }, b: { classId: cb._id, name: cb.name },
    startDay, endDay, reward, note: String(body.note || '').slice(0, 200), createdBy: by,
  });
  // Tell both classes
  try {
    const fmt = (x) => x.toISOString().slice(0, 10).split('-').reverse().join('/');
    const rows = [];
    for (const [ids, mine, other] of [[ma, ca.name, cb.name], [mb, cb.name, ca.name]]) {
      for (const id of ids) {
        rows.push({
          fromId: id, fromName: '🏫 Đấu lớp', toId: id,
          subject: `⚔️ ${mine} đấu với ${other}!`,
          body: `Từ ${fmt(startDay)} đến ${fmt(endDay)}, lớp nào kiếm được nhiều 🔥 từ học bài hơn (tính trung bình mỗi người) sẽ thắng — mỗi bạn lớp thắng nhận ${reward} 🔥. Theo dõi tỉ số ở Cửa hàng lửa.${d.note ? ` ${d.note}` : ''}`,
          type: 'personal',
        });
      }
    }
    await Message.insertMany(rows);
  } catch (err) {
    console.error('[class-duel] announce failed:', err.message);
  }
  return { status: 'ok', duel: await view(d.toObject()) };
}

async function cancel(id) {
  if (!mongoose.isValidObjectId(id)) return { status: 'not_found' };
  const d = await ClassDuel.findOneAndUpdate({ _id: id, status: 'scheduled' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' }).lean();
  return d ? { status: 'ok' } : { status: 'not_found' };
}

async function list() {
  await settleDue();
  const rows = await ClassDuel.find({}).sort({ endDay: -1, createdAt: -1 }).limit(60).lean();
  return Promise.all(rows.map(d => view(d)));
}

// ── Student: duels of my classes (running/upcoming + the last 3 done) ──
async function mine(userId) {
  await settleDue();
  const enr = await ClassEnrollment.find({ studentId: userId, removedAt: null, status: { $in: LIVE } }).select('classId').lean();
  const cls = enr.map(e => e.classId);
  if (!cls.length) return [];
  const or = [{ 'a.classId': { $in: cls } }, { 'b.classId': { $in: cls } }];
  const [open, done] = await Promise.all([
    ClassDuel.find({ status: { $in: ['scheduled', 'settling'] }, $or: or }).sort({ startDay: 1 }).lean(),
    ClassDuel.find({ status: 'done', $or: or, settledAt: { $gt: new Date(Date.now() - 14 * DAY) } }).sort({ settledAt: -1 }).limit(3).lean(),
  ]);
  const mineSide = (d) => (cls.some(c => String(c) === String(d.a.classId)) ? 'a' : 'b');
  return Promise.all([...open, ...done].map(async d => ({ ...(await view(d)), mySide: mineSide(d) })));
}

module.exports = { create, cancel, list, mine, settleDue, settleOne, parseDay };
