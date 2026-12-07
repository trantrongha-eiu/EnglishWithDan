/* ════════════════════════════════════════════════════════════════════
 * Fullscreen layers — popups stay usable while an exam screen is fullscreen
 * ════════════════════════════════════════════════════════════════════
 * Reading / Listening / Writing (and the vocab unit) put ONE element in
 * fullscreen (#screen-exam, #screen-practice, #view-unit…). The browser
 * then paints only that element's subtree, so anything appended to <body>
 * — the dictionary popup, "Lưu từ" book picker, sentence lookup, confirm
 * dialogs, toasts — is there but invisible and unclickable.
 *
 * Each page used to list the ids to carry in on `fullscreenchange`; a popup
 * a script creates LATER (dictionary-lookup builds #dict-popup on the first
 * double-click) stayed in <body>: double-click / Dịch / Bôi màu looked dead
 * for anyone who went fullscreen first.
 *
 * Here, once and for every page: while a scoped element is fullscreen, any
 * direct child of <body> that is (or becomes) visible — added later, or
 * un-hidden by a class/style change — moves into the fullscreen element,
 * and goes back to <body> when fullscreen ends. Nodes React owns (its root,
 * portals) are never moved: React would lose them. Opt out with
 * data-fs-stay on the element.
 * ════════════════════════════════════════════════════════════════════ */
(function () {
  if (window.EwsFullscreenLayers) return;

  var SKIP_TAGS = /^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT|IFRAME)$/;
  var moved = [];
  var observer = null;
  var host = null;

  function scopedFullscreenEl() {
    var f = document.fullscreenElement || document.webkitFullscreenElement || null;
    return (f && f !== document.documentElement && f !== document.body) ? f : null;
  }

  function reactOwned(el) {
    var keys = Object.keys(el);
    for (var i = 0; i < keys.length; i++) if (keys[i].indexOf('__react') === 0) return true;
    return false;
  }

  function shown(el) {
    var cs = window.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  function candidate(el) {
    return !!(el && el.nodeType === 1 && host && el.parentNode === document.body
      && !SKIP_TAGS.test(el.tagName) && !el.hasAttribute('data-fs-stay')
      && !el.contains(host) && !reactOwned(el));
  }

  function take(el) {
    if (!candidate(el) || !shown(el)) return;
    if (moved.indexOf(el) < 0) moved.push(el);
    host.appendChild(el);
  }

  function watch(el) {
    if (candidate(el)) observer.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
  }

  function onMutations(records) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'childList') {
        for (var j = 0; j < r.addedNodes.length; j++) {
          var n = r.addedNodes[j];
          if (!candidate(n)) continue;
          watch(n);
          take(n);
        }
      } else {
        take(r.target);
      }
    }
  }

  function start(fs) {
    host = fs;
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, { childList: true });
    var kids = Array.prototype.slice.call(document.body.children);
    for (var i = 0; i < kids.length; i++) { watch(kids[i]); take(kids[i]); }
  }

  function stop() {
    if (observer) observer.disconnect();
    observer = null;
    host = null;
    for (var i = 0; i < moved.length; i++) {
      var el = moved[i];
      // Still connected and not already put back by its own script.
      if (el.isConnected && el.parentNode !== document.body) document.body.appendChild(el);
    }
    moved = [];
  }

  function onChange() {
    var fs = scopedFullscreenEl();
    if (fs === host) return;
    stop();
    if (fs) start(fs);
  }

  document.addEventListener('fullscreenchange', onChange);
  document.addEventListener('webkitfullscreenchange', onChange);

  // Where a script should append a popup right now (React portals included).
  window.EwsFullscreenLayers = {
    host: function () { return scopedFullscreenEl() || document.body; },
  };
})();
