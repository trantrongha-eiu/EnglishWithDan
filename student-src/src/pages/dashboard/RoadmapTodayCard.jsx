import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';

// 🗺️ "Lộ trình hôm nay" on the vocab home — today's blocks of the student's
// own roadmap (GET /api/roadmap/today) in one line each, or the invitation
// to build one. The full week lives on /app/lo-trinh.
// 2026-12-12: each block shows today's concrete suggestion (weakest type /
// criterion), and this week's missed blocks are offered as "học bù".

const ICON = { reading: '📖', listening: '🎧', writing: '✍️', speaking: '🗣️', vocabulary: '📚', grammar: '🧩' };
const DAY = { mon: 'Thứ 2', tue: 'Thứ 3', wed: 'Thứ 4', thu: 'Thứ 5', fri: 'Thứ 6', sat: 'Thứ 7', sun: 'Chủ nhật' };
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
          <b>🔒 Lập lộ trình học để mở các trang luyện tập</b>
          <span>Bắt buộc, chỉ 1–2 phút: chọn mục tiêu, ngày rảnh và mức ưu tiên cho 4 kỹ năng + từ vựng + ngữ pháp — Dan xếp lịch tuần và nhắc bạn học mỗi ngày.</span>
        </span>
        <span className="rmt-go">Bắt đầu →</span>
      </a>
    );
  }

  const items = [...(today.fixed || []), ...(today.blocks || [])];
  const done = items.filter((b) => b.status === 'done').length;
  const makeUp = today.makeUp || [];
  // rest day with nothing owed: the card stays quiet
  if (!items.length && !makeUp.length) {
    return (
      <section className="rmt-card" aria-label="Lộ trình hôm nay">
        <div className="rmt-head">
          <b>🗺️ Lộ trình hôm nay</b>
          <span className="rmt-count">Hôm nay nghỉ{today.week?.blocks ? ` · tuần này ${today.week.done}/${today.week.blocks} buổi xong` : ''}</span>
          <a className="rmt-all" href="/app/lo-trinh">Xem cả tuần →</a>
        </div>
      </section>
    );
  }
  return (
    <section className="rmt-card" aria-label="Lộ trình hôm nay">
      <div className="rmt-head">
        <b>🗺️ Lộ trình hôm nay</b>
        <span className="rmt-count">{items.length ? `${done}/${items.length} buổi xong` : 'Hôm nay nghỉ'}</span>
        {today.examPast && <a className="rmt-warn" href="/app/lo-trinh">📅 Ngày thi đã qua — cập nhật</a>}
        <a className="rmt-all" href="/app/lo-trinh">Xem cả tuần →</a>
      </div>
      {items.length > 0 && (
        <div className="rmt-list">
          {items.map((b) => (
            <a key={b.id} className={`rmt-item${b.status === 'done' ? ' is-done' : ''}`} href={b.status === 'done' ? '/app/lo-trinh' : (b.href || '/app/lo-trinh')}>
              <span>{b.status === 'done' ? '✅' : ICON[b.category] || '•'}</span>
              <span className="rmt-item-text">{b.title || `${LABEL[b.category] || b.category}${b.minutes ? ` · ${b.minutes}′` : ''}`}</span>
              {(b.suggestion && b.status !== 'done') ? <small>💡 {b.suggestion}</small> : (b.trackLabel && <small>{b.trackLabel}</small>)}
            </a>
          ))}
        </div>
      )}
      {makeUp.length > 0 && (
        <div className="rmt-makeup">
          <span className="rmt-makeup-label">↺ Học bù buổi lỡ:</span>
          {makeUp.map((b) => (
            <a key={`mu-${b.id}`} className="rmt-item is-missed" href={b.href || '/app/lo-trinh'}>
              <span>{ICON[b.category] || '•'}</span>
              <span className="rmt-item-text">{LABEL[b.category] || b.category}{b.minutes ? ` · ${b.minutes}′` : ''}</span>
              <small>{DAY[b.day] || ''}</small>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
