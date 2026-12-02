'use strict';

// Cửa hàng lửa — admin settings (models/ShopConfig.js) on top of the
// catalog in constants/shop.js: price overrides, items taken off sale,
// timed 🎉 events (discount + event-only cosmetics) and 🎁 Đổi quà thật.
// Cached for REFRESH_MS, so every process follows a save within 30 s; the
// saving process reloads at once. Callers `await refresh()` first, then use
// the sync helpers (priceOf, isListed…) on the loaded copy.
const ShopConfig = require('../models/ShopConfig');
const {
  ITEMS, PETS, COSMETICS, REWARDS, MAX_EVENT_DISCOUNT, EVENT_TEMPLATES,
} = require('../constants/shop');

const REFRESH_MS = 30 * 1000;
const KINDS = { item: ITEMS, pet: PETS, cosmetic: COSMETICS };
const SCOPE_OF = { item: 'items', pet: 'pets', cosmetic: 'cosmetics' };
const keyOf = (entry) => entry.key || entry.id;

let cfg = { prices: {}, disabled: new Set(), events: [], rewards: REWARDS.map(r => ({ ...r })) };
let loadedAt = 0;
let loading = null;

// Shipped rewards with the admin's overrides, then rewards the admin added.
function mergeRewards(saved) {
  const byKey = new Map((saved || []).map(r => [r.key, r]));
  const out = REWARDS.map(r => ({ ...r, ...(byKey.get(r.key) || {}) }));
  for (const r of saved || []) if (!REWARDS.some(d => d.key === r.key)) out.push({ ...r });
  return out;
}

function apply(doc) {
  const d = doc || {};
  const prices = d.prices instanceof Map ? Object.fromEntries(d.prices) : (d.prices || {});
  cfg = {
    prices,
    disabled: new Set(d.disabled || []),
    events: (d.events || []).map(e => ({ ...e, _id: String(e._id || '') })),
    rewards: mergeRewards(d.rewards),
    updatedAt: d.updatedAt || null,
    updatedBy: d.updatedBy || '',
  };
  loadedAt = Date.now();
}

async function refresh(force = false) {
  if (!force && Date.now() - loadedAt < REFRESH_MS) return cfg;
  if (!loading) {
    loading = ShopConfig.findOne({ key: 'main' }).lean()
      .then(apply)
      .catch((err) => { console.error('[shop-config] load failed:', err.message); loadedAt = Date.now(); })
      .finally(() => { loading = null; });
  }
  await loading;
  return cfg;
}

// ── Sync helpers (after refresh) ───────────────────────────────────
function activeEvents(now = Date.now()) {
  return cfg.events.filter(e => e.enabled !== false
    && new Date(e.startAt).getTime() <= now && new Date(e.endAt).getTime() > now);
}

// Best discount (%) among running events covering this kind.
function discountFor(kind, now) {
  let best = 0;
  for (const e of activeEvents(now)) {
    if (e.scope === 'all' || e.scope === SCOPE_OF[kind]) best = Math.max(best, Math.min(MAX_EVENT_DISCOUNT, e.discountPct || 0));
  }
  return best;
}

function basePrice(kind, entry) {
  const o = cfg.prices[`${kind}:${keyOf(entry)}`];
  return Number.isInteger(o) && o > 0 ? o : entry.price;
}

function priceOf(kind, entry, now) {
  const base = basePrice(kind, entry);
  const d = discountFor(kind, now);
  return d ? Math.max(1, Math.round(base * (100 - d) / 100)) : base;
}

// For sale right now: not switched off, and an eventOnly cosmetic only
// while a running event features it.
function isListed(kind, entry, now) {
  if (cfg.disabled.has(`${kind}:${keyOf(entry)}`)) return false;
  if (entry.eventOnly) return activeEvents(now).some(e => (e.featured || []).includes(keyOf(entry)));
  return true;
}

// The shop's view of one catalog entry: effective price, the base it was
// cut from (only when on sale), and whether it can be bought now.
function decorate(kind, entry, now) {
  const price = priceOf(kind, entry, now);
  const base = basePrice(kind, entry);
  return { price, basePrice: price < base ? base : undefined, listed: isListed(kind, entry, now) };
}

function rewards() { return cfg.rewards; }
function rewardByKey(key) { return cfg.rewards.find(r => r.key === key) || null; }

// What students see: running events (the best one first) and enabled rewards.
function publicState(now) {
  const events = activeEvents(now)
    .map(e => ({ name: e.name, emoji: e.emoji, endAt: e.endAt, discountPct: Math.min(MAX_EVENT_DISCOUNT, e.discountPct || 0), scope: e.scope, featured: e.featured || [] }))
    .sort((a, b) => b.discountPct - a.discountPct);
  return {
    events,
    rewards: cfg.rewards.filter(r => r.enabled).map(({ key, name, emoji, description, price, perMonth, stock }) => ({ key, name, emoji, description, price, perMonth, stock })),
  };
}

// ── Admin ─────────────────────────────────────────────────────────
function adminView() {
  return {
    catalog: Object.fromEntries(Object.entries(KINDS).map(([kind, list]) => [kind, list.map(e => ({
      key: keyOf(e), name: e.name, emoji: e.emoji || '', price: e.price, tier: e.tier || e.slot || '', eventOnly: !!e.eventOnly,
    }))])),
    prices: cfg.prices,
    disabled: [...cfg.disabled],
    events: cfg.events,
    rewards: cfg.rewards,
    defaults: { rewards: REWARDS },
    templates: EVENT_TEMPLATES,
    maxDiscount: MAX_EVENT_DISCOUNT,
    updatedAt: cfg.updatedAt, updatedBy: cfg.updatedBy,
  };
}

const KNOWN = new Set(Object.entries(KINDS).flatMap(([kind, list]) => list.map(e => `${kind}:${keyOf(e)}`)));
const EVENT_ONLY = new Set(COSMETICS.filter(c => c.eventOnly).map(c => c.key));
const int = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isInteger(Number(v)) ? Number(v) : NaN;

// Validates a whole settings object from the admin page. Returns
// { error } or { value } ready to save.
function validate(body = {}) {
  const prices = {};
  for (const [k, v] of Object.entries(body.prices || {})) {
    if (!KNOWN.has(k)) return { error: `Không có món "${k}".` };
    if (v === null || v === '') continue;
    const n = int(v);
    if (!(n >= 1 && n <= 100000)) return { error: `Giá của ${k} phải là số nguyên từ 1 đến 100000.` };
    prices[k] = n;
  }
  const disabled = [...new Set((body.disabled || []).map(String))];
  if (disabled.some(k => !KNOWN.has(k))) return { error: 'Danh sách món tắt có mục không tồn tại.' };

  const events = [];
  for (const e of body.events || []) {
    const name = String(e.name || '').trim().slice(0, 80);
    const startAt = new Date(e.startAt), endAt = new Date(e.endAt);
    const discountPct = int(e.discountPct || 0);
    if (!name) return { error: 'Sự kiện cần có tên.' };
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || endAt <= startAt) return { error: `Sự kiện "${name}": ngày kết thúc phải sau ngày bắt đầu.` };
    if (!(discountPct >= 0 && discountPct <= MAX_EVENT_DISCOUNT)) return { error: `Sự kiện "${name}": giảm giá từ 0 đến ${MAX_EVENT_DISCOUNT}%.` };
    const scope = ['all', 'items', 'pets', 'cosmetics'].includes(e.scope) ? e.scope : 'all';
    const featured = [...new Set((e.featured || []).map(String))];
    if (featured.some(k => !EVENT_ONLY.has(k))) return { error: `Sự kiện "${name}": chỉ chọn được món "chỉ bán trong sự kiện".` };
    const ev = { name, emoji: String(e.emoji || '🎉').slice(0, 8), startAt, endAt, discountPct, scope, featured, enabled: e.enabled !== false };
    if (e._id && /^[a-f0-9]{24}$/.test(String(e._id))) ev._id = String(e._id);
    events.push(ev);
  }

  const rewards = [];
  const seen = new Set();
  for (const r of body.rewards || []) {
    const key = String(r.key || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
    const name = String(r.name || '').trim().slice(0, 100);
    if (!key || !name) return { error: 'Mỗi phần quà cần mã và tên.' };
    if (seen.has(key)) return { error: `Mã quà "${key}" bị trùng.` };
    seen.add(key);
    const price = int(r.price), perMonth = int(r.perMonth ?? 0);
    const stock = r.stock === null || r.stock === '' || r.stock === undefined ? null : int(r.stock);
    if (!(price >= 1 && price <= 100000)) return { error: `Quà "${name}": giá từ 1 đến 100000 🔥.` };
    if (!(perMonth >= 0 && perMonth <= 100)) return { error: `Quà "${name}": giới hạn mỗi tháng từ 0 đến 100.` };
    if (stock !== null && !(stock >= 0)) return { error: `Quà "${name}": số lượng không hợp lệ.` };
    rewards.push({ key, name, emoji: String(r.emoji || '🎁').slice(0, 8), description: String(r.description || '').slice(0, 400), price, enabled: !!r.enabled, perMonth, stock });
  }
  return { value: { prices, disabled, events, rewards } };
}

async function save(body, by = '') {
  const v = validate(body);
  if (v.error) return { status: 'invalid', message: v.error };
  await ShopConfig.findOneAndUpdate(
    { key: 'main' },
    { $set: { ...v.value, updatedBy: by } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  await refresh(true);
  return { status: 'ok', config: adminView() };
}

// Tests: drop the cache so the next refresh() reads the DB.
function reset() { loadedAt = 0; apply(null); loadedAt = 0; }

module.exports = {
  refresh, reset, activeEvents, discountFor, basePrice, priceOf, isListed, decorate,
  rewards, rewardByKey, publicState, adminView, validate, save,
};
