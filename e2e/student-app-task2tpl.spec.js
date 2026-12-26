// @ts-check
/**
 * Task 2 Templates in the React app (/app/task2-template).
 *
 * The API is a mock (progress rows, homework, type guides from
 * backend/scripts/data/task2/typeGuides.js, history); the template text is
 * the real js/task2-generic-templates.js. Production is never touched. Each
 * screen must render without errors and fit a phone; each action must send
 * the requests recorded in e2e/fixtures/flow-requests/ (checked against the
 * old static page before it was retired on 2026-12-04).
 *
 * Run: npx playwright test e2e/student-app-task2tpl.spec.js --workers=1
 *      E2E_FRONTEND=<dir> serves another build, E2E_SHOTS=<dir> saves screenshots.
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { expectRecordedRequests } = require('./helpers/flow-requests');

const ROOT = path.join(__dirname, '..');
const FRONTEND = path.resolve(process.env.E2E_FRONTEND || path.join(ROOT, 'frontend'));
const SHOTS = process.env.E2E_SHOTS || '';
const PORT = 3140 + 100 * Number(process.env.TEST_PARALLEL_INDEX || 0); // one static server per worker
const BASE = `http://localhost:${PORT}`;
const GUIDES = require(path.join(ROOT, 'backend', 'scripts', 'data', 'task2', 'typeGuides.js'));
const GUIDE_KEYS = ['recognise', 'outline', 'upgrade', 'language', 'essay', 'mistakes']; // student-src/src/pages/task2Template/guideQuizRules.js

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};
let server;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (p.startsWith('/app/') && !p.startsWith('/app/assets/')) p = '/app/index.html';
    const file = path.join(FRONTEND, p);
    if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      send404(res); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, r));
});
test.afterAll(() => new Promise((r) => server.close(r)));

const USER = { _id: 'me1', id: 'me1', username: 'hocvien', firstName: 'An', lastName: 'Trần', role: 'student', plan: 'premium' };
const FREE = { ...USER, plan: 'free', createdAt: '2020-01-01T00:00:00.000Z' };
const T = '2026-11-01T00:00:00.000Z';
const row = (typeId, level, extra) => ({ typeId, level, steps: {}, drillRounds: [], mastery: {}, warmupScore: 0, assembleBest: 0, applyText: [], reviewStage: 0, nextReviewAt: null, ...extra });

// Type 01: four steps done, review due, some weak lines; Type 02 begun; Type 03 all done
function worked(level = 'band6') {
  return [
    row('type01', level, {
      steps: { warmup: T, read: T, drill: T, assemble: T }, drillRounds: [3, 3, 3, 3],
      mastery: { '0-0': 4, '0-1': 2, '1-0': 1, '1-1': 3, '2-0': 0, '2-1': 2 }, warmupScore: 75, assembleBest: 62,
      applyText: ['In recent years, online learning has become increasingly common in many parts of the world.', '', '', ''],
      reviewStage: 1, nextReviewAt: '2026-01-01T00:00:00.000Z',
    }),
    row('type02', level, { steps: { warmup: T }, drillRounds: [2], warmupScore: 50 }),
    row('type03', level, { steps: { warmup: T, read: T, drill: T, assemble: T, apply: T }, drillRounds: [3, 3, 3, 3], assembleBest: 80, nextReviewAt: '2099-01-01T00:00:00.000Z' }),
  ];
}
const upTo = (n, extra = {}) => [row('type01', 'band6', { steps: Object.fromEntries(['warmup', 'read', 'drill', 'assemble', 'apply'].slice(0, n).map((k) => [k, T])), drillRounds: n >= 3 ? [3, 3, 3, 3] : [], ...extra })];
const HOMEWORK = [{
  _id: 'a1', title: 'BTVN tuần 3', className: 'IELTS 6.5', deadline: '2026-12-01T00:00:00.000Z',
  resources: [
    { resourceType: 'task2_template', resourceCode: 'type01||band6', itemId: 'i1', completed: false },
    { resourceType: 'task2_template', resourceCode: 'type01||band7', itemId: 'i2', completed: false },
    { resourceType: 'task2_template', resourceCode: 'type03||band6', itemId: 'i3', completed: true },
  ],
}];
const HISTORY = [
  { _id: 'h1', templateType: 'type01', templateName: 'Type 01 – Advantages & Disadvantages', level: 'band6', mode: 'path', totalItems: 14, correctItems: 11, createdAt: '2026-11-10T09:00:00.000Z' },
  { _id: 'h2', templateType: 'type06', templateName: 'Type 06 – Agree / Disagree', level: 'band7', mode: 'path', isExam: true, totalItems: 12, correctItems: 5, createdAt: '2026-11-09T09:00:00.000Z' },
  { _id: 'h3', templateType: 'type01', templateName: 'Type 01 – Advantages & Disadvantages', level: 'band6', mode: 'review', totalItems: 6, correctItems: 4, createdAt: '2026-11-08T09:00:00.000Z' },
];

async function open(page, url, state = {}) {
  const log = [];
  const user = state.user || USER;
  await page.addInitScript(([u, theme]) => {
    Math.random = () => 0;
    if (theme) localStorage.setItem('theme', theme);
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify(u));
    localStorage.setItem('lastLoginAt', String(Date.now()));
    localStorage.setItem('ews_seen_streak35_notice', '1');
    localStorage.setItem('ews_page_help_seen', '1');
    localStorage.setItem('ews_onboarding_tour_v1_dashboard.html', '1');
    localStorage.setItem('ews_onboarding_tour_v1_task2-template.html', '1');
    localStorage.setItem('t2_progress', JSON.stringify({ xp: 120, streak: 3 }));
    window.speechSynthesis && (window.speechSynthesis.speak = () => {});
    window.__go = (route) => { history.pushState(null, '', '/app' + route); window.dispatchEvent(new PopStateEvent('popstate')); };
  }, [user, state.theme || '']);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|media\.ieltsthayha\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({
      status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
    });
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    if (p.startsWith('/task2template') && req.method() !== 'GET') {
      log.push(`${req.method()} ${p} ${(req.postData() || '').replace(/"timeTakenSec":\d+/, '"timeTakenSec":N')}`);
    }
    if (p === '/task2template/progress') {
      const lv = u.searchParams.get('level');
      return json({ success: true, progress: (state.progress || []).filter((r) => r.level === lv) });
    }
    if (p.startsWith('/task2template/progress/')) return json({ success: true });
    if (p === '/task2template/history') return json({ success: true, attempts: state.history || [] });
    // the guide's reading quizzes (2026-11-25): passed for every type unless a test says otherwise,
    // so the 5-step path is open
    if (p === '/task2template/guide-quiz') return json({ success: true, quiz: state.guideQuiz || GUIDES.map((g) => ({ typeId: g.typeId, sections: Object.fromEntries(GUIDE_KEYS.map((k) => [k, { best: 100, passedAt: T }])) })) });
    if (p.startsWith('/task2template/guide-quiz/')) {
      if (state.quizFails) return json({ success: false }, 500);
      const b = JSON.parse(req.postData());
      const pct = Math.round((b.correct / b.total) * 100);
      return json({ success: true, progress: { typeId: p.split('/').pop(), sections: { [b.section]: { best: pct, passedAt: pct >= 90 ? T : null } } } });
    }
    if (p === '/task2/type-guides') return json({ success: true, guides: GUIDES });
    if (p === '/assignments/mine') return json({ success: true, assignments: state.homework || [] });
    return json({ success: true });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + url);
  await page.addStyleTag({ content: 'body{margin:0} *,*::before,*::after{animation:none!important;transition:none!important} #pcw-root,.nav-corner-dock,#ews-pet-layer,.ews-mascot-dock,.ask-lulu-bubble{display:none!important}' });
  return { log, errors };
}

const text = async (page, sel) => (await page.locator(sel).innerText()).replace(/\s+/g, ' ').replace(/\b(Lulu|Lumi) \S+ /g, 'Lulu ').replace(/⏱ \d\d:\d\d/g, '⏱ mm:ss').trim();

// ── steps ──
const ready = async (p) => { await p.locator('.pth-steps .pth-step').nth(4).waitFor(); await p.locator('.t2-guide').waitFor(); };
const stepBtn = (p, i) => p.locator('.pth-steps .pth-step').nth(i).locator('.pth-btn');
async function warmupOrder(p) {
  await ready(p); await stepBtn(p, 0).click();
  await p.locator('.pth-struct').waitFor();
  await p.locator('.pth-actions .pth-btn--primary').click();
  await p.locator('.pth-order-slots').waitFor();
}
// Put every remaining line in, check, show the answer, go on — until the end
async function finishWarmup(p) {
  for (let k = 0; k < 12; k++) {
    if (await p.locator('.pth-done').count()) return;
    while (await p.locator('.pth-pool .pth-sent').count()) await p.locator('.pth-pool .pth-sent').first().click();
    const check = p.locator('.pth-actions .pth-btn--primary', { hasText: 'Kiểm tra' });
    if (await check.count()) await check.click();
    const answer = p.locator('.pth-actions .pth-btn', { hasText: 'Xem đáp án' });
    if (await answer.count()) await answer.click();
    await p.locator('.pth-actions .pth-btn--primary', { hasText: /Đoạn tiếp theo|Hoàn thành/ }).click();
  }
}
// One move on the current ③ item: Tiếp, Xem đáp án, a chunk, the blanks, or Không nhớ
async function drillMove(p) {
  if (await p.locator('#pth-next').count()) return p.locator('#pth-next').click();
  const reveal = p.locator('.pth-actions .pth-btn', { hasText: 'Xem đáp án' });
  if (await reveal.count()) return reveal.click();
  if (await p.locator('.pth-build-bank').count()) {
    if (await p.locator('.pth-build-bank .pth-chunk').count()) return p.locator('.pth-build-bank .pth-chunk').first().click();
    return p.locator('.pth-build-ans .pth-chunk').last().click();
  }
  if (await p.locator('.pth-blank').count()) {
    for (const b of await p.locator('.pth-blank').all()) await b.fill('x');
    return p.locator('#pth-fade-actions .pth-btn--primary').click();
  }
  return p.locator('#pth-giveup').click();
}
async function drillUntil(p, sel) {
  for (let i = 0; i < 300 && !(await p.locator(sel).count()); i++) await drillMove(p);
  await p.locator(sel).waitFor();
}
const longText = 'In recent years online learning has become increasingly common in many parts of the world and while it offers several benefits it also has some potential drawbacks. '.repeat(5);

const PAGES = {
  home: { url: '', ready },
  homeWorked: { url: '', ready, patch: (s) => { s.progress = worked(); s.homework = HOMEWORK; } },
  band7: { url: 'type=type06&level=band7', ready, patch: (s) => { s.progress = worked('band7'); s.homework = HOMEWORK; } },
  homework7: { url: 'level=band7', ready, patch: (s) => { s.homework = HOMEWORK; } },
  guide: {
    url: 'type=type02', root: '#tpl-guide-area',
    ready: async (p) => {
      await ready(p);
      // The guide starts open while the quiz results load, then closes once
      // they say all 6 are passed (and the screen can re-mount once more as
      // progress lands) — a click in that window got undone. Open until it
      // stays open.
      await p.locator('.t2-guide .t2-g-prog.is-ok').waitFor({ state: 'attached' });
      await expect(async () => {
        if (!(await p.locator('.t2-guide').evaluate((d) => d.open))) await p.locator('.t2-guide > summary').click();
        await expect(p.locator('.t2-g-sec > summary').first()).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 30000 });
      for (const s of await p.locator('.t2-g-sec > summary').all()) await s.click();
    },
  },
  warmupIntro: { url: 'type=type06', ready: async (p) => { await ready(p); await stepBtn(p, 0).click(); await p.locator('.pth-struct').waitFor(); } },
  warmupOrder: { url: '', ready: warmupOrder },
  warmupWrong: {
    url: '',
    ready: async (p) => {
      await warmupOrder(p);
      while (await p.locator('.pth-pool .pth-sent').count()) await p.locator('.pth-pool .pth-sent').first().click();
      await p.locator('.pth-actions .pth-btn--primary').click();
      await p.locator('.pth-fb--bad').waitFor();
    },
  },
  warmupHint: {
    url: 'type=type07',
    ready: async (p) => { await warmupOrder(p); await p.locator('#pth-hint').click(); await p.locator('.pth-sent.is-hint').waitFor(); },
  },
  warmupDone: { url: '', ready: async (p) => { await warmupOrder(p); await finishWarmup(p); } },
  read: { url: '', patch: (s) => { s.progress = upTo(1); }, ready: async (p) => { await ready(p); await stepBtn(p, 1).click(); await p.locator('.pth-read-para').first().waitFor(); } },
  readNoVi: {
    url: '', patch: (s) => { s.progress = upTo(1); },
    ready: async (p) => { await ready(p); await stepBtn(p, 1).click(); await p.locator('.pth-act-right .pth-icon-btn').click(); await p.locator('.pth-actions .pth-btn--primary').click(); await p.locator('.pth-actions .pth-btn--primary', { hasText: 'Sang bước' }).waitFor(); },
  },
  drillBuild: {
    url: '', patch: (s) => { s.progress = upTo(2); },
    ready: async (p) => { await ready(p); await stepBtn(p, 2).click(); await p.locator('.pth-build-bank').waitFor(); await p.locator('.pth-build-bank .pth-chunk').first().click(); },
  },
  drillBuildDone: {
    url: '', drop: '.pth-drill-meta > span:first-child', patch: (s) => { s.progress = upTo(2); },
    ready: async (p) => {
      await ready(p); await stepBtn(p, 2).click();
      await drillUntil(p, '#pth-next');
    },
  },
  drillFade: {
    url: '', patch: (s) => { s.progress = upTo(2, { drillRounds: [1] }); },
    ready: async (p) => { await ready(p); await stepBtn(p, 2).click(); await p.locator('.pth-blank').first().waitFor(); await p.locator('.pth-blank').first().fill('wrong'); await p.locator('#pth-hint').click(); },
  },
  // (the new page counts a sentence sent back to the end of the round at once)
  drillFadeChecked: {
    url: '', drop: '.pth-drill-meta > span:first-child', patch: (s) => { s.progress = upTo(2, { drillRounds: [1] }); },
    ready: async (p) => {
      await ready(p); await stepBtn(p, 2).click();
      // both pages focus the first blank 30 ms in: typing before that lands in the wrong blank
      await expect(p.locator('.pth-blank').first()).toBeFocused();
      for (const b of await p.locator('.pth-blank').all()) await b.fill('x');
      await p.locator('#pth-fade-actions .pth-btn--primary').click();
      await p.locator('.pth-blank-fix').first().waitFor();
    },
  },
  drillRecall: {
    url: '', patch: (s) => { s.progress = upTo(2, { drillRounds: [2] }); },
    ready: async (p) => { await ready(p); await stepBtn(p, 2).click(); await p.locator('#pth-wbw .wbwd-input').waitFor(); },
  },
  drillRecallGiveUp: {
    url: 'level=band7', drop: '.pth-drill-meta > span:first-child', patch: (s) => { s.progress = [row('type01', 'band7', { steps: { warmup: T, read: T }, drillRounds: [2] })]; },
    ready: async (p) => { await ready(p); await stepBtn(p, 2).click(); await p.locator('#pth-recall-in').fill('This is my answer'); await p.locator('#pth-recall-check').click(); await p.locator('.pth-diff').waitFor(); },
  },
  drillBetween: {
    url: '', patch: (s) => { s.progress = upTo(2); },
    ready: async (p) => {
      await ready(p); await stepBtn(p, 2).click();
      await drillUntil(p, '.pth-between');
    },
  },
  assemble: { url: '', patch: (s) => { s.progress = upTo(3); }, ready: async (p) => { await ready(p); await stepBtn(p, 3).click(); await p.locator('.pth-asm-in').waitFor(); } },
  assembleChecked: {
    url: '', patch: (s) => { s.progress = upTo(3); },
    ready: async (p) => {
      await ready(p); await stepBtn(p, 3).click();
      await p.locator('.pth-asm-in').fill('In recent years topic has become increasingly common in many parts of the world. While topic offers benefits.');
      await p.locator('.pth-asm-hint, .ask-lulu').first().click();
      await p.locator('.pth-actions .pth-btn--primary').click();
      await p.locator('.pth-diff--box').waitFor();
    },
  },
  assembleResult: {
    url: '', patch: (s) => { s.progress = upTo(3); },
    ready: async (p) => {
      await ready(p); await stepBtn(p, 3).click();
      for (let i = 0; i < 6 && !(await p.locator('.pth-score').count()); i++) {
        await p.locator('.pth-asm-in').fill('In recent years topic has become increasingly common.');
        await p.locator('.pth-actions .pth-btn--primary').click();
        await p.locator('.pth-actions .pth-btn--primary').click();
      }
      await p.locator('.pth-score').waitFor();
    },
  },
  assembleB7: {
    url: 'type=type06&level=band7', drop: '#pth-asm-time', patch: (s) => { s.progress = [row('type06', 'band7', { steps: { warmup: T, read: T, drill: T } })]; },
    ready: async (p) => { await ready(p); await stepBtn(p, 3).click(); await p.locator('.pth-asm-in').first().waitFor(); },
  },
  apply: { url: '', patch: (s) => { s.progress = worked(); }, ready: async (p) => { await ready(p); await stepBtn(p, 4).click(); await p.locator('.pth-frames').first().waitFor(); } },
  applyResult: {
    url: '', patch: (s) => { s.progress = worked(); },
    ready: async (p) => {
      await ready(p); await stepBtn(p, 4).click();
      await p.locator('#pth-apply-in-1').fill(longText);
      await p.locator('.pth-actions .pth-btn--primary').click();
      await p.locator('.pth-model').waitFor();
    },
  },
  review: { url: '', patch: (s) => { s.progress = worked(); }, ready: async (p) => { await ready(p); await p.locator('.pth-review.is-due .pth-btn').click(); await p.locator('#pth-wbw .wbwd-input').waitFor(); } },
  fixDone: {
    url: '', patch: (s) => { s.progress = worked(); },
    ready: async (p) => {
      await ready(p); await p.locator('.pth-weak .pth-btn').click();
      for (let i = 0; i < 12 && !(await p.locator('.pth-done').count()); i++) {
        await p.locator('#pth-giveup').click();
        await p.locator('#pth-next').click();
      }
      await p.locator('.pth-done').waitFor();
    },
  },
  exam: { url: '', drop: '#pth-exam-time', ready: async (p) => { await ready(p); await p.locator('#tpl-exam-btn').click(); await p.locator('.t2-exam-bar').waitFor(); await p.locator('#pth-giveup').click(); } },
  examDone: {
    url: '', patch: (s) => { s.homework = HOMEWORK; },
    ready: async (p) => { await ready(p); await p.locator('#tpl-exam-btn').click(); await p.locator('#pth-giveup').click(); await p.locator('#pth-next').click(); await p.locator('.t2-exam-exit-btn').click(); await p.locator('.pth-done').waitFor(); },
  },
  full: { url: 'type=type04', root: '.tpl-full-box', ready: async (p) => { await ready(p); await p.locator('#tpl-full-btn').click(); await p.locator('.gtpl-sec').first().waitFor(); await p.locator('#tpl-full-vi-label').click(); await p.locator('.tpl-full-level-btn').nth(1).click(); } },
  history: { url: '', root: '.tpl-hist-box', patch: (s) => { s.history = HISTORY; }, ready: async (p) => { await ready(p); await p.locator('.tpl-glass-btn').nth(1).click(); await p.locator('.tpl-hist-entry').first().waitFor(); } },
  historyEmpty: { url: '', root: '.tpl-hist-box', ready: async (p) => { await ready(p); await p.locator('.tpl-glass-btn').nth(1).click(); await p.locator('.tpl-hist-empty').waitFor(); } },
  leave: {
    url: '', root: '.t2-quit-box',
    ready: async (p) => { await warmupOrder(p); await p.locator('.t2-type-tab-btn').nth(2).click(); await p.locator('.t2-quit-box').waitFor(); },
  },
  free: { url: '', patch: (s) => { s.user = FREE; }, ready: async (p) => { await p.locator('#um-overlay').waitFor(); await p.locator('#um-close').click(); } },
};

// Each screen renders in the app without errors and nothing scrolls sideways
async function check(browser, name, label, { viewport = { width: 1280, height: 900 }, patch = () => {} } = {}) {
  test.setTimeout(120 * 1000); // the drill screens take many clicks
  const cfg = PAGES[name];
  const root = cfg.root || '.tpl-page';
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const state = {};
  cfg.patch?.(state);
  patch(state);
  const { errors } = await open(page, '/app/task2-template' + (cfg.url ? '?' + cfg.url : ''), state);
  await cfg.ready(page);
  await expect(page.locator(root)).toBeVisible();
  expect((await text(page, root)).length).toBeGreaterThan(10);
  expect(await page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `t2tpl-${name}-${label}.png`.replace(/\s+/g, '-')), fullPage: true });
  await ctx.close();
  expect(errors).toEqual([]);
}

for (const name of Object.keys(PAGES)) {
  test(`${name} renders (desktop)`, ({ browser }) => check(browser, name, 'desktop'));
  test(`${name} renders and fits (phone)`, ({ browser }) => check(browser, name, 'phone', { viewport: { width: 390, height: 844 } }));
  test(`${name} renders (dark)`, ({ browser }) => check(browser, name, 'dark', { patch: (s) => { s.theme = 'dark'; } }));
}

// ── what each action sends ──
const FLOWS = {
  warmup: { url: '', flow: async (p, log) => { await warmupOrder(p); await finishWarmup(p); await expect.poll(() => log.length).toBe(1); } },
  read: {
    url: '', patch: (s) => { s.progress = upTo(1); },
    flow: async (p, log) => { await ready(p); await stepBtn(p, 1).click(); await p.locator('.pth-actions .pth-btn--primary').click(); await expect.poll(() => log.length).toBe(1); },
  },
  drillRound: {
    url: '', patch: (s) => { s.progress = upTo(2); },
    flow: async (p, log) => {
      await ready(p); await stepBtn(p, 2).click();
      await drillUntil(p, '.pth-between');
      await expect.poll(() => log.length).toBe(1);
    },
  },
  assemble: {
    url: '', patch: (s) => { s.progress = upTo(3, { mastery: { '0-0': 3, '1-1': 1 } }); },
    flow: async (p, log) => {
      await ready(p); await stepBtn(p, 3).click();
      for (let i = 0; i < 6 && !(await p.locator('.pth-score').count()); i++) {
        await p.locator('.pth-asm-in').fill('In recent years (general topic) has become increasingly common in many parts of the world.');
        await p.locator('.pth-actions .pth-btn--primary').click();
        await p.locator('.pth-actions .pth-btn--primary').click();
      }
      await expect.poll(() => log.length).toBe(2);
    },
  },
  applyDraftAndSubmit: {
    url: '', patch: (s) => { s.progress = worked(); },
    flow: async (p, log) => {
      await ready(p); await stepBtn(p, 4).click();
      await p.locator('#pth-apply-in-2').fill(longText);
      await p.locator('.pth-actions .pth-btn', { hasText: 'Lưu nháp' }).click();
      await expect.poll(() => log.length).toBe(1);
      await p.locator('.pth-actions .pth-btn--primary').click();
      await expect.poll(() => log.length).toBe(2);
    },
  },
  review: {
    url: '', patch: (s) => { s.progress = worked(); },
    flow: async (p, log) => {
      await ready(p); await p.locator('.pth-review.is-due .pth-btn').click();
      for (let i = 0; i < 12 && !(await p.locator('.pth-done').count()); i++) { await p.locator('#pth-giveup').click(); await p.locator('#pth-next').click(); }
      await expect.poll(() => log.length).toBe(2);
    },
  },
  exam: {
    url: 'type=type05',
    flow: async (p, log) => {
      await ready(p); await p.locator('#tpl-exam-btn').click();
      await p.locator('#pth-recall-in').fill('In recent years something has become a major concern');
      await p.locator('#pth-recall-check').click(); await p.locator('#pth-next').click();
      await p.locator('#tpl-exam-btn').click();
      await p.locator('.pth-done').waitFor();
      await expect.poll(() => log.length).toBe(1);
    },
  },
};
for (const [name, f] of Object.entries(FLOWS)) {
  test(`${name}: every action sends the recorded requests`, async ({ browser }) => {
    test.setTimeout(120 * 1000);
    const go = async (url) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      const state = {};
      f.patch?.(state);
      const { log, errors } = await open(page, url, state);
      await f.flow(page, log);
      await page.waitForTimeout(300);
      await ctx.close();
      return { log, errors };
    };
    const now = await go('/app/task2-template' + (f.url ? '?' + f.url : ''));
    expect(now.errors).toEqual([]);
    expectRecordedRequests('student-app-task2tpl', name, now.log);
  });
}

test.describe('inside the React app', () => {
  test('the old address forwards with its type and level', async ({ page }) => {
    await open(page, '/task2-template.html?type=type04&level=band7');
    await page.waitForURL('**/app/task2-template?type=type04&level=band7');
    await ready(page);
    await expect(page.locator('.t2-type-tab-btn.active')).toHaveAttribute('data-tpl-type', 'type04');
    await expect(page.locator('.t2-level-btn.active')).toHaveAttribute('data-level', 'band7');
  });

  test('type and level live in the address; Back returns to the type before', async ({ page }) => {
    await open(page, '/app/task2-template');
    await ready(page);
    await page.locator('.t2-type-tab-btn').nth(2).click();
    await expect(page).toHaveURL(/\?type=type03$/);
    await page.locator('.t2-level-btn').nth(1).click();
    await expect(page).toHaveURL(/\?type=type03&level=band7$/);
    await expect(page.locator('.t2-type-info-name')).toContainText('Band 7+');
    await page.goBack();
    await expect(page.locator('.t2-type-info-name')).toContainText('Band 6+');
    await page.goBack();
    await expect(page.locator('.t2-type-tab-btn.active')).toHaveAttribute('data-tpl-type', 'type01');
  });

  test('another type mid-step asks first; staying keeps the step, leaving opens the type', async ({ page }) => {
    await open(page, '/app/task2-template');
    await warmupOrder(page);
    await page.locator('.t2-type-tab-btn').nth(1).click();
    await page.locator('.t2-quit-box').waitFor();
    await page.locator('.t2-quit-continue').click();
    await expect(page.locator('.pth-order-slots')).toBeVisible();
    await expect(page).toHaveURL(/task2-template$/);
    await page.locator('.t2-type-tab-btn').nth(1).click();
    await page.locator('.t2-quit-leave').click();
    await expect(page).toHaveURL(/\?type=type02$/);
    await ready(page);
  });

  // 2026-12-26: a step left halfway is carried on
  const runs = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tpl_run:')));
  const again = async (page, i) => { await page.reload(); await ready(page); await stepBtn(page, i).click(); await expect(page.locator('.pth-resumed')).toBeVisible(); };

  test('① carries on after a reload; "Làm lại từ đầu" starts it over; finishing drops the draft', async ({ page }) => {
    test.setTimeout(90 * 1000);
    const { errors } = await open(page, '/app/task2-template');
    await warmupOrder(page);
    await expect(page.locator('.pth-resumed')).toHaveCount(0);
    const line = await page.locator('.pth-pool .pth-sent').first().innerText();
    await page.locator('.pth-pool .pth-sent').first().click();
    await again(page, 0);
    await expect(page.locator('.pth-order-slots .pth-sent')).toHaveCount(1);
    await expect(page.locator('.pth-order-slots .pth-sent')).toContainText(line);
    await page.locator('#pth-resume-restart').click();
    await expect(page.locator('.pth-struct')).toBeVisible();
    await expect(page.locator('.pth-resumed')).toHaveCount(0);
    expect(await runs(page)).toEqual([]);
    await page.locator('.pth-actions .pth-btn--primary').click();
    await finishWarmup(page);
    await expect(page.locator('.pth-done')).toBeVisible();
    expect(await runs(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('③ carries on at the next sentence and closes the round once', async ({ page }) => {
    test.setTimeout(120 * 1000);
    const { errors, log } = await open(page, '/app/task2-template', { progress: upTo(2, { drillRounds: [1] }) });
    await ready(page);
    await stepBtn(page, 2).click();
    const prompt = page.locator('.pth-vi-prompt');
    const first = await prompt.innerText();
    await expect(page.locator('.pth-blank').first()).toBeFocused();
    await drillMove(page); // answered (wrong), "Tiếp" not pressed
    await expect(page.locator('#pth-next')).toBeVisible();
    const left = await page.locator('.pth-drill-meta > span').first().innerText();
    await page.locator('#pth-next').click();
    const second = await prompt.innerText();
    const left2 = await page.locator('.pth-drill-meta > span').first().innerText();
    expect(left2).not.toBe(left);
    await again(page, 2);
    await expect(prompt).toHaveText(second);
    expect(second).not.toBe(first);
    await expect(page.locator('.pth-drill-meta > span').first()).toHaveText(left2);
    await page.locator('.pth-back').click(); // back to the path and in again: still there
    await stepBtn(page, 2).click();
    await expect(prompt).toHaveText(second);
    await drillUntil(page, '.pth-between');
    const rounds = log.filter((l) => l.includes('"drillRounds":[2]'));
    expect(rounds).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test('④ keeps the text being written, on both levels', async ({ page }) => {
    test.setTimeout(90 * 1000);
    const { errors } = await open(page, '/app/task2-template', { progress: [...upTo(3), row('type01', 'band7', { steps: { warmup: T, read: T, drill: T } })] });
    await ready(page);
    await stepBtn(page, 3).click();
    await page.locator('.pth-asm-in').fill('In recent years');
    await page.locator('.pth-actions .pth-btn--primary').click(); // paragraph 1 checked
    await page.locator('.pth-actions .pth-btn--primary').click();
    await page.locator('.pth-asm-in').fill('On the one hand');
    await again(page, 3);
    await expect(page.locator('.pth-asm-in')).toHaveValue('On the one hand');
    await expect(page.locator('.pth-act-right')).toContainText('Đoạn 2/');
    await page.goto(BASE + '/app/task2-template?type=type01&level=band7');
    await ready(page);
    await stepBtn(page, 3).click();
    await expect(page.locator('.pth-resumed')).toHaveCount(0); // each level has its own
    await page.locator('.pth-asm-in').nth(1).fill('My second paragraph');
    await again(page, 3);
    await expect(page.locator('.pth-asm-in').nth(1)).toHaveValue('My second paragraph');
    expect(errors).toEqual([]);
  });

  test('⚡ Ôn nhanh carries on; Thi thử is never kept', async ({ page }) => {
    test.setTimeout(90 * 1000);
    const { errors, log } = await open(page, '/app/task2-template', { progress: worked() });
    const review = page.locator('.pth-review.is-due .pth-btn');
    await ready(page);
    await review.click();
    await page.locator('#pth-giveup').click(); // sentence 1 answered
    await page.reload();
    await ready(page);
    await review.click();
    await expect(page.locator('.pth-resumed')).toBeVisible();
    await expect(page.locator('.pth-act-right')).toContainText('Câu 2/');
    for (let i = 0; i < 12 && !(await page.locator('.pth-done').count()); i++) {
      await page.locator('#pth-giveup').click();
      await page.locator('#pth-next').click();
    }
    await expect(page.locator('.pth-done')).toBeVisible();
    expect(log.filter((l) => l.includes('/task2template/save') && l.includes('"totalItems":6'))).toHaveLength(1);
    expect(await runs(page)).toEqual([]);
    await page.locator('#tpl-exam-btn').click();
    await page.locator('#pth-giveup').click();
    await page.locator('#pth-next').click();
    expect(await runs(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  // 2026-12-27: the guide's reading quizzes too
  const quizDrafts = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tpl_gq:')));
  const quizSec = (page) => page.locator('[data-gsec="recognise"]');
  const resumeBtn = (page) => page.locator('.t2-g-quiz-resume');
  const pick = (page) => page.locator('.gq-opt').first().click();

  test('a guide quiz left halfway carries on where it was; "Làm lại từ đầu" starts it over', async ({ page }) => {
    test.setTimeout(90 * 1000);
    const { errors, log } = await open(page, '/app/task2-template', { guideQuiz: [] });
    const sec = quizSec(page);
    await sec.locator('.t2-g-quizbox .pth-btn').click();
    await pick(page);
    await page.locator('.gq-actions .pth-btn').click();
    const q2 = await page.locator('.gq-q').innerText() + (await page.locator('.gq-opts').innerText());
    const score = await page.locator('.gq-score').innerText();
    await page.locator('.gq-exit').click();
    await expect(resumeBtn(page)).toContainText('Làm tiếp câu 2/10');
    await page.reload();
    await expect(resumeBtn(page)).toContainText('Làm tiếp câu 2/10');
    await resumeBtn(page).click();
    await expect(page.locator('.gq-count')).toHaveText('Câu 2/10');
    expect(await page.locator('.gq-q').innerText() + (await page.locator('.gq-opts').innerText())).toBe(q2);
    await expect(page.locator('.gq-score')).toHaveText(score);
    // left right after a pick: back on that question, answer and reason shown, no second try
    await pick(page);
    await page.reload();
    await resumeBtn(page).click();
    await expect(page.locator('.gq-count')).toHaveText('Câu 2/10');
    await expect(page.locator('.gq-why')).toBeVisible();
    await expect(page.locator('.gq-opt').first()).toBeDisabled();
    await page.locator('.gq-exit').click();
    await sec.locator('.t2-g-quizbox .pth-btn', { hasText: 'Làm lại từ đầu' }).click();
    await expect(page.locator('.gq-count')).toHaveText('Câu 1/10');
    await expect(page.locator('.gq-score')).toHaveText('✓ 0');
    expect(await quizDrafts(page)).toEqual([]);
    for (let i = 0; i < 10; i++) { await pick(page); await page.locator('.gq-actions .pth-btn').click(); }
    await expect(page.locator('.gq-result')).toBeVisible();
    await expect.poll(() => quizDrafts(page)).toEqual([]);
    expect(log.filter((l) => l.includes('/guide-quiz/type01'))).toHaveLength(1);
    await page.locator('.gq-actions .pth-btn').first().click();
    await expect(resumeBtn(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a guide quiz whose result did not reach the server can be handed in again', async ({ page }) => {
    test.setTimeout(90 * 1000);
    const state = { guideQuiz: [], quizFails: true };
    const { errors, log } = await open(page, '/app/task2-template', state);
    await quizSec(page).locator('.t2-g-quizbox .pth-btn').click();
    for (let i = 0; i < 10; i++) { await pick(page); await page.locator('.gq-actions .pth-btn').click(); }
    const score = await page.locator('.gq-res-score').innerText();
    await page.waitForTimeout(500);
    expect(await quizDrafts(page)).toHaveLength(1);
    state.quizFails = false;
    await page.reload();
    await resumeBtn(page).click();
    await page.locator('.gq-actions .pth-btn', { hasText: 'Xem kết quả' }).click();
    await expect(page.locator('.gq-res-score')).toHaveText(score);
    await expect.poll(() => quizDrafts(page)).toEqual([]);
    const sent = log.filter((l) => l.includes('/guide-quiz/type01'));
    expect(sent[sent.length - 1]).toBe(sent[0]);
    expect(errors).toEqual([]);
  });

  test('Back mid-step asks first too', async ({ page }) => {
    await open(page, '/app/task2-template?type=type02');
    await ready(page);
    await page.locator('.t2-type-tab-btn').nth(0).click();
    await ready(page);
    await warmupOrder(page);
    await page.goBack();
    await page.locator('.t2-quit-box').waitFor();
    await page.locator('.t2-quit-leave').click();
    await expect(page).toHaveURL(/\?type=type02$/);
  });

  test('"Làm lại từ đầu" asks, then clears the type', async ({ page }) => {
    const state = { progress: worked() };
    const { log } = await open(page, '/app/task2-template', state);
    await ready(page);
    await page.locator('.pth-link').click();
    await page.locator('.confirm-dialog-overlay, #confirm-dialog, [role=dialog]').last().getByRole('button', { name: /Xoá tiến độ/ }).click();
    await expect.poll(() => log).toEqual(['PUT /task2template/progress/type01 {"level":"band6","reset":true}']);
    await expect(page.locator('.pth-step.is-current .pth-step-title')).toContainText('Khung bài');
  });

  test('without Premium the page asks to upgrade and loads nothing', async ({ page }) => {
    await open(page, '/app/task2-template', { user: FREE });
    await expect(page.locator('#um-overlay')).toBeVisible();
    await expect(page.locator('.t2-type-tab-btn')).toHaveCount(0);
  });

  test('the menu, guide and activity tracker know the page', async ({ page }) => {
    await open(page, '/app/task2-template');
    await ready(page);
    expect(await page.evaluate(() => document.title)).toBe('Task 2 Templates – EnglishWithDan');
    await expect(page.locator('a[href="/app/task2-template"]').first()).toBeAttached();
  });
});
