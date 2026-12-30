// @ts-check
/**
 * Red study-reminder banner → "Bỏ qua · N 🔥" pays from the ví lửa (nav.js
 * _openStudySkipDialog). API mocked; the rules are tested in
 * backend/tests/integration/studyReminderSkip.test.js.
 *
 * Run: npx playwright test study-reminder-skip   (E2E_SHOTS=<dir> saves screenshots)
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(__dirname, '..', 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PORT = 3461 + 100 * Number(process.env.TEST_PARALLEL_INDEX || 0);
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
let server;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, () => r(undefined)));
});
test.afterAll(() => new Promise((r) => server.close(r)));

async function open(page, wallet) {
  const s = { wallet, skipped: false, posts: /** @type {any[]} */ ([]) };
  const user = () => ({
    _id: 'u1', id: 'u1', firstName: 'An', lastName: 'Trần', username: 'an', role: 'student', plan: 'premium', loginCount: 9,
    createdAt: '2026-01-01', studyReminderCount: 3, studyReminderSkipped: s.skipped, studyReminderSkipPrice: s.skipped ? 15 : 10,
  });
  await page.addInitScript((u) => {
    localStorage.setItem('token', 't');
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
  }, user());
  await page.route(/\/api\//, async (route) => {
    const url = route.request().url();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    if (route.request().method() === 'OPTIONS') return json({});
    if (url.includes('/nav/summary')) return json({ success: true, me: { success: true, user: user() } });
    if (url.includes('/auth/me')) return json({ success: true, user: user() });
    if (url.includes('/shop/reminder-skip')) {
      if (route.request().method() === 'GET') return json({ success: true, price: 10, wallet: s.wallet });
      s.posts.push(route.request().postDataJSON());
      s.wallet -= 10; s.skipped = true;
      return json({ success: true, wallet: s.wallet, price: 10, nextPrice: 15 });
    }
    return json({ success: true });
  });
  await page.goto(`${BASE}/app/shop`);
  return s;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };

for (const width of [375, 1280]) {
  test(`pays 10 🔥, banner goes and stays away after a reload (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const s = await open(page, 42);
    const banner = page.locator('#nav-study-warning-banner');
    await expect(banner).toBeVisible();
    await shot(page, `banner-${width}`);
    await banner.getByRole('button', { name: /Bỏ qua · 10/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Bỏ qua nhắc nhở?' });
    await expect(dlg).toContainText('42 🔥');
    await shot(page, `dialog-${width}`);
    await dlg.getByRole('button', { name: /Bỏ qua · 10/ }).click();
    await expect(banner).toHaveCount(0);
    expect(s.posts).toEqual([{ price: 10 }]);
    const me = page.waitForResponse(/nav\/summary/);
    await page.reload();
    await me;
    await page.waitForTimeout(500);
    await expect(banner).toHaveCount(0);
  });
}

test('not enough 🔥: no pay button, banner stays; × still closes it', async ({ page }) => {
  const s = await open(page, 4);
  const banner = page.locator('#nav-study-warning-banner');
  await banner.getByRole('button', { name: /Bỏ qua/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Bỏ qua nhắc nhở?' });
  await expect(dlg).toContainText('Ví lửa chưa đủ');
  await expect(dlg.getByRole('button', { name: /Bỏ qua/ })).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Đóng' }).click();
  await expect(banner).toBeVisible();
  expect(s.posts).toEqual([]);
  await banner.getByTitle('Đóng').click();
  await expect(banner).toHaveCount(0);
});
