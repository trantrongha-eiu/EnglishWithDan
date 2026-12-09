/**
 * shared/question-notes.js — a student's own notes, right at the questions.
 *
 * Reading and Listening render a small "Ghi chú" box under every question
 * group (Questions 1–5, 6–10, …). The note is a scratch pad: ideas, key
 * words, paraphrases spotted in the passage/audio. It is never graded and
 * never leaves this browser (localStorage, per user).
 *
 *   html += QuestionNotes.html('reading', group);
 *
 * The note's key is built from the group's own content (question numbers,
 * instruction, prompts), not from a test/attempt id, so the same group shows
 * the same note while taking the test, in review, in a retry and in
 * per-part practice. Every render path just emits the markup: notes are
 * filled in from storage by a MutationObserver, so panels restored from an
 * innerHTML cache (switching parts) get their notes back too.
 */
(function () {
  'use strict';

  var PREFIX = 'qnote:';
  var TEXT_FIELDS = ['questionText', 'question', 'text', 'prompt', 'label'];
  var CONFIG_FIELDS = ['tableConfig', 'noteConfig', 'bulletConfig', 'summaryConfig', 'endingsConfig', 'dragDropConfig', 'headingsConfig', 'mapConfig'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // FNV-1a, 32-bit — short stable key, not security.
  function hash(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h.toString(36);
  }

  function userId() {
    var u = null;
    try { u = window.AuthService ? window.AuthService.getUser() : JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { /* noop */ }
    return (u && (u._id || u.id || u.username)) || 'anon';
  }

  // Only fields that look the same in the test, the review (which adds
  // userAnswer/isCorrect) and practice (which strips correctAnswer).
  function fingerprint(group) {
    var g = group || {};
    var parts = [g.groupType || '', g.groupTitle || '', g.instruction || '', g.imageUrl || ''];
    CONFIG_FIELDS.forEach(function (f) { if (g[f]) { try { parts.push(JSON.stringify(g[f])); } catch (e) { /* noop */ } } });
    (g.questions || []).forEach(function (q) {
      parts.push(q.questionNumber);
      TEXT_FIELDS.forEach(function (f) { if (typeof q[f] === 'string') parts.push(q[f]); });
      if (Array.isArray(q.options)) parts.push(q.options.join('|'));
    });
    return hash(parts.join('\u0001'));
  }

  function rangeLabel(group) {
    var nums = ((group && group.questions) || []).map(function (q) { return q.questionNumber; })
      .filter(function (n) { return n != null && n !== ''; });
    if (!nums.length) return '';
    var lo = nums[0], hi = nums[nums.length - 1];
    return lo === hi ? ' câu ' + lo : ' câu ' + lo + '–' + hi;
  }

  // Vietnamese typed as "Unicode tổ hợp" (Unikey/VNI combining mode) arrives
  // decomposed — o + ◌̂ + ◌́ instead of ố — and the marks then render detached.
  // Stored/shown notes are composed (NFC). Not while typing: the keyboard
  // tool counts the decomposed characters it sent when it backspaces to
  // re-tone a word, so rewriting them mid-word would eat letters.
  function nfc(s) { s = String(s || ''); try { return s.normalize('NFC'); } catch (e) { return s; } }

  function storageKey(kind, group) { return kind + ':' + fingerprint(group); }
  function load(key) { try { return nfc(localStorage.getItem(PREFIX + userId() + ':' + key) || ''); } catch (e) { return ''; } }
  function save(key, val) {
    try {
      var k = PREFIX + userId() + ':' + key;
      if (val.trim()) localStorage.setItem(k, nfc(val)); else localStorage.removeItem(k);
    } catch (e) { /* storage full / blocked — the note just isn't kept */ }
  }

  // ── text size + colour (one choice per user, applied to every note) ──
  var SIZES = [12, 14, 15, 17, 19, 22];
  var DEFAULT_SIZE = 1;
  var COLORS = [
    { key: '', name: 'Mặc định' },
    { key: 'red', name: 'Đỏ' },
    { key: 'blue', name: 'Xanh dương' },
    { key: 'green', name: 'Xanh lá' },
    { key: 'purple', name: 'Tím' },
    { key: 'orange', name: 'Cam' }
  ];
  function styleKey() { return 'qnote-style:' + userId(); }
  function loadStyle() {
    var st = null;
    try { st = JSON.parse(localStorage.getItem(styleKey()) || 'null'); } catch (e) { /* noop */ }
    st = st || {};
    var size = typeof st.size === 'number' && st.size >= 0 && st.size < SIZES.length ? st.size : DEFAULT_SIZE;
    var color = COLORS.some(function (c) { return c.key === st.color; }) ? st.color : '';
    return { size: size, color: color };
  }
  function saveStyle(st) { try { localStorage.setItem(styleKey(), JSON.stringify(st)); } catch (e) { /* noop */ } }

  function applyStyle(box, st) {
    var ta = box.querySelector('.qnote-ta');
    if (ta) ta.style.fontSize = SIZES[st.size] + 'px';
    COLORS.forEach(function (c) { if (c.key) box.classList.toggle('qnote-c-' + c.key, st.color === c.key); });
    var lbl = box.querySelector('.qnote-size');
    if (lbl) lbl.textContent = String(SIZES[st.size]);
    var dn = box.querySelector('[data-qnote-size="-1"]'), up = box.querySelector('[data-qnote-size="1"]');
    if (dn) dn.disabled = st.size <= 0;
    if (up) up.disabled = st.size >= SIZES.length - 1;
    var sw = box.querySelectorAll('.qnote-sw');
    for (var i = 0; i < sw.length; i++) {
      var on = sw[i].getAttribute('data-qnote-color') === st.color;
      sw[i].classList.toggle('on', on);
      sw[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  function applyStyleAll(st) {
    var list = document.querySelectorAll('.qnote');
    for (var i = 0; i < list.length; i++) applyStyle(list[i], st);
  }

  function toolbarHtml() {
    return '<div class="qnote-tools" role="toolbar" aria-label="Cỡ chữ và màu chữ ghi chú">' +
      '<span class="qnote-tool-grp">' +
        '<button type="button" class="qnote-tb" data-qnote-size="-1" title="Chữ nhỏ hơn" aria-label="Chữ nhỏ hơn">A<small>−</small></button>' +
        '<span class="qnote-size" aria-live="polite"></span>' +
        '<button type="button" class="qnote-tb" data-qnote-size="1" title="Chữ to hơn" aria-label="Chữ to hơn">A<small>+</small></button>' +
      '</span>' +
      '<span class="qnote-tool-grp">' +
        COLORS.map(function (c) {
          return '<button type="button" class="qnote-sw qnote-sw-' + (c.key || 'def') + '" data-qnote-color="' + c.key + '"' +
            ' title="Màu chữ: ' + c.name + '" aria-label="Màu chữ: ' + c.name + '" aria-pressed="false"></button>';
        }).join('') +
      '</span>' +
    '</div>';
  }

  // kind: 'reading' | 'listening'. The textarea starts empty on purpose:
  // its text would otherwise sit in the panel's DOM text and could shift
  // highlight offsets; the value is set by hydrate().
  function html(kind, group) {
    var key = storageKey(kind, group);
    return '<div class="qnote" data-qnote="' + esc(key) + '">' +
      '<button type="button" class="qnote-toggle" aria-expanded="false">' +
        '<i class="fas fa-pen-to-square"></i> <span class="qnote-label">Ghi chú' + esc(rangeLabel(group)) + '</span>' +
        '<span class="qnote-has" hidden>●</span>' +
      '</button>' +
      '<div class="qnote-body" hidden>' +
        toolbarHtml() +
        '<textarea class="qnote-ta" rows="3" placeholder="Ghi từ khoá, ý chính, từ đồng nghĩa bạn nhận ra… (tự lưu, không tính điểm)"></textarea>' +
        '<div class="qnote-st"></div>' +
      '</div>' +
    '</div>';
  }

  function setOpen(box, open) {
    var body = box.querySelector('.qnote-body');
    var btn = box.querySelector('.qnote-toggle');
    if (body) body.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    box.classList.toggle('open', open);
  }

  function hydrate(box) {
    if (box._qnoteReady) return;
    box._qnoteReady = true;
    var key = box.getAttribute('data-qnote');
    var ta = box.querySelector('.qnote-ta');
    var st = box.querySelector('.qnote-st');
    var has = box.querySelector('.qnote-has');
    var btn = box.querySelector('.qnote-toggle');
    if (!ta || !btn) return;
    var val = load(key);
    ta.value = val;
    if (has) has.hidden = !val;
    setOpen(box, !!val);
    applyStyle(box, loadStyle());

    var tools = box.querySelector('.qnote-tools');
    if (tools) {
      // Keep the caret in the note while clicking the toolbar.
      tools.addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
      tools.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b || b.disabled) return;
        e.preventDefault();
        var st = loadStyle();
        if (b.hasAttribute('data-qnote-size')) {
          st.size = Math.max(0, Math.min(SIZES.length - 1, st.size + Number(b.getAttribute('data-qnote-size'))));
        } else if (b.hasAttribute('data-qnote-color')) {
          st.color = b.getAttribute('data-qnote-color');
        } else return;
        saveStyle(st);
        applyStyleAll(st);
      });
    }

    // Keep page tools out of the note: double-click / drag-select would
    // otherwise open the dictionary popup on the questions panel.
    ['mouseup', 'dblclick', 'touchend'].forEach(function (ev) {
      box.addEventListener(ev, function (e) { e.stopPropagation(); });
    });

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      var open = !box.classList.contains('open');
      setOpen(box, open);
      if (open) ta.focus();
    });

    var t = null;
    function flush() {
      clearTimeout(t); t = null;
      save(key, ta.value);
      if (st) st.textContent = ta.value.trim() ? 'Đã lưu' : '';
      if (has) has.hidden = !ta.value.trim();
    }
    ta.addEventListener('input', function () {
      if (st) st.textContent = 'Đang lưu…';
      clearTimeout(t);
      t = setTimeout(flush, 400);
    });
    ta.addEventListener('blur', function () {
      if (t) flush();
      // Compose any "Unicode tổ hợp" text once the student leaves the note.
      var composed = nfc(ta.value);
      if (composed !== ta.value) { ta.value = composed; save(key, composed); }
    });
  }

  function hydrateIn(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches('.qnote')) hydrate(root);
    if (root.querySelectorAll) {
      var list = root.querySelectorAll('.qnote');
      for (var i = 0; i < list.length; i++) hydrate(list[i]);
    }
  }

  function injectCss() {
    if (document.getElementById('qnote-css')) return;
    var s = document.createElement('style');
    s.id = 'qnote-css';
    s.textContent =
      '.qnote{margin:10px 0 2px}' +
      '.qnote-toggle{display:inline-flex;align-items:center;gap:6px;background:#fffbeb;border:1px dashed #f59e0b;color:#b45309;' +
        'border-radius:8px;padding:4px 10px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;user-select:none}' +
      '.qnote-toggle:hover{background:#fef3c7}' +
      '.qnote.open .qnote-toggle{border-style:solid}' +
      '.qnote-has{color:#f59e0b;font-size:9px}' +
      '.qnote-body{margin-top:6px}' +
      /* Vietnamese note: never the exam serif (Georgia has no ố/ầ/ế glyphs → detached marks). */
      '.qnote .qnote-ta{display:block;width:100%;box-sizing:border-box;min-height:64px;resize:vertical;border:1px solid #fde68a;border-radius:8px;' +
        'padding:8px 10px;font-family:\'Inter\',system-ui,-apple-system,\'Segoe UI\',Roboto,Arial,sans-serif;font-size:13.5px;font-weight:400;font-style:normal;' +
        'line-height:1.6;background:#fffdf5;color:#1f2937;user-select:text;-webkit-user-select:text}' +
      '.qnote-tools{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-bottom:6px;font-family:\'Inter\',system-ui,sans-serif}' +
      '.qnote-tool-grp{display:inline-flex;align-items:center;gap:4px}' +
      '.qnote-tb{min-width:30px;height:26px;padding:0 6px;border:1px solid #fde68a;border-radius:6px;background:#fffbeb;color:#b45309;' +
        'font:700 13px/1 \'Inter\',system-ui,sans-serif;cursor:pointer}' +
      '.qnote-tb small{font-size:10px;margin-left:1px}' +
      '.qnote-tb:hover:not(:disabled){background:#fef3c7}' +
      '.qnote-tb:disabled{opacity:.4;cursor:default}' +
      '.qnote-size{min-width:24px;text-align:center;font-size:11.5px;font-weight:700;color:#92400e}' +
      '.qnote-sw{width:20px;height:20px;padding:0;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #d1d5db;cursor:pointer}' +
      '.qnote-sw.on{box-shadow:0 0 0 2px #f59e0b}' +
      '.qnote-sw-def{background:#1f2937}.qnote-sw-red{background:#dc2626}.qnote-sw-blue{background:#2563eb}' +
      '.qnote-sw-green{background:#16a34a}.qnote-sw-purple{background:#9333ea}.qnote-sw-orange{background:#ea580c}' +
      '.qnote.qnote-c-red .qnote-ta{color:#dc2626}.qnote.qnote-c-blue .qnote-ta{color:#2563eb}.qnote.qnote-c-green .qnote-ta{color:#15803d}' +
      '.qnote.qnote-c-purple .qnote-ta{color:#9333ea}.qnote.qnote-c-orange .qnote-ta{color:#c2410c}' +
      '[data-theme="dark"] .qnote-tb{background:#2a2414;border-color:#5c4a1c;color:#fbbf24}' +
      '[data-theme="dark"] .qnote-size{color:#fbbf24}' +
      '[data-theme="dark"] .qnote-sw{border-color:#1f1b10}' +
      '[data-theme="dark"] .qnote-sw-def{background:#f3f4f6}' +
      '[data-theme="dark"] .qnote.qnote-c-red .qnote-ta{color:#f87171}[data-theme="dark"] .qnote.qnote-c-blue .qnote-ta{color:#60a5fa}' +
      '[data-theme="dark"] .qnote.qnote-c-green .qnote-ta{color:#4ade80}[data-theme="dark"] .qnote.qnote-c-purple .qnote-ta{color:#c084fc}' +
      '[data-theme="dark"] .qnote.qnote-c-orange .qnote-ta{color:#fb923c}' +
      '.qnote-ta:focus{outline:none;border-color:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.15)}' +
      '.qnote-st{font-size:11px;color:#9ca3af;text-align:right;min-height:14px;margin-top:2px}' +
      '[data-theme="dark"] .qnote-toggle{background:#2a2414;border-color:#a16207;color:#fbbf24}' +
      '[data-theme="dark"] .qnote-toggle:hover{background:#3a2e12}' +
      '[data-theme="dark"] .qnote .qnote-ta{background:#1f1b10;border-color:#5c4a1c;color:#f3f4f6}';
    (document.head || document.documentElement).appendChild(s);
  }

  function boot() {
    injectCss();
    hydrateIn(document.body);
    if (!window.MutationObserver) return;
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) hydrateIn(added[j]);
      }
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.body) boot();
  else document.addEventListener('DOMContentLoaded', boot);

  window.QuestionNotes = { html: html };
})();
