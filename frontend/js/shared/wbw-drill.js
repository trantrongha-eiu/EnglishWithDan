/* ══════════════════════════════════════════════════════════════════════
   WbwDrill — reusable word-by-word "gõ từng chữ" typing drill.

   Same UX as the "Dịch câu" drill in Luyện viết Task 2 / Task 1 Grammar
   (frontend/task2-practice.html, .wbw-* in writing-practice.css): the answer
   is shown one word at a time as a masked pattern; the student types it
   letter by letter; a wrong character shakes red with an ✕ and is rejected
   (never auto-filled — active recall); a completed word turns green and the
   next word opens; the final word marks the drill done and calls onComplete().

   Self-contained: injects its own <style> on first use (prefixed .wbwd-* so it
   never collides with the page-local .wbw-* copies), Unicode-aware so it works
   for Vietnamese meanings as well as English words.

   Usage:
     WbwDrill.mount(hostEl, {
       answer:      'the canonical string to type',
       bridgeInput: <input>,        // optional: its .value is kept in sync so an
                                    //   existing check function can read it
       onComplete:  () => {...},    // called once, after the last word
       maxErrors:   3,              // optional: fail out on the Nth wrong attempt
       silent:      true,           // optional: no built-in correct/wrong sound
                                    //   (a rejected letter in per-letter mode, a
                                    //   committed mismatch in per-word mode) —
                                    //   counted over the whole drill; used by the
                                    //   single-word vocab drills (VocabBook +
                                    //   vocabulary-lesson quiz).
       maxWordErrors: 3,            // optional: same, but counted per word (reset
                                    //   on each new word) — the sentence drills
                                    //   (Dịch câu nâng cao, WT1/WT2 course,
                                    //   Task 2 Templates, Speaking Part 2).
                                    //   Site-wide rule: 3 wrong tries = fail.
                                    //   Omit both = unlimited tries.
       onFail:      (info) => {...},// called once instead of onComplete when a
                                    //   cap is hit — the drill reveals the
                                    //   correct answer and disables itself;
                                    //   the caller grades this as wrong and
                                    //   makes the student redo it (NOT by
                                    //   re-checking the bridge input, which now
                                    //   holds the correct answer purely for
                                    //   display). info = { word, sofar }: the
                                    //   word the student got stuck on and the
                                    //   words finished before it.
       resumeWords: 3,              // optional: the first N words were typed in an
                                    //   earlier visit — start after them (all of
                                    //   them = shown finished, onComplete is NOT
                                    //   called again)
       onProgress:  () => {...},    // optional: called after each finished word
     });
     WbwDrill.unmount(hostEl);
     WbwDrill.progress(hostEl) -> number // words finished (0 after a fail)
     WbwDrill.isActive(hostEl) -> bool   // mounted and not yet completed
     WbwDrill.peek(hostEl) -> { next, sofar, word, full } | null  // "Hỏi Lulu"
   ══════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var STYLE_ID = 'wbwd-styles';
  var CSS = [
    '.wbwd{margin-top:10px}',
    '.wbwd-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;font-size:12px}',
    '.wbwd-count{background:#f3f4f6;color:#4b5563;border-radius:20px;padding:3px 11px;font-weight:800;white-space:nowrap;transition:background .2s,color .2s}',
    '.wbwd-count.is-full{background:#dcfce7;color:#15803d}',
    '.wbwd-words{display:flex;flex-wrap:wrap;gap:7px 8px;padding:12px;border-radius:12px;background:#f9fafb;border:1px solid #eef0f3;min-height:44px;align-content:flex-start}',
    '.wbwd-word{font-family:"Courier New",ui-monospace,monospace;font-size:14px;font-weight:700;letter-spacing:.5px;padding:5px 10px;border-radius:8px;white-space:nowrap;background:#eef0f3;color:#9ca3af;border:1.5px solid transparent;transition:background .18s,color .18s,border-color .18s,transform .18s}',
    '.wbwd-word.is-peek{color:#6b7280;font-style:italic}',
    '.wbwd-word.is-done{background:#dcfce7;color:#15803d;border-color:#86efac}',
    '.wbwd-word.just-done{animation:wbwd-pop .34s ease}',
    '.wbwd-word.is-active{background:#fff;color:#111827;border-color:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.15)}',
    '.wbwd-word.is-active .wbwd-star{color:#d1d5db}',
    '.wbwd-word.is-active.is-error{border-color:#ef4444;box-shadow:0 0 0 3px rgba(239,68,68,.18);animation:wbwd-shake .24s ease}',
    '.wbwd-word.is-wrong{background:#fee2e2;color:#b91c1c;border-color:#fca5a5}',
    '.wbwd-err{color:#ef4444}',
    '.wbwd-caret{display:inline-block;width:1px;margin:0 1px;border-left:2px solid #f59e0b;animation:wbwd-blink 1s step-end infinite}',
    '.wbwd-input{margin-top:10px;width:100%;box-sizing:border-box;font-family:"Courier New",ui-monospace,monospace;font-size:16px;font-weight:700;letter-spacing:1px;padding:10px 12px;border-radius:10px;border:1.5px solid #d1d5db;background:#fff;color:#111827;transition:border-color .18s,box-shadow .18s,background .18s}',
    '.wbwd-input:focus{outline:none;border-color:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.15)}',
    '.wbwd-input.is-error{border-color:#ef4444;background:#fef2f2;box-shadow:0 0 0 3px rgba(239,68,68,.18);animation:wbwd-shake .24s ease}',
    '.wbwd-input:disabled{background:#f3f4f6;color:#9ca3af}',
    '.wbwd-input.is-warn{border-color:#f59e0b;background:#fffbeb}',
    '.wbwd-hint{margin-top:7px;font-size:11.5px;color:#9ca3af}',
    '.wbwd-ime{margin-top:8px;font-size:12.5px;line-height:1.5;color:#92400e;background:#fef3c7;border:1px solid #fcd34d;border-radius:10px;padding:8px 11px}',
    '[data-theme="dark"] .wbwd-ime{color:#fcd34d;background:#422006;border-color:#854d0e}',
    '[data-theme="dark"] .wbwd-input.is-warn{background:#1c1505}',
    '@keyframes wbwd-shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-4px)}40%{transform:translateX(4px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}',
    '@keyframes wbwd-pop{0%{transform:scale(1)}45%{transform:scale(1.12)}100%{transform:scale(1)}}',
    '@keyframes wbwd-blink{50%{opacity:0}}',
    '[data-theme="dark"] .wbwd-words{background:#0f172a;border-color:#1e293b}',
    '[data-theme="dark"] .wbwd-word{background:#1e293b;color:#64748b}',
    '[data-theme="dark"] .wbwd-word.is-done{background:#052e16;color:#4ade80;border-color:#166534}',
    '[data-theme="dark"] .wbwd-word.is-wrong{background:#450a0a;color:#fca5a5;border-color:#7f1d1d}',
    '[data-theme="dark"] .wbwd-word.is-active{background:#0d0d0d;color:#f1f5f9}',
    '[data-theme="dark"] .wbwd-count{background:#0d0d0d;color:#94a3b8}',
    '[data-theme="dark"] .wbwd-count.is-full{background:#052e16;color:#4ade80}',
    '[data-theme="dark"] .wbwd-input{background:#0d0d0d;border-color:#334155;color:#f1f5f9}',
    '[data-theme="dark"] .wbwd-input:disabled{background:#1e293b;color:#64748b}',
    '@media (max-width:640px){.wbwd-word{font-size:15px}}'
  ].join('');

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // A "typable" character = any Unicode letter or number. Everything else
  // (spaces, hyphens, punctuation) is auto-filled and stays visible in the
  // mask. \p{L}\p{N} with the u flag keeps Vietnamese diacritics intact.
  var TYPABLE = /[\p{L}\p{N}]/u;
  var NOT_TYPABLE = /[^\p{L}\p{N}]/gu;

  // True if the string has any non-ASCII char — used to auto-enable
  // per-word checking (Vietnamese Telex/VNI can't be validated per key).
  function _hasNonAscii(str) {
    str = String(str || "");
    for (var i = 0; i < str.length; i++) if (str.charCodeAt(i) > 127) return true;
    return false;
  }

  // A unit like "m²"/"m³" (IELTS Task 1: square/cubic metres) uses a
  // superscript digit no physical or on-screen keyboard can type directly —
  // a student was stuck unable to finish the word at all. Map superscript
  // digits to their plain-digit equivalent so typing the plain "2"/"3" is
  // accepted as the same character everywhere this drill compares typed
  // input against the target.
  var SUPERSCRIPT_DIGITS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
  var SUPERSCRIPT_RE = /[⁰¹²³⁴-⁹]/g;
  function _deSup(s) {
    return String(s == null ? '' : s).replace(SUPERSCRIPT_RE, function (m) { return SUPERSCRIPT_DIGITS[m]; });
  }

  function nfc(s) {
    s = String(s == null ? '' : s);
    return s.normalize ? s.normalize('NFC') : s;
  }

  // ── Vietnamese keyboard left ON while typing an ENGLISH answer ──────────
  // Students often keep Unikey/EVKey (Telex) or a Vietnamese phone keyboard
  // on, so plain English keystrokes come out accented: "draw" → "dră",
  // "book" → "bôk", "best" → "bét", "add" → "ađ". Per-letter mode used to
  // reject those as wrong letters, and with maxErrors 3 a correctly typed
  // vocab word failed. These helpers read the accented text back as the
  // Telex keys that produced it, so the drill can still accept it.
  var TELEX_TONE_KEY = { '́': 's', '̀': 'f', '̉': 'r', '̃': 'x', '̣': 'j' };

  // One entry per typed letter: the key sequences it may stand for, plus its
  // tone key ('' if none). null = a letter Telex can't produce.
  function _telexUnits(letters) {
    return letters.map(function (ch) {
      var lc = ch.toLowerCase();
      if (lc.charCodeAt(0) < 128) return { opts: [lc], tone: '' };
      if (lc === 'đ') return { opts: ['dd'], tone: '' };
      var d = lc.normalize ? lc.normalize('NFD') : lc;
      var base = d[0], tone = '', mods = '';
      for (var i = 1; i < d.length; i++) {
        if (TELEX_TONE_KEY[d[i]]) tone = TELEX_TONE_KEY[d[i]];
        else mods += d[i];
      }
      if (base.charCodeAt(0) >= 128) return null;
      var opts;
      if (!mods) opts = [base];
      else if (mods === '̂') opts = [base + base];                       // â ê ô ← aa ee oo
      else if (mods === '̆') opts = [base + 'w'];                        // ă ← aw
      else if (mods === '̛') opts = base === 'u' ? ['uw', 'w'] : [base + 'w']; // ư ← uw / w, ơ ← ow
      else return null;
      return { opts: opts, tone: tone };
    });
  }

  // How many letters of `target` (ASCII) the accented `letters` stand for,
  // or -1 if they can't be read as a prefix of it. A tone key may have been
  // pressed any time after its vowel (the IME moves the mark onto the
  // vowel), so it's matched anywhere from there on.
  function _telexPrefixLen(letters, target) {
    var units = _telexUnits(letters);
    for (var u = 0; u < units.length; u++) if (!units[u]) return -1;
    var t = target.toLowerCase();
    var budget = 5000;
    function go(i, pos, pending) {
      if (--budget < 0) return -1;
      for (var p = 0; p < pending.length; p++) {
        if (t[pos] === pending[p]) {
          var r = go(i, pos + 1, pending.slice(0, p) + pending.slice(p + 1));
          if (r >= 0) return r;
        }
      }
      if (i === units.length) return pending ? -1 : pos;
      var unit = units[i];
      for (var k = 0; k < unit.opts.length; k++) {
        var o = unit.opts[k];
        if (t.substr(pos, o.length) === o) {
          var r2 = go(i + 1, pos + o.length, pending + unit.tone);
          if (r2 >= 0) return r2;
        }
      }
      return -1;
    }
    return go(0, 0, '');
  }

  var IME_TIP = '⌨️ Bạn đang bật bộ gõ tiếng Việt nên chữ tự thêm dấu (ă, ô, đ, é…). Không bị tính lỗi, nhưng nên tắt bộ gõ khi gõ tiếng Anh (bấm chữ V → E ở góc màn hình hoặc Ctrl+Shift; điện thoại: đổi sang bàn phím English).';
  var IME_WARN = '⌨️ Bạn đang bật bộ gõ tiếng Việt nên chữ bị thêm dấu (ă, ô, đ, é…). Hãy tắt bộ gõ (bấm chữ V → E ở góc màn hình hoặc Ctrl+Shift; điện thoại: đổi sang bàn phím English) rồi xoá chữ có dấu và gõ lại. Lần này không bị tính lỗi.';

  function tokenize(answer) {
    return nfc(answer).trim().split(/\s+/).filter(Boolean).map(function (raw) {
      var target = raw.replace(NOT_TYPABLE, '');
      var seen = false;
      var mask = Array.from(raw).map(function (ch) {
        if (TYPABLE.test(ch)) { if (!seen) { seen = true; return ch; } return '*'; }
        return ch;
      }).join('');
      return { raw: raw, target: target, mask: mask };
    }).filter(function (t) { return t.target.length > 0; });
  }

  // One drill instance bound to a host element.
  function Drill(host, opts) {
    this.host = host;
    this.answer = nfc(opts.answer);
    this.bridgeInput = opts.bridgeInput || null;
    this.onComplete = typeof opts.onComplete === 'function' ? opts.onComplete : function () {};
    this.onFail = typeof opts.onFail === 'function' ? opts.onFail : null;
    // silent: true = the drill plays no correct/wrong sound of its own — for
    // callers whose onComplete/onFail grading already plays one (vocab
    // quizzes), so the student doesn't hear it twice.
    this.silent = !!opts.silent;
    // 0 = unlimited (default). Fails on the maxErrors-th wrong try.
    this.maxErrors = (typeof opts.maxErrors === 'number' && opts.maxErrors > 0) ? opts.maxErrors : 0;
    this.wrongCount = 0;
    // Per-WORD cap (0 = off): fail on the maxWordErrors-th wrong try on one
    // word — for sentences, where a whole-drill cap (maxErrors) would be too
    // harsh. Reset on each new word.
    this.maxWordErrors = (typeof opts.maxWordErrors === 'number' && opts.maxWordErrors > 0) ? opts.maxWordErrors : 0;
    this.wordWrong = 0;
    this.failed = false;
    this.tokens = tokenize(this.answer);
    this.onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    this.activeIdx = Math.max(0, Math.min(this.tokens.length, Math.floor(Number(opts.resumeWords)) || 0));
    // Per-WORD checking (vs per-letter). Auto-on when the answer has non-ASCII
    // letters, i.e. Vietnamese: Telex/VNI compose one syllable from several
    // keystrokes ("muws" → "mứ"), so matching each keystroke against the
    // composed target ("ư" vs the "u" Telex needs first) makes the word
    // impossible to type. In per-word mode we accept whatever's in the box
    // and only advance once the whole current word matches (NFC, case-insens).
    this.perWord = (opts.perWord != null)
      ? !!opts.perWord
      : _hasNonAscii(this.answer);
    this.typed = '';
    this.erroring = false;
    this.done = this.activeIdx >= this.tokens.length;
    this._errorTimer = null;
    this._completeTimer = null;

    this._onInput = this._onInput.bind(this);
    this._onKeydown = this._onKeydown.bind(this);
    this._onPaste = function (e) { e.preventDefault(); };
    // True between compositionstart and compositionend — see the per-letter
    // branch of _onInput below for why this matters (BUG: "gõ đúng theo gợi
    // ý vẫn báo sai"). Many Android keyboards (Gboard, Samsung Keyboard,
    // SwiftKey with autocorrect/predictive text on) run an IME COMPOSITION
    // for plain English words too, not just Vietnamese/CJK — every keystroke
    // while composing fires an `input` event carrying the whole in-progress
    // word. Per-letter mode used to run its full match-and-reject logic on
    // each of those, including forcibly overwriting the input's `.value` —
    // writing to `.value` mid-composition can desync/cancel the IME's own
    // composition state on several keyboards, and an in-progress composed
    // string legitimately mismatching the target isn't a real wrong
    // keystroke yet anyway. Before maxErrors existed a spurious reject here
    // just meant "try that letter again" and went unnoticed; with maxErrors
    // capping retries, the same glitch could silently burn through the cap
    // and fail a correctly-typed word.
    this._composing = false;
    var self0 = this;
    this._onCompStart = function () { self0._composing = true; };
    // Validate on every `input` event (real-time, same as Luyện viết Task 2's
    // drill) EXCEPT while composing (see above) — compositionend is where a
    // composing keyboard's batched input finally gets the real check, same
    // as it always has for IMEs that don't fire input events mid-composition
    // at all.
    this._onCompEnd = function () { self0._composing = false; self0._onInput(); };
    // Safety net: a composition that never gets a matching compositionend
    // (e.g. the field loses focus mid-composition) must not leave _composing
    // stuck true forever, silently freezing this word's validation.
    this._onBlur = function () { self0._composing = false; };
    this._focus = this.focus.bind(this);

    this._render();
    this._bind();
    if (this.done) this.$input.disabled = true;
    this._syncBridge(false);
    var self = this;
    // opts.autoFocus === false opts out — needed when a page mounts several
    // drills at once (e.g. one per item in a multi-item exercise): every
    // instance's own after-mount focus() would otherwise fire ~30ms later
    // in mount order, so the LAST one ends up stealing focus from all the
    // others. Single-drill pages (the common case) are unaffected — default
    // stays true.
    if (opts.autoFocus !== false) setTimeout(function () { self.focus(); }, 30);
  }

  Drill.prototype._render = function () {
    this.host.innerHTML =
      '<div class="wbwd">' +
        '<div class="wbwd-bar">' +
          '<span class="wbwd-count" data-role="count">0 / 0 từ</span>' +
        '</div>' +
        '<div class="wbwd-words" data-role="words"></div>' +
        '<input class="wbwd-input" data-role="input" type="text" autocomplete="off" ' +
          'autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gõ từng từ" />' +
        '<div class="wbwd-ime" data-role="ime" role="status" style="display:none"></div>' +
        '<div class="wbwd-hint">Gõ từng chữ cái — đúng thì tự mở từ tiếp theo. Không cần gõ dấu câu (-, \', .) — cứ gõ tiếp chữ sau, dấu câu tự thêm. Backspace để xoá.' + this._ruleHint() + '</div>' +
      '</div>';
    this.$count = this.host.querySelector('[data-role="count"]');
    this.$words = this.host.querySelector('[data-role="words"]');
    this.$input = this.host.querySelector('[data-role="input"]');
    this.$ime = this.host.querySelector('[data-role="ime"]');
    this.$words.addEventListener('click', this._focus);
    this._renderWords();
    this._updateBar();
  };

  // The fail rule, spelled out under the drill whenever a cap is set.
  Drill.prototype._ruleHint = function () {
    if (this.maxWordErrors) return ' <b>Gõ sai 1 từ ' + this.maxWordErrors + ' lần là tính sai và phải làm lại.</b>';
    if (this.maxErrors) return ' <b>Gõ sai ' + this.maxErrors + ' lần là tính sai.</b>';
    return '';
  };

  Drill.prototype._bind = function () {
    this.$input.addEventListener('input', this._onInput);
    this.$input.addEventListener('keydown', this._onKeydown);
    this.$input.addEventListener('paste', this._onPaste);
    this.$input.addEventListener('compositionstart', this._onCompStart);
    this.$input.addEventListener('compositionend', this._onCompEnd);
    this.$input.addEventListener('blur', this._onBlur);
  };

  Drill.prototype.destroy = function () {
    clearTimeout(this._errorTimer);
    clearTimeout(this._completeTimer);
    if (this.$input) {
      this.$input.removeEventListener('input', this._onInput);
      this.$input.removeEventListener('keydown', this._onKeydown);
      this.$input.removeEventListener('paste', this._onPaste);
      this.$input.removeEventListener('compositionstart', this._onCompStart);
      this.$input.removeEventListener('compositionend', this._onCompEnd);
      this.$input.removeEventListener('blur', this._onBlur);
    }
    if (this.$words) this.$words.removeEventListener('click', this._focus);
    this.host.innerHTML = '';
  };

  Drill.prototype.focus = function () {
    if (this.done || !this.$input) return;
    this.$input.focus();
  };

  Drill.prototype._renderWords = function () {
    var self = this;
    this.$words.innerHTML = this.tokens.map(function (t, i) {
      if (i < self.activeIdx) {
        return '<span class="wbwd-word is-done" data-i="' + i + '">' + esc(t.raw) + '</span>';
      }
      // The word being typed when maxErrors was exceeded — call out in red,
      // separately from the plain reveal the still-untouched words after it
      // get below (self.failed's peek styling).
      if (self.failed && i === self.activeIdx) {
        return '<span class="wbwd-word is-wrong" data-i="' + i + '">' + esc(t.raw) + '</span>';
      }
      if (i === self.activeIdx && !self.done) {
        // Remaining-star count is by real letters/numbers only — self.typed
        // may already include auto-filled punctuation (e.g. "energy-"), which
        // must not shrink the star count meant for the letters still ahead.
        var typedLetters = self.typed.replace(NOT_TYPABLE, '').length;
        var remaining = Math.max(0, t.target.length - typedLetters);
        var tail = self.erroring
          ? '<span class="wbwd-err">✕</span>'
          : '<span class="wbwd-caret"></span>';
        return '<span class="wbwd-word is-active' + (self.erroring ? ' is-error' : '') + '" data-i="' + i + '">' +
          esc(self.typed) + tail + '<span class="wbwd-star">' + repeat('*', remaining) + '</span></span>';
      }
      // After a maxErrors fail, reveal the remaining (never-attempted) words
      // too — there's no other way left to see them once the drill locks.
      var reveal = self.failed;
      var text = reveal ? esc(t.raw) : esc(t.mask);
      return '<span class="wbwd-word is-locked' + (reveal ? ' is-peek' : '') + '" data-i="' + i + '">' + text + '</span>';
    }).join('');
    if (this.$input && !this.done) {
      var cur = this.tokens[this.activeIdx];
      this.$input.placeholder = cur ? cur.mask : '';
    }
  };

  Drill.prototype._updateBar = function () {
    var total = this.tokens.length;
    var done = this.done ? total : this.activeIdx;
    this.$count.textContent = done + ' / ' + total + ' từ';
    // The green "is-full" pill reads as success — never show it for a failed
    // drill even though `done` counts as `total` there too.
    if (done === total && total > 0 && !this.failed) this.$count.classList.add('is-full');
    else this.$count.classList.remove('is-full');
  };

  // Keep the finished words (or the whole answer once done) in the bridge
  // <input> so an existing check-function can grade it unchanged.
  Drill.prototype._syncBridge = function (full) {
    if (!this.bridgeInput) return;
    this.bridgeInput.value = (full || this.done)
      ? this.answer
      : this.tokens.slice(0, this.activeIdx).map(function (t) { return t.raw; }).join(' ');
  };

  Drill.prototype._flashError = function () {
    if (this.erroring) return;
    this.erroring = true;
    this.wrongCount++;
    this.wordWrong++;
    if (this.$input) this.$input.classList.add('is-error');
    this._renderWords();
    var self = this;
    // Cap reached (the Nth wrong try): stop giving the student more tries to
    // guess the next letter and fail the question out instead of just
    // shaking and waiting for a retry. maxWordErrors counts the current
    // word only.
    if ((this.maxErrors && this.wrongCount >= this.maxErrors) ||
        (this.maxWordErrors && this.wordWrong >= this.maxWordErrors)) {
      this._errorTimer = setTimeout(function () { self._fail(); }, 260);
      return;
    }
    this._errorTimer = setTimeout(function () {
      self.erroring = false;
      if (self.$input) self.$input.classList.remove('is-error');
      self._renderWords();
    }, 260);
  };

  // Reveals the correct answer and disables the drill — used when maxErrors
  // is exceeded. Deliberately separate from _complete(): the bridge input
  // still gets the full correct answer (for display / History), but callers
  // must grade this via onFail, not by re-checking the bridge value, since
  // the student never actually typed it correctly.
  Drill.prototype._fail = function () {
    this.done = true;
    this.failed = true;
    this.erroring = false;
    this._setImeNotice(null);
    if (this.$input) {
      this.$input.classList.remove('is-error');
      this.$input.disabled = true;
      this.$input.blur();
    }
    var stuck = this.tokens[this.activeIdx];
    var info = {
      word: stuck ? stuck.raw.replace(NOT_TYPABLE, '') : '',
      sofar: this.tokens.slice(0, this.activeIdx).map(function (t) { return t.raw; }).join(' ')
    };
    this._renderWords();
    this._updateBar();
    this._syncBridge(true);
    if (!this.silent && typeof window !== 'undefined' && typeof window.playWrong === 'function') window.playWrong();
    var self = this;
    this._completeTimer = setTimeout(function () {
      if (self.onFail) self.onFail(info);
    }, 450);
  };

  Drill.prototype._onKeydown = function (e) {
    if (this.done) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      e.stopPropagation();
      // Per-word mode: Space AND Enter are both an explicit "I've finished
      // this word" signal (Vietnamese words aren't validated per keystroke)
      // — check it now, a no-op if it already auto-advanced on the last
      // `input` event. Enter used to be excluded here and did nothing at
      // all, which just meant a student pressing it (a natural "confirm"
      // reflex) got zero feedback; now safe to treat the same as Space
      // since a committed check on a still-in-progress word (tone mark not
      // landed yet) no longer counts as a wrong attempt — see the
      // isPendingPrefix guard in _onInputWord.
      if (this.perWord) this._onInputWord(this.tokens[this.activeIdx], true);
    }
  };

  // Strip non-typable chars and lower-case — the comparison key for a word.
  function _wordKey(s) { return _deSup(nfc(s).replace(NOT_TYPABLE, '')).toLowerCase(); }

  // Vietnamese "oa/oe/uy" diphthongs are spelled with the tone mark on
  // either vowel depending on convention — "hoà" vs "hòa", "hoá" vs "hóa",
  // "hoạ" vs "họa", "thuý" vs "thúy" — both spellings are in real-world use
  // (older keyboards/textbooks vs. current dictionaries), and a meaning
  // pulled from a dictionary lookup can land on either one independent of
  // which one a student was taught. Compare tone-POSITION-agnostically:
  // NFD-decompose (splits each letter into base + combining marks, so a
  // vowel-quality mark like the horn on ơ/ư stays put and untouched), pull
  // out the single tone-diacritic if any (one Vietnamese syllable carries
  // at most one tone) instead of leaving it attached to whichever vowel,
  // and re-fold everything else back to NFC. Two spellings of the same
  // word normalize to the same key; a genuinely different tone (a wrong
  // answer, not just a different vowel to hang the same tone off of)
  // still does not.
  var TONE_MARK_RE = /[\u0301\u0300\u0309\u0303\u0323]/g; // acute, grave, hook-above, tilde, dot-below
  function _toneAgnosticKey(s) {
    var tone = '';
    var stripped = nfc(s).normalize('NFD').replace(TONE_MARK_RE, function (m) {
      if (!tone) tone = m;
      return '';
    });
    return (stripped.normalize ? stripped.normalize('NFC') : stripped).toLowerCase() + '#' + tone;
  }

  // Same NFD-strip as _toneAgnosticKey, but drops the tone entirely instead
  // of tracking it — used to recognize an IN-PROGRESS word (see
  // _onInputWord's `isPendingPrefix` below), not to judge a finished one.
  function _stripTone(s) {
    var stripped = nfc(s).normalize('NFD').replace(TONE_MARK_RE, '');
    return (stripped.normalize ? stripped.normalize('NFC') : stripped).toLowerCase();
  }

  // Advance past the just-completed active word.
  Drill.prototype._advanceWord = function () {
    this.activeIdx++;
    this.wordWrong = 0;
    this.typed = '';
    if (this.$input) this.$input.value = '';
    this._renderWords();
    this._updateBar();
    this._syncBridge(false);
    var chip = this.$words.querySelector('.wbwd-word[data-i="' + (this.activeIdx - 1) + '"]');
    if (chip) chip.classList.add('just-done');
    if (this.onProgress) this.onProgress();
    if (this.activeIdx >= this.tokens.length) this._complete();
    else this.focus();
  };

  Drill.prototype._onInput = function () {
    if (this.done || !this.$input) return;
    var tok = this.tokens[this.activeIdx];
    if (!tok) return;

    if (this.perWord) { this._onInputWord(tok, false); return; }

    // Mid-composition (see the constructor's _composing comment) — leave the
    // box alone and skip matching entirely; compositionend re-runs this once
    // the IME commits a final value.
    if (this._composing) return;

    // Walk tok.raw (the real word, punctuation and all) instead of the
    // letters-only tok.target, so a punctuation character (hyphen,
    // apostrophe...) is auto-filled into `good` — and shown — the instant
    // the pointer reaches it, whether or not the student actually typed it.
    // A punctuation keystroke they DO type (BUG-089: "energy-efficient"
    // students pressing "-" and seeing nothing happen, thinking the drill
    // was rejecting the key) is simply absorbed as a no-op below — never
    // required, never rejected — so it can't get anyone stuck.
    var typedRaw = nfc(this.$input.value);
    // Accented letters in the box for an English word = a Vietnamese
    // keyboard is on (see _telexPrefixLen), not a wrong letter.
    if (_hasNonAscii(typedRaw.replace(NOT_TYPABLE, '')) && !_hasNonAscii(tok.raw)) {
      this._onInputTelex(tok, typedRaw);
      return;
    }
    this._setImeNotice(null);
    var good = '';
    var pos = 0;
    var rejected = false;
    var skipPunct = function () {
      while (pos < tok.raw.length && !TYPABLE.test(tok.raw[pos])) { good += tok.raw[pos]; pos++; }
    };
    skipPunct();
    for (var k = 0; k < typedRaw.length; k++) {
      var ch = typedRaw[k];
      if (!TYPABLE.test(ch)) continue; // punctuation keystroke — harmless no-op
      var expected = tok.raw[pos];
      if (expected === undefined) { rejected = true; break; }
      if (_deSup(ch).toLowerCase() === _deSup(expected).toLowerCase()) { good += ch; pos++; skipPunct(); }
      else { rejected = true; break; }
    }

    this.typed = good;
    this.$input.value = good;                 // active recall: never auto-fill letters

    if (rejected) { this._flashError(); return; }
    if (pos < tok.raw.length) { this._renderWords(); return; }
    this._advanceWord();
  };

  // Per-letter mode with a Vietnamese keyboard on. Never writes to the box
  // (rewriting it would desync the IME's own buffer) and never counts a
  // strike: if the text reads back as the start of the word, show that
  // progress; if not, show the "turn off Vietnamese typing" warning.
  Drill.prototype._onInputTelex = function (tok, typedRaw) {
    var letters = Array.from(typedRaw).filter(function (ch) { return TYPABLE.test(ch); });
    var n = _telexPrefixLen(letters, tok.target);
    if (n < 0) {
      this._setImeNotice(IME_WARN);
      this._renderWords();
      return;
    }
    this._setImeNotice(IME_TIP);
    // Rebuild the shown progress from the word itself (n letters plus any
    // punctuation the pointer reaches, same as skipPunct above).
    var good = '', pos = 0, seen = 0;
    while (pos < tok.raw.length) {
      if (TYPABLE.test(tok.raw[pos])) { if (seen === n) break; seen++; }
      good += tok.raw[pos]; pos++;
    }
    this.typed = good;
    if (pos < tok.raw.length) { this._renderWords(); return; }
    this._advanceWord();
  };

  // msg = IME_TIP / IME_WARN, or null to hide. Only IME_WARN marks the box.
  Drill.prototype._setImeNotice = function (msg) {
    if (!this.$ime) return;
    if (msg) {
      if (this.$ime.textContent !== msg) this.$ime.textContent = msg;
      this.$ime.style.display = '';
    } else if (this.$ime.style.display !== 'none') {
      this.$ime.style.display = 'none';
    }
    if (this.$input) this.$input.classList.toggle('is-warn', msg === IME_WARN);
  };

  // Per-word validation: never touch the box directly (so IME composition —
  // Telex/VNI "muws" → "mứ" — is left alone), just watch for the whole word
  // to match. `committed` = the student pressed Space, so a non-match is
  // worth a shake.
  Drill.prototype._onInputWord = function (tok, committed) {
    if (this.done || !this.$input || !tok) return;
    var val = nfc(this.$input.value);
    this.typed = val.replace(/\s+$/, '');

    // Mid-composition (see the constructor's _composing comment — same bug
    // class, multi-word case): BUG "gõ 'danh' đúng rồi mà từ 2 lại thành
    // 'danhti'". When a multi-word Vietnamese answer is typed with no pause
    // between words, an IME can keep composing straight through what this
    // drill treats as a word boundary — so an intermediate composed string
    // can spuriously equal a short target word ("danh") a keystroke or two
    // before the IME actually finishes that syllable. Advancing right then
    // clears the box via _advanceWord(), which the still-live composition
    // then overwrites back to its OWN buffered text on the next keystroke —
    // bleeding word 1's letters into word 2. Defer the match/advance to
    // compositionend (which re-runs this via _onInput once composing is
    // false), same principle as per-letter mode; still render so the box
    // itself keeps showing whatever the student is mid-typing.
    if (this._composing && !committed) { this._renderWords(); return; }

    var got = _wordKey(val);
    var want = _wordKey(tok.target);

    if (got === want) { this._advanceWord(); return; }
    // Same word, tone mark just sitting on the other vowel of a diphthong
    // ("hoạ"/"họa", "thuý"/"thúy"...) — see _toneAgnosticKey above.
    if (got && _toneAgnosticKey(got) === _toneAgnosticKey(want)) { this._advanceWord(); return; }

    // BUG: a committed (Space, or Enter — see _onKeydown) press used to
    // flash-error/count-wrong on ANY non-exact match, including a
    // genuinely in-progress word whose tone mark simply hasn't landed yet
    // (real Telex/VNI lag: "kem" appears before the "s" keystroke converts
    // it to "kém" — same base letters, same length, tone just pending).
    // With maxErrors set (vocab drills), a student who typed the word
    // correctly but committed (out of habit, or before the IME's tone
    // conversion caught up) a few times while waiting could burn through
    // the whole cap and get failed on a word they never actually typed
    // wrong. Recognize this case — same tone-stripped letters up to
    // however much has been typed, not yet the full word — as "still
    // typing", not a wrong answer: no error, no advance, just keep waiting.
    var isPendingPrefix = got.length > 0 && got.length <= want.length &&
      _stripTone(got) === _stripTone(want.slice(0, got.length));
    if (committed && isPendingPrefix) { this._renderWords(); return; }

    // Not matching. Stay quiet while they're still (plausibly) mid-word;
    // shake only when they explicitly committed with Space/Enter, or
    // clearly overshot the target length.
    if (!this.erroring && (committed || got.length > want.length + 1)) this._flashError();
    this._renderWords();
  };

  Drill.prototype._complete = function () {
    this.done = true;
    this._setImeNotice(null);
    if (this.$input) { this.$input.disabled = true; this.$input.blur(); }
    this._renderWords();
    this._updateBar();
    this._syncBridge(true);
    // A finished drill (this sentence/word typed correctly) is itself a
    // "correct" moment — students were getting zero audio feedback for it,
    // only hearing anything once every item in a multi-item exercise later
    // triggered the page's own submit()-level playOk/playWrong.
    if (!this.silent && typeof window !== 'undefined' && typeof window.playOk === 'function') window.playOk();
    var self = this;
    this._completeTimer = setTimeout(function () { self.onComplete(); }, 450);
  };

  function repeat(ch, n) { return n > 0 ? new Array(n + 1).join(ch) : ''; }

  var registry = new WeakMap();

  var WbwDrill = {
    // Returns true if a real drill was mounted, false if it declined (empty /
    // untypable answer) — caller should fall back to the plain input then.
    mount: function (host, opts) {
      if (!host || !opts || !opts.answer) return false;
      injectStyles();
      this.unmount(host);
      var tokens = tokenize(opts.answer);
      if (!tokens.length) return false;
      registry.set(host, new Drill(host, opts));
      return true;
    },
    unmount: function (host) {
      if (!host) return;
      var d = registry.get(host);
      if (d) { d.destroy(); registry.delete(host); }
    },
    isActive: function (host) {
      var d = host && registry.get(host);
      return !!(d && !d.done);
    },
    // "Hỏi Lulu": the next letter of the word being typed, never typed in for
    // the student. → { next, sofar, word, full } or null (done / not mounted).
    peek: function (host) {
      var d = host && registry.get(host);
      if (!d || d.done) return null;
      var tok = d.tokens[d.activeIdx];
      if (!tok) return null;
      var have = d.typed.replace(NOT_TYPABLE, '').length;
      var next = tok.target.charAt(have);
      if (!next) return null;
      var sofar = tok.target.slice(0, have + 1);
      return { next: next, sofar: sofar, word: d.activeIdx + 1, full: sofar.length >= tok.target.length };
    },
    progress: function (host) {
      var d = host && registry.get(host);
      return d && !d.failed ? d.activeIdx : 0;
    },
    isMounted: function (host) {
      return !!(host && registry.get(host));
    }
  };

  global.WbwDrill = WbwDrill;
})(window);
