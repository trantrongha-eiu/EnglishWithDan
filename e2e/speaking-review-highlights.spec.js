// @ts-check
/**
 * Teacher highlights on a Speaking answer (teacherReview.highlights —
 * 🔴 lỗi / 🟡 chưa tự nhiên):
 *  - admin grading modal (/admin/submission-reviews → ReviewGradeModal):
 *    copy prompt / transcript, paste an outside AI's reply, live preview,
 *    marks painted on the transcript, edit marks, save sends them;
 *  - admin Speaking → Lịch sử luyện: "🧑‍🏫 Chấm" opens the same modal;
 *  - student Speaking Lịch sử modal + course Lịch sử show the marks.
 * Built frontend/ is served locally; the API is a mock, production is never touched.
 *
 * Run: npx playwright test e2e/speaking-review-highlights.spec.js
 *      E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(__dirname, '..', 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
const ADMIN = { _id: 'a1', id: 'a1', username: 'admin', firstName: 'Quản', lastName: 'Trị', role: 'admin' };
const STUDENT = { _id: 'u1', id: 'u1', username: 'an', firstName: 'An', lastName: 'Trần', role: 'student', plan: 'premium', isPremium: true };
let BASE = '';
let server;

test.describe.configure({ mode: 'serial' });
// tall viewport: the grading modal scrolls inside 74vh — screenshots show all of it
test.use({ viewport: { width: 1280, height: 2600 } });

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (p.startsWith('/admin/') && !p.startsWith('/admin/assets/')) p = '/admin/index.html';
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  BASE = `http://localhost:${server.address().port}`;
});
test.afterAll(() => new Promise((r) => server.close(r)));

const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }) : null);

const TRANSCRIPT = "Well, I am agree that reading is good. In my opinion I think it make me relax after a stressful day, and I don’t have much free time nowadays, with the development of technology.";
const MARKS = [
  { quote: 'I am agree', type: 'error', fix: 'I agree', note: '"agree" là động từ, không dùng "am".' },
  { quote: 'In my opinion I think', type: 'unnatural', fix: 'Personally, I think', note: 'Lặp ý — chỉ cần một cụm.' },
  { quote: 'it make me relax', type: 'error', fix: 'it helps me relax', note: 'Chia động từ ngôi 3 số ít; "help" tự nhiên hơn.' },
  { quote: 'with the development of technology', type: 'unnatural', fix: '', note: 'Cụm sáo rỗng, văn viết.' },
];
const AI_REPLY = 'Đây là kết quả:\n```json\n' + JSON.stringify({
  noGenuineAnswer: false,
  criteria: {
    fluencyCoherence: { band: 6, feedback: 'Khá trôi chảy.' },
    lexicalResource: { band: 5.5, feedback: 'Từ vựng cơ bản.' },
    grammaticalRangeAccuracy: { band: 5.5, feedback: 'Còn lỗi chia động từ.' },
    pronunciation: { band: null },
  },
  overallFeedback: 'Trả lời đúng ý nhưng còn lỗi ngữ pháp cơ bản.',
  priorityImprovements: ['Chia động từ ngôi 3', 'Bớt cụm sáo rỗng', 'Thêm ví dụ cá nhân'],
  highlights: MARKS,
}) + '\n```';

const ATTEMPT = {
  _id: 's1', part: 1, topic: 'Reading', question: 'Do you like reading?', transcript: TRANSCRIPT, status: 'analyzed',
  createdAt: new Date().toISOString(), duration: 25,
  aiFeedback: { overallBand: 6, fluency: 6, vocabulary: 6, grammar: 5.5, pronunciation: null, overallFeedback: 'Ổn.' },
};

async function mockApi(page, user, handler) {
  const log = [];
  await page.addInitScript((u) => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
  }, user);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api/, '');
    if (req.method() !== 'GET') log.push({ method: req.method(), path: p, body: req.postDataJSON ? safeJson(req) : null });
    let body = handler(p, req, u) || { success: true };
    if (/\/(auth\/me|user\/profile|users\/me)$/.test(p)) body = { success: true, user };
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { log, errors };
}
function safeJson(req) { try { return req.postDataJSON(); } catch { return null; } }

function adminHandler(state) {
  return (p, req) => {
    if (p === '/admin/sidebar-badges') return { success: true, onlineUsers: [], pendingReviews: 0 };
    if (p === '/admin/submission-reviews/counts') return { success: true, counts: { writing: 0, speaking: 1 } };
    if (p === '/admin/submission-reviews' && req.method() === 'GET') {
      return { success: true, total: 1, page: 1, limit: 30, rows: [{
        source: 'speaking', id: 's1', createdAt: ATTEMPT.createdAt, student: { id: 'u1', name: 'An Trần', username: 'an' },
        title: ATTEMPT.question, context: 'Luyện Speaking · Part 1 · Reading', exerciseType: 'speaking', aiBand: 6, hasAudio: false,
        teacherBand: state.review?.band ?? null, reviewedAt: state.review?.reviewedAt || null, reviewerName: '',
      }] };
    }
    if (p === '/admin/submission-reviews/speaking/s1/ai-prompt') {
      return { success: true, kind: 'speaking', prompt: `PROMPT…\n${TRANSCRIPT}\nEXTRA KEY — "highlights"`, question: ATTEMPT.question, transcript: TRANSCRIPT };
    }
    if (p === '/admin/submission-reviews/speaking/s1' && req.method() === 'GET') {
      return { success: true, source: 'speaking', kind: 'speaking', student: { id: 'u1', name: 'An Trần', username: 'an' },
        context: 'Luyện Speaking · Part 1 · Reading', attempt: { ...ATTEMPT, teacherReview: state.review }, teacherReview: state.review,
        scoreKeys: ['fluency', 'vocabulary', 'grammar', 'pronunciation'] };
    }
    if (p === '/admin/submission-reviews/speaking/s1' && req.method() === 'PUT') {
      const b = req.postDataJSON();
      state.review = { ...b, reviewerName: 'Quản Trị', reviewedAt: new Date().toISOString() };
      return { success: true, teacherReview: state.review };
    }
    if (p === '/admin/speaking/questions') return { success: true, questions: [] };
    if (p === '/admin/speaking/materials') return { success: true, materials: [] };
    if (p === '/admin/speaking/history') {
      return { success: true, total: 1, page: 1, pages: 1, attempts: [{ ...ATTEMPT, userId: { username: 'an', email: 'an@test.vn' }, teacherReview: state.review }] };
    }
    if (p === '/admin/speaking/attempts/s1') return { success: true, attempt: { ...ATTEMPT, userId: { username: 'an', email: 'an@test.vn' }, teacherReview: state.review } };
    return null;
  };
}

test('admin: copy, paste an outside AI reply, marks painted + editable, save sends highlights', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const state = { review: null };
  const { log, errors } = await mockApi(page, ADMIN, adminHandler(state));
  await page.goto(`${BASE}/admin/submission-reviews?tab=speaking`);
  await page.getByRole('button', { name: 'Xem / nhận xét' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Chấm bằng AI bên ngoài');
  await expect(dlg.locator('.rv-transcript')).toContainText('I am agree');

  await dlg.getByRole('button', { name: /Chỉ copy transcript/ }).click();
  // (the OS clipboard may pad line ends — compare without trailing spaces)
  const clip = () => page.evaluate(() => navigator.clipboard.readText()).then((t) => t.replace(/[ \t]+$/gm, '').replace(/\r\n/g, '\n'));
  await expect.poll(clip).toBe(`Question: Do you like reading?\n\nTranscript:\n${TRANSCRIPT}`);
  await dlg.getByRole('button', { name: /Copy prompt chấm/ }).click();
  await expect.poll(clip).toContain('EXTRA KEY — "highlights"');
  await shot(page, 'admin-1-before');

  await dlg.locator('#ext-reply').fill(AI_REPLY);
  await expect(dlg.locator('.xai')).toContainText('2 lỗi');
  await expect(dlg.locator('.xai')).toContainText('2 chưa tự nhiên');
  await expect(dlg.locator('.xai .rv-pill--main')).toContainText('Band 5.5');
  await dlg.getByRole('button', { name: /Điền vào phiếu chấm/ }).click();

  await expect(dlg.locator('.rv-transcript mark')).toHaveCount(4);
  await expect(dlg.locator('.rv-transcript mark.sm-unnatural')).toHaveCount(2);
  await expect(dlg.locator('.sm-list .sm-item')).toHaveCount(4);
  await expect(dlg.locator('.sm-miss')).toHaveCount(0);
  await expect(dlg.locator('#sc-fluency')).toHaveValue('6');
  await expect(dlg.locator('#sc-note')).toHaveValue(/Trả lời đúng ý/);
  await shot(page, 'admin-2-filled');

  // remove #4, toggle #1 → unnatural, add a manual one
  await dlg.getByRole('button', { name: 'Bỏ đánh dấu 4' }).click();
  await dlg.locator('.sm-item').first().locator('.sm-tag-btn').click();
  await expect(dlg.locator('.sm-item').first()).toHaveClass(/unnatural/);
  await dlg.locator('.sm-item').first().locator('.sm-tag-btn').click();
  await dlg.getByText('＋ Tự thêm đánh dấu').click();
  await dlg.getByLabel('Cụm học sinh nói').fill('not in the transcript');
  await dlg.getByLabel('Sửa thành').fill('x');
  await dlg.getByRole('button', { name: 'Thêm', exact: true }).click();
  await expect(dlg.locator('.sm-miss')).toHaveCount(1);
  await expect(dlg.locator('.rv-transcript mark')).toHaveCount(3);
  await shot(page, 'admin-3-edited');

  await dlg.getByRole('button', { name: /Lưu & gửi cho học sinh/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const put = log.find((l) => l.method === 'PUT');
  expect(put.body.highlights.map((h) => h.quote)).toEqual(['I am agree', 'In my opinion I think', 'it make me relax', 'not in the transcript']);
  expect(put.body.band).toBe(5.5);
  expect(errors).toEqual([]);
});

test('admin Speaking → Lịch sử luyện: badge, detail shows marks, 🧑‍🏫 Chấm opens the grader', async ({ page }) => {
  const state = { review: { band: 6, note: 'Cố lên', highlights: MARKS, reviewerName: 'Quản Trị', reviewedAt: new Date().toISOString() } };
  const { errors } = await mockApi(page, ADMIN, adminHandler(state));
  await page.goto(`${BASE}/admin/speaking?tab=history`);
  const row = page.locator('table tbody tr').first();
  await expect(row).toContainText('💬 GV 6');
  await row.getByRole('button', { name: 'Chi tiết' }).click();
  await expect(page.locator('.modal mark')).toHaveCount(4);
  await expect(page.locator('.modal')).toContainText('Cố lên');
  await shot(page, 'admin-4-history-detail');
  await page.getByRole('button', { name: /Sửa nhận xét GV/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.locator('.sm-list .sm-item')).toHaveCount(4);
  await expect(dlg.locator('#sc-band')).toHaveValue('6');
  expect(errors).toEqual([]);
});

test('student Speaking Lịch sử shows the teacher marks on the transcript', async ({ page }) => {
  const attempt = { ...ATTEMPT, teacherReview: { band: 6, note: 'Cố lên nhé!', highlights: MARKS, reviewerName: 'Cô Hà', reviewedAt: new Date().toISOString() } };
  const { errors } = await mockApi(page, STUDENT, (p) => {
    if (p === '/speaking/history') return { success: true, attempts: [attempt], total: 1 };
    return null;
  });
  await page.goto(`${BASE}/app/speaking?tab=history`);
  // its detail = the engine's history modal (a site notice popup may cover the page: click through the DOM)
  await page.locator('.sph-card').first().evaluate((c) => c.click());
  const modal = page.locator('#history-modal');
  await expect(modal.locator('.modal-transcript mark')).toHaveCount(4);
  await expect(modal.locator('.sm-list .sm-item')).toHaveCount(4);
  await expect(modal).toContainText('I am agree');
  await expect(modal).toContainText('Personally, I think');
  await expect(modal.locator('.modal-transcript mark').first()).toHaveAttribute('title', /Lỗi → I agree/);
  await shot(page, 'student-1-speaking');
  // dark theme too
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await page.getByRole('button', { name: 'Đã hiểu' }).click({ timeout: 1500 }).catch(() => {}); // site announcement popup
  await shot(page, 'student-1b-speaking-dark');
  expect(errors).toEqual([]);
});

test('student course Lịch sử shows the teacher marks', async ({ page }) => {
  const createdAt = new Date().toISOString();
  const review = {
    id: 'w1', attempt: 1, createdAt, kind: 'speaking', lessonTitle: 'Buổi 1', band: 6,
    exercise: { title: 'Part 1 — Reading', instruction: 'Answer the question.' },
    speakingItems: [{ prompt: 'Do you like reading?', transcript: TRANSCRIPT, band: 6, feedbackVi: 'Ổn.' }],
    ai: { scores: { fluency: 6, vocabulary: 6, grammar: 5.5 } },
    teacher: { band: 6, note: 'Cố lên nhé!', highlights: MARKS, reviewerName: 'Cô Hà', reviewedAt: createdAt },
  };
  const { errors } = await mockApi(page, STUDENT, (p) => {
    if (p.startsWith('/wt1/overview')) return { success: true, course: { code: 'IELTS-SPEAKING' }, modules: [], progress: {} };
    if (p.startsWith('/wt1/attempt/')) return { success: true, review };
    if (p.startsWith('/wt1/history')) return { success: true, rows: [{ id: 'w1', exerciseTitle: 'Part 1 — Reading', lessonTitle: 'Buổi 1', attempt: 1, createdAt, band: 6, teacherReviewed: true, teacherBand: 6 }], hasMore: false };
    return null;
  });
  // the app's course page: "Lịch sử luyện tập" on the course overview
  await page.goto(`${BASE}/app/speaking-course`);
  // (a site notice popup may cover the page: click through the DOM)
  await page.locator('#t1-course-hist').evaluate((b) => b.click());
  await page.locator('.wh-row').first().evaluate((r) => r.click());
  await expect(page.locator('.wh-text mark')).toHaveCount(4);
  await expect(page.locator('.wh-teacher .sm-item')).toHaveCount(4);
  await shot(page, 'student-2-course');
  expect(errors).toEqual([]);
});
