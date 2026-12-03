import { useNavigate } from 'react-router-dom';
import LevelBadge from '../../components/LevelBadge';
import { hasPremiumAccess } from '../../utils/plan';
import { openUpgrade } from '../../utils/shell';
import { LEVEL_NEW_PER_SESSION } from '../../utils/vocab';

// Vocab home: the daily reminder for IELTS 6+ / IELTS 7+ (the 2 fixed site
// word lists every student has). Per book: done today ✓ or "N từ đến hạn ôn
// + 20 từ mới", one click into today's session. Counts come with
// GET /vocabbook (dueCount / practicedToday / startedCount).
export default function LevelBooksCard({ books }) {
  const navigate = useNavigate();
  const levels = (books || []).filter(b => b.levelBook);
  if (!levels.length) return null;
  const allDone = levels.every(b => (b.practicedToday || 0) > 0 && !(b.dueCount > 0));

  function start(b) {
    if (!hasPremiumAccess()) { openUpgrade(); return; }
    navigate(`/dashboard/book/${b._id}/practice?mode=mixed`);
  }

  return (
    <section className={`level-home${allDone ? ' is-done' : ''}`} id="level-books-card">
      <div className="level-home-head">
        <span className="level-home-title">📅 Học sổ IELTS hôm nay</span>
        <span className="level-home-sub">
          {allDone
            ? 'Tuyệt! Hôm nay bạn đã học cả 2 sổ — mai quay lại ôn tiếp nhé 🎉'
            : 'Mỗi ngày một lượt — hệ thống tự chấm mức độ nhớ từng từ và nhắc ôn đúng lúc sắp quên.'}
        </span>
      </div>
      <div className="level-home-row">
        {levels.map(b => {
          const done = (b.practicedToday || 0) > 0;
          const fresh = Math.max(0, (b.totalWords || 0) - (b.startedCount || 0));
          return (
            <button type="button" key={b._id} className={`level-home-item lvl-${b.levelBook}`} onClick={() => start(b)}>
              <LevelBadge book={b} size="lg" />
              <span className="level-home-body">
                <span className="level-home-name">
                  {b.name}{done && <span className="level-home-done"><i className="fas fa-check" /> đã học hôm nay</span>}
                </span>
                <span className="level-home-meta">
                  {b.dueCount > 0 && <><b>{b.dueCount}</b> từ đến hạn ôn · </>}
                  {fresh > 0 ? <><b>{Math.min(fresh, LEVEL_NEW_PER_SESSION)}</b> từ mới</> : 'đã học hết từ mới'}
                </span>
                <span className="level-home-meta">{b.startedCount || 0}/{b.totalWords || 0} từ đã học · {b.daThucCount || 0} đã thuộc</span>
              </span>
              <span className="level-home-go"><i className="fas fa-play" /> Học</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
