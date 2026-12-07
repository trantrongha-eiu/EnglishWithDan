/* ════════════════════════════════════════════════════════════════════
 * Touch select — phone/tablet "bôi đen" + double-tap reach the same
 * handlers a mouse does
 * ════════════════════════════════════════════════════════════════════
 * Every select-to-do-something feature listens for the END of a mouse
 * selection: dictionary-lookup (drag-select → word popup), sentence-lookup
 * (🦉 tra câu), Reading/Listening "Bôi màu" (_onDocMouseup)… On a phone the
 * selection is made by long-press + dragging the handles, and the browser
 * keeps that gesture to itself: no mouseup, usually no touchend either —
 * so none of them ever ran. Double-tap is the same story: no word gets
 * selected and iOS sends no dblclick at all.
 *
 * Here, for touch input only:
 *   - a selection that stops changing for SETTLE_MS is handed on as a
 *     synthetic `mouseup` on the selected text (event.ewsTouchSelect = true);
 *   - two quick taps on the same spot become a synthetic `dblclick` there
 *     (event.ewsTouchTap = true) — dictionary-lookup reads the word under the
 *     finger, since a tap selects nothing. The browser's own dblclick for the
 *     same taps (Android) is dropped so the word doesn't open twice;
 *   - the last selection is remembered (EwsTouchSelect.recent()) for toolbar
 *     buttons like "Dịch": tapping a button clears the selection first.
 * Mouse input is untouched.
 * ════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.EwsTouchSelect) return;

  var SETTLE_MS = 450;
  var TAP_MS = 350;      // max gap between the two taps of a double-tap
  var TAP_SLOP = 24;     // px the second tap may land from the first
  var SKIP_TAP = 'input, textarea, select, button, a, [contenteditable=""], [contenteditable="true"], ' +
    '.answer-option, .rearrange-tile, .rearrange-slot-tile, [data-no-dict]';

  var pointerType = '';   // last pointerdown's type
  var timer = null;
  var last = null;        // { text, rect, at }
  var handledText = '';   // selection already handed on (selectionchange can repeat)
  var prevTap = null;     // { t, x, y }
  var synthTapAt = 0, synthTapX = 0, synthTapY = 0;

  function isTouch() { return pointerType === 'touch' || pointerType === 'pen'; }

  function editingField() {
    var a = document.activeElement;
    return !!(a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' || a.isContentEditable));
  }

  function currentSelection() {
    var sel = window.getSelection && window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    var text = sel.toString().trim();
    if (!text) return null;
    var range = sel.getRangeAt(0);
    var rect = null;
    try { rect = range.getBoundingClientRect(); } catch (e) { /* detached */ }
    var node = range.commonAncestorContainer;
    var el = node && node.nodeType === 1 ? node : (node && node.parentElement);
    return { text: text, rect: rect, el: el };
  }

  function fire() {
    timer = null;
    if (!isTouch() || editingField()) return;
    var s = currentSelection();
    if (!s || !s.el || s.text === handledText) return;
    handledText = s.text;
    var r = s.rect;
    var x = r ? r.left + r.width / 2 : 0;
    var y = r ? r.bottom : 0;
    var ev;
    try {
      ev = new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, detail: 1, button: 0 });
    } catch (e) { return; }
    ev.ewsTouchSelect = true;
    s.el.dispatchEvent(ev);
  }

  document.addEventListener('pointerdown', function (e) { pointerType = e.pointerType || ''; }, { capture: true, passive: true });
  var touchStart = null;  // { t, x, y } of the current single-finger touch
  document.addEventListener('touchstart', function (e) {
    pointerType = 'touch';
    var t = e.touches && e.touches.length === 1 ? e.touches[0] : null;
    touchStart = t ? { t: Date.now(), x: t.clientX, y: t.clientY } : null;
  }, { capture: true, passive: true });

  document.addEventListener('selectionchange', function () {
    if (!isTouch() || editingField()) return;
    var s = currentSelection();
    if (!s) {
      if (timer) { clearTimeout(timer); timer = null; }
      handledText = '';
      return;
    }
    last = { text: s.text, rect: s.rect, at: Date.now() };
    if (timer) clearTimeout(timer);
    timer = setTimeout(fire, SETTLE_MS);
  });

  document.addEventListener('touchend', function (e) {
    if (e.touches && e.touches.length) { prevTap = null; return; }
    var t = e.changedTouches && e.changedTouches[0];
    var now = Date.now();
    var start = touchStart;
    touchStart = null;
    // Only a quick, still touch is a tap: not a long-press (selection) or a swipe
    if (!t || !start || now - start.t > 400
      || Math.abs(t.clientX - start.x) > TAP_SLOP || Math.abs(t.clientY - start.y) > TAP_SLOP) { prevTap = null; return; }
    var target = document.elementFromPoint(t.clientX, t.clientY);
    var dbl = prevTap && now - prevTap.t < TAP_MS
      && Math.abs(t.clientX - prevTap.x) < TAP_SLOP && Math.abs(t.clientY - prevTap.y) < TAP_SLOP;
    prevTap = dbl ? null : { t: now, x: t.clientX, y: t.clientY };
    if (!dbl || !target || (target.closest && target.closest(SKIP_TAP))) return;
    var ev;
    try {
      ev = new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window, clientX: t.clientX, clientY: t.clientY, detail: 2, button: 0 });
    } catch (err) { return; }
    ev.ewsTouchTap = true;
    synthTapAt = now; synthTapX = t.clientX; synthTapY = t.clientY;
    target.dispatchEvent(ev);
  }, { capture: true, passive: true });

  // The browser's own dblclick for a double-tap we already passed on
  document.addEventListener('dblclick', function (e) {
    if (e.ewsTouchTap) return;
    if (Date.now() - synthTapAt < 700 && Math.abs(e.clientX - synthTapX) < 40 && Math.abs(e.clientY - synthTapY) < 40) {
      e.stopImmediatePropagation();
    }
  }, true);

  window.EwsTouchSelect = {
    // Is the user on touch right now (last pointer was a finger/pen)?
    touch: isTouch,
    // The last non-empty selection made by touch, if not older than maxAgeMs.
    recent: function (maxAgeMs) {
      if (!last || Date.now() - last.at > (maxAgeMs || 15000)) return null;
      return { text: last.text, rect: last.rect };
    },
  };
})();
