import { useState } from 'react';
import { useApi } from '../../hooks/useApi';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { addDays, fmtDM } from '../../components/roadmap/roadmapUtils';

// Chi tiết học sinh › 📊 Báo cáo tuần — the text the student (Hộp thư) and
// their phụ huynh (parent page + email) get every Sunday 19:00
// (backend services/weeklyReportService.js), for this or any past week.
// GET /admin/users/:id/weekly-report?week=YYYY-MM-DD

export default function StudentWeeklyReportTab({ id }) {
  const [week, setWeek] = useState(null);
  const [forParent, setForParent] = useState(false);
  const { data, error, loading, reload } = useApi(`/admin/users/${id}/weekly-report${week ? `?week=${week}` : ''}`);
  if (loading && !data) return <Skeleton height={200} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const r = data.report;
  const thisWeek = !week;
  const copy = () => navigator.clipboard?.writeText(`${data.subject}\n\n${forParent ? data.parentText : data.text}`);

  return (
    <div className="panel" style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Tuần trước" onClick={() => setWeek(addDays(r.weekStart, -7))}>‹</button>
        <b>Tuần {fmtDM(r.weekStart)} – {fmtDM(r.weekEnd)}</b>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Tuần sau" disabled={thisWeek}
          onClick={() => { const n = addDays(r.weekStart, 7); setWeek(data.currentWeek && n >= data.currentWeek ? null : n); }}>›</button>
        {!thisWeek && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWeek(null)}>Tuần này</button>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button type="button" className={`btn btn-sm ${!forParent ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setForParent(false)}>Bản cho học sinh</button>
          <button type="button" className={`btn btn-sm ${forParent ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setForParent(true)}>Bản cho phụ huynh</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copy} title="Chép để gửi qua Zalo…">📋 Chép</button>
        </span>
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
        {thisWeek ? 'Tuần đang chạy — số liệu tính tới lúc này; bản chính thức tự gửi tối Chủ nhật 19:00.' : 'Số liệu tính lại từ lịch sử luyện tập (lịch sử giữ 3 tháng).'}
      </div>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>{data.subject}</div>
      <pre className="weekly-report-text">{forParent ? data.parentText : data.text}</pre>
    </div>
  );
}
