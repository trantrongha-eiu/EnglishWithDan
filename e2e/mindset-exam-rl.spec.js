// @ts-check
/**
 * Mindset 1 / Mindset 2 Midterm + Final (/app/mindset-exam): the Reading &
 * Listening books, so the tests have NO Writing part (3 parts L / R / V&G,
 * 70 questions, graded on submit). mindset-exam.spec.js covers the Mindset 0
 * tests (with Writing), the admin page and the access-code panel; this one
 * walks every R&L test through the real page.
 *
 * Same set-up: in-memory MongoDB with the built MINDSET-1 + MINDSET-2 courses
 * (scripts/data/mindset{1,2}/*.json written straight into the DB), the exam
 * mp3s served from scripts/data/mindset{1,2}/audio by the local static server,
 * the real backend on a random port, every production API call rerouted.
 *
 * For each test: the course card sits after the right unit → 🔑 code → 3 tabs,
 * 2 recordings → every question answered from the key through the UI (8-letter
 * heading lists, flow-chart / notes gaps, TFNG…) → submit → 100%, 3 part rows,
 * no Writing row → transcripts on the result page.
 *
 * Run: npx playwright test e2e/mindset-exam-rl.spec.js
 *      E2E_SHOTS=<dir> also saves screenshots for a visual check.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.join(ROOT, 'frontend');
const DATA_DIR = (n) => path.join(BACKEND, 'scripts', 'data', `mindset${n}`);
const PROD_API = 'https://englishwithdan.onrender.com';
const STATIC_PORT = 3000;
const SHOTS = process.env.E2E_SHOTS || '';

// [book, lesson code, built file key, card title, units label, unit the card follows, a word from transcript S1]
const EXAMS = [
  [1, 'M1-MID-L1', 'mid', 'Midterm Test (Unit 1–4)', 'Unit 1–4', 4],
  [1, 'M1-FIN-L1', 'fin', 'Final Test (Unit 5–8)', 'Unit 5–8', 8],
  [2, 'M2-MID-L1', 'mid', 'Midterm Test (Unit 1–4)', 'Unit 1–4', 4],
  [2, 'M2-FIN-L1', 'fin', 'Final Test (Unit 5–8)', 'Unit 5–8', 8],
];

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const readJson = (n, f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR(n), f), 'utf8'));

let mongod, apiServer, staticServer, apiBase, student, admin;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg',
};

function startStatic() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let base = FRONTEND;
      const m = p.match(/^\/__exam([12])\//);
      if (m) { base = path.join(DATA_DIR(m[1]), 'audio'); p = p.slice(m[0].length - 1); }
      else {
        if (p.endsWith('/')) p += 'index.html';
        if ((p.startsWith('/app/') && !p.startsWith('/app/assets/')) || p === '/app') p = '/app/index.html';
        if (p.startsWith('/admin/') && !p.startsWith('/admin/assets/')) p = '/admin/index.html';
      }
      const file = path.join(base, p);
      if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(STATIC_PORT, () => resolve(srv));
  });
}

async function seedBook(n) {
  const WT1Course = require(path.join(BACKEND, 'models', 'WT1Course'));
  const WT1Module = require(path.join(BACKEND, 'models', 'WT1Module'));
  const WT1Lesson = require(path.join(BACKEND, 'models', 'WT1Lesson'));
  const WT1Exercise = require(path.join(BACKEND, 'models', 'WT1Exercise'));
  const media = fs.existsSync(path.join(DATA_DIR(n), 'media.json')) ? readJson(n, 'media.json') : {};
  const resolve = (v) => JSON.parse(JSON.stringify(v).replace(/media:([A-Za-z0-9_.-]+\.(?:jpg|png|webp|mp3))/g, (m, f) => {
    if (/^M\d_(MID|FIN)_.*\.mp3$/.test(f)) return `http://localhost:${STATIC_PORT}/__exam${n}/${f}`;
    return typeof media[f] === 'string' ? media[f] : `http://localhost:${STATIC_PORT}/img/logo.png`;
  }));
  let course;
  const files = fs.readdirSync(DATA_DIR(n));
  for (const f of files.filter((x) => /^lessons-.*\.json$/.test(x))) {
    const d = resolve(readJson(n, f));
    if (d.course && !course) course = d.course;
    for (const m of d.modules || []) await WT1Module.create({ ...m, courseCode: `MINDSET-${n}` });
    if ((d.lessons || []).length) await WT1Lesson.insertMany(d.lessons);
  }
  await WT1Course.create(course);
  for (const f of files.filter((x) => /^exercises-.*\.json$/.test(x))) {
    const d = resolve(readJson(n, f));
    await WT1Exercise.insertMany(d.exercises.map((e) => ({ ...e, published: !e.needsAsset })));
  }
}

test.describe.configure({ mode: 'serial' });
test.use({ baseURL: `http://localhost:${STATIC_PORT}` });

test.beforeAll(async () => {
  test.setTimeout(300 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('mindset_exam_rl_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.GEMINI_API_KEY = '';

  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  await seedBook(1);
  await seedBook(2);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = await startStatic();
  student = await users.createPremiumStudent({ username: 'e2e_rl_student', firstName: 'Minh', lastName: 'Trần' });
  student.token = users.signTokenFor(student);
  admin = await users.createAdmin({ username: 'e2e_rl_admin' });
  admin.token = users.signTokenFor(admin);
});

test.afterAll(async () => {
  await new Promise((r) => (apiServer ? apiServer.close(r) : r()));
  await new Promise((r) => (staticServer ? staticServer.close(r) : r()));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page, u) {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try {
        const resp = await route.fetch({ url: apiBase + url.slice(PROD_API.length) });
        return await route.fulfill({ response: resp });
      } catch (e) {
        if (/disposed|closed|Target page/i.test(String(e && e.message))) return;
        throw e;
      }
    }
    if (url.startsWith(`http://localhost:${STATIC_PORT}`)) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, j]) => {
    localStorage.setItem('token', t);
    localStorage.setItem('user', j);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(j)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    for (const k of ['mindset-1.html', 'mindset-2.html', 'dashboard.html']) localStorage.setItem(`ews_onboarding_tour_v1_${k}`, '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#nav-vocab-goal-nudge{display:none!important}';
      document.head.appendChild(st);
    });
  }, [u.token, JSON.stringify({ _id: String(u._id), id: String(u._id), username: u.username, role: u.role, firstName: u.firstName, lastName: u.lastName,
    email: u.email, plan: 'premium', planExpiresAt: u.planExpiresAt, createdAt: u.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

for (const [book, CODE, key, title, units, afterUnit] of EXAMS) {
  const EXAM = readJson(book, `exercises-exam-${key}.json`).exercises.slice().sort((a, b) => a.order - b.order);
  const tag = CODE.toLowerCase();

  test(`${CODE}: course card after Unit ${afterUnit} → code → 70 answers from the key → 100%, no Writing`, async ({ page }) => {
    test.setTimeout(240 * 1000);
    const errors = await wire(page, student);
    await page.setViewportSize({ width: 1400, height: 1000 });

    // the course card, right after its unit
    await page.goto(`/app/mindset-${book}?lesson=${CODE}`);
    const card = page.locator('.ms-exam').filter({ hasText: units });
    await expect(card).toBeVisible({ timeout: 20000 });
    await expect(card).toContainText('80 phút');
    await expect(card.locator('.ms-exam-parts li')).toHaveCount(3);
    await expect(card).not.toContainText('Writing');
    await expect(card.locator('a.ms-exam-go')).toHaveAttribute('href', `/app/mindset-exam?lesson=${CODE}`);

    // intro: locked until a code is set
    await page.goto(`/app/mindset-exam?lesson=${CODE}`);
    await expect(page.locator('.mx-hero h1')).toContainText(title, { timeout: 20000 });
    await expect(page.locator('.mx-hero .mx-plan-i')).toHaveCount(3);
    const startBtn = page.getByRole('button', { name: /Bắt đầu làm bài/ });
    await expect(startBtn).toBeDisabled();
    if (CODE === 'M2-FIN-L1') {
      // 📚 given through Lớp học instead: no code box, Start straight away
      const { createClassGroup, enrollStudent } = require(path.join(BACKEND, 'tests', 'factories', 'classFactory'));
      const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
      const t = await users.createTeacher({ username: 'e2e_rl_teacher' });
      const cls = await createClassGroup({ teacher: t, name: 'Lớp RL-9' });
      await enrollStudent(cls, student);
      const lesson = await breq('mongoose').model('WT1Lesson').findOne({ code: CODE }).lean();
      await breq('mongoose').model('Assignment').create({ classId: cls._id, teacherId: t._id, title: 'Final M2',
        resources: [{ kind: 'internal', resourceType: 'mindset_course_lesson', resourceId: lesson._id, resourceCode: CODE }] });
      await page.reload();
      await expect(page.locator('.mx-access.is-assigned')).toContainText('không cần mã', { timeout: 20000 });
      await expect(page.locator('#mx-access-code')).toHaveCount(0);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${tag}-assigned-intro.png`), fullPage: false });
      await startBtn.click();
    } else {
      await breq('mongoose').model('CourseExamAccess').create({ lessonCode: CODE, code: 'RL2026' });
      await page.locator('#mx-access-code').fill('rl2026');
      await startBtn.click();
    }

    // runner: 3 parts, 2 recordings
    await expect(page.locator('.mx-timer')).toHaveText(/1:(19:5\d|20:00)/);
    await expect(page.locator('.mx-tab')).toHaveCount(3);
    await expect(page.locator('.mx-part:not([hidden]) .mx-audio')).toHaveCount(2);
    // the recordings load (served mp3, not a 404)
    const durations = await page.evaluate(async () => Promise.all([...document.querySelectorAll('.mx-audio audio')].map((a) => new Promise((res) => {
      if (a.readyState >= 1) return res(a.duration);
      a.preload = 'metadata'; a.addEventListener('loadedmetadata', () => res(a.duration), { once: true });
      a.addEventListener('error', () => res(-1), { once: true }); a.load();
    }))));
    for (const d of durations) expect(d).toBeGreaterThan(90);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${tag}-listening.png`), fullPage: true });

    // every question from the key, through the UI
    let n = 1;
    for (const ex of EXAM) {
      const start = n; n += ex.items.length;
      await page.locator('.mx-tab').nth(['listening', 'reading', 'language'].indexOf(ex.examPart)).click();
      for (const [i, it] of ex.items.entries()) {
        const q = page.locator(`#mx-q-${start + i}`);
        await expect(q, `question ${start + i} (${ex.code}/${it.id}) on the page`).toBeVisible();
        if (ex.type === 'mcq') {
          await expect(q.locator('.mx-opt')).toHaveCount(it.options.length);
          await q.locator('.mx-opt').filter({ has: page.locator('.mx-opt-l', { hasText: new RegExp(`^${it.answer}$`) }) }).click();
        } else {
          const inputs = q.locator('input.mx-gap');
          await expect(inputs).toHaveCount(it.blanks.length);
          for (const [k, b] of it.blanks.entries()) await inputs.nth(k).fill(b.accept[0]);
        }
      }
    }
    expect(n - 1).toBe(70);
    await expect(page.locator('.mx-pal-h')).toContainText('70/70');
    await page.locator('.mx-tab').nth(1).click();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${tag}-reading.png`), fullPage: false });
    await page.locator('.mx-tab').nth(2).click();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${tag}-language.png`), fullPage: true });

    // submit
    await page.locator('.mx-bar-top').getByRole('button', { name: /Nộp bài/ }).click();
    await page.locator('.confirm-dialog button, #confirmDialog button, [role="dialog"] button').filter({ hasText: 'Nộp bài' }).last().click();
    await expect(page.locator('.mx-big')).toHaveText(/100%/, { timeout: 20000 });
    await expect(page.locator('.mx-part-row')).toHaveCount(3);
    await expect(page.getByText('Chờ giáo viên chấm')).toHaveCount(0);
    await page.locator('.mx-card .mx-tab').filter({ hasText: 'Listening' }).click();
    await page.locator('.mx-details summary').first().click();
    await expect(page.locator('.mx-transcript').first()).not.toBeEmpty();
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${tag}-result.png`), fullPage: true });
    expect(errors).toEqual([]);
  });
}

test('📅 vocab lock is the top lock: Start refused → the page says so and links to today\'s vocab session', async ({ page }) => {
  const errors = await wire(page, student);
  await page.setViewportSize({ width: 1400, height: 1000 });
  // the server's answer while today's vocab session is owed (requireDailyVocab)
  await page.route('**/wt1/exam/*/start', (route) => route.fulfill({
    status: 403, contentType: 'application/json',
    body: JSON.stringify({ success: false, code: 'VOCAB_DAILY_REQUIRED', message: 'Hoàn thành phiên học từ vựng hôm nay để mở Reading, Listening, Writing, Speaking và Mock Test.' }),
  }));
  await page.goto('/app/mindset-exam?lesson=M1-FIN-L1');
  await expect(page.locator('.mx-hero h1')).toContainText('Final Test (Unit 5–8)', { timeout: 20000 });
  await page.locator('#mx-access-code').fill('rl2026');
  await page.getByRole('button', { name: /Bắt đầu làm bài|Thi lại/ }).click();
  const box = page.locator('.mx-vocab-lock');
  await expect(box).toContainText('Học từ vựng trước đã');
  await expect(box.getByRole('link', { name: /Học từ vựng ngay/ })).toHaveAttribute('href', '/app/vocab-daily');
  await expect(page.locator('.mx-timer')).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'vocab-lock-intro.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('admin: a test given through Lớp học shows its classes (card + access panel), not "Đang khóa"', async ({ page }) => {
  const errors = await wire(page, admin);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/admin/mindset-exams?lesson=M2-FIN-L1');
  const card = page.locator('button.card').filter({ hasText: 'MINDSET-2' }).filter({ hasText: 'Final' });
  await expect(card).toContainText('📚 1 lớp được giao', { timeout: 20000 });
  await expect(card).not.toContainText('Đang khóa');
  await expect(page.getByTestId('exam-assigned-classes')).toContainText('Lớp RL-9');
  // the other tests were opened with a code in the tests above, none was given to a class
  await expect(page.locator('button.card').filter({ hasText: 'MINDSET-2' }).filter({ hasText: 'Midterm' })).toContainText('🔑 RL2026');
  await expect(page.locator('button.card').filter({ hasText: 'MINDSET-2' }).filter({ hasText: 'Midterm' })).not.toContainText('lớp được giao');
  // no Writing column: 3 parts + Học sinh/Lần/Thời gian/Tổng/actions
  const table = page.locator('.table-wrap table').filter({ has: page.locator('th', { hasText: 'Học sinh' }) }).first();
  await expect(table.locator('thead th')).toHaveCount(3 + 5);
  await expect(table.locator('tbody tr').first()).toContainText('100%'); // the sitting above
  // the admin shell's "chưa có học phí" reminder (the test class has no fees) covers the page
  const later = page.getByRole('button', { name: 'Để sau' });
  if (await later.isVisible().catch(() => false)) await later.click();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'admin-assigned.png'), fullPage: false });
  expect(errors).toEqual([]);
});
