// @ts-check
/**
 * Mindset exercise screens (course engine, /app/mindset-N):
 *  - the book's own marks: ==highlighted words== (bk-hl), ++underlined++ (bk-u),
 *    **bold** in prompts — rendered, never shown as raw markers;
 *  - the student highlighter ("Bôi màu", key H) works on the passage AND the
 *    instructions / questions, on selections over several paragraphs, keeps the
 *    passage's highlights after a reload, and the recolour/remove panel acts on
 *    the whole stroke;
 *  - pictures cut from the book sit on the exercises that need them.
 *
 * Self-contained like mindset-passage-page.spec.js: in-memory MongoDB seeded
 * with MINDSET-1 + MINDSET-2 by the real seed scripts, the real backend on a
 * random port, a static server for frontend/ on :3000.
 *
 * Run: npm run test:e2e -- mindset-highlight   (E2E_SHOTS=<dir> saves screenshots)
 */
const { test, expect } = require('@playwright/test');
const { send404 } = require('./helpers/render404');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BACKEND = path.join(ROOT, 'backend');
const FRONTEND = path.join(ROOT, 'frontend');
const PROD_API = 'https://englishwithdan.onrender.com';
const STATIC_PORT = 3000;
const SHOTS = process.env.E2E_SHOTS || '';

const breq = (m) => require(require.resolve(m, { paths: [BACKEND] }));

let mongod, apiServer, staticServer, apiBase, student, studentToken;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function startStatic() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      if ((p.startsWith('/app/') && !p.startsWith('/app/assets/')) || p === '/app') p = '/app/index.html';
      const file = path.join(FRONTEND, p);
      if (!file.startsWith(FRONTEND) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        send404(res); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(STATIC_PORT, () => resolve(srv));
  });
}

test.describe.configure({ mode: 'serial' });
test.use({ baseURL: `http://localhost:${STATIC_PORT}` });

test.beforeAll(async () => {
  test.setTimeout(300 * 1000);
  const { MongoMemoryServer } = breq('mongodb-memory-server');
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('mindset_hl_e2e');
  process.env.MONGO_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'e2e-jwt-secret-not-for-production';

  const env = { ...process.env, MONGO_URI: uri };
  for (const key of ['mindset1', 'mindset2']) {
    execFileSync(process.execPath, ['scripts/seedMindsetMedia.js', key], { cwd: BACKEND, env, stdio: 'pipe' });
    execFileSync(process.execPath, ['scripts/seedCourse.js', key], { cwd: BACKEND, env, stdio: 'pipe' });
  }

  const mongoose = breq('mongoose');
  await mongoose.connect(uri);
  const app = require(path.join(BACKEND, 'app'));
  const users = require(path.join(BACKEND, 'tests', 'factories', 'userFactory'));
  await new Promise((resolve) => { apiServer = app.listen(0, resolve); });
  apiBase = `http://127.0.0.1:${apiServer.address().port}`;
  staticServer = await startStatic();
  student = await users.createPremiumStudent({ username: 'e2e_mindset_hl' });
  studentToken = users.signTokenFor(student);
});

test.afterAll(async () => {
  await new Promise((r) => (apiServer ? apiServer.close(r) : r()));
  await new Promise((r) => (staticServer ? staticServer.close(r) : r()));
  await breq('mongoose').disconnect();
  if (mongod) await mongod.stop();
});

async function wire(page) {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith(PROD_API)) {
      try {
        const resp = await route.fetch({ url: apiBase + url.slice(PROD_API.length) });
        return await route.fulfill({ response: resp });
      } catch (e) {
        if (/disposed|closed|Target page/i.test(String(e && e.message))) return;
        throw e;
      }
    }
    if (url.startsWith(`http://localhost:${STATIC_PORT}`)) return route.continue();
    // book pictures come from R2 — let them load for the screenshots
    if (/media\.ieltsthayha\.com/.test(url) && !process.env.E2E_NO_CDN) return route.continue();
    return route.abort();
  });
  await page.addInitScript(([t, u]) => {
    if (!sessionStorage.getItem('e2e-init')) {
      sessionStorage.setItem('e2e-init', '1');
      localStorage.setItem('token', t);
      localStorage.setItem('user', u);
      localStorage.setItem('ews_rm_ready:' + JSON.parse(u)._id, '1'); // roadmap already built (VocabGate lock)
      localStorage.setItem('lastLoginAt', String(Date.now()));
      localStorage.setItem('ews_seen_streak35_notice', '1');
    }
    document.addEventListener('DOMContentLoaded', () => {
      const st = document.createElement('style');
      st.textContent = '#nav-vocab-goal-nudge{display:none!important}';
      document.head.appendChild(st);
    });
  }, [studentToken, JSON.stringify({ _id: String(student._id), username: student.username, role: student.role,
    email: student.email, plan: 'premium', planExpiresAt: student.planExpiresAt, createdAt: student.createdAt })]);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  return errors;
}

// The book picture is there and (unless offline) has really loaded.
async function expectPicture(page, sel) {
  const img = page.locator(sel);
  await expect(img).toHaveCount(1);
  if (process.env.E2E_NO_CDN) return;
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((i) => i.complete ? i.naturalWidth : 0), { timeout: 20000 }).toBeGreaterThan(0);
  await page.waitForTimeout(400); // the screen's fade-in
}

// Select from (text node containing `fromText`, offset of it) to (node with
// `toText`, end of it) inside `rootSel`, then release the mouse there — what a
// student's drag-select does.
async function selectAndRelease(page, rootSel, fromText, toText) {
  await page.evaluate(([sel, a, b]) => {
    const root = document.querySelector(sel);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n, start = null, end = null;
    while ((n = walker.nextNode())) {
      if (!start && n.nodeValue.includes(a)) start = { n, o: n.nodeValue.indexOf(a) };
      if (start && n.nodeValue.includes(b)) { end = { n, o: n.nodeValue.indexOf(b) + b.length }; break; }
    }
    if (!start || !end) throw new Error('text not found: ' + a + ' / ' + b);
    const r = document.createRange();
    r.setStart(start.n, start.o);
    r.setEnd(end.n, end.o);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    end.n.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, [rootSel, fromText, toText]);
}

test('M1 U1: the book highlights its words; the student highlighter works across paragraphs, on the questions, and survives a reload', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/app/mindset-1?lesson=M1-U01-L1&ex=M1-U01-L1-E02');

  const left = page.locator('.ce-pass-left');
  await expect(left.locator('.t1-passage')).toBeVisible();
  // the 8 highlighted words of pp. 8–9, never raw "=="
  await expect(left.locator('mark.bk-hl')).toHaveCount(8);
  await expect(left.locator('mark.bk-hl').first()).toHaveText('value');
  await expect(left).not.toContainText('==');
  // tools on the task card, not only on the passage
  await expect(page.locator('.ce-tools #ce-tool-hl')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u01-page.png') });

  // tool on → a drag over paragraphs A and B (bold "B" in between) is highlighted
  await page.locator('#ce-tool-hl').click();
  await expect(page.locator('#ce-tool-hl')).toHaveClass(/active/);
  await expect(page.locator('#ce-tool-hint')).toContainText('Đang bật');
  await selectAndRelease(page, '.ce-pass-left', 'But are they missing out', 'the Middle East');
  const stroke = left.locator('span.hl');
  await expect.poll(() => stroke.count()).toBeGreaterThanOrEqual(2);
  const groups = await stroke.evaluateAll((els) => [...new Set(els.map((e) => e.dataset.g))]);
  expect(groups).toHaveLength(1);
  await expect(left).toContainText('But are they missing out');

  // ... and on the right: the instruction of a part
  await selectAndRelease(page, '.ce-pass-right', 'Which advantages are mentioned', 'Ignore the highlighted words');
  await expect(page.locator('.ce-pass-right .t1-instr span.hl')).not.toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u01-highlighted.png') });

  // reload: the passage's highlights come back
  await page.reload();
  await expect(left.locator('.t1-passage')).toBeVisible();
  await expect.poll(() => left.locator('span.hl').count()).toBeGreaterThanOrEqual(1);
  await expect(left.locator('span.hl').first()).toContainText('But are they missing out');

  // click a highlight → panel → remove: the whole stroke goes (fresh stroke)
  await page.locator('#ce-tool-hl').click();
  await selectAndRelease(page, '.ce-pass-left', 'In South Africa', 'Europe');
  await expect(left.locator('span.hl[data-g]').filter({ hasText: 'In South Africa' })).toHaveCount(1);
  const before = await left.locator('span.hl').count();
  await page.keyboard.press('h'); // tool off — a plain click opens the panel
  const g = await left.locator('span.hl[data-g]').last().getAttribute('data-g');
  await left.locator(`span.hl[data-g="${g}"]`).first().click();
  await expect(page.locator('#hl-edit-panel')).toBeVisible();
  await page.locator('#hl-remove-btn').click();
  await expect(left.locator(`span.hl[data-g="${g}"]`)).toHaveCount(0);
  expect(await left.locator('span.hl').count()).toBeLessThan(before);
  expect(errors).toEqual([]);
});

test('M1 U3 Ex. 14: the Exam skills sentences with their highlighted words', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/app/mindset-1?lesson=M1-U03-L4&ex=M1-U03-L4-E10');
  const left = page.locator('.ce-pass-left');
  await expect(left.locator('mark.bk-hl')).toHaveCount(8);
  await expect(left).toContainText('The course starts at');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u03-ex14.png') });
  expect(errors).toEqual([]);
});

test('M1 U5: lead-in pictures, topic sentence highlighted, underlined options', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/app/mindset-1?lesson=M1-U05-L1&ex=M1-U05-L1-E01');
  await expectPicture(page, '.t1-stim img[src*="m1u05-mall"]');
  await expect(page.locator('.t1-cat-pool .t1-chip')).toHaveCount(13);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u05-leadin.png') });

  await page.goto('/app/mindset-1?lesson=M1-U05-L2&ex=M1-U05-L2-E01');
  await expect(page.locator('.ce-pass-left mark.bk-hl')).toHaveText('Malls need to change to survive.');

  await page.goto('/app/mindset-1?lesson=M1-U05-L4&ex=M1-U05-L4-E03');
  await expect(page.locator('.t1-match-left u.bk-u')).toHaveCount(3);
  await expect(page.locator('#app')).not.toContainText('++');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u05-ex6.png') });
  expect(errors).toEqual([]);
});

test('M1 U7 + U8: flow-chart pictures, underlined word pairs', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/app/mindset-1?lesson=M1-U07-L4&ex=M1-U07-L4-E04');
  await expectPicture(page, '.t1-stim img[src*="m1u07-camcorder"]');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u07-camcorder.png') });

  await page.goto('/app/mindset-1?lesson=M1-U08-L1&ex=M1-U08-L1-E01');
  await expect(page.locator('.t1-item .q u.bk-u')).toHaveCount(10);
  await expect(page.locator('.t1-item .q').first()).toHaveText('A predator catches and eats its prey.');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm1u08-underlined.png') });
  expect(errors).toEqual([]);
});

test('M2: photos, timeline, signs and flow-chart from the book; **bold** in prompts rendered', async ({ page }) => {
  const errors = await wire(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/app/mindset-2?lesson=M2-U02-L1&ex=M2-U02-L1-E01');
  await expectPicture(page, '.t1-stim img[src*="m2u02-legends"]');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm2u02-legends.png') });

  await page.goto('/app/mindset-2?lesson=M2-U07-L1&ex=M2-U07-L1-E01');
  await expectPicture(page, '.t1-stim img[src*="m2u07-signs"]');

  await page.goto('/app/mindset-2?lesson=M2-U07-L2&ex=M2-U07-L2-E02');
  await expectPicture(page, '.ce-pass-left img[src*="m2u07-flowchart"]');
  await expect(page.locator('#app')).not.toContainText('**');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'm2u07-flowchart.png') });
  expect(errors).toEqual([]);
});
