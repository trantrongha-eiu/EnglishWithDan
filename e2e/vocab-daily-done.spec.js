// @ts-check
/**
 * 📅 Học từ vựng bắt buộc — the done screen says plainly whether the student
 * can stop (2026-12-11): "Phiên 2 cũng đã đến giờ" + "Bắt đầu phiên 2" when
 * the next one is already due (the lock stays), "Đã xong 2/2 phiên hôm nay —
 * bạn có thể dừng học" at the end of the day.
 * Real backend on an in-memory MongoDB, the built frontend/ served as the
 * host does — production is never touched.
 *
 * Run: npx playwright test e2e/vocab-daily-done.spec.js
 *      E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PROD_API = 'https://englishwithdan.onrender.com';
const PORT = 3000; // an origin the backend's CORS list accepts
const BASE = `http://localhost:${PORT}`;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, users;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(240 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('vocab_daily_done_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';
  await breq('mongoose').connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));

  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    if (p.endsWith('/')) p += 'index.html';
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

const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }) : null);

async function wire(page, user) {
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
    return route.abort();
  });
  const token = users.signTokenFor(user);
  await page.addInitScript(([t, u]) => {
    localStorage.setItem('token', t);
    localStorage.setItem('user', u);
    localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
  }, [token, JSON.stringify({
    _id: String(user._id), id: String(user._id), username: user.username, role: user.role,
    email: user.email, plan: user.plan || 'premium', createdAt: user.createdAt,
  })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function api(user, method, url, body) {
  const res = await fetch(apiBase + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${users.signTokenFor(user)}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${JSON.stringify(json)}`);
  return json;
}

async function classWith(resources) {
  const { createClassGroup, enrollStudent } = require(path.join(BACKEND, 'tests', 'factories', 'classFactory'));
  const teacher = await users.createTeacher();
  const student = await users.createPremiumStudent({ extra: { targetBand: 6 } });
  const cls = await createClassGroup({ teacher });
  await enrollStudent(cls, student);
  const { assignment } = await api(teacher, 'POST', `/api/classes/${cls._id}/assignments`, { title: 'Buổi 5', resources });
  return { student, assignment };
}

// Every question of a daily session answered right through the API except
// the last test question, which is left for the page. Returns that question
// with the index of its right option (or the word to type).
async function runAllButLast(student, sessionId) {
  const VocabBook = require(path.join(BACKEND, 'models', 'VocabBook'));
  let { session: s } = await api(student, 'GET', `/api/vocabbook/daily/session/${sessionId}`);
  const book = await VocabBook.findById(s.bookId).lean();
  const words = new Map(book.words.map((w) => [String(w._id), w]));
  const right = (q) => {
    const w = words.get(String(q.wordId));
    if (q.kind === 'type') return { text: w.word };
    return { choice: q.options.indexOf(q.kind === 'word' ? w.word : w.meaning) };
  };
  for (const q of s.review) await api(student, 'POST', `/api/vocabbook/daily/session/${sessionId}/answer`, { qid: q.qid, ...right(q) });
  if (s.learn.length) await api(student, 'POST', `/api/vocabbook/daily/session/${sessionId}/seen`, { wordIds: s.learn.map((c) => c.wordId) });
  const tests = s.test;
  for (const q of tests.slice(0, -1)) await api(student, 'POST', `/api/vocabbook/daily/session/${sessionId}/answer`, { qid: q.qid, ...right(q) });
  const lastQ = tests[tests.length - 1];
  return { q: lastQ, ans: right(lastQ) };
}

async function answerOnPage(page, { q, ans }) {
  const card = page.locator('.vd-q');
  await expect(card).toBeVisible();
  if (q.kind === 'type') {
    await card.locator('.vd-type input').fill(ans.text);
    await card.getByRole('button', { name: 'Kiểm tra' }).click();
  } else {
    await card.locator('.vd-opt').nth(ans.choice).click();
  }
  await expect(card.locator('.vd-feedback.is-right')).toBeVisible();
  await card.getByRole('button', { name: /Tiếp/ }).click();
}

test('done screen: "phiên 2 đã đến giờ" + start button, then "đã xong 2/2 — dừng được"', async ({ page }) => {
  test.setTimeout(180 * 1000);
  const ClassGroup = require(path.join(BACKEND, 'models', 'ClassGroup'));
  const ClassEnrollment = require(path.join(BACKEND, 'models', 'ClassEnrollment'));
  const Settings = require(path.join(BACKEND, 'models', 'VocabDailySettings'));
  // session 2 opens at once whichever rule is live (fixed times or a gap)
  await Settings.deleteMany({});
  await Settings.create({ _singleton: 'main', sessionTimes: ['00:00', '00:01'], minGapHours: 0 });
  const teacher = await users.createTeacher();
  const student = await users.createPremiumStudent({ extra: { targetBand: 4 } });
  const cls = await ClassGroup.create({ name: 'Lớp E2E', teacherId: teacher._id, vocabLevelKey: 'ielts4' });
  await ClassEnrollment.create({ classId: cls._id, studentId: student._id });
  const errors = await wire(page, student);

  const s1 = (await api(student, 'POST', '/api/vocabbook/daily/start', {})).session;
  const last1 = await runAllButLast(student, s1._id);
  await page.goto(`${BASE}/app/vocab-daily?s=${s1._id}`);
  await answerOnPage(page, last1);
  const verdict = page.locator('.vd-done-verdict');
  await expect(page.locator('.vd-done h1')).toContainText('Xong phiên 1');
  await expect(verdict).toContainText('Phiên 2 cũng đã đến giờ');
  await expect(verdict).toContainText('vẫn khóa');
  await expect(page.locator('.vd-done')).not.toContainText('đã được mở');
  // 🔥 is a flame count, never "Chuỗi ngày học"; a 0 is explained
  await expect(page.locator('.vd-fire')).toContainText('Chuỗi lửa');
  await expect(page.locator('.vd-done')).not.toContainText('Chuỗi ngày học');
  await shot(page, 'daily-done-next-due');

  await page.getByRole('button', { name: 'Bắt đầu phiên 2' }).click();
  await expect(page.locator('.vd-run-title')).toContainText('Phiên 2 hôm nay');
  const s2id = new URL(page.url()).searchParams.get('s');
  expect(s2id).toBeTruthy();
  const last2 = await runAllButLast(student, s2id);
  await page.reload();
  await answerOnPage(page, last2);
  await expect(page.locator('.vd-done h1')).toContainText('Xong phiên 2');
  await expect(verdict).toContainText('Đã xong 2/2 phiên hôm nay — bạn có thể dừng học');
  await expect(verdict).toContainText('đã mở');
  await expect(page.locator('.vd-fire')).toContainText('Chuỗi lửa');
  await shot(page, 'daily-done-all');
  const gate = await api(student, 'GET', '/api/vocabbook/daily/gate');
  expect(gate).toMatchObject({ locked: false, completed: 2 });
  expect(errors).toEqual([]);
});
