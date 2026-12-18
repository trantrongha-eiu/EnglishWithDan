/**
 * shared/dictionary-lookup.js — double-click word lookup + "save to vocab
 * book" popup, shared by Writing and Vocab/dashboard pages.
 *
 * Reading (js/reading-v2.js) and Listening (inline in listening.html) each
 * have their own copy of this exact logic already — this is deliberately a
 * THIRD copy made reusable instead of a fourth/fifth hand-rolled one, since
 * Writing and Vocab both need it. Reading/Listening are left untouched
 * (out of scope) rather than migrated onto this module.
 *
 * Host page requirements (all already present on writing.html/dashboard.html):
 *   - window.AuthService.authHeader() (js/shared/auth-service.js)
 *   - window.escHtml()                (js/shared/utils.js)
 *   - window.showVocabToast()         (js/shared/toast.js)
 *   - markup: #dict-popup and #dict-vocab-modal (see writing.html/dashboard.html)
 *   - css/dictionary-popup.css loaded
 *
 * Usage: call setupDictionaryDouble(containerId, source) once per container
 * every time that container's innerHTML is (re)rendered — it removes any
 * previously-attached listener first, so re-calling on every render is safe
 * and required (a fresh innerHTML detaches nothing, but re-adding without
 * the removeEventListener guard would stack duplicate handlers).
 *
 * Selection quirk: window.getSelection() does not reach into <textarea>/
 * <input> internals (they're replaced form controls, not real DOM text), so
 * a double-click inside a student's own essay textarea is read via
 * target.selectionStart/selectionEnd instead — the browser still performs
 * native double-click word selection there, it's just not exposed through
 * the Selection API.
 */
(function () {
  'use strict';
  // A page's own <script> tag and nav.js's loader can both bring this in.
  if (window.__ewsDictLookupLoaded) return;
  window.__ewsDictLookupLoaded = true;

  // Reuse the same base URL AuthService already exposes (avoids yet another
  // hardcoded copy of it — writing.js and dashboard.js each already define
  // their own `API` constant with two different conventions, one with the
  // /api suffix and one without).
  var VOCAB_API_BASE = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';

  // nav.js also loads this module on pages that never asked for it (see the
  // page-wide fallback at the bottom), where utils.js / toast.js may be
  // missing — so don't assume those globals.
  function escHtml(s) {
    if (window.escHtml) return window.escHtml(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function showVocabToast(msg, type) {
    if (window.showVocabToast) return window.showVocabToast(msg, type);
    if (window.showToast) return window.showToast(msg, type);
  }

  // Popup + "save to vocab book" markup and CSS, added on first use when the
  // page doesn't ship its own copy.
  var POPUP_HTML =
    '<div id="dict-popup" class="dict-popup hidden">' +
      '<div class="dict-header">' +
        '<span class="dict-word" id="dict-word"></span>' +
        '<span class="dict-phonetic" id="dict-phonetic"></span>' +
        '<button class="dict-speak" onclick="speakDictWord()" title="Nghe phát âm"><i class="fas fa-volume-up"></i></button>' +
        '<button class="dict-close" onclick="closeDictPopup()"><i class="fas fa-times"></i></button>' +
      '</div>' +
      '<div id="dict-body" class="dict-body"></div>' +
    '</div>';
  var MODAL_HTML =
    '<div id="dict-vocab-modal" class="dict-vocab-modal hidden">' +
      '<div class="dict-vocab-box">' +
        '<div class="dict-vocab-header">' +
          '<h3>📚 Lưu vào sổ từ vựng</h3>' +
          '<button class="dict-vocab-close" onclick="closeVocabPickerModal()"><i class="fas fa-times"></i></button>' +
        '</div>' +
        '<div class="dict-vocab-body">' +
          '<div id="dict-vocab-book-list"></div>' +
          '<div class="rd-vocab-new-section">' +
            '<div class="rd-vocab-new-label">Hoặc tạo sổ mới:</div>' +
            '<div style="display:flex;gap:8px">' +
              '<input id="dict-new-book-name" type="text" placeholder="Tên sổ mới..." maxlength="40" class="rd-vocab-input" onkeydown="if(event.key===\'Enter\') createDictBookAndSave()" />' +
              '<button onclick="createDictBookAndSave()" class="rd-vocab-create-btn">+ Tạo &amp; lưu</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  function _ensureMarkup() {
    if (!document.querySelector('link[href*="dictionary-popup.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/css/dictionary-popup.css?v=d8110276ca';
      document.head.appendChild(link);
    }
    if (!document.getElementById('dict-popup')) document.body.insertAdjacentHTML('beforeend', POPUP_HTML);
    if (!document.getElementById('dict-vocab-modal')) document.body.insertAdjacentHTML('beforeend', MODAL_HTML);
  }

  var _word = '';
  var _source = 'other';
  var _currentData = null;
  var _cache = new Map();
  var _pendingWordData = null;

  // Insertion-ordered LRU-ish cap so a long study session can't grow either
  // cache without bound.
  function _cacheSet(map, key, val, max) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    while (map.size > (max || 200)) map.delete(map.keys().next().value);
  }

  // MyMemory is a fuzzy-matched translation-MEMORY search, not a dictionary —
  // for a rare/short query it happily returns whole unrelated sentences that
  // merely score some fuzzy similarity (e.g. querying "inexplicably" can
  // return a match whose segment is "Bubaye inexplicably falls", quality "0",
  // match 0.5). Treating that match's translation as an "other meaning" of
  // the single word is wrong — only a match whose segment IS the word itself
  // (a real word-level TM entry) is a genuine alternate meaning; anything
  // else is a sentence-level entry, useful only as an example sentence.
  function _normForMatch(s) {
    return String(s || '').trim().toLowerCase().replace(/[.,!?;:'"]+$/, '');
  }
  function _escRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  // Public-corpora TM entries are often glossary scrapes, not real sentences
  // (e.g. "Mammal class\t83" — a tab-separated glossary row, not usage in
  // context) — require actual sentence shape before treating a segment as
  // an example: no tab/control chars, no trailing bare-number token, and
  // enough words to be a real clause rather than a 2-word phrase pairing.
  function _looksLikeSentence(seg) {
    if (/[\t\r\n]/.test(seg)) return false;
    var words = seg.split(/\s+/);
    if (words.length < 3) return false;
    if (/^\d+$/.test(words[words.length - 1])) return false;
    return true;
  }

  // Plain fetch() has no timeout — if a lookup API is blocked by a firewall/
  // extension that silently drops the connection instead of erroring (rather
  // than rejecting quickly, e.g. a CORS block or 4xx), the request just stays
  // pending forever. Since lookupWord awaits Promise.allSettled on all three
  // lookup fetches, ANY one of them hanging means allSettled never resolves
  // either, and the popup is stuck on "Đang tra..." with no way out. This
  // wrapper aborts a fetch that takes too long so it always settles (as a
  // rejection), same as a normal network failure.
  function _fetchWithTimeout(url, ms) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, ms);
    return fetch(url, { signal: controller.signal }).finally(function () { clearTimeout(timer); });
  }

  async function _vocabFetch(path, opts) {
    opts = opts || {};
    var res = await fetch(VOCAB_API_BASE + path, Object.assign({}, opts, {
      headers: Object.assign(
        { 'Content-Type': 'application/json' },
        window.AuthService ? window.AuthService.authHeader() : {},
        opts.headers || {}
      )
    }));
    if (res.status === 401) {
      // Match every other API call on these pages: an expired/invalid
      // token clears the session and redirects to login instead of just
      // showing a generic error toast forever.
      if (window.AuthService) window.AuthService.logout();
      throw new Error('Unauthorized');
    }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      // .status/.body match ApiClient.handleResponse's shape (js/shared/
      // api-client.js) so callers can use the same err.status===403 &&
      // err.body.requiresPremium check as writing.js/speaking.js instead of
      // only getting a bare message with no way to detect "needs upgrade".
      var err = new Error(data.message || ('HTTP ' + res.status));
      err.status = res.status;
      err.body = data;
      throw err;
    }
    return data;
  }

  // selectionStart/selectionEnd only exist on textarea and text-like input
  // types — accessing it on e.g. a checkbox throws InvalidStateError, and
  // #words-tbody (dashboard.js) renders a row-select checkbox in every row.
  var TEXT_INPUT_TYPES = { text: 1, search: 1, url: 1, tel: 1, password: 1 };

  // Quiz answer/tile buttons across the site (Notebook MC+Mixed, Vocabulary
  // Lesson mcq/translate/rearrange) render each choice as a <button> —
  // Chromium never populates window.getSelection() from a double-click
  // inside a <button> (unlike the <label>-based options Reading/Listening
  // use, where native word-selection works fine), so without this special
  // case double-click lookup silently did nothing on every quiz answer.
  var ANSWER_BUTTON_SELECTOR = '.answer-option, .rearrange-tile, .rearrange-slot-tile';

  // Drag-and-drop tiles (Task 1/2, Speaking, Noun Phrase course "classify
  // into groups" / "reorder" exercises — .t1-chip, .t1-ord-row) set
  // user-select:none so a mouse-drag doesn't also start a text selection.
  // That CSS property also silently blocks the browser's own native
  // double-click word-selection, so window.getSelection() below returns
  // nothing and the popup never opened for any word inside one of these
  // tiles. Detected generically via computed style (inherited, so it
  // still matches a nested span/text node) rather than a hardcoded class
  // list, so it covers this pattern wherever it's used, not just today's
  // known tiles. caretRangeFromPoint/caretPositionFromPoint find the exact
  // character under the click regardless of user-select, then the word
  // around it is extracted by hand.
  function _wordAtPoint(x, y) {
    var range = null;
    try {
      if (document.caretRangeFromPoint) {
        range = document.caretRangeFromPoint(x, y);
      } else if (document.caretPositionFromPoint) {
        var pos = document.caretPositionFromPoint(x, y);
        if (pos && pos.offsetNode) {
          range = document.createRange();
          range.setStart(pos.offsetNode, pos.offset);
        }
      }
    } catch (e) { return ''; }
    if (!range || !range.startContainer || range.startContainer.nodeType !== 3) return '';
    var text = range.startContainer.textContent || '';
    var offset = range.startOffset;
    var isWordChar = function (c) { return /[A-Za-z'-]/.test(c); };
    var start = offset, end = offset;
    while (start > 0 && isWordChar(text.charAt(start - 1))) start--;
    while (end < text.length && isWordChar(text.charAt(end))) end++;
    return text.slice(start, end);
  }

  function _extractDoubleClickedWord(e) {
    var target = e.target;
    var raw = '';
    var answerBtn = target && target.closest ? target.closest(ANSWER_BUTTON_SELECTOR) : null;
    if (target && target.tagName === 'TEXTAREA') {
      var start = target.selectionStart, end = target.selectionEnd;
      if (start == null || end == null || start === end) return '';
      raw = target.value.substring(start, end);
    } else if (target && target.tagName === 'INPUT' && TEXT_INPUT_TYPES[target.type]) {
      var start2 = target.selectionStart, end2 = target.selectionEnd;
      if (start2 == null || end2 == null || start2 === end2) return '';
      raw = target.value.substring(start2, end2);
    } else if (answerBtn) {
      raw = answerBtn.textContent || '';
    } else if (e.ewsTouchTap) {
      // A double-TAP (js/shared/touch-select.js) selects nothing on a phone —
      // and a selection left from before isn't the word under the finger.
      raw = _wordAtPoint(e.clientX, e.clientY);
    } else {
      var sel = window.getSelection();
      // Double-clicking a non-text element (e.g. the <img> chart in a Task 1
      // prompt) doesn't clear a PREVIOUS text selection made elsewhere on the
      // page — without this check, that stale selection would be picked up
      // and reopen the popup with the old word instead of correctly doing
      // nothing (there's no text under an image to look up).
      if (sel && sel.rangeCount && target && target.contains(sel.anchorNode)) {
        raw = sel.toString();
      }
      if (!raw && target && getComputedStyle(target).userSelect === 'none') {
        raw = _wordAtPoint(e.clientX, e.clientY);
      }
    }
    var word = raw.trim();
    if (!word || word.split(/\s+/).length > 3 || word.length < 2) return '';
    return word;
  }

  // A plain browser dblclick only ever selects a single word — there is no
  // native gesture that produces a "double-click on a 2-3 word phrase".
  // Students who want to save a phrase instead drag-select it (mousedown,
  // drag across the words, mouseup), which never fires dblclick at all, so
  // the popup silently never appeared for multi-word selections even though
  // the extraction/lookup logic below already accepts up to 3 words. This
  // mouseup listener is the multi-word counterpart to _extractDoubleClickedWord:
  // it only acts when the mouseup left behind a selection that spans more
  // than one word, so it never double-fires for an ordinary double-click
  // (that stays on the dblclick listener) and never fires for a plain
  // single click (collapsed/empty selection) or a quiz-answer/input click.
  function _extractDragSelectedPhrase(e) {
    var target = e.target;
    if (target && target.closest && target.closest(ANSWER_BUTTON_SELECTOR)) return '';
    if (target && (target.tagName === 'TEXTAREA' ||
        (target.tagName === 'INPUT' && TEXT_INPUT_TYPES[target.type]))) return '';
    var sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return '';
    if (!target || !target.contains(sel.anchorNode)) return '';
    var word = sel.toString().trim();
    // A single-word selection is normally the dblclick handler's job — but a
    // deliberate DRAG across one word never fires dblclick, so handle it here
    // too. `e.detail >= 2` means this mouseup is the tail of an actual
    // double-click, which _extractDoubleClickedWord already caught — skip it
    // here so the popup doesn't open twice.
    if (!/\s/.test(word) && e.detail >= 2) return '';
    if (word.split(/\s+/).length > 3 || word.length < 2) return '';
    return word;
  }

  // gate (optional): fn returning falsy skips the lookup entirely — used by
  // Reading/Listening, where double-click lookup only fires while their own
  // toolbar "Dict" tool is toggled on and a review/practice/retry screen is
  // active. Callers that don't pass a gate get the old unconditional behavior.
  // The gate is handed the triggering event, so a page can also skip parts of
  // its container (e.g. Shadowing's Vietnamese translation lines).
  // Pointer coords from either a mouse event or a touch event (touchend
  // carries no clientX/Y of its own — the last touch point is on
  // changedTouches). Falls back to the viewport centre so positionDictPopup
  // never gets NaN.
  function _evtXY(e) {
    if (typeof e.clientX === 'number' && e.clientX) return { x: e.clientX, y: e.clientY };
    if (e.changedTouches && e.changedTouches.length) {
      return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }

  function setupDictionaryDouble(containerId, source, gate) {
    var el = document.getElementById(containerId);
    if (!el) return;
    if (el._dictHandler) el.removeEventListener('dblclick', el._dictHandler);
    if (el._dictMouseupHandler) el.removeEventListener('mouseup', el._dictMouseupHandler);
    if (el._dictTouchHandler) el.removeEventListener('touchend', el._dictTouchHandler);
    el._dictSource = source || 'other';
    el._dictGate = gate || null;
    // Nested containers: the innermost one owns the event (its gate decides),
    // so an outer container can't open the same word a second time.
    el._dictHandler = function (e) {
      if (e.__ewsDictOwned) return;
      e.__ewsDictOwned = true;
      if (el._dictGate && !el._dictGate(e)) return;
      var word = _extractDoubleClickedWord(e);
      if (!word) return;
      _source = el._dictSource;
      var p = _evtXY(e);
      lookupWord(word, p.x, p.y);
    };
    // Shared by mouseup (desktop drag-select) and touchend (mobile "bôi
    // đen" — double-tap-and-drag / long-press selection): both leave a
    // non-collapsed window.getSelection() behind, which is all
    // _extractDragSelectedPhrase reads. A 400ms debounce stops a synthesized
    // mouseup right after a real touchend from opening the popup twice.
    function runDragSelect(e) {
      if (e.__ewsDictOwned) return;
      e.__ewsDictOwned = true;
      if (el._dictGate && !el._dictGate(e)) return;
      var now = Date.now();
      if (now - (el._dictLastLookup || 0) < 400) return;
      var word = _extractDragSelectedPhrase(e);
      if (!word) return;
      el._dictLastLookup = now;
      _source = el._dictSource;
      var p = _evtXY(e);
      lookupWord(word, p.x, p.y);
    }
    el._dictMouseupHandler = runDragSelect;
    el._dictTouchHandler = runDragSelect;
    el.addEventListener('dblclick', el._dictHandler);
    el.addEventListener('mouseup', el._dictMouseupHandler);
    el.addEventListener('touchend', el._dictTouchHandler);
  }

  // Pull phonetic / part-of-speech / example sentences out of a
  // dictionaryapi.dev response into `data` (mutates in place).
  function _mergeDictApi(data, value) {
    if (!Array.isArray(value)) return;
    var entry = value[0];
    data.phonetic = data.phonetic
      || (entry && entry.phonetic)
      || (entry && entry.phonetics && (entry.phonetics.find(function (p) { return p.text; }) || {}).text)
      || '';
    data.partOfSpeech = data.partOfSpeech
      || (entry && entry.meanings && entry.meanings[0] && entry.meanings[0].partOfSpeech) || '';
    var meanings = (entry && entry.meanings) || [];
    outer:
    for (var i = 0; i < meanings.length; i++) {
      var defs = meanings[i].definitions || [];
      for (var j = 0; j < defs.length; j++) {
        if (defs[j].example && data.examples.indexOf(defs[j].example) === -1) {
          data.examples.push(defs[j].example);
          if (data.examples.length >= 3) break outer;
        }
      }
    }
  }

  // Pull "other meanings" + fallback example sentences out of a MyMemory
  // response into `data`. Run only once the primary meaning is known so the
  // dedup against it is correct.
  function _mergeMyMemory(data, value, word) {
    // Google Translate (the primary-meaning source) is an unofficial endpoint
    // that 429s readily — from a datacenter IP, or a shared school/office NAT
    // under load. When it comes back empty, fall back to MyMemory's own
    // top-level translation instead of leaving the popup on "Không tìm thấy"
    // even though MyMemory clearly has the word. Same junk-guard the owl uses.
    if (!data.primaryMeaning) {
      var mmPrimary = (value && value.responseData && value.responseData.translatedText || '').trim();
      var junk = /^please\s|^invalid|mymemory warning|no query specified|quota/i.test(mmPrimary);
      var echoedQuery = mmPrimary.toLowerCase() === String(word || '').trim().toLowerCase();
      if (mmPrimary && !junk && !echoedQuery) {
        data.primaryMeaning = mmPrimary.replace(/[,.;:]+$/, '').trim();
      }
    }
    var seen = {}; seen[(data.primaryMeaning || '').toLowerCase()] = true;
    var normWord = _normForMatch(word);
    var matches = ((value && value.matches) || [])
      .filter(function (m) { return m.translation && typeof m.translation === 'string' && m.segment; })
      .sort(function (a, b) { return (parseFloat(b.quality) || 0) - (parseFloat(a.quality) || 0); });
    for (var k = 0; k < matches.length && data.otherMeanings.length < 3; k++) {
      if (_normForMatch(matches[k].segment) !== normWord) continue;
      var val = matches[k].translation.trim().replace(/[,.;:]+$/, '').trim();
      if (!val || val.length > 45 || seen[val.toLowerCase()]) continue;
      if (/^[a-z0-9\s\-,.'"!?()\[\]]+$/i.test(val)) continue;
      seen[val.toLowerCase()] = true;
      data.otherMeanings.push(val);
    }
    if (data.examples.length < 3) {
      var wordRe = new RegExp('\\b' + _escRegExp(normWord) + '\\b', 'i');
      for (var m2 = 0; m2 < matches.length && data.examples.length < 3; m2++) {
        var seg = matches[m2].segment.trim();
        if (_normForMatch(seg) === normWord) continue;
        if (!_looksLikeSentence(seg) || !wordRe.test(seg)) continue;
        if (data.examples.indexOf(seg) === -1) data.examples.push(seg);
      }
    }
  }

  var _lookupSeq = 0;

  var NOT_FOUND = 'Không tìm thấy';
  var _renderedKey = null;

  // ── "Nghĩa của bạn" — the student's own meaning for a word ────────────
  // The machine translation is often off for the sense in front of them
  // ("as" → "BẰNG"), so the ✎ button lets them type their own. It is shown
  // first the next time they look the word up; the dictionary's meaning
  // moves to the "Nghĩa khác" chips so it's one tap away. "Lưu từ" saves
  // whatever meaning is showing, so the vocab book gets theirs too.
  //
  // Stored per account on the server (/api/dictionary/my-meanings) so it
  // follows the student to any device. localStorage is the copy the popup
  // reads, instantly and offline:
  //   MY_MEANINGS_KEY  word → meaning, the last state seen
  //   MY_PENDING_KEY   word → meaning ('' = delete) not yet on the server;
  //                    retried at the next sync if a save failed
  //   MY_OWNER_KEY     whose meanings these are — a different account
  //                    logging in on this device never sees (or uploads)
  //                    the previous one's
  // The first sync on a device also uploads meanings typed there before
  // sync existed (onlyIfMissing: never overwrites the server's).
  var MY_MEANINGS_KEY = 'ewd_dict_my_meanings';
  var MY_PENDING_KEY = 'ewd_dict_my_meanings_pending';
  var MY_OWNER_KEY = 'ewd_dict_my_meanings_uid';
  var MY_MEANINGS_MAX = 2000;   // = the server's per-student cap
  function _myKey(w) { return String(w || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function _readMap(k) {
    try {
      var o = JSON.parse(localStorage.getItem(k) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  }
  function _writeMap(k, o) {
    try { localStorage.setItem(k, JSON.stringify(o)); } catch (e) {}
  }
  function _myOwner() {
    try { return localStorage.getItem(MY_OWNER_KEY) || ''; } catch (e) { return ''; }
  }
  function _currentUid() {
    try {
      var A = window.AuthService;
      if (!A || !A.isLoggedIn || !A.isLoggedIn()) return '';
      var u = A.getUser && A.getUser();
      return u && (u._id || u.id) ? String(u._id || u.id) : '';
    } catch (e) { return ''; }
  }
  // The local copy belongs to someone else (another account was logged in
  // on this device, or nobody is now).
  function _myCopyForeign() {
    var owner = _myOwner();
    return !!owner && owner !== _currentUid();
  }
  function _resetMyCopy() {
    _writeMap(MY_MEANINGS_KEY, {});
    _writeMap(MY_PENDING_KEY, {});
    try { localStorage.removeItem(MY_OWNER_KEY); } catch (e) {}
  }
  function _readMyMeanings() { return _readMap(MY_MEANINGS_KEY); }
  function _getMyMeaning(key) {
    if (_myCopyForeign()) return '';
    var v = _readMyMeanings()[_myKey(key)];
    return typeof v === 'string' ? v : '';
  }
  function _setMyMeaning(key, val) {
    key = _myKey(key);
    if (!key) return;
    if (_myCopyForeign()) _resetMyCopy();
    var all = _readMyMeanings();
    delete all[key];               // re-insert so the newest stays last
    if (val) all[key] = val;
    var keys = Object.keys(all);
    for (var i = 0; i < keys.length - MY_MEANINGS_MAX; i++) delete all[keys[i]];
    _writeMap(MY_MEANINGS_KEY, all);
    if (!_currentUid()) return;    // logged out: this device only
    var pending = _readMap(MY_PENDING_KEY);
    pending[key] = val || '';
    _writeMap(MY_PENDING_KEY, pending);
    _flushMyMeanings();
  }

  // Own fetch, not _vocabFetch: a background sync must never log the
  // student out or toast at them — a failed save just stays pending.
  function _myMeaningsApi(method, body) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 10000) : null;
    return fetch(VOCAB_API_BASE + '/dictionary/my-meanings', {
      method: method,
      headers: Object.assign({ 'Content-Type': 'application/json' },
        window.AuthService ? window.AuthService.authHeader() : {}),
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      return r.ok ? r.json().catch(function () { return null; }) : null;
    }).catch(function () { return null; }).finally(function () { if (timer) clearTimeout(timer); });
  }

  var _flushing = null;
  var _flushAgain = false;
  // Sends MY_PENDING_KEY to the server; resolves true once nothing is left.
  function _flushMyMeanings() {
    if (_flushing) { _flushAgain = true; return _flushing; }
    _flushing = (async function () {
      do {
        _flushAgain = false;
        var sent = _readMap(MY_PENDING_KEY);
        var words = Object.keys(sent).slice(0, 500);
        if (!words.length) return true;
        var batch = {};
        words.forEach(function (w) { batch[w] = sent[w]; });
        var res = await _myMeaningsApi('POST', { meanings: batch });
        if (!res || !res.success) return false;
        // Drop what was sent, unless it was edited again in the meantime.
        var now = _readMap(MY_PENDING_KEY);
        words.forEach(function (w) { if (now[w] === batch[w]) delete now[w]; });
        _writeMap(MY_PENDING_KEY, now);
        if (Object.keys(now).length) _flushAgain = true;
      } while (_flushAgain);
      return true;
    })().finally(function () { _flushing = null; });
    return _flushing;
  }

  // Once per page load per account (first lookup): upload what's pending,
  // then take the server's list as the local copy.
  var _syncedUid = '';
  function _syncMyMeanings() {
    var uid = _currentUid();
    if (!uid || _syncedUid === uid) return null;
    _syncedUid = uid;
    return (async function () {
      var owner = _myOwner();
      if (owner && owner !== uid) _resetMyCopy();
      else if (!owner) {
        var local = _readMyMeanings();
        var words = Object.keys(local);
        for (var i = 0; i < words.length; i += 500) {
          var chunk = {};
          words.slice(i, i + 500).forEach(function (w) { chunk[w] = local[w]; });
          var up = await _myMeaningsApi('POST', { meanings: chunk, onlyIfMissing: true });
          if (!up || !up.success) throw new Error('upload failed');
        }
      }
      await _flushMyMeanings();
      var res = await _myMeaningsApi('GET');
      if (!res || !res.meanings || typeof res.meanings !== 'object') throw new Error('list failed');
      if (_currentUid() !== uid) return;
      var server = res.meanings;
      // A change made while this ran (still pending) beats the server's copy.
      var pending = _readMap(MY_PENDING_KEY);
      Object.keys(pending).forEach(function (w) {
        if (pending[w]) server[w] = pending[w]; else delete server[w];
      });
      _writeMap(MY_MEANINGS_KEY, server);
      try { localStorage.setItem(MY_OWNER_KEY, uid); } catch (e) {}
      // Repaint an open popup that now has a (different) meaning of theirs.
      var popup = document.getElementById('dict-popup');
      if (_currentData && _word && _renderedKey === _word.toLowerCase() &&
          popup && !popup.classList.contains('hidden')) {
        renderDictPopup(_currentData);
      }
    })().catch(function () { _syncedUid = ''; });   // try again next lookup
  }

  function lookupWord(word, x, y) {
    _ensureMarkup();
    _syncMyMeanings();
    var key = word.toLowerCase();
    _word = word;
    _renderedKey = null; // a fresh lookup always opens on the "Nghĩa" tab
    if (window.WordAudio) window.WordAudio.prefetch(word);
    document.getElementById('dict-word').textContent = word;
    var _ph = document.getElementById('dict-phonetic');
    _ph.textContent = ''; _ph.style.display = 'none';
    positionDictPopup(x, y);
    document.getElementById('dict-popup').classList.remove('hidden');

    if (_cache.has(key)) { renderDictPopup(_cache.get(key)); return; }

    document.getElementById('dict-body').innerHTML = '<div class="dict-loading">Đang tra...</div>';

    // Progressive render: the three sources have very different (and often
    // slow / flaky) latencies. Awaiting all three before showing anything
    // meant the popup sat on "Đang tra..." until the SLOWEST settled — up to
    // the full 6s timeout. Now the Vietnamese meaning (Google Translate,
    // normally the quickest) paints as soon as it's back, and phonetic /
    // other-meanings / examples fill in behind it.
    var reqId = ++_lookupSeq;
    var enc = encodeURIComponent;
    var data = { phonetic: '', partOfSpeech: '', primaryMeaning: '', otherMeanings: [], examples: [] };
    var done = { trans: false, dict: false, mem: false };
    var memValue = null;

    function fresh() { return reqId === _lookupSeq && _word.toLowerCase() === key; }
    function paint() {
      if (!fresh()) return;
      // Nothing worth showing yet — keep the spinner until a meaning lands
      // or every source has given up.
      if (!data.primaryMeaning && !(done.trans && done.dict && done.mem)) return;
      renderDictPopup({
        phonetic: data.phonetic, partOfSpeech: data.partOfSpeech,
        primaryMeaning: data.primaryMeaning || NOT_FOUND,
        otherMeanings: data.otherMeanings, examples: data.examples
      });
    }
    function afterEach() {
      // MyMemory needs the primary meaning to dedup against — process it
      // once both it and Translate have settled.
      if (done.trans && done.mem && !data._memMerged) {
        data._memMerged = true;
        if (memValue) { try { _mergeMyMemory(data, memValue, word); } catch (e) {} }
      }
      paint();
      // A lookup where every source failed (offline, 429) isn't cached —
      // otherwise the word stayed "Không tìm thấy" for the rest of the visit.
      if (done.trans && done.dict && done.mem && fresh() && data.primaryMeaning) {
        _cacheSet(_cache, key, {
          phonetic: data.phonetic, partOfSpeech: data.partOfSpeech,
          primaryMeaning: data.primaryMeaning || NOT_FOUND,
          otherMeanings: data.otherMeanings, examples: data.examples
        }, 200);
      }
    }

    _fetchWithTimeout('https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=' + enc(word), 6000)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) { try { if (v) data.primaryMeaning = (v[0][0][0] || '').trim(); } catch (e) {} })
      .catch(function () {})
      .finally(function () { done.trans = true; afterEach(); });

    _fetchWithTimeout('https://api.dictionaryapi.dev/api/v2/entries/en/' + enc(word), 6000)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) { try { _mergeDictApi(data, v); } catch (e) {} })
      .catch(function () {})
      .finally(function () { done.dict = true; afterEach(); });

    _fetchWithTimeout('https://api.mymemory.translated.net/get?q=' + enc(word) + '&langpair=en|vi', 6000)
      .then(function (r) { return r.json(); })
      .then(function (v) { memValue = v; })
      .catch(function () {})
      .finally(function () { done.mem = true; afterEach(); });
  }

  // Show the IPA transcription wrapped in / … / (dictionaryapi.dev usually
  // includes the slashes, but not always) so it reads as a phonetic and not
  // as a stray Latin word.
  function _fmtIpa(p) {
    p = (p || '').trim();
    if (!p) return '';
    return /^[\/\[].*[\/\]]$/.test(p) ? p : '/' + p.replace(/^\/|\/$/g, '') + '/';
  }

  function renderDictPopup(data) {
    _currentData = data;
    // Progressive paints re-render the same word up to 3 times — keep what
    // the student already did there (Collocations tab open / loading, an
    // "other meaning" chip picked) instead of snapping back to "Nghĩa".
    var key = (_word || '').toLowerCase();
    var same = _renderedKey === key;
    _renderedKey = key;
    var oldColloc = same ? document.getElementById('dict-tab-collocations') : null;
    var collocOpen = !!(oldColloc && oldColloc.style.display !== 'none');
    var pickedChip = same ? document.querySelector('#dict-body .dict-meaning-chip.active') : null;
    var picked = pickedChip ? pickedChip.getAttribute('data-meaning') : null;
    // …and a half-typed "Nghĩa của tôi" survives a late paint too.
    var oldInput = same ? document.getElementById('dict-my-input') : null;
    if (oldInput && oldInput.closest('[hidden]')) oldInput = null;
    var editing = oldInput ? { value: oldInput.value, focused: document.activeElement === oldInput,
      selStart: oldInput.selectionStart, selEnd: oldInput.selectionEnd } : null;

    var custom = _getMyMeaning(key);
    var dictMeaning = data.primaryMeaning;
    var shown = custom || dictMeaning;
    var others = [];
    var seenOther = {}; seenOther[shown.toLowerCase()] = true;
    if (custom && dictMeaning && dictMeaning !== NOT_FOUND) others.push(dictMeaning);
    others = others.concat(data.otherMeanings).filter(function (m) {
      var k = String(m).toLowerCase();
      if (seenOther[k]) return false;
      seenOther[k] = true;
      return true;
    });
    var ipa = _fmtIpa(data.phonetic);
    var meta = [ipa, data.partOfSpeech].filter(Boolean).join('  ·  ');
    var phonEl = document.getElementById('dict-phonetic');
    phonEl.textContent = meta;
    phonEl.style.display = meta ? '' : 'none';   // don't reserve a blank line when there's no IPA

    // Chips carry their value in a data- attribute (HTML-escaped) and get a
    // real click listener wired below — the old inline
    // onclick="selectDictMeaning(this,'<interpolated>')" broke (or was an
    // injection surface) whenever a MyMemory "other meaning" contained a
    // quote or backslash.
    var chipsHtml = others.length
      ? '<div class="dict-chips-label">Nghĩa khác:</div><div class="dict-chips-wrap">' +
        others.map(function (m) {
          return '<button class="dict-meaning-chip" data-meaning="' + escHtml(m) + '">' + escHtml(m) + '</button>';
        }).join('') + '</div>'
      : '';

    var exHtml = data.examples.length
      ? '<div class="dict-ex-section">' + data.examples.map(function (ex) { return '<div class="dict-ex-item">"' + escHtml(ex) + '"</div>'; }).join('') + '</div>'
      : '';

    document.getElementById('dict-body').innerHTML =
      '<div class="dict-tabs">' +
        '<button class="dict-tab active" data-tab="meaning" onclick="switchDictTab(\'meaning\')">Nghĩa</button>' +
        '<button class="dict-tab" data-tab="collocations" onclick="switchDictTab(\'collocations\')">Collocations</button>' +
      '</div>' +
      '<div class="dict-tab-panel" id="dict-tab-meaning">' +
        (custom ? '<div class="dict-my-tag"><i class="fas fa-pen"></i> Nghĩa của bạn</div>' : '') +
        '<div class="dict-primary-row">' +
          '<span class="dict-primary-meaning" id="dict-primary-meaning">' + escHtml(shown) + '</span>' +
          '<button class="dict-edit-btn" type="button" title="Sửa nghĩa theo ý bạn" aria-label="Sửa nghĩa theo ý bạn"><i class="fas fa-pen"></i></button>' +
          '<button class="dict-save-btn" onclick="saveDictWordToVocab()"><i class="fas fa-plus"></i> Lưu từ</button>' +
        '</div>' +
        '<div class="dict-my-edit" id="dict-my-edit" hidden>' +
          '<input id="dict-my-input" class="dict-my-input" type="text" maxlength="120" autocomplete="off" ' +
            'placeholder="Gõ nghĩa của bạn… (để trống = nghĩa từ điển)" />' +
          '<button class="dict-my-ok" type="button" title="Lưu nghĩa"><i class="fas fa-check"></i></button>' +
          '<button class="dict-my-cancel" type="button" title="Huỷ"><i class="fas fa-times"></i></button>' +
        '</div>' + chipsHtml + exHtml +
      '</div>' +
      '<div class="dict-tab-panel" id="dict-tab-collocations" style="display:none"></div>';

    var chipEls = document.querySelectorAll('#dict-body .dict-meaning-chip');
    for (var ci = 0; ci < chipEls.length; ci++) {
      chipEls[ci].addEventListener('click', function () {
        selectDictMeaning(this, this.getAttribute('data-meaning') || '');
      });
      if (picked !== null && chipEls[ci].getAttribute('data-meaning') === picked) {
        selectDictMeaning(chipEls[ci], picked);
      }
    }
    _wireMyMeaningEditor(key);
    if (editing) _openMyMeaningEditor(editing.value, editing.focused, editing);
    if (oldColloc) {
      var freshColloc = document.getElementById('dict-tab-collocations');
      if (freshColloc) freshColloc.replaceWith(oldColloc);
      if (collocOpen) {
        var tabs = document.querySelectorAll('.dict-tab');
        for (var ti = 0; ti < tabs.length; ti++) tabs[ti].classList.toggle('active', tabs[ti].dataset.tab === 'collocations');
        var mp = document.getElementById('dict-tab-meaning');
        if (mp) mp.style.display = 'none';
      }
    }
  }

  // ── Collocations tab — lazy: only fetched when the student actually
  // clicks the tab, not on every lookup (most lookups only want the
  // meaning). Backend caches per-word globally (Gemini called at most once
  // EVER per word across all students — see dictionaryCollocationService.js),
  // this Map is just this tab's own session-local cache so re-opening the
  // same word's popup twice in one visit doesn't even hit the network again.
  var _collocCache = new Map();
  var _collocSeq = 0;

  function switchDictTab(tab) {
    var tabs = document.querySelectorAll('.dict-tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].dataset.tab === tab);
    var meaningPanel = document.getElementById('dict-tab-meaning');
    var collocPanel = document.getElementById('dict-tab-collocations');
    if (meaningPanel) meaningPanel.style.display = tab === 'meaning' ? '' : 'none';
    if (collocPanel) collocPanel.style.display = tab === 'collocations' ? '' : 'none';
    if (tab === 'collocations') loadDictCollocations();
  }

  async function loadDictCollocations() {
    var word = _word;
    var key = word.toLowerCase();
    var panel = document.getElementById('dict-tab-collocations');
    if (!panel) return;

    if (_collocCache.has(key)) { renderCollocations(_collocCache.get(key)); return; }

    // Guards against a stale response landing after the student has already
    // double-clicked a DIFFERENT word (closing/reopening the popup) — only
    // the most recent request's result is ever written to the DOM.
    var requestId = ++_collocSeq;
    panel.innerHTML = '<div class="dict-loading">Đang tra collocations...</div>';
    try {
      var res = await _vocabFetch('/dictionary/' + encodeURIComponent(word) + '/collocations');
      if (requestId !== _collocSeq) return;
      var list = res.collocations || [];
      _cacheSet(_collocCache, key, list, 100);
      renderCollocations(list);
    } catch (e) {
      if (requestId !== _collocSeq) return;
      if (e && e.status === 403 && e.body && e.body.requiresPremium) {
        panel.innerHTML = '<div class="dict-colloc-empty">Tính năng Collocations dành cho thành viên Premium.</div>';
        return;
      }
      panel.innerHTML = '<div class="dict-colloc-empty">Không tải được collocations. ' +
        '<button class="dict-colloc-retry" onclick="loadDictCollocations()">Thử lại</button></div>';
    }
  }

  function renderCollocations(list) {
    var panel = document.getElementById('dict-tab-collocations');
    if (!panel) return;
    if (!list.length) {
      panel.innerHTML = '<div class="dict-colloc-empty">Không tìm thấy collocation phổ biến cho từ này.</div>';
      return;
    }
    panel.innerHTML = list.map(function (c) {
      return '<div class="dict-colloc-item">' +
        '<div class="dict-colloc-phrase">' + escHtml(c.phrase) + '</div>' +
        '<div class="dict-colloc-meaning">' + escHtml(c.meaning) + '</div>' +
        (c.example ? '<div class="dict-colloc-example">"' + escHtml(c.example) + '"</div>' : '') +
        '</div>';
    }).join('');
  }

  function selectDictMeaning(btn, val) {
    var el = document.getElementById('dict-primary-meaning');
    if (el) el.textContent = val;
    var chips = btn.closest('.dict-chips-wrap').querySelectorAll('.dict-meaning-chip');
    chips.forEach(function (b) { b.classList.toggle('active', b === btn); });
    // The "Nghĩa của bạn" tag only belongs over the student's own meaning.
    var tag = document.querySelector('#dict-body .dict-my-tag');
    if (tag) tag.hidden = val !== _getMyMeaning((_word || '').toLowerCase());
  }

  // caret: { selStart, selEnd } to put the cursor back after a repaint;
  // without it the whole text is selected, ready to type over.
  function _openMyMeaningEditor(value, focus, caret) {
    var box = document.getElementById('dict-my-edit');
    var input = document.getElementById('dict-my-input');
    if (!box || !input) return;
    box.hidden = false;
    input.value = value;
    if (focus !== false) {
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      if (caret && caret.selStart != null) {
        try { input.setSelectionRange(caret.selStart, caret.selEnd); } catch (e) {}
      } else {
        input.select();
      }
    }
  }
  function _closeMyMeaningEditor() {
    var box = document.getElementById('dict-my-edit');
    if (box) box.hidden = true;
  }
  // Saves the typed meaning (blank, or the same as the dictionary's = back to
  // the dictionary's) and repaints. Returns false when no editor was open.
  function _commitMyMeaning() {
    var box = document.getElementById('dict-my-edit');
    var input = document.getElementById('dict-my-input');
    if (!box || box.hidden || !input || !_currentData) return false;
    var key = (_word || '').toLowerCase();
    var val = input.value.replace(/\s+/g, ' ').trim();
    var dictMeaning = _currentData.primaryMeaning;
    var had = _getMyMeaning(key);
    if (!val || val.toLowerCase() === String(dictMeaning || '').toLowerCase()) val = '';
    _setMyMeaning(key, val);
    box.hidden = true;
    // Drop a picked chip so the repaint shows the meaning just saved.
    var active = document.querySelector('#dict-body .dict-meaning-chip.active');
    if (active) active.classList.remove('active');
    renderDictPopup(_currentData);
    if (val) showVocabToast('Đã lưu nghĩa của bạn cho "' + _word + '"', 'success');
    else if (had) showVocabToast('Đã dùng lại nghĩa từ điển', 'info');
    return true;
  }
  function _wireMyMeaningEditor(key) {
    var editBtn = document.querySelector('#dict-body .dict-edit-btn');
    var input = document.getElementById('dict-my-input');
    if (!editBtn || !input) return;
    editBtn.addEventListener('click', function () {
      var box = document.getElementById('dict-my-edit');
      if (box && !box.hidden) { _closeMyMeaningEditor(); return; }
      var cur = document.getElementById('dict-primary-meaning');
      var start = _getMyMeaning(key) || (cur ? cur.textContent.trim() : '');
      _openMyMeaningEditor(start === NOT_FOUND ? '' : start, true);
    });
    // Page shortcuts (Listening's space = play/pause, exam hotkeys…) must
    // not fire while the student types here.
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); _commitMyMeaning(); }
      else if (e.key === 'Escape') { e.preventDefault(); _closeMyMeaningEditor(); }
    });
    input.addEventListener('keyup', function (e) { e.stopPropagation(); });
    input.addEventListener('keypress', function (e) { e.stopPropagation(); });
    var ok = document.querySelector('#dict-body .dict-my-ok');
    var cancel = document.querySelector('#dict-body .dict-my-cancel');
    if (ok) ok.addEventListener('click', function () { _commitMyMeaning(); });
    if (cancel) cancel.addEventListener('click', _closeMyMeaningEditor);
  }

  function positionDictPopup(x, y) {
    var popup = document.getElementById('dict-popup');
    popup.style.left = Math.max(8, Math.min(x, window.innerWidth - 320 - 8)) + 'px';
    popup.style.top = Math.max(8, Math.min(y + 12, window.innerHeight - 380)) + 'px';
  }

  function closeDictPopup() {
    var el = document.getElementById('dict-popup');
    if (el) el.classList.add('hidden');
  }

  function speakDictWord() {
    if (!_word) return;
    // Shared engine (js/shared/word-audio.js): dictionary recording + lead-in.
    if (window.WordAudio) { window.WordAudio.speak(_word); return; }
    if (!window.speechSynthesis) return;
    var u = new SpeechSynthesisUtterance(_word);
    u.lang = 'en-US'; u.rate = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  async function saveDictWordToVocab() {
    if (!_currentData || !_word) return;
    // A meaning still being typed is the one they mean to save.
    _commitMyMeaning();
    var meaningEl = document.getElementById('dict-primary-meaning');
    var meaning = (meaningEl && meaningEl.textContent.trim()) || _currentData.primaryMeaning;
    // The "not found" placeholder is not a meaning — it used to be saved as
    // one and then turned up as a Quiz option ("Không tìm thấy").
    if (meaning === NOT_FOUND) meaning = '';
    // Only included if the student already opened the Collocations tab for
    // this word (session-local _collocCache, populated by
    // loadDictCollocations) — saving never triggers a fresh Gemini call on
    // its own, so a word saved without visiting that tab just has none.
    var cachedColloc = _collocCache.get(_word.toLowerCase());
    var collocations = cachedColloc ? cachedColloc.map(function (c) { return c.phrase; }) : [];
    closeDictPopup();
    await openVocabBookPicker({
      word: _word,
      meaning: meaning,
      example: _currentData.examples[0] || '',
      phonetic: _currentData.phonetic,
      partOfSpeech: _currentData.partOfSpeech,
      source: _source,
      collocations: collocations
    });
  }

  var _pickerRequestSeq = 0;
  var _pendingBulkWords = null;
  var _pendingBulkCallback = null;

  // Shared by openVocabBookPicker/openVocabBookPickerBulk — both just need
  // "list my books into the modal, let the user pick one" before the actual
  // save (single word vs bulk) happens in saveDictWordToBook.
  async function _loadBooksIntoPicker() {
    _ensureMarkup();
    var modal = document.getElementById('dict-vocab-modal');
    var listEl = document.getElementById('dict-vocab-book-list');
    if (!modal || !listEl) return;
    // "Hoặc tạo sổ mới" row: shown only while the student has fewer than
    // VOCAB_MAX_BOOKS books (Sổ 1–5 included) — hidden until the list loads.
    var newSection = modal.querySelector('.rd-vocab-new-section');
    if (newSection) newSection.style.display = 'none';
    // Guard against a rapid double-tap on "Lưu từ" firing this twice — only
    // the most recent call is allowed to render its result into listEl.
    var requestId = ++_pickerRequestSeq;
    listEl.innerHTML = '<div class="rd-vocab-loading">Đang tải sổ...</div>';
    modal.classList.remove('hidden');
    try {
      var res = await _vocabFetch('/vocabbook/');
      if (requestId !== _pickerRequestSeq) return;
      // IELTS 6+ / 7+ hold the site's own word list — nothing can be saved there
      var books = (res.books || []).filter(function (b) { return !b.levelBook; });
      // "📚 Từ của lớp" (homework word lists) isn't counted in the cap
      var ownCount = books.filter(function (b) { return !b.classBook; }).length;
      if (newSection) newSection.style.display = ownCount < VOCAB_MAX_BOOKS ? '' : 'none';
      if (!books.length) {
        listEl.innerHTML = '<div class="rd-vocab-loading">Chưa có sổ nào</div>';
        return;
      }
      listEl.innerHTML = books.map(function (b) {
        return '<div class="vb-pick-item" onclick="saveDictWordToBook(\'' + b._id + '\')">' +
          '<span class="vb-pick-emoji">' + escHtml(b.emoji || '📘') + '</span>' +
          '<div class="vb-pick-info">' +
            '<div class="vb-pick-name">' + escHtml(b.name) + '</div>' +
            '<div class="vb-pick-count">' + b.totalWords + ' từ</div>' +
          '</div>' +
          '<span class="vb-pick-arrow">›</span>' +
        '</div>';
      }).join('');
    } catch (e) {
      if (requestId !== _pickerRequestSeq) return;
      listEl.innerHTML = '<div class="rd-vocab-loading" style="color:#e53935">Lỗi tải sổ từ vựng</div>';
    }
  }

  async function openVocabBookPicker(wordData) {
    _pendingWordData = wordData;
    _pendingBulkWords = null;
    _pendingBulkCallback = null;
    await _loadBooksIntoPicker();
  }

  // items: [{word, meaning, example, ...}] — used by Task 2's "Lưu tất cả
  // vào sổ" / per-word "Lưu" buttons on the vocab list (task2-practice.html),
  // which already have term/definition/example from the topic's
  // vocabularyList and don't need a fresh dictionary lookup first.
  // onSaved(savedWords), if given, fires after a successful save with the
  // list of `word` strings that were part of this batch — used to mark
  // those terms as "saved" for the practice-mode vocab gate.
  async function openVocabBookPickerBulk(items, onSaved) {
    _pendingBulkWords = items;
    _pendingBulkCallback = onSaved || null;
    _pendingWordData = null;
    await _loadBooksIntoPicker();
  }

  function closeVocabPickerModal() {
    var el = document.getElementById('dict-vocab-modal');
    if (el) el.classList.add('hidden');
  }

  // Own books allowed again since 2026-11-25, ≤ 10 in total (server cap).
  var VOCAB_MAX_BOOKS = 10;
  var _creatingBook = false;
  async function createDictBookAndSave() {
    var nameInput = document.getElementById('dict-new-book-name');
    var name = nameInput && nameInput.value.trim();
    if (!name) { if (nameInput) nameInput.focus(); return; }
    if (_creatingBook) return;
    _creatingBook = true;
    try {
      var res = await _vocabFetch('/vocabbook/', {
        method: 'POST',
        body: JSON.stringify({ name: name, emoji: '📘', color: '#3d8bff' })
      });
      if (!res.success) { showVocabToast(res.message, 'error'); return; }
      if (nameInput) nameInput.value = '';
      await saveDictWordToBook(res.book._id);
    } catch (e) {
      _handleVocabSaveError(e, 'Lỗi tạo sổ mới');
    } finally {
      _creatingBook = false;
    }
  }

  // Shared by createDictBookAndSave/saveDictWordToBook — a trial-expired
  // free account gets vocabbook writes 403'd server-side now (see
  // backend/routes/vocabBook.js), so surface the upgrade modal instead of
  // a generic "failed to save" toast that gives no indication why.
  function _handleVocabSaveError(e, fallbackMsg) {
    if (e && e.status === 403 && e.body && e.body.requiresPremium) {
      if (window.openUpgradeModal) window.openUpgradeModal('trial_expired');
      return;
    }
    showVocabToast((e && e.message) || fallbackMsg, 'error');
  }

  async function saveDictWordToBook(bookId) {
    if (_pendingBulkWords) {
      var items = _pendingBulkWords;
      var cb = _pendingBulkCallback;
      try {
        var bulkRes = await _vocabFetch('/vocabbook/' + bookId + '/words/bulk', {
          method: 'POST',
          body: JSON.stringify({ words: items })
        });
        closeVocabPickerModal();
        showVocabToast(bulkRes.message || ('✓ Đã lưu ' + (bulkRes.addedCount || 0) + ' từ vào sổ'), 'success');
        _pendingBulkWords = null;
        _pendingBulkCallback = null;
        // A word already present in the book comes back as skippedDup, not
        // addedCount — it's still genuinely saved from an earlier visit, so
        // the caller's "mark as learned" bookkeeping should count it too.
        // skippedLimit is different: the book was already full (500-word
        // cap) and those specific words were NOT saved anywhere. The
        // endpoint only returns counts, not which words landed in which
        // bucket, so there's no safe way to mark just a subset here — firing
        // the callback for the whole batch would let a full VocabBook
        // silently satisfy Task 2's "vocab saved" practice gate for words
        // that were never actually saved. The toast above already surfaces
        // the cap via bulkRes.message, so just skip the callback.
        if (cb && !bulkRes.skippedLimit) cb(items.map(function (w) { return w.word; }));
      } catch (e) {
        _handleVocabSaveError(e, 'Lỗi lưu từ');
      }
      return;
    }
    if (!_pendingWordData) return;
    try {
      var res = await _vocabFetch('/vocabbook/' + bookId + '/words', {
        method: 'POST',
        body: JSON.stringify(_pendingWordData)
      });
      closeVocabPickerModal();
      var msg = res.success ? ('✓ Đã lưu "' + _pendingWordData.word + '" vào sổ') : ('ℹ️ ' + res.message);
      showVocabToast(msg, res.success ? 'success' : 'info');
      _pendingWordData = null;
    } catch (e) {
      _handleVocabSaveError(e, 'Lỗi lưu từ');
    }
  }

  // ── Page-wide fallback ────────────────────────────────────────────────
  // Pages register their own containers via setupDictionaryDouble(), but
  // anything outside them (history/preview overlays, side panels, pages that
  // never registered a container) used to get no lookup at all. This catches
  // those spots. Inside a registered container the page's own handler + gate
  // stay in charge (quizzes, timed tests, Listening's "Tra từ" toggle), so the
  // fallback never overrides a page's rule. Off while a test is running:
  // the page's window.__ewsExamActive() when it has one, else "global nav
  // hidden" (every exam screen hides it). A page can opt out entirely with
  // window.__ewsDictFallbackOff = true.
  var TEST_PAGE_RE = /^(mock-test|entrance-test|test-dau-vao)(\.html)?$/;
  var FALLBACK_SKIP_SELECTOR = '#dict-popup, #dict-vocab-modal, #ews-sl-popup, #ews-sl-icon, ' +
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-dict]';

  function _pageExamActive() {
    try {
      if (typeof window.__ewsExamActive === 'function') return !!window.__ewsExamActive();
      var nav = document.getElementById('globalTopNav');
      if (nav && nav.style.display === 'none') return true;
    } catch (e) {}
    return false;
  }

  function _fallbackAllowed(e) {
    if (window.__ewsDictFallbackOff) return false;
    if (TEST_PAGE_RE.test(location.pathname.split('/').pop())) return false;
    var t = e.target;
    if (t && t.nodeType !== 1) t = t.parentElement;
    if (!t || !t.closest) return false;
    for (var n = t; n && n !== document; n = n.parentNode) {
      if (n._dictHandler) return false; // the page's own handler owns this spot
    }
    if (t.closest(FALLBACK_SKIP_SELECTOR)) return false;
    return !_pageExamActive();
  }

  // Saved words remember where they came from — the page name here.
  function _fallbackSource() {
    if (/^\/app(\/|$)/.test(location.pathname)) return 'home';
    return (location.pathname.split('/').pop() || 'home').replace(/\.html$/, '') || 'other';
  }

  var _fallbackLastLookup = 0;
  document.addEventListener('dblclick', function (e) {
    if (!_fallbackAllowed(e)) return;
    var word = _extractDoubleClickedWord(e);
    if (!word) return;
    _source = _fallbackSource();
    var p = _evtXY(e);
    lookupWord(word, p.x, p.y);
  });
  function _fallbackDragSelect(e) {
    if (!_fallbackAllowed(e)) return;
    var now = Date.now();
    if (now - _fallbackLastLookup < 400) return;
    var word = _extractDragSelectedPhrase(e);
    if (!word) return;
    _fallbackLastLookup = now;
    _source = _fallbackSource();
    var p = _evtXY(e);
    lookupWord(word, p.x, p.y);
  }
  document.addEventListener('mouseup', _fallbackDragSelect);
  document.addEventListener('touchend', _fallbackDragSelect);

  window.setupDictionaryDouble    = setupDictionaryDouble;
  window.selectDictMeaning        = selectDictMeaning;
  window.switchDictTab            = switchDictTab;
  window.loadDictCollocations     = loadDictCollocations;
  window.closeDictPopup           = closeDictPopup;
  window.speakDictWord            = speakDictWord;
  window.saveDictWordToVocab      = saveDictWordToVocab;
  window.saveDictWordToBook       = saveDictWordToBook;
  window.createDictBookAndSave    = createDictBookAndSave;
  window.closeVocabPickerModal    = closeVocabPickerModal;
  window.openVocabBookPickerBulk  = openVocabBookPickerBulk;
})();
