// "Bảng xếp hạng bài này" of one quiz lesson (Vocab Topic + Essential
// Grammar): best score first, then the fastest run that reached it.
// board = GET …/:id/leaderboard { leaderboard, total, me };
// undefined = still loading, null = could not be loaded.

const RANK_MEDAL = { 1: '🥇', 2: '🥈', 3: '🥉' };
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

function Row({ r, isMe }) {
  const medal = RANK_MEDAL[r.rank];
  return (
    <div className={`dan-lb-row${isMe ? ' is-me' : ' dan-lb-clickable'}`} onClick={isMe ? undefined : () => window.openPeerProfile?.(r.userId)}>
      <span className={`dan-lb-rank${medal ? ` top${r.rank}` : ''}`}>{medal || r.rank}</span>
      {r.avatar
        ? <img className="dan-lb-avatar" src={r.avatar} alt="" />
        : <span className="dan-lb-avatar-placeholder">{(r.name || '?')[0].toUpperCase()}</span>}
      <span className="dan-lb-name">{r.name}{isMe ? ' (Bạn)' : ''}</span>
      <span className="dan-lb-quiz-score">
        {r.bestScore}% <span className="dan-lb-quiz-time">· {r.bestTime != null ? <><i className="fas fa-stopwatch" /> {mmss(r.bestTime)}</> : '--:--'} · {r.attemptCount} lần</span>
      </span>
    </div>
  );
}

export default function QuizBoard({ board }) {
  const rows = board?.leaderboard || [];
  const me = board?.me || null;
  const inList = !!me && rows.some((r) => String(r.userId) === String(me.userId));
  return (
    <div className="quiz-board" style={{ marginBottom: 20 }}>
      <div className="dan-lb-title"><i className="fas fa-trophy" /> Bảng xếp hạng bài này{me ? ` — bạn hạng ${me.rank}/${board.total}` : ''}</div>
      <div className="dan-lb-list">
        {board === undefined && <div className="dan-lb-empty">Đang tải...</div>}
        {board === null && <div className="dan-lb-empty">Không tải được bảng xếp hạng.</div>}
        {board && !rows.length && <div className="dan-lb-empty">Chưa có ai làm quiz này — hãy là người đầu tiên!</div>}
        {rows.map((r) => <Row key={r.userId} r={r} isMe={!!me && String(r.userId) === String(me.userId)} />)}
        {me && !inList && <Row r={me} isMe />}
      </div>
      {rows.length > 0 && <div className="dan-lb-quiz-time" style={{ marginTop: 6 }}>Xếp theo điểm cao nhất, bằng điểm thì ai làm nhanh hơn đứng trên.</div>}
    </div>
  );
}
