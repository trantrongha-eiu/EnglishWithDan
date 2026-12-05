// Shared by the "React page vs old static page" specs: a static server that
// serves frontend/ like Render does for /app, and an element-by-element
// fingerprint (box + main styles) of a part of the page.
const path = require('path');
const fs = require('fs');
const http = require('http');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json',
};

// /app/<file that exists> is served as is (entrance-test.html, parent.html),
// any other /app/… route gets /app/index.html. overlay: a folder whose
// files are served instead of root's (an older copy of some pages).
function startStatic(root, port, overlay = '') {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const at = (dir, x) => { const f = path.join(dir, x); return f.startsWith(dir) && fs.existsSync(f) && !fs.statSync(f).isDirectory() ? f : null; };
    const exists = (x) => (overlay && at(overlay, x)) || at(root, x);
    if (p.startsWith('/app/') && !exists(p)) p = '/app/index.html';
    else if (!exists(p) && exists(p + '.html')) p += '.html';
    // Like Render: an unknown path gets 404.html, whose router (js/shared/clean-url-router.js)
    // sends retired pages (/reading.html, /dashboard.html?view=…) on to /app.
    let status = 200;
    if (!exists(p)) {
      if (!exists('/404.html')) { res.writeHead(404); res.end('not found'); return; }
      p = '/404.html'; status = 404;
    }
    const file = exists(p);
    res.writeHead(status, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(port, () => r(server)));
}

// skip: elements that are only wrappers in one of the two pages (#root)
function fingerprint(page, sel, skip = '') {
  return page.evaluate(([q, skipSel]) => {
    const root = document.querySelector(q);
    const base = root.getBoundingClientRect();
    const out = [{ k: 'ROOT', box: [base.width, base.x].map(Math.round) }];
    const PROPS = ['color', 'backgroundColor', 'fontSize', 'fontWeight', 'fontFamily', 'lineHeight', 'borderTopWidth', 'borderTopLeftRadius', 'display', 'textAlign', 'paddingLeft', 'paddingTop', 'marginTop'];
    for (const el of root.querySelectorAll('*')) {
      if (skipSel && el.matches(skipSel)) continue;
      if (el.closest('.lh-mascot') && !el.matches('.lh-mascot')) continue;
      if (el.closest('svg')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'contents' || cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      out.push({ k: `${el.tagName.toLowerCase()}.${[...el.classList].sort().join('.')}`, box: [r.x - base.x, r.y - base.y, r.width, r.height].map(Math.round), css: PROPS.map((p) => cs[p]).join('|') });
    }
    return out;
  }, [sel, skip]);
}

function diffPrints(a, b) {
  const out = [];
  if (a.length !== b.length) out.push(`element count ${a.length} (old) vs ${b.length} (new)`);
  for (let i = 0; i < Math.min(a.length, b.length) && out.length < 12; i++) {
    const x = a[i]; const y = b[i];
    if (x.k !== y.k) { out.push(`#${i} ${x.k} vs ${y.k}`); break; }
    if (x.box.some((v, j) => Math.abs(v - y.box[j]) > 2)) out.push(`#${i} ${x.k} box ${x.box} vs ${y.box}`);
    if (x.css !== y.css) out.push(`#${i} ${x.k} css ${x.css} vs ${y.css}`);
  }
  return out;
}

const text = async (page, sel) => (await page.locator(sel).innerText()).replace(/\s+/g, ' ').trim();

// The first place two texts differ, with some context on each side
function firstTextDiff(a, b) {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  return [a.slice(Math.max(0, at - 40), at + 60), b.slice(Math.max(0, at - 40), at + 60)];
}

const QUIET_CSS = 'html{scroll-behavior:auto!important} *,*::before,*::after{animation:none!important;transition:none!important} #pcw-root,.nav-corner-dock,#ews-pet-layer,.ews-mascot-dock,.ask-lulu-bubble,#nav-vocab-goal-nudge{display:none!important}';

module.exports = { startStatic, fingerprint, diffPrints, text, firstTextDiff, QUIET_CSS };
