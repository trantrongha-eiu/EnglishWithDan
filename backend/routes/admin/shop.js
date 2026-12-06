'use strict';
// BXH vocab + Cửa hàng lửa 🔥 — admin overview of vocab-leaderboard.html and
// shop.html. Read-only on purpose: 🔥 and items move only through the
// student flows (shopService), so a teacher can watch the economy here —
// who holds what, what was bought (30-day log), who is dueling — without a
// second write path that could drift from the shop's rules.

const express = require('express');
const auth = require('../../middleware/auth');
const { teacherOnly, adminOnly, effectiveStreak } = require('./_shared');
const shopConfig = require('../../services/shopConfig');
const shopService = require('../../services/shopService');
const RewardRedemption = require('../../models/RewardRedemption');
const VocabActivity = require('../../models/VocabActivity');
const classDuelService = require('../../services/classDuelService');
const User = require('../../models/User');
const ShopPurchase = require('../../models/ShopPurchase');
const Duel = require('../../models/Duel');
const { ITEMS, PETS } = require('../../constants/shop');

const router = express.Router();

// GET /api/admin/shop/overview
router.get('/shop/overview', auth, teacherOnly, async (req, res) => {
  try {
    const now = new Date();
    const [players, purchases, duels, spentAgg] = await Promise.all([
      User.find({ role: 'student', isBanned: { $ne: true } })
        .select('firstName lastName username learningStreak lastActivityDate flameWallet streakHammers shopItems pets activePet crownUntil')
        .lean(),
      ShopPurchase.find({}).sort({ createdAt: -1 }).limit(300).lean(),
      Duel.find({}).sort({ createdAt: -1 }).limit(200).lean(),
      // the whole 30 days (ShopPurchase TTL) — the list above stops at 300 rows
      ShopPurchase.aggregate([
        { $match: { kind: { $ne: 'duel' }, createdAt: { $gte: new Date(now.getTime() - 30 * 86400000) } } },
        { $group: { _id: null, n: { $sum: { $ifNull: ['$price', 0] } }, count: { $sum: 1 } } },
      ]),
    ]);

    const rows = players.map(u => ({
      _id: u._id,
      name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.username,
      streak: effectiveStreak(u.learningStreak, u.lastActivityDate, u.shopItems && u.shopItems.iceShield),
      wallet: u.flameWallet || 0,
      hammers: u.streakHammers || 0,
      items: u.shopItems || {},
      pets: (u.pets || []).length,
      activePet: u.activePet || '',
      crowned: !!(u.crownUntil && new Date(u.crownUntil) > now),
    }))
      .filter(r => r.streak > 0 || r.wallet > 0 || r.pets > 0)
      .sort((a, b) => b.streak - a.streak || b.wallet - a.wallet);

    const duelCounts = {};
    for (const d of duels) duelCounts[d.status] = (duelCounts[d.status] || 0) + 1;

    res.json({
      success: true,
      catalog: {
        items: ITEMS.map(i => ({ key: i.key, name: i.name, emoji: i.emoji, price: i.price })),
        pets: PETS.map(p => ({ id: p.id, name: p.name, price: p.price, legendary: !!p.legendary })),
      },
      stats: {
        players: rows.length,
        walletTotal: rows.reduce((a, r) => a + r.wallet, 0),
        spent30d: (spentAgg[0] && spentAgg[0].n) || 0,
        purchases30d: (spentAgg[0] && spentAgg[0].count) || 0,
        duelCounts,
      },
      players: rows,
      purchases,
      duels,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── Cài đặt: prices, off-sale items, 🎉 events, 🎁 rewards ───────
// GET /api/admin/shop/config (teachers read), PUT (admins save)
router.get('/shop/config', auth, teacherOnly, async (req, res) => {
  try {
    await shopConfig.refresh(true);
    res.json({ success: true, config: shopConfig.adminView() });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
router.put('/shop/config', auth, adminOnly, async (req, res) => {
  try {
    const by = (`${req.user.firstName || ''} ${req.user.lastName || ''}`.trim()) || req.user.username || '';
    const r = await shopConfig.save(req.body || {}, by);
    if (r.status !== 'ok') return res.status(400).json({ success: false, message: r.message });
    res.json({ success: true, config: r.config });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── Kinh tế: 🔥 in (earned from studying) vs out (shop, rewards) per VN day ──
// GET /api/admin/shop/economy?days=30 (7–90). Shop purchases are kept 30
// days (ShopPurchase TTL), so older days show earnings only.
const VN_TZ = '+07:00';
router.get('/shop/economy', auth, teacherOnly, async (req, res) => {
  try {
    const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 30));
    const since = new Date(Date.now() - days * 86400000);
    const dayKey = (field) => ({ $dateToString: { format: '%Y-%m-%d', date: field, timezone: VN_TZ } });
    const [earned, spent, redeemed, wallet] = await Promise.all([
      VocabActivity.aggregate([
        { $match: { date: { $gte: since }, streakBonusEarned: { $gt: 0 } } },
        // date is stored as UTC midnight of the VN day
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } }, n: { $sum: '$streakBonusEarned' }, users: { $sum: 1 } } },
      ]),
      ShopPurchase.aggregate([
        { $match: { createdAt: { $gte: since }, kind: { $ne: 'duel' } } },
        { $group: { _id: dayKey('$createdAt'), n: { $sum: '$price' }, count: { $sum: 1 } } },
      ]),
      RewardRedemption.aggregate([
        { $match: { createdAt: { $gte: since }, status: { $ne: 'rejected' } } },
        { $group: { _id: dayKey('$createdAt'), n: { $sum: '$price' } } },
      ]),
      User.aggregate([
        { $match: { role: { $in: ['student', 'teacher'] }, isBanned: { $ne: true } } },
        { $group: { _id: null, n: { $sum: { $ifNull: ['$flameWallet', 0] } } } },
      ]),
    ]);
    const map = (rows) => Object.fromEntries(rows.map(r => [r._id, r]));
    const E = map(earned), S = map(spent), R = map(redeemed);
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() + 7 * 3600000 - i * 86400000).toISOString().slice(0, 10);
      out.push({
        date: d,
        earned: E[d]?.n || 0, learners: E[d]?.users || 0,
        spent: S[d]?.n || 0, purchases: S[d]?.count || 0,
        redeemed: R[d]?.n || 0,
      });
    }
    const sum = (k) => out.reduce((a, r) => a + r[k], 0);
    res.json({
      success: true, days: out,
      totals: { earned: sum('earned'), spent: sum('spent'), redeemed: sum('redeemed'), wallet: wallet[0]?.n || 0 },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── 🎁 Đổi quà: the queue ───────────────────────────────────────────
// GET /api/admin/shop/redemptions?status=pending|done|rejected|all
router.get('/shop/redemptions', auth, teacherOnly, async (req, res) => {
  try {
    const status = ['pending', 'done', 'rejected'].includes(req.query.status) ? req.query.status : null;
    const [rows, pending] = await Promise.all([
      RewardRedemption.find(status ? { status } : {}).sort({ createdAt: -1 }).limit(300).lean(),
      RewardRedemption.countDocuments({ status: 'pending' }),
    ]);
    res.json({ success: true, redemptions: rows, pending });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
// POST /api/admin/shop/redemptions/:id/resolve { action: 'done'|'rejected', note }
router.post('/shop/redemptions/:id/resolve', auth, teacherOnly, async (req, res) => {
  try {
    const by = (`${req.user.firstName || ''} ${req.user.lastName || ''}`.trim()) || req.user.username || '';
    const r = await shopService.resolveRedemption(req.params.id, (req.body || {}).action, (req.body || {}).note, by, req.user._id);
    if (r.status === 'ok') return res.json({ success: true, redemption: r.redemption });
    const msg = { not_found: 'Không tìm thấy yêu cầu.', invalid: 'Thao tác không hợp lệ.', already_resolved: 'Yêu cầu này đã được xử lý rồi.' }[r.status];
    res.status(r.status === 'not_found' ? 404 : 400).json({ success: false, message: msg || 'Không thực hiện được.' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ── 🏫 Đấu lớp ───────────────────────────────────────────────────
// GET (teachers see), POST { classA, classB, startDay, endDay, reward, note } and cancel (admins)
router.get('/shop/class-duels', auth, teacherOnly, async (req, res) => {
  try {
    res.json({ success: true, duels: await classDuelService.list() });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
router.post('/shop/class-duels', auth, adminOnly, async (req, res) => {
  try {
    const by = (`${req.user.firstName || ''} ${req.user.lastName || ''}`.trim()) || req.user.username || '';
    const r = await classDuelService.create(req.body || {}, by);
    if (r.status !== 'ok') return res.status(400).json({ success: false, message: r.message });
    res.json({ success: true, duel: r.duel });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
router.post('/shop/class-duels/:id/cancel', auth, adminOnly, async (req, res) => {
  try {
    const r = await classDuelService.cancel(req.params.id);
    if (r.status !== 'ok') return res.status(404).json({ success: false, message: 'Không tìm thấy trận đang chờ / đang đấu.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
