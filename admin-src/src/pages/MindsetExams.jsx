import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch, FRONTEND_URL, formatDate } from '../utils/api';
import { useToast } from '../contexts/ToastContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import { useApi } from '../hooks/useApi';
import PageHeader from '../components/ui/PageHeader';
import Modal from '../components/ui/Modal';
import Pagination from '../components/Pagination';
import { ErrorState, EmptyState, Skeleton, TableBody } from '../components/ui/States';
import ReviewGradeModal from './submissionReviews/ReviewGradeModal';
import PrintTestPromptModal from '../components/PrintTestPromptModal';
import SpeakingPanel from './mindsetExams/SpeakingPanel';

// 📝 Bài thi Mindset — admin side of the midterm / final tests students take
// on /app/mindset-exam (backend services/courseExamAdminService.js,
// /api/admin/course-exams/*). Pick a test → its sittings by class / status /
// student, with the score of each part; open one ("Xem bài": answers + key,
// or progress while it runs), give a running one more minutes, hand it in,
// delete it (admin). The Writing part is graded right here with the usual
// "Chấm bài khóa học" form (ReviewGradeModal). "Xem đề + đáp án" shows the
// test itself with the key and the recordings' transcripts.
// 🔑 Mã vào thi: a test stays locked until a teacher sets a code here;
// students type it to START (resuming a running sitting never asks).
// "Khóa lại" clears it — e.g. once a class has finished.
// 📚 A class that has the test as homework in Lớp học starts without a code
// (exam.assignedClasses) — shown on the card and the access panel.
// 🎤 Tab "Speaking" (?tab=speaking): the test's separate Speaking part — no
// code, AI-graded on the student Speaking page; questions on / off / edit +
// every try with "Nghe / Chấm" (mindsetExams/SpeakingPanel.jsx).

const PAGE_SIZE = 50;
const STATUS_TABS = [
  { key: '', label: 'Tất cả lượt' },
  { key: 'submitted', label: '✅ Đã nộp' },
  { key: 'active', label: '⏳ Đang làm' },
  { key: 'best', label: '🏆 Điểm cao nhất mỗi học sinh' },
];
const PART_SHORT = { listening: '🎧 L', reading: '📖 R', language: '🧩 V&G' };
const PART_NAME = { listening: '🎧 Listening', reading: '📖 Reading', language: '🧩 Vocabulary & Grammar', writing: '✍️ Writing' };
const LETTERS = 'ABCDEFGHIJ';

const pct = (r) => (r && r.total ? Math.round((r.correct / r.total) * 100) : 0);
const tone = (p) => (p >= 80 ? 'badge-green' : p >= 50 ? 'badge-yellow' : 'badge-red');
function timeLeft(endsAt) {
  const s = Math.round((new Date(endsAt).getTime() - Date.now()) / 1000);
  if (s <= 0) return 'hết giờ';
  return `còn ${Math.floor(s / 60)}′${String(s % 60).padStart(2, '0')}″`;
}

function WritingCell({ w, onGrade }) {
  if (!w) return <span className="muted">–</span>;
  if (w.status === 'blank') return <span className="badge badge-gray">Bỏ trống</span>;
  if (w.status === 'missing') return <span className="muted">(hết hạn lưu)</span>;
  if (w.status === 'reviewed') {
    return <button type="button" className="badge badge-green" style={{ border: 0, cursor: 'pointer' }} onClick={onGrade} title="Xem / sửa điểm">Band {w.band ?? '–'}</button>;
  }
  return (
    <button type="button" className="btn btn-primary btn-sm" onClick={onGrade} title={w.aiBand != null ? `AI gợi ý Band ${w.aiBand}` : 'AI chưa chấm xong'}>
      ✍️ Chấm{w.aiBand != null ? ` (AI ${w.aiBand})` : ''}
    </button>
  );
}

// One question with the key (and the student's answer when there is one).
function KeyItem({ ex, it, n, withAnswer }) {
  const opt = (id) => {
    const o = (it.options || []).find((x) => x.id === id);
    return o && !/^[A-Z]$/.test(o.text) ? `${id}. ${o.text}` : String(id ?? '');
  };
  const mine = it.answer == null ? '' : ex.type === 'mcq' ? opt(it.answer) : [].concat(it.answer).join(' | ');
  return (
    <li style={{ padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border)', marginBottom: 6, background: withAnswer ? (it.correct ? 'rgba(16,185,129,.06)' : 'rgba(239,68,68,.05)') : undefined }}>
      <div style={{ fontSize: 13.5 }}><b>{n}.</b> {it.prompt}</div>
      {ex.type === 'mcq' && !withAnswer && (it.options || []).length > 0 && !(it.options || []).every((o) => /^[A-Z]$/.test(o.text)) && (
        <div className="muted" style={{ fontSize: 12.5 }}>{it.options.map((o, k) => `${o.id || LETTERS[k]}. ${o.text}`).join('   ')}</div>
      )}
      <div style={{ fontSize: 13, marginTop: 3 }}>
        {withAnswer && <>Học sinh: <b style={{ color: it.correct ? 'var(--green, #059669)' : 'var(--red, #dc2626)' }}>{mine || '(bỏ trống)'}</b>{' · '}</>}
        Đáp án: <b>{it.correctAnswer}</b>
      </div>
      {it.explanation && <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>💡 {it.explanation}</div>}
    </li>
  );
}

function ExamReview({ data, withAnswer, onGrade }) {
  const parts = (data.exam && data.exam.parts) || [];
  const [tab, setTab] = useState((parts[0] || {}).key);
  const startOf = useMemo(() => {
    const m = {}; let n = 1;
    for (const ex of data.exercises) { m[ex.code] = n; n += ex.items ? ex.items.length : 0; }
    return m;
  }, [data.exercises]);
  const seen = new Set();
  return (
    <div>
      <div className="tabs" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {parts.map((p) => (
          <button key={p.key} type="button" className={'btn btn-sm ' + (tab === p.key ? 'btn-primary' : 'btn-ghost')} onClick={() => setTab(p.key)}>{p.icon} {p.title}</button>
        ))}
      </div>
      {tab === 'listening' && (data.exam.audio || []).map((a) => (
        <details key={a.key} style={{ marginBottom: 8 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>🎧 {a.title} — audio + transcript</summary>
          <audio src={a.url} controls preload="none" style={{ width: '100%', margin: '6px 0' }} />
          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.6, background: 'var(--surface2)', borderRadius: 10, padding: '8px 12px' }}>{a.transcript}</div>
        </details>
      ))}
      {data.exercises.filter((ex) => ex.examPart === tab).map((ex) => {
        const text = ex.stimulus && ex.stimulus.text;
        const showText = text && !seen.has(text) && seen.add(text);
        if (!ex.items) {
          const w = ex.writing || {};
          return (
            <div key={ex.code}>
              <h4 style={{ margin: '8px 0 4px' }}>{ex.title}</h4>
              <div className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: 13 }}>{ex.instruction}</div>
              {withAnswer && (
                <>
                  <div style={{ margin: '8px 0', display: 'flex', gap: 8, alignItems: 'center' }}>
                    <b>Bài viết ({w.words || 0} từ)</b>
                    {ex.submissionId && w.status !== 'blank' && <button type="button" className="btn btn-primary btn-sm" onClick={() => onGrade(ex.submissionId)}>{w.status === 'reviewed' ? `Band ${w.band ?? '–'} · Sửa điểm` : '✍️ Chấm bài viết'}</button>}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.6, background: 'var(--surface2)', borderRadius: 10, padding: '10px 12px' }}>{w.text || '(bỏ trống)'}</div>
                </>
              )}
              {ex.sampleAnswer && (
                <details style={{ marginTop: 8 }}><summary style={{ cursor: 'pointer' }}>Bài mẫu</summary>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, marginTop: 6 }}>{ex.sampleAnswer}</div>
                </details>
              )}
            </div>
          );
        }
        return (
          <div key={ex.code} style={{ marginBottom: 12 }}>
            {showText && (
              <details style={{ marginBottom: 8 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>📖 {ex.stimulus.caption || 'Bài đọc'}</summary>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.65, marginTop: 6 }}>{text.replace(/\*\*/g, '')}</div>
              </details>
            )}
            <h4 style={{ margin: '8px 0 4px' }}>{ex.title}</h4>
            <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {ex.items.map((it, i) => <KeyItem key={it.id} ex={ex} it={it} n={startOf[ex.code] + i} withAnswer={withAnswer} />)}
            </ol>
          </div>
        );
      })}
    </div>
  );
}

function SessionModal({ id, onClose, onGrade }) {
  const { data, error, loading, reload } = useApi(`/admin/course-exams/sessions/${id}`);
  const s = data && data.session;
  return (
    <Modal title={data ? `📝 ${data.student.name} · ${data.lesson.title} · lần ${s.attempt}` : 'Bài làm'} onClose={onClose} width={900}>
      {loading && <Skeleton height={200} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && s.status !== 'submitted' && (
        <div>
          <p>⏳ Đang làm — bắt đầu {formatDate(s.startedAt)}, {timeLeft(s.endsAt)}. Lượt nghe đã dùng: {Object.entries(s.plays || {}).map(([k, v]) => `${k}: ${v}`).join(', ') || '0'}.</p>
          <table className="table"><thead><tr><th>Phần</th><th>Đã làm</th></tr></thead><tbody>
            {Object.entries(data.progress || {}).map(([k, v]) => <tr key={k}><td>{PART_NAME[k] || k}</td><td>{v.answered}/{v.total}</td></tr>)}
          </tbody></table>
        </div>
      )}
      {data && s.status === 'submitted' && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <span className={'badge ' + tone(s.result.percent)}>Tổng {s.result.correct}/{s.result.total} · {s.result.percent}%</span>
            {Object.entries(s.result.parts || {}).map(([k, r]) => <span key={k} className="badge badge-blue">{PART_SHORT[k] || k} {r.correct}/{r.total}</span>)}
            {s.autoSubmitted && <span className="badge badge-gray">Tự nộp khi hết giờ</span>}
            <span className="muted" style={{ fontSize: 12.5 }}>Nộp {formatDate(s.submittedAt)}</span>
          </div>
          <ExamReview data={data} withAnswer onGrade={onGrade} />
        </>
      )}
    </Modal>
  );
}

function PreviewModal({ code, onClose }) {
  const { data, error, loading, reload } = useApi(`/admin/course-exams/preview/${encodeURIComponent(code)}`);
  return (
    <Modal title={data ? `📄 ${data.lesson.title} — đề + đáp án` : 'Đề thi'} onClose={onClose} width={900}>
      {loading && <Skeleton height={200} />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && <ExamReview data={data} withAnswer={false} />}
    </Modal>
  );
}

function downloadCsv(rows, exam) {
  const parts = (exam.parts || []).filter((p) => p.key !== 'writing');
  const hasW = parts.length !== (exam.parts || []).length;
  const head = ['Học sinh', 'Username', 'Lần', 'Trạng thái', 'Bắt đầu', 'Nộp', ...parts.map((p) => p.title), 'Tổng đúng', 'Tổng câu', '%', ...(hasW ? ['Writing'] : [])];
  const lines = rows.map((r) => {
    const res = r.result || {};
    return [r.studentName, r.username, r.attempt, r.status === 'submitted' ? 'Đã nộp' : 'Đang làm',
      formatDate(r.startedAt), r.submittedAt ? formatDate(r.submittedAt) : '',
      ...parts.map((p) => { const x = (res.parts || {})[p.key]; return x ? `${x.correct}/${x.total}` : ''; }),
      res.correct ?? '', res.total ?? '', res.percent ?? '',
      ...(hasW ? [r.writing ? (r.writing.status === 'reviewed' ? `Band ${r.writing.band ?? ''}` : r.writing.status === 'blank' ? 'Bỏ trống' : 'Chờ chấm') : ''] : [])];
  });
  const csv = [head, ...lines].map((l) => l.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${exam.code}-ket-qua.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// 🔑 The selected test's access code: random / typed / lock.
function AccessPanel({ exam, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const code = exam.accessCode || '';
  const assigned = exam.assignedClasses || [];
  const save = async (body, msg) => {
    setBusy(true);
    try {
      const r = await apiFetch(`/admin/course-exams/${encodeURIComponent(exam.code)}/access`, { method: 'PUT', body: JSON.stringify(body) });
      toast(msg(r.accessCode));
      setTyped('');
      onChanged();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const copy = () => {
    try { navigator.clipboard.writeText(code).then(() => toast('Đã copy mã')); } catch { /* old browser */ }
  };
  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', borderLeft: `4px solid ${code ? 'var(--green, #059669)' : assigned.length ? 'var(--blue, #2563eb)' : 'var(--red, #dc2626)'}` }}>
      <div style={{ minWidth: 200 }}>
        <div className="muted" style={{ fontSize: 12, fontWeight: 700 }}>🔑 Mã vào thi — {exam.title}</div>
        {code ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span data-testid="exam-access-code" style={{ fontSize: 26, fontWeight: 900, letterSpacing: 4, fontFamily: 'ui-monospace, monospace' }}>{code}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={copy} title="Copy mã">📋</button>
          </div>
        ) : (
          <div style={{ fontWeight: 800, color: 'var(--red, #dc2626)' }}>{assigned.length ? '🔒 Chưa có mã: chỉ lớp được giao vào thi được' : '🔒 Đang khóa: học sinh chưa vào thi được'}</div>
        )}
        <div className="muted" style={{ fontSize: 12 }}>
          {code ? 'Học sinh nhập mã này để bắt đầu. Lượt đang làm dở không cần nhập lại.' : 'Đặt mã khi bắt đầu giờ thi, rồi đọc hoặc ghi mã lên bảng cho lớp.'}
        </div>
        <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="exam-assigned-classes">
          {assigned.length
            ? <>📚 Giao qua Lớp học (vào thẳng, không cần mã): <b>{assigned.map((c) => c.name).join(', ')}</b>. Lưu trữ bài tập để đóng lại.</>
            : <span className="muted">📚 Giao bài thi này trong Lớp học thì học sinh lớp đó vào thẳng, không cần mã.</span>}
        </div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }} data-testid="exam-staff-no-code">
          👩‍🏫 Giáo viên / admin vào thẳng trang thi học sinh (Mở trang học sinh ↗), không cần mã.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto' }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => save({ random: true }, (c) => `Mã mới: ${c}`)}>🎲 {code ? 'Đổi mã ngẫu nhiên' : 'Mở thi (tạo mã)'}</button>
        <input className="form-input" style={{ width: 130, textTransform: 'uppercase' }} placeholder="Tự đặt mã…" maxLength={12} value={typed}
          onChange={(e) => setTyped(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())} aria-label="Tự đặt mã vào thi" />
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy || typed.length < 4} onClick={() => save({ code: typed }, (c) => `Đã đặt mã ${c}`)}>Đặt mã</button>
        {code && (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy}
            onClick={() => confirm('Khóa bài thi? Học sinh sẽ không bắt đầu lượt mới được nữa (lượt đang làm dở vẫn làm tiếp và nộp bình thường).',
              () => save({ code: '' }, () => 'Đã khóa bài thi'))}>🔒 Khóa lại</button>
        )}
      </div>
    </div>
  );
}

export default function MindsetExams() {
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [params, setParams] = useSearchParams();
  const lesson = params.get('lesson') || '';
  const classId = params.get('class') || '';
  const tab = params.get('tab') === 'speaking' ? 'speaking' : 'written';
  const [spGrade, setSpGrade] = useState(null); // SpeakingAttempt id in the "Chấm" modal
  const [spReload, setSpReload] = useState(0);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [printFor, setPrintFor] = useState(null); // exam whose "Prompt soạn đề in" box is open
  const [grade, setGrade] = useState(null);
  const [busy, setBusy] = useState('');

  const { data: list, error: listErr, loading: listLoading, reload: reloadList } = useApi('/admin/course-exams');
  const exams = list?.exams || [];
  const exam = exams.find((e) => e.code === lesson) || exams[0] || null;
  // Mindset 1/2 tests are Reading & Listening books — no Writing part
  const hasWriting = !!exam && exam.parts.some((p) => p.key === 'writing');

  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);
  // back to page 1 when a filter changes (adjust during render, as Users.jsx)
  const [prev, setPrev] = useState('');
  const fkey = [exam?.code, classId, status, q].join('|');
  if (prev !== fkey) { setPrev(fkey); if (page !== 1) setPage(1); }

  const url = useMemo(() => {
    if (!exam) return null;
    const p = new URLSearchParams({ lesson: exam.code, page: String(page), limit: String(PAGE_SIZE) });
    if (classId) p.set('classId', classId);
    if (status === 'best') p.set('view', 'best'); else if (status) p.set('status', status);
    if (q) p.set('search', q);
    return `/admin/course-exams/sessions?${p}`;
  }, [exam, classId, status, q, page]);
  const { data, error, loading, reload } = useApi(url);
  const rows = data?.sessions || [];
  const refresh = () => { reload(); reloadList(); };

  const act = async (key, fn, okMsg) => {
    setBusy(key);
    try { await fn(); toast(okMsg); refresh(); } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); }
  };
  const extend = (r) => {
    const v = window.prompt(`Gia hạn cho ${r.studentName} thêm bao nhiêu phút?`, '10');
    if (!v) return;
    act(r.id + 'x', () => apiFetch(`/admin/course-exams/sessions/${r.id}/extend`, { method: 'POST', body: JSON.stringify({ minutes: Number(v) }) }), `Đã gia hạn ${v} phút`);
  };
  const handIn = (r) => confirm(`Nộp hộ bài thi của ${r.studentName}? Bài được chấm với những câu đã tự lưu.`,
    () => act(r.id + 's', () => apiFetch(`/admin/course-exams/sessions/${r.id}/submit`, { method: 'POST' }), 'Đã nộp bài'));
  const remove = (r) => confirm(`Xoá lượt thi lần ${r.attempt} của ${r.studentName}? Điểm từng bài vẫn còn trong lịch sử khóa học, nhưng lượt này biến khỏi danh sách và học sinh không xem lại kết quả được nữa.`,
    () => act(r.id + 'd', () => apiFetch(`/admin/course-exams/sessions/${r.id}`, { method: 'DELETE' }), 'Đã xoá lượt thi'));

  const setParam = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  return (
    <div>
      <PageHeader title="📝 Bài thi Mindset (Midterm / Final)"
        subtitle="Kết quả từng lượt thi theo lớp, chấm phần Writing, gia hạn / nộp hộ lượt đang làm, xem đề kèm đáp án."
        actions={exam && (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreview(exam.code)}>📄 Xem đề + đáp án</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPrintFor(exam)}
              title="Copy prompt có sẵn đề này để AI ngoài (ChatGPT / Gemini / Claude) soạn đề tương tự in ra giấy">🖨️ Prompt soạn đề in</button>
            <a className="btn btn-ghost btn-sm" href={`${FRONTEND_URL}/app/mindset-exam?lesson=${encodeURIComponent(exam.code)}`} target="_blank" rel="noreferrer">Mở trang học sinh ↗</a>
          </>
        )} />
      {printFor && <PrintTestPromptModal lessonCode={printFor.code} courseCode={printFor.courseCode} onClose={() => setPrintFor(null)} />}

      {listLoading && <Skeleton height={90} />}
      {listErr && <ErrorState error={listErr} onRetry={reloadList} />}
      {list && !exams.length && <EmptyState icon="📝" title="Chưa có bài thi nào">Seed khóa Mindset (scripts/seedCourse.js mindset0) để có bài Midterm.</EmptyState>}

      {!!exams.length && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 10, marginBottom: 16 }}>
          {exams.map((e) => (
            <button key={e.code} type="button" className="card" onClick={() => setParam('lesson', e.code)}
              style={{ textAlign: 'left', cursor: 'pointer', padding: 14, border: e.code === exam?.code ? '2px solid var(--brand, #e53935)' : undefined }}>
              <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>{e.courseCode} · {e.kind === 'final' ? 'Final' : 'Midterm'} · {e.minutes}′</div>
              <div style={{ fontWeight: 800, margin: '2px 0 6px' }}>{e.title}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
                <span className="badge badge-blue">{e.students} học sinh</span>
                <span className="badge badge-green">{e.submitted} đã nộp</span>
                {e.running > 0 && <span className="badge badge-yellow">{e.running} đang làm</span>}
                {e.avgPercent != null && <span className={'badge ' + tone(e.avgPercent)}>TB {e.avgPercent}%</span>}
                {e.writingPending > 0 && <span className="badge badge-red">✍️ {e.writingPending} chờ chấm</span>}
                {e.accessCode ? <span className="badge badge-green">🔑 {e.accessCode}</span> : !(e.assignedClasses || []).length && <span className="badge badge-gray">🔒 Đang khóa</span>}
                {(e.assignedClasses || []).length > 0 && <span className="badge badge-blue" title={e.assignedClasses.map((c) => c.name).join(', ')}>📚 {e.assignedClasses.length} lớp được giao</span>}
                {e.speaking && (e.speaking.enabled
                  ? <span className="badge badge-blue" title="Phần thi Speaking riêng (không cần mã)">🎤 {e.speaking.attempts} bài{e.speaking.avgBand != null ? ` · TB ${e.speaking.avgBand}` : ''}{e.speaking.held ? ` · ⏳ ${e.speaking.held} chờ duyệt` : ''}</span>
                  : <span className="badge badge-gray">🎤 Speaking tắt</span>)}
              </div>
            </button>
          ))}
        </div>
      )}

      {exam && (
        <>
          <div className="tabs" role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            <button type="button" role="tab" aria-selected={tab === 'written'} className={'btn btn-sm ' + (tab === 'written' ? 'btn-primary' : 'btn-ghost')} onClick={() => setParam('tab', '')}>📝 Bài thi {exam.minutes}′ (L · R · V&G{hasWriting ? ' · W' : ''})</button>
            <button type="button" role="tab" aria-selected={tab === 'speaking'} className={'btn btn-sm ' + (tab === 'speaking' ? 'btn-primary' : 'btn-ghost')} onClick={() => setParam('tab', 'speaking')} data-testid="exam-tab-speaking">🎤 Speaking (thi riêng)</button>
          </div>
          {tab === 'written' && <AccessPanel exam={exam} onChanged={reloadList} />}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            <select className="form-input" style={{ width: 220 }} value={classId} onChange={(e) => setParam('class', e.target.value)} aria-label="Lớp">
              <option value="">Tất cả học sinh</option>
              {(list?.classes || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {tab === 'written' && STATUS_TABS.map((t) => (
              <button key={t.key} type="button" className={'btn btn-sm ' + (status === t.key ? 'btn-primary' : 'btn-ghost')} onClick={() => setStatus(t.key)}>{t.label}</button>
            ))}
            <input className="form-input" style={{ width: 220 }} placeholder="Tìm học sinh…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => (tab === 'speaking' ? setSpReload((n) => n + 1) : reload())}>↻ Làm mới</button>
            {tab === 'written' && <button type="button" className="btn btn-ghost btn-sm" disabled={!rows.length} onClick={() => downloadCsv(rows, exam)}>⬇️ CSV trang này</button>}
          </div>

          {tab === 'speaking' && (
            <SpeakingPanel exam={exam} classId={classId} q={q} reloadKey={spReload} onChanged={reloadList} onGrade={setSpGrade} />
          )}
          {tab === 'written' && <>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Học sinh</th><th>Lần</th><th>Thời gian</th>
                  {exam.parts.filter((p) => p.key !== 'writing').map((p) => <th key={p.key}>{p.icon} {p.title}</th>)}
                  <th>Tổng</th>{hasWriting && <th>✍️ Writing</th>}<th />
                </tr>
              </thead>
              <TableBody loading={loading} error={error} onRetry={reload} colSpan={exam.parts.filter((p) => p.key !== 'writing').length + (hasWriting ? 6 : 5)}
                empty={!rows.length && <EmptyState icon="📭" title="Chưa có lượt thi nào" />}>
                {rows.map((r) => {
                  const res = r.result || {};
                  return (
                    <tr key={r.id}>
                      <td><b>{r.studentName}</b>{r.username && <div className="muted" style={{ fontSize: 12 }}>@{r.username}</div>}</td>
                      <td>{r.attempt}</td>
                      <td style={{ fontSize: 12.5 }}>
                        {formatDate(r.startedAt)}
                        <div className="muted">
                          {r.status === 'submitted'
                            ? <>nộp {formatDate(r.submittedAt)}{r.autoSubmitted ? ' · tự nộp' : ''}</>
                            : <span className="badge badge-yellow">⏳ Đang làm · {timeLeft(r.endsAt)}</span>}
                        </div>
                      </td>
                      {exam.parts.filter((p) => p.key !== 'writing').map((p) => {
                        const x = (res.parts || {})[p.key];
                        return <td key={p.key}>{x ? <span title={`${pct(x)}%`}>{x.correct}/{x.total}</span> : <span className="muted">–</span>}</td>;
                      })}
                      <td>{r.status === 'submitted' ? <span className={'badge ' + tone(res.percent)}>{res.percent}%</span> : <span className="muted">–</span>}</td>
                      {hasWriting && <td><WritingCell w={r.writing} onGrade={() => r.writing?.submissionId && setGrade(r.writing.submissionId)} /></td>}
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenId(r.id)}>Xem bài</button>
                        {r.status === 'active' && (
                          <>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => extend(r)} title="Cho thêm thời gian">⏱ +</button>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => handIn(r)}>Nộp hộ</button>
                          </>
                        )}
                        {isAdmin && <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => remove(r)} title="Xoá lượt thi" aria-label="Xoá lượt thi">🗑</button>}
                      </td>
                    </tr>
                  );
                })}
              </TableBody>
            </table>
          </div>
          <Pagination page={page} total={data?.total || 0} pageSize={PAGE_SIZE} onPage={setPage} />

          {classId && data?.notTaken && (
            <div className="card" style={{ marginTop: 14, padding: 14 }}>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>🙋 Chưa nộp bài ({data.notTaken.length})</div>
              {data.notTaken.length
                ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {data.notTaken.map((s) => <span key={s.userId} className={'badge ' + (s.running ? 'badge-yellow' : 'badge-gray')}>{s.studentName}{s.running ? ' · đang làm' : ''}</span>)}
                  </div>
                : <span className="muted">Cả lớp đã nộp 🎉</span>}
            </div>
          )}
          </>}
        </>
      )}

      {openId && <SessionModal id={openId} onClose={() => setOpenId(null)} onGrade={(sid) => setGrade(sid)} />}
      {preview && <PreviewModal code={preview} onClose={() => setPreview(null)} />}
      {spGrade && <ReviewGradeModal source="speaking" id={spGrade} onClose={() => setSpGrade(null)} onSaved={() => { setSpGrade(null); setSpReload((n) => n + 1); }} />}
      {grade && <ReviewGradeModal source="course" id={grade} onClose={() => setGrade(null)} onSaved={() => { setGrade(null); refresh(); }} />}
    </div>
  );
}
