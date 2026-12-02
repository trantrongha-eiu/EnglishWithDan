'use strict';

// ⚔️ Đấu trường từ vựng in the admin "bài làm" feeds — the Dashboard's
// recent-attempts widget, Lịch sử làm bài (StudentHistory) and a student's
// Lịch sử tab (routes/admin/stats.js /recent-attempts, skill 'vocab-battle'),
// plus the "Xem bài" detail (routes/admin/attemptDetail.js).
//
// One row per student per room they actually played: a quiz once they've
// answered a question, a Nối chữ game once it started. Bots (Lulu 🤖) and
// players who never joined are left out. A row id is "<battleId>.<userId>"
// since a room holds several students' work.
const mongoose = require('mongoose');
const VocabBattle = require('../models/VocabBattle');
const User = require('../models/User');
const R = require('../constants/vocabBattle');
const bank = require('./vocabBattleBank');

const GAME_NAME = {
  mix: '🧠 Tổng hợp', synonym: '🟰 Đồng nghĩa', antonym: '↔️ Trái nghĩa', meaning: '📖 Nghĩa của từ',
  match: '🧩 Nối từ – nghĩa', order: '🧱 Ghép câu', listen: '🎧 Nghe & điền', spell: '🔤 Nghe & gõ',
  image: '🖼️ Nhìn hình đoán từ', chain: '🔗 Nối chữ',
};
function gameName(b) {
  if (b.kind === 'chain') return GAME_NAME.chain;
  const t = (b.config && b.config.types) || [];
  return (t.length === 1 && GAME_NAME[t[0]]) || GAME_NAME.mix;
}

const oid = (v) => new mongoose.Types.ObjectId(String(v));

// Rooms + the one player each row is about (players unwound to a single object)
function pipeline(uid) {
  return [
    { $match: {
      ...(uid ? { memberIds: oid(uid) } : {}),
      $or: [{ kind: 'quiz', 'players.answers.0': { $exists: true } }, { kind: 'chain', startedAt: { $ne: null } }],
    } },
    { $addFields: { roster: { $map: { input: '$players', as: 'x', in: { u: '$$x.userId', n: '$$x.name', bot: '$$x.bot', st: '$$x.state' } } } } },
    { $unwind: '$players' },
    { $match: {
      'players.state': 'joined', 'players.bot': { $ne: true },
      ...(uid ? { 'players.userId': oid(uid) } : {}),
      $or: [{ kind: 'chain' }, { 'players.answers.0': { $exists: true } }],
    } },
  ];
}

async function count(uid = null) {
  const [r] = await VocabBattle.aggregate([...pipeline(uid), { $count: 'n' }]);
  return (r && r.n) || 0;
}

function outcome(b, p) {
  if (b.status === 'cancelled') return '🚫 Đã huỷ';
  if (b.status !== 'done') return p.finishedAt ? '⏳ Chờ đối thủ' : '🎮 Đang chơi';
  if (b.solo && b.kind === 'quiz') return '🎯 Chơi một mình';
  const winners = (b.winnerIds || []).map(String);
  if (!winners.length) return '🤝 Hòa';
  if (winners.includes(String(p.userId))) return `🏆 Thắng${p.reward ? ` +${p.reward} 🔥` : ''}`;
  return p.rank ? `Hạng ${p.rank}` : 'Thua';
}

// → rows in the /admin/recent-attempts shape (userId still to be normalised)
async function rows({ uid = null, limit = 80 } = {}) {
  const docs = await VocabBattle.aggregate([
    ...pipeline(uid),
    { $addFields: { date: { $ifNull: ['$players.finishedAt', { $ifNull: ['$endedAt', '$updatedAt'] }] } } },
    { $sort: { date: -1 } },
    { $limit: limit },
    { $project: {
      kind: 1, solo: 1, stake: 1, status: 1, winnerIds: 1, date: 1, roster: 1,
      'config.types': 1, 'config.lessonTitle': 1,
      qn: { $size: '$questions' },
      ms: { $sum: '$players.answers.ms' },
      'players.userId': 1, 'players.score': 1, 'players.correct': 1, 'players.rank': 1, 'players.reward': 1,
      'players.finishedAt': 1, 'players.name': 1,
      words: { $size: { $filter: { input: '$chain.words', as: 'w', cond: { $and: [{ $eq: ['$$w.by', '$players.userId'] }, { $ne: ['$$w.w', ''] }] } } } },
    } },
  ]);
  const users = await User.find({ _id: { $in: [...new Set(docs.map((b) => String(b.players.userId)))] } })
    .select('username firstName lastName').lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return docs.map((b) => {
    const p = b.players;
    const others = (b.roster || []).filter((x) => String(x.u) !== String(p.userId) && (x.bot || x.st === 'joined')).map((x) => (x.bot ? 'Lulu 🤖' : x.n));
    const quiz = b.kind === 'quiz';
    return {
      _id: `${b._id}.${p.userId}`, skill: 'vocab-battle',
      testName: `${gameName(b)} · ${others.length ? `vs ${others.join(', ')}` : 'chơi một mình'}`,
      testMeta: [
        outcome(b, p),
        `⭐ ${p.score || 0} điểm`,
        quiz ? null : `nối ${b.words} từ`,
        b.stake ? `cược ${b.stake} 🔥` : null,
        b.config && b.config.lessonTitle ? `bài "${b.config.lessonTitle}"` : null,
      ].filter(Boolean).join(' · '),
      userId: byId.get(String(p.userId)) || { _id: p.userId, firstName: p.name },
      date: b.date,
      bandScore: null,
      correctCount: quiz ? (p.correct || 0) : null,
      totalQuestions: quiz ? b.qn : null,
      duration: quiz && b.ms ? Math.round(b.ms / 1000) : null,
    };
  });
}

const givenText = (g) => {
  if (g == null) return '';
  if (Array.isArray(g)) return g.join(', ');
  if (typeof g === 'object') return Object.values(g).join(', ');
  return String(g);
};
const ITEM_LABEL = { bTime: '⏳', bFifty: '🪄', bLife: '❤️' };

// "Xem bài" — the AttemptDetailModal shape (routes/admin/attemptDetail.js)
async function detail(rowId) {
  const [bid, uid] = String(rowId || '').split('.');
  if (!mongoose.isValidObjectId(bid) || !mongoose.isValidObjectId(uid)) return null;
  const b = await VocabBattle.findById(bid).lean();
  const p = b && b.players.find((x) => String(x.userId) === uid);
  if (!p) return null;
  const others = b.players.filter((x) => x !== p && (x.bot || x.state === 'joined'));
  const board = [...b.players].filter((x) => x.bot || x.state === 'joined')
    .sort((x, y) => (y.score || 0) - (x.score || 0))
    .map((x) => `${x.bot ? 'Lulu 🤖' : x.name}: ${x.score || 0} điểm`).join(' · ');
  const subtitle = `⚔️ Đấu trường từ vựng · ${gameName(b)}${others.length ? ` · vs ${others.map((x) => (x.bot ? 'Lulu 🤖' : x.name)).join(', ')}` : ' · chơi một mình'}${b.stake ? ` · cược ${b.stake} 🔥` : ''}`;
  const head = { title: `${p.name || 'Học sinh'} — ${outcome(b, p)}`, subtitle };

  if (b.kind === 'chain') {
    const words = (b.chain && b.chain.words) || [];
    const name = (by) => {
      const x = b.players.find((y) => String(y.userId) === String(by));
      return x ? (x.bot ? 'Lulu 🤖' : x.name) : '?';
    };
    return {
      ...head,
      summary: `${board}${p.out ? ' · đã hết mạng' : ''}`,
      items: words.map((w, i) => {
        const mine = String(w.by) === uid;
        return {
          prompt: `Lượt ${i + 1} — ${mine ? '👉 ' : ''}${name(w.by)}`,
          answer: w.timeout ? '' : w.w,
          correct: mine ? !w.timeout : null,
          note: w.timeout ? '⏱ Hết giờ — mất 1 mạng' : `+${w.pts || 0} điểm${w.bank ? ' · từ đã học trên site' : ''}`,
        };
      }),
      emptyNote: 'Ván Nối chữ này chưa có từ nào.',
    };
  }

  const answered = p.answers.length;
  const items = b.questions.slice(0, Math.max(answered, p.finishedAt ? b.questions.length : 0)).map((q, i) => {
    const a = p.answers[i];
    const label = (R.QUESTION_TYPES[q.type] && R.QUESTION_TYPES[q.type].label) || q.type;
    const frac = a ? a.frac : 0;
    const used = ((a && a.items) || []).map((k) => ITEM_LABEL[k] || k).join(' ');
    return {
      prompt: `[${label}] ${q.type === 'image' ? '🖼 Nhìn hình' : (q.prompt || q.word || '')}`,
      answer: a && !a.timeout ? givenText(a.given) : '',
      correct: frac >= 1 ? true : frac <= 0 ? false : null,
      ...(q.options ? { options: q.options } : {}),
      correctAnswer: bank.answerText(q),
      note: [
        !a ? 'Chưa làm' : a.timeout ? '⏱ Hết giờ' : null,
        a && frac > 0 && frac < 1 ? `Đúng ${Math.round(frac * 100)}%` : null,
        a ? `+${a.pts || 0} điểm` : null,
        a && a.ms ? `${(a.ms / 1000).toFixed(1)} giây` : null,
        used ? `dùng ${used}` : null,
      ].filter(Boolean).join(' · '),
    };
  });
  return {
    ...head,
    summary: `${p.correct || 0}/${b.questions.length} câu đúng · ${board}`,
    items,
    emptyNote: 'Học sinh chưa trả lời câu nào.',
  };
}

module.exports = { rows, count, detail, gameName };
