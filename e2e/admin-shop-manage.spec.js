// @ts-check
/**
 * Admin → Cửa hàng lửa: quản lý (2026-12): 📈 Kinh tế, 🏷️ Giá & bật/tắt,
 * 🎉 Sự kiện, 🎁 Quà thật, 📬 Yêu cầu đổi quà (admin-src pages/shop/).
 * Built frontend/admin is served with the host's rewrite imitated; the API is
 * a mock (production is never touched).
 *
 * Run: npx playwright test admin-shop-manage   (E2E_SHOTS=<dir> saves screenshots)
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const ADMIN = { _id: 'a1', id: 'a1', username: 'admin', firstName: 'Quản', lastName: 'Trị', role: 'admin' };
const { ITEMS, PETS, COSMETICS, REWARDS, EVENT_TEMPLATES, MAX_EVENT_DISCOUNT } = require(path.join(ROOT, 'backend', 'constants', 'shop.js'));
let BASE = '';
let server;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (p.startsWith('/admin/') && !p.startsWith('/admin/assets/')) p = '/admin/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  BASE = `http://localhost:${server.address().port}`;
});
test.afterAll(() => new Promise((r) => server.close(r)));

const keyOf = (e) => e.key || e.id;
function config(s) {
  return {
    catalog: {
      item: ITEMS.map((e) => ({ key: e.key, name: e.name, emoji: e.emoji, price: e.price, tier: '', eventOnly: false })),
      pet: PETS.map((e) => ({ key: e.id, name: e.name, emoji: '', price: e.price, tier: e.tier || '', eventOnly: false })),
      cosmetic: COSMETICS.map((e) => ({ key: keyOf(e), name: e.name, emoji: e.emoji, price: e.price, tier: e.slot, eventOnly: !!e.eventOnly })),
    },
    prices: s.prices, disabled: s.disabled, events: s.events, rewards: s.rewards,
    defaults: { rewards: REWARDS }, templates: EVENT_TEMPLATES, maxDiscount: MAX_EVENT_DISCOUNT, updatedAt: null, updatedBy: '',
  };
}
function makeState() {
  return {
    prices: {}, disabled: [], events: [], rewards: REWARDS.map((r) => ({ ...r })),
    redemptions: [
      { _id: 'q1', userId: 'u1', name: 'An Trần', rewardKey: 'writing_review', rewardName: 'Chữa 1 bài Writing cùng giáo viên', emoji: '✍️', price: 300, note: 'Task 2 đề 15/11', status: 'pending', createdAt: new Date().toISOString() },
    ],
    log: [],
  };
}

async function openAdmin(page, route, s) {
  await page.addInitScript((u) => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
  }, ADMIN);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() !== 'GET') s.log.push(`${req.method()} ${p}`);
    if (/\/(auth\/me|user\/profile)$/.test(p)) return json({ success: true, user: ADMIN });
    if (p === '/admin/shop/overview') return json({ success: true, catalog: { items: [], pets: [] }, stats: { players: 3, walletTotal: 420, spent30d: 120, purchases30d: 9, duelCounts: {} }, players: [], purchases: [], duels: [] });
    if (p === '/admin/shop/config' && req.method() === 'GET') return json({ success: true, config: config(s) });
    if (p === '/admin/shop/config' && req.method() === 'PUT') {
      const b = req.postDataJSON();
      Object.assign(s, { prices: b.prices, disabled: b.disabled, events: b.events, rewards: b.rewards });
      s.saved = b;
      return json({ success: true, config: config(s) });
    }
    if (p === '/admin/shop/economy') {
      const days = Number(u.searchParams.get('days')) || 30;
      const rows = Array.from({ length: days }, (_, i) => ({ date: new Date(Date.now() - (days - 1 - i) * 86400000).toISOString().slice(0, 10), earned: 20 + (i % 7) * 5, learners: 4, spent: 10 + (i % 5) * 6, purchases: 2, redeemed: i % 10 ? 0 : 300 }));
      return json({ success: true, days: rows, totals: { earned: 900, spent: 600, redeemed: 900, wallet: 4200 } });
    }
    if (p === '/admin/shop/redemptions') {
      const st = u.searchParams.get('status');
      const rows = s.redemptions.filter((r) => !st || st === 'all' || r.status === st);
      return json({ success: true, redemptions: rows, pending: s.redemptions.filter((r) => r.status === 'pending').length });
    }
    const m = p.match(/^\/admin\/shop\/redemptions\/(\w+)\/resolve$/);
    if (m) {
      const r = s.redemptions.find((x) => x._id === m[1]);
      const b = req.postDataJSON();
      Object.assign(r, { status: b.action, adminNote: b.note || '' });
      s.resolved = b;
      return json({ success: true, redemption: r });
    }
    return json({ success: true });
  });
  await page.goto(`${BASE}/admin${route}`);
}

test('📈 Kinh tế: totals + one bar pair per day; switching to 7 days', async ({ page }) => {
  const s = makeState();
  await openAdmin(page, '/shop?tab=shop-economy', s);
  await expect(page.getByText('4200')).toBeVisible();
  await expect(page.locator('svg[aria-label="Biểu đồ 🔥 vào ra theo ngày"] rect[fill="#16a34a"]')).toHaveCount(30);
  await page.getByRole('button', { name: '7 ngày' }).click();
  await expect(page.locator('svg[aria-label="Biểu đồ 🔥 vào ra theo ngày"] rect[fill="#16a34a"]')).toHaveCount(7);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'admin-economy.png'), fullPage: true });
});

test('🏷️ Giá + 🎉 Sự kiện + 🎁 Quà: edits on three tabs are saved together', async ({ page }) => {
  const s = makeState();
  await openAdmin(page, '/shop?tab=shop-prices', s);
  await page.getByLabel('Giá Bánh Kem Úp Mặt').fill('6');
  await page.locator('tr', { hasText: 'Kính Soi' }).locator('input[type=checkbox]').uncheck();
  // switch tabs: the edits stay
  await page.getByRole('tab', { name: /Sự kiện/ }).click();
  await page.getByRole('button', { name: /Mẫu Giáng Sinh/ }).click();
  await expect(page.getByLabel('Tên sự kiện')).toHaveValue('Giáng Sinh');
  await expect(page.locator('label', { hasText: 'Mũ Noel' }).locator('input')).toBeChecked();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'admin-events.png'), fullPage: true });
  await page.getByRole('tab', { name: /Quà thật/ }).click();
  await page.getByLabel('Bật Chữa 1 bài Writing cùng giáo viên').check();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'admin-rewards.png'), fullPage: true });
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByText(/Đã lưu cài đặt cửa hàng/)).toBeVisible();
  expect(s.saved.prices).toEqual({ 'item:cake': 6 });
  expect(s.saved.disabled).toEqual(['item:lens']);
  expect(s.saved.events).toHaveLength(1);
  expect(s.saved.events[0]).toMatchObject({ name: 'Giáng Sinh', discountPct: 20, scope: 'all', featured: ['ac_santa', 'tt_xmas'] });
  expect(s.saved.rewards.find((r) => r.key === 'writing_review').enabled).toBe(true);
  await expect(page.getByRole('button', { name: 'Lưu thay đổi' })).toBeDisabled();
});

test('📬 Yêu cầu đổi quà: duyệt sends the note and empties the queue', async ({ page }) => {
  const s = makeState();
  await openAdmin(page, '/shop?tab=shop-redeem', s);
  await expect(page.locator('tr', { hasText: 'An Trần' })).toContainText('Task 2 đề 15/11');
  page.once('dialog', (d) => d.accept('Thứ 5, 19h'));
  await page.locator('tr', { hasText: 'An Trần' }).getByRole('button', { name: 'Duyệt', exact: true }).click();
  await expect(page.getByText('Không có yêu cầu nào đang chờ')).toBeVisible();
  expect(s.resolved).toEqual({ action: 'done', note: 'Thứ 5, 19h' });
});
