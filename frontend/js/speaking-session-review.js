/*
 * SpeakingSessionReview — the student's review of a multi-question Speaking
 * session (Part 1 topic run, Part 2+3, full mock, the mock test's Speaking
 * step). Built from a SpeakingAttempt graded as a session (backend
 * speakingService.gradeSpeakingSession):
 *   aiFeedback.answerReviews   per-answer bands, one-line comment, edits
 *   aiFeedback.criteriaSummary per-criterion one-liner + sub-scores
 *   aiFeedback.fluencyMetrics  measured pace / pauses / fillers
 *   sessionAnswers[]           verbatim transcript + per-word timings + audio
 *
 * Shows: overall band, criterion tabs (concise comment + sub-score bars +
 * measured metrics), "Nên luyện trước", then every answer with its own
 * bands, an audio player whose words light up as they are spoken (karaoke),
 * the mistakes struck through with the fix inline, and "Cải thiện câu này".
 *
 * Usage: SpeakingSessionReview.render(containerEl, attempt, { apiFetch, onPractice })
 */
(function () {
  'use strict';

  var CRITERIA = [
    { key: 'fluencyCoherence', short: 'FC', name: 'Fluency and Coherence', band: 'fluency' },
    { key: 'lexicalResource', short: 'LR', name: 'Lexical Resource', band: 'vocabulary' },
    { key: 'grammaticalRangeAccuracy', short: 'GRA', name: 'Grammatical Range and Accuracy', band: 'grammar' },
    { key: 'pronunciation', short: 'P', name: 'Pronunciation', band: 'pronunciation' },
  ];
  var SUB_LABEL = {
    pauses: 'Ngắt nghỉ (Pauses)', linkers: 'Từ nối (Linkers)', topicDevelopment: 'Phát triển ý (Topic development)',
    range: 'Độ đa dạng (Range)', collocation: 'Kết hợp từ (Collocation)', precision: 'Dùng từ chính xác (Precision)',
    accuracy: 'Độ chính xác (Accuracy)',
    clarity: 'Độ rõ ràng (Clarity)', wordEndings: 'Âm cuối (Word endings)', stressIntonation: 'Trọng âm & ngữ điệu',
  };
  var SUB_ORDER = {
    fluencyCoherence: ['pauses', 'linkers', 'topicDevelopment'],
    lexicalResource: ['range', 'collocation', 'precision'],
    grammaticalRangeAccuracy: ['range', 'accuracy'],
    pronunciation: ['clarity', 'wordEndings', 'stressIntonation'],
  };
  var FILLER_RE = /^(u+h+|u+m+|uhm+|e+r+|e+r+m+|a+h+|h+m+|m+m+)$/i;
  var LONG_PAUSE = 1.0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function normText(s) { return String(s || '').toLowerCase().replace(/[‘’ʼ`]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/s+/g, ' ').trim(); }
  function bare(w) { return String(w || '').toLowerCase().replace(/[^a-z0-9']/g, ''); }
  function fmtBand(v) { return v == null ? 'N/A' : Number(v).toFixed(1); }
  function tier(v) {
    if (v == null) return 'na';
    if (v >= 8) return 'top';
    if (v >= 7) return 'good';
    if (v >= 6) return 'mid';
    return 'low';
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  // ── tokens: Whisper word timings, or the plain transcript split ────────
  function tokensFor(answer) {
    var words = Array.isArray(answer.words) ? answer.words : [];
    if (words.length) return words.map(function (t) { return { w: t.w, s: t.s, e: t.e }; });
    return String(answer.transcript || '').split(/\s+/).filter(Boolean).map(function (w) { return { w: w, s: null, e: null }; });
  }

  // Mark the tokens each edit quotes (first unclaimed match, in order).
  function applyEdits(tokens, edits) {
    var marks = new Array(tokens.length);
    var norm = tokens.map(function (t) { return bare(t.w); });
    (edits || []).forEach(function (ed, ei) {
      var q = String(ed.quote || '').split(/\s+/).map(bare).filter(Boolean);
      if (!q.length) return;
      for (var i = 0; i + q.length <= tokens.length; i++) {
        var ok = true;
        for (var j = 0; j < q.length; j++) {
          if (norm[i + j] !== q[j] || marks[i + j] != null) { ok = false; break; }
        }
        if (ok) {
          for (var k = 0; k < q.length; k++) marks[i + k] = ei;
          return;
        }
      }
    });
    return marks;
  }

  function pauseBetween(a, b) {
    if (a.s == null || b.s == null) return 0;
    var gap = Math.max(0, b.s - a.e);
    var letters = bare(a.w).length || 1;
    var stretch = Math.max(0, (a.e - a.s) - (0.12 + letters * 0.07) - 0.35);
    return gap + stretch;
  }

  function transcriptHtml(answer, review) {
    var tokens = tokensFor(answer);
    if (!tokens.length) return '<em class="ssr-empty">(Không trả lời)</em>';
    var edits = (review && review.edits) || [];
    var marks = applyEdits(tokens, edits);
    var out = '';
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      var m = marks[i];
      var startsEdit = m != null && (i === 0 || marks[i - 1] !== m);
      var endsEdit = m != null && (i === tokens.length - 1 || marks[i + 1] !== m);
      if (i > 0) {
        var p = pauseBetween(tokens[i - 1], t);
        out += p >= LONG_PAUSE ? ' <span class="ssr-pause" title="Ngập ngừng ' + p.toFixed(1) + ' giây">' + p.toFixed(1) + 's</span> ' : ' ';
      }
      if (startsEdit) {
        var ed = edits[m];
        out += '<span class="ssr-edit ssr-edit--' + (ed.type === 'unnatural' ? 'unnatural' : 'error') + (ed.by === 'teacher' ? ' ssr-edit--teacher' : '') + '" tabindex="0" title="' + esc(ed.note || '') + '">'
          + (ed.by === 'teacher' ? '<sup class="ssr-gv">GV</sup>' : '') + '<s class="ssr-del">';
      }
      var cls = 'ssr-w' + (FILLER_RE.test(bare(t.w)) ? ' ssr-filler' : '');
      out += t.s != null
        ? '<span class="' + cls + '" data-i="' + i + '" data-s="' + t.s + '" data-e="' + t.e + '">' + esc(t.w) + '</span>'
        : '<span class="' + cls + '">' + esc(t.w) + '</span>';
      if (endsEdit) {
        var e2 = edits[m];
        out += '</s>' + (e2.fix ? ' <ins class="ssr-ins">' + esc(e2.fix) + '</ins>' : '')
          + (e2.note ? '<span class="ssr-note" role="tooltip">' + (e2.by === 'teacher' ? 'Giáo viên: ' : '') + esc(e2.note) + '</span>' : '') + '</span>';
      }
    }
    return out;
  }

  // Speech map: a bar per run of words (gaps = pauses), like a waveform.
  function speechMapHtml(tokens, dur) {
    if (!tokens.length || tokens[0].s == null || !dur) return '';
    var segs = [], cur = null;
    tokens.forEach(function (t) {
      if (cur && t.s - cur.e < 0.25) cur.e = t.e;
      else { cur = { s: t.s, e: t.e }; segs.push(cur); }
    });
    return segs.map(function (g) {
      var left = (g.s / dur) * 100, width = Math.max(0.6, ((g.e - g.s) / dur) * 100);
      return '<i style="left:' + left.toFixed(2) + '%;width:' + width.toFixed(2) + '%"></i>';
    }).join('');
  }

  // ── header + criterion tabs ─────────────────────────────────────────────
  function criterionBand(fb, c) { return fb[c.band] == null ? null : fb[c.band]; }

  function metricsChips(m) {
    if (!m) return '';
    var chips = [
      ['🗣️', m.wpm + ' từ/phút', 'Tốc độ nói (tự nhiên ≈ 110–160)'],
      ['⏸️', m.longPauses + ' lần ngập ngừng dài', 'Khoảng lặng ≥ 1 giây giữa các từ'],
      ['⏱️', m.microPauses + ' lần ngắt ngắn', 'Khoảng lặng 0.4–1 giây'],
      ['💬', m.fillers + ' từ đệm (uh/um)', 'Số lần "uh", "um", "er"…'],
    ];
    if (m.repeats) chips.push(['🔁', m.repeats + ' lần lặp từ', 'Một từ nói lặp lại liền nhau']);
    return '<div class="ssr-chips">' + chips.map(function (c) {
      return '<span class="ssr-chip" title="' + esc(c[2]) + '">' + c[0] + ' ' + esc(c[1]) + '</span>';
    }).join('') + '</div>';
  }

  function subBar(label, v) {
    var pct = Math.max(0, Math.min(100, ((v - 4) / 5) * 100));
    return '<div class="ssr-sub"><div class="ssr-sub-head"><span>' + esc(label) + '</span></div>'
      + '<div class="ssr-bar" data-tier="' + tier(v) + '"><div class="ssr-bar-fill" style="width:' + pct + '%"></div>'
      + '<span class="ssr-bar-val" style="left:' + pct + '%">' + fmtBand(v) + '</span>'
      + '<span class="ssr-bar-ticks"><b></b><b></b><b></b><b></b></span></div></div>';
  }

  function panelHtml(fb, c) {
    var sum = (fb.criteriaSummary || {})[c.key] || {};
    var subs = SUB_ORDER[c.key].filter(function (k) { return sum.sub && sum.sub[k] != null; });
    var band = criterionBand(fb, c);
    var html = '<div class="ssr-panel" data-crit="' + c.key + '">'
      + '<h4 class="ssr-panel-title">' + esc(c.name) + ' <span class="ssr-pill" data-tier="' + tier(band) + '">' + fmtBand(band) + '</span></h4>';
    if (c.key === 'pronunciation' && band == null) {
      html += '<p class="ssr-panel-text">Chưa chấm được phát âm vì AI không nghe được bản ghi âm của bạn (micro không thu tiếng hoặc AI dự phòng chỉ đọc chữ).</p></div>';
      return html;
    }
    if (sum.comment) html += '<p class="ssr-panel-text">' + esc(sum.comment) + '</p>';
    if (c.key === 'fluencyCoherence') html += metricsChips(fb.fluencyMetrics);
    if (subs.length) {
      html += '<div class="ssr-subs">' + subs.map(function (k) { return subBar(SUB_LABEL[k] || k, sum.sub[k]); }).join('')
        + '<div class="ssr-scale"><span>4</span><span>5</span><span>6</span><span>7</span><span>8</span><span>9</span></div></div>';
    }
    if (c.key === 'fluencyCoherence' && !sum.sub?.topicDevelopment) {
      html += '<p class="ssr-panel-hint">Phát triển ý (Topic development) chỉ được nhận xét khi bài có Part 2 hoặc Part 3.</p>';
    }
    if (c.key === 'grammaticalRangeAccuracy' || c.key === 'lexicalResource') {
      var n = countEdits(fb, c.key === 'lexicalResource' ? 'unnatural' : 'error');
      if (n) html += '<p class="ssr-panel-hint">' + n + ' chỗ ' + (c.key === 'lexicalResource' ? 'chưa tự nhiên (gạch vàng)' : 'sai (gạch đỏ)') + ' được đánh dấu trong từng câu bên dưới.</p>';
    }
    return html + '</div>';
  }

  function countEdits(fb, type) {
    return (fb.answerReviews || []).reduce(function (n, r) {
      return n + (r.edits || []).filter(function (e) { return e.type === type; }).length;
    }, 0);
  }

  function weakest(fb) {
    var best = null;
    CRITERIA.forEach(function (c) {
      var v = criterionBand(fb, c);
      if (v != null && (best == null || v < best.v)) best = { c: c, v: v };
    });
    return best;
  }

  function headerHtml(attempt, fb) {
    var t = attempt.teacherReview;
    var teacher = t && t.reviewedAt && t.band != null
      ? '<span class="ssr-teacher">💬 Giáo viên chấm: <b>' + Number(t.band).toFixed(1) + '</b></span>' : '';
    var when = attempt.createdAt ? new Date(attempt.createdAt) : null;
    var date = when ? when.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) + ', ' + when.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';
    return '<div class="ssr-head">'
      + '<div class="ssr-band" data-tier="' + tier(fb.overallBand) + '"><span>' + fmtBand(fb.overallBand) + '</span></div>'
      + '<div class="ssr-head-meta">'
      + '<div class="ssr-kicker">' + esc(attempt.topic === 'Full Mock Test' ? 'Bài thi thử Speaking' : (attempt.topic || 'Speaking')) + '</div>'
      + '<div class="ssr-head-title">' + esc(attempt.question || '') + '</div>'
      + '<div class="ssr-head-sub">' + esc(date) + (date ? ' · ' : '') + 'Band cả bài' + (fb.provisional ? ' (tạm tính — chưa chấm phát âm)' : '') + '</div>'
      + teacher + '</div></div>';
  }

  // ── one answer ──────────────────────────────────────────────────────────
  function answerHtml(answer, review, isWeakest, n) {
    var scored = review && !review.teacherOnly ? review : null;
    var bands = (scored && scored.bands) || {};
    var rows = CRITERIA.map(function (c) {
      var v = bands[c.band];
      return '<li><span class="ssr-mini" data-tier="' + tier(v) + '">' + fmtBand(v) + '</span>' + esc(c.name) + '</li>';
    }).join('');
    var tokens = tokensFor(answer);
    var hasTiming = tokens.length && tokens[0].s != null;
    var player = answer.audioUrl
      ? '<div class="ssr-player" data-has-timing="' + (hasTiming ? '1' : '0') + '">'
        + '<button type="button" class="ssr-play" aria-label="Nghe lại câu ' + n + '"><i class="fas fa-play"></i></button>'
        + '<div class="ssr-map" role="slider" aria-label="Tua bản ghi" tabindex="0"><div class="ssr-map-segs"></div><div class="ssr-map-prog"></div><div class="ssr-map-head"></div></div>'
        + '<span class="ssr-time">0:00 / 0:00</span>'
        + '<audio preload="metadata" src="' + esc(answer.audioUrl) + '"></audio></div>'
      : '<div class="ssr-noaudio">Không có bản ghi âm cho câu này.</div>';
    return '<article class="ssr-q" data-index="' + answer.index + '">'
      + '<div class="ssr-q-left">'
      + '<div class="ssr-q-title"><span class="ssr-q-num">Câu ' + n + '</span>' + esc(answer.question) + '</div>'
      + '<div class="ssr-q-badges">' + (scored ? '<span class="ssr-pill ssr-pill--lg" data-tier="' + tier(scored.overall) + '">' + fmtBand(scored.overall) + '</span>' : '')
      + (isWeakest ? '<span class="ssr-weak">Yếu nhất</span>' : '') + '</div>'
      + (scored ? '<ul class="ssr-q-bands">' + rows + '</ul>' : '<p class="ssr-panel-hint">Câu này chưa có điểm riêng.</p>')
      + '</div>'
      + '<div class="ssr-q-right">' + player
      + '<p class="ssr-text">' + transcriptHtml(answer, review) + '</p>'
      + (scored && scored.comment ? '<p class="ssr-comment">💡 ' + esc(scored.comment) + '</p>' : '')
      + (String(answer.transcript || '').trim() ? '<button type="button" class="ssr-improve">✨ Cải thiện câu này</button><div class="ssr-improved" hidden></div>' : '')
      + '</div></article>';
  }

  // ── render ─────────────────────────────────────────────────────────────
  function render(container, attempt, opts) {
    opts = opts || {};
    if (!container || !attempt) return;
    var fb = attempt.aiFeedback || {};
    var answers = (attempt.sessionAnswers || []).slice().sort(function (a, b) { return a.index - b.index; });
    var reviews = {};
    (fb.answerReviews || []).forEach(function (r) { reviews[r.index] = r; });
    // The teacher's own highlights (🔴/🟡 from the review queue) are painted
    // on the answer they quote, ahead of the AI's, tagged "GV".
    var t = attempt.teacherReview;
    var marks = t && t.reviewedAt && Array.isArray(t.highlights) ? t.highlights.slice() : [];
    answers.forEach(function (a) {
      var mine = [];
      for (var i = marks.length - 1; i >= 0; i--) {
        var m = marks[i];
        if (m && m.quote && (' ' + normText(a.transcript) + ' ').indexOf(' ' + normText(m.quote) + ' ') !== -1) {
          mine.unshift({ quote: m.quote, fix: m.fix || '', type: m.type === 'unnatural' ? 'unnatural' : 'error', note: m.note || '', by: 'teacher' });
          marks.splice(i, 1);
        }
      }
      if (!mine.length) return;
      var r = reviews[a.index];
      reviews[a.index] = Object.assign({}, r || {}, { edits: mine.concat((r && r.edits) || []), teacherOnly: !r });
    });
    var weakIdx = null, weakVal = null;
    (fb.answerReviews || []).forEach(function (r) {
      if (r.overall != null && (weakVal == null || r.overall < weakVal)) { weakVal = r.overall; weakIdx = r.index; }
    });
    if ((fb.answerReviews || []).length < 2) weakIdx = null;

    var w = weakest(fb);
    var html = '<div class="ssr">';
    html += '<section class="ssr-card">' + headerHtml(attempt, fb);
    html += '<div class="ssr-tabs" role="tablist">' + CRITERIA.map(function (c, i) {
      var v = criterionBand(fb, c);
      return '<button type="button" role="tab" class="ssr-tab' + (i === 0 ? ' is-active' : '') + '" data-crit="' + c.key + '" aria-selected="' + (i === 0) + '">'
        + '<b>' + c.short + '</b><span class="ssr-pill" data-tier="' + tier(v) + '">' + fmtBand(v) + '</span></button>';
    }).join('') + '</div>';
    html += '<div class="ssr-panels">' + CRITERIA.map(function (c, i) {
      return panelHtml(fb, c).replace('class="ssr-panel"', 'class="ssr-panel"' + (i === 0 ? '' : ' hidden'));
    }).join('') + '</div>';
    if (fb.overallFeedback) html += '<p class="ssr-overall">' + esc(fb.overallFeedback) + '</p>';
    if (w && weakIdx != null) {
      var wa = answers.find(function (a) { return a.index === weakIdx; });
      html += '<div class="ssr-next"><div>Nên luyện trước: <b>' + esc(w.c.name) + '</b></div>'
        + (wa && wa.questionId && !opts.hidePractice ? '<button type="button" class="ssr-next-btn" data-qid="' + esc(wa.questionId) + '">🎯 Luyện lại câu yếu nhất · Câu ' + (weakIdx + 1) + '</button>' : '')
        + '</div>';
    }
    if ((fb.priorityImprovements || []).length) {
      html += '<details class="ssr-more"><summary>Ưu tiên cải thiện để lên band</summary><ol>'
        + fb.priorityImprovements.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ol></details>';
    }
    html += '</section>';

    // answers, grouped by Part
    html += '<section class="ssr-card ssr-answers">'
      + '<div class="ssr-answers-head"><button type="button" class="ssr-playall"><i class="fas fa-play"></i> Nghe lại cả bài</button>'
      + '<label class="ssr-toggle"><input type="checkbox" class="ssr-show-pauses"> Hiện chỗ ngập ngừng</label>'
      + '<span class="ssr-legend"><s class="ssr-del">sai</s> <ins class="ssr-ins">sửa</ins> · <span class="ssr-legend-un">chưa tự nhiên</span></span></div>';
    var lastPart = null;
    answers.forEach(function (a) {
      if (a.part !== lastPart) {
        var count = answers.filter(function (x) { return x.part === a.part; }).length;
        html += '<h3 class="ssr-part">Part ' + a.part + ' · ' + count + ' câu</h3>';
        lastPart = a.part;
      }
      html += answerHtml(a, reviews[a.index], a.index === weakIdx, a.index + 1);
    });
    html += '</section>';

    if (window.SpeakingCriteria && fb.criteria) {
      html += '<details class="ssr-card ssr-detail"><summary>📊 Phân tích chi tiết theo 4 tiêu chí</summary>'
        + window.SpeakingCriteria.render(fb, { compact: true }) + '</details>';
    }
    html += '</div>';
    container.innerHTML = html;
    wire(container, attempt, answers, opts);
  }

  // ── behaviour ───────────────────────────────────────────────────────────
  var current = null; // { audio, q } playing now
  var rafId = 0;

  function stopAll(root) {
    root.querySelectorAll('.ssr-q audio').forEach(function (a) { if (!a.paused) a.pause(); });
  }

  function wire(root, attempt, answers, opts) {
    root.querySelectorAll('.ssr-tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        root.querySelectorAll('.ssr-tab').forEach(function (t) {
          var on = t === tab;
          t.classList.toggle('is-active', on);
          t.setAttribute('aria-selected', on);
        });
        root.querySelectorAll('.ssr-panel').forEach(function (p) { p.hidden = p.dataset.crit !== tab.dataset.crit; });
      });
    });

    var pausesToggle = root.querySelector('.ssr-show-pauses');
    if (pausesToggle) pausesToggle.addEventListener('change', function () { root.classList.toggle('ssr--pauses', pausesToggle.checked); });

    var nextBtn = root.querySelector('.ssr-next-btn');
    if (nextBtn) nextBtn.addEventListener('click', function () {
      if (opts.onPractice) opts.onPractice(nextBtn.dataset.qid);
      else location.href = '/app/speaking?questionId=' + encodeURIComponent(nextBtn.dataset.qid);
    });

    root.querySelectorAll('.ssr-q').forEach(function (q) { wireAnswer(root, q, attempt, answers, opts); });

    var playAll = root.querySelector('.ssr-playall');
    if (playAll) playAll.addEventListener('click', function () {
      var list = Array.prototype.slice.call(root.querySelectorAll('.ssr-q audio'));
      if (!list.length) return;
      if (root._playAll) { root._playAll = null; stopAll(root); playAll.innerHTML = '<i class="fas fa-play"></i> Nghe lại cả bài'; return; }
      root._playAll = list;
      playAll.innerHTML = '<i class="fas fa-stop"></i> Dừng';
      var i = 0;
      var playNext = function () {
        if (root._playAll !== list || i >= list.length) {
          root._playAll = null;
          playAll.innerHTML = '<i class="fas fa-play"></i> Nghe lại cả bài';
          return;
        }
        var a = list[i++];
        a.currentTime = 0;
        a.closest('.ssr-q').scrollIntoView({ behavior: 'smooth', block: 'center' });
        a.addEventListener('ended', playNext, { once: true });
        a.play().catch(playNext);
      };
      playNext();
    });
  }

  function wireAnswer(root, q, attempt, answers, opts) {
    var idx = Number(q.dataset.index);
    var answer = answers.find(function (a) { return a.index === idx; }) || {};
    var audio = q.querySelector('audio');
    var btn = q.querySelector('.ssr-play');
    var map = q.querySelector('.ssr-map');
    var segs = q.querySelector('.ssr-map-segs');
    var prog = q.querySelector('.ssr-map-prog');
    var head = q.querySelector('.ssr-map-head');
    var timeEl = q.querySelector('.ssr-time');
    var words = Array.prototype.slice.call(q.querySelectorAll('.ssr-w[data-s]'));
    var times = words.map(function (el) { return [Number(el.dataset.s), Number(el.dataset.e)]; });
    var lastWord = -1;

    function duration() {
      var d = audio && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      if (!d && times.length) d = times[times.length - 1][1] + 0.5;
      return d;
    }
    function drawMap() {
      if (segs && !segs.innerHTML) segs.innerHTML = speechMapHtml(tokensFor(answer), duration());
    }
    function tick() {
      if (!audio) return;
      var t = audio.currentTime, d = duration();
      var pct = d ? Math.min(100, (t / d) * 100) : 0;
      if (prog) prog.style.width = pct + '%';
      if (head) head.style.left = pct + '%';
      if (timeEl) timeEl.textContent = fmtTime(t) + ' / ' + fmtTime(d);
      // karaoke: the word being said now
      var now = -1;
      for (var i = 0; i < times.length; i++) {
        if (times[i][0] <= t + 0.05) now = i; else break;
      }
      if (now !== lastWord) {
        if (lastWord >= 0 && words[lastWord]) words[lastWord].classList.remove('is-now');
        if (now >= 0 && words[now] && t <= times[now][1] + 0.6) words[now].classList.add('is-now');
        words.forEach(function (w, i) { w.classList.toggle('is-said', i < now); });
        lastWord = now;
      }
    }
    function loop() {
      tick();
      if (audio && !audio.paused) rafId = requestAnimationFrame(loop);
    }

    if (audio) {
      audio.addEventListener('loadedmetadata', function () { drawMap(); tick(); });
      audio.addEventListener('play', function () {
        if (current && current.audio !== audio && !current.audio.paused) current.audio.pause();
        current = { audio: audio, q: q };
        q.classList.add('is-playing');
        if (btn) btn.innerHTML = '<i class="fas fa-pause"></i>';
        cancelAnimationFrame(rafId);
        loop();
      });
      audio.addEventListener('pause', function () {
        q.classList.remove('is-playing');
        if (btn) btn.innerHTML = '<i class="fas fa-play"></i>';
        tick();
      });
      audio.addEventListener('ended', function () {
        words.forEach(function (w) { w.classList.remove('is-now'); w.classList.add('is-said'); });
      });
      if (btn) btn.addEventListener('click', function () { if (audio.paused) audio.play().catch(function () {}); else audio.pause(); });
      var seek = function (clientX) {
        var r = map.getBoundingClientRect();
        var d = duration();
        if (!d) return;
        audio.currentTime = Math.max(0, Math.min(d, ((clientX - r.left) / r.width) * d));
        tick();
      };
      if (map) {
        map.addEventListener('click', function (e) { seek(e.clientX); });
        map.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowRight') { audio.currentTime = Math.min(duration(), audio.currentTime + 3); tick(); }
          if (e.key === 'ArrowLeft') { audio.currentTime = Math.max(0, audio.currentTime - 3); tick(); }
        });
      }
      // click a word → play from there
      words.forEach(function (el, i) {
        el.addEventListener('click', function () {
          audio.currentTime = Math.max(0, times[i][0] - 0.15);
          audio.play().catch(function () {});
        });
      });
      drawMap();
    }

    var imp = q.querySelector('.ssr-improve');
    var impBox = q.querySelector('.ssr-improved');
    if (imp && impBox) imp.addEventListener('click', function () {
      if (!impBox.hidden && impBox.dataset.loaded) { impBox.hidden = true; return; }
      impBox.hidden = false;
      if (impBox.dataset.loaded) return;
      impBox.innerHTML = '<span class="ssr-loading">Đang viết lại câu trả lời ở band 7–8…</span>';
      var fetcher = opts.apiFetch || window.apiFetch;
      fetcher('/api/speaking/improve', {
        method: 'POST',
        body: JSON.stringify({ question: answer.question, questionText: answer.question, part: answer.part, transcript: answer.transcript }),
      }).then(function (d) {
        var text = d && (d.improvedAnswer || d.improved || d.answer || d.text);
        impBox.innerHTML = text
          ? '<div class="ssr-improved-label">Phiên bản band 7–8 từ chính ý của bạn</div><p>' + esc(text) + '</p>'
          : '<span class="ssr-loading">Chưa tạo được bản cải thiện — thử lại sau.</span>';
        if (text) impBox.dataset.loaded = '1';
      }).catch(function (e) {
        impBox.innerHTML = '<span class="ssr-loading">' + esc((e && e.message) || 'Chưa tạo được bản cải thiện — thử lại sau.') + '</span>';
      });
    });
  }

  function hasSessionReview(attempt) {
    return !!(attempt && Array.isArray(attempt.sessionAnswers) && attempt.sessionAnswers.length);
  }

  window.SpeakingSessionReview = { render: render, hasSessionReview: hasSessionReview, _applyEdits: applyEdits, _transcriptHtml: transcriptHtml };
})();
