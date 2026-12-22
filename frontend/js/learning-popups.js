/* ══════════════════════════════════════════════════════════════════════
   learning-popups.js — Priority 2C: Popup-First Personalized Learning.

   Pure ORCHESTRATION/UI layer. Every number/reason/action shown here comes
   verbatim from the existing Priority 2B/2C APIs (GET/PUT /api/goals,
   GET /api/study-plan/current, GET /api/learning/today) — this file
   computes nothing (no scoring, no weakness, no scheduling). Self-injecting
   component, same pattern as js/upgrade-modal.js, so any page that loads
   this file gets window.EWSLearning immediately with no per-page markup.

   2026-12-08: the plan is the student's own 🗺️ Lộ trình (/app/lo-trinh,
   GET /api/roadmap/today) — "Today" lists that roadmap's blocks for today;
   the old /learning/today + /study-plan/current views are gone from here.

   Popup priority (only one at a time, never stacked):
     no goal            -> Goal Setup popup (save → /app/lo-trinh)
     goal, no roadmap   -> once a day: invitation to build the roadmap
                           (required since 2026-12-12: practice pages are
                           locked until it is saved — VocabGate.jsx)
     blocks left today  -> once a day: today's blocks + this week's missed
                           ones to make up; again once from 19:00 (VN) if
                           some are still owed (evening reminder)
     otherwise          -> no blocking popup (available on demand via the
                           floating "Today's Plan" button dashboard.html adds)
══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function api() { return (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api'; }
  function authH() { return { ...((window.AuthService && window.AuthService.authHeader()) || {}), 'Content-Type': 'application/json' }; }
  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  async function apiGet(path) {
    const res = await fetch(api() + path, { headers: authH() });
    return window.ApiClient ? window.ApiClient.handleResponse(res) : res.json();
  }
  async function apiPut(path, body) {
    const res = await fetch(api() + path, { method: 'PUT', headers: authH(), body: JSON.stringify(body) });
    return window.ApiClient ? window.ApiClient.handleResponse(res) : res.json();
  }

  const CATEGORY_ICON = { reading: '📖', listening: '🎧', writing: '✍️', speaking: '🗣️', vocabulary: '📚', grammar: '🧩' };
  const CATEGORY_LABEL = { reading: 'Reading', listening: 'Listening', writing: 'Writing', speaking: 'Speaking', vocabulary: 'Từ vựng', grammar: 'Ngữ pháp' };
  const DAY_LABEL = { mon: 'T2', tue: 'T3', wed: 'T4', thu: 'T5', fri: 'T6', sat: 'T7', sun: 'CN' };
  const BANDS = [];
  for (let b = 4.0; b <= 7.5 + 1e-9; b += 0.5) BANDS.push(Math.round(b * 10) / 10);

  // ── Shared modal shell (one overlay, content swapped per view) ─────────
  const css = document.createElement('style');
  css.textContent = `
    #lp-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9400;align-items:center;justify-content:center;padding:16px;}
    #lp-overlay.open{display:flex;}
    #lp-card{background:var(--card,#fff);color:var(--text,#111);border-radius:18px;width:100%;max-width:480px;max-height:88vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.28);}
    #lp-head{flex-shrink:0;padding:20px 24px 14px;position:relative;border-bottom:1px solid var(--border,#e5e7eb);}
    #lp-head h3{margin:0;font-size:18px;font-weight:800;}
    #lp-close{position:absolute;top:14px;right:16px;background:var(--bg,#f3f4f6);border:none;color:var(--text2,#555);width:28px;height:28px;border-radius:50%;font-size:14px;cursor:pointer;}
    #lp-body{flex:1;min-height:0;overflow-y:auto;padding:18px 24px;}
    #lp-foot{flex-shrink:0;padding:14px 24px 20px;display:flex;gap:10px;flex-wrap:wrap;}
    .lp-btn{flex:1;min-width:120px;padding:11px 14px;border-radius:10px;border:none;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer;}
    .lp-btn-primary{background:linear-gradient(135deg,var(--brand,#4f46e5),var(--brand-dark,#4338ca));color:#fff;}
    .lp-btn-ghost{background:var(--bg,#f3f4f6);color:var(--text2,#555);flex:0 0 auto;}
    .lp-field{margin-bottom:14px;}
    .lp-field label{display:block;font-size:12.5px;font-weight:600;color:var(--text2,#555);margin-bottom:5px;}
    .lp-field select,.lp-field input{width:100%;padding:9px 10px;border-radius:8px;border:1px solid var(--border,#e5e7eb);background:var(--card,#fff);color:var(--text,#111);font-family:inherit;font-size:14px;}
    .lp-days{display:flex;gap:6px;flex-wrap:wrap;}
    .lp-day-chip{padding:6px 10px;border-radius:20px;border:1px solid var(--border,#e5e7eb);font-size:12.5px;cursor:pointer;user-select:none;}
    .lp-day-chip.active{background:var(--brand,#4f46e5);border-color:var(--brand,#4f46e5);color:#fff;}
    .lp-msg{font-size:13px;margin-top:6px;}
    .lp-msg.error{color:#dc2626;}
    .lp-msg.ok{color:#16a34a;}
    .lp-empty{text-align:center;color:var(--text2,#555);font-size:14px;line-height:1.6;padding:12px 4px;}
    .lp-session{border:1px solid var(--border,#e5e7eb);border-radius:12px;padding:12px 14px;margin-bottom:10px;}
    .lp-session-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;}
    .lp-session-cat{font-weight:700;font-size:14.5px;}
    .lp-session-min{font-size:12.5px;color:var(--text2,#555);font-weight:600;}
    .lp-session-action{font-size:13.5px;margin-bottom:3px;}
    .lp-session-reason{font-size:12.5px;color:var(--text3,#888);margin-bottom:10px;}
    .lp-session-start{display:inline-block;padding:8px 16px;border-radius:8px;background:var(--brand,#4f46e5);color:#fff;text-decoration:none;font-size:13px;font-weight:700;border:none;cursor:pointer;font-family:inherit;}
    .lp-total{font-size:13px;color:var(--text2,#555);margin-bottom:12px;}
    .lp-session.is-done{opacity:.6;}
    .lp-session-suggest{font-size:13px;color:var(--text,#111);margin-bottom:3px;}
    .lp-makeup-head{font-size:13px;font-weight:700;color:#c2410c;margin:14px 0 8px;}
    .lp-session.is-makeup{border-style:dashed;border-color:rgba(234,88,12,.45);}
    .lp-chip{display:inline-block;margin-left:6px;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:700;background:var(--bg,#f3f4f6);color:var(--text2,#555);}
    .lp-chip-done{background:rgba(34,197,94,.14);color:#15803d;}
    .lp-chip-missed{background:rgba(239,68,68,.12);color:#b91c1c;}
    .lp-day-block{margin-bottom:14px;}
    .lp-day-block-head{font-size:13px;font-weight:700;margin-bottom:6px;color:var(--text2,#555);}
    .lp-plan-item{font-size:13px;padding:6px 0;border-bottom:1px dashed var(--border,#e5e7eb);display:flex;justify-content:space-between;gap:10px;}
    .lp-plan-item:last-child{border-bottom:none;}
    .lp-review-icon{font-size:40px;text-align:center;margin-bottom:6px;}
    .lp-review-summary{text-align:center;font-size:15px;font-weight:600;margin-bottom:4px;}
    .lp-review-sub{text-align:center;font-size:13px;color:var(--text2,#555);}
    .lp-goal-intro{display:flex;gap:12px;align-items:flex-start;background:linear-gradient(135deg,rgba(79,70,229,.09),rgba(67,56,202,.06));border:1px solid var(--border,#e5e7eb);border-radius:12px;padding:12px 14px;margin-bottom:16px;}
    .lp-goal-intro-icon{font-size:26px;line-height:1;flex-shrink:0;}
    .lp-goal-intro p{margin:0;font-size:13px;line-height:1.6;color:var(--text2,#444);}
    #lp-goal-banner{margin:12px auto;max-width:1100px;width:calc(100% - 24px);border-radius:12px;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13.5px;background:linear-gradient(135deg,rgba(79,70,229,.1),rgba(67,56,202,.07));border:1px solid rgba(79,70,229,.28);color:var(--text,#1f2937);}
    #lp-goal-banner .lp-gb-go{padding:8px 16px;border:none;border-radius:8px;background:linear-gradient(135deg,var(--brand,#4f46e5),var(--brand-dark,#4338ca));color:#fff;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit;white-space:nowrap;}
  `;
  document.head.appendChild(css);

  const overlay = document.createElement('div');
  overlay.id = 'lp-overlay';
  overlay.innerHTML =
    '<div id="lp-card" role="dialog" aria-modal="true" aria-labelledby="lp-title">' +
      '<div id="lp-head"><button id="lp-close" aria-label="Đóng">✕</button><h3 id="lp-title"></h3></div>' +
      '<div id="lp-body"></div>' +
      '<div id="lp-foot"></div>' +
    '</div>';
  document.body.appendChild(overlay);

  let _triggerEl = null;
  function open(title) {
    _triggerEl = document.activeElement;
    document.getElementById('lp-title').textContent = title;
    overlay.classList.add('open');
  }
  function close() {
    overlay.classList.remove('open');
    if (_triggerEl && typeof _triggerEl.focus === 'function') _triggerEl.focus();
  }
  overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
  overlay.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  document.getElementById('lp-close').addEventListener('click', close);

  function body() { return document.getElementById('lp-body'); }
  function foot() { return document.getElementById('lp-foot'); }

  // ── Goal Setup popup (§4) — reuses GET/PUT /api/goals verbatim, no
  // second validation layer: server-side errors are shown as-is. ─────────
  async function openGoalFlow(chainToToday) {
    open('🎯 Đặt mục tiêu IELTS');
    body().innerHTML = '<div class="lp-empty">Đang tải…</div>';
    foot().innerHTML = '';
    let goal;
    try { goal = (await apiGet('/goals')).goal; } catch { goal = {}; }

    const selectedDays = new Set(goal.studyDays || []);
    const bandOptions = (val) => '<option value="">— Chưa đặt —</option>' + BANDS.map(b =>
      `<option value="${b}"${goal[val] === b ? ' selected' : ''}>${b.toFixed(1)}</option>`).join('');

    body().innerHTML = `
      <div class="lp-goal-intro">
        <div class="lp-goal-intro-icon">🎯</div>
        <p>Đặt mục tiêu để <b>thầy Dan</b> xây <b>lộ trình học cá nhân hoá</b>:
        gợi ý <b>thời gian luyện hiệu quả cho từng kỹ năng</b>
        (Reading · Listening · Writing · Speaking) dựa trên
        <b>band mục tiêu</b> và <b>ngày thi</b> của bạn.</p>
      </div>
      <div class="lp-field"><label>Band hiện tại (không bắt buộc)</label>
        <select id="lp-current">${bandOptions('currentBand')}</select></div>
      <div class="lp-field"><label>Band mục tiêu</label>
        <select id="lp-target">${bandOptions('targetBand')}</select></div>
      <div class="lp-field"><label>Ngày thi</label>
        <input type="date" id="lp-exam" value="${goal.examDate ? escHtml(goal.examDate.slice(0, 10)) : ''}"></div>
      <div class="lp-field"><label>Thời gian học mỗi tuần (phút)</label>
        <input type="number" id="lp-weekly" min="1" step="10" value="${goal.weeklyStudyMinutes ?? ''}" placeholder="vd: 240"></div>
      <div class="lp-field"><label>Số phút mỗi buổi học</label>
        <input type="number" id="lp-session" min="5" max="240" step="5" value="${goal.preferredSessionMinutes ?? ''}" placeholder="vd: 60"></div>
      <div class="lp-field"><label>Ngày học trong tuần</label>
        <div class="lp-days" id="lp-days">
          ${Object.keys(DAY_LABEL).map(d => `<span class="lp-day-chip${selectedDays.has(d) ? ' active' : ''}" data-day="${d}">${DAY_LABEL[d]}</span>`).join('')}
        </div></div>
      <div class="lp-msg" id="lp-goal-msg"></div>
    `;
    body().querySelectorAll('.lp-day-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const d = chip.dataset.day;
        if (selectedDays.has(d)) { selectedDays.delete(d); chip.classList.remove('active'); }
        else { selectedDays.add(d); chip.classList.add('active'); }
      });
    });

    foot().innerHTML = '<button class="lp-btn lp-btn-primary" id="lp-goal-save">Tạo lộ trình học cho tôi</button>';
    document.getElementById('lp-goal-save').addEventListener('click', async () => {
      const msgEl = document.getElementById('lp-goal-msg');
      msgEl.textContent = ''; msgEl.className = 'lp-msg';
      const val = id => document.getElementById(id).value;
      const payload = {
        currentBand: val('lp-current') ? parseFloat(val('lp-current')) : null,
        targetBand: val('lp-target') ? parseFloat(val('lp-target')) : null,
        examDate: val('lp-exam') || null,
        weeklyStudyMinutes: val('lp-weekly') ? parseInt(val('lp-weekly'), 10) : null,
        preferredSessionMinutes: val('lp-session') ? parseInt(val('lp-session'), 10) : null,
        studyDays: [...selectedDays],
      };
      try {
        await apiPut('/goals', payload);
        msgEl.textContent = 'Đã lưu! Đang mở trang Lộ trình…'; msgEl.className = 'lp-msg ok';
        renderGoalBanner(false); // goal now set — drop the persistent nudge
        // The timetable is built on 🗺️ Lộ trình của tôi from this goal (the
        // AI comment is loaded there on demand, not on every save).
        if (chainToToday) {
          setTimeout(() => { close(); goRoadmap(); }, 600);
        } else {
          setTimeout(close, 700);
        }
      } catch (e) {
        msgEl.textContent = e.message || 'Không lưu được mục tiêu.';
        msgEl.className = 'lp-msg error';
      }
    });
  }

  // ── 🗺️ Lộ trình của tôi (/app/lo-trinh) is the weekly plan now ─────────
  // The old read-only "Lộ trình IELTS tuần này" popup (GET /study-plan/current)
  // became that page: the student builds and edits the week there.
  function goRoadmap() {
    if (/^\/app\/lo-trinh(\/|$)/.test(location.pathname)) return;
    location.href = '/app/lo-trinh';
  }
  function openWeeklyFlow() {
    close();
    goRoadmap();
  }

  const STATUS_CHIP = {
    done: '<span class="lp-chip lp-chip-done">✓ Xong</span>',
    todo: '<span class="lp-chip">Chưa học</span>',
    missed: '<span class="lp-chip lp-chip-missed">Lỡ</span>',
  };

  // ── Today's popup — today's blocks of the student's own roadmap
  // (GET /api/roadmap/today: each block already carries its link + status)
  function sessionHtml(b, makeUp) {
    return `
          <div class="lp-session${b.status === 'done' ? ' is-done' : ''}${makeUp ? ' is-makeup' : ''}">
            <div class="lp-session-head">
              <span class="lp-session-cat">${CATEGORY_ICON[b.category] || ''} ${escHtml(b.title || CATEGORY_LABEL[b.category] || b.category)}</span>
              <span class="lp-session-min">${b.minutes ? b.minutes + ' phút ' : ''}${makeUp ? '<span class="lp-chip lp-chip-missed">Lỡ ' + escHtml(DAY_LABEL[b.day] || '') + '</span>' : (STATUS_CHIP[b.status] || '')}</span>
            </div>
            ${b.trackLabel ? `<div class="lp-session-action">${escHtml(b.trackLabel)}${b.note ? ' — ' + escHtml(b.note) : ''}</div>` : ''}
            ${b.suggestion && b.status !== 'done' ? `<div class="lp-session-suggest">💡 Gợi ý hôm nay: <b>${escHtml(b.suggestion)}</b></div>` : ''}
            ${b.reason && b.status !== 'done' && !makeUp ? `<div class="lp-session-reason">Vì sao? ${escHtml(b.reason)}</div>` : ''}
            ${b.href && b.status !== 'done' ? `<a class="lp-session-start" href="${escHtml(b.href)}" data-category="${escHtml(b.category)}">${makeUp ? 'Học bù' : 'Bắt đầu'}</a>` : ''}
          </div>`;
  }

  async function openToday(preloaded, opts) {
    opts = opts || {};
    open(opts.evening ? '⏰ Hôm nay còn buổi chưa học' : '🗺️ Hôm nay học gì?');
    body().innerHTML = '<div class="lp-empty">Đang tải…</div>';
    foot().innerHTML = '';

    let today;
    try { today = preloaded || await apiGet('/roadmap/today'); } catch {
      body().innerHTML = '<div class="lp-empty">Không tải được lộ trình hôm nay.</div>';
      return;
    }

    if (!today.setupDone) {
      body().innerHTML =
        '<div class="lp-goal-intro"><div class="lp-goal-intro-icon">🗺️</div><p>' +
        '<b>Bắt buộc — lập lộ trình học để mở các trang luyện tập:</b> chọn ngày rảnh, thời gian mỗi buổi và mức ưu tiên cho ' +
        'Reading · Listening · Writing · Speaking · Từ vựng · Ngữ pháp — Dan gợi ý lịch tuần, bạn kéo thả chỉnh theo ý mình. ' +
        'Học xong bài nào, ô đó tự đánh dấu.</p></div>';
      foot().innerHTML = '<button class="lp-btn lp-btn-primary" id="lp-go-roadmap">Lập lộ trình</button>';
      document.getElementById('lp-go-roadmap').addEventListener('click', openWeeklyFlow);
      return;
    }

    const items = (today.fixed || []).concat(today.blocks || []);
    const makeUp = today.makeUp || [];
    let html;
    if (!items.length) {
      html = '<div class="lp-empty">Hôm nay không có buổi nào trong lộ trình — nghỉ ngơi hoặc tự luyện thêm nhé!</div>';
    } else {
      const left = items.filter(b => b.status !== 'done').length;
      const wk = today.week && today.week.blocks ? ` · Tuần này: ${today.week.done}/${today.week.blocks} buổi xong.` : '';
      html =
        `<div class="lp-total">${left ? `Còn <b>${left}</b>/${items.length} buổi hôm nay.` : 'Bạn đã xong hết các buổi hôm nay 🎉'}${wk}</div>` +
        items.map(b => sessionHtml(b, false)).join('');
    }
    if (makeUp.length) {
      html += '<div class="lp-makeup-head">↺ Buổi bị lỡ trong tuần — học bù khi có thời gian:</div>' +
        makeUp.map(b => sessionHtml(b, true)).join('');
    }
    body().innerHTML = html;
    body().querySelectorAll('a.lp-session-start').forEach(btn => {
      btn.addEventListener('click', () => markStart(btn.dataset.category));
    });
    foot().innerHTML = '<button class="lp-btn lp-btn-ghost" id="lp-view-weekly">Xem cả tuần</button>';
    document.getElementById('lp-view-weekly').addEventListener('click', openWeeklyFlow);
  }

  // ── Review / next-action popup (§11) — caller supplies already-computed
  // result data; this file never recalculates a score. ───────────────────
  function showReviewPopup(category, summary) {
    summary = summary || {};
    open(`Hoàn thành ${CATEGORY_ICON[category] || ''} ${CATEGORY_LABEL[category] || category}`);
    const lines = [];
    if (summary.scoreLabel) lines.push(`<div class="lp-review-summary">${escHtml(summary.scoreLabel)}</div>`);
    if (summary.subLabel) lines.push(`<div class="lp-review-sub">${escHtml(summary.subLabel)}</div>`);
    body().innerHTML = `<div class="lp-review-icon">${summary.emoji || '📊'}</div>` + lines.join('') +
      `<div class="lp-review-sub" style="margin-top:14px">${escHtml(summary.nextAction || 'Xem lại bài làm, rồi tiếp tục lộ trình.')}</div>`;
    const buttons = [];
    if (typeof summary.onReview === 'function') buttons.push('<button class="lp-btn lp-btn-ghost" id="lp-review-mistakes">Xem lại lỗi</button>');
    buttons.push('<button class="lp-btn lp-btn-primary" id="lp-review-next">Về kế hoạch hôm nay</button>');
    foot().innerHTML = buttons.join('');
    if (typeof summary.onReview === 'function') {
      document.getElementById('lp-review-mistakes').addEventListener('click', () => { close(); summary.onReview(); });
    }
    document.getElementById('lp-review-next').addEventListener('click', () => { close(); openToday(); });
  }

  // ── "Start" hand-off marker — set right before navigating away to an
  // existing practice page, consumed (and cleared) by that page's own
  // result hook so a review popup only ever appears for sessions that
  // actually began from this flow; normal direct practice is unaffected. ──
  function markStart(category) {
    try { sessionStorage.setItem('ews_today_src', category); } catch {}
  }
  function consumeStart(category) {
    try {
      const v = sessionStorage.getItem('ews_today_src');
      if (v === category) { sessionStorage.removeItem('ews_today_src'); return true; }
    } catch {}
    return false;
  }

  // ── Persistent "you haven't set a goal yet" banner ────────────────────
  // Stays on the page (dashboard) for the whole visit until a goal exists —
  // the always-visible half of the nudge, separate from the once-per-load
  // popup. Removed the moment a goal is saved (openGoalFlow) or here on a
  // load where the goal already exists.
  function renderGoalBanner(show) {
    var existing = document.getElementById('lp-goal-banner');
    if (!show) { if (existing) existing.remove(); return; }
    if (existing) return;
    // the vocab home keeps a slot for it in its own column (Welcome.jsx)
    var slot = document.getElementById('dash-goal-slot');
    var host = slot
      || document.getElementById('view-mybook')
      || document.querySelector('.dash-main')
      || document.getElementById('globalTopNav')
      || document.body;
    var el = document.createElement('div');
    el.id = 'lp-goal-banner';
    el.innerHTML =
      '<span>🎯 <b>Bạn chưa đặt mục tiêu IELTS.</b> Đặt ngay để <b>thầy Dan</b> ' +
      'gợi ý lộ trình &amp; thời gian luyện hiệu quả cho 4 kỹ năng theo band mục tiêu và ngày thi.</span>' +
      '<button type="button" class="lp-gb-go">Đặt mục tiêu</button>';
    el.querySelector('.lp-gb-go').addEventListener('click', function () { openGoalFlow(true); });
    if (host === slot) {
      host.appendChild(el);
    } else if (host === document.body || host === document.getElementById('globalTopNav')) {
      if (host.nextSibling) host.parentNode.insertBefore(el, host.nextSibling);
      else document.body.insertBefore(el, document.body.firstChild);
    } else {
      host.insertBefore(el, host.firstChild);
    }
  }

  // ── Auto-show on page load (§24) — goal takes priority over today's
  // tasks. No-goal students get BOTH the persistent banner and the popup
  // on every dashboard load (the goal flow is the gateway to every
  // personalised suggestion, and was being ignored when shown once/session).
  // Today's-task popup stays gated to once per calendar day. ─────────────
  // Route the auto-shown popup through the shared one-at-a-time queue (falls
  // back to showing immediately when popup-queue.js isn't on the page). Only
  // the AUTO popups are queued — manual window.EWSLearning.openToday() etc.
  // from a button click always open right away.
  function _queue(opts) {
    if (window.PopupQueue) window.PopupQueue.enqueue(opts);
    else opts.show(function () {});
  }

  async function autoShow() {
    // Admin and teacher don't sit IELTS exams — no goal nudge for them.
    const me = window.AuthService && window.AuthService.getUser && window.AuthService.getUser();
    if (me && (me.role === 'admin' || me.role === 'teacher')) return;

    let goal;
    try { goal = (await apiGet('/goals')).goal; } catch { return; }
    if (!goal.hasGoal) {
      renderGoalBanner(true);
      _queue({ id: 'lp-goal', priority: 30, until: '#lp-overlay', show: () => openGoalFlow(true) });
      return;
    }
    renderGoalBanner(false);
    // already on the roadmap page: it shows all of this itself
    if (/^\/app\/lo-trinh(\/|$)/.test(location.pathname)) return;
    let today;
    try { today = await apiGet('/roadmap/today'); } catch { return; }
    const owed = (today.fixed || []).concat(today.blocks || []).some(b => b.status !== 'done');
    // once a day: today's blocks while some are left, or — no roadmap yet —
    // the invitation to build one. From 19:00 VN, a second (evening)
    // reminder while today's blocks are still owed.
    const makeUpLeft = (today.makeUp || []).length > 0;
    if (!today.setupDone || owed || makeUpLeft) {
      const dayKey = 'ews_today_popup_shown_' + today.today;
      const eveKey = 'ews_today_popup_eve_' + today.today;
      const evening = today.setupDone && owed && new Date(Date.now() + 7 * 3600e3).getUTCHours() >= 19;
      if (localStorage.getItem(dayKey)) {
        if (!evening || localStorage.getItem(eveKey)) return;
      }
      localStorage.setItem(dayKey, '1');
      if (evening) localStorage.setItem(eveKey, '1');
      _queue({ id: 'lp-today', priority: 15, until: '#lp-overlay', show: () => openToday(today, { evening: evening }) });
    } else if (goal.examUrgency === 'critical' || goal.examUrgency === 'high') {
      // Exam is close — show an urgency reminder even on non-study days.
      const urgencyKey = 'ews_urgency_shown_' + today.today + '_' + goal.examUrgency;
      if (localStorage.getItem(urgencyKey)) return;
      localStorage.setItem(urgencyKey, '1');
      _queue({ id: 'lp-urgency', priority: 20, until: '#lp-overlay', show: () => openUrgencyReminder(goal) });
    }
  }

  // ── Urgency reminder popup — shown when exam is ≤30 days away ──────────
  function openUrgencyReminder(goal) {
    const daysLeft = goal.daysRemaining;
    const isCritical = goal.examUrgency === 'critical';
    const icon = isCritical ? '🚨' : '⏰';
    const title = isCritical ? '🚨 Ngày thi sắp đến!' : '⏰ Nhắc nhở luyện thi';
    open(title);
    const lines = [];
    lines.push(`<div class="lp-review-icon" style="font-size:48px;text-align:center;margin-bottom:12px">${icon}</div>`);
    if (daysLeft != null) {
      lines.push(`<div class="lp-review-summary">Còn <b>${daysLeft} ngày</b> đến ngày thi!</div>`);
    }
    lines.push(`<div class="lp-review-sub" style="margin-top:8px">${
      isCritical
        ? 'Tập trung ôn tập và làm đề thử — đừng bỏ lỡ buổi nào nữa. Hôm nay không phải ngày học trong lịch nhưng bạn vẫn có thể tự luyện.'
        : 'Hãy duy trì đúng lịch học để đạt band mục tiêu. Luyện tập đều đặn quan trọng hơn học dồn.'
    }</div>`);
    if (goal.targetBand) {
      lines.push(`<div class="lp-review-sub" style="margin-top:6px;font-size:12px">Mục tiêu: Band <b>${Number(goal.targetBand).toFixed(1)}</b></div>`);
    }
    body().innerHTML = lines.join('');
    foot().innerHTML =
      '<button class="lp-btn lp-btn-primary" id="lp-urgency-plan">Xem lộ trình hôm nay</button>' +
      '<button class="lp-btn lp-btn-ghost" id="lp-urgency-close">Đã hiểu</button>';
    document.getElementById('lp-urgency-plan').addEventListener('click', () => openToday());
    document.getElementById('lp-urgency-close').addEventListener('click', close);
  }

  window.EWSLearning = {
    autoShow,
    openToday,
    openWeekly: openWeeklyFlow,
    openGoal: openGoalFlow,
    showReviewPopup,
    consumeStart,
  };
})();
