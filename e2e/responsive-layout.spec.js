// @ts-check
/**
 * Phone / tablet layout of every student page and every public page, against
 * the REAL backend (in-memory MongoDB, a premium student): at 375 px (phone),
 * 768 px (tablet portrait) and 1024 px (tablet landscape) no page may scroll
 * sideways, and nothing visible may stick out past the screen's right edge.
 *
 * Run: npm run test:e2e -- responsive-layout
 *      E2E_RESPONSIVE_REPORT=<dir> also writes screenshots + a JSON report
 *      (overflowing elements, small tap targets, inputs that make iOS zoom).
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
const PORT = 3000;
const BASE = `http://localhost:${PORT}`;
const REPORT = process.env.E2E_RESPONSIVE_REPORT || '';

const VIEWPORTS = [
  { name: 'phone', width: 375, height: 740, mobile: true },
  { name: 'tablet', width: 768, height: 1024, mobile: true },
  { name: 'tablet-land', width: 1024, height: 768, mobile: true },
  { name: 'desktop', width: 1280, height: 800, mobile: false },
];

const APP_PAGES = [
  'dashboard', 'vocab-daily', 'classroom', 'leaderboard', 'shop', 'inbox', 'profile', 'tuition',
  'review-history', 'dictation', 'shadowing', 'essential-grammar', 'writing-practice', 'task1-practice',
  'speaking-part2', 'task2-template', 'task2-practice', 'affiliate', 'vocab-battle',
  'reading-listening-strategy', 'task2-foundations', 'reading', 'listening', 'writing', 'speaking',
  'mock-test', 'writing-task1', 'writing-task2-course', 'writing-1', 'speaking-1', 'mindset-0', 'lo-trinh',
].map((p) => `/app/${p}`);
// With content: the lists filled, and the exam screens themselves (filled in
// beforeAll once the ids exist)
const EXAM_PAGES = [];
const SITE_PAGES = ['/index.html', '/about.html', '/courses.html', '/contact.html', '/de-thi-ielts.html', '/login.html', '/register.html'];

// 30 s of silence for the Listening exam (8 kHz mono 8-bit PCM)
const WAV = (() => {
  const n = 8000 * 30;
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
})();
const AUDIO = `${BASE}/e2e-audio.wav`;

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, student, token;
const report = [];


test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('responsive_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  await breq('mongoose').connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_responsive' });
  token = users.signTokenFor(student);
  // Real exam content (the same banks the reading / listening specs use)
  const model = (name) => require(path.join(BACKEND, 'models', name));
  const bank = (f) => require(path.join(BACKEND, 'scripts', 'data', 'miniIeltsReading', f));
  const b10 = bank('batch10.json'); const b11 = bank('batch11.json');
  const passages = await model('Passage').create([b10[3].doc, b10[6].doc, b11[0].doc, b10[9].doc].map((d) => ({ ...d, isActive: true })));
  await model('ReadingTest').create({ name: 'Quýt 99 - Test 1', seriesName: 'Quýt 99', testNumber: 1, isActive: true, passageIds: passages.slice(0, 3).map((x) => x._id) });
  const FIX = require('./fixtures/listening-sections.json');
  await model('ListeningTest').create({ name: 'Vol 99 - Test 5', seriesName: 'Vol 99', testNumber: 5, isActive: true, audioUrl: AUDIO, audioDuration: 30, sections: FIX.test.map((x) => ({ ...x, audioUrl: '' })) });
  const sections = await model('ListeningSection').create(FIX.test.map((x) => ({ ...x, isActive: true, audioUrl: AUDIO, audioDuration: 30 })));
  EXAM_PAGES.push(
    `/app/reading?passageId=${passages[1]._id}&exam=practice`,
    `/app/reading?passageId=${passages[2]._id}&exam=practice`,
    `/app/listening?sectionId=${sections[0]._id}&exam=practice`,
    `/app/listening?sectionId=${sections[2]._id}&exam=practice`,
  );
  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/e2e-audio.wav') { res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': WAV.length }); res.end(WAV); return; }
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/') && !/\.html$/.test(p)) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' })[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => staticServer.listen(PORT, r));
  if (REPORT) fs.mkdirSync(REPORT, { recursive: true });
});

test.afterAll(async () => {
  if (REPORT) fs.writeFileSync(path.join(REPORT, 'report.json'), JSON.stringify(report, null, 1));
  await new Promise((r) => (apiServer ? apiServer.close(r) : r()));
  await new Promise((r) => (staticServer ? staticServer.close(r) : r()));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page, signedIn) {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try {
        const resp = await route.fetch({ url: apiBase + url.slice(PROD_API.length) });
        return await route.fulfill({ response: resp });
      } catch (e) {
        if (/disposed|closed|Target page/i.test(String(e && e.message))) return undefined;
        return route.abort().catch(() => {}); // a dropped local API call is not a layout bug

      }
    }
    if (url.startsWith(BASE) || url.startsWith('blob:') || url.startsWith('data:')) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u, s]) => {
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_tour_done', '1');
    localStorage.setItem('ews_onboarding_tour_v2_reading.html', '1');
    localStorage.setItem('ews_onboarding_tour_v2_listening.html', '1');
    if (!s) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt, loginCount: 9 }), signedIn]);
}

// What sticks out past the right edge, what is too small to tap, which inputs
// zoom iOS Safari on focus (font-size < 16px).
function measure() {
  const vw = document.documentElement.clientWidth;
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // An element inside a horizontal scroller is fine: only its scroller counts
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return true;
      if (s.position === 'fixed' && p.getBoundingClientRect().right <= vw + 1) return false;
    }
    return false;
  };
  const name = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') + (typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : '');
  const over = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 && r.left < vw && !clipped(el)) {
      // Only the outermost offender: skip it when its parent sticks out too
      const pr = el.parentElement && el.parentElement.getBoundingClientRect();
      if (pr && pr.right > vw + 1 && el.parentElement !== document.body) continue;
      over.push(`${name(el)} right=${Math.round(r.right)} w=${Math.round(r.width)}`);
    }
  }
  const small = [];
  for (const el of document.querySelectorAll('button, a[href], [role=button], input[type=checkbox], input[type=radio], select')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.top > innerHeight * 3) continue;
    if ((r.width < 32 || r.height < 32) && !(el.closest('p, li, td') && el.tagName === 'A')) small.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}"`);
  }
  const zoom = [];
  for (const el of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, select')) {
    if (!visible(el)) continue;
    if (parseFloat(getComputedStyle(el).fontSize) < 16) zoom.push(`${name(el)} ${getComputedStyle(el).fontSize}`);
  }
  return {
    scrollWidth: document.documentElement.scrollWidth, vw,
    overflow: over.slice(0, 15), small: small.slice(0, 25), smallCount: small.length, zoom: zoom.slice(0, 10),
  };
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} ${vp.width}px`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });
    const pages = [...APP_PAGES, ...SITE_PAGES, ...[0, 1, 2, 3].map((i) => ({ exam: i }))];
    for (const entry of pages) {
      const title = typeof entry === 'string' ? entry : `exam screen ${entry.exam + 1}`;
      test(title, async ({ page }) => {
        const url = typeof entry === 'string' ? entry : EXAM_PAGES[entry.exam];
        const signedIn = url.startsWith('/app/');
        await wire(page, signedIn);
        await page.goto(BASE + url);
        await page.waitForLoadState('networkidle').catch(() => {});
        await page.waitForTimeout(600);
        // A Listening section asks "Chọn chế độ" first: Luyện tập
        const practice = page.locator('#ews-ms-practice-btn');
        if (await practice.isVisible().catch(() => false)) { await practice.click(); await page.waitForTimeout(800); }
        // Popups that greet the student (tour, reminders) are not the page
        await page.evaluate(() => {
          document.querySelectorAll('.modal-overlay:not(.hidden), .ews-tour').forEach((m) => m.remove());
          const lp = document.getElementById('lp-overlay');
          if (lp) lp.classList.remove('open');
        }).catch(() => {});
        const m = await page.evaluate(measure);
        report.push({ viewport: vp.name, url, ...m });
        if (REPORT) await page.screenshot({ path: path.join(REPORT, `${vp.name}__${title.replace(/[/.?&=]/g, '_')}.png`) });
        expect.soft(m.overflow, `${url} sticks out at ${vp.width}px`).toEqual([]);
        expect(m.scrollWidth, `${url} scrolls sideways at ${vp.width}px`).toBeLessThanOrEqual(m.vw + 1);
      });
    }
  });
}

// Phones + tablets get the bottom tab bar (js/nav.js); a tab opens its skill's
// menu as a sheet; desktop keeps the top dropdowns only.
test.describe('bottom tab bar', () => {
  test.use({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  test('phone: 5 skills, a tab opens its menu, a link goes there', async ({ page }) => {
    await wire(page, true);
    await page.goto(BASE + '/app/classroom');
    await page.evaluate(() => { const lp = document.getElementById('lp-overlay'); if (lp) lp.classList.remove('open'); });
    const bar = page.locator('#ewsTabbar');
    await expect(bar).toBeVisible();
    await expect(bar.locator('.ews-tab')).toHaveText([/Từ vựng/, /Reading/, /Listening/, /Writing/, /Speaking/]);
    // Page content ends above the bar
    const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));
    expect(pad).toBeGreaterThanOrEqual(60);
    await bar.locator('.ews-tab').nth(1).click();
    const sheet = page.locator('#ewsTabSheet');
    await expect(sheet).toHaveClass(/open/);
    await expect(sheet.locator('h3')).toContainText('Reading');
    await expect(sheet.locator('.ews-ts-item', { hasText: 'Bài lẻ' })).toBeVisible();
    if (REPORT) await page.screenshot({ path: path.join(REPORT, 'tabsheet-phone.png') });
    await sheet.locator('.ews-ts-item', { hasText: 'Bài lẻ' }).click();
    await expect(page).toHaveURL(/\/app\/reading\?mode=single/);
    await expect(sheet).not.toHaveClass(/open/);
    await expect(bar.locator('.ews-tab').nth(1)).toHaveClass(/active/);
    // Escape closes it too
    await bar.locator('.ews-tab').nth(3).click();
    await expect(sheet).toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(sheet).not.toHaveClass(/open/);
    // Exam mode (hideTopNav) takes the bar away; showTopNav brings it back
    await page.evaluate(() => window.hideTopNav());
    await expect(bar).toBeHidden();
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom))).toBe(0);
    await page.evaluate(() => window.showTopNav());
    await expect(bar).toBeVisible();
  });
  // iPhone report 2026-12-19: the bar sat over the "Sổ từ" button, so the
  // notebooks could not be opened; "Sổ từ vựng" in the sheet now opens them too.
  test('phone: notebooks open above the bar and from the "Sổ từ vựng" tile', async ({ page }) => {
    await wire(page, true);
    await page.goto(BASE + '/app/dashboard');
    // the goal nudge of a new student can open after any one-off close: keep it out
    await page.addStyleTag({ content: '#lp-overlay{display:none!important}' });
    const btn = page.locator('.dash-mobile-books-btn');
    await expect(btn).toBeVisible();
    const b = await btn.boundingBox();
    const barTop = (await page.locator('#ewsTabbar').boundingBox()).y;
    expect(b.y + b.height).toBeLessThanOrEqual(barTop);
    const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.dash-mobile-books-btn'), [b.x + b.width / 2, b.y + b.height / 2]);
    expect(hit, '"Sổ từ" is the element under a tap').toBe(true);
    await btn.click();
    const drawer = page.locator('#vocabSidebar.mobile-open');
    await expect(drawer).toBeVisible();
    await page.locator('.mobile-nav-overlay').click({ position: { x: 360, y: 300 } });
    await expect(drawer).toHaveCount(0);
    await page.locator('#ewsTabbar .ews-tab').nth(0).click();
    await page.locator('#ewsTabSheet .ews-ts-item', { hasText: 'Sổ từ vựng' }).click();
    await expect(drawer).toBeVisible();
  });
  test('desktop: no tab bar', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await wire(page, true);
    await page.goto(BASE + '/app/classroom');
    await expect(page.locator('#globalTopNav .nav-links')).toBeVisible();
    await expect(page.locator('#ewsTabbar')).toBeHidden();
    await ctx.close();
  });
  test('tablet: the sheet is a centred card', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await wire(page, true);
    await page.goto(BASE + '/app/classroom');
    await page.evaluate(() => { const lp = document.getElementById('lp-overlay'); if (lp) lp.classList.remove('open'); });
    await page.locator('#ewsTabbar .ews-tab').nth(3).click();
    const panel = page.locator('#ewsTabSheet .ews-ts-panel');
    await expect(page.locator('#ewsTabSheet')).toHaveClass(/open/);
    await page.waitForTimeout(350);
    const box = await panel.boundingBox();
    expect(Math.abs(box.x + box.width / 2 - 410)).toBeLessThan(3);
    if (REPORT) await page.screenshot({ path: path.join(REPORT, 'tabsheet-tablet.png') });
    await ctx.close();
  });
});
