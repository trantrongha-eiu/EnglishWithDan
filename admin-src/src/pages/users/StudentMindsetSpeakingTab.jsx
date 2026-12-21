import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDate } from '../../utils/api';
import { useApi } from '../../hooks/useApi';
import Pagination from '../../components/Pagination';
import { EmptyState, TableBody } from '../../components/ui/States';
import ReviewGradeModal from '../submissionReviews/ReviewGradeModal';

// Hồ sơ học sinh › 🎤 Thi Speaking Mindset (2026-12-21): every try this
// student made at a Mindset midterm / final test's Speaking part (all 6
// tests), newest first — status (AI đang chấm / chờ duyệt / đã duyệt), AI
// band + criteria, the teacher's band, and "Nghe & Duyệt" (the usual review
// modal: recordings, transcript, AI feedback, confirm → sent to the student).
// Backend: GET /admin/course-exams/speaking-attempts?userId= (services/
// courseExamSpeakingService.listAttempts).

const PAGE_SIZE = 30;
const bandTone = (b) => (b >= 6.5 ? 'badge-green' : b >= 5 ? 'badge-yellow' : 'badge-red');

function Status({ a }) {
  if (a.teacherBand != null || a.reviewerName) return <span className="badge badge-blue">✅ Đã duyệt{a.reviewerName ? ` · ${a.reviewerName}` : ''}</span>;
  if (a.status === 'pending') return <span className="badge badge-yellow">{a.queued ? '⏳ AI đang bận' : '⏳ AI đang chấm'}</span>;
  if (a.held) return <span className="badge badge-yellow">{a.status === 'error' ? '🧑‍🏫 Chờ GV nghe & chấm' : '🧑‍🏫 Chờ duyệt'}</span>;
  return <span className="muted" style={{ fontSize: 12 }}>AI đã gửi HS</span>;
}

export default function StudentMindsetSpeakingTab({ id }) {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [grade, setGrade] = useState(null);
  const { data, error, loading, refreshing, reload: refetch } = useApi(`/admin/course-exams/speaking-attempts?userId=${id}&page=${page}&limit=${PAGE_SIZE}&r=${reload}`);
  const rows = data?.attempts || [];
  const held = rows.filter((a) => a.held && a.teacherBand == null).length;

  return (
    <div className="panel" style={{ padding: 16 }} data-testid="student-mindset-speaking">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ fontWeight: 800 }}>🎤 Lịch sử thi Speaking — bài thi Mindset (Giữa kỳ / Cuối kỳ)</div>
        {held > 0 && <span className="badge badge-yellow">⏳ {held} bài chờ duyệt</span>}
        <Link to="/mindset-exams?tab=speaking" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }}>Trang Bài thi Mindset ›</Link>
      </div>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>
        Học sinh chỉ thấy điểm sau khi giáo viên duyệt. “Nghe & Duyệt” mở bản ghi từng câu, transcript, nhận xét AI — kiểm tra/sửa điểm rồi gửi.
      </p>
      <div className={`table-wrap${refreshing ? ' is-refreshing' : ''}`}>
        <table className="table">
          <thead><tr><th>Bài thi</th><th>Ngày thi</th><th>Thời lượng</th><th>Band AI</th><th>Giáo viên</th><th>Trạng thái</th><th /></tr></thead>
          <TableBody loading={loading} error={error} onRetry={refetch} colSpan={7}
            empty={!rows.length && <EmptyState icon="🎤" title="Học sinh chưa thi Speaking bài thi Mindset nào" />}>
            {rows.map((a) => {
              const s = a.scores || {};
              const needs = a.held && a.teacherBand == null && !a.reviewerName;
              return (
                <tr key={a.id}>
                  <td><b>{a.lesson?.title || a.lesson?.code}</b><div className="muted" style={{ fontSize: 11.5 }}>{a.lesson?.code}</div></td>
                  <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{formatDate(a.createdAt)}</td>
                  <td style={{ fontSize: 12.5 }}>{a.duration ? `${Math.floor(a.duration / 60)}′${String(a.duration % 60).padStart(2, '0')}″` : '–'}<div className="muted">{a.clips} bản ghi</div></td>
                  <td>{a.band != null
                    ? <><span className={'badge ' + bandTone(a.band)}>{a.band}</span><div className="muted" style={{ fontSize: 11.5 }}>F {s.fluency ?? '–'} · L {s.vocabulary ?? '–'} · G {s.grammar ?? '–'} · P {s.pronunciation ?? '–'}</div></>
                    : <span className="muted">–</span>}</td>
                  <td>{a.teacherBand != null ? <span className="badge badge-blue">Band {a.teacherBand}</span> : <span className="muted">–</span>}</td>
                  <td><Status a={a} /></td>
                  <td><button type="button" className={'btn btn-sm ' + (needs ? 'btn-primary' : 'btn-ghost')} onClick={() => setGrade(a.id)}>{needs ? '🎧 Nghe & Duyệt' : '🎧 Nghe / Chấm'}</button></td>
                </tr>
              );
            })}
          </TableBody>
        </table>
      </div>
      <Pagination page={page} total={data?.total || 0} pageSize={PAGE_SIZE} onPage={setPage} />
      {grade && <ReviewGradeModal source="speaking" id={grade} onClose={() => setGrade(null)} onSaved={() => { setGrade(null); setReload((n) => n + 1); }} />}
    </div>
  );
}
