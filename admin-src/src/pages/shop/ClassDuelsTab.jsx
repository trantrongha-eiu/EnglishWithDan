import { useState } from 'react';
import { apiFetch } from '../../utils/api';
import { useApi } from '../../hooks/useApi';
import { useToast } from '../../contexts/ToastContext';
import { useAuth } from '../../contexts/AuthContext';
import { ErrorState, EmptyState } from '../../components/ui/States';

// 🏫 Đấu lớp (services/classDuelService.js): pair two classes for a few days;
// score = 🔥 earned from studying per member. Admins create / cancel;
// teachers watch. Settles itself after the last day (lists call settleDue).

const PHASE = { upcoming: ['Sắp diễn ra', 'badge-blue'], live: ['Đang đấu', 'badge-green'], due: ['Đang chốt', 'badge-yellow'], done: ['Đã xong', 'badge-gray'], cancelled: ['Đã huỷ', 'badge-gray'] };
const dmy = (d) => new Date(d).toISOString().slice(0, 10).split('-').reverse().join('/');
const vnToday = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const plusDays = (ymd, n) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

function CreateForm({ onCreated }) {
  const toast = useToast();
  const classes = useApi('/classes?status=active');
  const list = classes.data?.classes || [];
  const [form, setForm] = useState(() => ({ classA: '', classB: '', startDay: vnToday(), endDay: plusDays(vnToday(), 6), reward: 20, note: '' }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch('/admin/shop/class-duels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, reward: Number(form.reward) }) });
      toast('Đã tạo trận đấu lớp — học viên hai lớp nhận được thông báo ✓', 'success');
      onCreated();
    } catch (err) {
      toast(err.message || 'Không tạo được', 'error');
    } finally {
      setBusy(false);
    }
  }
  const opt = (c) => <option key={c._id} value={c._id}>{c.name}{c.enrollmentCounts ? ` (${(c.enrollmentCounts.active || 0) + (c.enrollmentCounts.warning || 0)} HV)` : ''}</option>;
  return (
    <form className="panel" onSubmit={submit} style={{ marginBottom: 16 }}>
      <div className="panel-title" style={{ marginBottom: 10 }}>⚔️ Tạo trận đấu lớp</div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', fontSize: 13 }}>
        <label>Lớp A<br /><select className="form-input" required value={form.classA} onChange={set('classA')} aria-label="Lớp A"><option value="">— chọn —</option>{list.map(opt)}</select></label>
        <label>Lớp B<br /><select className="form-input" required value={form.classB} onChange={set('classB')} aria-label="Lớp B"><option value="">— chọn —</option>{list.filter((c) => c._id !== form.classA).map(opt)}</select></label>
        <label>Từ ngày<br /><input type="date" className="form-input" value={form.startDay} onChange={set('startDay')} aria-label="Từ ngày" /></label>
        <label>Đến ngày<br /><input type="date" className="form-input" value={form.endDay} onChange={set('endDay')} aria-label="Đến ngày" /></label>
        <label>Thưởng 🔥/người<br /><input type="number" min="0" max="500" className="form-input" style={{ width: 90 }} value={form.reward} onChange={set('reward')} aria-label="Thưởng" /></label>
        <label style={{ flex: '1 1 200px' }}>Lời nhắn (tuỳ chọn)<br /><input className="form-input" maxLength={200} value={form.note} onChange={set('note')} aria-label="Lời nhắn" /></label>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo trận'}</button>
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '10px 0 0' }}>
        Tỉ số = tổng 🔥 học được trong các ngày đấu (tính theo giờ VN) ÷ số học viên đang học của lớp, nên lớp ít người vẫn thắng được.
        Hết ngày cuối, mọi học viên lớp thắng được cộng thưởng vào ví lửa (hòa: mỗi bên nửa phần thưởng). Tối đa 31 ngày; mỗi lớp một trận tại một thời điểm.
      </p>
    </form>
  );
}

export default function ClassDuelsTab() {
  const toast = useToast();
  const { user } = useAuth() || {};
  const isAdmin = user?.role === 'admin'; // create / cancel are admins only (routes/admin/shop.js)
  const { data, error, loading, reload } = useApi('/admin/shop/class-duels');
  const duels = data?.duels || [];
  async function cancel(d) {
    if (!window.confirm(`Huỷ trận ${d.a.name} vs ${d.b.name}? Không ai được thưởng.`)) return;
    try {
      await apiFetch(`/admin/shop/class-duels/${d._id}/cancel`, { method: 'POST' });
      toast('Đã huỷ trận', 'success');
      reload();
    } catch (err) {
      toast(err.message || 'Không huỷ được', 'error');
    }
  }
  return (
    <>
      {isAdmin
        ? <CreateForm onCreated={reload} />
        : <div className="hint-box" style={{ marginBottom: 16 }}>Giáo viên xem tỉ số các trận đấu lớp; tạo / huỷ trận do quản trị viên làm.</div>}
      {error && <ErrorState error={error} onRetry={reload} />}
      {loading && <div className="panel muted">Đang tải…</div>}
      {!loading && !duels.length && <EmptyState icon="🏫" title="Chưa có trận đấu lớp nào" />}
      <div style={{ display: 'grid', gap: 12 }}>
        {duels.map((d) => {
          const [label, cls] = PHASE[d.phase] || [d.phase, 'badge-gray'];
          const scored = d.phase === 'live' || d.phase === 'done';
          const side = (s, k) => (
            <div style={{ flex: 1, minWidth: 160, fontWeight: d.winner === k ? 800 : 500 }}>
              {d.winner === k && '🏆 '}{s.name}
              {scored && <div style={{ fontSize: 22, fontWeight: 900 }}>{s.avg} <small className="muted" style={{ fontSize: 12, fontWeight: 500 }}>🔥/người · {s.total} 🔥 / {s.members} HV</small></div>}
            </div>
          );
          return (
            <div className="panel" key={d._id} data-duel={d._id}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <span className={`badge ${cls}`}>{label}</span>
                <span className="muted" style={{ fontSize: 12 }}>{dmy(d.startDay)} → {dmy(d.endDay)} · thưởng {d.reward} 🔥/người{d.winner === 'tie' ? ' · hòa' : ''}</span>
                {isAdmin && (d.phase === 'upcoming' || d.phase === 'live') && <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={() => cancel(d)}>Huỷ trận</button>}
              </div>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                {side(d.a, 'a')}<b className="muted">VS</b>{side(d.b, 'b')}
              </div>
              {d.note && <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>💬 {d.note}</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}
