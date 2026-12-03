/**
 * shared/vocab-daily-gate.js — 📅 Học từ vựng bắt buộc on the static skill
 * pages (writing.html, speaking.html, mock-test.html). While a class
 * student's vocab session of today is owed (GET /api/vocabbook/daily/gate,
 * backend services/vocabDailyService.js), the page is covered by a card
 * that sends them to /app/vocab-daily. The server refuses the same pages'
 * "start" APIs anyway (code VOCAB_DAILY_REQUIRED); this only makes the lock
 * visible up front. React pages use components/VocabGate.jsx instead.
 * A failed check never locks anyone out.
 */
(function () {
  'use strict';
  if (!window.AuthService || !window.AuthService.isLoggedIn()) return;
  var user = window.AuthService.getUser() || {};
  if (user.role && user.role !== 'student') return;

  var what = document.body ? document.body.getAttribute('data-vocab-gate') : '';

  function whenText(d) {
    var t = new Date(d);
    return ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
  }

  function show(g) {
    if (document.getElementById('vdg-backdrop')) return;
    var n = (g.completed || 0) + 1;
    var s = document.createElement('style');
    s.textContent =
      '#vdg-backdrop{position:fixed;inset:0;z-index:1400;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:16px}' +
      '.vdg-box{background:var(--surface,#fff);border-radius:18px;max-width:440px;width:100%;padding:28px 24px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.3)}' +
      '.vdg-icon{font-size:44px}.vdg-title{font-weight:900;font-size:19px;color:var(--text,#111827);margin:8px 0}' +
      '.vdg-text{font-size:14px;color:var(--text2,#374151);line-height:1.6;margin-bottom:8px}' +
      '.vdg-muted{font-size:12.5px;color:var(--text3,#6b7280);margin-bottom:18px}' +
      '.vdg-btn{display:block;padding:12px;border-radius:10px;background:var(--brand,#e53935);color:#fff;font-weight:800;text-decoration:none;margin-bottom:8px}' +
      '.vdg-back{display:inline-block;color:var(--text3,#6b7280);font-size:13px;padding:6px;background:none;border:none;cursor:pointer;font-family:inherit;text-decoration:underline}';
    document.head.appendChild(s);
    var el = document.createElement('div');
    el.id = 'vdg-backdrop';
    el.innerHTML =
      '<div class="vdg-box" role="alertdialog" aria-modal="true">' +
      '<div class="vdg-icon">🔒</div>' +
      '<div class="vdg-title">Học từ vựng trước đã nhé!</div>' +
      '<div class="vdg-text">' + (n === 1
        ? 'Mỗi ngày bạn cần hoàn thành <b>phiên từ vựng</b> trước khi làm ' + (what || 'bài này') + '.'
        : 'Đã đến giờ <b>phiên từ vựng thứ ' + n + '</b> hôm nay. Học xong để mở lại ' + (what || 'bài này') + '.') + '</div>' +
      '<div class="vdg-muted">Hôm nay: ' + (g.completed || 0) + '/' + (g.need || 2) + ' phiên' +
      (g.nextSessionAt ? ' · phiên kế tiếp ' + whenText(g.nextSessionAt) : '') + '</div>' +
      '<a class="vdg-btn" href="/app/vocab-daily?go=1">▶ Học từ vựng ngay</a>' +
      '<button type="button" class="vdg-back" id="vdg-peek">Chỉ xem lại bài đã làm</button> · ' +
      '<a class="vdg-back" href="/app/dashboard">Về trang chủ</a>' +
      '</div>';
    document.body.appendChild(el);
    // history / old results stay readable; starting new work is refused by the server
    document.getElementById('vdg-peek').addEventListener('click', function () { el.remove(); });
  }

  function check() {
    fetch(window.AuthService.API + '/vocabbook/daily/gate', { headers: window.AuthService.authHeader() })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (g) { if (g && g.locked) show(g); })
      .catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
  else check();
})();
