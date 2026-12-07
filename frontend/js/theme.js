// ── URL canonicalization (routing audit 2026-11-14) ─────────────────────
// Render serves both "/reading" and "/reading/" as reading.html. With the
// trailing slash every RELATIVE URL on the page (a JS-built "dashboard.html"
// link, a pushState('writing.html'), api-client's 'login.html' bounce…)
// resolved under "/reading/" and 404'd, and auth.js read the page name as ""
// (= public) and bounced logged-in students to the dashboard. This is the
// first synchronous script on every page, so drop the slash here, before
// anything else resolves a URL — replaceState also moves the document's base
// URL, no reload. /admin/ (its own SPA, never loads this file) and /app/ (the
// student React app, base /app/) keep their slash.
//
// 2026-12-04: also hide ".html" — "/login.html" shows as "/login" and
// "/index.html" as "/" (every link and JS redirect still says x.html; Render
// serves "/x" as x.html, so a reload or a shared link keeps working). Only
// root-level pages, never /admin.html (/admin is the admin SPA folder), and
// not on localhost: the e2e static server (http-server) has no clean URLs.
(function () {
  try {
    var p = location.pathname;
    var q = p;
    if (q.length > 1 && /\/$/.test(q) && !/^\/(admin|app)\/$/.test(q)) {
      q = q.replace(/\/+$/, '').replace(/^\/+/, '/');
    }
    var host = location.hostname;
    var m = q.match(/^\/([^/.]+)\.html$/);
    if (m && m[1] !== 'admin' && host !== 'localhost' && host !== '127.0.0.1') {
      q = m[1] === 'index' ? '/' : '/' + m[1];
    }
    if (q !== p) history.replaceState(history.state, '', q + location.search + location.hash);
  } catch (e) { /* never block the page over this */ }
})();

// iPhone / iPad Safari zooms the whole page in when a field under 16px gets
// focus (answer blanks, search boxes, chat) and leaves it zoomed. maximum-
// scale=1 stops only that: iOS still lets the student pinch-zoom. iOS only —
// Android doesn't auto-zoom, and there the same setting would block pinch.
(function () {
  try {
    var ua = navigator.userAgent || '';
    var ios = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (!ios) return;
    var fix = function () {
      var m = document.querySelector('meta[name="viewport"]');
      if (m && !/maximum-scale/.test(m.content)) m.content += ', maximum-scale=1';
    };
    fix();
    document.addEventListener('DOMContentLoaded', fix);
  } catch (e) { /* never block the page over this */ }
})();

// hex "#rgb" / "#rrggbb" -> "rgba(r,g,b,a)". Shared by the accent applier
// below and profile.html's live-preview swatch handler. Defined first so
// the pre-paint IIFE can use it.
window.hexToRgba = function (hex, alpha) {
  var h = String(hex || '').trim().replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (h.length !== 6) return null;
  var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
};

// Apply saved theme + personal accent IMMEDIATELY to avoid a flash of the
// wrong colours.
(function () {
  const t = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', t);

  // Personal accent colour picked on profile.html ("Màu chủ đề cá nhân").
  // It was only ever applied on the profile page itself — an inline style on
  // <html> that doesn't survive a navigation — so the label's promise of a
  // device-wide colour never held anywhere else. Apply it here (runs before
  // first paint on every page) so it actually sticks, and drive the WHOLE
  // brand palette off it: --brand/--brand-dark are what components.css /
  // main.css consume, --primary is the mobile.css alias, --brand-light is
  // the 12%-tint used for hover/subtle backgrounds. --accent follows
  // --brand automatically (css/mobile.css :root). --brand2 (gradient
  // secondary) is intentionally left alone.
  try {
    const acc = JSON.parse(localStorage.getItem('profileAccent') || 'null');
    if (acc && acc.primary && acc.dark) {
      const S = document.documentElement.style;
      S.setProperty('--primary', acc.primary);
      S.setProperty('--primary-dark', acc.dark);
      S.setProperty('--brand', acc.primary);
      S.setProperty('--brand-dark', acc.dark);
      const light = window.hexToRgba(acc.primary, 0.12);
      if (light) S.setProperty('--brand-light', light);
    }
  } catch (e) { /* malformed value — ignore, keep the brand default */ }
})();

// Links to a section of this page (#contact) scroll there without adding a
// "#…" to the address.
document.addEventListener('click', function (e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  var a = e.target.closest && e.target.closest('a[href^="#"]');
  if (!a || (a.target && a.target !== '_self')) return;
  var id = a.getAttribute('href').slice(1);
  try { id = decodeURIComponent(id); } catch (err) { return; }
  var el = id && document.getElementById(id);
  if (!el) return;
  e.preventDefault();
  el.scrollIntoView();
});

function toggleDark() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
  _syncDarkIcons(next);
}

function _syncDarkIcons(t) {
  const icon = t === 'dark' ? '☀️' : '🌙';
  document.querySelectorAll('.dark-toggle-icon').forEach(el => { el.textContent = icon; });
}

window.addEventListener('DOMContentLoaded', function () {
  _syncDarkIcons(localStorage.getItem('theme') || 'light');
});
