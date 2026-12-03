// @ts-check
/**
 * Full Mock Test moved to the React app: /app/mock-test (pages/MockTest.jsx,
 * was mock-test.html + js/dashboard-mocktest.js). Runs against the REAL
 * backend (in-memory MongoDB) and compares the page with the old static one
 * (?legacy=1). Only GET /mock-test/class and POST /mock-test/start are faked:
 * a real class mock / random bundle needs whole test banks.
 *
 * Run: npx playwright test e2e/student-app-mock-test.spec.js --workers=1
 *      (own port 3148, allowed through the backend's FRONTEND_URL)
 *      E2E_SHOTS=<dir> also saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = Number(process.env.E2E_PORT || 3148);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const MockTestAttempt = () => require(path.join(BACKEND, 'models', 'MockTestAttempt'));

let mongod, apiServer, staticServer, apiBase, student, token;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(180 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_mock_test_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin

  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_mock_student' });
  token = users.signTokenFor(student);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // Render rewrites /app/* to the React app's index.html; /x = x.html
    if ((p.startsWith('/app/') && !p.startsWith('/app/assets/')) || p === '/app') p = '/app/index.html';
    else if (!path.extname(p) && p !== '/') p += '.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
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

test.beforeEach(async () => {
  await MockTestAttempt().deleteMany({});
});

// fakes: { classMocks?: [], start?: (body, n) => [status, json] }
async function wire(page, fakes = {}) {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sent = { start: [] };
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith(PROD_API)) {
      const p = url.slice(PROD_API.length);
      if (fakes.classMocks && p.startsWith('/api/mock-test/class')) {
        return route.fulfill({ json: { success: true, mocks: fakes.classMocks } });
      }
      if (fakes.start && p.startsWith('/api/mock-test/start') && req.method() === 'POST') {
        const body = req.postDataJSON() || {};
        sent.start.push(body);
        const [status, json] = fakes.start(body, sent.start.length);
        return route.fulfill({ status, json });
      }
      try {
        const resp = await route.fetch({ url: apiBase + p });
        return await route.fulfill({ response: resp });
      } catch (e) {
        if (/disposed|closed|Target page/i.test(String(e && e.message))) return undefined;
        throw e;
      }
    }
    // The exam pages themselves aren't under test here
    if (/^https?:\/\/localhost:\d+\/app\/(listening|reading|writing|speaking)\?/.test(url) && req.resourceType() === 'document') {
      return route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><title>exam</title><p id="exam-stub">exam</p>' });
    }
    if (url.startsWith(BASE) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
    if (/cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(url)) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    if (window !== window.top) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop,#nav-vocab-goal-nudge,#lp-overlay{display:none!important}';
      document.head.appendChild(st);
    });
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', planExpiresAt: student.planExpiresAt, createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return { errors, sent };
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `mock-${name}.png`), fullPage: true }); };
async function box(page, sel) {
  await page.evaluate(async () => { await document.fonts.ready; });
  const at = () => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y + window.scrollY), Math.round(r.width), Math.round(r.height)]; });
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const cur = await at();
    if (prev && cur.join() === prev.join()) return cur;
    prev = cur;
    await page.waitForTimeout(150);
  }
  return prev;
}
const snapshot = (page) => page.evaluate(() => {
  const t = (el) => (el ? el.innerText : '').replace(/\s+/g, ' ').trim();
  const shell = document.querySelector('.et-shell');
  return {
    hero: t(shell.querySelector('.et-hero')),
    classCards: [...shell.querySelectorAll('.cm-card')].map(t),
    practiceLabel: t(shell.querySelector('.cm-practice-label')),
    card: t(document.getElementById('mocktest-card')),
    abandon: !!document.querySelector('#mocktest-abandon') && getComputedStyle(document.querySelector('#mocktest-abandon')).display !== 'none',
    rules: t(shell.querySelector('.et-card:last-child')),
  };
});
const ready = (page) => expect(page.locator('#mocktest-card')).toBeVisible();

const CLASS_MOCK = {
  assignmentId: '65f000000000000000000001', itemId: '65f000000000000000000002',
  title: 'Thi thử giữa khóa', instruction: 'Làm trong 1 buổi.\nKhông dùng từ điển.',
  className: 'IELTS 6.5 – K12', teacherName: 'Dan', deadline: '2026-12-10T12:00:00.000Z',
  status: 'pending', locked: false, requiredBand: 6, parts: { listening: [1, 2], reading: [] }, mock: null, open: false,
};

test('old links land on /app/mock-test; the break toast shows once and the URL is cleaned', async ({ page }) => {
  const { errors } = await wire(page);
  await page.goto(`${BASE}/mock-test.html`);
  await expect(page).toHaveURL(`${BASE}/app/mock-test`);
  await ready(page);
  await page.goto(`${BASE}/mock-test?mockbreak=writing`);
  await expect(page.getByText('Đã nộp Writing.', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(`${BASE}/app/mock-test`);
  expect(errors).toEqual([]);
});

test('no run + a class mock: same content and layout as the old page', async ({ page }) => {
  const { errors } = await wire(page, { classMocks: [CLASS_MOCK] });
  await page.goto(`${BASE}/mock-test.html?legacy=1`);
  await ready(page);
  await expect(page.locator('.cm-card')).toBeVisible();
  const old = await snapshot(page);
  const boxes = {};
  for (const s of ['.et-hero', '.cm-card', '.cm-rules', '#mocktest-card', '#mocktest-btn', '.et-shell > .et-card:last-child']) boxes[s] = await box(page, s);
  await expect(page.locator('.cm-start')).toBeDisabled();

  await page.goto(`${BASE}/app/mock-test`);
  await ready(page);
  await expect(page.locator('.cm-card')).toBeVisible();
  const now = await snapshot(page);
  expect(now).toEqual(old);
  expect(now.card).toContain('Bắt đầu thi thử');
  expect(now.abandon).toBe(false);
  expect(now.classCards[0]).toContain('Điểm yêu cầu: Overall 6.0');
  expect(now.classCards[0]).toContain('Listening: Section 1, 2 · Reading: cả đề');
  for (const [s, b] of Object.entries(boxes)) expect(await box(page, s), s).toEqual(b);
  await expect(page.locator('.cm-start')).toBeDisabled();
  await page.locator('.cm-commit-box').check();
  await expect(page.locator('.cm-start')).toBeEnabled();
  await shot(page, 'class-card');
  expect(errors).toEqual([]);
});

test('an open run: "Tiếp tục" opens the next skill in mock mode; "Bỏ qua & làm lại" discards it', async ({ page }) => {
  const run = await MockTestAttempt().create({ userId: student._id, progress: 'reading', status: 'in-progress' });
  const { errors } = await wire(page);
  await page.goto(`${BASE}/mock-test.html?legacy=1`);
  await expect(page.locator('#mocktest-title')).toHaveText('Đang thi thử — Bước 2/4');
  const old = await snapshot(page);
  const oldCard = await box(page, '#mocktest-card');

  await page.goto(`${BASE}/app/mock-test`);
  await expect(page.locator('#mocktest-title')).toHaveText('Đang thi thử — Bước 2/4');
  expect(await snapshot(page)).toEqual(old);
  expect(await box(page, '#mocktest-card')).toEqual(oldCard);
  await expect(page.locator('#mocktest-meta')).toHaveText('Lượt 1: Listening + Reading + Writing · tiếp theo: Reading');
  await page.locator('#mocktest-btn', { hasText: 'Tiếp tục — Reading' }).click();
  await expect(page).toHaveURL(`${BASE}/app/reading?mock=${run._id}&skill=reading`);
  await expect(page.locator('#exam-stub')).toBeVisible();

  await page.goto(`${BASE}/app/mock-test`);
  await page.locator('#mocktest-abandon').click();
  await expect(page.locator('#mocktest-title')).toHaveText('Thi thử 4 kỹ năng');
  await expect(page.locator('#mocktest-abandon')).toHaveCount(0);
  expect((await MockTestAttempt().findById(run._id).lean()).status).toBe('abandoned');
  expect(errors).toEqual([]);
});

test('Speaking left: "Bắt đầu Speaking" and the sitting-2 note', async ({ page }) => {
  await MockTestAttempt().create({ userId: student._id, progress: 'speaking', status: 'in-progress' });
  const { errors } = await wire(page);
  await page.goto(`${BASE}/app/mock-test`);
  await expect(page.locator('#mocktest-meta')).toHaveText('Lượt 2: Speaking (Nói) · tiếp theo: Speaking');
  await expect(page.locator('#mocktest-btn')).toHaveText('Bắt đầu Speaking');
  expect(errors).toEqual([]);
});

test('a step cut off by an expired session is finished before the card shows', async ({ page }) => {
  const run = await MockTestAttempt().create({ userId: student._id, progress: 'listening', status: 'in-progress' });
  const { errors } = await wire(page);
  await page.addInitScript((id) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('ews_mock_pending_advance', JSON.stringify({ mockId: id, skill: 'listening', subAttemptId: null, ts: Date.now() }));
    }
  }, String(run._id));
  await page.goto(`${BASE}/app/mock-test`);
  await expect(page.locator('#mocktest-title')).toHaveText('Đang thi thử — Bước 2/4');
  expect(await page.evaluate(() => localStorage.getItem('ews_mock_pending_advance'))).toBeNull();
  expect((await MockTestAttempt().findById(run._id).lean()).progress).toBe('reading');

  // A record the server rejects (run gone) is dropped too
  await page.evaluate(() => localStorage.setItem('ews_mock_pending_advance', JSON.stringify({ mockId: '65f0000000000000000000ff', skill: 'listening', ts: Date.now() })));
  await page.reload();
  await expect(page.locator('#mocktest-title')).toHaveText('Đang thi thử — Bước 2/4');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ews_mock_pending_advance'))).toBeNull();
  expect(errors).toEqual([]);
});

test('class mock: commit box, then start (another open run is discarded after confirm)', async ({ page }) => {
  const other = await MockTestAttempt().create({ userId: student._id, progress: 'writing', status: 'in-progress' });
  const { errors, sent } = await wire(page, {
    classMocks: [CLASS_MOCK],
    start: (body, n) => (n === 1
      ? [409, { success: false, code: 'MOCK_OPEN_OTHER', message: 'open' }]
      : [200, { success: true, attempt: { _id: 'mock9', progress: 'listening' } }]),
  });
  await page.goto(`${BASE}/app/mock-test`);
  await page.locator('.cm-commit-box').check();
  await page.locator('.cm-start').click();
  await expect(page).toHaveURL(`${BASE}/app/listening?mock=mock9&skill=listening`);
  expect(sent.start).toEqual([
    { assignmentId: CLASS_MOCK.assignmentId, itemId: CLASS_MOCK.itemId },
    { assignmentId: CLASS_MOCK.assignmentId, itemId: CLASS_MOCK.itemId },
  ]);
  expect((await MockTestAttempt().findById(other._id).lean()).status).toBe('abandoned');
  expect(errors).toEqual([]);
});

test('class mock locked / open states', async ({ page }) => {
  const { errors } = await wire(page, {
    classMocks: [
      { ...CLASS_MOCK, locked: true },
      { ...CLASS_MOCK, itemId: '65f000000000000000000003', open: true, mock: { progress: 'speaking', status: 'in-progress' } },
    ],
  });
  await page.goto(`${BASE}/app/mock-test`);
  const [locked, open] = [page.locator('.cm-card').nth(0), page.locator('.cm-card').nth(1)];
  await expect(locked.locator('.cm-lock')).toContainText('Bài thi đang bị khoá');
  await expect(locked.locator('.cm-start')).toHaveCount(0);
  await locked.getByRole('link', { name: 'Lớp học' }).click();
  await expect(page).toHaveURL(`${BASE}/app/classroom`);
  await page.goBack();
  await expect(open.locator('.cm-start')).toHaveText('Bắt đầu Speaking');
  await expect(open.locator('.cm-start')).toBeEnabled();
  await expect(open.locator('.cm-commit')).toHaveCount(0);
  await expect(open.locator('.cm-status')).toHaveText('Đang làm — bước tiếp theo: Speaking');
  expect(errors).toEqual([]);
});

test('random mock: "Bắt đầu thi thử" starts a run and opens Listening; menu link + history link', async ({ page }) => {
  const { errors, sent } = await wire(page, { start: () => [200, { success: true, attempt: { _id: 'mock7', progress: 'listening' } }] });
  await page.goto(`${BASE}/app/dashboard`);
  await page.waitForFunction(() => typeof window.ewsNavigate === 'function');
  await page.evaluate(() => window.ewsNavigate('/mock-test'));
  await ready(page);
  await page.locator('.mocktest-history-link').click();
  await expect(page).toHaveURL(`${BASE}/app/review-history?view=mock`);
  await page.goBack();
  await ready(page);
  await page.locator('#mocktest-btn').click();
  await expect(page).toHaveURL(`${BASE}/app/listening?mock=mock7&skill=listening`);
  expect(sent.start).toEqual([{}]);
  expect(errors).toEqual([]);
});
