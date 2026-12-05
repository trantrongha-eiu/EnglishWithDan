import { LEVELS } from '../utils/vocabDaily';

// One bar showing an IELTS level book's words by memory level: L1 red →
// L5 blue, the rest (not learnt yet) grey. byLevel = [L1..L5] counts
// (backend vocabDailyService.bookStats). Used on the vocab home card and
// the /vocab-daily page.
export default function LevelStack({ byLevel, total, legend = false }) {
  const by = byLevel || [0, 0, 0, 0, 0];
  const all = Math.max(1, total || 0);
  const tip = LEVELS.map((l, i) => `L${l.n} ${l.name}: ${by[i] || 0}`).join(' · ');
  return (
    <span className="lvl-stack-wrap">
      <span className="lvl-stack" title={tip} role="img" aria-label={tip}>
        {LEVELS.map((l, i) => (by[i] ? <span key={l.n} style={{ width: `${Math.max(0.8, (by[i] / all) * 100)}%`, background: l.color }} /> : null))}
      </span>
      {legend && (
        <span className="lvl-stack-legend">
          {LEVELS.map((l, i) => (
            <span key={l.n}><i style={{ background: l.color }} />L{l.n} {l.name} <b>{by[i] || 0}</b></span>
          ))}
        </span>
      )}
    </span>
  );
}
