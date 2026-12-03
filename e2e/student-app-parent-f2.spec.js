// @ts-check
/**
 * Two pages moved to the Vite build, each against its old static page
 * (?legacy=1), with the same mock API (production is never touched):
 *   - Phụ huynh: /app/parent.html (own entry, shown as /parent.html)
 *     vs parent.html?legacy=1 — mock of backend/routes/parent.js.
 *   - Task 2 – Nền tảng: /app/task2-foundations vs task2-foundations.html?legacy=1.
 * Each screen is opened both ways and compared: the text, the box and main
 * styles of every element, and what each action sends.
 *
 * Run: npx playwright test e2e/student-app-parent-f2.spec.js --workers=1
 *      E2E_FRONTEND=<dir> serves another build, E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const { startStatic, fingerprint, diffPrints, text, firstTextDiff, QUIET_CSS } = require('./helpers/parity');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PORT = 3149 + 100 * Number(process.env.TEST_PARALLEL_INDEX || 0);
const BASE = `http://localhost:${PORT}`;

let server;
test.beforeAll(async () => { server = await startStatic(FRONTEND, PORT); });
test.afterAll(() => new Promise((r) => server.close(r)));

// ── mock data ──
const DAY = 86400000;
const at = (d) => new Date(Date.now() + d * DAY).toISOString();
const PARENT = { _id: 'p1', id: 'p1', username: '0901234567', firstName: 'Lan', lastName: 'Nguyễn', role: 'parent', mustChangePassword: true };
const STUDENT = { _id: 'me1', id: 'me1', username: 'hocvien', firstName: 'An', lastName: 'Trần', role: 'student', plan: 'premium' };
const KIDS = [
  { _id: 'k1', name: 'Trần Minh An', status: 'warning', absentTotal: 2, lateCount: 1, homeworkMissed: 2 },
  { _id: 'k2', name: 'Trần Bảo Ngọc', status: 'active', absentTotal: 0, lateCount: 0, homeworkMissed: 0, avatar: '/img/favicon.svg' },
];
const sessions = (n, marks) => Array.from({ length: n }, (_, i) => ({
  sessionNumber: i + 1, date: at(-30 + i * 3), sessionStatus: i === 4 ? 'cancelled' : (i < marks.length ? 'done' : 'scheduled'), mark: marks[i] || null,
}));
const CLASSES = {
  k1: [
    { _id: 'c1', className: 'IELTS 6.5 – Tối 2/4/6', status: 'warning', teacherName: 'Thầy Dan', totalSessions: 24, heldSessions: 8,
      absentTotal: 2, lateCount: 1, absentExcused: 1, absentUnexcused: 1, attendanceLevel: 'warn', maxAbsencesAllowed: 4,
      absenceEquivalent: 2.5, remainingAbsences: 1.5, lateToAbsenceRatio: 2, homeworkMissedCount: 3, homeworkLevel: 'warn',
      homeworkLateCount: 2, homeworkOverdueCount: 2, homeworkFailThreshold: 6,
      progress: { currentSessionOrdinal: 9, nextSession: { date: at(2) }, startTime: '19:30' },
      sessions: sessions(12, ['present', 'late', 'absent', 'present', 'present', 'excused', 'present', 'present', 'present']) },
    { _id: 'c2', className: 'Speaking Club', status: 'active', heldSessions: 0, sessions: [] },
  ],
  k2: [],
};
const HOMEWORK = {
  k1: [
    { _id: 'h1', title: 'Reading Test 3', className: 'IELTS 6.5', status: 'overdue', deadline: at(-3), total: 3, done: 1 },
    { _id: 'h2', title: 'Writing Task 2 – Education', className: 'IELTS 6.5', status: 'overdue', deadline: at(-1), archived: true },
    { _id: 'h3', title: 'Vocab Unit 4', className: 'IELTS 6.5', status: 'in_progress', deadline: at(1), total: 2, done: 1 },
    { _id: 'h4', title: 'Listening Part 2', className: 'IELTS 6.5', status: 'not_started', deadline: at(5) },
    { _id: 'h5', title: 'Grammar drill', className: 'IELTS 6.5', status: 'not_started' },
    { _id: 'h6', title: 'Mock test', className: 'IELTS 6.5', status: 'completed', deadline: at(-10), late: true },
    { _id: 'h7', title: 'Speaking Part 1', className: 'IELTS 6.5', status: 'completed', deadline: at(-6) },
  ],
  k2: [],
};
const SCORES = {
  k1: {
    mockTests: [{ date: at(-5), overallBand: 6, status: 'graded', bands: { listening: 6.5, reading: 6, writing: 5.5, speaking: null }, teacherNote: 'Cần luyện thêm Writing.' }],
    reading: [{ name: 'Quýt 18 - Test 2', date: at(-4), correct: 30, total: 40, band: 7 }, { name: 'Passage 1', date: at(-2), correct: 9, total: 13, partial: true, simulation: true }],
    listening: [],
    writing: [{ name: 'Writing Test 5', date: at(-6), gradedAt: at(-5), overallBand: 6, task1Band: 6, task2Band: 6, teacherNote: 'Ý tốt.', task1Comment: 'Thiếu overview.', task2Comment: '' }],
    speaking: [{ topic: 'Hometown', part: 1, date: at(-3), fluency: 6, vocabulary: 5.5, grammar: 6, pronunciation: null, overallBand: 6, provisional: true },
      { topic: '', part: 2, date: at(-1), overallBand: 6.5, teacherBand: 7, reviewedAt: at(0), teacherNote: 'Tốt' }],
  },
  k2: { mockTests: [], reading: [], listening: [{ name: 'Quýt 19 - Test 1', date: at(-1), correct: 33, total: 40, band: 7.5 }], writing: [], speaking: [] },
};
const TUITION = {
  k1: { fees: [{ _id: 'f1', feeType: 'monthly', month: 11, year: 2026, amount: 1500000, isPaid: false, note: 'Giảm 10%' },
    { _id: 'f2', feeType: 'course', courseName: 'IELTS 6.5', amount: 6000000, isPaid: false, studentNotified: true },
    { _id: 'f3', feeType: 'monthly', month: 10, year: 2026, amount: 1500000, isPaid: true }],
  payment: { bankName: 'Vietcombank', bankAccount: '0123456789', accountName: 'NGUYEN VAN A', paymentNote: 'Ghi tên con khi chuyển khoản', qrImageUrl: '/img/favicon.svg' } },
  k2: { fees: [{ _id: 'f4', feeType: 'monthly', month: 11, year: 2026, amount: 1500000, isPaid: true }], payment: {} },
};
const NOTIFS = [
  { _id: 'n1', kind: 'absence', title: 'Con vắng buổi 3', body: 'Lớp IELTS 6.5', studentId: 'k1', studentName: 'Trần Minh An', createdAt: at(-1), read: false },
  { _id: 'n2', kind: 'tuition_due', title: 'Học phí tháng 11', studentId: 'k2', studentName: 'Trần Bảo Ngọc', createdAt: at(-2), read: false },
  { _id: 'n3', kind: 'homework_overdue', title: 'Bài quá hạn', studentId: 'k1', studentName: 'Trần Minh An', createdAt: at(-4), read: true },
];

async function open(page, url, s = {}) {
  const log = [];
  await page.addInitScript(([u, theme]) => {
    if (theme) localStorage.setItem('theme', theme);
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
  }, [s.user || PARENT, s.theme || '']);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|media\.ieltsthayha\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p.startsWith('/parent') || p.startsWith('/user/change-password')) log.push(`${m} ${p} ${req.postData() || ''}`.trim());
    if (p === '/parent/notifications') return s.noNotif ? json({ message: 'x' }, 500) : json({ notifications: NOTIFS, unreadCount: 2 });
    if (p === '/parent/notifications/read') return json({ success: true });
    if (p === '/parent/children') {
      if (s.childrenFail) return json({ message: 'Lỗi' }, 500);
      return json({ children: s.kids || KIDS });
    }
    let mm;
    if ((mm = p.match(/^\/parent\/children\/(\w+)\/(classes|homework|scores|tuition)$/))) {
      const [, id, what] = mm;
      if (s.failPart === what) return json({ message: 'Lỗi' }, 500);
      if (what === 'classes') return json({ classes: CLASSES[id] });
      if (what === 'homework') return json({ assignments: HOMEWORK[id] });
      if (what === 'scores') return json(SCORES[id]);
      return json(TUITION[id]);
    }
    if (p === '/user/change-password') {
      const b = JSON.parse(req.postData() || '{}');
      return b.currentPassword === 'wrong' ? json({ message: 'Mật khẩu hiện tại không đúng' }, 400) : json({ success: true, token: 'new-token' });
    }
    return json({ success: true });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (s.childId) await page.addInitScript((id) => localStorage.setItem('parentChildId', id), s.childId);
  await page.goto(BASE + url);
  await page.addStyleTag({ content: QUIET_CSS });
  return { log, errors };
}

// ── Phụ huynh ──
const PARENT_PAGES = {
  overview: { ready: async (p) => { await p.locator('.ph-tuition, #phTuition .ph-debt, #phTuition .ph-status').first().waitFor(); await p.locator('#phScores .ph-tab').first().waitFor(); await p.locator('.ph-bell-badge').waitFor(); } },
  secondKid: { state: { childId: 'k2' }, ready: async (p) => { await p.locator('#phTuition .ph-status-ok').waitFor(); await p.locator('#phScores .ph-tab.active', { hasText: 'Listening' }).waitFor(); } },
  doneOpen: { ready: async (p) => { await p.locator('#phHomework details.ph-group > summary').click(); await p.locator('#phHomework details[open]').waitFor(); await p.locator('#phScores .ph-tab').first().waitFor(); await p.locator('#phTuition .ph-debt').waitFor(); } },
  writingTab: { ready: async (p) => { await p.locator('#phScores .ph-tab', { hasText: 'Writing' }).click(); await p.locator('#phScores .ph-tab.active', { hasText: 'Writing' }).waitFor(); await p.locator('#phTuition .ph-debt').waitFor(); } },
  oneKid: { state: { kids: [KIDS[1]] }, ready: async (p) => { await p.locator('#phTuition .ph-status-ok').waitFor(); await p.locator('#phScores .ph-tab').first().waitFor(); } },
  noKids: { state: { kids: [] }, ready: async (p) => { await p.locator('.ph-main .ph-section').waitFor(); await p.waitForTimeout(300); } },
  failed: { state: { childrenFail: true, noNotif: true }, ready: async (p) => { await p.locator('.ph-main .ph-empty').waitFor(); await p.waitForTimeout(300); } },
  partFails: { state: { failPart: 'scores' }, ready: async (p) => { await p.locator('#phScores .ph-empty').waitFor(); await p.locator('#phTuition .ph-debt').waitFor(); } },
};

async function snapParent(browser, url, cfg, { viewport, theme }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', locale: 'vi-VN' });
  const page = await ctx.newPage();
  const { errors } = await open(page, url, { ...(cfg.state || {}), theme });
  await cfg.ready(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur?.(); });
  const parts = {};
  for (const sel of ['.ph-header', '.ph-main']) parts[sel] = { print: await fingerprint(page, sel), words: await text(page, sel) };
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `parent-${url.includes('legacy') ? 'old' : 'new'}-${viewport.width}.png`), fullPage: true });
  await ctx.close();
  return { parts, errors };
}

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 900 };
for (const [name, cfg] of Object.entries(PARENT_PAGES)) {
  for (const [label, viewport, theme] of [['desktop', DESK, ''], ['phone', PHONE, ''], ['dark', DESK, 'dark']]) {
    if (label !== 'desktop' && !['overview', 'secondKid'].includes(name)) continue;
    test(`parent ${name} (${label}) looks the same`, async ({ browser }) => {
      test.setTimeout(90 * 1000);
      const old = await snapParent(browser, '/parent.html?legacy=1', cfg, { viewport, theme });
      const now = await snapParent(browser, '/app/parent.html', cfg, { viewport, theme });
      expect(now.errors).toEqual([]);
      for (const sel of Object.keys(old.parts)) {
        const [a, b] = firstTextDiff(old.parts[sel].words, now.parts[sel].words);
        expect(b, sel).toBe(a);
        expect(diffPrints(old.parts[sel].print, now.parts[sel].print), sel).toEqual([]);
      }
    });
  }
}

test('parent: the address stays /parent.html, the old page forwards', async ({ page }) => {
  const { errors } = await open(page, '/parent.html');
  await page.locator('.ph-child-name').waitFor();
  expect(new URL(page.url()).pathname).toBe('/parent.html');
  expect(await page.locator('script[src*="/app/assets/parent-"]').count()).toBe(1);
  expect(errors).toEqual([]);
});

test('parent: a student is sent to the app, not shown the page', async ({ page }) => {
  await open(page, '/app/parent.html', { user: STUDENT });
  await page.waitForURL(/\/app\//);
  expect(new URL(page.url()).pathname).not.toContain('parent');
});

// Scrolled to the section, or as far down as a short page goes
const atSection = (page, id) => page.evaluate((x) => {
  const top = document.getElementById(x).getBoundingClientRect().top;
  const bottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  return scrollY > 0 && (top < 120 || bottom);
}, id);

test('parent: kid tabs, notifications, alerts jump to the right child', async ({ page }) => {
  const { log, errors } = await open(page, '/app/parent.html');
  await page.locator('#phTuition .ph-debt').waitFor();
  await expect(page.locator('.ph-bell-badge')).toHaveText('2');
  await expect(page.locator('.ph-alert')).toContainText('Có 2 thông báo mới');
  // kid switch remembers the child
  await page.locator('.ph-kid', { hasText: 'Ngọc' }).click();
  await page.locator('#phTuition .ph-status-ok').waitFor();
  expect(await page.evaluate(() => localStorage.getItem('parentChildId'))).toBe('k2');
  await page.locator('.ph-kid', { hasText: 'An' }).click();
  await page.locator('#phTuition .ph-debt').waitFor();
  // bell → list, marked read once; rows stay "new" while open
  await page.locator('.ph-bell').click();
  await expect(page.locator('.ph-notif')).toHaveCount(3);
  await expect(page.locator('.ph-notif-unread')).toHaveCount(2);
  await expect(page.locator('.ph-notif').first()).toContainText('Trần Minh An · ');
  await expect.poll(() => log.filter((l) => l.startsWith('POST /parent/notifications/read')).length).toBe(1);
  await expect(page.locator('.ph-bell-badge')).toHaveCount(0);
  await expect(page.locator('.ph-alert')).toHaveCount(0);
  // the tuition alert is about the other child: switches and scrolls there
  await page.locator('.ph-notif', { hasText: 'Học phí tháng 11' }).click();
  await expect(page.locator('.modal-overlay')).toHaveCount(0);
  await expect(page.locator('.ph-kid.active')).toContainText('Ngọc');
  await expect.poll(() => atSection(page, 'phTuition')).toBe(true);
  // Esc closes, second open sends no second "read"
  await page.locator('.ph-bell').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal-overlay')).toHaveCount(0);
  expect(log.filter((l) => l.startsWith('POST /parent/notifications/read')).length).toBe(1);
  // summary card jumps to its section
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.ph-sum', { hasText: 'Bài tập về nhà' }).click();
  await expect.poll(() => atSection(page, 'phHomework')).toBe(true);
  expect(errors).toEqual([]);
});

test('parent: change password checks, sends, keeps the new token', async ({ page }) => {
  const { log, errors } = await open(page, '/app/parent.html');
  await page.locator('.ph-child-name').waitFor();
  await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
  await expect(page.locator('.modal-box')).toContainText('mật khẩu hiện tại là số điện thoại');
  const fill = async (a, b, c) => { await page.fill('#phPwCurrent', a); await page.fill('#phPwNew', b); await page.fill('#phPwConfirm', c); await page.locator('#phPwForm').evaluate((f) => f.requestSubmit()); };
  // (shorter than 8: the inputs' minlength stops the form first, as before)
  await fill('0901234567', 'abcdefgh', 'abcdefgx');
  await expect(page.locator('.ph-pw-error')).toHaveText('Hai mật khẩu mới không khớp.');
  await fill('abcdefgh', 'abcdefgh', 'abcdefgh');
  await expect(page.locator('.ph-pw-error')).toHaveText('Mật khẩu mới phải khác mật khẩu hiện tại.');
  await fill('wrong', 'abcdefgh', 'abcdefgh');
  await expect(page.locator('.ph-pw-error')).toHaveText('Mật khẩu hiện tại không đúng');
  await fill('0901234567', 'abcdefgh', 'abcdefgh');
  await expect(page.locator('.modal-overlay')).toHaveCount(0);
  expect(log.filter((l) => l.startsWith('PUT /user/change-password'))).toEqual([
    'PUT /user/change-password {"currentPassword":"wrong","newPassword":"abcdefgh"}',
    'PUT /user/change-password {"currentPassword":"0901234567","newPassword":"abcdefgh"}',
  ]);
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('new-token');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('user')).mustChangePassword)).toBe(false);
  // reopened: no phone-number hint any more
  await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
  await expect(page.locator('.modal-box')).not.toContainText('số điện thoại');
  expect(errors).toEqual([]);
});

// ── Task 2 – Nền tảng ──
async function snapF2(browser, url, root, { viewport, openAll }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', locale: 'vi-VN' });
  const page = await ctx.newPage();
  const { errors } = await open(page, url, { user: STUDENT });
  await page.locator(`${root} .f2-hero .lh-mascot`).waitFor();
  if (openAll) await page.evaluate((r) => document.querySelectorAll(`${r} details`).forEach((d) => { d.open = true; }), root);
  // Deliberate: the old page's i18n.js turned two English words of the
  // article into Vietnamese at load (Result → Kết quả, Accuracy → Chính
  // xác), losing the criterion names; the React page keeps the text as written.
  await page.evaluate((r) => {
    const w = document.createTreeWalker(document.querySelector(r), NodeFilter.SHOW_TEXT);
    const fix = { 'Kết quả': 'Result', 'Chính xác': 'Accuracy' };
    for (let n; (n = w.nextNode());) if (fix[n.textContent] && n.parentElement.matches('i, b')) n.textContent = fix[n.textContent];
  }, root);
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur?.(); });
  const print = await fingerprint(page, root);
  const words = await text(page, root);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `f2-${root.slice(1)}-${viewport.width}${openAll ? '-open' : ''}.png`), fullPage: true });
  await ctx.close();
  return { print, words, errors };
}

for (const [label, viewport, openAll] of [['desktop', DESK, false], ['all open', DESK, true], ['phone, all open', PHONE, true]]) {
  test(`task2-foundations (${label}) looks the same`, async ({ browser }) => {
    test.setTimeout(90 * 1000);
    const old = await snapF2(browser, '/task2-foundations.html?legacy=1', '#app', { viewport, openAll });
    const now = await snapF2(browser, '/app/task2-foundations', '#f2-app', { viewport, openAll });
    expect(now.errors).toEqual([]);
    const [a, b] = firstTextDiff(old.words, now.words);
    expect(b).toBe(a);
    // mobile.css asks for 'Poppins', 'Inter': the old page never loaded
    // Poppins, so it showed Inter, which the app page asks for directly
    const oldPrint = old.print.map((x) => (x.css ? { ...x, css: x.css.replace('Poppins, Inter, sans-serif', 'Inter, sans-serif') } : x));
    expect(diffPrints(oldPrint, now.print)).toEqual([]);
  });
}

test('task2-foundations: the old address forwards, links stay in the app', async ({ page }) => {
  const { errors } = await open(page, '/task2-foundations.html', { user: STUDENT });
  await page.waitForURL(/\/app\/task2-foundations$/);
  await page.locator('#f2-app .f2-cta').waitFor();
  await expect(page).toHaveTitle(/Nền tảng/);
  const hrefs = await page.locator('#f2-app a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(hrefs.every((h) => h.startsWith('/app/'))).toBe(true);
  expect(errors).toEqual([]);
});
