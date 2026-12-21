// /app/mindset-<level> — Mindset for IELTS (khóa học theo giáo trình)
// Port of frontend/js/mindset-course.js (mindset-<level>.html?legacy=1 keeps
// that one): mindsetOverride(level) → the makeOverride for speakingCourse(),
// built fresh per visit; links point at the app's pages (/app/reading …).
// ══════════════════════════════════════════════════════════════════════
//  Mindset for IELTS — WT1 course stack, courseCode MINDSET-<level>.
//  The runner is js/shared/course-engine.js; this page is started by
//  js/speaking-course.js (loaded right after this file) so the Speaking
//  course's speaking_response exercise (record → AI bands) works here too —
//  this file only hands it the Mindset identity via SPEAKING_COURSE_OVERRIDE.
//
//  Per lesson, on top of the engine's objectives / theory / exercises:
//    • images         pictures cut from the Student's Book
//    • practiceLinks  Reading / Listening in the site's own exam UI
//                     (reading.html / listening.html), slotted between the
//                     exercises in book order (lessonList) with the student's
//                     best score; + Essential Grammar links
//    • vocabSave      "Lưu vào Sổ N" — one click into the student's fixed
//                     book N (VocabBook.defaultSlot), or copy the list for
//                     the dashboard's "Nhập hàng loạt"
// ══════════════════════════════════════════════════════════════════════
/* eslint-disable no-unused-vars */
import { hReplace, goHref } from './engine';

// Old static-page links stored in the course data → the app's routes
function appUrl(url) {
  return String(url || '')
    .replace(/^\/(reading|listening|essential-grammar)\.html(?=[?#]|$)/, '/app/$1');
}

export function mindsetOverride(level) {
  var LEVEL = String(level || '0');
  var PAGE = '/app/mindset-' + LEVEL;
  var LEVELS = {
    '0': { name: 'Foundation', band: 'A2 → Band 4.0–4.5', units: 10 },
    '1': { name: 'Level 1', band: 'Band 4.5 → 5.5', units: 8, rl: true },
    '2': { name: 'Level 2', band: 'Band 5.5 → 6.5', units: 8, rl: true },
  };
  var LV = LEVELS[LEVEL] || LEVELS['0'];
  var COURSE = 'MINDSET-' + LEVEL;
  var API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';
  var E = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(m, t) { if (window.showToast) window.showToast(m, t || 'info'); }
  async function api(path, opts) {
    opts = opts || {};
    var token = window.AuthService && window.AuthService.getToken();
    var headers = Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {});
    var res = await fetch(API + path, Object.assign({}, opts, { headers: headers }));
    var body = null;
    try { body = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) { var err = new Error((body && body.message) || ('HTTP ' + res.status)); err.body = body; throw err; }
    return body;
  }

  // ── lesson extras ─────────────────────────────────────────────────
  var KIND = {
    reading:   { icon: 'fa-book-open',  label: 'Reading',   cta: 'Làm bài Reading' },
    listening: { icon: 'fa-headphones', label: 'Listening', cta: 'Làm bài Listening' },
    link:      { icon: 'fa-external-link-alt', label: 'Luyện thêm', cta: 'Mở' },
  };

  function figure(im) {
    return '<figure><img src="' + esc(im.url) + '" alt="' + esc(im.caption || 'Hình trong sách') + '" data-zoom title="Bấm để phóng to" loading="lazy">' +
      (im.caption ? '<figcaption>' + esc(im.caption) + '</figcaption>' : '') + '</figure>';
  }
  // Pictures not placed next to their exercise (Lead-in pictures, or ones
  // whose exercise is already the first step) stay above the step list.
  function renderImages(l) {
    var imgs = placeImages(l, (E && E.state.exercises) || []).top;
    if (!imgs.length) return '';
    return '<div class="ms-imgs">' + imgs.map(figure).join('') + '</div>';
  }

  // Reading / Listening test card. `result` = the student's best attempt
  // (wt1Service.getLesson → coursePracticeService); ≥ PASS% counts toward
  // a Mindset lesson given as homework.
  var PASS = 70;
  // reading.html / listening.html show "Về khóa học" (js/shared/course-return.js)
  // and land back on this lesson — or straight on exCode, the exercise that
  // follows the test in the book — when the student closes the practice.
  // The way back carries &after=<this test's ref>: the lesson page then
  // continues with the step that follows it in the book (afterTask below) —
  // the next exercise, or the next test when two sit side by side.
  function taskUrl(l, p) {
    var back = PAGE + (l.code ? '?lesson=' + encodeURIComponent(l.code) + (taskId(p) ? '&after=' + encodeURIComponent(taskId(p)) : '') : '');
    var url = appUrl(p.url);
    return /^\/app\/(reading|listening)\?/.test(url) ? url + '&returnTo=' + encodeURIComponent(back) : url;
  }
  // A test's id = its Passage / ListeningSection _id (seedCourse.js turns
  // the authored ref into the url).
  function taskId(p) {
    var m = /[?&](?:passageId|sectionId)=([a-f0-9]{24})/i.exec(String((p && p.url) || ''));
    return m ? m[1] : '';
  }
  // ?after=<test id> on arrival (read now — the engine rewrites the URL).
  var AFTER = (function () {
    try { return new URLSearchParams(location.search).get('after'); } catch (e) { return null; }
  })();
  function passed(p) { return !!(p.result && p.result.total && p.result.percent >= PASS); }
  function tasksOf(l) { return (l.practiceLinks || []).filter(function (p) { return p.kind !== 'grammar' && p.url; }); }

  // The lesson in book order: exercises with the Reading/Listening tests
  // slotted in at their `step` (number of exercises before them — set by
  // scripts/mindset/buildMindset.js from the "(Ex. N)" tags).
  // → [{ ex, i } | { task }]
  function flowOf(l, exercises) {
    var tasks = tasksOf(l);
    var n = exercises.length;
    var at = {};
    tasks.forEach(function (p) {
      var st = typeof p.step === 'number' ? Math.max(0, Math.min(p.step, n)) : n;
      (at[st] = at[st] || []).push(p);
    });
    var out = [];
    for (var i = 0; i <= n; i++) {
      (at[i] || []).forEach(function (p) { out.push({ task: p }); });
      if (i < n) out.push({ ex: exercises[i], i: i });
    }
    return out;
  }
  // Book exercise number in a title: "(Ex. 6–7)", "(Lead-in Ex. 1)". The
  // end-of-unit "(G&V Ex. N)" page has no pictures, so it never matches.
  function exNum(title) {
    var m = /(G&V\s+)?\bEx\.?\s*(\d+)/.exec(String(title || ''));
    return m && !m[1] ? +m[2] : null;
  }
  // Each "Ex. N (p. …)" picture goes right before the first step of
  // exercise N or later, so a map used in Ex. 10 sits next to Ex. 10, not
  // at the top of the lesson. → { top: [img], before: { flowIndex: [img] } }
  function placeImages(l, exercises) {
    var res = { top: [], before: {} };
    var flow = flowOf(l, exercises);
    (l.images || []).forEach(function (im) {
      var m = /^\s*Ex\.?\s*(\d+)/.exec(im.caption || '');
      var at = -1;
      if (m) {
        for (var k = 0; k < flow.length; k++) {
          var x = exNum(flow[k].task ? flow[k].task.title : flow[k].ex.title);
          if (x != null && x >= +m[1]) { at = k; break; }
        }
      }
      if (at <= 0) res.top.push(im);
      else (res.before[at] = res.before[at] || []).push(im);
    });
    return res;
  }

  function taskStep(l, p) {
    var kk = KIND[p.kind] || KIND.link;
    var t = String(p.title || '').replace(/\s*\((?:G&V\s+)?Ex\.[^)]*\)\s*$/, '');
    if (t.length > 46) t = t.slice(0, 44).replace(/\s+\S*$/, '') + '…';
    return { label: 'Tiếp theo: bài ' + kk.label + ' “' + t + '”', href: taskUrl(l, p) };
  }
  // "Bài tiếp theo" after exercise exIdx (engine cfg.nextStep; after the
  // last exercise: the result screen's button, lessonDoneNext): the book's
  // next step when it is a Reading/Listening test — ALWAYS, passed or not
  // (skipping passed ones sent students past the reading in book order).
  // null = the next step is the next exercise (the engine's own default).
  function nextStep(l, exIdx, exercises) {
    var flow = flowOf(l, exercises);
    var k = 0;
    while (k < flow.length && !(flow[k].ex && flow[k].i === exIdx)) k++;
    var nx = flow[k + 1];
    return nx && nx.task ? taskStep(l, nx.task) : null;
  }
  // Back from test `ref` (?after=): the step after it in the book.
  // → { ex: index } | { task } | null (end of the lesson)
  function afterTask(l, exercises, ref) {
    var flow = flowOf(l, exercises);
    for (var k = 0; k < flow.length; k++) {
      if (flow[k].task && taskId(flow[k].task) === ref) {
        var nx = flow[k + 1];
        return nx ? (nx.task ? { task: nx.task } : { ex: nx.i }) : null;
      }
    }
    return null;
  }
  // "Bắt đầu" / "Làm tiếp" (engine cfg.lessonStart): the first step in book
  // order not done yet — a test not passed, or an exercise never submitted.
  // A test → its page; an exercise → null (the engine opens it).
  function lessonStart(l, exercises) {
    if (l && l.exam) return { href: examUrl(l) };
    var flow = flowOf(l, exercises);
    for (var k = 0; k < flow.length; k++) {
      var f = flow[k];
      if (f.task) { if (!passed(f.task)) return { href: taskUrl(l, f.task) }; }
      else if (!E || !E.exDone(f.ex)) return null;
    }
    return null;
  }
  // Arrival with ?after=<ref>: open the next exercise, or point at the next
  // test on the lesson page (engine onBeforeRender, once).
  var pendingAfter = AFTER;
  function continueAfter(engine) {
    var st = engine.state;
    if (!pendingAfter || st.view !== 'lesson' || !st.lesson) return;
    var ref = pendingAfter;
    pendingAfter = null;
    var nx = afterTask(st.lesson, st.exercises || [], ref);
    if (nx && nx.ex != null) {
      st.view = 'exercise';
      st.exIdx = nx.ex;
      st.itemIdx = 0;
      hReplace({ view: 'exercise', lesson: st.lesson.code, ex: st.exercises[nx.ex].code }, '',
        PAGE + '?lesson=' + encodeURIComponent(st.lesson.code) + '&ex=' + encodeURIComponent(st.exercises[nx.ex].code));
    } else if (nx && nx.task && nx.task.url) {
      // the book's next step is another test → straight to it
      st.view = 'loading';
      engine.app.innerHTML = '<div style="text-align:center;padding:48px"><div class="t1-spinner"></div></div>';
      var go = taskUrl(st.lesson, nx.task);
      // after this render (onBeforeRender runs inside it)
      setTimeout(function () { goHref(go, true); }, 0);
    }
  }

  // Reading / Listening test card (result = best attempt, see above).
  function taskCard(l, p) {
    var url = taskUrl(l, p);
    var k = KIND[p.kind] || KIND.link;
    var r = p.result;
    var badge = '';
    if (r && r.total) {
      var ok = r.percent >= PASS;
      badge = '<span class="ms-task-res ' + (ok ? 'is-ok' : 'is-low') + '" title="Kết quả tốt nhất của bạn">' +
        (ok ? '<i class="fas fa-check-circle"></i> ' : '<i class="fas fa-redo"></i> ') +
        r.correct + '/' + r.total + ' · ' + r.percent + '%' + (ok ? '' : ' — cần ≥' + PASS + '%') + '</span>';
    }
    return '<a class="ms-task ms-' + esc(p.kind) + (r && r.total && r.percent >= PASS ? ' is-done' : '') + '" data-ref="' + esc(taskId(p)) + '" href="' + esc(url) + '" target="_blank" rel="noopener">' +
      '<span class="ms-task-ic"><i class="fas ' + k.icon + '"></i></span>' +
      '<span class="ms-task-body"><span class="ms-task-k">' + k.label + ' · giao diện thi thật</span>' +
      '<b>' + esc(p.title) + '</b>' + (p.note ? '<span class="ms-task-n">' + esc(p.note) + '</span>' : '') + badge + '</span>' +
      '<span class="ms-task-go">' + (r && r.total ? 'Làm lại' : k.cta) + ' <i class="fas fa-arrow-right"></i></span></a>';
  }

  // ── Midterm / final test (lesson.exam) ────────────────────────────
  // The lesson is ONE timed sitting on its own page (/app/mindset-exam,
  // pages/MindsetExam.jsx): the lesson page shows what the test holds and
  // sends "Bắt đầu" there instead of listing the questions as exercises.
  // admin / teacher start without the access code (courseExamService.checkAccess)
  function isStaffUser() {
    var u = window.AuthService && window.AuthService.getUser ? window.AuthService.getUser() : null;
    return !!(u && (u.role === 'admin' || u.role === 'teacher'));
  }
  function examUrl(l) { return '/app/mindset-exam?lesson=' + encodeURIComponent(l.code); }
  // 🎤 the test's separate Speaking part (no code, AI-graded on the Speaking
  // page — backend courseExamSpeakingService)
  function speakingUrl(l) { return '/app/speaking?mindsetExam=' + encodeURIComponent(l.code); }
  var PART_COUNT = { listening: 'câu', reading: 'câu', language: 'câu' };
  function examCard(l, exercises) {
    var x = l.exam || {};
    var count = {};
    exercises.forEach(function (e) {
      var k = e.examPart || 'other';
      count[k] = (count[k] || 0) + (PART_COUNT[k] ? (e.items || []).length : 1);
    });
    var done = exercises.length && exercises.every(function (e) { return E && E.exDone(e); });
    return '<div class="ms-exam">' +
      '<div class="ms-exam-h">📝 Bài thi ' + (x.minutes || 80) + ' phút · ' + (x.units && x.units.length ? 'Unit ' + x.units[0] + '–' + x.units[1] : '') + '</div>' +
      '<ul class="ms-exam-parts">' + (x.parts || []).map(function (p) {
        return '<li><span>' + esc(p.icon || '') + ' <b>' + esc(p.title) + '</b></span><span>~' + (p.minutes || 0) + ' phút · ' +
          (PART_COUNT[p.key] ? (count[p.key] || 0) + ' câu' : '1 bài viết') + '</span></li>';
      }).join('') + '</ul>' +
      '<p class="ms-exam-note">Làm trong một lượt với một đồng hồ chung. Bài tự lưu, hết giờ tự nộp. Mỗi bài nghe được nghe 2 lần.' +
        ((x.parts || []).some(function (p) { return p.key === 'writing'; }) ? ' Writing do giáo viên chấm.' : '') +
        (isStaffUser() ? ' 👩‍🏫 Giáo viên / admin vào thẳng, không cần mã vào thi.' : ' 🔑 Cần mã vào thi do giáo viên cho khi bắt đầu giờ thi.') +
        (done ? ' <b>Bạn đã nộp bài thi này.</b> Mở trang thi để xem kết quả từng lần thi.' : '') + '</p>' +
      '<ul class="ms-exam-speaking"><li><span>🎤 <b>Speaking</b> <small>(thi riêng, không cần mã)</small></span><span>3–5 phút · Part 1 · 2 · 3 · GV duyệt điểm</span></li></ul>' +
      '<div class="ms-exam-ctas">' +
        '<a class="cx-cta ms-exam-go" href="' + esc(examUrl(l)) + '"><i class="fas fa-' + (done ? 'square-poll-vertical' : 'play') + '"></i> ' + (done ? 'Xem kết quả / Thi lại' : 'Vào phòng thi') + '</a>' +
        '<a class="cx-cta ms-exam-speak" href="' + esc(speakingUrl(l)) + '"><i class="fas fa-microphone"></i> Thi Speaking</a>' +
      '</div>' +
    '</div>';
  }

  // The lesson's steps, numbered, in book order (flowOf), each book
  // picture right before the exercise that uses it (placeImages).
  function lessonList(l, cards, exercises) {
    exercises = exercises || [];
    if (l.exam) return examCard(l, exercises);
    var flow = flowOf(l, exercises);
    var imgs = placeImages(l, exercises).before;
    var tasks = tasksOf(l);
    function pics(k) {
      return imgs[k] ? '<div class="ms-step-imgs"><div class="ms-imgs">' + imgs[k].map(figure).join('') + '</div></div>' : '';
    }
    var out = [], n = 0;
    for (var k = 0; k < flow.length; k++) {
      var f = flow[k];
      var pr = !f.task && E && E.pageRange ? E.pageRange(f.i) : null;
      if (!pr || pr[1] <= pr[0]) {
        out.push(pics(k) + '<div class="ms-step"><span class="ms-step-n">' + (++n) + '</span>' +
          (f.task ? taskCard(l, f.task) : cards[f.i]) + '</div>');
        continue;
      }
      // exercises on the same passage: one step, done on one page (engine
      // pageRange — no Reading/Listening test between them, see pageBreak)
      var pp = pics(k), group = [cards[f.i]];
      while (k + 1 < flow.length && flow[k + 1].ex && flow[k + 1].i <= pr[1]) { k++; pp += pics(k); group.push(cards[flow[k].i]); }
      var cap = E.pageCaption ? E.pageCaption(exercises.slice(pr[0], pr[1] + 1)) : '';
      out.push(pp + '<div class="ms-step"><span class="ms-step-n">' + (++n) + '</span><div class="ms-page">' +
        '<div class="ms-page-h"><i class="fas fa-book-open"></i> ' + (cap ? '“' + esc(cap) + '” — ' : '') + group.length + ' phần trên cùng một trang' +
        '<span>· bài đọc bên trái, câu hỏi bên phải</span></div>' + group.join('') + '</div></div>');
    }
    var kinds = {};
    tasks.forEach(function (p) { kinds[p.kind] = 1; });
    var kindLabel = kinds.reading && kinds.listening ? 'Reading/Listening' : (kinds.listening ? 'Listening' : 'Reading');
    return '<div class="ms-flow-h"><i class="fas fa-list-ol"></i> Các bước của buổi học — làm lần lượt theo thứ tự trong sách' +
      (tasks.length ? '<span>' + tasks.length + ' bài ' + kindLabel + ' cần đạt ≥' + PASS + '%</span>' : '') +
      '</div>' + out.join('');
  }

  function renderPractice(l) {
    var links = l.practiceLinks || [];
    var gram = links.filter(function (p) { return p.kind === 'grammar' && p.url; });
    var html = '';
    if (gram.length) {
      html += '<div class="ms-gram"><div class="ms-gram-t">🧩 Ngữ pháp của bài — học & luyện trên web</div>' +
        '<div class="ms-gram-links">' + gram.map(function (p) {
          return '<a class="t1-btn" href="' + esc(appUrl(p.url)) + '"><i class="fas fa-graduation-cap"></i> ' + esc(p.title) + '</a>';
        }).join('') + '</div>' +
        (gram.some(function (p) { return p.note; }) ? '<ul class="ms-gram-notes">' + gram.filter(function (p) { return p.note; }).map(function (p) {
          return '<li><b>' + esc(p.title) + ':</b> ' + esc(p.note) + '</li>';
        }).join('') + '</ul>' : '') + '</div>';
    }
    return html;
  }

  // The 5 default books by slot (backend utils/defaultVocabBooks.js) — the
  // printed books say "Sổ N", the site names them by skill since 2026-12-03
  var SLOT_NAMES = { 1: 'Sổ Reading', 2: 'Sổ Listening', 3: 'Sổ Writing', 4: 'Sổ Speaking', 5: 'Sổ Tổng hợp' };
  function slotName(n) { return SLOT_NAMES[n] ? SLOT_NAMES[n] + ' (Sổ ' + n + ')' : 'Sổ ' + n; }

  function vocabLines(v) {
    return (v.words || []).map(function (w) { return w.word + ': ' + (w.meaning || ''); }).join('\n');
  }

  function renderVocabSave(l) {
    var v = l.vocabSave;
    if (!v || !v.words || !v.words.length) return '';
    var n = v.slot;
    var name = slotName(n);
    // the student picks the book (2026-12-03) — the lesson's slot is only
    // pre-selected as a suggestion; the list is filled after render
    setTimeout(fillBookSelects, 0);
    return '<div class="ms-vocab" data-slot="' + n + '">' +
      '<h3>📒 Lưu từ vào sổ trên web</h3>' +
      (v.title ? '<div class="ms-vocab-sub">' + esc(v.title) + '</div>' : '') +
      '<ol>' +
        '<li>Chọn sổ muốn lưu (gợi ý: ' + name + ') rồi bấm <b>“Lưu ' + v.words.length + ' từ”</b> bên dưới — hoặc vào <a href="/app/dashboard">Dashboard → Sổ từ vựng</a>, mở sổ đó, chọn “Nhập hàng loạt” và dán danh sách (mỗi dòng “từ: nghĩa”). Hệ thống tự thêm ví dụ và phát âm.</li>' +
        '<li>Luyện chế độ <b>Mixed</b> đến khi đúng từ <b>70%</b> trở lên.</li>' +
        '<li>Những ngày sau mở ô <b>“Cần ôn lại”</b> ở trang chủ để ôn đúng lúc sắp quên.</li>' +
      '</ol>' +
      '<div class="ms-vocab-actions">' +
        '<label class="ms-vocab-pick">Lưu vào <select class="ms-vocab-book" aria-label="Chọn sổ để lưu"><option value="">' + esc(SLOT_NAMES[n] || 'Sổ ' + n) + ' (gợi ý)</option></select></label>' +
        '<button class="t1-btn is-primary ms-vocab-save" data-slot="' + n + '"><i class="fas fa-bookmark"></i> Lưu ' + v.words.length + ' từ</button>' +
        '<button class="t1-btn ms-vocab-copy"><i class="fas fa-copy"></i> Sao chép danh sách</button>' +
        '<span class="ms-vocab-msg" aria-live="polite"></span>' +
      '</div>' +
      vocabList(v) +
    '</div>';
  }

  // Word list: a long one (a whole Sổ page — 30–60 words) is folded so the
  // lesson does not end in a screen-long column on a phone.
  var VOCAB_FOLD = 12;
  function vocabList(v) {
    var words = v.words || [];
    var list = '<div class="ms-vocab-list">' + words.map(function (w) {
      return '<div class="ms-vw"><b>' + esc(w.word) + '</b>: ' + esc(w.meaning || '') +
        (w.example ? '<div class="ms-vw-ex">' + esc(w.example) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    if (words.length <= VOCAB_FOLD) return '<div class="ms-vocab-cap">Danh sách để dán (mỗi dòng “từ: nghĩa”):</div>' + list;
    return '<details class="ms-vocab-fold"><summary>📋 Xem danh sách ' + words.length + ' từ (nghĩa + câu ví dụ)</summary>' + list + '</details>';
  }

  // Own books for the picker: IELTS 6+ / 7+ (levelBook) are read-only
  var MAX_BOOKS = 10;
  var NEW_BOOK = '__new__';
  var _books = null;
  async function loadBooks(force) {
    if (_books && !force) return _books;
    var res = await api('/vocabbook');
    var list = Array.isArray(res) ? res : (res && (res.books || res.data)) || [];
    _books = list.filter(function (b) { return !b.levelBook; });
    return _books;
  }
  function slotBook(list, slot) {
    return list.find(function (b) { return b.defaultSlot === slot; }) ||
      list.find(function (b) { var nm = String(b.name || '').trim(); return nm === 'Sổ ' + slot || nm === SLOT_NAMES[slot]; });
  }
  async function fillBookSelects(force) {
    var sels = document.querySelectorAll('.ms-vocab-book');
    if (!sels.length || !(window.AuthService && window.AuthService.getToken())) return;
    var list;
    try { list = await loadBooks(force); } catch (e) { return; }
    var own = list.filter(function (b) { return !b.classBook; }).length;
    sels.forEach(function (sel) {
      var box = sel.closest('.ms-vocab');
      var slot = box ? Number(box.getAttribute('data-slot')) : 0;
      var keep = sel.value && sel.value !== NEW_BOOK ? sel.value : '';
      var hint = slotBook(list, slot);
      sel.innerHTML = list.map(function (b) {
        return '<option value="' + esc(b._id) + '">' + esc((b.emoji || '📘') + ' ' + b.name) +
          (hint && b._id === hint._id ? ' (gợi ý)' : '') + ' · ' + (b.totalWords || 0) + ' từ</option>';
      }).join('') + (own < MAX_BOOKS ? '<option value="' + NEW_BOOK + '">➕ Tạo sổ mới…</option>' : '');
      var pick = keep && list.some(function (b) { return b._id === keep; }) ? keep : (hint ? hint._id : (list[0] && list[0]._id));
      if (pick) sel.value = pick;
    });
  }
  async function createBook() {
    var name = window.prompt('Tên sổ mới:', '');
    name = name && name.trim();
    if (!name) return null;
    var r = await api('/vocabbook', { method: 'POST', body: JSON.stringify({ name: name, emoji: '📘', color: '#3d8bff' }) });
    if (!r || !r.book) throw new Error((r && r.message) || 'Không tạo được sổ');
    return r.book;
  }

  async function saveVocab(btn) {
    var l = E && E.state.lesson;
    var v = l && l.vocabSave;
    if (!v) return;
    if (!(window.AuthService && window.AuthService.getToken())) { toast('Đăng nhập để lưu từ vào sổ', 'error'); return; }
    var box = btn.closest('.ms-vocab');
    var msg = box && box.querySelector('.ms-vocab-msg');
    btn.disabled = true;
    try {
      var sel = box && box.querySelector('.ms-vocab-book');
      var list = await loadBooks();
      var choice = sel ? sel.value : '';
      var book = choice === NEW_BOOK ? await createBook()
        : choice ? list.find(function (b) { return b._id === choice; }) : slotBook(list, v.slot);
      if (!book) {
        if (choice === NEW_BOOK) return;
        throw new Error('Chọn sổ để lưu');
      }
      var words = (v.words || []).map(function (w) { return { word: w.word, meaning: w.meaning || '', example: w.example || '' }; });
      var r = await api('/vocabbook/' + book._id + '/words/bulk', { method: 'POST', body: JSON.stringify({ words: words }) });
      var text = (r && r.message) || 'Đã lưu';
      if (msg) msg.innerHTML = '✅ ' + esc(text) + ' · <a href="/app/dashboard/book/' + esc(book._id) + '">Mở ' + esc(book.name) + ' để luyện Mixed →</a>';
      toast(text + ' vào ' + book.name, 'success');
      await fillBookSelects(true);
      if (sel) sel.value = book._id;
    } catch (e) {
      var m = (e && e.body && e.body.message) || (e && e.message) || 'Lỗi lưu từ';
      if (msg) msg.textContent = '⚠️ ' + m;
      toast(m, 'error');
    } finally { btn.disabled = false; }
  }

  function copyVocab(btn) {
    var l = E && E.state.lesson;
    if (!l || !l.vocabSave) return;
    var text = vocabLines(l.vocabSave);
    var box = btn.closest('.ms-vocab');
    var msg = box && box.querySelector('.ms-vocab-msg');
    function done() { if (msg) msg.textContent = '📋 Đã sao chép ' + l.vocabSave.words.length + ' dòng — dán vào “Nhập hàng loạt” của sổ bạn chọn'; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* noop */ }
    ta.remove();
  }

  function onClick(ev) {
    var s = ev.target.closest('.ms-vocab-save');
    if (s) { ev.preventDefault(); saveVocab(s); return; }
    var c = ev.target.closest('.ms-vocab-copy');
    if (c) { ev.preventDefault(); copyVocab(c); }
  }

  return function (base) {
    return {
      courseCode: COURSE,
      overviewPath: '/wt1/overview?course=' + COURSE,
      pagePath: PAGE,
      cleanPath: new RegExp('^/app/mindset-' + LEVEL + '/([^/?#]+)$'),
      dictionaryKey: 'mindset-' + LEVEL,
      // "Bôi màu" / "Dịch" on every exercise screen, not only passage pages
      exerciseTools: true,
      title: '📗 Mindset for IELTS ' + LV.name,
      heroTitle: 'Mindset for IELTS <span class="pf-tag">' + LV.name + '</span>',
      heroColor: 'pf-hero-green',
      heroClass: 't1-hero',
      heroStatsExtra: '<span>' + LV.band + '</span>',
      paywallTitle: 'Khoá Mindset chỉ dành cho Premium',
      paywallBlurb: LV.rl
        ? LV.units + ' unit bám sát giáo trình Mindset for IELTS ' + LV.name + ' Reading & Listening (Cambridge): bài giảng chiến thuật tiếng Việt, mọi bài Reading/Listening làm trên giao diện thi thật (audio gốc), từ vựng lưu thẳng vào Sổ.'
        : LV.units + ' unit bám sát giáo trình Mindset for IELTS ' + LV.name + ' (Cambridge): bài giảng tiếng Việt, Reading/Listening trên giao diện thi thật, Writing & Speaking được AI chấm, từ vựng lưu vào sổ bạn chọn.',
      premiumBlurb: 'Trọn bộ ' + LV.units + ' unit Mindset ' + LV.name,
      heroFallback: 'Khoá học theo giáo trình Mindset for IELTS ' + LV.name + '.',
      // unit cards / module list: midterm + final test units look different
      // from the book units (css/mindset-course.css "UI refresh")
      moduleClass: function (m, mi) {
        var exam = /(^|-)(MID|FIN)\b|midterm|final test/i.test(String(m.code || '') + ' ' + (m.titleEn || ''));
        return 'acc' + ((mi % 5) + 1) + ' ms-u' + (exam ? ' ms-u-exam' : '');
      },
      moduleProgress: true,
      // Writing-course look (this page loads writing-task2-course.css), not
      // the Speaking page's older compact one.
      ui: {},
      lessonExtra: function (l) { return renderImages(l) + renderPractice(l); },
      lessonList: lessonList,
      // the sidebar's steps of the open lesson, in book order — a test opens
      // in a new tab (engine sideSteps)
      lessonSteps: function (l, exercises) {
        if (l && l.exam) {
          return [{ task: { title: 'Vào phòng thi', href: examUrl(l), kind: 'exam',
            done: (exercises || []).length > 0 && exercises.every(function (e) { return E && E.exDone(e); }) } }];
        }
        return flowOf(l, exercises || []).map(function (f) {
          return f.task
            ? { task: { title: f.task.title, href: taskUrl(l, f.task), kind: f.task.kind, done: passed(f.task) } }
            : { i: f.i };
        });
      },
      // exercises on one passage share a page, but never across a Reading /
      // Listening test that sits between them in the book
      pageBreak: function (l, i, exercises) {
        var n = (exercises || []).length;
        return tasksOf(l || {}).some(function (p) {
          var st = typeof p.step === 'number' ? Math.max(0, Math.min(p.step, n)) : n;
          return st === i;
        });
      },
      nextStep: nextStep,
      lessonStart: lessonStart,
      onBeforeRender: function (engine) {
        continueAfter(engine);
        if (base.onBeforeRender) base.onBeforeRender(engine);
      },
      lessonDoneNext: function (l, exercises) { return exercises.length ? nextStep(l, exercises.length - 1, exercises) : null; },
      lessonFooter: renderVocabSave,
      setup: function (engine) {
        E = engine;
        document.addEventListener('click', onClick);
        if (base.setup) base.setup(engine);
      },
      teardown: function (engine) {
        document.removeEventListener('click', onClick);
        if (base.teardown) base.teardown(engine);
      },
    };
  };
}
