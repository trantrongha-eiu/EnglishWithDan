// @ts-check
/**
 * The course pages moved to the React app: /app/writing-task1,
 * /app/writing-task2-course, /app/speaking-1|2|3, /app/mindset-0|1|2
 * (pages/Course.jsx + pages/course/engine.js). Runs them against the REAL
 * backend (in-memory MongoDB seeded by the real seed scripts). The old static
 * pages and their ?legacy=1 fallback were retired on 2026-12-04.
 * mindset-passage-page.spec.js covers the Mindset book-order flow.
 *
 * Run: npx playwright test e2e/student-app-course.spec.js --workers=1
 *      (own port 3147, allowed through the backend's FRONTEND_URL)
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
  await run('scripts/seedCourse.js', 'speaking1');
  await run('scripts/seedCourse.js', 'speaking2');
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
    // E2E_NO_CDN=1: no internet here — icons/fonts off instead of a hung "load"
    if (/cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(url)) return process.env.E2E_NO_CDN ? route.abort() : route.continue();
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
  ['speaking-1', 'SPEAKING-1'],
  ['mindset-0', 'MINDSET-0'],
];

test('old links land on the app routes', async ({ page }) => {
  const errors = await wire(page);
  for (const [from, to] of [
    ['/writing-task1.html', '/app/writing-task1'],
    ['/writing-task2-course.html?lesson=T2-L01', '/app/writing-task2-course?lesson=T2-L01'],
    ['/speaking-course.html?lesson=SPK-P1-L01&ex=SPK-P1-L01-E01', '/app/speaking-1'], // the retired one-piece course
    ['/app/speaking-course?lesson=SP2-L01', '/app/speaking-2?lesson=SP2-L01'],
    ['/mindset-0.html', '/app/mindset-0'],
    ['/writing-task1.html?legacy=1', '/app/writing-task1'], // the retired fallback lands in the app too
  ]) {
    await page.goto(BASE + from);
    await expect(page).toHaveURL(BASE + to);
    await expect(page.locator('#app .t1-spinner')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

// 2026-12-04: the course pages are a two-pane layout — the outline (units →
// lessons → the open lesson's steps) on the left, the screen on the right —
// so the old page's pixel boxes no longer apply.
for (const [route, code] of COURSES) {
  test(`${route}: outline on the left, overview + lesson on the right`, async ({ page }) => {
    const errors = await wire(page);
    await page.goto(`${BASE}/app/${route}`);
    const side = page.locator('#ce-side');
    await expect(side.locator('.ce-sl').first()).toBeVisible();
    const now = await overviewSnapshot(page);
    expect(now.course).toBe(code);
    expect(now.hero).toBeTruthy();
    expect(now.progress).toMatch(/\d+\/\d+ buổi/);
    // every lesson of the course is in the outline, once
    const codes = await side.locator('.ce-sl').evaluateAll((els) => els.map((e) => e.dataset.code));
    expect(codes.length).toBeGreaterThan(3);
    expect(new Set(codes).size).toBe(codes.length);
    const first = codes[0];
    // wide screen: one card per unit; the phone list stays hidden
    expect(await page.locator('#ce-main .ce-unit').count()).toBeGreaterThan(0);
    await expect(page.locator('#ce-main .ce-ov-mods')).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter/);
    await shot(page, `${route}-overview`);

    await side.locator(`.ce-sl[data-code="${first}"]`).click();
    await expect(page).toHaveURL(`${BASE}/app/${route}?lesson=${first}`);
    await expect(page.locator('#ce-main .cx-lhead')).toBeVisible();
    const lesson = await lessonSnapshot(page);
    expect(lesson.head).toBeTruthy();
    expect(lesson.cards.length + lesson.steps).toBeGreaterThan(0);
    // the open lesson is marked and lists its steps
    await expect(side.locator('.ce-sl.is-active')).toHaveAttribute('data-code', first);
    expect(await side.locator('.ce-ss .ce-st').count()).toBeGreaterThan(0);
    await shot(page, `${route}-lesson`);
    // a step in the outline opens that exercise on the right
    const firstEx = side.locator('.ce-st[data-act="ex"]').first();
    await firstEx.click();
    await expect(page.locator('#t1-submit')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`lesson=${first}&ex=`));
    await expect(side.locator('.ce-st.is-cur')).toHaveCount(1);
    await shot(page, `${route}-exercise`);
    expect(errors).toEqual([]);
  });
}

test('Back/Forward walk the engine screens; another page and back reopens the course', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-task1`);
  const first = page.locator('#ce-side .ce-sl').first();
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
  await expect(page.locator('#ce-main .pf-hero')).toBeVisible();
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
  await go(page, '/speaking-1');
  await expect(page.locator('#app')).toHaveAttribute('data-course', 'SPEAKING-1');
  await expect(page.locator('#ce-side .ce-sl').first()).toBeVisible();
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

test('a writing exercise keeps its unsent text as a draft: a reload brings it back', async ({ page }) => {
  const errors = await wire(page);
  const ex = builtExercise('writingTask1', 'T1-PLD1-E03');
  const url = `${BASE}/app/writing-task1?lesson=${ex.lessonCode}&ex=${ex.code}`;
  await page.goto(url);
  await expect(page.locator('#t1-submit')).toBeVisible();
  const boxes = page.locator('#t1-body textarea[data-slot]');
  await expect(boxes.first()).toBeVisible();
  await boxes.nth(0).fill('The number of visitors rose sharply.');
  await boxes.nth(1).fill('Sales fell slightly in 2010.');
  await boxes.nth(1).blur();
  await page.reload();
  await expect(boxes.nth(0)).toHaveValue('The number of visitors rose sharply.');
  await expect(boxes.nth(1)).toHaveValue('Sales fell slightly in 2010.');
  await expect(boxes.nth(2)).toHaveValue('');
  // emptied boxes leave no draft behind
  await boxes.nth(0).fill('');
  await boxes.nth(1).fill('');
  await boxes.nth(1).blur();
  await page.reload();
  await expect(boxes.nth(0)).toHaveValue('');
  expect(errors).toEqual([]);
});

// 2026-12-26: only writing text used to survive leaving an exercise halfway
test('unchecked answers of every objective type survive a reload, and go once checked', async ({ page }) => {
  test.setTimeout(180 * 1000);
  const errors = await wire(page);
  const drafts = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ce-ans:')));
  const open = async (route, dir, code) => {
    const ex = builtExercise(dir, code);
    await page.goto(`${BASE}/app/${route}?lesson=${ex.lessonCode}&ex=${ex.code}`);
    await expect(page.locator('#t1-submit')).toBeVisible();
    return ex;
  };
  const again = async () => { await page.reload(); await expect(page.locator('#t1-submit')).toBeVisible(); };

  // word forms: the inputs; a new login token must not lose them
  const wf = await open('writing-task1', 'writingTask1', 'T1-L05-E02');
  const inp = page.locator('#t1-body .t1-input');
  await inp.nth(0).fill('rose');
  await inp.nth(1).fill('increased');
  expect((await drafts())[0]).toContain(String(student._id));
  await again();
  await expect(inp.nth(0)).toHaveValue('rose');
  await expect(inp.nth(1)).toHaveValue('increased');
  await expect(inp.nth(2)).toHaveValue('');
  // emptied again → no draft
  await inp.nth(0).fill(''); await inp.nth(1).fill('');
  expect(await drafts()).toEqual([]);
  // checked → no draft, "Làm lại" starts blank
  await inp.nth(0).fill('rose');
  await page.locator('#t1-submit').click();
  await expect(page.locator('#t1-fb .t1-fb-score')).toBeVisible();
  expect(await drafts()).toEqual([]);
  await page.locator('#t1-retry').click();
  await expect(inp.nth(0)).toHaveValue('');
  expect(wf.items.length).toBeGreaterThan(2);

  // multiple choice
  const mc = await open('writing-task1', 'writingTask1', 'T1-PLD1-E01');
  const radio = page.locator(`input[name="mc-${mc.code}-${mc.items[1].id}"]`).nth(1);
  await radio.check();
  await again();
  await expect(radio).toBeChecked();
  await expect(page.locator('#t1-body input:checked')).toHaveCount(1);

  // groups: tap a chip, then a group
  await open('writing-task1', 'writingTask1', 'T1-L01-E01');
  const chip = page.locator('#t1-cat-pool .t1-chip').first();
  const chipId = await chip.getAttribute('data-item');
  await chip.click();
  await page.locator('.t1-bucket .t1-drop').nth(1).click();
  await again();
  await expect(page.locator('.t1-bucket .t1-drop').nth(1).locator(`.t1-chip[data-item="${chipId}"]`)).toHaveCount(1);
  await page.locator('#t1-reset').click();
  await expect.poll(async () => (await drafts()).filter((k) => k.endsWith('T1-L01-E01'))).toEqual([]);

  // matching (the answer bank is reshuffled at every load)
  await open('writing-task1', 'writingTask1', 'T1-L03-E03');
  const right = await page.locator('#t1-right-pool .t1-chip').first().getAttribute('data-right');
  await page.locator('#t1-right-pool .t1-chip').first().click();
  await page.locator('.t1-match-row .t1-drop').nth(1).click();
  await again();
  await expect(page.locator('.t1-match-row .t1-drop').nth(1).locator('.t1-chip')).toHaveAttribute('data-right', right);

  // word bank gaps
  await open('speaking-1', 'speaking1', 'SP1-L01-V2');
  const word = await page.locator('#t1-gap-pool .t1-chip').first().getAttribute('data-val');
  await page.locator('#t1-gap-pool .t1-chip').first().click();
  await page.locator('.t1-gap-drop').nth(1).click();
  await again();
  await expect(page.locator('.t1-gap-drop').nth(1).locator('.t1-chip')).toHaveAttribute('data-val', word);

  // ordering: drag the first row to the end
  await open('writing-task1', 'writingTask1', 'T1-L05-E04');
  const box = page.locator('.t1-ord').first();
  const toks = () => box.locator('.t1-ord-row').evaluateAll((els) => els.map((e) => e.dataset.tok));
  await box.scrollIntoViewIfNeeded();
  const a = await box.locator('.t1-ord-row').first().boundingBox();
  const z = await box.locator('.t1-ord-row').last().boundingBox();
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(z.x + 20, z.y + z.height - 2, { steps: 8 });
  await page.mouse.up();
  const order = await toks();
  expect((await drafts()).some((k) => k.endsWith('T1-L05-E04'))).toBe(true);
  await again();
  expect(await toks()).toEqual(order);

  // typing drill: carries on after the words already typed
  const st = await open('writing-task1', 'writingTask1', 'T1-PLD1-E02');
  const host = page.locator(`[data-wbw-host="${st.items[0].id}"]`);
  const firstWord = await page.evaluate((id) => {
    const h = document.querySelector(`[data-wbw-host="${id}"]`);
    let s = '';
    const box2 = h.querySelector('.wbwd-input');
    for (let i = 0; i < 40; i++) {
      const p = window.WbwDrill.peek(h);
      if (!p || p.word !== 1) break;
      s += p.next; box2.value += p.next; box2.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return s;
  }, st.items[0].id);
  expect(firstWord).toBeTruthy();
  await expect(host.locator('.wbwd-word.is-done')).toHaveCount(1);
  await again();
  await expect(host.locator('.wbwd-word.is-done')).toHaveCount(1);
  await expect(host.locator('.wbwd-count')).toHaveText(/^1 \//);
  expect(errors).toEqual([]);
});

test('Task 2: own sentences are written freely (no typing drill) and graded', async ({ page }) => {
  const errors = await wire(page);
  const ex = builtExercise('writingTask2', 'T2-L12-E10');
  // no AI here: the offline check (sentence uses the cue) grades own sentences
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = '';
  try {
    await page.goto(`${BASE}/app/writing-task2-course?lesson=${ex.lessonCode}&ex=${ex.code}`);
    await expect(page.locator('#t1-submit')).toBeVisible();
    await expect(page.locator('[data-wbw-host]')).toHaveCount(0);
    const boxes = page.locator('textarea[data-item]');
    await expect(boxes).toHaveCount(10);
    await expect(boxes.first()).toBeVisible();
    await expect(boxes.first()).toHaveAttribute('placeholder', 'Write your own sentence…');
    // 9 good sentences + one that forgets the cue
    for (const [i, it] of ex.items.entries()) {
      await boxes.nth(i).fill(i === 9 ? 'Libraries should stay open longer for students.' : it.sampleAnswers[0].replace(/\.$/, ' every day.'));
    }
    await page.locator('#t1-submit').click();
    await expect(page.locator('#t1-fb .t1-fb-score')).toHaveText('90%');
    await expect(page.locator('#t1-fb')).toContainText('Câu mẫu:');
    await shot(page, 'own-sentences-graded');
    const sub = await model('WT1Submission').findOne({ userId: student._id, exerciseCode: ex.code }).lean();
    expect(sub && sub.score).toBe(90);
  } finally {
    process.env.GEMINI_API_KEY = key;
  }
  expect(errors).toEqual([]);
});

test('a lesson refused for the daily vocab session shows the lock card, not "Lỗi tải buổi học"', async ({ page }) => {
  const errors = await wire(page);
  await page.route('**/api/wt1/lesson/**', (route) => route.fulfill({
    status: 403, contentType: 'application/json',
    body: JSON.stringify({ success: false, code: 'VOCAB_DAILY_REQUIRED', message: 'Hoàn thành phiên học từ vựng hôm nay để mở Reading, Listening, Writing, Speaking và Mock Test.' }),
  }));
  await page.goto(`${BASE}/app/writing-task2-course?lesson=T2-L12`);
  await expect(page.locator('#app .vgate-card')).toContainText('Học từ vựng trước đã nhé!');
  await expect(page.locator('#app .vgate-go')).toHaveAttribute('href', '/app/vocab-daily?go=1');
  await page.locator('#cx-vlock-back').click();
  await expect(page.locator('#app .cx-progress')).toBeVisible();
  await expect(page.locator('#app .vgate-card')).toHaveCount(0);
  await expect(page).not.toHaveURL(/lesson=/);
  expect(errors).toEqual([]);
});

test('Speaking book: switcher, staged steps, suggested answers and homework after the steps', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/speaking-1`);
  await expect(page.locator('.sk-book')).toHaveCount(3);
  await expect(page.locator('.sk-book.is-on')).toContainText('Quyển 1');
  await shot(page, 'speaking-book-overview');
  await page.locator('.sk-book').nth(1).click();
  await expect(page).toHaveURL(`${BASE}/app/speaking-2`);
  await expect(page.locator('#app')).toHaveAttribute('data-course', 'SPEAKING-2');

  await page.goto(`${BASE}/app/speaking-1?lesson=SP1-L03`);
  await expect(page.locator('#app .ms-step')).toHaveCount(7);
  await expect(page.locator('.sk-stage').first()).toContainText('Từ vựng');
  await expect(page.locator('.sk-stage').last()).toContainText('Nói');
  // the exit ticket / homework cards are not mixed into the theory on top
  const theory = page.locator('#app .t1-theory');
  await expect(theory).toHaveCount(2);
  await expect(theory.first()).not.toContainText('Homework');
  await expect(theory.last()).toContainText('Homework');
  const y = async (sel, last) => (last ? page.locator(sel).last() : page.locator(sel).first()).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  expect(await y('.bk-card.upgrade')).toBeLessThan(await y('.t1-ex-list'));
  expect(await y('.bk-card.sample')).toBeGreaterThan(await y('.ms-step', true));
  await expect(page.locator('.ms-vocab .ms-vocab-save')).toBeVisible();
  await shot(page, 'speaking-book-lesson');
  expect(errors).toEqual([]);
});

test('Speaking: the speaking exercise shows the recorder; leaving tears it down', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/speaking-1?lesson=SP1-L01&ex=SP1-L01-S1`);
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
  // open every unit of the outline
  for (const h of await page.locator('#ce-side .ce-sm:not(.is-open) .ce-sm-h').all()) await h.click();
  const locked = page.locator('#ce-side .ce-sl.is-locked').first();
  await locked.scrollIntoViewIfNeeded();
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

test('phone: the outline is a drawer; the overview keeps the full lesson list', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/app/writing-task1`);
  await expect(page.locator('#app .t1-lesson').first()).toBeVisible();
  await expect(page.locator('#ce-main .ce-units')).toBeHidden();
  const side = page.locator('#ce-side');
  const offscreen = async () => side.evaluate((el) => el.getBoundingClientRect().right <= 0);
  expect(await offscreen()).toBe(true);
  await page.locator('#ce-mbar').click();
  await expect.poll(offscreen).toBe(false);
  await shot(page, 'phone-drawer');
  const code = await side.locator('.ce-sl').first().getAttribute('data-code');
  await side.locator('.ce-sl').first().click();
  await expect(page).toHaveURL(new RegExp('lesson=' + code));
  await expect.poll(offscreen).toBe(true);
  await expect(page.locator('#ce-mbar-s')).not.toBeEmpty();
  expect(errors).toEqual([]);
});

test('lessons load ahead: hover prefetches, a lesson seen before shows at once', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${BASE}/app/writing-task1`);
  const side = page.locator('#ce-side');
  const ls = side.locator('.ce-sl:not(.is-locked)');
  await expect(ls.first()).toBeVisible();
  const a = await ls.nth(0).getAttribute('data-code');
  const b = await ls.nth(1).getAttribute('data-code');
  // hovering b fetches it before the click
  const req = page.waitForRequest((r) => r.url().includes('/wt1/lesson/' + b));
  await ls.nth(1).hover();
  await req;
  await ls.nth(0).click();
  await expect(page.locator('#ce-main .cx-lhead')).toContainText(await ls.nth(0).locator('.ce-sl-t').innerText());
  await side.locator(`.ce-sl[data-code="${b}"]`).click();
  await expect(page.locator('#ce-main .cx-lhead')).toBeVisible();
  // back to a: no loading skeleton, straight from the cache
  await side.locator(`.ce-sl[data-code="${a}"]`).click();
  expect(await page.locator('#ce-main .ce-skel').count()).toBe(0);
  await expect(page).toHaveURL(new RegExp('lesson=' + a));
  expect(errors).toEqual([]);
});

test('word bank: tap a word then a blank; the bank stays below the menu bar', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  const ex = builtExercise('speaking1', 'SP1-L01-V2');
  await page.goto(`${BASE}/app/speaking-1?lesson=${ex.lessonCode}&ex=${ex.code}`);
  const pool = page.locator('#t1-gap-pool');
  await expect(pool.locator('.t1-chip').first()).toBeVisible();
  // the blank sits inside the sentence, not on a line of its own
  expect(await page.locator('.t1-gap-drop').first().evaluate((el) => getComputedStyle(el).display)).toBe('inline-flex');
  // tap-to-place, every blank
  for (const it of ex.items) {
    const word = it.blanks[0].accept[0];
    await pool.locator('.t1-chip').filter({ hasText: new RegExp('^' + word + '$') }).first().click();
    await expect(page.locator('.t1-chip.is-picked')).toHaveCount(1);
    await page.locator(`.t1-gap-drop[data-item="${it.id}"]`).click();
  }
  await expect(page.locator('.t1-gap-drop .t1-chip')).toHaveCount(ex.items.length);
  await shot(page, 'gap-bank-tapped');
  // sticky: scrolled down, the bank is still on screen under the fixed menu
  await page.locator('#t1-reset').click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const top = await pool.evaluate((el) => el.getBoundingClientRect().top);
  const nav = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height')) || 64);
  expect(top).toBeGreaterThanOrEqual(nav);
  await page.locator('#t1-submit').click();
  await expect(page.locator('#t1-fb')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a graded full essay must be rewritten before the next one (lock card → rewrite form → unlocked)', async ({ page }) => {
  const errors = await wire(page);
  const Sub = model('WT1Submission');
  // the rewrite is AI-graded: keep this run off the real Gemini quota
  const grading = require(path.join(BACKEND, 'services', 'wt1GradingService'));
  const realGrade = grading.gradeWritingAI;
  grading.gradeWritingAI = async () => ({ model: 'stub', bandEstimate: 6.5, scores: { taskAchievement: 7, coherence: 6, lexical: 6.5, grammar: 6 }, feedbackVi: 'Tốt hơn bài cũ', corrections: [] });
  const sub = await Sub.create({
    userId: student._id, exerciseCode: 'T1-L09-E07', lessonCode: 'T1-L09', attempt: 1, status: 'submitted',
    responses: ['The graph shows fast food consumption in the UK.'], awaitingTeacher: true,
    aiFeedback: { bandEstimate: 5.5, scores: { taskAchievement: 5.5 }, feedbackVi: 'Cần sửa thì của động từ.' },
    teacherReview: { band: 5.5, note: 'Viết lại phần overview cho rõ.', reviewerName: 'GV', reviewedAt: new Date() },
  });
  try {
    // another full essay → the lock card, no submit button
    await page.goto(`${BASE}/app/writing-task1?lesson=T1-L09&ex=T1-L09-E13`);
    await expect(page.locator('.ce-rw-lock')).toContainText('Viết lại bài cũ trước đã');
    await expect(page.locator('#t1-submit')).toHaveCount(0);
    await shot(page, 'rewrite-lock');
    // → the essay to rewrite: old essay + teacher comment above the box
    await page.locator('.ce-rw-go').first().click();
    await expect(page).toHaveURL(/ex=T1-L09-E07/);
    await expect(page.locator('#t1-rw-ta')).toBeVisible();
    await expect(page.locator('#ce-rw-review')).toContainText('Viết lại phần overview cho rõ.');
    await page.locator('#t1-rw-submit').click(); // empty → refused on the page
    await expect(page.locator('#t1-fb')).toBeHidden();
    await page.locator('#t1-rw-ta').fill(Array.from({ length: 160 }, (_, i) => 'word' + i).join(' '));
    await expect(page.locator('#t1-wcmeter')).toHaveClass(/ok/);
    await shot(page, 'rewrite-form');
    await page.locator('#t1-rw-submit').click();
    await expect(page.locator('#t1-fb')).toContainText('Đã nộp bài viết lại');
    await expect(page.locator('#t1-fb')).toContainText('Band 6.5');
    await expect(page.locator('#t1-fb')).toContainText('Bạn đã có thể làm bài viết hoàn chỉnh mới');
    expect((await Sub.findById(sub._id).lean()).rewrite).toMatchObject({ done: true, wordCount: 160 });
    // the next full essay is open again
    await page.goto(`${BASE}/app/writing-task1?lesson=T1-L09&ex=T1-L09-E13`);
    await expect(page.locator('#t1-essay')).toBeVisible();
    await expect(page.locator('.ce-rw-lock')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    grading.gradeWritingAI = realGrade;
    await Sub.deleteOne({ _id: sub._id });
  }
});
