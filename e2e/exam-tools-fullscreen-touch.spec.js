// @ts-check
/**
 * Exam tools that pop something up — Tra từ (double-click), Lưu từ, Dịch,
 * 🦉 tra câu, Bôi màu — on the two setups that used to break them:
 *   - the exam screen in fullscreen (only its subtree is painted; popups made
 *     later in <body> were invisible — js/shared/fullscreen-layers.js);
 *   - a phone, where selecting is long-press + handles and a double-tap
 *     selects nothing (js/shared/touch-select.js).
 * Same backend setup as student-app-reading.spec.js.
 *
 * Run: npx playwright test e2e/exam-tools-fullscreen-touch.spec.js --workers=1
 *      (own port 3146)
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
const PORT = Number(process.env.E2E_PORT || 3146); // own port; added to the backend's CORS list below
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));
const bank = (f) => require(path.join(BACKEND, 'scripts', 'data', 'miniIeltsReading', f));

let mongod, apiServer, staticServer, apiBase, student, token, readingTest, passages, singles;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_reading_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_reading_student' });
  token = users.signTokenFor(student);

  const Passage = model('Passage');
  const b10 = bank('batch10.json'); const b11 = bank('batch11.json');
  // One full test: P1 (note-form), P2 (matching headings), P3 (table)
  passages = await Passage.create([b10[3].doc, b10[6].doc, b11[0].doc].map((d) => ({ ...d, isActive: true })));
  readingTest = await model('ReadingTest').create({
    name: 'Quýt 99 - Test 1', seriesName: 'Quýt 99', testNumber: 1, isActive: true, passageIds: passages.map((p) => p._id),
  });
  // Bài lẻ: passages no full test uses
  singles = await Passage.create([b10[9].doc, b10[10].doc, b10[11].doc].map((d) => ({ ...d, isActive: true })));
  // Reading Tips: the real lessons
  const tips = ['foundations', 'byQuestionType', 'byBand'].flatMap((f) => require(path.join(BACKEND, 'scripts', 'readingTipsData', f)));
  await model('ReadingTip').create(tips);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    if (p === '/app') p = '/app/index.html';
    if (p === '/reading') p = '/reading.html';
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
    if (/cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(url)) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    localStorage.setItem('ews_onboarding_tour_v2_reading.html', '1');
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}


const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }); };
const APP = `${BASE}/app/reading?`;
const go = async (page, route) => {
  await page.waitForFunction(() => typeof window.ewsNavigate === 'function'); // just after a page load
  return page.evaluate((r) => window.ewsNavigate(r), route);
};
const firstInput = (page) => page.locator('#questions-inner input:not([type=radio]):not([type=checkbox])').first();

async function startPractice(page, url) {
  await page.goto(url);
  await page.locator(`#tcard-${readingTest._id} .tid-act`).first().click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(firstInput(page)).toBeVisible();
}

async function submitExam(page) {
  await page.locator('#screen-exam .cd-submit-top').click();
  await page.locator('#modal-submit .btn-primary').click();
  await expect(page).toHaveURL(/[?&]review=/);
}

// What the list shows
const listSnapshot = (page) => page.evaluate(() => ({
  title: document.getElementById('list-mode-title')?.textContent.trim(),
  tabs: [...document.querySelectorAll('.rmode-tabs-bar button')].map((b) => [b.textContent.trim(), b.classList.contains('rmode-active')]),
  // the old markup had whitespace between tags; React has none
  cards: [...document.querySelectorAll('.test-card')].map((c) => c.innerText.replace(/\s+/g, '')),
  passages: [...document.querySelectorAll('.practice-card[data-pid]')].map((c) => c.innerText.replace(/\s+/g, ' ').trim()).sort(),
}));
// Where an element sits once the entrance animations are over
async function box(page, sel) {
  await page.evaluate(() => document.fonts.ready); // web fonts change the header height
  // Inter comes from Google Fonts over the network: measuring before it is in
  // moved the cards by a line's worth now and then
  await page.evaluate(async () => { await document.fonts.ready; });
  const at =() => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; });
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const cur = await at();
    if (prev && cur.join() === prev.join()) return cur;
    prev = cur;
    await page.waitForTimeout(150);
  }
  return prev;
}


// Where the element is, and whether a tap/click there would reach it
const reach = (page, sel) => page.evaluate((s) => {
  const p = document.querySelector(s);
  if (!p) return 'missing';
  const r = p.getBoundingClientRect();
  if (getComputedStyle(p).display === 'none' || p.classList.contains('hidden') || !r.width) return 'hidden';
  const hit = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(20, r.height / 2));
  return hit && p.contains(hit) ? 'reachable' : 'covered';
}, sel);
const tool = (page, label) => page.locator('#screen-exam .tool-btn:visible', { hasText: label }).first();

test('fullscreen first: Tra từ, Lưu từ, Dịch, 🦉 and Bôi màu all show inside it', async ({ page }) => {
  const errors = await wire(page);
  await startPractice(page, `${APP}mode=full`);
  await page.locator('#btn-fullscreen').click();
  await page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'screen-exam');
  const b = await page.locator('#passage-inner p').nth(1).boundingBox();
  const select = async (dy) => {
    await page.mouse.move(b.x + 5, b.y + dy); await page.mouse.down();
    await page.mouse.move(b.x + 250, b.y + dy, { steps: 6 }); await page.mouse.up();
  };
  const clear = async () => { await page.keyboard.press('Escape'); await page.mouse.click(640, 140); };

  // the dictionary popup is built on first use — after fullscreen began
  expect(await page.evaluate(() => !!document.getElementById('dict-popup'))).toBe(false);
  await tool(page, 'Tra từ').click();
  await page.mouse.dblclick(b.x + 60, b.y + 8);
  await expect.poll(() => reach(page, '#dict-popup')).toBe('reachable');
  await page.locator('#dict-popup button', { hasText: /Lưu/ }).first().click();
  await expect.poll(() => reach(page, '#dict-vocab-modal')).toBe('reachable');
  await page.evaluate(() => window.closeModal ? window.closeModal('dict-vocab-modal') : document.getElementById('dict-vocab-modal').classList.add('hidden'));
  await tool(page, 'Tra từ').click();
  await clear();

  await select(8);
  await expect.poll(() => reach(page, '#ews-sl-icon')).toBe('reachable');
  await tool(page, 'Dịch').click();
  await expect.poll(() => reach(page, '#translate-popup')).toBe('reachable');
  await clear();

  await tool(page, 'Bôi màu').click();
  await select(60);
  await expect(page.locator('#passage-inner span.hl')).toHaveCount(1);
  await tool(page, 'Bôi màu').click();
  await clear();
  await page.locator('#passage-inner span.hl').first().click();
  await expect.poll(() => reach(page, '#hl-edit-panel')).toBe('reachable');

  // out of fullscreen the popups are back in <body>
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => page.evaluate(() => document.getElementById('dict-popup').parentNode === document.body)).toBe(true);
  expect(errors).toEqual([]);
});

test.describe('phone', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('long-press selection and double-tap: Tra từ, 🦉, Dịch, Bôi màu', async ({ page }) => {
    const errors = await wire(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await startPractice(page, `${APP}mode=full`);
    const para = page.locator('#passage-inner p').nth(1);
    await para.scrollIntoViewIfNeeded();
    // A phone's long-press selection: the page sees selectionchange only, no mouseup/touchend
    const selectWords = (n) => page.evaluate((count) => {
      const p = document.querySelectorAll('#passage-inner p')[1];
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      const m = node.textContent.match(new RegExp(`^\\s*(?:\\S+\\s+){${count - 1}}\\S+`));
      const r = document.createRange();
      r.setStart(node, 0); r.setEnd(node, m[0].length);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      return sel.toString().trim();
    }, n);
    const fingerDown = () => page.touchscreen.tap(5, 300); // the last input was a finger
    const exam = page.locator('#screen-exam');

    // Tra từ on + one word selected → dictionary popup
    await exam.locator('#tool-dict-exam').tap();
    const word = await selectWords(1);
    await expect.poll(() => reach(page, '#dict-popup')).toBe('reachable');
    await expect(page.locator('#dict-word')).toHaveText(word);
    await page.evaluate(() => window.closeDictPopup());

    // double-tap a word → dictionary popup with that word
    const box = await para.boundingBox();
    await page.touchscreen.tap(box.x + 40, box.y + 10);
    await page.touchscreen.tap(box.x + 40, box.y + 10);
    await expect.poll(() => reach(page, '#dict-popup')).toBe('reachable');
    await expect(page.locator('#dict-word')).not.toHaveText('');
    await page.evaluate(() => window.closeDictPopup());
    await exam.locator('#tool-dict-exam').tap();

    // a sentence → 🦉, and "Dịch" after the tap cleared the selection
    await fingerDown();
    const sentence = await selectWords(6);
    await expect.poll(() => reach(page, '#ews-sl-icon')).toBe('reachable');
    await page.evaluate(() => getSelection().removeAllRanges());
    await exam.locator('#tool-translate-exam').tap();
    await expect.poll(() => reach(page, '#translate-popup')).toBe('reachable');
    await expect(page.locator('#translate-src')).toHaveText(sentence);
    await page.evaluate(() => document.getElementById('translate-popup').classList.add('hidden'));

    // Bôi màu on + a selection → highlighted
    await exam.locator('#tool-hl').tap();
    await fingerDown();
    await selectWords(3);
    await expect(page.locator('#passage-inner span.hl')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});
