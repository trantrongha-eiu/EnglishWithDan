/**
 * vocab-leaderboard.js — "BXH vocab" page (vocab-leaderboard.html): the
 * Top 10 streak and Top 10 Vocabulary-Lesson quiz leaderboards, moved off
 * the dashboard home screen onto their own page (2026-10-01), plus the
 * student's own standing ("Vị trí của bạn") from each board's `me` field —
 * shown in a tile above the boards and, when they rank below the top 10,
 * as a pinned row under the list. A "Xem thêm" button under each board
 * loads 20 more ranks at a time (?limit=, server cap 200; 2026-11-16).
 *
 * Needs: AuthService, ApiClient, escHtml + getFireTier (shared/utils.js),
 * openPeerProfile (shared/peer-profile.js).
 */
(function () {
    'use strict';

    var API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';
    var RANK_MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };

    function authH() {
        return Object.assign({ 'Content-Type': 'application/json' },
            window.AuthService ? window.AuthService.authHeader() : {});
    }

    function me() {
        return (window.AuthService && window.AuthService.getUser && window.AuthService.getUser()) || {};
    }
    function myId() { var u = me(); return u._id || u.id || null; }
    function myName() {
        var u = me();
        return ((u.firstName || '') + ' ' + (u.lastName || '')).trim() || u.username || 'Bạn';
    }

    function mmss(sec) { return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

    // Cửa hàng lửa state for the shop strip + the 🎂 / 🔍 / ⚔️ buttons (loadShop).
    var myCakes = 0;
    var myLenses = 0;
    var myWallet = 0;
    var canDuel = false;

    // Shared row shell: rank/medal, avatar-or-initial, name, right-hand value.
    // Clicking someone else's row opens their peer profile. `decor` carries
    // the row's Cửa hàng lửa extras (shopService.boardDecor): linh thú next
    // to the name, crown, cake on the avatar.
    function rowHtml(rank, userId, name, avatarUrl, valueHtml, decor) {
        decor = decor || {};
        var medal = RANK_MEDAL[rank];
        var avatar = avatarUrl
            ? '<img class="dan-lb-avatar" src="' + escHtml(avatarUrl) + '" alt="">'
            : '<span class="dan-lb-avatar-placeholder">' + escHtml((name || '?')[0].toUpperCase()) + '</span>';
        var isMe = String(userId) === String(myId());
        var avWrap = '<span class="vlb-av' + (decor.cakedBy ? ' is-caked' : '') + '"'
            + (decor.cakedBy ? ' title="Bị ' + escHtml(decor.cakedBy) + ' úp bánh kem 🎂"' : '') + '>'
            + avatar
            + (decor.frame ? '<span class="cos-frame cos-frame--' + escHtml(decor.frame) + '" aria-hidden="true"></span>' : '')
            + (decor.crown ? '<span class="vlb-crown" aria-hidden="true">👑</span>' : '')
            + (decor.cakedBy ? '<span class="vlb-cake" aria-hidden="true">🎂</span>' : '')
            + '</span>';
        var pet = decor.pet && window.Pets ? window.Pets.badge(decor.pet, { acc: decor.petAcc, lv: decor.petLv }) : '';
        // 🏷️ Danh hiệu on a second line under the name (never squeezes it)
        var nameHtml = '<span class="dan-lb-name' + (decor.crown ? ' vlb-name-crown' : decor.nameFx ? ' cos-name cos-name--' + escHtml(decor.nameFx) : '') + '">' + escHtml(name) + (isMe ? ' (Bạn)' : '') + '</span>';
        if (decor.title) nameHtml = '<span class="cos-namebox">' + nameHtml + '<span class="cos-title">' + escHtml(decor.title) + '</span></span>';
        var cakeBtn = !isMe && myCakes > 0 && !decor.cakedBy
            ? '<button type="button" class="vlb-cake-btn" title="Ném bánh kem vào ' + escHtml(name) + '" aria-label="Ném bánh kem vào ' + escHtml(name) + '"'
              + ' data-cake="' + escHtml(String(userId)) + '" data-name="' + escHtml(name) + '">🎂</button>'
            : '';
        // 🔍 Kính Soi — only on someone wearing an Áo Tàng Hình.
        if (!isMe && myLenses > 0 && decor.hidden) {
            cakeBtn += '<button type="button" class="vlb-cake-btn vlb-lens-btn" title="Dùng Kính Soi lột Áo Tàng Hình của ' + escHtml(name) + '" aria-label="Dùng Kính Soi lột Áo Tàng Hình của ' + escHtml(name) + '"'
              + ' data-lens="' + escHtml(String(userId)) + '" data-name="' + escHtml(name) + '">🔍</button>';
        }
        // ⚔️ Thách đấu (js/shared/duel.js).
        if (!isMe && canDuel && window.Duel) {
            cakeBtn += '<button type="button" class="vlb-cake-btn vlb-duel-btn" title="Thách đấu ' + escHtml(name) + ' — cược 🔥" aria-label="Thách đấu ' + escHtml(name) + '"'
              + ' data-duel="' + escHtml(String(userId)) + '" data-name="' + escHtml(name) + '">⚔️</button>';
        }
        return '<div class="dan-lb-row' + (isMe ? ' is-me' : ' dan-lb-clickable') + '"'
            + (isMe ? '' : ' onclick="window.openPeerProfile(\'' + escHtml(String(userId)) + '\')"') + '>'
            + '<span class="dan-lb-rank' + (medal ? ' top' + rank : '') + '">' + (medal || rank) + '</span>'
            + avWrap
            + nameHtml
            + pet
            + (rank === 1 && window.Mascot ? '<span class="vlb-top-lulu" title="Lulu cổ vũ người dẫn đầu">' + window.Mascot.svg('cheer', { label: 'Lulu' }) + '</span>' : '')
            + '<span class="vlb-spacer"></span>'
            + cakeBtn
            + (decor.revealed ? valueHtml.replace('dan-lb-streak', 'dan-lb-streak vlb-revealed').replace('<i class="fas fa-fire"></i>', '👁️ <i class="fas fa-fire"></i>') : valueHtml)
            + '</div>';
    }

    // The caller's own row under the top N, when they rank lower.
    function pinnedMeRow(standing, shown, valueHtml) {
        if (!standing || !standing.rank || standing.rank <= shown) return '';
        return '<div class="vlb-gap" aria-hidden="true">⋯</div>'
            + rowHtml(standing.rank, myId(), myName(), me().avatar || '', valueHtml, standing);
    }

    function streakValue(streak) {
        // Áo Tàng Hình — the server blanks the number for everyone else.
        if (streak == null) return '<span class="dan-lb-streak vlb-hidden" title="Đang mặc Áo Tàng Hình">👻 ???</span>';
        var tier = getFireTier(streak);
        var style = tier.cls ? '' : (tier.color ? ' style="color:' + tier.color + '"' : '');
        return '<span class="dan-lb-streak' + (tier.cls ? ' ' + tier.cls : '') + '"' + style + '><i class="fas fa-fire"></i> ' + streak + '</span>';
    }
    function quizValue(score, timeSpent) {
        return '<span class="dan-lb-quiz-score">' + score + '% <span class="dan-lb-quiz-time">· ' + mmss(timeSpent) + '</span></span>';
    }

    function fetchBoard(url) {
        return fetch(API + url, { headers: authH() })
            .then(function (res) { return window.ApiClient.handleResponse(res); });
    }

    // "Xem thêm": each board starts at the top 10 and grows by MORE_STEP rows
    // per click (server caps ?limit= at 200). Kept across re-renders, so a
    // 🎂 / 🔍 refresh doesn't snap the list back to 10.
    var MORE_STEP = 20;
    var MAX_LIMIT = 200;
    var boardLimit = { streak: 10, quiz: 10 };

    function moreBtnHtml(kind, shown, total) {
        if (!total || shown >= total || shown >= MAX_LIMIT) return '';
        return '<button type="button" class="btn btn-ghost btn-sm vlb-more" data-more="' + kind + '">'
            + '<i class="fas fa-chevron-down"></i> <span>Xem thêm</span>'
            + ' <span class="vlb-more-count">+' + Math.min(MORE_STEP, total - shown) + '</span></button>';
    }

    function renderList(listEl, rows, emptyMsg, renderRow, pinnedHtml, moreHtml) {
        listEl.removeAttribute('aria-busy');
        listEl.innerHTML = rows.length
            ? rows.map(function (r, i) { return renderRow(r, i + 1); }).join('') + (moreHtml || '') + (pinnedHtml || '')
            : '<div class="dan-lb-empty">' + emptyMsg + '</div>';
    }
    function renderError(listEl) {
        listEl.removeAttribute('aria-busy');
        listEl.innerHTML = '<div class="dan-lb-empty">Không tải được bảng xếp hạng. '
            + '<button type="button" class="btn btn-ghost btn-sm" onclick="location.reload()">Thử lại</button></div>';
    }

    function rankValue(standing) {
        return standing.rank
            ? 'Hạng #' + standing.rank + '<small>/ ' + standing.total + ' học viên</small>'
            : 'Chưa xếp hạng';
    }

    function showMeTile(kind, valueHtml, subText) {
        var wrap = document.getElementById('vlb-me');
        document.getElementById('vlb-me-' + kind + '-value').innerHTML = valueHtml;
        document.getElementById('vlb-me-' + kind + '-sub').textContent = subText;
        if (wrap) wrap.hidden = false;
    }

    // Lulu's comment on the caller's best rank across both boards — updated
    // as each board arrives. Staff (never ranked) get a neutral line.
    var standings = { streak: undefined, quiz: undefined };
    function updateLulu() {
        var host = document.getElementById('vlb-lulu');
        if (!host || !window.Mascot || !window.Mascot.react) return;
        if (standings.streak === undefined || standings.quiz === undefined) return;
        var ranks = [standings.streak, standings.quiz]
            .map(function (s) { return s && s.rank; }).filter(Boolean);
        var best = ranks.length ? Math.min.apply(null, ranks) : null;
        var ranked = standings.streak || standings.quiz;
        var o;
        if (!ranked) o = { pct: 60, mood: 'happy', text: 'Cùng xem ai đang chăm học nhất nào! 👀' };
        else if (best === 1) o = { pct: 100, text: 'Cậu đang đứng TOP 1 đó! Lulu tự hào quá trời 👑' };
        else if (best && best <= 3) o = { pct: 80, text: 'Top 3 rồi nè! Thêm chút nữa là lên đỉnh luôn 🚀' };
        else if (best && best <= 10) o = { pct: 60, text: 'Cậu đang trong Top 10 — giữ phong độ nha 💪' };
        else if (best) o = { pct: 40, text: 'Hạng #' + best + ' — mỗi ngày học một chút là leo hạng liền!' };
        else o = { pct: 40, text: 'Chưa thấy tên cậu trên bảng… học 1 bài hôm nay để Lulu thấy tên cậu nha 🍊' };
        window.Mascot.react(host, o);
    }

    function loadStreakBoard() {
        var listEl = document.getElementById('dan-lb-list');
        if (!listEl) return;
        return fetchBoard('/user/streak-leaderboard?limit=' + boardLimit.streak).then(function (data) {
            var rows = data.leaderboard || [];
            var s = data.me;
            standings.streak = s || null; updateLulu();
            renderList(listEl, rows, 'Chưa có ai đang giữ streak — hãy là người đầu tiên! 🔥',
                function (r, rank) { return rowHtml(rank, r._id, r.name, r.avatar, streakValue(r.streak), r); },
                s ? pinnedMeRow(s, rows.length, streakValue(s.streak)) : '',
                moreBtnHtml('streak', rows.length, data.total));
            if (!s) return;
            var sub;
            if (!s.rank) sub = 'Học ít nhất 1 bài hôm nay để bắt đầu chuỗi và có tên trên bảng.';
            else if (s.rank === 1) sub = s.streak + ' ngày liên tiếp — bạn đang dẫn đầu, giữ vững nhé! 👑';
            else if (s.nextStreak) sub = s.streak + ' ngày liên tiếp — kém người xếp trên ' + (s.nextStreak - s.streak) + ' ngày. Đừng bỏ ngày nào!';
            else sub = s.streak + ' ngày liên tiếp — học đều mỗi ngày để giữ hạng.';
            if (s.hidden) sub += ' 👻 Bạn đang tàng hình — người khác chỉ thấy "???".';
            showMeTile('streak', rankValue(s), sub);
        }).catch(function () { renderError(listEl); standings.streak = null; updateLulu(); });
    }

    function loadQuizBoard() {
        var listEl = document.getElementById('quiz-lb-list');
        if (!listEl) return;
        return fetchBoard('/vocabulary-lessons/leaderboard?limit=' + boardLimit.quiz).then(function (data) {
            var rows = data.leaderboard || [];
            var q = data.me;
            standings.quiz = q || null; updateLulu();
            renderList(listEl, rows, 'Chưa có ai làm Quiz đủ điều kiện xếp hạng — hãy là người đầu tiên! ⏱',
                function (r, rank) { return rowHtml(rank, r.userId, r.name, r.avatar, quizValue(r.score, r.timeSpent), r); },
                q ? pinnedMeRow(q, rows.length, q.rank ? quizValue(q.score, q.timeSpent) : '') : '',
                moreBtnHtml('quiz', rows.length, data.total));
            if (!q) return;
            var sub;
            if (!q.rank) sub = 'Làm một bài Quiz từ vựng (từ 5 câu trở lên) để có tên trên bảng.';
            else {
                sub = 'Điểm TB ' + q.score + '% · ' + q.attempts + ' lượt Quiz';
                if (q.rank === 1) sub += ' — bạn đang dẫn đầu! 👑';
                else if (q.nextScore != null && q.nextScore > q.score) sub += ' — kém hạng trên ' + (q.nextScore - q.score) + '%.';
                else sub += ' — bằng điểm hạng trên, làm nhanh hơn để vượt lên.';
            }
            showMeTile('quiz', rankValue(q), sub);
        }).catch(function () { renderError(listEl); standings.quiz = null; updateLulu(); });
    }

    // ── Cửa hàng lửa strip: wallet, active effects, 🎂 count ─────
    function loadShop() {
        var strip = document.getElementById('vlb-shop');
        if (!strip || (me().role && me().role !== 'student' && me().role !== 'teacher')) return Promise.resolve();
        return fetchBoard('/shop').then(function (d) {
            if (!d || !d.success) return;
            var owned = {};
            (d.items || []).forEach(function (i) { owned[i.key] = i.owned; });
            myCakes = owned.cake || 0;
            myLenses = owned.lens || 0;
            myWallet = d.wallet || 0;
            canDuel = true;
            var bits = [];
            if (d.effects && d.effects.hope) bits.push('🔨 Búa Hi Vọng: ' + Math.min(d.effects.hope.base, d.effects.hope.quota) + '/' + d.effects.hope.quota + ' 🔥');
            if (owned.iceShield) bits.push('🛡️ ×' + owned.iceShield);
            if (myCakes) bits.push('Bạn có ' + myCakes + ' 🎂 — bấm 🎂 cạnh tên một bạn để ném');
            if (myLenses) bits.push('🔍 ×' + myLenses + ' — bấm 🔍 cạnh người đang tàng hình để soi');
            if (d.pet && d.pet.skill) bits.push(d.pet.skill.icon + ' ' + d.pet.name + ': ' + d.pet.skill.name);
            bits.push('⚔️ cạnh tên = thách đấu cược 🔥');
            strip.innerHTML = '<span class="vlb-shop-wallet">Ví lửa <b>🔥 ' + d.wallet + '</b></span>'
                + '<span class="vlb-shop-bits">' + (bits.length ? bits.map(escHtml).join(' · ') : 'Mua linh thú, vương miện, búa hi vọng… để đua top!') + '</span>'
                + '<a class="btn btn-primary btn-sm" href="shop.html"><i class="fas fa-store"></i> Cửa hàng</a>';
            strip.hidden = false;
        }).catch(function () {});
    }

    // "Xem thêm" under a board: fetch MORE_STEP more rows and re-render.
    document.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('.vlb-more[data-more]');
        if (!btn || btn.disabled) return;
        var kind = btn.getAttribute('data-more');
        boardLimit[kind] = Math.min(MAX_LIMIT, boardLimit[kind] + MORE_STEP);
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> <span>Đang tải…</span>';
        if (kind === 'quiz') loadQuizBoard(); else loadStreakBoard();
    });

    // Wiped from the shop-feed.js cake popup — take the 🎂 off my row.
    document.addEventListener('ews:cake-wiped', function () { loadStreakBoard(); });

    // 🎂 next to a name: throw a cake (capture phase, so the row's own
    // onclick — open the peer profile — doesn't fire too). Match [data-cake]
    // only: 🔍 / ⚔️ reuse the .vlb-cake-btn look but have their own handler.
    document.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('.vlb-cake-btn[data-cake]');
        if (!btn) return;
        e.stopPropagation();
        var name = btn.getAttribute('data-name');
        var msg = 'Dùng 1 🎂 ném vào ' + name + '? Bánh sẽ dính trên ảnh đại diện 24 giờ.';
        if (window.confirmDialog) window.confirmDialog('Ném bánh kem?', msg, function () { throwCake(btn, name); }, { confirmLabel: 'Ném! 🎂', confirmClass: 'btn-primary' });
        else if (window.confirm(msg)) throwCake(btn, name);
    }, true);

    // 🔍 / ⚔️ next to a name — same capture-phase trick as the 🎂.
    document.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('.vlb-lens-btn, .vlb-duel-btn');
        if (!btn) return;
        e.stopPropagation();
        var name = btn.getAttribute('data-name');
        if (btn.hasAttribute('data-duel')) {
            window.Duel.challenge({ id: btn.getAttribute('data-duel'), name: name }, { wallet: myWallet, onChange: loadShop });
            return;
        }
        var msg = 'Dùng 1 🔍 Kính Soi lột Áo Tàng Hình của ' + name + '? Cả BXH sẽ lại thấy số 🔥 thật của bạn ấy.';
        var go = function () { useLens(btn, name); };
        if (window.confirmDialog) window.confirmDialog('Soi Áo Tàng Hình?', msg, go, { confirmLabel: 'Soi! 🔍', confirmClass: 'btn-primary' });
        else if (window.confirm(msg)) go();
    }, true);

    function useLens(btn, name) {
        btn.disabled = true;
        fetch(API + '/shop/lens', { method: 'POST', headers: authH(), body: JSON.stringify({ targetId: btn.getAttribute('data-lens') }) })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (window.showToast) window.showToast(d.success ? '🔍 Lộ rồi nhé! Áo Tàng Hình của ' + name + ' đã rách 😎' : (d.message || 'Không soi được'), d.success ? 'success' : 'error');
                loadShop().then(function () { loadStreakBoard(); loadQuizBoard(); });
            })
            .catch(function () { btn.disabled = false; });
    }

    function cakeToast(d, name) {
        if (!d.success) return [d.message || 'Không ném được', 'error'];
        if (d.outcome === 'reflected') return ['⚡ Bốp! ' + d.petName + ' của ' + name + ' phản đòn — bánh úp ngược vào mặt bạn 😱', 'error'];
        if (d.outcome === 'blocked') return ['🛡️ ' + d.petName + ' của ' + name + ' đã hộ thể chặn bánh! Mất 1 🎂 rồi…', 'info'];
        return ['🎂 Bẹp! ' + name + ' dính đầy kem rồi 😆', 'success'];
    }

    function throwCake(btn, name) {
        btn.disabled = true;
        fetch(API + '/shop/cake', { method: 'POST', headers: authH(), body: JSON.stringify({ targetId: btn.getAttribute('data-cake') }) })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                var t = cakeToast(d, name);
                if (window.showToast) window.showToast(t[0], t[1]);
                loadShop().then(function () { loadStreakBoard(); loadQuizBoard(); });
            })
            .catch(function () { btn.disabled = false; });
    }

    function boot() {
        if (!window.AuthService || !window.AuthService.isLoggedIn()) {
            var next = 'vocab-leaderboard.html';
            location.href = (window.AuthService && window.AuthService.buildLoginUrl) ? window.AuthService.buildLoginUrl(next) : 'login.html?next=' + encodeURIComponent(next);
            return;
        }
        // The shop state first — it decides whether rows get a 🎂 button.
        loadShop().then(function () {
            loadStreakBoard();
            loadQuizBoard();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
