// @ts-check
/**
 * Font Awesome is served from /app/assets/fa/ (student-src/scripts/font-awesome.mjs):
 * each font twice, the full one and after it a subset of the icons our sources
 * use, limited by unicode-range. Checks that the public pages and the app
 * download only the small subsets, that the icons draw, and that an icon the
 * scan doesn't know still draws because the browser then fetches the full font.
 *
 * Run (after cd student-src && npm run build): npx playwright test e2e/font-awesome.spec.js
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { startStatic } = require('./helpers/parity');
const { openSite } = require('./helpers/site');

const FRONTEND = path.join(__dirname, '..', 'frontend');
const IDX = Number(process.env.TEST_PARALLEL_INDEX || 0);
const PORT = 3172 + 100 * IDX;
const STUDENT = { _id: 'u1', name: 'Học Viên', email: 'hv@example.com', role: 'student', emailVerified: true, plan: 'premium' };

let server;
test.beforeAll(async () => { server = await startStatic(FRONTEND, PORT); });
test.afterAll(async () => { await new Promise((r) => server.close(r)); });

const fontFiles = (page) => {
  const got = [];
  page.on('request', (r) => { const m = r.url().match(/\/app\/assets\/fa\/([\w.-]+\.woff2)$/); if (m) got.push(m[1]); });
  return got;
};
// Puts <i class="…"> on the page and waits until the page has loaded a Font
// Awesome face that covers its ::before character, then checks that the
// glyph drawn in that font is not the plain missing-glyph box. Returns which
// face draws it, 'subset' or 'full', or '' if none does. (document.fonts.load
// would fetch every face whose range covers the character — the full font
// too — so the page's own rendering has to do the loading.)
const iconFace = (page, cls) => page.evaluate(async (c) => {
  const i = document.createElement('i');
  i.className = c;
  i.style.fontSize = '40px';
  document.body.appendChild(i);
  const st = getComputedStyle(i, '::before');
  const ch = st.content.replace(/^"|"$/g, '');
  const cp = ch.codePointAt(0) || 0;
  const family = st.fontFamily.replace(/^"|"$/g, '');
  const covers = (range) => range.split(',').some((p) => {
    const [a, b] = p.trim().replace(/^U\+/i, '').split('-').map((x) => parseInt(x, 16));
    return cp >= a && cp <= (b ?? a);
  });
  const draw = (f) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 60;
    const ctx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    ctx.font = f;
    ctx.fillText(ch, 5, 45);
    return cv.toDataURL();
  };
  for (let t = 0; t < 50; t++) {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await document.fonts.ready;
    // the last-declared loaded face that covers the character is the one drawing it
    const face = [...document.fonts].filter((f) => f.family.replace(/"/g, '') === family && String(f.weight) === st.fontWeight && f.status === 'loaded' && covers(f.unicodeRange)).pop();
    if (face && draw(`${st.fontWeight} 40px "${family}"`) !== draw('40px monospace')) {
      return /^U\+0-10FFFF$/i.test(face.unicodeRange) ? 'full' : 'subset';
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return '';
}, cls);

test('every page links the self-hosted stylesheet, none links cdnjs', () => {
  const pages = [...fs.readdirSync(FRONTEND).filter((f) => f.endsWith('.html')).map((f) => path.join(FRONTEND, f)),
    ...['index.html', 'entrance-test.html', 'parent.html'].map((f) => path.join(FRONTEND, 'app', f))];
  for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    expect(html, file).not.toContain('libs/font-awesome');
    if (/class="[^"]*\bfa-/.test(html) || /\/app\//.test(file)) expect(html, file).toMatch(/href="\/app\/assets\/fa\/all-\w+\.css"/);
  }
});

for (const url of ['/login.html', '/index.html']) {
  test(`${url}: only the subset fonts download, and the icons draw`, async ({ page }) => {
    const got = fontFiles(page);
    await openSite(page, PORT, url);
    await page.locator('html[data-hydrated="1"]').waitFor();
    expect(await iconFace(page, 'fa-solid fa-check')).toBe('subset');
    expect(await iconFace(page, 'fa-brands fa-google')).toBe('subset');
    expect(got.length).toBeGreaterThan(0);
    expect(got.filter((f) => !f.includes('.sub-'))).toEqual([]);
  });
}

test('/app/dashboard: only the subset fonts download', async ({ page }) => {
  const got = fontFiles(page);
  await openSite(page, PORT, '/app/dashboard', { user: STUDENT });
  await page.locator('#root *').first().waitFor();
  await page.waitForTimeout(1500);
  expect(await iconFace(page, 'fa-solid fa-house')).toBe('subset');
  expect(await iconFace(page, 'fa-regular fa-clock')).toBe('subset');
  expect(got.some((f) => f.startsWith('fa-solid-900.sub-'))).toBe(true);
  expect(got.filter((f) => !f.includes('.sub-'))).toEqual([]);
});

test('an icon outside the subset still draws: the full font is fetched for it', async ({ page }) => {
  const got = fontFiles(page);
  await openSite(page, PORT, '/login.html');
  await page.locator('html[data-hydrated="1"]').waitFor();
  // fa-dragon must not be in the subset for this test to mean anything
  const css = await page.evaluate(() => [...document.styleSheets].find((s) => /\/assets\/fa\//.test(s.href || ''))?.href);
  const text = await (await page.request.get(css)).text();
  const solidSub = text.match(/fa-solid-900\.sub-[^)]+\) format\("woff2"\);unicode-range:([^}]+)/)[1];
  expect(solidSub).not.toMatch(/u\+f6d5\b/);
  expect(await iconFace(page, 'fa-solid fa-dragon')).toBe('full');
  expect(got.some((f) => /^fa-solid-900-\w+\.woff2$/.test(f))).toBe(true);
});
