import { useEffect, useState } from 'react';
import { apiFetch, formatDate } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useAdminData } from '../contexts/AdminDataContext';
import Pagination from '../components/Pagination';
import { useLatest } from '../hooks/useLatest';

// Tài chính → Đơn đặt sách (backend/services/bookOrderService.js)
const PAGE = 30;
const vnd = (n) => `${Number(n || 0).toLocaleString('vi-VN')} ₫`;
const STATUS = { new: '🆕 Mới', confirmed: '📞 Đã xác nhận', done: '✅ Đã giao & thu tiền', cancelled: '❌ Đã hủy' };

export default function BookOrders() {
  const toast = useToast();
  const { reloadBadges } = useAdminData();
  const [status, setStatus] = useState('new');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);

  function load() {
    apiFetch(`/admin/book-orders?${new URLSearchParams({ status, page })}`)
      .then((d) => setData({ items: d.items || [], total: d.total || 0 }))
      .catch((e) => toast(e.message, 'error'));
  }
  const loadRef = useLatest(load);
  useEffect(() => { loadRef.current(); }, [status, page, loadRef]);

  async function move(order, next) {
    try {
      await apiFetch(`/admin/book-orders/${order._id}`, { method: 'PUT', body: JSON.stringify({ status: next }) });
      toast(`Đơn ${order.code}: ${STATUS[next]}`);
      load();
      reloadBadges();
    } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <div>
      <div className="filter-bar" style={{ marginBottom: 12 }}>
        {Object.entries({ ...STATUS, all: 'Tất cả' }).map(([s, label]) => (
          <button key={s} className={`btn ${status === s ? 'btn-primary' : 'btn-ghost'} btn-sm`} onClick={() => { setStatus(s); setPage(1); }}>{label}</button>
        ))}
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>ĐƠN</th><th>NGƯỜI ĐẶT</th><th>SÁCH</th><th>TỔNG TIỀN</th><th>TRẠNG THÁI</th></tr></thead>
          <tbody>
            {!data ? <tr><td colSpan={5} className="table-empty">Đang tải...</td></tr>
              : !data.items.length ? <tr><td colSpan={5} className="table-empty">Không có đơn nào</td></tr>
                : data.items.map((o) => (
                  <tr key={o._id}>
                    <td style={{ whiteSpace: 'nowrap' }}><strong>{o.code}</strong><div style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(o.createdAt)}</div></td>
                    <td style={{ fontSize: 13 }}>
                      <strong>{o.name}</strong>{o.userId?.username && <span style={{ color: 'var(--text3)' }}> @{o.userId.username}</span>}
                      <div><a href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>{o.phone}</a></div>
                      <div style={{ color: 'var(--text2)' }}>{o.delivery === 'class' ? '🏫 Nhận tại lớp' : o.address ? `🚚 ${o.address}` : 'Chưa ghi cách nhận sách'}</div>
                      {o.note && <div style={{ color: 'var(--text2)' }}>“{o.note}”</div>}
                    </td>
                    <td style={{ fontSize: 13 }}>{o.items.map((i) => <div key={i.bookId}>{i.title} × <strong>{i.qty}</strong></div>)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}><strong>{vnd(o.total)}</strong></td>
                    <td>
                      <select className="form-input" aria-label={`Trạng thái đơn ${o.code}`} value={o.status} onChange={(e) => move(o, e.target.value)} style={{ minWidth: 170 }}>
                        {Object.entries(STATUS).map(([s, label]) => <option key={s} value={s}>{label}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} total={data?.total || 0} pageSize={PAGE} onPage={setPage} />
    </div>
  );
}
