import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import LevelBadge from '../../components/LevelBadge';
import LevelStack from '../../components/LevelStack';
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
  const premium = true; // vocab is free for every user (2026-12-06)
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
    const key = st?.assigned?.key;
    const stat = key ? st.books.find(b => b.key === key) : null;
    const book = key ? (levels.find(b => b.levelBook === key) || { levelBook: key, levelBadge: st.assigned.badge }) : null;
    return (
      <section className="level-home is-free" id="level-books-card">
        <div className="level-home-head">
          <span className="level-home-title">📘 Học từ vựng tự do</span>
          <span className="level-home-sub">
            Không bắt buộc — học sổ IELTS bao nhiêu tùy bạn, hệ thống tự nhắc ôn đúng “giờ vàng”.
          </span>
        </div>
        {book && stat ? (
          <div className="level-home-row">
            <button type="button" className={`level-home-item lvl-${key}`} onClick={go}>
              <LevelBadge book={book} size="lg" />
              <span className="level-home-body">
                <span className="level-home-name">
                  {st.assigned.name}
                  <span className="level-home-tag is-suggested">{st.assigned.targetBand ? `Gợi ý cho band ${st.assigned.targetBand}` : 'Gợi ý'}</span>
                </span>
                <LevelStack byLevel={stat.byLevel} total={stat.total} />
                <span className="level-home-meta"><b>{stat.started || 0}</b>/{stat.total || 0} từ đã học{stat.dueNow ? <> · ⏰ <b>{stat.dueNow}</b> từ cần ôn ngay</> : null}</span>
              </span>
              <span className="level-home-go"><i className="fas fa-play" /> Học</span>
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-primary" onClick={go}><i className="fas fa-play" /> Vào học</button>
        )}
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
  else sub = today.completed
    ? `Đã xong phiên ${today.completed}. Phiên ${today.completed + 1} mở ${whenText(today.nextSessionAt)}.`
    : `Phiên 1 mở ${whenText(today.nextSessionAt)}.`;

  return (
    <section className={`level-home${allDone ? ' is-done' : ''}${today.locked ? ' is-locked' : ''}`} id="level-books-card">
      <div className="level-home-head">
        <span className="level-home-title">
          📅 Học từ vựng hôm nay
          <span className="level-home-sessions">
            {Array.from({ length: today.need }, (_, i) => (
              <span key={i} className={i < today.completed ? 'is-done' : ''} title={`Phiên ${i + 1}${i < today.completed ? ' — xong' : ''}`}>{i < today.completed ? '✓' : i + 1}</span>
            ))}
          </span>
        </span>
        <span className="level-home-sub">{sub}</span>
        {today.locked && <span className="level-home-lock"><i className="fas fa-lock" /> Reading, Listening, Writing, Speaking, Mock Test đang khóa đến khi học xong phiên.</span>}
      </div>
      <div className="level-home-row">
        <button type="button" className={`level-home-item lvl-${assigned.key}`} onClick={go}>
          <LevelBadge book={book} size="lg" />
          <span className="level-home-body">
            <span className="level-home-name">{assigned.name}<span className="level-home-tag is-class">lớp {assigned.className}</span></span>
            <LevelStack byLevel={mine.byLevel} total={mine.total} />
            <span className="level-home-meta"><b>{mine.started || 0}</b>/{mine.total || 0} từ đã học · ⏰ <b>{mine.dueToday || 0}</b> đến hạn hôm nay · <b>{carryCount}</b> từ sai phiên trước</span>
          </span>
          <span className="level-home-go"><i className="fas fa-play" /> {allDone ? 'Xem' : 'Học'}</span>
        </button>
      </div>
    </section>
  );
}
