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
    roadmap: { setupDone: s.setupDone, weights: s.weights, tracks: s.tracks, blocks: s.setupDone ? s.blocks : [], fromTemplate: s.fromTemplate || null, updatedAt: s.updatedAt || null },
    classTemplates: s.classTemplates || [],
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
    if (p === '/roadmap/status') return json({ success: true, required: true, setupDone: s.setupDone });
    if (p === '/roadmap/today') {
      const d = weekView(s, THIS_WEEK).days.find((x) => x.isToday);
      const blocks = (s.setupDone ? d.blocks : []).map((b) => (b.category === 'reading' ? { ...b, suggestion: AUTO.reading.action.label } : b));
      return json({ success: true, setupDone: s.setupDone, today: TODAY, blocks, fixed: [], makeUp: s.setupDone ? (s.makeUp || []) : [], week: s.setupDone ? { done: 0, blocks: 3, missed: (s.makeUp || []).length } : null });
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
      if (body.fromClassId) s.fromTemplate = { classId: body.fromClassId, appliedAt: new Date().toISOString() };
      s.setupDone = true;
      s.updatedAt = new Date().toISOString();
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
    if (p === '/roadmap/review') { s.reviews = [...(s.reviews || []), u.searchParams.get('week')]; return json({ success: true, review: s.review || null }); }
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
    await page.locator('.rm-ai > summary').click();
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

// ── v2: 📌 lộ trình mẫu của lớp, 📊 tổng kết tuần, the Lớp học menu ──

const TEMPLATE = {
  classId: 'cls1', className: 'IELTS 6.5 tối', teacher: 'Cô Lan', message: 'Cả lớp theo lịch này nhé!',
  updatedAt: new Date(Date.now() - 3600e3).toISOString(), totalMinutes: 75,
  blocks: [
    { id: 't1', day: 'mon', category: 'writing', minutes: 45, track: 'task2-course', note: 'Buổi 5' },
    { id: 't2', day: 'thu', category: 'vocabulary', minutes: 30, track: null, note: '' },
  ],
};

test('setup: the class template goes into the editor and is saved as my own', async ({ page }) => {
  const s = makeState({ setupDone: false, blocks: [], classTemplates: [TEMPLATE] });
  await openStudent(page, '/app/lo-trinh', s);
  const card = page.locator('[data-testid="rm-class-template"]');
  await expect(card).toContainText('IELTS 6.5 tối');
  await expect(card).toContainText('GV Cô Lan · 2 buổi · 1h15/tuần');
  await expect(card).toContainText('Cả lớp theo lịch này nhé!');
  await expect(card.locator('.rm-tpl-day')).toHaveCount(2);
  await card.locator('.rm-btn-primary').click();

  await expect(page.locator('.rm-editbar')).toContainText('Lịch gợi ý — chưa lưu');
  await expect(page.locator('.rm-edit')).toHaveCount(2);
  await page.locator('.rm-btn-primary', { hasText: 'Lưu lộ trình' }).click();
  const put = s.calls.find((c) => c.method === 'PUT' && c.path === '/roadmap').body;
  expect(put.fromClassId).toBe('cls1');
  expect(put.blocks.map((b) => [b.day, b.category, b.minutes, b.track, b.note])).toEqual([
    ['mon', 'writing', 45, 'task2-course', 'Buổi 5'], ['thu', 'vocabulary', 30, null, ''],
  ]);
  // saved from it → no banner until the teacher changes it again
  await expect(page.locator('.rm-weekbar')).toBeVisible();
  await expect(page.locator('[data-testid="rm-class-template"]')).toHaveCount(0);
});

test('after setup: a template changed by the teacher shows once, "Ẩn" hides it', async ({ page }) => {
  const s = makeState({ classTemplates: [TEMPLATE], updatedAt: new Date(Date.now() - 86400e3).toISOString() });
  await openStudent(page, '/app/lo-trinh', s);
  const card = page.locator('[data-testid="rm-class-template"]');
  await expect(card).toHaveCount(1);
  // compact: no day list on the week page
  await expect(card.locator('.rm-tpl-day')).toHaveCount(0);
  await card.locator('.rm-btn', { hasText: 'Ẩn' }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.rm-weekbar')).toBeVisible();
  await expect(page.locator('[data-testid="rm-class-template"]')).toHaveCount(0);
  // still reachable from the editor
  await page.locator('.rm-btn-primary', { hasText: 'Chỉnh lịch' }).click();
  await expect(page.locator('.rm-editbar .rm-btn', { hasText: '📌 Lịch mẫu lớp IELTS 6.5 tối' })).toBeVisible();
});

test('📊 tổng kết tuần: last week by default, the viewed week when looking back', async ({ page }) => {
  const lastWeek = addDays(THIS_WEEK, -7);
  const review = {
    weekStart: lastWeek, weekEnd: addDays(lastWeek, 6), finished: true, mood: 'good', rate: 75, prevRate: 50,
    summary: { blocks: 4, done: 3, dueSoFar: 4, doneSoFar: 3, missed: 1, plannedMinutes: 120, doneMinutes: 90 },
    byCategory: CATEGORIES.map((key) => ({ key, ...CATEGORY_META[key], plannedBlocks: key === 'reading' ? 4 : 0, doneBlocks: key === 'reading' ? 3 : 0, plannedMinutes: 0, doneMinutes: 0, practiced: key === 'speaking' ? 2 : 0, daysPracticed: 0 })),
    activeDays: 4, onlineMinutes: 150, prevOnlineMinutes: 90, vocabDaily: null,
    lines: ['👏 Tốt lắm — 3/4 buổi (75%). Chỉ còn chút nữa là trọn tuần.', '📈 Tăng 25 điểm % so với tuần trước (50%).'],
  };
  const s = makeState({ review });
  await openStudent(page, '/app/lo-trinh', s);
  const box = page.locator('[data-testid="rm-review"]');
  await expect(box.locator('summary')).toContainText('Tổng kết tuần trước');
  await box.locator('summary').evaluate((el) => { el.parentElement.open = true; });
  await expect(box.locator('.rm-review-lines li')).toHaveCount(2);
  await expect(box.locator('.rm-review-stat').first()).toContainText('3/4');
  await expect(box.locator('.rm-review-stat').nth(3)).toContainText('2h30');
  await expect(box.locator('.rm-review-cat')).toHaveCount(2); // reading planned + speaking practised
  expect(s.reviews[0]).toBeNull();

  await page.locator('button[aria-label="Tuần trước"]').click();
  await expect(page.locator('[data-testid="rm-review"] summary')).toContainText('Tổng kết tuần');
  await expect.poll(() => s.reviews.at(-1)).toBe(lastWeek);
  // a week ahead has nothing to review
  await page.locator('.rm-weekbar .rm-btn', { hasText: 'Tuần này' }).click();
  await page.locator('button[aria-label="Tuần sau"]').click();
  await expect(page.locator('.rm-weeklabel')).toHaveText(new RegExp(addDays(THIS_WEEK, 7).slice(8, 10)));
  await expect(page.locator('[data-testid="rm-review"]')).toHaveCount(0);
});

test('menu: Lộ trình lives in the Lớp học dropdown (Hộp thư stays on the bar)', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const s = makeState();
  await openStudent(page, '/app/lo-trinh', s);
  const dd = page.locator('.top-nav .nav-links .nav-dropdown').filter({ has: page.locator('> a[href="/app/classroom"]') });
  await expect(dd).toHaveCount(1);
  await expect(dd.locator('a[href="/app/lo-trinh"]')).toHaveCount(1);
  await expect(page.locator('.top-nav .nav-links > a[href="/app/lo-trinh"], .top-nav .nav-links > li > a[href="/app/lo-trinh"]')).toHaveCount(0);
  // the bar fits: Hộp thư on screen at the common desktop widths
  for (const width of [1280, 1366, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const inbox = page.locator('.top-nav a[href="/app/inbox"]').first();
    await expect(inbox).toBeVisible();
    const box = await inbox.boundingBox();
    expect(box.x + box.width, `width ${width}`).toBeLessThanOrEqual(width);
    await shot(page, `roadmap-nav-${width}`);
  }
});

// ── 2026-12-12: lộ trình bắt buộc, a plan that fits, học bù ──

test('no roadmap: practice pages are locked, saving one goes back to the page', async ({ page }) => {
  const s = makeState({ setupDone: false, blocks: [] });
  await openStudent(page, '/app/essential-grammar?lesson=abc', s);
  const lock = page.locator('.vgate-card');
  await expect(lock).toContainText('Lập lộ trình học trước đã nhé!');
  await expect(lock).toContainText('Essential Grammar');
  await shot(page, 'roadmap-lock');
  await lock.locator('a.vgate-go').click();
  await expect(page).toHaveURL(/\/app\/lo-trinh\?next=%2Fessential-grammar%3Flesson%3Dabc$/);
  await expect(page.locator('.rm-required')).toContainText('Bắt buộc trước khi luyện tập');

  await page.locator('.rm-goal-form button[type="submit"]').click();
  await page.locator('.rm-btn-primary', { hasText: 'Tạo lịch gợi ý' }).click();
  await page.locator('.rm-btn-primary', { hasText: 'Lưu lộ trình' }).click();
  await expect(page).toHaveURL(`${BASE}/app/essential-grammar?lesson=abc`);
  await expect(page.locator('.vgate-card')).toHaveCount(0);
  // remembered: the next page does not ask the server again
  expect(await page.evaluate(() => localStorage.getItem('ews_rm_ready:me1'))).toBe('1');
});

test('a saved roadmap: practice pages open (the status answer is remembered)', async ({ page }) => {
  const s = makeState();
  let asked = 0;
  page.on('request', (r) => { if (/\/api\/roadmap\/status$/.test(r.url())) asked += 1; });
  await openStudent(page, '/app/essential-grammar', s);
  await expect(page.locator('.vgate-card')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ews_rm_ready:me1'))).toBe('1');
  await page.reload();
  await expect(page.locator('.vgate-card')).toHaveCount(0);
  expect(asked).toBe(1);
});

test('goal form: an exam date that passed and minutes that do not fit must be fixed first', async ({ page }) => {
  const past = addDays(TODAY, -80);
  const s = makeState({ setupDone: false, blocks: [] });
  Object.assign(s.goal, { examDate: past, isPastExamDate: true, daysRemaining: -80, studyDays: ['mon', 'thu', 'sun'], preferredSessionMinutes: 60, weeklyStudyMinutes: 240 });
  await openStudent(page, '/app/lo-trinh', s);
  await expect(page.locator('.rm-field-warn')).toContainText('đã qua');
  const fit = page.locator('.rm-fit');
  await expect(fit).toContainText('chỉ được 180 phút/tuần');
  await shot(page, 'roadmap-goal-fix');
  await page.locator('.rm-goal-form button[type="submit"]').click();
  await expect(page.locator('.rm-msg.is-err')).toContainText('Ngày thi đã qua');
  expect(s.calls.some((c) => c.path === '/goals')).toBe(false);

  await page.locator('.rm-field-warn .rm-link', { hasText: 'Xoá ngày thi' }).click();
  await expect(page.locator('#rm-exam')).toHaveValue('');
  await page.locator('.rm-goal-form button[type="submit"]').click();
  await expect(page.locator('.rm-msg.is-err')).toContainText('chưa khớp');
  await fit.locator('.rm-btn', { hasText: 'Tăng lên 80 phút/buổi' }).click();
  await expect(page.locator('#rm-session')).toHaveValue('80');
  await expect(page.locator('.rm-fit')).toHaveCount(0);
  await expect(page.locator('.rm-hint')).toContainText('3 ngày × 80 phút = 240 phút/tuần');
  await page.locator('.rm-goal-form button[type="submit"]').click();
  expect(s.calls.find((c) => c.path === '/goals').body).toMatchObject({ examDate: null, preferredSessionMinutes: 80, weeklyStudyMinutes: 240 });
  await expect(page.locator('.rm-steps li.is-on')).toContainText('Ưu tiên');
});

test("home card: today's suggestion and this week's missed blocks to make up", async ({ page }) => {
  const s = makeState({ makeUp: [{ id: 'b-old', day: 'mon', category: 'writing', minutes: 30, status: 'missed', href: '/app/writing' }] });
  await openStudent(page, '/app/dashboard', s);
  const card = page.locator('.rmt-card');
  await expect(card.locator('.rmt-list .rmt-item').first()).toContainText('💡 Luyện Matching Headings');
  const mu = card.locator('.rmt-makeup');
  await expect(mu).toContainText('Học bù');
  await expect(mu.locator('.rmt-item')).toHaveAttribute('href', '/app/writing');
  await expect(mu).toContainText('Thứ 2');
});
