// @ts-check
/**
 * Mindset Midterm (/app/mindset-exam, student-src/src/pages/MindsetExam.jsx)
 * and its admin page (/admin/mindset-exams, admin-src/src/pages/MindsetExams.jsx).
 *
 * Self-contained like mindset-passage-page.spec.js: in-memory MongoDB with the
 * whole built MINDSET-0 course (scripts/data/mindset0/*.json, written straight
 * into the DB so nothing is uploaded: the midterm mp3s are served from
 * scripts/data/mindset0/audio by the local static server, other media get a
 * placeholder URL), the real backend on a random port, a static server for
 * frontend/ on :3000, every request to the production API rerouted to it.
 * GEMINI_API_KEY is blanked, so the Writing gets no AI grade (it waits for
 * the teacher either way).
 *
 * Covers: the course card between Unit 5 and Unit 6 → intro (🔑 locked:
 * Start disabled until a code is typed, wrong code refused, the teacher's
 * code works) → start → the
 * play limit survives leaving the Listening tab → answers survive a reload
 * ("Làm tiếp") → every question answered from the key → submit → 100% on the
 * auto-graded parts, Writing "chờ giáo viên chấm" → admin sees the sitting,
 * opens it, the key preview and the Writing grading form.
 *
 * Run: npx playwright test e2e/mindset-exam.spec.js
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
const DATA = path.join(BACKEND, 'scripts', 'data', 'mindset0');
const PROD_API = 'https://englishwithdan.onrender.com';
const STATIC_PORT = 3000;
const SHOTS = process.env.E2E_SHOTS || '';
const CODE = 'M0-MID-L1';

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));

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
      if (p.startsWith('/__exam/')) { base = path.join(DATA, 'audio'); p = p.slice('/__exam'.length); }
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

// The built midterm, in page order, with each question's number.
const EXAM = readJson('exercises-exam-mid.json').exercises.slice().sort((a, b) => a.order - b.order);
function numbered() {
  let n = 1;
  return EXAM.map((ex) => { const start = n; n += ex.items ? ex.items.length : 0; return { ex, start }; });
}

async function seedCourse() {
  const WT1Course = require(path.join(BACKEND, 'models', 'WT1Course'));
  const WT1Module = require(path.join(BACKEND, 'models', 'WT1Module'));
  const WT1Lesson = require(path.join(BACKEND, 'models', 'WT1Lesson'));
  const WT1Exercise = require(path.join(BACKEND, 'models', 'WT1Exercise'));
  const media = fs.existsSync(path.join(DATA, 'media.json')) ? readJson('media.json') : {};
  const resolve = (v) => JSON.parse(JSON.stringify(v).replace(/media:([A-Za-z0-9_.-]+\.(?:jpg|png|webp|mp3))/g, (m, f) => {
    if (/^M0_(MID|FIN)_.*\.mp3$/.test(f)) return `http://localhost:${STATIC_PORT}/__exam/${f}`;
    return typeof media[f] === 'string' ? media[f] : `http://localhost:${STATIC_PORT}/img/logo.png`;
  }));
  let course;
  for (const f of fs.readdirSync(DATA).filter((x) => /^lessons-.*\.json$/.test(x))) {
    const d = resolve(readJson(f));
    if (d.course && !course) course = d.course;
    for (const m of d.modules || []) await WT1Module.create({ ...m, courseCode: 'MINDSET-0' });
    if ((d.lessons || []).length) await WT1Lesson.insertMany(d.lessons);
  }
  await WT1Course.create(course);
  for (const f of fs.readdirSync(DATA).filter((x) => /^exercises-.*\.json$/.test(x))) {
    const d = resolve(readJson(f));
    await WT1Exercise.insertMany(d.exercises.map((e) => ({ ...e, published: !e.needsAsset })));
  }
}

test.describe.configure({ mode: 'serial' });
test.use({ baseURL: `http://localhost:${STATIC_PORT}` });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('mindset_exam_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.GEMINI_API_KEY = '';

  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  await seedCourse();
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = await startStatic();
  student = await users.createPremiumStudent({ username: 'e2e_exam_student', firstName: 'Lan', lastName: 'Nguyễn' });
  student.token = users.signTokenFor(student);
  admin = await users.createAdmin({ username: 'e2e_exam_admin' });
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
    localStorage.setItem('ews_onboarding_tour_v1_mindset-0.html', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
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

// The confirm dialog of the student shell (window.confirmDialog) or a native one.
async function confirmDialog(page) {
  const btn = page.locator('.confirm-dialog button, #confirmDialog button, [role="dialog"] button').filter({ hasText: 'Nộp bài' }).last();
  await btn.click();
}

test('course page: the Midterm card sits between Unit 5 and Unit 6 and opens the exam room', async ({ page }) => {
  const errors = await wire(page, student);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`/app/mindset-0?lesson=${CODE}`);
  const card = page.locator('.ms-exam');
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(card).toContainText('80 phút');
  await expect(card).toContainText('Unit 1–5');
  await expect(card.locator('.ms-exam-parts li')).toHaveCount(4);
  await expect(card).toContainText('20 câu');
  const go = card.locator('a.ms-exam-go');
  await expect(go).toHaveText(/Vào phòng thi/);
  await expect(go).toHaveAttribute('href', `/app/mindset-exam?lesson=${CODE}`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-course-card.png'), fullPage: true });
  expect(errors.filter((e) => /mindset|exam/i.test(e))).toEqual([]);
});

test('student: start → plays survive a tab switch → reload resumes → all from key → 100% + writing held', async ({ page }) => {
  test.setTimeout(180 * 1000);
  const errors = await wire(page, student);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`/app/mindset-exam?lesson=${CODE}`);

  // intro
  await expect(page.locator('.mx-hero h1')).toContainText('Midterm Test (Unit 1–5)');
  await expect(page.locator('.mx-hero .mx-plan-i')).toHaveCount(4);
  await expect(page.locator('.mx-hero .mx-plan')).toContainText('30 câu');
  // 🔑 locked until the teacher sets a code; Start needs one typed
  const startBtn = page.getByRole('button', { name: /Bắt đầu làm bài/ });
  await expect(page.locator('.mx-access')).toContainText('Bài thi chưa mở');
  await expect(startBtn).toBeDisabled();
  await breq('mongoose').model('CourseExamAccess').create({ lessonCode: CODE, code: 'LOP7A' });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-intro.png'), fullPage: true });
  await page.locator('#mx-access-code').fill('wrong9');
  await expect(page.locator('#mx-access-code')).toHaveValue('WRONG9');
  await startBtn.click();
  await expect(page.getByText(/Mã vào thi không đúng/)).toBeVisible();
  await expect(page.locator('.mx-timer')).toHaveCount(0);
  await page.locator('#mx-access-code').fill('lop7a');
  await startBtn.click();

  // runner
  await expect(page.locator('.mx-timer')).toHaveText(/1:(19:5\d|20:00)/);
  await expect(page.locator('.mx-tab')).toHaveCount(4);
  const audios = page.locator('.mx-part:not([hidden]) .mx-audio');
  await expect(audios).toHaveCount(2);

  // play recording 1, leave for Reading, come back: still "Nghe tiếp", 1 play used
  const a1 = audios.first();
  await a1.getByRole('button', { name: /Nghe \(lần 1\/2\)/ }).click();
  await expect(a1.getByRole('button', { name: /Tạm dừng/ })).toBeVisible();
  await expect(a1.locator('.mx-audio-note')).toContainText('Còn 1/2');
  await page.locator('.mx-tab').nth(1).click();
  await expect(page.locator('.mx-split').first()).toBeVisible();
  const paused = await page.evaluate(() => [...document.querySelectorAll('.mx-audio audio')].every((el) => el.paused));
  expect(paused).toBe(true);
  await page.locator('.mx-tab').nth(0).click();
  await expect(a1.getByRole('button', { name: /Nghe tiếp/ })).toBeVisible();
  await expect(a1.locator('.mx-audio-note')).toContainText('Còn 1/2');

  // answer everything from the key; reload halfway through
  const fill = async (list) => {
    for (const { ex, start } of list) {
      const tab = ['listening', 'reading', 'language', 'writing'].indexOf(ex.examPart);
      await page.locator('.mx-tab').nth(tab).click();
      if (ex.type === 'mcq') {
        for (const [i, it] of ex.items.entries()) {
          await page.locator(`#mx-q-${start + i} .mx-opt`).filter({ has: page.locator('.mx-opt-l', { hasText: new RegExp(`^${it.answer}$`) }) }).click();
        }
      } else if (ex.type === 'gap_fill') {
        for (const [i, it] of ex.items.entries()) {
          const inputs = page.locator(`#mx-q-${start + i} input.mx-gap`);
          for (const [k, b] of it.blanks.entries()) await inputs.nth(k).fill(b.accept[0]);
        }
      } else {
        await page.locator('#mx-q-w textarea').fill('Hi Sam,\n\nLast summer I went to Hoi An with my family. First we visited the old town and took lots of photos. Then we tried cao lau, a traditional noodle dish. It was delicious and a bit spicy. I want to go again because the people were friendly.\n\nWrite soon,\nAn');
      }
    }
  };
  const all = numbered();
  await fill(all.slice(0, 4)); // Listening
  // the tab switch saves; wait for the PUT before reloading
  const saved = page.waitForResponse((r) => /\/wt1\/exam\/.*\/answers$/.test(r.url()) && r.request().method() === 'PUT');
  await page.locator('.mx-tab').nth(1).click();
  await saved;
  await expect(page.locator('.mx-tab').nth(0).locator('.mx-tab-c')).toHaveText('20/20');

  await page.reload();
  await expect(page.getByRole('button', { name: /Làm tiếp/ })).toBeVisible();
  await page.getByRole('button', { name: /Làm tiếp/ }).click();
  await expect(page.locator('.mx-tab').nth(0).locator('.mx-tab-c')).toHaveText('20/20');
  // the play limit came back from the server too
  await expect(page.locator('.mx-audio').first().locator('.mx-audio-note')).toContainText('Còn 1/2');

  await fill(all.slice(4));
  await expect(page.locator('.mx-pal-h')).toContainText('71/71');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-writing.png'), fullPage: true });
  await page.locator('.mx-tab').nth(1).click();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-reading.png'), fullPage: false });

  // submit
  await page.locator('.mx-bar-top').getByRole('button', { name: /Nộp bài/ }).click();
  await confirmDialog(page);
  await expect(page.locator('.mx-big')).toHaveText(/100%/, { timeout: 20000 });
  await expect(page).toHaveURL(/session=/);
  await expect(page.locator('.mx-part-row')).toHaveCount(4);
  await expect(page.locator('.mx-part-row').last()).toContainText('Chờ giáo viên chấm');
  await page.locator('.mx-card .mx-tab').filter({ hasText: 'Writing' }).click();
  await expect(page.locator('.mx-wstatus')).toContainText('đang chờ giáo viên chấm');
  await page.locator('.mx-card .mx-tab').filter({ hasText: 'Listening' }).click();
  await page.locator('.mx-details summary').first().click();
  await expect(page.locator('.mx-transcript').first()).toContainText('Dawson');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-result.png'), fullPage: true });

  // back to the intro: the sitting is listed, the button now says "Thi lại"
  await page.goto(`/app/mindset-exam?lesson=${CODE}`);
  await expect(page.locator('.mx-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.mx-table')).toContainText('100%');
  await expect(page.getByRole('button', { name: /Thi lại/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('admin: the sitting is listed with its scores; Xem bài, đề + đáp án, Writing grading form', async ({ page }) => {
  const errors = await wire(page, admin);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/admin/mindset-exams');

  const card = page.locator('button.card').filter({ hasText: 'Midterm Test' });
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(card).toContainText('1 đã nộp');
  await expect(card).toContainText('TB 100%');
  await expect(card).toContainText('1 chờ chấm');

  const row = page.locator('table.table tbody tr').filter({ hasText: 'e2e_exam_student' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('20/20');
  await expect(row).toContainText('30/30');
  await expect(row).toContainText('100%');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-admin.png'), fullPage: true });

  // Xem bài: per-part badges + every answer marked
  await row.getByRole('button', { name: 'Xem bài' }).click();
  const modal = page.locator('.modal, [role="dialog"]').last();
  await expect(modal).toContainText('Tổng 70/70');
  await modal.getByRole('button', { name: /Reading/ }).click();
  await expect(modal.locator('li').filter({ hasText: 'Đáp án:' }).first()).toBeVisible();
  await modal.getByRole('button', { name: /Writing/ }).click();
  await expect(modal).toContainText('Hoi An');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-admin-view.png'), fullPage: true });
  await modal.getByRole('button', { name: /Chấm bài viết/ }).click();
  // the course grading form opens on the exam's writing
  await expect(page.locator('.modal, [role="dialog"]').last()).toContainText(/Band|band/, { timeout: 15000 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  // the key preview (no student answers), with the transcripts
  await page.getByRole('button', { name: /Xem đề \+ đáp án/ }).click();
  const pv = page.locator('.modal, [role="dialog"]').last();
  await expect(pv).toContainText('đề + đáp án');
  await pv.locator('summary').first().click();
  await expect(pv).toContainText('Dawson');
  expect(errors).toEqual([]);
});

test('admin: 🔑 access code panel — shows the code, random / typed code, lock again', async ({ page }) => {
  const errors = await wire(page, admin);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`/admin/mindset-exams?lesson=${CODE}`);

  const shown = page.getByTestId('exam-access-code');
  await expect(shown).toHaveText('LOP7A', { timeout: 20000 });
  await expect(page.locator('button.card').filter({ hasText: 'Midterm Test' })).toContainText('🔑 LOP7A');
  // the final has no code yet
  await expect(page.locator('button.card').filter({ hasText: 'Final Test' })).toContainText('🔒 Đang khóa');

  await page.getByRole('button', { name: /Đổi mã ngẫu nhiên/ }).click();
  await expect(shown).not.toHaveText('LOP7A');
  await expect(shown).toHaveText(/^[A-Z2-9]{6}$/);
  await expect(page.locator('.toast-msg').filter({ hasText: 'Mã mới' })).toBeVisible();

  await page.getByLabel('Tự đặt mã vào thi').fill('ca-chieu 2');
  await expect(page.getByLabel('Tự đặt mã vào thi')).toHaveValue('CACHIEU2');
  await page.getByRole('button', { name: 'Đặt mã', exact: true }).click();
  await expect(shown).toHaveText('CACHIEU2');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-admin-access.png'), fullPage: true });

  await page.getByRole('button', { name: /Khóa lại/ }).click();
  await page.locator('.modal').getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByText('Đang khóa: học sinh chưa vào thi được')).toBeVisible();
  const doc = await breq('mongoose').model('CourseExamAccess').findOne({ lessonCode: CODE }).lean();
  expect(doc.code).toBe('');

  // the exam room tells staff whether students are locked out (no code box)
  await page.goto(`/app/mindset-exam?lesson=${CODE}`);
  const staffBox = page.locator('.mx-access-staff');
  await expect(staffBox).toContainText('Học sinh đang bị khóa', { timeout: 20000 });
  await expect(page.locator('#mx-access-code')).toHaveCount(0);
  await breq('mongoose').model('CourseExamAccess').create({ lessonCode: 'M0-FIN-L1', code: 'FINAL7' });
  await page.goto('/app/mindset-exam?lesson=M0-FIN-L1');
  await expect(page.locator('.mx-hero h1')).toContainText('Final Test (Unit 6–10)', { timeout: 20000 });
  await expect(page.locator('.mx-access-staff .mx-access-code')).toHaveText('FINAL7');
  await expect(page.locator('.mx-access-staff a')).toHaveAttribute('href', '/admin/mindset-exams');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mx-staff-intro.png'), fullPage: true });
  expect(errors).toEqual([]);
});
