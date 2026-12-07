import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import { apiFetch } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useConfirm } from '../components/ConfirmDialog';
import Pagination from '../components/Pagination';
import { TableBody, EmptyState, ErrorState, Skeleton } from '../components/ui/States';
import { displayName, initials } from '../utils/format';

// "Nghi chia sẻ tài khoản" — student accounts whose logins look like more than
// one person: many devices / networks, and logins that kick the other device
// out (people taking turns on one account). Data: GET /admin/account-sharing,
// from the LoginEvent log written at every student login (kept 3 months).

const PAGE_SIZE = 50;

const LEVELS = {
  high:   { label: 'Cao',        color: 'var(--danger)' },
  medium: { label: 'Trung bình', color: 'var(--yellow)' },
  low:    { label: 'Thấp',       color: 'var(--text3)' },
};

const OS = { windows: 'Windows', mac: 'macOS', ios: 'iPhone/iPad', android: 'Android', chromeos: 'ChromeOS', linux: 'Linux', other: 'Khác' };
const BROWSER = { chrome: 'Chrome', safari: 'Safari', edge: 'Edge', firefox: 'Firefox', coccoc: 'Cốc Cốc', opera: 'Opera', samsung: 'Samsung', zalo: 'Zalo', facebook: 'Facebook', other: 'Khác' };

function fmtTime(s) {
  return new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function LevelBadge({ level }) {
  const l = LEVELS[level];
  if (!l) return null;
  return <span style={{ fontWeight: 700, color: l.color, whiteSpace: 'nowrap' }}>● {l.label}</span>;
}

function DetailModal({ row, days, onClose }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi(`/admin/account-sharing/${row.userId}?days=${days}`);

  const logoutAll = () => confirm(
    `Đăng xuất ${displayName(row.user)} khỏi mọi thiết bị? Mật khẩu giữ nguyên — nếu nghi lộ mật khẩu, hãy đặt lại mật khẩu ở trang Học sinh.`,
    async () => {
      try {
        await apiFetch(`/admin/account-sharing/${row.userId}/logout-all`, { method: 'POST' });
        toast('Đã đăng xuất mọi thiết bị');
      } catch (e) { toast(e.message, 'error'); }
    },
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 900, maxHeight: '94vh', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">🔐 {displayName(row.user)}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Đóng">✕</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
          <div style={{ fontSize: 12, color: 'var(--text3)', display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
            <span>@{row.user.username}{row.user.className ? ` · Lớp ${row.user.className}` : ''}</span>
            <button className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={logoutAll}>🚪 Đăng xuất mọi thiết bị</button>
            <Link to={`/students/${row.userId}`} style={{ color: 'var(--blue)' }}>Hồ sơ →</Link>
          </div>
          {error ? <ErrorState error={error} onRetry={reload} />
            : loading || !data ? <Skeleton height={240} />
            : (
              <>
                <div className="panel-title" style={{ margin: '4px 0 8px' }}>Thiết bị ({data.devices.length})</div>
                <div className="table-wrap" style={{ marginBottom: 16 }}>
                  <table className="table">
                    <thead><tr><th>THIẾT BỊ</th><th>ĐĂNG NHẬP</th><th title="Lần đăng nhập này đá thiết bị khác đang dùng ra">ĐÁ MÁY KHÁC</th><th>IP</th><th>LẦN ĐẦU</th><th>GẦN NHẤT</th></tr></thead>
                    <tbody>
                      {data.devices.map(d => (
                        <tr key={d.key}>
                          <td>{d.dt === 'mobile' ? '📱' : '💻'} {OS[d.os] || d.os} · {BROWSER[d.browser] || d.browser}</td>
                          <td style={{ textAlign: 'center' }}>{d.logins}</td>
                          <td style={{ textAlign: 'center', color: d.kicks ? 'var(--danger)' : undefined, fontWeight: d.kicks ? 700 : 400 }}>{d.kicks}</td>
                          <td style={{ fontSize: 11, fontFamily: 'monospace' }}>{d.ips.slice(0, 3).join(', ')}{d.ips.length > 3 ? ` +${d.ips.length - 3}` : ''}</td>
                          <td style={{ fontSize: 12 }}>{fmtTime(d.firstAt)}</td>
                          <td style={{ fontSize: 12 }}>{fmtTime(d.lastAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="panel-title" style={{ margin: '4px 0 8px' }}>Nhật ký đăng nhập ({data.events.length})</div>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>THỜI GIAN</th><th>THIẾT BỊ</th><th>IP</th><th></th></tr></thead>
                    <tbody>
                      {data.events.map((e, i) => (
                        <tr key={i}>
                          <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtTime(e.at)}</td>
                          <td>{e.dt === 'mobile' ? '📱' : '💻'} {OS[e.os] || e.os} · {BROWSER[e.browser] || e.browser}</td>
                          <td style={{ fontSize: 11, fontFamily: 'monospace' }}>{e.ip}</td>
                          <td style={{ fontSize: 12, color: 'var(--danger)' }}>{e.kicked ? `⚠️ đá máy khác ra${e.kickedIp ? ` (${e.kickedIp})` : ''}` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
        </div>
      </div>
    </div>
  );
}

export default function AccountSharing() {
  const [days, setDays] = useState(30);
  const [level, setLevel] = useState('medium');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const qs = new URLSearchParams({ days, level, page, limit: PAGE_SIZE });
  if (q) qs.set('search', q);
  const { data, error, loading, reload } = useApi(`/admin/account-sharing?${qs}`);
  const rows = data?.students || [];
  const counts = data?.counts || { high: 0, medium: 0, low: 0 };

  return (
    <>
      {selected && <DetailModal row={selected} days={days} onClose={() => setSelected(null)} />}

      <div className="section-header">
        <h2 className="section-title">Nghi chia sẻ tài khoản — {days} ngày qua</h2>
      </div>
      <p style={{ fontSize: 13, color: 'var(--text3)', margin: '-6px 0 14px', maxWidth: 900 }}>
        Mỗi tài khoản chỉ dùng được 1 máy tính + 1 điện thoại cùng lúc, nhưng nhiều người vẫn có thể <b>thay phiên</b> đăng nhập.
        Danh sách này chấm điểm theo: số lần đăng nhập <b>đá máy khác ra</b> (dấu hiệu mạnh nhất), số thiết bị (&gt; 3) và số mạng Internet khác nhau (&gt; 4).
        Đây chỉ là <b>nghi vấn</b> — học sinh đổi máy, xoá dữ liệu trình duyệt hay dùng 4G cũng làm tăng điểm. Hãy hỏi học sinh trước khi xử lý.
      </p>

      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card red"><div className="stat-label">Nghi vấn cao</div><div className="stat-value">{counts.high}</div></div>
        <div className="stat-card yellow"><div className="stat-label">Trung bình</div><div className="stat-value">{counts.medium}</div></div>
        <div className="stat-card blue"><div className="stat-label">Thấp</div><div className="stat-value">{counts.low}</div></div>
      </div>

      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <select className="form-input" value={days} onChange={e => { setDays(Number(e.target.value)); setPage(1); }} style={{ width: 140 }}>
          <option value={7}>7 ngày</option>
          <option value={30}>30 ngày</option>
          <option value={90}>90 ngày</option>
        </select>
        <select className="form-input" value={level} onChange={e => { setLevel(e.target.value); setPage(1); }} style={{ width: 200 }}>
          <option value="high">Chỉ nghi vấn cao</option>
          <option value="medium">Trung bình trở lên</option>
          <option value="low">Tất cả mức</option>
        </select>
        <input className="form-input search-input" placeholder="Tìm học sinh..." value={search}
          onChange={e => setSearch(e.target.value)} style={{ maxWidth: 240 }} />
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>HỌC SINH</th>
              <th>MỨC</th>
              <th title="Đăng nhập làm thiết bị khác đang dùng bị đăng xuất">ĐÁ MÁY KHÁC</th>
              <th>THIẾT BỊ</th>
              <th title="Số mạng Internet khác nhau (theo dải IP)">MẠNG</th>
              <th>ĐĂNG NHẬP</th>
              <th>GẦN NHẤT</th>
              <th></th>
            </tr>
          </thead>
          <TableBody loading={loading} error={error} onRetry={reload} colSpan={8}
            empty={rows.length === 0 && <EmptyState icon="✅" title={q ? 'Không tìm thấy học sinh' : 'Không có tài khoản nào đáng nghi'} />}>
            {rows.map(r => (
              <tr key={r.userId} style={{ cursor: 'pointer' }} onClick={() => setSelected(r)}>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="avatar-sm">{r.user.avatar ? <img src={r.user.avatar} alt="" /> : initials(r.user)}</span>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{displayName(r.user)}{r.user.plan === 'premium' ? ' ⭐' : ''}</div>
                      <div style={{ fontSize: 11, color: 'var(--text3)' }}>@{r.user.username}{r.user.className ? ` · Lớp ${r.user.className}` : ''}</div>
                    </div>
                  </div>
                </td>
                <td><LevelBadge level={r.level} /></td>
                <td style={{ textAlign: 'center', color: r.kicks ? 'var(--danger)' : undefined, fontWeight: r.kicks ? 700 : 400 }}>{r.kicks}</td>
                <td style={{ textAlign: 'center' }}>{r.devices}</td>
                <td style={{ textAlign: 'center' }}>{r.networks}</td>
                <td style={{ textAlign: 'center' }}>{r.logins}</td>
                <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtTime(r.lastAt)}</td>
                <td><button className="btn btn-ghost btn-sm" onClick={e => { e.stopPropagation(); setSelected(r); }}>🔍 Chi tiết</button></td>
              </tr>
            ))}
          </TableBody>
        </table>
      </div>

      <Pagination page={page} total={data?.total || 0} pageSize={PAGE_SIZE} onPage={setPage} />
    </>
  );
}
