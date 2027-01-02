// @ts-check
/**
 * Speaking moved to the React app (/app/speaking). Runs the new page against
 * the REAL backend (in-memory MongoDB): old links redirect, the home shows
 * "Bài gần đây", the History screen (Bài đã làm + Sổ lỗi) lists the graded
 * answers and their mistakes, the detail popup puts the errors first, deep
 * links open one attempt, and the practice screen reminds the student of the
 * last try at the same question.
 *
 * Run: npx playwright test e2e/student-app-speaking.spec.js --workers=1
 *      (own port 3146, allowed through the backend's FRONTEND_URL)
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
const PORT = Number(process.env.E2E_PORT || 3146);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));

let mongod, apiServer, staticServer, apiBase, student, token, q1, q2, q3, single, session;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_speaking_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_speaking_student' });
  token = users.signTokenFor(student);

  [q1, q2, q3] = await model('SpeakingQuestion').create([
    { topic: 'Hometown', part: 1, question: 'Where is your hometown?', isActive: true },
    { topic: 'Hometown', part: 1, question: 'What do you like most about your hometown?', isActive: true },
    { topic: 'Hometown', part: 1, question: 'Would you like to live there in the future?', isActive: true },
  ]);
  const crit = { fluency: 6, vocabulary: 6, grammar: 5.5, pronunciation: 6 };
  single = await model('SpeakingAttempt').create({
    userId: student._id, questionId: q1._id, topic: 'Hometown', part: 1, question: q1.question,
    transcript: 'I am live in Da Nang. It have many beach and the people is friendly.',
    status: 'analyzed', duration: 25,
    aiFeedback: {
      overallBand: 6, ...crit, overallFeedback: 'Good range, watch your verbs.',
      corrections: [
        { original: 'I am live in Da Nang', corrected: 'I live in Da Nang', explanation: 'Không dùng "am" trước động từ thường' },
        { original: 'It have many beach', corrected: 'It has many beaches', explanation: 'Chủ ngữ số ít + danh từ số nhiều' },
      ],
    },
  });
  session = await model('SpeakingAttempt').create({
    userId: student._id, topic: 'Hometown', part: 1, question: 'Topic: Hometown',
    sessionQuestionIds: [q2._id, q3._id], answeredQuestionIds: [q2._id, q3._id],
    sessionAnswers: [
      { index: 0, part: 1, questionId: String(q2._id), question: q2.question, transcript: 'I like the food very much, it make me happy.' },
      { index: 1, part: 1, questionId: String(q3._id), question: q3.question, transcript: 'Yes, I would like to living there.' },
    ],
    status: 'analyzed', duration: 60,
    aiFeedback: {
      overallBand: 6.5, ...crit, overallFeedback: 'Nice ideas.',
      answerReviews: [
        { index: 0, n: 1, overall: 6.5, comment: 'ok', edits: [{ quote: 'it make me happy', fix: 'it makes me happy', type: 'error', note: 'Chia động từ' }] },
        { index: 1, n: 2, overall: 6, comment: 'ok', edits: [{ quote: 'would like to living', fix: 'would like to live', type: 'error', note: 'to + V nguyên mẫu' }] },
      ],
    },
    teacherReview: { band: 6.5, note: 'Cố lên nhé!', reviewerName: 'Cô Hà', reviewedAt: new Date(), highlights: [] },
  });

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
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

async function wire(page) {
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
    if (/cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(url)) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    if (window !== window.top) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    localStorage.setItem('ews_onboarding_tour_v1_speaking.html', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop{display:none!important}';
      document.head.appendChild(st);
    });
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }); };
const APP = `${BASE}/app/speaking`;

test('home: the Speaking books are on sale and an order reaches the server', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await expect(page.locator('.pf-books .bks-book')).toHaveCount(3);
  await expect(page.locator('.pf-books .bks-online').first()).toHaveAttribute('href', '/app/speaking-1');
  await shot(page, 'speaking-books-home');
  if (SHOTS) {
    for (const [n, width] of [['d', 1280], ['m', 390]]) {
      await page.setViewportSize({ width, height: 2600 });
      await page.waitForTimeout(700);
      await shot(page, `speaking-home-${n}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.getByRole('button', { name: /Đặt cả 3 quyển/ }).click();
  const dialog = page.locator('.bks-dialog');
  await expect(dialog.locator('.bks-dfoot strong')).toHaveText('350.000đ');
  await shot(page, 'speaking-order');
  await dialog.locator('[name=name]').fill('Học Viên');
  await dialog.locator('[name=phone]').fill('0901234567');
  await dialog.getByText('Giao tận nơi').click();
  await dialog.locator('[name=address]').scrollIntoViewIfNeeded();
  await shot(page, 'speaking-order-ship');
  await dialog.getByText('Nhận tại lớp').click();
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toContainText('Mã đơn');
  const saved = await model('BookOrder').findOne({ phone: '0901234567' }).lean();
  expect(saved.total).toBe(350000);
  expect(saved.delivery).toBe('class');
  expect(String(saved.userId)).toBe(String(student._id));
  expect(errors).toEqual([]);
});

test('old links land on /app/speaking, ?legacy=1 too', async ({ page }) => {
  const errors = await wire(page);
  for (const [from, to] of [
    ['/speaking.html', '/app/speaking'],
    ['/speaking.html?tab=history', '/app/speaking?tab=history'],
    [`/speaking.html?questionId=${q1._id}`, `/app/speaking?questionId=${q1._id}`],
  ]) {
    await page.goto(BASE + from);
    await expect(page).toHaveURL(new RegExp('^' + (BASE + to).replace(/[.?]/g, '\\$&')));
  }
  // the old static page and its ?legacy=1 fallback were retired on 2026-12-04
  await page.goto(`${BASE}/speaking.html?legacy=1`);
  await expect(page).toHaveURL(`${BASE}/app/speaking`);
  await expect(page.locator('#screen-home')).toBeVisible();
  expect(errors).toEqual([]);
});

test('home: the History card and "Bài gần đây" with the error count', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await expect(page.locator('#screen-home')).toBeVisible();
  await expect(page.locator('.sp-home-card[data-card="history"]')).toContainText('Sổ lỗi');
  const recent = page.locator('.sph-recent');
  await expect(recent.locator('.sph-recent-row')).toHaveCount(2);
  await expect(recent).toContainText('Where is your hometown?');
  await expect(recent.locator('.sph-link--err')).toContainText('Sổ lỗi (4)');
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter/);
  await shot(page, 'sp-home');
  // a row opens the detail popup with the mistakes first
  await recent.locator('.sph-recent-row', { hasText: 'Where is your hometown?' }).click();
  const modal = page.locator('#history-modal');
  await expect(modal).toHaveClass(/open/);
  await expect(modal).toContainText('Lỗi cần sửa (2)');
  await expect(modal).toContainText('I live in Da Nang');
  await expect(modal.locator('#history-modal-practice')).toBeVisible();
  await modal.locator('.sp-modal-footer .btn-secondary').click();
  await expect(modal).not.toHaveClass(/open/);
  expect(errors).toEqual([]);
});

test('History: attempts grouped by day, filters, Sổ lỗi, Back returns home', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await page.locator('.sp-home-card[data-card="history"]').click();
  await expect(page.locator('#screen-history')).toBeVisible();
  await expect(page).toHaveURL(/tab=history/);
  await expect(page.locator('.sph-summary')).toBeVisible();
  await expect(page.locator('.sph-day-title').first()).toHaveText(/Hôm nay/);
  await expect(page.locator('#screen-history .sph-card-q')).toHaveCount(2);
  await expect(page.locator('#screen-history')).toContainText('GV đã chấm');
  await shot(page, 'sp-history');

  // Sổ lỗi: all four mistakes, from both attempts; "Đã nhớ" hides one
  await page.locator('.sph-tab', { hasText: 'Sổ lỗi' }).click();
  await expect(page).toHaveURL(/view=errors/);
  const errs = page.locator('.sph-errlist > *');
  await expect(errs).toHaveCount(4);
  await expect(page.locator('.sph-errlist')).toContainText('would like to live');
  await shot(page, 'sp-errors');
  await errs.first().getByRole('button', { name: /Đã nhớ/ }).click();
  await expect(errs).toHaveCount(3); // hidden while 'Ẩn lỗi đã nhớ' is on
  await page.locator('.sph-check', { hasText: 'Ẩn lỗi đã nhớ (1)' }).locator('input').uncheck();
  await expect(errs).toHaveCount(4);
  await expect(page.locator('.sph-err--known')).toHaveCount(1);

  await page.goBack();
  await expect(page.locator('#screen-home')).toBeVisible();
  expect(errors).toEqual([]);
});

test('deep link ?tab=history&attempt= opens that attempt', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}?tab=history&attempt=${single._id}`);
  const modal = page.locator('#history-modal');
  await expect(modal).toHaveClass(/open/);
  await expect(modal).toContainText('Where is your hometown?');
  await expect(modal.locator('.modal-transcript')).toContainText('It has many beaches');
  await shot(page, 'sp-attempt-modal');
  expect(errors).toEqual([]);
});

test('practice: the question goes into the URL and shows the last try', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}?questionId=${q1._id}`);
  await expect(page.locator('#screen-practice')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`questionId=${q1._id}`));
  const past = page.locator('#sp-q-past');
  await expect(past).toBeVisible();
  await expect(past).toContainText('Bạn đã luyện câu này 1 lần');
  await expect(past).toContainText('2 lỗi');
  await shot(page, 'sp-practice-past');
  await past.locator('.sph-past-btn').click();
  await expect(page.locator('#history-modal')).toHaveClass(/open/);
  expect(errors).toEqual([]);
});
