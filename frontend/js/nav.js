/* global toggleDark -- js/theme.js */
/* global toggleWpSound -- js/shared/sound-effects.js */
(function () {
  'use strict';
  // A guest (no-login Entrance Test session) only ever sees the test page —
  // no site nav, no badge polls, no study nudges (the API refuses a guest
  // token for all of those anyway).
  var _navUser = window.AuthService && window.AuthService.getUser ? window.AuthService.getUser() : null;
  var _navLoggedIn = !!(window.AuthService && window.AuthService.isLoggedIn && window.AuthService.isLoggedIn());
  var _onEntrancePage = /^(entrance-test(\.html)?|test-dau-vao)$/.test(location.pathname.split('/').pop());
  // …and a visitor who hasn't typed their name yet on the test page sees the
  // page's own public header (entrance-test.html), not the student nav.
  if ((_navUser && _navUser.role === 'guest') || (!_navLoggedIn && _onEntrancePage)) {
    window.hideTopNav = function () {};
    window.showTopNav = function () {};
    return;
  }
  var API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';
  // Route of the React app (/app/…), '' on every other page.
  function _appRoute() {
    var m = location.pathname.match(/^\/app(\/.*)?$/);
    if (!m) return '';
    return (m[1] || '').replace(/\/+$/, '') || '/dashboard';
  }
  // Inside the app a route change needs no page load (and a running quiz can
  // still ask before leaving).
  function _goApp(route) {
    if (_appRoute() && window.ewsNavigate) window.ewsNavigate(route);
    else location.href = '/app' + route;
  }
  function _onVocabAppRoute() { return /^\/dashboard(\/|$)/.test(_appRoute()); }

  // /app/ is the React version of the vocab home (dashboard.html).
  var page = /^\/app(\/|$)/.test(location.pathname) ? 'dashboard.html'
    : (location.pathname.replace(/\/+$/, '').split('/').pop() || 'index.html').replace(/^[^.]+$/, '$&.html'); // "/reading" is reading.html too

  // "Student opened this" beacon for view-only homework items (Tips lessons,
  // Vocab/Paraphrase units — backend rcs.VIEW_TYPES). Fire-and-forget; the
  // backend dedupes, so calling it on every open is fine.
  window.reportContentView = function (resourceType, resourceId) {
    try {
      var token = window.AuthService && window.AuthService.getToken();
      if (!token || !resourceType || !resourceId) return;
      fetch(API + '/assignments/viewed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ resourceType: resourceType, resourceId: String(resourceId) }),
      }).catch(function () {});
    } catch { /* never let tracking break the page */ }
  };

  // Every skill dropdown follows the same order: exam items + tips on top
  // (no header), then labeled groups — "Khóa học" (module courses),
  // "Luyện tập" (drills / practice tools), "Ngữ pháp" (grammar & sentences).
  // "Chiến lược luyện đề" is a Reading + Listening guide, so it sits under
  // both of those (it used to be misfiled under Vocab).
  // "Lịch sử làm bài" (2026-12-11) closes each skill's top group: R/L/W open
  // the page's own history modal (?history=1), Speaking its History tab.
  var LINKS = [
    { href: 'app/reading',           icon: 'fa-book-open',   label: 'Reading', premium: true,
      children: [
        { href: 'app/reading?mode=full',   icon: 'fa-file-alt',   label: 'Full đề' },
        { href: 'app/reading?mode=single', icon: 'fa-book-open',  label: 'Bài lẻ' },
        { href: 'app/reading?mode=tips',   icon: 'fa-lightbulb',  label: 'Reading Tips' },
        { href: 'app/reading-listening-strategy', icon: 'fa-chess-knight', label: 'Chiến lược luyện đề' },
        { href: 'app/reading?history=1',   icon: 'fa-history',    label: 'Lịch sử làm bài' },
        { divider: true, label: 'Khóa học' },
        { href: 'app/mindset-0',            icon: 'fa-seedling',   label: 'Mindset Foundation' },
        { href: 'app/mindset-1',            icon: 'fa-leaf',       label: 'Mindset Level 1' },
        { href: 'app/mindset-2',            icon: 'fa-leaf',       label: 'Mindset Level 2' },
      ]
    },
    { href: 'app/listening',         icon: 'fa-headphones',  label: 'Listening', premium: true,
      children: [
        { href: 'app/listening?mode=full',   icon: 'fa-headphones', label: 'Full đề' },
        { href: 'app/listening?mode=single', icon: 'fa-music',      label: 'Bài lẻ' },
        { href: 'app/listening?mode=tips',   icon: 'fa-lightbulb',  label: 'Listening Tips' },
        { href: 'app/reading-listening-strategy', icon: 'fa-chess-knight', label: 'Chiến lược luyện đề' },
        { href: 'app/listening?history=1',   icon: 'fa-history',    label: 'Lịch sử làm bài' },
        { divider: true, label: 'Khóa học' },
        { href: 'app/mindset-0',            icon: 'fa-seedling',   label: 'Mindset Foundation' },
        { href: 'app/mindset-1',            icon: 'fa-leaf',       label: 'Mindset Level 1' },
        { href: 'app/mindset-2',            icon: 'fa-leaf',       label: 'Mindset Level 2' },
        { divider: true, label: 'Luyện tập' },
        { href: 'app/dictation',              icon: 'fa-keyboard',   label: 'Dictation' },
      ]
    },
    // "Luyện viết" used to be its own top-level nav item — folded into
    // Writing's dropdown (the groups below the exam items) since it's the
    // same skill, and 8 top-level items crowded the bar.
    { href: 'app/writing',           icon: 'fa-pen',         label: 'Writing', premium: true, badgeId: 'navWritingBadge',
      children: [
        { href: 'app/writing',             icon: 'fa-file-alt',  label: 'Full đề', badgeId: 'navWritingFullBadge' },
        { href: 'app/writing?taskType=1',  icon: 'fa-chart-bar', label: 'Task 1', badgeId: 'navWritingTask1Badge' },
        { href: 'app/writing?taskType=2',  icon: 'fa-edit',      label: 'Task 2', badgeId: 'navWritingTask2Badge' },
        { href: 'app/writing?view=writing-tips', icon: 'fa-lightbulb', label: 'Writing Tips' },
        { href: 'app/writing?history=1',   icon: 'fa-history',   label: 'Lịch sử làm bài' },
        { divider: true, label: 'Khóa học Writing' },
        { href: 'app/writing-1',           icon: 'fa-seedling',       label: 'Quyển 1 · Band 4 → 5' },
        { href: 'app/writing-2',           icon: 'fa-leaf',           label: 'Quyển 2 · Band 5 → 6' },
        { href: 'app/writing-3',           icon: 'fa-graduation-cap', label: 'Quyển 3 · Band 6 → 7+' },
        { href: 'app/writing-task1',         icon: 'fa-chart-line', label: 'Task 1 Writing' },
        { href: 'app/writing-task2-course',  icon: 'fa-edit',       label: 'Task 2 Writing' },
        { divider: true, label: 'Luyện tập' },
        { href: 'app/task2-practice',    icon: 'fa-calendar-week', label: 'Task 2 Luyện đề tuần', badgeId: 'navTask2Badge' },
        { href: 'app/task2-template',    icon: 'fa-book-open',     label: 'Task 2 Templates' },
        { divider: true, label: 'Ngữ pháp' },
        { href: 'app/essential-grammar', icon: 'fa-graduation-cap', label: 'Essential Grammar' },
        { href: 'app/task1-practice',    icon: 'fa-chart-pie',      label: 'Task 1 Grammar' },
        { href: 'app/writing-practice',   icon: 'fa-comment',        label: 'Viết câu giao tiếp' },
      ]
    },
    { href: 'app/speaking',           icon: 'fa-microphone',  label: 'Speaking', premium: true,
      children: [
        { href: 'app/speaking',                     icon: 'fa-microphone', label: 'Speaking forecast' },
        { href: 'app/speaking?tab=materials',       icon: 'fa-book-open',  label: 'Tài liệu' },
        { href: 'app/speaking?tab=speaking-tips',   icon: 'fa-lightbulb',  label: 'Speaking Tips' },
        { href: 'app/speaking?tab=history',         icon: 'fa-history',    label: 'Lịch sử làm bài' },
        { divider: true, label: 'Khóa học Speaking' },
        { href: 'app/speaking-1',                   icon: 'fa-seedling',       label: 'Quyển 1 · Band 4 → 5' },
        { href: 'app/speaking-2',                   icon: 'fa-leaf',           label: 'Quyển 2 · Band 5 → 6' },
        { href: 'app/speaking-3',                   icon: 'fa-graduation-cap', label: 'Quyển 3 · Band 6 → 7+' },
        { divider: true, label: 'Luyện tập' },
        { href: 'app/speaking-part2',               icon: 'fa-book-reader', label: 'Part 2 · 7 câu chuyện gốc' },
        { href: 'app/shadowing',                    icon: 'fa-comment-dots', label: 'Shadowing (Video)' },
      ]
    },
    { href: 'app/dashboard',       icon: 'fa-layer-group', label: 'Vocab',
      children: [
        { href: 'app/dashboard',                   icon: 'fa-layer-group', label: 'Sổ từ vựng' },
        { href: 'app/vocab-daily',                 icon: 'fa-calendar-check', label: 'Học từ vựng mỗi ngày' },
        { href: 'app/dashboard/paraphrase',        icon: 'fa-graduation-cap', label: 'Học Paraphrase' },
        { href: 'app/dashboard/topics',            icon: 'fa-shapes',      label: 'Học Vocab Topics' },
      ]
    },
    // Both thi-thử ("mock test") features live under one dropdown: the new
    // 70-minute placement Entrance Test, and the existing 4-skill Full Mock
    // Test — which used to be reachable ONLY from a Dashboard card
    // (js/dashboard-mocktest.js) and now also has its own standalone page
    // (/app/mock-test, was mock-test.html) so this link lands somewhere self-explanatory
    // instead of mid-dashboard.
    { href: 'app/mock-test',        icon: 'fa-graduation-cap', label: 'Mocktest',
      children: [
        { href: '/test-dau-vao', icon: 'fa-door-open',   label: 'Test đầu vào' },
        { href: 'app/mock-test',     icon: 'fa-layer-group', label: 'Full Mock Test', premium: true },
      ]
    },
    // Top 10 streak + Top 10 vocab quiz — moved off the dashboard home
    // screen onto their own page (2026-10-01).
    // Cửa hàng lửa (shop.html) sits under BXH: it sells the items that
    // show up there (linh thú, crown, cloak, cake) and the streak boosts
    // students race the board with.
    { href: 'app/leaderboard', icon: 'fa-ranking-star', label: 'BXH vocab',
      children: [
        { href: 'app/leaderboard', icon: 'fa-ranking-star', label: 'Bảng xếp hạng' },
        { href: 'app/shop',             icon: 'fa-store',        label: 'Cửa hàng lửa 🔥' },
        // ⚔️ Đấu trường từ vựng: vocab quiz / Nối chữ duels for 🔥 (2026-11-26)
        { href: 'app/vocab-battle',     icon: 'fa-gamepad',      label: 'Đấu trường từ vựng ⚔️' },
        // Affiliate: the referral link + commission wallet (was a Hồ sơ tab)
        { href: 'app/affiliate',        icon: 'fa-bullhorn',     label: 'Giới thiệu bạn bè' },
      ]
    },
    // The student's own class page (schedule, attendance, homework, Speaking
    // exam booking) + 🗺️ Lộ trình của tôi, the weekly timetable over the 4
    // skills + vocab + grammar (2026-12-08). One dropdown since 2026-12-08:
    // two separate top-level items pushed Hộp thư off the bar.
    { href: 'app/classroom', icon: 'fa-chalkboard-user', label: 'Lớp học',
      children: [
        { href: 'app/classroom', icon: 'fa-chalkboard-user', label: 'Lớp học của tôi' },
        { href: 'app/lo-trinh',  icon: 'fa-route',           label: 'Lộ trình của tôi' },
      ]
    },
    // "Học phí" was an unlabeled icon in the utility cluster — students
    // missed it, so it's back in the main row as a labeled, highlighted
    // pill (.nav-link-tuition) with the unpaid-count badge next to it.
    { href: 'app/tuition', icon: 'fa-money-bill-wave', label: 'Học phí', badgeId: 'navTuitionBadge', highlight: 'nav-link-tuition' },
  ];

  // "Hộp thư" moved out of the main dropdown row into the utility icon
  // cluster (nav-actions) — it's an account/inbox utility, not a learning
  // skill: same reasoning as folding Luyện viết above.
  // Rendered twice from this one list — mkUtilityIcons() (desktop icon row,
  // hidden ≤1024px) and mkUtilityMobileLinks() (mobile drawer row, so
  // there's still a way to reach them once the icon row hides) — so href/
  // icon/label/badgeId never drift between the two.
  var UTILITY_LINKS = [
    { href: 'app/inbox',  icon: 'fa-envelope',        label: 'Hộp thư', badgeId: 'navInboxBadge' },
  ];

  var BADGE_STYLE = 'display:none;background:#ef4444;color:#fff;font-size:10px;font-weight:700;padding:1px 6px;border-radius:10px;margin-left:3px;vertical-align:middle';

  // Base match: supports both plain filenames (compared against the current
  // page's filename) and absolute clean paths like "/writing/templates"
  // (compared against location.pathname) — the latter is also matched when
  // the visitor lands directly on the underlying .html file, since Render's
  // rewrite keeps the address bar on the clean path but a direct hit or old
  // bookmark won't.
  function navBaseActive(base) {
    if (base.charAt(0) === '/') {
      if (location.pathname.replace(/\/$/, '') === base) return true;
      return base === '/writing/templates' && page === 'task2-template.html';
    }
    return base === page;
  }

  // Subset-param match: child href is active when the current page filename matches
  // AND every query param in the child href is present in the current URL.
  // A child with no query string is only active when the current URL also has no query string.
  function navChildActive(cHref) {
    // Routes of the React app (/app/dashboard/…)
    if (cHref.indexOf('app/') === 0) {
      var route = _appRoute();
      if (!route) return false;
      var target = cHref.slice(3);
      var qi = target.indexOf('?');
      if (qi !== -1) { // app/reading?mode=single: same route + those params
        if (route !== target.slice(0, qi)) return false;
        var want = new URLSearchParams(target.slice(qi + 1)), have = new URLSearchParams(location.search), all = true;
        want.forEach(function (v, k) { if (have.get(k) !== v) all = false; });
        return all;
      }
      // app/writing (Full đề) sits beside app/writing?taskType=1 …: like a
      // static child without a query, it is active only on the bare page.
      if (target === '/writing') return route === target && !/[?&](taskType|view)=/.test(location.search);
      if (target === '/speaking') return route === target && !/[?&]tab=(materials|speaking-tips|history)(&|$)/.test(location.search);
      if (target !== '/dashboard') return route === target;
      return /^\/dashboard(\/|$)/.test(route) && !/^\/dashboard\/(paraphrase|topics)$/.test(route);
    }
    var ci = cHref.indexOf('?');
    var cBase   = ci === -1 ? cHref : cHref.slice(0, ci);
    var cSearch = ci === -1 ? '' : cHref.slice(ci + 1);
    if (!navBaseActive(cBase)) return false;
    if (!cSearch) return !location.search;
    var cParams  = new URLSearchParams(cSearch);
    var curParams = new URLSearchParams(location.search);
    var ok = true;
    cParams.forEach(function (v, k) { if (curParams.get(k) !== v) ok = false; });
    return ok;
  }

  // A top-level entry: its own page/app route, or one of its dropdown children.
  function navTopActive(l) {
    if (l.children) return page === l.href || (l.href.indexOf('app/') === 0 && navChildActive(l.href)) || l.children.some(function (c) { return !c.divider && navChildActive(c.href); });
    return l.href.indexOf('app/') === 0 ? navChildActive(l.href) : page === l.href;
  }

  // 🔒 on the areas that lock after the 3-day trial (premium: true above —
  // mirrors the backend requirePremium routes, backend/utils/plan.js). Only
  // for students; staff + premium + trial accounts never see it.
  var _navLockedCache = null;
  function navLocked() {
    if (_navLockedCache !== null) return _navLockedCache;
    try {
      var u = window.AuthService && window.AuthService.getUser();
      _navLockedCache = !!(u && u.role === 'student' && window.AuthService.hasPremiumAccess && !window.AuthService.hasPremiumAccess(u));
    } catch { _navLockedCache = false; }
    return _navLockedCache;
  }
  function lockIcon(x) {
    return x.premium && navLocked() ? ' <i class="fas fa-lock nav-premium-lock" title="Premium — hết 3 ngày dùng thử" style="font-size:10px;opacity:.55;margin-left:2px"></i>' : '';
  }

  function mkDesktopLinks() {
    return LINKS.map(function (l) {
      var isActive = navTopActive(l);
      var cls = isActive ? ' class="active"' : '';
      var badge = l.badgeId ? '<span id="' + l.badgeId + '" style="' + BADGE_STYLE + '"></span>' : '';
      if (l.children) {
        var items = l.children.map(function (c) {
          if (c.divider) return '<div class="nav-dd-divider">' + c.label + '</div>';
          var cc = navChildActive(c.href) ? ' class="active"' : '';
          var cbadge = c.badgeId ? '<span id="' + c.badgeId + '" style="' + BADGE_STYLE + '"></span>' : '';
          return '<a href="/' + c.href + '"' + cc + '><i class="fas ' + c.icon + '"></i> ' + c.label + cbadge + lockIcon(c) + '</a>';
        }).join('');
        return '<div class="nav-dropdown"><a href="/' + l.href + '"' + cls + '><i class="fas ' + l.icon + '"></i> ' + l.label + badge + lockIcon(l) + ' <i class="fas fa-chevron-down nav-dd-arrow"></i></a><div class="nav-dd-menu">' + items + '</div></div>';
      }
      if (l.highlight) cls = ' class="' + l.highlight + (isActive ? ' active' : '') + '"';
      return '<a href="/' + l.href + '"' + cls + '><i class="fas ' + l.icon + '"></i> ' + l.label + badge + '</a>';
    }).join('');
  }

  function mkMobileLinks() {
    var out = [];
    LINKS.forEach(function (l) {
      var isActive = navTopActive(l);
      var active = isActive ? ' active' : '';
      var badge = l.badgeId ? '<span id="mob_' + l.badgeId + '" style="' + BADGE_STYLE + '"></span>' : '';
      out.push('<a href="/' + l.href + '" class="mobile-nav-link' + active + '"><i class="fas ' + l.icon + '" style="width:20px;text-align:center"></i> ' + l.label + badge + lockIcon(l) + '</a>');
      if (l.children) {
        l.children.forEach(function (c) {
          if (c.divider) { out.push('<div class="mobile-nav-divider-label">' + c.label + '</div>'); return; }
          var ca = navChildActive(c.href) ? ' active' : '';
          var cbadge = c.badgeId ? '<span id="mob_' + c.badgeId + '" style="' + BADGE_STYLE + '"></span>' : '';
          out.push('<a href="/' + c.href + '" class="mobile-nav-link mobile-nav-sub' + ca + '"><i class="fas ' + c.icon + '" style="width:20px;text-align:center"></i> ' + c.label + cbadge + lockIcon(c) + '</a>');
        });
      }
    });
    return out.join('');
  }

  // Icon-only row (nav-actions) — desktop/tablet only (.nav-action-hide-mobile
  // hides at <=1024px, same breakpoint .nav-links disappears at); see
  // mkUtilityMobileLinks() below for how mobile still reaches these.
  function mkUtilityIcons() {
    return UTILITY_LINKS.map(function (u) {
      var badge = u.badgeId ? '<span id="' + u.badgeId + '" class="nav-bell-badge" style="display:none">0</span>' : '';
      return '<a class="btn-dark-mode nav-action-hide-mobile" href="/' + u.href + '" title="' + u.label + '" aria-label="' + u.label + '" style="position:relative"><i class="fas ' + u.icon + '"></i>' + badge + '</a>';
    }).join('');
  }

  // Mobile-drawer counterpart — same UTILITY_LINKS, labeled rows (matches
  // mkMobileLinks()'s style) so Hộp thư/Học phí are still one tap away once
  // the hamburger takes over from the icon row.
  function mkUtilityMobileLinks() {
    return UTILITY_LINKS.map(function (u) {
      var badge = u.badgeId ? '<span id="mob_' + u.badgeId + '" style="' + BADGE_STYLE + '"></span>' : '';
      return '<a href="/' + u.href + '" class="mobile-nav-link"><i class="fas ' + u.icon + '" style="width:20px;text-align:center"></i> ' + u.label + badge + '</a>';
    }).join('');
  }

  // Admin/teacher practising on the student site: a way back to /admin/.
  var _isStaffUser = false;
  try {
    var _su = window.AuthService ? window.AuthService.getUser() : JSON.parse(localStorage.getItem('user') || 'null');
    _isStaffUser = !!(_su && (_su.role === 'admin' || _su.role === 'teacher'));
  } catch {}
  var STAFF_ADMIN_ICON = _isStaffUser
    ? '<a class="btn-dark-mode" id="navAdminBtn" href="/admin/" title="Về trang quản trị" aria-label="Về trang quản trị"><i class="fas fa-user-shield"></i></a>'
    : '';
  var STAFF_ADMIN_MOBILE = _isStaffUser
    ? '<a href="/admin/" class="mobile-nav-link"><i class="fas fa-user-shield" style="width:20px;text-align:center"></i> Về trang quản trị</a>'
    : '';

  // ── Inject top nav ────────────────────────────────────────
  var nav = document.createElement('nav');
  nav.className = 'top-nav';
  nav.id = 'globalTopNav';
  nav.innerHTML =
    '<a href="/app/dashboard" class="nav-brand"><img src="/img/big_logo.png" alt="EnglishWithDan" style="height:38px;width:auto;border-radius:6px;display:block;"></a>' +
    '<div class="nav-links">' + mkDesktopLinks() + '</div>' +
    '<div class="nav-actions">' +
      // "Hướng dẫn trang này" — Lulu (js/shared/playful.js fills the face in
      // once it loads; the ? icon is only the fallback). The panel itself is
      // js/shared/page-help.js, loaded on first click — see below.
      '<button class="btn-dark-mode nav-help-btn" id="globalHelpBtn" title="Lulu hướng dẫn dùng trang này" aria-label="Hướng dẫn sử dụng trang này" aria-haspopup="dialog">' +
        '<span class="nav-help-lulu"><i class="fas fa-circle-question"></i></span>' +
      '</button>' +
      // Sound / dark-mode / language / "replay tour" used to be 4 separate
      // round icon buttons crowding .nav-actions — merged into one "Tiện
      // ích" dropdown (hover on desktop via the shared .nav-dropdown
      // mouseenter/mouseleave wiring below; tap-to-toggle added further
      // down for touch, since these buttons — unlike LINKS' dropdowns —
      // stay visible on mobile too). IDs are unchanged (globalSoundBtn/
      // globalDarkBtn/globalLangBtn/globalTourBtn) so every existing
      // getElementById-based listener (this file, theme.js, sound-effects.js,
      // i18n.js, onboarding-tour.js) keeps working untouched.
      '<div class="nav-dropdown nav-util-dropdown" id="navUtilDropdown">' +
        '<button class="btn-dark-mode" id="navUtilTrigger" title="Tiện ích" aria-label="Tiện ích" aria-haspopup="true" aria-expanded="false"><i class="fas fa-gear"></i></button>' +
        '<div class="nav-dd-menu nav-util-menu">' +
          '<a href="javascript:void(0)" id="globalSoundBtn" title="Bật/tắt âm thanh" aria-label="Bật/tắt âm thanh"><i class="nav-util-emoji sound-toggle-icon">🔊</i> Âm thanh</a>' +
          '<a href="javascript:void(0)" id="globalDarkBtn" title="Chế độ tối/sáng" aria-label="Chuyển chế độ tối/sáng"><i class="nav-util-emoji dark-toggle-icon">🌙</i> Giao diện tối/sáng</a>' +
          '<a href="javascript:void(0)" id="globalLangBtn" title="Switch to English" aria-label="Switch to English"><i class="nav-util-emoji" data-i18n-skip><span class="nav-util-lang-badge">EN</span></i> Ngôn ngữ (VI/EN)</a>' +
          '<a href="javascript:void(0)" id="globalTourBtn" title="Show me around — xem lại hướng dẫn" aria-label="Show me around" style="display:none"><i class="fas fa-circle-question"></i> Show me around</a>' +
        '</div>' +
      '</div>' +
      '<div class="nav-search-wrap" style="position:relative">' +
        '<button class="btn-dark-mode" id="globalSearchBtn" title="Tìm kiếm" aria-label="Tìm kiếm" aria-haspopup="true" aria-expanded="false"><i class="fas fa-search"></i></button>' +
        '<div class="nav-search-panel" id="globalSearchPanel">' +
          '<input type="text" id="globalSearchInput" class="nav-search-input" placeholder="Tìm đề Reading, Listening, bài học từ vựng...">' +
          '<div class="nav-search-results" id="globalSearchResults"></div>' +
        '</div>' +
      '</div>' +
      // "Thông báo" (bell) was merged into "Hộp thư" — same feed, same badge
      // count, and every bell item just deep-linked to inbox.html anyway.
      // One mailbox now: the fa-envelope utility icon below.
      mkUtilityIcons() +
      '<button class="hamburger" id="globalHamburger" aria-label="Mở menu"><span></span><span></span><span></span></button>' +
    '</div>';
  document.body.insertBefore(nav, document.body.firstChild);

  // The React app changes route without a page load: keep the menu right, and
  // shut the phone drawer the tapped link was in.
  function _syncAppRoute() {
    document.querySelectorAll('.nav-dd-menu a[href^="/app/"], a.mobile-nav-sub[href^="/app/"]').forEach(function (a) {
      a.classList.toggle('active', navChildActive(a.getAttribute('href').slice(1)));
    });
    LINKS.forEach(function (l) {
      // Listening and Speaking are static pages with an app page in their menu
      var hasAppChild = (l.children || []).some(function (c) { return c.href && c.href.indexOf('app/') === 0; });
      if (l.href.indexOf('app/') !== 0 && !hasAppChild) return;
      var sel = '.nav-links > a[href="/' + l.href + '"], .nav-dropdown > a[href="/' + l.href + '"], a.mobile-nav-link:not(.mobile-nav-sub)[href="/' + l.href + '"]';
      document.querySelectorAll(sel).forEach(function (a) { a.classList.toggle('active', navTopActive(l)); });
    });
    // The account dock belongs to the vocab home, not to other app pages.
    var dock = document.getElementById('navCornerDock');
    if (dock && _appRoute()) {
      var onVocab = _onVocabAppRoute();
      dock.style.display = onVocab ? '' : 'none';
      document.body.classList.toggle('has-corner-dock', onVocab);
    }
    var d = document.getElementById('globalMobileNav');
    var h = document.getElementById('globalHamburger');
    if (d) d.classList.remove('open');
    if (h) h.classList.remove('open');
  }
  window.addEventListener('ews:route', _syncAppRoute); // fired by student-src App.jsx

  // ── Account dock (bottom-left corner) ─────────────────────
  // "Về trang quản trị" / avatar (Trang cá nhân) / Đăng xuất used to sit at
  // the end of .nav-actions and crowded the top bar — they now live in a
  // small fixed pill in the bottom-left corner of the screen (desktop only;
  // ≤1024px the hamburger drawer carries all three — css/mobile.css). IDs are
  // unchanged so profile.js / dashboard.js keep updating #navAvatar.
  var cornerDock = document.createElement('div');
  cornerDock.className = 'nav-corner-dock';
  cornerDock.id = 'navCornerDock';
  cornerDock.innerHTML =
    STAFF_ADMIN_ICON +
    '<a href="/app/profile" id="navUserWidget" title="Trang cá nhân" aria-label="Trang cá nhân">' +
      '<span id="navAvatar">?</span>' +
    '</a>' +
    '<button class="btn-dark-mode" id="globalLogoutBtn" title="Đăng xuất" aria-label="Đăng xuất"><i class="fas fa-sign-out-alt"></i></button>';
  // Home page (vocab dashboard) only — every other page leaves it out; the
  // drawer / profile link still cover those actions there. The React app
  // always has it: a student can walk from another route to the vocab home
  // without a page load (_syncAppRoute shows / hides it).
  if (_onVocabHomePage() || _appRoute()) {
    document.body.appendChild(cornerDock);
    document.body.classList.add('has-corner-dock');
    _syncAppRoute();
  }

  // ── Add padding class to body ─────────────────────────────
  document.body.classList.add('has-global-nav');

  // ── Populate avatar widget from localStorage ──────────────
  try {
    var _u = window.AuthService ? window.AuthService.getUser() : JSON.parse(localStorage.getItem('user') || 'null');
    if (_u) {
      var _navAv = document.getElementById('navAvatar');
      if (_navAv) {
        if (_u.avatar) {
          _navAv.innerHTML = '';
          var _navImg = document.createElement('img');
          _navImg.src = _u.avatar;
          _navImg.alt = 'avatar';
          _navImg.style.cssText = 'width:34px;height:34px;object-fit:cover;display:block;';
          _navAv.appendChild(_navImg);
        } else {
          _navAv.textContent = (_u.firstName || _u.username || '?')[0].toUpperCase();
        }
      }
    }
  } catch {}

  // ── Inject mobile drawer ──────────────────────────────────
  var drawer = document.createElement('div');
  drawer.className = 'mobile-nav';
  drawer.id = 'globalMobileNav';
  drawer.innerHTML =
    '<div class="mobile-nav-inner">' +
    mkMobileLinks() +
    mkUtilityMobileLinks() +
    '<a href="/app/profile" class="mobile-nav-link"><i class="fas fa-user-circle" style="width:20px;text-align:center"></i> Trang cá nhân</a>' +
    STAFF_ADMIN_MOBILE +
    '<div class="mobile-nav-divider"></div>' +
    '<button id="mobileLangBtn" class="mobile-nav-link ews-lang-mobile" data-i18n-skip style="width:100%;border:none;background:none;cursor:pointer;font-family:inherit;font-size:15px;font-weight:500;text-align:left;color:var(--text-light);">' +
    '<i class="fas fa-language" style="width:20px;text-align:center"></i> English</button>' +
    '<button id="mobileLogoutBtn" style="width:100%;padding:12px 16px;border:none;background:none;cursor:pointer;color:var(--danger,#ef4444);font-size:15px;font-weight:600;font-family:inherit;text-align:left;border-radius:10px;display:flex;align-items:center;gap:12px;">' +
    '<i class="fas fa-sign-out-alt" style="width:20px;text-align:center"></i> Đăng xuất</button>' +
    '</div>';
  document.body.appendChild(drawer);

  // ── Bottom tab bar (phones + tablets, ≤1024px — css/mobile.css) ────────
  // The thumb-reach pattern of Material 3's "navigation bar" / iOS tab bars:
  // the 5 skills one tap away instead of hamburger → scroll. A tab opens a
  // bottom sheet with that skill's menu, built from the same LINKS as the
  // desktop dropdown and the drawer, so the three never drift apart. The
  // hamburger still carries everything else (Mocktest, BXH, Lớp học, Học phí…).
  var TAB_HREFS = ['app/dashboard', 'app/reading', 'app/listening', 'app/writing', 'app/speaking'];
  var TAB_LABELS = { 'app/dashboard': 'Từ vựng' };
  var TABS = TAB_HREFS.map(function (h) { return LINKS.filter(function (l) { return l.href === h; })[0]; }).filter(Boolean);

  function mkTabSheetBody(l) {
    var groups = [{ label: '', items: [] }];
    // Reading's own page is its "Full đề" (app/reading?mode=full): no second tile for it
    var hasSelf = (l.children || []).some(function (c) { return !c.divider && c.href.split('?')[0] === l.href; });
    if (!hasSelf) groups[0].items.push({ href: l.href, icon: l.icon, label: l.label, premium: l.premium });
    (l.children || []).forEach(function (c) {
      if (c.divider) groups.push({ label: c.label, items: [] });
      else groups[groups.length - 1].items.push(c);
    });
    return groups.filter(function (g) { return g.items.length; }).map(function (g) {
      return (g.label ? '<div class="ews-ts-group">' + g.label + '</div>' : '') +
        '<div class="ews-ts-grid">' + g.items.map(function (c) {
          var on = navChildActive(c.href) ? ' active' : '';
          var cbadge = c.badgeId ? '<span id="tab_' + c.badgeId + '" class="ews-ts-badge" style="display:none"></span>' : '';
          return '<a href="/' + c.href + '" class="ews-ts-item' + on + '"><span class="ews-ts-ico"><i class="fas ' + c.icon + '"></i></span>' +
            '<span class="ews-ts-label">' + c.label + lockIcon(c) + '</span>' + cbadge + '</a>';
        }).join('') + '</div>';
    }).join('');
  }

  var tabbar = document.createElement('nav');
  tabbar.className = 'ews-tabbar';
  tabbar.id = 'ewsTabbar';
  tabbar.setAttribute('aria-label', 'Kỹ năng');
  tabbar.innerHTML = TABS.map(function (l, i) {
    var badge = l.badgeId ? '<span id="tab_' + l.badgeId + '" class="ews-tab-badge" style="display:none"></span>' : '';
    return '<button type="button" class="ews-tab" data-tab="' + i + '" aria-haspopup="dialog" aria-expanded="false">' +
      '<span class="ews-tab-ico"><i class="fas ' + l.icon + '"></i>' + badge + '</span>' +
      '<span class="ews-tab-label">' + (TAB_LABELS[l.href] || l.label) + lockIcon(l) + '</span></button>';
  }).join('');
  document.body.appendChild(tabbar);
  document.documentElement.classList.add('ews-has-tabbar');

  var tabSheet = document.createElement('div');
  tabSheet.className = 'ews-tabsheet';
  tabSheet.id = 'ewsTabSheet';
  tabSheet.hidden = true;
  tabSheet.innerHTML =
    '<div class="ews-ts-backdrop"></div>' +
    '<div class="ews-ts-panel" role="dialog" aria-modal="true" aria-labelledby="ewsTabSheetTitle">' +
      '<div class="ews-ts-head"><span class="ews-ts-handle" aria-hidden="true"></span>' +
        '<h3 id="ewsTabSheetTitle"></h3>' +
        '<button type="button" class="ews-ts-close" aria-label="Đóng"><i class="fas fa-xmark"></i></button></div>' +
      '<div class="ews-ts-body"></div>' +
    '</div>';
  document.body.appendChild(tabSheet);

  var _tabOpen = -1, _tabTrigger = null;
  function _syncTabbar() {
    tabbar.querySelectorAll('.ews-tab').forEach(function (b) {
      var l = TABS[+b.getAttribute('data-tab')];
      b.classList.toggle('active', navTopActive(l));
      b.setAttribute('aria-expanded', String(+b.getAttribute('data-tab') === _tabOpen));
    });
  }
  function closeTabSheet() {
    if (_tabOpen < 0) return;
    _tabOpen = -1;
    tabSheet.classList.remove('open');
    document.documentElement.classList.remove('ews-tabsheet-open');
    setTimeout(function () { if (_tabOpen < 0) tabSheet.hidden = true; }, 260);
    _syncTabbar();
    if (_tabTrigger && _tabTrigger.focus) _tabTrigger.focus({ preventScroll: true });
  }
  function openTabSheet(i, trigger) {
    var l = TABS[i];
    if (_tabOpen === i) { closeTabSheet(); return; }
    _tabOpen = i;
    _tabTrigger = trigger;
    document.getElementById('ewsTabSheetTitle').innerHTML = '<i class="fas ' + l.icon + '"></i> ' + l.label;
    tabSheet.querySelector('.ews-ts-body').innerHTML = mkTabSheetBody(l);
    // The badge counts already fetched for the drawer / dropdown copies
    tabSheet.querySelectorAll('[id^="tab_"]').forEach(function (b) {
      var src = document.getElementById(b.id.slice(4));
      if (src && src.style.display !== 'none' && src.textContent) { b.textContent = src.textContent; b.style.display = ''; }
    });
    tabSheet.hidden = false;
    var panel = tabSheet.querySelector('.ews-ts-panel');
    panel.style.translate = '';
    // next frame: the slide-up transition needs the un-hidden start state
    requestAnimationFrame(function () { requestAnimationFrame(function () { tabSheet.classList.add('open'); }); });
    document.documentElement.classList.add('ews-tabsheet-open');
    drawer.classList.remove('open');
    ham.classList.remove('open');
    _syncTabbar();
    var first = tabSheet.querySelector('.ews-ts-item.active') || tabSheet.querySelector('.ews-ts-item');
    if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 30);
  }
  tabbar.addEventListener('click', function (e) {
    var b = e.target.closest('.ews-tab');
    if (b) openTabSheet(+b.getAttribute('data-tab'), b);
  });
  tabSheet.addEventListener('click', function (e) {
    var it = e.target.closest('.ews-ts-item');
    // "Sổ từ vựng" while already on it: on phones the notebook list is a
    // drawer, so the tap opens it (pages/Dashboard.jsx) instead of doing nothing.
    if (it && it.getAttribute('href') === '/app/dashboard' && /^\/app\/dashboard(\/|$)/.test(location.pathname)) {
      setTimeout(function () { window.dispatchEvent(new CustomEvent('ews:open-notebooks')); }, 0);
    }
    if (it || e.target.closest('.ews-ts-backdrop, .ews-ts-close')) closeTabSheet();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && _tabOpen >= 0) closeTabSheet(); });
  // Drag the sheet's head down to dismiss it, like a native bottom sheet.
  (function () {
    var panel = tabSheet.querySelector('.ews-ts-panel');
    var head = tabSheet.querySelector('.ews-ts-head');
    var y0 = null, dy = 0;
    head.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; dy = 0; panel.style.transition = 'none'; }, { passive: true });
    head.addEventListener('touchmove', function (e) {
      if (y0 === null) return;
      dy = Math.max(0, e.touches[0].clientY - y0);
      panel.style.translate = '0 ' + dy + 'px';
    }, { passive: true });
    head.addEventListener('touchend', function () {
      panel.style.transition = '';
      if (dy > 70) { closeTabSheet(); setTimeout(function () { panel.style.translate = ''; }, 280); }
      else panel.style.translate = '';
      y0 = null;
    });
  })();
  window.addEventListener('ews:route', function () { closeTabSheet(); _syncTabbar(); });
  _syncTabbar();

  // The on-screen keyboard pushes fixed bars up over the field being typed in:
  // the tab bar steps aside while a text field has focus (touch screens only).
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
    var _kbTimer = null;
    var _isTextField = function (el) {
      if (!el || !el.tagName) return false;
      if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
      if (el.tagName !== 'INPUT') return false;
      return !/^(checkbox|radio|button|submit|reset|range|file|color|image)$/i.test(el.type || 'text');
    };
    document.addEventListener('focusin', function (e) {
      if (!_isTextField(e.target)) return;
      clearTimeout(_kbTimer);
      document.documentElement.classList.add('ews-kb-open');
    });
    document.addEventListener('focusout', function () {
      clearTimeout(_kbTimer);
      _kbTimer = setTimeout(function () {
        if (!_isTextField(document.activeElement)) document.documentElement.classList.remove('ews-kb-open');
      }, 120);
    });
  }

  // ── Sentence lookup floating bubble ("tra câu") ───────────
  // Loaded here (rather than a <script>/<link> tag on every page) so every
  // page that already gets the global nav also gets this for free. Absolute
  // paths are required, not relative ones: some of these pages are served
  // at nested clean URLs (e.g. task2-template.html at /writing/templates —
  // see navBaseActive above), where a relative "css/x.css" would resolve
  // against the wrong directory.
  if (!document.getElementById('ews-sentence-lookup-css')) {
    var slLink = document.createElement('link');
    slLink.id = 'ews-sentence-lookup-css';
    slLink.rel = 'stylesheet';
    slLink.href = '/css/sentence-lookup.css?v=fd7dd5ee56';
    document.head.appendChild(slLink);
  }
  if (!document.getElementById('ews-sentence-lookup-js')) {
    var slScript = document.createElement('script');
    slScript.id = 'ews-sentence-lookup-js';
    slScript.src = '/js/shared/sentence-lookup.js?v=63998ecce4';
    document.body.appendChild(slScript);
  }

  // ── Double-click word lookup (js/shared/dictionary-lookup.js) ──
  // Pages that don't load it themselves get it here, so double-click → look
  // up / save a word works on every student page. Its page-wide fallback
  // stays off while a test runs; the test-only pages never load it. Waits
  // for DOMContentLoaded: this runs at the top of <body>, before a page's
  // own <script src=".../dictionary-lookup.js"> tag has been parsed.
  function _injectDictLookup() {
    if (window.setupDictionaryDouble || document.getElementById('ews-dict-lookup-js')) return;
    if (document.querySelector('script[src*="dictionary-lookup.js"]')) return;
    if (/^(mock-test|entrance-test|test-dau-vao)(\.html)?$/.test(page)) return;
    var dlScript = document.createElement('script');
    dlScript.id = 'ews-dict-lookup-js';
    dlScript.src = '/js/shared/dictionary-lookup.js?v=c729dae2b7';
    document.body.appendChild(dlScript);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _injectDictLookup);
  else _injectDictLookup();

  // ── Site-wide VI ⇄ EN toggle (js/shared/i18n.js) ──────────
  // Injected here so every page with the global nav gets the language
  // switch without editing ~28 HTML files. The nav + drawer buttons above
  // (#globalLangBtn / #mobileLangBtn) are already in the DOM by the time
  // this loads, so i18n.js's first apply() and its MutationObserver pick
  // them up.
  if (!document.getElementById('ews-i18n-js')) {
    var i18nScript = document.createElement('script');
    i18nScript.id = 'ews-i18n-js';
    i18nScript.src = '/js/shared/i18n.js?v=ff6a3d498c';
    document.body.appendChild(i18nScript);
  }

  // ── Linh thú (js/shared/pets.js) ──────────────────────────
  // Same injection pattern as the two above: every page with the global nav
  // gets the student's walking pet, which hides itself in exam mode.
  if (!document.getElementById('ews-pets-js')) {
    var petScript = document.createElement('script');
    petScript.id = 'ews-pets-js';
    petScript.src = '/js/shared/pets.js?v=b58bbb8e86';
    document.body.appendChild(petScript);
  }

  // ── "X vừa mua Y" ticker (js/shared/shop-feed.js) ─────────
  if (!document.getElementById('ews-shopfeed-js')) {
    var feedScript = document.createElement('script');
    feedScript.id = 'ews-shopfeed-js';
    feedScript.src = '/js/shared/shop-feed.js?v=483f8b8cf5';
    document.body.appendChild(feedScript);
  }

  // ── Lulu "hướng dẫn trang này" (js/shared/page-help.js) ──
  // Loaded on the first click only — the per-page guide text is most of
  // that file and most visits never open it. Pulses until the student has
  // opened it once, so the button gets noticed.
  (function () {
    var helpBtn = document.getElementById('globalHelpBtn');
    if (!helpBtn) return;
    var SEEN_KEY = 'ews_page_help_seen';
    try { if (!localStorage.getItem(SEEN_KEY)) helpBtn.classList.add('is-new'); } catch {}
    var loading = false;
    helpBtn.addEventListener('click', function () {
      helpBtn.classList.remove('is-new');
      try { localStorage.setItem(SEEN_KEY, '1'); } catch {}
      if (window.PageHelp) { window.PageHelp.open(); return; }
      if (loading) return;
      loading = true;
      var s = document.createElement('script');
      s.id = 'ews-page-help-js';
      s.src = '/js/shared/page-help.js?v=07c5ca19da';
      s.onload = function () { loading = false; if (window.PageHelp) window.PageHelp.open(); };
      s.onerror = function () { loading = false; s.remove(); };
      document.body.appendChild(s);
    });
  })();

  // ── Nav visibility helpers ────────────────────────────────
  // Also hides the floating peer-chat bubble (js/shared/peer-chat-widget.js)
  // while it's active — on Reading/Listening/Writing exam screens it sits
  // right on top of the submit button (student-reported overlap). Guarded
  // with a null check since not every page that calls hideTopNav() has the
  // widget included.
  // Also hides the "tra câu" translation owl (js/shared/sentence-lookup.js)
  // and its popup while a test / full-mock exam is running — every exam
  // screen calls hideTopNav(), so this is the one place that guarantees the
  // owl (an exam aid that must not be available during a real attempt) is
  // gone, on top of sentence-lookup.js's own __ewsExamActive / nav-hidden
  // guard. Null-guarded: the owl DOM is created lazily on first use, so it
  // often doesn't exist yet here.
  function _toggleExamAids(hidden) {
    ['pcw-root', 'ews-sl-icon', 'ews-sl-popup', 'ews-mascot-dock', 'ews-pet-layer', 'navCornerDock'].forEach(function (id) {
      var el = document.getElementById(id);
      // In the React app the account dock stays on the vocab home only
      var keepHidden = id === 'navCornerDock' && _appRoute() && !_onVocabAppRoute();
      if (el) el.style.display = hidden || keepHidden ? 'none' : '';
    });
    if (hidden && window.PageHelp) window.PageHelp.close();
  }
  function _setTabbarShown(on) {
    var t = document.getElementById('ewsTabbar');
    if (!t) return;
    if (!on) closeTabSheet();
    t.style.display = on ? '' : 'none';
    document.documentElement.classList.toggle('ews-has-tabbar', on);
  }
  window.hideTopNav = function () {
    var n = document.getElementById('globalTopNav');
    var d = document.getElementById('globalMobileNav');
    if (n) n.style.display = 'none';
    if (d) d.style.display = 'none';
    _setTabbarShown(false);
    document.body.classList.remove('has-global-nav');
    document.documentElement.style.setProperty('--nav-height', '0px');
    _toggleExamAids(true);
    // A nav.js announcement / nudge that raced onto the list screen (its
    // PopupQueue slot fired in the ~500ms before the student tapped a test)
    // must not linger over the exam that just opened. Drop it — it re-checks
    // on the next page load, and none of these persist a "seen" flag unless
    // the student actually closes them.
    ['nav-streak35-notice-overlay'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.remove();
    });
  };
  window.showTopNav = function () {
    var n = document.getElementById('globalTopNav');
    var d = document.getElementById('globalMobileNav');
    if (n) n.style.display = '';
    if (d) d.style.display = '';
    _setTabbarShown(true);
    document.body.classList.add('has-global-nav');
    document.documentElement.style.removeProperty('--nav-height');
    _toggleExamAids(false);
  };

  // ── Hamburger toggle ──────────────────────────────────────
  var ham = document.getElementById('globalHamburger');
  ham.addEventListener('click', function () {
    drawer.classList.toggle('open');
    ham.classList.toggle('open');
  });
  drawer.addEventListener('click', function (e) {
    if (e.target === drawer) {
      drawer.classList.remove('open');
      ham.classList.remove('open');
    }
  });
  // A link inside the React app changes route without a page load
  function _closeDrawerOnRoute() {
    drawer.classList.remove('open');
    ham.classList.remove('open');
  }
  window.addEventListener('ews:route', _closeDrawerOnRoute);
  // Close mobile nav if window is resized to desktop width (prevents overlay getting stuck)
  window.addEventListener('resize', function () {
    if (window.innerWidth > 1024 && drawer.classList.contains('open')) {
      drawer.classList.remove('open');
      ham.classList.remove('open');
    }
  });

  // ── Sound toggle button ────────────────────────────────────
  document.getElementById('globalSoundBtn').addEventListener('click', function () {
    if (typeof toggleWpSound === 'function') toggleWpSound();
  });

  // ── Dark mode button ──────────────────────────────────────
  document.getElementById('globalDarkBtn').addEventListener('click', function () {
    if (typeof toggleDark === 'function') toggleDark();
  });

  // ── Language toggle (VI ⇄ EN) ─────────────────────────────
  function _toggleLang() {
    if (window.EWSI18n) window.EWSI18n.toggle();
  }
  var langBtn = document.getElementById('globalLangBtn');
  if (langBtn) langBtn.addEventListener('click', _toggleLang);
  var mobLangBtn = document.getElementById('mobileLangBtn');
  if (mobLangBtn) mobLangBtn.addEventListener('click', function () {
    _toggleLang();
    drawer.classList.remove('open');
    ham.classList.remove('open');
  });

  // ── Logout ────────────────────────────────────────────────
  // window.logout is always present (auth.js loads before nav.js on every
  // page that has both) — the local fallback body only exists in case a
  // future page ever loads nav.js standalone.
  function doLogout() {
    if (typeof window.logout === 'function') { window.logout(); return; }
    if (window.AuthService) { window.AuthService.clearSession(); }
    location.href = '/login.html';
  }
  var _dockLogout = document.getElementById('globalLogoutBtn'); // dock is home-page only
  if (_dockLogout) _dockLogout.addEventListener('click', doLogout);
  document.getElementById('mobileLogoutBtn').addEventListener('click', doLogout);

  // ── Dropdown hover management (delay prevents accidental close) ──
  var ddItems = nav.querySelectorAll('.nav-dropdown');
  ddItems.forEach(function (dd) {
    var _t = null;
    dd.addEventListener('mouseenter', function () {
      clearTimeout(_t);
      if (!dd.classList.contains('nav-dd-open')) dd._hoverOpened = true;
      dd.classList.add('nav-dd-open');
    });
    dd.addEventListener('mouseleave', function () {
      _t = setTimeout(function () {
        dd.classList.remove('nav-dd-open');
      }, 250);
    });
  });

  // ── "Tiện ích" dropdown: tap-to-toggle ──────────────────────
  // The hover wiring above already opens this on desktop mouseover. Unlike
  // LINKS' dropdowns (only rendered inside .nav-links, which disappears on
  // mobile in favour of the drawer), this one lives in .nav-actions and
  // stays visible on touch devices — which have no real "hover" — so it
  // also needs an explicit tap handler, closed on an outside tap or Escape.
  var utilDropdown = document.getElementById('navUtilDropdown');
  var utilTrigger = document.getElementById('navUtilTrigger');
  if (utilDropdown && utilTrigger) {
    utilTrigger.addEventListener('click', function (e) {
      e.stopPropagation();
      // With a mouse, hovering already opened it: the click that follows
      // (the natural "click the gear") used to toggle it straight shut.
      // (A tap on a phone fires the same mouseenter first, so it opens too.)
      var justHovered = !!utilDropdown._hoverOpened;
      utilDropdown._hoverOpened = false;
      var open = justHovered || utilDropdown.classList.toggle('nav-dd-open');
      utilTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) closeSearchPanel(); // one nav panel at a time
    });
    document.addEventListener('click', function (e) {
      if (utilDropdown.contains(e.target)) return;
      utilDropdown.classList.remove('nav-dd-open');
      utilTrigger.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        utilDropdown.classList.remove('nav-dd-open');
        utilTrigger.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // ── Unread badges ─────────────────────────────────────────
  function showBadge(badgeId, count) {
    [badgeId, 'mob_' + badgeId, 'tab_' + badgeId].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) { b.textContent = count; b.style.display = count > 0 ? 'inline' : 'none'; }
    });
  }

  // ── Site-wide search ────────────────────────────────────────
  var searchBtn = document.getElementById('globalSearchBtn');
  var searchPanel = document.getElementById('globalSearchPanel');
  var searchInput = document.getElementById('globalSearchInput');
  var searchResults = document.getElementById('globalSearchResults');
  var _searchDebounce = null;
  // Each search gets a number; a reply for an older number is dropped, so a
  // slow reply for "ca" can no longer overwrite the results for "cam 18".
  var _searchSeq = 0;
  var _searchAbort = null;
  var _searchCache = {}; // query → results (backspacing re-shows instantly)
  var _searchSlowTimer = null;

  function _searchNote(html) {
    searchResults.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text3);font-size:13px">' + html + '</div>';
  }
  function openSearchPanel() {
    if (utilDropdown) { utilDropdown.classList.remove('nav-dd-open'); utilTrigger.setAttribute('aria-expanded', 'false'); }
    searchPanel.classList.add('open');
    searchBtn.setAttribute('aria-expanded', 'true');
    searchInput.focus();
    searchInput.select();
  }
  function closeSearchPanel() {
    searchPanel.classList.remove('open');
    searchBtn.setAttribute('aria-expanded', 'false');
  }
  function _searchItems() {
    return Array.prototype.slice.call(searchResults.querySelectorAll('.nav-search-item'));
  }
  function _setSearchCursor(i) {
    var items = _searchItems();
    items.forEach(function (a, j) { a.classList.toggle('is-active', j === i); });
    if (items[i]) items[i].scrollIntoView({ block: 'nearest' });
  }
  function _renderSearchResults(results, q) {
    if (!results.length) {
      _searchNote('Không tìm thấy kết quả cho “' + _escAttn(q) + '”.<br><span style="font-size:12px">Thử gõ ít chữ hơn, ví dụ: <b>cam 18</b>, <b>vol 2 test 1</b>, <b>festival</b>.</span>');
      return;
    }
    var byCategory = {};
    var order = [];
    results.forEach(function (r) {
      if (!byCategory[r.category]) { byCategory[r.category] = []; order.push(r.category); }
      byCategory[r.category].push(r);
    });
    searchResults.innerHTML = order.map(function (cat) {
      var items = byCategory[cat].map(function (r) {
        var label = _escAttn(r.label);
        return '<a href="' + _escAttn(r.url).replace(/"/g, '&quot;') + '" class="nav-search-item" title="' + label.replace(/"/g, '&quot;') + '">' + label + '</a>';
      }).join('');
      return '<div class="nav-search-group"><div class="nav-search-group-label">' + _escAttn(cat) + '</div>' + items + '</div>';
    }).join('');
    _setSearchCursor(0);
  }
  function _runSiteSearch(q) {
    var seq = ++_searchSeq;
    if (_searchAbort) _searchAbort.abort();
    _searchAbort = window.AbortController ? new AbortController() : null;
    clearTimeout(_searchSlowTimer);
    _searchNote('<i class="fas fa-spinner fa-spin"></i> Đang tìm…');
    // Render's free instance can take a while to wake up — say so.
    _searchSlowTimer = setTimeout(function () {
      if (seq === _searchSeq) _searchNote('<i class="fas fa-spinner fa-spin"></i> Đang tìm… (máy chủ đang khởi động, chờ vài giây)');
    }, 4000);
    var headers = window.AuthService ? window.AuthService.authHeader() : {};
    fetch(API + '/search?q=' + encodeURIComponent(q), { headers: headers, signal: _searchAbort ? _searchAbort.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (d) {
        if (seq !== _searchSeq) return;
        clearTimeout(_searchSlowTimer);
        _searchCache[q] = d.results || [];
        _renderSearchResults(_searchCache[q], q);
      })
      .catch(function (err) {
        if (seq !== _searchSeq || (err && err.name === 'AbortError')) return;
        clearTimeout(_searchSlowTimer);
        _searchNote('Lỗi tìm kiếm. <a href="#" id="globalSearchRetry">Thử lại</a>');
        var retry = document.getElementById('globalSearchRetry');
        if (retry) retry.addEventListener('click', function (e) { e.preventDefault(); _runSiteSearch(q); });
      });
  }
  if (searchBtn) {
    searchBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (searchPanel.classList.contains('open')) closeSearchPanel(); else openSearchPanel();
    });
    searchInput.addEventListener('input', function () {
      clearTimeout(_searchDebounce);
      var q = searchInput.value.trim().replace(/\s+/g, ' ');
      if (!q) {
        ++_searchSeq;
        clearTimeout(_searchSlowTimer);
        searchResults.innerHTML = '';
        return;
      }
      if (_searchCache[q]) { ++_searchSeq; clearTimeout(_searchSlowTimer); _renderSearchResults(_searchCache[q], q); return; }
      _searchDebounce = setTimeout(function () { _runSiteSearch(q); }, 250);
    });
    // ↑ ↓ move, Enter opens the highlighted result (the first one by default)
    searchInput.addEventListener('keydown', function (e) {
      var items = _searchItems();
      if (!items.length) return;
      var cur = items.findIndex(function (a) { return a.classList.contains('is-active'); });
      if (e.key === 'ArrowDown') { e.preventDefault(); _setSearchCursor((cur + 1) % items.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); _setSearchCursor((cur - 1 + items.length) % items.length); }
      // .click(), not location.href: inside /app the router takes the click
      // (App.jsx) and switches page without reloading the whole app.
      else if (e.key === 'Enter') { e.preventDefault(); items[Math.max(0, cur)].click(); }
    });
    // A result opened inside the app changes route without a page load, so
    // the panel has to close itself (it used to stay open over the new page).
    searchResults.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.nav-search-item')) closeSearchPanel();
    });
    window.addEventListener('ews:route', closeSearchPanel);
    document.addEventListener('click', function (e) {
      if (!searchPanel.classList.contains('open')) return;
      if (searchPanel.contains(e.target) || searchBtn.contains(e.target)) return;
      closeSearchPanel();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeSearchPanel();
    });
  }

  // The separate "Thông báo" bell dropdown was removed — it fed off the same
  // messages (getRecentNotifications == listMessages page 1) with the same
  // unread badge, and its items only linked to inbox.html. "Hộp thư"
  // (inbox.html, the fa-envelope utility icon) is the single mailbox now.

  var token = window.AuthService ? window.AuthService.getToken() : localStorage.getItem('token');

  // ── Page-load nav data in one request ──────────────────────────────
  // GET /api/nav/summary carries every payload below (backend/routes/nav.js
  // — each part is exactly its standalone endpoint's body), instead of ~10
  // separate calls per page. Kept in sessionStorage for NAV_SUMMARY_TTL_MS,
  // so clicking between pages doesn't re-ask; the inbox badge keeps its own
  // 20s live poll, and the tuition popup re-checks live before showing.
  // _navPart() falls back to the part's own endpoint whenever the summary
  // (or that one part) is missing — e.g. a frontend deployed ahead of the API.
  var NAV_SUMMARY_KEY = 'ews_nav_summary';
  var NAV_SUMMARY_TTL_MS = 60000;
  var _navSummaryP = null;
  var _navSummaryFresh = false; // true = fetched on this page load, not from the cache

  // Ties the cached copy to this login without storing any of the token.
  function _navTokenTag() {
    var h = 5381;
    for (var i = 0; i < token.length; i++) h = ((h << 5) + h + token.charCodeAt(i)) | 0;
    return String(h);
  }

  function _navSummary() {
    if (_navSummaryP) return _navSummaryP;
    var tag = _navTokenTag();
    try {
      var c = JSON.parse(sessionStorage.getItem(NAV_SUMMARY_KEY) || 'null');
      if (c && c.tag === tag && Date.now() - c.at < NAV_SUMMARY_TTL_MS) {
        _navSummaryP = Promise.resolve(c.data);
        return _navSummaryP;
      }
    } catch {}
    _navSummaryP = fetch(API + '/nav/summary', { headers: headers })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.success) return null;
        _navSummaryFresh = true;
        try { sessionStorage.setItem(NAV_SUMMARY_KEY, JSON.stringify({ tag: tag, at: Date.now(), data: d })); } catch {}
        return d;
      })
      .catch(function () { return null; });
    return _navSummaryP;
  }

  // Body of one standalone nav endpoint (`path`), served from the summary
  // when it has it. opts.fresh: only accept a summary fetched on this page
  // load — for data the student may have just changed on the previous page.
  function _navPart(key, path, opts) {
    return _navSummary().then(function (s) {
      if (s && s[key] && (!(opts && opts.fresh) || _navSummaryFresh)) return s[key];
      return fetch(API + path, { headers: headers }).then(function (r) { return r.json(); });
    });
  }

  if (token) {
    var headers = window.AuthService ? window.AuthService.authHeader() : { Authorization: 'Bearer ' + token };

    // Inbox badge (teacher/admin messages + peer student-to-student chat,
    // see backend userMessageService.getUnreadCount) polls on an interval
    // instead of a single fetch on page load — previously a message that
    // arrived while the student was browsing never showed up on the
    // "Hộp thư" icon until the next full page load/navigation. Unconditional
    // showBadge() call (not gated on count > 0) so the badge also clears
    // itself once the student reads the message in another tab.
    var INBOX_POLL_MS = 20000;
    var _inboxPolledOnce = false;
    // The React inbox reads a message without a page load: it asks for a
    // fresh count right away instead of waiting for the next tick.
    window.refreshInboxBadge = function () { _pollInboxBadge(); };
    function _pollInboxBadge() {
      // First tick (page load) rides the nav summary; later ticks are live.
      var p = _inboxPolledOnce
        ? fetch(API + '/user/messages/unread-count', { headers: headers }).then(function (r) { return r.json(); })
        : _navPart('unreadMessages', '/user/messages/unread-count');
      _inboxPolledOnce = true;
      p
        .then(function (d) {
          showBadge('navInboxBadge', d.count || 0);
          if (d.mustReadCount > 0) _showMustReadPopup();
        })
        .catch(function () {});
    }
    // ActivityGate (auth-service.js) skips ticks while the tab is hidden or
    // idle, so a tab left open overnight stops keeping the server awake.
    _pollInboxBadge();
    if (window.ActivityGate) window.ActivityGate.poll(_pollInboxBadge, INBOX_POLL_MS);
    else setInterval(_pollInboxBadge, INBOX_POLL_MS);

    _navPart('writingFeedback', '/writing/unread-feedback-count')
      .then(function (d) { if (d.count > 0) showBadge('navWritingBadge', d.count); })
      .catch(function () {});

    // Per-Task1/Task2 counts (unfinished drafts + unread graded feedback,
    // combined) for the "Writing" dropdown's own Task 1 / Task 2 rows —
    // navWritingBadge above only tells a student SOMETHING needs attention
    // under Writing; this tells them which of Task 1 / Task 2 it is.
    _navPart('writingNavCounts', '/writing/practice/nav-counts')
      .then(function (d) {
        if (!d.success || !d.counts) return;
        showBadge('navWritingTask1Badge', d.counts[1] || 0);
        showBadge('navWritingTask2Badge', d.counts[2] || 0);
        // Full-exam unread feedback — the parent badge above counts these
        // too, so without this row the number had no visible source.
        showBadge('navWritingFullBadge', d.counts.full || 0);
      })
      .catch(function () {});

    _tuitionSummary()
      .then(function (d) {
        if (d.unpaidCount > 0) showBadge('navTuitionBadge', d.unpaidCount);
        // This month's fee from day 8, or an earlier month's still unpaid
        // (server-decided): popup on every load until an admin confirms it.
        if (d.dueCount > 0) _showTuitionReminderPopup(0, true);
      })
      .catch(function () {});

    _navPart('task2Drafts', '/task2/drafts')
      .then(function (d) {
        var count = (d.drafts || []).filter(function (dr) {
          return ((dr.questionIds && dr.questionIds.length) || 0) - (dr.currentIdx || 0) > 0;
        }).length;
        if (count > 0) showBadge('navTask2Badge', count);
      })
      .catch(function () {});

    // Attendance warnings — student has hit their class's warn threshold, or
    // has already failed it on absences. Own endpoint (mirrors
    // /tuition/my/summary above); returns { classes: [] } for anyone with no
    // enrollments, so it's a no-op for non-students. One banner per class.
    _navPart('attendanceStatus', '/classes/my/attendance-status')
      .then(function (d) {
        // Keyed on the CAUSE, not the combined enrollment status: a student
        // in "warning" only because of missed homework has 0 absences and
        // must not get "Bạn đã nghỉ 0 buổi…". The absence banner starts at
        // half the allowed absences (server-side attendanceLevel). Older
        // payloads without the level fields fall back to the status.
        (d && d.classes || []).forEach(function (info) {
          var aLevel = info.attendanceLevel || (info.status === 'failed' ? 'fail' : info.status === 'warning' ? 'warn' : 'ok');
          if (info.status === 'failed' && aLevel === 'fail') _showAttendanceFailedBanner(info);
          else if (info.status === 'failed' && info.homeworkLevel === 'fail') _showHomeworkFailedBanner(info);
          else if (aLevel === 'warn' || aLevel === 'fail') _showAttendanceWarningBanner(info);
        });
      })
      .catch(function () {});

    // Homework warning — student has missed full homework completion past
    // their class's threshold (assignmentService). Homework still within its
    // deadline is never nagged about, except in its last 24 h (d.dueSoon).
    _navPart('homeworkSummary', '/assignments/mine/summary')
      .then(function (d) {
        // Locked homework is the more actionable message (it names what to
        // do next), so it replaces the generic warning banner.
        if (!d) return;
        if (d.lock && d.lock.lockedCount) _showHomeworkLockBanner(d.lock);
        else if (d.warn && d.warning) _showHomeworkWarningBanner(d.warning);
        (d.dueSoon || []).forEach(_showHomeworkDueSoonBanner);
      })
      .catch(function () {});

    // Refresh plan silently and show expiry warning if needed.
    // AuthService.refreshPlan() centralizes the "hit /auth/me, touch
    // lastLoginAt, merge plan fields into the cached user" logic that used
    // to live only here — nav.js now just decides whether to show the
    // expiry banner from the result.
    if (window.AuthService) {
      // Same as AuthService.refreshPlan(), with the /auth/me body taken from
      // the nav summary.
      _navPart('me', '/auth/me')
        .then(window.AuthService.applyMePayload)
        .catch(function () { return null; })
        .then(function (u) {
        if (!u) return;
        if (u.plan === 'premium' && u.planExpiresAt) {
          var daysLeft = Math.ceil((new Date(u.planExpiresAt) - Date.now()) / 86400000);
          if (daysLeft >= 0 && daysLeft <= 7) _showExpiryBanner(daysLeft);
        }
        // Deliberately not sessionStorage-dismissed like the expiry banner —
        // the whole point is it keeps showing on every visit until an admin
        // clears studyReminderCount (student caught up on their work) or the
        // student pays 🔥 to skip it.
        if ((u.studyReminderCount || 0) >= 3 && !u.studyReminderSkipped) _showStudyWarningBanner(u.studyReminderCount, u.studyReminderSkipPrice);
        // Same escalation pattern, tuition side — auto-clears itself once
        // the student has no unpaid fees left (tuitionService.js), unlike
        // the study one above which needs an admin to manually reset it.
        // Threshold is 1 (not the study banner's 3): a tuition reminder only
        // ever fires for a real unpaid fee (admin click or the auto-remind
        // cron), so there's no "maybe it's nothing yet" grace period to give
        // — every reminder means money is actually owed.
        // Only while a fee billed THIS month is unpaid ("nhắc tháng nào,
        // tháng đó" — tuitionService.isBilledThisMonth): an older month's
        // debt or a fee entered ahead for a later month doesn't nag here.
        if ((u.tuitionReminderCount || 0) >= 1) {
          _tuitionSummary().then(function (d) {
            if (!(d.monthCount > 0)) return;
            _showTuitionWarningBanner(u.tuitionReminderCount);
            _showTuitionReminderPopup(u.tuitionReminderCount);
          }).catch(function () {});
        }

        if (u.role === 'student') _showShopLaunchBanner();
        if (u.role === 'student') _showStreak35Notice();
        // No vocab popups / floating cards here: the one vocab reminder is
        // 📅 Học từ vựng mỗi ngày — its card on the vocab home, plus the lock
        // on R/L/W/S/Mock when the student's class assigned a book.

        // Free-plan trial expired (24h from account creation, see
        // backend/utils/plan.js's hasFullAccess) — surface the paywall
        // proactively rather than waiting for the student to hit a locked
        // action. Every locked action already shows this same modal on its
        // own (reading-v2.js/listening.html/speaking.js/writing.js/
        // dashboard.js), so this is purely "tell them right away" on top.
        // planExpiresAt distinguishes the two copies: backend/middleware/
        // auth.js deliberately no longer clears it when downgrading an
        // expired premium account to free, so its presence here means
        // "this account WAS premium and it just lapsed" (renew copy)
        // rather than "this is a free account whose 3-day trial ran out"
        // (trial-expired copy).
        if (u.role === 'student' && !window.AuthService.hasPremiumAccess(u)) {
          _showTrialExpiredModalOnce(0, u.planExpiresAt ? 'premium_expired' : 'trial_expired');
        }
      });
    }
  }

  function _showExpiryBanner(daysLeft) {
    if (sessionStorage.getItem('expiry-banner-dismissed')) return;
    var isUrgent = daysLeft <= 3;
    var bg = isUrgent
      ? 'linear-gradient(90deg,#dc2626,#ef4444)'
      : 'linear-gradient(90deg,#d97706,#f59e0b)';
    var msg = daysLeft === 0
      ? 'Gói Premium của bạn hết hạn hôm nay!'
      : ('Gói Premium còn ' + daysLeft + ' ngày. Gia hạn ngay để không bị gián đoạn!');
    var banner = document.createElement('div');
    banner.id = 'nav-expiry-banner';
    banner.style.cssText = 'position:fixed;top:var(--nav-height,64px);left:0;right:0;z-index:997;display:flex;align-items:center;justify-content:center;gap:12px;padding:8px 16px;font-size:13px;font-weight:600;color:#fff;background:' + bg + ';box-shadow:0 2px 8px rgba(0,0,0,.15)';
    banner.innerHTML =
      '<span style="flex:1;text-align:center">' + msg + '</span>' +
      '<button type="button" onclick="if(window.openUpgradeModal)openUpgradeModal();else location.href=\'/app/profile?focus=plan\'" style="color:#fff;background:rgba(255,255,255,.25);border:none;border-radius:6px;padding:4px 10px;font-size:12px;font-family:inherit;cursor:pointer;white-space:nowrap">Gia hạn</button>' +
      '<button style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px;line-height:1;padding:2px 4px;flex-shrink:0" title="Đóng">&times;</button>';
    document.body.insertBefore(banner, document.getElementById('globalTopNav').nextSibling);

    // A fixed-position banner would otherwise sit on top of whatever the
    // page renders just below the nav (question cards, page headers, ...).
    // Reserve real space for it — same idea as --nav-height/has-global-nav
    // above — measured rather than hardcoded since the message wraps to
    // two lines on narrow screens.
    function applyOffset() {
      document.documentElement.style.setProperty('--expiry-banner-height', banner.offsetHeight + 'px');
    }
    applyOffset();
    window.addEventListener('resize', applyOffset);

    banner.querySelector('button').addEventListener('click', function () {
      sessionStorage.setItem('expiry-banner-dismissed', '1');
      window.removeEventListener('resize', applyOffset);
      document.documentElement.style.removeProperty('--expiry-banner-height');
      banner.remove();
    });
  }

  // Student has been poked by an admin (missing vocab practice / incomplete
  // homework) 3+ times — see routes/admin/users.js's POST /:id/remind.
  // Fixed + reuses the SAME --expiry-banner-height var the premium-expiry
  // banner (and a dozen page-specific stylesheets' sticky-header/padding
  // rules) already read, additively, rather than introducing a second CSS
  // var nothing else would know to account for. If the expiry banner is
  // also showing, this stacks directly below it. No dismiss-persistence on
  // purpose — closing it only hides it for this page view; it reappears on
  // the next page load until an admin resets the counter or the
  // student skips it with 🔥 (_openStudySkipDialog).
  function _showStudyWarningBanner(count, skipPrice) {
    var baseOffset = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--expiry-banner-height')) || 0;
    var banner = document.createElement('div');
    banner.id = 'nav-study-warning-banner';
    banner.style.cssText = 'position:fixed;top:calc(var(--nav-height,64px) + ' + baseOffset + 'px);left:0;right:0;z-index:996;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 12px;padding:8px 16px;font-size:13px;font-weight:600;color:#fff;background:linear-gradient(90deg,#b91c1c,#dc2626);box-shadow:0 2px 8px rgba(0,0,0,.15)';
    banner.innerHTML =
      '<span style="flex:1 1 260px;text-align:center">⚠️ Bạn đã bị nhắc nhở <strong>' + count + ' lần</strong> về việc học từ vựng / làm bài tập chưa đầy đủ. Hãy chăm chỉ ôn tập nhé!</span>' +
      '<span style="display:flex;align-items:center;gap:8px;flex-shrink:0">' +
      (skipPrice > 0 ? '<button type="button" class="nav-study-skip" style="color:#b91c1c;background:#fff;border:none;border-radius:6px;padding:4px 10px;font-size:12px;font-weight:700;font-family:inherit;cursor:pointer;white-space:nowrap"><span>Bỏ qua</span> · ' + skipPrice + ' 🔥</button>' : '') +
      '<a href="/app/inbox" style="color:#fff;background:rgba(255,255,255,.25);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;white-space:nowrap">Xem hộp thư</a>' +
      '<button type="button" class="nav-study-close" style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px;line-height:1;padding:2px 4px;flex-shrink:0" title="Đóng">&times;</button></span>';
    var afterEl = document.getElementById('nav-expiry-banner') || document.getElementById('globalTopNav');
    document.body.insertBefore(banner, afterEl.nextSibling);

    function applyOffset() {
      document.documentElement.style.setProperty('--expiry-banner-height', (baseOffset + banner.offsetHeight) + 'px');
    }
    applyOffset();
    window.addEventListener('resize', applyOffset);

    function close() {
      window.removeEventListener('resize', applyOffset);
      document.documentElement.style.setProperty('--expiry-banner-height', baseOffset + 'px');
      banner.remove();
    }
    banner.querySelector('.nav-study-close').addEventListener('click', close);
    var skipBtn = banner.querySelector('.nav-study-skip');
    if (skipBtn) skipBtn.addEventListener('click', function () { _openStudySkipDialog(skipBtn, close); });
  }

  // "Bỏ qua" on the banner above: pay 🔥 from the ví lửa and it stays hidden
  // until a teacher sends another reminder (backend studyReminderService.js).
  // Price and wallet are read live, since the banner may be minutes old.
  function _openStudySkipDialog(trigger, onSkipped) {
    if (document.getElementById('nav-study-skip-overlay')) return;
    var FAIL = 'Không thực hiện được, thử lại nhé.';
    function call(opts) {
      return fetch(API + '/shop/reminder-skip', opts).then(function (r) { return r.json(); });
    }
    function toast(msg, type) { if (window.showToast) window.showToast(msg, type); }
    // The cached summary would bring the banner back on the next page
    function forgetSummary() { try { sessionStorage.removeItem(NAV_SUMMARY_KEY); } catch {} }

    trigger.disabled = true;
    call({ headers: headers }).then(function (d) {
      trigger.disabled = false;
      if (d && d.code === 'no_reminder') { forgetSummary(); onSkipped(); return; } // skipped in another tab
      if (!d || !d.success) { toast((d && d.message) || FAIL, 'error'); return; }
      if (document.getElementById('nav-study-skip-overlay')) return;
      var enough = d.wallet >= d.price;
      var btn = 'border-radius:8px;padding:10px 20px;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer;';
      var overlay = document.createElement('div');
      overlay.id = 'nav-study-skip-overlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
      overlay.innerHTML =
        '<div role="dialog" aria-modal="true" aria-labelledby="nav-study-skip-title" style="background:var(--surface,#fff);color:var(--text,#111827);border-radius:16px;max-width:400px;width:100%;padding:28px 24px;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.3)">' +
          '<h3 id="nav-study-skip-title" style="font-size:18px;font-weight:800;margin-bottom:12px">Bỏ qua nhắc nhở?</h3>' +
          '<p style="font-size:15px;margin-bottom:10px"><span>Giá</span>: <strong>' + d.price + ' 🔥</strong> · <span>Ví lửa của bạn</span>: <strong>' + d.wallet + ' 🔥</strong></p>' +
          '<p style="font-size:14px;color:var(--text2,#6b7280);line-height:1.6;margin-bottom:18px">' +
            (enough
              ? 'Thanh nhắc nhở sẽ ẩn đến khi thầy/cô nhắc bạn lần nữa. Lần bỏ qua sau đắt gấp 1,5. Chuỗi streak không bị trừ.'
              : 'Ví lửa chưa đủ — học thêm để kiếm 🔥 nhé!') + '</p>' +
          '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
            '<button type="button" class="nav-study-skip-no" style="' + btn + 'background:transparent;color:var(--text2,#6b7280);border:1px solid var(--border,#e5e7eb)">Đóng</button>' +
            (enough ? '<button type="button" class="nav-study-skip-yes" style="' + btn + 'background:#dc2626;color:#fff;border:none"><span>Bỏ qua</span> · ' + d.price + ' 🔥</button>' : '') +
          '</div>' +
        '</div>';
      document.body.appendChild(overlay);
      var no = overlay.querySelector('.nav-study-skip-no');
      var yes = overlay.querySelector('.nav-study-skip-yes');
      function shut() { overlay.remove(); if (trigger.isConnected) trigger.focus(); }
      no.addEventListener('click', shut);
      overlay.addEventListener('click', function (e) { if (e.target === overlay) shut(); });
      overlay.addEventListener('keydown', function (e) { if (e.key === 'Escape') shut(); });
      no.focus();
      if (yes) yes.addEventListener('click', function () {
        yes.disabled = true;
        call({
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
          body: JSON.stringify({ price: d.price })
        }).then(function (r) {
          shut();
          if (r && r.success) {
            forgetSummary();
            onSkipped();
            toast('Đã bỏ qua nhắc nhở. Ví lửa còn ' + r.wallet + ' 🔥', 'success');
          } else toast((r && r.message) || FAIL, 'error');
        }).catch(function () { shut(); toast(FAIL, 'error'); });
      });
    }).catch(function () { trigger.disabled = false; toast(FAIL, 'error'); });
  }

  // Tuition-payment counterpart to _showStudyWarningBanner above — same
  // stacking mechanism (reads the current --expiry-banner-height so it
  // lands below any banner already showing), separate wording/link since
  // "you've been reminded about unpaid tuition" must not be confused with
  // the study-reminder banner's "practice more vocab/exercises" message.
  function _showTuitionWarningBanner(count) {
    var baseOffset = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--expiry-banner-height')) || 0;
    var banner = document.createElement('div');
    banner.id = 'nav-tuition-warning-banner';
    banner.style.cssText = 'position:fixed;top:calc(var(--nav-height,64px) + ' + baseOffset + 'px);left:0;right:0;z-index:996;display:flex;align-items:center;justify-content:center;gap:12px;padding:8px 16px;font-size:13px;font-weight:600;color:#fff;background:linear-gradient(90deg,#b45309,#d97706);box-shadow:0 2px 8px rgba(0,0,0,.15)';
    banner.innerHTML =
      '<span style="flex:1;text-align:center">💰 Bạn có học phí chưa thanh toán (đã nhắc <strong>' + count + ' lần</strong>). Vui lòng kiểm tra và xác nhận chuyển khoản nhé!</span>' +
      '<a href="/app/tuition" style="color:#fff;background:rgba(255,255,255,.25);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;white-space:nowrap">Xem học phí</a>' +
      '<button style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px;line-height:1;padding:2px 4px;flex-shrink:0" title="Đóng">&times;</button>';
    var afterEl = document.getElementById('nav-study-warning-banner') || document.getElementById('nav-expiry-banner') || document.getElementById('globalTopNav');
    document.body.insertBefore(banner, afterEl.nextSibling);

    function applyOffset() {
      document.documentElement.style.setProperty('--expiry-banner-height', (baseOffset + banner.offsetHeight) + 'px');
    }
    applyOffset();
    window.addEventListener('resize', applyOffset);

    banner.querySelector('button').addEventListener('click', function () {
      window.removeEventListener('resize', applyOffset);
      document.documentElement.style.setProperty('--expiry-banner-height', baseOffset + 'px');
      banner.remove();
    });
  }

  // Attendance banners — same fixed + additive --expiry-banner-height stacking
  // as the study/tuition banners above. Data comes from
  // GET /api/classes/my/attendance-status (classAttendance.controller.js).
  // Not sessionStorage-dismissed: it should reappear every visit until the
  // student's attendance recovers or the class ends.
  function _renderAttendanceBanner(id, bg, html) {
    if (document.getElementById(id)) return;
    var baseOffset = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--expiry-banner-height')) || 0;
    var banner = document.createElement('div');
    banner.id = id;
    banner.style.cssText = 'position:fixed;top:calc(var(--nav-height,64px) + ' + baseOffset + 'px);left:0;right:0;z-index:996;display:flex;align-items:center;justify-content:center;gap:12px;padding:8px 16px;font-size:13px;font-weight:600;color:#fff;background:' + bg + ';box-shadow:0 2px 8px rgba(0,0,0,.15)';
    banner.innerHTML = html +
      '<button style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px;line-height:1;padding:2px 4px;flex-shrink:0" title="Đóng">&times;</button>';
    var afterEl = document.getElementById('nav-tuition-warning-banner') || document.getElementById('nav-study-warning-banner') || document.getElementById('nav-expiry-banner') || document.getElementById('globalTopNav');
    document.body.insertBefore(banner, afterEl.nextSibling);

    function applyOffset() {
      document.documentElement.style.setProperty('--expiry-banner-height', (baseOffset + banner.offsetHeight) + 'px');
    }
    applyOffset();
    window.addEventListener('resize', applyOffset);
    banner.querySelector('button').addEventListener('click', function () {
      window.removeEventListener('resize', applyOffset);
      document.documentElement.style.setProperty('--expiry-banner-height', baseOffset + 'px');
      banner.remove();
    });
  }

  // The level is judged on absenceEquivalent (absences + late/ratio), so the
  // banner shows that number — absentTotal alone reads "nghỉ 0 buổi" for a
  // student who is here only because of lateness.
  function _attnUsed(info) {
    var used = info.absenceEquivalent != null ? info.absenceEquivalent : info.absentTotal;
    var s = '<strong>' + used + ' buổi</strong>';
    if (info.lateCount) s += ' (gồm ' + info.lateCount + ' lần đi trễ quy đổi)';
    return s;
  }

  function _showAttendanceWarningBanner(info) {
    _renderAttendanceBanner(
      'nav-attendance-warning-banner',
      'linear-gradient(90deg,#b91c1c,#dc2626)',
      '<span style="flex:1;text-align:center">⚠️ Bạn đã nghỉ ' + _attnUsed(info) + ' ở lớp <strong>' + _escAttn(info.className) + '</strong>. ' +
      'Tối đa được phép nghỉ <strong>' + info.maxAbsencesAllowed + '</strong> buổi, còn lại <strong>' + info.remaining + '</strong>. ' +
      'Vui lòng chú ý lịch học để không bị rớt khóa.</span>'
    );
  }

  function _showAttendanceFailedBanner(info) {
    var absent = info.absenceEquivalent != null ? info.absenceEquivalent : info.absentTotal;
    _renderAttendanceBanner(
      'nav-attendance-failed-banner',
      'linear-gradient(90deg,#7f1d1d,#991b1b)',
      '<span style="flex:1;text-align:center">⛔ Bạn đã không đạt yêu cầu chuyên cần của lớp <strong>' + _escAttn(info.className) + '</strong> ' +
      '(nghỉ <strong>' + absent + '/' + info.maxAbsencesAllowed + '</strong> buổi' + (info.lateCount ? ', gồm ' + info.lateCount + ' lần đi trễ quy đổi' : '') + '). Vui lòng liên hệ giáo viên.</span>'
    );
  }

  function _showHomeworkFailedBanner(info) {
    _renderAttendanceBanner(
      'nav-homework-failed-banner',
      'linear-gradient(90deg,#7f1d1d,#991b1b)',
      '<span style="flex:1;text-align:center">⛔ Bạn đã không đạt yêu cầu bài tập của lớp <strong>' + _escAttn(info.className) + '</strong> ' +
      '(thiếu <strong>' + info.homeworkMissedCount + '/' + info.homeworkFailThreshold + '</strong> bài). Vui lòng liên hệ giáo viên.</span>'
    );
  }

  function _showHomeworkWarningBanner(w) {
    var parts = ['⚠️ Bạn đang thiếu <strong>' + w.missedCount + ' bài tập</strong> (quá hạn chưa hoàn thành)'];
    if (w.className) parts.push(' ở lớp <strong>' + _escAttn(w.className) + '</strong>');
    parts.push('. ');
    parts.push('Vui lòng hoàn thành homework đúng hạn để theo kịp tiến độ lớp học.');
    _renderAttendanceBanner(
      'nav-homework-warning-banner',
      'linear-gradient(90deg,#b45309,#d97706)',
      '<span style="flex:1;text-align:center">' + parts.join('') + '</span>' +
      '<a href="/app/dashboard" style="color:#fff;background:rgba(255,255,255,.25);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;white-space:nowrap">Xem bài tập</a>'
    );
  }

  // Unfinished homework due within 24 h, one banner per class
  // (assignmentService.dueSoonByClass).
  function _showHomeworkDueSoonBanner(c) {
    var first = c.items[0];
    var d = new Date(first.deadline);
    var p2 = function (n) { return String(n).padStart(2, '0'); };
    var due = p2(d.getHours()) + ':' + p2(d.getMinutes()) + ' ' + p2(d.getDate()) + '/' + p2(d.getMonth() + 1);
    var html = '⏰ Bài tập sắp hết hạn: <strong>' + _escAttn(first.title) + '</strong> (hạn <strong>' + due + '</strong>)' +
      (c.items.length > 1 ? ' và <strong>' + (c.items.length - 1) + '</strong> bài khác' : '') +
      ' · lớp <strong>' + _escAttn(c.className) + '</strong>. ';
    if (c.missedCount < c.failThreshold) {
      html += 'Bạn đang thiếu <strong>' + c.missedCount + '/' + c.failThreshold + '</strong> bài — thiếu đủ <strong>' + c.failThreshold + '</strong> bài sẽ rớt khóa.';
    }
    _renderAttendanceBanner(
      'nav-homework-due-banner-' + c.classId,
      'linear-gradient(90deg,#b45309,#d97706)',
      '<span style="flex:1;text-align:center">' + html + '</span>' +
      '<a href="/app/dashboard?focus=homework-card" style="color:#fff;background:rgba(255,255,255,.25);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;white-space:nowrap">Làm ngay</a>'
    );
  }

  // Homework lock (assignmentService.applyHomeworkLocks): too many old
  // assignments left incomplete → newer ones can't be started.
  function _showHomeworkLockBanner(lock) {
    var old = (lock.pendingOld || []).length;
    _renderAttendanceBanner(
      'nav-homework-lock-banner',
      'linear-gradient(90deg,#b91c1c,#ea580c)',
      '<span style="flex:1;text-align:center">🔒 Bạn còn <strong>' + old + ' bài tập cũ</strong> đã quá hạn nên <strong>' +
      lock.lockedCount + ' bài tập mới</strong> đang bị khoá. Hãy làm xong bài cũ để mở khoá bài mới.</span>' +
      '<a href="/app/dashboard?focus=homework-card" style="color:#fff;background:rgba(255,255,255,.25);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;white-space:nowrap">Làm bài cũ</a>'
    );
  }

  function _escAttn(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // One-time popup explaining the new "35 words/day" streak-eligibility
  // rule (backend: streakBonusService.reachedDailyWordThreshold) — added
  // after several students were farming the streak by saving a single
  // throwaway vocab word a day. Shown once ever per browser (localStorage,
  // not sessionStorage — this is an announcement, not a per-visit warning)
  // to every logged-in student.
  // Guards against stacking on top of learning-popups.js's goal-setup/
  // today's-plan modal (js/learning-popups.js's #lp-overlay, fired from
  // dashboard.js's own independent async chain around the same page
  // load) — both are full-screen one-time-ever/once-a-day overlays with
  // no shared coordinator, so without this a student could see this
  // notice's "Đã hiểu" button visibly stacked behind the goal modal.
  // Safe to just skip rather than queue: neither notice below marks
  // itself as "seen" unless it actually renders, so it simply tries
  // again on the student's next page load instead.
  function _learningModalOpen() {
    var el = document.getElementById('lp-overlay');
    return !!(el && el.classList.contains('open'));
  }

  // A full-screen skill activity is on screen (Reading/Listening exam, full
  // mock test, answer review, or a vocab quiz). Every such screen calls
  // window.hideTopNav(), which drops body.has-global-nav — a reliable
  // cross-page signal. nav.js's one-time announcement / nudge popups must
  // not drop a backdrop over a live timed exam (or an answer-review screen);
  // they re-check on the student's next page load instead (none mark
  // themselves "seen" unless they actually render).
  function _fullscreenActivityActive() {
    if (document.body && !document.body.classList.contains('has-global-nav')) return true;
    try { if (typeof window._isActivePractice === 'function' && window._isActivePractice()) return true; } catch {}
    return false;
  }

  // Route a full-screen notice through the shared one-at-a-time popup queue
  // (js/shared/popup-queue.js) so it never lands stacked on top of the
  // goal-setup / badge / review modals. Falls back to showing immediately
  // when the queue script isn't on the page.
  // One /tuition/my/summary per page load, shared by the nav badge and the
  // reminder banner/popup trigger.
  var _tuitionSummaryP; // no initializer: the badge code above calls this before this line runs
  function _tuitionSummary() {
    if (!_tuitionSummaryP) _tuitionSummaryP = _navPart('tuitionSummary', '/tuition/my/summary');
    return _tuitionSummaryP;
  }

  function _queueNotice(opts) {
    if (window.PopupQueue) window.PopupQueue.enqueue(opts);
    else opts.show(function () {});
  }

  // Tuition reminder popup — on top of the dismissible banner above, a
  // student who has been reminded (tuitionReminderCount >= 1) gets a modal
  // once per session ("mỗi lần online"), for as long as any fee stays unpaid.
  // No "don't show again": it stops only when the admin confirms payment,
  // which resets tuitionReminderCount to 0 server-side
  // (tuitionService.resetTuitionReminderCountIfCaughtUp).
  // On top of that, once an unpaid fee is due — from day 8 (VN time) of its
  // month, and any day for an earlier month's fee still unconfirmed
  // (summary.dueCount from tuitionService.getMySummary) — the student gets it
  // on EVERY page load, with no once-per-session limit and on into later
  // months, until an admin marks the fees paid; the student's own
  // "Tôi đã chuyển khoản" only changes the wording.
  var TUITION_POPUP_SESSION_KEY = 'ews_tuition_popup_shown';
  function _showTuitionReminderPopup(count, dueWindow) {
    if (!dueWindow) {
      try { if (sessionStorage.getItem(TUITION_POPUP_SESSION_KEY)) return; } catch {}
    }
    // Same id for both triggers, so the queue never shows it twice per load.
    _queueNotice({
      id: 'nav-tuition-reminder', priority: 45, until: '#nav-tuition-popup-overlay',
      show: function (done) { _renderTuitionReminderPopup(count, done); }
    });
  }
  function _renderTuitionReminderPopup(count, done) {
    if (_fullscreenActivityActive()) { done(); return; } // retries next load
    if (page === 'tuition.html' || _appRoute() === '/tuition') { done(); return; } // already looking at it
    var headers = window.AuthService ? window.AuthService.authHeader() : {};
    fetch(API + '/tuition/my/summary', { headers: headers })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        // Cached count can be stale (admin just confirmed) — trust the live summary.
        if (!d || !d.success || _fullscreenActivityActive()) { done(); return; }
        var dueMode = d.dueCount > 0;
        if (!dueMode && !(count >= 1 && d.monthCount > 0)) { done(); return; }
        if (!dueMode) { try { sessionStorage.setItem(TUITION_POPUP_SESSION_KEY, '1'); } catch {} }

        // Due mode: every due fee — this month's (from day 8) plus any earlier
        // month's still unconfirmed (summary.due*). Otherwise this month's only.
        var n = dueMode ? d.dueCount : d.monthCount;
        var total = Number((dueMode ? d.dueTotal : d.monthTotal) || 0).toLocaleString('vi-VN');
        var awaiting = ((dueMode ? d.dueAwaitingCount : d.monthAwaitingCount) || 0) >= n;
        var body = awaiting
          ? 'Bạn đã báo chuyển khoản <strong>' + n + ' khoản</strong> học phí (tổng <strong>' + total + ' VND</strong>). ' +
            'Thông báo này sẽ tự tắt khi admin xác nhận đã nhận được tiền.'
          : dueMode
            ? (d.overdue ? 'Bạn đã <strong>quá hạn</strong> đóng học phí (hạn là ngày 10 hằng tháng). ' : 'Hạn đóng học phí là <strong>ngày 10 hằng tháng</strong>. ') +
              'Bạn còn <strong>' + n + ' khoản</strong> học phí chưa thanh toán' + (d.pastDueCount > 0 ? ' (có khoản của tháng trước)' : '') + ', ' +
              'tổng cộng <strong>' + total + ' VND</strong>. Vui lòng chuyển khoản và bấm “Tôi đã chuyển khoản” trong trang Học phí. ' +
              'Thông báo này sẽ hiện mỗi lần bạn mở web cho đến khi admin xác nhận đã nhận học phí.'
            : 'Bạn còn <strong>' + n + ' khoản</strong> học phí tháng này chưa thanh toán, tổng cộng <strong>' + total + ' VND</strong> ' +
              '(đã được nhắc <strong>' + count + ' lần</strong>). Học phí cần thanh toán trong <strong>tuần đầu tiên</strong> kể từ ngày khai giảng. ' +
              'Vui lòng chuyển khoản và bấm “Tôi đã chuyển khoản” trong trang Học phí.';

        var overlay = document.createElement('div');
        overlay.id = 'nav-tuition-popup-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
        overlay.innerHTML =
          '<div role="dialog" aria-modal="true" aria-labelledby="nav-tuition-popup-title" style="background:var(--surface,#fff);color:var(--text,#111827);border-radius:16px;max-width:420px;width:100%;padding:28px 24px;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.3)">' +
            '<div style="font-size:44px;margin-bottom:10px">💰</div>' +
            '<h3 id="nav-tuition-popup-title" style="font-size:18px;font-weight:800;margin-bottom:10px">' + (awaiting ? 'Đang chờ xác nhận học phí' : dueMode ? (d.overdue ? 'Quá hạn đóng học phí' : 'Đến hạn đóng học phí') : 'Nhắc nhở học phí') + '</h3>' +
            '<p style="font-size:14px;color:var(--text2,#6b7280);line-height:1.65;margin-bottom:18px;text-align:left">' + body + '</p>' +
            '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">' +
              '<button type="button" id="nav-tuition-popup-later" style="background:transparent;color:var(--text2,#6b7280);border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:10px 20px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit">Để sau</button>' +
              '<a href="/app/tuition" id="nav-tuition-popup-go" style="background:#d97706;color:#fff;border-radius:8px;padding:10px 24px;font-size:14px;font-weight:700;text-decoration:none">Xem học phí</a>' +
            '</div>' +
          '</div>';
        document.body.appendChild(overlay);
        document.getElementById('nav-tuition-popup-later').addEventListener('click', function () { overlay.remove(); });
        // Inside the React app the link changes route without a page load.
        document.getElementById('nav-tuition-popup-go').addEventListener('click', function () { overlay.remove(); });
      })
      .catch(function () { done(); });
  }

  // "Bạn có tin nhắn mới" — a teacher/admin sent this student a must-read
  // message from the class page (backend classMessageService). Raised from
  // the inbox-badge poll (unread-count's mustReadCount), so it also catches
  // a message arriving mid-visit. Shows once per page load — "Để sau" only
  // hides it for this page — and stops for good only once every such
  // message has been opened in inbox.html (which marks it read).
  var _mustReadState = 0; // 0 idle · 1 queued · 2 shown on this page
  function _onInboxPage() { return page === 'inbox.html' || _appRoute() === '/inbox'; }
  // A route of the React app counts as a new page: "Để sau" lasts until then.
  window.addEventListener('ews:route', function () {
    if (_mustReadState === 2 && !document.getElementById('nav-mustread-overlay')) _mustReadState = 0;
  });
  function _showMustReadPopup() {
    if (_mustReadState || _onInboxPage()) return;
    _mustReadState = 1;
    _queueNotice({
      id: 'nav-must-read', priority: 50, until: '#nav-mustread-overlay',
      show: _renderMustReadPopup
    });
  }
  function _renderMustReadPopup(done) {
    if (_fullscreenActivityActive() || _onInboxPage()) { _mustReadState = 0; done(); return; } // next poll retries
    var headers = window.AuthService ? window.AuthService.authHeader() : {};
    fetch(API + '/user/messages/must-read', { headers: headers })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var list = (d && d.success && d.messages) || [];
        if (!list.length || _fullscreenActivityActive()) { _mustReadState = 0; done(); return; }
        _mustReadState = 2;

        var items = list.slice(0, 5).map(function (m) {
          var when = m.createdAt ? new Date(m.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';
          return '<a href="/app/inbox?msg=' + encodeURIComponent(m._id) + '" style="display:block;padding:10px 12px;border:1px solid var(--border,#e5e7eb);border-radius:10px;margin-bottom:8px;text-decoration:none;color:inherit;text-align:left">' +
            '<div style="font-weight:700;font-size:14px">✉️ ' + _escAttn(m.subject || '(không tiêu đề)') + '</div>' +
            '<div style="font-size:12px;color:var(--text2,#6b7280);margin-top:2px">Từ ' + _escAttn(m.fromName) + (when ? ' · ' + when : '') + '</div>' +
          '</a>';
        }).join('');
        var more = list.length > 5 ? '<div style="font-size:12px;color:var(--text2,#6b7280);margin-bottom:8px">… và ' + (list.length - 5) + ' tin nhắn khác</div>' : '';

        var overlay = document.createElement('div');
        overlay.id = 'nav-mustread-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
        overlay.innerHTML =
          '<div role="dialog" aria-modal="true" aria-labelledby="nav-mustread-title" style="background:var(--surface,#fff);color:var(--text,#111827);border-radius:16px;max-width:440px;width:100%;max-height:90vh;overflow:auto;padding:26px 22px;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.3)">' +
            '<div style="font-size:44px;margin-bottom:8px">📩</div>' +
            '<h3 id="nav-mustread-title" style="font-size:18px;font-weight:800;margin-bottom:6px">Bạn có ' + list.length + ' tin nhắn mới</h3>' +
            '<p style="font-size:13px;color:var(--text2,#6b7280);margin-bottom:14px">Giáo viên vừa gửi tin nhắn riêng cho bạn. Thông báo này sẽ hiện lại cho đến khi bạn mở đọc.</p>' +
            items + more +
            '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
              '<button type="button" id="nav-mustread-later" style="background:transparent;color:var(--text2,#6b7280);border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:10px 20px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit">Để sau</button>' +
              '<a href="/app/inbox?msg=' + encodeURIComponent(list[0]._id) + '" style="background:var(--brand,#2563eb);color:#fff;border-radius:8px;padding:10px 24px;font-size:14px;font-weight:700;text-decoration:none">Đọc ngay</a>' +
            '</div>' +
          '</div>';
        document.body.appendChild(overlay);
        document.getElementById('nav-mustread-later').addEventListener('click', function () { overlay.remove(); });
        // Inside the React app the link changes route without a page load.
        overlay.addEventListener('click', function (e) {
          if (e.target.closest && e.target.closest('a[href]')) overlay.remove();
        });
      })
      .catch(function () { _mustReadState = 0; done(); });
  }

  // Cửa hàng lửa launch announcement — a time-boxed banner, 5 days from
  // 17/10/2026 through 21/10/2026 (Vietnam time), then it switches itself
  // off; no admin action or redeploy needed. Same fixed + additive
  // --expiry-banner-height stacking as the banners above. Closing it hides
  // it for the rest of that day only (localStorage keyed by date), so it
  // comes back once a day for the whole launch window without nagging on
  // every page. Not on shop.html itself, nor over a live exam/practice.
  var SHOP_LAUNCH_START = Date.parse('2026-10-17T00:00:00+07:00');
  var SHOP_LAUNCH_END = Date.parse('2026-10-22T00:00:00+07:00');
  var SHOP_LAUNCH_DISMISS_KEY = 'ews_shop_launch_banner_dismissed';
  function _showShopLaunchBanner() {
    var now = Date.now();
    if (now < SHOP_LAUNCH_START || now >= SHOP_LAUNCH_END) return;
    if (/\/shop(\.html)?$/.test(location.pathname)) return;
    if (_fullscreenActivityActive()) return;
    if (document.getElementById('nav-shop-launch-banner')) return;
    var today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
    try { if (localStorage.getItem(SHOP_LAUNCH_DISMISS_KEY) === today) return; } catch {}

    var daysLeft = Math.ceil((SHOP_LAUNCH_END - now) / 86400000);
    var baseOffset = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--expiry-banner-height')) || 0;
    var banner = document.createElement('div');
    banner.id = 'nav-shop-launch-banner';
    banner.style.cssText = 'position:fixed;top:calc(var(--nav-height,64px) + ' + baseOffset + 'px);left:0;right:0;z-index:996;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 12px;padding:8px 16px;font-size:13px;font-weight:600;color:#fff;background:linear-gradient(90deg,#be123c,#ea580c,#f59e0b);box-shadow:0 2px 8px rgba(0,0,0,.15)';
    banner.innerHTML =
      '<span style="flex:1 1 260px;text-align:center">🎉 <strong>Cửa hàng lửa 🔥 chính thức ra mắt!</strong> Dùng ví lửa đổi Búa, Khiên Băng, Vương Miện Lửa, linh thú… rồi cùng <strong>đua top BXH</strong> nào! 🏆' +
        (daysLeft > 1 ? ' <span style="opacity:.85;font-weight:500">(còn ' + daysLeft + ' ngày khai trương)</span>' : '') + '</span>' +
      '<span style="display:flex;align-items:center;gap:8px;flex-shrink:0">' +
        '<a href="/app/shop" style="color:#be123c;background:#fff;border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;font-weight:700;white-space:nowrap">Vào cửa hàng</a>' +
        '<a href="/app/leaderboard" style="color:#fff;background:rgba(255,255,255,.25);border-radius:6px;padding:4px 10px;text-decoration:none;font-size:12px;white-space:nowrap">Xem BXH</a>' +
        '<button type="button" style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px;line-height:1;padding:2px 4px" title="Đóng">&times;</button>' +
      '</span>';
    var shown = document.querySelectorAll('[id^="nav-"][id$="-banner"]');
    var afterEl = shown.length ? shown[shown.length - 1] : document.getElementById('globalTopNav');
    if (!afterEl) return;
    document.body.insertBefore(banner, afterEl.nextSibling);

    function applyOffset() {
      document.documentElement.style.setProperty('--expiry-banner-height', (baseOffset + banner.offsetHeight) + 'px');
    }
    applyOffset();
    window.addEventListener('resize', applyOffset);

    banner.querySelector('button').addEventListener('click', function () {
      try { localStorage.setItem(SHOP_LAUNCH_DISMISS_KEY, today); } catch {}
      window.removeEventListener('resize', applyOffset);
      document.documentElement.style.setProperty('--expiry-banner-height', baseOffset + 'px');
      banner.remove();
    });
  }

  var STREAK35_NOTICE_KEY = 'ews_seen_streak35_notice';
  function _showStreak35Notice() {
    if (localStorage.getItem(STREAK35_NOTICE_KEY)) return;
    _queueNotice({
      id: 'nav-streak35', priority: 10, until: '#nav-streak35-notice-overlay',
      show: _renderStreak35Notice
    });
  }
  function _renderStreak35Notice() {
    if (localStorage.getItem(STREAK35_NOTICE_KEY)) return;
    if (_fullscreenActivityActive()) return; // don't cover a live exam — retries next load

    var overlay = document.createElement('div');
    overlay.id = 'nav-streak35-notice-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
    overlay.innerHTML =
      '<div style="background:var(--surface,#fff);color:var(--text,#111827);border-radius:16px;max-width:420px;width:100%;padding:28px 24px;text-align:center;box-shadow:0 16px 48px rgba(0,0,0,.3)">' +
        '<div style="font-size:44px;margin-bottom:10px">🔥📖</div>' +
        '<h3 style="font-size:18px;font-weight:800;margin-bottom:10px">Cập nhật cơ chế giữ chuỗi lửa 🔥</h3>' +
        '<p style="font-size:14px;color:var(--text2,#6b7280);line-height:1.65;margin-bottom:18px;text-align:left">' +
          'Để chuỗi lửa phản ánh đúng việc học thật, từ nay mỗi ngày bạn cần <strong>học đủ số từ vựng mục tiêu trong ngày</strong> ' +
          '(mặc định 35 từ, tăng dần theo band mục tiêu bạn đặt ở Hồ sơ: 6.0 → 50 từ, 7.0 → 70 từ). ' +
          'Tính gộp: thêm từ mới, đổi trạng thái ôn từ, hoặc làm quiz từ vựng trong ngày.' +
        '</p>' +
        '<button id="nav-streak35-notice-close" style="background:var(--brand,#e53935);color:#fff;border:none;border-radius:8px;padding:10px 28px;font-size:14px;font-weight:700;cursor:pointer">Đã hiểu</button>' +
      '</div>';
    document.body.appendChild(overlay);

    document.getElementById('nav-streak35-notice-close').addEventListener('click', function () {
      localStorage.setItem(STREAK35_NOTICE_KEY, '1');
      overlay.remove();
    });
  }

  // The vocab home is served at /dashboard.html, /dashboard and /vocabulary
  // (see frontend/_redirects) — and /app/dashboard in the React app.
  function _onVocabHomePage() {
    var p = location.pathname.replace(/\/+$/, '');
    if (/^\/app(\/|$)/.test(p)) return _onVocabAppRoute(); // other React pages are not the vocab home
    return p === '/dashboard' || p === '/dashboard.html' || p === '/vocabulary' || p === '';
  }

  // Free-plan trial expired — shows the shared upgrade paywall
  // (js/upgrade-modal.js) once per browser session (sessionStorage, not
  // localStorage — a JWT session can persist across many days/browser
  // restarts without a real re-login, so "once per session" is the closest
  // practical proxy to "once per login" without spamming the modal on
  // every single page navigation within one sitting).
  var TRIAL_EXPIRED_SHOWN_KEY = 'ews_trial_expired_shown';
  function _showTrialExpiredModalOnce(attempt, reason) {
    if (sessionStorage.getItem(TRIAL_EXPIRED_SHOWN_KEY)) return;
    if (typeof window.openUpgradeModal !== 'function') {
      // Defense-in-depth: correctness normally comes from upgrade-modal.js
      // loading before nav.js in every page's <script> order, but a future
      // page that gets that order wrong shouldn't silently lose this modal
      // (the sessionStorage flag below is also deliberately NOT set until
      // this actually succeeds) — retry briefly instead of giving up.
      attempt = attempt || 0;
      if (attempt < 20) setTimeout(function () { _showTrialExpiredModalOnce(attempt + 1, reason); }, 100);
      return;
    }
    sessionStorage.setItem(TRIAL_EXPIRED_SHOWN_KEY, '1');
    window.openUpgradeModal(reason || 'trial_expired');
  }
})();
