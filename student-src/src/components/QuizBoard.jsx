// "Bảng xếp hạng bài này" of one quiz lesson (Vocab Topic + Essential
// Grammar): best score first, then the fastest run that reached it.
// board = GET …/:id/leaderboard { leaderboard, total, me, classes };
// classes = the same board inside each of my classes given this lesson as
// homework: one tab each, opened first, then "Tất cả".
// undefined = still loading, null = could not be loaded.

import { useState } from 'react';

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

export default function QuizBoard({ board: data }) {
  const [picked, setPicked] = useState(null); // classId | 'all' | null = not chosen
  const classes = data?.classes || [];
  const cls = picked === 'all' ? null : classes.find((c) => String(c.classId) === picked) || classes[0] || null;
  const board = cls || data;
  const rows = board?.leaderboard || [];
  const me = board?.me || null;
  const inList = !!me && rows.some((r) => String(r.userId) === String(me.userId));
  return (
    <div className="quiz-board" style={{ marginBottom: 20 }}>
      <div className="dan-lb-title"><i className="fas fa-trophy" /> Bảng xếp hạng bài này{me ? ` — bạn hạng ${me.rank}/${board.total}` : ''}</div>
      {classes.length > 0 && (
        <div className="quiz-board-tabs">
          {classes.map((c) => (
            <button key={c.classId} type="button" className={`quiz-board-tab${c === cls ? ' active' : ''}`} aria-pressed={c === cls}
              onClick={() => setPicked(String(c.classId))}><i className="fas fa-users" /> {c.name}</button>
          ))}
          <button type="button" className={`quiz-board-tab${cls ? '' : ' active'}`} aria-pressed={!cls} onClick={() => setPicked('all')}>Tất cả</button>
        </div>
      )}
      <div className="dan-lb-list">
        {board === undefined && <div className="dan-lb-empty">Đang tải...</div>}
        {board === null && <div className="dan-lb-empty">Không tải được bảng xếp hạng.</div>}
        {board && !rows.length && <div className="dan-lb-empty">{cls ? 'Lớp mình chưa có ai làm quiz này' : 'Chưa có ai làm quiz này'} — hãy là người đầu tiên!</div>}
        {rows.map((r) => <Row key={r.userId} r={r} isMe={!!me && String(r.userId) === String(me.userId)} />)}
        {me && !inList && <Row r={me} isMe />}
      </div>
      {rows.length > 0 && <div className="dan-lb-quiz-time" style={{ marginTop: 6 }}>Xếp theo điểm cao nhất, bằng điểm thì ai làm nhanh hơn đứng trên.</div>}
    </div>
  );
}
