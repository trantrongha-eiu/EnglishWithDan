// @ts-check
/**
 * Writing moved to the React app (/app/writing). Runs the new page against
 * the REAL backend (in-memory MongoDB) with real Writing Tips lessons. The
 * old static page and its ?legacy=1 fallback were retired on 2026-12-04.
 *
 * Run: npx playwright test e2e/student-app-writing.spec.js --workers=1
 *      (own port 3145, allowed through the backend's FRONTEND_URL)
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
const PORT = Number(process.env.E2E_PORT || 3145);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));
const words = (n, w = 'word') => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

let mongod, apiServer, staticServer, apiBase, student, token, t1, t2a, t2b, exam, graded;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_writing_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_writing_student' });
  token = users.signTokenFor(student);

  t1 = await model('WritingTask1').create({
    prompt: 'The chart below shows the number of visitors to three museums between 2000 and 2020.',
    imageUrl: '/img/e2e-chart.png', chartType: 'dynamic', isActive: true,
    sampleSections: [{ title: 'Introduction', content: 'The line graph illustrates museum visitors.' }],
    analysisSections: [{ title: 'Overview', content: 'Pick the two biggest trends.' }],
  });
  [t2a, t2b] = await model('WritingTask2').create([
    {
      prompt: 'Some people think that children should learn technology at school. To what extent do you agree or disagree?',
      essayType: 'type06', isActive: true,
      sampleSections: [{ title: 'Introduction', content: 'It is often argued that technology belongs in school.' }],
      vocabularyList: [{ term: 'digital literacy', definitionVi: 'kỹ năng số', example: 'Digital literacy matters.' }],
    },
    { prompt: 'What are the causes of traffic congestion in cities, and what solutions can you suggest?', essayType: 'type03', isActive: true },
  ]);
  exam = await model('WritingExam').create({ name: 'E2E Writing Test 1', task1Id: t1._id, task2Id: t2a._id, duration: 60, isActive: true });
  // One graded essay (after the rewrite cutoff) for the history / rewrite views
  const crit = (s) => ({ score: s, comment: 'ok' });
  const grade = { bandScore: 6, ta: crit(6), cc: crit(6), lr: crit(6), gra: crit(6), overallFeedback: 'Clear position.',
    sentenceFeedback: [{ original: 'People thinks that technology is good.', type: 'issue', errors: [{ wrong: 'thinks', fix: 'think', category: 'sva', criterion: 'GRA', why: 'People is plural' }], better: 'People think that technology is good.' }] };
  graded = await model('WritingAttempt').create({
    userId: student._id, submissionType: 'practice', examName: 'Task 2 – Luyện tập', task2Id: t2a._id,
    task2Snapshot: { prompt: t2a.prompt }, task2Answer: 'People thinks that technology is good. ' + words(240),
    wordCount2: 247, gradingStatus: 'confirmed',
    grading: { task2: grade, overallBand: 6, adminNote: 'Keep going', confirmedAt: new Date(), confirmedBy: 'teacher' },
  });
  await model('WritingSample').create([
    { title: 'Q1 2026 Task 2 samples', quarter: 'Q1 2026', topic: 'Education', taskType: 'task2', pdfUrl: 'https://example.com/a.pdf' },
    { title: 'Q2 2026 Task 1 samples', quarter: 'Q2 2026', topic: 'Charts', taskType: 'task1', pdfUrl: 'https://example.com/b.pdf' },
  ]);
  await model('WritingTip').create(require(path.join(BACKEND, 'scripts', 'seedWritingTips')).lessons);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/img/e2e-chart.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(PNG_1PX); return; }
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
    // Init scripts run in every frame too: the samples viewer iframe (aborted
    // docs.google.com → an error page) has no localStorage
    if (window !== window.top) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    localStorage.setItem('ews_onboarding_tour_v1_writing.html', '1');
    // A first submit unlocks badges; their popup (another page's feature) would sit over the page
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
const APP = `${BASE}/app/writing`;
const go = async (page, route) => {
  await page.waitForFunction(() => typeof window.ewsNavigate === 'function');
  return page.evaluate((r) => window.ewsNavigate(r), route);
};
// The rewrite gate (backend) blocks new essays while a graded one is not rewritten
const rewriteDone = () => model('WritingAttempt').updateOne({ _id: graded._id }, { $set: { 'rewrite.done': true, 'rewrite.bypassed': true } });

const homeSnapshot = (page) => page.evaluate(() => ({
  hero: document.querySelector('.pfw-hero-text')?.innerText.replace(/\s+/g, ' ').trim(),
  dan: !!document.querySelector('.pfw-hero-dan .dan-svg'),
  main: document.querySelector('.pfw-main-tile')?.innerText.replace(/\s+/g, ' ').trim(),
  tiles: [...document.querySelectorAll('.pfw-tile')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()),
}));
async function box(page, sel) {
  await page.evaluate(async () => { await document.fonts.ready; });
  const at = () => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; });
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const cur = await at();
    if (prev && cur.join() === prev.join()) return cur;
    prev = cur;
    await page.waitForTimeout(150);
  }
  return prev;
}

test('home: the Writing books are on sale and an order reaches the server', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await expect(page.locator('.pf-books .bks-book')).toHaveCount(3);
  await expect(page.locator('.pf-books .bks-online').first()).toHaveAttribute('href', '/app/writing-1');
  await shot(page, 'writing-books-home');
  if (SHOTS) {
    for (const [n, width] of [['d', 1280], ['m', 390]]) {
      await page.setViewportSize({ width, height: 2600 });
      await page.waitForTimeout(700);
      await shot(page, `writing-home-${n}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.getByRole('button', { name: /Đặt cả 3 quyển/ }).click();
  const dialog = page.locator('.bks-dialog');
  await expect(dialog.locator('.bks-dfoot strong')).toHaveText('350.000đ');
  await shot(page, 'writing-order');
  await dialog.locator('[name=name]').fill('Học Viên');
  await dialog.locator('[name=phone]').fill('0901234567');
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toContainText('Mã đơn');
  const saved = await model('BookOrder').findOne({ phone: '0901234567' }).lean();
  expect(saved.total).toBe(350000);
  expect(String(saved.userId)).toBe(String(student._id));
  expect(errors).toEqual([]);
});

test('old links land on /app/writing; the home shows its tiles', async ({ page }) => {
  const errors = await wire(page);
  for (const [from, to] of [
    ['/writing.html', '/app/writing'],
    ['/writing.html?taskType=1', '/app/writing?taskType=1'],
    ['/writing.html?view=samples', '/app/writing?view=samples'],
    ['/writing.html?legacy=1', '/app/writing'], // the retired fallback lands in the app too
  ]) {
    await page.goto(BASE + from);
    await expect(page).toHaveURL(BASE + to);
  }
  await page.goto(APP);
  await expect(page.locator('.pfw-main-tile')).toBeVisible();
  const home = await homeSnapshot(page);
  expect(home.hero).toBeTruthy();
  expect(home.dan).toBe(true);
  expect(home.main).toBeTruthy();
  expect(home.tiles.length).toBeGreaterThan(1);
  const [x, , w] = await box(page, '.pfw-main-tile');
  expect(x).toBeGreaterThanOrEqual(0);
  expect(w).toBeGreaterThan(200);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter/);
  await shot(page, 'home');
  expect(errors).toEqual([]);
});

test('full test: write both tasks, submit, the attempt is saved', async ({ page }) => {
  const errors = await wire(page);
  await rewriteDone();
  await page.goto(APP);
  await page.locator('#btn-start').click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page).toHaveURL(`${APP}?view=exam&exam=practice`);
  await expect(page.locator('#exam-left-panel')).toContainText('three museums');
  await page.locator('#answer-textarea').fill(words(160, 'alpha'));
  await expect(page.locator('#word-count')).toHaveText('160');
  await page.locator('#btn-task-2').click();
  await expect(page.locator('#task-title-label')).toHaveText('Academic Writing Task 2');
  await expect(page.locator('#answer-textarea')).toHaveValue('');
  await page.locator('#answer-textarea').fill(words(260, 'beta'));
  await expect(page.locator('#footer-wc1')).toHaveText('160');
  await expect(page.locator('#footer-wc2')).toHaveText('260');
  await page.locator('#btn-task-1').click();
  await expect(page.locator('#answer-textarea')).toHaveValue(/^alpha0 /);
  await shot(page, 'exam');
  await page.locator('.btn-submit-exam').first().click();
  await expect(page.locator('#confirm-modal-overlay')).toHaveClass(/open/);
  await expect(page.locator('#confirm-wc2')).toHaveText('260');
  await page.locator('#confirm-modal-overlay .btn-primary').click();
  await expect(page.locator('#screen-done')).toBeVisible();
  await expect(page.locator('#done-wc1')).toHaveText('160');
  await expect(page).toHaveURL(APP);
  const a = await model('WritingAttempt').findOne({ userId: student._id, submissionType: 'exam' }).lean();
  expect(a.wordCount1).toBe(160);
  expect(a.wordCount2).toBe(260);
  expect(a.examName).toBe('E2E Writing Test 1');
  // A second test in the same visit submits too (the old page's isSubmitting stuck)
  await page.locator('#screen-done .btn-primary').click();
  await page.locator('#btn-start').click();
  await page.locator('#ews-ms-practice-btn').click();
  await page.locator('#answer-textarea').fill(words(20, 'gamma'));
  await page.locator('#screen-exam .exam-submit-topbar-btn').click();
  await page.locator('#confirm-modal-overlay .btn-primary').click();
  await expect(page.locator('#screen-done')).toBeVisible();
  expect(await model('WritingAttempt').countDocuments({ userId: student._id, submissionType: 'exam' })).toBe(2);
  expect(errors).toEqual([]);
});

test('leaving mid-test asks; the essay comes back with "Tiếp tục làm"', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await page.locator('#btn-start').click();
  await page.locator('#ews-ms-practice-btn').click();
  await page.locator('#answer-textarea').fill(words(30, 'kept'));
  await go(page, '/shop');
  await expect(page.getByText('Rời bài đang viết?')).toBeVisible();
  await page.getByRole('button', { name: 'Ở lại viết bài' }).click();
  await expect(page).toHaveURL(/\/app\/writing\?view=exam/);
  await expect(page.locator('#screen-exam')).toBeVisible();
  await go(page, '/shop');
  await page.getByRole('button', { name: 'Rời trang' }).click();
  await expect(page).toHaveURL(`${BASE}/app/shop`);
  // The timer is gone with the page: no autosubmit, no stray interval
  await go(page, '/writing');
  await expect(page.locator('#restore-banner')).toBeVisible();
  await expect(page.locator('#restore-banner-desc')).toContainText('Task 1: 30 từ');
  await page.locator('#restore-banner .wr-restore-btn-primary').click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page.locator('#answer-textarea')).toHaveValue(/^kept0 /);
  // In-page Thoát keeps it too
  await page.locator('.exam-exit-btn').first().click();
  await page.locator('#exit-modal-overlay .btn-primary').click();
  await expect(page.locator('#screen-key')).toBeVisible();
  // as on the old page, the banner is back on the next visit
  await go(page, '/writing');
  await expect(page.locator('#restore-banner')).toBeVisible();
  await page.locator('#restore-banner .wr-restore-btn-secondary').click();
  await expect(page.locator('#restore-banner')).toBeHidden();
  expect(errors).toEqual([]);
});

// #screen-exam alone is painted in fullscreen: the dictionary popup, built in
// <body> on the first double-click, must follow it (js/shared/fullscreen-layers.js)
test('fullscreen: double-click a word in the prompt opens the dictionary inside it', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await page.locator('#btn-start').click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#exam-left-panel')).toContainText('three museums');
  await page.locator('#btn-fullscreen').click();
  await page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'screen-exam');
  // the word's own box (the element's centre may be a gap between words)
  const at = await page.evaluate(() => {
    const panel = document.getElementById('exam-left-panel');
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.textContent.indexOf('museums');
      if (i < 0) continue;
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 7);
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
    return null;
  });
  await page.mouse.dblclick(at.x, at.y);
  await expect.poll(() => page.evaluate(() => {
    const p = document.getElementById('dict-popup');
    if (!p || p.classList.contains('hidden')) return 'hidden';
    const r = p.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + 20);
    return hit && p.contains(hit) ? 'reachable' : 'covered';
  })).toBe('reachable');
  await page.evaluate(() => document.exitFullscreen());
  expect(errors).toEqual([]);
});

test('Task 2 practice: list, filter, write, draft, submit', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}?taskType=2`);
  await expect(page.locator('#practice-task-items .wt-task-card')).toHaveCount(2);
  await page.locator('.practice-cat-btn', { hasText: 'Cause – Solution' }).click();
  await expect(page.locator('#practice-task-items .wt-task-card')).toHaveCount(1);
  await expect(page.locator('#practice-list-title')).toContainText('Cause – Solution');
  await page.locator('.practice-cat-btn', { hasText: 'Tất cả dạng đề' }).click();
  await page.locator('#writing-task-search').fill('children technology');
  await expect(page.locator('#practice-task-items .wt-task-card')).toHaveCount(1);
  await page.locator(`.wt-task-card[data-id="${t2a._id}"] .wt-task-card-btn`).click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-practice-write')).toBeVisible();
  await expect(page).toHaveURL(`${APP}?taskType=2&taskId=${t2a._id}&exam=practice`);
  await expect(page.locator('#pw-vocab')).toContainText('digital literacy');
  await page.locator('#pw-tpl-toggle-btn').click();
  await expect(page.locator('#pw-tpl-inline')).toBeVisible();
  await page.locator('.pw-sample-toggle').click();
  await expect(page.locator('#pw-sample-panel')).toContainText('technology belongs in school');
  await page.locator('.pw-sample-toggle').click();
  await expect(page.locator('#pw-textarea')).toBeVisible();
  await page.locator('#pw-textarea').fill(words(40, 'draft'));
  await expect(page.locator('#pw-wc')).toHaveText('40');
  await shot(page, 'practice-write');
  // Back (engine history) → the task list, draft kept
  await page.goBack();
  await expect(page.locator('#practice-task-list')).toBeVisible();
  await page.goto(APP);
  await expect(page.locator('#key-practice-restore-banner')).toBeVisible();
  await expect(page.locator('#key-practice-restore-list')).toContainText('Task 2 – 40 từ');
  await page.locator('#key-practice-restore-list .wr-restore-btn-primary').click();
  await expect(page.locator('#pw-textarea')).toHaveValue(/^draft0 /);
  await page.locator('#pw-textarea').fill(words(255, 'final'));
  await page.locator('#screen-practice-write .btn-submit-exam').click();
  await expect(page.locator('#ps-wc-confirm')).toHaveText('255');
  await page.locator('#btn-confirm-submit-practice').click();
  await expect(page.locator('#screen-practice-done')).toBeVisible();
  await expect(page.locator('#pw-done-label')).toHaveText('Đã nộp Task 2 (255 từ)');
  const a = await model('WritingAttempt').findOne({ userId: student._id, submissionType: 'practice', wordCount2: 255 }).lean();
  expect(a).toBeTruthy();
  expect(errors).toEqual([]);
});

test('history: graded essay, feedback, rewrite modal', async ({ page }) => {
  const errors = await wire(page);
  await model('WritingAttempt').updateOne({ _id: graded._id }, { $set: { 'rewrite.done': false, 'rewrite.bypassed': false } });
  await page.goto(APP);
  await page.locator('.pfw-t-blue').click();
  await expect(page.locator('#wr-history-modal')).toHaveClass(/open/);
  await expect(page.locator('#history-content .history-table')).toBeVisible();
  await page.locator('#hf-practice').click();
  await expect(page.locator('#hf-practice')).toHaveClass(/active/);
  const row = page.locator('#history-content tr', { hasText: 'Task 2 – Luyện tập' }).filter({ hasText: '6' }).first();
  await row.locator('button', { hasText: 'Xem' }).click();
  await expect(page.locator('#review-modal-overlay')).toHaveClass(/open/);
  await expect(page.locator('#review-modal-body .fb-wrap-band-num')).toHaveText('6');
  await expect(page.locator('#review-modal-body')).toContainText('Keep going');
  await page.locator('#review-modal-body button', { hasText: 'Viết lại bài' }).click();
  await expect(page.locator('#rewrite-modal-overlay')).toHaveClass(/open/);
  await expect(page.locator('#rw-ta-2')).toBeVisible();
  await page.locator('#rw-ta-2').fill('People thinks that it helps. ' + words(10));
  await expect(page.locator('#rw-rep-2')).toContainText('lặp lại lỗi cũ');
  await expect(page.locator('#rw-submit-btn')).toBeDisabled();
  await page.locator('#rw-ta-2').fill(words(255, 'rw'));
  await expect(page.locator('#rw-submit-btn')).toBeEnabled();
  await page.locator('#rw-submit-btn').click();
  await expect(page.locator('#rewrite-modal-overlay')).not.toHaveClass(/open/);
  const a = await model('WritingAttempt').findById(graded._id).lean();
  expect(a.rewrite.done).toBe(true);
  // ?rewrite=<id> deep link opens the modal
  await page.goto(`${APP}?rewrite=${graded._id}`);
  await expect(page.locator('#rewrite-modal-overlay')).toHaveClass(/open/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#rewrite-modal-overlay')).not.toHaveClass(/open/);
  expect(errors).toEqual([]);
});

// 2026-12-06: a crafted ?rewrite= id went unescaped into the "Thử lại"
// button's onclick — it must now be refused before anything is rendered.
test('?rewrite= with a crafted id is refused, no script runs', async ({ page }) => {
  await wire(page);
  await page.addInitScript(() => { window.__pwned = 0; });
  const evil = `x');window.__pwned=1;//" autofocus onfocus="window.__pwned=2`;
  await page.goto(`${APP}?rewrite=${encodeURIComponent(evil)}`);
  await expect(page.locator('.toast', { hasText: 'Không tìm thấy bài cần viết lại' }).first()).toBeVisible();
  await expect(page.locator('#rewrite-modal-overlay')).not.toHaveClass(/open/);
  await expect(page.locator('#rewrite-modal-body button', { hasText: 'Thử lại' })).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBe(0);
});

test('Writing Tips: lessons, ?tip= URL, a second visit is not empty', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}?view=writing-tips`);
  await expect(page.locator('#wst-cat-list .wst-lesson-item').first()).toBeVisible();
  await expect(page).toHaveURL(/[?&]tip=/);
  const second = page.locator('#wst-cat-list .wst-lesson-item').nth(1);
  const title = (await second.locator('.wst-lesson-title').textContent()).trim();
  await second.click();
  await expect(page.locator('#wst-main-content .wst-hero-title')).toContainText(title);
  await go(page, '/shop');
  await expect(page).toHaveURL(`${BASE}/app/shop`);
  await go(page, '/writing?view=writing-tips');
  await expect(page.locator('#wst-main-content .wst-hero-title')).toContainText(title);
  await page.locator('#screen-writing-tips .wsampl-topbar .btn-secondary').click();
  await expect(page.locator('#screen-key')).toBeVisible();
  await expect(page).toHaveURL(APP);
  expect(errors).toEqual([]);
});

test('Tài liệu mẫu: filters and the viewer', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  await page.locator('.pfw-t-green').click();
  await expect(page).toHaveURL(`${APP}?view=samples`);
  await expect(page.locator('#wsampl-list .pv-doc-card')).toHaveCount(2);
  await page.locator('#wsampl-task-chips .pv-chip', { hasText: 'Task 1' }).first().click();
  await expect(page.locator('#wsampl-list .pv-doc-card')).toHaveCount(1);
  await page.locator('#wsampl-quarter-chips .pv-chip', { hasText: 'Q2 2026' }).click();
  await expect(page.locator('#wsampl-list .pv-doc-card')).toHaveCount(1);
  await page.locator('#wsampl-list .pv-doc-card').click();
  await expect(page.locator('#wsampl-viewer-title')).toHaveText('Q2 2026 Task 1 samples');
  await page.goBack();
  await expect(page.locator('#screen-key')).toBeVisible();
  expect(errors).toEqual([]);
});

test('menu: Full đề / Task 1 / Task 2 / Tips, the right item lights up', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(APP);
  const item = (label) => page.locator('.nav-dd-menu a[href^="/app/writing"]', { hasText: label }).first();
  await expect(page.locator('.nav-dropdown > a[href="/app/writing"]')).toHaveClass(/active/);
  await expect(item('Full đề')).toHaveClass(/active/);
  await expect(item('Task 1')).not.toHaveClass(/active/);
  await go(page, '/writing?taskType=1');
  await expect(page.locator('#practice-task-items .wt-task-card')).toHaveCount(1);
  await expect(page.locator('#practice-list-title')).toHaveText('Chọn đề Task 1');
  await expect(item('Task 1')).toHaveClass(/active/);
  await expect(item('Full đề')).not.toHaveClass(/active/);
  await go(page, '/writing?view=writing-tips');
  await expect(page.locator('#screen-writing-tips')).toBeVisible();
  await expect(item('Writing Tips')).toHaveClass(/active/);
  expect(errors).toEqual([]);
});
