// 🗺️ Lộ trình (student /app/lo-trinh) — read-only pieces staff see:
// Chi tiết học sinh › Lộ trình (GET /admin/users/:id/roadmap) and the class
// "Lộ trình mẫu" tab (GET /roadmap/class/:classId/…). Categories / tracks /
// days come from the API's `options` (backend/constants/roadmap.js).

import { DAY_SHORT, catOf, fmtDM, minutesLabel } from './roadmapUtils';

const STATUS = {
  done: { label: 'Xong', cls: 'badge-green' },
  missed: { label: 'Lỡ', cls: 'badge-red' },
  todo: { label: 'Chưa học', cls: 'badge-gray' },
};

// One week, 7 columns (wraps on narrow screens), every block with its status
export function WeekColumns({ week, options }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
      {week.days.map((d) => (
        <div key={d.date} className="panel" style={{ padding: 10, borderColor: d.isToday ? 'var(--blue)' : undefined }}>
          <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>
            {DAY_SHORT[d.day]} <span className="muted" style={{ fontWeight: 500 }}>{fmtDM(d.date)}</span>
            {d.isToday && <span className="badge badge-blue" style={{ marginLeft: 6 }}>Hôm nay</span>}
          </div>
          {!d.blocks.length && !d.fixed?.length && <div className="muted" style={{ fontSize: 12 }}>Nghỉ</div>}
          {d.blocks.map((b) => {
            const c = catOf(options, b.category);
            const st = STATUS[b.status] || STATUS.todo;
            return (
              <div key={b.id} style={{ borderLeft: `4px solid ${c.color}`, padding: '4px 8px', marginBottom: 6, background: 'var(--bg2, rgba(0,0,0,.02))', borderRadius: 6 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>{c.icon} {c.label} · {minutesLabel(b.minutes)}</div>
                {b.trackLabel && <div className="muted" style={{ fontSize: 11 }}>{b.trackLabel}</div>}
                {b.note && <div style={{ fontSize: 11 }}>📝 {b.note}</div>}
                <div style={{ marginTop: 3, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <span className={`badge ${st.cls}`}>{st.label}{b.manualDone != null ? ' (tự tick)' : ''}</span>
                  {b.movedFrom && <span className="badge badge-yellow">Dời từ {DAY_SHORT[b.movedFrom]}</span>}
                </div>
              </div>
            );
          })}
          {(d.fixed || []).map((f) => (
            <div key={f.id} style={{ fontSize: 11.5, marginBottom: 4 }}>
              <span className={`badge ${(STATUS[f.status] || STATUS.todo).cls}`}>📌</span> {f.title}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// 📊 Tổng kết tuần (roadmapService.summarizeWeek)
export function ReviewPanel({ review }) {
  const s = review.summary;
  const shown = review.finished ? `${s.done}/${s.blocks}` : `${s.doneSoFar}/${s.dueSoFar}`;
  const cats = review.byCategory.filter((c) => c.plannedBlocks > 0 || c.practiced > 0);
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="panel-title" style={{ marginBottom: 10 }}>
        📊 Tổng kết tuần {fmtDM(review.weekStart)} – {fmtDM(review.weekEnd)}{review.finished ? '' : ' (đang diễn ra)'}
      </div>
      <div className="stats-row" style={{ marginBottom: 12 }}>
        <div className="stat-card green"><div className="stat-label">Buổi xong{review.finished ? '' : ' (tới hôm nay)'}</div><div className="stat-value">{shown}</div></div>
        <div className="stat-card blue"><div className="stat-label">Phút theo lịch đã xong</div><div className="stat-value">{minutesLabel(s.doneMinutes)} / {minutesLabel(s.plannedMinutes)}</div></div>
        <div className="stat-card yellow"><div className="stat-label">Ngày có luyện tập</div><div className="stat-value">{review.activeDays}/7</div></div>
        <div className="stat-card"><div className="stat-label">Online (tuần trước)</div><div className="stat-value">{minutesLabel(review.onlineMinutes)} <span className="muted" style={{ fontSize: 13 }}>({minutesLabel(review.prevOnlineMinutes)})</span></div></div>
      </div>
      {review.lines.length > 0 && (
        <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
          {review.lines.map((l, i) => <li key={i}>{l}</li>)}
        </ul>
      )}
      {cats.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
          {cats.map((c) => (
            <div key={c.key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700 }}>
                <span>{c.icon} {c.label}</span>
                <span className="muted">{c.plannedBlocks ? `${c.doneBlocks}/${c.plannedBlocks} buổi` : 'ngoài lịch'}{c.practiced ? ` · ${c.practiced} bài` : ''}</span>
              </div>
              <div className="meter"><span style={{ width: `${c.plannedBlocks ? Math.round((c.doneBlocks / c.plannedBlocks) * 100) : 100}%`, background: c.color }} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
