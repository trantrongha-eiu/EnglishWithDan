import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { apiFetch } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import PageHeader from '../components/ui/PageHeader';
import { EmptyState, ErrorState, TableSkeleton } from '../components/ui/States';

// 🔔 Cần nhắc hôm nay — the students of my classes who need a nudge today and
// why (backend services/remindTodayService.js), and one button that sends
// each picked student a Hộp thư message listing THEIR reasons (+ my note).
// Messages also reach the student's phone when they switched notifications on.

const TONE = { red: 'var(--danger)', orange: '#c2410c', gray: 'var(--text3)' };

function fmtTime(s) {
  return new Date(s).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
}
function seenText(s) {
  if (!s) return 'Chưa vào lần nào';
  const days = Math.floor((Date.now() - new Date(s).getTime()) / 864e5);
  return days <= 0 ? 'Hôm nay' : `${days} ngày trước`;
}

export function ReasonChip({ r }) {
  return (
    <span className="remind-chip" style={{ borderColor: TONE[r.tone], color: TONE[r.tone] }} title={r.detail}>
      {r.label}{r.count > 1 ? ` (${r.count})` : ''}
    </span>
  );
}

export default function RemindToday() {
  const toast = useToast();
  const [classId, setClassId] = useState('');
  const [only, setOnly] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi(`/admin/remind-today${classId ? `?classId=${classId}` : ''}`);

  const rows = useMemo(() => (data?.students || []).filter((s) => !only || s.reasons.some((r) => r.key === only)), [data, only]);
  const allPicked = rows.length > 0 && rows.every((s) => picked.has(s.id));
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(rows.map((s) => s.id)));

  async function send() {
    if (!picked.size || busy) return;
    setBusy(true);
    try {
      const r = await apiFetch('/admin/remind-today/send', { method: 'POST', body: JSON.stringify({ studentIds: [...picked], note }) });
      toast(`Đã gửi nhắc cho ${r.sent} học sinh${r.skipped ? ` (${r.skipped} em đã xong hết, bỏ qua)` : ''}`);
      setPicked(new Set());
      setNote('');
      reload();
    } catch (e) {
      toast(e.message || 'Chưa gửi được', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="🔔 Cần nhắc hôm nay"
        subtitle="Học sinh trong lớp của bạn còn việc phải làm hôm nay. Chọn rồi bấm Gửi nhắc — mỗi em nhận tin nhắn liệt kê đúng việc của mình (Hộp thư + thông báo điện thoại nếu em đã bật)."
        actions={<button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>↻ Tải lại</button>}
      />

      <div className="remind-filters">
        <select className="form-control" value={classId} onChange={(e) => { setClassId(e.target.value); setPicked(new Set()); }} aria-label="Lớp">
          <option value="">Tất cả lớp của tôi</option>
          {(data?.classes || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="remind-reason-filter">
          <button className={`btn btn-sm ${!only ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setOnly('')}>Tất cả ({data?.students?.length ?? 0})</button>
          {data && Object.entries(data.reasons).map(([k, r]) => (
            <button key={k} className={`btn btn-sm ${only === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setOnly(k)} disabled={!data.counts[k]}>
              {r.label} ({data.counts[k]})
            </button>
          ))}
        </div>
      </div>

      {error ? <ErrorState error={error} onRetry={reload} />
        : loading && !data ? <TableSkeleton rows={6} cols={5} />
        : !rows.length ? (
          <EmptyState icon="🎉" title={data?.total ? 'Không em nào cần nhắc' : 'Bạn chưa phụ trách lớp nào đang học'}>
            {data?.total ? `Cả ${data.total} học sinh đều đang đúng tiến độ hôm nay.` : <Link to="/classes">Mở trang Lớp & Điểm danh →</Link>}
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table remind-table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}><input type="checkbox" checked={allPicked} onChange={toggleAll} aria-label="Chọn tất cả" /></th>
                    <th>HỌC SINH</th><th>LỚP</th><th>CẦN NHẮC</th><th>VÀO WEB</th><th>ĐÃ NHẮC</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} className={picked.has(s.id) ? 'is-picked' : ''} onClick={(e) => { if (e.target.tagName !== 'A' && e.target.tagName !== 'INPUT') toggle(s.id); }}>
                      <td><input type="checkbox" checked={picked.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Chọn ${s.name}`} /></td>
                      <td><Link to={`/students/${s.id}`}>{s.name}</Link><div className="remind-sub">@{s.username}</div></td>
                      <td className="remind-sub">{s.classes.join(', ')}</td>
                      <td>
                        <div className="remind-chips">{s.reasons.map((r) => <ReasonChip key={r.key} r={r} />)}</div>
                        <div className="remind-sub">{s.reasons.map((r) => r.detail).filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="remind-sub">{seenText(s.lastSeen)}</td>
                      <td className="remind-sub">{s.reminded ? `✓ ${fmtTime(s.reminded.at)} · ${s.reminded.by}` : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="panel remind-send">
              <div className="remind-send-head"><b>Gửi nhắc cho {picked.size} học sinh đã chọn</b>
                <button className="btn btn-ghost btn-sm" onClick={toggleAll}>{allPicked ? 'Bỏ chọn' : `Chọn cả ${rows.length} em`}</button>
              </div>
              <textarea className="form-control" rows={2} maxLength={500} placeholder="Lời nhắn thêm (không bắt buộc) — VD: Tối nay cô kiểm tra bài nhé!"
                value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-primary" onClick={send} disabled={!picked.size || busy}>{busy ? 'Đang gửi…' : `📨 Gửi nhắc (${picked.size})`}</button>
            </div>
          </>
        )}
    </div>
  );
}
