// @ts-check
/**
 * 📅 Học từ vựng bắt buộc — the book is chosen PER CLASS (ClassGroup.
 * vocabLevelKey): picked in the admin "Tạo lớp" modal, the class's Tổng quan
 * tab and the /admin/vocab-daily page; students of such a class get it as
 * their daily book and are locked until today's session is done; archived /
 * ended classes and students with no class ask nothing (self-study).
 * Real backend on an in-memory MongoDB, the built frontend/ served as the
 * host does — production is never touched.
 *
 * Run: npx playwright test e2e/vocab-daily-class-book.spec.js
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
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));

let mongod, apiServer, staticServer, apiBase, users;
let admin, classStudent, soloStudent;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('vocab_daily_class_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  await breq('mongoose').connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  admin = await users.createAdmin({ username: 'e2e_vd_admin' });
  classStudent = await users.createPremiumStudent({ username: 'e2e_vd_class', extra: { targetBand: 7, firstName: 'Lan', lastName: 'Lớp' } });
  soloStudent = await users.createPremiumStudent({ username: 'e2e_vd_solo', extra: { targetBand: 4 } });
  // sessions open at fixed VN times (04:00 / 12:30 by default): open session 1
  // at midnight so the run doesn't depend on the time of day
  await require(path.join(BACKEND, 'models', 'VocabDailySettings')).create({ _singleton: 'main', sessionTimes: ['00:00', '23:59'] });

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

async function wire(page, user) {
  await page.setViewportSize({ width: 1280, height: 900 });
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
    email: user.email, plan: user.plan || 'premium', createdAt: user.createdAt,
  })]);
  // admin's "học sinh chưa có học phí" reminder (fresh DB) — not under test
  await page.addLocatorHandler(page.getByRole('button', { name: 'Để sau' }), (b) => b.click());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const ClassGroup = () => model('ClassGroup');

test('admin creates a class with a vocab book from the "Tạo lớp" modal', async ({ page }) => {
  const errors = await wire(page, admin);
  await page.goto(`${BASE}/admin/classes`);
  await page.getByRole('button', { name: '+ Tạo lớp' }).first().click();
  const modal = page.locator('.modal');
  await expect(modal).toContainText('📘 Sổ từ vựng bắt buộc');
  await modal.locator('input.form-input').first().fill('Lớp E2E từ vựng');
  const select = modal.locator('select').filter({ has: page.locator('option[value="ielts4"]') });
  await expect(select).toHaveValue('');
  await expect(select.locator('option')).toHaveText(['Không bắt buộc', '🌱 IELTS 0–4.0', '🎯 IELTS 4–6+', '🏆 IELTS 6–7+']);
  await select.selectOption('ielts4');
  await shot(page, 'vd-class-create');
  await modal.getByRole('button', { name: '💾 Tạo lớp' }).click();
  await expect.poll(async () => (await ClassGroup().findOne({ name: 'Lớp E2E từ vựng' }).lean())?.vocabLevelKey).toBe('ielts4');
  const cls = await ClassGroup().findOne({ name: 'Lớp E2E từ vựng' }).lean();
  await model('ClassEnrollment').create({ classId: cls._id, studentId: classStudent._id });
  expect(errors).toEqual([]);
});

test('student of the class: the class\'s book (not the band\'s), locked until the session is done', async ({ page }) => {
  const errors = await wire(page, classStudent);
  await page.goto(`${BASE}/app/vocab-daily`);
  const hero = page.locator('.vd-hero');
  await expect(hero).toContainText('IELTS 0–4.0'); // band 7 would have given 6–7+
  await expect(hero).toContainText('lớp Lớp E2E từ vựng giao');
  await expect(hero.locator('.vd-lock').first()).toContainText('đang khóa');
  await expect(page.getByText('Không bắt buộc: bạn chưa ở lớp nào')).toHaveCount(0);
  await shot(page, 'vd-student-class');
  const gate = await page.evaluate(async ([api, t]) => (await fetch(`${api}/api/vocabbook/daily/gate`, { headers: { Authorization: `Bearer ${t}` } })).json(),
    [PROD_API, users.signTokenFor(classStudent)]);
  expect(gate).toMatchObject({ locked: true, required: true, book: 'ielts4' });
  expect(errors).toEqual([]);
});

test('class page: one click on a book button saves it, header shows it', async ({ page }) => {
  const errors = await wire(page, admin);
  const cls = await ClassGroup().findOne({ name: 'Lớp E2E từ vựng' }).lean();
  await page.goto(`${BASE}/admin/classes/${cls._id}?tab=students`); // card shows on every tab
  const card = page.getByTestId('class-vocab-book');
  await expect(card.locator('button[aria-pressed="true"]')).toHaveText('✓ 🌱 IELTS 0–4.0');
  await expect(page.locator('.section-header')).toContainText('📘 IELTS 0–4.0');
  await card.getByRole('button', { name: '🏆 IELTS 6–7+' }).click();
  await expect.poll(async () => (await ClassGroup().findById(cls._id).lean()).vocabLevelKey).toBe('ielts7');
  await expect(page.locator('.section-header')).toContainText('📘 IELTS 6–7+');
  await expect(card.locator('button[aria-pressed="true"]')).toHaveText('✓ 🏆 IELTS 6–7+');
  // Saving the Tổng quan form afterwards must not put the old book back.
  await page.goto(`${BASE}/admin/classes/${cls._id}?tab=overview`);
  await page.getByRole('button', { name: '💾 Lưu thay đổi' }).click();
  await expect(page.getByText('Đã lưu')).toBeVisible();
  expect((await ClassGroup().findById(cls._id).lean()).vocabLevelKey).toBe('ielts7');
  await shot(page, 'vd-class-overview');
  expect(errors).toEqual([]);
});

test('/admin/vocab-daily: the class picker sets the book; the student row follows', async ({ page }) => {
  const errors = await wire(page, admin);
  await page.goto(`${BASE}/admin/vocab-daily`);
  const bookSelect = page.locator('label').filter({ hasText: 'Sổ bắt buộc của lớp' }).locator('select');
  await expect(bookSelect).toHaveValue('ielts7');
  // the real name (the username was shown before: User has no `name` field)
  const row = page.locator('table tbody tr').filter({ hasText: 'Lan Lớp' });
  await expect(row).toContainText('IELTS 6–7+');
  await expect(row).toContainText('🔒');
  await bookSelect.selectOption('ielts6');
  await expect.poll(async () => (await ClassGroup().findOne({ name: 'Lớp E2E từ vựng' }).lean()).vocabLevelKey).toBe('ielts6');
  await expect(row).toContainText('IELTS 4–6+');
  await bookSelect.selectOption('');
  await expect(page.getByText('Chưa giao sổ → học sinh lớp này không bị khóa')).toBeVisible();
  await expect(row).toContainText('tự học (không bắt buộc)');
  await expect(row).not.toContainText('🔒');
  await shot(page, 'vd-admin-page');
  await bookSelect.selectOption('ielts6');
  await expect(row).toContainText('🔒');
  expect(errors).toEqual([]);
});

test('"Bỏ qua phiên này" on the lock card: pages open for 3 h, once a day', async ({ page }) => {
  const errors = await wire(page, classStudent);
  await page.goto(`${BASE}/app/reading`);
  const card = page.locator('.vgate-card');
  await expect(card).toContainText('Học từ vựng trước đã nhé!');
  await shot(page, 'vd-gate-skip');
  await card.locator('.vgate-skip').click();
  await page.getByRole('button', { name: 'Bỏ qua 3 giờ' }).click();
  await expect(card).toHaveCount(0);
  await page.goto(`${BASE}/app/vocab-daily`);
  await expect(page.locator('.vd-hero')).toContainText('Bạn đã bỏ qua phiên 1');
  await expect(page.locator('.vd-skip')).toHaveCount(0);
  await shot(page, 'vd-skipped');
  const skip = await page.evaluate(async ([api, t]) => (await fetch(`${api}/api/vocabbook/daily/skip`, { method: 'POST', headers: { Authorization: `Bearer ${t}` } })).status,
    [PROD_API, users.signTokenFor(classStudent)]);
  await model('VocabDailySkip').deleteMany({}); // later tests expect the lock
  expect(skip).toBe(200); // still skipping: harmless
  expect(errors).toEqual([]);
});

test('archiving the class lifts the requirement', async ({ page }) => {
  const errors = await wire(page, admin);
  const cls = await ClassGroup().findOne({ name: 'Lớp E2E từ vựng' }).lean();
  await page.goto(`${BASE}/admin/classes/${cls._id}?tab=overview`);
  await page.getByRole('button', { name: 'Lưu trữ lớp' }).click();
  await expect.poll(async () => (await ClassGroup().findById(cls._id).lean()).status).toBe('archived');
  const page2 = await page.context().newPage();
  const errors2 = await wire(page2, classStudent);
  await page2.goto(`${BASE}/app/vocab-daily`);
  await expect(page2.locator('.vd-hero')).toContainText('IELTS 6–7+'); // back to the band suggestion
  await expect(page2.getByText('Không bắt buộc: bạn chưa ở lớp nào')).toBeVisible();
  await expect(page2.locator('.vd-hero .vd-lock:not(.is-soft)')).toHaveCount(0);
  expect([...errors, ...errors2]).toEqual([]);
  await ClassGroup().updateOne({ _id: cls._id }, { $set: { status: 'active' } });
});

test('student with no class: not required, can still start a session', async ({ page }) => {
  const errors = await wire(page, soloStudent);
  await page.goto(`${BASE}/app/vocab-daily`);
  const hero = page.locator('.vd-hero');
  await expect(hero).toContainText('IELTS 0–4.0');
  await expect(hero).toContainText('gợi ý theo mục tiêu');
  await expect(page.getByText('Không bắt buộc: bạn chưa ở lớp nào')).toBeVisible();
  await expect(hero.locator('.vd-lock:not(.is-soft)')).toHaveCount(0);
  await shot(page, 'vd-student-solo');
  await page.getByRole('button', { name: /Bắt đầu phiên 1/ }).click();
  await expect(page).toHaveURL(/[?&]s=/);
  await page.goto(`${BASE}/app/dashboard`);
  const card = page.locator('#level-books-card');
  await expect(card).toContainText('Học từ vựng tự do');
  await expect(card).toContainText('Không bắt buộc');
  await expect(card).not.toContainText('/2 phiên');
  expect(errors).toEqual([]);
});

test('sidebar IELTS books (ribbon on the class book, nothing cut off), ?book= opens that book, learn card → question', async ({ page }) => {
  const errors = await wire(page, classStudent);
  const cls = await ClassGroup().findOne({ name: 'Lớp E2E từ vựng' }).lean();
  await page.goto(`${BASE}/app/dashboard`);
  await expect(page.locator('.level-book-item')).toHaveCount(3);
  const daily = page.locator('.level-book-item.is-daily');
  await expect(daily).toHaveCount(1);
  await expect(daily).toHaveClass(new RegExp(`lvl-${cls.vocabLevelKey}`));
  await expect(daily.locator('.level-book-ribbon')).toHaveText('Lớp giao');
  for (const meta of await page.locator('.level-book-meta').all()) {
    expect(await meta.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  await shot(page, 'vd-sidebar');

  // a book page's "Vào phiên học" for another book: that book comes first
  const other = ['ielts4', 'ielts6', 'ielts7'].find((k) => k !== cls.vocabLevelKey);
  await page.goto(`${BASE}/app/vocab-daily?book=${other}`);
  await expect(page.locator('.vd-focus')).toContainText('Học thêm sổ');
  await expect(page.locator(`.vd-book.lvl-${other}.is-focus`)).toHaveCount(1);
  await shot(page, 'vd-focus');

  await page.goto(`${BASE}/app/vocab-daily`);
  await page.locator('.vd-go').click();
  const learn = page.locator('.vd-learn');
  await expect(learn).toBeVisible();
  await expect(learn.locator('.vd-ipa')).toBeVisible(); // IPA from data/levelBooks
  await shot(page, 'vd-learn');
  for (let i = 0; i < 80 && !(await page.locator('.vd-q').count()); i++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(80);
  }
  await expect(page.locator('.vd-q')).toBeVisible();
  await expect(page.locator('.vd-steps li.is-now')).toContainText('Kiểm tra');
  await shot(page, 'vd-question');
  await page.keyboard.press('1');
  await expect(page.locator('.vd-feedback')).toBeVisible();
  await expect(page.locator('.vd-answer-card')).toBeVisible();
  await shot(page, 'vd-feedback');
  expect(errors).toEqual([]);
});
