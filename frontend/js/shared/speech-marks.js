/* global module -- CommonJS export, only when loaded by Node / Jest */
/*
 * SpeechMarks — paint a teacher's "highlights" onto a student's transcript.
 *
 * A highlight is { quote, type: 'error' | 'unnatural', fix, note } — saved by
 * the admin "Chấm bài khoá học & Speaking" grader (teacherReview.highlights,
 * usually pasted back from an outside AI). The quote is looked up in the
 * transcript loosely (case, punctuation and curly apostrophes ignored, whole
 * words only), each quote marks its first free occurrence, and quotes that
 * can't be found are still listed under the transcript.
 *
 * Used by speaking.js (Lịch sử modal) and shared/course-engine.js (course
 * Lịch sử). The admin app has the same matcher as an ES module:
 * admin-src/src/utils/speechMarks.js — keep findSpans() in step.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpeechMarks = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var WORD = /[\p{L}\p{N}']+/gu;
  var LETTER = /[\p{L}\p{N}]/u;

  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function norm(s) { return String(s == null ? '' : s).replace(/[‘’ʼ`]/g, "'"); }

  // → [{ start, end, idx }] sorted, non-overlapping; idx = index in highlights.
  function findSpans(text, highlights) {
    var t = norm(text);
    var spans = [];
    (highlights || []).forEach(function (h, idx) {
      var words = norm(h && h.quote).match(WORD);
      if (!words || !words.length) return;
      var re = new RegExp(words.map(reEsc).join("[^\\p{L}\\p{N}']+"), 'giu');
      var m;
      while ((m = re.exec(t))) {
        var s = m.index, e = s + m[0].length;
        if (!m[0].length) { re.lastIndex++; continue; }
        if ((s > 0 && LETTER.test(t[s - 1])) || (e < t.length && LETTER.test(t[e]))) continue;
        if (spans.some(function (o) { return s < o.end && e > o.start; })) continue;
        spans.push({ start: s, end: e, idx: idx });
        break;
      }
    });
    return spans.sort(function (a, b) { return a.start - b.start; });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var CSS = [
    '.sm-mark{color:inherit;border-radius:4px;padding:0 2px;cursor:help;-webkit-box-decoration-break:clone;box-decoration-break:clone}',
    '.sm-error{background:rgba(239,68,68,.2);border-bottom:2px solid #ef4444}',
    '.sm-unnatural{background:rgba(245,158,11,.22);border-bottom:2px dashed #f59e0b}',
    '[data-theme="dark"] .sm-error{background:rgba(239,68,68,.32)}[data-theme="dark"] .sm-unnatural{background:rgba(245,158,11,.3)}',
    '.sm-num{font-size:10px;font-weight:800;vertical-align:super;margin-left:1px;opacity:.75}',
    '.sm-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11.5px;color:var(--text3,#9ca3af);margin:10px 0 8px}',
    '.sm-legend i{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin-right:4px}',
    '.sm-list{display:flex;flex-direction:column;gap:8px;margin-top:10px}',
    '.sm-item{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--border,#e5e7eb);border-left-width:4px;border-radius:10px;padding:8px 10px;background:var(--surface,transparent);font-size:13px;line-height:1.55}',
    '.sm-item.error{border-left-color:#ef4444}.sm-item.unnatural{border-left-color:#f59e0b}',
    '.sm-n{flex:0 0 auto;width:20px;height:20px;border-radius:50%;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;color:#fff}',
    '.sm-item.error .sm-n{background:#ef4444}.sm-item.unnatural .sm-n{background:#f59e0b}',
    '.sm-q{text-decoration:line-through;text-decoration-color:rgba(239,68,68,.7);opacity:.85}',
    '.sm-item.unnatural .sm-q{text-decoration:none;font-style:italic}',
    '.sm-fix{font-weight:700;color:#16a34a}',
    '.sm-tag{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.03em;border-radius:999px;padding:1px 7px;margin-left:6px;white-space:nowrap}',
    '.sm-item.error .sm-tag{background:rgba(239,68,68,.13);color:#dc2626}.sm-item.unnatural .sm-tag{background:rgba(245,158,11,.16);color:#b45309}',
    '.sm-note{color:var(--text2,#6b7280);font-size:12.5px;margin-top:2px}',
  ].join('');

  function ensureCss() {
    if (typeof document === 'undefined' || document.getElementById('speech-marks-css')) return;
    var st = document.createElement('style');
    st.id = 'speech-marks-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function typeOf(h) { return h && h.type === 'unnatural' ? 'unnatural' : 'error'; }
  function tip(h) {
    return (typeOf(h) === 'error' ? 'Lỗi' : 'Chưa tự nhiên') + (h.fix ? ' → ' + h.fix : '') + (h.note ? ' — ' + h.note : '');
  }

  // Escaped HTML of `text` with every found quote wrapped in <mark>.
  function markHtml(text, highlights) {
    ensureCss();
    var src = String(text == null ? '' : text);
    var spans = findSpans(src, highlights);
    var out = '', pos = 0;
    spans.forEach(function (sp) {
      var h = highlights[sp.idx];
      out += esc(src.slice(pos, sp.start)) +
        '<mark class="sm-mark sm-' + typeOf(h) + '" title="' + esc(tip(h)) + '">' + esc(src.slice(sp.start, sp.end)) +
        '<span class="sm-num">' + (sp.idx + 1) + '</span></mark>';
      pos = sp.end;
    });
    return out + esc(src.slice(pos));
  }

  function legendHtml(highlights) {
    var hs = highlights || [];
    var nErr = hs.filter(function (h) { return typeOf(h) === 'error'; }).length;
    var nUn = hs.length - nErr;
    return '<div class="sm-legend">' +
      (nErr ? '<span><i style="background:rgba(239,68,68,.35)"></i>Lỗi sai (' + nErr + ')</span>' : '') +
      (nUn ? '<span><i style="background:rgba(245,158,11,.4)"></i>Chưa tự nhiên (' + nUn + ')</span>' : '') +
      '<span>Rê chuột / chạm vào chỗ tô màu để xem cách sửa</span></div>';
  }

  // Numbered list: quote → fix + note.
  function listHtml(highlights) {
    ensureCss();
    var hs = highlights || [];
    if (!hs.length) return '';
    return '<div class="sm-list">' + hs.map(function (h, i) {
      var t = typeOf(h);
      return '<div class="sm-item ' + t + '"><span class="sm-n">' + (i + 1) + '</span><div>' +
        '<span class="sm-q">' + esc(h.quote) + '</span>' + (h.fix ? ' → <span class="sm-fix">' + esc(h.fix) + '</span>' : '') +
        '<span class="sm-tag">' + (t === 'error' ? 'Lỗi' : 'Chưa tự nhiên') + '</span>' +
        (h.note ? '<div class="sm-note">' + esc(h.note) + '</div>' : '') + '</div></div>';
    }).join('') + '</div>';
  }

  return { findSpans: findSpans, markHtml: markHtml, listHtml: listHtml, legendHtml: legendHtml, ensureCss: ensureCss };
});
