// @ts-check
/**
 * Homework banners (nav.js, GET /assignments/mine/summary): homework still
 * within its deadline is not nagged about, except in its last 24 h. API
 * mocked; the rules are tested in backend/tests/integration/classAssignments.test.js.
 *
 * Run: npx playwright test homework-due-soon   (E2E_SHOTS=<dir> saves screenshots)
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');

const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(__dirname, '..', 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PORT = 3471 + 100 * Number(process.env.TEST_PARALLEL_INDEX || 0);
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
let server;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { send404(res); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, () => r(undefined)));
});
test.afterAll(() => new Promise((r) => server.close(r)));

async function open(page, homeworkSummary, lang = 'vi') {
  const user = { _id: 'u1', id: 'u1', firstName: 'An', lastName: 'Trần', username: 'an', role: 'student', plan: 'premium', loginCount: 9, createdAt: '2026-01-01' };
  await page.addInitScript(([u, l]) => {
    localStorage.setItem('token', 't');
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_lang', l);
  }, [user, lang]);
  await page.route(/\/api\//, (route) => {
    const url = route.request().url();
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
    if (url.includes('/nav/summary')) return json({ success: true, me: { success: true, user }, homeworkSummary: { success: true, ...homeworkSummary } });
    if (url.includes('/auth/me')) return json({ success: true, user });
    return json({ success: true });
  });
  await page.goto(`${BASE}/app/inbox`);
  await expect(page.locator('#globalTopNav')).toBeVisible();
}

const soon = {
  classId: 'c1', className: 'IELTS <A>', missedCount: 3, failThreshold: 8,
  items: [{ _id: 'a1', title: 'Buổi 5', deadline: '2026-12-31T08:00:00.000Z' }, { _id: 'a2', title: 'Buổi 6', deadline: '2026-12-31T09:00:00.000Z' }],
};
const lock = { lockedCount: 1, pendingOld: [{ _id: 'o1', title: 'Cũ', status: 'overdue' }] };

test('due within 24 h → reminder with the miss count against the fail threshold', async ({ page }) => {
  await open(page, { dueSoon: [soon] });
  const b = page.locator('#nav-homework-due-banner-c1');
  await expect(b).toContainText('Bài tập sắp hết hạn: Buổi 5');
  await expect(b).toContainText('và 1 bài khác · lớp IELTS <A>');
  await expect(b).toContainText('Bạn đang thiếu 3/8 bài — thiếu đủ 8 bài sẽ rớt khóa.');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'due-soon.png') });
});

test('nothing due soon or overdue → no banner; locked → lock banner', async ({ page, context }) => {
  const done = page.waitForResponse(/\/nav\/summary/);
  await open(page, { dueSoon: [], incompleteCount: 3 });
  await done;
  await page.waitForTimeout(800);
  await expect(page.locator('[id^="nav-homework-"]')).toHaveCount(0);

  const p2 = await context.newPage();
  await open(p2, { dueSoon: [], lock });
  await expect(p2.locator('#nav-homework-lock-banner')).toBeVisible();
});
