import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';

// "Lớp" of a tuition fee (học phí theo lớp, 2026-12-21): the student's
// classes from GET /tuition/students/:id/classes. One class still running →
// picked by itself; several → the admin must choose (the server refuses a
// fee without a class then). 'none' = "Không gắn lớp" (counts for any class).
// `current` keeps a fee's own class listed when editing, even if the student
// has left it.
export default function FeeClassSelect({ studentId, value, onChange, current = null, style }) {
  // { sid, list } — still loading while sid isn't the current student
  const [loaded, setLoaded] = useState({ sid: null, list: [] });

  useEffect(() => {
    let alive = true;
    if (!studentId) return undefined;
    apiFetch(`/tuition/students/${studentId}/classes`)
      .then((d) => { if (alive) setLoaded({ sid: studentId, list: d.classes || [] }); })
      .catch(() => { if (alive) setLoaded({ sid: studentId, list: [] }); });
    return () => { alive = false; };
  }, [studentId]);

  const classes = !studentId ? [] : loaded.sid === studentId ? loaded.list : null;
  const list = classes || [];
  const options = current && current._id && !list.some((c) => c.classId === String(current._id))
    ? [...list, { classId: String(current._id), name: current.name || '(lớp cũ)', live: false }]
    : list;
  const live = options.filter((c) => c.live);

  // Auto-pick: the only running class, or "Không gắn lớp" for a student
  // without a class. The parent keeps ownership of the value.
  const onlyLive = live.length === 1 ? live[0].classId : '';
  const loadedEmpty = classes !== null && !options.length;
  useEffect(() => {
    if (value) return;
    if (onlyLive) onChange(onlyLive);
    else if (loadedEmpty) onChange('none');
  }, [value, onlyLive, loadedEmpty, onChange]);

  return (
    <select className="form-input" style={style} value={value || ''} required
      disabled={classes === null} onChange={(e) => onChange(e.target.value)} aria-label="Lớp">
      {classes === null && <option value="">Đang tải lớp…</option>}
      {classes !== null && options.length > 0 && <option value="">— Chọn lớp —</option>}
      {options.map((c) => (
        <option key={c.classId} value={c.classId}>{c.name}{c.live ? '' : ' (đã kết thúc)'}</option>
      ))}
      {classes !== null && <option value="none">Không gắn lớp</option>}
    </select>
  );
}
