import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { apiFetch, formatDate, FRONTEND_URL } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import Pagination from '../components/Pagination';
import SortSelect from '../components/SortSelect';
import { useListFilter } from '../hooks/useListFilter';
import { useLatest } from '../hooks/useLatest';

export default function ReadingTests() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  const { isAdmin } = useAuth();
  const [tests, setTests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [passageStats, setPassageStats] = useState(null);
  const {
    search, setSearch, statusFilter, setStatusFilter, sortBy, setSortBy,
    page, setPage, paged, filtered, filteredCount, pageSize,
  } = useListFilter(tests, { searchKeys: ['name', 'seriesName'], initialPage: location.state?.page || 1 });

  const load = () => apiFetch('/admin/tests')
    .then(d => setTests(d.tests || []))
    .catch(e => toast(e.message, 'error'))
    .finally(() => setLoading(false));
  const loadRef = useLatest(load);
  useEffect(() => {
    loadRef.current();
    apiFetch('/admin/passages/stats')
      .then(d => setPassageStats(d.stats))
      .catch(() => {});
  }, [loadRef]);

  async function toggleActive(id, isActive) {
    // Optimistic: flip it locally now (instant), roll back only if the PUT
    // fails. Re-fetching the whole /admin/tests list after every toggle was
    // what made hiding/showing feel slow.
    setTests(prev => prev.map(t => (t._id === id ? { ...t, isActive: !isActive } : t)));
    try {
      await apiFetch(`/admin/tests/${id}`, { method: 'PUT', body: JSON.stringify({ isActive: !isActive }) });
      toast(isActive ? 'Đã ẩn bộ đề' : 'Đã hiện bộ đề');
    } catch (e) {
      setTests(prev => prev.map(t => (t._id === id ? { ...t, isActive } : t)));
      toast(e.message, 'error');
    }
  }

  async function del(id, name) {
    confirm(`Xóa vĩnh viễn bộ đề "${name}"? Không thể khôi phục!`, async () => {
      try {
        await apiFetch(`/admin/tests/${id}/permanent`, { method: 'DELETE' });
        setTests(prev => prev.filter(t => t._id !== id));
        toast('Đã xóa vĩnh viễn');
      } catch (e) { toast(e.message, 'error'); }
    });
  }

  // Acts on everything matching the current search/status filter (not just
  // the current page) — if any of those are still visible, this hides all
  // of them; once they're all hidden, the same button flips to show all.
  const anyVisibleInFilter = filtered.some(t => t.isActive !== false);
  function bulkToggle() {
    if (filtered.length === 0) return;
    const targetActive = !anyVisibleInFilter;
    confirm(`${targetActive ? 'Hiện' : 'Ẩn'} tất cả ${filtered.length} bộ đề đang lọc?`, async () => {
      const ids = new Set(filtered.map(t => t._id));
      setTests(prev => prev.map(t => (ids.has(t._id) ? { ...t, isActive: targetActive } : t)));
      try {
        await apiFetch('/admin/tests/bulk-active', { method: 'PUT', body: JSON.stringify({ ids: [...ids], isActive: targetActive }) });
        toast(`Đã ${targetActive ? 'hiện' : 'ẩn'} ${ids.size} bộ đề`);
      } catch (e) { toast(e.message, 'error'); load(); } // resync on partial failure
    });
  }

  function copyLink(id) {
    // The React page itself — reading.html is gone (only a redirect stub).
    const url = `${FRONTEND_URL}/app/reading?testId=${id}`;
    navigator.clipboard.writeText(url)
      .then(() => toast('Đã copy link chia sẻ ✓'))
      .catch(() => toast(`Link: ${url}`, 'error'));
  }

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">Full đề Reading ({filteredCount})</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost" onClick={bulkToggle} disabled={filtered.length === 0}>
            {anyVisibleInFilter ? '🙈 Ẩn tất cả' : '👁 Hiện tất cả'}
          </button>
          <button className="btn btn-primary" onClick={() => navigate('/reading-tests/new', { state: { page } })}>+ Thêm bộ đề</button>
        </div>
      </div>

      {passageStats && (
        <div style={{ marginBottom: 16, padding: '10px 16px', background: 'var(--surface2)', borderRadius: 'var(--radius)', display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
          <span style={{ color: 'var(--text3)', fontWeight: 600 }}>Bài đọc hiện có:</span>
          {[1, 2, 3].map(n => {
            const key = `passage${n}`;
            const count = passageStats[key] ?? 0;
            return (
              <span key={n} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ fontWeight: 600, color: count === 0 ? 'var(--danger)' : 'var(--text)' }}>
                  {count === 0 ? '⚠️ ' : ''}Passage {n}:
                </span>
                <span className={`badge ${count === 0 ? 'badge-red' : count < 3 ? 'badge-blue' : 'badge-green'}`}>{count}</span>
              </span>
            );
          })}
          {[1,2,3].some(n => (passageStats[`passage${n}`] ?? 0) === 0) && (
            <span style={{ color: 'var(--danger)', fontSize: 12 }}>— Cần ít nhất 1 bài/category để học sinh có thể bắt đầu thi</span>
          )}
        </div>
      )}

      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10 }}>
        <input className="form-input search-input" placeholder="Tìm bộ đề, series..." value={search}
          onChange={e => setSearch(e.target.value)} style={{ maxWidth: 260 }} />
        <select className="form-input" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ width: 160 }}>
          <option value="">Tất cả trạng thái</option>
          <option value="active">Đang hoạt động</option>
          <option value="hidden">Đang ẩn</option>
        </select>
        <SortSelect value={sortBy} onChange={setSortBy} />
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>TÊN BỘ ĐỀ</th><th>SERIES</th><th>SỐ ĐỀ</th><th>TRẠNG THÁI</th><th>NGÀY TẠO</th><th></th></tr></thead>
          <tbody>
            {loading
              ? <tr><td colSpan={6} className="table-empty">Đang tải...</td></tr>
              : paged.length === 0
              ? <tr><td colSpan={6} className="table-empty">Không có bộ đề nào</td></tr>
              : paged.map(t => (
                <tr key={t._id}>
                  <td><strong>{t.name}</strong></td>
                  <td style={{ fontSize: 13, color: 'var(--text3)' }}>{t.seriesName || '–'}</td>
                  <td>{t.testNumber}</td>
                  <td>
                    <span className={`badge ${t.isActive !== false ? 'badge-green' : 'badge-gray'}`}>
                      <span className="dot" />{t.isActive !== false ? 'Hoạt động' : 'Ẩn'}
                    </span>
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text3)' }}>{formatDate(t.createdAt).split(' ')[0]}</td>
                  <td>
                    <div className="row-actions">
                      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => copyLink(t._id)} title="Copy link chia sẻ">🔗</button>
                      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => navigate(`/reading-tests/${t._id}`, { state: { page } })} title="Sửa">✏️</button>
                      <button className="btn btn-ghost btn-sm btn-icon" onClick={() => toggleActive(t._id, t.isActive !== false)} title={t.isActive !== false ? 'Ẩn' : 'Hiện'}>{t.isActive !== false ? '🙈' : '👁'}</button>
                      {isAdmin && <button className="btn btn-danger btn-sm btn-icon" onClick={() => del(t._id, t.name)} title="Xóa vĩnh viễn">🗑</button>}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <Pagination page={page} total={filteredCount} pageSize={pageSize} onPage={setPage} />
      </div>
    </>
  );
}
