// @ts-check
/**
 * Vocab homework in the notebook practice screen tells the student when it
 * is DONE (students practised the whole required list and never heard
 * they could stop — 2026-12-11):
 *  - "📚 Bộ từ của lớp" (?src=hw): live goal card + "Xong bài tập từ vựng
 *    rồi" popup on the answer that completes it; "Dừng học" leaves.
 *  - "Học N từ trong sổ" quota in a book: same popup; the results screen
 *    says where the homework stands when it isn't done yet.
 * Real backend on an in-memory MongoDB, the built frontend/ served as the
 * host does — production is never touched.
 *
 * Run: npx playwright test e2e/vocab-homework-reached.spec.js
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
  const uri = mongod.getUri('vocab_hw_reached_e2e');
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

// Answer the quiz question on screen right (meanings[word]) or wrong.
async function answerQuiz(page, meanings, right = true) {
  const card = page.locator('.question-card');
  await expect(card.locator('.answer-option').first()).toBeVisible();
  const word = (await card.locator('.question-text strong').textContent() || '').trim();
  const meaning = meanings[word.toLowerCase()];
  expect(meaning, `meaning of "${word}"`).toBeTruthy();
  const opt = right
    ? card.locator('.answer-option', { hasText: meaning }).first()
    : card.locator('.answer-option').filter({ hasNotText: meaning }).first();
  await opt.click();
  return word;
}
const nextQ = (page) => page.locator('.btn-next').click();

const LIST = [
  { word: 'mitigate', meaning: 'giảm nhẹ' },
  { word: 'sustainable', meaning: 'bền vững' },
  { word: 'deteriorate', meaning: 'xấu đi' },
  { word: 'alleviate', meaning: 'làm dịu' },
];
const MEAN = Object.fromEntries(LIST.map((w) => [w.word, w.meaning]));

test('Bộ từ của lớp: card in session, "xong rồi" popup on the completing answer, Dừng học leaves', async ({ page }) => {
  const { student, assignment } = await classWith([{ kind: 'vocab_list', title: 'Environment', words: LIST }]);
  const item = assignment.resources.find((r) => r.kind === 'vocab_list');
  const errors = await wire(page, student);
  await page.goto(`${BASE}/app/dashboard/practice?src=hw&a=${assignment._id}&i=${item._id}&mode=quiz`);

  const card = page.locator('.vgoal-wrap--session .vgoal');
  await expect(card).toContainText('Environment');
  await expect(card).toContainText('Đã luyện 0/4');
  // 4 words, need 3 right: 2 right + 1 wrong → not done yet
  await answerQuiz(page, MEAN, true); await nextQ(page);
  await answerQuiz(page, MEAN, false); await nextQ(page);
  await answerQuiz(page, MEAN, true);
  await expect(page.locator('.vgoal-reached')).toHaveCount(0);
  await nextQ(page);
  await shot(page, 'hw-list-before-done');
  // the 4th new word right → 4 practised, 3 right = done
  let q = (await page.locator('.question-number').textContent()) || '';
  // a missed word comes back ~4 later; skip past repeats until the 4th distinct word
  while (/ôn lại/i.test(q)) { await answerQuiz(page, MEAN, true); await nextQ(page); q = (await page.locator('.question-number').textContent()) || ''; }
  await answerQuiz(page, MEAN, true);
  const pop = page.locator('.vgoal-reached');
  await expect(pop).toBeVisible();
  await expect(pop).toContainText('Xong bài tập từ vựng rồi');
  await expect(pop).toContainText('Environment');
  await expect(pop).toContainText('3');
  await shot(page, 'hw-list-reached');
  await pop.getByRole('button', { name: 'Dừng học' }).click();
  await expect(page).toHaveURL(/\/app\/dashboard\/?$/);

  // the server agrees, and a new start says so
  const mine = await api(student, 'GET', '/api/assignments/mine');
  const r = mine.assignments[0].resources.find((x) => x.kind === 'vocab_list');
  expect(r.completed).toBe(true);
  expect(errors).toEqual([]);
});

test('Học N từ trong sổ: popup when the quota is reached; results say what is missing otherwise', async ({ page }) => {
  const { createVocabBook } = require(path.join(BACKEND, 'tests', 'factories', 'contentFactory'));
  const { student } = await classWith([{ kind: 'vocab_goal', wordCount: 5, bookSlot: null }]);
  const words = [...LIST, { word: 'exacerbate', meaning: 'làm trầm trọng thêm' }, { word: 'curb', meaning: 'kiềm chế' }];
  const book = await createVocabBook({ userId: student._id, name: 'Môi trường', words });
  const meanings = Object.fromEntries(words.map((w) => [w.word, w.meaning]));
  const errors = await wire(page, student);

  // first run: 5 words, 3 right → stop → results explain what is missing
  await page.goto(`${BASE}/app/dashboard/book/${book._id}/practice?mode=quiz`);
  await expect(page.locator('.vgoal-wrap--session .vgoal')).toContainText('Học 5 từ');
  // the 3rd and 4th new words wrong, everything else right → 5 practised, 3 right (need 4)
  const seen = new Set();
  while (seen.size < 5) {
    const repeat = /ôn lại/i.test((await page.locator('.question-number').textContent()) || '');
    const w = await answerQuiz(page, meanings, repeat || (seen.size !== 2 && seen.size !== 3));
    if (!repeat) seen.add(w);
    await expect(page.locator('.vgoal-reached')).toHaveCount(0);
    await nextQ(page);
  }
  await page.locator('.vp-stop-btn').click();
  await page.getByRole('button', { name: 'Thoát' }).click();
  const note = page.locator('.vgoal-result-row');
  await expect(note).toContainText('chưa xong');
  await expect(note).toContainText('Cần thêm');
  await shot(page, 'goal-results-missing');

  // "Ôn lại từ sai": the missed words right in a new run → quota reached
  await page.getByRole('button', { name: /Ôn lại \d+ từ sai/ }).first().click();
  const pop = page.locator('.vgoal-reached');
  for (let i = 0; i < 4 && !(await pop.isVisible()); i++) {
    await answerQuiz(page, meanings, true);
    if (await pop.isVisible()) break;
    await nextQ(page);
  }
  await expect(pop).toBeVisible();
  await expect(pop).toContainText('học 5 từ');
  await shot(page, 'goal-reached');
  await pop.getByRole('button', { name: 'Dừng học' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/dashboard/book/${book._id}$`));
  expect(errors).toEqual([]);
});
