import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, FRONTEND_URL } from '../utils/api';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import PageHeader from '../components/ui/PageHeader';
import { ErrorState, Skeleton } from '../components/ui/States';
import { LEVEL_BOOK_OPTIONS, levelBookLabel } from '../utils/levelBooks';

// 📅 Học từ vựng bắt buộc — admin side of /app/vocab-daily
// (backend services/vocabDailyService.js, routes/admin/vocabDaily.js).
// Cài đặt: lock on/off, new words per session, sessions a day, hours between
// sessions, golden-time review cap. Theo lớp: the book the class must study
// (ClassGroup.vocabLevelKey, also set on the class page) and each student's
// day — book, sessions done, locked or not, 5-level distribution, last 7 days.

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
        <b>Khóa Reading / Listening / Writing / Speaking / Mock Test</b> cho học sinh của lớp đã giao sổ, đến khi học xong phiên từ vựng
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 14 }}>
        {num('newPerSession', 'Từ mới mỗi phiên', '5–50 (mặc định 30)', { min: 5, max: 50 })}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
          <b>Giờ mở từng phiên (giờ VN)</b>
          {(form.sessionTimes || []).map((t, i) => (
            <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ minWidth: 52 }}>Phiên {i + 1}</span>
              <input className="form-input" type="time" value={t} disabled={!isAdmin} style={{ maxWidth: 120 }}
                onChange={(e) => set('sessionTimes', form.sessionTimes.map((x, j) => (j === i ? e.target.value : x)))} />
              {isAdmin && form.sessionTimes.length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm" title="Bỏ phiên này" onClick={() => set('sessionTimes', form.sessionTimes.filter((_, j) => j !== i))}>✕</button>
              )}
            </span>
          ))}
          {isAdmin && (form.sessionTimes || []).length < 3 && (
            <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => set('sessionTimes', [...(form.sessionTimes || []), '18:00'])}>+ Thêm phiên</button>
          )}
          <span style={{ color: 'var(--text3)', fontSize: 12 }}>Mặc định 04:00 và 12:30. Đến giờ, phiên đó đến hạn và các bài khóa lại cho tới khi học xong.</span>
        </div>
        {num('maxReviewPerSession', 'Tối đa từ “giờ vàng” mỗi phiên', 'Ngoài các từ sai phiên trước (mặc định 40)', { min: 0, max: 100 })}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--text3)', lineHeight: 1.55 }}>
        Sổ bắt buộc do <b>từng lớp</b> chọn (bên dưới hoặc trong trang lớp). Lớp đã lưu trữ hoặc đã qua ngày kết thúc thì không bắt buộc nữa.
        Học sinh chưa vào lớp nào không bị bắt buộc, vẫn tự học được (gợi ý sổ theo band mục tiêu: ≤ 4.0 → <b>IELTS 0–4.0</b> · 4.5–6.0 → <b>IELTS 4–6+</b> · ≥ 6.5 → <b>IELTS 6–7+</b>).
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
  const toast = useToast();
  const { data: cls, reload: reloadClasses } = useApi('/admin/vocab-daily/classes');
  const [classId, setClassId] = useState('');
  const [savingBook, setSavingBook] = useState(false);
  const classes = cls?.classes || [];
  const pick = classId || classes[0]?._id || '';
  const current = classes.find(c => c._id === pick);
  const { data, error, loading, reload } = useApi(pick ? `/admin/vocab-daily/students?classId=${pick}` : null);

  async function setBook(key) {
    setSavingBook(true);
    try {
      await apiFetch(`/admin/vocab-daily/classes/${pick}`, { method: 'PUT', body: JSON.stringify({ vocabLevelKey: key }) });
      toast(key ? `Lớp học sổ ${levelBookLabel(key)}` : 'Lớp không bắt buộc học từ vựng');
      reloadClasses();
      reload();
    } catch (e) {
      toast(e.message || 'Lưu thất bại', 'error');
    } finally {
      setSavingBook(false);
    }
  }

  return (
    <div className="card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>👥 Học sinh theo lớp · hôm nay {data?.today ? data.today.split('-').reverse().join('/') : ''}</h3>
        <select className="form-input" style={{ maxWidth: 260 }} value={pick} onChange={(e) => setClassId(e.target.value)}>
          {classes.map(c => <option key={c._id} value={c._id}>{c.name}{c.vocabLevelKey ? '' : ' (chưa giao sổ)'}</option>)}
        </select>
        <button type="button" className="btn btn-ghost btn-sm" onClick={reload}>↻ Tải lại</button>
      </div>
      {current && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, flexWrap: 'wrap' }}>
          <b>📘 Sổ bắt buộc của lớp:</b>
          <select className="form-input" style={{ maxWidth: 220 }} value={current.vocabLevelKey || ''} disabled={savingBook} onChange={(e) => setBook(e.target.value)}>
            {LEVEL_BOOK_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
          {!current.vocabLevelKey && <span style={{ color: 'var(--text3)', fontSize: 12.5 }}>Chưa giao sổ → học sinh lớp này không bị khóa (trừ khi lớp khác của các em đã giao).</span>}
          {current.ended && <span style={{ color: '#b45309', fontSize: 12.5 }}>Lớp đã qua ngày kết thúc → không còn bắt buộc.</span>}
        </label>
      )}
      {!classes.length && <div style={{ color: 'var(--text3)' }}>Chưa có lớp nào đang hoạt động.</div>}
      {loading && <Skeleton height={160} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data?.students && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th>Học sinh</th><th>Band mục tiêu</th><th>Sổ</th><th>Hôm nay</th><th>5 cấp độ</th><th>Phiên gần nhất</th><th>7 ngày</th></tr>
            </thead>
            <tbody>
              {data.students.map(s => (
                <tr key={s._id}>
                  <td><Link to={`/students/${s._id}`}>{s.name}</Link></td>
                  <td>{s.targetBand ?? '—'}</td>
                  <td>
                    {s.book.name}
                    {!s.today.required && <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>{s.book.fromClass ? 'đang tắt khóa' : 'tự học (không bắt buộc)'}</div>}
                    {s.book.fromClass && s.book.className && s.book.className !== data.className && <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>theo lớp {s.book.className}</div>}
                  </td>
                  <td>
                    <b style={{ color: s.today.completed >= s.today.need ? '#16a34a' : s.today.locked ? '#dc2626' : 'inherit' }}>
                      {Math.min(s.today.completed, s.today.need)}/{s.today.need}
                    </b>
                    {s.today.locked && <span title="Đang bị khóa các bài khác"> 🔒</span>}
                    {s.today.skippedUntil && <span title={`Học viên bấm "Bỏ qua phiên này" — các bài mở tới ${new Date(s.today.skippedUntil).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`}> ⏭️</span>}
                    {s.today.skipUsedToday && !s.today.skippedUntil && <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>đã dùng lượt bỏ qua</div>}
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
        subtitle={<>Mỗi ngày học sinh học 2 phiên trên sổ IELTS mà lớp của các em được giao (5 cấp độ ghi nhớ + giờ vàng). Trang học sinh: <a href={`${FRONTEND_URL}/app/vocab-daily`} target="_blank" rel="noreferrer">/app/vocab-daily</a></>}
      />
      <Settings />
      <ClassBoard />
    </div>
  );
}
