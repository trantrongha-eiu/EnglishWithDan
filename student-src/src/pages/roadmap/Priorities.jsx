// ⚖️ Mức ưu tiên & bài học — one row per category: the automatic priority
// (from the student's goal + weak spots, GET /api/roadmap `auto`) or the
// student's own 0–100, and which page / course its blocks open.

export default function Priorities({ options, auto, weights, tracks, onChange }) {
  const setWeight = (key, v) => onChange({ weights: { ...weights, [key]: v }, tracks });
  const setTrack = (key, v) => onChange({ weights, tracks: { ...tracks, [key]: v || null } });

  return (
    <div className="rm-prio">
      {options.categories.map((c) => {
        const own = weights[c.key];
        const isAuto = own == null;
        const a = auto?.[c.key];
        const value = isAuto ? (a?.score ?? 30) : own;
        return (
          <div key={c.key} className={`rm-prio-row${value === 0 ? ' is-off' : ''}`} style={{ '--rm-c': c.color }} data-cat={c.key}>
            <div className="rm-prio-head">
              <span className="rm-prio-name">{c.icon} {c.label}</span>
              <label className="rm-prio-auto">
                <input type="checkbox" checked={isAuto} onChange={(e) => setWeight(c.key, e.target.checked ? null : value)} />
                Tự động
              </label>
              <b className="rm-prio-val">{value === 0 ? 'Không học' : value}</b>
            </div>
            <input type="range" min="0" max="100" step="5" value={value} aria-label={`Mức ưu tiên ${c.label}`}
              className="rm-prio-range" onChange={(e) => setWeight(c.key, Number(e.target.value))} />
            {a?.reason && isAuto && <p className="rm-prio-why">{a.dataStatus === 'insufficient_data' ? 'ⓘ ' : '📊 '}{a.reason}</p>}
            <label className="rm-prio-track">
              <span>Học bằng</span>
              {/* the first track is the default: saved as null */}
              <select value={tracks[c.key] || options.tracks[c.key][0].key}
                onChange={(e) => setTrack(c.key, e.target.value === options.tracks[c.key][0].key ? null : e.target.value)}>
                {options.tracks[c.key].map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </label>
          </div>
        );
      })}
    </div>
  );
}
