import { segments } from '../utils/speechMarks';

// Teacher highlights on a student's answer (teacherReview.highlights):
// 🔴 error = wrong grammar/word, 🟡 unnatural = not how a fluent speaker
// says it. Styles: .sm-* in admin.css; the student pages render the same
// marks with frontend/js/shared/speech-marks.js.

const kind = (h) => (h?.type === 'unnatural' ? 'unnatural' : 'error');
const tip = (h) => `${kind(h) === 'error' ? 'Lỗi' : 'Chưa tự nhiên'}${h.fix ? ` → ${h.fix}` : ''}${h.note ? ` — ${h.note}` : ''}`;

export function MarkedText({ text, highlights, className = 'sm-text' }) {
  const hs = highlights || [];
  return (
    <div className={className}>
      {hs.length ? segments(text, hs).map((s, i) => (s.idx == null ? s.text : (
        <mark key={i} className={`sm-mark sm-${kind(hs[s.idx])}`} title={tip(hs[s.idx])}>
          {s.text}<sup className="sm-num">{s.idx + 1}</sup>
        </mark>
      ))) : text}
    </div>
  );
}

export function MarkLegend({ highlights, hint = 'Rê chuột vào chỗ tô màu để xem cách sửa' }) {
  const hs = highlights || [];
  if (!hs.length) return null;
  const nErr = hs.filter(h => kind(h) === 'error').length;
  return (
    <div className="sm-legend">
      {nErr > 0 && <span><i className="sm-dot error" />Lỗi sai ({nErr})</span>}
      {hs.length - nErr > 0 && <span><i className="sm-dot unnatural" />Chưa tự nhiên ({hs.length - nErr})</span>}
      {hint && <span className="sm-legend-hint">{hint}</span>}
    </div>
  );
}

// Numbered list (quote → fix + note). `onRemove(i)` adds a ✕ per row,
// `missing` = indexes not found in the transcript (flagged).
export function MarkList({ highlights, onRemove, onToggleType, missing = [] }) {
  const hs = highlights || [];
  if (!hs.length) return null;
  const miss = new Set(missing);
  return (
    <ol className="sm-list">
      {hs.map((h, i) => (
        <li key={i} className={`sm-item ${kind(h)}`}>
          <span className="sm-n">{i + 1}</span>
          <div className="sm-body">
            <div>
              <span className="sm-q">{h.quote}</span>
              {h.fix && <> <span className="sm-arrow">→</span> <span className="sm-fix">{h.fix}</span></>}
              {onToggleType
                ? <button type="button" className="sm-tag sm-tag-btn" onClick={() => onToggleType(i)} title="Đổi loại">{kind(h) === 'error' ? 'Lỗi' : 'Chưa tự nhiên'} ⇄</button>
                : <span className="sm-tag">{kind(h) === 'error' ? 'Lỗi' : 'Chưa tự nhiên'}</span>}
              {miss.has(i) && <span className="sm-miss" title="Không tìm thấy cụm này trong transcript — học sinh vẫn thấy trong danh sách, chỉ không tô màu được">không khớp transcript</span>}
            </div>
            {h.note && <div className="sm-note">{h.note}</div>}
          </div>
          {onRemove && <button type="button" className="sm-x" onClick={() => onRemove(i)} aria-label={`Bỏ đánh dấu ${i + 1}`} title="Bỏ đánh dấu này">✕</button>}
        </li>
      ))}
    </ol>
  );
}
