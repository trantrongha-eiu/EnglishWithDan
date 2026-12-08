// @ts-check
/**
 * 🗺️ Lộ trình của tôi — /app/lo-trinh (student-src pages/Roadmap.jsx):
 * setup (goal → priorities → suggested week → save), this week's view
 * (manual tick, "dời sang", "bỏ tuần này" + restore, class homework on its
 * deadline day), the edit mode, the old Hồ sơ › Mục tiêu link and the home
 * card. Built frontend/ is served with the host's rewrites imitated; the API
 * is a mock (categories / tracks from backend/constants/roadmap.js, the one
 * list), production is never touched.
 *
 * Run: npm run test:e2e -- student-app-roadmap
 *      E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { CATEGORIES, CATEGORY_META, TRACKS, DAYS, LIMITS, trackOf } = require('../backend/constants/roadmap');

const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(__dirname, '..', 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const STUDENT = { _id: 'me1', id: 'me1', username: 'hocvien', firstName: 'An', lastName: 'Trần', role: 'student', plan: 'premium', createdAt: new Date(Date.now() - 30 * 86400000).toISOString() };
let BASE = '';
let server;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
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

// ── dates, the way backend/services/roadmapService.js counts them ──
const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
function weekStartOf(iso) {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, -(dow === 0 ? 6 : dow - 1));
}
const TODAY = vnToday();
const THIS_WEEK = weekStartOf(TODAY);
const TODAY_KEY = DAYS[(new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7];
const OTHER_KEY = TODAY_KEY === 'sun' ? 'sat' : 'sun';

const AUTO = Object.fromEntries(CATEGORIES.map((k, i) => [k, {
  score: [60, 40, 80, 30, 20, 50][i], dataStatus: k === 'grammar' ? 'insufficient_data' : 'estimated',
  reason: `Lý do ${CATEGORY_META[k].label}`, action: k === 'reading' ? { label: 'Luyện Matching Headings', href: '/app/reading?mode=single&qtype=matching-headings' } : null,
}]));

function makeState(patch = {}) {
  return {
    calls: [],
    goal: { hasGoal: true, targetBand: 6.5, examDate: addDays(TODAY, 40), daysRemaining: 40, examUrgency: 'moderate', isPastExamDate: false, studyDays: ['mon', 'wed', 'fri'], preferredSessionMinutes: 60, weeklyStudyMinutes: 180, currentBand: 5.5 },
    setupDone: true,
    weights: Object.fromEntries(CATEGORIES.map((k) => [k, null])),
    tracks: Object.fromEntries(CATEGORIES.map((k) => [k, null])),
    blocks: [
      { id: 'b-read', day: TODAY_KEY, category: 'reading', minutes: 30, track: null, note: '' },
      { id: 'b-gram', day: TODAY_KEY, category: 'grammar', minutes: 20, track: 'essential', note: 'thì hiện tại' },
      { id: 'b-list', day: OTHER_KEY, category: 'listening', minutes: 40, track: 'dictation', note: '' },
    ],
    changes: {}, // blockId → { moveTo, removed, done } (this week)
    homework: [{ _id: 'hw1', title: 'Bài tập Reading tuần 3', className: 'IELTS 6.0', deadline: `${TODAY}T10:00:00.000Z`, status: 'pending', archived: false, done: 1, total: 3, resources: [] }],
    ...patch,
  };
}

function weekView(s, weekStart) {
  const days = DAYS.map((day, i) => ({ day, date: addDays(weekStart, i) }));
  const byDay = Object.fromEntries(DAYS.map((d) => [d, []]));
  const skipped = [];
  const current = weekStart === THIS_WEEK;
  for (const b of s.blocks) {
    const ch = current ? (s.changes[b.id] || {}) : {};
    if (ch.removed) { skipped.push({ ...b, date: addDays(weekStart, DAYS.indexOf(b.day)) }); continue; }
    byDay[ch.moveTo || b.day].push({ ...b, movedFrom: ch.moveTo ? b.day : null, manualDone: ch.done ?? null });
  }
  const out = days.map(({ day, date }) => {
    const blocks = byDay[day].map((b) => {
      const done = b.manualDone ?? false;
      const t = trackOf(b.category, b.track || s.tracks[b.category]);
      return {
        ...b, date, autoDone: false, status: done ? 'done' : (date < TODAY ? 'missed' : 'todo'), trackLabel: t.label,
        href: t.key === 'practice' && AUTO[b.category].action ? AUTO[b.category].action.href : t.href, reason: AUTO[b.category].reason,
      };
    });
    return { day, date, isToday: date === TODAY, isPast: date < TODAY, plannedMinutes: blocks.reduce((x, b) => x + b.minutes, 0), blocks, fixed: [], practiced: {} };
  });
  const all = out.flatMap((d) => d.blocks);
  const due = all.filter((b) => b.date <= TODAY);
  return {
    weekStart, weekEnd: addDays(weekStart, 6), today: TODAY, days: out, skipped,
    summary: {
      blocks: all.length, done: all.filter((b) => b.status === 'done').length, dueSoFar: due.length,
      doneSoFar: due.filter((b) => b.status === 'done').length,
      plannedMinutes: all.reduce((x, b) => x + b.minutes, 0), doneMinutes: all.filter((b) => b.status === 'done').reduce((x, b) => x + b.minutes, 0),
    },
  };
}

function roadmapBody(s, week = THIS_WEEK) {
  return {
    success: true,
    roadmap: { setupDone: s.setupDone, weights: s.weights, tracks: s.tracks, blocks: s.setupDone ? s.blocks : [], updatedAt: null },
    goal: s.goal, auto: AUTO, week: weekView(s.setupDone ? s : { ...s, blocks: [] }, week),
    options: { categories: CATEGORIES.map((key) => ({ key, ...CATEGORY_META[key] })), tracks: TRACKS, days: DAYS, limits: LIMITS },
  };
}

async function openStudent(page, url, s) {
  await page.addInitScript((u) => {
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
  }, STUDENT);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|maps\.google\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', async (route) => {
    const req = route.request();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    if (req.method() !== 'GET' && !/^\/(activity|track)/.test(p)) s.calls.push({ method: req.method(), path: p, body });
    if (p === '/auth/me' || p === '/user/profile') return json({ success: true, user: { ...STUDENT, email: 'an@example.test', hasPassword: true } });
    if (p === '/goals' && req.method() === 'PUT') { Object.assign(s.goal, body, { hasGoal: true }); return json({ success: true, goal: s.goal }); }
    if (p === '/goals') return json({ success: true, goal: s.goal });
    if (p === '/goals/ai-plan') { s.ai = (s.ai || 0) + 1; return json({ success: true, aiPlan: 'Tập trung Writing.\n\nGiữ nhịp Reading.' }); }
    if (p === '/assignments/mine') return json({ success: true, hasClasses: true, assignments: s.homework });
    if (p === '/roadmap/today') {
      const d = weekView(s, THIS_WEEK).days.find((x) => x.isToday);
      return json({ success: true, setupDone: s.setupDone, today: TODAY, blocks: s.setupDone ? d.blocks : [], fixed: [] });
    }
    if (p === '/roadmap/suggest') {
      return json({ success: true, auto: AUTO, blocks: [
        { id: 'sug1', day: 'mon', category: 'writing', minutes: 30, track: body.tracks?.writing || null, note: '' },
        { id: 'sug2', day: 'mon', category: 'reading', minutes: 30, track: null, note: '' },
        { id: 'sug3', day: 'wed', category: 'grammar', minutes: 30, track: null, note: '' },
        ...(body.weights?.speaking === 0 ? [] : [{ id: 'sug4', day: 'fri', category: 'speaking', minutes: 30, track: null, note: '' }]),
      ] });
    }
    if (p === '/roadmap' && req.method() === 'PUT') {
      if (body.blocks) s.blocks = body.blocks;
      if (body.weights) s.weights = { ...s.weights, ...body.weights };
      if (body.tracks) s.tracks = { ...s.tracks, ...body.tracks };
      s.setupDone = true;
      return json(roadmapBody(s));
    }
    if (p === '/roadmap/week') {
      const ch = (s.changes[body.blockId] = s.changes[body.blockId] || {});
      if (body.reset) { delete s.changes[body.blockId]; }
      if ('done' in body) ch.done = body.done;
      if ('moveTo' in body) ch.moveTo = body.moveTo;
      if ('removed' in body) ch.removed = body.removed;
      return json(roadmapBody(s));
    }
    if (p === '/roadmap') return json(roadmapBody(s, u.searchParams.get('week') || THIS_WEEK));
    if (p === '/badges') return json({ success: true, badges: [], earnedCount: 0, totalCount: 0 });
    if (p === '/user/activity-heatmap') return json({ success: true, activity: [] });
    return json({ success: true });
  });
  await page.goto(BASE + url);
}

for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  test(`this week: blocks, homework on its day, tick / move / skip / restore (${label})`, async ({ browser }) => {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const s = makeState();
    await openStudent(page, '/app/lo-trinh', s);

    const today = page.locator('.rm-day.is-today');
    await expect(today.locator('.rm-block')).toHaveCount(2);
    // the default "luyện đề" track opens the weakest question type
    await expect(today.locator('[data-block="b-read"] .rm-go')).toHaveAttribute('href', '/app/reading?mode=single&qtype=matching-headings');
    await expect(today.locator('[data-block="b-gram"] .rm-track')).toHaveText('Essential Grammar');
    await expect(today.locator('[data-block="b-gram"] .rm-note')).toHaveText('thì hiện tại');
    await expect(today.locator('.rm-fixed')).toContainText('Bài tập Reading tuần 3 (1/3)');
    await expect(page.locator('.rm-goal-chip').first()).toContainText('6.5');
    await expect(page.locator('.rm-progress-text')).toContainText('0/3 buổi xong');
    await shot(page, `roadmap-week-${label}`);

    // ✓ by hand
    await today.locator('[data-block="b-read"] button[aria-label="Đánh dấu đã học"]').click();
    await expect(today.locator('[data-block="b-read"] .rm-chip')).toHaveText('✓ Xong');
    expect(s.calls.at(-1)).toEqual({ method: 'PATCH', path: '/roadmap/week', body: { weekStart: THIS_WEEK, blockId: 'b-read', done: true } });

    // ⋯ → dời sang (this week only) — needs a day still ahead (not on Sundays)
    if (TODAY_KEY !== 'sun') {
      await today.locator('[data-block="b-gram"] button[aria-label="Thêm tuỳ chọn"]').click();
      await today.locator('[data-block="b-gram"] .rm-menu-days button', { hasText: 'CN' }).click();
      const sunday = page.locator('.rm-day').last();
      await expect(sunday.locator('[data-block="b-gram"] .rm-moved')).toContainText('dời từ');
      expect(s.calls.at(-1).body).toEqual({ weekStart: THIS_WEEK, blockId: 'b-gram', moveTo: 'sun' });
    }

    // ⋯ → bỏ tuần này, then put it back
    await page.locator('[data-block="b-list"] button[aria-label="Thêm tuỳ chọn"]').click();
    await page.locator('[data-block="b-list"] .rm-menu-item.is-danger').click();
    await expect(page.locator('[data-block="b-list"]')).toHaveCount(0);
    await page.locator('.rm-skipped .rm-btn').click();
    await expect(page.locator('[data-block="b-list"]')).toHaveCount(1);
    expect(s.calls.at(-1).body).toEqual({ weekStart: THIS_WEEK, blockId: 'b-list', reset: true });

    // next week: a fresh copy of the timetable
    await page.locator('button[aria-label="Tuần sau"]').click();
    await expect(page.locator('.rm-weeklabel')).toHaveText(new RegExp(addDays(THIS_WEEK, 7).slice(8, 10)));
    await expect(page.locator('.rm-day.is-today')).toHaveCount(0);
    await page.locator('.rm-weekbar .rm-btn', { hasText: 'Tuần này' }).click();
    await expect(page.locator('.rm-day.is-today')).toHaveCount(1);

    // 🤖 only on demand
    expect(s.ai || 0).toBe(0);
    await page.locator('.rm-panel > summary').click();
    await expect(page.locator('.rm-ai-p')).toHaveCount(2);
    expect(errors).toEqual([]);
    await page.close();
  });
}

test('setup: goal → priorities → suggested week → edit → save', async ({ page }) => {
  const s = makeState({ setupDone: false, blocks: [] });
  await openStudent(page, '/app/lo-trinh', s);
  await expect(page.locator('.rm-steps li.is-on')).toContainText('Mục tiêu');
  // the goal form starts from the saved goal
  await expect(page.locator('#rm-target')).toHaveValue('6.5');
  await expect(page.locator('.rm-day-chip.is-on')).toHaveCount(3);
  await page.locator('.rm-day-chip[data-day="sat"]').click();
  await page.locator('.rm-goal-form button[type="submit"]').click();
  expect(s.calls.find((c) => c.path === '/goals').body).toMatchObject({ targetBand: 6.5, studyDays: ['mon', 'wed', 'fri', 'sat'], preferredSessionMinutes: 60 });

  // step 2: automatic priorities with their reasons; speaking off, Task 2 course for writing
  await expect(page.locator('.rm-steps li.is-on')).toContainText('Ưu tiên');
  await expect(page.locator('.rm-prio-row[data-cat="writing"] .rm-prio-val')).toHaveText('80');
  await expect(page.locator('.rm-prio-row[data-cat="writing"] .rm-prio-why')).toHaveText(/Lý do Writing/);
  await page.locator('.rm-prio-row[data-cat="speaking"] input[type="range"]').fill('0');
  await expect(page.locator('.rm-prio-row[data-cat="speaking"] .rm-prio-val')).toHaveText('Không học');
  await page.locator('.rm-prio-row[data-cat="writing"] select').selectOption('task2-course');
  await page.locator('.rm-btn-primary', { hasText: 'Tạo lịch gợi ý' }).click();
  const sug = s.calls.find((c) => c.path === '/roadmap/suggest').body;
  expect(sug.weights.speaking).toBe(0);
  expect(sug.weights.reading).toBeNull();
  expect(sug.tracks.writing).toBe('task2-course');

  // edit the suggestion: add a block on Sunday, delete one, then save
  await expect(page.locator('.rm-editbar')).toContainText('Lịch gợi ý — chưa lưu');
  await expect(page.locator('.rm-edit')).toHaveCount(3);
  const sunday = page.locator('.rm-day[aria-label="Chủ nhật"]');
  await sunday.locator('.rm-add').click();
  await sunday.locator('.rm-edit select[aria-label="Mục"]').selectOption('vocabulary');
  await sunday.locator('.rm-edit input[aria-label="Số phút"]').fill('25');
  await sunday.locator('.rm-edit input[aria-label="Ghi chú"]').fill('ôn từ hay sai');
  await page.locator('[data-block="sug3"] button[aria-label="Xoá buổi"]').click();
  await shot(page, 'roadmap-edit');
  await page.locator('.rm-btn-primary', { hasText: 'Lưu lộ trình' }).click();

  const put = s.calls.find((c) => c.method === 'PUT' && c.path === '/roadmap').body;
  expect(put.blocks.map((b) => b.id).slice(0, 2)).toEqual(['sug1', 'sug2']);
  expect(put.blocks.find((b) => b.day === 'sun')).toMatchObject({ category: 'vocabulary', minutes: 25, note: 'ôn từ hay sai', track: null });
  expect(put.blocks.some((b) => b.id === 'sug3')).toBe(false);
  expect(put.weights.speaking).toBe(0);
  await expect(page.locator('.rm-editbar')).toHaveCount(0);
  await expect(page.locator('.rm-weekbar')).toBeVisible();
});

test('Hồ sơ › Mục tiêu and /goal land on the roadmap; the home card shows today', async ({ page }) => {
  const s = makeState();
  await openStudent(page, '/app/profile?tab=goal', s);
  await expect(page).toHaveURL(`${BASE}/app/lo-trinh`);
  await expect(page.locator('.tab-btn[data-tab="goal"]')).toHaveCount(0);
  // the menu has it
  await expect(page.locator('a[href$="app/lo-trinh"]').first()).toBeAttached();

  await page.goto(`${BASE}/app/dashboard`);
  const card = page.locator('.rmt-card');
  await expect(card).toContainText('Lộ trình hôm nay');
  await expect(card.locator('.rmt-item')).toHaveCount(2);
  await expect(card.locator('.rmt-count')).toHaveText('0/2 buổi xong');
});

test('no roadmap yet: the home card invites to build one', async ({ page }) => {
  const s = makeState({ setupDone: false });
  await openStudent(page, '/app/dashboard', s);
  await expect(page.locator('.rmt-invite')).toHaveAttribute('href', '/app/lo-trinh');
});
