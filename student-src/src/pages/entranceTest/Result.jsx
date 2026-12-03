import { useEffect, useRef } from 'react';
import { SECTION_ICON, SECTION_LABEL } from './controller';

const bandLabel = (b) => (b == null ? 'Đang chờ chấm' : Number(b).toFixed(1));
const fmtDuration = (sec) => {
  const m = Math.floor((sec || 0) / 60), s = (sec || 0) % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
};

function LevelBadge({ level }) {
  const cls = level === 'Strong' ? 'et-badge-green' : level === 'Developing' ? 'et-badge-amber' : 'et-badge-red';
  const label = level === 'Strong' ? 'Tốt' : level === 'Developing' ? 'Đang phát triển' : 'Cần cải thiện';
  return <span className={`et-badge ${cls}`}>{label}</span>;
}

// Lulu (shared/playful.js) under the overall band: decorative, skipped when
// the mascot isn't loaded. React never renders children into this host.
function Lulu({ opts }) {
  const ref = useRef(null);
  const key = JSON.stringify(opts);
  useEffect(() => {
    if (ref.current && window.Mascot && window.Mascot.react) window.Mascot.react(ref.current, JSON.parse(key));
  }, [key]);
  return <div id="et-lulu" ref={ref}></div>;
}

function ResultBody({ r }) {
  if (r.status === 'abandoned') {
    return (
      <>
        <div className="et-warning et-warning-big">
          <i className="fas fa-door-open"></i> Lượt Test đầu vào này đã bị huỷ vì bạn đóng tab / rời khỏi bài thi quá lâu,
          và không được tính kết quả. Bạn có thể bắt đầu một lượt mới.
        </div>
        <div style={{ marginTop: 'var(--space-4)' }}><a className="et-btn-secondary" href="/test-dau-vao">Quay lại trang Test đầu vào</a></div>
      </>
    );
  }
  if (r.status === 'disqualified') {
    return (
      <div className="et-warning et-warning-big">
        <i className="fas fa-ban"></i> Lượt Test đầu vào này đã bị huỷ do vi phạm giám sát nhiều lần và không được tính kết quả.
      </div>
    );
  }
  // Finished, but the teacher hasn't approved the result yet: no scores
  // (not even the auto-graded ones) until then.
  if (r.pendingReview) {
    return (
      <>
        <div className="et-overall et-overall-pending">
          <div className="et-overall-label"><i className="fas fa-hourglass-half"></i> Đã nộp bài — đang chờ giáo viên duyệt</div>
          <div className="et-overall-sub">Bài Writing và Speaking của bạn đang được chấm. Giáo viên sẽ xem xét toàn bộ kết quả,
            sau đó bạn sẽ nhận được thông báo trong hộp thư và có thể xem kết quả chi tiết tại đây.</div>
        </div>
        <Lulu opts={{ pct: 60, mood: 'think', text: 'Lulu đang ngồi hóng kết quả cùng cậu nè… giáo viên chấm xong là báo liền nha 🍊' }} />
      </>
    );
  }

  const sections = r.sections;
  const w = sections.writing;
  const spk = sections.speaking;
  return (
    <>
      <div className="et-disclaimer"><i className="fas fa-info-circle"></i> Đây là bài đánh giá xếp lớp nội bộ của EnglishWithDan.
        Các mức band ước tính chỉ dùng để xếp lớp, <b>không phải điểm IELTS chính thức</b>.</div>
      {r.overallBand != null ? (
        <div className="et-overall"><div className="et-overall-label">Estimated Entrance Level</div><div className="et-overall-band">{bandLabel(r.overallBand)}</div></div>
      ) : (
        <div className="et-overall et-overall-pending"><div className="et-overall-label">Đang chờ chấm Writing</div><div className="et-overall-sub">Kết quả tổng sẽ hiển thị sau khi giáo viên chấm xong bài Writing.</div></div>
      )}
      <Lulu opts={r.overallBand != null
        ? { band: r.overallBand, text: 'Đây mới là điểm xuất phát thôi — Lulu sẽ đồng hành cùng cậu lên band nha! 🍊' }
        : { pct: 60, mood: 'think', text: 'Còn chờ chấm Writing nữa thôi — sắp có kết quả tổng rồi nè!' }} />
      {r.adminNote && (
        <div className="et-card" style={{ marginBottom: 'var(--space-5)' }}>
          <b><i className="fas fa-comment-dots"></i> Nhận xét của giáo viên</b>
          <div style={{ whiteSpace: 'pre-wrap', marginTop: 6, color: 'var(--text2)' }}>{r.adminNote}</div>
        </div>
      )}
      <div className="et-result-grid">
        {['grammar', 'reading', 'listening'].map((k) => {
          const s = sections[k];
          return (
            <div className="et-result-card" key={k}>
              <div className="et-result-card-head"><i className={`fas ${SECTION_ICON[k]}`}></i> {SECTION_LABEL[k]}</div>
              <div className="et-result-band">{bandLabel(s.band)}</div>
              <div className="et-result-sub">{s.correctCount} / {s.totalQuestions} đúng · {fmtDuration(r.timeUsedSec[k])}</div>
            </div>
          );
        })}
        <div className="et-result-card">
          <div className="et-result-card-head"><i className={`fas ${SECTION_ICON.writing}`}></i> Writing</div>
          <div className="et-result-band">{w.status === 'graded' ? bandLabel(w.band) : 'Chờ giáo viên chấm'}</div>
          <div className="et-result-sub">{w.wordCount} từ · {fmtDuration(r.timeUsedSec.writing)}</div>
        </div>
        {spk && (
          <div className="et-result-card">
            <div className="et-result-card-head"><i className={`fas ${SECTION_ICON.speaking}`}></i> Speaking</div>
            <div className="et-result-band">{bandLabel(spk.band)}</div>
            <div className="et-result-sub">Part 2 · {fmtDuration(spk.durationSec)} nói</div>
          </div>
        )}
      </div>
      <h3 className="et-section-heading">Điểm yếu ngữ pháp theo chủ điểm</h3>
      {(r.grammarWeaknesses || []).length ? (
        <div className="et-weak-list">
          {r.grammarWeaknesses.map((w2) => (
            <div className="et-weak-row" key={w2.topic}>
              <span>{w2.topic}</span><LevelBadge level={w2.level} />
              <span className="et-weak-pct">{w2.correct}/{w2.total} ({w2.accuracyPct}%)</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="et-muted">Chưa đủ dữ liệu để phân tích điểm yếu ngữ pháp theo chủ điểm.</div>
      )}
    </>
  );
}

export default function Result({ result }) {
  let body = null;
  if (result && result.loading) body = <div className="et-loading">Đang tải kết quả…</div>;
  else if (result && result.error) body = <div className="et-warning">{result.error}</div>;
  else if (result && result.data) body = <ResultBody r={result.data} />;
  return (
    <div id="et-result">
      <div className="et-hero pf-hero pf-hero-coral" data-mascot="excited">
        <div className="pf-hero-body"><h1>Kết quả <span className="pf-tag">Test đầu vào</span></h1></div>
      </div>
      <div className="et-card">
        <div id="et-result-body">{body}</div>
      </div>
    </div>
  );
}
