// @ts-check
/**
 * "📌 Bắt làm luôn" (2026-12-23): a student who joined the class after a
 * homework was given doesn't owe it ("Vào lớp sau khi giao — không cần làm").
 * The teacher can make them do it anyway from the admin progress table:
 *  - admin: per-row button + "Bắt tất cả làm luôn (n)", confirm, row turns
 *    "Chưa làm" with "📌 GV bắt làm" + Bỏ, list X/Y counts them;
 *  - student: the homework appears on the dashboard + Lớp học, inbox notice;
 *  - Bỏ takes it away again.
 * Real backend on an in-memory MongoDB, the built frontend/ (admin + /app)
 * served as the host does — production is never touched.
 *
 * Run: npx playwright test e2e/homework-require-late-joiner.spec.js
 *      E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = 3000; // an origin the backend's CORS list accepts
const BASE = `http://localhost:${PORT}`;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, users, cf;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('hw_require_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  await breq('mongoose').connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  cf = require(path.join(BACKEND, 'tests', 'factories', 'classFactory'));

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    if (p.startsWith('/admin/') && !p.startsWith('/admin/assets/')) p = '/admin/index.html';
    if (p.endsWith('/')) p += 'index.html';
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

const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }) : null);

async function wire(page, user, viewport = { width: 1280, height: 900 }) {
  await page.setViewportSize(viewport);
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
    return route.abort();
  });
  const token = users.signTokenFor(user);
  await page.addInitScript(([t, u]) => {
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
  }, [token, JSON.stringify({
    _id: String(user._id), id: String(user._id), username: user.username, role: user.role,
    firstName: user.firstName, lastName: user.lastName,
    email: user.email, plan: user.plan || 'premium', createdAt: user.createdAt,
  })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function api(user, method, url, body) {
  const res = await fetch(apiBase + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${users.signTokenFor(user)}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

let ctx;
test.beforeAll(async () => {
  const teacher = await users.createTeacher();
  const admin = await users.createAdmin();
  const cls = await cf.createClassGroup({ teacher, name: 'IELTS 6.5 tối 2-4-6' });
  const early = await users.createPremiumStudent({ firstName: 'An', lastName: 'Trần' });
  const diem = await users.createPremiumStudent({ firstName: 'Ngọc', lastName: 'Diễm' });
  const minh = await users.createPremiumStudent({ firstName: 'Minh', lastName: 'Lê' });
  await cf.enrollStudent(cls, early); // 30 days ago
  const day = 864e5;
  // given 2 days ago, before Diễm + Minh joined (yesterday)
  const old = await cf.createAssignment(cls, {
    title: 'Buổi 3 — Nêu lý do & đưa ví dụ', createdAt: new Date(Date.now() - 2 * day),
    deadline: new Date(Date.now() + 3 * day),
    resources: [
      { kind: 'external', url: 'https://bbc.co.uk/learningenglish', title: 'BBC Listening' },
      { kind: 'external', url: 'https://example.com/part1', title: 'Part 1 · Building' },
    ],
  });
  await cf.enrollStudent(cls, diem, { enrolledAt: new Date(Date.now() - day) });
  await cf.enrollStudent(cls, minh, { enrolledAt: new Date(Date.now() - day) });
  ctx = { teacher, admin, cls, early, diem, minh, old };
});

// the admin "học sinh chưa có học phí" popup opens over every page — close it
async function openClassHomework(page, cls) {
  await page.goto(`${BASE}/admin/classes/${cls._id}?tab=assignments`);
  const later = page.getByRole('button', { name: 'Để sau' });
  await later.waitFor({ timeout: 8000 }).then(() => later.click()).catch(() => {});
}

const progressRow = (page, name) => page.locator('table tr', { hasText: name }).filter({ has: page.locator('td') }).last();

test('admin: late joiners show "📌 Bắt làm luôn"; clicking it makes the homework theirs', async ({ page }) => {
  const { admin, cls, old, diem } = ctx;
  const errors = await wire(page, admin);
  await openClassHomework(page, cls);
  const asgRow = page.locator('tr', { hasText: old.title }).first();
  await expect(asgRow).toBeVisible({ timeout: 30000 });
  // X/Y: only An owes it so far
  await expect(asgRow).toContainText('0/1', { timeout: 30000 });
  await asgRow.getByRole('button', { name: 'Chi tiết' }).click();

  const diemRow = progressRow(page, 'Ngọc Diễm');
  await expect(diemRow).toContainText('Vào lớp sau khi giao — không cần làm');
  await expect(diemRow.getByRole('button', { name: /Bắt làm luôn/ })).toBeVisible();
  await expect(progressRow(page, 'An Trần').getByRole('button', { name: /Bắt làm luôn/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Bắt tất cả làm luôn (2)', exact: false })).toBeVisible();
  await shot(page, '01-admin-late-joiners');

  await diemRow.getByRole('button', { name: /Bắt làm luôn/ }).click();
  await expect(page.getByText(/Bắt Ngọc Diễm làm bài này\?/)).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận' }).click();

  await expect(diemRow).toContainText('Chưa làm', { timeout: 15000 });
  await expect(diemRow).toContainText('📌 GV bắt làm');
  await expect(diemRow.getByRole('button', { name: 'Bỏ' })).toBeVisible();
  // only Minh left → the bulk button needs 2+, so it is gone; his row keeps its own button
  await expect(page.getByRole('button', { name: /Bắt tất cả làm luôn/ })).toHaveCount(0);
  await expect(progressRow(page, 'Minh Lê').getByRole('button', { name: /Bắt làm luôn/ })).toBeVisible();
  await expect(asgRow).toContainText('0/2', { timeout: 15000 });
  await shot(page, '02-admin-required');

  const inbox = await api(diem, 'GET', '/api/user/messages?page=1&limit=20');
  const list = inbox.messages || inbox.data || [];
  expect(JSON.stringify(list)).toContain(old.title);
  expect(errors).toEqual([]);
});

test('student: the required homework shows on the dashboard and in Lớp học', async ({ page }) => {
  const { diem, minh, old } = ctx;
  const errors = await wire(page, diem);
  await page.goto(`${BASE}/app/dashboard`);
  await expect(page.getByText(old.title).first()).toBeVisible({ timeout: 30000 });
  await shot(page, '03-student-dashboard');
  await page.goto(`${BASE}/app/classroom`);
  await expect(page.getByText('1 bài chưa xong')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: /Bài tập/ }).first().click();
  await expect(page.getByText(old.title).first()).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(1200);
  await shot(page, '04-student-classroom');
  expect(errors).toEqual([]);

  // Minh was not required → nothing for him
  const mine = await api(minh, 'GET', '/api/assignments/mine');
  expect(mine.assignments.map((a) => a.title)).not.toContain(old.title);
});

test('student phone: same homework on the dashboard', async ({ page }) => {
  const { diem, old } = ctx;
  const errors = await wire(page, diem, { width: 390, height: 844 });
  await page.goto(`${BASE}/app/dashboard`);
  await expect(page.getByText(old.title).first()).toBeVisible({ timeout: 30000 });
  await shot(page, '05-student-phone');
  expect(errors).toEqual([]);
});

test('admin: "Bắt tất cả" then Bỏ takes it back off the student', async ({ page }) => {
  const { admin, cls, old, diem, minh } = ctx;
  const errors = await wire(page, admin, { width: 390, height: 844 });
  await openClassHomework(page, cls);
  const asgRow = page.locator('tr', { hasText: old.title }).first();
  await expect(asgRow).toBeVisible({ timeout: 30000 });
  // undo Diễm first so there are 2 late joiners again → bulk button
  await asgRow.getByRole('button', { name: 'Chi tiết' }).click();
  const diemRow = progressRow(page, 'Ngọc Diễm');
  await diemRow.getByRole('button', { name: 'Bỏ' }).click();
  await expect(page.getByText(/Bỏ bắt làm cho Ngọc Diễm\?/)).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(diemRow).toContainText('Vào lớp sau khi giao — không cần làm', { timeout: 15000 });
  expect((await api(diem, 'GET', '/api/assignments/mine')).assignments.map((a) => a.title)).not.toContain(old.title);

  await page.getByRole('button', { name: /Bắt tất cả làm luôn \(2\)/ }).click();
  await expect(page.getByText(/Bắt .*Ngọc Diễm.*làm bài này\?|Bắt .*Minh Lê.*làm bài này\?/)).toBeVisible();
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(progressRow(page, 'Minh Lê')).toContainText('📌 GV bắt làm', { timeout: 15000 });
  await expect(diemRow).toContainText('📌 GV bắt làm');
  await shot(page, '06-admin-phone-all-required');
  for (const s of [diem, minh]) {
    expect((await api(s, 'GET', '/api/assignments/mine')).assignments.map((a) => a.title)).toContain(old.title);
  }
  expect(errors).toEqual([]);
});
