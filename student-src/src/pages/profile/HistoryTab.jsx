import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';
import { tryStatus, critLine, fmtSec } from '../../utils/mindsetSpeakingTry';

// Hồ sơ → Lịch sử. The server sends up to 60 attempts per skill; each table
// shows the latest few with a "Xem thêm" row.

const KEEP = 8;
const dayVN = (d) => new Date(d).toLocaleDateString('vi-VN');
const Band = ({ cls, value }) => <span className={`badge ${cls}`}>Band {value}</span>;

function HistoryCard({ id, bodyId, icon, title, head, rows, more }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? rows : rows.slice(0, KEEP);
  const hidden = rows.length - KEEP;
  return (
    <div className="card mb-16" id={id}>
      <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontWeight: 700 }}><i className={`fas ${icon}`} /> {title}</span>
        {/* The skill's full history (every row reviewable there) */}
        {more && <a href={more} className="btn btn-ghost btn-sm">Xem chi tiết <i className="fas fa-chevron-right" /></a>}
      </div>
      <div className="table-wrap">
        <table className="responsive-table">
          <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody id={bodyId}>
            {!rows.length && (
              <tr><td colSpan={head.length} style={{ textAlign: 'center', color: 'var(--text-light)', padding: 20 }}>Chưa có dữ liệu</td></tr>
            )}
            {shown.map((cells, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                {cells.map((c, j) => <td key={j}>{c}</td>)}
              </tr>
            ))}
            {hidden > 0 && (
              <tr>
                <td colSpan={head.length} style={{ textAlign: 'center', padding: 10 }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExpanded((v) => !v)}>
                    {expanded ? 'Thu gọn' : `Xem thêm ${hidden} lần`}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TONE_COLOR = { done: 'var(--success, #16a34a)', wait: 'var(--text-light)', teacher: '#b45309', bad: 'var(--danger, #dc2626)' };

// 🎤 Mindset midterm/final Speaking — every try across the tests (GET
// /api/wt1/exam-speaking/history). Bands held for the teacher stay hidden
// (tryStatus says "chờ giáo viên duyệt"). Hidden for students with no try.
function MindsetSpeakingCard({ active }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    if (!active || rows) return;
    let live = true;
    apiFetch('/wt1/exam-speaking/history').then((d) => { if (live) setRows(d.attempts || []); }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [active, rows]);
  if (!rows || !rows.length) return null;
  return (
    <HistoryCard id="mindsetSpeakingHistoryCard" bodyId="mindsetSpeakingHistory" icon="fa-microphone-alt" title="Lịch sử thi Speaking (bài thi Mindset)"
      head={['#', 'Ngày', 'Bài thi', 'Kết quả', '']}
      rows={rows.map((a) => {
        const st = tryStatus(a);
        const crit = critLine(a);
        const note = a.review && a.review.note;
        return [
          <span key="d">{dayVN(a.createdAt)}{a.duration > 0 && <><br /><small style={{ color: 'var(--text-light)' }}>{fmtSec(Math.round(a.duration))} nói</small></>}</span>,
          <span key="t" style={{ fontWeight: 600 }}>{a.lesson.title}</span>,
          <div key="r" data-testid="mxs-history-result">
            <div style={{ fontWeight: 600, color: TONE_COLOR[st.tone] }}>{st.label}</div>
            {crit && <div style={{ fontSize: '.85em', color: 'var(--text-light)' }}>{crit}</div>}
            {note && <div style={{ fontSize: '.88em', marginTop: 4, whiteSpace: 'pre-line' }}>💬 <b>{a.review.reviewerName || 'Giáo viên'}:</b> {note}</div>}
          </div>,
          <span key="a" style={{ display: 'inline-flex', flexDirection: 'column', gap: 4 }}>
            <a className="btn btn-ghost btn-sm" href={`/app/mindset-exam?lesson=${encodeURIComponent(a.lesson.code)}`}>Xem bài thi</a>
            <a className="btn btn-ghost btn-sm" href={`/app/speaking?mindsetExam=${encodeURIComponent(a.lesson.code)}`}>🔁 Thi lại</a>
          </span>,
        ];
      })} />
  );
}

export default function HistoryTab({ active, stats }) {
  const list = (k) => stats?.[k].history || [];
  const words = (n) => (n != null ? `${n} từ` : '-');
  return (
    <div className={`tab-content${active ? ' active' : ''}`} id="tab-history">
      <HistoryCard id="readingHistoryCard" bodyId="readingHistory" icon="fa-book-open" title="Lịch sử Reading" more="/app/reading?history=1"
        head={['#', 'Ngày', 'Band Score']}
        rows={list('reading').map((a) => [dayVN(a.createdAt), <Band key="b" cls="badge-primary" value={a.bandScore} />])} />
      <HistoryCard id="listeningHistoryCard" bodyId="listeningHistory" icon="fa-headphones" title="Lịch sử Listening" more="/app/listening?history=1"
        head={['#', 'Ngày', 'Band Score']}
        rows={list('listening').map((a) => [dayVN(a.createdAt), <Band key="b" cls="badge-success" value={a.bandScore} />])} />
      <HistoryCard id="writingHistoryCard" bodyId="writingHistory" icon="fa-pen" title="Lịch sử Writing" more="/app/writing?history=1"
        head={['#', 'Ngày', 'Task 1 (số từ)', 'Task 2 (số từ)', 'Band']}
        rows={list('writing').map((a) => [
          dayVN(a.createdAt), words(a.wordCount1), words(a.wordCount2),
          a.grading?.overallBand != null
            ? <Band key="b" cls="badge-primary" value={a.grading.overallBand} />
            : <span key="b" style={{ color: 'var(--text-light)' }}>Chờ chấm</span>,
        ])} />
      <HistoryCard id="speakingHistoryCard" bodyId="speakingHistory" icon="fa-microphone" title="Lịch sử Speaking" more="/app/speaking?tab=history"
        head={['#', 'Ngày', 'Band Score (AI)']}
        rows={list('speaking').map((a) => [
          dayVN(a.createdAt),
          a.aiFeedback?.overallBand ? <Band key="b" cls="badge-warning" value={a.aiFeedback.overallBand} /> : '-',
        ])} />
      <MindsetSpeakingCard active={active} />

      <a href="/app/review-history" className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 18px', textDecoration: 'none', color: 'inherit' }}>
        <span style={{ fontWeight: 700 }}><i className="fas fa-clipboard-check" /> My Mistakes — Lịch sử Review lỗi sai</span>
        <i className="fas fa-chevron-right" style={{ color: 'var(--text-light)' }} />
      </a>
    </div>
  );
}
