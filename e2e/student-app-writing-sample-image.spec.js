// @ts-check
/**
 * Writing practice → "Bài mẫu từ Daniel": admin/teacher get "Copy ảnh" /
 * "Tải ảnh" (the prompt + colour legend + highlighted paragraphs as one PNG,
 * to post in a class group); students don't see the buttons.
 *
 * Run: npx playwright test e2e/student-app-writing-sample-image.spec.js --workers=1
 *      (own port 3146; E2E_SHOTS=<dir> also saves the generated image)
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

let mongod, apiServer, staticServer, apiBase, teacher, student, task;

const INTRO = 'In recent decades, the issue of air pollution in cities has attracted increasing public attention. '
  + 'While some people believe that international car-free days are an effective way to reduce pollution, others think there are better ways to tackle the problem. '
  + 'This essay will discuss both views before explaining why I favour long-term structural measures.';
const BODY = 'There are several convincing reasons why some people support car-free days. '
  + 'One major reason for this view is that they raise public awareness in a memorable way. '
  + 'For one day, residents experience quieter, cleaner streets and see that a city can function without private cars, which can build support for lasting change. '
  + 'Furthermore, another important factor to consider is that such events are cheap and simple to organise. '
  + 'Bogotá’s weekly Ciclovía attracts over a million cyclists and walkers.';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('writing_sample_image_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE;
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  teacher = await users.createTeacher({ username: 'e2e_sample_teacher' });
  student = await users.createPremiumStudent({ username: 'e2e_sample_student' });

  const sentences = (t) => t.split(/(?<=\.)\s+/);
  const [h, t1, t2] = sentences(INTRO);
  const [tp, i1, s1, i2, s2] = sentences(BODY);
  task = await model('WritingTask2').create({
    prompt: 'Some people think international car-free days are an effective way to reduce air pollution. Others believe there are better ways to tackle this issue. Discuss both views and give your own opinion.',
    essayType: 'type02', isActive: true,
    sampleSections: [
      { title: 'Introduction', content: INTRO, highlights: [{ role: 'hook', text: h }, { role: 'hook', text: t1 }, { role: 'thesis', text: t2 }] },
      { title: 'Body Paragraph 1', content: BODY, highlights: [
        { role: 'topic', text: tp }, { role: 'idea1', text: i1 }, { role: 'support1', text: s1 }, { role: 'idea2', text: i2 }, { role: 'support2', text: s2 },
      ] },
    ],
  });

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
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

async function wire(page, user) {
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  await page.setViewportSize({ width: 1400, height: 900 });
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
    localStorage.setItem('ews_onboarding_tour_v1_writing.html', '1');
    // Students/teachers who hid the colours still get them in the image
    localStorage.setItem('t2hl:off', '1');
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop{display:none!important}';
      document.head.appendChild(st);
    });
  }, [users.signTokenFor(user), JSON.stringify({ _id: String(user._id), id: String(user._id), username: user.username, role: user.role, email: user.email, plan: user.plan || 'free', createdAt: user.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function openSample(page) {
  await page.goto(`${BASE}/app/writing?taskType=2`);
  await page.locator(`.wt-task-card[data-id="${task._id}"] .wt-task-card-btn`).click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-practice-write')).toBeVisible();
  await page.locator('.pw-sample-toggle').click();
  await expect(page.locator('#pw-sample-panel')).toContainText('car-free days');
}

test('student: no image buttons on the sample', async ({ page }) => {
  const errors = await wire(page, student);
  await openSample(page);
  await expect(page.locator('#pw-sample-panel .t2hl-legend')).toBeVisible();
  await expect(page.locator('.pw-sample-staff')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('teacher: "Tải ảnh" saves the highlighted sample, "Copy ảnh" puts a PNG on the clipboard', async ({ page, context, browserName }) => {
  const errors = await wire(page, teacher);
  await openSample(page);
  const bar = page.locator('.pw-sample-staff');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Chỉ admin / giáo viên thấy');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'sample-staff-bar.png') });

  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    bar.locator('button', { hasText: 'Tải ảnh' }).click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/^bai-mau-task2-.*\.png$/);
  const file = await dl.path();
  const png = fs.readFileSync(file);
  expect(png.slice(1, 4).toString()).toBe('PNG');
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  expect(w).toBe(1800); // 900px box at pixelRatio 2
  expect(h).toBeGreaterThan(800);
  if (SHOTS) fs.copyFileSync(file, path.join(SHOTS, 'sample-image.png'));

  // The PNG really carries the colours: decode it in the page and look for
  // the hook (violet) and idea 1 (rose) tints.
  const tints = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const near = (r, gg, b) => { for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - r) < 4 && Math.abs(d[i + 1] - gg) < 4 && Math.abs(d[i + 2] - b) < 4) return true; return false; };
    return { hook: near(0xed, 0xe9, 0xfe), idea1: near(0xff, 0xe4, 0xe6), topic: near(0xdb, 0xea, 0xfe) };
  }, png.toString('base64'));
  expect(tints).toEqual({ hook: true, idea1: true, topic: true });

  // The page itself keeps the user's "Ẩn đánh dấu" choice
  await expect(page.locator('#pw-sample-panel')).toHaveClass(/t2hl-off/);

  if (browserName === 'chromium') {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
    await bar.locator('button', { hasText: 'Copy ảnh' }).click();
    await expect(bar).toContainText('Đã copy');
    const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((it) => it.types));
    expect(types).toContain('image/png');
  }
  await expect(page.locator('.pw-sample-shot')).toHaveCount(0); // off-screen box removed
  expect(errors).toEqual([]);
});
