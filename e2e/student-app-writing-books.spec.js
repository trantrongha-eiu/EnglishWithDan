// @ts-check
/**
 * /app/writing-1|2|3 — the Writing books (pages/course/writingBook.js) against
 * the REAL backend: overview + book switcher, a lesson's steps with its
 * full-essay card, writing that essay on the "Đề lẻ" screen and coming back,
 * the sample essay shown only afterwards; no sideways scroll on a phone.
 *
 * Run: npx playwright test e2e/student-app-writing-books.spec.js --workers=1
 *      E2E_SHOTS=<dir> also saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.join(ROOT, 'frontend');
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = Number(process.env.E2E_PORT || 3000); // an origin the backend's CORS list accepts
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, student, users;
test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(300 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_writing_books_e2e');
  Object.assign(process.env, { MONGO_URI: uri, NODE_ENV: 'test', JWT_SECRET: 'e2e-jwt-secret-not-for-production', FRONTEND_URL: BASE });
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  // the bank prompts the books link to (matched by question, or by fixed _id)
  const M = { 1: require(path.join(BACKEND, 'models', 'WritingTask1')), 2: require(path.join(BACKEND, 'models', 'WritingTask2')) };
  const seen = new Set();
  for (const n of [1, 2, 3]) {
    const j = JSON.parse(fs.readFileSync(path.join(BACKEND, 'scripts', 'data', 'writing' + n, 'lessons.json'), 'utf8'));
    for (const l of j.lessons || j) for (const p of l.practiceLinks || []) {
      if (seen.has(p.ref)) continue;
      seen.add(p.ref);
      const id = /^writing[12]:#([a-f0-9]{24})$/.exec(p.ref);
      await M[p.taskType].collection.insertOne({ ...(id ? { _id: new mongoose.Types.ObjectId(id[1]) } : {}), prompt: p.question, isActive: true });
    }
  }
  const env = { ...process.env };
  const run = (...args) => new Promise((resolve, reject) => {
    execFile(process.execPath, args, { cwd: BACKEND, env, maxBuffer: 64 * 1024 * 1024 }, (err, _o, e) => (err ? reject(new Error(e || err.message)) : resolve()));
  });
  await Promise.all(['writing1', 'writing2', 'writing3'].map((k) => run('scripts/seedCourse.js', k)));

  const app = require(path.join(BACKEND, 'app'));
  users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_writing_books' });
  await new Promise((r) => { apiServer = app.listen(0, r); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if ((p.startsWith('/app/') && !p.startsWith('/app/assets/')) || p === '/app') p = '/app/index.html';
    if (p.startsWith('/admin') && !p.startsWith('/admin/assets/')) p = '/admin/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => staticServer.listen(PORT, r));
});

test.afterAll(async () => {
  if (apiServer) await new Promise((r) => apiServer.close(r));
  if (staticServer) await new Promise((r) => staticServer.close(r));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page, size = { width: 1280, height: 900 }, user = student) {
  await page.setViewportSize(size);
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try { return await route.fulfill({ response: await route.fetch({ url: apiBase + url.slice(PROD_API.length) }) }); }
      catch (e) { if (/disposed|closed|Target page/i.test(String(e && e.message))) return undefined; throw e; }
    }
    if (url.startsWith(BASE) || /^(blob|data):/.test(url)) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    if (window !== window.top) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1');
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop,#nav-vocab-goal-nudge{display:none!important}';
      document.head.appendChild(st);
    });
  }, [users.signTokenFor(user), JSON.stringify({ _id: String(user._id), id: String(user._id), username: user.username, firstName: user.firstName, lastName: user.lastName, role: user.role, email: user.email, plan: 'premium', planExpiresAt: user.planExpiresAt, createdAt: user.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return errors;
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `wb-${name}.png`), fullPage: true }); };

test('overview: three books, 5 parts each', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-1`);
  await expect(page.locator('#app')).toHaveAttribute('data-course', 'WRITING-1');
  await expect(page.locator('.sk-book')).toHaveCount(3);
  await expect(page.locator('#app details.cx-mod')).toHaveCount(5);
  // the printed book's cover: banner + the three books of the switcher
  const shown = (sel) => page.locator(sel).evaluateAll((els) => els.map((i) => i.complete && i.naturalWidth > 0));
  await expect.poll(() => shown('.cx-hero-cover, .wb-cover')).toEqual([true, true, true, true]);
  await expect(page.locator('.cx-hero-cover')).toHaveAttribute('src', '/img/books/writing-1.webp');
  await shot(page, 'overview');
  await page.locator('.sk-book').nth(2).click();
  await expect(page).toHaveURL(`${BASE}/app/writing-3`);
  await expect(page.locator('#app')).toHaveAttribute('data-course', 'WRITING-3');
  expect(errors).toEqual([]);
});

test('full essay: card → Đề lẻ screen → submit → back to the lesson, sample essay unlocked', async ({ page }) => {
  test.setTimeout(90 * 1000);
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-2?lesson=WR2-L10`);
  await expect(page.locator('#app .ms-step')).toHaveCount(4);
  await expect(page.locator('.wb-task')).toHaveCount(2);
  await expect(page.locator('.wb-locked')).toBeVisible();
  await expect(page.locator('.bk-card.sample')).toHaveCount(0);
  // printed pages: the lesson, every theory card, the essay cards
  await expect(page.locator('.cx-lhead-meta')).toContainText('Sách trang 67–73');
  await expect(page.locator('.t1-th > summary .bk-pg')).toHaveCount(await page.locator('.t1-th').count());
  await expect(page.locator('.wb-task .bk-pg')).toHaveCount(2);
  await expect(page.locator('.wb-task-q .vi').last()).toContainText('Ngày nay mọi người ăn thực phẩm chế biến sẵn');
  await shot(page, 'lesson');
  const question = (await page.locator('.wb-task-q').first().evaluate((q) => q.firstChild.textContent)).trim();
  await page.locator('.wb-task-go').first().click();
  await expect(page).toHaveURL(/\/app\/writing/);
  await expect(page.locator('body')).toContainText(question.slice(0, 60));
  await shot(page, 'writing-screen');
  const box = page.locator('textarea:visible').first();
  await box.fill(Array.from({ length: 260 }, (_, i) => 'word' + i).join(' '));
  await page.locator('button:visible', { hasText: /Nộp/ }).first().click();
  await page.locator('#btn-confirm-submit-practice').click();
  const back = page.locator('#pw-done-course');
  await expect(back).toBeVisible({ timeout: 20000 });
  await shot(page, 'submitted');
  await back.click();
  // the next step is another essay → the lesson page, where its card is
  await expect(page).toHaveURL(/\/app\/writing-2\?lesson=WR2-L10/);
  await expect(page.locator('.wb-task').first()).toContainText('260/250 từ');
  await expect(page.locator('.bk-card.sample').first()).toBeVisible();
  await expect(page.locator('.wb-locked')).toHaveCount(0);
  await expect(page.locator('.wb-task').nth(1)).toHaveClass(/is-next/);
  await shot(page, 'lesson-done');
  // an exercise after the essay opens by itself: WR2-L04 (essay, then homework)
  const l4 = await page.evaluate(() => fetch('https://englishwithdan.onrender.com/api/wt1/lesson/WR2-L04', { headers: { Authorization: 'Bearer ' + localStorage.token } }).then((r) => r.json()));
  const id = /taskId=([a-f0-9]{24})/.exec(((l4.data || l4).lesson.practiceLinks || [])[0].url)[1];
  await require(path.join(BACKEND, 'models', 'WritingAttempt')).create({ userId: student._id, submissionType: 'practice', task2Id: id, wordCount2: 255, submittedAt: new Date() });
  await page.goto(`${BASE}/app/writing-2?lesson=WR2-L04&after=${id}`);
  await expect(page).toHaveURL(/lesson=WR2-L04&ex=WR2-L04-/);
  expect(errors).toEqual([]);
});

test('exercise screens: model essay next to its questions, printed page, choices of a thesis question', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-3?lesson=WR3-L04&ex=WR3-L04-N2`);
  await expect(page.locator('.ce-pass-left')).toContainText('Model essay');
  await expect(page.locator('.cx-task-t .bk-pg')).toContainText(/Sách tr\. \d+/);
  await shot(page, 'exercise-model');
  await page.goto(`${BASE}/app/writing-1?lesson=WR1-PC&ex=WR1-PC-P5`);
  await expect(page.locator('#t1-body')).toContainText('I strongly agree that the working week should be shorter');
  await expect(page.locator('#t1-body')).toContainText('This essay will discuss the advantages and disadvantages of a longer weekend.');
  await shot(page, 'exercise-thesis');
  await page.goto(`${BASE}/app/writing-1?lesson=WR1-L14&ex=WR1-L14-H2`);
  await expect(page.locator('.ce-pass-left')).toContainText('Ideas to help you');
  await shot(page, 'exercise-ideas');
  expect(errors).toEqual([]);
});

test('a lesson counts essays as steps; jump bar, theory tools, next lesson', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-3?lesson=WR3-L04`);
  // 4 exercises + 1 essay
  await expect(page.locator('.cx-lhead-meta')).toContainText('Đã xong 0/5 bước');
  await expect(page.locator('.t1-crumb')).toContainText('Phần 1');
  // the essay in the outline opens in the same tab, like its card
  await expect(page.locator('.ce-st.is-task')).not.toHaveAttribute('target', /./);
  // first open card = the first one that teaches, not last lesson's homework check
  const cards = page.locator('.t1-theory').first().locator('.t1-th');
  await expect(cards.first()).not.toHaveAttribute('open', /.*/);
  await expect(cards.nth(1)).toHaveAttribute('open', /.*/);
  const all = page.locator('.ce-th-all');
  await all.click();
  await expect(all).toHaveText('Thu gọn tất cả');
  await all.click();
  await expect(page.locator('.t1-theory').first().locator('.t1-th[open]')).toHaveCount(0);
  // jump bar: stays under the menu, lands on the block, marks it
  await page.locator('.ce-jump button', { hasText: 'Bài tập' }).click();
  await expect(page.locator('.ce-jump button.is-on')).toContainText('Bài tập');
  await expect.poll(() => page.evaluate(() => {
    const b = document.querySelector('.ce-jump').getBoundingClientRect();
    return Math.round(document.querySelector('.t1-ex-list').getBoundingClientRect().top - b.bottom);
  })).toBe(10);
  await shot(page, 'lesson-jump');
  if (SHOTS) {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await shot(page, 'lesson-dark');
  }
  // third step of five on the exercise screen too, essay segment included
  await page.goto(`${BASE}/app/writing-3?lesson=WR3-L04&ex=WR3-L04-N2`);
  await expect(page.locator('.ce-pos')).toContainText('Bước 2 / 5');
  await expect(page.locator('.cx-seg')).toHaveCount(5);
  await expect(page.locator('a.cx-seg.is-task')).toHaveCount(1);
  expect(await page.evaluate(() => {
    const t = (q) => document.querySelector(q).getBoundingClientRect().top;
    return Math.round(t('.ce-pass-left') - t('#t1-body'));
  })).toBe(0);
  await page.locator('#t1-quit').click();
  await page.locator('.ce-lnav-b.is-next').click();
  await expect(page.locator('.cx-lhead-t')).toContainText('Buổi 5');
  expect(errors).toEqual([]);
});

test('word bank: search with or without accents', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-2?lesson=WR2-PD`);
  const rows = page.locator('.t1-th .bk-tbl tr:visible');
  await page.locator('.ce-th-find').fill('moi truong');
  await expect(page.locator('.ce-th-n')).toContainText('kết quả');
  expect(await rows.count()).toBeGreaterThan(1);
  await shot(page, 'bank-search');
  await page.locator('.ce-th-find').fill('zzzz');
  await expect(page.locator('.ce-th-n')).toHaveText('Không tìm thấy');
  await page.locator('.ce-th-find').fill('');
  await expect(page.locator('.t1-th:visible')).toHaveCount(16);
  expect(errors).toEqual([]);
});

test('lesson and overview load together; no connection → try again in place', async ({ page }) => {
  await wire(page);
  let down = true;
  const asked = [];
  await page.route('**/api/wt1/**', async (route) => {
    const u = route.request().url();
    asked.push(u.includes('/lesson/') ? 'lesson' : u.includes('/overview') ? 'overview' : 'other');
    if (u.includes('/lesson/') && down) return route.abort();
    // a slow overview must not hold the lesson's request back
    if (u.includes('/overview')) await new Promise((r) => setTimeout(r, 1500));
    return route.fallback();
  });
  await page.goto(`${BASE}/app/writing-1?lesson=WR1-L03`);
  await expect.poll(() => asked.slice(0, 2).sort().join()).toBe('lesson,overview');
  await expect(page.locator('.ce-err')).toContainText('Chưa tải được buổi học', { timeout: 10000 });
  await shot(page, 'load-error');
  down = false;
  await page.locator('#ce-err-again').click();
  await expect(page.locator('.cx-lhead-t')).toContainText('Buổi 3');
});

test('admin gives lessons of the books to two classes; each student opens the right lesson', async ({ browser }) => {
  test.setTimeout(90 * 1000);
  const cf = require(path.join(BACKEND, 'tests', 'factories', 'classFactory'));
  const admin = await users.createAdmin();
  const teacher = await users.createTeacher();
  for (const [book, no, pages] of [['2', '03', '17–24'], ['3', '12', '84–91']]) {
    const cls = await cf.createClassGroup({ teacher, name: `Lớp Writing ${book}` });
    const st = await users.createPremiumStudent({ username: `e2e_wb_class${book}` });
    await cf.enrollStudent(cls, st);

    const a = await (await browser.newContext()).newPage();
    const errors = await wire(a, { width: 1280, height: 950 }, admin);
    await a.goto(`${BASE}/admin/classes/${cls._id}?tab=assignments`);
    // the admin "chưa có học phí" reminder opens over every page
    await a.getByRole('button', { name: 'Để sau' }).click({ timeout: 8000 }).catch(() => {});
    await a.getByRole('button', { name: '+ Tạo bài tập' }).click();
    const dlg = a.locator('.modal').last();
    await dlg.getByPlaceholder('Assignment 24/10').fill(`Writing Quyển ${book} buổi ${+no}`);
    await dlg.getByTitle('Loại bài tập — nhóm theo kỹ năng').selectOption('writing_course_lesson');
    await dlg.getByTitle('Lọc theo quyển và unit').selectOption(`Writing Quyển ${book} · Phần ${Math.ceil(+no / 4)}`);
    await expect(dlg.getByRole('button', { name: /Chọn tất cả 4 buổi/ })).toContainText(`Writing Quyển ${book}`);
    const row = dlg.locator('label', { hasText: `Writing Quyển ${book} · Buổi ${+no} —` });
    await expect(row).toContainText(`sách tr. ${pages}`);
    await row.locator('input[type=checkbox]').check();
    await shot(a, `admin-give-${book}`);
    await dlg.getByRole('button', { name: /Giao bài tập/ }).click();
    await expect(a.locator('table')).toContainText(`Writing Quyển ${book} buổi ${+no}`);
    expect(errors).toEqual([]);
    await a.context().close();

    const s = await (await browser.newContext()).newPage();
    const errs = await wire(s, { width: 1280, height: 900 }, st);
    await s.goto(`${BASE}/app/classroom?tab=homework`);
    const hw = s.getByText(`Writing Quyển ${book} buổi ${+no}`).first();
    await expect(hw).toBeVisible({ timeout: 20000 });
    await shot(s, `student-homework-${book}`);
    const link = s.locator(`a[href*="writing-${book}?lesson=WR${book}-L${no}"]`).first();
    if (!(await link.isVisible())) await hw.click();
    // it opens in a new tab, which this page's API routing doesn't reach → same address, same tab
    await s.goto(new URL(await link.getAttribute('href'), s.url()).href);
    await expect(s.locator('.cx-lhead-t')).toContainText(`Buổi ${+no} —`);
    await expect(s.locator('.cx-lhead-meta')).toContainText(`Sách trang ${pages}`);
    expect(errs).toEqual([]);
    await s.context().close();
  }
});

test('phone: every kind of lesson fits the screen', async ({ page }) => {
  test.setTimeout(90 * 1000);
  const errors = await wire(page, { width: 375, height: 800 });
  for (const [n, l] of [[1, ''], [1, 'WR1-L03'], [1, 'WR1-TEST'], [2, 'WR2-PB'], [2, 'WR2-PE'], [3, 'WR3-L12']]) {
    await page.goto(`${BASE}/app/writing-${n}${l ? '?lesson=' + l : ''}`);
    await expect(page.locator(l ? '#app .cx-lhead' : '.sk-book').first()).toBeVisible();
    await page.waitForTimeout(500); // the entrance animation
    await shot(page, 'phone-' + (l || 'overview'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), l).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});
