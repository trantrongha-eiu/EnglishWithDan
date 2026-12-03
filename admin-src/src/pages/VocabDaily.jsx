import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, FRONTEND_URL } from '../utils/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import PageHeader from '../components/ui/PageHeader';
import { ErrorState, Skeleton } from '../components/ui/States';

// 📅 Học từ vựng bắt buộc — admin side of /app/vocab-daily
// (backend services/vocabDailyService.js, routes/admin/vocabDaily.js).
// Cài đặt: lock on/off, new words per session, sessions a day, hours between
// sessions, golden-time review cap. Theo lớp: each class student's day —
// band book, sessions done, locked or not, 5-level distribution, last 7 days.

const LEVEL_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#2563eb'];
const LEVEL_NAMES = ['Mới học', 'Đang làm quen', 'Đã nhớ', 'Nhớ tốt', 'Thuộc kỹ'];

function Settings() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useApi('/admin/vocab-daily/settings');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const settings = data?.settings;
  useEffect(() => { if (settings) setForm(settings); }, [settings]); // eslint-disable-line react-hooks/set-state-in-effect

  if (loading) return <Skeleton height={120} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!form) return null;
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    try {
      const r = await apiFetch('/admin/vocab-daily/settings', { method: 'PUT', body: JSON.stringify(form) });
      setForm(r.settings);
      toast('Đã lưu cài đặt');
      reload();
    } catch (e) {
      toast(e.message || 'Lưu thất bại', 'error');
    } finally {
      setSaving(false);
    }
  }

  const num = (k, label, hint, props) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
      <b>{label}</b>
      <input className="form-input" type="number" value={form[k]} disabled={!isAdmin} onChange={(e) => set(k, e.target.value)} {...props} style={{ maxWidth: 140 }} />
      <span style={{ color: 'var(--text3)', fontSize: 12 }}>{hint}</span>
    </label>
  );

  return (
    <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h3 style={{ margin: 0 }}>⚙️ Cài đặt</h3>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input type="checkbox" checked={!!form.gateEnabled} disabled={!isAdmin} onChange={(e) => set('gateEnabled', e.target.checked)} />
        <b>Khóa Reading / Listening / Writing / Speaking / Mock Test</b> cho học sinh có lớp đến khi học xong phiên từ vựng
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14 }}>
        {num('newPerSession', 'Từ mới mỗi phiên', '5–50 (mặc định 30)', { min: 5, max: 50 })}
        {num('sessionsPerDay', 'Số phiên mỗi ngày', '1–3 (mặc định 2)', { min: 1, max: 3 })}
        {num('minGapHours', 'Cách nhau tối thiểu (giờ)', 'Hết khoảng này, phiên sau đến hạn và các bài khóa lại', { min: 0, max: 12, step: 0.5 })}
        {num('maxReviewPerSession', 'Tối đa từ “giờ vàng” mỗi phiên', 'Ngoài các từ sai phiên trước (mặc định 40)', { min: 0, max: 100 })}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--text3)', lineHeight: 1.55 }}>
        Sổ theo band mục tiêu: ≤ 4.0 → <b>IELTS 0–4.0</b> · 4.5–6.0 (và chưa đặt) → <b>IELTS 4–6+</b> · ≥ 6.5 → <b>IELTS 6–7+</b>.
        5 cấp độ: L1 ôn sau 10 phút · L2 1 ngày · L3 3 ngày · L4 7 ngày · L5 14 rồi 30 ngày. Đúng khi đến hạn: +1 cấp; sai: −1/−2 cấp.
      </div>
      {isAdmin
        ? <div><button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Đang lưu…' : 'Lưu cài đặt'}</button></div>
        : <div style={{ fontSize: 12.5, color: 'var(--text3)' }}>Chỉ admin được đổi cài đặt.</div>}
    </div>
  );
}

function LevelBar({ stats }) {
  if (!stats) return <span style={{ color: 'var(--text3)' }}>—</span>;
  const total = stats.total || 1;
  return (
    <div title={stats.byLevel.map((n, i) => `L${i + 1} ${LEVEL_NAMES[i]}: ${n}`).join('\n') + `\nChưa học: ${stats.fresh}`}>
      <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: 'var(--surface2,#eee)', minWidth: 140 }}>
        {stats.byLevel.map((n, i) => <span key={i} style={{ width: `${(n / total) * 100}%`, background: LEVEL_COLORS[i] }} />)}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 2 }}>
        {stats.started}/{stats.total} đã học · L5 {stats.byLevel[4]} · đến hạn {stats.dueNow}
      </div>
    </div>
  );
}

function ClassBoard() {
  const { data: cls } = useApi('/admin/vocab-daily/classes');
  const [classId, setClassId] = useState('');
  const classes = cls?.classes || [];
  const pick = classId || classes[0]?._id || '';
  const { data, error, loading, reload } = useApi(pick ? `/admin/vocab-daily/students?classId=${pick}` : null);

  return (
    <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>👥 Học sinh theo lớp · hôm nay {data?.today ? data.today.split('-').reverse().join('/') : ''}</h3>
        <select className="form-input" style={{ maxWidth: 260 }} value={pick} onChange={(e) => setClassId(e.target.value)}>
          {classes.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
        </select>
        <button type="button" className="btn btn-ghost btn-sm" onClick={reload}>↻ Tải lại</button>
      </div>
      {!classes.length && <div style={{ color: 'var(--text3)' }}>Chưa có lớp nào đang hoạt động.</div>}
      {loading && <Skeleton height={160} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data?.students && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Học sinh</th><th>Band mục tiêu</th><th>Sổ bắt buộc</th><th>Hôm nay</th><th>5 cấp độ</th><th>Phiên gần nhất</th><th>7 ngày</th></tr>
            </thead>
            <tbody>
              {data.students.map(s => (
                <tr key={s._id}>
                  <td><Link to={`/students/${s._id}`}>{s.name}</Link></td>
                  <td>{s.targetBand ?? '—'}</td>
                  <td>{s.book.name}</td>
                  <td>
                    <b style={{ color: s.today.completed >= s.today.need ? '#16a34a' : s.today.locked ? '#dc2626' : 'inherit' }}>
                      {Math.min(s.today.completed, s.today.need)}/{s.today.need}
                    </b>
                    {s.today.locked && <span title="Đang bị khóa các bài khác"> 🔒</span>}
                  </td>
                  <td><LevelBar stats={s.stats} /></td>
                  <td style={{ fontSize: 12.5 }}>
                    {s.last ? <>
                      {s.last.studyDate.split('-').reverse().join('/')} · {s.last.counted ? `phiên ${s.last.sessionNumber}` : 'học thêm'}
                      {' · '}{s.last.status === 'completed' ? '✅' : s.last.status === 'active' ? '⏳' : '⏹️'}
                      {' · '}<span style={{ color: '#16a34a' }}>{s.last.correct}</span>/<span style={{ color: '#dc2626' }}>{s.last.wrong}</span>
                    </> : '—'}
                  </td>
                  <td style={{ fontSize: 12.5 }} title={s.week.map(d => `${d.date}: ${d.sessions} phiên`).join('\n')}>
                    {s.week.length ? `${s.week.length} ngày học` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function VocabDaily() {
  return (
    <div className="page-stack" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        title="📅 Học từ vựng bắt buộc"
        subtitle={<>Mỗi ngày học sinh có lớp học 2 phiên trên sổ IELTS theo band mục tiêu (5 cấp độ ghi nhớ + giờ vàng). Trang học sinh: <a href={`${FRONTEND_URL}/app/vocab-daily`} target="_blank" rel="noreferrer">/app/vocab-daily</a></>}
      />
      <Settings />
      <ClassBoard />
    </div>
  );
}
