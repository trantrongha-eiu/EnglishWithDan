import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';
import { fmtDM, minutesLabel } from '../../utils/roadmap';

// 📊 Tổng kết tuần — GET /api/roadmap/review (roadmapService.weekReview).
// `week` = the Monday to review; null = the server's default (the week that
// just ended; on Sunday, this week). Open by default at the start / end of
// a week and when looking back at a past week.

const MOOD_CLASS = { great: 'is-great', good: 'is-good', ok: 'is-ok', low: 'is-low' };

export function ReviewBody({ review }) {
  const s = review.summary;
  const shown = review.finished ? { done: s.done, total: s.blocks } : { done: s.doneSoFar, total: s.dueSoFar };
  const onlineDiff = review.onlineMinutes - (review.prevOnlineMinutes || 0);
  const cats = review.byCategory.filter((c) => c.plannedBlocks > 0 || c.practiced > 0);
  return (
    <>
      <div className="rm-review-stats">
        <div className="rm-review-stat"><b>{shown.done}/{shown.total}</b><span>buổi xong{review.finished ? '' : ' (tới hôm nay)'}</span></div>
        <div className="rm-review-stat"><b>{minutesLabel(s.doneMinutes)}</b><span>/ {minutesLabel(s.plannedMinutes)} theo lịch</span></div>
        <div className="rm-review-stat"><b>{review.activeDays}/7</b><span>ngày có luyện tập</span></div>
        <div className="rm-review-stat">
          <b>{minutesLabel(review.onlineMinutes)}</b>
          <span>học trên web{review.prevOnlineMinutes ? ` (${onlineDiff >= 0 ? '+' : '−'}${minutesLabel(Math.abs(onlineDiff))} so với tuần trước)` : ''}</span>
        </div>
      </div>
      {review.lines.length > 0 && (
        <ul className="rm-review-lines">{review.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      )}
      {cats.length > 0 && (
        <div className="rm-review-cats">
          {cats.map((c) => {
            const pct = c.plannedBlocks ? Math.round((c.doneBlocks / c.plannedBlocks) * 100) : 100;
            return (
              <div key={c.key} className="rm-review-cat" style={{ '--rm-c': c.color }}>
                <div className="rm-review-cat-top">
                  <span>{c.icon} {c.label}</span>
                  <span className="rm-muted">
                    {c.plannedBlocks ? `${c.doneBlocks}/${c.plannedBlocks} buổi` : 'ngoài lịch'}
                    {c.practiced > 0 ? ` · ${c.practiced} bài` : ''}
                  </span>
                </div>
                <div className="rm-bar"><span style={{ width: `${pct}%`, background: c.color }} /></div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

export default function WeekReview({ week, isCurrentWeek, refreshKey }) {
  // the last answer is tagged with the request it answers, so a new week
  // reads as "loading" without a setState inside the effect
  const reqKey = `${week || ''}|${refreshKey || ''}`;
  const [state, setState] = useState({ key: null });
  useEffect(() => {
    let live = true;
    apiFetch(`/roadmap/review${week ? `?week=${week}` : ''}`, { timeout: 90000 })
      .then((d) => { if (live) setState({ key: reqKey, review: d.review }); })
      .catch(() => { if (live) setState({ key: reqKey, failed: true }); });
    return () => { live = false; };
  }, [reqKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const loading = state.key !== reqKey;
  // a refresh of the same week (a tick) keeps the old review on screen
  const sameWeek = state.key && state.key.split('|')[0] === (week || '');
  const r = loading && !sameWeek ? null : state.review;
  if (!loading && (state.failed || !r)) return null;
  if (!r) return <div className="rm-card rm-review"><p className="rm-muted">Đang tải tổng kết tuần…</p></div>;

  const isThisWeek = !r.finished;
  const title = isThisWeek ? 'Tổng kết tuần này' : (isCurrentWeek ? 'Tổng kết tuần trước' : 'Tổng kết tuần');
  const dow = new Date().getDay(); // 0 Sun, 1 Mon, 2 Tue
  const openByDefault = !isCurrentWeek || dow === 0 || dow === 1 || dow === 2;
  return (
    <details className={`rm-card rm-panel rm-review ${MOOD_CLASS[r.mood] || ''}`} open={openByDefault} data-testid="rm-review">
      <summary>
        <span>📊 {title} <span className="rm-muted">({fmtDM(r.weekStart)} – {fmtDM(r.weekEnd)})</span></span>
      </summary>
      <ReviewBody review={r} />
    </details>
  );
}
