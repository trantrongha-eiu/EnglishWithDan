// @ts-check
/**
 * 🎤 Speaking part of the Mindset midterm / final tests — a separate 3–5′
 * test (answer caps), NO access code, run + AI-graded on the Speaking page,
 * the grade held until a teacher confirms it
 * (/app/speaking?mindsetExam=<code>; backend courseExamSpeakingService).
 *
 * Same self-contained setup as mindset-exam.spec.js (in-memory MongoDB with
 * the built MINDSET-0 course, real backend, static frontend/ on :3000, prod
 * API rerouted). Fake microphone; GEMINI_API_KEY blank, so the AI grade
 * can't run here — the attempt is still saved, tagged with the test.
 *
 * Covers: course card row + "Thi Speaking" → exam page Speaking card (no
 * code box) → the Speaking run (gate → Part 1 → cue card → Part 3, exam
 * conditions) → handed in → "Về bài thi Mindset" → the try listed on the
 * exam page → admin tab 🎤 Speaking: questions, edit, on / off, the try with
 * "Nghe / Chấm".
 *
 * Run: npx playwright test e2e/mindset-exam-speaking.spec.js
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
const STATIC_PORT = Number(process.env.E2E_STATIC_PORT) || 3000; // another free port when :3000 is busy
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
test.use({
  baseURL: `http://localhost:${STATIC_PORT}`,
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] },
});

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('mindset_exam_speaking_e2e');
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
  student = await users.createPremiumStudent({ username: 'e2e_exam_sp_student', firstName: 'Lan', lastName: 'Nguyễn' });
  student.token = users.signTokenFor(student);
  admin = await users.createAdmin({ username: 'e2e_exam_sp_admin' });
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


test('course card: a Speaking row of its own + "Thi Speaking" (no code)', async ({ page }) => {
  const errors = await wire(page, student);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`/app/mindset-0?lesson=${CODE}`);
  const card = page.locator('.ms-exam');
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(card.locator('.ms-exam-parts li')).toHaveCount(4); // the 80′ test's parts
  await expect(card.locator('.ms-exam-speaking')).toContainText('Speaking');
  await expect(card.locator('.ms-exam-speaking')).toContainText('không cần mã');
  await expect(card.locator('a.ms-exam-speak')).toHaveAttribute('href', `/app/speaking?mindsetExam=${CODE}`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-course-card.png'), fullPage: true });
  expect(errors.filter((e) => /mindset|exam|speak/i.test(e))).toEqual([]);
});

test('student: exam page Speaking card → run Part 1 · 2 · 3 → handed in → listed on the exam page', async ({ page }) => {
  test.setTimeout(240 * 1000);
  const errors = await wire(page, student);
  await page.setViewportSize({ width: 1300, height: 950 });
  await page.goto(`/app/mindset-exam?lesson=${CODE}`);
  const sp = page.getByTestId('mx-speaking');
  await expect(sp).toBeVisible({ timeout: 20000 });
  await expect(sp).toContainText('không cần mã');
  await expect(sp).toContainText('Part 1');
  await expect(sp).toContainText('Daily life');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-exam-card.png'), fullPage: true });
  await sp.getByRole('link', { name: /Vào thi Speaking/ }).click();

  await expect(page).toHaveURL(/\/app\/speaking\?mindsetExam=M0-MID-L1/);
  const startBtn = page.locator('#mindset-speaking-start');
  await expect(startBtn).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#mindset-speaking-gate')).toContainText('Part 1 · 4 câu');
  await expect(page.locator('#mindset-speaking-gate')).toContainText('Part 3 · 2 câu');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-gate.png') });
  await startBtn.click();

  await expect(page.locator('#seq-header-title')).toContainText('Speaking');
  await expect(page.locator('#seq-progress')).toHaveText('1/7');
  await expect(page.locator('#seq-q-part-badge')).toHaveText('Part 1');
  await expect(page.locator('#seq-q-topic-badge')).toHaveText('Daily life');

  // answer through every question (fake mic): Part 1 ×4, the cue card, Part 3 ×2
  const confirm = page.locator('#seq-btn-confirm');
  for (let i = 1; i <= 7; i++) {
    await expect(page.locator('#seq-progress')).toHaveText(`${i}/7`, { timeout: 15000 });
    if (i === 5) {
      await expect(page.locator('#seq-q-part-badge')).toHaveText('Part 2');
      await expect(page.locator('#seq-q-cue')).toContainText('You should say:');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-cue-card.png') });
      const skip = page.locator('#seq-p2-prep .p2-prep-skip');
      if (await skip.isVisible().catch(() => false)) await skip.click();
    }
    if (i === 6) await expect(page.locator('#seq-q-part-badge')).toHaveText('Part 3');
    await expect(confirm).toBeEnabled({ timeout: 10000 });
    await page.waitForTimeout(700);
    await confirm.click();
  }

  // handed in: the run is saved (AI can't grade here — no key)
  await expect(page.locator('#seq-results')).toBeVisible({ timeout: 30000 });
  // held for the teacher: no waiting for the AI, "giáo viên duyệt" note,
  // 🔁 Thi lại + the list of tries (this one: "vừa nộp")
  await expect(page.getByTestId('mx-speaking-held')).toContainText('giáo viên sẽ nghe lại, duyệt điểm', { timeout: 120000 });
  await expect(page.getByTestId('mx-speaking-retake')).toBeVisible();
  await expect(page.getByTestId('mx-speaking-history')).toContainText('Lần 1', { timeout: 20000 });
  await expect(page.getByTestId('mx-speaking-history')).toContainText('vừa nộp');
  await expect(page.getByTestId('mx-speaking-history')).toContainText(/AI|giáo viên/);
  const back = page.locator('.mxs-done-actions a', { hasText: 'Về bài thi Mindset' });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-handed-in.png') });

  const SpeakingAttempt = require(path.join(BACKEND, 'models', 'SpeakingAttempt'));
  const rows = await SpeakingAttempt.find({ userId: student._id }).lean();
  expect(rows).toHaveLength(1);
  expect(rows[0].courseExam).toBe(CODE);
  expect(rows[0].sessionAnswers).toHaveLength(7);
  expect(rows[0].awaitingTeacher).toBe(true);
  expect(rows[0].sessionAnswers.map((a) => a.part)).toEqual([1, 1, 1, 1, 2, 3, 3]);

  await back.click();
  await expect(page).toHaveURL(new RegExp(`/app/mindset-exam\\?lesson=${CODE}`));
  await expect(page.getByTestId('mx-speaking-tries').locator('.mx-sp-try')).toHaveCount(1, { timeout: 20000 });
  await expect(page.getByTestId('mx-speaking-tries')).toContainText(/AI đang|Chờ giáo viên/); // no AI key here → "AI đang bận"
  await expect(page.getByTestId('mx-speaking')).toContainText('Thi Speaking lại');

  // 👤 Hồ sơ › Lịch sử lists the try too (every Mindset test in one table)
  await page.goto('/app/profile?tab=history');
  const card = page.locator('#mindsetSpeakingHistoryCard');
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(card.locator('#mindsetSpeakingHistory tr')).toHaveCount(1);
  await expect(card).toContainText(/Unit 1–5/);
  await expect(card.getByTestId('mxs-history-result')).toContainText(/AI đang|Chờ giáo viên/);
  await expect(card.getByRole('link', { name: /Thi lại/ })).toHaveAttribute('href', `/app/speaking?mindsetExam=${CODE}`);
  await page.screenshot({ path: 'test-results/shots5/mxs-profile-history.png', fullPage: true });
  expect(errors.filter((e) => /mindset|exam|speak/i.test(e))).toEqual([]);
});

test('admin: 🎤 Speaking tab — link, questions, edit, on / off, the held try with Nghe & Duyệt', async ({ page }) => {
  test.setTimeout(120 * 1000);
  const errors = await wire(page, admin);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`/admin/mindset-exams?lesson=${CODE}`);
  await expect(page.locator('button.card').filter({ hasText: 'Midterm' }).first()).toContainText('🎤 1 bài', { timeout: 20000 });
  await page.getByTestId('exam-tab-speaking').click();
  await expect(page).toHaveURL(/tab=speaking/);
  const panel = page.getByTestId('exam-speaking-panel');
  await expect(panel).toContainText('không cần mã', { timeout: 20000 });
  await expect(panel).toContainText('Đề mặc định theo giáo trình');
  await expect(panel.locator('tbody tr')).toHaveCount(1);
  await expect(panel.locator('tbody tr').first()).toContainText('Lan');
  await expect(panel.locator('tbody tr').first()).toContainText('Chờ duyệt');
  // the link teachers copy and send to students
  await expect(page.getByTestId('exam-speaking-link').locator('input')).toHaveValue(new RegExp(`/app/speaking\\?mindsetExam=${CODE}$`));
  await expect(page.getByTestId('exam-speaking-copy')).toBeVisible();

  await panel.getByRole('button', { name: /Xem đề/ }).click();
  await expect(panel).toContainText('Describe a holiday you enjoyed.');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-admin.png'), fullPage: true });

  // edit the cue card → saved as the teacher's copy
  await panel.getByRole('button', { name: /Sửa câu hỏi/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('#sp-p2-q').fill('Describe a trip you took with your family.');
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(panel).toContainText('Đề do giáo viên sửa', { timeout: 10000 });
  await expect(panel).toContainText('Describe a trip you took with your family.');

  // off → on
  await panel.getByRole('button', { name: /Tắt/ }).click();
  await expect(panel).toContainText('Đang tắt', { timeout: 10000 });
  await panel.getByRole('button', { name: /Mở cho học sinh/ }).click();
  await expect(panel).toContainText('Đang mở', { timeout: 10000 });

  // back to the default
  await panel.getByRole('button', { name: /Khôi phục mặc định/ }).click();
  await page.getByRole('button', { name: 'Xác nhận' }).click();
  await expect(panel).toContainText('Đề mặc định theo giáo trình', { timeout: 10000 });

  // the try opens in the usual review modal
  await panel.getByRole('button', { name: /Nghe & Duyệt/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 10000 });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-admin-grade.png'), fullPage: true });
  await page.keyboard.press('Escape');

  // the student's name → Hồ sơ học sinh › 🎤 Thi Speaking Mindset
  await panel.locator('tbody tr').first().getByRole('link', { name: /Lan/ }).click();
  await expect(page).toHaveURL(/\/students\/[a-f0-9]{24}\?tab=mindset-speaking/);
  const tab = page.getByTestId('student-mindset-speaking');
  await expect(tab).toContainText('Midterm', { timeout: 20000 });
  await expect(tab).toContainText(/Chờ|AI đang/);
  await expect(tab.getByRole('button', { name: /Nghe/ })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-admin-student-tab.png'), fullPage: true });
  expect(errors.filter((e) => /mindset|exam|speak/i.test(e))).toEqual([]);
});

// 📱 The run on a phone: everything fits the width (no sideways scroll), the
// cue card shows its "Describe …" line, the 2-minute prep box and the
// "Ghi nhận câu trả lời" button stay on screen without scrolling.
test('student on a phone (375×740): Part 1 → cue card + 2′ prep → handed in, nothing off-screen', async ({ page }) => {
  test.setTimeout(6 * 60 * 1000);
  const errors = await wire(page, student);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`/app/speaking?mindsetExam=${CODE}`);
  const startBtn = page.locator('#mindset-speaking-start');
  await expect(startBtn).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#mindset-speaking-gate')).toContainText('2 phút chuẩn bị');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-phone-gate.png') });
  await startBtn.click();

  const noSideways = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  const onScreen = async (loc) => {
    const box = await loc.boundingBox();
    expect(box).not.toBeNull();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(740);
    expect(box.x + box.width).toBeLessThanOrEqual(375 + 1);
  };
  const confirm = page.locator('#seq-btn-confirm');
  for (let i = 1; i <= 7; i++) {
    await expect(page.locator('#seq-progress')).toHaveText(`${i}/7`, { timeout: 15000 });
    await noSideways();
    if (i === 1) {
      await expect(confirm).toBeEnabled({ timeout: 10000 });
      await onScreen(confirm);
      await onScreen(page.locator('#seq-rec-indicator'));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-phone-part1.png') });
    }
    if (i === 5) {
      await expect(page.locator('#seq-q-cue')).toContainText('Describe a holiday you enjoyed.');
      await expect(page.locator('#seq-q-cue')).toContainText('You should say:');
      await expect(page.locator('#seq-p2-prep')).toBeVisible();
      await expect(page.locator('#seq-p2-prep-clock')).toHaveText(/^(2:00|1:5\d)$/);
      await onScreen(page.locator('#seq-p2-prep .p2-prep-skip'));
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-phone-prep.png') });
      // while preparing there's nothing to record: mic + "Ghi nhận" hidden
      await expect(confirm).toBeHidden();
      await page.locator('#seq-p2-prep .p2-prep-skip').click();
      await expect(page.locator('#seq-p2-prep')).toBeHidden();
      await expect(confirm).toBeVisible();
      await onScreen(confirm);
      // 💡/💬 floats are hidden during the run on a phone
      await expect(page.locator('#pcw-root')).toBeHidden();
      const mic = await page.locator('#seq-rec-indicator').boundingBox();
      expect(mic.width).toBeLessThanOrEqual(80);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-phone-part2-speak.png') });
    }
    // The fake mic only beeps now and then: a take with no beep in it trips
    // the "Không nghe thấy tiếng" popup (engine _seqMicProblem 'silent') —
    // then "Thử lại câu này" and answer again, as a student would.
    for (let take = 0; take < 4; take++) {
      await expect(confirm).toBeEnabled({ timeout: 10000 });
      await page.waitForTimeout(1500);
      await confirm.click();
      const help = page.locator('#sp-mic-help');
      if (!(await help.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false))) break;
      await help.getByRole('button', { name: /Thử lại câu này/ }).click();
      await expect(help).toHaveCount(0);
    }
  }
  await expect(page.getByTestId('mx-speaking-held')).toBeVisible({ timeout: 120000 });
  await expect(page.getByTestId('mx-speaking-history')).toContainText('Lần 2', { timeout: 20000 });
  await noSideways();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'mxs-phone-done.png'), fullPage: true });
  // 🔁 Thi lại → the same fixed test from the start
  await page.getByTestId('mx-speaking-retake').click();
  await expect(page.locator('#mindset-speaking-start')).toBeVisible({ timeout: 20000 });
  expect(errors.filter((e) => /mindset|exam|speak/i.test(e))).toEqual([]);
});
