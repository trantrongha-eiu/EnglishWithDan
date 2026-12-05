// @ts-check
/**
 * Cửa hàng lửa — 🎨 Đồ trang trí, linh thú lên cấp and the new pet tiers
 * (2026-11-27) in the React app (/app/shop, /app/profile?tab=inventory,
 * /app/leaderboard). React-only, so no old-page parity: the API is a small
 * stateful mock and the tests check what is on screen and what is sent.
 *
 * Run: npx playwright test student-app-shop-cosmetics
 *      E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PORT = 3437 + 100 * Number(process.env.TEST_PARALLEL_INDEX || 0);
const BASE = `http://localhost:${PORT}`;
const { ITEMS, PETS, COSMETICS, COSMETIC_SLOTS, petLevel, petSkill } = require(path.join(ROOT, 'backend', 'constants', 'shop.js'));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};
const USER = { _id: 'u1', id: 'u1', firstName: 'An', lastName: 'Trần', username: 'an', role: 'student', plan: 'premium' };
let server;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      send404(res); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, r));
});
test.afterAll(() => new Promise((r) => server.close(r)));

function makeState() {
  return {
    wallet: 200,
    pets: new Set(['meo', 'capy']),
    activePet: 'meo',
    xp: { meo: 104, capy: 3 },
    cosmetics: new Set(['fr_fire']),
    equipped: { frame: 'fr_fire', nameFx: '', title: '', petAcc: '' },
    treats: 2,
    sent: [],
  };
}

function shopBody(s) {
  const lv = petLevel(s.xp[s.activePet] || 0);
  const meta = PETS.find((p) => p.id === s.activePet);
  return {
    success: true,
    wallet: s.wallet,
    streak: 12,
    items: ITEMS.map((i) => ({ ...i, owned: i.key === 'petTreat' ? s.treats : 0, sellPrice: Math.floor(i.price / 2) })),
    pets: PETS.map((p) => ({ ...p, owned: s.pets.has(p.id), sellPrice: Math.floor(p.price / 2), lv: petLevel(s.xp[p.id] || 0),
      ...(s.sale ? { price: Math.round(p.price / 2), basePrice: p.price } : {}) })),
    danielHammer: { count: 0, canUse: false, previousStreak: 0 },
    activePet: s.activePet,
    pet: meta && {
      id: meta.id, name: meta.name, skill: meta.skill, gift: 'claimed', guard: null,
      lv, giftRange: [2 + Math.floor((lv.level - 1) / 3), 4 + Math.floor((lv.level - 1) / 3)], giftBonus: Math.floor((lv.level - 1) / 3), drop: 0.14,
      acc: s.equipped.petAcc,
    },
    cosmetics: COSMETICS.map((c) => ({ ...c, owned: s.cosmetics.has(c.key), listed: !c.eventOnly || !!(s.events || []).some((e) => e.featured.includes(c.key)) })),
    events: s.events || [], rewards: s.rewards || [], redemptions: s.redemptions || [],
    cosmeticSlots: COSMETIC_SLOTS,
    equipped: s.equipped,
    effects: {},
  };
}

function board(s) {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    _id: `p${i}`, name: `Học viên ${i + 1}`, avatar: '', streak: 40 - i * 3,
    pet: i === 0 ? 'kylan' : i === 1 ? 'capy' : '', petLv: i === 0 ? 10 : 5, petAcc: i === 0 ? 'ac_crown' : i === 1 ? 'ac_grad' : '',
    frame: ['fr_galaxy', 'fr_rainbow', 'fr_gold', '', 'fr_ice', ''][i], nameFx: ['nm_rainbow', '', 'nm_fire', 'nm_neon', '', ''][i],
    title: i === 0 ? '👑 Học Bá' : i === 2 ? '🐝 Chăm Như Ong' : '',
  }));
  rows.push({ _id: 'u1', name: 'An Trần', avatar: '', streak: 12, pet: s.activePet, petLv: petLevel(s.xp[s.activePet]).level, petAcc: s.equipped.petAcc, frame: s.equipped.frame, nameFx: s.equipped.nameFx, title: '' });
  return rows;
}

async function open(page, route, s) {
  await page.addInitScript((u) => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
  }, USER);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|media\.ieltsthayha\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({
      status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
    });
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    const b = req.postDataJSON ? (() => { try { return req.postDataJSON(); } catch { return null; } })() : null;
    if (req.method() !== 'GET' && p.startsWith('/shop')) s.sent.push(`${req.method()} ${p} ${JSON.stringify(b)}`);
    if (p === '/shop' && req.method() === 'GET') return json(shopBody(s));
    if (p === '/shop/pet') return json({ success: true, activePet: s.activePet, gift: 'claimed', acc: s.equipped.petAcc, lv: petLevel(s.xp[s.activePet]).level });
    if (p === '/shop/buy' && b.kind === 'cosmetic') {
      const c = COSMETICS.find((x) => x.key === b.key);
      s.cosmetics.add(c.key); s.wallet -= c.price;
      if (!s.equipped[c.slot]) s.equipped[c.slot] = c.key;
      return json({ success: true, wallet: s.wallet, equipped: s.equipped });
    }
    if (p === '/shop/redeem') {
      const r = s.rewards.find((x) => x.key === b.key);
      s.wallet -= r.price;
      s.redemptions = [{ _id: 'q1', rewardName: r.name, emoji: r.emoji, price: r.price, status: 'pending' }, ...(s.redemptions || [])];
      return json({ success: true, wallet: s.wallet });
    }
    if (p === '/shop/equip') { s.equipped[b.slot] = b.key; return json({ success: true, equipped: s.equipped }); }
    if (p === '/shop/use' && b.key === 'petTreat') {
      s.treats -= 1; const before = petLevel(s.xp[s.activePet]).level; s.xp[s.activePet] += 10;
      const lv = petLevel(s.xp[s.activePet]);
      return json({ success: true, owned: s.treats, petId: s.activePet, petName: 'Mèo Quýt', xpGain: 10, lv, leveledUp: lv.level > before });
    }
    if (p === '/shop/duels') return json({ success: true, rules: { min: 5, max: 100, maxOpen: 3, pendingHours: 24 }, open: [], recent: [] });
    if (p === '/shop/feed') return json({ success: true, feed: [], caked: null, announce: [] });
    if (p.startsWith('/user/leaderboard') || p.includes('leaderboard')) {
      const rows = board(s);
      return json({ success: true, leaderboard: rows, total: rows.length, me: { rank: 7, streak: 12, total: rows.length, ...rows[6] }, streak: { leaderboard: rows, total: rows.length, me: { rank: 7, streak: 12, total: rows.length } }, quiz: { leaderboard: [], total: 0, me: { rank: null, total: 0 } } });
    }
    if (p === '/user/profile' || p === '/auth/me' || p === '/user/me') return json({ success: true, user: USER, ...USER });
    return json({ success: true });
  });
  await page.goto(`${BASE}/app${route}`);
}

test('shop: 🎨 Trang trí — buy, equip, switch slot; pets show their level; feed a treat', async ({ page }) => {
  const s = makeState();
  await open(page, '/shop', s);
  await page.locator('#shop-cosmetics .cos-card').first().waitFor();

  // MyPet: level 5 (104 XP), the XP bar, feed button
  await expect(page.locator('#shop-mypet .cos-lv')).toHaveText(/Lv 5 · Tiến hóa/);
  await expect(page.locator('#shop-mypet .cos-xp small')).toContainText('104/150 XP');
  await expect(page.locator('#shop-mypet [data-feed]')).toHaveText('🍪 Cho ăn (còn 2)');

  // New tiers are listed
  await expect(page.locator('#shop-trend .shop-pet')).toHaveCount(4);
  await expect(page.locator('#shop-than .shop-pet')).toHaveCount(4);
  await expect(page.locator('#shop-trend .shop-pet.is-owned .cos-lv')).toHaveCount(0); // capy is Lv 1: no chip

  // Frames tab: owned + equipped frame shows "Tháo"
  await expect(page.locator('.cos-card.is-on')).toContainText('Khung Lửa Rực');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'shop-full.png'), fullPage: true });

  // Buy a title
  await page.locator('.cos-tab', { hasText: 'Danh hiệu' }).click();
  await page.locator('[data-buy-cos="tt_bee"]').click();
  await page.locator('.site-modal-confirm, .modal-box button:has-text("Mua"), button:has-text("Mua")').last().click();
  await expect(page.locator('.cos-card.is-on')).toContainText('Chăm Như Ong');

  // Equip / take off
  await page.locator('.cos-tab', { hasText: 'Khung avatar' }).click();
  await page.locator('[data-unequip="frame"]').click();
  await expect(page.locator('.cos-card.is-on')).toHaveCount(0);

  // Phụ kiện preview uses the walking pet
  await page.locator('.cos-tab', { hasText: 'Phụ kiện' }).click();
  await expect(page.locator('.cos-prev--pet svg.pt-meo .pt-acc-ac_grad')).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'shop-acc.png') });

  // Feed
  await page.locator('#shop-mypet [data-feed]').click();
  await expect(page.locator('#shop-mypet .cos-xp small')).toContainText('114/150 XP');

  expect(s.sent).toEqual([
    'POST /shop/buy {"kind":"cosmetic","key":"tt_bee"}',
    'POST /shop/equip {"slot":"frame","key":""}',
    'POST /shop/use {"key":"petTreat"}',
  ]);
});

test('🎉 event banner, sale prices, event-only cosmetics; 🎁 redeem a reward with a note', async ({ page }) => {
  const s = makeState();
  s.wallet = 500;
  s.sale = true;
  s.events = [{ name: 'Giáng Sinh', emoji: '🎄', endAt: new Date(Date.now() + 3 * 86400000).toISOString(), discountPct: 50, scope: 'pets', featured: ['ac_santa'] }];
  s.rewards = [{ key: 'writing_review', name: 'Chữa 1 bài Writing cùng giáo viên', emoji: '✍️', description: 'Giáo viên chữa chi tiết', price: 300, perMonth: 1, stock: null }];
  s.redemptions = [{ _id: 'old', rewardName: 'Bộ sticker linh thú', emoji: '🧷', price: 150, status: 'rejected', adminNote: 'hết hàng' }];
  await open(page, '/shop', s);
  await expect(page.locator('#shop-event')).toContainText('Sự kiện Giáng Sinh — giảm 50% linh thú!');
  await expect(page.locator('#shop-event')).toContainText('Mũ Noel');
  await expect(page.locator('[data-buy-pet="shiba"]')).toHaveText('Mua · 30🔥 15');
  await expect(page.locator('[data-buy-pet="shiba"] s')).toHaveText('30');
  await page.locator('.cos-tab', { hasText: 'Phụ kiện' }).click();
  await expect(page.locator('.cos-card', { hasText: 'Mũ Noel' })).toContainText('🎉 Sự kiện');
  await page.locator('.cos-tab', { hasText: 'Danh hiệu' }).click();
  await expect(page.locator('.cos-card', { hasText: 'Tuần Lộc' })).toHaveCount(0); // event-only, not featured
  await expect(page.locator('#shop-rewards .shop-redeemed')).toContainText('↩️ Từ chối · đã hoàn 🔥');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'shop-event.png'), fullPage: true });
  await page.locator('[data-redeem="writing_review"]').click();
  await page.getByLabel('Ghi chú').fill('Task 2 đề ngày 15/11');
  await page.locator('[data-redeem-ok]').click();
  await expect(page.locator('#shop-rewards .shop-redeemed li').first()).toContainText('⏳ Chờ duyệt');
  expect(s.sent).toEqual(['POST /shop/redeem {"key":"writing_review","note":"Task 2 đề ngày 15/11"}']);
});

test('kho đồ: owned cosmetics can be equipped, pets show level + XP', async ({ page }) => {
  const s = makeState();
  s.cosmetics.add('ac_halo');
  await open(page, '/profile?tab=inventory', s);
  await page.locator('#inventory-body .inv-pet').first().waitFor();
  await expect(page.locator('#inventory-body .inv-pet').first().locator('.cos-lv')).toHaveText(/Lv 5/);
  await page.locator('#inventory-body .cos-tab', { hasText: 'Phụ kiện' }).click();
  await page.locator('#inventory-body [data-equip="ac_halo"]').click();
  await expect(page.locator('#inventory-body .cos-card.is-on')).toContainText('Hào Quang');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'inventory.png'), fullPage: true });
  expect(s.sent).toEqual(['POST /shop/equip {"slot":"petAcc","key":"ac_halo"}']);
});

test('BXH rows wear the frame, name effect, title and pet look', async ({ page }) => {
  const s = makeState();
  await open(page, '/leaderboard', s);
  const first = page.locator('.dan-lb-row').first();
  await first.waitFor();
  await expect(first.locator('.cos-frame--fr_galaxy')).toHaveCount(1);
  await expect(first.locator('.cos-name--nm_rainbow')).toHaveCount(1);
  await expect(first.locator('.cos-title')).toHaveText('👑 Học Bá');
  await expect(first.locator('.pet-badge svg.pt-kylan.pt-lv10 .pt-acc-ac_crown')).toHaveCount(1);
  if (SHOTS) {
    await first.scrollIntoViewIfNeeded();
    await page.waitForTimeout(3500); // the pet's entrance effect clears
    await page.screenshot({ path: path.join(SHOTS, 'leaderboard.png') });
  }
});

// keep the unused import lint-quiet on older constants
void petSkill;
