// @ts-check
/**
 * "Show me around" — the first-3-logins site tour (js/shared/onboarding-tour.js).
 * A real backend on an in-memory MongoDB: the student logs in through
 * POST /api/auth/login, so loginCount comes from the server. Checks the offer
 * card on /app, walks the whole site tour (every menu dropdown it explains is
 * really spotlighted), follows its "Đi tới Reading →" into the Reading tour,
 * and that the offer doesn't come back in the same login.
 *
 *   npx playwright test e2e/student-app-tour.spec.js
 *   E2E_SHOTS=dir … also saves a screenshot of every step.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = Number(process.env.E2E_PORT || 3151);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};
const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, login;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_tour_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  const student = await users.createUser({ email: 'tour_e2e@test.local', rawPassword: 'TourPass1!', username: 'tour_e2e' });

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  // A real login: the response's user carries loginCount (1 the first time)
  const res = await fetch(`${apiBase}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: student.email, password: 'TourPass1!' }),
  });
  login = await res.json();
  if (!login.success || login.user.loginCount !== 1) throw new Error('login failed: ' + JSON.stringify(login));

  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    if (p === '/app') p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => staticServer.listen(PORT, r));
});

test.afterAll(async () => {
  await new Promise((r) => (apiServer ? apiServer.close(r) : r()));
  await new Promise((r) => (staticServer ? staticServer.close(r) : r()));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page, { width = 1366, height = 900 } = {}) {
  await page.setViewportSize({ width, height });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try {
        const resp = await route.fetch({ url: apiBase + url.slice(PROD_API.length) });
        return await route.fulfill({ response: resp });
      } catch (e) {
        if (/disposed|closed|Target page/i.test(String(e && e.message))) return undefined;
        throw e;
      }
    }
    if (url.startsWith(BASE) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
    if (/cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(url)) return route.continue();
    return route.abort();
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

// Signed in exactly as login.html leaves it — only once per browser context,
// so later navigations keep what the tour wrote to localStorage.
async function signIn(page) {
  await page.goto(`${BASE}/app/404-blank`);
  await page.evaluate(([t, u]) => {
    localStorage.clear();
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
  }, [login.token, JSON.stringify(login.user)]);
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `tour-${name}.png`) });
}

test('first login: the offer, the whole site tour, then the Reading tour', async ({ page }) => {
  test.setTimeout(120 * 1000);
  const errors = await wire(page);
  await signIn(page);
  await page.goto(`${BASE}/app/`);

  const tip = page.locator('#ews-tour-tip');
  await expect(tip).toContainText('Show me around', { timeout: 15000 });
  await expect(tip).toContainText('Lần đăng nhập 1 / 3');
  await shot(page, '0-offer');
  await page.click('#ews-tour-go-btn');

  // Walk every step; each spotlighted menu must be the real dropdown
  const titles = [];
  for (let i = 0; i < 25; i++) {
    await expect(tip.locator('.ews-tour-title')).toBeVisible();
    const title = (await tip.locator('.ews-tour-title').innerText()).trim();
    titles.push(title);
    await shot(page, `1-${String(i).padStart(2, '0')}`);
    // The tip stays inside the viewport
    const box = await tip.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1366);
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    const next = page.locator('#ews-tour-next-btn');
    if ((await next.innerText()).includes('Đi tới Reading')) break;
    await next.click();
  }
  for (const t of ['Chào mừng', 'Gói của bạn', 'Reading', 'Listening', 'Writing', 'Speaking', 'Vocab', 'Mocktest', 'BXH', 'Lớp học', 'Sổ từ vựng của bạn', 'Tra từ']) {
    expect(titles.some((x) => x.includes(t)), `step "${t}" in ${JSON.stringify(titles)}`).toBe(true);
  }
  // "Show me around · n / N": numbering counts only the steps shown
  await expect(tip.locator('.ews-tour-step')).toHaveText(new RegExp(`· ${titles.length} / ${titles.length}$`));

  await page.click('#ews-tour-next-btn'); // Đi tới Reading →
  await page.waitForURL(/\/app\/reading/);
  await expect(page.locator('#ews-tour-tip .ews-tour-title')).toContainText('Ba chế độ Reading', { timeout: 20000 });
  expect(page.url()).not.toContain('tour=1'); // the param is consumed
  await shot(page, '2-reading');

  // Same login, back home: no second offer
  await page.goto(`${BASE}/app/`);
  await page.waitForTimeout(2500);
  await expect(page.locator('#ews-tour-tip')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('phone: the menu step points at ☰, the tip fits the screen', async ({ browser }) => {
  test.setTimeout(90 * 1000);
  const page = await browser.newPage();
  await wire(page, { width: 390, height: 844 });
  await signIn(page);
  await page.goto(`${BASE}/app/`);
  await page.click('#ews-tour-go-btn', { timeout: 15000 });
  const tip = page.locator('#ews-tour-tip');
  let sawHamburger = false, sawBooks = false;
  for (let i = 0; i < 20; i++) {
    const title = await tip.locator('.ews-tour-title').innerText();
    if (title.includes('Menu chính')) sawHamburger = true;
    if (title.includes('Sổ từ vựng của bạn')) sawBooks = true; // points at the "Sổ từ" button
    const box = await tip.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await shot(page, `3-phone-${i}`);
    const next = page.locator('#ews-tour-next-btn');
    if ((await next.innerText()).includes('Đi tới Reading')) break;
    await next.click();
  }
  expect(sawHamburger).toBe(true);
  expect(sawBooks).toBe(true);
  await page.close();
});
