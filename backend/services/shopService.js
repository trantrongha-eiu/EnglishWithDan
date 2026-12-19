'use strict';

// Cửa hàng lửa — the student spends their "ví lửa" (User.flameWallet) on
// the items/linh thú in constants/shop.js. Every purchase/use is a single
// conditional update (wallet >= price, item count >= 1, …) so a
// double-click or two tabs can never overspend or double-use.
const User = require('../models/User');
const { userSearchFilter } = require('../utils/userSearch');
const Message = require('../models/Message');
const ShopPurchase = require('../models/ShopPurchase');
const ShopAnnouncement = require('../models/ShopAnnouncement');
const Block = require('../models/Block');
const mongoose = require('mongoose');
const { getVNDay, effectiveStreak, coverMissedDaysWithShields } = require('../utils/streak');
const { DAILY_STREAK_BONUS_CAP, streakBonusEarnedToday } = require('./streakBonusService');
const {
  ITEMS, PETS, LEGEND_PETS, HOPE_QUOTA, HOPE_PENALTY,
  CAKE_HOURS, CLOAK_HOURS, CROWN_DAYS, MAX_BUY_QTY, FLAME_ROLES, isFlameRole,
  petPower, GIFT_DROPS, TREAT_XP_BY_KEY, petLevel, levelGiftBonus,
  COSMETICS, COSMETIC_SLOTS,
} = require('../constants/shop');
const { creditPetXp, xpOf, levelOf } = require('../utils/petXp');
const shopConfig = require('./shopConfig');

const HOUR = 60 * 60 * 1000;
const ITEM_BY_KEY = Object.fromEntries(ITEMS.map(i => [i.key, i]));
const PET_BY_ID = Object.fromEntries(PETS.map(p => [p.id, p]));
const COSMETIC_BY_KEY = Object.fromEntries(COSMETICS.map(c => [c.key, c]));

// Where an item's count lives on the User doc.
function itemField(item) { return item.field || `shopItems.${item.key}`; }
function ownedOf(u, item) {
  return (item.field ? u[item.field] : (u.shopItems || {})[item.key]) || 0;
}

// How many of a capped item a player may hold — the Khiên Băng cap is
// raised while a pet with shieldMax (Cánh Cụt) is out walking. 0 = no cap.
function capFor(item, activePet) {
  const p = petPower(activePet);
  if (item.key === 'iceShield' && p && p.shieldMax) return Math.max(item.maxOwned || 0, p.shieldMax);
  return item.maxOwned || 0;
}

function sameDay(a, b) {
  return !!(a && b && new Date(a).getTime() === new Date(b).getTime());
}

function displayName(u) {
  return (`${u.firstName || ''} ${u.lastName || ''}`.trim()) || u.username || 'Ai đó';
}

function isActive(until) {
  return !!(until && new Date(until).getTime() > Date.now());
}

// A catalog entry with its current price (services/shopConfig.js), whether
// it is on sale, and the sell-back price (half of what it costs now).
function withPrice(kind, entry, extra) {
  const d = shopConfig.decorate(kind, entry);
  return { ...entry, ...extra, ...d, sellPrice: sellPrice(d.price) };
}

// The equipped 🎨 keys, dropping any the student no longer owns / that no
// longer exist in the catalog.
function equippedOf(u) {
  const e = (u && u.equipped) || {};
  const owned = new Set((u && u.cosmetics) || []);
  const out = {};
  for (const slot of Object.keys(COSMETIC_SLOTS)) {
    const key = e[slot] || '';
    out[slot] = key && owned.has(key) && COSMETIC_BY_KEY[key] && COSMETIC_BY_KEY[key].slot === slot ? key : '';
  }
  return out;
}

// 🎀 Phụ kiện per pet: the leader's is equipped.petAcc, every other pet's
// is in petAccs. Raw (as stored, lean object or Map) → plain object.
function rawAccs(u) {
  const m = u && u.petAccs;
  if (!m) return {};
  return m instanceof Map ? Object.fromEntries(m) : { ...m };
}
// Only accessories still owned, on pets still owned, leader excluded.
function petAccsOf(u) {
  const owned = new Set((u && u.cosmetics) || []);
  const pets = new Set((u && u.pets) || []);
  const out = {};
  for (const [id, key] of Object.entries(rawAccs(u))) {
    if (id !== u.activePet && pets.has(id) && key && owned.has(key) && COSMETIC_BY_KEY[key] && COSMETIC_BY_KEY[key].slot === 'petAcc') out[id] = key;
  }
  return out;
}
function accOfPet(u, petId) {
  if (!petId) return '';
  return petId === u.activePet ? equippedOf(u).petAcc : (petAccsOf(u)[petId] || '');
}

// One-time grant: the ví lửa is topped up to the student's current streak
// (keeping anything above that), then grows with every 🔥 they earn from
// studying (utils/streak.js applyStreakActivity) or are gifted by message
// (User.applyGiftStreak). Students who opened the shop before this rule got
// a capped launch gift (flameWalletSeeded) — they're topped up the same way,
// since flameWalletGranted is the flag that counts now.
async function seedWallet(userId) {
  const u = await User.findOne({ _id: userId, flameWalletGranted: { $ne: true } })
    .select('learningStreak lastActivityDate shopItems').lean();
  if (!u) return;
  const streak = effectiveStreak(u.learningStreak, u.lastActivityDate, u.shopItems && u.shopItems.iceShield);
  await User.updateOne(
    { _id: userId, flameWalletGranted: { $ne: true } },
    [{ $set: { flameWallet: { $max: [{ $ifNull: ['$flameWallet', 0] }, streak] }, flameWalletGranted: true, flameWalletSeeded: true } }],
    { updatePipeline: true }
  );
}

// Búa Hi Vọng settlement for one user: once the VN day it was used on is
// over, a student who earned >= HOPE_QUOTA base 🔥 after using it keeps
// their doubled 🔥 (already credited live by applyStreakActivity); one who
// didn't loses HOPE_PENALTY from learningStreak (floored at 0). Guarded on
// the exact hopeHammerDay read, so concurrent callers settle it once.
async function settleHopeHammer(userId) {
  const today = getVNDay(new Date());
  const u = await User.findOne({ _id: userId, hopeHammerDay: { $ne: null, $lt: today } })
    .select('hopeHammerDay hopeHammerBase hopeHammerQuota').lean();
  if (!u) return null;
  return settleOne(u);
}

async function settleOne(u) {
  const success = (u.hopeHammerBase || 0) >= (u.hopeHammerQuota || HOPE_QUOTA);
  const penalty = success ? 0 : HOPE_PENALTY;
  const res = await User.updateOne(
    { _id: u._id, hopeHammerDay: u.hopeHammerDay },
    [{
      $set: {
        learningStreak: { $max: [0, { $subtract: ['$learningStreak', penalty] }] },
        hopeHammerLast: { day: u.hopeHammerDay, success, base: u.hopeHammerBase || 0, penalty },
        hopeHammerDay: null,
        hopeHammerBase: 0,
        hopeHammerQuota: 0,
      },
    }],
    { updatePipeline: true }
  );
  return res.modifiedCount === 1 ? { success, penalty } : null;
}

// Sweep every expired bet — run before ranking the BXH so a missed quota
// shows up there even for a student who hasn't opened the app since.
async function settleAllHopeHammers() {
  const today = getVNDay(new Date());
  const due = await User.find({ hopeHammerDay: { $ne: null, $lt: today } })
    .select('hopeHammerDay hopeHammerBase hopeHammerQuota').lean();
  for (const u of due) await settleOne(u);
  return due.length;
}

async function getState(userId) {
  await shopConfig.refresh();
  await seedWallet(userId);
  await settleHopeHammer(userId);
  await coverMissedDaysWithShields(User, userId).catch(() => 0);
  const u = await User.findById(userId)
    .select('flameWallet shopItems hopeHammerDay hopeHammerBase hopeHammerQuota hopeHammerLast crownUntil invisibleUntil cakedUntil cakedBy pets activePet walkPets petAccs petGiftDay petGuardDay petGuardUsed petXp cosmetics equipped learningStreak lastActivityDate streakHammers previousStreak streakLostAt')
    .lean();
  if (!u) return null;
  const pet = await activePetView(u);
  const today = getVNDay(new Date());
  const items = u.shopItems || {};
  const hopeToday = !!(u.hopeHammerDay && new Date(u.hopeHammerDay).getTime() === today.getTime());
  return {
    wallet: u.flameWallet || 0,
    streak: effectiveStreak(u.learningStreak, u.lastActivityDate, items.iceShield),
    // Búa Daniel (bought here, or earned from Paraphrase units / admin
    // gifts) — the Kho đồ shows it as its own card. Used via the existing
    // POST /api/user/streak/use-hammer; canUse is User.canUseHammer()'s rule.
    danielHammer: {
      count: u.streakHammers || 0,
      canUse: User.hydrate(u).canUseHammer(),
      previousStreak: u.previousStreak || 0,
    },
    // price = what it costs now (admin price, 🎉 event discount); listed =
    // on sale (admin can switch things off; eventOnly needs its event).
    items: ITEMS.map(i => withPrice('item', i, { maxOwned: capFor(i, u.activePet) || undefined, owned: ownedOf(u, i) })),
    pets: PETS.map(p => withPrice('pet', p, {
      owned: (u.pets || []).includes(p.id),
      // Lên cấp: every pet keeps its XP, owned or not (sold pets resume).
      lv: petLevel(xpOf(u, p.id)),
    })),
    activePet: u.activePet || '',
    walkPets: walkersOf(u).filter(id => id !== u.activePet),
    maxWalkers: MAX_WALKERS,
    // 🎀 of every pet but the leader (its own is equipped.petAcc)
    petAccs: petAccsOf(u),
    // 🎨 Đồ trang trí
    cosmetics: COSMETICS.map(c => withPrice('cosmetic', c, { owned: (u.cosmetics || []).includes(c.key) })),
    // 🎉 running events
    ...shopConfig.publicState(),
    cosmeticSlots: COSMETIC_SLOTS,
    equipped: equippedOf(u),
    // The pet out walking: its skill, today's 🎁 and cake blocks.
    pet,
    effects: {
      hope: hopeToday ? { base: u.hopeHammerBase || 0, quota: u.hopeHammerQuota || HOPE_QUOTA, penalty: HOPE_PENALTY } : null,
      hopeLast: u.hopeHammerLast && u.hopeHammerLast.day ? u.hopeHammerLast : null,
      crownUntil: isActive(u.crownUntil) ? u.crownUntil : null,
      invisibleUntil: isActive(u.invisibleUntil) ? u.invisibleUntil : null,
      cakedUntil: isActive(u.cakedUntil) ? u.cakedUntil : null,
      cakedBy: isActive(u.cakedUntil) ? u.cakedBy : '',
    },
  };
}

// Students and teachers shop (isFlameRole) — admins never appear on the
// BXH and have no streak.
async function assertPlayer(userId) {
  const u = await User.findById(userId).select('role').lean();
  return !!(u && isFlameRole(u.role));
}

// After a successful purchase: log it for the "X vừa mua Y" ticker and drop
// a note in every admin's inbox (same shape as sendFeedbackToAdmins).
// Best-effort — a failure here must never undo or fail the purchase itself.
async function recordPurchase(userId, kind, entry, qty = 1) {
  try {
    const buyer = await User.findById(userId).select('firstName lastName username').lean();
    if (!buyer) return;
    const name = displayName(buyer);
    const emoji = entry.emoji || '🐾';
    const itemName = qty > 1 ? `${qty} × ${entry.name}` : entry.name;
    const what = kind === 'pet' ? `linh thú ${itemName}` : itemName;
    const price = entry.price * qty;
    await ShopPurchase.create({ userId, name, kind, key: entry.key || entry.id, itemName, emoji, price });
    if (kind === 'pet' && entry.legendary) await ShopAnnouncement.create({ userId, name, type: 'buy', petId: entry.id });
    const admins = await User.find({ role: 'admin' }, '_id').lean();
    if (!admins.length) return;
    await Message.insertMany(admins.map(admin => ({
      fromId: userId,
      fromName: name,
      toId: admin._id,
      subject: `[Cửa hàng] ${name} đã mua ${emoji} ${what}`,
      body: `${name} vừa mua ${emoji} ${what} với giá ${price} 🔥 trong Cửa hàng lửa.`,
      type: 'personal',
    })));
  } catch (err) {
    console.error('[shop] recordPurchase failed:', err.message);
  }
}

// The cake currently on the viewer's avatar (null if none), for the
// "bạn đã bị úp bánh kem bởi X" popup shop-feed.js shows on every page —
// `until` doubles as the id of that cake, so each one is announced once.
async function getCakeNotice(userId) {
  const u = await User.findById(userId).select('cakedUntil cakedBy shopItems').lean();
  if (!u || !isActive(u.cakedUntil)) return null;
  return { by: u.cakedBy || 'Ai đó', until: u.cakedUntil, towels: (u.shopItems || {}).towel || 0 };
}

function sinceDate(since, floorMs) {
  const t = since ? new Date(since).getTime() : NaN;
  return new Date(Number.isFinite(t) ? Math.max(t, floorMs) : floorMs);
}

// Recent purchases for the ticker, newest last, never the viewer's own
// (they already got their own toast). `since` is clamped to the last hour
// so a student back after a week isn't shown a flood. Legendary linh thú
// are left out — they get the big announcement (getAnnouncements) instead.
async function getFeed(viewerId, since) {
  const from = sinceDate(since, Date.now() - HOUR);
  const rows = await ShopPurchase.find({
    createdAt: { $gt: from }, userId: { $ne: viewerId },
    $nor: [{ kind: 'pet', key: { $in: LEGEND_PETS } }],
  })
    .sort({ createdAt: -1 }).limit(5)
    .select('name kind key itemName emoji createdAt').lean();
  return rows.reverse().map(r => ({
    id: String(r._id), name: r.name, kind: r.kind, key: r.key, itemName: r.itemName, emoji: r.emoji, at: r.createdAt,
  }));
}

// Huyền thoại announcements (ShopAnnouncement) newer than `since`, newest
// last, at most 3. A purchase stays news for an hour; "chủ nhân vừa đăng
// nhập" only for LOGIN_FRESH_MS. The viewer's own login is included (the
// owner gets the entrance too); their own purchase is not — shop.js
// already played it on the spot.
const LOGIN_FRESH_MS = 10 * 60 * 1000;
const LOGIN_REPEAT_MS = 30 * 60 * 1000;   // one login announcement per owner per 30 min

async function getAnnouncements(viewerId, since) {
  const now = Date.now();
  const viewer = new mongoose.Types.ObjectId(String(viewerId));
  const rows = await ShopAnnouncement.find({
    $or: [
      { type: 'buy', userId: { $ne: viewer }, createdAt: { $gt: sinceDate(since, now - HOUR) } },
      { type: 'login', createdAt: { $gt: sinceDate(since, now - LOGIN_FRESH_MS) } },
    ],
  }).sort({ createdAt: -1 }).limit(3).select('userId name type petId createdAt').lean();
  return rows.reverse().map(r => ({
    id: String(r._id), name: r.name, type: r.type, petId: r.petId, at: r.createdAt,
    self: String(r.userId) === String(viewerId),
  }));
}

// Called on every successful login (auth.controller). A student who owns a
// legendary linh thú gets a site-wide "chủ nhân X vừa đăng nhập" — at most
// once per LOGIN_REPEAT_MS, so logging in and out can't spam everyone.
// Best-effort: never fails the login.
async function announceLogin(userId) {
  try {
    if (!LEGEND_PETS.length) return null;
    const u = await User.findById(userId).select('role pets activePet firstName lastName username').lean();
    if (!u || !isFlameRole(u.role)) return null;
    const owned = LEGEND_PETS.filter(id => (u.pets || []).includes(id));
    if (!owned.length) return null;
    const recent = await ShopAnnouncement.exists({
      userId, type: 'login', createdAt: { $gt: new Date(Date.now() - LOGIN_REPEAT_MS) },
    });
    if (recent) return null;
    const petId = owned.includes(u.activePet) ? u.activePet : owned[owned.length - 1];
    return await ShopAnnouncement.create({ userId, name: displayName(u), type: 'login', petId });
  } catch (err) {
    console.error('[shop] announceLogin failed:', err.message);
    return null;
  }
}

// A Khiên Băng only protects gaps that happen while it is held. If the
// streak is already lost when one is bought (a gap the shields already in
// the kho can't cover), the loss is finalized first — the same snapshot as
// User.resetIfStale(), so the Búa Daniel can still restore it — instead of
// the new shield quietly reviving it on the next read. (Before, that only
// happened for students who hadn't opened the dashboard yet that day.)
async function finalizeLostStreak(userId) {
  await coverMissedDaysWithShields(User, userId).catch(() => 0);
  const today = getVNDay(new Date());
  // getVNDay(lastActivityDate) <= today - 2 days, for both day-bucketed
  // and raw stored values.
  await User.updateOne(
    { _id: userId, learningStreak: { $gt: 0 }, lastActivityDate: { $lt: new Date(today.getTime() - 24 * HOUR - 7 * HOUR) } },
    [{ $set: { previousStreak: '$learningStreak', streakLostAt: today, learningStreak: 0 } }],
    { updatePipeline: true }
  );
}

// `qty` copies in one purchase (1..MAX_BUY_QTY) — all or nothing: the
// wallet must cover qty × price and a capped item must still have room for
// all of them.
async function buyItem(userId, key, qty = 1) {
  const item = ITEM_BY_KEY[key];
  if (!item) return { status: 'not_found' };
  const n = Number(qty);
  if (!Number.isInteger(n) || n < 1 || n > MAX_BUY_QTY) return { status: 'invalid_qty', max: MAX_BUY_QTY };
  const pre = await User.findById(userId).select('role activePet').lean();
  if (!pre || !isFlameRole(pre.role)) return { status: 'forbidden' };
  await shopConfig.refresh();
  if (!shopConfig.isListed('item', item)) return { status: 'not_for_sale' };
  const price = shopConfig.priceOf('item', item);
  await seedWallet(userId);
  if (key === 'iceShield') await finalizeLostStreak(userId);
  const field = itemField(item);
  const total = price * n;
  const cap = capFor(item, pre.activePet);
  const filter = { _id: userId, flameWallet: { $gte: total } };
  if (cap) filter[field] = { $not: { $gt: cap - n } };
  const u = await User.findOneAndUpdate(filter, { $inc: { flameWallet: -total, [field]: n } }, { returnDocument: 'after' })
    .select(`flameWallet ${field}`).lean();
  if (!u) {
    const cur = await User.findById(userId).select(`flameWallet ${field}`).lean();
    const owned = ownedOf(cur, item);
    if (cap && owned + n > cap) return { status: 'max_owned', max: cap, left: Math.max(0, cap - owned) };
    return { status: 'not_enough', wallet: cur.flameWallet || 0, price: total };
  }
  await recordPurchase(userId, 'item', { ...item, price }, n);
  return { status: 'ok', wallet: u.flameWallet, owned: ownedOf(u, item), qty: n };
}

async function buyPet(userId, petId) {
  const pet = PET_BY_ID[petId];
  if (!pet) return { status: 'not_found' };
  if (!(await assertPlayer(userId))) return { status: 'forbidden' };
  // Already gifted to them and waiting in the Hộp thư — buying it would
  // leave that gift unclaimable (one of each pet).
  if (await hasPendingPet(userId, petId)) return { status: 'gift_pending' };
  await shopConfig.refresh();
  if (!shopConfig.isListed('pet', pet)) return { status: 'not_for_sale' };
  const price = shopConfig.priceOf('pet', pet);
  await seedWallet(userId);
  // A first pet goes straight out for a walk.
  const u = await User.findOneAndUpdate(
    { _id: userId, flameWallet: { $gte: price }, pets: { $ne: petId } },
    [{
      $set: {
        flameWallet: { $subtract: ['$flameWallet', price] },
        pets: { $concatArrays: [{ $ifNull: ['$pets', []] }, [petId]] },
        activePet: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$activePet', ''] } }, 0] }, '$activePet', petId] },
      },
    }],
    { returnDocument: 'after', updatePipeline: true }
  ).select('flameWallet activePet').lean();
  if (!u) {
    const cur = await User.findById(userId).select('flameWallet pets').lean();
    if ((cur.pets || []).includes(petId)) return { status: 'already_owned' };
    return { status: 'not_enough', wallet: cur.flameWallet || 0, price };
  }
  await recordPurchase(userId, 'pet', { ...pet, price });
  return { status: 'ok', wallet: u.flameWallet, activePet: u.activePet };
}

// ── Dắt đi dạo: up to MAX_WALKERS linh thú at once ─────────────
// activePet leads (its skill, the daily 🎁, study XP, the 🎀 phụ kiện);
// walkPets are the others walking with it (pets.js draws them all).
const MAX_WALKERS = 3;

// [leader, ...companions] from a user doc: owned, no repeats, ≤ MAX_WALKERS.
function walkersOf(u) {
  const owned = new Set(u.pets || []);
  const out = [];
  [u.activePet, ...(u.walkPets || [])].forEach((id) => {
    if (id && owned.has(id) && PET_BY_ID[id] && !out.includes(id) && out.length < MAX_WALKERS) out.push(id);
  });
  return out;
}

// `u` = the doc before (pets activePet walkPets equipped petAccs): when the
// lead changes hands, each pet keeps its own 🎀 (equipped.petAcc ↔ petAccs).
async function saveWalkers(userId, list, u) {
  const filter = list.length ? { _id: userId, pets: { $all: list } } : { _id: userId };
  const set = { activePet: list[0] || '', walkPets: list.slice(1) };
  const oldLead = (u && u.activePet) || '';
  if (u && oldLead !== set.activePet) {
    const accs = rawAccs(u);
    const leadAcc = (u.equipped && u.equipped.petAcc) || '';
    if (oldLead && leadAcc) accs[oldLead] = leadAcc;
    else if (oldLead) delete accs[oldLead];
    set['equipped.petAcc'] = (set.activePet && accs[set.activePet]) || '';
    delete accs[set.activePet];
    set.petAccs = accs;
  }
  const res = await User.updateOne(filter, { $set: set });
  if (res.matchedCount !== 1) return { status: 'not_owned' };
  return { status: 'ok', activePet: list[0] || '', walkPets: list.slice(1) };
}

// PUT /shop/pet: `petId` leads the walk ('' = every pet goes home). The old
// leader keeps walking behind it; past MAX_WALKERS the last one goes home.
async function setActivePet(userId, petId) {
  if (petId && !PET_BY_ID[petId]) return { status: 'not_found' };
  const u = await User.findById(userId).select('pets activePet walkPets equipped petAccs').lean();
  if (!petId) return saveWalkers(userId, [], u);
  if (!u || !(u.pets || []).includes(petId)) return { status: 'not_owned' };
  return saveWalkers(userId, [petId, ...walkersOf(u).filter(id => id !== petId)].slice(0, MAX_WALKERS), u);
}

// PUT /shop/pet/walk { petId, on }: one more pet out walking (it leads when
// none is out), or one pet home (a companion takes the lead after the leader).
async function setPetWalking(userId, petId, on) {
  if (!PET_BY_ID[petId]) return { status: 'not_found' };
  const u = await User.findById(userId).select('pets activePet walkPets equipped petAccs').lean();
  if (!u || !(u.pets || []).includes(petId)) return { status: 'not_owned' };
  let list = walkersOf(u);
  if (on && !list.includes(petId)) {
    if (list.length >= MAX_WALKERS) return { status: 'walk_full' };
    list = [...list, petId];
  } else if (!on) list = list.filter(id => id !== petId);
  return saveWalkers(userId, list, u);
}

// After a pet left the kho (sold / given away): its 🎀 is free again, and a
// companion that took the lead brings its own. `pre` = the doc before.
async function settleAccsAfterLeave(userId, pre, petId, newLead) {
  if (!pre) return;
  const accs = rawAccs(pre);
  const set = {};
  delete accs[petId];
  if (pre.activePet === petId) {
    set['equipped.petAcc'] = (newLead && accs[newLead]) || '';
    delete accs[newLead];
  }
  set.petAccs = accs;
  await User.updateOne({ _id: userId }, { $set: set });
}

// Update-pipeline stages for a pet leaving the kho (sold / given away): it
// stops walking, and when it led, the first companion takes the lead.
function leaveWalkStages(petId) {
  return [
    { $set: { walkPets: { $filter: { input: { $ifNull: ['$walkPets', []] }, cond: { $ne: ['$$this', petId] } } } } },
    {
      $set: {
        activePet: { $cond: [{ $eq: ['$activePet', petId] }, { $ifNull: [{ $arrayElemAt: ['$walkPets', 0] }, ''] }, '$activePet'] },
        walkPets: { $cond: [{ $eq: ['$activePet', petId] }, { $slice: ['$walkPets', 1, MAX_WALKERS] }, '$walkPets'] },
      },
    },
  ];
}

async function getActivePet(userId) {
  const u = await User.findById(userId).select('activePet').lean();
  return (u && u.activePet) || '';
}

// ── 🎁 Quà linh thú ──────────────────────────────────────────────
// Once per VN day, the pet out walking brings a gift (its PET_POWERS gift
// range of 🔥 into the ví lửa, plus a `drop` chance of a GIFT_DROPS item) —
// but only after the student has earned at least 1 🔥 from studying today,
// so it rewards studying, not just logging in. pets.js shows it as a 🎁 on
// the walking pet; the shop has a "Mở quà" button too.
//   'none' — no pet out · 'claimed' — opened today · 'study' — no 🔥
//   earned yet today · 'ready'
async function petGiftStatus(u) {
  if (!petPower(u.activePet)) return 'none';
  if (sameDay(u.petGiftDay, getVNDay(new Date()))) return 'claimed';
  return (await streakBonusEarnedToday(u._id)) >= 1 ? 'ready' : 'study';
}

async function activePetView(u) {
  const lv = petLevel(xpOf(u, u.activePet));
  const power = petPower(u.activePet, lv.level);
  if (!power) return null;
  const meta = PET_BY_ID[u.activePet];
  const today = getVNDay(new Date());
  return {
    id: meta.id, name: meta.name, skill: meta.skill,
    // Lên cấp: XP bar + what the level adds to the daily gift.
    lv, giftRange: power.gift, giftBonus: levelGiftBonus(lv.level), drop: power.drop,
    acc: equippedOf(u).petAcc,
    gift: await petGiftStatus(u),
    guard: power.guard
      ? { max: power.guard, used: sameDay(u.petGuardDay, today) ? (u.petGuardUsed || 0) : 0, reflect: !!power.reflect }
      : null,
  };
}

// GET /api/shop/pet (pets.js): which pet walks, and whether it carries a 🎁.
async function getPetState(userId) {
  const u = await User.findById(userId).select('pets activePet walkPets petAccs petGiftDay petXp cosmetics equipped shopItems').lean();
  if (!u) return { activePet: '', gift: 'none', acc: '', lv: 1, treats: 0, walk: [] };
  return {
    activePet: u.activePet || '', gift: await petGiftStatus(u),
    // The other pets walking with it, each drawn at its own level.
    walk: walkersOf(u).filter(id => id !== u.activePet).map(id => ({ id, lv: levelOf(u, id), acc: accOfPet(u, id) })),
    // pets.js draws the 🎀 phụ kiện and the level look on the walker.
    acc: equippedOf(u).petAcc, lv: u.activePet ? levelOf(u, u.activePet) : 1,
    // 🍪 Bánh Thưởng owned: a click on the walker offers "Thả bánh".
    treats: (u.shopItems && u.shopItems.petTreat) || 0,
    // 🌿 Nhân Sâm Trăm Năm owned: a second "Cho ăn" button (2× the XP).
    ginseng: (u.shopItems && u.shopItems.petGinseng) || 0,
  };
}

function randInt([lo, hi]) { return lo + Math.floor(Math.random() * (hi - lo + 1)); }

// A weighted GIFT_DROPS pick; a Khiên Băng with no room left becomes a cake.
// A pet with dropKey (Phượng Hoàng: Khiên Băng) always drops that item.
function pickDrop(u, power) {
  const total = GIFT_DROPS.reduce((sum, [, w]) => sum + w, 0);
  let r = Math.random() * total;
  let key = GIFT_DROPS[GIFT_DROPS.length - 1][0];
  for (const [k, w] of GIFT_DROPS) { r -= w; if (r < 0) { key = k; break; } }
  if (power && power.dropKey && ITEM_BY_KEY[power.dropKey]) key = power.dropKey;
  if (key === 'iceShield') {
    const item = ITEM_BY_KEY.iceShield;
    if (ownedOf(u, item) >= capFor(item, u.activePet)) key = 'cake';
  }
  return key;
}

async function claimPetGift(userId) {
  const u = await User.findById(userId).select('role activePet petGiftDay shopItems petXp').lean();
  if (!u || !isFlameRole(u.role)) return { status: 'forbidden' };
  const power = petPower(u.activePet, levelOf(u, u.activePet));
  if (!power) return { status: 'no_pet' };
  const today = getVNDay(new Date());
  if (sameDay(u.petGiftDay, today)) return { status: 'gift_claimed' };
  if ((await streakBonusEarnedToday(userId)) < 1) return { status: 'gift_study' };
  const flames = randInt(power.gift);
  const drop = Math.random() < power.drop ? pickDrop(u, power) : null;
  const inc = { flameWallet: flames };
  if (drop) inc[itemField(ITEM_BY_KEY[drop])] = 1;
  // Guarded on the pet read above and "not opened today", so two tabs (or
  // a pet swap mid-click) can only ever open one gift.
  const got = await User.findOneAndUpdate(
    { _id: userId, activePet: u.activePet, petGiftDay: { $ne: today } },
    { $set: { petGiftDay: today }, $inc: inc },
    { returnDocument: 'after' }
  ).select('flameWallet').lean();
  if (!got) return { status: 'gift_claimed' };
  return {
    status: 'ok', petId: u.activePet, petName: PET_BY_ID[u.activePet].name,
    flames, item: drop ? giftView(ITEM_BY_KEY[drop], 1) : null, wallet: got.flameWallet,
  };
}

// Spends one of `key` atomically; returns the updated doc or null.
function spendOne(userId, key, extraFilter, update) {
  return User.findOneAndUpdate(
    { _id: userId, [`shopItems.${key}`]: { $gte: 1 }, ...extraFilter },
    { ...update, $inc: { [`shopItems.${key}`]: -1, ...((update && update.$inc) || {}) } },
    { returnDocument: 'after' }
  ).lean();
}

async function useItem(userId, key, opts = {}) {
  const item = ITEM_BY_KEY[key];
  if (!item) return { status: 'not_found' };
  if (item.usage !== 'manual') return { status: 'not_manual' };

  if (key === 'hopeHammer') {
    // Settle a previous day's bet first, so the new one starts clean.
    await settleHopeHammer(userId);
    const pre = await User.findById(userId).select('hopeHammerDay shopItems activePet').lean();
    if (!pre) return { status: 'not_found' };
    if (pre.hopeHammerDay) return { status: 'already_active' };
    if (!((pre.shopItems || {}).hopeHammer >= 1)) return { status: 'none_left' };
    // Shiba's Cổ Vũ lowers the quota; it is fixed now, for the whole bet.
    const quota = (petPower(pre.activePet) || {}).hopeQuota || HOPE_QUOTA;
    // 🔥 earned per day is capped (streakBonusService) — once less than the
    // quota is left today, the bet could only be lost, so it isn't offered.
    const left = Math.max(0, DAILY_STREAK_BONUS_CAP - await streakBonusEarnedToday(userId));
    if (left < quota) return { status: 'hope_too_late', left, quota };
    const today = getVNDay(new Date());
    const u = await spendOne(userId, 'hopeHammer', { hopeHammerDay: null },
      { $set: { hopeHammerDay: today, hopeHammerBase: 0, hopeHammerQuota: quota } });
    if (!u) {
      const cur = await User.findById(userId).select('hopeHammerDay shopItems').lean();
      if (cur && cur.hopeHammerDay) return { status: 'already_active' };
      return { status: 'none_left' };
    }
    return { status: 'ok', owned: u.shopItems.hopeHammer, hope: { base: 0, quota, penalty: HOPE_PENALTY } };
  }

  // 🍪 Bánh Thưởng / 🌿 Nhân Sâm: +TREAT_XP_BY_KEY XP to a pet out walking —
  // `opts.petId` (one of the walkers the student clicked), else the leader.
  if (TREAT_XP_BY_KEY[key]) {
    const pre = await User.findById(userId).select('activePet walkPets pets').lean();
    const walking = pre ? walkersOf(pre) : [];
    const petId = opts.petId ? (walking.includes(opts.petId) ? opts.petId : '') : walking[0];
    if (!petId) return { status: 'no_pet' };
    const u = await spendOne(userId, key, { pets: petId, $or: [{ activePet: petId }, { walkPets: petId }] }, {});
    if (!u) return { status: 'none_left' };
    const xp = await creditPetXp(User, userId, petId, TREAT_XP_BY_KEY[key], { companion: true });
    if (!xp) {
      await User.updateOne({ _id: userId }, { $inc: { [`shopItems.${key}`]: 1 } });
      return { status: 'no_pet' };
    }
    return {
      status: 'ok', key, owned: u.shopItems[key], petId, petName: PET_BY_ID[petId].name,
      xpGain: xp.gain, lv: petLevel(xp.xp), leveledUp: xp.leveledUp,
    };
  }

  // Khăn Lau Diệu Kì: wipes the cake off the student's own avatar now.
  if (key === 'towel') {
    const u = await spendOne(userId, 'towel', { cakedUntil: { $gt: new Date() } },
      { $set: { cakedUntil: null, cakedBy: '' } });
    if (u) return { status: 'ok', owned: u.shopItems.towel };
    const cur = await User.findById(userId).select('cakedUntil').lean();
    return { status: cur && isActive(cur.cakedUntil) ? 'none_left' : 'not_caked' };
  }

  // Timed effects: a renewal stacks on top of the current end. Spend and
  // extend in ONE update, computed from the stored end — reading it first
  // let two quick clicks (or two tabs) both extend from the same value, so
  // two crowns were spent for 7 days.
  const field = key === 'crown' ? 'crownUntil' : 'invisibleUntil';
  const ms = key === 'crown' ? CROWN_DAYS * 24 * HOUR : CLOAK_HOURS * HOUR;
  const slot = `shopItems.${key}`;
  const u = await User.findOneAndUpdate(
    { _id: userId, [slot]: { $gte: 1 } },
    [{
      $set: {
        [slot]: { $subtract: [`$${slot}`, 1] },
        [field]: { $add: [{ $max: ['$$NOW', { $ifNull: [`$${field}`, '$$NOW'] }] }, ms] },
      },
    }],
    { returnDocument: 'after', updatePipeline: true }
  ).select(`${slot} ${field}`).lean();
  if (!u) return { status: 'none_left' };
  return { status: 'ok', owned: u.shopItems[key], until: u[field] };
}

// ── 🎨 Đồ trang trí ────────────────────────────────────────────────
// Bought once (kept forever, not sellable), then equipped one per slot.
// A first item in an empty slot is equipped straight away.
async function buyCosmetic(userId, key) {
  const c = COSMETIC_BY_KEY[key];
  if (!c) return { status: 'not_found' };
  if (!(await assertPlayer(userId))) return { status: 'forbidden' };
  await shopConfig.refresh();
  if (!shopConfig.isListed('cosmetic', c)) return { status: 'not_for_sale' };
  const price = shopConfig.priceOf('cosmetic', c);
  await seedWallet(userId);
  const slotPath = `equipped.${c.slot}`;
  const u = await User.findOneAndUpdate(
    { _id: userId, flameWallet: { $gte: price }, cosmetics: { $ne: key } },
    [{
      $set: {
        flameWallet: { $subtract: ['$flameWallet', price] },
        cosmetics: { $concatArrays: [{ $ifNull: ['$cosmetics', []] }, [key]] },
        [slotPath]: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: [`$${slotPath}`, ''] } }, 0] }, `$${slotPath}`, key] },
      },
    }],
    { returnDocument: 'after', updatePipeline: true }
  ).select('flameWallet cosmetics equipped').lean();
  if (!u) {
    const cur = await User.findById(userId).select('flameWallet cosmetics').lean();
    if ((cur.cosmetics || []).includes(key)) return { status: 'already_owned_cosmetic' };
    return { status: 'not_enough', wallet: cur.flameWallet || 0, price };
  }
  await recordPurchase(userId, 'cosmetic', { ...c, price });
  return { status: 'ok', wallet: u.flameWallet, equipped: equippedOf(u) };
}

// key '' takes the slot off. 🎀 petAcc: `petId` picks the pet (default:
// the leader); an accessory another pet wore moves over to it.
async function equipCosmetic(userId, slot, key, petId) {
  if (!COSMETIC_SLOTS[slot]) return { status: 'not_found' };
  if (key) {
    const c = COSMETIC_BY_KEY[key];
    if (!c || c.slot !== slot) return { status: 'not_found' };
  }
  if (slot === 'petAcc') return equipPetAcc(userId, key, petId);
  const filter = key ? { _id: userId, cosmetics: key } : { _id: userId };
  const u = await User.findOneAndUpdate(filter, { $set: { [`equipped.${slot}`]: key || '' } }, { returnDocument: 'after' })
    .select('cosmetics equipped').lean();
  if (!u) return { status: 'not_owned_cosmetic' };
  return { status: 'ok', equipped: equippedOf(u) };
}

async function equipPetAcc(userId, key, petId) {
  const u = await User.findById(userId).select('pets activePet cosmetics equipped petAccs').lean();
  if (!u) return { status: 'not_owned_cosmetic' };
  if (key && !(u.cosmetics || []).includes(key)) return { status: 'not_owned_cosmetic' };
  const target = petId || u.activePet || '';
  if (petId && !(u.pets || []).includes(petId)) return { status: 'not_owned' };
  const accs = rawAccs(u);
  let leadAcc = (u.equipped && u.equipped.petAcc) || '';
  let movedFrom = '';
  if (key) {
    for (const [id, k] of Object.entries(accs)) if (k === key && id !== target) { delete accs[id]; movedFrom = id; }
    if (leadAcc === key && target !== (u.activePet || '')) { leadAcc = ''; movedFrom = u.activePet || ''; }
  }
  if (!target || target === u.activePet) leadAcc = key || '';
  else if (key) accs[target] = key;
  else delete accs[target];
  const after = await User.findOneAndUpdate(
    key ? { _id: userId, cosmetics: key } : { _id: userId },
    { $set: { 'equipped.petAcc': leadAcc, petAccs: accs } },
    { returnDocument: 'after' }
  ).select('pets activePet cosmetics equipped petAccs').lean();
  if (!after) return { status: 'not_owned_cosmetic' };
  return {
    status: 'ok', equipped: equippedOf(after), petAccs: petAccsOf(after),
    // The pet that had it before (the page says "chuyển từ …")
    movedFrom: movedFrom && PET_BY_ID[movedFrom] ? { id: movedFrom, name: PET_BY_ID[movedFrom].name } : null,
  };
}

// How long a cake stays on someone — Rồng Con's Lửa Rồng melts it sooner.
function cakeMsFor(activePet) {
  return ((petPower(activePet) || {}).cakeHours || CAKE_HOURS) * HOUR;
}

// Best-effort note in someone's Hộp thư (the bell) about a shop skill or
// item used on them. Never fails the action that caused it.
async function notifyPlayer(from, toId, subject, body) {
  try {
    await Message.create({ fromId: from._id, fromName: displayName(from), toId, subject, body, type: 'personal' });
  } catch (err) {
    console.error('[shop] notifyPlayer failed:', err.message);
  }
}

// Takes one of today's Hộ Thể blocks of the target's pet (PET_POWERS
// guard); false when none are left or no guard pet is out. Atomic per block.
async function reserveGuard(target, power) {
  if (!power || !power.guard) return false;
  const today = getVNDay(new Date());
  const res = await User.updateOne(
    {
      _id: target._id, activePet: target.activePet,
      $or: [{ petGuardDay: { $ne: today } }, { petGuardUsed: { $lt: power.guard } }],
    },
    [{
      $set: {
        petGuardUsed: { $cond: [{ $eq: ['$petGuardDay', today] }, { $add: [{ $ifNull: ['$petGuardUsed', 0] }, 1] }, 1] },
        petGuardDay: today,
      },
    }],
    { updatePipeline: true }
  );
  return res.modifiedCount === 1;
}

// Bánh Kem: check the target, spend the cake, then land it; if someone
// else's cake landed in between (already covered in cake) refund it.
// A target whose walking pet has Hộ Thể (Susano, Thập Vĩ) blocks it while
// today's blocks last; a pet with reflect lands it on the thrower instead.
// outcome: 'hit' | 'blocked' | 'reflected'.
async function throwCake(userId, targetId) {
  if (!targetId || String(targetId) === String(userId)) return { status: 'invalid_target' };
  const thrower = await User.findById(userId).select('firstName lastName username role activePet').lean();
  if (!thrower || !isFlameRole(thrower.role)) return { status: 'forbidden' };
  const target = mongoose.isValidObjectId(targetId)
    ? await User.findById(targetId).select('role isBanned cakedUntil activePet firstName lastName username').lean()
    : null;
  if (!target || !isFlameRole(target.role) || target.isBanned) return { status: 'target_not_found' };
  // Blocking someone stops their cakes too (gifts and duels already did) —
  // a cake puts the thrower's name on the target's avatar for a day.
  if (await blockedEitherWay(userId, targetId)) return { status: 'cake_blocked' };
  if (isActive(target.cakedUntil)) return { status: 'already_caked' };

  const spent = await spendOne(userId, 'cake', {}, {});
  if (!spent) return { status: 'none_left' };

  const power = petPower(target.activePet);
  if (await reserveGuard(target, power)) {
    const petName = PET_BY_ID[target.activePet].name;
    let outcome = 'blocked';
    if (power.reflect) {
      const back = await User.updateOne(
        { _id: userId, $or: [{ cakedUntil: null }, { cakedUntil: { $lte: new Date() } }] },
        { $set: { cakedUntil: new Date(Date.now() + cakeMsFor(thrower.activePet)), cakedBy: `${petName} của ${displayName(target)} (phản đòn)` } }
      );
      if (back.modifiedCount === 1) outcome = 'reflected';
    }
    await notifyPlayer(thrower, target._id,
      `🛡️ ${petName} đã chặn bánh kem của ${displayName(thrower)}!`,
      `${displayName(thrower)} vừa ném 🎂 vào bạn, nhưng ${petName} đã hộ thể chặn lại`
        + (outcome === 'reflected' ? ' và úp ngược bánh vào mặt người ném 😆' : '.') + ' Ảnh đại diện của bạn vẫn sạch bong ✨');
    return { status: 'ok', outcome, owned: spent.shopItems.cake, targetName: displayName(target), petName };
  }

  const hit = await User.findOneAndUpdate(
    {
      _id: targetId, role: { $in: FLAME_ROLES },
      $or: [{ cakedUntil: null }, { cakedUntil: { $lte: new Date() } }],
    },
    { $set: { cakedUntil: new Date(Date.now() + cakeMsFor(target.activePet)), cakedBy: displayName(thrower) } },
    { returnDocument: 'after' }
  ).select('firstName lastName username').lean();
  if (!hit) {
    await User.updateOne({ _id: userId }, { $inc: { 'shopItems.cake': 1 } });
    return { status: 'already_caked' };
  }
  return { status: 'ok', outcome: 'hit', owned: spent.shopItems.cake, targetName: displayName(hit) };
}

// 🔍 Kính Soi: tears the Áo Tàng Hình off another player at once. Spent
// first, refunded if the cloak was already gone by the time it landed.
async function useLens(userId, targetId) {
  if (!targetId || String(targetId) === String(userId)) return { status: 'invalid_lens_target' };
  const user = await User.findById(userId).select('firstName lastName username role').lean();
  if (!user || !isFlameRole(user.role)) return { status: 'forbidden' };
  const target = mongoose.isValidObjectId(targetId)
    ? await User.findById(targetId).select('role isBanned invisibleUntil firstName lastName username').lean()
    : null;
  if (!target || !isFlameRole(target.role) || target.isBanned) return { status: 'target_not_found' };
  if (!isActive(target.invisibleUntil)) return { status: 'not_hidden' };

  const spent = await spendOne(userId, 'lens', {}, {});
  if (!spent) return { status: 'none_left' };
  const torn = await User.updateOne({ _id: targetId, invisibleUntil: { $gt: new Date() } }, { $set: { invisibleUntil: null } });
  if (torn.modifiedCount !== 1) {
    await User.updateOne({ _id: userId }, { $inc: { 'shopItems.lens': 1 } });
    return { status: 'not_hidden' };
  }
  await notifyPlayer(user, target._id,
    `🔍 ${displayName(user)} đã soi thủng Áo Tàng Hình của bạn!`,
    `${displayName(user)} vừa dùng 🔍 Kính Soi — Áo Tàng Hình của bạn rách rồi, cả BXH lại thấy số 🔥 thật của bạn.`);
  return { status: 'ok', owned: spent.shopItems.lens, targetName: displayName(target) };
}

// Kho đồ (profile.html): sell one owned item / a linh thú back for half
// its price (rounded down). Selling the pet that is out walking sends it
// home (activePet → ''). A Búa Hi Vọng already in play can't be sold —
// it has left the inventory the moment it was used.
function sellPrice(price) { return Math.floor(price / 2); }

async function sellItem(userId, key) {
  const item = ITEM_BY_KEY[key];
  if (!item) return { status: 'not_found' };
  if (item.sellable === false) return { status: 'not_sellable' };
  await shopConfig.refresh();
  const refund = sellPrice(shopConfig.priceOf('item', item));
  const u = await User.findOneAndUpdate(
    { _id: userId, [`shopItems.${key}`]: { $gte: 1 } },
    { $inc: { [`shopItems.${key}`]: -1, flameWallet: refund } },
    { returnDocument: 'after' }
  ).select('flameWallet shopItems').lean();
  if (!u) return { status: 'none_left' };
  return { status: 'ok', wallet: u.flameWallet, owned: u.shopItems[key], refund };
}

async function sellPet(userId, petId) {
  const pet = PET_BY_ID[petId];
  if (!pet) return { status: 'not_found' };
  await shopConfig.refresh();
  const refund = sellPrice(shopConfig.priceOf('pet', pet));
  const pre = await User.findById(userId).select('activePet equipped petAccs').lean();
  const u = await User.findOneAndUpdate(
    { _id: userId, pets: petId },
    [{
      $set: {
        flameWallet: { $add: [{ $ifNull: ['$flameWallet', 0] }, refund] },
        pets: { $filter: { input: '$pets', cond: { $ne: ['$$this', petId] } } },
      },
    }, ...leaveWalkStages(petId)],
    { returnDocument: 'after', updatePipeline: true }
  ).select('flameWallet activePet walkPets').lean();
  if (!u) return { status: 'not_owned' };
  await settleAccsAfterLeave(userId, pre, petId, u.activePet);
  return { status: 'ok', wallet: u.flameWallet, activePet: u.activePet || '', walkPets: u.walkPets || [], refund };
}

// ── Tặng quà (Kho đồ → 🎁 Tặng) ─────────────────────────────────
// Moves owned items / a linh thú from one player (student or teacher) to
// another — always through the recipient's Hộp thư. Taken from the giver
// first with a conditional update (so a double-click can't give away more
// than they hold), then attached to a 🎁 message (Message.giftItemKey/Qty,
// giftPetId); if that message can't be written, the giver gets it back.
// It only lands in the recipient's Kho đồ when they press "Nhận quà"
// (userMessageService.claimGift → landGift), under the same caps buying
// has (maxOwned, one of each pet).

const GIFT_SEARCH_LIMIT = 20;

async function blockedEitherWay(a, b) {
  return !!(await Block.exists({ $or: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] }));
}

async function giftTarget(userId, toId) {
  if (!toId || String(toId) === String(userId)) return { status: 'gift_self' };
  if (!mongoose.isValidObjectId(toId)) return { status: 'target_not_found' };
  const target = await User.findById(toId).select('role isBanned firstName lastName username').lean();
  if (!target || !isFlameRole(target.role) || target.isBanned) return { status: 'target_not_found' };
  if (await blockedEitherWay(userId, toId)) return { status: 'gift_blocked' };
  return { target };
}

// Who can receive a gift: other students/teachers, not banned, not blocked
// either way. `q` matches first/last name or username; with no `q`, the
// longest streaks come first (the people the giver sees on the BXH).
async function searchGiftRecipients(userId, q) {
  const filter = { role: { $in: FLAME_ROLES }, isBanned: { $ne: true }, _id: { $ne: userId } };
  const term = String(q || '').trim().slice(0, 50);
  // every word, any order, accents optional ("nguyen an" finds "Nguyễn Văn An")
  if (term) Object.assign(filter, userSearchFilter(term, ['firstName', 'lastName', 'username']) || {});
  const [users, blocks] = await Promise.all([
    User.find(filter).select('firstName lastName username avatar role')
      .sort({ learningStreak: -1, firstName: 1 }).limit(GIFT_SEARCH_LIMIT * 2).lean(),
    Block.find({ $or: [{ blockerId: userId }, { blockedId: userId }] }).select('blockerId blockedId').lean(),
  ]);
  const blocked = new Set(blocks.map(b => String(String(b.blockerId) === String(userId) ? b.blockedId : b.blockerId)));
  return users
    .filter(u => !blocked.has(String(u._id)))
    .slice(0, GIFT_SEARCH_LIMIT)
    .map(u => ({ _id: u._id, name: displayName(u), username: u.username, avatar: u.avatar || '', teacher: u.role === 'teacher' }));
}

// Gifts still waiting in someone's Hộp thư (not claimed, not deleted).
function pendingGiftFilter(toId, extra) {
  return { toId, isBroadcast: false, claimedBy: { $ne: toId }, deletedBy: { $ne: toId }, ...extra };
}

async function pendingItemQty(toId, key) {
  const rows = await Message.find(pendingGiftFilter(toId, { giftItemKey: key })).select('giftItemQty').lean();
  return rows.reduce((sum, m) => sum + (m.giftItemQty || 0), 0);
}

async function hasPendingPet(toId, petId) {
  return !!(await Message.exists(pendingGiftFilter(toId, { giftPetId: petId })));
}

// The 🎁 message that carries the gift (also the bell notification).
// Returns false if it couldn't be written, so the caller gives it back.
async function sendGiftMessage(giver, toId, what, attach) {
  try {
    const name = displayName(giver);
    await Message.create({
      fromId: giver._id, fromName: name, toId,
      subject: `🎁 ${name} đã tặng bạn ${what}`,
      body: `${name} vừa tặng bạn ${what} từ Cửa hàng lửa. Bấm "Nhận quà" bên dưới để cất quà vào Kho đồ (trang cá nhân) nhé!`,
      type: 'gift',
      ...attach,
    });
    return true;
  } catch (err) {
    console.error('[shop] sendGiftMessage failed:', err.message);
    return false;
  }
}

async function giftItem(userId, key, toId, qty = 1) {
  const item = ITEM_BY_KEY[key];
  if (!item) return { status: 'not_found' };
  const n = Number(qty);
  if (!Number.isInteger(n) || n < 1 || n > MAX_BUY_QTY) return { status: 'invalid_qty', max: MAX_BUY_QTY };
  const giver = await User.findById(userId).select('role firstName lastName username').lean();
  if (!giver || !isFlameRole(giver.role)) return { status: 'forbidden' };
  const t = await giftTarget(userId, toId);
  if (t.status) return t;
  const field = itemField(item);

  // Capped items: what they hold + what's already waiting in their Hộp thư.
  if (item.maxOwned) {
    const [cur, pending] = await Promise.all([
      User.findById(toId).select(`${field} activePet`).lean(),
      pendingItemQty(toId, key),
    ]);
    const cap = capFor(item, cur && cur.activePet);
    const left = Math.max(0, cap - ownedOf(cur, item) - pending);
    if (n > left) return { status: 'target_full', max: cap, left };
  }

  const taken = await User.findOneAndUpdate(
    { _id: userId, [field]: { $gte: n } },
    { $inc: { [field]: -n } },
    { returnDocument: 'after' }
  ).select(field).lean();
  if (!taken) return { status: 'none_left' };

  const what = `${n > 1 ? n + ' × ' : ''}${item.emoji} ${item.name}`;
  if (!(await sendGiftMessage(giver, toId, what, { giftItemKey: key, giftItemQty: n }))) {
    await User.updateOne({ _id: userId }, { $inc: { [field]: n } });
    return { status: 'gift_failed' };
  }
  return { status: 'ok', owned: ownedOf(taken, item), qty: n, targetName: displayName(t.target) };
}

async function giftPet(userId, petId, toId) {
  const pet = PET_BY_ID[petId];
  if (!pet) return { status: 'not_found' };
  const giver = await User.findById(userId).select('role firstName lastName username').lean();
  if (!giver || !isFlameRole(giver.role)) return { status: 'forbidden' };
  const t = await giftTarget(userId, toId);
  if (t.status) return t;
  if (await User.exists({ _id: toId, pets: petId }) || await hasPendingPet(toId, petId)) {
    return { status: 'target_has_pet' };
  }

  // Out of the giver's kho; if it was out walking, it comes home first.
  const pre = await User.findById(userId).select('activePet equipped petAccs').lean();
  const taken = await User.findOneAndUpdate(
    { _id: userId, pets: petId },
    [{
      $set: {
        pets: { $filter: { input: '$pets', cond: { $ne: ['$$this', petId] } } },
      },
    }, ...leaveWalkStages(petId)],
    { returnDocument: 'after', updatePipeline: true }
  ).select('activePet walkPets').lean();
  if (!taken) return { status: 'not_owned' };
  await settleAccsAfterLeave(userId, pre, petId, taken.activePet);

  if (!(await sendGiftMessage(giver, toId, `linh thú 🐾 ${pet.name}`, { giftPetId: petId }))) {
    await User.updateOne({ _id: userId, pets: { $ne: petId } }, { $push: { pets: petId } });
    return { status: 'gift_failed' };
  }
  return { status: 'ok', activePet: taken.activePet || '', walkPets: taken.walkPets || [], targetName: displayName(t.target) };
}

// "Nhận quà" on a 🎁 message: puts its item / linh thú into the
// recipient's Kho đồ under the same caps as buying. On a cap the caller
// leaves the gift in the message to claim later (after a shield is used,
// the duplicate pet sold…).
async function landGift(userId, { giftItemKey, giftItemQty, giftPetId }) {
  if (giftPetId) {
    const pet = PET_BY_ID[giftPetId];
    if (!pet) return { status: 'not_found' };
    // Straight out for a walk if they had none out.
    const u = await User.findOneAndUpdate(
      { _id: userId, pets: { $ne: giftPetId } },
      [{
        $set: {
          pets: { $concatArrays: [{ $ifNull: ['$pets', []] }, [giftPetId]] },
          activePet: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ['$activePet', ''] } }, 0] }, '$activePet', giftPetId] },
        },
      }],
      { returnDocument: 'after', updatePipeline: true }
    ).select('activePet').lean();
    if (!u) return { status: 'already_owned' };
    return { status: 'ok', pet: { id: pet.id, name: pet.name }, activePet: u.activePet || '' };
  }
  const item = ITEM_BY_KEY[giftItemKey];
  const n = Number(giftItemQty) || 0;
  if (!item || n < 1) return { status: 'not_found' };
  const field = itemField(item);
  const filter = { _id: userId };
  let cap = 0;
  if (item.maxOwned) {
    const cur = await User.findById(userId).select('activePet').lean();
    cap = capFor(item, cur && cur.activePet);
    filter[field] = { $not: { $gt: cap - n } };
  }
  const u = await User.findOneAndUpdate(filter, { $inc: { [field]: n } }, { returnDocument: 'after' }).select(field).lean();
  if (!u) return { status: 'max_owned', max: cap };
  return { status: 'ok', item: giftView(item, n), owned: ownedOf(u, item) };
}

function giftView(item, qty) {
  return { key: item.key, name: item.name, emoji: item.emoji, image: item.image || '', qty };
}

// What a 🎁 message carries (item or linh thú), for the Hộp thư gift box.
function describeGift(m) {
  const pet = m.giftPetId && PET_BY_ID[m.giftPetId];
  if (pet) return { giftPet: { id: pet.id, name: pet.name } };
  const item = m.giftItemKey && ITEM_BY_KEY[m.giftItemKey];
  if (item && m.giftItemQty > 0) return { giftItem: giftView(item, m.giftItemQty) };
  return null;
}

// Decorations for the BXH rows (userService.rankedStreaks): which linh
// thú sits next to the name, crown, cloak, cake.
function boardDecor(u) {
  const eq = equippedOf(u);
  const title = eq.title && COSMETIC_BY_KEY[eq.title];
  return {
    pet: u.activePet || '',
    crown: isActive(u.crownUntil),
    hidden: isActive(u.invisibleUntil),
    cakedBy: isActive(u.cakedUntil) ? (u.cakedBy || 'Ai đó') : '',
    // 🎨 + the pet's level (pets.js draws petAcc and the Lv 5/10 look)
    frame: eq.frame, nameFx: eq.nameFx, title: title ? title.text : '', petAcc: eq.petAcc,
    petLv: u.activePet ? levelOf(u, u.activePet) : 1,
  };
}

// The User fields boardDecor() reads — select these on every BXH query.
const DECOR_FIELDS = 'activePet crownUntil invisibleUntil cakedUntil cakedBy cosmetics equipped petXp';

module.exports = {
  getState, getFeed, getAnnouncements, announceLogin, getCakeNotice, buyItem, buyPet, setActivePet, setPetWalking, getActivePet, useItem, throwCake, sellItem, sellPet,
  getPetState, claimPetGift, useLens, displayName,
  settleHopeHammer, settleAllHopeHammers, seedWallet, boardDecor, DECOR_FIELDS, equippedOf,
  buyCosmetic, equipCosmetic,
  giftItem, giftPet, searchGiftRecipients, landGift, describeGift, hasPendingPet,
};
