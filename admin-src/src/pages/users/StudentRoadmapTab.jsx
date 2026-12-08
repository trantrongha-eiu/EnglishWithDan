import { useState } from 'react';
import { useApi } from '../../hooks/useApi';
import { ErrorState, EmptyState, Skeleton } from '../../components/ui/States';
import { WeekColumns, ReviewPanel } from '../../components/roadmap/roadmapUi';
import { addDays, catOf, fmtDM, minutesLabel } from '../../components/roadmap/roadmapUtils';

// Chi tiết học sinh › 🗺️ Lộ trình — the student's own /app/lo-trinh, read
// only: goal, priorities (own vs automatic), the week with done / missed,
// and that week's 📊 review. GET /admin/users/:id/roadmap?week=

export default function StudentRoadmapTab({ id }) {
  const [week, setWeek] = useState(null);
  const { data, error, loading, reload } = useApi(`/admin/users/${id}/roadmap${week ? `?week=${week}` : ''}`);
  if (loading && !data) return <Skeleton height={200} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const { roadmap, goal, auto, options, review } = data;
  const w = data.week;
  if (!roadmap.setupDone) {
    return <EmptyState icon="🗺️" title="Học sinh chưa lập lộ trình">Lộ trình do học sinh tự lập ở trang Lộ trình của tôi (/app/lo-trinh). Giáo viên có thể soạn lịch mẫu cho cả lớp ở trang Lớp › Lộ trình mẫu.</EmptyState>;
  }
  const isThisWeek = w.today >= w.weekStart && w.today <= w.weekEnd;
  const weekly = roadmap.blocks.reduce((s, b) => s + b.minutes, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel" style={{ padding: 16 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          {goal?.targetBand != null && <span className="badge badge-purple">🎯 Mục tiêu {Number(goal.targetBand).toFixed(1)}</span>}
          {goal?.examDate && <span className="badge badge-gray">📅 Thi {fmtDM(String(goal.examDate).slice(0, 10))}{goal.daysRemaining != null && !goal.isPastExamDate ? ` · còn ${goal.daysRemaining} ngày` : ''}</span>}
          <span className="badge badge-blue">⏱️ {roadmap.blocks.length} buổi · {minutesLabel(weekly)}/tuần</span>
          {roadmap.fromTemplate && <span className="badge badge-green">📌 Từ lịch mẫu của lớp</span>}
          {roadmap.updatedAt && <span className="muted">Sửa lần cuối {new Date(roadmap.updatedAt).toLocaleDateString('vi-VN')}</span>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8, marginTop: 12 }}>
          {options.categories.map((c) => {
            const own = roadmap.weights[c.key];
            const a = auto[c.key];
            return (
              <div key={c.key} style={{ fontSize: 12.5, borderLeft: `4px solid ${c.color}`, paddingLeft: 8 }} title={a?.reason || ''}>
                <b>{c.icon} {c.label}</b>: {own != null ? <>ưu tiên <b>{own}</b> (tự đặt)</> : <>tự động <b>{a?.score ?? '–'}</b></>}
                {own === 0 && <span className="badge badge-gray" style={{ marginLeft: 4 }}>bỏ qua</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="panel" style={{ padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Tuần trước" onClick={() => setWeek(addDays(w.weekStart, -7))}>‹</button>
          <b>Tuần {fmtDM(w.weekStart)} – {fmtDM(w.weekEnd)}</b>
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Tuần sau" onClick={() => setWeek(addDays(w.weekStart, 7))}>›</button>
          {!isThisWeek && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWeek(null)}>Tuần này</button>}
          <span className="muted" style={{ marginLeft: 'auto', fontSize: 13 }}>
            {w.summary.done}/{w.summary.blocks} buổi xong · {minutesLabel(w.summary.doneMinutes)}/{minutesLabel(w.summary.plannedMinutes)}
            {w.summary.missed > 0 && <> · <span style={{ color: 'var(--red)' }}>{w.summary.missed} buổi lỡ</span></>}
          </span>
        </div>
        <WeekColumns week={w} options={options} />
        {w.skipped?.length > 0 && (
          <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
            Bỏ trong tuần này: {w.skipped.map((b) => `${catOf(options, b.category).label} ${minutesLabel(b.minutes)} (${fmtDM(b.date)})`).join(', ')}
          </div>
        )}
      </div>

      {review && <ReviewPanel review={review} />}
    </div>
  );
}
