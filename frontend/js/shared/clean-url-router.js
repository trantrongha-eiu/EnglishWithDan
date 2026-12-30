/**
 * shared/clean-url-router.js — CleanUrlRouter
 *
 * Production (Render Static Site) does NOT apply frontend/_redirects, but it
 * does serve 404.html for any unknown path. 404.html loads this file first and,
 * when the path is one of ours, location.replace()s to the real page. Only
 * truly unknown paths show the 404 page.
 *
 * Every student page lives in the React app (/app/…, source: student-src).
 * Two kinds of old address land here:
 *
 * 1. Retired static pages (/reading.html, /dashboard.html?view=…, /profile#plan
 *    …). Their redirect stubs were deleted on 2026-12-05; old links in emails,
 *    messages and bookmarks still work through LEGACY below. (Render keeps
 *    serving a copy of a deleted file, so an old stub may still answer first —
 *    it redirects to the same place.)
 * 2. Shareable clean forms (every one also accepts a trailing slash):
 *   /reading/test/:id[/practice|/simulation]      full test
 *   /reading/review/:id                           past full-test review
 *   /reading/practice/:id[/practice|/simulation]  one passage (Bài lẻ)
 *   /reading/single[/:category]                   Bài lẻ list (passage1..3, actual-test)
 *   /reading/tips[/:tip]                          Reading Tips (one lesson)
 *   /listening/…                                  same shapes; single/:part is 1-4|actual
 *   /writing/task1|task2[/:id[/practice|/simulation]]
 *   /writing/task1-grammar[/:skill]               Task 1 Grammar
 *   /writing/exam[/practice|/simulation]  /writing/tips[/:tip]  /writing/samples
 *   /speaking/tips[/:tip]  /speaking/practice|history|materials  /speaking/question/:id
 *   /speaking/part2[/:story]                      Part 2 · 7 câu chuyện gốc
 *   /essential-grammar/:lesson  /dictation/:sectionId  /shadowing/:lesson  /vocab/lesson/:id  …
 *   /test-dau-vao  /test-dau-vao/ket-qua/:attemptId   (also /entrance-test/…)
 *   /phu-huynh                                    parent view (link sent to parents)
 *
 * The original query string is kept (minus the retired ?legacy=1) and so is
 * the #hash, unless a rule turns it into a query param.
 */
(function () {
  'use strict';

  var MODE = '(?:/(practice|simulation))?';
  var SEG = '([^/]+)';

  function exam(m) { return m ? '&exam=' + m : ''; }
  function opt(key, v) { return v ? '&' + key + '=' + v : ''; }

  // ── Retired static pages: /<name>.html and /<name> ──
  // Pages whose old link only needs the new path (query kept as is).
  var SAME = {
    'reading': '/app/reading', 'listening': '/app/listening', 'writing': '/app/writing', 'speaking': '/app/speaking',
    'dictation': '/app/dictation', 'shadowing': '/app/shadowing', 'essential-grammar': '/app/essential-grammar',
    'writing-practice': '/app/writing-practice',
    'task1-practice': '/app/task1-practice', 'speaking-part2': '/app/speaking-part2',
    'task2-template': '/app/task2-template', 'task2-practice': '/app/task2-practice',
    'task2-foundations': '/app/task2-foundations', 'reading-listening-strategy': '/app/reading-listening-strategy',
    'mock-test': '/app/mock-test', 'review-history': '/app/review-history', 'tuition': '/app/tuition',
    'inbox': '/app/inbox', 'shop': '/app/shop', 'classroom': '/app/classroom', 'lop-hoc': '/app/classroom', 'vocab-leaderboard': '/app/leaderboard',
    'writing-task1': '/app/writing-task1', 'writing-task2-course': '/app/writing-task2-course',
    'writing-1': '/app/writing-1', 'writing-2': '/app/writing-2', 'writing-3': '/app/writing-3',
    'speaking-course': '/app/speaking-course', 'speaking-1': '/app/speaking-1', 'speaking-2': '/app/speaking-2', 'speaking-3': '/app/speaking-3',
    'mindset-0': '/app/mindset-0', 'mindset-1': '/app/mindset-1',
    'mindset-2': '/app/mindset-2', 'noun-phrase-writing': '/app/writing-task1',
    // Vite pages of their own (outside the student shell)
    'parent': '/app/parent.html', 'entrance-test': '/app/entrance-test.html', 'test-dau-vao': '/app/entrance-test.html',
    // Old marketing pages
    'admin': '/admin/', 'daniel': '/courses.html', 'team': '/about.html', 'testimonial': '/',
  };

  // The vocab home (dashboard.html?view=…&mode=…) → /app/dashboard/…
  var VOCAB_MODES = { multipleChoice: 'quiz', fillBlank: 'flashcard', listening: 'listen', translation: 'translate' };
  function dashboard(ctx) {
    var q = ctx.q, e = encodeURIComponent;
    var view = q.get('view'), action = q.get('action'), m = q.get('mode');
    var bookId = q.get('bookId'), unit = q.get('unit'), lessonId = q.get('lessonId');
    ['view', 'action', 'mode', 'bookId', 'unit', 'lessonId'].forEach(function (k) { q.delete(k); });
    var mode = m ? '?mode=' + e(VOCAB_MODES[m] || m) : '';
    var r = '/app/dashboard';
    if (action === 'review-due') return r + '/practice?src=due';
    if (action === 'review-paraphrase') return r + '/practice?src=paraphrase';
    if (view === 'book' && bookId) return r + '/book/' + e(bookId) + (m && m !== 'study' ? '/practice' + mode : '');
    if (view === 'unit' && unit) return r + '/unit/' + e(unit) + mode;
    if (view === 'lesson' && lessonId) return r + '/lesson/' + e(lessonId);
    if (view === 'paraphrase' || view === 'topics') return r + '/' + view;
    if (ctx.hash === '#homework-card') { ctx.hash = ''; return r + '?focus=homework-card'; }
    return r;
  }

  // profile.html#tab / #section → ?tab= / ?focus=
  function profile(ctx) {
    var h = ctx.hash.slice(1);
    ctx.hash = '';
    if (/^(edit|security|history|inventory)$/.test(h)) ctx.q.set('tab', h);
    else if (h && h !== 'overview') ctx.q.set('focus', h);
    return '/app/profile';
  }

  var LEGACY = {
    dashboard: dashboard, vocab: dashboard, student: dashboard, vocabulary: dashboard,
    profile: profile,
    // Mục tiêu (was Hồ sơ › Mục tiêu) is 🗺️ Lộ trình của tôi since 2026-12-08
    goal: function () { return '/app/lo-trinh'; },
    // "Viết câu nâng cao" was removed 2026-12-12: its 12 structures are the
    // Task 2 Writing course, Buổi 5–11 (its ?week=&groupId= mean nothing there)
    'advanced-sentences': function (ctx) { ctx.q = new URLSearchParams(); return '/app/writing-task2-course?lesson=T2-L12'; },
  };

  // [pattern (matched against the path with trailing slashes removed), builder(m, ctx)]
  var ROUTES = [
    // Only reached if the host's /admin/* rewrite is missing: the admin app
    // turns this form back into /admin/users as it starts.
    [/^\/admin\/(.+)$/, function (m) { return '/admin/#/' + m[1]; }],

    // ── Reading ──
    [new RegExp('^/reading/test/' + SEG + MODE + '$'), function (m) { return '/app/reading?testId=' + m[1] + exam(m[2]); }],
    [new RegExp('^/reading/review/' + SEG + '$'), function (m) { return '/app/reading?review=' + m[1]; }],
    [new RegExp('^/reading/(?:practice|passage)/' + SEG + MODE + '$'), function (m) { return '/app/reading?passageId=' + m[1] + exam(m[2]); }],
    [/^\/reading\/single(?:\/(passage[123]|actual-test))?$/, function (m) { return '/app/reading?mode=single' + opt('category', m[1]); }],
    [new RegExp('^/reading/tips(?:/' + SEG + ')?$'), function (m) { return '/app/reading?mode=tips' + opt('tip', m[1]); }],
    [/^\/reading\/full$/, function () { return '/app/reading?mode=full'; }],

    // ── Listening ──
    [new RegExp('^/listening/test/' + SEG + MODE + '$'), function (m) { return '/app/listening?testId=' + m[1] + exam(m[2]); }],
    [new RegExp('^/listening/review/' + SEG + '$'), function (m) { return '/app/listening?review=' + m[1]; }],
    [new RegExp('^/listening/(?:practice|section)/' + SEG + MODE + '$'), function (m) { return '/app/listening?sectionId=' + m[1] + exam(m[2]); }],
    [/^\/listening\/single(?:\/([1-4]|actual))?$/, function (m) { return '/app/listening?mode=single' + opt('part', m[1]); }],
    [new RegExp('^/listening/tips(?:/' + SEG + ')?$'), function (m) { return '/app/listening?mode=tips' + opt('tip', m[1]); }],
    [/^\/listening\/full$/, function () { return '/app/listening?mode=full'; }],

    // ── Writing ──
    [new RegExp('^/writing/task([12])/' + SEG + MODE + '$'), function (m) { return '/app/writing?taskType=' + m[1] + '&taskId=' + m[2] + exam(m[3]); }],
    [/^\/writing\/task([12])$/, function (m) { return '/app/writing?taskType=' + m[1]; }],
    [new RegExp('^/writing/exam' + MODE + '$'), function (m) { return '/app/writing?view=exam' + exam(m[1]); }],
    [new RegExp('^/writing/tips(?:/' + SEG + ')?$'), function (m) { return '/app/writing?view=writing-tips' + opt('tip', m[1]); }],
    [/^\/writing\/samples$/, function () { return '/app/writing?view=samples'; }],
    [new RegExp('^/writing/template/' + SEG + '$'), function (m) { return '/app/task2-template?type=' + m[1]; }],
    [/^\/writing\/templates$/, function () { return '/app/task2-template'; }],
    [/^\/writing\/practice$/, function () { return '/app/writing-practice'; }],
    [new RegExp('^/writing/task1-grammar(?:/' + SEG + ')?$'), function (m) { return '/app/task1-practice' + (m[1] ? '?skill=' + m[1] : ''); }],
    [new RegExp('^/writing/task1-course(?:/' + SEG + ')?$'), function (m) { return '/app/writing-task1' + (m[1] ? '?lesson=' + m[1] : ''); }],
    [new RegExp('^/writing/task2-course(?:/' + SEG + ')?$'), function (m) { return '/app/writing-task2-course' + (m[1] ? '?lesson=' + m[1] : ''); }],
    [/^\/writing\/(?:task2-foundations|advanced-sentences)$/, function () { return '/app/writing-task2-course'; }],

    // ── Speaking ──
    [new RegExp('^/speaking/tips(?:/' + SEG + ')?$'), function (m) { return '/app/speaking?tab=speaking-tips' + opt('tip', m[1]); }],
    [/^\/speaking\/(practice|history|materials)$/, function (m) { return '/app/speaking?tab=' + m[1]; }],
    [new RegExp('^/speaking/question/' + SEG + '$'), function (m) { return '/app/speaking?questionId=' + m[1]; }],
    [new RegExp('^/speaking/course(?:/' + SEG + ')?$'), function (m) { return '/app/speaking-course' + (m[1] ? '?lesson=' + m[1] : ''); }],
    [new RegExp('^/speaking/part2(?:/' + SEG + ')?$'), function (m) { return '/app/speaking-part2' + (m[1] ? '?story=' + m[1] : ''); }],

    // ── Mindset course ──
    [new RegExp('^/mindset/([012])(?:/' + SEG + ')?$'), function (m) { return '/app/mindset-' + m[1] + (m[2] ? '?lesson=' + m[2] : ''); }],

    // ── Other pages ──
    [new RegExp('^/essential-grammar/' + SEG + '$'), function (m) { return '/app/essential-grammar?lesson=' + m[1]; }],
    [new RegExp('^/dictation/' + SEG + '$'), function (m) { return '/app/dictation?sectionId=' + m[1]; }],
    [new RegExp('^/shadowing/' + SEG + '$'), function (m) { return '/app/shadowing?lesson=' + m[1]; }],
    [new RegExp('^/task2-practice/' + SEG + '$'), function (m) { return '/app/task2-practice?topicId=' + m[1]; }],
    [new RegExp('^/vocab/lesson/' + SEG + '$'), function (m) { return '/app/dashboard/lesson/' + m[1]; }],
    // Test đầu vào — open to visitors (name + phone, no account needed).
    [new RegExp('^/(?:test-dau-vao|entrance-test)/ket-qua/' + SEG + '$'), function (m) { return '/app/entrance-test.html?result=' + m[1]; }],
    [/^\/phu-huynh$/, function () { return '/app/parent.html'; }],
    // Public SEO / legal aliases (/ban-quyen and /de-thi-ielts resolve on their own).
    [/^\/dmca$/, function () { return '/ban-quyen.html'; }],
    [/^\/(?:de-thi-ielts-vol|recent-actual-tests)$/, function () { return '/de-thi-ielts.html'; }],

    // ── Retired static pages (last: the clean forms above are more specific) ──
    [/^\/([a-z0-9-]+)(?:\.html)?$/, function (m, ctx) {
      var name = m[1];
      if (LEGACY[name]) return LEGACY[name](ctx);
      return Object.prototype.hasOwnProperty.call(SAME, name) ? SAME[name] : null;
    }],
  ];

  /**
   * @param {string} pathname  e.g. location.pathname
   * @param {string} [search]  e.g. location.search — its params are kept
   * @param {string} [hash]
   * @returns {string|null} the URL to go to, or null for a real 404
   */
  function resolve(pathname, search, hash) {
    var path = String(pathname || '').replace(/\/+$/, '');
    if (!path) return null;
    for (var i = 0; i < ROUTES.length; i++) {
      var m = path.match(ROUTES[i][0]);
      if (!m) continue;
      var ctx = { q: new URLSearchParams(String(search || '')), hash: String(hash || '') };
      ctx.q.delete('legacy'); // the old static pages' fallback, retired 2026-12-04
      var target = ROUTES[i][1](m, ctx);
      if (!target) return null;
      // Keep commas readable (?parts=1,3 is what the pages write themselves).
      var extra = ctx.q.toString().replace(/%2C/gi, ',');
      if (extra) target += (target.indexOf('?') === -1 ? '?' : '&') + extra;
      // Never double up a hash (admin targets already carry one).
      if (ctx.hash && target.indexOf('#') === -1) target += ctx.hash;
      return target;
    }
    return null;
  }

  window.CleanUrlRouter = { resolve: resolve };
})();
