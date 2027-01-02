// ══════════════════════════════════════════════════════════════════════
//  CourseEngine — the shared Module → Lesson → Exercise runner behind every
//  WT1-system course page (writing-task1.html, writing-task2-course.html,
//  speaking-course.html). All three talk to the same /wt1/* API; a page only
//  supplies its course identity, its headline copy and any extra exercise
//  types (Speaking's speaking_response) via CourseEngine.start(cfg).
//
//  cfg:
//    courseCode       'IELTS-W-T1' — WT1History scope
//    overviewPath     '/wt1/overview' or '/wt1/overview?course=…'
//    pagePath         '/writing-task1.html' — base for pushState URLs
//    cleanPath        RegExp for the clean /…/:lesson URL (one capture group)
//    dictionaryKey    setupDictionaryDouble() source key
//    title            hero / paywall heading
//    paywallTitle, paywallBlurb, premiumBlurb, heroFallback
//    heroClass        default 't1-hero'
//    heroTitle        banner heading HTML (default: title)
//    heroColor        .pf-hero colour class (default 'pf-hero-sky')
//    heroStatsExtra   extra <span>s after the module/lesson/exercise counts
//    moduleClass(m, mi)  default 'acc1'…'acc5'
//    moduleProgress   false hides the "x/y buổi hoàn thành" line
//    overviewExtra(d) html under the overview banner (d null = paywall)
//    lessonExtra(l)   html appended under a lesson's key-language block
//    lessonFooter(l)  html appended under the lesson's exercise list
//    lessonList(l, cards, exercises)  html of the exercise list itself
//                     (default: the cards one after another)
//    nextStep(l, exIdx, exercises)  { label, href } when something else sits
//                     between exercise exIdx and the next one (Mindset: a
//                     Reading/Listening test in book order) — the feedback
//                     panel's "Bài tiếp theo" then goes there instead
//    lessonDoneNext(l, exercises)  { label, href } — the end-of-lesson
//                     screen's main button goes there instead of the overview
//                     (Mindset: an "Exam skills" test after the last exercise)
//    ui               look switches — Speaking keeps its own (older) styling,
//                     its stylesheet has none of the newer writing classes:
//      cueColor, imageAlt, zoom (lightbox + chart thumbnails), essayMeter,
//      plainTimer, plainScore, progressHtml(pct), aiWritingBody(d)
//    bookFlow         true (Writing books): cfg.lessonSteps — exercises AND the
//                     essays between them — is what a lesson counts ("Bước 3/5",
//                     progress, start button); the lesson page gets the sticky
//                     jump bar, theory tools and previous / next lesson buttons
//    unitWord         'phần' instead of 'module' in the banner
//    types            { <type>: { label, renderBody, bind, submit, submitLabel, card } }
//                     extra exercise types with their own UI + submit path
//    setup(E)         called once with the engine API, before the first load
//    onBeforeRender(E) called at the top of every render()
//
//  Also in this file: CourseResult (end-of-lesson result screen) and
//  WT1History ("Lịch sử luyện tập" modal), both used only by these pages.
//
//  App port (pages/Course.jsx): frontend/js/shared/course-engine.js as a
//  module (the static pages keep that file for ?legacy=1). What changed:
//  start(cfg) returns E with E.stop() (popstate, timers, recorder, passage
//  tool globals all removed per visit), history entries keep React Router's
//  shape, cfg.pagePath is /app/<route>, and links to other pages go through
//  goHref() (the router for /app/… paths). CourseResult / WT1History are
//  module values, not window globals.
// ══════════════════════════════════════════════════════════════════════
/* eslint-disable no-unused-vars, no-empty, no-useless-assignment */
/* global setupDictionaryDouble */

var CourseResult, WT1History, _engine;

// History entries carry React Router's own shape ({usr,key,idx}) so the app
// router keeps counting them right. Same arguments as pushState.
function _hUrl(url) {
  if (url == null || url === '') return undefined;
  var u = new URL(url, location.href);
  return u.pathname + u.search + u.hash;
}
export function hPush(st, _title, url) {
  var idx = ((window.history.state && window.history.state.idx) || 0) + 1;
  window.history.pushState({ usr: st, key: Math.random().toString(36).slice(2, 10), idx: idx }, '', _hUrl(url));
}
export function hReplace(st, _title, url) {
  var cur = window.history.state || {};
  window.history.replaceState({ usr: st, key: cur.key || 'default', idx: cur.idx || 0 }, '', _hUrl(url));
}
// A link to another page: an /app/… one stays in the app (router), anything
// else is a page load as before.
export function goHref(href, replace) {
  if (/^\/app(\/|$|\?)/.test(href) && window.ewsNavigate) { window.ewsNavigate(href.slice(4) || '/', replace ? { replace: true } : undefined); return; }
  if (replace) location.replace(href); else location.href = href;
}
// A Reading / Listening test (the site's exam UI) opens in a NEW TAB: the
// course stays where the student left it (2026-12-04). Anything else → goHref.
export function isTestHref(href) {
  return /^\/app\/(reading|listening)(\/|\?|$)/.test(String(href || '')) ||
    /^\/(reading|listening)(\.html)?(\/|\?|$)/.test(String(href || ''));
}
export function followHref(href) {
  if (isTestHref(href)) {
    var w = window.open(href, '_blank');
    if (w) { try { w.opener = null; } catch (e) { /* cross-origin */ } return; }
    // popup blocked → same tab, as before
  }
  goHref(href);
}

// ── lesson cache (whole SPA session, per login) ─────────────────────────
// /wt1/lesson/:code answers are kept in memory: a lesson opened before (or
// prefetched — hover in the sidebar, the next lesson on idle) shows at once
// and is revalidated in the background (stale-while-revalidate).
var LESSON_CACHE = new Map();
var LESSON_INFLIGHT = {};
function _userTag() {
  var t = '';
  try { t = (window.AuthService && window.AuthService.getToken && window.AuthService.getToken()) || ''; } catch (e) { t = ''; }
  return String(t).slice(-16);
}
// Whose unsent work this is. The account id, not the token: the token changes
// at every login, which used to orphan the student's drafts.
function _draftTag() {
  var u = null;
  try { u = window.AuthService && window.AuthService.getUser && window.AuthService.getUser(); } catch (e) { u = null; }
  return String((u && (u._id || u.id)) || _userTag());
}
// Reads `prefix + account + rest`, else the pre-2026-12-26 token-tagged key.
function _readDraft(prefix, rest) {
  try {
    return JSON.parse(localStorage.getItem(prefix + _draftTag() + rest) || localStorage.getItem(prefix + _userTag() + rest) || 'null');
  } catch (e) { return null; }
}
function _dropDraft(prefix, rest) {
  try {
    localStorage.removeItem(prefix + _draftTag() + rest);
    localStorage.removeItem(prefix + _userTag() + rest);
  } catch (e) { /* private mode */ }
}
function _clone(d) { try { return JSON.parse(JSON.stringify(d)); } catch (e) { return d; } }

// ── Student highlighter (toolbar "Bôi màu", key H) ───────────────────────
// Works on the whole exercise screen — passage, instructions, questions —
// and on selections that run over several paragraphs / bold words / book
// marks (range.surroundContents() threw on those, so nothing happened).
// Each selected text node gets its own span.hl; the spans of one stroke share
// data-g, so recolour / remove (js/shared/highlight-store.js panel) acts on
// the whole stroke. Highlights on a passage are kept per page in
// localStorage ('ce-hl:<course>:<first exercise code>').
var HL_OFF_HINT = 'Bấm <b>Bôi màu</b> rồi kéo chọn chữ để tô · bấm vào chỗ đã tô để đổi màu / xoá';
var HL_ON_HINT = '🖍️ Đang bật — kéo chọn chữ bất kỳ (bài đọc, đề, câu hỏi) để tô. Bấm lại nút hoặc phím H để tắt.';
// never inside: form controls, draggable chips / drop zones, answer options
// (a click there picks the option), the tools and the top bar
var HL_SKIP = 'input,textarea,select,button,.t1-chip,.t1-drop,.t1-mc,.ce-tools,.cx-steps,.t1-topbar,.t1-crumb,.t1-ord';

function hlScope() { return document.querySelector('#app .ce-ex-main'); }

function hlSelection() {
  var sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  var range = sel.getRangeAt(0);
  var scope = hlScope();
  if (!scope || !scope.contains(range.commonAncestorContainer)) return false;
  var anc = range.commonAncestorContainer;
  if (anc.nodeType === 3) anc = anc.parentNode;
  var walker = document.createTreeWalker(anc, NodeFilter.SHOW_TEXT);
  var nodes = [], n;
  while ((n = walker.nextNode())) if (range.intersectsNode(n)) nodes.push(n);
  var g = 'g' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  var cuts = nodes.map(function (node) {
    return {
      node: node,
      a: node === range.startContainer ? range.startOffset : 0,
      b: node === range.endContainer ? range.endOffset : node.nodeValue.length,
    };
  });
  var any = false;
  cuts.forEach(function (c) {
    if (c.b <= c.a || !c.node.nodeValue.slice(c.a, c.b).trim()) return;
    var p = c.node.parentElement;
    if (!p || p.closest(HL_SKIP) || p.closest('.hl')) return;
    var t = c.node;
    if (c.a > 0) t = t.splitText(c.a);
    if (c.b - c.a < t.nodeValue.length) t.splitText(c.b - c.a);
    var span = document.createElement('span');
    span.className = 'hl';
    span.dataset.g = g;
    t.parentNode.insertBefore(span, t);
    span.appendChild(t);
    any = true;
  });
  sel.removeAllRanges();
  if (any) saveHighlights();
  return any;
}

function hlKey(el) { return 'ce-hl:' + el.dataset.hlkey; }

function saveHighlights() {
  var HS = window.HighlightStore;
  if (!HS) return;
  document.querySelectorAll('#app [data-hlkey]').forEach(function (el) {
    try {
      var ranges = HS.serialize(el);
      if (ranges.length) localStorage.setItem(hlKey(el), JSON.stringify(ranges));
      else localStorage.removeItem(hlKey(el));
    } catch (e) { /* private mode / quota */ }
  });
}

function restoreHighlights(el) {
  var HS = window.HighlightStore;
  if (!HS || !el || !el.dataset.hlkey) return;
  try {
    var saved = JSON.parse(localStorage.getItem(hlKey(el)) || 'null');
    if (Array.isArray(saved) && saved.length) HS.apply(el, saved);
  } catch (e) { /* bad JSON — ignore */ }
}

(function () {
  'use strict';

  // esc() for the theory renderer (start() has its own copy).
  function escT(s) {
    return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  // Theory cards (lesson.theory): one collapsible card per grammar
  // structure — formula / usage / examples / notes. **x** → <b>x</b>.
  // Book cards (t.blocks, from scripts/bookTheory/buildBookTheory.js) keep the
  // printed book's order: sub-headings, paragraphs, coloured boxes, tables,
  // pictures. Line markers: "• " list · "▸ " example · "→ " translation /
  // comment · ✔ / ✘ (✅ / ❌) right / wrong.
  var BOX_ICON = { formula: '🧩', tip: '💡', warn: '⚠️', note: '📌', goal: '🎯', task: '' };
  // A line that holds both a right and a wrong example ("✔ … ✘ …"): colour
  // each part by its own mark. '' = nothing to split (or a **bold** crosses it).
  function bookMarks(fmt, s) {
    s = String(s || '');
    if (!/[✔✅]/u.test(s) || !/[✘❌]/u.test(s)) return '';
    var parts = s.split(/(?=[✔✅✘❌])/u);
    if (parts.some(function (p) { return p.split('**').length % 2 === 0; })) return '';
    return parts.map(function (p) {
      var c = /^[✔✅]/u.test(p) ? 'ok' : /^[✘❌]/u.test(p) ? 'bad' : '';
      return c ? '<span class="bk-' + c + '">' + fmt(p) + '</span>' : fmt(p);
    }).join('');
  }
  // Table columns that only hold a mark or a number ("★", "#", "Buổi") — kept
  // narrow so the text columns get the room on a phone.
  function narrowCols(rows) {
    var out = {};
    if (rows.length < 2) return out;
    (rows[0] || []).forEach(function (_, c) {
      var cells = rows.map(function (r) { return String(r[c] || '').replace(/\*\*/g, '').trim(); });
      var filled = cells.slice(1).filter(Boolean).length;
      if (filled * 2 >= rows.length - 1 && cells[0].length <= 6 && cells.slice(1).every(function (t) { return t.length <= 4; })) out[c] = true;
    });
    return out;
  }
  function bookLine(fmt, s) {
    var plain = String(s || '').replace(/\*\*/g, '').trim();
    var cls = /^•/.test(plain) ? 'li' : /^▸/.test(plain) ? 'ex' : /^→/.test(plain) ? 'tr'
      : /^(✔|✅)/.test(plain) ? 'ok' : /^(✘|❌)/.test(plain) ? 'bad' : '';
    var body = cls === 'li' ? String(s).replace(/^(\s*\**\s*)•\s*/, '$1') : s;
    var marks = bookMarks(fmt, body);
    if (marks && (cls === 'ok' || cls === 'bad')) cls = '';
    return '<div class="bk-l' + (cls ? ' bk-' + cls : '') + '">' + (marks || fmt(body)) + '</div>';
  }
  function renderBlocks(fmt, blocks) {
    return blocks.map(function (b) {
      var lines = (b.lines || []).map(function (l) { return bookLine(fmt, l); }).join('');
      if (b.k === 'h') return '<div class="bk-h">' + fmt(b.t || '') + '</div>';
      if (b.k === 'p') return '<div class="bk-p">' + lines + '</div>';
      if (b.k === 'box') {
        var tone = b.tone || 'note';
        var icon = BOX_ICON[tone] || '';
        var title = b.t ? (/^\p{Extended_Pictographic}/u.test(b.t) ? b.t : (icon ? icon + ' ' : '') + b.t) : '';
        return '<div class="bk-box bk-' + tone + '">' + (title ? '<div class="bk-box-t">' + fmt(title) + '</div>' : '') + lines + '</div>';
      }
      if (b.k === 'table') {
        var rows = b.rows || [];
        var narrow = narrowCols(rows);
        var cell = function (tag, c, n) {
          return '<' + tag + (narrow[n] ? ' class="nc"' : '') + '>' +
            String(c || '').split('\n').map(function (x) { return bookMarks(fmt, x) || fmt(x); }).join('<br>') + '</' + tag + '>';
        };
        return '<div class="bk-tbl"><table>' + rows.map(function (r, i) {
          return '<tr>' + r.map(function (c, n) { return cell(i === 0 && rows.length > 1 ? 'th' : 'td', c, n); }).join('') + '</tr>';
        }).join('') + '</table></div>';
      }
      if (b.k === 'img' && b.url) {
        return '<figure class="bk-img"><img src="' + escT(b.url) + '" alt="' + escT(b.caption || '') + '" loading="lazy">' +
          (b.caption ? '<figcaption>' + fmt(b.caption) + '</figcaption>' : '') + '</figure>';
      }
      return '';
    }).join('');
  }
  // Printed page(s) in the Student's Book ("trang 5" / "trang 5–7"), '' = none.
  function pagesOf(x) {
    if (!x || !x.page) return '';
    return x.pageEnd > x.page ? x.page + '–' + x.pageEnd : String(x.page);
  }
  function pageTag(x) {
    var p = pagesOf(x);
    return p ? '<span class="bk-pg" title="Mở sách trang ' + p + ' để đọc thêm"><i class="fas fa-book-open"></i> Sách tr. ' + p + '</span>' : '';
  }
  // opts: { head: panel heading html, closed: true = no card open at first }
  function renderTheory(list, opts) {
    if (!list || !list.length) return '';
    opts = opts || {};
    // **bold**, then *italic* (the books' few single-star examples)
    function fmt(s) { return escT(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<i>$2</i>'); }
    function sec(icon, label, body) { return body ? '<div class="t1-th-sec"><div class="t1-th-lbl">' + icon + ' ' + label + '</div>' + body + '</div>' : ''; }
    function ul(arr) { return (arr && arr.length) ? '<ul>' + arr.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul>' : ''; }
    var openAt = opts.closed ? -1 : (opts.openAt == null ? 0 : opts.openAt);
    var cards = list.map(function (t, i) {
      var formula = (t.formula && t.formula.length) ? '<div class="t1-th-formula">' + t.formula.map(function (f) { return '<div>' + fmt(f) + '</div>'; }).join('') + '</div>' : '';
      var ex = (t.examples && t.examples.length) ? '<ul class="t1-th-ex">' + t.examples.map(function (e) {
        return '<li><div class="en">' + fmt(e.en || '') + '</div>' + (e.vi ? '<div class="vi">' + fmt(e.vi) + '</div>' : '') + '</li>';
      }).join('') + '</ul>' : '';
      var words = (t.words && t.words.length) ? '<div class="t1-th-words">' + t.words.map(function (w) {
        return '<div class="t1-th-w"><div class="t1-th-w-hd"><span class="w">' + escT(w.w || '') + '</span>' +
          (w.vi ? '<span class="vi">' + fmt(w.vi) + '</span>' : '') + '</div>' +
          (w.use ? '<div class="use">' + fmt(w.use) + '</div>' : '') +
          (w.ex ? '<div class="ex">' + fmt(w.ex) + (w.exVi ? '<span class="exvi">' + fmt(w.exVi) + '</span>' : '') + '</div>' : '') + '</div>';
      }).join('') + '</div>' : '';
      var notes = (t.notes && t.notes.length) ? '<ul class="t1-th-notes">' + t.notes.map(function (x) { return '<li>' + fmt(x) + '</li>'; }).join('') + '</ul>' : '';
      var body = (t.blocks && t.blocks.length)
        ? '<div class="bk">' + renderBlocks(fmt, t.blocks) + '</div>'
        : sec('🧮', 'Công thức', formula) + sec('📖', 'Nghĩa & cách dùng từng từ', words) + sec('🎯', 'Dùng trong bài viết', ul(t.usage)) + sec('✍️', 'Ví dụ', ex) + sec('⚠️', 'Lưu ý khi dùng', notes);
      return '<details class="t1-th"' + (i === openAt ? ' open' : '') + '><summary><span class="n">' + (i + 1) + '</span><span class="tt">' + escT(t.title || '') +
        (t.titleEn ? ' <span class="en">' + escT(t.titleEn) + '</span>' : '') + '</span>' + pageTag(t) + '</summary><div class="t1-th-body">' + body + '</div></details>';
    }).join('');
    var fromBook = list.some(function (t) { return t.src === 'book'; });
    return '<div class="t1-theory"><div class="t1-theory-t">' + (opts.head || '📘 Lý thuyết' + (fromBook ? ' <span class="t1-theory-src">theo giáo trình — bấm từng mục để mở' + (list.some(pagesOf) ? '; muốn đọc thêm, mở sách đúng trang ghi bên phải' : '') + '</span>' : '')) + '</div>' + (opts.tools || '') + cards + '</div>';
  }

  function start(cfg) {
    var API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';
    var ui = cfg.ui || {};
    var zoom = ui.zoom !== false;
    var TYPES = cfg.types || {};

    var TYPE_LABEL = {
      mcq: 'Trắc nghiệm', gap_fill: 'Điền chỗ trống', error_correction: 'Sửa lỗi',
      sentence_transform: 'Viết lại câu', word_form: 'Chia dạng từ', categorize: 'Phân loại',
      matching: 'Nối', ordering: 'Sắp xếp', sentence_writing: 'Viết câu', paragraph_writing: 'Viết đoạn',
      full_task1: 'Bài hoàn chỉnh',
    };
    Object.keys(TYPES).forEach(function (t) { if (TYPES[t].label) TYPE_LABEL[t] = TYPES[t].label; });
    var OBJECTIVE = { mcq:1, gap_fill:1, error_correction:1, word_form:1, categorize:1, matching:1, ordering:1, sentence_transform:1 };

    // itemIdx: which question of a multi-item exercise is current (Speaking's
    // one-question-at-a-time speaking_response). Reset on every lesson entry,
    // next exercise and retry — a previous exercise's index must never bleed
    // into the next one.
    var state = { view: 'overview', overview: null, lesson: null, exercises: [], exIdx: 0, answered: false, timer: null, timeLeft: 0, _submitting: false, results: [], itemIdx: 0 };
    // Two-pane shell (2026-12-04): #app = .ce-shell → the course outline on
    // the left (#ce-side: units → lessons → the open lesson's steps), the
    // current screen on the right (#ce-main). `app` is the right pane — every
    // view renders into it; `root` (#app) carries the course accent + width.
    var root = document.getElementById('app');
    var app = root, side = null, mbar = null;
    if (root) {
      root.classList.add('ce-has-side');
      root.innerHTML =
        '<div class="ce-shell">' +
          '<aside class="ce-side" id="ce-side" aria-label="Mục lục khoá học"></aside>' +
          '<div class="ce-side-scrim" id="ce-side-scrim"></div>' +
          '<div class="ce-col">' +
            '<button type="button" class="ce-mbar" id="ce-mbar" aria-controls="ce-side"><i class="fas fa-list-ul"></i><span class="ce-mbar-t">Mục lục</span><span class="ce-mbar-s" id="ce-mbar-s"></span></button>' +
            '<div class="ce-main" id="ce-main"></div>' +
          '</div>' +
        '</div>';
      side = document.getElementById('ce-side');
      mbar = document.getElementById('ce-mbar');
      app = document.getElementById('ce-main');
      try { if (localStorage.getItem('ce-side-collapsed') === '1') root.classList.add('ce-side-collapsed'); } catch (e) { /* private mode */ }
    }
    // E.stop() ran (the route left): a late API answer must not render, add
    // history entries over another page's, or start a timer.
    var stopped = false;
    function cePush(st, t, url) { if (!stopped) hPush(st, t, url); }
    function ceReplace(st, t, url) { if (!stopped) hReplace(st, t, url); }
    // per-course accent colour in css/course-ui.css
    if (root) root.dataset.course = cfg.courseCode || '';

    function esc(s) {
      return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    }
    // esc() + the book's own text marks, as printed in the Student's Book:
    // **bold** · ==highlighted== (the book's coloured "highlighted words") ·
    // ++underlined++. Used for passages, prompts, options and chips.
    function rt(s) {
      return esc(s)
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/==(\S(?:.*?\S)?)==/g, '<mark class="bk-hl">$1</mark>')
        .replace(/\+\+(\S(?:.*?\S)?)\+\+/g, '<u class="bk-u">$1</u>');
    }
    // The same text without the marks (result lists, titles, aria labels).
    function plainMarks(s) {
      return String(s == null ? '' : s).replace(/\*\*(.+?)\*\*/g, '$1').replace(/==(\S(?:.*?\S)?)==/g, '$1').replace(/\+\+(\S(?:.*?\S)?)\+\+/g, '$1');
    }
    function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
    function isPremium() { return !!(window.AuthService && window.AuthService.hasPremiumAccess && window.AuthService.hasPremiumAccess()); }

    async function api(path, opts) {
      opts = opts || {};
      var token = window.AuthService && window.AuthService.getToken();
      // FormData sets its own multipart Content-Type (with boundary) — never override it.
      var base = (opts.body instanceof FormData) ? {} : { 'Content-Type': 'application/json' };
      var headers = Object.assign(base, token ? { Authorization: 'Bearer ' + token } : {}, opts.headers || {});
      var res = await fetch(API + path, Object.assign({}, opts, { headers: headers }));
      if (window.ApiClient && window.ApiClient.handleResponse) return window.ApiClient.handleResponse(res);
      return res.json();
    }

    // Lịch sử luyện tập (course-wide + per exercise) — WT1History, at the bottom of this file
    if (WT1History) WT1History.init({ api: api, courseCode: cfg.courseCode });
    function openHistory() { var ex = curEx(); if (ex && WT1History) WT1History.openExercise(ex.code, ex.title); }

    function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }

    // ── pointer drag-and-drop (mouse + touch); one drag at a time. A floating
    //    clone tracks the pointer; the real node is moved into the drop zone on
    //    release. zoneSel = CSS selector matching valid drop targets.
    //    2026-12-04: the page scrolls by itself while a chip is held near the
    //    top/bottom edge (a blank far below the word bank used to be out of
    //    reach), and a TAP (no movement) picks a chip up instead — then tap
    //    a blank / group / the bank to put it there (Dnd.picked).
    var Dnd = {
      picked: null, // { el, zoneSel, onDrop, root }
      unpick: function () {
        var p = Dnd.picked;
        if (!p) return;
        p.el.classList.remove('is-picked');
        (p.root || document).querySelectorAll('.can-drop').forEach(function (z) { z.classList.remove('can-drop'); });
        Dnd.picked = null;
      },
      pick: function (el, zoneSel, onDrop, root) {
        Dnd.unpick();
        Dnd.picked = { el: el, zoneSel: zoneSel, onDrop: onDrop, root: root };
        el.classList.add('is-picked');
        (root || document).querySelectorAll(zoneSel).forEach(function (z) { if (!z.contains(el)) z.classList.add('can-drop'); });
      },
      // root (optional): only drop zones inside it count — a passage page
      // stacks several exercises, and a chip must not land in another one's.
      bind: function (el, zoneSel, onDrop, root) {
        el.addEventListener('pointerdown', function (e) {
          if (e.button != null && e.button > 0) return;
          e.preventDefault();
          var r = el.getBoundingClientRect();
          var x0 = e.clientX, y0 = e.clientY, lastX = e.clientX, lastY = e.clientY;
          var fl = null, over = null, raf = 0, moved = false;
          var dx = e.clientX - r.left, dy = e.clientY - r.top;
          try { el.setPointerCapture(e.pointerId); } catch (x) { /* older Safari */ }
          function startDrag() {
            moved = true;
            Dnd.unpick();
            fl = el.cloneNode(true);
            fl.classList.add('t1-dnd-float');
            fl.style.width = r.width + 'px';
            document.body.appendChild(fl);
            el.classList.add('is-dragging');
          }
          function hitTest() {
            var u = document.elementFromPoint(lastX, lastY);
            var z = u && u.closest(zoneSel);
            if (z && root && !root.contains(z)) z = null;
            if (z !== over) { if (over) over.classList.remove('over'); if (z) z.classList.add('over'); over = z; }
          }
          // edge auto-scroll: the closer to the edge, the faster
          function edgeSpeed() {
            var top = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-height')) || 64) + 40;
            var bot = window.innerHeight - 56;
            if (lastY < top) return -Math.min(22, Math.ceil((top - lastY) / 3));
            if (lastY > bot) return Math.min(22, Math.ceil((lastY - bot) / 3));
            return 0;
          }
          function tick() {
            raf = 0;
            if (!fl) return;
            var v = edgeSpeed();
            if (v) { window.scrollBy(0, v); hitTest(); raf = requestAnimationFrame(tick); }
          }
          function mv(ev) {
            ev.preventDefault();
            lastX = ev.clientX; lastY = ev.clientY;
            if (!moved) {
              if (Math.abs(lastX - x0) + Math.abs(lastY - y0) < 6) return;
              startDrag();
            }
            fl.style.left = (lastX - dx) + 'px';
            fl.style.top = (lastY - dy) + 'px';
            hitTest();
            if (!raf && edgeSpeed()) raf = requestAnimationFrame(tick);
          }
          function up() {
            el.removeEventListener('pointermove', mv);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', cancel);
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
            if (!moved) { tap(); return; }
            fl.remove();
            el.classList.remove('is-dragging');
            if (over) { over.classList.remove('over'); onDrop(el, over); }
          }
          function cancel() {
            if (moved) { up(); return; }
            el.removeEventListener('pointermove', mv);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', cancel);
          }
          // A tap: with another chip picked and this one sitting in a drop
          // zone → put the picked chip there (swap); else pick / unpick this.
          function tap() {
            var p = Dnd.picked;
            if (p && p.el === el) { Dnd.unpick(); return; }
            if (p && p.root === root) {
              var z = el.parentElement && el.parentElement.closest(p.zoneSel);
              var isPool = z && /(^|\s)t1-(cat|gap|match)-pool(\s|$)/.test(z.className);
              if (z && !isPool && (!root || root.contains(z))) { var pp = p; Dnd.unpick(); pp.onDrop(pp.el, z); return; }
            }
            Dnd.pick(el, zoneSel, onDrop, root);
          }
          el.addEventListener('pointermove', mv);
          el.addEventListener('pointerup', up);
          el.addEventListener('pointercancel', cancel);
        });
      }
    };
    // Tap on an empty blank / group / the bank with a chip picked → drop it.
    function onPickTap(e) {
      var p = Dnd.picked;
      if (!p) return;
      if (e.target.closest('.t1-chip')) return; // chips handle their own taps
      var z = e.target.closest(p.zoneSel);
      if (z && (!p.root || p.root.contains(z))) { Dnd.unpick(); p.onDrop(p.el, z); return; }
      if (!e.target.closest('button,a,input,textarea')) Dnd.unpick();
    }
    if (app) app.addEventListener('click', onPickTap);

    // Engine API handed to cfg.setup / cfg.onBeforeRender / type plugins.
    var E = {
      state: state, app: app, esc: esc, api: api, toast: toast,
      curEx: curEx, render: render, stopTimer: stopTimer, rubricHint: rubricHint,
      recordResult: _recordResult, nextExercise: nextExercise, retryExercise: retryExercise,
    };

    // quiet: a background refresh of the same screen — no entrance animation.
    function render(quiet) {
      if (stopped) return;
      stopTimer();
      dropJump();
      if (cfg.onBeforeRender) cfg.onBeforeRender(E);
      Dnd.picked = null;
      document.querySelectorAll('.t1-dnd-float').forEach(function (f) { f.remove(); });
      if (window.WbwDrill) document.querySelectorAll('[data-wbw-host]').forEach(function (h) { window.WbwDrill.unmount(h); });
      // exercise view has the history column on the left → a wider page
      root.classList.toggle('ce-wide', state.view === 'exercise');
      app.dataset.view = state.view;
      if (state.view === 'overview') { app.innerHTML = renderOverview(); bindOverview(); }
      else if (state.view === 'lesson') { app.innerHTML = renderLesson(); bindLesson(); }
      else if (state.view === 'exercise') { app.innerHTML = renderExercise(); bindExercise(); }
      renderSide();
      // Replay the entrance animation on every navigation, not just once on
      // load — removing then re-adding the class (with a reflow in between,
      // since a class re-added on the same tick is a no-op to the CSS engine)
      // restarts the CSS animation each time.
      app.classList.remove('t1-view-anim');
      if (quiet === true) return;
      void app.offsetWidth;
      app.classList.add('t1-view-anim');
    }
    // Same screen, fresh data: keep the scroll position and any open
    // <details> (theory cards, the key-language box) where they were.
    function rerenderQuiet() {
      var y = window.scrollY;
      var openIdx = [];
      var was = app.querySelectorAll('details');
      was.forEach(function (d, i) { if (d.open) openIdx.push(i); });
      var find = app.querySelector('.ce-th-find');
      var q = find ? find.value : '';
      var focused = !!find && document.activeElement === find;
      render(true);
      var ds = app.querySelectorAll('details');
      // same cards as before → exactly as they were (one the student closed stays closed)
      if (ds.length === was.length) ds.forEach(function (d, i) { d.open = openIdx.indexOf(i) >= 0; });
      else openIdx.forEach(function (i) { if (ds[i]) ds[i].open = true; });
      if (q && (find = app.querySelector('.ce-th-find'))) {
        find.value = q;
        find.dispatchEvent(new Event('input'));
        if (focused) find.focus();
      }
      window.scrollTo(0, y);
    }
    function mainLoading() {
      app.dataset.view = 'loading';
      app.innerHTML = '<div class="ce-skel" aria-busy="true" aria-label="Đang tải">' +
        '<div class="ce-skel-b" style="height:118px"></div>' +
        '<div class="ce-skel-b" style="height:64px;width:72%"></div>' +
        '<div class="ce-skel-b" style="height:54px"></div><div class="ce-skel-b" style="height:54px"></div><div class="ce-skel-b" style="height:54px"></div>' +
        '</div>';
    }

    // ── SIDEBAR (course outline) ──────────────────────────────────────
    var SIDE_MOD_KEY = 'ce-side-mods:' + cfg.courseCode;
    var sideOpenMods = (function () {
      try { var v = JSON.parse(localStorage.getItem(SIDE_MOD_KEY) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; }
    })();
    var sideActiveShown = null; // lesson code whose module was last auto-opened
    var sideScrolledFor = null; // … and the one last scrolled into view
    // "Buổi 5 — …" keeps its book number; other lessons count within the unit
    function lessonNo(l, m) {
      var b = /^Buổi (\d+)\b/.exec(l.title || '');
      return b ? b[1] : String(m.lessons.indexOf(l) + 1);
    }
    // Something to hand in: exercises, or tests/essays linked from the lesson.
    // A lesson without either (the Writing books' cheat sheet) is there to look
    // things up — left out of every "x/y buổi" count, or 100% is out of reach.
    function hasWork(l) { return l.exerciseCount > 0 || l.practiceCount > 0; }
    // Essays still owed in a Writing-book lesson (they are steps of the lesson)
    function owesEssay(l) { return !!cfg.bookFlow && (l.practiceCount || 0) > (l.practiceDone || 0); }
    function isFinished(l) { return !!l.done && !(cfg.bookFlow && l.belowPass); }
    function lessonIcon(l, m) {
      if (!hasWork(l)) return '<i class="fas fa-book-open"></i>';
      if (l.done && l.belowPass) return '<i class="fas fa-rotate-left" title="Chưa đạt 70%"></i>';
      if (l.done) return '<i class="fas fa-check"></i>';
      if (!l.unlocked) return l.needsTestCode ? '🎫' : '<i class="fas fa-lock"></i>';
      return lessonNo(l, m);
    }
    // The open lesson's steps: its exercises, or the course's own order
    // (cfg.lessonSteps — Mindset slots its Reading/Listening tests in).
    function sideSteps() {
      var l = state.lesson, exs = state.exercises || [];
      var steps = null;
      try { steps = cfg.lessonSteps ? cfg.lessonSteps(l, exs) : null; } catch (e) { steps = null; }
      if (!steps) steps = exs.map(function (ex, i) { return { i: i }; });
      var curR = state.view === 'exercise' ? pageRange(state.exIdx) : null;
      var n = 0;
      return '<ol class="ce-ss">' + steps.map(function (s) {
        n++;
        if (s.task) {
          var t = s.task;
          return '<li><a class="ce-st is-task' + (t.done ? ' is-done' : '') + '" href="' + esc(t.href) + '"' + (isTestHref(t.href) ? ' target="_blank" rel="noopener" title="Mở ở tab mới"' : '') + '>' +
            '<span class="ce-st-ic">' + (t.done ? '<i class="fas fa-check"></i>' : '<i class="fas ' + (t.kind === 'listening' ? 'fa-headphones' : t.kind === 'writing' ? 'fa-pen-nib' : 'fa-book-open') + '"></i>') + '</span>' +
            '<span class="ce-st-t">' + esc(t.title) + '</span>' + (isTestHref(t.href) ? '<i class="fas fa-arrow-up-right-from-square ce-st-ext"></i>' : '') + '</a></li>';
        }
        var ex = exs[s.i];
        if (!ex) return '';
        var done = E.exDone(ex);
        var cur = curR && s.i >= curR[0] && s.i <= curR[1];
        return '<li><button type="button" class="ce-st' + (done ? ' is-done' : '') + (cur ? ' is-cur' : '') + '" data-act="ex" data-i="' + s.i + '"' + (cur ? ' aria-current="step"' : '') + '>' +
          '<span class="ce-st-ic">' + (done ? '<i class="fas fa-check"></i>' : n) + '</span>' +
          '<span class="ce-st-t">' + esc(ex.title || TYPE_LABEL[ex.type] || ex.type) + '</span></button></li>';
      }).join('') + '</ol>';
    }
    function renderSide() {
      if (!side) return;
      var d = state.overview;
      var list = side.querySelector('.ce-side-list');
      var keep = list ? list.scrollTop : 0;
      var activeCode = (state.view === 'lesson' || state.view === 'exercise' || state.view === 'done') && state.lesson ? state.lesson.code : null;
      var nx = d ? nextLesson(d) : null;
      var nLes = 0, doneLes = 0;
      var mods = ((d && d.modules) || []).map(function (m, mi) {
        var ls = m.lessons || [];
        var doneL = ls.filter(isFinished).length;
        var nL = ls.filter(hasWork).length;
        nLes += nL; doneLes += doneL;
        var hasActive = activeCode && ls.some(function (x) { return x.code === activeCode; });
        // the active lesson's unit opens itself (once per lesson change);
        // otherwise what the student left open, first visit = the next lesson's
        if (hasActive && sideActiveShown !== activeCode) sideOpenMods[m.code] = 1;
        var open = sideOpenMods[m.code] != null ? !!sideOpenMods[m.code]
          : (nx ? nx.module.code === m.code : mi === 0);
        var lessons = ls.map(function (l) {
          var isAct = l.code === activeCode;
          var isNext = !!(nx && nx.lesson.code === l.code);
          var meta = !hasWork(l) ? 'Tra cứu' : (l.exerciseCount ? (isAct && state.exercises ? state.exercises.filter(E.exDone).length : l.doneCount) + '/' + l.exerciseCount + ' bài' : '') +
            (l.practiceCount ? (l.exerciseCount ? ' + ' : '') + l.practiceCount + (l.practiceKind === 'listening' ? ' Listening' : l.practiceKind === 'reading' ? ' Reading' : l.practiceKind === 'writing' ? ' bài viết' : ' R/L') : '') +
            (l.durationMinutes ? ' · ' + l.durationMinutes + '′' : '') + (pagesOf(l) ? ' · tr. ' + pagesOf(l) : '');
          return '<li class="ce-sl-li">' +
            '<button type="button" class="ce-sl' + (isAct ? ' is-active' : '') + (l.done && !l.belowPass ? ' is-done' : '') + (l.unlocked ? '' : ' is-locked') + (isNext ? ' is-next' : '') +
              '" data-act="lesson" data-code="' + esc(l.code) + '"' + (l.unlocked ? '' : ' data-locked="1"') + (l.needsTestCode ? ' data-needs-code="1"' : '') +
              (isAct ? ' aria-current="page"' : '') + '>' +
              '<span class="ce-sl-ic">' + lessonIcon(l, m) + '</span>' +
              '<span class="ce-sl-b"><span class="ce-sl-t">' + esc(l.title) + (l.isTest ? ' <span class="t1-tag">Kiểm tra</span>' : '') + '</span>' +
              '<span class="ce-sl-m">' + meta + (isNext && !isAct ? ' · <b>Học tiếp</b>' : '') + '</span></span>' +
            '</button>' +
            (isAct && state.lesson && state.exercises ? sideSteps() : '') +
          '</li>';
        }).join('');
        return '<section class="ce-sm' + (open ? ' is-open' : '') + (hasActive ? ' has-active' : '') + '" data-mod="' + esc(m.code) + '">' +
          '<button type="button" class="ce-sm-h" data-act="mod" aria-expanded="' + open + '">' +
            '<span class="ce-sm-hb">' + (m.titleEn ? '<span class="ce-sm-en">' + esc(m.titleEn) + '</span>' : '') +
            '<span class="ce-sm-t">' + esc(m.title) + '</span></span>' +
            '<span class="ce-sm-c">' + doneL + '/' + nL + '</span><i class="fas fa-chevron-down ce-sm-caret"></i>' +
          '</button>' +
          '<ul class="ce-sm-body">' + lessons + '</ul></section>';
      }).join('');
      if (activeCode) sideActiveShown = activeCode;
      var pct = nLes ? Math.round(doneLes / nLes * 100) : 0;
      side.innerHTML =
        '<div class="ce-side-top">' +
          '<button type="button" class="ce-side-home' + (state.view === 'overview' ? ' is-active' : '') + '" data-act="home" title="Tổng quan khoá học">' +
            '<span class="ce-side-title">' + esc(String(cfg.title || '').replace(/<[^>]*>/g, '')) + '</span>' +
            '<span class="ce-side-sub">' + (nLes ? doneLes + '/' + nLes + ' buổi đã xong' : 'Tổng quan khoá học') + '</span>' +
          '</button>' +
          '<button type="button" class="ce-side-x" data-act="collapse" title="Ẩn mục lục" aria-label="Ẩn mục lục"><i class="fas fa-angles-left"></i></button>' +
          (nLes ? '<div class="ce-side-prog"><span style="width:' + pct + '%"></span></div>' : '') +
        '</div>' +
        '<nav class="ce-side-list">' + (d ? mods : '<div class="ce-skel" style="padding:12px"><div class="ce-skel-b" style="height:40px"></div><div class="ce-skel-b" style="height:40px"></div><div class="ce-skel-b" style="height:40px"></div></div>') + '</nav>';
      var nl = side.querySelector('.ce-side-list');
      nl.scrollTop = keep;
      // keep the open lesson in sight
      var act = side.querySelector('.ce-sl.is-active');
      if (act && sideScrolledFor !== activeCode) {
        sideScrolledFor = activeCode;
        var lr = act.getBoundingClientRect(), cr = nl.getBoundingClientRect();
        if (lr.top < cr.top || lr.bottom > cr.bottom) nl.scrollTop += lr.top - cr.top - 60;
      }
      if (mbar) {
        var s = document.getElementById('ce-mbar-s');
        if (s) s.textContent = state.lesson && activeCode ? state.lesson.title : '';
      }
    }
    function saveSideMods() { try { localStorage.setItem(SIDE_MOD_KEY, JSON.stringify(sideOpenMods)); } catch (e) { /* private mode */ } }
    function closeDrawer() { if (root) root.classList.remove('ce-side-open'); }
    function setCollapsed(on) {
      if (!root) return;
      var mobile = window.matchMedia && window.matchMedia('(max-width: 1023px)').matches;
      if (mobile) { root.classList.toggle('ce-side-open', !on); return; }
      root.classList.toggle('ce-side-collapsed', on);
      try { localStorage.setItem('ce-side-collapsed', on ? '1' : '0'); } catch (e) { /* private mode */ }
    }
    function lessonGo(code, needsCode, locked) {
      if (needsCode) { openTestCodeModal(code); return; }
      if (locked) { openTestCodeModal(code, 'locked'); return; }
      if (state.lesson && state.lesson.code === code && state.view === 'lesson') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      openLesson(code);
    }
    function onSideClick(e) {
      var b = e.target.closest('[data-act]');
      if (!b || !side.contains(b)) { if (e.target.closest('a.ce-st')) closeDrawer(); return; }
      var act = b.dataset.act;
      if (act === 'mod') {
        var sec = b.closest('.ce-sm');
        var open = !sec.classList.contains('is-open');
        sec.classList.toggle('is-open', open);
        b.setAttribute('aria-expanded', String(open));
        sideOpenMods[sec.dataset.mod] = open ? 1 : 0;
        saveSideMods();
        return;
      }
      if (act === 'collapse') { setCollapsed(true); return; }
      closeDrawer();
      if (act === 'home') { stopTimer(); goOverview(); window.scrollTo(0, 0); return; }
      if (act === 'lesson') { stopTimer(); lessonGo(b.dataset.code, b.dataset.needsCode === '1', b.dataset.locked === '1'); return; }
      if (act === 'ex') {
        var i = +b.dataset.i;
        if (state.view === 'exercise') {
          var pr = pageRange(state.exIdx);
          if (i >= pr[0] && i <= pr[1]) return;
        }
        stopTimer();
        openExerciseAt(i);
      }
    }
    // hover / focus a lesson in the outline → fetch it before the click
    var hoverT = null;
    function onSideHover(e) {
      var b = e.target.closest && e.target.closest('.ce-sl[data-code]');
      if (!b || b.dataset.locked || b.dataset.needsCode) return;
      clearTimeout(hoverT);
      hoverT = setTimeout(function () { prefetchLesson(b.dataset.code); }, 90);
    }
    if (side) {
      side.addEventListener('click', onSideClick);
      side.addEventListener('pointerover', onSideHover);
      side.addEventListener('focusin', onSideHover);
      side.addEventListener('pointerout', function () { clearTimeout(hoverT); });
    }
    if (mbar) mbar.addEventListener('click', function () {
      var mobile = window.matchMedia && window.matchMedia('(max-width: 1023px)').matches;
      if (mobile) root.classList.toggle('ce-side-open');
      else setCollapsed(false);
    });
    var scrim = document.getElementById('ce-side-scrim');
    if (scrim) scrim.addEventListener('click', closeDrawer);
    function onEsc(e) { if (e.key === 'Escape' && root && root.classList.contains('ce-side-open')) closeDrawer(); }
    document.addEventListener('keydown', onEsc);

    // ── lesson data: cache + prefetch + background refresh ────────────
    function lessonKey(code) { return _userTag() + '|' + cfg.courseCode + '|' + code; }
    function fetchLesson(code) {
      var k = lessonKey(code);
      if (LESSON_INFLIGHT[k]) return LESSON_INFLIGHT[k];
      var p = api('/wt1/lesson/' + encodeURIComponent(code)).then(function (d) {
        LESSON_CACHE.set(k, { data: d, t: Date.now() });
        // keep the cache small: the 40 most recent lessons
        if (LESSON_CACHE.size > 40) LESSON_CACHE.delete(LESSON_CACHE.keys().next().value);
        return d;
      });
      LESSON_INFLIGHT[k] = p;
      var clear = function () { delete LESSON_INFLIGHT[k]; };
      p.then(clear, clear);
      return p;
    }
    function prefetchLesson(code) {
      if (!code || stopped) return;
      if (LESSON_CACHE.has(lessonKey(code))) return;
      fetchLesson(code).catch(function () { /* prefetch only */ });
    }
    function whenIdle(fn) {
      if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 2500 });
      else setTimeout(fn, 900);
    }
    // the open lesson's successor in course order (unlocked) — likely next click
    function lessonAfter(code) {
      var mods = (state.overview && state.overview.modules) || [];
      var flat = [];
      mods.forEach(function (m) { (m.lessons || []).forEach(function (l) { flat.push(l); }); });
      for (var i = 0; i < flat.length - 1; i++) if (flat[i].code === code) return flat[i + 1].unlocked && !flat[i + 1].needsTestCode ? flat[i + 1] : null;
      return null;
    }
    function attemptSig(lesson, exs) {
      try {
        return JSON.stringify((exs || []).map(function (e) { return [e.code, e.lastAttempt || null]; })) +
          JSON.stringify(((lesson && lesson.practiceLinks) || []).map(function (p) { return p.result || null; }));
      } catch (e) { return String(Math.random()); }
    }
    // Fetch the lesson again and fold the fresh scores / done states in —
    // never swapping the exercise objects under an exercise in progress.
    function revalidateLesson(code) {
      fetchLesson(code).then(function (d) {
        if (stopped || !state.lesson || state.lesson.code !== code) return;
        d = _clone(d);
        var fresh = d.exercises || [];
        var before = attemptSig(state.lesson, state.exercises);
        var same = fresh.length === state.exercises.length && state.exercises.every(function (e, i) { return fresh[i].code === e.code; });
        if (!same) {
          if (state.view !== 'lesson') return;
          state.lesson = d.lesson; state.exercises = fresh;
          rerenderQuiet();
          return;
        }
        state.lesson = d.lesson;
        state.exercises.forEach(function (e, i) { e.lastAttempt = fresh[i].lastAttempt; });
        if (attemptSig(state.lesson, state.exercises) === before) return;
        if (state.view === 'lesson') rerenderQuiet(); else renderSide();
        refreshOverview();
      }).catch(function () { /* keep what is shown */ });
    }
    // overview counts for the outline / overview screen, in the background
    var ovTimer = null;
    function refreshOverview() {
      clearTimeout(ovTimer);
      ovTimer = setTimeout(function () {
        api(cfg.overviewPath).then(function (d) {
          if (stopped) return;
          state.overview = d; saveOvCache(d);
          if (state.view === 'overview') rerenderQuiet(); else renderSide();
        }).catch(function () {});
      }, 250);
    }
    // overview for an instant first paint on the next visit (this browser)
    function ovCacheKey(course) { return 'ce-ov:' + (course || cfg.courseCode) + ':' + _userTag(); }
    function saveOvCache(d, course) { try { localStorage.setItem(ovCacheKey(course), JSON.stringify(d)); } catch (e) { /* full / private */ } }
    // Another book's overview, fetched when the pointer reaches its link: the
    // click then paints at once. Only when this browser has no copy yet.
    var ovWarm = {};
    E.warmCourse = function (course) {
      if (stopped || ovWarm[course] || course === cfg.courseCode) return;
      ovWarm[course] = 1;
      try { if (localStorage.getItem(ovCacheKey(course))) return; } catch (e) { return; }
      api('/wt1/overview?course=' + encodeURIComponent(course)).then(function (d) { saveOvCache(d, course); }).catch(function () { delete ovWarm[course]; });
    };
    function readOvCache() { try { return JSON.parse(localStorage.getItem(ovCacheKey()) || 'null'); } catch (e) { return null; } }
    // Back from a test tab (or any other tab): pick up the new results
    var hiddenAt = 0;
    function onVis() {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (!hiddenAt || Date.now() - hiddenAt < 2000) return;
      hiddenAt = 0;
      if (state.lesson && (state.view === 'lesson' || state.view === 'exercise')) revalidateLesson(state.lesson.code);
      else if (state.view === 'overview') refreshOverview();
    }
    document.addEventListener('visibilitychange', onVis);

    // ── OVERVIEW ──────────────────────────────────────────────────────
    async function loadOverview() {
      // Instant first paint from this browser's copy of the overview; the
      // fresh one replaces it as soon as it arrives (refreshOverview).
      var cachedOv = !state.overview ? readOvCache() : null;
      if (!state.overview && !cachedOv) mainLoading();
      // Clean path /…/:lesson (a _redirects 200 rewrite to this same file) —
      // same additive pattern as reading-v2.js/listening.html's
      // RouteParams.match(): checked first, falls back to ?lesson= unchanged.
      var cleanLesson = window.RouteParams ? window.RouteParams.match([
        { pattern: cfg.cleanPath, param: 'lesson' }
      ]) : null;
      var p = new URLSearchParams(location.search);
      var lessonParam = (cleanLesson && cleanLesson.lesson) || p.get('lesson');
      // a link straight to a lesson: ask for it now, not after the overview
      // (openLesson below picks up this same request)
      if (lessonParam) prefetchLesson(lessonParam);
      try {
        var d;
        if (cachedOv) { d = cachedOv; refreshOverview(); }
        else { d = await api(cfg.overviewPath); saveOvCache(d); }
        if (stopped) return;
        state.overview = d;
        if (lessonParam) { await openLesson(lessonParam, p.get('ex'), true, !!cleanLesson); return; }
        state.view = 'overview';
        ceReplace({ view: 'overview' }, '', location.href);
        render();
        // the lesson a student is most likely to open next
        var nxl = nextLesson(d);
        if (nxl) whenIdle(function () { prefetchLesson(nxl.lesson.code); });
      } catch (e) {
        if (e && e.body && e.body.code === 'PLAN_REQUIRED') { renderPaywall(); return; }
        if (stopped) return;
        renderLoadError('Chưa tải được khoá học', e, function () { mainLoading(); loadOverview(); });
      }
    }
    // Nothing came back (no connection, server waking up): say so where the
    // content would be, with a button that asks again.
    function renderLoadError(title, e, again) {
      app.dataset.view = 'error';
      app.innerHTML = '<div class="ce-err" role="alert"><div class="ce-err-ic"><i class="fas fa-wifi"></i></div><b>' + esc(title) + '</b>' +
        '<p>' + esc(e && e.status && e.message ? e.message : 'Kiểm tra kết nối mạng rồi bấm thử lại. Bài bạn đã làm vẫn được lưu.') + '</p>' +
        '<button type="button" class="cx-cta" id="ce-err-again"><i class="fas fa-rotate-right"></i> Thử lại</button></div>';
      document.getElementById('ce-err-again').addEventListener('click', again);
    }
    function renderPaywall() {
      app.innerHTML =
        '<div class="t1-head"><h2 class="t1-h2">' + cfg.title + '</h2></div>' + (cfg.overviewExtra ? cfg.overviewExtra(null) : '') +
        '<div class="t1-premium"><div style="font-size:22px">⭐</div>' +
        '<div class="t"><b>' + cfg.paywallTitle + '</b>' +
        '<span>' + cfg.paywallBlurb + '</span></div>' +
        '<button onclick="if(window.openUpgradeModal)window.openUpgradeModal()">Nâng cấp Premium</button></div>';
    }
    // 📅 Học từ vựng bắt buộc: the server refuses to open a lesson while
    // today's vocab session is owed (403 VOCAB_DAILY_REQUIRED —
    // middleware/requireDailyVocab.js). VocabGate covers the page on entry,
    // but "Chỉ xem lại bài đã làm" — or session 2 falling due while the page
    // is open — still lands here; this used to show only "Lỗi tải buổi học",
    // which read as a broken homework link.
    function renderVocabLock(msg) {
      state.view = 'vocablock';
      app.dataset.view = 'vocablock';
      app.innerHTML =
        '<div class="vgate"><section class="vgate-card">' +
        '<div class="vgate-icon">🔒</div>' +
        '<h1>Học từ vựng trước đã nhé!</h1>' +
        '<p>' + esc(msg || 'Hoàn thành phiên học từ vựng hôm nay để mở buổi học này.') + '</p>' +
        '<a class="btn btn-primary vgate-go" href="/app/vocab-daily?go=1"><i class="fas fa-play"></i> Học từ vựng ngay</a>' +
        '<div><button type="button" class="vgate-peek" id="cx-vlock-back">← Về mục lục khóa học</button></div>' +
        '</section></div>';
      var back = document.getElementById('cx-vlock-back');
      if (back) back.addEventListener('click', goOverview);
      renderSide();
      window.scrollTo(0, 0);
    }
    // The lesson a student should open next: the first open lesson that
    // isn't finished, in course order (null when everything open is done).
    function nextLesson(d) {
      var mods = (d && d.modules) || [];
      for (var mi = 0; mi < mods.length; mi++) {
        var ls = mods[mi].lessons || [];
        for (var li = 0; li < ls.length; li++) {
          if (ls[li].unlocked && (!ls[li].done || owesEssay(ls[li])) && hasWork(ls[li])) return { module: mods[mi], lesson: ls[li] };
        }
      }
      return null;
    }
    // Which modules are expanded on the overview — remembered per course in
    // this browser; first visit = only the module holding the next lesson.
    var MOD_KEY = 'ce-open-modules:' + cfg.courseCode;
    function openModules() {
      try { var v = JSON.parse(localStorage.getItem(MOD_KEY) || 'null'); return Array.isArray(v) ? v : null; } catch (e) { return null; }
    }
    function saveOpenModules() {
      var open = Array.prototype.map.call(document.querySelectorAll('details.cx-mod[open]'), function (x) { return x.dataset.mod; });
      try { localStorage.setItem(MOD_KEY, JSON.stringify(open)); } catch (e) { /* private mode */ }
    }
    function lessonStatus(l, isNext) {
      // every exercise handed in but under the homework bar (backend
      // getOverview belowPass): not "Hoàn thành" — the homework won't tick
      if (l.done && l.belowPass) {
        return '<span class="cx-pill bad" title="Đã làm hết nhưng chưa đạt: các bài trắc nghiệm cần trung bình ≥70%' +
          (l.practiceTotal ? (l.practiceKind === 'writing' ? ' và các bài viết trọn phải nộp đủ' : ' và mỗi bài Reading/Listening ≥70%') : '') + ' — mở buổi học để xem bài cần làm lại">' +
          '<i class="fas fa-rotate-left"></i> ' + (l.practiceKind === 'writing' && l.practicePassed < l.practiceTotal ? 'Còn bài viết' : 'Chưa đạt 70%') + '</span>';
      }
      if (l.done) return '<span class="cx-pill ok"><i class="fas fa-check"></i> Hoàn thành</span>';
      if (!l.unlocked) return l.needsTestCode ? '<span class="cx-pill lock">🎫 Cần mã</span>' : '<span class="cx-pill lock"><i class="fas fa-lock"></i> Đang khoá</span>';
      if (!hasWork(l)) return '<span class="cx-pill">Tra cứu</span>';
      if (isNext) return '<span class="cx-pill go"><i class="fas fa-play"></i> Học tiếp</span>';
      if (l.doneCount > 0 || (cfg.bookFlow && l.practiceDone > 0)) return '<span class="cx-pill prog">Đang học</span>';
      return '<span class="cx-pill">Bắt đầu</span>';
    }
    function renderOverview() {
      var d = state.overview || { modules: [] };
      var nx = nextLesson(d);
      var remembered = openModules();
      var mods = (d.modules || []).map(function (m, mi) {
        var lessons = (m.lessons || []).map(function (l) {
          var isNext = !!(nx && nx.lesson.code === l.code);
          var passed = l.done && !l.belowPass;
          var icCls = passed ? 'done' : (l.doneCount > 0 ? 'prog' : '');
          var lockIcon = l.needsTestCode ? '🎫' : '🔒';
          var icTxt = passed ? '✓' : l.done ? '!' : (l.unlocked ? (l.doneCount > 0 ? '▶' : hasWork(l) ? lessonNo(l, m) : '📖') : lockIcon);
          var pct = l.exerciseCount ? Math.round((l.doneCount / l.exerciseCount) * 100) : 0;
          // data-locked/data-needs-code drive bindOverview()'s click guard — a
          // locked lesson card used to still open on click despite showing 🔒,
          // since openLesson() ran unconditionally. Server-side, getLesson/
          // check/submitWriting/submitSpeaking now also hard-enforce this
          // (wt1Service.assertLessonUnlocked), so this is UX, not the only gate.
          return '<div class="t1-lesson' + (l.unlocked ? '' : ' is-locked') + (isNext ? ' is-next' : '') + (passed ? ' is-done' : '') + (l.belowPass ? ' is-below' : '') + '" data-code="' + l.code + '"' +
            ' role="button" tabindex="0"' +
            (l.unlocked ? '' : ' data-locked="1"') + (l.needsTestCode ? ' data-needs-code="1"' : '') + '>' +
            '<div class="t1-lesson-ic ' + icCls + '">' + icTxt + '</div>' +
            '<div class="t1-lesson-body">' +
              '<div class="t1-lesson-title">' + esc(l.title) + (l.isTest ? ' <span class="t1-tag">Kiểm tra</span>' : '') + '</div>' +
              '<div class="t1-lesson-meta">' + (!hasWork(l) ? 'Đọc lại khi cần, không có bài nộp' : l.exerciseCount ? l.doneCount + '/' + l.exerciseCount + ' bài' : '') +
                (l.practiceCount ? (l.exerciseCount ? ' + ' : '') + l.practiceCount + ' bài ' + (l.practiceKind === 'reading' ? 'Reading' : l.practiceKind === 'listening' ? 'Listening' : l.practiceKind === 'writing' ? 'viết trọn' : 'Reading/Listening') : '') +
                (l.scorePercent ? ' · TB ' + l.scorePercent + '%' : '') +
                (l.durationMinutes ? ' · ' + l.durationMinutes + ' phút' : '') + (pagesOf(l) ? ' · sách tr. ' + pagesOf(l) : '') + '</div>' +
              // an empty bar on every untouched lesson was noise
              (pct > 0 && !l.done ? '<div class="t1-lesson-bar"><span style="width:' + pct + '%"></span></div>' : '') +
            '</div>' + lessonStatus(l, isNext) + '<i class="fas fa-chevron-right cx-chev"></i></div>';
        }).join('');
        var modCls = cfg.moduleClass ? cfg.moduleClass(m, mi) : 'acc' + ((mi % 5) + 1);
        var total = (m.lessons || []).filter(hasWork).length;
        var doneL = (m.lessons || []).filter(isFinished).length;
        var mpct = total ? Math.round(doneL / total * 100) : 0;
        var open = remembered ? remembered.indexOf(m.code) >= 0 : (nx ? nx.module.code === m.code : mi === 0);
        var progress = cfg.moduleProgress !== false
          ? '<div class="cx-mod-prog"><span class="cx-mod-bar"><span style="width:' + mpct + '%"></span></span>' + doneL + '/' + total + ' buổi</div>'
          : '<div class="cx-mod-prog">' + total + ' buổi' + (doneL ? ' · ' + doneL + ' đã xong' : '') + '</div>';
        // <details>: 45 Speaking lessons (10 modules) used to be one endless
        // scroll; now only the module in progress starts open.
        return '<details class="t1-module cx-mod ' + modCls + '" data-mod="' + esc(m.code) + '"' + (open ? ' open' : '') + '>' +
          '<summary class="t1-module-hd"><div class="cx-mod-hd-main"><div class="en">' + esc(m.titleEn || '') + '</div>' +
          '<h3>' + esc(m.title) + '</h3>' + progress + '</div><i class="fas fa-chevron-down cx-mod-caret"></i></summary>' +
          '<div class="cx-mod-body">' + lessons + '</div></details>';
      }).join('');
      var nMod = (d.modules || []).length, nLes = 0, nEx = 0, doneLes = 0, doneEx = 0, nEs = 0, doneEs = 0;
      (d.modules || []).forEach(function (m) {
        (m.lessons || []).forEach(function (l) { if (hasWork(l)) nLes++; nEx += (l.exerciseCount || 0); doneEx += Math.min(l.doneCount || 0, l.exerciseCount || 0); if (isFinished(l)) doneLes++; if (cfg.bookFlow) { nEs += (l.practiceCount || 0); doneEs += (l.practiceDone || 0); } });
      });
      var cpct = nEx + nEs ? Math.round((doneEx + doneEs) / (nEx + nEs) * 100) : 0;
      // "Tiếp tục học" card: overall progress + one button straight into the
      // next lesson, instead of hunting for it in the module list.
      var progressCard = nLes ? '<div class="cx-progress">' +
          '<div class="cx-ring" style="--p:' + cpct + '"><b>' + cpct + '%</b></div>' +
          '<div class="cx-progress-body"><div class="cx-progress-t">Tiến độ khoá học</div>' +
            '<div class="cx-progress-s"><b>' + doneLes + '</b>/' + nLes + ' buổi · <b>' + doneEx + '</b>/' + nEx + ' bài tập' + (nEs ? ' · <b>' + doneEs + '</b>/' + nEs + ' bài viết trọn' : '') + '</div>' +
            (nx ? '<div class="cx-progress-n">' + (nx.lesson.doneCount ? 'Đang học: ' : 'Buổi tiếp theo: ') + '<b>' + esc(nx.lesson.title) + '</b></div>'
              : (doneLes ? '<div class="cx-progress-n">🎉 Bạn đã xong mọi buổi đang mở — mở buổi bất kỳ để ôn lại.</div>' : '')) +
          '</div>' +
          (nx ? '<button class="cx-cta" id="cx-continue" data-code="' + esc(nx.lesson.code) + '"><i class="fas fa-play"></i> ' + (nx.lesson.doneCount || doneEx ? 'Học tiếp' : 'Bắt đầu học') + '</button>' : '') +
        '</div>' : '';
      var extra = cfg.overviewExtra ? cfg.overviewExtra(d) : '';
      // .pf-hero = the coloured Reading/Listening-style banner (css/playful.css).
      return '<div class="' + (cfg.heroClass || 't1-hero') + ' pf-hero ' + (cfg.heroColor || 'pf-hero-sky') + (cfg.cover ? ' has-cover" data-mascot="none' : '') + '"><div class="pf-hero-body">' +
        '<h2>' + (cfg.heroTitle || cfg.title) + '</h2>' +
        '<p class="pf-hero-sub">' + esc((d.course && d.course.description) || cfg.heroFallback) + '</p>' +
        (nLes ? '<div class="stats"><span>' + nMod + ' ' + (cfg.unitWord || 'module') + '</span><span>' + nLes + ' buổi</span><span>' + nEx + (nEs ? ' bài tập</span><span>' + nEs + ' bài viết trọn' : ' bài') + '</span>' + (cfg.heroStatsExtra || '') + '</div>' : '') +
        '<button class="t1-btn pf-hbtn is-solid" id="t1-course-hist" style="margin-top:12px"><i class="fas fa-history"></i> Lịch sử luyện tập</button>' +
        '</div>' + (cfg.cover ? '<img class="cx-hero-cover" src="' + cfg.cover.src + '" alt="' + esc(cfg.cover.alt) + '" width="480" height="679" fetchpriority="high" decoding="async">' : '') + '</div>' + extra +
        (!isPremium() ? '<div class="t1-premium"><div style="font-size:22px">⭐</div><div class="t"><b>Nâng cấp Premium để luyện tập không giới hạn</b><span>' + cfg.premiumBlurb + '</span></div><button onclick="if(window.openUpgradeModal)window.openUpgradeModal()">Upgrade Premium</button></div>' : '') +
        progressCard +
        // wide screens: the outline is the sidebar → one card per unit here;
        // phones: the full module list as before (the sidebar is a drawer)
        unitGrid(d, nx) +
        '<div class="ce-ov-mods">' +
        (nMod > 1 ? '<div class="cx-mod-tools"><span>Nội dung khoá học</span><button type="button" class="cx-link" id="cx-toggle-all"></button></div>' : '') +
        mods + '</div>';
    }
    // Unit cards of the overview (wide screens): progress + one click into
    // the unit's next lesson (or its first, to review).
    function unitTarget(m) {
      var ls = (m.lessons || []).filter(function (l) { return l.unlocked && !l.needsTestCode; });
      var todo = ls.filter(function (l) { return (!l.done || owesEssay(l)) && hasWork(l); })[0];
      return todo || ls[0] || (m.lessons || [])[0] || null;
    }
    function unitGrid(d, nx) {
      var mods = (d && d.modules) || [];
      if (!mods.length) return '';
      return '<div class="ce-ov-units"><div class="cx-mod-tools"><span>Nội dung khoá học</span><span class="ce-ov-hint"><i class="fas fa-arrow-left"></i> chọn buổi ở mục lục bên trái</span></div>' +
        '<div class="ce-units">' + mods.map(function (m, mi) {
          var ls = m.lessons || [];
          var doneL = ls.filter(isFinished).length;
          var nL = ls.filter(hasWork).length;
          var pct = nL ? Math.round(doneL / nL * 100) : 0;
          var t = unitTarget(m);
          var isNow = !!(nx && nx.module.code === m.code);
          var modCls = cfg.moduleClass ? cfg.moduleClass(m, mi) : 'acc' + ((mi % 5) + 1);
          var cta = !t ? '' : (doneL === nL && nL ? 'Ôn lại' : isNow ? 'Học tiếp' : (doneL ? 'Tiếp tục' : 'Bắt đầu'));
          return '<button type="button" class="ce-unit ' + modCls + (isNow ? ' is-now' : '') + (doneL === nL && nL ? ' is-done' : '') + '"' +
            (t ? ' data-code="' + esc(t.code) + '"' + (t.unlocked ? '' : ' data-locked="1"') + (t.needsTestCode ? ' data-needs-code="1"' : '') : ' disabled') + '>' +
            (m.titleEn ? '<span class="ce-unit-en">' + esc(m.titleEn) + '</span>' : '') +
            '<span class="ce-unit-t">' + esc(m.title) + '</span>' +
            '<span class="ce-unit-p"><span class="cx-mod-bar"><span style="width:' + pct + '%"></span></span>' + doneL + '/' + nL + ' buổi</span>' +
            (cta ? '<span class="ce-unit-go">' + cta + ' <i class="fas fa-arrow-right"></i></span>' : '') +
          '</button>';
        }).join('') + '</div></div>';
    }
    function bindOverview() {
      document.querySelectorAll('#app .ce-unit[data-code]').forEach(function (b) {
        b.addEventListener('click', function () { lessonGo(b.dataset.code, b.dataset.needsCode === '1', b.dataset.locked === '1'); });
        b.addEventListener('pointerenter', function () { if (!b.dataset.locked && !b.dataset.needsCode) prefetchLesson(b.dataset.code); });
      });
      var hb = document.getElementById('t1-course-hist');
      if (hb && WT1History) hb.addEventListener('click', function () { WT1History.openCourse(); });
      var sub = document.querySelector('#app .pf-hero-sub');
      if (sub) sub.addEventListener('click', function () { sub.classList.toggle('is-open'); });
      var cont = document.getElementById('cx-continue');
      if (cont) cont.addEventListener('click', function () { openLesson(cont.dataset.code); });
      var tog = document.getElementById('cx-toggle-all');
      var mods = document.querySelectorAll('details.cx-mod');
      function syncTog() {
        if (!tog) return;
        var allOpen = Array.prototype.every.call(mods, function (x) { return x.open; });
        tog.textContent = allOpen ? 'Thu gọn tất cả' : 'Mở tất cả';
        tog.dataset.open = allOpen ? '1' : '';
      }
      mods.forEach(function (x) { x.addEventListener('toggle', function () { saveOpenModules(); syncTog(); }); });
      if (tog) tog.addEventListener('click', function () {
        var open = !tog.dataset.open;
        mods.forEach(function (x) { x.open = open; });
      });
      syncTog();
      document.querySelectorAll('.t1-lesson').forEach(function (el) {
        function go() {
          if (el.dataset.needsCode === '1') { openTestCodeModal(el.dataset.code); return; }
          if (el.dataset.locked === '1') { openTestCodeModal(el.dataset.code, 'locked'); return; }
          openLesson(el.dataset.code);
        }
        el.addEventListener('click', go);
        if (!el.dataset.locked && !el.dataset.needsCode) el.addEventListener('pointerenter', function () { prefetchLesson(el.dataset.code); });
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
    }

    // ── LESSON ────────────────────────────────────────────────────────
    var openSeq = 0;
    async function openLesson(code, exCode, fromUrl, fromCleanPath) {
      var seq = ++openSeq;
      var cached = LESSON_CACHE.get(lessonKey(code));
      // cached → shown at once, refreshed behind it (unless just fetched)
      if (!cached) { mainLoading(); window.scrollTo(0, 0); }
      try {
        var d = _clone(cached ? cached.data : await fetchLesson(code));
        if (stopped || seq !== openSeq) return; // another lesson was clicked meanwhile
        if (cached && Date.now() - cached.t > 4000) revalidateLesson(code);
        var nxt = lessonAfter(code);
        if (nxt) whenIdle(function () { prefetchLesson(nxt.code); });
        var sameLesson = state.lesson && state.lesson.code === code;
        state.lesson = d.lesson;
        state.exercises = d.exercises || [];
        // reopening the lesson in progress keeps this visit's results
        if (!sameLesson) state.results = [];
        state.itemIdx = 0;
        window.scrollTo(0, 0);
        var url = cfg.pagePath + '?lesson=' + code;
        if (exCode) {
          var i = state.exercises.findIndex(function (e) { return e.code === exCode; });
          // A clean /…/:lesson path only encodes the lesson, never an exercise
          // index, so an exCode always needs the query-string form regardless
          // of fromCleanPath.
          if (i >= 0) { state.exIdx = i; state.view = 'exercise'; (fromUrl ? ceReplace : cePush)({ view: 'exercise', lesson: code, ex: exCode }, '', url + '&ex=' + exCode); render(); return; }
        }
        state.view = 'lesson';
        // Skip the replaceState when the clean path already resolved to this
        // exact lesson — that URL is meant to keep showing forever, same
        // fromCleanPath idiom reading-v2.js uses for /reading/test/:id.
        if (!fromCleanPath) {
          (fromUrl ? ceReplace : cePush)({ view: 'lesson', lesson: code }, '', url);
        }
        render();
      } catch (e) {
        if (stopped || seq !== openSeq) return;
        var errCode = e && e.body && e.body.code;
        if (errCode === 'PLAN_REQUIRED') { renderPaywall(); return; }
        if (errCode === 'TEST_CODE_REQUIRED') {
          // Put the course list back behind the code box — closing the box
          // used to leave the page on this lesson's loading spinner forever.
          showOverviewBehindModal();
          openTestCodeModal(code);
          return;
        }
        if (errCode === 'LESSON_LOCKED') { goOverview(); openTestCodeModal(code, 'locked'); return; }
        if (errCode === 'VOCAB_DAILY_REQUIRED') { renderVocabLock(e.message); return; }
        // no answer at all → stay on this lesson, offer another try
        if (!(e && e.status)) {
          state.view = 'error';
          renderSide();
          renderLoadError('Chưa tải được buổi học', e, function () { openLesson(code, exCode, fromUrl, fromCleanPath); });
          return;
        }
        // the server's own reason (e.g. "Không tìm thấy buổi học") beats a bare "Lỗi"
        toast(e && e.status && e.message ? e.message : 'Lỗi tải buổi học', 'error'); goOverview();
      }
    }
    function goOverview() {
      state.view = 'overview';
      cePush({ view: 'overview' }, '', cfg.pagePath);
      if (state.overview) {
        render();
        // refresh in background so lesson progress counts are up to date
        refreshOverview();
      } else {
        loadOverview();
      }
    }
    function showOverviewBehindModal() {
      state.view = 'overview';
      ceReplace({ view: 'overview' }, '', cfg.pagePath);
      if (state.overview) render(); else loadOverview();
    }


    function exDone(ex) {
      return !!(ex && ex.lastAttempt && (ex.lastAttempt.score != null || ex.lastAttempt.hasAi || ex.lastAttempt.pendingReview));
    }
    // Right-hand status of an exercise card: last score / waiting / open.
    function exStatus(ex) {
      var la = ex.lastAttempt;
      if (!exDone(ex)) {
        // done in this visit, the server's copy not refreshed yet
        var r = state.results.find(function (x) { return x.code === ex.code; });
        if (!r) return '<i class="fas fa-chevron-right cx-chev"></i>';
        la = { score: r.kind === 'objective' ? r.score : null };
      }
      if (la.rewrite === 'needed') return '<span class="cx-pill wait">✍️ Cần viết lại</span>';
      if (la.pendingReview) return '<span class="cx-pill wait">⏳ Chờ GV</span>';
      if (la.score != null && OBJECTIVE[ex.type]) {
        var s = Math.round(la.score);
        return '<span class="cx-pill ' + (s >= 80 ? 'ok' : s >= 50 ? 'prog' : 'bad') + '">' + s + '%</span>';
      }
      return '<span class="cx-pill ok"><i class="fas fa-check"></i> Đã làm</span>';
    }
    // Every exercise handed in but the lesson misses the homework bar
    // (backend getLesson passStatus): say which ones to redo — a student saw
    // "Hoàn thành" here while the homework stayed unticked at 67%.
    function belowPassBox(ps) {
      if (!ps || !ps.done || ps.passed) return '';
      var rows = [];
      if (ps.quizPercent != null && ps.quizPercent < ps.need) {
        var low = (ps.lowExercises || []).map(function (x) {
          var ex = state.exercises.find(function (e) { return e.code === x.code; });
          if (!ex) return '';
          var m = /\(((?:G&V )?Ex\. [^)]+)\)/.exec(ex.title || '');
          return '<button type="button" class="cx-below-ex" data-code="' + esc(x.code) + '" title="' + esc(ex.title) + '">' +
            esc(m ? m[1] : ex.title) + ' · ' + x.percent + '%</button>';
        }).join('');
        rows.push('<li>Các bài trắc nghiệm mới đạt trung bình <b>' + ps.quizPercent + '%</b> (cần ≥' + ps.need + '%).' +
          (low ? ' Làm lại để nâng điểm: <span class="cx-below-list">' + low + '</span>' : '') + '</li>');
      }
      if (ps.lowPractice && /^WRITING-/.test(cfg.courseCode || '')) {
        rows.push('<li>Còn <b>' + ps.lowPractice + '/' + ps.practiceTotal + '</b> bài viết trọn chưa nộp (hoặc nộp quá ngắn) — bấm <b>Viết bài</b> ở bên dưới.</li>');
      } else if (ps.lowPractice) {
        rows.push('<li><b>' + ps.lowPractice + '/' + ps.practiceTotal + '</b> bài Reading/Listening chưa đạt ≥' + ps.need +
          '% — các bài có nhãn <i class="fas fa-redo"></i> bên dưới (hoặc chưa làm).</li>');
      }
      if (!rows.length) return '';
      return '<div class="cx-below" role="status"><div class="cx-below-t"><i class="fas fa-triangle-exclamation"></i> Đã làm hết nhưng buổi học chưa đạt — bài tập về nhà chưa được tính hoàn thành</div>' +
        '<ul>' + rows.join('') + '</ul><div class="cx-below-n">Mỗi bài lấy điểm lần làm cao nhất, nên làm lại chỉ có thể tăng điểm.</div></div>';
    }
    // The open lesson's steps in order, each { i } (exercise) or { task }, + done.
    // cfg.bookFlow counts the essays too; other courses count exercises only.
    function lessonFlow() {
      var exs = state.exercises || [], steps = null;
      if (cfg.bookFlow && cfg.lessonSteps) { try { steps = cfg.lessonSteps(state.lesson, exs); } catch (e) { steps = null; } }
      return (steps || exs.map(function (_, i) { return { i: i }; })).map(function (s) {
        return s.task ? { task: s.task, done: !!s.task.done } : { i: s.i, done: E.exDone(exs[s.i]) };
      });
    }
    // previous / next lesson of the book, at the end of the page
    function lessonNavHtml() {
      var flat = [], at = -1;
      ((state.overview && state.overview.modules) || []).forEach(function (m) { (m.lessons || []).forEach(function (l) { flat.push(l); }); });
      flat.forEach(function (l, i) { if (l.code === state.lesson.code) at = i; });
      if (at < 0) return '';
      var btn = function (l, next) {
        return l ? '<button type="button" class="ce-lnav-b' + (next ? ' is-next' : '') + '" data-code="' + esc(l.code) + '"' + (l.needsTestCode ? ' data-needs-code="1"' : '') + (l.unlocked ? '' : ' data-locked="1"') + '>' +
          '<span>' + (next ? 'Buổi sau <i class="fas fa-arrow-right"></i>' : '<i class="fas fa-arrow-left"></i> Buổi trước') + '</span><b>' + esc(l.title) + '</b></button>' : '<span></span>';
      };
      return '<nav class="ce-lnav" aria-label="Chuyển buổi học">' + btn(flat[at - 1], false) + btn(flat[at + 1], true) + '</nav>';
    }
    // Theory of a bookFlow lesson. First card open = the first one that teaches
    // (not last lesson's homework check); once work has started they all start
    // closed. A word bank (7+ cards: one table per topic) gets a search box.
    function lessonTheory(l, steps) {
      var list = (l.theory || []).filter(function (t) { return t.src !== 'homework'; });
      if (!cfg.bookFlow) return renderTheory(list);
      var openAt = list.findIndex(function (t) { return !/homework review/i.test(t.title || ''); });
      if (steps.some(function (s) { return s.done; })) openAt = -1;
      var tools = list.length < 2 ? '' : '<div class="ce-th-tools">' +
        (list.length >= 7 ? '<label class="ce-th-search"><i class="fas fa-search"></i><input type="search" class="ce-th-find" placeholder="Tìm từ tiếng Anh hoặc tiếng Việt…" aria-label="Tìm trong bảng từ" autocomplete="off"></label><span class="ce-th-n" role="status"></span>' : '') +
        '<button type="button" class="cx-link ce-th-all">Mở tất cả</button></div>';
      return renderTheory(list, { openAt: openAt, tools: tools });
    }
    function foldText(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'); }
    function bindLessonExtras() {
      if (!cfg.bookFlow) return;
      var box = app.querySelector('.t1-theory');
      var all = box && box.querySelector('.ce-th-all');
      if (all) {
        var cards = Array.prototype.slice.call(box.querySelectorAll('.t1-th'));
        var sync = function () { all.textContent = cards.every(function (c) { return c.open; }) ? 'Thu gọn tất cả' : 'Mở tất cả'; };
        cards.forEach(function (c) { c.addEventListener('toggle', sync); });
        all.addEventListener('click', function () {
          var open = !cards.every(function (c) { return c.open; });
          cards.forEach(function (c) { c.open = open; });
        });
        sync();
        var find = box.querySelector('.ce-th-find');
        if (find) find.addEventListener('input', function () {
          var q = foldText(find.value.trim()), hits = 0;
          cards.forEach(function (c) {
            var n = 0;
            c.querySelectorAll('.bk-tbl tr').forEach(function (tr) {
              if (tr.querySelector('th')) return;
              var ok = !q || foldText(tr.textContent).indexOf(q) >= 0;
              tr.hidden = !ok;
              if (ok) n++;
            });
            hits += n;
            c.hidden = !!q && !n;
            if (q) c.open = n > 0;
          });
          box.querySelector('.ce-th-n').textContent = q ? (hits ? hits + ' kết quả' : 'Không tìm thấy') : '';
        });
      }
      app.querySelectorAll('.ce-lnav-b').forEach(function (b) {
        b.addEventListener('click', function () { lessonGo(b.dataset.code, b.dataset.needsCode === '1', b.dataset.locked === '1'); });
        b.addEventListener('pointerenter', function () { if (!b.dataset.locked && !b.dataset.needsCode) prefetchLesson(b.dataset.code); });
      });
      // jump bar: one chip per block that is really on the page
      var steps = lessonFlow(), th = app.querySelectorAll('.t1-theory');
      var hw = null, main = null;
      th.forEach(function (t) { if (t.compareDocumentPosition(app.querySelector('.t1-ex-list') || t) & Node.DOCUMENT_POSITION_PRECEDING) hw = t; else main = t; });
      var secs = [
        [main, 'fa-book-open', 'Lý thuyết'],
        [app.querySelector('.t1-ex-list'), 'fa-list-check', 'Bài tập <b>' + steps.filter(function (s) { return s.done; }).length + '/' + steps.length + '</b>'],
        [app.querySelector('.bk-wrap, .wb-locked'), app.querySelector('.bk-wrap') ? 'fa-key' : 'fa-lock', 'Bài mẫu'],
        [hw, 'fa-house', 'Tự kiểm tra'],
        [app.querySelector('.ms-vocab'), 'fa-bookmark', 'Từ vựng'],
      ].filter(function (s) { return s[0]; });
      if (secs.length < 2) return;
      var bar = document.createElement('nav');
      bar.className = 'ce-jump';
      bar.setAttribute('aria-label', 'Đi tới phần');
      bar.innerHTML = secs.map(function (s, i) { return '<button type="button" data-k="' + i + '"><i class="fas ' + s[1] + '"></i> ' + s[2] + '</button>'; }).join('');
      var head = app.querySelector('.cx-lhead');
      head.parentNode.insertBefore(bar, head.nextSibling);
      var btns = bar.querySelectorAll('button');
      var mark = function () {
        var line = bar.getBoundingClientRect().bottom + 60, cur = -1;
        secs.forEach(function (s, i) { if (s[0].getBoundingClientRect().top <= line) cur = i; });
        btns.forEach(function (b, i) {
          var on = i === cur;
          if (on === b.classList.contains('is-on')) return;
          b.classList.toggle('is-on', on);
          if (on) { b.setAttribute('aria-current', 'true'); bar.scrollLeft = b.offsetLeft - 24; } else b.removeAttribute('aria-current');
        });
      };
      btns.forEach(function (b) {
        b.addEventListener('click', function () {
          var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          var y = secs[+b.dataset.k][0].getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(bar).top) || 0) - bar.offsetHeight - 10;
          window.scrollTo({ top: y, behavior: calm ? 'auto' : 'smooth' });
        });
      });
      var raf = 0;
      jumpScroll = function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; if (bar.isConnected) mark(); }); };
      window.addEventListener('scroll', jumpScroll, { passive: true });
      mark();
    }
    var jumpScroll = null; // the lesson page's scroll listener (render() drops it)
    function dropJump() { if (jumpScroll) { window.removeEventListener('scroll', jumpScroll); jumpScroll = null; } }
    function renderLesson() {
      var l = state.lesson || {};
      var n = state.exercises.length;
      var steps = lessonFlow();
      var nStep = steps.length, doneN = steps.filter(function (s) { return s.done; }).length;
      var firstTodo = state.exercises.findIndex(function (e) { return !E.exDone(e); });
      var cards = state.exercises.map(function (ex, i) {
        var done = E.exDone(ex);
        var plug = TYPES[ex.type];
        var card = (plug && plug.card) ? plug.card(ex) : null;
        var cls = card ? card.cls : '';
        var meta = [];
        if (ex.estimatedMinutes) meta.push('<span><i class="far fa-clock"></i> ' + ex.estimatedMinutes + ' phút</span>');
        if (ex.timerMinutes) meta.push('<span><i class="fas fa-stopwatch"></i> tính giờ ' + ex.timerMinutes + '′</span>');
        if (!(card && card.meta) && ex.points) meta.push('<span>' + ex.points + 'đ</span>');
        if (ex.page) meta.push(pageTag(ex));
        return '<div class="t1-ex-card cx-ex' + cls + (done ? ' is-done' : '') + (i === firstTodo ? ' is-next' : '') + '" data-code="' + ex.code + '" role="button" tabindex="0">' +
          '<span class="cx-step">' + (done ? '<i class="fas fa-check"></i>' : (i + 1)) + '</span>' +
          '<span class="cx-ex-body"><span class="nm">' + esc(ex.title) + '</span>' +
            '<span class="cx-ex-meta"><span class="t1-ex-type' + cls + '">' + (card ? card.icon : '') + esc(TYPE_LABEL[ex.type] || ex.type) + '</span>' +
            (card && card.meta ? card.meta : '') + meta.join('') + '</span></span>' +
          exStatus(ex) + '</div>';
      });
      // cfg.lessonList(l, cards, exercises) may lay the cards out itself
      // (Mindset interleaves its Reading/Listening tests in book order).
      var exs = cfg.lessonList ? cfg.lessonList(l, cards, state.exercises) : cards.join('');
      var pct = nStep ? Math.round(doneN / nStep * 100) : 0;
      var nEssay = nStep - n;
      var startLabel = !nStep ? '' : doneN === nStep ? '<i class="fas fa-rotate-left"></i> Làm lại từ đầu'
        // Mindset (cfg.lessonList) numbers its steps in book order, not by
        // exercise index — no number in its button.
        : doneN ? '<i class="fas fa-play"></i> Làm tiếp' + (cfg.lessonList ? '' : ' bài ' + (firstTodo + 1)) : '<i class="fas fa-play"></i> Bắt đầu' + (cfg.lessonList ? '' : ' bài 1');
      return '<div class="ce-backrow"><button class="t1-btn" id="t1-back-ov-btn" title="Về danh sách buổi học"><i class="fas fa-arrow-left"></i> ' + (cfg.bookFlow ? 'Danh sách buổi' : 'Quay lại') + '</button></div>' +
        '<div class="cx-lhead' + (cfg.cover ? ' has-cover' : '') + '">' +
          (cfg.cover ? '<img class="cx-lhead-cover" src="' + cfg.cover.thumb + '" alt="' + esc(cfg.cover.alt) + '" width="160" height="226" decoding="async">' : '') +
          '<div class="t1-crumb"><span id="t1-back-ov" role="link" tabindex="0">Khoá học</span> › ' + esc((cfg.bookFlow && moduleTitle(l)) || l.title || '') + '</div>' +
          '<h2 class="cx-lhead-t">' + esc(l.title || '') + (l.isTest ? ' <span class="t1-tag">Kiểm tra</span>' : '') + '</h2>' +
          (!nStep && cfg.bookFlow && pagesOf(l) ? '<div class="cx-lhead-meta"><span><i class="fas fa-magnifying-glass"></i> Tra cứu khi cần</span><span><i class="fas fa-book-open"></i> Sách trang ' + pagesOf(l) + '</span></div>' : '') +
          (nStep ? '<div class="cx-lhead-meta">' + (n ? '<span><i class="fas fa-list-check"></i> ' + n + ' bài tập</span>' : '') +
            (nEssay ? '<span><i class="fas fa-pen-nib"></i> ' + nEssay + ' đề viết trọn bài</span>' : '') +
            (l.durationMinutes ? '<span><i class="far fa-clock"></i> ' + l.durationMinutes + ' phút</span>' : '') +
            '<span><i class="fas fa-circle-check"></i> Đã xong ' + doneN + '/' + nStep + (nEssay ? ' bước' : '') + '</span>' +
            (pagesOf(l) ? '<span><i class="fas fa-book-open"></i> Sách trang ' + pagesOf(l) + '</span>' : '') + '</div>' +
            '<div class="cx-lhead-row"><div class="cx-bar"><span style="width:' + pct + '%"></span></div>' +
            (n || doneN < nStep ? '<button class="cx-cta" id="cx-start" data-i="' + (firstTodo < 0 ? 0 : firstTodo) + '">' + startLabel + '</button>' : '') + '</div>' : '') +
        '</div>' +
        belowPassBox(l.passStatus) +
        ((l.objectives && l.objectives.length) ? '<div class="t1-objs"><div class="t1-objs-t">🎯 Mục tiêu buổi học</div><ul>' + l.objectives.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul></div>' : '') +
        // src 'homework' cards belong after the exercises (cfg.lessonFooter)
        lessonTheory(l, steps) +
        ((l.keyLanguage && l.keyLanguage.length) ? '<details class="t1-key"><summary>🧩 Ngữ pháp / Cấu trúc cần nhớ</summary><ul>' + l.keyLanguage.map(function (k) { return '<li>' + esc(k) + '</li>'; }).join('') + '</ul></details>' : '') +
        (cfg.lessonExtra ? cfg.lessonExtra(l) : '') +
        (n && !cfg.lessonList ? '<div class="cx-sec-h" id="cx-ex-h"><span>📝 Bài tập</span><span class="cx-sec-c">' + doneN + '/' + n + ' đã làm</span></div>' : '') +
        (exs ? '<div class="t1-ex-list">' + exs + '</div>' : '') +
        (cfg.lessonFooter ? cfg.lessonFooter(l) : '') +
        (cfg.bookFlow ? lessonNavHtml() : '');
    }
    function moduleTitle(l) {
      var m = ((state.overview && state.overview.modules) || []).find(function (x) { return (x.lessons || []).some(function (y) { return y.code === l.code; }); });
      return m ? m.title : '';
    }
    function openExerciseAt(i) {
      if (i < 0 || i >= state.exercises.length) return;
      state.exIdx = i;
      state.itemIdx = 0;
      state.view = 'exercise';
      cePush({ view: 'exercise', lesson: state.lesson.code, ex: curEx().code }, '', cfg.pagePath + '?lesson=' + state.lesson.code + '&ex=' + curEx().code);
      render();
      window.scrollTo(0, 0);
    }
    function bindLesson() {
      bindLessonExtras();
      var crumb = document.getElementById('t1-back-ov');
      crumb.addEventListener('click', goOverview);
      crumb.addEventListener('keydown', function (e) { if (e.key === 'Enter') goOverview(); });
      document.getElementById('t1-back-ov-btn').addEventListener('click', goOverview);
      var st = document.getElementById('cx-start');
      if (st) st.addEventListener('click', function () {
        // cfg.lessonStart(l, exercises) → { href }: the first undone step is
        // not an exercise of this page (Mindset: a Reading/Listening test)
        var go = null;
        try { go = cfg.lessonStart ? cfg.lessonStart(state.lesson, state.exercises) : null; } catch (e) { go = null; }
        if (go && go.href) { followHref(go.href); return; }
        openExerciseAt(+st.dataset.i || 0);
      });
      document.querySelectorAll('.cx-below-ex').forEach(function (el) {
        el.addEventListener('click', function () {
          openExerciseAt(state.exercises.findIndex(function (e) { return e.code === el.dataset.code; }));
        });
      });
      document.querySelectorAll('.t1-ex-card').forEach(function (el) {
        function go() { openExerciseAt(state.exercises.findIndex(function (e) { return e.code === el.dataset.code; })); }
        el.addEventListener('click', go);
        el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
    }

    // ── EXERCISE RUNNER ──────────────────────────────────────────────
    function curEx() { return state.exercises[state.exIdx]; }

    // ── passage pages ───────────────────────────────────────────────
    // Consecutive exercises that read the same passage (stimulus kind
    // 'passage', same text) are done on ONE page: the text once on the left,
    // every exercise stacked on the right, one "Kiểm tra tất cả" — each is
    // still graded and saved under its own code. cfg.pageBreak(l, i, exs)
    // → true keeps exercise i off the page before it (Mindset: a Reading
    // test sits between them in the book). cfg.groupPassages === false: off.
    var GROUPABLE = { mcq: 1, gap_fill: 1, error_correction: 1, word_form: 1, categorize: 1, matching: 1, ordering: 1 };
    // The texts of a 'passage' stimulus: `text` + any `more` (an exercise
    // about two articles) → [{ text, caption }].
    function passTexts(st) {
      if (!st || st.kind !== 'passage' || !st.text) return [];
      return [{ text: st.text, caption: st.caption || '' }].concat((st.more || []).filter(function (m) { return m && m.text; }));
    }
    function passKeys(ex) {
      if (!ex || !GROUPABLE[ex.type] || TYPES[ex.type] || ex.timerMinutes) return null;
      var ts = passTexts(ex.stimulus);
      return ts.length ? ts.map(function (t) { return String(t.text).trim(); }) : null;
    }
    // neighbours share a page when they read at least one same text
    function samePage(a, b) {
      var ka = passKeys(a), kb = passKeys(b);
      return !!(ka && kb && ka.some(function (k) { return kb.indexOf(k) >= 0; }));
    }
    function pageBreakAt(i) {
      try { return !!(cfg.pageBreak && cfg.pageBreak(state.lesson, i, state.exercises)); } catch (e) { return false; }
    }
    // [first, last] exercise index of the page exercise i is on.
    function pageRange(i) {
      var xs = state.exercises;
      if (cfg.groupPassages === false || !passKeys(xs[i])) return [i, i];
      var a = i, b = i;
      while (a > 0 && !pageBreakAt(a) && samePage(xs[a - 1], xs[a])) a--;
      while (b < xs.length - 1 && !pageBreakAt(b + 1) && samePage(xs[b], xs[b + 1])) b++;
      return [a, b];
    }
    E.pageRange = pageRange;
    E.exDone = function (ex) { return exDone(ex) || state.results.some(function (r) { return r.code === (ex && ex.code); }); };
    function _recordResult(e) {
      // the cached copy of this lesson is out of date now → refresh on reopen
      var ck = state.lesson && LESSON_CACHE.get(lessonKey(state.lesson.code));
      if (ck) ck.t = 0;
      var i = state.results.findIndex(function (x) { return x.code === e.code; }); if (i >= 0) state.results[i] = e; else state.results.push(e);
      // the attempt is saved server-side by now — show it in the history column
      if (WT1History && WT1History.refreshSide) WT1History.refreshSide();
    }

    // ── test-lesson unlock code ───────────────────────────────────────
    function openTestCodeModal(lessonCode, reason) {
      var modal = document.getElementById('t1-code-modal');
      var input = document.getElementById('t1-code-input');
      var msg = document.getElementById('t1-code-msg');
      modal.dataset.lessonCode = lessonCode;
      // 'locked' = an ordinary lesson behind the previous lesson's score gate;
      // anything else = an isTest lesson, which always needs a code.
      var seq = reason === 'locked';
      document.getElementById('t1-code-title').textContent = seq ? 'Buổi học đang khoá' : 'Mã mở khoá bài kiểm tra';
      document.getElementById('t1-code-desc').textContent = seq
        ? 'Hoàn thành buổi trước (đạt yêu cầu điểm) để mở khoá buổi này — hoặc nhập mã do giáo viên cấp.'
        : 'Bài kiểm tra này cần mã do giáo viên cấp để mở khoá.';
      input.value = '';
      msg.textContent = ''; msg.style.color = '';
      modal.classList.remove('hidden');
      input.focus();
    }
    function closeTestCodeModal() { document.getElementById('t1-code-modal').classList.add('hidden'); }
    async function submitTestCode() {
      var modal = document.getElementById('t1-code-modal');
      var input = document.getElementById('t1-code-input');
      var msg = document.getElementById('t1-code-msg');
      var btn = document.getElementById('t1-code-submit');
      var code = (input.value || '').trim().toUpperCase();
      if (!code) { msg.style.color = '#dc2626'; msg.textContent = 'Nhập mã trước đã.'; return; }
      btn.disabled = true;
      try {
        var d = await api('/review/bypass', { method: 'POST', body: JSON.stringify({ code: code, lessonCode: modal.dataset.lessonCode }) });
        msg.style.color = '#16a34a';
        msg.textContent = d.message || 'Đã mở khoá!';
        var lessonCode = d.lessonCode || modal.dataset.lessonCode;
        setTimeout(function () {
          closeTestCodeModal();
          openLesson(lessonCode);
        }, 700);
      } catch (e) {
        msg.style.color = '#dc2626';
        msg.textContent = (e && e.message) || 'Mã không hợp lệ.';
      } finally {
        btn.disabled = false;
      }
    }

    function renderStimulus(st) {
      if (!st) return '';
      var body = '';
      if (st.caption) body += '<div class="cap">' + esc(st.caption) + '</div>';
      if (st.kind === 'image' && st.imageUrl) body += '<img src="' + esc(st.imageUrl) + '" alt="' + esc(st.caption || ui.imageAlt || 'biểu đồ') + '"' + (zoom ? ' data-zoom title="Bấm để phóng to"' : '') + '>';
      if (st.kind === 'table' && st.headers) {
        body += '<div style="overflow-x:auto"><table><thead><tr>' + (st.headers || []).map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          (st.rows || []).map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
      }
      if (st.kind === 'text' && st.rows) {
        // Row shape is [label, description] or, when a real chart image exists
        // for that topic, [label, description, imageUrl] — shown as a small
        // zoomable thumbnail next to the text (same lightbox as a full-size
        // stimulus image, via the shared "img[data-zoom]" handler).
        var hasThumbs = zoom && st.rows.some(function (r) { return r[2]; });
        body += hasThumbs
          ? (st.rows || []).map(function (r) {
              var img = r[2] ? '<img class="t1-stim-thumb" src="' + esc(r[2]) + '" alt="' + esc(r[0]) + '" data-zoom title="Bấm để phóng to">' : '';
              return '<div class="t1-stim-row">' + img + '<div class="t1-stim-row-text">• <b>' + esc(r[0]) + '</b> — ' + esc(r[1]) + '</div></div>';
            }).join('')
          : '<div style="font-size:12.5px;line-height:1.7">' + (st.rows || []).map(function (r) { return '<div>• ' + r.map(esc).join(' — ') + '</div>'; }).join('') + '</div>';
      }
      // 'passage' (Mindset): a reading text, paragraphs split by a blank
      // line, **bold** kept; an optional picture above it.
      if (st.kind === 'passage' && st.text) {
        if (st.imageUrl) body += '<img src="' + esc(st.imageUrl) + '" alt="' + esc(st.caption || 'hình minh hoạ') + '"' + (zoom ? ' data-zoom title="Bấm để phóng to"' : '') + '>';
        body += '<div class="t1-passage">' + String(st.text).split(/\n\s*\n/).map(function (p) {
          return '<p>' + rt(p.trim()).replace(/\n/g, '<br>') + '</p>';
        }).join('') + '</div>';
      }
      if (st.note) body += '<div class="note">📌 ' + esc(st.note) + '</div>';
      return body ? '<div class="t1-stim">' + body + '</div>' : '';
    }

    // Caption + note only, no rows — used ahead of renderPairedImageSlots(),
    // which renders each row's image/description/textarea itself instead.
    function renderStimulusHeader(st) {
      if (!st) return '';
      var body = '';
      if (st.caption) body += '<div class="cap">' + esc(st.caption) + '</div>';
      if (st.note) body += '<div class="note">📌 ' + esc(st.note) + '</div>';
      return body ? '<div class="t1-stim">' + body + '</div>' : '';
    }

    // True when the stimulus is a per-topic image list (see renderStimulus's
    // "text" branch) AND there's exactly one response slot per row — the shape
    // needed to write directly under each chart instead of scrolling between
    // a stimulus block up top and a stack of textareas further down.
    function hasPairedImageSlots(ex) {
      var st = ex.stimulus;
      return !!(zoom && st && st.kind === 'text' && Array.isArray(st.rows) && st.rows.length &&
        st.rows.every(function (r) { return r[2]; }) &&
        (ex.type === 'sentence_writing' || ex.type === 'paragraph_writing') &&
        ex.responseSlots === st.rows.length);
    }

    // Each chart image + its description sits directly above its own answer
    // box — image, read the trend, write, right there — instead of a block of
    // 4 images up top followed by 4 unlabelled textareas further down the
    // page, which made it easy to lose track of which box answered which
    // chart and forced scrolling back and forth to re-check a chart.
    function renderPairedImageSlots(ex) {
      var st = ex.stimulus;
      var isSentence = ex.type === 'sentence_writing';
      var items = st.rows.map(function (r, i) {
        return '<div class="t1-graph-item">' +
          '<img class="t1-graph-img" src="' + esc(r[2]) + '" alt="' + esc(r[0]) + '" data-zoom title="Bấm để phóng to">' +
          '<div class="t1-graph-desc"><b>' + esc(r[0]) + '</b> — ' + esc(r[1]) + '</div>' +
          '<textarea class="t1-ta' + (isSentence ? '' : ' t1-para-slot') + '" rows="' + (isSentence ? 2 : 4) + '" data-slot="' + i + '" placeholder="' + (isSentence ? 'Câu ' : 'Đoạn ') + (i + 1) + '..."></textarea>' +
          '</div>';
      }).join('');
      var minW = (ex.rubric && ex.rubric.minWords) || 40;
      var meter = isSentence ? '' :
        '<div class="t1-wcmeter" id="t1-wcmeter" data-minw="' + minW + '"><div class="bar"><span></span></div><span class="n" id="t1-wc">0</span>' +
        '<span>/ mục tiêu ≥ ' + minW + ' từ (tổng ' + st.rows.length + ' đoạn)</span></div>';
      return '<div class="t1-graph-items">' + items + '</div>' + meter + rubricHint(ex);
    }

    function renderItemBody(ex) {
      var t = ex.type;
      var plug = TYPES[t];
      if (plug && plug.renderBody) return plug.renderBody(ex, E);
      if (t === 'mcq') {
        return ex.items.map(function (it) {
          return '<div class="t1-item"><div class="q">' + rt(it.prompt) + '</div>' +
            (it.options || []).map(function (o) {
              return '<label class="t1-mc"><input type="radio" name="mc-' + esc(ex.code) + '-' + it.id + '" value="' + esc(o.id) + '"> <span>' + esc(o.id) + '. ' + rt(o.text) + '</span></label>';
            }).join('') + '</div>';
        }).join('');
      }
      if (t === 'gap_fill') {
        // Drag-and-drop word bank when the server sends ex.gapBank (only the
        // Speaking course does — see wt1Service.sanitizeExercise) instead of
        // free typing: correct spelling isn't the point of a linking-word/
        // filler drill. Every other course gets no gapBank and falls through
        // to plain inputs below.
        if (ex.gapBank && ex.gapBank.length) {
          var gchips = ex.gapBank.map(function (w, i) {
            return '<div class="t1-chip" data-val="' + esc(w) + '" data-ci="' + i + '">' + esc(w) + '</div>';
          }).join('');
          var dndBody = ex.items.map(function (it) {
            var n = 0;
            var html = rt(it.prompt).replace(/____/g, function () {
              var k = n++;
              return '<span class="t1-drop t1-gap-drop" data-item="' + esc(it.id) + '" data-k="' + k + '" data-ph="?"></span>';
            });
            return '<div class="t1-item"><div class="q">' + html + '</div></div>';
          }).join('');
          return '<div class="t1-cat-pool t1-gap-pool" id="t1-gap-pool"><span class="pl">Kéo từ vào đúng chỗ trống</span>' + gchips + '</div>' +
            dndBody + '<button type="button" class="t1-reset" id="t1-reset">↺ Xếp lại</button>';
        }
        return ex.items.map(function (it) {
          var n = 0;
          var html = rt(it.prompt).replace(/____/g, function () { n++; return '<input class="t1-gap-inp" data-item="' + it.id + '" data-k="' + (n - 1) + '">'; });
          return '<div class="t1-item"><div class="q">' + html + '</div></div>';
        }).join('');
      }
      if (t === 'error_correction') {
        return ex.items.map(function (it) {
          return '<div class="t1-item"><div class="q">' + rt(it.prompt) + '</div><input class="t1-input" data-item="' + it.id + '" placeholder="Viết lại cả câu cho đúng..."></div>';
        }).join('');
      }
      if (t === 'word_form') {
        return ex.items.map(function (it) {
          return '<div class="t1-item" style="display:flex;gap:12px;align-items:center"><div class="q" style="flex:1;margin:0">' + rt(it.prompt) + '</div><input class="t1-input" style="max-width:200px" data-item="' + it.id + '"></div>';
        }).join('');
      }
      if (t === 'sentence_transform') {
        // "Gõ từng chữ" typing drill (same widget as Task 2 Dịch câu tuần /
        // Viết câu nâng cao) — student types the target letter by letter
        // with hints instead of freely composing into a blank textarea, so
        // "many valid phrasings" is never a grading question in the first
        // place. [data-wbw-host] is the visible drill host; the textarea stays
        // as the hidden value bridge collectAnswers() already reads via
        // [data-item] — see bindExercise()'s WbwDrill.mount() call below,
        // which falls back to showing this textarea if it can't mount.
        return ex.items.map(function (it) {
          return '<div class="t1-item">' +
            (it.promptVi ? '<div class="t1-vi"><span class="t1-vi-tag">DỊCH</span>' + esc(it.promptVi) + '</div>' : '') +
            '<div class="q">' + esc(it.prompt) + (it.cue ? ' <em style="color:' + (ui.cueColor || '#0ea5e9') + '">(' + esc(it.cue) + ')</em>' : '') + '</div>' +
            (it.starter ? '<div style="font-size:12px;color:#6b7280;margin-bottom:4px">Bắt đầu: ' + esc(it.starter) + '</div>' : '') +
            // freeWrite: the student composes the sentence — a plain box, no drill
            (ex.freeWrite
              ? '<textarea class="t1-ta" rows="2" data-item="' + it.id + '" spellcheck="false" placeholder="' + (it.free ? 'Write your own sentence…' : 'Write the new sentence…') + '"></textarea></div>'
              : '<div data-wbw-host="' + esc(it.id) + '"></div>' +
                '<textarea class="t1-ta" rows="2" data-item="' + it.id + '" style="display:none"></textarea></div>');
        }).join('');
      }
      if (t === 'categorize') {
        var chips = ex.items.map(function (it) {
          return '<div class="t1-chip" data-item="' + esc(it.id) + '">' + rt(it.text || it.prompt) + '</div>';
        }).join('');
        var buckets = (ex.categories || []).map(function (c) {
          return '<div class="t1-bucket"><div class="bl">' + esc(c.label) + '</div>' +
            '<div class="t1-drop" data-cat="' + esc(c.id) + '" data-ph="Kéo thẻ vào đây"></div></div>';
        }).join('');
        return '<div class="t1-cat-pool" id="t1-cat-pool"><span class="pl">Kéo mỗi thẻ vào đúng nhóm</span>' + chips + '</div>' +
          '<div class="t1-cat-grid">' + buckets + '</div>' +
          '<button type="button" class="t1-reset" id="t1-reset">↺ Xếp lại</button>';
      }
      if (t === 'matching') {
        var mrows = ex.items.map(function (it) {
          return '<div class="t1-match-row">' +
            '<div class="t1-match-left">' + rt(it.left) + '</div>' +
            '<div class="t1-drop" data-item="' + esc(it.id) + '" data-ph="Kéo đáp án vào đây"></div></div>';
        }).join('');
        var mchips = (ex.rightOptions || []).map(function (r) {
          return '<div class="t1-chip" data-right="' + esc(r) + '">' + rt(r) + '</div>';
        }).join('');
        return '<div class="t1-match">' +
            '<div class="t1-match-rows">' + mrows + '</div>' +
            '<div class="t1-match-pool" id="t1-right-pool"><span class="pl">Đáp án — kéo vào ô trống</span>' + mchips + '</div>' +
          '</div>' +
          '<button type="button" class="t1-reset" id="t1-reset">↺ Xếp lại</button>';
      }
      if (t === 'ordering') {
        return ex.items.map(function (it) {
          return '<div class="t1-item t1-ord-item"><div class="t1-ord-main"><div class="q">' + rt(it.prompt || 'Kéo để sắp xếp đúng thứ tự:') + '</div><div class="t1-ord" data-item="' + esc(it.id) + '">' +
            (it.tokens || []).map(function (tok) {
              return '<div class="t1-ord-row" data-tok="' + esc(tok) + '"><span class="grip">⋮⋮</span><span class="txt">' + esc(tok) + '</span></div>';
            }).join('') + '</div></div><div class="t1-ord-result" data-item="' + esc(it.id) + '"></div></div>';
        }).join('');
      }
      if (t === 'sentence_writing') {
        var slots = ex.responseSlots || 4;
        var tas = '';
        for (var i = 0; i < slots; i++) tas += '<textarea class="t1-ta" rows="2" data-slot="' + i + '" placeholder="Câu ' + (i + 1) + '..."></textarea>';
        return tas + rubricHint(ex);
      }
      if (t === 'paragraph_writing' || t === 'full_task1') {
        if (ui.essayMeter === false) {
          return '<textarea class="t1-ta" id="t1-essay" rows="' + (t === 'full_task1' ? 12 : 7) + '" placeholder="Viết bài của bạn ở đây..."></textarea>' +
            '<div class="t1-wc" id="t1-wc">0 từ</div>' + rubricHint(ex);
        }
        var rows = t === 'full_task1' ? 14 : 8;
        var minW = (ex.rubric && ex.rubric.minWords) || (t === 'full_task1' ? 150 : 40);
        var pSlots = ex.responseSlots || 1;
        // A review exercise covering several topics at once (responseSlots > 1,
        // e.g. "Overview cho 4 biểu đồ") needs one box per topic, same as
        // sentence_writing above — a single shared textarea made it impossible
        // to tell which paragraph answered which chart. minWords stays a
        // combined target across all boxes (the rubric counts total length).
        if (pSlots > 1) {
          var pTas = '';
          for (var pi = 0; pi < pSlots; pi++) pTas += '<textarea class="t1-ta t1-para-slot" rows="4" data-slot="' + pi + '" placeholder="Đoạn ' + (pi + 1) + '..."></textarea>';
          return pTas + '<div class="t1-wcmeter" id="t1-wcmeter" data-minw="' + minW + '"><div class="bar"><span></span></div><span class="n" id="t1-wc">0</span>' +
            '<span>/ mục tiêu ≥ ' + minW + ' từ (tổng ' + pSlots + ' đoạn)</span></div>' + rubricHint(ex);
        }
        return '<textarea class="t1-ta" id="t1-essay" rows="' + rows + '" data-minw="' + minW + '" placeholder="Viết bài của bạn ở đây..."></textarea>' +
          '<div class="t1-wcmeter" id="t1-wcmeter"><div class="bar"><span></span></div><span class="n" id="t1-wc">0</span>' +
          '<span>/ mục tiêu ≥ ' + minW + ' từ</span></div>' + rubricHint(ex);
      }
      return '';
    }
    function rubricHint(ex) {
      var r = ex.rubric || {};
      if (!r.checklist || !r.checklist.length) return '';
      return '<details class="t1-key" style="margin:8px 0 0"><summary>📋 Yêu cầu (rubric)</summary><ul>' +
        r.checklist.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') +
        (r.targetStructures && r.targetStructures.length ? '<li><b>Cấu trúc mục tiêu:</b> ' + esc(r.targetStructures.join(' · ')) + '</li>' : '') +
        '</ul></details>';
    }

    function timerHtml(sec) { return ui.plainTimer ? fmt(sec) : '<i class="fas fa-clock"></i> ' + fmt(sec); }

    // Top bar + steps + crumb + task title of the exercise view. pr = the
    // page's [first, last] exercise (a passage page shows "Bài 2–4 / 7").
    function exHeader(ex, pr, crumb, title, instr, histTitle) {
      var nEx = state.exercises.length;
      var pct = Math.round(((pr[1] + 1) / nEx) * 100);
      var backTitle = pr[0] > 0 ? 'Quay lại bài trước' : 'Quay lại danh sách bài';
      // bookFlow: the place among ALL steps, same number as on the lesson page
      var pos = [pr[0], pr[1]], total = nEx;
      if (cfg.bookFlow) {
        var flow = lessonFlow();
        total = flow.length;
        flow.forEach(function (s, k) { if (s.i === pr[0]) pos[0] = k; if (s.i === pr[1]) pos[1] = k; });
      }
      return '<div class="ce-ex-layout"><div class="ce-ex-main">' +
        '<div class="t1-topbar">' + (cfg.bookFlow
          ? '<span class="ce-topbar-l"><button class="t1-btn" id="t1-quit" title="Về buổi học"><i class="fas fa-list-ul"></i><span class="ce-lbl"> Về buổi học</span></button>' +
            '<button class="t1-btn" id="t1-prev" title="Bài trước"' + (pr[0] > 0 ? '' : ' hidden') + '><i class="fas fa-arrow-left"></i><span class="ce-lbl"> Bài trước</span></button></span>'
          : '<span class="ce-topbar-l"><button class="t1-btn" id="t1-prev" title="' + backTitle + '"><i class="fas fa-arrow-left"></i><span class="ce-lbl"> Quay lại</span></button>' +
        '<button class="t1-btn" id="t1-quit" title="Về danh sách bài"><i class="fas fa-times"></i><span class="ce-lbl"> Thoát</span></button></span>') +
        '<span class="ce-pos" style="font-size:12px;color:#9ca3af;font-weight:700">' + (cfg.bookFlow ? 'Bước ' : 'Bài ') + (pos[0] + 1) + (pos[1] > pos[0] ? '–' + (pos[1] + 1) : '') + ' / ' + total +
        '<button class="t1-hist-btn" id="t1-hist-btn" title="' + esc(histTitle || 'Lịch sử luyện tập bài này') + '"><i class="fas fa-history"></i> Lịch sử</button></span>' +
        (ex.timerMinutes ? '<span class="t1-timer" id="t1-timer">' + timerHtml(ex.timerMinutes * 60) + '</span>' : '<span></span>') + '</div>' +
        (ui.progressHtml ? ui.progressHtml(pct) : stepsHtml(pr)) +
        '<div class="t1-crumb" style="padding-top:8px"><span id="t1-back-ls" role="link" tabindex="0">' + esc(state.lesson.title) + '</span> › <b>' + esc(crumb) + '</b></div>' +
        '<div class="cx-task"><div class="cx-task-t">' + esc(title) + (ex.page ? ' ' + pageTag(ex) : '') + '</div>' +
          (instr && instr !== title ? '<div class="t1-instr">' + rt(instr) + '</div>' : '') +
          (ex.timerMinutes ? '<div class="cx-timer-note"><i class="fas fa-stopwatch"></i> Bài tính giờ ' + ex.timerMinutes + ' phút — hết giờ bài sẽ tự nộp. Để ý đồng hồ ở góc trên.</div>' : '') + '</div>' +
        toolsHtml(state.exercises[pr[0]]);
    }
    // Highlight / translate tools of every exercise screen (passage or not):
    // the highlighter works on the text, the instructions and the questions.
    // Mindset (cfg.exerciseTools) everywhere; other courses on passage pages.
    function toolsHtml(ex0) {
      var passage = !!(ex0 && ex0.stimulus && ex0.stimulus.kind === 'passage');
      if (!cfg.exerciseTools && !passage) return '';
      return '<div class="ce-pass-toolbar ce-tools">' +
          '<button class="ce-tool-btn' + (window._ceHlActive ? ' active' : '') + '" id="ce-tool-hl" onmousedown="event.preventDefault()" onclick="window._ceToggleHl()" title="Bôi màu (phím H)"><i class="fas fa-highlighter"></i> Bôi màu</button>' +
          '<button class="ce-tool-btn" id="ce-tool-tr" onmousedown="event.preventDefault()" onclick="window._ceTranslate()" title="Dịch đoạn đang chọn (phím T)"><i class="fas fa-language"></i> Dịch</button>' +
          '<span class="ce-tool-hint" id="ce-tool-hint">' + (window._ceHlActive ? HL_ON_HINT : HL_OFF_HINT) + '</span>' +
        '</div>';
    }
    // Left half of a passage view: highlight / translate tools + the text(s).
    // Several texts (a page over two articles) → one tab each.
    function passageLeft(exs) {
      var seen = {}, texts = [], st0 = exs[0].stimulus;
      exs.forEach(function (ex) {
        passTexts(ex.stimulus).forEach(function (t) {
          var k = String(t.text).trim();
          if (!seen[k]) { seen[k] = 1; texts.push(t); }
        });
      });
      var body;
      if (texts.length <= 1) body = renderStimulus(st0);
      else {
        body = '<div class="ce-ptabs" role="tablist">' + texts.map(function (t, k) {
          return '<button type="button" class="ce-ptab' + (k ? '' : ' on') + '" role="tab" data-t="' + k + '">' + esc(t.caption || ('Bài ' + (k + 1))) + '</button>';
        }).join('') + '</div>' + texts.map(function (t, k) {
          var st = { kind: 'passage', text: t.text }; // the tab is its caption
          if (!k) { st.imageUrl = st0.imageUrl; st.note = st0.note; }
          return '<div class="ce-ptext" data-t="' + k + '"' + (k ? ' hidden' : '') + '>' + renderStimulus(st) + '</div>';
        }).join('');
      }
      // data-hlkey: the student's highlights on this text are kept per page
      return '<div class="ce-pass-left" data-hlkey="' + esc((cfg.courseCode || '') + ':' + exs[0].code) + '">' + body + '</div>';
    }

    // "Successful entrepreneurs + Business ideas of the future" — the page's
    // text names without "(p. 89)".
    function pageCaption(list) {
      var seen = {}, caps = [];
      list.forEach(function (ex) {
        passTexts(ex.stimulus).forEach(function (t) {
          var c = String(t.caption || '').replace(/\s*\((?:pp?\.|tr\.)[^)]*\)\s*$/, '').trim();
          if (c && !seen[c]) { seen[c] = 1; caps.push(c); }
        });
      });
      return caps.join(' + ');
    }
    E.pageCaption = pageCaption;
    // Several exercises on one passage (pageRange): the text on the left,
    // each exercise a numbered part on the right, one check for all.
    function renderPassagePage(pr) {
      var list = state.exercises.slice(pr[0], pr[1] + 1);
      var first = list[0];
      var cap = pageCaption(list);
      var parts = list.map(function (ex, k) {
        var i = pr[0] + k;
        var la = exDone(ex) ? exStatus(ex) : '';
        return '<section class="ce-grp-ex" data-i="' + i + '">' +
          '<div class="ce-grp-h"><span class="ce-grp-n">Phần ' + (k + 1) + '</span>' +
            '<span class="ce-grp-t">' + esc(ex.title || TYPE_LABEL[ex.type] || '') + '</span>' + la + '</div>' +
          (ex.instruction && ex.instruction !== ex.title ? '<div class="t1-instr ce-grp-instr">' + rt(ex.instruction) + '</div>' : '') +
          '<div class="t1-card ce-grp-body" data-i="' + i + '">' + renderItemBody(ex) + '</div>' +
          '<div class="t1-fb hidden ce-grp-fb"></div>' +
        '</section>';
      }).join('');
      var header = exHeader(first, pr, 'Bài đọc · ' + list.length + ' phần',
        (cap ? '📖 ' + cap + ' — ' : '📖 ') + list.length + ' phần trên cùng một bài đọc',
        'Đọc bài bên trái, làm hết ' + list.length + ' phần bên phải rồi bấm “Kiểm tra tất cả”.',
        'Lịch sử phần 1');
      return header +
        '<div class="ce-pass-split">' + passageLeft(list) +
          '<div class="ce-pass-right">' + parts +
            '<button class="t1-submit ce-grp-submit" id="t1-submit"><i class="fas fa-check-double"></i> Kiểm tra tất cả (' + list.length + ' phần)</button>' +
            '<div class="t1-fb hidden" id="t1-fb"></div>' +
          '</div>' +
        '</div></div></div>';
    }

    function renderExercise() {
      state._rw = null;
      var ex = curEx();
      if (!ex) return renderLessonDone();
      var pr = pageRange(state.exIdx);
      if (pr[1] > pr[0]) {
        // a deep link / step click may land on any part — the page opens at its first
        if (state.exIdx !== pr[0]) {
          state.exIdx = pr[0];
          ceReplace({ view: 'exercise', lesson: state.lesson.code, ex: curEx().code }, '', cfg.pagePath + '?lesson=' + state.lesson.code + '&ex=' + curEx().code);
        }
        return renderPassagePage(pr);
      }
      var plug = TYPES[ex.type];
      var isWriting = !OBJECTIVE[ex.type];
      // ✍️ full essay: a graded one not yet rewritten comes first
      state._rw = rewriteModeFor(ex);
      if (state._rw) {
        var rwHeader = exHeader(ex, pr, TYPE_LABEL[ex.type] || ex.type, ex.title || TYPE_LABEL[ex.type] || '', ex.instruction);
        if (state._rw.mode !== 'rewrite') return rwHeader + '<div class="t1-card" id="t1-body">' + rewriteLockHtml(state._rw) + '</div></div></div>';
        return rwHeader + renderStimulus(ex.stimulus) + '<div class="t1-card" id="t1-body">' + rewriteFormHtml(ex, state._rw.item) + '</div>' +
          '<div class="t1-fb hidden" id="t1-fb"></div></div></div>';
      }
      var paired = hasPairedImageSlots(ex);
      var isPassage = !paired && !!(ex.stimulus && ex.stimulus.kind === 'passage');
      var submitBtn = '<button class="t1-submit" id="t1-submit">' +
        ((plug && plug.submitLabel) || (isWriting ? '<i class="fas fa-paper-plane"></i> Nộp bài' : '<i class="fas fa-check"></i> Kiểm tra')) + '</button>';
      var wordBankHtml = ex.wordBank && ex.wordBank.length ? '<div class="t1-wb">' + ex.wordBank.map(function (w) { return '<span class="chip">' + esc(w) + '</span>'; }).join('') + '</div>' : '';
      var bodyHtml = paired
        ? '<div id="t1-body">' + renderPairedImageSlots(ex) + submitBtn + '</div>'
        : '<div class="t1-card" id="t1-body">' + renderItemBody(ex) + submitBtn + '</div>';
      var feedbackHtml = '<div class="t1-fb hidden" id="t1-fb"></div>';
      var header = exHeader(ex, pr, TYPE_LABEL[ex.type] || ex.type, ex.title || TYPE_LABEL[ex.type] || '', ex.instruction);
      var content;
      if (isPassage) {
        content = '<div class="ce-pass-split">' + passageLeft([ex]) +
          '<div class="ce-pass-right">' + wordBankHtml + bodyHtml + feedbackHtml + '</div>' +
        '</div>';
      } else {
        content = (paired ? renderStimulusHeader(ex.stimulus) : renderStimulus(ex.stimulus)) +
          wordBankHtml + bodyHtml + feedbackHtml;
      }
      return header + content + '</div></div>';
    }

    // ── ✍️ "Viết lại" gate for full essays (user request 2026-12-20) ──
    // A full_task1 essay whose grade has reached the student must be
    // rewritten before another full essay: that exercise opens as a rewrite
    // form (its old essay + feedback above), every other full essay as a
    // lock card pointing to it. The list comes from /wt1/rewrite-gate (the
    // essays may sit in other lessons), kept for a minute; the server
    // re-checks on submit (403 REWRITE_REQUIRED).
    var RW_TTL = 60000;
    function rewriteModeFor(ex) {
      // class tests (isTest lessons) are never held up by a rewrite
      if (!ex || ex.type !== 'full_task1' || ex.examPart || (state.lesson && state.lesson.isTest)) return null;
      var g = state.rwGate;
      if (!g || Date.now() - g.at > RW_TTL) {
        loadRewriteGate(ex.code);
        return { mode: 'wait' };
      }
      if (!g.count) return null;
      var mine = g.items.find(function (it) { return it.exerciseCode === ex.code; });
      return mine ? { mode: 'rewrite', item: mine } : { mode: 'lock', items: g.items };
    }
    var rwLoading = false;
    function loadRewriteGate(exCode) {
      if (rwLoading) return;
      rwLoading = true;
      api('/wt1/rewrite-gate').then(function (d) {
        state.rwGate = { at: Date.now(), count: d.count || 0, items: d.items || [] };
      }).catch(function () {
        // can't tell → let them write; the server still checks on submit
        state.rwGate = { at: Date.now(), count: 0, items: [] };
      }).then(function () {
        rwLoading = false;
        var cur = curEx();
        if (!stopped && state.view === 'exercise' && cur && cur.code === exCode) render(true);
      });
    }
    function bandTxt(b) { return b == null ? '' : (Math.round(b * 10) / 10).toFixed(1); }
    function rewriteLockHtml(rw) {
      if (rw.mode === 'wait') return '<div style="text-align:center;padding:24px"><div class="t1-spinner"></div></div>';
      var n = rw.items.length;
      return '<div class="ce-rw-lock" role="status"><div class="ce-rw-ic">🔒</div>' +
        '<div class="ce-rw-t">Viết lại bài cũ trước đã</div>' +
        '<p>Bạn có <b>' + n + '</b> bài viết hoàn chỉnh được chấm dưới Band 6.0 nhưng chưa viết lại. Viết lại theo nhận xét của giáo viên' +
        (n > 1 ? ' (cả ' + n + ' bài)' : '') + ' xong mới làm được bài viết mới này.</p>' +
        '<div class="ce-rw-list">' + rw.items.map(function (it) {
          return '<button type="button" class="ce-rw-go" data-lesson="' + esc(it.lessonCode) + '" data-ex="' + esc(it.exerciseCode) + '">' +
            '<span class="ce-rw-go-t">✍️ ' + esc(plainMarks(it.title)) + '</span>' +
            '<span class="ce-rw-go-m">' + esc(plainMarks(it.lessonTitle || '')) + (it.band != null ? ' · Band ' + bandTxt(it.band) : '') + '</span>' +
            '<span class="ce-rw-go-b">Viết lại <i class="fas fa-arrow-right"></i></span></button>';
        }).join('') + '</div></div>';
    }
    function rewriteFormHtml(ex, it) {
      var minW = (ex.rubric && ex.rubric.minWords) || 150;
      return '<div class="ce-rw-banner"><b>✍️ Viết lại bài này</b>' +
        '<div>Bài của bạn được chấm' + (it.band != null ? ' <b>Band ' + bandTxt(it.band) + '</b>' : '') + ' — dưới Band 6.0 nên cần viết lại. Đọc kĩ nhận xét, sửa các lỗi rồi <b>tự gõ lại cả bài</b> (≥ ' + minW + ' từ). ' +
        'Viết lại xong mới làm được bài viết hoàn chỉnh mới.</div></div>' +
        '<details class="ce-rw-old" open><summary>📋 Bài cũ của bạn + nhận xét</summary><div id="ce-rw-review" class="ce-rw-review">' +
        '<div style="text-align:center;padding:14px"><div class="t1-spinner"></div></div></div></details>' +
        '<textarea class="t1-ta" id="t1-rw-ta" rows="14" data-minw="' + minW + '" placeholder="Gõ bài viết lại của bạn ở đây..."></textarea>' +
        '<div class="t1-wcmeter" id="t1-wcmeter"><div class="bar"><span></span></div><span class="n" id="t1-wc">0</span>' +
        '<span>/ tối thiểu ' + minW + ' từ</span></div>' +
        '<button class="t1-submit" id="t1-rw-submit"><i class="fas fa-paper-plane"></i> Nộp bài viết lại</button>';
    }
    function rwDraftKey(id) { return 'ce-rw:' + _draftTag() + '|' + id; }
    function bindRewrite(ex) {
      var rw = state._rw;
      if (!rw) return;
      if (rw.mode !== 'rewrite') {
        stopTimer();
        document.querySelectorAll('.ce-rw-go').forEach(function (b) {
          b.addEventListener('click', function () {
            var lc = b.dataset.lesson, xc = b.dataset.ex;
            var i = state.exercises.findIndex(function (e) { return e.code === xc; });
            if (state.lesson && state.lesson.code === lc && i >= 0) { openExerciseAt(i); return; }
            openLesson(lc, xc);
          });
        });
        return;
      }
      var it = rw.item;
      // the old essay + teacher/AI feedback, same view as Lịch sử
      api('/wt1/attempt/' + encodeURIComponent(it.id)).then(function (d) {
        var host = document.getElementById('ce-rw-review');
        if (!host || state._rw !== rw) return;
        host.innerHTML = WT1History && WT1History.reviewHtml ? WT1History.reviewHtml(d.review) : '';
      }).catch(function () {
        var host = document.getElementById('ce-rw-review');
        if (host) host.innerHTML = '<div class="wh-empty">Không tải được bài cũ — mở nút Lịch sử của bài này để xem nhận xét.</div>';
      });
      var ta = document.getElementById('t1-rw-ta');
      var meter = document.getElementById('t1-wcmeter');
      var minW = +ta.dataset.minw || 150;
      var key = rwDraftKey(it.id);
      try {
        var saved = _readDraft('ce-rw:', '|' + it.id);
        if (saved && saved.v && Date.now() - (saved.at || 0) < DRAFT_MAX_AGE) { ta.value = saved.v; toast('Đã khôi phục bài viết lại nháp của bạn — viết tiếp nhé.', 'info'); }
      } catch (e) { /* private mode */ }
      var tmr = null;
      function upd() {
        var n = ta.value.trim() ? ta.value.trim().split(/\s+/).filter(Boolean).length : 0;
        document.getElementById('t1-wc').textContent = n;
        meter.classList.toggle('ok', n >= minW);
        meter.querySelector('.bar > span').style.width = Math.min(100, Math.round(n / minW * 100)) + '%';
        return n;
      }
      ta.addEventListener('input', function () {
        upd();
        clearTimeout(tmr);
        tmr = setTimeout(function () {
          try { if (ta.value.trim()) localStorage.setItem(key, JSON.stringify({ v: ta.value, at: Date.now() })); else _dropDraft('ce-rw:', '|' + it.id); } catch (e) { /* full */ }
        }, 500);
      });
      upd();
      var btn = document.getElementById('t1-rw-submit');
      btn.addEventListener('click', async function () {
        var n = upd();
        if (n < minW) { toast('Bài viết lại cần ít nhất ' + minW + ' từ (hiện có ' + n + ').', 'info'); return; }
        if (state._submitting) return;
        state._submitting = true; btn.disabled = true;
        var fb = document.getElementById('t1-fb');
        fb.className = 't1-fb'; fb.innerHTML = '<div style="text-align:center;padding:20px"><div class="t1-spinner"></div><p style="color:#9ca3af;margin-top:8px;font-size:13px">AI đang chấm bài viết lại...</p></div>';
        fb.classList.remove('hidden'); fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        try {
          var d = await api('/wt1/attempt/' + encodeURIComponent(it.id) + '/rewrite', { method: 'POST', body: JSON.stringify({ text: ta.value }) });
          state.answered = true; stopTimer();
          _dropDraft('ce-rw:', '|' + it.id);
          var p = d.pending || { count: 0, items: [] };
          state.rwGate = { at: Date.now(), count: p.count || 0, items: p.items || [] };
          if (ex.lastAttempt) ex.lastAttempt.rewrite = 'done';
          LESSON_CACHE.delete(lessonKey(state.lesson.code));
          ta.readOnly = true;
          showRewriteFeedback(d);
          renderSide();
        } catch (e) {
          state._submitting = false; btn.disabled = false;
          fb.classList.add('hidden');
          toast((e && e.message) || 'Lỗi lưu bài viết lại', 'error');
        }
      });
    }
    function showRewriteFeedback(d) {
      var rw = d.rewrite || {};
      var ai = rw.ai;
      var head = '<div style="text-align:center;font-weight:800;font-size:15px;margin-bottom:6px">✅ Đã nộp bài viết lại</div>';
      if (ai && ai.band != null && d.originalBand != null) {
        var diff = Math.round((ai.band - d.originalBand) * 10) / 10;
        head += '<div style="text-align:center;font-size:13px;color:var(--text2,#4b5563);margin-bottom:4px">Bài cũ Band ' + bandTxt(d.originalBand) + ' → bài viết lại Band <b>' + bandTxt(ai.band) + '</b>' +
          (diff ? ' (' + (diff > 0 ? '+' : '') + diff + ')' : '') + '</div>';
      }
      var body = head + (ai
        ? aiWritingBody({ bandEstimate: ai.band, scores: ai.scores, feedbackVi: ai.feedbackVi, corrections: ai.corrections, usedStructures: ai.usedStructures, missingStructures: ai.missingStructures })
        : '<div style="text-align:center;font-size:13px;color:var(--text2,#4b5563)">AI đang bận nên chưa chấm được bài viết lại — bài vẫn được tính là đã viết lại.</div>');
      var left = (d.pending && d.pending.count) || 0;
      body += '<div class="ce-rw-next">' + (left
        ? '✍️ Còn <b>' + left + '</b> bài viết hoàn chỉnh cần viết lại trước khi làm bài mới.'
        : '🎉 Xong! Bạn đã có thể làm bài viết hoàn chỉnh mới.') + '</div>';
      if (d.sampleAnswer) body += '<details class="t1-key" style="margin-top:10px"><summary>Xem bài mẫu</summary><div style="font-size:13px;line-height:1.7;margin-top:6px;white-space:pre-wrap">' + esc(d.sampleAnswer) + '</div></details>';
      showFeedback(body);
    }

    // One segment per exercise of the lesson (done / current / to do) —
    // click one to jump straight to that exercise.
    function stepsHtml(pr) {
      pr = pr || [state.exIdx, state.exIdx];
      if (cfg.bookFlow) {
        return '<div class="cx-steps" aria-label="Các bước của buổi học">' + lessonFlow().map(function (s, k) {
          var name = 'Bước ' + (k + 1) + ': ' + (s.task ? 'Viết trọn bài — ' + (s.task.title || '') : state.exercises[s.i].title || '');
          if (s.task) return '<a class="cx-seg is-task' + (s.done ? ' done' : '') + '" href="' + esc(s.task.href) + '" title="' + esc(name) + '" aria-label="' + esc(name) + '"></a>';
          var cur = s.i >= pr[0] && s.i <= pr[1];
          return '<button type="button" class="cx-seg' + (s.done ? ' done' : '') + (cur ? ' cur' : '') + '" data-i="' + s.i + '" title="' + esc(name) + '" aria-label="' + esc(name) + (s.done ? ' (đã làm)' : '') + '"' + (cur ? ' aria-current="step"' : '') + '></button>';
        }).join('') + '</div>';
      }
      return '<div class="cx-steps" aria-label="Các bài trong buổi học">' + state.exercises.map(function (e, i) {
        var done = exDone(e) || state.results.some(function (r) { return r.code === e.code; });
        var cur = i >= pr[0] && i <= pr[1];
        return '<button type="button" class="cx-seg' + (done ? ' done' : '') + (cur ? ' cur' : '') + '" data-i="' + i + '"' +
          ' title="Bài ' + (i + 1) + ': ' + esc(e.title || '') + '" aria-label="Bài ' + (i + 1) + (done ? ' (đã làm)' : '') + '"' +
          (cur ? ' aria-current="step"' : '') + '></button>';
      }).join('') + '</div>';
    }
    function fmt(s) { s = Math.max(0, s); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }

    // Drag a chip from a pool onto a single-chip drop zone (or back to the
    // pool), evicting whatever chip already sat there — matching + gap bank.
    function bindPoolDrops(pool, zoneSel, poolCls, root) {
      root.querySelectorAll('.t1-chip').forEach(function (chip) {
        Dnd.bind(chip, zoneSel + ',.' + poolCls, function (el, zone) {
          if (zone.classList.contains(poolCls)) { el.classList.remove('placed'); pool.appendChild(el); return; }
          var prev = zone.querySelector('.t1-chip');
          if (prev && prev !== el) { prev.classList.remove('placed'); pool.appendChild(prev); }
          el.classList.add('placed'); zone.appendChild(el);
        }, root);
      });
      var rb = root.querySelector('.t1-reset');
      if (rb) rb.addEventListener('click', function () {
        root.querySelectorAll(zoneSel + ' .t1-chip').forEach(function (c) { c.classList.remove('placed'); pool.appendChild(c); });
      });
    }

    // Drag/drop wiring of one objective exercise's body, scoped to `root`
    // (#t1-body, or one section of a passage page — several exercises share
    // that page, so nothing here may reach outside its own root).
    function bindObjectiveBody(ex, root) {
      // categorize: drag each chip into a bucket (or back to the pool)
      if (ex.type === 'categorize') {
        var catPool = root.querySelector('.t1-cat-pool');
        root.querySelectorAll('.t1-chip').forEach(function (chip) {
          Dnd.bind(chip, '.t1-drop,.t1-cat-pool', function (el, zone) {
            el.classList.toggle('placed', !zone.classList.contains('t1-cat-pool'));
            zone.appendChild(el);
          }, root);
        });
        var cr = root.querySelector('.t1-reset');
        if (cr) cr.addEventListener('click', function () {
          root.querySelectorAll('.t1-bucket .t1-chip').forEach(function (c) { c.classList.remove('placed'); catPool.appendChild(c); });
        });
      }
      // gap_fill word bank: drag a chip into a blank, one chip per blank
      if (ex.type === 'gap_fill' && ex.gapBank && ex.gapBank.length) {
        bindPoolDrops(root.querySelector('.t1-gap-pool'), '.t1-gap-drop', 't1-gap-pool', root);
      }
      // matching: drag an answer chip from the right pool onto a left row
      if (ex.type === 'matching') {
        bindPoolDrops(root.querySelector('.t1-match-pool'), '.t1-drop', 't1-match-pool', root);
      }
      if (ex.type === 'ordering') bindOrdering(root);
    }

    function bindExercise() {
      var ex = curEx();
      if (!ex) return;
      state.answered = false;
      state._submitting = false;
      state._pageChecked = {};
      document.getElementById('t1-prev').addEventListener('click', prevExercise);
      document.getElementById('t1-quit').addEventListener('click', goToLesson);
      document.getElementById('t1-back-ls').addEventListener('click', goToLesson);
      document.querySelectorAll('.cx-seg[data-i]').forEach(function (b) {
        b.addEventListener('click', function () {
          var i = +b.dataset.i;
          if (i === state.exIdx) return;
          stopTimer();
          state.exIdx = i; state.itemIdx = 0;
          ceReplace({ view: 'exercise', lesson: state.lesson.code, ex: curEx().code }, '', cfg.pagePath + '?lesson=' + state.lesson.code + '&ex=' + curEx().code);
          render();
          window.scrollTo(0, 0);
        });
      });
      var subBtn = document.getElementById('t1-submit');
      if (subBtn) subBtn.addEventListener('click', submit);
      document.getElementById('t1-hist-btn').addEventListener('click', openHistory);
      var passLeft = document.querySelector('.ce-pass-left');
      if (passLeft) {
        restoreHighlights(passLeft);
        // several texts: one tab each (passageLeft)
        passLeft.querySelectorAll('.ce-ptab').forEach(function (tb) {
          tb.addEventListener('click', function () {
            passLeft.querySelectorAll('.ce-ptab').forEach(function (x) { x.classList.toggle('on', x === tb); });
            passLeft.querySelectorAll('.ce-ptext').forEach(function (p) { p.hidden = p.dataset.t !== tb.dataset.t; });
            passLeft.scrollTop = 0;
          });
        });
      }

      var plug = TYPES[ex.type];
      if (plug && plug.bind) plug.bind(ex, E);

      var body = document.getElementById('t1-body');
      if (body) bindObjectiveBody(ex, body);
      // passage page: each part's body is its own root
      document.querySelectorAll('.ce-grp-body').forEach(function (root) {
        var gx = state.exercises[+root.dataset.i];
        if (gx) bindObjectiveBody(gx, root);
      });
      bindAfterBody(ex);
      bindWritingDraft(ex);
      bindAnswerDrafts(ex);
      bindRewrite(ex);
    }

    // ✍️ Writing exercises (essay / paragraphs / sentences) keep what's typed
    // on this device, per account + exercise, until it is submitted: a
    // reload, a dropped connection or leaving the lesson no longer throws
    // the text away. Cleared once /wt1/submit-writing has it.
    var DRAFT_MAX_AGE = 30 * 86400000;
    function draftRest(ex) { return '|' + cfg.courseCode + '|' + ex.code; }
    function writingBoxes() {
      var root = document.getElementById('t1-body') || document;
      var slots = root.querySelectorAll('textarea[data-slot]');
      if (slots.length) return Array.prototype.slice.call(slots);
      var essay = document.getElementById('t1-essay');
      return essay ? [essay] : [];
    }
    function isWritingEx(ex) {
      if (!ex || OBJECTIVE[ex.type]) return false;
      var plug = TYPES[ex.type];
      if (plug && plug.submit) return false; // speaking etc. save their own way
      var pr = pageRange(state.exIdx);
      return pr[1] === pr[0];
    }
    function bindWritingDraft(ex) {
      if (!isWritingEx(ex)) return;
      var boxes = writingBoxes();
      if (!boxes.length) return;
      var key = 'ce-draft:' + _draftTag() + draftRest(ex);
      var saved = _readDraft('ce-draft:', draftRest(ex));
      if (saved && Array.isArray(saved.v) && saved.v.length === boxes.length && Date.now() - (saved.at || 0) < DRAFT_MAX_AGE &&
          saved.v.some(function (s) { return String(s || '').trim(); })) {
        boxes.forEach(function (b, i) {
          b.value = saved.v[i] || '';
          // word counters and the like follow the restored text
          b.dispatchEvent(new Event('input', { bubbles: true }));
        });
        toast('Đã khôi phục bài viết nháp chưa nộp của bạn — viết tiếp nhé.', 'info');
      }
      var timer = null;
      function store() {
        timer = null;
        if (state.answered) return;
        var v = boxes.map(function (b) { return b.value; });
        try {
          if (v.some(function (s) { return s.trim(); })) localStorage.setItem(key, JSON.stringify({ v: v, at: Date.now() }));
          else clearWritingDraft(ex);
        } catch (e) { /* private mode / full: the page still works */ }
      }
      boxes.forEach(function (b) {
        b.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(store, 500); });
        b.addEventListener('blur', function () { if (timer) { clearTimeout(timer); store(); } });
      });
    }
    function clearWritingDraft(ex) { _dropDraft('ce-draft:', draftRest(ex)); }

    // Objective exercises (choices, gaps, word forms, drag & drop, ordering,
    // typing drills) keep their unchecked answers the same way, saved at every
    // change; cleared once /wt1/check has them. On a passage page each part
    // has its own draft.
    function readAnswerDraft(ex) {
      var d = _readDraft('ce-ans:', draftRest(ex));
      return d && d.v && typeof d.v === 'object' && Date.now() - (d.at || 0) < DRAFT_MAX_AGE ? d.v : null;
    }
    function clearAnswerDraft(ex) { _dropDraft('ce-ans:', draftRest(ex)); }
    function isDrillEx(ex) { return ex.type === 'sentence_transform' && !ex.freeWrite; }
    function drillHost(id) { return document.querySelector('[data-wbw-host="' + id + '"]'); }
    // A typing drill is kept as { w: words finished, f: the failed try } — the
    // bridge textarea holds the revealed answer after a fail, so not that.
    function answerSnapshot(ex, body) {
      var ans = collectAnswers(ex, body);
      if (isDrillEx(ex)) ex.items.forEach(function (it) {
        var host = drillHost(it.id);
        if (!window.WbwDrill || !window.WbwDrill.isMounted(host)) return;
        ans[it.id] = { w: window.WbwDrill.progress(host) };
        if (it.id in state._wbwFailed) ans[it.id].f = state._wbwFailed[it.id];
      });
      return ans;
    }
    function saveAnswers(ex, body, blank) {
      if (state.answered || (state._pageChecked && state._pageChecked[ex.code])) return;
      var v = answerSnapshot(ex, body);
      if (JSON.stringify(v) === blank) { clearAnswerDraft(ex); return; }
      try { localStorage.setItem('ce-ans:' + _draftTag() + draftRest(ex), JSON.stringify({ v: v, at: Date.now() })); } catch (e) { /* private mode / full */ }
    }
    function restoreAnswers(ex, body, v) {
      var t = ex.type;
      var all = function (sel) { return Array.prototype.slice.call(body.querySelectorAll(sel)); };
      // first chip still in the bank that matches → into the zone
      var place = function (zone, test) {
        var chip = all('.t1-chip').find(function (c) { return !c.classList.contains('placed') && test(c); });
        if (zone && chip) { chip.classList.add('placed'); zone.appendChild(chip); }
      };
      ex.items.forEach(function (it) {
        var a = v[it.id], id = String(it.id);
        if (a == null || a === '') return;
        if (t === 'mcq') {
          all('input[type="radio"]').forEach(function (r) { if (r.name === 'mc-' + ex.code + '-' + id && r.value === a) r.checked = true; });
        } else if (t === 'gap_fill') {
          if (!Array.isArray(a)) return;
          all('.t1-gap-inp, .t1-gap-drop').forEach(function (z) {
            var w = z.dataset.item === id ? a[+z.dataset.k] : '';
            if (!w) return;
            if (z.classList.contains('t1-gap-inp')) z.value = w;
            else place(z, function (c) { return c.dataset.val === w; });
          });
        } else if (t === 'categorize') {
          place(all('.t1-drop').find(function (z) { return z.dataset.cat === a; }), function (c) { return c.dataset.item === id; });
        } else if (t === 'matching') {
          place(all('.t1-drop').find(function (z) { return z.dataset.item === id; }), function (c) { return c.dataset.right === a; });
        } else if (t === 'ordering') {
          var box = all('.t1-ord').find(function (b) { return b.dataset.item === id; });
          if (!box || !Array.isArray(a)) return;
          var rows = Array.prototype.slice.call(box.querySelectorAll('.t1-ord-row'));
          if (a.slice().sort().join('\n') !== rows.map(function (r) { return r.dataset.tok; }).sort().join('\n')) return; // edited since
          a.forEach(function (tok) {
            var k = rows.findIndex(function (r) { return r.dataset.tok === tok; });
            box.appendChild(rows.splice(k, 1)[0]);
          });
        } else if (typeof a === 'string') { // error_correction, word_form, own sentences
          var el = all('[data-item]').find(function (x) { return x.dataset.item === id; });
          if (el) el.value = a;
        }
      });
    }
    function bindAnswerDrafts(ex0) {
      var parts = Array.prototype.map.call(document.querySelectorAll('.ce-grp-body'), function (b) {
        return { ex: state.exercises[+b.dataset.i], body: b };
      });
      var single = document.getElementById('t1-body');
      if (!parts.length && single) parts.push({ ex: ex0, body: single });
      var restored = false;
      parts.forEach(function (p) {
        var ex = p.ex, body = p.body;
        if (!ex || !OBJECTIVE[ex.type] || TYPES[ex.type]) return;
        // the untouched exercise: going back to it leaves no draft
        var blank = answerSnapshot(ex, body);
        if (isDrillEx(ex)) ex.items.forEach(function (it) { if (blank[it.id] && blank[it.id].w != null) blank[it.id] = { w: 0 }; });
        blank = JSON.stringify(blank);
        var saved = readAnswerDraft(ex);
        if (saved) {
          restoreAnswers(ex, body, saved); // drills resumed at mount (bindAfterBody)
          if (JSON.stringify(answerSnapshot(ex, body)) !== blank) restored = true;
        }
        var save = function () { saveAnswers(ex, body, blank); };
        body.addEventListener('input', save);
        body.addEventListener('change', save);
        body.addEventListener('ce:drill', save);
        // chips and ordering rows move without an input event
        if (/^(categorize|matching|ordering|gap_fill)$/.test(ex.type)) new MutationObserver(save).observe(body, { childList: true, subtree: true });
      });
      if (restored) toast('Đã khôi phục phần bạn đang làm dở — làm tiếp nhé.', 'info');
    }

    // ordering: press a row anywhere and drag — it tracks the pointer via a
    // live transform (instead of only jumping once the cursor crosses a
    // sibling's midpoint), and displaced siblings slide into their new slot
    // with a short FLIP transition instead of snapping instantly.
    function bindOrdering(root) {
        root.querySelectorAll('.t1-ord').forEach(function (box) {
          box.querySelectorAll('.t1-ord-row').forEach(function (row) {
            row.addEventListener('pointerdown', function (e) {
              if (e.button != null && e.button > 0) return;
              e.preventDefault();
              // No setPointerCapture: capturing the row and then reparenting it
              // via insertBefore below silently releases capture in Chromium the
              // moment it moves, so every pointermove after the first reorder
              // would go nowhere — the drag would just die mid-gesture. Binding
              // on document instead sidesteps that entirely.
              var pid = e.pointerId;
              var startY = e.clientY;
              var startTop = row.getBoundingClientRect().top;
              row.classList.add('is-dragging');
              function mv(ev) {
                if (ev.pointerId !== pid) return;
                // Reorder first (using the raw pointer position against every
                // OTHER row's rect, which never depends on the dragged row's
                // own transform) so the FLIP-animated siblings settle into
                // their new slots...
                var siblings = box.querySelectorAll('.t1-ord-row:not(.is-dragging)');
                var tgt = null;
                siblings.forEach(function (r) {
                  var rc = r.getBoundingClientRect();
                  if (ev.clientY > rc.top + rc.height / 2) tgt = r;
                });
                var want = tgt ? tgt.nextSibling : box.firstElementChild;
                var before = new Map();
                siblings.forEach(function (r) { before.set(r, r.getBoundingClientRect().top); });
                box.insertBefore(row, want);
                siblings.forEach(function (r) {
                  var d = before.get(r) - r.getBoundingClientRect().top;
                  if (!d) return;
                  r.style.transition = 'none';
                  r.style.transform = 'translateY(' + d + 'px)';
                  r.getBoundingClientRect(); // force a synchronous reflow so the browser
                  // registers the "from" position before the transition below kicks
                  // in — rAF here would race a later mv() call reading this row's
                  // rect before the reset lands, corrupting the reorder math.
                  r.style.transition = 'transform .16s ease';
                  r.style.transform = '';
                });
                // ...THEN position the dragged row itself off its fresh natural
                // slot, clamped so it never visually escapes its own list (over
                // the question text above it, or the next question below). Doing
                // this after the reorder (not before) matters: the row's own
                // natural position just shifted along with everyone else's.
                row.style.transform = '';
                var naturalTop = row.getBoundingClientRect().top;
                var rowH = row.getBoundingClientRect().height;
                var boxRect = box.getBoundingClientRect();
                var desiredTop = Math.max(boxRect.top, Math.min(boxRect.bottom - rowH, startTop + (ev.clientY - startY)));
                row.style.transform = 'translateY(' + (desiredTop - naturalTop) + 'px)';
              }
              function up(ev) {
                if (ev.pointerId !== pid) return;
                row.classList.remove('is-dragging');
                row.style.transform = '';
                document.removeEventListener('pointermove', mv);
                document.removeEventListener('pointerup', up);
                document.removeEventListener('pointercancel', up);
              }
              document.addEventListener('pointermove', mv);
              document.addEventListener('pointerup', up);
              document.addEventListener('pointercancel', up);
            });
          });
        });
    }

    // The rest of bindExercise(): typing drills, lightbox, word meter, timer.
    function bindAfterBody(ex) {
      // sentence_transform: mount a WBW typing drill per item (server ships
      // it.translationAnswer for exactly this — see wt1Service.sanitizeExercise).
      // Falls back to the plain (visible) textarea if the drill can't mount
      // (script missing / untypable answer) — same fallback WbwDrill.mount()
      // signals everywhere else it's used.
      // never carry the last drill's failed items (same q1…q10 ids) into this one
      if (ex.freeWrite) state._wbwFailed = {};
      if (ex.type === 'sentence_transform' && !ex.freeWrite) {
        // Auto-submit once every item's drill is finished — matches how this
        // same WbwDrill component behaves everywhere else it's used (Task 2
        // weekly Dịch câu, Task 2 Templates, Viết câu nâng cao all grade
        // immediately on completion). Finishing the typing used to do nothing
        // and the student had to separately find and click "Kiểm tra" —
        // reported as "bấm nút nộp bài không được".
        // Skipped if ANY item's drill failed to mount (untypable answer,
        // script not loaded) — that item fell back to a manual textarea, so
        // the student still needs to review/type it and click submit themself.
        // Site-wide typing rule: the 3rd wrong try on one word fails that
        // item. It is graded wrong (collectAnswers sends what was typed
        // before the stuck word, not the revealed answer now in the bridge)
        // and, after a moment to read the answer, its drill restarts so the
        // student types the sentence again before the exercise submits.
        var wbwTotal = 0, wbwDone = 0, wbwMountFailed = false;
        state._wbwFailed = {};
        // unfinished drills carry on after the words typed in an earlier visit
        var drillDraft = readAnswerDraft(ex) || {};
        var changed = function (host) { host.dispatchEvent(new Event('ce:drill', { bubbles: true })); };
        var mountItem = function (it, host, bridge, focus, words) {
          return window.WbwDrill.mount(host, {
            answer: it.translationAnswer, bridgeInput: bridge, autoFocus: focus,
            maxWordErrors: 3, resumeWords: words || 0,
            onProgress: function () { changed(host); },
            onComplete: function () {
              wbwDone++;
              if (!wbwMountFailed && wbwDone >= wbwTotal && !state.answered && !state._submitting) submit();
            },
            onFail: function (info) {
              if (!(it.id in state._wbwFailed)) state._wbwFailed[it.id] = (info && info.sofar) || '';
              changed(host);
              toast('Gõ sai 1 từ 3 lần — câu này tính sai. Xem đáp án rồi gõ lại nhé!', 'info');
              setTimeout(function () {
                if (state.answered || state._submitting || !document.body.contains(host)) return;
                mountItem(it, host, bridge, true);
              }, 2200);
            }
          });
        };
        var focused = false;
        ex.items.forEach(function (it) {
          var host = document.querySelector('[data-wbw-host="' + it.id + '"]');
          var bridge = document.querySelector('textarea[data-item="' + it.id + '"]');
          var d = drillDraft[it.id];
          if (d && typeof d.f === 'string') state._wbwFailed[it.id] = d.f;
          // Only the first unfinished item auto-focuses — every instance's own after-
          // mount focus() fires on its own timer, so without this the LAST
          // item mounted would steal focus from all the ones before it.
          var ok = !!(host && bridge && it.translationAnswer && window.WbwDrill &&
            mountItem(it, host, bridge, !focused, d && d.w));
          if (ok) {
            wbwTotal++;
            if (window.WbwDrill.isActive(host)) focused = true;
            else wbwDone++; // finished in an earlier visit
          }
          else { wbwMountFailed = true; if (bridge) bridge.style.display = ''; }
        });
      }
      // chart / stimulus lightbox — not scoped to .t1-stim:
      // renderPairedImageSlots()'s big per-topic images (.t1-graph-img) live
      // outside that wrapper and use the same zoomable lightbox.
      if (zoom) document.querySelectorAll('img[data-zoom]').forEach(function (img) {
        img.addEventListener('click', function () {
          var lb = document.createElement('div');
          lb.className = 't1-lb';
          lb.innerHTML = '<button class="x" aria-label="Đóng">&times;</button><img src="' + img.getAttribute('src') + '" alt="">';
          lb.addEventListener('click', function () { lb.remove(); });
          document.body.appendChild(lb);
        });
      });

      // essay word-count meter + timer
      var essay = document.getElementById('t1-essay');
      if (ui.essayMeter === false) {
        if (essay) essay.addEventListener('input', function () {
          document.getElementById('t1-wc').textContent = (essay.value.trim().split(/\s+/).filter(Boolean).length) + ' từ';
        });
      } else {
        var paraSlots = document.querySelectorAll('.t1-para-slot');
        var wcBoxes = essay ? [essay] : Array.prototype.slice.call(paraSlots);
        if (wcBoxes.length) {
          var meter = document.getElementById('t1-wcmeter');
          var minW = +(essay ? essay.dataset.minw : (meter && meter.dataset.minw)) || 40;
          var upd = function () {
            var n = wcBoxes.reduce(function (sum, box) {
              return sum + (box.value.trim() ? box.value.trim().split(/\s+/).filter(Boolean).length : 0);
            }, 0);
            document.getElementById('t1-wc').textContent = n;
            if (meter) {
              meter.classList.toggle('ok', n >= minW);
              meter.querySelector('.bar > span').style.width = Math.min(100, Math.round(n / minW * 100)) + '%';
            }
          };
          wcBoxes.forEach(function (box) { box.addEventListener('input', upd); });
          upd();
        }
      }
      if (ex.timerMinutes) {
        state.timeLeft = ex.timerMinutes * 60;
        // Counted against a fixed end time, not one tick per second: a
        // background tab throttles setInterval, so the old decrement ran slow
        // (a student who switched tabs got extra minutes).
        var endAt = Date.now() + state.timeLeft * 1000;
        // The clock used to hand the essay in silently at 0 — a student
        // mid-sentence thought pressing Enter had sent it (2026-12-22). Now:
        // a heads-up at 5′ and 1′ left, and a clear "hết giờ" when it fires.
        var warned = {};
        state._timeUp = false;
        state.timer = setInterval(function () {
          state.timeLeft = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
          var t = document.getElementById('t1-timer');
          if (t) { t.innerHTML = timerHtml(state.timeLeft); t.classList.toggle('low', state.timeLeft <= 60); }
          if (!state.answered) [5, 1].forEach(function (m) {
            if (warned[m] || state.timeLeft > m * 60 || state.timeLeft <= 0 || ex.timerMinutes <= m) return;
            warned[m] = true;
            if (window.showToast) window.showToast('⏰ Còn ' + m + ' phút — hết giờ bài sẽ tự nộp.', 'warning', 6000);
          });
          if (state.timeLeft <= 0) {
            stopTimer();
            if (!state.answered) {
              state._timeUp = true;
              if (window.showToast) window.showToast('⏰ Hết ' + ex.timerMinutes + ' phút — bài đã được nộp tự động.', 'warning', 9000);
              submit();
            }
          }
        }, 1000);
      }
    }

    // root: where this exercise's inputs live (default the whole page; a
    // passage page passes its own section).
    function collectAnswers(ex, root) {
      var R = root || document;
      var t = ex.type, ans = {};
      if (t === 'mcq') ex.items.forEach(function (it) { var c = R.querySelector('input[name="mc-' + ex.code + '-' + it.id + '"]:checked'); ans[it.id] = c ? c.value : null; });
      else if (t === 'gap_fill') ex.items.forEach(function (it) {
        var arr = [];
        if (ex.gapBank && ex.gapBank.length) {
          R.querySelectorAll('.t1-gap-drop[data-item="' + it.id + '"]').forEach(function (z) {
            var chip = z.querySelector('.t1-chip'); arr[+z.dataset.k] = chip ? chip.dataset.val : '';
          });
        } else {
          R.querySelectorAll('.t1-gap-inp[data-item="' + it.id + '"]').forEach(function (i) { arr[+i.dataset.k] = i.value.trim(); });
        }
        ans[it.id] = arr;
      });
      else if (t === 'error_correction' || t === 'word_form' || t === 'sentence_transform') ex.items.forEach(function (it) {
        var el = R.querySelector('[data-item="' + it.id + '"]'); ans[it.id] = el ? el.value.trim() : '';
        // Failed on the 3-wrong-tries rule: graded on what was typed before
        // the stuck word, even if the redo finished it.
        if (t === 'sentence_transform' && state._wbwFailed && it.id in state._wbwFailed) ans[it.id] = state._wbwFailed[it.id];
      });
      else if (t === 'categorize') ex.items.forEach(function (it) {
        var chip = (root || document.getElementById('t1-body') || document).querySelector('.t1-chip[data-item="' + it.id + '"]');
        var slot = chip && chip.closest('.t1-drop');
        ans[it.id] = slot ? (slot.dataset.cat || null) : null;
      });
      else if (t === 'matching') ex.items.forEach(function (it) {
        var chip = R.querySelector('.t1-drop[data-item="' + it.id + '"] .t1-chip');
        ans[it.id] = chip ? (chip.dataset.right || null) : null;
      });
      else if (t === 'ordering') ex.items.forEach(function (it) {
        var rows = R.querySelectorAll('.t1-ord[data-item="' + it.id + '"] .t1-ord-row');
        ans[it.id] = Array.prototype.map.call(rows, function (r) { return r.dataset.tok; });
      });
      return ans;
    }

    async function submit() {
      if (state.answered || state._submitting) return;
      var pr = pageRange(state.exIdx);
      if (pr[1] > pr[0]) return submitPage(pr);
      var ex = curEx();
      var plug = TYPES[ex.type];
      if (plug && plug.submit) return plug.submit(ex, E);
      var isWriting = !OBJECTIVE[ex.type];
      var btn = document.getElementById('t1-submit');
      var fb = document.getElementById('t1-fb');

      if (isWriting) {
        var responses = [];
        // Multi-slot paragraph_writing (responseSlots > 1) shares the same
        // [data-slot] textarea pattern sentence_writing uses, so one check
        // covers both instead of branching on ex.type.
        var slotBoxes = document.querySelectorAll('[data-slot]');
        if (slotBoxes.length) slotBoxes.forEach(function (t) { responses.push(t.value.trim()); });
        else responses.push((document.getElementById('t1-essay') || {}).value ? document.getElementById('t1-essay').value.trim() : '');
        if (!responses.some(function (r) { return r; })) { toast('Bạn chưa viết gì', 'info'); return; }
        state._submitting = true; btn.disabled = true;
        fb.className = 't1-fb'; fb.innerHTML = '<div style="text-align:center;padding:20px"><div class="t1-spinner"></div>' +
          (state._timeUp ? '<p class="cx-timeup">⏰ Hết ' + ex.timerMinutes + ' phút — bài đã được nộp tự động.</p>' : '') +
          '<p style="color:#9ca3af;margin-top:8px;font-size:13px">' + (ex.type === 'sentence_writing' ? 'Đang chấm...' : 'AI đang chấm bài...') + '</p></div>';
        fb.classList.remove('hidden'); fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        try {
          var d = await api('/wt1/submit-writing', { method: 'POST', body: JSON.stringify({ exerciseCode: ex.code, responses: responses }) });
          state.answered = true; stopTimer();
          clearWritingDraft(ex);
          showWritingFeedback(d);
        } catch (e) {
          state._submitting = false; btn.disabled = false;
          fb.classList.add('hidden');
          if (e && e.body && e.body.code === 'REWRITE_REQUIRED') {
            // the text stays in this exercise's draft for later
            state.rwGate = { at: Date.now(), count: e.body.count || 0, items: e.body.items || [] };
            toast(e.body.message || 'Bạn cần viết lại bài cũ trước.', 'info');
            render();
            return;
          }
          toast((e && e.message) || 'Lỗi chấm bài', 'error');
        }
        return;
      }

      // objective
      var answers = collectAnswers(ex);
      state.answered = true; btn.disabled = true;
      // sentence_transform authored autoGrade:false is graded by AI (a batch
      // Gemini call, not instant like the other objective types) — show the
      // same spinner the writing types use so the student isn't staring at a
      // disabled button with no feedback for a few seconds.
      if (ex.type === 'sentence_transform' && ex.autoGrade === false) {
        fb.className = 't1-fb';
        fb.innerHTML = '<div style="text-align:center;padding:20px"><div class="t1-spinner"></div><p style="color:#9ca3af;margin-top:8px;font-size:13px">AI đang chấm bài...</p></div>';
        fb.classList.remove('hidden'); fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      try {
        var r = await api('/wt1/check', { method: 'POST', body: JSON.stringify({ exerciseCode: ex.code, answers: answers }) });
        stopTimer();
        clearAnswerDraft(ex);
        if (r.score >= 60) { if (window.playOk) window.playOk(); } else if (window.playWrong) window.playWrong();
        showObjectiveFeedback(ex, r);
      } catch (e) {
        state.answered = false; btn.disabled = false;
        fb.classList.add('hidden');
        // The server's own message (rate limit, lesson locked…) — a bare
        // "Lỗi chấm bài" told the student nothing.
        toast((e && e.message) || 'Lỗi chấm bài', 'error');
      }
    }

    // "Kiểm tra tất cả" on a passage page: the parts go to /wt1/check one
    // after another (each saved under its own code, same as on its own
    // page); each part's ✔/✗ list shows under it, the total under the button.
    // A part already checked is not sent again if a later one failed.
    async function submitPage(pr) {
      var btn = document.getElementById('t1-submit');
      var label = btn.innerHTML;
      state._submitting = true; btn.disabled = true;
      btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang chấm…';
      var checked = state._pageChecked || (state._pageChecked = {});
      var correct = 0, max = 0, lines = [], failed = null;
      for (var i = pr[0]; i <= pr[1]; i++) {
        var ex = state.exercises[i];
        var sec = document.querySelector('.ce-grp-ex[data-i="' + i + '"]');
        if (!ex || !sec) continue;
        var body = sec.querySelector('.ce-grp-body');
        var r = checked[ex.code];
        if (!r) {
          try {
            r = await api('/wt1/check', { method: 'POST', body: JSON.stringify({ exerciseCode: ex.code, answers: collectAnswers(ex, body) }) });
          } catch (e) { failed = e; break; }
          checked[ex.code] = r;
          clearAnswerDraft(ex);
          _recordResult({ code: ex.code, label: ex.title || ('Bài ' + (i + 1)), kind: 'objective', score: r.score, correctCount: r.correctCount, maxScore: r.maxScore });
          var fb = sec.querySelector('.ce-grp-fb');
          var col = r.score >= 80 ? '#16a34a' : r.score >= 60 ? '#f59e0b' : '#dc2626';
          fb.className = 't1-fb ce-grp-fb';
          fb.innerHTML = '<div class="ce-grp-score"' + (ui.plainScore ? '' : ' style="color:' + col + '"') + '>Phần ' + (i - pr[0] + 1) + ': ' + r.correctCount + ' / ' + r.maxScore + ' câu đúng · ' + r.score + '%</div>' +
            objectiveRows(ex, r, body);
        }
        correct += r.correctCount || 0; max += r.maxScore || 0;
        lines.push('<div class="t1-res-item"><span class="' + (r.score >= 70 ? 't1-ok">✔' : 't1-bad">✗') + '</span> Phần ' + (i - pr[0] + 1) + ' · ' + esc(ex.title || '') + ' — <b>' + r.correctCount + '/' + r.maxScore + '</b></div>');
      }
      if (failed) {
        state._submitting = false; btn.disabled = false; btn.innerHTML = label;
        toast((failed && failed.message) || 'Lỗi chấm bài', 'error');
        return;
      }
      state.answered = true;
      btn.innerHTML = label;
      var pct = max ? Math.round(correct / max * 100) : 0;
      if (pct >= 60) { if (window.playOk) window.playOk(); } else if (window.playWrong) window.playWrong();
      var scol = pct >= 80 ? '#16a34a' : pct >= 60 ? '#f59e0b' : '#dc2626';
      showFeedback('<div class="t1-fb-score"' + (ui.plainScore ? '' : ' style="color:' + scol + '"') + '>' + pct + '%</div>' +
        '<div style="text-align:center;color:#6b7280;font-size:13px;margin-bottom:8px">' + correct + ' / ' + max + ' câu đúng · đáp án chi tiết ở dưới từng phần</div>' + lines.join(''));
    }

    function feedbackActions(last, nx) {
      return '<div style="display:flex;gap:8px;margin-top:12px">' +
          '<button class="t1-btn" id="t1-retry" style="flex:none"><i class="fas fa-rotate-left"></i> Làm lại</button>' +
          '<button class="t1-next" id="t1-next" style="flex:1;margin-top:0">' + (nx ? esc(nx.label) : (last ? 'Hoàn thành buổi học' : 'Bài tiếp theo')) + ' <i class="fas fa-arrow-right"></i></button>' +
        '</div>';
    }
    // Shows a finished exercise's feedback panel with the shared
    // "Làm lại" / "Bài tiếp theo" footer — every feedback renderer ends here.
    function showFeedback(body) {
      var fb = document.getElementById('t1-fb');
      var last = pageRange(state.exIdx)[1] >= state.exercises.length - 1;
      fb.className = 't1-fb';
      var nx = nextStepOverride();
      fb.innerHTML = body + feedbackActions(last, nx);
      fb.classList.remove('hidden'); fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById('t1-next').addEventListener('click', nx
        ? function () { stopTimer(); followHref(nx.href); }
        : nextExercise);
      document.getElementById('t1-retry').addEventListener('click', retryExercise);
    }
    E.showFeedback = showFeedback;
    // cfg.nextStep: the course's own next step (e.g. a Reading test page)
    // between this exercise and the next — a page link, not an exercise.
    function nextStepOverride() {
      var end = pageRange(state.exIdx)[1];
      if (!cfg.nextStep || !state.lesson || end >= state.exercises.length - 1) return null;
      try {
        var nx = cfg.nextStep(state.lesson, end, state.exercises);
        return nx && nx.href && nx.label ? nx : null;
      } catch (e) { return null; }
    }

    function showObjectiveFeedback(ex, r) {
      _recordResult({ code: ex.code, label: ex.title || ('Bài ' + (state.exIdx + 1)), kind: 'objective', score: r.score, correctCount: r.correctCount, maxScore: r.maxScore });
      var scol = r.score >= 80 ? '#16a34a' : r.score >= 60 ? '#f59e0b' : '#dc2626';
      showFeedback('<div class="t1-fb-score"' + (ui.plainScore ? '' : ' style="color:' + scol + '"') + '>' + r.score + '%</div>' +
        '<div style="text-align:center;color:#6b7280;font-size:13px;margin-bottom:8px">' + r.correctCount + ' / ' + r.maxScore + ' câu đúng</div>' +
        objectiveRows(ex, r, document.getElementById('t1-body') || document));
    }
    // ✔/✗ list of a checked objective exercise (ordering: written into each
    // box's own panel inside root instead, returns '').
    function objectiveRows(ex, r, root) {
      // Map each result item back to what the student actually saw on screen.
      // For categorize/matching the on-screen order is the student's own drag
      // order and the chips carry no visible number, so a bare "Câu 1" tells
      // them nothing — show the sentence/prompt text and put the ✔/✗ next to it.
      var meta = {};
      ex.items.forEach(function (it, i) {
        meta[it.id] = { n: i + 1, text: plainMarks(it.text || it.left || it.prompt || '') };
      });
      var showText = ex.type === 'categorize' || ex.type === 'matching';
      var isOrdering = ex.type === 'ordering';
      if (isOrdering) {
        // Ordering exercises hold several sub-items in one card, sitting one
        // above another — a shared answer list stuck below all of them left
        // students hunting for which line matched which box. Drop each result
        // straight into the panel next to its own box instead.
        (r.items || []).forEach(function (it) {
          var panel = root.querySelector('.t1-ord-result[data-item="' + it.id + '"]');
          if (!panel) return;
          panel.className = 't1-ord-result ' + (it.correct ? 'ok' : 'bad');
          panel.innerHTML = (it.correct ? '<span class="t1-ok">✔ Chính xác</span>' : '<span class="t1-bad">✗ Đúng là:</span> <span class="t1-model">' + esc(it.correctAnswer) + '</span>') +
            (it.explanation ? '<div style="color:#6b7280;margin-top:4px;font-weight:400">' + esc(it.explanation) + '</div>' : '');
        });
      }
      // freeWrite: many right answers — the key is "a model", shown for every item
      var free = !!ex.freeWrite;
      var rows = isOrdering ? '' : (r.items || []).map(function (it) {
        var m = meta[it.id] || {};
        var label = (showText && m.text) ? esc(m.text) : ('Câu ' + (m.n || ''));
        return '<div class="t1-res-item">' + (it.correct ? '<span class="t1-ok">✔</span>' : '<span class="t1-bad">✗</span>') +
          ' ' + label +
          (free && it.correctAnswer ? ' — <span style="color:#6b7280">Câu mẫu:</span> <span class="t1-model">' + esc(it.correctAnswer) + '</span>'
            : (!it.correct && it.correctAnswer ? ' — <span class="t1-model">' + esc(it.correctAnswer) + '</span>' : '')) +
          (it.explanation ? '<div style="color:#6b7280;margin-top:2px">' + esc(it.explanation) + '</div>' : '') + '</div>';
      }).join('');
      return rows;
    }

    function showWritingFeedback(d) {
      var _wex = curEx();
      var pending = !!d.pendingReview;
      if (_wex) _recordResult({ code: _wex.code, label: _wex.title || ('Bài ' + (state.exIdx + 1)), kind: 'writing', score: (pending || d.graded === 'ai' ? null : d.score), band: pending ? null : d.bandEstimate });
      var body;
      if (pending) {
        // Course writing: the AI grade is held until the teacher confirms it
        // (admin "Chấm bài khoá học") — the score + feedback arrive in Hộp thư
        // and this exercise's Lịch sử once they do.
        body = '<div style="text-align:center;padding:6px 4px 2px">' +
          '<div style="font-size:30px;line-height:1">📨</div>' +
          '<div style="font-weight:800;font-size:15px;margin-top:6px">Đã nộp bài</div>' +
          '<div style="font-size:13px;line-height:1.65;color:var(--text2,#4b5563);margin-top:6px">Bài của bạn đã được chấm sơ bộ và đang <b>chờ giáo viên xác nhận</b>. ' +
          'Khi giáo viên chấm xong, bạn sẽ nhận điểm + nhận xét ở <b>Hộp thư</b> và xem lại ở nút <b>Lịch sử</b> của bài này.</div></div>';
      } else if (d.graded === 'ai') {
        body = ui.aiWritingBody ? ui.aiWritingBody(d, E) : aiWritingBody(d);
      } else {
        body = (d.aiUnavailable ? '<div style="background:#fef3c7;border:1px solid #fcd34d;color:#92400e;border-radius:10px;padding:8px 12px;font-size:12.5px;line-height:1.55;margin-bottom:10px">AI chấm chi tiết đang bận. Đây là điểm sơ bộ theo rubric — nộp lại sau để được AI chấm theo band.</div>' : '') +
          '<div class="t1-fb-score">' + (d.score != null ? d.score + '%' : '') + '</div>' +
          (d.feedbackVi ? '<div style="text-align:center;font-size:13.5px;margin-bottom:8px">' + esc(d.feedbackVi) + '</div>' : '') +
          (d.checklist || []).map(function (c) {
            var mark = c.ok === true ? '<span class="t1-ok">✔</span>' : c.ok === false ? '<span class="t1-bad">✗</span>' : '•';
            return '<div class="t1-res-item">' + mark + ' ' + esc(c.label) + (c.detail ? ' <span style="color:#9ca3af">(' + esc(c.detail) + ')</span>' : '') + '</div>';
          }).join('');
      }
      // Model answer — shown for every writing type (AI-graded included),
      // collapsed so it doesn't pre-empt the student reading their own feedback.
      if (d.sampleAnswer) body += '<details class="t1-key" style="margin-top:10px"><summary>Xem bài mẫu</summary><div style="font-size:13px;line-height:1.7;margin-top:6px;white-space:pre-wrap">' + esc(d.sampleAnswer) + '</div></details>';
      showFeedback(body);
    }
    function aiWritingBody(d) {
      var s = d.scores || {};
      var b = d.bandEstimate;
      var ring = (b >= 7) ? 'hi' : (b >= 5) ? 'mid' : 'lo';
      var used = d.usedStructures || d.used || [];
      var miss = d.missingStructures || d.missing || [];
      return (b != null ? '<div class="wf-ring ' + ring + '"><span class="n">' + b + '</span><span class="l">Band</span></div>' +
        '<div style="text-align:center;font-size:12px;color:var(--text3,#9ca3af);margin-top:2px">Điểm ước lượng — 4 tiêu chí IELTS Writing</div>' : '') +
        '<div class="wf-bars">' +
          wfBar('Task Achievement', s.taskAchievement) + wfBar('Coherence & Cohesion', s.coherence) +
          wfBar('Lexical Resource', s.lexical) + wfBar('Grammar', s.grammar) +
        '</div>' +
        (d.feedbackVi ? '<div class="wf-sec"><div class="h">Nhận xét</div>' + esc(d.feedbackVi) + '</div>' : '') +
        ((d.corrections || []).length ? '<div class="wf-sec"><div class="h">Sửa lỗi</div>' + d.corrections.map(function (c) {
          return '<div style="margin-top:4px;font-size:12.5px">✎ <s style="color:#dc2626">' + esc(c.original) + '</s> → <span class="t1-model">' + esc(c.corrected) + '</span>' + (c.note ? ' <span style="color:#6b7280">(' + esc(c.note) + ')</span>' : '') + '</div>';
        }).join('') + '</div>' : '') +
        ((used.length || miss.length) ? '<div class="wf-sec"><div class="h">Cấu trúc mục tiêu</div><div class="wf-chips">' +
          used.map(function (x) { return '<span class="c used">✓ ' + esc(scStr(x)) + '</span>'; }).join('') +
          miss.map(function (x) { return '<span class="c miss">✗ ' + esc(scStr(x)) + '</span>'; }).join('') + '</div></div>' : '');
    }
    function scStr(x) {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') return x.text || x.name || x.label || Object.values(x).find(function (v) { return typeof v === 'string'; }) || '';
      return x == null ? '' : String(x);
    }
    function wfBar(label, n) {
      var v = (n == null || isNaN(n)) ? 0 : Math.max(0, Math.min(9, n));
      var col = v >= 7 ? '#22c55e' : v >= 5 ? '#f59e0b' : '#ef4444';
      return '<div class="wf-bar"><span class="lb">' + label + '</span>' +
        '<span class="tk"><span style="width:' + Math.round(v / 9 * 100) + '%;background:' + col + '"></span></span>' +
        '<span class="v" style="color:' + col + '">' + (n != null && !isNaN(n) ? n : '–') + '</span></div>';
    }

    function nextExercise() {
      state.itemIdx = 0;
      var end = pageRange(state.exIdx)[1];
      if (end >= state.exercises.length - 1) { finishLesson(); return; }
      state.exIdx = end + 1;
      ceReplace({ view: 'exercise', lesson: state.lesson.code, ex: curEx().code }, '', cfg.pagePath + '?lesson=' + state.lesson.code + '&ex=' + curEx().code);
      render();
      // the feedback panel left the page scrolled to the bottom
      window.scrollTo(0, 0);
    }
    // "Làm lại" on the feedback screen — redo the SAME exercise right away
    // instead of forcing the student back through the whole lesson. render()
    // rebuilds #t1-body from scratch for curEx(), so this alone clears every
    // blank/answer; state.exIdx is untouched (a multi-item exercise restarts
    // at its question 1).
    function retryExercise() { state.itemIdx = 0; render(); }
    // "Quay lại" in the exercise topbar — the previous exercise of this
    // lesson, or the lesson's exercise list from its first exercise.
    function prevExercise() {
      stopTimer();
      state.itemIdx = 0;
      var startAt = pageRange(state.exIdx)[0];
      if (startAt <= 0) { goToLesson(); return; }
      state.exIdx = pageRange(startAt - 1)[0];
      ceReplace({ view: 'exercise', lesson: state.lesson.code, ex: curEx().code }, '', cfg.pagePath + '?lesson=' + state.lesson.code + '&ex=' + curEx().code);
      render();
      // the feedback panel left the page scrolled to the bottom
      window.scrollTo(0, 0);
    }
    function goToLesson() {
      stopTimer(); state.view = 'lesson'; state.itemIdx = 0;
      cePush({ view: 'lesson', lesson: state.lesson.code }, '', cfg.pagePath + '?lesson=' + state.lesson.code);
      // the lesson is already here: show it at once (this visit's results
      // count as done — E.exDone), then fold in the server's scores
      render();
      window.scrollTo(0, 0);
      revalidateLesson(state.lesson.code);
    }
    function renderLessonDone() { finishLesson(); return ''; }
    // Best-effort — re-fetches the overview to see whether finishing this
    // lesson just met its gate and unlocked the next one in the module, then
    // pops a floating toast announcing it. Fire-and-forget from finishLesson()
    // so a slow/failed fetch never delays or breaks the result screen itself.
    async function _notifyIfNextLessonUnlocked(lessonCode) {
      try {
        var ov = await api(cfg.overviewPath);
        state.overview = ov;
        var mods = ov.modules || [];
        for (var mi = 0; mi < mods.length; mi++) {
          var mlessons = mods[mi].lessons || [];
          var idx = mlessons.findIndex(function (x) { return x.code === lessonCode; });
          if (idx < 0) continue;
          var next = mlessons[idx + 1];
          if (next && next.unlocked && window.showToastWithTitle) {
            window.showToastWithTitle('success', '🎉 Đã hoàn thành buổi học!', 'Đã mở khoá: ' + next.title, 5000);
          }
          return;
        }
      } catch (e) { /* silent — this is a nice-to-have notification, not core flow */ }
    }
    async function finishLesson() {
      stopTimer();
      state.view = 'done';
      root.classList.remove('ce-wide');
      app.dataset.view = 'done';
      renderSide();
      var lessonCode = state.lesson && state.lesson.code;
      if (lessonCode) _notifyIfNextLessonUnlocked(lessonCode);
      var doneNx = null;
      try { doneNx = cfg.lessonDoneNext && state.lesson ? cfg.lessonDoneNext(state.lesson, state.exercises) : null; } catch (er) { doneNx = null; }
      if (doneNx && !(doneNx.href && doneNx.label)) doneNx = null;
      if (CourseResult) {
        CourseResult.renderLessonComplete({
          mount: app,
          title: state.lesson && state.lesson.title,
          results: state.results,
          onRetry: function () { state.results = []; state.exIdx = 0; state.view = 'exercise'; render(); },
          doneLabel: doneNx && doneNx.label,
          onDone: doneNx ? function () { followHref(doneNx.href); } : goOverview
        });
        return;
      }
      app.innerHTML = '<div style="text-align:center;padding:48px"><div style="font-size:44px">🎉</div>' +
        '<h2 class="t1-h2" style="margin-top:12px">Hoàn thành ' + esc(state.lesson.title) + '</h2>' +
        '<div style="margin-top:18px;display:flex;gap:10px;justify-content:center">' +
          '<button class="t1-btn" id="t1-again">Làm lại buổi này</button>' +
          '<button class="t1-next" style="width:auto;margin-top:0" id="t1-done">Về khoá học</button>' +
        '</div></div>';
      document.getElementById('t1-again').addEventListener('click', function () { state.results = []; state.exIdx = 0; state.view = 'exercise'; render(); });
      document.getElementById('t1-done').addEventListener('click', goOverview);
    }

    if (cfg.setup) cfg.setup(E);

    // ── popstate ────────────────────────────────────────────────────
    // Only while this visit is mounted (E.stop removes it). A Back onto
    // another app route is the router's: never answered here.
    function onPop(e) {
      if (stopped || location.pathname.replace(/\/+$/, '') !== cfg.pagePath) return;
      var st = (e.state && e.state.usr) || {}; stopTimer();
      if (st.view === 'lesson' && st.lesson) openLesson(st.lesson, null, true);
      else if (st.view === 'exercise' && st.lesson) openLesson(st.lesson, st.ex, true);
      else { state.view = 'overview'; loadOverview(); }
    }
    window.addEventListener('popstate', onPop);
    var uninstallTools = installPassageTools();

    // The route is leaving: nothing of this visit may run on — no history
    // entries, no renders into the old #app, no timer, no open mic.
    E.stop = function () {
      if (stopped) return;
      stopped = true;
      stopTimer();
      dropJump();
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('keydown', onEsc);
      clearTimeout(ovTimer); clearTimeout(hoverT);
      uninstallTools();
      if (cfg.onBeforeRender) { try { cfg.onBeforeRender(E); } catch (er) { /* teardown only */ } }
      if (cfg.teardown) { try { cfg.teardown(E); } catch (er) { /* teardown only */ } }
      document.querySelectorAll('.t1-dnd-float').forEach(function (f) { f.remove(); });
      if (window.WbwDrill) document.querySelectorAll('[data-wbw-host]').forEach(function (h) { window.WbwDrill.unmount(h); });
      if (WT1History && WT1History.close) WT1History.close();
      if (typeof window.closeDictPopup === 'function') window.closeDictPopup();
    };

    // ── test-code modal (static markup, bound once) ───────────────────
    document.getElementById('t1-code-close-btn').addEventListener('click', closeTestCodeModal);
    document.getElementById('t1-code-modal').addEventListener('click', function (e) {
      if (e.target.id === 't1-code-modal') closeTestCodeModal();
    });
    document.getElementById('t1-code-submit').addEventListener('click', submitTestCode);
    document.getElementById('t1-code-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') submitTestCode();
    });

    // #app is a stable container that render() only ever innerHTML's into —
    // one registration here covers every view (overview/lesson/exercise/...).
    // Blocked while a timed "Kiểm tra" (isTest lesson) exercise is still
    // running (timerMinutes set, not yet answered) — same rule
    // task1-practice.html/task2-template.html apply to their own exam
    // screens, so a student can't double-click for a word's meaning mid-timer
    // during a self-check test.
    setupDictionaryDouble('app', cfg.dictionaryKey, function () {
      if (window._ceHlActive) return false; // the highlighter owns the selection
      var ex = state.view === 'exercise' ? curEx() : null;
      return !(ex && ex.timerMinutes && !state.answered);
    });

    // ── init ────────────────────────────────────────────────────────
    if (window.AuthService && !window.AuthService.isLoggedIn()) location.href = '/login.html';
    else loadOverview();
    return E;
  }

  _engine = { start: start, renderTheory: renderTheory, pageTag: pageTag };
})();

// One visit of a course page (pages/Course.jsx): E, with E.stop()
export function start(cfg) { return _engine.start(cfg); }
export function renderTheory(list, opts) { return _engine.renderTheory(list, opts); }
export function pageTag(x) { return _engine.pageTag(x); }

// ════════════════════════════════════════════════════════════════════════
//  Passage highlight + translate helpers (used by ce-pass-toolbar buttons)
//  The toolbar's inline onclick needs them as window globals: set while a
//  course page is mounted, removed with it (installPassageTools()).
// ════════════════════════════════════════════════════════════════════════
var installPassageTools;
(function () {
  installPassageTools = function () {
    window._ceHlActive = false;
    window._ceToggleHl = toggleHl;
    window._ceTranslate = translate;
    document.addEventListener('keydown', onKey);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchend', onUp);
    document.addEventListener('hl:willChange', onWillChange);
    document.addEventListener('hl:changed', onChanged);
    return function () {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchend', onUp);
      document.removeEventListener('hl:willChange', onWillChange);
      document.removeEventListener('hl:changed', onChanged);
      if (_popup) { _popup.remove(); _popup = null; }
      document.body.classList.remove('ce-hl-on');
      delete window._ceHlActive; delete window._ceToggleHl; delete window._ceTranslate;
    };
  };

  // Text already selected when the button is pressed → tô it right away
  // (and leave the tool on); otherwise switch the tool on / off.
  function toggleHl() {
    if (!window._ceHlActive && hlSelection()) { setHl(true); return; }
    setHl(!window._ceHlActive);
  }
  function setHl(on) {
    window._ceHlActive = on;
    var btn = document.getElementById('ce-tool-hl');
    if (btn) btn.classList.toggle('active', on);
    var hint = document.getElementById('ce-tool-hint');
    if (hint) hint.innerHTML = on ? HL_ON_HINT : HL_OFF_HINT;
    document.body.classList.toggle('ce-hl-on', on);
  }

  // Tool on: every finished selection inside the exercise screen is tô'd.
  function onUp(e) {
    if (!window._ceHlActive) return;
    if (e.target && e.target.closest && e.target.closest('#hl-edit-panel,.ce-tools')) return;
    // let the browser settle the selection (touch) before reading it
    setTimeout(hlSelection, 0);
  }

  // Recolour / remove from the highlight-store panel acts on one span;
  // apply it to the whole stroke (same data-g), then save.
  var _edit = null;
  function onWillChange(e) {
    var sp = e.detail && e.detail.span;
    _edit = sp && sp.dataset && sp.dataset.g ? { span: sp, g: sp.dataset.g } : null;
  }
  function onChanged() {
    if (_edit) {
      var sp = _edit.span;
      document.querySelectorAll('#app span.hl[data-g="' + _edit.g + '"]').forEach(function (o) {
        if (o === sp) return;
        if (!sp.isConnected) {
          var p = o.parentNode;
          while (o.firstChild) p.insertBefore(o.firstChild, o);
          p.removeChild(o);
          p.normalize();
        } else o.className = sp.className;
      });
      _edit = null;
    }
    saveHighlights();
  }

  // Keyboard shortcut H
  function onKey(e) {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === 'h' || e.key === 'H') {
      var btn = document.getElementById('ce-tool-hl');
      if (btn) window._ceToggleHl();
    }
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.altKey && !e.metaKey) {
      var trBtn = document.getElementById('ce-tool-tr');
      if (trBtn) window._ceTranslate();
    }
  }

  // ── Translate ──────────────────────────────────────────────────────────
  var _popup = null;

  function _ensurePopup() {
    if (_popup) return _popup;
    _popup = document.createElement('div');
    _popup.id = 'ce-tr-popup';
    _popup.className = 'ce-tr-popup';
    _popup.innerHTML =
      '<div class="ce-tr-header">' +
        '<span class="ce-tr-lang"><i class="fas fa-language"></i> Dịch sang tiếng Việt</span>' +
        '<button class="ce-tr-close" onclick="document.getElementById(\'ce-tr-popup\').classList.remove(\'show\')"><i class="fas fa-times"></i></button>' +
      '</div>' +
      '<div id="ce-tr-src" class="ce-tr-src"></div>' +
      '<div id="ce-tr-result" class="ce-tr-result"></div>';
    document.body.appendChild(_popup);

    document.addEventListener('mousedown', onDown);
    return _popup;
  }
  function onDown(e) {
    if (_popup && _popup.classList.contains('show') && !_popup.contains(e.target)) {
      var trBtn = e.target.closest('#ce-tool-tr');
      if (!trBtn) _popup.classList.remove('show');
    }
  }

  async function translate() {
    var sel = window.getSelection();
    var text = sel ? sel.toString().trim() : '';
    if (!text) return;

    var popup = _ensurePopup();
    document.getElementById('ce-tr-src').textContent = text;
    document.getElementById('ce-tr-result').innerHTML = '<span class="ce-tr-loading">Đang dịch...</span>';

    // Position popup near selection
    var PW = 320, PH = 110;
    var lx = window.innerWidth / 2 - PW / 2, ly = 80;
    try {
      var rect = sel.getRangeAt(0).getBoundingClientRect();
      lx = rect.left + rect.width / 2 - PW / 2;
      ly = (window.innerHeight - rect.bottom >= PH + 16) ? rect.bottom + 10 : rect.top - PH - 10;
    } catch (_) {}
    popup.style.left = Math.max(8, Math.min(lx, window.innerWidth - PW - 8)) + 'px';
    popup.style.top = Math.max(8, ly) + 'px';
    popup.classList.add('show');

    var query = text.length > 500 ? text.slice(0, 500) : text;
    try {
      var res = await fetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=' + encodeURIComponent(query));
      var data = await res.json();
      var translated = (data && data[0] ? data[0].map(function (s) { return s && s[0]; }).filter(Boolean).join('') : '') || 'Không dịch được';
      document.getElementById('ce-tr-result').textContent = translated;
    } catch (_) {
      document.getElementById('ce-tr-result').textContent = 'Lỗi kết nối';
    }
  }
})();

// ════════════════════════════════════════════════════════════════════════
//  Lesson result screen — CourseResult
// ════════════════════════════════════════════════════════════════════════
/**
 * CourseResult — end-of-lesson result screen for the three
 * "Khoá học" pages (writing-task1.html, writing-task2-course.html,
 * speaking-course.html). Same tone + tiered mood image as the vocab
 * practice results screen (dashboard.js showResults), plus an animated
 * score ring, count-up, staggered per-exercise list and confetti.
 *
 *   CourseResult.renderLessonComplete({
 *     mount, title, courseLabel,
 *     results: [{ label, kind: 'objective'|'writing'|'speaking',
 *                 score?: 0-100, band?: 0-9 }],
 *     onRetry, onDone,
 *   })
 *
 * Depends on window.getScoreMessage (shared/utils.js) — falls back
 * to an inline copy if that file isn't on the page.
 */
(function () {
  'use strict';

  var CSS = [
    '@keyframes cr-fade-up{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}',
    '@keyframes cr-pop{0%{opacity:0;transform:scale(.7) rotate(-6deg)}60%{transform:scale(1.06) rotate(2deg)}100%{opacity:1;transform:scale(1) rotate(0)}}',
    '@keyframes cr-shake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(4px)}30%,50%,70%{transform:translateX(-8px)}40%,60%{transform:translateX(8px)}}',
    '@keyframes cr-confetti{to{transform:translateY(105vh) rotate(720deg);opacity:0}}',
    '.cr-wrap{max-width:520px;margin:0 auto;padding:32px 20px 40px;text-align:center;animation:cr-fade-up .5s ease both}',
    '.cr-wrap.cr-bad{animation:cr-fade-up .5s ease both,cr-shake .6s ease .5s}',
    '.cr-title{font-size:15px;color:var(--text2,#6b7280);font-weight:700;margin:0 0 2px}',
    '.cr-sub{font-size:13px;color:var(--text3,#9ca3af);margin:0 0 18px}',
    '.cr-ring-box{position:relative;width:180px;height:180px;margin:6px auto 4px}',
    '.cr-ring-box svg{transform:rotate(-90deg);overflow:visible}',
    '.cr-ring-bg{stroke:var(--border,#e5e7eb)}',
    '.cr-ring-fg{stroke-linecap:round;transition:stroke-dashoffset 1.1s cubic-bezier(.4,0,.2,1)}',
    '.cr-pct{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}',
    '.cr-pct b{font-size:40px;line-height:1;font-weight:800}',
    '.cr-pct span{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--text3,#9ca3af);margin-top:4px}',
    '.cr-img{width:190px;max-width:70%;border-radius:16px;margin:14px auto 0;display:block;box-shadow:0 10px 30px rgba(0,0,0,.14);animation:cr-pop .6s ease .35s both}',
    '.cr-lulu{max-width:440px;margin:14px auto 4px}',
    '.cr-roast{font-size:15px;font-weight:650;margin:16px auto 4px;max-width:420px;line-height:1.5;animation:cr-fade-up .5s ease .55s both}',
    '.cr-stats{display:flex;gap:8px;justify-content:center;margin:14px 0 4px;animation:cr-fade-up .5s ease .65s both}',
    '.cr-stat{background:var(--surface2,#f3f4f6);border-radius:12px;padding:8px 16px;min-width:74px}',
    '.cr-stat b{display:block;font-size:20px;font-weight:800}',
    '.cr-stat span{font-size:11px;color:var(--text3,#9ca3af)}',
    '.cr-list{margin:16px auto 0;max-width:440px;text-align:left}',
    '.cr-row{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;font-size:13px;background:var(--surface2,#f7f7f8);margin-top:6px;opacity:0;animation:cr-fade-up .4s ease both}',
    '.cr-row .cr-mk{width:18px;text-align:center;flex-shrink:0}',
    '.cr-row .cr-lb{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.cr-row .cr-sc{font-weight:700;font-variant-numeric:tabular-nums}',
    '.cr-btns{display:flex;gap:10px;justify-content:center;margin-top:24px;animation:cr-fade-up .5s ease .8s both}',
    '.cr-btns button{font:inherit;font-weight:700;border-radius:12px;padding:11px 20px;cursor:pointer;border:1px solid var(--border,#e5e7eb);background:var(--surface,#fff);color:var(--text,#111);transition:transform .12s,box-shadow .12s}',
    '.cr-btns button:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(0,0,0,.12)}',
    '.cr-btns .cr-primary{background:linear-gradient(135deg,#f43f5e,#e11d48);color:#fff;border-color:transparent}',
    '.cr-confetti{position:fixed;top:-12px;width:9px;height:9px;z-index:9999;pointer-events:none}',
    '@media (prefers-reduced-motion:reduce){.cr-wrap,.cr-wrap.cr-bad,.cr-img,.cr-roast,.cr-stats,.cr-row,.cr-btns{animation:none!important;opacity:1!important}.cr-ring-fg{transition:none}}',
  ].join('');

  function injectCss() {
    if (document.getElementById('cr-style')) return;
    var s = document.createElement('style');
    s.id = 'cr-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function scoreMessage(pct) {
    if (typeof window.getScoreMessage === 'function') return window.getScoreMessage(pct);
    if (pct >= 80) return { emoji: '😎', message: 'Ôi học giỏi vậy? Đi dạy lại đi chứ 🔥' };
    if (pct >= 60) return { emoji: '🤔', message: 'Tạm ổn đó... nhưng Daniel biết bạn làm được hơn 👀' };
    if (pct >= 40) return { emoji: '🥲', message: 'Hơn 40% rồi nhưng sai nhiều vậy chưa ổn nha — cày thêm đi!' };
    return { emoji: '😤', message: 'Học cho đàng hoàng zô coiii!' };
  }

  function moodImage(pct) {
    return pct >= 90 ? (window.memeSrc || String)('img/vocab_writingabove90%25.jpg')
      : pct >= 70 ? (window.memeSrc || String)('img/above7.5.jpg')
        : pct >= 50 ? (window.memeSrc || String)('img/vocab50_70%25.jpg')
          : pct >= 20 ? (window.memeSrc || String)('img/vocabbelow50%25.jpg')
            : (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');
  }

  function ringColor(pct) {
    return pct >= 80 ? '#22c55e' : pct >= 50 ? '#f59e0b' : '#e11d48';
  }

  // objective/sentence -> its own %, AI writing/speaking -> band scaled to %
  function rowPct(r) {
    if (typeof r.score === 'number' && !isNaN(r.score)) return Math.max(0, Math.min(100, r.score));
    if (typeof r.band === 'number' && !isNaN(r.band)) return Math.round((r.band / 9) * 100);
    return null;
  }

  function confetti(count) {
    var colors = ['#e11d48', '#3d8bff', '#22c55e', '#f59e0b', '#a78bfa', '#fb7185', '#34d399'];
    for (var i = 0; i < count; i++) {
      var el = document.createElement('div');
      el.className = 'cr-confetti';
      var size = 5 + Math.random() * 8;
      el.style.cssText = 'left:' + (6 + Math.random() * 88) + '%;background:' + colors[i % colors.length] +
        ';width:' + size + 'px;height:' + size + 'px;border-radius:' + (Math.random() > 0.5 ? '50%' : '2px') +
        ';animation:cr-confetti ' + (1 + Math.random() * 1.4) + 's ' + (Math.random() * 0.4) + 's linear forwards';
      document.body.appendChild(el);
      (function (node) { node.addEventListener('animationend', function () { node.remove(); }, { once: true }); })(el);
    }
  }

  function countUp(el, to) {
    var start = null, dur = 1000;
    function step(ts) {
      if (start == null) start = ts;
      var p = Math.min(1, (ts - start) / dur);
      el.textContent = Math.round(to * p) + '%';
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function renderLessonComplete(opts) {
    opts = opts || {};
    injectCss();
    var mount = opts.mount || document.getElementById('app');
    if (!mount) return;

    var results = (opts.results || []).filter(Boolean);
    var pcts = results.map(rowPct).filter(function (p) { return p != null; });
    var overall = pcts.length ? Math.round(pcts.reduce(function (a, b) { return a + b; }, 0) / pcts.length) : null;
    var hasScore = overall != null;
    var shown = hasScore ? overall : 100; // neutral-good visuals when nothing was scored
    var msg = scoreMessage(shown);
    var correctCount = results.reduce(function (n, r) {
      return n + (typeof r.correctCount === 'number' ? r.correctCount : 0);
    }, 0);
    var totalItems = results.reduce(function (n, r) {
      return n + (typeof r.maxScore === 'number' ? r.maxScore : 0);
    }, 0);

    var R = 80, C = 2 * Math.PI * R;
    var col = ringColor(shown);

    var listRows = results.map(function (r, i) {
      var p = rowPct(r);
      var mk = p == null ? '·' : p >= 60 ? '<span style="color:#16a34a">✔</span>' : '<span style="color:#dc2626">✗</span>';
      var sc = p == null ? (r.kind === 'speaking' || r.kind === 'writing' ? 'đã nộp' : '—')
        : (typeof r.band === 'number' && r.score == null ? ('Band ' + r.band) : (p + '%'));
      return '<div class="cr-row" style="animation-delay:' + (0.9 + i * 0.07).toFixed(2) + 's">' +
        '<span class="cr-mk">' + mk + '</span>' +
        '<span class="cr-lb">' + esc(r.label || ('Bài ' + (i + 1))) + '</span>' +
        '<span class="cr-sc" style="color:' + (p == null ? 'var(--text3,#9ca3af)' : ringColor(p)) + '">' + esc(sc) + '</span>' +
        '</div>';
    }).join('');

    mount.innerHTML =
      '<div class="cr-wrap' + (hasScore && shown < 40 ? ' cr-bad' : '') + '">' +
        '<p class="cr-title">Hoàn thành buổi học</p>' +
        '<p class="cr-sub">' + esc(opts.title || '') + '</p>' +
        '<div class="cr-ring-box">' +
          '<svg width="180" height="180" viewBox="0 0 180 180">' +
            '<circle class="cr-ring-bg" cx="90" cy="90" r="' + R + '" fill="none" stroke-width="12"/>' +
            '<circle class="cr-ring-fg" cx="90" cy="90" r="' + R + '" fill="none" stroke-width="12" stroke="' + col + '" ' +
              'stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + C.toFixed(1) + '"/>' +
          '</svg>' +
          '<div class="cr-pct"><b id="cr-num" style="color:' + col + '">' + (hasScore ? '0%' : '✓') + '</b>' +
            '<span>' + (hasScore ? 'chính xác' : 'đã xong') + '</span></div>' +
        '</div>' +
        '<img class="cr-img" src="' + moodImage(shown) + '" alt="" onerror="this.style.display=\'none\'"/>' +
        '<p class="cr-roast">' + msg.emoji + ' ' + esc(msg.message) + '</p>' +
        (totalItems ? '<div class="cr-stats">' +
          '<div class="cr-stat"><b style="color:#16a34a">' + correctCount + '</b><span>câu đúng</span></div>' +
          '<div class="cr-stat"><b>' + totalItems + '</b><span>tổng câu</span></div>' +
          (hasScore ? '<div class="cr-stat"><b style="color:' + col + '">' + overall + '%</b><span>độ chính xác</span></div>' : '') +
        '</div>' : '') +
        (listRows ? '<div class="cr-list">' + listRows + '</div>' : '') +
        '<div class="cr-btns">' +
          '<button id="cr-retry">Làm lại buổi này</button>' +
          '<button class="cr-primary" id="cr-done">' + esc(opts.doneLabel || 'Về khoá học') + '</button>' +
        '</div>' +
      '</div>';

    // animate the ring + number after paint
    var fg = mount.querySelector('.cr-ring-fg');
    var num = mount.querySelector('#cr-num');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (fg) fg.style.strokeDashoffset = (C - (shown / 100) * C).toFixed(1);
        if (hasScore && num) countUp(num, overall);
      });
    });

    // Lulu reads the roast out in a speech bubble (shared/playful.js) — the
    // plain paragraph stays when the mascot isn't on the page.
    var roast = mount.querySelector('.cr-roast');
    if (roast && window.Mascot && window.Mascot.react) {
      var lulu = document.createElement('div');
      lulu.className = 'cr-lulu';
      roast.parentNode.replaceChild(lulu, roast);
      window.Mascot.react(lulu, { pct: shown, text: msg.message, size: 84 });
    }

    if (hasScore && overall >= 90) setTimeout(function () { confetti(90); }, 500);
    else if (!hasScore) setTimeout(function () { confetti(50); }, 400);

    var rb = mount.querySelector('#cr-retry');
    var db = mount.querySelector('#cr-done');
    if (rb) rb.addEventListener('click', function () { if (opts.onRetry) opts.onRetry(); });
    if (db) db.addEventListener('click', function () { if (opts.onDone) opts.onDone(); });
  }

  CourseResult = { renderLessonComplete: renderLessonComplete };
})();

// ════════════════════════════════════════════════════════════════════════
//  "Lịch sử luyện tập" — WT1History
// ════════════════════════════════════════════════════════════════════════
/**
 * WT1History — "Lịch sử luyện tập" for the three "Khoá học"
 * pages built on the WT1 stack (writing-task1.html, writing-task2-course.html,
 * speaking-course.html). One modal, two lists + a detail view:
 *
 *   WT1History.init({ api: pageApiFn, courseCode: 'IELTS-SPEAKING' })
 *   WT1History.openCourse()                 // every attempt in the course
 *   WT1History.openExercise(code, title)    // attempts at one exercise
 *
 * Clicking a row opens the full saved attempt (GET /wt1/attempt/:id →
 * `review`, built by wt1Service.buildReview): the student's answers with
 * right/wrong + answer key, or their writing / spoken transcript with the
 * AI or rubric feedback. Attempts are kept 3 months (WT1Submission TTL).
 * The admin panel renders the same `review` shape (Wt1ReviewModal.jsx).
 */
(function () {
  'use strict';

  var CSS = [
    '.wh-modal{position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px}',
    '.wh-modal.wh-hidden{display:none}',
    '.wh-box{background:var(--surface,#fff);color:var(--text,#111827);border-radius:14px;max-width:640px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden}',
    '.wh-head{display:flex;align-items:center;gap:8px;padding:14px 18px;border-bottom:1px solid var(--border,#e5e7eb)}',
    '.wh-head h3{margin:0;font-size:15px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.wh-ib{border:none;background:none;color:var(--text3,#9ca3af);cursor:pointer;font-size:16px;padding:4px 6px}',
    '.wh-ib:hover{color:var(--text,#111827)}',
    '.wh-body{overflow-y:auto;padding:8px 18px 18px}',
    '.wh-note{font-size:11.5px;color:var(--text3,#9ca3af);padding:8px 0 4px}',
    '.wh-row{display:block;width:100%;text-align:left;background:none;border:none;border-top:1px dashed var(--border,#eef2f7);padding:10px 4px;cursor:pointer;color:inherit;font:inherit}',
    '.wh-row:first-of-type{border-top:none}',
    '.wh-row:hover{background:var(--surface2,#f8fafc)}',
    '.wh-row-top{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px}',
    '.wh-row-t{font-weight:700;min-width:0}',
    '.wh-row-s{font-weight:800;color:#0ea5e9;white-space:nowrap}',
    '.wh-row-m{font-size:11.5px;color:var(--text3,#9ca3af);margin-top:2px}',
    '.wh-empty{text-align:center;color:var(--text3,#9ca3af);font-size:13px;padding:24px 0}',
    '.wh-more{display:block;margin:12px auto 0;border:1px solid var(--border,#e5e7eb);background:var(--surface2,#f3f4f6);color:inherit;border-radius:8px;padding:6px 14px;font-size:12.5px;font-weight:600;cursor:pointer}',
    '.wh-sum{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;font-size:12.5px;color:var(--text2,#6b7280);padding:10px 0;border-bottom:1px solid var(--border,#eef2f7)}',
    '.wh-sum b{color:var(--text,#111827)}',
    '.wh-big{font-size:18px;font-weight:800;color:#0ea5e9}',
    '.wh-instr{font-size:12.5px;color:var(--text2,#6b7280);margin:10px 0 4px;line-height:1.6;white-space:pre-wrap}',
    '.wh-item{padding:10px 12px;border:1px solid var(--border,#e5e7eb);border-left:4px solid #22c55e;border-radius:10px;margin-top:8px;font-size:13px;line-height:1.55}',
    '.wh-item.bad{border-left-color:#ef4444}',
    '.wh-q{font-weight:600;margin-bottom:4px;white-space:pre-wrap}',
    '.wh-a{color:#16a34a}.wh-item.bad .wh-a{color:#dc2626}',
    '.wh-k{color:#16a34a;margin-top:2px}',
    '.wh-x{color:var(--text2,#6b7280);font-size:12px;margin-top:4px;white-space:pre-wrap}',
    '.wh-sec{margin-top:12px}',
    '.wh-h{font-size:11.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--text3,#9ca3af);margin-bottom:4px}',
    '.wh-text{white-space:pre-wrap;background:var(--surface2,#f8fafc);border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:10px 12px;font-size:13px;line-height:1.7}',
    '.wh-bars{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px 12px}',
    '.wh-bar{display:flex;justify-content:space-between;font-size:12.5px;border-bottom:1px dotted var(--border,#e5e7eb);padding:3px 0}',
    '.wh-bar b{color:#0ea5e9}',
    '.wh-li{font-size:12.5px;margin-top:3px;line-height:1.55}',
    '.wh-chip{display:inline-block;font-size:11.5px;border-radius:999px;padding:2px 8px;margin:2px 4px 2px 0;background:#dcfce7;color:#166534}',
    '.wh-chip.miss{background:#fee2e2;color:#991b1b}',
    '.wh-wait{background:rgba(59,130,246,.08);border:1px solid #93c5fd;color:var(--text1,#1e3a8a);border-radius:10px;padding:8px 12px;font-size:12.5px;line-height:1.55;margin-top:10px}',
    '.wh-warn{background:#fef3c7;border:1px solid #fcd34d;color:#92400e;border-radius:10px;padding:8px 12px;font-size:12.5px;margin-top:10px}',
    '.wh-sub{border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:10px 12px;margin-top:8px}',
    'details.wh-det summary{cursor:pointer;font-size:12.5px;font-weight:700;color:#0ea5e9}',
    '.wh-teacher{border:1px solid #6ee7b7;background:rgba(16,185,129,.09);border-radius:12px;padding:10px 12px;margin-top:10px}',
    '.wh-teacher-h{font-size:13.5px;font-weight:800;color:#059669}',
    '.wh-teacher-note{font-size:13px;line-height:1.6;white-space:pre-wrap;margin-top:6px}',
    '.wh-teacher-m{font-size:11.5px;color:var(--text3,#9ca3af);margin-top:6px}',
    '.wh-gv{color:#059669;font-weight:700}',
    // ── course pages: exercise layout + passage split ──
    '#app.ce-wide{max-width:1240px}',
    '.ce-ex-layout{}',
    '.ce-ex-main{min-width:0}',
    '.ceh-h{display:flex;align-items:center;gap:6px;font-size:13.5px;font-weight:800;color:var(--text,#111827)}',
    '.ceh-h i{color:#0ea5e9}',
    '.ceh-sub{font-size:11.5px;color:var(--text3,#9ca3af);margin:2px 0 8px;line-height:1.45;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
    '.ceh-row{display:block;width:100%;text-align:left;background:var(--surface2,#f8fafc);border:1px solid var(--border,#eef2f7);border-radius:10px;padding:8px 10px;margin-top:6px;cursor:pointer;color:inherit;font:inherit;transition:border-color .15s,background .15s}',
    '.ceh-row:hover{border-color:#0ea5e9;background:rgba(14,165,233,.06)}',
    '.ceh-row-top{display:flex;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:700}',
    '.ceh-row-s{color:#0ea5e9;font-weight:800;white-space:nowrap}',
    '.ceh-row-m{font-size:11px;color:var(--text3,#9ca3af);margin-top:2px}',
    '.ceh-gv{color:#059669;font-weight:700}',
    '.ceh-empty{font-size:12px;color:var(--text3,#9ca3af);padding:10px 0 4px;line-height:1.5}',
    '.ceh-all{display:block;width:100%;margin-top:10px;border:1px dashed var(--border,#d1d5db);background:none;color:#0ea5e9;border-radius:10px;padding:7px 8px;font-size:12px;font-weight:700;cursor:pointer}',
    '.ceh-all:hover{border-color:#0ea5e9}',
    '.ce-topbar-l{display:inline-flex;align-items:center;gap:8px}',
    '.ce-backrow{padding:14px 20px 0}',
    // ── two-pane shell: course outline (left) + current screen (right) ──
    '#app.ce-has-side{max-width:1440px;--ce-top:calc(var(--nav-height,64px) + var(--expiry-banner-height,0px));--ce-stick:var(--ce-top)}',
    '.ce-shell{display:flex;align-items:flex-start;gap:18px}',
    '.ce-col{flex:1;min-width:0}',
    '.ce-main{min-width:0}',
    '.ce-main[data-view=overview],.ce-main[data-view=lesson],.ce-main[data-view=loading],.ce-main[data-view=done]{max-width:1000px}',
    '.ce-main.t1-view-anim{animation:t1ViewIn .22s cubic-bezier(.4,0,.2,1) both}',
    '.ce-side{position:sticky;top:calc(var(--ce-top) + 10px);margin-top:10px;width:300px;flex:none;height:calc(100vh - var(--ce-top) - 20px);display:flex;flex-direction:column;background:var(--surface,#fff);border:2px solid var(--cx-ink,#1d1a16);border-radius:18px;box-shadow:3px 3px 0 var(--cx-ink,#1d1a16);overflow:hidden;z-index:30}',
    '.ce-side-top{position:relative;padding:12px 46px 12px 14px;border-bottom:2px dashed var(--border,#e5e7eb);flex:none}',
    '.ce-side-home{display:block;width:100%;text-align:left;background:none;border:0;padding:0;cursor:pointer;color:inherit;font:inherit}',
    '.ce-side-title{display:block;font:900 15px/1.3 var(--pf-head,inherit)}',
    '.ce-side-home:hover .ce-side-title,.ce-side-home.is-active .ce-side-title{color:var(--cx-accent)}',
    '.ce-side-sub{display:block;font-size:11.5px;font-weight:700;color:var(--text3,#6b7280);margin-top:2px}',
    '.ce-side-prog{height:6px;border-radius:99px;background:var(--surface2,#eef2f7);margin-top:8px;overflow:hidden}',
    '.ce-side-prog>span{display:block;height:100%;background:var(--pf-leaf,#2f9e5b);border-radius:99px;transition:width .5s}',
    '.ce-side-x{position:absolute;top:10px;right:8px;width:30px;height:30px;border-radius:9px;border:1.5px solid var(--border,#e5e7eb);background:var(--surface,#fff);color:var(--text2,#4b5563);cursor:pointer;display:grid;place-items:center;font-size:12px}',
    '.ce-side-x:hover{border-color:var(--cx-accent);color:var(--cx-accent)}',
    '.ce-side-list{flex:1;overflow-y:auto;padding:6px 6px 96px;scrollbar-width:thin;overscroll-behavior:contain}',
    '.ce-sm{margin-top:2px}',
    '.ce-sm-h{display:flex;align-items:center;gap:8px;width:100%;text-align:left;background:none;border:0;border-radius:10px;padding:8px;cursor:pointer;color:inherit;font:inherit}',
    '.ce-sm-h:hover{background:var(--surface2,#f4f5f7)}',
    '.ce-sm-hb{flex:1;min-width:0}',
    '.ce-sm-en{display:block;font-size:10px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--text3,#9ca3af);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ce-sm-t{display:block;font-size:13.5px;font-weight:800;line-height:1.3}',
    '.ce-sm.has-active .ce-sm-t{color:var(--cx-accent)}',
    '.ce-sm-c{flex:none;font-size:11px;font-weight:800;color:var(--text3,#6b7280);background:var(--surface2,#f3f4f6);border-radius:99px;padding:2px 7px}',
    '.ce-sm-caret{flex:none;font-size:11px;color:var(--text3,#9ca3af);transition:transform .2s}',
    '.ce-sm.is-open .ce-sm-caret{transform:rotate(180deg)}',
    '.ce-sm-body{list-style:none;margin:0;padding:0 0 4px;display:none}',
    '.ce-sm.is-open .ce-sm-body{display:block}',
    '.ce-sl-li{list-style:none;margin:0;padding:0}',
    '.ce-sl{position:relative;display:flex;align-items:flex-start;gap:9px;width:100%;text-align:left;background:none;border:0;border-radius:10px;padding:7px 8px;cursor:pointer;color:inherit;font:inherit}',
    '.ce-sl:hover{background:var(--surface2,#f4f5f7)}',
    '.ce-sl.is-active{background:var(--cx-accent-soft,#e0f2fe)}',
    '.ce-sl.is-active::before{content:"";position:absolute;left:0;top:7px;bottom:7px;width:4px;border-radius:4px;background:var(--cx-accent)}',
    '.ce-sl.is-locked{opacity:.55}',
    '.ce-sl-ic{flex:none;width:24px;height:24px;margin-top:1px;border-radius:50%;display:grid;place-items:center;font-size:11px;font-weight:900;border:1.5px solid var(--border,#d1d5db);background:var(--surface,#fff);color:var(--text2,#4b5563)}',
    '.ce-sl.is-done .ce-sl-ic{background:#b9f0c9;border-color:#2f9e5b;color:#14532d}',
    '.ce-sl.is-next .ce-sl-ic{background:var(--pf-sun,#ffd23f);border-color:var(--cx-ink,#1d1a16);color:#1d1a16}',
    '.ce-sl-b{flex:1;min-width:0}',
    '.ce-sl-t{display:block;font-size:13px;font-weight:700;line-height:1.35}',
    '.ce-sl.is-active .ce-sl-t{font-weight:800}',
    '.ce-sl-t .t1-tag{font-size:10px}',
    '.ce-sl-m{display:block;font-size:11px;color:var(--text3,#6b7280);margin-top:2px}',
    '.ce-sl-m b{color:#b45309}',
    '.ce-ss{list-style:none;margin:2px 0 8px 19px;padding:0 0 0 10px;border-left:2px solid var(--cx-accent-soft,#e0f2fe)}',
    '.ce-ss li{list-style:none;margin:0;padding:0}',
    '.ce-st{display:flex;align-items:flex-start;gap:7px;width:100%;text-align:left;background:none;border:0;border-radius:8px;padding:5px 6px;cursor:pointer;color:var(--text2,#4b5563);font:inherit;font-size:12.5px;line-height:1.35;text-decoration:none}',
    '.ce-st:hover{background:var(--surface2,#f4f5f7);color:var(--text,#111827)}',
    '.ce-st.is-cur{background:var(--pf-sun,#ffd23f);color:#1d1a16;font-weight:800}',
    '.ce-st-ic{flex:none;min-width:18px;height:18px;padding:0 3px;border-radius:99px;display:grid;place-items:center;font-size:10px;font-weight:800;background:var(--surface2,#eef2f7);color:var(--text3,#6b7280)}',
    '.ce-st.is-done .ce-st-ic{background:#2f9e5b;color:#fff}',
    '.ce-st.is-task .ce-st-ic{background:#e0e7ff;color:#4338ca}',
    '.ce-st.is-task.is-done .ce-st-ic{background:#2f9e5b;color:#fff}',
    '.ce-st-t{flex:1;min-width:0}',
    '.ce-st-ext{flex:none;font-size:10px;margin-top:3px;opacity:.55}',
    '[data-theme=dark] .ce-st.is-task .ce-st-ic{background:#1e1b4b;color:#c7d2fe}',
    // the "Mục lục" bar: phones (drawer) and a collapsed sidebar
    '.ce-mbar{display:none;position:sticky;top:calc(var(--ce-top) + 6px);z-index:25;width:100%;align-items:center;gap:8px;padding:9px 12px;margin:6px 0 4px;background:var(--surface,#fff);border:2px solid var(--cx-ink,#1d1a16);border-radius:12px;font:inherit;font-size:13px;font-weight:800;color:var(--text,#111827);cursor:pointer;text-align:left;box-shadow:2px 2px 0 var(--cx-ink,#1d1a16)}',
    '.ce-mbar i{color:var(--cx-accent)}',
    '.ce-mbar-s{flex:1;min-width:0;font-weight:600;color:var(--text3,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ce-mbar-s:not(:empty)::before{content:"· "}',
    '.ce-side-scrim{display:none}',
    '#app.ce-side-collapsed{--ce-stick:calc(var(--ce-top) + 54px)}',
    '#app.ce-side-collapsed .ce-side{display:none}',
    '#app.ce-side-collapsed .ce-mbar{display:flex}',
    // overview: unit cards next to the outline; the full list on phones
    '.ce-ov-mods{display:none}',
    '#app.ce-side-collapsed .ce-ov-mods{display:block}',
    '#app.ce-side-collapsed .ce-ov-units{display:none}',
    '.ce-ov-units{margin:4px 20px 0}',
    '.ce-ov-units .cx-mod-tools{margin:0 2px 10px}',
    '.ce-ov-hint{font-size:12px;font-weight:700;color:var(--text3,#6b7280)}',
    '.ce-units{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}',
    '.ce-unit{display:flex;flex-direction:column;gap:6px;text-align:left;padding:14px 16px;border:2.5px solid var(--cx-ink,#1d1a16);border-radius:16px;background:var(--surface,#fff);box-shadow:3px 3px 0 var(--cx-ink,#1d1a16);cursor:pointer;color:inherit;font:inherit;transition:transform .15s,box-shadow .15s}',
    '.ce-unit:hover{transform:translate(-1px,-2px);box-shadow:5px 5px 0 var(--cx-ink,#1d1a16)}',
    '.ce-unit:disabled{cursor:default;opacity:.6;transform:none}',
    '.ce-unit.is-now{background:#fff8db}',
    '[data-theme=dark] .ce-unit.is-now{background:rgba(255,210,63,.08)}',
    '.ce-unit-en{font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--text3,#9ca3af)}',
    '.ce-unit-t{font:900 15.5px/1.3 var(--pf-head,inherit)}',
    '.ce-unit-p{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text2,#4b5563)}',
    '.ce-unit-p .cx-mod-bar{flex:1;width:auto}',
    '.ce-unit-go{margin-top:auto;padding-top:4px;font-size:12.5px;font-weight:800;color:var(--cx-accent)}',
    // loading skeleton (only the right pane waits — the outline stays)
    '.ce-skel{padding:14px 20px;display:flex;flex-direction:column;gap:12px}',
    '.ce-skel-b{border-radius:14px;background:linear-gradient(90deg,var(--surface2,#eceef2) 25%,var(--surface,#f8f9fb) 50%,var(--surface2,#eceef2) 75%);background-size:200% 100%;animation:ceSk 1.2s linear infinite}',
    '@keyframes ceSk{from{background-position:200% 0}to{background-position:-200% 0}}',
    // drag & drop: the word bank stays in sight under the menu bar while
    // the blanks scroll (it used to stick at top:8px — under the fixed menu)
    '.ce-main .t1-gap-pool,.ce-main .t1-cat-pool{position:sticky;top:calc(var(--ce-stick) + 8px);z-index:6;max-height:40vh;overflow-y:auto;background:var(--surface,#fff);box-shadow:0 8px 18px rgba(0,0,0,.10)}',
    '.ce-main .t1-match-pool{top:calc(var(--ce-stick) + 8px);max-height:calc(100vh - var(--ce-stick) - 24px);overflow-y:auto;z-index:6}',
    '.t1-chip.is-picked{outline:3px solid var(--cx-accent,#0ea5e9);outline-offset:2px;transform:translateY(-2px);box-shadow:0 6px 14px rgba(0,0,0,.15)}',
    '.t1-drop.can-drop{border-color:var(--cx-accent,#0ea5e9);background:var(--cx-accent-soft,#f0f9ff);cursor:pointer}',
    '.can-drop{cursor:pointer}',
    // ✍️ rewrite gate for full essays (lock card / rewrite form)
    '.ce-rw-lock{text-align:center;padding:10px 4px}',
    '.ce-rw-ic{font-size:34px;line-height:1}',
    '.ce-rw-t{font-weight:900;font-size:16px;margin-top:6px}',
    '.ce-rw-lock p{font-size:13.5px;line-height:1.65;color:var(--text2,#4b5563);margin:8px auto 12px;max-width:560px}',
    '.ce-rw-list{display:flex;flex-direction:column;gap:8px;max-width:560px;margin:0 auto}',
    '.ce-rw-go{display:grid;grid-template-columns:1fr auto;gap:2px 10px;align-items:center;text-align:left;padding:10px 14px;border:1.5px solid #f59e0b;border-radius:12px;background:rgba(245,158,11,.08);color:inherit;cursor:pointer;font:inherit}',
    '.ce-rw-go:hover{background:rgba(245,158,11,.16)}',
    '.ce-rw-go-t{font-weight:800;font-size:13.5px}',
    '.ce-rw-go-m{grid-column:1;font-size:12px;color:var(--text3,#6b7280)}',
    '.ce-rw-go-b{grid-column:2;grid-row:1/span 2;font-weight:800;font-size:12.5px;color:#b45309;white-space:nowrap}',
    '.ce-rw-banner{border:1.5px solid #f59e0b;background:rgba(245,158,11,.09);border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.6;margin-bottom:10px}',
    '.ce-rw-banner>b{display:block;font-size:14.5px;margin-bottom:2px}',
    '.ce-rw-old{border:1px solid var(--border,#e5e7eb);border-radius:12px;padding:8px 12px;margin-bottom:12px;background:var(--surface,#fff)}',
    '.ce-rw-old>summary{cursor:pointer;font-weight:800;font-size:13.5px}',
    '.ce-rw-review{max-height:60vh;overflow-y:auto;margin-top:6px}',
    '.ce-rw-next{text-align:center;font-size:13.5px;margin-top:12px;padding:8px 10px;border-radius:10px;background:var(--surface2,#f3f4f6)}',
    '@media (max-width:1023px){' +
      '#app.ce-has-side{--ce-stick:calc(var(--ce-top) + 54px)}' +
      '.ce-shell{display:block}' +
      '.ce-mbar{display:flex}' +
      '.ce-side,#app.ce-side-collapsed .ce-side{display:flex;position:fixed;top:var(--ce-top);left:0;bottom:0;height:auto;width:min(340px,88vw);margin:0;border-radius:0 18px 18px 0;transform:translateX(-105%);transition:transform .25s ease;z-index:1002;box-shadow:6px 0 24px rgba(0,0,0,.2)}' +
      '#app.ce-side-open .ce-side{transform:none}' +
      '.ce-side-scrim{display:block;position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:1001;opacity:0;pointer-events:none;transition:opacity .2s}' +
      '#app.ce-side-open .ce-side-scrim{opacity:1;pointer-events:auto}' +
      '.ce-ov-mods,#app.ce-side-collapsed .ce-ov-mods{display:block}.ce-ov-units{display:none}' +
      '.ce-main[data-view]{max-width:none}' +
    '}',
    '@media (max-width:640px){.ce-main .t1-match-pool{position:sticky;top:auto;bottom:8px;max-height:36vh;box-shadow:0 -6px 18px rgba(0,0,0,.12)}.ce-main .t1-gap-pool,.ce-main .t1-cat-pool{max-height:32vh}}',
    '@media (prefers-reduced-motion:reduce){.ce-main.t1-view-anim,.ce-skel-b{animation:none}.ce-side,.ce-side-scrim{transition:none}}',
    // passage 50/50 split
    '.ce-pass-split{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;margin-top:8px}',
    '.ce-pass-left{position:sticky;top:calc(var(--ce-stick,var(--nav-height,64px)) + 12px);max-height:calc(100vh - var(--ce-stick,var(--nav-height,64px)) - 24px);overflow-y:auto;background:var(--surface,#fff);border:1px solid var(--border,#e5e7eb);border-radius:14px;padding:16px}',
    '.ce-pass-right{min-width:0}',
    // passage page: several exercises on one text (renderPassagePage)
    '.ce-ptabs{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px;padding-bottom:8px;border-bottom:1px solid var(--border,#e5e7eb)}',
    '.ce-ptab{font:inherit;font-size:12.5px;font-weight:700;padding:5px 12px;border-radius:999px;border:1.5px solid var(--border,#e5e7eb);background:var(--surface,#fff);color:var(--text2,#4b5563);cursor:pointer}',
    '.ce-ptab.on{background:#0ea5e9;border-color:#0ea5e9;color:#fff}',
    '[data-theme=dark] .ce-ptab{background:#1f2937;color:#d1d5db;border-color:#374151}',
    '[data-theme=dark] .ce-ptab.on{background:#0284c7;border-color:#0284c7;color:#fff}',
    '.ce-grp-ex{margin-bottom:16px}',
    '.ce-grp-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0 6px}',
    '.ce-grp-n{flex:none;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#fff;background:#0ea5e9;border-radius:6px;padding:2px 8px}',
    '.ce-grp-t{flex:1;min-width:0;font-weight:800;font-size:15px;color:var(--text,#111827)}',
    '.ce-grp-instr{margin:0 0 8px}',
    '.ce-grp-fb{margin-top:8px}',
    '.ce-grp-score{font-weight:800;font-size:14px;margin-bottom:6px}',
    '.ce-grp-submit{position:sticky;bottom:12px;z-index:4;box-shadow:0 6px 18px rgba(0,0,0,.18)}',
    // passage toolbar
    '.ce-pass-toolbar{display:flex;align-items:center;gap:6px;margin-bottom:8px}',
    '.ce-tool-btn{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;padding:4px 10px;border-radius:7px;border:1.5px solid var(--border,#e5e7eb);background:var(--surface,#fff);color:var(--text2,#374151);cursor:pointer;transition:background .15s,border-color .15s}',
    '.ce-tool-btn:hover{background:var(--surface2,#f3f4f6)}',
    '.ce-tool-btn.active{background:#fef9c3;border-color:#fbbf24;color:#92400e}',
    '[data-theme=dark] .ce-tool-btn{background:var(--surface,#1f2937);color:var(--text,#f9fafb)}',
    '[data-theme=dark] .ce-tool-btn:hover{background:#374151}',
    '[data-theme=dark] .ce-tool-btn.active{background:#451a03;border-color:#d97706;color:#fef3c7}',
    // every exercise screen: tools row under the task card
    '.ce-tools{flex-wrap:wrap;margin:8px 0 2px}',
    '.ce-tool-hint{font-size:12px;color:var(--text3,#9ca3af);line-height:1.4}',
    '.ce-hl-on .ce-tool-hint{color:#92400e;font-weight:600}',
    '[data-theme=dark] .ce-hl-on .ce-tool-hint{color:#fcd34d}',
    '.ce-hl-on .ce-ex-main{cursor:crosshair}',
    '.ce-hl-on .ce-ex-main .t1-chip,.ce-hl-on .ce-ex-main button,.ce-hl-on .ce-ex-main input,.ce-hl-on .ce-ex-main .t1-mc{cursor:pointer}',
    // the passage column scrolls itself — no second scrollbar inside it
    '.ce-pass-left .t1-passage{max-height:none;overflow:visible;padding-right:0}',
    // the book's own marks: highlighted words / underlined words
    '.bk-hl{background:#e4f5b8;color:inherit;border-radius:3px;padding:0 2px;box-shadow:inset 0 -2px 0 #a3c94a}',
    '[data-theme=dark] .bk-hl{background:#3f4f17;color:#ecfccb;box-shadow:inset 0 -2px 0 #84cc16}',
    '.bk-u{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px}',
    // highlight spans (shared with reading/listening)
    '.hl{background:#fbbf24;border-radius:2px;cursor:pointer;padding:0 1px;color:inherit}',
    '.hl:hover{background:#f59e0b}',
    '.hl-green{background:#4ade80}.hl-green:hover{background:#22c55e}',
    '.hl-purple{background:#c084fc}.hl-purple:hover{background:#a855f7}',
    '.hl-pink{background:#f472b6}.hl-pink:hover{background:#ec4899}',
    '.hl-orange{background:#fb923c}.hl-orange:hover{background:#f97316}',
    '[data-theme=dark] .hl{background:#854d0e;color:#fef9c3}',
    '[data-theme=dark] .hl:hover{background:#713f12}',
    // translate popup
    '.ce-tr-popup{position:fixed;z-index:3100;width:320px;background:var(--surface,#fff);border:1px solid var(--border,#e5e7eb);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:12px 14px;display:none}',
    '.ce-tr-popup.show{display:block}',
    '.ce-tr-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}',
    '.ce-tr-lang{font-size:12px;font-weight:600;color:#0ea5e9}',
    '.ce-tr-close{background:none;border:none;cursor:pointer;color:var(--text3,#9ca3af);font-size:14px;padding:2px 4px}',
    '.ce-tr-src{font-size:13px;color:var(--text2,#4b5563);margin-bottom:6px;border-bottom:1px solid var(--border,#e5e7eb);padding-bottom:6px}',
    '.ce-tr-result{font-size:14px;color:var(--text,#111827);font-weight:500}',
    '.ce-tr-loading{color:#9ca3af;font-style:italic}',
    '[data-theme=dark] .ce-tr-popup{background:#1f2937;border-color:#374151}',
    '@media (max-width:768px){.ce-pass-split{display:block}.ce-pass-left{position:static;max-height:none;margin-bottom:12px}}',
    '@media (max-width:520px){.ce-topbar-l .ce-lbl{display:none}.ce-topbar-l{gap:6px}}',
  ].join('\n');

  var SCORE_LABELS = {
    taskAchievement: 'Task Achievement', coherence: 'Coherence & Cohesion', lexical: 'Lexical Resource', grammar: 'Grammar',
    fluency: 'Fluency & Coherence', vocabulary: 'Lexical Resource', pronunciation: 'Pronunciation',
  };

  var cfg = { api: null, courseCode: '' };
  var st = { mode: null, exCode: '', exTitle: '', rows: [], skip: 0, hasMore: false };
  var modal, titleEl, bodyEl, backBtn;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtDate(d) {
    try { return new Date(d).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  }
  function num(n) { return (n == null || isNaN(n)) ? '–' : (Math.round(Number(n) * 10) / 10); }
  function scoreText(r) {
    if (r.awaitingTeacher) return '⏳ Chờ GV chấm';
    if (r.band != null) return 'Band ' + num(r.band);
    if (r.correctCount != null && r.maxScore != null) return r.correctCount + '/' + r.maxScore + ' câu';
    if (r.score != null) return r.score + '%';
    return r.status === 'graded' ? 'Đã chấm' : 'Đã nộp';
  }

  var styled = false;
  function ensureStyle() {
    if (styled) return;
    styled = true;
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  function ensureDom() {
    if (modal) return;
    ensureStyle();
    modal = document.createElement('div');
    modal.className = 'wh-modal wh-hidden';
    modal.innerHTML = '<div class="wh-box" role="dialog" aria-modal="true" aria-labelledby="wh-title">' +
      '<div class="wh-head"><button class="wh-ib" id="wh-back" title="Quay lại" aria-label="Quay lại"><i class="fas fa-arrow-left"></i></button>' +
      '<h3 id="wh-title"></h3><button class="wh-ib" id="wh-close" title="Đóng" aria-label="Đóng"><i class="fas fa-times"></i></button></div>' +
      '<div class="wh-body" id="wh-body"></div></div>';
    document.body.appendChild(modal);
    titleEl = modal.querySelector('#wh-title');
    bodyEl = modal.querySelector('#wh-body');
    backBtn = modal.querySelector('#wh-back');
    backBtn.style.display = 'none';
    modal.querySelector('#wh-close').addEventListener('click', close);
    backBtn.addEventListener('click', function () { renderList(); });
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.classList.contains('wh-hidden')) close(); });
  }
  function open() { ensureDom(); modal.classList.remove('wh-hidden'); }
  function close() { if (modal) modal.classList.add('wh-hidden'); }
  function loading() { bodyEl.innerHTML = '<div class="wh-empty"><i class="fas fa-spinner fa-spin"></i> Đang tải...</div>'; }

  // ── lists ──────────────────────────────────────────────────────────
  async function openCourse() {
    open();
    st = { mode: 'course', rows: [], skip: 0, hasMore: false };
    loading();
    await loadMore();
  }
  async function openExercise(code, title) {
    open();
    st = { mode: 'exercise', exCode: code, exTitle: title || '', rows: [], skip: 0, hasMore: false };
    loading();
    try {
      var d = await cfg.api('/wt1/exercise/' + encodeURIComponent(code) + '/history');
      st.rows = d.history || [];
      renderList();
    } catch (e) { renderList('Không tải được lịch sử.'); }
  }
  async function loadMore() {
    try {
      var d = await cfg.api('/wt1/history?course=' + encodeURIComponent(cfg.courseCode) + '&limit=50&skip=' + st.skip);
      st.rows = st.rows.concat(d.rows || []);
      st.skip = st.rows.length;
      st.hasMore = !!d.hasMore;
      renderList();
    } catch (e) { renderList('Không tải được lịch sử.'); }
  }

  function renderList(err) {
    backBtn.style.display = 'none';
    titleEl.innerHTML = '<i class="fas fa-history"></i> ' + (st.mode === 'exercise' && st.exTitle ? 'Lịch sử — ' + esc(st.exTitle) : 'Lịch sử luyện tập');
    var note = '<div class="wh-note">Bấm vào một lượt để xem lại bài làm. Lịch sử được lưu 3 tháng, sau đó tự động xoá.</div>';
    if (err) { bodyEl.innerHTML = '<div class="wh-empty">' + esc(err) + '</div>'; return; }
    if (!st.rows.length) {
      bodyEl.innerHTML = '<div class="wh-empty">' + (st.mode === 'exercise' ? 'Bạn chưa làm bài này lần nào.' : 'Bạn chưa làm bài nào trong khoá học này (3 tháng gần nhất).') + '</div>';
      return;
    }
    bodyEl.innerHTML = note + st.rows.map(function (r, i) {
      var title = st.mode === 'course' ? esc(r.exerciseTitle) : 'Lượt ' + r.attempt;
      var meta = st.mode === 'course'
        ? esc(r.lessonTitle) + ' · lượt ' + r.attempt + ' · ' + fmtDate(r.createdAt)
        : fmtDate(r.createdAt);
      return '<button class="wh-row" data-i="' + i + '"><div class="wh-row-top"><span class="wh-row-t">' + title + '</span>' +
        '<span class="wh-row-s">' + esc(scoreText(r)) + '</span></div><div class="wh-row-m">' + meta +
        (r.teacherReviewed ? ' · <span class="wh-gv">💬 Giáo viên đã chấm' + (r.teacherBand != null ? ' (Band ' + num(r.teacherBand) + ')' : '') + '</span>' : '') +
        (r.rewritten ? ' · <span class="wh-gv">✍️ Đã viết lại</span>' : '') +
        '</div></button>';
    }).join('') + (st.hasMore ? '<button class="wh-more" id="wh-more">Tải thêm</button>' : '');
    bodyEl.querySelectorAll('.wh-row').forEach(function (b) {
      b.addEventListener('click', function () { openAttempt(st.rows[+b.dataset.i].id); });
    });
    var more = bodyEl.querySelector('#wh-more');
    if (more) more.addEventListener('click', function () { more.disabled = true; more.textContent = 'Đang tải...'; loadMore(); });
  }

  // ── history column beside the exercise (course-engine exercise view) ──
  // Lists this exercise's attempts; a row opens that attempt in the modal
  // (its ← goes to the exercise's list). Re-rendered on every exercise
  // render and refreshed after each submit (refreshSide).
  var side = { host: null, code: '', title: '', rows: [], seq: 0 };
  function mountSide(host, code, title) {
    ensureStyle();
    side.host = host; side.code = code; side.title = title || ''; side.rows = [];
    if (!host) return;
    host.innerHTML = sideHead() + '<div class="ceh-empty"><i class="fas fa-spinner fa-spin"></i> Đang tải...</div>';
    loadSide();
  }
  function refreshSide() { if (side.host && document.body.contains(side.host)) loadSide(); }
  function sideHead() {
    return '<div class="ceh-h"><i class="fas fa-history"></i> Lịch sử làm bài</div>' +
      (side.title ? '<div class="ceh-sub" title="' + esc(side.title) + '">' + esc(side.title) + '</div>' : '');
  }
  async function loadSide() {
    var my = ++side.seq, code = side.code;
    var rows = null;
    try {
      var d = await cfg.api('/wt1/exercise/' + encodeURIComponent(code) + '/history');
      rows = d.history || [];
    } catch (e) { rows = null; }
    // a newer mount (next exercise) or a re-render replaced this host
    if (my !== side.seq || !side.host || !document.body.contains(side.host)) return;
    side.rows = rows || [];
    var h = sideHead();
    if (rows === null) h += '<div class="ceh-empty">Không tải được lịch sử.</div>';
    else if (!rows.length) h += '<div class="ceh-empty">Bạn chưa làm bài này lần nào. Làm xong, mỗi lượt sẽ hiện ở đây để xem lại.</div>';
    else {
      h += rows.map(function (r, i) {
        return '<button class="ceh-row" data-i="' + i + '"><div class="ceh-row-top"><span>Lượt ' + esc(r.attempt) + '</span>' +
          '<span class="ceh-row-s">' + esc(scoreText(r)) + '</span></div><div class="ceh-row-m">' + fmtDate(r.createdAt) +
          (r.teacherReviewed ? ' · <span class="ceh-gv">💬 GV đã chấm</span>' : '') +
          (r.rewritten ? ' · <span class="ceh-gv">✍️ Đã viết lại</span>' : '') + '</div></button>';
      }).join('');
    }
    h += '<button class="ceh-all" id="ceh-all"><i class="fas fa-list"></i> Toàn bộ lịch sử khoá học</button>';
    side.host.innerHTML = h;
    side.host.querySelectorAll('.ceh-row').forEach(function (b) {
      b.addEventListener('click', function () {
        var r = side.rows[+b.dataset.i];
        if (!r) return;
        open();
        st = { mode: 'exercise', exCode: side.code, exTitle: side.title, rows: side.rows.slice(), skip: 0, hasMore: false };
        openAttempt(r.id);
      });
    });
    side.host.querySelector('#ceh-all').addEventListener('click', openCourse);
  }

  // ── one attempt ────────────────────────────────────────────────────
  async function openAttempt(id) {
    backBtn.style.display = '';
    loading();
    try {
      var d = await cfg.api('/wt1/attempt/' + encodeURIComponent(id));
      titleEl.textContent = (d.review && d.review.exercise && d.review.exercise.title) || 'Bài làm';
      bodyEl.innerHTML = renderReview(d.review);
      bodyEl.scrollTop = 0;
    } catch (e) {
      bodyEl.innerHTML = '<div class="wh-empty">Không tải được bài làm này.</div>';
    }
  }

  function scoreBars(scores) {
    var keys = Object.keys(scores || {}).filter(function (k) { return scores[k] != null && !(k === 'pronunciation' && !scores[k]); }); // 0 = not assessed (old rows)
    if (!keys.length) return '';
    return '<div class="wh-bars">' + keys.map(function (k) {
      return '<div class="wh-bar"><span>' + esc(SCORE_LABELS[k] || k) + '</span><b>' + num(scores[k]) + '</b></div>';
    }).join('') + '</div>';
  }
  function corrections(list) {
    if (!list || !list.length) return '';
    return '<div class="wh-sec"><div class="wh-h">Sửa lỗi</div>' + list.map(function (c) {
      return '<div class="wh-li">✎ <s style="color:#dc2626">' + esc(c.original) + '</s> → <b style="color:#16a34a">' + esc(c.corrected) + '</b>' +
        (c.note ? ' <span style="color:var(--text3,#9ca3af)">(' + esc(c.note) + ')</span>' : '') + '</div>';
    }).join('') + '</div>';
  }
  function bullets(title, list) {
    if (!list || !list.length) return '';
    return '<div class="wh-sec"><div class="wh-h">' + title + '</div>' + list.map(function (x) { return '<div class="wh-li">• ' + esc(x) + '</div>'; }).join('') + '</div>';
  }
  function structText(x) {
    if (typeof x === 'string') return x;
    if (x && typeof x === 'object') return x.text || x.name || x.label || '';
    return x == null ? '' : String(x);
  }

  function audioEl(src) {
    return src ? '<audio controls preload="metadata" src="' + esc(src) + '" style="width:100%;height:34px;margin-top:6px"></audio>' : '';
  }
  // Teacher's grade + comment (admin review queue) — shown above the AI feedback.
  function teacherBlock(t) {
    if (!t) return '';
    var sc = t.scores || {};
    var keys = Object.keys(sc).filter(function (k) { return sc[k] != null; });
    return '<div class="wh-teacher"><div class="wh-teacher-h">💬 Giáo viên chấm' + (t.band != null ? ' — <b>Band ' + num(t.band) + '</b>' : '') + '</div>' +
      (keys.length ? '<div class="wh-li">' + keys.map(function (k) { return esc(SCORE_LABELS[k] || k) + ': <b>' + num(sc[k]) + '</b>'; }).join(' · ') + '</div>' : '') +
      (t.note ? '<div class="wh-teacher-note">' + esc(t.note) + '</div>' : '') +
      ((t.highlights || []).length && window.SpeechMarks
        ? '<div class="wh-teacher-h" style="font-size:12.5px;margin-top:10px">🖍️ Lỗi & cụm chưa tự nhiên (' + t.highlights.length + ') — tô màu trong bài làm bên dưới</div>' + window.SpeechMarks.listHtml(t.highlights)
        : '') +
      '<div class="wh-teacher-m">' + esc(t.reviewerName || '') + (t.reviewedAt ? ' · ' + fmtDate(t.reviewedAt) : '') + '</div></div>';
  }

  // The student's answer text, with the teacher's highlights painted on it.
  function markedText(text, r) {
    var hs = (r && r.teacher && r.teacher.highlights) || [];
    return hs.length && window.SpeechMarks ? window.SpeechMarks.markHtml(text, hs) : esc(text);
  }

  function renderReview(r) {
    if (!r) return '<div class="wh-empty">Không có dữ liệu.</div>';
    var h = '<div class="wh-sum"><span class="wh-big">' + esc(scoreText(r)) + '</span>' +
      (r.kind === 'objective' && r.score != null && r.correctCount != null ? '<span><b>' + r.score + '%</b></span>' : '') +
      '<span>' + esc(r.lessonTitle) + '</span><span>Lượt <b>' + r.attempt + '</b></span><span>' + fmtDate(r.createdAt) + '</span></div>';
    if (r.exercise && r.exercise.instruction) h += '<div class="wh-instr">' + esc(r.exercise.instruction) + '</div>';
    h += teacherBlock(r.teacher);
    if (r.teacher && (r.teacher.highlights || []).length && window.SpeechMarks) h += window.SpeechMarks.legendHtml(r.teacher.highlights);
    if (r.awaitingTeacher) h += '<div class="wh-wait">⏳ Bài này đang chờ giáo viên xác nhận điểm. Điểm + nhận xét sẽ hiện ở đây (và gửi vào Hộp thư) khi giáo viên chấm xong.</div>';

    if (r.kind === 'objective') {
      if (!(r.items || []).length) return h + '<div class="wh-empty">Bài tập này không còn trong khoá học.</div>';
      return h + r.items.map(function (it, i) {
        return '<div class="wh-item' + (it.correct ? '' : ' bad') + '">' +
          '<div class="wh-q">' + (i + 1) + '. ' + esc(it.prompt) + '</div>' +
          '<div class="wh-a">' + (it.correct ? '✔' : '✗') + ' Bạn trả lời: <b>' + (it.answer ? esc(it.answer) : '<i>(bỏ trống)</i>') + '</b></div>' +
          (!it.correct && it.correctAnswer ? '<div class="wh-k">Đáp án: <b>' + esc(it.correctAnswer) + '</b></div>' : '') +
          (it.explanation ? '<div class="wh-x">💡 ' + esc(it.explanation) + '</div>' : '') +
          '</div>';
      }).join('');
    }

    var isSpk = r.kind === 'speaking';
    if (isSpk && (r.speakingItems || []).length) {
      h += r.speakingItems.map(function (s, i) {
        return '<div class="wh-sub"><div class="wh-q">Câu ' + (i + 1) + ': ' + esc(s.prompt) + '</div>' + audioEl(s.audioUrl) +
          '<div class="wh-text">' + (s.transcript ? markedText(s.transcript, r) : '<i>(không có lời thoại)</i>') + '</div>' +
          '<div class="wh-li" style="margin-top:6px"><b style="color:#0ea5e9">Band ' + num(s.band) + '</b>' + (s.feedbackVi ? ' — ' + esc(s.feedbackVi) : '') + '</div>' +
          corrections(s.corrections) +
          (s.sampleAnswer ? '<details class="wh-det" style="margin-top:6px"><summary>Xem bài mẫu câu này</summary>' +
            '<div class="wh-text" style="margin-top:6px">' + boldText(s.sampleAnswer) + '</div>' +
            (s.sampleNote ? '<div class="wh-li" style="margin-top:4px;white-space:pre-wrap">💡 ' + esc(s.sampleNote) + '</div>' : '') +
            '</details>' : '') + '</div>';
      }).join('');
    } else {
      if ((r.prompts || []).length) h += '<div class="wh-sec"><div class="wh-h">Câu hỏi</div>' + r.prompts.map(function (p) { return '<div class="wh-li" style="white-space:pre-line">• ' + esc(p) + '</div>'; }).join('') + '</div>';
      var resp = (r.responses || []).filter(function (x) { return String(x || '').trim(); });
      h += '<div class="wh-sec"><div class="wh-h">' + (isSpk ? 'Lời thoại của bạn' : 'Bài viết của bạn') + '</div>' + (isSpk ? audioEl(r.audioUrl) : '') +
        (resp.length ? resp.map(function (t, i) {
          return (resp.length > 1 ? '<div class="wh-li" style="font-weight:700;margin-top:6px">Phần ' + (i + 1) + '</div>' : '') + '<div class="wh-text">' + markedText(t, r) + '</div>';
        }).join('') : '<div class="wh-empty">(trống)</div>') + '</div>';
    }

    if (r.ai) {
      h += '<div class="wh-sec"><div class="wh-h">' + (isSpk ? 'AI chấm (trung bình)' : 'AI chấm') + '</div>' + scoreBars(r.ai.scores) + '</div>' +
        (r.ai.feedbackVi ? '<div class="wh-sec"><div class="wh-h">Nhận xét</div><div class="wh-li" style="white-space:pre-wrap">' + esc(r.ai.feedbackVi) + '</div></div>' : '') +
        (isSpk && (r.speakingItems || []).length ? '' : corrections(r.ai.corrections)) +
        bullets('Điểm mạnh', r.ai.strengths) + bullets('Cần cải thiện', r.ai.improvements);
      var used = r.ai.usedStructures || [], miss = r.ai.missingStructures || [];
      if (used.length || miss.length) {
        h += '<div class="wh-sec"><div class="wh-h">Cấu trúc mục tiêu</div>' +
          used.map(function (x) { return '<span class="wh-chip">✓ ' + esc(structText(x)) + '</span>'; }).join('') +
          miss.map(function (x) { return '<span class="wh-chip miss">✗ ' + esc(structText(x)) + '</span>'; }).join('') + '</div>';
      }
    } else if (r.local) {
      if (r.local.aiUnavailable) h += '<div class="wh-warn">Lúc nộp, AI chấm chi tiết đang bận — đây là điểm sơ bộ theo rubric.</div>';
      h += '<div class="wh-sec"><div class="wh-h">Chấm theo rubric</div>' +
        (r.local.feedbackVi ? '<div class="wh-li">' + esc(r.local.feedbackVi) + '</div>' : '') +
        (r.local.checklist || []).map(function (c) {
          var mark = c.ok === true ? '<span style="color:#16a34a">✔</span>' : c.ok === false ? '<span style="color:#dc2626">✗</span>' : '•';
          return '<div class="wh-li">' + mark + ' ' + esc(c.label) + (c.detail ? ' <span style="color:var(--text3,#9ca3af)">(' + esc(c.detail) + ')</span>' : '') + '</div>';
        }).join('') + '</div>';
    }
    if (r.rewrite) {
      var rw = r.rewrite, ra = rw.ai;
      h += '<div class="wh-sec wh-rw"><div class="wh-h">✍️ Bài viết lại · ' + fmtDate(rw.submittedAt) + ' · ' + esc(rw.wordCount) + ' từ' +
        (ra && ra.band != null ? ' · AI chấm Band ' + num(ra.band) : '') + '</div><div class="wh-text">' + esc(rw.text) + '</div>' +
        (ra ? scoreBars(ra.scores) + (ra.feedbackVi ? '<div class="wh-li" style="white-space:pre-wrap;margin-top:6px">' + esc(ra.feedbackVi) + '</div>' : '') + corrections(ra.corrections)
          : (rw.aiUnavailable ? '<div class="wh-li">AI bận lúc nộp — bài viết lại chưa có điểm AI.</div>' : '')) + '</div>';
    }
    // Speaking answers already carry their sample under each question above.
    var perItem = isSpk && (r.speakingItems || []).some(function (s) { return s.sampleAnswer; });
    if (r.sampleAnswer && !perItem) {
      h += '<div class="wh-sec"><details class="wh-det"><summary>Xem bài mẫu</summary><div class="wh-text" style="margin-top:6px">' + boldText(r.sampleAnswer) + '</div></details></div>';
    }
    return h;
  }
  // Sample answers may mark key phrases as **bold**.
  function boldText(s) { return esc(s).replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>').replace(/\*\*/g, ''); }

  WT1History = {
    init: function (o) { cfg.api = o.api; cfg.courseCode = o.courseCode || ''; ensureStyle(); },
    openCourse: openCourse,
    openExercise: openExercise,
    // the course page's rewrite form shows the old essay + feedback with it
    reviewHtml: function (r) { ensureStyle(); return renderReview(r); },
    mountSide: mountSide,
    refreshSide: refreshSide,
    close: close,
  };
})();
