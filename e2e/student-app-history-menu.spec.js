// @ts-check
/**
 * "Lịch sử làm bài" in the Reading / Listening / Writing / Speaking menus
 * (2026-12-11). R/L/W open the page's own history modal through ?history=1
 * (the address then drops the param), Speaking its History tab (?tab=history).
 * Runs the React app against the REAL backend (in-memory MongoDB).
 *
 * Run: npx playwright test e2e/student-app-history-menu.spec.js --workers=1
 *      (own port 3151, allowed through the backend's FRONTEND_URL)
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
const model = (name) => require(path.join(BACKEND, 'models', name));

let mongod, apiServer, staticServer, apiBase, student, token;

test.describe.configure({ mode: 'serial', timeout: 90 * 1000 }); // cold app loads on a busy machine

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } }); // a busy machine needs more than the 10 s default
  const uri = mongod.getUri('student_app_history_menu_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE;
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_history_menu_student' });
  token = users.signTokenFor(student);

  // One graded Writing essay, so the Writing modal has a row to show
  const t2 = await model('WritingTask2').create({
    prompt: 'Some people think that children should learn technology at school. To what extent do you agree or disagree?',
    essayType: 'type06', isActive: true,
  });
  const crit = (s) => ({ score: s, comment: 'ok' });
  await model('WritingAttempt').create({
    userId: student._id, submissionType: 'practice', examName: 'Task 2 – Luyện tập', task2Id: t2._id,
    task2Snapshot: { prompt: t2.prompt }, task2Answer: 'Technology matters. '.repeat(130), wordCount2: 260,
    gradingStatus: 'confirmed',
    grading: { task2: { bandScore: 6.5, ta: crit(6), cc: crit(7), lr: crit(6), gra: crit(7), overallFeedback: 'Clear.' },
      overallBand: 6.5, confirmedAt: new Date(), confirmedBy: 'teacher' },
    rewrite: { done: true, bypassed: true },
  });

  // Speaking: the same mistake twice (Sổ lỗi counts it once, "Gặp 2 lần"),
  // one more AI mistake, and a teacher's "unnatural" highlight.
  const SA = model('SpeakingAttempt');
  const corr = (o, c) => ({ original: o, corrected: c, explanation: 'why' });
  const now = Date.now();
  await SA.create([
    { userId: student._id, part: 1, question: 'Do you like reading?', status: 'analyzed', createdAt: new Date(now - 3600e3),
      aiFeedback: { overallBand: 6, fluency: 6, vocabulary: 6, grammar: 6, pronunciation: 6, corrections: [corr('I likes books', 'I like books')] } },
    { userId: student._id, part: 1, question: 'Do you like music?', status: 'analyzed', createdAt: new Date(now - 1800e3),
      aiFeedback: { overallBand: 6.5, fluency: 7, vocabulary: 6, grammar: 6, pronunciation: 7,
        corrections: [corr('I likes books', 'I like books'), corr('more better', 'better')] },
      teacherReview: { reviewedAt: new Date(), band: 6.5, highlights: [{ quote: 'very much like', fix: 'really like', type: 'unnatural', note: 'word order' }] } },
  ]);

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
  await page.setViewportSize({ width: 1440, height: 900 });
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
    for (const p of ['dashboard', 'writing', 'speaking']) localStorage.setItem(`ews_onboarding_tour_v1_${p}.html`, '1');
    for (const p of ['reading', 'listening']) localStorage.setItem(`ews_onboarding_tour_v2_${p}.html`, '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop{display:none!important}';
      document.head.appendChild(st);
    });
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.E2E_CONSOLE) {
    page.on('console', (m) => console.log('[console]', m.type(), m.text().slice(0, 300)));
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) console.log('[nav]', f.url()); });
  }
  return errors;
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }); };

// Hover the skill's top-nav dropdown, click its "Lịch sử làm bài" item.
async function clickHistory(page, skill) {
  const dd = page.locator('.top-nav .nav-dropdown').filter({ has: page.locator(`> a[href="/app/${skill}"]`) });
  await dd.hover();
  const item = dd.locator('.nav-dd-menu a', { hasText: 'Lịch sử làm bài' });
  await expect(item).toBeVisible();
  await item.click();
}

test('every skill menu lists "Lịch sử làm bài" with the right link', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/dashboard`);
  await expect(page.locator('.top-nav')).toBeVisible();
  const hrefs = await page.$$eval('.top-nav .nav-dd-menu a', (as) => as
    .filter((a) => a.textContent.includes('Lịch sử làm bài')).map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual(['/app/reading?history=1', '/app/listening?history=1', '/app/writing?history=1', '/app/speaking?tab=history']);
  expect(errors).toEqual([]);
});

test('Reading: the menu item opens the history modal over the list', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/reading?mode=single`);
  await expect(page.locator('#screen-list')).toBeVisible();
  await clickHistory(page, 'reading');
  await expect(page.locator('#modal-history')).toBeVisible();
  await expect(page.locator('#attempt-history-root')).toContainText(/Chưa có|lịch sử/i);
  await expect(page).toHaveURL(`${BASE}/app/reading?mode=full`);
  await shot(page, 'reading-history');
  // A failed load offers "Thử lại"
  await page.route('**/reading/history/combined**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"success":false}' }));
  await page.locator('#modal-history .modal-close').first().click();
  await clickHistory(page, 'reading');
  const retry = page.locator('#attempt-history-root [data-ah-retry]');
  await expect(retry).toBeVisible();
  await page.unroute('**/reading/history/combined**');
  await retry.click();
  await expect(page.locator('#attempt-history-root')).toContainText('Chưa có lịch sử làm bài.');
  // A reload doesn't reopen it
  await page.reload();
  await expect(page.locator('#screen-list')).toBeVisible();
  await page.waitForTimeout(600);
  await expect(page.locator('#modal-history')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Listening: the menu item opens the history modal, also from a cold load', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/listening?history=1`);
  await expect(page.locator('#modal-history')).toBeVisible();
  await expect(page).toHaveURL(`${BASE}/app/listening?mode=full`);
  await page.locator('#modal-history .modal-close').first().click();
  await expect(page.locator('#modal-history')).toBeHidden();
  await clickHistory(page, 'listening');
  await expect(page.locator('#modal-history')).toBeVisible();
  await shot(page, 'listening-history');
  expect(errors).toEqual([]);
});

test('Writing: the menu item opens the history modal with the graded essay', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing?view=writing-tips`);
  await clickHistory(page, 'writing');
  await expect(page.locator('#wr-history-modal')).toHaveClass(/open/);
  await expect(page.locator('#history-content')).toContainText('6.5');
  await expect(page.locator('#hf-all')).toHaveText(/Tất cả\s*1/);
  await expect(page.locator('#hf-exam')).toHaveText(/Thi\s*0/);
  await page.locator('#hf-exam').click();
  await expect(page.locator('#history-content')).toContainText('Không có bài nào trong mục này.');
  await page.locator('#hf-all').click();
  await expect(page).toHaveURL(`${BASE}/app/writing?history=1`);
  await shot(page, 'writing-history');
  // Closing the modal drops the param (a reload then stays on the page)
  await page.keyboard.press('Escape');
  await expect(page.locator('#wr-history-modal')).not.toHaveClass(/open/);
  await expect(page).toHaveURL(`${BASE}/app/writing`);
  expect(errors).toEqual([]);
});

test('Speaking: the menu item opens the History tab', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/speaking`);
  await clickHistory(page, 'speaking');
  await expect(page.locator('#screen-history')).toBeVisible();
  await expect(page).toHaveURL(`${BASE}/app/speaking?tab=history`);
  // Only the History item is marked current (Speaking forecast used to be too)
  const active = await page.$$eval('.top-nav .nav-dd-menu a.active', (as) => as.map((x) => x.textContent.trim()));
  expect(active).toEqual(['Lịch sử làm bài']);
  // Bài đã làm chips carry counts
  await expect(page.locator('.sph-filters .sph-chip').first()).toHaveText('Tất cả (2)');
  // Sổ lỗi: 3 different mistakes (the repeated one once) — the tab, the list
  // and every chip agree
  await expect(page.locator('.sph-tab-n--err')).toHaveText('3');
  await page.mouse.move(700, 700); // close the hover dropdown
  await page.locator('.sph-tab', { hasText: 'Sổ lỗi' }).click();
  const chips = page.locator('.sph-filters .sph-chip');
  await expect(chips).toHaveText(['Tất cả (3)', 'Lặp lại (1)', 'Lỗi sai (2)', 'Chưa tự nhiên (1)', 'Giáo viên chỉ ra (1)']);
  await expect(page.locator('.sph-err')).toHaveCount(3);
  await expect(page.locator('.sph-err').first()).toContainText('Gặp 2 lần');
  await expect(page.locator('.sph-err').first()).toContainText('(+1 câu khác)');
  await expect(page.locator('.sph-stat').nth(3)).toContainText('3'); // summary = Sổ lỗi count
  await shot(page, 'speaking-errors');
  // "Đã nhớ" takes it out of the list and out of the chip counts
  await page.locator('.sph-err').first().locator('button', { hasText: 'Đã nhớ' }).click();
  await expect(page.locator('.sph-err')).toHaveCount(2);
  await expect(chips.first()).toHaveText('Tất cả (2)');
  await expect(page.locator('.sph-check')).toContainText('Ẩn lỗi đã nhớ (1)');
  await shot(page, 'speaking-history');
  expect(errors).toEqual([]);
});

test('phone: the tab bar sheet reaches each history, and the modals fit the screen', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 375, height: 760 });
  for (const [skill, sel] of [['reading', '#modal-history'], ['writing', '#wr-history-modal.open'], ['listening', '#modal-history']]) {
    await page.goto(`${BASE}/app/${skill}?mode=full`);
    const tab = page.locator('#ewsTabbar .ews-tab', { hasText: new RegExp(skill, 'i') });
    await tab.click();
    const link = page.locator('.ews-tabsheet a', { hasText: 'Lịch sử làm bài' });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.locator(sel)).toBeVisible();
    // The table scrolls inside the modal; the page itself never scrolls sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // …and no row is cut off inside the modal either (cards, not a wide table)
    const cut = await page.evaluate((s) => {
      const m = document.querySelector(s);
      const box = m.querySelector('.review-modal, .modal-box, .modal-content') || m;
      const r = box.getBoundingClientRect();
      return [...m.querySelectorAll('tr, .ah-empty')].some((el) => el.getBoundingClientRect().right > r.right + 1);
    }, sel);
    expect(cut).toBe(false);
    await shot(page, `phone-${skill}-history`);
  }
  expect(errors).toEqual([]);
});
