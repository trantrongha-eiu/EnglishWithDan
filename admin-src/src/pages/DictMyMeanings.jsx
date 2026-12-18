import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks/useApi';
import Pagination from '../components/Pagination';
import { TableBody, EmptyState } from '../components/ui/States';
import { displayName, initials } from '../utils/format';

// "Nghĩa tự sửa" — meanings students typed themselves (✎ "Nghĩa của bạn") in
// the double-click dictionary popup. Read-only. GET /admin/dict-my-meanings.
// Used as Theo dõi luyện tập ?tab=meanings (every student) and, with
// `userId`, inside StudentDetail's "Từ vựng" tab (one student).

const PAGE_SIZE = 50;

function fmtTime(s) {
  return s ? new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

export default function DictMyMeanings({ userId }) {
  const one = !!userId;
  const [search, setSearch] = useState('');
  const [student, setStudent] = useState('');
  const [q, setQ] = useState({ search: '', student: '' });
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => { setQ({ search: search.trim(), student: student.trim() }); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search, student]);

  const qs = new URLSearchParams({ page, limit: PAGE_SIZE });
  if (userId) qs.set('userId', userId);
  if (q.search) qs.set('search', q.search);
  if (!one && q.student) qs.set('student', q.student);
  const { data, error, loading, reload } = useApi(`/admin/dict-my-meanings?${qs}`);
  const rows = data?.rows || [];
  const filtered = !!(q.search || q.student);

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">✏️ Nghĩa tự sửa{data ? ` — ${data.total} từ${one ? '' : ` · ${data.students} học sinh`}` : ''}</h2>
      </div>
      <p style={{ fontSize: 13, color: 'var(--text3)', margin: '-6px 0 14px', maxWidth: 900 }}>
        Nghĩa học sinh tự gõ trong popup tra từ (nút ✎ — "Nghĩa của bạn"), thay cho nghĩa máy dịch.
        Xem để phát hiện nghĩa sai hoặc từ học sinh hay hiểu nhầm. Mới sửa gần nhất ở trên.
      </p>

      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <input className="form-input search-input" placeholder="Tìm từ hoặc nghĩa..." value={search}
          onChange={e => setSearch(e.target.value)} style={{ maxWidth: 240 }} />
        {!one && (
          <input className="form-input search-input" placeholder="Tìm học sinh..." value={student}
            onChange={e => setStudent(e.target.value)} style={{ maxWidth: 240 }} />
        )}
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {!one && <th>HỌC SINH</th>}
              <th>TỪ</th>
              <th>NGHĨA HỌC SINH GÕ</th>
              <th>SỬA LÚC</th>
            </tr>
          </thead>
          <TableBody loading={loading} error={error} onRetry={reload} colSpan={one ? 3 : 4}
            empty={rows.length === 0 && (
              <EmptyState icon="✏️" title={filtered ? 'Không tìm thấy' : (one ? 'Học sinh chưa tự sửa nghĩa từ nào' : 'Chưa có học sinh nào tự sửa nghĩa')} />
            )}>
            {rows.map(r => (
              <tr key={r._id}>
                {!one && (
                  <td>
                    <Link to={`/students/${r.user._id}?tab=vocab`} style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'inherit' }}>
                      <span className="avatar-sm">{r.user.avatar ? <img src={r.user.avatar} alt="" /> : initials(r.user)}</span>
                      <span style={{ fontWeight: 600, fontSize: 13 }}>{displayName(r.user)}</span>
                    </Link>
                  </td>
                )}
                <td style={{ fontWeight: 700 }}>{r.word}</td>
                <td>{r.meaning}</td>
                <td className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtTime(r.updatedAt)}</td>
              </tr>
            ))}
          </TableBody>
        </table>
      </div>
      {data && data.total > PAGE_SIZE && (
        <Pagination page={page} total={data.total} pageSize={PAGE_SIZE} onPage={setPage} />
      )}
    </>
  );
}
