// @ts-check
/**
 * The public pages (home, about, legal, login…) are React now, rendered to
 * HTML at build time (student-src/src/site, scripts/prerender-site.mjs).
 * Each one is compared with its last static version, taken from git
 * (SITE_BASE): the text, the box and main styles of every element, no
 * console errors (a hydration mismatch logs one), and what each action does.
 * The API is mocked; production is never touched.
 *
 * Run: npx playwright test e2e/site-prerender.spec.js --workers=2
 *      SITE_ONLY=privacy,about runs a subset; E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { startStatic, fingerprint, diffPrints, firstTextDiff, QUIET_CSS } = require('./helpers/parity');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const SITE_BASE = '48a02f4a'; // the last commit with the static pages
const SHOTS = process.env.E2E_SHOTS || '';
const IDX = Number(process.env.TEST_PARALLEL_INDEX || 0);
const NEW_PORT = 3150 + 100 * IDX;
const OLD_PORT = 3151 + 100 * IDX;

// page file → what to check. ready: a selector that means the page is drawn
const PAGES = {
  privacy: { url: '/privacy.html', ready: '.legal-wrap h2' },
  terms: { url: '/terms.html', ready: '.legal-wrap h2' },
  'ban-quyen': { url: '/ban-quyen.html', ready: '.legal-wrap h2' },
  404: { url: '/404.html', ready: '.notfound-title', noConsult: true },
  about: { url: '/about.html', ready: '#teacher h2' },
  contact: {
    url: '/contact.html', ready: '.faq-item',
    // one answer open at a time
    extra: async (page) => {
      const q = page.locator('.faq-question');
      await q.nth(1).click();
      await expect(page.locator('.faq-answer.open')).toHaveCount(1);
      await expect(q.nth(1)).toHaveClass(/open/);
      await q.nth(3).click();
      await expect(page.locator('.faq-question.open')).toHaveCount(1);
      await expect(q.nth(3)).toHaveClass(/open/);
      await q.nth(3).click();
      await expect(page.locator('.faq-answer.open')).toHaveCount(0);
    },
  },
  courses: {
    url: '/courses.html', ready: '.course-card', seo: '.section-title',
    // the API is empty here: the fixed list, then the category filter
    extra: async (page) => {
      await expect(page.locator('#course-count-tag')).toHaveText('6 Khóa học');
      await page.locator('.subnav-list a[data-filter="comm"]').click();
      await expect(page.locator('.course-card:visible')).toHaveCount(2);
      await expect(page.locator('.subnav-list a.active')).toHaveAttribute('data-filter', 'comm');
      await page.locator('.subnav-list a[data-filter="speaking"]').click();
      await expect(page.locator('.course-card:visible')).toHaveCount(1);
      await expect(page.locator('.course-card:visible .course-cta a').first()).toHaveAttribute('href', 'contact.html?course=IELTS%20Speaking%20Chuy%C3%AAn%20S%C3%A2u');
      await page.locator('.subnav-list a[data-filter="all"]').click();
      await expect(page.locator('.course-card:visible')).toHaveCount(6);
    },
  },
  // the test bank list: data from backend/scripts/seo/buildTestCatalog.js
  'de-thi-ielts': { url: '/de-thi-ielts', ready: '.tc-test', minText: 5000 },
  index: {
    url: '/index.html', ready: '.course-card', seo: '.hero h1', minText: 3000,
    // the admin's affiliate terms replace the printed ones, in both versions
    mock: { '/affiliate/info': { success: true, enabled: true, premiumPercent: 25, tuitionCash: 150000, tuitionCredit: 250000, minPayout: 50000 } },
    extra: async (page, log) => {
      await expect(page.locator('.aff-home-pct')).toHaveText('25%');
      await expect(page.locator('.aff-home-rate b').nth(1)).toHaveText('150.000đ');
      // score report: opens big, Esc closes
      await page.locator('.result-card').first().click();
      await expect(page.locator('#result-lightbox')).toHaveClass(/open/);
      await expect(page.locator('#result-lightbox-caption')).toHaveText('Nguyễn Thị Ái Vân · Overall 7.5');
      await expect(page.locator('#result-lightbox-img')).toHaveAttribute('src', 'img/AiVan7.5.jpg');
      expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
      await page.keyboard.press('Escape');
      await expect(page.locator('#result-lightbox')).not.toHaveClass(/open/);
      expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
      // the intake flyer uses the same lightbox; a click on it closes
      await page.locator('.intake-flyer').click();
      await expect(page.locator('#result-lightbox-caption')).toHaveText('Khai giảng 30/11 & 21/12 – 4 khóa mới');
      await page.locator('#result-lightbox').click();
      await expect(page.locator('#result-lightbox')).not.toHaveClass(/open/);
      // the top bar marks "Giới thiệu bạn bè" while that section is in view; back-to-top shows
      await page.evaluate(() => window.scrollTo(0, document.getElementById('gioi-thieu').offsetTop + 10));
      await expect(page.locator('.nav-links a.aff-nav-link')).toHaveAttribute('style', /color: var\(--blue\)/);
      await expect(page.locator('#scroll-top-btn')).toHaveClass(/visible/);
      await page.evaluate(() => window.scrollTo(0, document.getElementById('contact').offsetTop));
      await expect(page.locator('.nav-links a.aff-nav-link')).not.toHaveAttribute('style', /blue/);
      // the form under #contact
      await page.fill('#f-name', 'Trần Thị B');
      await page.fill('#f-phone', '0987654321');
      await page.selectOption('#f-course', 'IELTS 3.0 → 4.0');
      await page.locator('#submit-btn').click();
      await expect(page.locator('#form-msg')).toHaveText('✅ Đã nhận thông tin!');
      await expect(page.locator('#form-msg')).toHaveClass('success');
      await expect(page.locator('#f-name')).toHaveValue('');
      expect(log.filter((l) => l.includes('Trần Thị B'))).toEqual([
        'POST /contact {"name":"Trần Thị B","phone":"0987654321","email":"","course":"IELTS 3.0 → 4.0","message":"","hp_check":""}',
      ]);
      // "Chia sẻ trang này": no share sheet here → the link is copied
      await page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); });
      await page.locator('#aff-home-share').click();
      await expect(page.locator('#aff-home-share')).toHaveText('Đã sao chép link trang');
      expect(await page.evaluate(() => window.__copied)).toBe(`http://localhost:${NEW_PORT}/`);
      await expect(page.locator('#aff-home-share')).toHaveText('Chia sẻ trang này ngay', { timeout: 4000 });
    },
  },
};
const ONLY = (process.env.SITE_ONLY || '').split(',').filter(Boolean);
const LIST = Object.entries(PAGES).filter(([k]) => !ONLY.length || ONLY.includes(k));

// The old pages: their .html from git, everything else from frontend/
let OLD_DIR;
let servers = [];
test.beforeAll(async () => {
  OLD_DIR = fs.mkdtempSync(path.join(process.env.E2E_TMP || os.tmpdir(), 'ews-old-site-'));
  for (const [key] of Object.entries(PAGES)) {
    const html = execFileSync('git', ['show', `${SITE_BASE}:frontend/${key}.html`], { cwd: ROOT, maxBuffer: 1 << 26 });
    fs.writeFileSync(path.join(OLD_DIR, key + '.html'), html);
  }
  servers = [await startStatic(FRONTEND, NEW_PORT), await startStatic(FRONTEND, OLD_PORT, OLD_DIR)];
});
test.afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  fs.rmSync(OLD_DIR, { recursive: true, force: true });
});

async function open(page, base, url, { theme = '', user = null, mock = {} } = {}) {
  const log = [];
  await page.addInitScript(([t, u]) => {
    if (t) localStorage.setItem('theme', t);
    if (u) {
      localStorage.setItem('token', 'test-token');
      localStorage.setItem('user', JSON.stringify(u));
      localStorage.setItem('lastLoginAt', String(Date.now()));
    }
  }, [theme, user]);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|media\.ieltsthayha\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p !== '/visits' && !p.startsWith('/track')) log.push(`${req.method()} ${p} ${req.postData() || ''}`.trim());
    if (p === '/contact') return json({ success: true, message: 'Đã nhận thông tin!' });
    if (mock[p]) return json(mock[p]);
    return json({ success: true });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://localhost:${base}${url}`);
  await page.addStyleTag({ content: QUIET_CSS });
  return { log, errors };
}

async function snap(browser, port, key, cfg, { viewport, theme, isNew }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', locale: 'vi-VN' });
  const page = await ctx.newPage();
  const { errors } = await open(page, port, cfg.url, { theme, mock: cfg.mock });
  await page.locator(cfg.ready).first().waitFor();
  if (isNew) await page.locator('html[data-hydrated="1"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur?.(); });
  const print = await fingerprint(page, 'body', '#root, script, link, style');
  const words = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `site-${key}-${viewport.width}${theme}-${isNew ? 'new' : 'old'}.png`), fullPage: true });
  await ctx.close();
  return { print, words, errors };
}

const DESK = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
for (const [key, cfg] of LIST) {
  for (const [label, viewport, theme] of [['desktop', DESK, ''], ['phone', PHONE, ''], ['dark', DESK, 'dark']]) {
    test(`${key} (${label}) looks the same`, async ({ browser }) => {
      test.setTimeout(90 * 1000);
      const old = await snap(browser, OLD_PORT, key, cfg, { viewport, theme });
      const now = await snap(browser, NEW_PORT, key, cfg, { viewport, theme, isNew: true });
      expect(now.errors).toEqual([]);
      const [a, b] = firstTextDiff(cfg.oldWords ? cfg.oldWords(old.words) : old.words, now.words);
      expect(b).toBe(a);
      expect(diffPrints(old.print, now.print)).toEqual([]);
    });
  }

  // What search engines and link previews read: the page with JS off, and
  // the head tags (title, description, share tags, JSON-LD) as before
  test(`${key}: the HTML has the page without JavaScript`, async ({ browser }) => {
    const read = async (port) => {
      const ctx = await browser.newContext({ javaScriptEnabled: false });
      const page = await ctx.newPage();
      await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/, (r) => r.abort());
      await page.goto(`http://localhost:${port}${cfg.url}`);
      await expect(page.locator(cfg.seo || cfg.ready).first()).toBeVisible();
      const words = (await page.locator('main, section, .page-hero, .legal-wrap').allInnerTexts()).join(' ');
      const head = await page.evaluate(() => ({
        title: document.title,
        meta: [...document.querySelectorAll('meta[name], meta[property]')].map((m) => `${m.getAttribute('name') || m.getAttribute('property')}=${m.content}`).sort(),
        canonical: document.querySelector('link[rel=canonical]')?.href || '',
        ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((x) => JSON.parse(x.textContent)),
      }));
      await ctx.close();
      return { words, head };
    };
    const now = await read(NEW_PORT);
    expect(now.words.length).toBeGreaterThan(cfg.minText || 200);
    expect(now.head).toEqual((await read(OLD_PORT)).head);
  });

  test(`${key}: menu, dark mode and the consult form work`, async ({ page }) => {
    const { log, errors } = await open(page, NEW_PORT, cfg.url + (cfg.url.includes('?') ? '&' : '?') + 'course=IELTS%205.0%20%E2%86%92%206.0', { mock: cfg.mock });
    await page.locator('html[data-hydrated="1"]').waitFor();
    // phone menu
    await page.setViewportSize(PHONE);
    await page.locator('.nav-hamburger').click();
    await expect(page.locator('#mobile-menu')).toHaveClass(/open/);
    await expect(page.locator('#ham-icon')).toHaveClass(/fa-times/);
    await page.locator('.nav-hamburger').click();
    await expect(page.locator('#mobile-menu')).not.toHaveClass(/open/);
    await page.setViewportSize(DESK);
    // dark mode: theme.js switches it, both icons follow
    await page.locator('.btn-dark-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.dark-toggle-icon').first()).toHaveText('☀️');
    await page.locator('.btn-dark-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    if (cfg.extra) await cfg.extra(page, log);
    // consult form, course picked from ?course=
    if (cfg.noConsult) { expect(errors).toEqual([]); return; }
    await page.evaluate(() => window.openConsultModal());
    await expect(page.locator('#_cmOverlay')).toHaveClass(/open/);
    await expect(page.locator('#_cmCourse')).toHaveValue('IELTS 5.0 → 6.0');
    await page.fill('#_cmName', 'Nguyễn Văn A');
    await page.fill('#_cmPhone', '0912345678');
    await page.locator('#_cmSubmit').click();
    await expect(page.locator('#_cmResult')).toHaveText('✅ Đã nhận thông tin!');
    expect(log.filter((l) => l.startsWith('POST /contact') && l.includes('Nguyễn Văn A'))).toEqual([
      'POST /contact {"name":"Nguyễn Văn A","phone":"0912345678","email":"","course":"IELTS 5.0 → 6.0","message":"","hp_check":""}',
    ]);
    await expect(page.locator('#_cmOverlay')).not.toHaveClass(/open/, { timeout: 5000 });
    expect(errors).toEqual([]);
  });
}

// The admin turned "Giới thiệu bạn bè" off: its block and links go away
test('index: affiliate turned off hides its section and links', async ({ page }) => {
  test.skip(ONLY.length > 0 && !ONLY.includes('index'));
  const { errors } = await open(page, NEW_PORT, '/index.html', { mock: { '/affiliate/info': { success: true, enabled: false } } });
  await page.locator('html[data-hydrated="1"]').waitFor();
  await expect(page.locator('#gioi-thieu')).toBeHidden();
  await expect(page.locator('a[href="#gioi-thieu"]')).toHaveCount(0);
  await expect(page.locator('#khai-giang')).toBeVisible();
  expect(errors).toEqual([]);
});
