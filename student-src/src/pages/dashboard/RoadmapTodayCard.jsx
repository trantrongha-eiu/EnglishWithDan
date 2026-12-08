import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';

// 🗺️ "Lộ trình hôm nay" on the vocab home — today's blocks of the student's
// own roadmap (GET /api/roadmap/today) in one line each, or the invitation
// to build one. The full week lives on /app/lo-trinh.

const ICON = { reading: '📖', listening: '🎧', writing: '✍️', speaking: '🗣️', vocabulary: '📚', grammar: '🧩' };
const LABEL = { reading: 'Reading', listening: 'Listening', writing: 'Writing', speaking: 'Speaking', vocabulary: 'Từ vựng', grammar: 'Ngữ pháp' };

export default function RoadmapTodayCard() {
  const [today, setToday] = useState(null);
  // staff don't sit the exam (same rule as js/learning-popups.js)
  const [staff] = useState(() => ['admin', 'teacher'].includes(window.AuthService?.getUser?.()?.role));
  useEffect(() => {
    if (staff) return undefined;
    let alive = true;
    apiFetch('/roadmap/today').then((d) => { if (alive) setToday(d); }).catch(() => {});
    return () => { alive = false; };
  }, [staff]);
  if (!today) return null;

  if (!today.setupDone) {
    return (
      <a className="rmt-card rmt-invite" href="/app/lo-trinh">
        <span className="rmt-ico">🗺️</span>
        <span className="rmt-body">
          <b>Lập lộ trình học của riêng bạn</b>
          <span>Chọn ngày rảnh và mức ưu tiên cho 4 kỹ năng + từ vựng + ngữ pháp — Dan xếp lịch tuần, bạn chỉnh theo ý mình.</span>
        </span>
        <span className="rmt-go">Bắt đầu →</span>
      </a>
    );
  }

  const items = [...(today.fixed || []), ...(today.blocks || [])];
  const done = items.filter((b) => b.status === 'done').length;
  return (
    <section className="rmt-card" aria-label="Lộ trình hôm nay">
      <div className="rmt-head">
        <b>🗺️ Lộ trình hôm nay</b>
        <span className="rmt-count">{items.length ? `${done}/${items.length} buổi xong` : 'Hôm nay nghỉ'}</span>
        <a className="rmt-all" href="/app/lo-trinh">Xem cả tuần →</a>
      </div>
      {items.length > 0 && (
        <div className="rmt-list">
          {items.map((b) => (
            <a key={b.id} className={`rmt-item${b.status === 'done' ? ' is-done' : ''}`} href={b.status === 'done' ? '/app/lo-trinh' : (b.href || '/app/lo-trinh')}>
              <span>{b.status === 'done' ? '✅' : ICON[b.category] || '•'}</span>
              <span className="rmt-item-text">{b.title || `${LABEL[b.category] || b.category}${b.minutes ? ` · ${b.minutes}′` : ''}`}</span>
              {b.trackLabel && <small>{b.trackLabel}</small>}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
