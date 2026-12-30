// @ts-check
/**
 * Reading moved to the React app (/app/reading). Runs the new page against
 * the REAL backend (in-memory MongoDB) with real Cambridge-style passages
 * (backend/scripts/data/miniIeltsReading). The old static page and its
 * ?legacy=1 fallback were retired on 2026-12-04, so the "same as the old
 * page" comparisons became checks of the app on its own.
 *
 * Run: npx playwright test e2e/student-app-reading.spec.js --workers=1
 *      (own port 3144, allowed through the backend's FRONTEND_URL)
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
const PORT = Number(process.env.E2E_PORT || 3144); // own port; added to the backend's CORS list below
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
  // Explanations quoting the passage, as the live ones do ("Đọc lại đoạn này" finds them)
  const words = b10[3].doc.content.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean);
  const p1 = JSON.parse(JSON.stringify(b10[3].doc));
  p1.questionGroups.flatMap((g) => g.questions).forEach((q, i, all) => {
    const from = Math.floor((words.length - 20) * ((i + 1) / all.length));
    q.explanation = `Vị trí: Đoạn cuối.\n\nTrích: “${words.slice(from, from + 12).join(' ')}”\n\nPhân tích: → đáp án`;
  });
  passages = await Passage.create([p1, b10[6].doc, b11[0].doc].map((d) => ({ ...d, isActive: true })));
  readingTest = await model('ReadingTest').create({
    name: 'Quýt 99 - Test 1', seriesName: 'Quýt 99', testNumber: 1, isActive: true, passageIds: passages.map((p) => p._id),
  });
  // Bài lẻ: passages no full test uses
  singles = await Passage.create([b10[9].doc, b10[10].doc, b10[11].doc].map((d) => ({ ...d, isActive: true })));
  // Reading Tips: the real lessons
  const tips = ['foundations', 'byQuestionType', 'byBand'].flatMap((f) => require(path.join(BACKEND, 'scripts', 'readingTipsData', f)));
  await model('ReadingTip').create(tips);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiServer.keepAliveTimeout = 120 * 1000; // the default 5 s closes idle sockets just as a poll reuses them (ECONNRESET)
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

test('old links land on /app/reading; the list shows the bank', async ({ page }) => {
  const errors = await wire(page);
  for (const [from, to] of [
    ['/reading.html', '/app/reading?mode=full'],
    ['/reading.html?mode=single&category=passage2', '/app/reading?mode=single&category=passage2'],
    ['/reading.html?legacy=1&mode=single', '/app/reading?mode=single'], // the retired fallback lands in the app too
  ]) {
    await page.goto(BASE + from);
    await expect(page).toHaveURL(BASE + to);
  }
  await page.goto(`${APP}mode=full`);
  await expect(page.locator(`#tcard-${readingTest._id}`)).toBeVisible();
  const full = await listSnapshot(page);
  expect(full.tabs.filter(([, on]) => on)).toHaveLength(1);
  expect(full.cards.length).toBeGreaterThan(0);
  await shot(page, 'list-full');
  await page.goto(`${APP}mode=single`);
  await expect(page.locator('.practice-card[data-pid]').first()).toBeVisible();
  expect((await listSnapshot(page)).passages.length).toBeGreaterThan(0);
  await shot(page, 'list-single');
  // Same font students saw on reading.html (Inter: Poppins was never loaded there)
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter/);
  // The account dock is the vocab home's only
  await expect(page.locator('#navCornerDock')).toBeHidden();
  expect(errors).toEqual([]);
});

test('menu: Full đề / Bài lẻ / Tips switch in place, the right item lights up', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=full`);
  await expect(page.locator('.test-card')).toHaveCount(1);
  const menuItem = (label) => page.locator('.nav-dd-menu a', { hasText: label }).first();
  await expect(menuItem('Full đề')).toHaveClass(/active/);
  await page.evaluate(() => { window.__sameDoc = 1; });

  await page.locator('.nav-dropdown > a[href="/app/reading"]').hover();
  await menuItem('Bài lẻ').click();
  await expect(page).toHaveURL(`${APP}mode=single`);
  await expect(page.locator('.practice-card')).toHaveCount(6);
  await expect(menuItem('Bài lẻ')).toHaveClass(/active/);
  // Dạng câu hỏi filter works and survives
  await page.locator('#rd-qtype-filter input[type=checkbox]').first().check();
  await expect.poll(() => page.locator('.practice-card').count()).toBeLessThan(6);

  await go(page, '/reading?mode=tips');
  await expect(page.locator('.rt-lesson-item').first()).toBeVisible();
  await expect(page.getByText('Không tải được Reading Tips')).toHaveCount(0);
  await page.locator('.rt-lesson-item', { hasText: 'Matching Headings' }).click();
  await expect(page).toHaveURL(/tip=/);
  // no page load on the way
  expect(await page.evaluate(() => window.__sameDoc)).toBe(1);
  expect(errors).toEqual([]);
});

test('search: a passage title finds its Full đề, a test name finds its Bài lẻ, typos + near matches say so', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=full`);
  await expect(page.locator('.test-card')).toHaveCount(1);
  const card = page.locator(`#tcard-${readingTest._id}`);
  // a word only the 3rd passage's title has (7+ letters, so a typo is allowed)
  const others = passages.slice(0, 2).map((p) => p.title.toLowerCase()).join(' ');
  const word = passages[2].title.split(/[^A-Za-z]+/).find((w) => w.length >= 7 && !others.includes(w.toLowerCase()));
  expect(word).toBeTruthy();
  await page.locator('#test-search').fill(word);
  await expect(card).toBeVisible();
  await expect(card.locator('.tid-search-hit')).toHaveText(new RegExp(passages[2].title.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(page.locator('.list-search-note')).toHaveCount(0);
  // one letter dropped → still found, and the page says it is a near spelling
  await page.locator('#test-search').fill(word.slice(0, 3) + word.slice(4));
  await expect(card).toBeVisible();
  await expect(page.locator('.list-search-note')).toContainText('gần giống');
  await page.locator('#test-search').fill('zzqxv');
  await expect(page.getByText('Không tìm thấy đề nào khớp')).toBeVisible();
  await shot(page, 'search-full');

  // Bài lẻ: the Full đề name finds that test's passages, and the card says which test
  await go(page, '/reading?mode=single');
  await expect(page.locator('.practice-card[data-pid]')).toHaveCount(6);
  await page.locator('#practice-search-input').fill('quyt 99 test 1');
  await expect(page.locator('.practice-card[data-pid]')).toHaveCount(3);
  // some words missing → the cards with most of them, labelled as near matches
  await page.locator('#practice-search-input').fill(`${word} xylophonics`);
  await expect(page.locator('.practice-card[data-pid]').first()).toBeVisible();
  await expect(page.locator('.list-search-note')).toContainText('gần đúng');
  await shot(page, 'search-single');
  expect(errors).toEqual([]);
});

test('full test: answer, switch part, leave asks, resume, submit, review', async ({ page }) => {
  test.setTimeout(120 * 1000);
  const errors = await wire(page);
  await startPractice(page, `${APP}mode=full`);
  await expect(page).toHaveURL(new RegExp(`testId=${readingTest._id}`));
  await firstInput(page).fill('pollen');
  await expect(page.locator('#prog-answered')).toHaveText('1');
  await page.locator('#exam-cd-footer').getByText('Part 2', { exact: true }).click();
  await expect(page.locator('#passage-inner')).toContainText('Toxic Stress');

  // A menu link to Reading itself asks; staying keeps the test as it was
  await go(page, '/reading?mode=single');
  await expect(page.getByText('Rời bài đang làm?')).toBeVisible();
  await page.getByRole('button', { name: 'Ở lại làm bài' }).click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page.locator('#prog-answered')).toHaveText('1');

  // Leaving for another page asks too; the answers stay for "Tiếp tục làm"
  await go(page, '/inbox');
  await page.getByRole('button', { name: 'Rời trang' }).click();
  await expect(page).toHaveURL(/\/app\/inbox/);
  await expect(page.locator('#globalTopNav')).toBeVisible();
  // Straight back while Inbox's chunk still loads: this navigation used to be
  // lost (address /app/reading, Inbox on screen) — see StudentLayout's Suspense
  await go(page, '/reading');
  await expect(page.locator('#resume-banner')).toBeVisible();
  await expect(page.locator('#resume-test-name')).toHaveText('Quýt 99 - Test 1');
  await page.locator('.resume-btn-continue').click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page.locator('#prog-answered')).toHaveText('1');
  await page.locator('#exam-cd-footer').getByText('Part 1', { exact: true }).click();
  await expect(firstInput(page)).toHaveValue('pollen');

  await submitExam(page);
  await expect(page).toHaveURL(/\/app\/reading\?review=/);
  const attempt = await model('TestAttempt').findOne({ userId: student._id, testId: readingTest._id, status: 'completed' }).lean();
  expect(attempt).toBeTruthy();
  expect(JSON.stringify(attempt.answers || attempt.userAnswers || {})).toContain('pollen');

  // "Đọc lại đoạn này" next to "Review lỗi này": the passage scrolls to the quoted sentence and tints it
  const reread = page.locator('#screen-review .ri-toggle-wrap .ri-replay-btn');
  await expect(reread.first()).toHaveText('Đọc lại đoạn này');
  await expect(page.locator('#screen-review .ri-toggle-wrap .ri-toggle-btn').first()).toBeVisible();
  await page.getByText('Để sau', { exact: true }).click(); // the "Nộp bài xong rồi" reminder
  const before = await page.locator('#review-passage-inner').innerHTML();
  await reread.last().click();
  const tint = () => page.evaluate(() => {
    const r = [...(CSS.highlights.get('rd-evidence') || [])][0];
    if (!r) return null;
    const b = r.getBoundingClientRect(); const p = document.getElementById('review-passage').getBoundingClientRect();
    return { words: r.toString().trim().split(/\s+/).length, inView: b.top >= p.top && b.top < p.bottom };
  });
  await expect.poll(async () => (await tint())?.inView).toBe(true);
  expect((await tint()).words).toBeGreaterThan(1);
  expect(await page.locator('#review-passage-inner').innerHTML()).toBe(before); // no DOM change
  await shot(page, 'review');

  // Back on the list the card shows the result; "Xem lại kết quả" opens it
  await go(page, '/reading?mode=full');
  // first Reading test → "Đọc hiểu đầu tiên" badge
  await page.getByRole('button', { name: 'Tuyệt vời!' }).click();
  await page.locator('.tid-review-link').click();
  await expect(page.locator('#screen-review')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Bài lẻ: open a passage, Back returns to the list', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=single`);
  await page.locator(`.practice-card[data-pid="${singles[0]._id}"] .practice-card-btn`).click();
  if (await page.locator('#ews-ms-practice-btn').isVisible()) await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-retry')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`passageId=${singles[0]._id}`));
  await page.goBack();
  await expect(page).toHaveURL(`${APP}mode=single`);
  await expect(page.locator('#screen-list')).toBeVisible();
  await expect(page.locator('.practice-card')).toHaveCount(6);
  expect(errors).toEqual([]);
});

test('a homework link opened later in the app still opens its test', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=single`);
  await expect(page.locator('.practice-card').first()).toBeVisible();
  await go(page, '/inbox');
  await expect(page).toHaveURL(/\/app\/inbox/);
  await go(page, `/reading?passageId=${singles[1]._id}&exam=practice`);
  // Same as a fresh load of that link: the sticky Chọn chế độ popup (no "Để sau" without it)
  const later = page.locator('#ews-ms-later-btn');
  if (await page.locator('#ews-mode-select-modal:not(.hidden)').count()) {
    await expect(later).toBeVisible();
    await page.locator('#ews-ms-practice-btn').click();
  }
  await expect(page.locator('#screen-retry')).toBeVisible();
  await expect(page.locator('#screen-retry')).toContainText(singles[1].title);
  expect(errors).toEqual([]);
});



// "Chọn chế độ" shows on some links only — pick Luyện tập when it does
async function pickPracticeIfAsked(page) {
  const btn = page.locator('#ews-ms-practice-btn');
  try { await btn.waitFor({ state: 'visible', timeout: 3000 }); } catch { return; }
  await btn.click();
}
const noSideScroll = (page) => page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1);

test('Tips: a lesson opens from its link, Back works, its practice starts', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=tips&tip=matching-headings`);
  await expect(page.locator('#rt-main-content .rt-content')).toBeVisible();
  await expect(page.locator('#rt-main-content .rt-hero-title')).toContainText('Matching Headings');
  await expect(page.locator('.rt-lesson-item.active')).toContainText('Matching Headings');
  expect((await page.locator('#rt-main-content .rt-content').innerText()).trim().length).toBeGreaterThan(200);

  // Another lesson from the sidebar, then Back returns to Matching Headings
  await page.locator('.rt-lesson-item').filter({ hasNotText: 'Matching Headings' }).first().click();
  await expect(page).not.toHaveURL(/tip=matching-headings/);
  await page.goBack();
  await expect(page).toHaveURL(/tip=matching-headings/);
  await expect(page.locator('#rt-main-content .rt-hero-title')).toContainText('Matching Headings');

  // 🎯 Luyện tập at the end of the tip: built from the passages in the bank
  if (await page.locator('#rt-practice-slot').count()) {
    await page.locator('#rt-practice-slot [data-act="start"]').click();
    const panel = page.locator('#rtp-panel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.rtp-btn, .rtp-input, .rtp-state').first()).toBeVisible({ timeout: 15000 });
    await expect(panel).not.toContainText(/Lỗi|Không tải được|đăng nhập/);
  }
  expect(errors).toEqual([]);
});

test('full test tools: Bôi màu keeps across parts + reload + review, Tra từ opens the dictionary', async ({ page }) => {
  test.setTimeout(120 * 1000);
  const errors = await wire(page);
  await page.route('**/api.dictionaryapi.dev/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify([{ word: 'x', phonetic: '/x/', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'a test meaning' }] }] }]),
  }));
  await startPractice(page, `${APP}mode=full`);

  // Bôi màu: select a few words of the passage
  await page.locator('#tool-hl').click();
  const hlText = await page.evaluate(() => {
    const root = document.getElementById('passage-inner');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim().length > 40 ? 1 : 3) });
    const node = walker.nextNode();
    const start = node.textContent.search(/\S/);
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + 20);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    node.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return range.toString();
  });
  const hl = page.locator('#passage-inner span.hl');
  await expect(hl).toHaveCount(1);
  await expect(hl).toHaveText(hlText);
  // another part and back: still there
  await page.locator('#exam-cd-footer').getByText('Part 2', { exact: true }).click();
  await expect(page.locator('#passage-inner')).toContainText('Toxic Stress');
  await page.locator('#exam-cd-footer').getByText('Part 1', { exact: true }).click();
  await expect(hl).toHaveText(hlText);
  await page.locator('#tool-hl').click(); // tool off

  // Tra từ (Practice mode only): double-click a word → dictionary popup
  await expect(page.locator('#tool-dict-exam')).toBeVisible();
  await page.locator('#tool-dict-exam').click();
  const word = await page.evaluate(() => {
    const p = [...document.querySelectorAll('#passage-inner p')].find((x) => /\b[a-z]{6,}\b/.test(x.textContent) && !x.querySelector('.hl'));
    const m = p.textContent.match(/\b([a-z]{6,})\b/);
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let n; while ((n = walker.nextNode())) { const i = n.textContent.indexOf(m[1]); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + m[1].length); const b = r.getBoundingClientRect(); window.__dictXY = [b.x + b.width / 2, b.y + b.height / 2]; break; } }
    return m[1];
  });
  const [x, y] = await page.evaluate(() => window.__dictXY);
  await page.mouse.dblclick(x, y);
  await expect(page.locator('#dict-popup')).toBeVisible();
  await expect(page.locator('#dict-word')).toHaveText(new RegExp(word, 'i'));
  await page.keyboard.press('Escape');
  await page.locator('#tool-dict-exam').click(); // tool off

  // Reload mid-test (the exam's own ?testId= URL resumes straight away, as
  // on reading.html): the highlight comes back
  await page.reload();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page.locator('#passage-inner span.hl')).toHaveText(hlText);

  // …and the review of this attempt shows it too
  await firstInput(page).fill('pollen');
  await submitExam(page);
  await expect(page.locator('#screen-review')).toBeVisible();
  await expect(page.locator('#review-passage-inner span.hl').first()).toHaveText(hlText);
  expect(errors).toEqual([]);
});

test('opened from a course (?returnTo=): exit says "Về khóa học" and goes back there; a later visit does not', async ({ page }) => {
  const errors = await wire(page);
  const back = '/app/inbox?from=course';
  await page.goto(`${APP}passageId=${singles[2]._id}&exam=practice&returnTo=${encodeURIComponent(back)}`);
  await pickPracticeIfAsked(page);
  await expect(page.locator('#screen-retry')).toBeVisible();
  // (the footer exit is hidden while the test runs — the × in the bar is the live exit)
  await expect(page.locator('#retry-footer-btns .btn-ghost')).toHaveText(/Về khóa học/);
  // result screen: "Về khóa học" is the main button
  const typed = page.locator('#retry-questions-inner input:not([type=radio]):not([type=checkbox])').first();
  if (await typed.count()) await typed.fill('answer');
  else await page.locator('#retry-questions-inner .tfng-opt, #retry-questions-inner .radio-opt').first().click();
  await page.locator('#screen-retry .cd-submit-top').click();
  const done = page.locator('#retry-footer-btns .btn-primary', { hasText: 'Về khóa học' });
  await expect(done).toBeVisible();
  await done.click();
  await expect(page).toHaveURL(BASE + back);

  // In-app visit without returnTo: the old "Chọn bài khác" again
  await go(page, '/reading?mode=single');
  await page.locator(`.practice-card[data-pid="${singles[0]._id}"] .practice-card-btn`).click();
  await pickPracticeIfAsked(page);
  await expect(page.locator('#screen-retry')).toBeVisible();
  await expect(page.locator('#retry-footer-btns .btn-ghost')).toHaveText(/Chọn bài khác/);
  await page.locator('#screen-retry .exam-exit-btn').click();
  await page.locator('#modal-retry-exit .btn-danger').click();
  await expect(page).toHaveURL(/\/app\/reading\?mode=single/);
  await expect(page.locator('#screen-list')).toBeVisible();
  expect(errors).toEqual([]);
});

test('full mock test step 2/4: starts straight into the test, records Reading, opens Writing; history reopens the review', async ({ page }) => {
  test.setTimeout(150 * 1000);
  const errors = await wire(page);
  // No screen-share prompt in a headless browser: behave like a phone (no getDisplayMedia)
  await page.addInitScript(() => { try { delete MediaDevices.prototype.getDisplayMedia; } catch { /* ignore */ } });
  const mongoose = breq('mongoose');
  const Mock = model('MockTestAttempt');
  await Mock.deleteMany({ userId: student._id });
  const run = await Mock.create({
    userId: student._id, status: 'in-progress', progress: 'reading',
    bundle: { readingTestId: readingTest._id, readingTestName: readingTest.name, writingExamId: new mongoose.Types.ObjectId() },
    steps: { listening: { completedAt: new Date() } },
  });
  await page.goto(`${APP}mock=${run._id}&skill=reading`);
  // no list, no "Chọn chế độ": the assigned test opens at once
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page.locator('#ews-mode-select-modal:not(.hidden)')).toHaveCount(0);
  await expect(page.locator('#screen-list')).toBeHidden();
  await firstInput(page).fill('pollen');
  await page.locator('#screen-exam .cd-submit-top').click();
  await page.locator('#modal-submit .btn-primary').click();
  await expect(page.locator('#reading-done-overlay')).toBeVisible();
  await expect.poll(async () => (await Mock.findById(run._id).lean()).progress, { timeout: 15000 }).toBe('writing');
  const rec = await Mock.findById(run._id).lean();
  expect(rec.steps.reading.completedAt).toBeTruthy();
  expect(rec.steps.reading.attemptId).toBeTruthy();
  expect(errors).toEqual([]);
  await page.locator('#reading-done-overlay .mock-done-btn').click();
  // writing.html sends it on to the app's Writing page (live since 2026-12-03)
  await expect(page).toHaveURL(new RegExp(`/app/writing\\?mock=${run._id}&skill=writing`));

  // Lịch sử thi thử → "Xem lại Reading" opens that attempt in the app
  await page.goto(`${BASE}/app/review-history?view=mock`);
  errors.length = 0; // writing.html is another page, not under test here
  const link = page.locator('a', { hasText: 'Xem lại Reading' }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/app/reading\\?review=${rec.steps.reading.attemptId}`));
  await expect(page.locator('#screen-review')).toBeVisible();
  await expect(page.locator('#review-questions-inner')).toContainText('pollen');
  // the old address of a review lands there too
  await page.goto(`${BASE}/reading.html?review=${rec.steps.reading.attemptId}`);
  await expect(page).toHaveURL(`${APP}review=${rec.steps.reading.attemptId}`);
  await expect(page.locator('#screen-review')).toBeVisible();
  await Mock.deleteMany({ userId: student._id });
  expect(errors).toEqual([]);
});

test('phone: the list and a passage fit the screen, nothing scrolls sideways', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const mode of ['full', 'single']) {
    const sel = mode === 'full' ? '.test-card' : '.practice-card[data-pid]';
    await page.goto(`${APP}mode=${mode}`);
    await expect(page.locator(sel).first()).toBeVisible();
    const [x, , w] = await box(page, sel);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + w).toBeLessThanOrEqual(390);
    expect(await noSideScroll(page)).toBe(true);
    await shot(page, `phone-list-${mode}`);
  }
  await page.goto(`${APP}passageId=${singles[1]._id}&exam=practice`);
  await pickPracticeIfAsked(page);
  await expect(page.locator('#screen-retry')).toBeVisible();
  await expect(page.locator('#retry-passage-inner')).toContainText(singles[1].title.split(' ')[0]);
  for (const sel of ['#screen-retry .exam-bar', '#retry-cd-footer', '#retry-passage', '#retry-questions']) {
    await expect(page.locator(sel).first()).toBeVisible();
  }
  expect(await noSideScroll(page)).toBe(true);
  await page.locator('#screen-retry .exam-exit-btn').click();
  await page.locator('#modal-retry-exit .btn-danger').click();
  expect(errors).toEqual([]);
});
