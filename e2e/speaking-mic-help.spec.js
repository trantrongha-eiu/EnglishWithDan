// @ts-check
/**
 * Speaking multi-question run (a homework topic set, ?topicSet=) with a mic
 * that doesn't work. 2026-12-19: a student did a Part 1 homework 4/4 on her
 * laptop and her phone, every answer came back empty (mic blocked / silent),
 * the run went to the end and only then said "hãy kiểm tra micro". Now the
 * run stops on the first answer with no voice and explains what's wrong:
 *   - mic blocked  → "Micro đang bị chặn" + "Bỏ qua câu này" moves on
 *   - silent mic   → "Không nghe thấy tiếng của bạn" + "Thử lại câu này"
 *                    re-asks the same question
 *   - working mic  → no popup, the run goes on as before
 * The browser's speech-to-text is removed (audio-only path, like iPhone /
 * Firefox) and getUserMedia is faked, so each case is deterministic.
 *
 * Run: npx playwright test e2e/speaking-mic-help.spec.js --workers=1
 *      (rebuild /app first: cd student-src && npm run build)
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

let mongod, apiServer, staticServer, apiBase, student, token, q1;

test.describe.configure({ mode: 'serial' });
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('speaking_mic_help_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  process.env.FRONTEND_URL = BASE; // CORS: this page's origin
  process.env.GEMINI_API_KEY = ''; // no real AI / Whisper calls from a test
  process.env.GROQ_API_KEY = '';
  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  student = await users.createPremiumStudent({ username: 'e2e_mic_help_student' });
  token = users.signTokenFor(student);
  [q1] = await model('SpeakingQuestion').create([
    { topic: 'Advertisements', part: 1, question: 'Do you like watching advertisements?', isActive: true },
    { topic: 'Advertisements', part: 1, question: 'Have you ever bought something because of an advert?', isActive: true },
  ]);

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    if (p === '/app') p = '/app/index.html';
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

// mic: 'blocked' (permission denied) | 'silent' (a stream with no sound) | 'voice' (a loud tone)
async function wire(page, mic) {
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
  await page.addInitScript(([t, u, kind]) => {
    if (window !== window.top) return;
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1');
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    localStorage.setItem('ews_onboarding_tour_v1_speaking.html', '1');
    // audio-only path: no browser speech-to-text
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
    // the examiner's voice: done at once (headless has no TTS voices)
    if (window.speechSynthesis) {
      window.speechSynthesis.speak = (utt) => setTimeout(() => { utt.onstart && utt.onstart(); utt.onend && utt.onend(); }, 50);
    }
    navigator.mediaDevices.getUserMedia = async () => {
      if (kind === 'blocked') throw new DOMException('Permission denied', 'NotAllowedError');
      const ac = new AudioContext();
      await ac.resume();
      const dest = ac.createMediaStreamDestination();
      if (kind === 'voice') {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        g.gain.value = 0.4;
        osc.connect(g).connect(dest);
        osc.start();
      }
      return dest.stream;
    };
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#bp-backdrop{display:none!important}';
      document.head.appendChild(st);
    });
  }, [token, JSON.stringify({ _id: String(student._id), id: String(student._id), username: student.username, role: 'student', email: student.email, plan: 'premium', createdAt: student.createdAt }), mic]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }); };

async function startRun(page) {
  await page.goto(`${BASE}/app/speaking?topicSet=${q1._id}`);
  await page.getByRole('button', { name: 'Bắt Đầu' }).click();
  await expect(page.locator('#seq-progress')).toHaveText('1/2', { timeout: 15000 });
  await expect(page.locator('#seq-rec-status')).toContainText('Đang ghi âm', { timeout: 15000 });
  await page.waitForTimeout(2000); // the level meter needs ≥1 s of samples
}

test('mic blocked: the run stops on question 1 and says how to unblock it; "Bỏ qua" moves on', async ({ page }) => {
  const errors = await wire(page, 'blocked');
  await startRun(page);
  await page.locator('#seq-btn-confirm').click();
  const help = page.locator('#sp-mic-help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Micro đang bị chặn');
  await expect(help).toContainText('Microphone access'); // Windows steps on a desktop UA
  await expect(page.locator('#seq-progress')).toHaveText('1/2');
  await shot(page, 'mic-help-blocked');
  // the live test says it's still blocked
  await help.getByRole('button', { name: /Thử micro/ }).click();
  await expect(help.locator('[data-mic-status]')).toContainText('bị chặn');
  await help.getByRole('button', { name: 'Bỏ qua câu này' }).click();
  await expect(help).toHaveCount(0);
  await expect(page.locator('#seq-progress')).toHaveText('2/2');
  expect(errors).toEqual([]);
});

test('silent mic: "Không nghe thấy tiếng của bạn"; "Thử lại câu này" asks the same question again', async ({ page }) => {
  const errors = await wire(page, 'silent');
  await startRun(page);
  await page.locator('#seq-btn-confirm').click();
  const help = page.locator('#sp-mic-help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Không nghe thấy tiếng của bạn');
  await shot(page, 'mic-help-silent');
  await help.getByRole('button', { name: /Thử lại câu này/ }).click();
  await expect(help).toHaveCount(0);
  await expect(page.locator('#seq-progress')).toHaveText('1/2');
  await expect(page.locator('#seq-rec-status')).toContainText('Đang ghi âm', { timeout: 15000 });
  expect(errors).toEqual([]);
});

test('working mic: no popup, the run goes on', async ({ page }) => {
  const errors = await wire(page, 'voice');
  await startRun(page);
  await page.locator('#seq-btn-confirm').click();
  await expect(page.locator('#seq-progress')).toHaveText('2/2');
  await expect(page.locator('#sp-mic-help')).toHaveCount(0);
  expect(errors).toEqual([]);
});

// Not about the mic, found on the way: the run's "Thoát" confirm was built but
// hidden by speaking.css (.modal-overlay shows only with .open), so "Thoát"
// did nothing mid-run.
test('"Thoát" mid-run shows its confirm, and leaving works', async ({ page }) => {
  const errors = await wire(page, 'voice');
  await startRun(page);
  await page.locator('.sp-topbar-back', { hasText: 'Thoát' }).filter({ visible: true }).click();
  const dlg = page.locator('#shared-confirm-modal');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('Thoát bài thi thử?');
  await shot(page, 'exit-confirm');
  await dlg.locator('#shared-confirm-ok').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#screen-practice')).toBeVisible();
  expect(errors).toEqual([]);
});
