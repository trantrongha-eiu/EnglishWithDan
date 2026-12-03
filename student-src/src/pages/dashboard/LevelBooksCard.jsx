import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import LevelBadge from '../../components/LevelBadge';
import { hasPremiumAccess } from '../../utils/plan';
import { openUpgrade } from '../../utils/shell';
import { dailyApi, whenText } from '../../utils/vocabDaily';

// Vocab home — the site's ONE vocab reminder (no nav.js popups / floating
// cards since 2026-12-03). Class assigned a book (backend
// services/vocabDailyService.js): "📅 Học từ vựng hôm nay" with sessions
// done x/2, golden-time words due and the lock notice. Otherwise (self-study):
// a neutral "📘 Học từ vựng tự do" way in — nothing owed, no count.
export default function LevelBooksCard({ books }) {
  const navigate = useNavigate();
  const [st, setSt] = useState(null);
  const premium = hasPremiumAccess();
  const levels = (books || []).filter(b => b.levelBook);

  useEffect(() => {
    if (!premium) return undefined;
    let alive = true;
    dailyApi.status().then(r => { if (alive) setSt(r); }).catch(() => {});
    return () => { alive = false; };
  }, [premium, books]);

  if (!levels.length) return null;
  const go = () => {
    if (!premium) { openUpgrade(); return; }
    navigate('/vocab-daily');
  };

  // Loading, Premium-locked, or no class assigned a book: a plain way in —
  // no x/2 count, nothing owed. The daily routine (and its lock) is only for
  // students whose class assigned a book.
  if (!st || !st.assigned?.fromClass) {
    return (
      <section className="level-home is-free" id="level-books-card">
        <div className="level-home-head">
          <span className="level-home-title">📘 Học từ vựng tự do</span>
          <span className="level-home-sub">
            Không bắt buộc — học sổ IELTS bao nhiêu tùy bạn, hệ thống tự nhắc ôn đúng “giờ vàng”.
            {st?.assigned?.name
              ? <> Sổ gợi ý{st.assigned.targetBand ? ` cho mục tiêu band ${st.assigned.targetBand}` : ''}: <b>{st.assigned.name}</b>.</>
              : null}
          </span>
        </div>
        <button type="button" className="btn btn-primary" onClick={go}><i className="fas fa-play" /> Vào học</button>
      </section>
    );
  }

  const { assigned, today, books: stats, carryCount } = st;
  const mine = stats.find(b => b.key === assigned.key) || {};
  const book = levels.find(b => b.levelBook === assigned.key) || { levelBook: assigned.key, levelBadge: assigned.badge };
  const allDone = today.completed >= today.need;
  let sub;
  if (allDone) sub = `Tuyệt! Hôm nay đã xong ${today.need}/${today.need} phiên 🎉 — mai quay lại ôn tiếp nhé.`;
  else if (today.available) sub = `Đến giờ phiên ${today.completed + 1}: ôn ${carryCount} từ sai + ${mine.dueNow || 0} từ đến hạn + ${st.settings.newPerSession} từ mới.`;
  else sub = `Đã xong phiên ${today.completed}. Phiên ${today.completed + 1} mở ${whenText(today.nextSessionAt)}.`;

  return (
    <section className={`level-home${allDone ? ' is-done' : ''}`} id="level-books-card">
      <div className="level-home-head">
        <span className="level-home-title">📅 Học từ vựng hôm nay · {Math.min(today.completed, today.need)}/{today.need} phiên</span>
        <span className="level-home-sub">{sub}</span>
        {today.locked && <span className="level-home-sub" style={{ color: '#b91c1c', fontWeight: 700 }}><i className="fas fa-lock" /> Reading, Listening, Writing, Speaking, Mock Test đang khóa đến khi học xong phiên.</span>}
      </div>
      <div className="level-home-row">
        <button type="button" className={`level-home-item lvl-${assigned.key}`} onClick={go}>
          <LevelBadge book={book} size="lg" />
          <span className="level-home-body">
            <span className="level-home-name">{assigned.name}<span className="level-home-done" style={{ color: 'var(--text2)', background: 'var(--surface2)' }}>{`lớp ${assigned.className}`}</span></span>
            <span className="level-home-meta">⏰ Giờ vàng: <b>{mine.dueToday || 0}</b> từ đến hạn hôm nay · <b>{carryCount}</b> từ sai phiên trước</span>
            <span className="level-home-meta">{mine.started || 0}/{mine.total || 0} từ đã học · L5 thuộc kỹ: <b>{(mine.byLevel || [])[4] || 0}</b></span>
          </span>
          <span className="level-home-go"><i className="fas fa-play" /> {allDone ? 'Xem' : 'Học'}</span>
        </button>
      </div>
    </section>
  );
}
