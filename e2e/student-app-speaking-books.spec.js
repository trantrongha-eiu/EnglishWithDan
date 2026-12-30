// @ts-check
/**
 * /app/speaking-1|2|3 — the Speaking books (pages/course/speakingBook.js)
 * against the REAL backend: the printed cover on the banner, the switcher and
 * the lesson head; printed page numbers; the vocabulary level column; the
 * book's own practice boxes; the book's answer length on the recorder; no
 * sideways scroll on a phone.
 *
 * Run: npx playwright test e2e/student-app-speaking-books.spec.js --workers=1
 *      E2E_SHOTS=<dir> also saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.join(ROOT, 'frontend');
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = Number(process.env.E2E_PORT || 3000); // an origin the backend's CORS list accepts
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, student, users;
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(300 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_speaking_books_e2e');
  Object.assign(process.env, { MONGO_URI: uri, NODE_ENV: 'test', JWT_SECRET: 'e2e-jwt-secret-not-for-production', FRONTEND_URL: BASE });
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const env = { ...process.env };
  const run = (...args) => new Promise((resolve, reject) => {
    execFile(process.execPath, args, { cwd: BACKEND, env, maxBuffer: 64 * 1024 * 1024 }, (err, _o, e) => (err ? reject(new Error(e || err.message)) : resolve()));
  });
  await Promise.all(['speaking1', 'speaking2', 'speaking3'].map((k) => run('scripts/seedCourse.js', k)));

  const app = require(path.join(BACKEND, 'app'));
  users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_speaking_books' });
  await new Promise((r) => { apiServer = app.listen(0, r); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if ((p.startsWith('/app/') && !p.startsWith('/app/assets/')) || p === '/app') p = '/app/index.html';
    if (p.startsWith('/admin') && !p.startsWith('/admin/assets/')) p = '/admin/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => staticServer.listen(PORT, r));
});

test.afterAll(async () => {
  if (apiServer) await new Promise((r) => apiServer.close(r));
  if (staticServer) await new Promise((r) => staticServer.close(r));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page, size = { width: 1280, height: 900 }, user = student) {
  await page.setViewportSize(size);
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try { return await route.fulfill({ response: await route.fetch({ url: apiBase + url.slice(PROD_API.length) }) }); }
      catch (e) { if (/disposed|closed|Target page/i.test(String(e && e.message))) return undefined; throw e; }
    }
    if (url.startsWith(BASE) || /^(blob|data):/.test(url)) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    if (window !== window.top) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1');
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop,#nav-vocab-goal-nudge{display:none!important}';
      document.head.appendChild(st);
    });
  }, [users.signTokenFor(user), JSON.stringify({ _id: String(user._id), id: String(user._id), username: user.username, firstName: user.firstName, lastName: user.lastName, role: user.role, email: user.email, plan: 'premium', planExpiresAt: user.planExpiresAt, createdAt: user.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return errors;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `sb-${name}.png`), fullPage: true }); };

const noSidewaysScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

for (const [name, size] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  test(`overview (${name}): each book with its printed cover`, async ({ page }) => {
    const errors = await wire(page, size);
    for (const n of [1, 2, 3]) {
      await page.goto(`${BASE}/app/speaking-${n}`);
      await expect(page.locator('#app')).toHaveAttribute('data-course', `SPEAKING-${n}`);
      await expect(page.locator('.cx-hero-cover')).toHaveAttribute('src', `/img/books/speaking-${n}.webp`);
      await expect.poll(() => page.locator('.cx-hero-cover, .wb-cover').evaluateAll((els) => els.map((i) => i.complete && i.naturalWidth > 0))).toEqual([true, true, true, true]);
      await expect(page.locator('.sk-book.is-on')).toContainText(`Quyển ${n}`);
      await noSidewaysScroll(page);
      await shot(page, `overview-${n}-${name}`);
    }
    expect(errors).toEqual([]);
  });

  test(`lesson (${name}): printed pages, ★ levels, the book's practice boxes`, async ({ page }) => {
    const errors = await wire(page, size);
    await page.goto(`${BASE}/app/speaking-2?lesson=SP2-L13`);
    await expect(page.locator('.cx-lhead-cover')).toHaveAttribute('src', '/img/books/speaking-2-sm.webp');
    await expect(page.locator('.cx-lhead-meta')).toContainText('Sách trang 115–122');
    await expect(page.locator('.bk-card').first().locator('.bk-pg')).toHaveCount(1);
    expect(await page.locator('.ms-step .bk-pg').count()).toBeGreaterThan(5);
    const level = page.locator('.bk-tbl th', { hasText: /^Cấp$/ });
    await expect(level).toHaveCount(1);
    await expect(page.locator('.t1-th', { hasText: 'BUỔI 13' })).toHaveCount(0);
    const own = page.locator('.t1-th', { hasText: 'Bài luyện trong sách' });
    await own.locator('summary').click();
    await expect(own).toContainText('I liked my primary school because it was nice.');
    await page.locator('.t1-th').evaluateAll((els) => els.forEach((d) => { d.open = true; }));
    await noSidewaysScroll(page);
    await shot(page, `lesson-${name}`);
    expect(errors).toEqual([]);
  });
}

test('recorder: the length the book asks for', async ({ page }) => {
  const errors = await wire(page);
  for (const [n, ex, text] of [[1, 'SP1-L01-S1', '15–25 giây / câu'], [2, 'SP2-L01-S1', '20–30 giây / câu'], [1, 'SP1-L02-S1', '75–90 giây'], [3, 'SP3-L05-S1', 'khoảng 2 phút']]) {
    await page.goto(`${BASE}/app/speaking-${n}?lesson=${ex.slice(0, 7)}&ex=${ex}`);
    await expect(page.locator('.sc-lentext')).toContainText(text);
    await expect(page.locator('.cx-task-t .bk-pg')).toHaveCount(1);
  }
  await shot(page, 'exercise');
  expect(errors).toEqual([]);
});
