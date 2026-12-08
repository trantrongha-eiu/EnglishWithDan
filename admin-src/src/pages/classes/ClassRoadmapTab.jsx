import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../utils/api';
import { useToast } from '../../contexts/ToastContext';
import { useConfirm } from '../../components/ConfirmDialog';
import { DAY_SHORT, fmtDM, minutesLabel } from '../../components/roadmap/roadmapUtils';

// Lớp › 🗺️ Lộ trình mẫu (2026-12-08):
//  - the teacher's suggested weekly timetable for the class
//    (ClassGroup.roadmapTemplate, PUT /roadmap/class/:id/template) — every
//    student of the class sees it on /app/lo-trinh and may copy it into
//    their own roadmap; it never overwrites a student's plan by itself;
//  - each student's roadmap this week (GET /roadmap/class/:id/progress),
//    linking to Chi tiết học sinh › Lộ trình.

const rid = () => Math.random().toString(36).slice(2, 10);

function TemplateEditor({ cls }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const apply = (d) => { setData(d); setBlocks(d.template.blocks); setMessage(d.template.message); setDirty(false); };
  useEffect(() => {
    apiFetch(`/roadmap/class/${cls._id}/template`).then(apply).catch((e) => toast(e.message, 'error'));
  }, [cls._id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <div className="panel" style={{ padding: 16 }}>Đang tải lịch mẫu…</div>;
  const { options } = data;
  const edit = (fn) => { setBlocks(fn); setDirty(true); };
  const setField = (i, k, v) => edit((bs) => bs.map((b, j) => {
    if (j !== i) return b;
    const next = { ...b, [k]: v };
    if (k === 'category') next.track = null; // tracks belong to a category
    return next;
  }));
  const total = blocks.reduce((s, b) => s + (Number(b.minutes) || 0), 0);
  const perDay = options.days.map((d) => [d, blocks.filter((b) => b.day === d).reduce((s, b) => s + (Number(b.minutes) || 0), 0)]);

  async function save(nextBlocks = blocks) {
    setSaving(true);
    try {
      const order = Object.fromEntries(options.days.map((d, i) => [d, i]));
      const sorted = [...nextBlocks].sort((a, b) => order[a.day] - order[b.day]);
      apply(await apiFetch(`/roadmap/class/${cls._id}/template`, {
        method: 'PUT',
        body: JSON.stringify({ blocks: sorted.map((b) => ({ ...b, minutes: Number(b.minutes) })), message }),
      }));
      toast(sorted.length ? 'Đã lưu lịch mẫu — học viên của lớp sẽ thấy ở trang Lộ trình.' : 'Đã xoá lịch mẫu.', 'success');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel" style={{ padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          <div className="panel-title">📌 Lộ trình mẫu của lớp</div>
          <div className="muted" style={{ fontSize: 13, marginTop: 4, maxWidth: 680 }}>
            Lịch học tuần gợi ý cho cả lớp. Học viên thấy lịch này ở trang <b>Lộ trình của tôi</b> và bấm "Dùng lịch mẫu này" để chép về rồi tự chỉnh — lịch mẫu không tự ghi đè lịch riêng của học viên.
            {data.template.updatedAt && <> Cập nhật lần cuối {new Date(data.template.updatedAt).toLocaleString('vi-VN')}.</>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-primary" disabled={saving || !dirty} onClick={() => save()}>{saving ? 'Đang lưu…' : '💾 Lưu lịch mẫu'}</button>
          {data.template.blocks.length > 0 && (
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => confirm(
              'Xoá lịch mẫu của lớp? Học viên sẽ không còn thấy lịch mẫu; lịch riêng họ đã lưu vẫn giữ nguyên.',
              () => save([]),
            )}>Xoá lịch mẫu</button>
          )}
        </div>
      </div>

      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="table">
          <thead><tr><th>Ngày</th><th>Mục</th><th>Bài học / khóa học</th><th>Phút</th><th>Ghi chú</th><th /></tr></thead>
          <tbody>
            {!blocks.length && <tr><td colSpan={6} className="muted" style={{ textAlign: 'center' }}>Chưa có buổi nào — bấm "+ Thêm buổi".</td></tr>}
            {blocks.map((b, i) => (
              <tr key={b.id}>
                <td>
                  <select className="form-input" aria-label="Ngày" value={b.day} onChange={(e) => setField(i, 'day', e.target.value)}>
                    {options.days.map((d) => <option key={d} value={d}>{DAY_SHORT[d]}</option>)}
                  </select>
                </td>
                <td>
                  <select className="form-input" aria-label="Mục" value={b.category} onChange={(e) => setField(i, 'category', e.target.value)}>
                    {options.categories.map((c) => <option key={c.key} value={c.key}>{c.icon} {c.label}</option>)}
                  </select>
                </td>
                <td>
                  <select className="form-input" aria-label="Bài học" value={b.track || ''} onChange={(e) => setField(i, 'track', e.target.value || null)}>
                    {(options.tracks[b.category] || []).map((t, k) => <option key={t.key} value={k === 0 ? '' : t.key}>{t.label}</option>)}
                  </select>
                </td>
                <td style={{ width: 90 }}>
                  <input className="form-input" type="number" aria-label="Phút" min={options.limits.minBlockMinutes} max={options.limits.maxBlockMinutes} step={5}
                    value={b.minutes} onChange={(e) => setField(i, 'minutes', e.target.value)} />
                </td>
                <td>
                  <input className="form-input" aria-label="Ghi chú" maxLength={options.limits.maxNote} value={b.note || ''} placeholder="VD: làm Task 2 Buổi 5"
                    onChange={(e) => setField(i, 'note', e.target.value)} />
                </td>
                <td>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Xoá buổi" onClick={() => edit((bs) => bs.filter((_, j) => j !== i))}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
        <button type="button" className="btn btn-soft btn-sm" disabled={blocks.length >= options.limits.maxBlocks}
          onClick={() => edit((bs) => [...bs, { id: rid(), day: bs[bs.length - 1]?.day || 'mon', category: 'reading', minutes: 30, track: null, note: '' }])}>
          + Thêm buổi
        </button>
        <span className="muted" style={{ fontSize: 13 }}>
          Tổng {minutesLabel(total)}/tuần · {perDay.filter(([, m]) => m).map(([d, m]) => `${DAY_SHORT[d]} ${minutesLabel(m)}`).join(' · ') || '—'}
        </span>
      </div>
      <div className="form-group" style={{ marginTop: 12, marginBottom: 0 }}>
        <label className="form-label" htmlFor="rmTplMsg">Lời nhắn cho học viên (không bắt buộc)</label>
        <textarea id="rmTplMsg" className="form-input" rows={2} maxLength={300} value={message}
          placeholder="VD: Mỗi tuần làm 2 bài Task 2 + học từ vựng đều mỗi ngày nhé!"
          onChange={(e) => { setMessage(e.target.value); setDirty(true); }} />
      </div>
    </div>
  );
}

function ProgressTable({ cls }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  useEffect(() => {
    apiFetch(`/roadmap/class/${cls._id}/progress`).then(setData).catch((e) => toast(e.message, 'error'));
  }, [cls._id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <div className="panel" style={{ padding: 16 }}>Đang tải tiến độ lộ trình của học viên…</div>;
  const set = data.students.filter((s) => s.setupDone).length;
  return (
    <div className="panel" style={{ padding: 16 }}>
      <div className="panel-title">👥 Lộ trình của học viên · tuần {fmtDM(data.weekStart)} – {fmtDM(data.weekEnd)}</div>
      <div className="muted" style={{ fontSize: 13, margin: '4px 0 10px' }}>{set}/{data.students.length} học viên đã lập lộ trình. Buổi tự đánh dấu xong khi học viên làm bài đúng mục trong ngày.</div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Học viên</th><th>Lộ trình</th><th>Phút/tuần</th><th>Tuần này</th><th>Lỡ</th></tr></thead>
          <tbody>
            {!data.students.length && <tr><td colSpan={5} className="muted" style={{ textAlign: 'center' }}>Lớp chưa có học viên.</td></tr>}
            {data.students.map((s) => {
              const pct = s.summary?.dueSoFar ? Math.round((s.summary.doneSoFar / s.summary.dueSoFar) * 100) : null;
              return (
                <tr key={s.studentId}>
                  <td><Link to={`/students/${s.studentId}?tab=roadmap`}>{s.name}</Link> <span className="muted">@{s.username}</span></td>
                  <td>
                    {!s.setupDone && <span className="badge badge-gray">Chưa lập</span>}
                    {s.setupDone && (s.fromTemplate ? <span className="badge badge-green">📌 Theo lịch mẫu</span> : <span className="badge badge-blue">Tự lập</span>)}
                  </td>
                  <td>{s.setupDone ? minutesLabel(s.weeklyMinutes) : '–'}</td>
                  <td>
                    {s.summary ? (
                      <div style={{ minWidth: 140 }}>
                        <div style={{ fontSize: 12.5 }}>{s.summary.doneSoFar}/{s.summary.dueSoFar} buổi tới hôm nay{pct != null ? ` (${pct}%)` : ''}</div>
                        <div className="meter"><span style={{ width: `${pct ?? 0}%` }} /></div>
                      </div>
                    ) : '–'}
                  </td>
                  <td>{s.summary?.missed ? <span className="badge badge-red">{s.summary.missed}</span> : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function ClassRoadmapTab({ cls }) {
  return (
    <>
      <TemplateEditor cls={cls} />
      <ProgressTable cls={cls} />
    </>
  );
}

