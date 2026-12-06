import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, formatDate } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import Pagination from '../components/Pagination';
import { bandBadge } from '../components/ui/badges';
import { formatDur } from '../utils/format';
import AttemptTitle from '../components/AttemptTitle';

const PAGE_SIZE = 25;

function studentName(u) {
  if (!u) return '–';
  return [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username || '–';
}

// Dedicated Reading attempts/analytics page — mirrors the shape
// listeningService's listAdminAttempts/getAdminAttemptsStats already
// compute for Listening (backend/services/readingService.js's Reading
// equivalent), but unlike Listening's, this one is actually wired up to a
// page: the generic "Lịch sử làm bài" (StudentHistory.jsx) already lists
// individual Reading attempts, but does no per-test aggregation or
// top-students leaderboard, which is what this page adds.
export default function ReadingStats() {
  const toast = useToast();
  const [tests, setTests] = useState([]);
  const [testId, setTestId] = useState('');
  const [stats, setStats] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/admin/tests').then(d => setTests(d.tests || [])).catch(() => {});
  }, []);

  // A newer test/page choice wins: switching from "Tất cả bộ đề" (the slow
  // aggregate) to one test let the older answer land last and show the
  // wrong numbers under the new choice.
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    const testQuery = testId ? `&testId=${testId}` : '';
    return Promise.all([
      apiFetch(`/admin/reading-tests/attempts/stats${testId ? `?testId=${testId}` : ''}`),
      apiFetch(`/admin/reading-tests/attempts?page=${page}&limit=${PAGE_SIZE}${testQuery}`),
    ])
      .then(([s, a]) => {
        if (seq !== loadSeq.current) return;
        setStats(s);
        setAttempts(a.attempts || []);
        setTotal(a.total || 0);
      })
      .catch(e => { if (seq === loadSeq.current) toast(e.message, 'error'); })
      .finally(() => { if (seq === loadSeq.current) setLoading(false); });
  }, [testId, page]); // eslint-disable-line react-hooks/exhaustive-deps

  // Flip loading=true synchronously during render (not in an effect) the
  // moment the query changes — same pattern as Task2Topics.jsx's load(),
  // which documents why: setLoading(true) directly inside the effect body
  // trips the set-state-in-effect lint rule, and comparing load's memoized
  // identity (instead of the actual query values) caused an infinite
  // render loop in production there.
  const [prevQuery, setPrevQuery] = useState([testId, page]);
  if (prevQuery[0] !== testId || prevQuery[1] !== page) {
    setPrevQuery([testId, page]);
    setLoading(true);
  }

  useEffect(() => { load(); }, [load]);

  function onTestChange(v) {
    setTestId(v);
    setPage(1);
  }

  const overview = stats?.overview || {};

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">Thống kê Reading</h2>
      </div>

      <div className="stats-row" style={{ marginBottom: 16 }}>
        <div className="stat-card blue">
          <div className="stat-label">Tổng lượt làm bài</div>
          <div className="stat-value">{overview.totalAttempts || 0}</div>
        </div>
        <div className="stat-card green">
          <div className="stat-label">Band trung bình</div>
          <div className="stat-value">{overview.avgBand ? overview.avgBand.toFixed(1) : '–'}</div>
        </div>
        <div className="stat-card yellow">
          <div className="stat-label">Đúng trung bình</div>
          <div className="stat-value">{overview.avgCorrect ? overview.avgCorrect.toFixed(1) : '–'}</div>
          <div className="stat-sub">/ 40 câu · chỉ tính bài làm full đề</div>
        </div>
        <div className="stat-card red">
          <div className="stat-label">Band cao nhất / thấp nhất</div>
          <div className="stat-value" style={{ fontSize: 20 }}>
            {overview.maxBand ?? '–'} / {overview.minBand ?? '–'}
          </div>
        </div>
      </div>

      <div className="filter-bar" style={{ marginBottom: 16, display: 'flex', gap: 10 }}>
        <select className="form-input" value={testId} onChange={e => onTestChange(e.target.value)} style={{ width: 280 }}>
          <option value="">Tất cả bộ đề</option>
          {tests.map(t => <option key={t._id} value={t._id}>{t.name}</option>)}
        </select>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr)', gap: 16, marginBottom: 20 }}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>BỘ ĐỀ</th><th>LƯỢT LÀM</th><th>BAND TB</th><th>ĐÚNG TB</th></tr></thead>
            <tbody>
              {!stats || stats.byTest.length === 0
                ? <tr><td colSpan={4} className="table-empty">{loading ? 'Đang tải...' : 'Không có dữ liệu'}</td></tr>
                : stats.byTest.map(t => (
                  <tr key={t._id}>
                    <td>{t.testName}</td>
                    <td style={{ textAlign: 'center' }}>{t.totalAttempts}</td>
                    <td>{bandBadge(t.avgBand)}</td>
                    <td style={{ textAlign: 'center' }}>{t.avgCorrect != null ? t.avgCorrect.toFixed(1) : '–'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>TOP HỌC SINH</th><th>BAND CAO NHẤT</th><th>LƯỢT LÀM</th></tr></thead>
            <tbody>
              {!stats || stats.topStudents.length === 0
                ? <tr><td colSpan={3} className="table-empty">{loading ? 'Đang tải...' : 'Không có dữ liệu'}</td></tr>
                : stats.topStudents.map(s => (
                  <tr key={s._id}>
                    <td>
                      <Link to={`/students/${s._id}`} style={{ fontWeight: 600, color: 'var(--text)' }}>{studentName(s.user)}</Link>
                      {s.user?.username && <div style={{ fontSize: 11, color: 'var(--text3)' }}>@{s.user.username}</div>}
                    </td>
                    <td>{bandBadge(s.bestBand)}</td>
                    <td style={{ textAlign: 'center' }}>{s.attempts}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>HỌC SINH</th><th>BỘ ĐỀ</th><th>NGÀY LÀM</th><th>THỜI GIAN</th><th>ĐÚNG/TỔNG</th><th>BAND</th>
            </tr>
          </thead>
          <tbody>
            {loading
              ? <tr><td colSpan={6} className="table-empty">Đang tải...</td></tr>
              : attempts.length === 0
                ? <tr><td colSpan={6} className="table-empty">Không có dữ liệu</td></tr>
                : attempts.map(a => (
                  <tr key={a._id}>
                    <td>
                      {a.userId?._id
                        ? <Link to={`/students/${a.userId._id}`} style={{ fontWeight: 700, color: 'var(--text)' }}>{studentName(a.userId)}</Link>
                        : <strong>{studentName(a.userId)}</strong>}
                      {a.userId?.username && <div style={{ fontSize: 11, color: 'var(--text3)' }}>@{a.userId.username}</div>}
                    </td>
                    <td>
                      <AttemptTitle h={{ _id: a._id, skill: 'reading', testName: a.testId?.name || 'Đã xóa' }} />
                      {a.parts?.length > 0 && <div style={{ fontSize: 11, color: 'var(--text3)' }}>Passage {a.parts.join(', ')} · band quy đổi</div>}
                    </td>
                    <td style={{ fontSize: 12 }}>{formatDate(a.endTime)}</td>
                    <td>{formatDur(a.duration)}</td>
                    <td>{a.correctCount}/{a.totalQuestions}</td>
                    <td>{bandBadge(a.bandScore)}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <Pagination page={page} total={total} pageSize={PAGE_SIZE} onPage={setPage} />
      </div>
    </>
  );
}
