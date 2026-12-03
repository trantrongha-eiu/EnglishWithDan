// The public / auth pages (student-src/src/site) in a test: fonts and CDNs
// blocked, the API mocked (production is never touched), console errors
// collected. Shared by site-prerender.spec.js and site-auth.spec.js.
//   mock: { '/path': body | (req) => body | [status, body] }   (path without /api)
//   theme / lang: saved as the visitor's choice; user: signed in as them
async function openSite(page, base, url, { theme = '', lang = '', user = null, mock = {} } = {}) {
  const log = [];
  await page.addInitScript(([t, l, u]) => {
    if (t) localStorage.setItem('theme', t);
    if (l) localStorage.setItem('ews_lang', l);
    if (u) {
      localStorage.setItem('token', 'test-token');
      localStorage.setItem('user', JSON.stringify(u));
      localStorage.setItem('lastLoginAt', String(Date.now()));
    }
  }, [theme, lang, user]);
  await page.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|media\.ieltsthayha\.com/, (r) => r.abort());
  await page.route('https://englishwithdan.onrender.com/**', (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (p !== '/visits' && !p.startsWith('/track')) log.push(`${req.method()} ${p} ${req.postData() || ''}`.trim());
    if (mock[p]) {
      const out = typeof mock[p] === 'function' ? mock[p](req) : mock[p];
      return Array.isArray(out) ? json(out[1], out[0]) : json(out);
    }
    if (p === '/contact') return json({ success: true, message: 'Đã nhận thông tin!' });
    return json({ success: true });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://localhost:${base}${url}`);
  return { log, errors };
}

module.exports = { openSite };
