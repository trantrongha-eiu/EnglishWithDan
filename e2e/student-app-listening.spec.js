// @ts-check
/**
 * Listening moved to the React app (/app/listening). Runs the new page
 * against the REAL backend (in-memory MongoDB) with real exam sections
 * (e2e/fixtures/listening-sections.json: one 4-part test + two "Bài lẻ"
 * sections, from the Vol 1 seeding drafts) and a silent local audio file,
 * (the old static page and its ?legacy=1 fallback were retired on
 * 2026-12-04, so the "same as the old page" comparisons became checks of
 * the app on its own).
 *
 * Run: npx playwright test e2e/student-app-listening.spec.js --workers=1
 *      (own port 3143, allowed through the backend's FRONTEND_URL)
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
const PORT = Number(process.env.E2E_PORT || 3143); // own port; added to the backend's CORS list below
const BASE = `http://localhost:${PORT}`;
const AUDIO = `${BASE}/e2e-audio.wav`;
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.woff2': 'font/woff2', '.webp': 'image/webp',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));
const model = (name) => require(path.join(BACKEND, 'models', name));
const FIX = require('./fixtures/listening-sections.json');
// Word timing for "Nghe lại đoạn này": ten words a second
const { encodeTiming } = require(path.join(BACKEND, 'services', 'transcriptTimingService'));
FIX.test.forEach((s) => { s.transcriptTiming = encodeTiming(s.transcript.split(/\s+/).filter(Boolean).map((_, i) => [i / 10, i / 10 + 0.08])); });

// 30 s of silence, 8 kHz mono 8-bit PCM
function silentWav(seconds = 30) {
  const n = 8000 * seconds;
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
const WAV = silentWav();

let mongod, apiServer, staticServer, apiBase, student, token, lsTest, singles, gapAnswers;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('student_app_listening_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_listening_student' });
  token = users.signTokenFor(student);

  // One full test (4 parts, one recording) …
  lsTest = await model('ListeningTest').create({
    name: 'Vol 99 - Test 5', seriesName: 'Vol 99', testNumber: 5, isActive: true, audioUrl: AUDIO, audioDuration: 30,
    sections: FIX.test.map((s) => ({ ...s, audioUrl: '' })),
  });
  // … and the Bài lẻ sections: the test's 4 parts + two more. The first
  // extra one has a published Gap-fill, the second a published Warm-up.
  const tr = FIX.singles[0].transcript;
  gapAnswers = [];
  let template = tr;
  for (const w of tr.match(/\b[a-z]{7,}\b/g).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3)) {
    gapAnswers.push(w);
    template = template.replace(new RegExp(`\\b${w}\\b`), `[[${gapAnswers.length}]]`);
  }
  const Section = model('ListeningSection');
  singles = await Section.create([
    ...FIX.test.map((s) => ({ ...s, isActive: true, audioUrl: AUDIO, audioDuration: 30 })),
    { ...FIX.singles[0], isActive: true, audioUrl: AUDIO, audioDuration: 30, gapFillTemplate: template, gapFillAnswers: gapAnswers,
      gapFillPublished: true, gapFillGlossary: gapAnswers.map((w) => ({ word: w, meaning: `nghĩa ${w}`, partOfSpeech: 'adj' })) },
    { ...FIX.singles[1], isActive: true, audioUrl: AUDIO, audioDuration: 30, warmUpPublished: true,
      warmUp: { synonyms: [{ keyword: 'feedback', answer: 'comments' }], paraphrases: [{ question: 'What did the tutor say?', evidence: 'The tutor said it was ____ written.', answer: 'well' }] } },
  ]);
  // Listening Tips: the real lessons
  const tips = ['foundations', 'wordTypePrediction', 'byQuestionType', 'byBand'].flatMap((f) => require(path.join(BACKEND, 'scripts', 'listeningTipsData', f)));
  await model('ListeningTip').create(tips);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiServer.keepAliveTimeout = 120 * 1000; // the default 5 s closes idle sockets just as a poll reuses them (ECONNRESET)
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/e2e-audio.wav') {
      // byte ranges, as R2 serves them: without them the browser can't seek
      const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      const from = r ? Number(r[1]) : 0; const to = r && r[2] ? Math.min(Number(r[2]), WAV.length - 1) : WAV.length - 1;
      res.writeHead(r ? 206 : 200, { 'Content-Type': 'audio/wav', 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes',
        ...(r ? { 'Content-Range': `bytes ${from}-${to}/${WAV.length}` } : {}) });
      res.end(WAV.subarray(from, to + 1)); return;
    }
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    if (p === '/app') p = '/app/index.html';
    if (p === '/listening') p = '/listening.html';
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
    localStorage.setItem('ews_onboarding_tour_v2_listening.html', '1');
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }); };
const APP = `${BASE}/app/listening?`;
const go = async (page, route) => {
  await page.waitForFunction(() => typeof window.ewsNavigate === 'function');
  return page.evaluate((r) => window.ewsNavigate(r), route);
};
const examInput = (page) => page.locator('#questions-panel input.fill-input, #questions-panel input.fill-input-inline').first();
const practiceInput = (page) => page.locator('#lt-practice-questions-inner input.fill-input, #lt-practice-questions-inner input.fill-input-inline').first();
const allAudioPaused = (page) => page.evaluate(() => [...document.querySelectorAll('audio')].every((a) => a.paused));

// "Chọn chế độ" shows on some links only — pick Luyện tập when it does
async function pickPracticeIfAsked(page) {
  const btn = page.locator('#ews-ms-practice-btn');
  try { await btn.waitFor({ state: 'visible', timeout: 3000 }); } catch { return; }
  await btn.click();
}

// A Bài lẻ section checked: the "Nộp bài xong rồi" reminder may pop up over it
async function checkSection(page) {
  await page.locator('#screen-practice .cd-submit-top').click();
  await expect(page.locator('#lt-practice-questions-inner .ls-result-bar')).toBeVisible();
  const close = page.locator('#psr-backdrop .psr-close');
  try { await close.waitFor({ state: 'visible', timeout: 2000 }); await close.click(); } catch { /* not shown */ }
}

async function startPractice(page, url) {
  await page.goto(url);
  await page.locator(`#tcard-${lsTest._id} .tid-act`).first().click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(examInput(page)).toBeVisible();
}

async function submitExam(page) {
  await page.locator('#screen-exam .cd-submit-top').click();
  await page.locator('#modal-submit .btn-primary').click();
  await expect(page).toHaveURL(/[?&]review=/);
}

// What the list shows
const listSnapshot = (page) => page.evaluate(() => ({
  title: document.getElementById('ls-mode-title')?.textContent.trim(),
  tabs: [...document.querySelectorAll('.rmode-tabs-bar button')].map((b) => [b.textContent.trim(), b.classList.contains('rmode-active')]),
  // the old markup had whitespace between tags; React has none
  cards: [...document.querySelectorAll('.test-card')].map((c) => c.innerText.replace(/\s+/g, '')),
  sections: [...document.querySelectorAll('.practice-card')].map((c) => c.innerText.replace(/\s+/g, '')).sort(),
  plTabs: [...document.querySelectorAll('#lele-picker-lt .plele-tab')].filter((b) => b.offsetParent).map((b) => [b.textContent.replace(/\s+/g, ' ').trim(), b.classList.contains('plele-active')]),
  done: document.getElementById('lt-practice-done-count')?.textContent,
}));
// Where an element sits once the entrance animations are over
async function box(page, sel) {
  await page.evaluate(() => document.fonts.ready); // web fonts change the header height
  const at = () => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; });
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const cur = await at();
    if (prev && cur.join() === prev.join()) return cur;
    prev = cur;
    await page.waitForTimeout(150);
  }
  return prev;
}
const noSideScroll = (page) => page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1);

test('old links land on /app/listening; the list shows the bank', async ({ page }) => {
  const errors = await wire(page);
  for (const [from, to] of [
    ['/listening.html', '/app/listening?mode=full'],
    ['/listening.html?mode=single&part=3', '/app/listening?mode=single&part=3'],
    ['/listening.html?legacy=1&mode=single', '/app/listening?mode=single'], // the retired fallback lands in the app too
  ]) {
    await page.goto(BASE + from);
    await expect(page).toHaveURL(BASE + to);
  }
  await page.goto(`${APP}mode=full`);
  await expect(page.locator(`#tcard-${lsTest._id}`)).toBeVisible();
  const full = await listSnapshot(page);
  expect(full.tabs.filter(([, on]) => on)).toHaveLength(1);
  await shot(page, 'list-full');
  await page.goto(`${APP}mode=single`);
  await expect(page.locator('.practice-card:not(.practice-card-sk)').first()).toBeVisible();
  await expect.poll(async () => (await listSnapshot(page)).sections.length).toBeGreaterThan(0);
  await shot(page, 'list-single');
  // Same font students saw on listening.html (Inter: Poppins was never loaded there)
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Inter/);
  // The account dock is the vocab home's only
  await expect(page.locator('#navCornerDock')).toBeHidden();
  expect(errors).toEqual([]);
});

test('menu: Full đề / Bài lẻ / Tips switch in place, filters and search work', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=full`);
  await expect(page.locator('.test-card')).toHaveCount(1);
  const menuItem = (label) => page.locator('.nav-dropdown:has(> a[href="/app/listening"]) .nav-dd-menu a', { hasText: label }).first();
  await expect(menuItem('Full đề')).toHaveClass(/active/);
  await page.evaluate(() => { window.__sameDoc = 1; });

  await page.locator('.nav-dropdown > a[href="/app/listening"]').hover();
  await menuItem('Bài lẻ').click();
  await expect(page).toHaveURL(`${APP}mode=single`);
  await expect(page.locator('.practice-card')).toHaveCount(6);
  await expect(menuItem('Bài lẻ')).toHaveClass(/active/);
  await expect(page.locator('#lt-practice-done-count')).toHaveText('0/6 đã làm');
  await page.mouse.move(640, 700); // the dropdown closes
  await expect(page.locator('.nav-dropdown:has(> a[href="/app/listening"]) .nav-dd-menu')).toBeHidden();
  // Section tab → its URL and its cards
  await page.locator('#lele-picker-lt .plele-tab[data-part="3"]').click();
  await expect(page).toHaveURL(`${APP}mode=single&part=3`);
  await expect(page.locator('.practice-card')).toHaveCount(2);
  // Search runs across every tab
  await page.locator('#lt-practice-search-input').fill('nanotechnology');
  await expect(page.locator('.practice-card')).toHaveCount(1);
  await expect(page.locator('.practice-card')).toContainText('Nanotechnology');
  await page.locator('#lt-practice-search-input').fill('');
  await expect(page.locator('.practice-card')).toHaveCount(2);
  // Dạng câu hỏi filter
  await page.locator('#lele-picker-lt .plele-tab[data-part="all"]').click();
  await expect(page.locator('.practice-card')).toHaveCount(6);
  await page.locator('#lt-qtype-filter input[type=checkbox]').first().check();
  await expect.poll(() => page.locator('.practice-card').count()).toBeLessThan(6);

  await go(page, '/listening?mode=tips');
  await expect(page.locator('.lst-lesson-item').first()).toBeVisible();
  await page.locator('.lst-lesson-item', { hasText: 'Chiến thuật 30 giây' }).click();
  await expect(page).toHaveURL(/tip=30-second-strategy/);
  // Full đề → Tips again in the same visit: still filled (a new panel is rendered)
  await page.locator('#ls-mode-full').click();
  await page.locator('#ls-mode-tips').click();
  await expect(page.locator('#lst-main-content .lst-hero-title')).toContainText('Chiến thuật 30 giây');
  // another page and back: the Tips panel fills again
  await go(page, '/inbox');
  await expect(page).toHaveURL(/\/app\/inbox/);
  await go(page, '/listening?mode=tips');
  await expect(page.locator('.lst-lesson-item').first()).toBeVisible();
  // no page load on the way
  expect(await page.evaluate(() => window.__sameDoc)).toBe(1);
  expect(errors).toEqual([]);
});

test('full test: answer, switch part, leave asks, resume, submit, review', async ({ page }) => {
  test.setTimeout(120 * 1000);
  const errors = await wire(page);
  await startPractice(page, `${APP}mode=full`);
  await expect(page).toHaveURL(new RegExp(`testId=${lsTest._id}&exam=practice`));
  // Practice: free controls (▶, ±10s, speed), no "plays once" overlay
  await expect(page.locator('#play-btn-ex')).toBeVisible();
  await expect(page.locator('#audio-start-overlay')).toBeHidden();
  await examInput(page).fill('independent country');
  await expect(page.locator('#cd-footer-ls')).toBeVisible();
  await page.locator('#cd-footer-ls').getByText('Part 2', { exact: true }).click();
  await expect(page.locator('#questions-panel')).toContainText('Photographing Red Squirrels');
  await page.locator('#play-btn-ex').click();
  await expect.poll(() => allAudioPaused(page)).toBe(false);

  // A menu link to Listening itself asks; staying keeps the test as it was
  await go(page, '/listening?mode=single');
  await expect(page.getByText('Rời bài đang làm?')).toBeVisible();
  await page.getByRole('button', { name: 'Ở lại làm bài' }).click();
  await expect(page.locator('#screen-exam')).toBeVisible();

  // Leaving for another page asks too; the answers stay for "Tiếp tục làm"
  await go(page, '/inbox');
  await page.getByRole('button', { name: 'Rời trang' }).click();
  await expect(page).toHaveURL(/\/app\/inbox/);
  await expect(page.locator('#globalTopNav')).toBeVisible();
  // the test's audio stopped with the page
  expect(await allAudioPaused(page)).toBe(true);
  await go(page, '/listening');
  await expect(page.locator('#resume-banner')).toBeVisible();
  await expect(page.locator('#resume-test-name')).toHaveText('Vol 99 - Test 5');
  await expect(page.locator('#resume-answered-count')).toHaveText('1/40 câu đã trả lời');
  await page.locator('.resume-btn-continue').click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await page.locator('#cd-footer-ls').getByText('Part 1', { exact: true }).click();
  await expect(examInput(page)).toHaveValue('independent country');

  await submitExam(page);
  await expect(page).toHaveURL(/\/app\/listening\?review=/);
  await expect(page.locator('#screen-review')).toBeVisible();
  await expect(page.locator('#transcript-body')).toContainText(FIX.test[0].transcript.split('\n').find((l) => l.trim().length > 30).trim().slice(0, 30));
  const attempt = await model('ListeningAttempt').findOne({ userId: student._id, testId: lsTest._id, status: 'completed' }).lean();
  expect(attempt).toBeTruthy();
  expect(attempt.correctCount).toBeGreaterThanOrEqual(1);

  // "Nghe lại đoạn này" next to "Review lỗi này": plays the quoted stretch, then stops by itself
  const wrap = page.locator('#screen-review .ri-toggle-wrap[data-qnum="2"]');
  await expect(wrap.locator('.ri-toggle-btn')).toBeVisible();
  const replay = wrap.locator('.ri-replay-btn');
  await expect(replay).toHaveText('Nghe lại đoạn này');
  const at = FIX.test[0].transcript.split(/\s+/).filter(Boolean).join(' ').split('Papua New Guinea has 7 million')[0].trim().split(' ').length / 10;
  const now = () => page.evaluate(() => [...document.querySelectorAll('audio')].find((a) => a.src.includes('e2e-audio')).currentTime);
  await replay.click();
  await expect(replay).toHaveText('Dừng');
  expect(await allAudioPaused(page)).toBe(false);
  expect(Math.abs(await now() - (at - 2))).toBeLessThan(1.5);
  await shot(page, 'review');
  await replay.click(); // pressed again → stops
  await expect(replay).toHaveText('Nghe lại đoạn này');
  expect(await allAudioPaused(page)).toBe(true);
  await replay.click();
  await expect(replay).toHaveText('Nghe lại đoạn này', { timeout: 15000 }); // ran to its end
  expect(await allAudioPaused(page)).toBe(true);
  expect(await now()).toBeLessThan(at + 6);
  // another part: its own buttons
  await page.evaluate(() => window.switchPart(1, true));
  await expect(page.locator('#screen-review .ri-replay-btn').first()).toBeVisible();

  // Back to the list ("Về trang chủ"): the card shows the result; "Xem lại lần cuối" opens it
  await page.locator('#screen-review .review-topbar .btn-ghost').click();
  await expect(page.locator('#screen-list')).toBeVisible();
  // first Listening test → "Nghe hiểu đầu tiên" badge (waits for the list)
  await page.getByRole('button', { name: 'Tuyệt vời!' }).click();
  await expect(page.locator('.tid-review-link')).toBeVisible();
  await page.locator('.tid-review-link').click();
  await expect(page.locator('#screen-review')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Bài lẻ: answer a section, check it, the result is saved; Back returns to the list', async ({ page }) => {
  const errors = await wire(page);
  const sec = singles[3]; // Nanotechnology (Part 4, all gap filling)
  await page.goto(`${APP}mode=single`);
  await page.locator(`.practice-card[data-pid="${sec._id}"] .practice-card-btn`).click();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-practice')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`sectionId=${sec._id}&part=4&exam=practice`));
  await practiceInput(page).fill('microscope');
  await expect(page.locator('#lt-practice-progress-txt')).toHaveText('1 / 10 câu');
  await checkSection(page);
  await expect(page.locator('#lt-practice-questions-inner .ls-result-bar')).toBeVisible();
  await expect.poll(() => model('ListeningPracticeAttempt').countDocuments({ userId: student._id, sectionId: sec._id })).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(`${APP}mode=single`);
  await expect(page.locator('#screen-list')).toBeVisible();
  await expect(page.locator(`.practice-card[data-pid="${sec._id}"] .practice-done-ribbon`)).toBeVisible();
  expect(await allAudioPaused(page)).toBe(true);
  expect(errors).toEqual([]);
});

test('Gap-fill and Warm-up open from their cards and close back to the list', async ({ page }) => {
  const errors = await wire(page);
  const [gap, warm] = [singles[4], singles[5]];
  await page.goto(`${APP}mode=single`);
  await page.locator(`.practice-card[data-pid="${gap._id}"] .practice-card-btn-gapfill`).click();
  await expect(page.locator('#screen-gapfill')).toBeVisible();
  await expect(page.locator('#gf-wordbank .gf-wb-item')).toHaveCount(3);
  const blanks = page.locator('#gf-transcript .gf-blank');
  await expect(blanks).toHaveCount(3);
  for (let i = 0; i < 3; i++) await blanks.nth(i).fill(i === 0 ? gapAnswers[0] : 'wrong');
  await page.locator('#gf-submit-btn').click();
  await expect(page.locator('#gf-result-bar')).toContainText('1/3');
  await page.locator('#screen-gapfill .exam-exit-btn').click();
  await expect(page.locator('#screen-list')).toBeVisible();

  await page.locator(`.practice-card[data-pid="${warm._id}"] .practice-card-btn-warmup`).click();
  await expect(page.locator('#screen-warmup')).toBeVisible();
  await expect(page.locator('#wu-body')).toContainText('feedback');
  await expect(page.locator(`.practice-card[data-pid="${warm._id}"] .practice-card-btn-warmup`)).toHaveText(/Warm-up trước khi nghe/);
  await page.locator('#screen-warmup .exam-exit-btn').click();
  await expect(page.locator('#screen-list')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a homework link opened later in the app still opens its section; gap-fill link too', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=single`);
  await expect(page.locator('.practice-card').first()).toBeVisible();
  await go(page, '/inbox');
  await expect(page).toHaveURL(/\/app\/inbox/);
  await go(page, `/listening?sectionId=${singles[0]._id}&exam=practice`);
  // Same as a fresh load of that link: the sticky Chọn chế độ popup
  await expect(page.locator('#ews-ms-practice-btn')).toBeVisible();
  await page.locator('#ews-ms-practice-btn').click();
  await expect(page.locator('#screen-practice')).toBeVisible();
  await expect(page.locator('#lt-practice-title')).toContainText(FIX.test[0].title);
  await page.locator('#screen-practice .exam-exit-btn').click();
  await page.locator('#modal-lt-practice-exit .btn-danger').click();
  await expect(page).toHaveURL(`${APP}mode=single&part=1`);

  await page.goto(`${BASE}/listening.html?gapfillId=${singles[4]._id}`);
  await expect(page).toHaveURL(`${APP}mode=single`);
  await expect(page.locator('#screen-gapfill')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Tips: a lesson opens from its link; Back between lessons', async ({ page }) => {
  const errors = await wire(page);
  await page.goto(`${APP}mode=tips&tip=keyword-highlighting`);
  await expect(page.locator('#lst-main-content .lst-content')).toBeVisible();
  await expect(page.locator('#lst-main-content .lst-hero-title')).toContainText('Highlight keyword');
  await expect(page.locator('.lst-lesson-item.active')).toContainText(/keyword/i);
  expect((await page.locator('#lst-main-content .lst-content').innerText()).trim().length).toBeGreaterThan(200);

  await page.locator('.lst-lesson-item', { hasText: 'Chiến thuật 30 giây' }).click();
  await expect(page).toHaveURL(/tip=30-second-strategy/);
  await page.goBack();
  await expect(page).toHaveURL(/tip=keyword-highlighting/);
  await expect(page.locator('#lst-main-content .lst-hero-title')).toContainText('Highlight keyword');
  // 🎧 Luyện tập at the end of the tip
  if (await page.locator('#lst-practice-slot').count()) {
    await expect(page.locator('#lst-practice-slot')).toBeVisible();
    await expect(page.locator('#lst-practice-slot')).not.toBeEmpty();
  }
  expect(errors).toEqual([]);
});

test('Bài lẻ reopened from history has "Nghe lại đoạn này" too', async ({ page }) => {
  const errors = await wire(page);
  const done = await model('ListeningPracticeAttempt').findOne({ userId: student._id, sectionId: singles[3]._id }).lean();
  await page.goto(`${APP}practiceReview=${done._id}`);
  const replay = page.locator('#lt-practice-questions-inner .ri-replay-btn').first();
  await replay.click();
  await expect(replay).toHaveText('Dừng');
  await replay.click();
  await expect(replay).toHaveText('Nghe lại đoạn này');
  expect(errors).toEqual([]);
});

test('Test Simulation: plays by itself after 10 s, no seek/speed, review after submit', async ({ page }) => {
  test.setTimeout(90 * 1000);
  const errors = await wire(page);
  // no camera/screen in a headless browser — the proctor stays out of the way
  await page.addInitScript(() => { try { delete MediaDevices.prototype.getDisplayMedia; } catch { /* ignore */ } });
  await page.goto(`${APP}mode=full`);
  await page.locator(`#tcard-${lsTest._id} .tid-act`).nth(1).click();
  const sim = page.locator('#ews-ms-sim-btn');
  await expect(sim).toBeEnabled({ timeout: 10000 });
  await sim.click();
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page).toHaveURL(/exam=simulation/);
  await expect(page.locator('#exam-audio-status')).toContainText('Auto-play in');
  await expect(page.locator('#play-btn-ex')).toBeHidden();
  await expect(page.locator('.exam-skip-btn').first()).toBeHidden();
  await expect(page.locator('#exam-audio-status')).toContainText(/Playing|Phát/, { timeout: 15000 });
  await examInput(page).fill('independent country');
  await page.locator('#screen-exam .cd-submit-top').click();
  await page.locator('#modal-submit .btn-primary').click();
  await expect(page.locator('#screen-result')).toBeVisible();
  await expect(page.locator('#result-band')).not.toHaveText('0.0');
  await page.locator('#screen-result .btn-primary').click();
  await expect(page.locator('#screen-review')).toBeVisible();
  expect(errors).toEqual([]);
});

test('full mock test step 1/4: starts straight into the test, records Listening, opens Reading', async ({ page }) => {
  test.setTimeout(150 * 1000);
  const errors = await wire(page);
  await page.addInitScript(() => { try { delete MediaDevices.prototype.getDisplayMedia; } catch { /* ignore */ } });
  const mongoose = breq('mongoose');
  const Mock = model('MockTestAttempt');
  await Mock.deleteMany({ userId: student._id });
  const run = await Mock.create({
    userId: student._id, status: 'in-progress', progress: 'listening',
    bundle: { listeningTestId: lsTest._id, listeningTestName: lsTest.name, readingTestId: new mongoose.Types.ObjectId(), writingExamId: new mongoose.Types.ObjectId() },
  });
  await page.goto(`${APP}mock=${run._id}&skill=listening`);
  // no list, no "Chọn chế độ": the assigned test opens at once
  await expect(page.locator('#screen-exam')).toBeVisible();
  await expect(page.locator('#ews-mode-select-modal:not(.hidden)')).toHaveCount(0);
  await expect(page.locator('#screen-list')).toBeHidden();
  await page.locator('#audio-start-overlay .aso-play-btn').click();
  await examInput(page).fill('independent country');
  await page.locator('#screen-exam .cd-submit-top').click();
  await page.locator('#modal-submit .btn-primary').click();
  await expect(page.locator('#listening-done-overlay')).toBeVisible();
  await expect.poll(async () => (await Mock.findById(run._id).lean()).progress, { timeout: 15000 }).toBe('reading');
  const rec = await Mock.findById(run._id).lean();
  expect(rec.steps.listening.attemptId).toBeTruthy();
  expect(errors).toEqual([]);
  await page.locator('#listening-done-overlay .aso-play-btn').click();
  await expect(page).toHaveURL(new RegExp(`/app/reading\\?mock=${run._id}&skill=reading`));

  // Lịch sử thi thử → "Xem lại Listening" opens that attempt in the app
  await Mock.updateOne({ _id: run._id }, { status: 'completed', progress: 'done' });
  await page.goto(`${BASE}/app/review-history?view=mock`);
  errors.length = 0;
  const link = page.locator('a', { hasText: 'Xem lại Listening' }).first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/app/listening\\?review=${rec.steps.listening.attemptId}`));
  await expect(page.locator('#screen-review')).toBeVisible();
  await Mock.deleteMany({ userId: student._id });
  expect(errors).toEqual([]);
});

test('opened from a course (?returnTo=): exit says "Về khóa học" and goes back there', async ({ page }) => {
  const errors = await wire(page);
  // the earlier tests' wrong answers left reviews waiting — that gate isn't under test here
  await model('AttemptReview').deleteMany({ userId: student._id });
  const back = '/app/inbox?from=course';
  await page.goto(`${APP}sectionId=${singles[5]._id}&exam=practice&returnTo=${encodeURIComponent(back)}`);
  await pickPracticeIfAsked(page);
  await expect(page.locator('#screen-practice')).toBeVisible();
  // checked: "Về khóa học" is the main button and goes back there
  await checkSection(page);
  const exitBtn = page.locator('#lt-practice-footer-btns .btn-primary', { hasText: 'Về khóa học' });
  await expect(exitBtn).toBeVisible();
  await exitBtn.click();
  await expect(page).toHaveURL(BASE + back);

  // In-app visit without returnTo: the old "Chọn bài khác" again
  await go(page, '/listening?mode=single');
  await page.locator(`.practice-card[data-pid="${singles[1]._id}"] .practice-card-btn`).click();
  await pickPracticeIfAsked(page);
  await expect(page.locator('#screen-practice')).toBeVisible();
  // a menu link mid-section asks (a section isn't saved)
  await go(page, '/inbox');
  await expect(page.getByText('không được lưu')).toBeVisible();
  await page.getByRole('button', { name: 'Ở lại làm bài' }).click();
  await checkSection(page);
  await expect(page.locator('#lt-practice-footer-btns .btn-ghost')).toHaveText(/Chọn bài khác/);
  await page.locator('#lt-practice-footer-btns .btn-ghost').click();
  await expect(page).toHaveURL(/\/app\/listening\?mode=single/);
  await expect(page.locator('#screen-list')).toBeVisible();
  expect(errors).toEqual([]);
});

test('phone: the list and a section fit the screen, nothing scrolls sideways', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const mode of ['full', 'single']) {
    const sel = mode === 'full' ? '.test-card' : '.practice-card:not(.practice-card-sk)';
    await page.goto(`${APP}mode=${mode}`);
    await expect(page.locator(sel).first()).toBeVisible();
    const [x, , w] = await box(page, sel);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + w).toBeLessThanOrEqual(390);
    expect(await noSideScroll(page)).toBe(true);
    await shot(page, `phone-list-${mode}`);
  }
  await page.goto(`${APP}sectionId=${singles[3]._id}&exam=practice`);
  await pickPracticeIfAsked(page);
  await expect(page.locator('#screen-practice')).toBeVisible();
  await expect(practiceInput(page)).toBeVisible();
  await expect(page.locator('#practice-audio-bar')).toBeVisible();
  await expect(page.locator('#lt-practice-questions')).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await page.locator('#screen-practice .exam-exit-btn').click();
  await page.locator('#modal-lt-practice-exit .btn-danger').click();
  expect(errors).toEqual([]);
});
