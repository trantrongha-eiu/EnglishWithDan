// @ts-check
/**
 * Test đầu vào on the React build (/app/entrance-test.html, shown as
 * /test-dau-vao) — real browser, real backend, in-memory MongoDB.
 *
 * Boots its own stack: mongodb-memory-server, the
 * backend Express app on a random port, a static server for frontend/ on
 * :3000 (an allowed CORS origin). The pages call the production API URL, so
 * every request to it is rerouted to the local backend with page.route().
 * The static server answers like Render: /x → x.html, /app/* → app/index.html.
 *
 * Covers: visitor (name + phone → guest session), a student's whole run with
 * Reading/Listening in the embedded frames, Speaking with a fake mic, the
 * pending and approved result, the landing, old addresses (?legacy=1, the
 * old static page, was retired on 2026-12-04 and lands on the app too).
 *
 * Run: npx playwright test e2e/student-app-entrance-test.spec.js --workers=1
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = process.env.E2E_FRONTEND || path.join(ROOT, 'frontend');
const PROD_API = 'https://englishwithdan.onrender.com';
const STATIC_PORT = 3000;

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase;
let models, factories;
let student, studentToken, admin, adminToken;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function resolveFile(p) {
  const tries = [p];
  if (p.endsWith('/')) tries.unshift(p + 'index.html');
  if (!path.extname(p)) tries.push(p.replace(/\/+$/, '') + '.html');
  if (/^\/app(\/|$)/.test(p)) tries.push('/app/index.html');
  if (/^\/admin(\/|$)/.test(p)) tries.push('/admin/index.html');
  for (const t of tries) {
    const file = path.join(FRONTEND, t);
    if (file.startsWith(FRONTEND) && fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

function startStatic() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const file = resolveFile(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!file) { send404(res); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(STATIC_PORT, () => resolve(srv));
  });
}

async function seedContent() {
  const { EntranceGrammarQuestion, EntranceTestConfig, SpeakingQuestion } = models;
  await EntranceTestConfig.create({ grammarSetKey: 'default', isActive: true });
  await EntranceGrammarQuestion.create([
    { setKey: 'default', order: 1, topic: 'Present Perfect', type: 'mcq', prompt: 'She ___ here since 2020.',
      options: [{ id: 'A', text: 'lives' }, { id: 'B', text: 'has lived' }], answer: 'B' },
    { setKey: 'default', order: 2, topic: 'Present Perfect', type: 'gap_fill', prompt: 'I ___ (finish) my homework.',
      accept: ['have finished'] },
    { setKey: 'default', order: 3, topic: 'Articles', type: 'mcq', prompt: 'I saw ___ elephant.',
      options: [{ id: 'A', text: 'a' }, { id: 'B', text: 'an' }], answer: 'B' },
  ]);
  await factories.content.createPassage({
    category: 'passage2', title: 'Urban Beekeeping', content: '<p>Bees are <strong>thriving</strong> in cities.</p>',
    questionRange: { start: 14, end: 15 },
    questionGroups: [{ groupType: 'plain', instruction: 'Do the following statements agree with the information?', questions: [
      { questionNumber: 14, type: 'true-false-ng', questionText: 'Bees do well in cities.', correctAnswer: 'True' },
      { questionNumber: 15, type: 'sentence-completion', questionText: 'Bees are ____ in cities.', correctAnswer: 'thriving' },
    ] }],
  });
  await factories.content.createListeningSection({
    partNumber: 3, title: 'Student project discussion',
    questionRange: { start: 21, end: 22 },
    questionGroups: [{ groupType: 'plain', questions: [
      { questionNumber: 21, type: 'multiple-choice', questionText: 'What is the project about?', options: ['Bees', 'Birds', 'Bats'], correctAnswer: 'A' },
      { questionNumber: 22, type: 'fill-blank', questionText: 'They will meet on ____.', correctAnswer: 'Monday' },
    ] }],
    extra: { audioUrl: '/audio-missing.mp3', audioDuration: 420 },
  });
  await factories.content.createWritingTask1({ prompt: 'The chart below shows coffee sales in 2020.', imageUrl: '/img/favicon.svg' });
  await SpeakingQuestion.create({
    topic: 'A memorable trip', part: 2, question: 'Describe a memorable trip you took.',
    cueCard: 'You should say:\n- where you went\n- who you went with\n- and explain why it was memorable',
    sampleAnswer: 'SAMPLE ANSWER SHOULD NEVER SHOW', hints: { vocab: ['HINTWORD'] },
  });
}

test.describe.configure({ mode: 'serial' });
test.use({
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  permissions: ['microphone'],
  baseURL: `http://localhost:${STATIC_PORT}`,
  viewport: { width: 1280, height: 900 },
});

test.beforeAll(async () => {
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri();
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';

  const mongoose = breq('mongoose');
  await mongoose.connect(process.env.MONGO_URI, { dbName: 'entrance_app_e2e' });
  const app = require(path.join(BACKEND, 'app'));
  const cloudinaryService = require(path.join(BACKEND, 'services', 'cloudinaryService'));
  cloudinaryService.uploadBufferStream = async () => ({
    secure_url: 'https://res.cloudinary.com/demo/video/upload/entrance-speaking/e2e.webm', public_id: 'entrance-speaking/e2e',
  });
  models = {
    EntranceGrammarQuestion: require(path.join(BACKEND, 'models', 'EntranceGrammarQuestion')),
    EntranceTestConfig: require(path.join(BACKEND, 'models', 'EntranceTestConfig')),
    EntranceTestAttempt: require(path.join(BACKEND, 'models', 'EntranceTestAttempt')),
    SpeakingQuestion: require(path.join(BACKEND, 'models', 'SpeakingQuestion')),
    User: require(path.join(BACKEND, 'models', 'User')),
    WritingAttempt: require(path.join(BACKEND, 'models', 'WritingAttempt')),
    Message: require(path.join(BACKEND, 'models', 'Message')),
  };
  factories = {
    user: require(path.join(BACKEND, 'tests', 'factories', 'userFactory')),
    content: require(path.join(BACKEND, 'tests', 'factories', 'contentFactory')),
  };
  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = await startStatic();
  await seedContent();
  student = await factories.user.createStudent({ username: 'e2e_student' });
  studentToken = factories.user.signTokenFor(student);
  admin = await factories.user.createAdmin({ username: 'e2e_admin' });
  adminToken = factories.user.signTokenFor(admin);
});

test.afterAll(async () => {
  const mongoose = breq('mongoose');
  await new Promise((r) => (apiServer ? apiServer.close(r) : r()));
  await new Promise((r) => (staticServer ? staticServer.close(r) : r()));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page, user, token) {
  const apiCalls = [];
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      apiCalls.push(`${route.request().method()} ${url.slice(PROD_API.length)}`);
      const resp = await route.fetch({ url: apiBase + url.slice(PROD_API.length) });
      return route.fulfill({ response: resp });
    }
    if (url.startsWith(`http://localhost:${STATIC_PORT}`)) return route.continue();
    return route.abort();
  });
  if (user) {
    await page.addInitScript(([t, u]) => {
      if (window !== window.top) return;
      if (sessionStorage.getItem('e2e_seeded')) return;
      sessionStorage.setItem('e2e_seeded', '1');
      localStorage.setItem('token', t);
      localStorage.setItem('user', u);
      localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
      localStorage.setItem('lastLoginAt', String(Date.now()));
      localStorage.setItem('ews_seen_streak35_notice', '1');
    }, [token, JSON.stringify({ _id: String(user._id), username: user.username, role: user.role, email: user.email, firstName: user.firstName, lastName: user.lastName })]);
  }
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return { apiCalls, pageErrors };
}

async function confirmSubmit(page) {
  await page.locator('#et-submit-btn').click();
  await page.locator('#shared-confirm-ok').click();
}

// Hide nav pop-ups unrelated to the test that can sit over the buttons.
async function quietNav(page) {
  await page.addStyleTag({ content: '#nav-streak35-notice-overlay,#nav-vocab-goal-nudge{display:none!important}' }).catch(() => {});
}

// The Reading/Listening frame: its address, what shows outside the exam
// screen (must be nothing), and where the exam screen's parts sit.
const FRAME_PARTS = {
  reading: ['#screen-retry', '#screen-retry .exam-bar', '#retry-title', '#retry-passage-inner', '#retry-questions-inner', '#retry-q-nav'],
  listening: ['#screen-practice', '#screen-practice .exam-topbar', '#lt-practice-title', '#lt-practice-questions-inner', '#lt-practice-q-nav'],
};
async function frameShape(page, kind) {
  const frame = page.frames().find((f) => f.parentFrame() && /embed=entrance/.test(f.url()));
  const screen = kind === 'reading' ? '#screen-retry' : '#screen-practice';
  await frame.waitForFunction((s) => {
    const el = document.querySelector(s);
    return el && el.getBoundingClientRect().width > 0;
  }, screen);
  await frame.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const shape = await frame.evaluate(([sels, s]) => {
    const scr = document.querySelector(s);
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.opacity !== '0';
    };
    // Visible boxes that are neither the exam screen, inside it, nor around it
    const outside = [...document.body.querySelectorAll('*')]
      .filter((el) => !scr.contains(el) && !el.contains(scr) && shown(el) && el.closest('#toast-container, .toast-container') === null)
      .map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''));
    const parts = sels.map((sel) => {
      const el = document.querySelector(sel);
      const r = el && el.getBoundingClientRect();
      return r && r.width ? [sel, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : [sel, null];
    });
    return { outside, parts };
  }, [FRAME_PARTS[kind], screen]);
  return { url: new URL(frame.url()), ...shape };
}

test('old addresses land on the React page, ?legacy=1 too', async ({ page }) => {
  await wire(page, null, null);
  await page.goto('/test-dau-vao');
  await expect(page).toHaveURL(/\/test-dau-vao$/);
  await expect(page.locator('#root #et-landing')).toBeVisible();

  await page.goto('/entrance-test.html?voided=1');
  await expect(page).toHaveURL(/\/test-dau-vao$/); // ?voided=1 is shown once, then dropped
  await expect(page.locator('#root #et-landing')).toBeVisible();

  await page.goto('/app/entrance-test');
  await expect(page).toHaveURL(/\/test-dau-vao$/);
  await expect(page.locator('#root #et-landing')).toBeVisible();

  await page.goto('/entrance-test.html?legacy=1');
  await expect(page).toHaveURL(/\/test-dau-vao$/);
  await expect(page.locator('#root #et-landing')).toBeVisible();
});

test('visitor: name + phone → guest session, candidate bar, start button', async ({ page }) => {
  const { apiCalls, pageErrors } = await wire(page, null, null);
  await page.goto('/test-dau-vao');
  await expect(page.locator('body')).toHaveClass(/et-public/);
  await expect(page.locator('.et-public-header')).toBeVisible();
  await expect(page.locator('#et-structure-table')).toContainText('Speaking');
  await expect(page.locator('#et-guest-card')).toBeVisible();
  await expect(page.locator('#et-start-btn')).toHaveCount(0);
  expect(apiCalls.some((c) => /\/entrance-test\/history/.test(c))).toBe(false);

  await page.locator('#et-guest-name').fill('Nguyễn Văn An');
  await page.locator('#et-guest-phone').fill('12345');
  await page.locator('#et-guest-submit').click();
  await expect(page.locator('#et-guest-error')).toContainText('Số điện thoại không hợp lệ');
  expect(apiCalls.some((c) => /\/entrance-test\/guest/.test(c))).toBe(false);

  await page.locator('#et-guest-phone').fill('0912 345 678');
  await page.locator('#et-guest-submit').click();
  await expect(page.locator('#et-candidate-bar')).toContainText('0912');
  await expect(page.locator('#et-guest-card')).toHaveCount(0);
  await expect(page.locator('#et-start-btn')).toBeVisible();
  await expect(page.locator('#et-start-btn')).toContainText('Bắt đầu làm bài');
  expect(apiCalls.some((c) => /\/entrance-test\/history/.test(c))).toBe(true);
  const user = await page.evaluate(() => JSON.parse(localStorage.getItem('user') || 'null'));
  expect(user.role).toBe('guest');

  // A guest opening another page is sent back here.
  await page.goto('/app/shop');
  await expect(page).toHaveURL(/\/test-dau-vao$/);
  await expect(page.locator('#et-candidate-bar')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('guest: the Reading and Listening frames (the app pages) open with a guest session', async ({ page }) => {
  test.setTimeout(120 * 1000);
  const { apiCalls, pageErrors } = await wire(page, null, null);
  await page.goto('/test-dau-vao');
  await page.locator('#et-guest-name').fill('Trần Thị Bình');
  await page.locator('#et-guest-phone').fill('0987 654 321');
  await page.locator('#et-guest-submit').click();
  await expect(page.locator('#et-start-btn')).toBeVisible();
  await page.evaluate(() => { window.ProctorCapture.ensureShare = () => Promise.resolve(true); });
  await page.locator('#et-start-btn').click();
  await expect(page.locator('#et-section-title')).toContainText('Grammar');
  await confirmSubmit(page);

  await expect(page.locator('#et-section-title')).toContainText('Reading');
  const rf = page.frameLocator('#et-embed-frame[data-kind=reading]');
  await expect(rf.locator('#retry-title')).toHaveText('Urban Beekeeping', { timeout: 20000 });
  const rd = await frameShape(page, 'reading');
  expect(rd.url.pathname).toBe('/app/reading'); // not sent back to /test-dau-vao
  expect(rd.outside).toEqual([]);
  await rf.locator('input.fill-input[data-qnum="15"]').fill('thriving');
  await page.waitForTimeout(400);
  await confirmSubmit(page);

  await expect(page.locator('#et-section-title')).toContainText('Listening');
  const lf = page.frameLocator('#et-embed-frame[data-kind=listening]');
  await expect(lf.locator('#lt-practice-questions-inner')).toContainText('What is the project about?', { timeout: 20000 });
  expect((await frameShape(page, 'listening')).url.pathname).toBe('/app/listening');
  await lf.locator('.radio-opt[data-qnum="21"][data-value="A"]').click();
  await page.waitForTimeout(400);
  await confirmSubmit(page);
  await expect(page.locator('#et-section-title')).toContainText('Writing');

  const guest = await models.User.findOne({ role: 'guest', phone: /0987/ }).lean()
    || await models.User.findOne({ role: 'guest' }).sort({ _id: -1 }).lean();
  const attempt = await models.EntranceTestAttempt.findOne({ userId: guest._id }).lean();
  expect(attempt.sections.reading.correctCount).toBe(1);
  expect(attempt.sections.listening.correctCount).toBe(1);
  // Nothing outside the guest's allowed APIs was even asked for
  expect(apiCalls.filter((c) => /\/vocabbook\/daily\/gate|\/reading\/tests|\/listening\/tests|\/practice\/list/.test(c))).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('landing shows every part (visitor and student)', async ({ page, browser }) => {
  const sel = ['.et-hero', '#et-structure-table', '.et-card ul', '#et-guest-card', '.et-actions'];
  async function shape(p, url) {
    await p.goto(url);
    await expect(p.locator('#et-structure-table tr')).toHaveCount(6);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    return Object.fromEntries(await p.evaluate((sels) => sels.map((s) => {
      const el = document.querySelector(s);
      const r = el && el.getBoundingClientRect();
      return [s, !!(r && r.width && r.height && el.innerText.trim())];
    }), sel));
  }
  await wire(page, null, null);
  const visitor = await shape(page, '/test-dau-vao');
  // a visitor gets the name + phone form; the start buttons wait for it
  expect(visitor).toEqual({ ...Object.fromEntries(sel.map((s) => [s, true])), '.et-actions': false });
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  const ctx = await browser.newContext({ baseURL: `http://localhost:${STATIC_PORT}`, viewport: { width: 1280, height: 900 } });
  const p2 = await ctx.newPage();
  await wire(p2, student, studentToken);
  const signedIn = await shape(p2, '/test-dau-vao');
  expect(signedIn).toEqual({ ...visitor, '#et-guest-card': false, '.et-actions': true }); // no form: straight to the buttons
  // A logged-in student keeps the student nav, like before.
  await expect(p2.locator('body')).not.toHaveClass(/et-public/);
  await ctx.close();
});

test('student takes the whole test (frames for Reading/Listening), admin approves, student sees the result', async ({ page, browser }) => {
  test.setTimeout(180 * 1000);
  const { apiCalls, pageErrors } = await wire(page, student, studentToken);

  await page.goto('/test-dau-vao');
  await quietNav(page);
  await expect(page.locator('#et-structure-table')).toContainText('74 phút');
  // The screen-share gate (shared/proctor-capture.js) has its own tests: here the student shares at once.
  await page.evaluate(() => { window.ProctorCapture.ensureShare = () => Promise.resolve(true); });
  await page.locator('#et-start-btn').click();

  // ── Grammar ──
  await expect(page.locator('#et-section-title')).toContainText('Grammar');
  await expect(page.locator('.et-progress-step.active')).toContainText('Grammar');
  const questions = page.locator('.et-question');
  await expect(questions).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const q = questions.nth(i);
    const prompt = await q.locator('.et-q-prompt').textContent();
    if (/finish/.test(prompt || '')) await q.locator('input[type=text]').fill('have finished');
    else await q.locator('input[type=radio][value=B]').check();
  }
  await page.waitForTimeout(700);
  await confirmSubmit(page);

  // ── Reading: /app/reading?embed=entrance in a frame ──
  await expect(page.locator('#et-section-title')).toContainText('Reading');
  await expect(page.locator('.et-shell')).toHaveClass(/et-shell-wide/);
  const rf = page.frameLocator('#et-embed-frame[data-kind=reading]');
  await expect(rf.locator('#retry-title')).toHaveText('Urban Beekeeping', { timeout: 20000 });
  await expect(page.locator('#et-embed-loading')).toBeHidden();
  // The app's Reading page, the passage screen only (no nav, list, lock)
  const rdNew = await frameShape(page, 'reading');
  expect(rdNew.url.pathname).toBe('/app/reading');
  expect(rdNew.outside).toEqual([]);
  expect(await rf.locator('#tool-dict-rt').isVisible()).toBe(false);
  expect(rdNew.parts.filter((x) => x[1] === null)).toEqual([]);
  await expect(rf.locator('#retry-title')).toHaveText('Urban Beekeeping');
  await rf.locator('.tfng-opt', { hasText: /^\s*TRUE\s*$/ }).first().click();
  await rf.locator('input.fill-input[data-qnum="15"]').fill('thriving');
  await page.waitForTimeout(400);
  await confirmSubmit(page);

  // ── Listening: locked audio here, questions in the frame ──
  await expect(page.locator('#et-section-title')).toContainText('Listening');
  await expect(page.locator('#et-audio-status')).toContainText('Âm thanh sẽ tự động phát sau');
  const lf = page.frameLocator('#et-embed-frame[data-kind=listening]');
  await expect(lf.locator('#lt-practice-questions-inner')).toContainText('What is the project about?', { timeout: 20000 });
  const lsNew = await frameShape(page, 'listening');
  expect(lsNew.url.pathname).toBe('/app/listening');
  expect(lsNew.outside).toEqual([]);
  expect(lsNew.parts.filter((x) => x[1] === null)).toEqual([]);
  await expect(lf.locator('#lt-practice-questions-inner')).toContainText('What is the project about?');
  // The frame never asks for the vocab lock or the test lists
  expect(apiCalls.filter((c) => /\/vocabbook\/daily\/gate|\/reading\/tests|\/listening\/tests|\/practice\/list/.test(c))).toEqual([]);
  await lf.locator('.radio-opt[data-qnum="21"][data-value="A"]').click();
  await lf.locator('#lt-practice-questions-inner input[type=text], #lt-practice-questions-inner input:not([type])').first().fill('Monday');
  await page.waitForTimeout(400);
  await confirmSubmit(page);

  // ── Writing: the overlay blocks a second submit ──
  await expect(page.locator('#et-section-title')).toContainText('Writing');
  await expect(page.locator('.et-task-prompt')).toContainText('coffee sales');
  await page.locator('#et-writing-textarea').fill('The chart shows coffee sales in 2020. ' + 'Sales rose steadily. '.repeat(20));
  await expect(page.locator('#et-word-count')).toContainText("67 từ");
  await page.locator('#et-submit-btn').click();
  await page.locator('#shared-confirm-ok').click();
  await page.evaluate(() => { const b = document.getElementById('et-submit-btn'); if (b) { b.click(); b.click(); } });
  await expect(page.locator('#et-section-title')).toContainText('Speaking', { timeout: 15000 });
  await expect(page.locator('#et-submit-overlay')).toBeHidden();
  expect(apiCalls.filter((c) => /\/section\/writing\/submit$/.test(c))).toHaveLength(1);
  expect(apiCalls.filter((c) => /\/answer$/.test(c)).length).toBeGreaterThan(0);

  // ── Speaking ──
  const body = page.locator('#et-section-body');
  await expect(body).toContainText('Describe a memorable trip you took.');
  await expect(body).not.toContainText('SAMPLE ANSWER SHOULD NEVER SHOW');
  await expect(body).not.toContainText('HINTWORD');
  await expect(page.locator('#et-sp-prep')).toBeVisible();
  await expect(page.locator('#et-sp-prep-clock')).toHaveText(/^1:(10|09|08)$/);
  await expect(page.locator('#et-sp-rec-btn')).toBeDisabled();
  await expect(page.locator('#et-submit-btn')).toContainText('Nộp bài & hoàn thành');
  await page.locator('#et-sp-prep-skip').click();
  await expect(page.locator('#et-sp-rec-btn')).toHaveClass(/recording/);
  await expect(page.locator('#et-sp-elapsed')).toBeVisible();
  await expect(page.locator('#et-sp-transcript')).toHaveAttribute('readonly', '');
  await page.waitForTimeout(2500);
  await page.locator('#et-sp-rec-btn').click();
  await expect(page.locator('#et-sp-rec-label')).toHaveText('Đã ghi');
  await expect(page.locator('#et-sp-transcript')).toBeEditable();
  await page.locator('#et-sp-transcript').fill('I went to Da Lat with my family last summer and it was wonderful.');
  await confirmSubmit(page);

  // ── Done → pending result ──
  await expect(page.locator('#et-done-modal')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#et-done-modal .dan-svg')).toHaveCount(1);
  await page.locator('#et-done-ok').click();
  await expect(page.locator('#et-result-body')).toContainText('đang chờ giáo viên duyệt');
  await expect(page.locator('.et-overall-band')).toHaveCount(0);
  await expect(page).toHaveURL(/\/test-dau-vao\?result=[0-9a-f]{24}$/);

  const attempt = await models.EntranceTestAttempt.findOne({ userId: student._id }).lean();
  expect(attempt.status).toBe('completed');
  expect(attempt.sections.grammar.correctCount).toBe(3);
  expect(attempt.sections.reading.correctCount).toBe(2);
  expect(attempt.sections.listening.correctCount).toBe(2);
  expect(attempt.sections.speaking.audioUrl).toMatch(/entrance-speaking/);
  expect(attempt.sections.speaking.transcript).toMatch(/Da Lat/);
  expect(attempt.sections.speaking.durationSec).toBeGreaterThanOrEqual(2);

  // The Writing AI grade lands (the background AI is off under NODE_ENV=test).
  await models.WritingAttempt.updateOne({ userId: student._id }, { $set: { 'aiGrading.task1': { bandScore: 6 }, gradingStatus: 'ai_done' } });

  // ── Admin SPA: review queue → approve (moved here from the retired
  // static-page spec, e2e/entrance-test.spec.js) ──
  const adminCtx = await browser.newContext({ baseURL: `http://localhost:${STATIC_PORT}` });
  const adminPage = await adminCtx.newPage();
  const adminWire = await wire(adminPage, admin, adminToken);
  await adminPage.goto('/admin/entrance-test?tab=attempts');
  const row = adminPage.locator('tr', { hasText: 'e2e_student' });
  await expect(row).toContainText('Chờ duyệt', { timeout: 15000 });
  await row.getByRole('button', { name: 'Duyệt' }).click();
  const modal = adminPage.locator('.modal');
  await expect(modal).toContainText('Speaking Part 2');
  await expect(modal).toContainText('Da Lat');
  await expect(modal.locator('audio')).toHaveAttribute('src', /entrance-speaking/);
  await expect(modal).toContainText('The chart shows coffee sales');
  const selects = modal.locator('select');
  await expect(selects.nth(0)).toHaveValue('6.0'); // Writing = AI suggestion
  await selects.nth(1).selectOption('6.5');        // Speaking — AI off here, set by hand
  await modal.locator('textarea').fill('Xếp vào lớp 6.0+');
  await modal.getByRole('button', { name: /Duyệt & gửi kết quả/ }).click();
  await expect(modal).toContainText('Kết quả đã gửi');
  expect(adminWire.pageErrors).toEqual([]);
  await adminCtx.close();
  expect(await models.Message.countDocuments({ toId: student._id })).toBe(1);

  // ── The student sees the approved result from the history list ──
  await page.goto('/test-dau-vao');
  await expect(page.locator('#et-start-btn')).toContainText('Làm lại Test đầu vào');
  await page.locator('.et-history-view').first().click();
  await expect(page.locator('.et-overall-band')).toBeVisible();
  await expect(page.locator('#et-result-body')).toContainText('6.5');
  await expect(page.locator('#et-result-body')).toContainText('Xếp vào lớp 6.0+');
  await expect(page.locator('#et-lulu')).not.toBeEmpty();
  // A refresh keeps the result.
  await page.reload();
  await expect(page.locator('.et-overall-band')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
