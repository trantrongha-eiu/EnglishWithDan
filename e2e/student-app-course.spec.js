// @ts-check
/**
 * The course pages moved to the React app: /app/writing-task1,
 * /app/writing-task2-course, /app/speaking-course, /app/mindset-0|1|2
 * (pages/Course.jsx + pages/course/engine.js). Runs them against the REAL
 * backend (in-memory MongoDB seeded by the real seed scripts) and compares
 * them with the old static pages (?legacy=1) where both show the same thing.
 * mindset-passage-page.spec.js covers the Mindset book-order flow.
 *
 * Run: npx playwright test e2e/student-app-course.spec.js --workers=1
 *      (own port 3147, allowed through the backend's FRONTEND_URL)
 *      E2E_SHOTS=<dir> also saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = Number(process.env.E2E_PORT || 3147);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));

// The authored exercise (scripts/data/<dir>)
function builtExercise(dir, code) {
  const d = path.join(BACKEND, 'scripts', 'data', dir);
  for (const f of fs.readdirSync(d).filter((x) => /^exercises/.test(x))) {
    const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
    const e = (j.exercises || j).find((x) => x.code === code);
    if (e) return e;
  }
  throw new Error('no exercise ' + code);
}

let mongod, apiServer, staticServer, apiBase, student, token;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(300 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_course_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin

  const env = { ...process.env, MONGO_URI: uri };
  // async: a blocked event loop stops draining mongod's log pipe, and mongod stalls
  const run = (...args) => new Promise((resolve, reject) => {
    execFile(process.execPath, args, { cwd: BACKEND, env, maxBuffer: 64 * 1024 * 1024 }, (err, _out, errOut) => (err ? reject(new Error(errOut || err.message)) : resolve()));
  });
  await run('scripts/seedCourse.js', 't1');
  await run('scripts/seedCourse.js', 't2');
  await run('scripts/seedCourse.js', 'speaking');
  await run('scripts/seedMindsetMedia.js', 'mindset0');
  await run('scripts/seedCourse.js', 'mindset0');

  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_course_student' });
  token = users.signTokenFor(student);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // Render rewrites /app/* to the React app's index.html
    if ((p.startsWith('/app/') && !p.startsWith('/app/assets/')) || p === '/app') p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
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
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop,#nav-vocab-goal-nudge{display:none!important}';
      document.head.appendChild(st);
    });
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', planExpiresAt: student.planExpiresAt, createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return errors;
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `course-${name}.png`), fullPage: true }); };
const go = async (page, route) => {
  await page.waitForFunction(() => typeof window.ewsNavigate === 'function');
  return page.evaluate((r) => window.ewsNavigate(r), route);
};
async function box(page, sel) {
  await page.evaluate(async () => { await document.fonts.ready; });
  const at = () => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y + window.scrollY), Math.round(r.width), Math.round(r.height)]; });
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const cur = await at();
    if (prev && cur.join() === prev.join()) return cur;
    prev = cur;
    await page.waitForTimeout(150);
  }
  return prev;
}
const text = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const overviewSnapshot = (page) => page.evaluate(() => {
  const t = (el) => (el ? el.innerText : '').replace(/\s+/g, ' ').trim();
  return {
    course: document.getElementById('app').dataset.course,
    hero: t(document.querySelector('#app .pf-hero')),
    progress: t(document.querySelector('#app .cx-progress')),
    modules: [...document.querySelectorAll('#app details.cx-mod')].map((d) => [d.open, t(d.querySelector('summary'))]),
    lessons: [...document.querySelectorAll('#app .t1-lesson')].map((l) => t(l)),
  };
});
const lessonSnapshot = (page) => page.evaluate(() => {
  const t = (el) => (el ? el.innerText : '').replace(/\s+/g, ' ').trim();
  return {
    head: t(document.querySelector('#app .cx-lhead')),
    objectives: document.querySelectorAll('#app .t1-objs li').length,
    theory: [...document.querySelectorAll('#app .t1-theory details')].map((d) => t(d.querySelector('summary'))),
    cards: [...document.querySelectorAll('#app .t1-ex-card')].map((c) => t(c)),
    steps: document.querySelectorAll('#app .ms-step').length,
  };
});

const COURSES = [
  ['writing-task1', 'IELTS-W-T1'],
  ['writing-task2-course', 'IELTS-W-T2'],
  ['speaking-course', 'IELTS-SPEAKING'],
  ['mindset-0', 'MINDSET-0'],
];

test('old links land on the app routes', async ({ page }) => {
  const errors = await wire(page);
  for (const [from, to] of [
    ['/writing-task1.html', '/app/writing-task1'],
    ['/writing-task2-course.html?lesson=T2-L01', '/app/writing-task2-course?lesson=T2-L01'],
    ['/speaking-course.html?lesson=SPK-P1-L01&ex=SPK-P1-L01-E01', '/app/speaking-course?lesson=SPK-P1-L01&ex=SPK-P1-L01-E01'],
    ['/mindset-0.html', '/app/mindset-0'],
  ]) {
    await page.goto(BASE + from);
    await expect(page).toHaveURL(BASE + to);
    await expect(page.locator('#app .t1-spinner')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

for (const [route, code] of COURSES) {
  test(`${route}: overview + first lesson match the old page`, async ({ page }) => {
    const errors = await wire(page);
    await page.goto(`${BASE}/${route}.html?legacy=1`);
    await expect(page.locator('#app .t1-lesson').first()).toBeVisible();
    const old = await overviewSnapshot(page);
    const oldHero = await box(page, '#app .pf-hero');
    const oldLesson = await box(page, '#app .t1-lesson');
    const first = await page.locator('#app .t1-lesson').first().getAttribute('data-code');

    await page.goto(`${BASE}/app/${route}`);
    await expect(page.locator('#app .t1-lesson').first()).toBeVisible();
    const now = await overviewSnapshot(page);
    expect(now.course).toBe(code);
    expect(now).toEqual(old);
    expect(await box(page, '#app .pf-hero')).toEqual(oldHero);
    expect(await box(page, '#app .t1-lesson')).toEqual(oldLesson);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter/);
    await shot(page, `${route}-overview`);

    await page.goto(`${BASE}/${route}.html?legacy=1&lesson=${first}`);
    await expect(page.locator('#app .cx-lhead')).toBeVisible();
    const oldL = await lessonSnapshot(page);
    const oldHead = await box(page, '#app .cx-lhead');
    const oldCard = await box(page, '#app .t1-ex-card');
    await page.goto(`${BASE}/app/${route}?lesson=${first}`);
    await expect(page.locator('#app .cx-lhead')).toBeVisible();
    expect(await lessonSnapshot(page)).toEqual(oldL);
    expect(await box(page, '#app .cx-lhead')).toEqual(oldHead);
    expect(await box(page, '#app .t1-ex-card')).toEqual(oldCard);
    await shot(page, `${route}-lesson`);
    expect(errors).toEqual([]);
  });
}

test('Back/Forward walk the engine screens; another page and back reopens the course', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-task1`);
  const first = page.locator('#app .t1-lesson').first();
  const lesson = await first.getAttribute('data-code');
  await first.click();
  await expect(page).toHaveURL(`${BASE}/app/writing-task1?lesson=${lesson}`);
  await expect(page.locator('#app .cx-lhead')).toBeVisible();
  const ex = await page.locator('#app .t1-ex-card').first().getAttribute('data-code');
  await page.locator('#app .t1-ex-card').first().click();
  await expect(page).toHaveURL(`${BASE}/app/writing-task1?lesson=${lesson}&ex=${ex}`);
  await expect(page.locator('#t1-submit')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/app/writing-task1?lesson=${lesson}`);
  await expect(page.locator('#app .cx-lhead')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/app/writing-task1`);
  await expect(page.locator('#app .t1-lesson').first()).toBeVisible();
  await page.goForward();
  await expect(page.locator('#app .cx-lhead')).toBeVisible();

  // Another app page: the course's listeners and globals are gone with it
  await go(page, '/shop');
  await expect(page).toHaveURL(`${BASE}/app/shop`);
  await expect(page.locator('#app')).toHaveCount(0);
  expect(await page.evaluate(() => typeof window._ceToggleHl)).toBe('undefined');
  expect(await page.evaluate(() => document.body.classList.contains('ce-app'))).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(`${BASE}/app/writing-task1?lesson=${lesson}`);
  await expect(page.locator('#app .cx-lhead')).toBeVisible();

  // The menu's other course: a fresh page of that course
  await go(page, '/speaking-course');
  await expect(page.locator('#app')).toHaveAttribute('data-course', 'IELTS-SPEAKING');
  await expect(page.locator('#app .t1-lesson').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Task 1: an mcq exercise is graded and saved', async ({ page }) => {
  const errors = await wire(page);
  const ex = builtExercise('writingTask1', 'T1-PLD1-E01');
  await page.goto(`${BASE}/app/writing-task1?lesson=${ex.lessonCode}&ex=${ex.code}`);
  await expect(page.locator('#t1-submit')).toBeVisible();
  for (const it of ex.items) await page.locator(`input[name="mc-${ex.code}-${it.id}"][value="${it.answer}"]`).check();
  await page.locator('#t1-submit').click();
  await expect(page.locator('#t1-fb .t1-fb-score')).toHaveText('100%');
  await shot(page, 'mcq-graded');
  const sub = await model('WT1Submission').findOne({ userId: student._id, exerciseCode: ex.code }).lean();
  expect(sub && sub.score).toBe(100);
  // "Bài tiếp theo" moves on inside the lesson (URL follows)
  await page.locator('#t1-next').click();
  await expect(page).toHaveURL(new RegExp(`lesson=${ex.lessonCode}&ex=(?!${ex.code})`));
  expect(errors).toEqual([]);
});

test('Speaking: the speaking exercise shows the recorder; leaving tears it down', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/speaking-course?lesson=SPK-P1-L01&ex=SPK-P1-L01-E05`);
  await expect(page.locator('#sc-mic')).toBeVisible();
  await expect(page.locator('#t1-submit')).toContainText('AI chấm');
  await shot(page, 'speaking-recorder');
  await go(page, '/dashboard');
  await expect(page.locator('#sc-mic')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a locked lesson opens the unlock-code box', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-task1`);
  await page.getByText('Mở tất cả').click();
  const locked = page.locator('#app .t1-lesson.is-locked').first();
  await expect(locked).toBeVisible();
  await locked.click();
  await expect(page.locator('#t1-code-modal')).toBeVisible();
  await expect(page.locator('#t1-code-modal')).toHaveClass(/t1-hist-modal/);
  await page.locator('#t1-code-submit').click();
  await expect(page.locator('#t1-code-msg')).toHaveText('Nhập mã trước đã.');
  await page.locator('#t1-code-close-btn').click();
  await expect(page.locator('#t1-code-modal')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Lịch sử luyện tập opens over the course', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-task1`);
  await page.locator('#t1-course-hist').click();
  await expect(page.locator('.wh-modal')).toBeVisible();
  await expect(page.locator('#wh-body')).toContainText(/T1-PLD1|D\.6|Chưa có|lần/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.wh-modal')).toBeHidden();
  expect(text(await page.locator('#app .pf-hero h2').innerText())).toContain('Task 1 Writing');
  expect(errors).toEqual([]);
});
