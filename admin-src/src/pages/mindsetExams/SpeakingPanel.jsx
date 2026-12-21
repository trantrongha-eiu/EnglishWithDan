import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, formatDate } from '../../utils/api';
import { useToast } from '../../contexts/ToastContext';
import { useConfirm } from '../../components/ConfirmDialog';
import { useApi } from '../../hooks/useApi';
import Modal from '../../components/ui/Modal';
import Pagination from '../../components/Pagination';
import { EmptyState, ErrorState, Skeleton, TableBody } from '../../components/ui/States';

// 🎤 Speaking part of one Mindset midterm / final test — a separate short
// test (3–5′, Part 1 → cue card → Part 3; every answer has a time cap), NO
// access code, run and AI-graded on the student Speaking page
// (/app/speaking?mindsetExam=<code> — "📋 Copy link" gives teachers that
// URL to send to students). The AI grade is HELD: students see nothing until
// a teacher confirms it here ("Duyệt" per try, or "Duyệt tất cả theo AI").
// Backend: services/courseExamSpeakingService.js.
//   • Bật / Tắt for students, the questions (default set from
//     data/mindsetExamSpeaking.js, or the teacher's copy), "Sửa câu hỏi",
//     "Khôi phục mặc định"
//   • every try: AI band + criteria, recordings count, teacher band —
//     "Nghe / Chấm" opens the usual review modal (recordings, transcript,
//     AI feedback, teacher grade) via onGrade(attemptId)

const PAGE_SIZE = 50;
const toLines = (a) => (a || []).join('\n');
const fromLines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const bandTone = (b) => (b >= 6.5 ? 'badge-green' : b >= 5 ? 'badge-yellow' : 'badge-red');
// The student link of a test's Speaking part (send it to students; it opens
// the exam straight away, no code). Same origin as the admin app.
const speakingExamUrl = (code) => `${window.location.origin}/app/speaking?mindsetExam=${encodeURIComponent(code)}`;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function QuestionsView({ sp }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10, fontSize: 13.5 }}>
      <div>
        <b>💬 Part 1</b>
        {(sp.part1 || []).map((t, i) => (
          <div key={i} style={{ marginTop: 4 }}>
            <div className="muted" style={{ fontWeight: 700, fontSize: 12.5 }}>{t.topic}</div>
            <ol style={{ margin: '2px 0 0', paddingLeft: 18 }}>{(t.questions || []).map((q, k) => <li key={k}>{q}</li>)}</ol>
          </div>
        ))}
      </div>
      <div>
        <b>🗂️ Part 2 — cue card</b>
        {sp.part2 && (
          <div style={{ marginTop: 4, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 10 }}>
            <div className="muted" style={{ fontWeight: 700, fontSize: 12.5 }}>{sp.part2.topic}</div>
            <div style={{ fontWeight: 700 }}>{sp.part2.question}</div>
            <div>You should say:</div>
            <ul style={{ margin: '2px 0', paddingLeft: 18 }}>{(sp.part2.bullets || []).map((b, k) => <li key={k}>{b}</li>)}</ul>
            {sp.part2.explain && <div>and explain {sp.part2.explain}.</div>}
          </div>
        )}
      </div>
      <div>
        <b>💬 Part 3</b>
        {sp.part3 && (
          <div style={{ marginTop: 4 }}>
            <div className="muted" style={{ fontWeight: 700, fontSize: 12.5 }}>{sp.part3.topic}</div>
            <ol style={{ margin: '2px 0 0', paddingLeft: 18 }}>{(sp.part3.questions || []).map((q, k) => <li key={k}>{q}</li>)}</ol>
          </div>
        )}
      </div>
    </div>
  );
}

function EditModal({ code, sp, onClose, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [p1, setP1] = useState(() => (sp.part1 || []).map((t) => ({ topic: t.topic || '', questions: toLines(t.questions) })));
  const [p2, setP2] = useState(() => ({ topic: sp.part2?.topic || '', question: sp.part2?.question || '', bullets: toLines(sp.part2?.bullets), explain: sp.part2?.explain || '' }));
  const [p3, setP3] = useState(() => ({ topic: sp.part3?.topic || '', questions: toLines(sp.part3?.questions) }));
  const setTopic = (i, k, v) => setP1((list) => list.map((t, j) => (j === i ? { ...t, [k]: v } : t)));

  const save = async () => {
    setBusy(true);
    try {
      await apiFetch(`/admin/course-exams/${encodeURIComponent(code)}/speaking`, {
        method: 'PUT',
        body: JSON.stringify({
          part1: p1.map((t) => ({ topic: t.topic, questions: fromLines(t.questions) })),
          part2: { topic: p2.topic, question: p2.question, bullets: fromLines(p2.bullets), explain: p2.explain },
          part3: { topic: p3.topic, questions: fromLines(p3.questions) },
        }),
      });
      toast('Đã lưu câu hỏi Speaking');
      onSaved();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const label = { fontSize: 12.5, fontWeight: 700, display: 'block', margin: '8px 0 3px' };
  return (
    <Modal title="✏️ Sửa câu hỏi Speaking" onClose={onClose} width={760} busy={busy}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Huỷ</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
      </>}>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>Mỗi dòng một câu hỏi. Phần nói tối đa 5 phút (chưa tính {Math.round((sp.timing?.part2Prep ?? 120) / 60)} phút chuẩn bị Part 2) — mỗi câu Part 1 tối đa {sp.timing?.part1 ?? 25}″, Part 2 nói tối đa {sp.timing?.part2Speak ?? 60}″, mỗi câu Part 3 tối đa {sp.timing?.part3 ?? 40}″ (hết giờ tự chuyển câu). Vừa đủ: Part 1 khoảng 4 câu, 1 cue card, Part 3 khoảng 2 câu — dài hơn thì hệ thống không cho lưu. Đề cố định: mọi học sinh, mọi lần thi lại đều là đề này. Học sinh đã thi rồi vẫn giữ đề cũ trong bài làm của mình.</p>
      <h4 style={{ margin: '6px 0' }}>💬 Part 1</h4>
      {p1.map((t, i) => (
        <div key={i} className="card" style={{ padding: 10, marginBottom: 8 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="form-input" placeholder="Chủ đề (vd. Daily life)" value={t.topic} onChange={(e) => setTopic(i, 'topic', e.target.value)} aria-label={`Chủ đề Part 1 số ${i + 1}`} />
            {p1.length > 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setP1((l) => l.filter((_, j) => j !== i))} aria-label="Xoá chủ đề">🗑</button>}
          </div>
          <textarea className="form-input" rows={3} style={{ marginTop: 6 }} value={t.questions} onChange={(e) => setTopic(i, 'questions', e.target.value)} aria-label={`Câu hỏi chủ đề ${i + 1}`} />
        </div>
      ))}
      {p1.length < 4 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setP1((l) => [...l, { topic: '', questions: '' }])}>+ Thêm chủ đề Part 1</button>}

      <h4 style={{ margin: '14px 0 6px' }}>🗂️ Part 2 — cue card</h4>
      <label style={label} htmlFor="sp-p2-topic">Chủ đề</label>
      <input id="sp-p2-topic" className="form-input" value={p2.topic} onChange={(e) => setP2({ ...p2, topic: e.target.value })} />
      <label style={label} htmlFor="sp-p2-q">Đề (Describe …)</label>
      <input id="sp-p2-q" className="form-input" value={p2.question} onChange={(e) => setP2({ ...p2, question: e.target.value })} />
      <label style={label} htmlFor="sp-p2-b">You should say: (mỗi dòng một ý)</label>
      <textarea id="sp-p2-b" className="form-input" rows={3} value={p2.bullets} onChange={(e) => setP2({ ...p2, bullets: e.target.value })} />
      <label style={label} htmlFor="sp-p2-e">and explain …</label>
      <input id="sp-p2-e" className="form-input" value={p2.explain} onChange={(e) => setP2({ ...p2, explain: e.target.value })} />

      <h4 style={{ margin: '14px 0 6px' }}>💬 Part 3</h4>
      <label style={label} htmlFor="sp-p3-topic">Chủ đề</label>
      <input id="sp-p3-topic" className="form-input" value={p3.topic} onChange={(e) => setP3({ ...p3, topic: e.target.value })} />
      <label style={label} htmlFor="sp-p3-q">Câu hỏi (mỗi dòng một câu)</label>
      <textarea id="sp-p3-q" className="form-input" rows={4} value={p3.questions} onChange={(e) => setP3({ ...p3, questions: e.target.value })} />
    </Modal>
  );
}

function BandCell({ a }) {
  if (a.band != null) {
    const s = a.scores || {};
    return (
      <span title={`F ${s.fluency ?? '–'} · L ${s.vocabulary ?? '–'} · G ${s.grammar ?? '–'} · P ${s.pronunciation ?? '–'}`}>
        <span className={'badge ' + bandTone(a.band)}>{a.band}</span>
        <div className="muted" style={{ fontSize: 11.5 }}>F {s.fluency ?? '–'} · L {s.vocabulary ?? '–'} · G {s.grammar ?? '–'} · P {s.pronunciation ?? '–'}</div>
      </span>
    );
  }
  if (a.status === 'pending') return <span className="badge badge-yellow">{a.queued ? 'Chờ AI (đang bận)' : 'Đang chấm…'}</span>;
  return <span className="badge badge-red">AI chưa chấm được</span>;
}

export default function SpeakingPanel({ exam, classId, q, onGrade, reloadKey, onChanged }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(false);
  const [showQ, setShowQ] = useState(false);
  const [busy, setBusy] = useState(false);
  const [onlyHeld, setOnlyHeld] = useState(false);
  const code = exam.code;
  const link = speakingExamUrl(code);
  const copyLink = async () => toast((await copyText(link)) ? 'Đã copy link thi Speaking — dán gửi cho học sinh' : 'Không copy được — hãy bôi đen link và copy tay', 'info');
  // back to page 1 when the test / class / search changes (as MindsetExams)
  const fkey = [code, classId, q, onlyHeld].join('|');
  const [prev, setPrev] = useState(fkey);
  if (prev !== fkey) { setPrev(fkey); if (page !== 1) setPage(1); }

  const cfgApi = useApi(`/admin/course-exams/${encodeURIComponent(code)}/speaking`);
  const sp = cfgApi.data?.speaking || null;
  const p = new URLSearchParams({ lesson: code, page: String(page), limit: String(PAGE_SIZE) });
  if (classId) p.set('classId', classId);
  if (q) p.set('search', q);
  if (onlyHeld) p.set('status', 'held');
  const listApi = useApi(`/admin/course-exams/speaking-attempts?${p}&r=${reloadKey || 0}`);
  const rows = listApi.data?.attempts || [];

  const put = async (body, msg) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/course-exams/${encodeURIComponent(code)}/speaking`, { method: 'PUT', body: JSON.stringify(body) });
      toast(msg);
      cfgApi.reload(); onChanged?.();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const heldReady = rows.filter((a) => a.held && a.band != null).length;
  const confirmAll = () => confirm('Duyệt tất cả bài đang chờ (đã có điểm AI) theo đúng điểm AI và gửi cho học sinh? Bài AI chưa chấm được vẫn chờ bạn nghe và chấm tay.', async () => {
    setBusy(true);
    try {
      const r = await apiFetch(`/admin/course-exams/${encodeURIComponent(code)}/speaking/confirm-ai`, {
        method: 'POST', body: JSON.stringify({ classId: classId || undefined, search: q || undefined }),
      });
      toast(`Đã duyệt & gửi ${r.sent} bài${r.failed ? ` · ${r.failed} lỗi` : ''}`, r.failed ? 'error' : 'success');
      listApi.reload(); onChanged?.();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  });
  const reset = () => confirm('Khôi phục câu hỏi Speaking mặc định của bài thi này? Câu hỏi bạn đã sửa sẽ mất.', async () => {
    setBusy(true);
    try {
      await apiFetch(`/admin/course-exams/${encodeURIComponent(code)}/speaking/reset`, { method: 'POST' });
      toast('Đã khôi phục đề mặc định');
      cfgApi.reload();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  });

  if (cfgApi.loading) return <Skeleton height={120} />;
  if (cfgApi.error) return <ErrorState error={cfgApi.error} onRetry={cfgApi.reload} />;
  if (!sp) return <EmptyState icon="🎤" title="Bài thi này chưa có phần Speaking" />;

  return (
    <div data-testid="exam-speaking-panel">
      <div className="card" style={{ padding: 14, marginBottom: 12, borderLeft: `4px solid ${sp.enabled ? 'var(--green, #059669)' : 'var(--red, #dc2626)'}` }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 800 }}>🎤 Speaking — thi riêng, không cần mã · {sp.minutes.min}–{sp.minutes.max} phút nói{sp.prepSeconds ? ` + ${Math.round(sp.prepSeconds / 60)}′ chuẩn bị Part 2` : ''}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {sp.enabled ? 'Đang mở: học sinh vào thi từ trang bài thi hoặc thẻ bài thi trong khóa học.' : '🔒 Đang tắt: học sinh không thấy phần Speaking.'}
              {' '}AI chấm xong thì bài <b>chờ giáo viên duyệt</b>: học sinh chỉ thấy điểm + nhận xét sau khi bạn bấm “Duyệt” (nghe lại, sửa điểm nếu cần) hoặc “Duyệt tất cả theo AI”.
              {' '}{sp.custom ? <b>Đề do giáo viên sửa{sp.updatedAt ? ` (${formatDate(sp.updatedAt)})` : ''}.</b> : 'Đề mặc định theo giáo trình.'}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }} data-testid="exam-speaking-link">
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>🔗 Link vào thi:</span>
              <input className="form-input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Link thi Speaking cho học sinh"
                style={{ flex: '1 1 320px', maxWidth: 520, fontSize: 12.5, padding: '4px 8px' }} />
              <button type="button" className="btn btn-primary btn-sm" onClick={copyLink} data-testid="exam-speaking-copy">📋 Copy link</button>
              <a className="btn btn-ghost btn-sm" href={link} target="_blank" rel="noreferrer">↗ Mở thử</a>
            </div>
            <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="exam-speaking-assigned">
              {(exam.speakingAssignedClasses || []).length
                ? <>📚 Đã giao qua Lớp học cho: <b>{exam.speakingAssignedClasses.map((c) => c.name).join(', ')}</b></>
                : <span className="muted">📚 Chưa giao cho lớp nào — giao ở Lớp học › Bài tập › “Mindset – Speaking bài thi Giữa kỳ / Cuối kỳ” (tự tick khi nộp đủ câu).</span>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowQ((v) => !v)}>{showQ ? 'Ẩn đề' : '👁 Xem đề'}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing(true)}>✏️ Sửa câu hỏi</button>
            {sp.custom && sp.hasDefault && <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={reset}>↺ Khôi phục mặc định</button>}
            <button type="button" className={'btn btn-sm ' + (sp.enabled ? 'btn-danger' : 'btn-primary')} disabled={busy}
              onClick={() => put({ enabled: !sp.enabled }, sp.enabled ? 'Đã tắt phần Speaking' : 'Đã mở phần Speaking')}>
              {sp.enabled ? '🔒 Tắt' : '🔓 Mở cho học sinh'}
            </button>
          </div>
        </div>
        {showQ && <div style={{ marginTop: 12 }}><QuestionsView sp={sp} /></div>}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
        <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={onlyHeld} onChange={(e) => setOnlyHeld(e.target.checked)} /> Chỉ bài chờ duyệt
        </label>
        <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} disabled={busy || !heldReady} onClick={confirmAll}
          data-testid="exam-speaking-confirm-all" title="Gửi điểm AI của mọi bài đang chờ duyệt (theo lớp / tìm kiếm đang chọn)">
          ✅ Duyệt tất cả theo AI{heldReady ? ` (${heldReady}${listApi.data?.total > rows.length ? '+' : ''})` : ''}
        </button>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Học sinh</th><th>Ngày thi</th><th>Thời lượng</th><th>Band AI</th><th>Giáo viên</th><th /></tr></thead>
          <TableBody loading={listApi.loading} error={listApi.error} onRetry={listApi.reload} colSpan={6}
            empty={!rows.length && <EmptyState icon="🎤" title="Chưa có bài Speaking nào" />}>
            {rows.map((a) => (
              <tr key={a.id}>
                <td><Link to={`/students/${a.userId}?tab=mindset-speaking`} title="Lịch sử thi Speaking của học sinh này"><b>{a.studentName}</b></Link>{a.username && <div className="muted" style={{ fontSize: 12 }}>@{a.username}</div>}</td>
                <td style={{ fontSize: 12.5 }}>{formatDate(a.createdAt)}</td>
                <td style={{ fontSize: 12.5 }}>{a.duration ? `${Math.floor(a.duration / 60)}′${String(a.duration % 60).padStart(2, '0')}″` : '–'}<div className="muted">{a.clips} bản ghi</div></td>
                <td><BandCell a={a} /></td>
                <td>{a.teacherBand != null
                  ? <span className="badge badge-blue" title={a.reviewerName}>Band {a.teacherBand}</span>
                  : a.held ? <><span className="badge badge-yellow">⏳ Chờ duyệt</span><div className="muted" style={{ fontSize: 11 }}>HS chưa thấy điểm</div></>
                    : <span className="muted">–</span>}</td>
                <td><button type="button" className={'btn btn-sm ' + (a.held ? 'btn-primary' : 'btn-ghost')} onClick={() => onGrade(a.id)}>{a.held ? '🎧 Nghe & Duyệt' : '🎧 Nghe / Chấm'}</button></td>
              </tr>
            ))}
          </TableBody>
        </table>
      </div>
      <Pagination page={page} total={listApi.data?.total || 0} pageSize={PAGE_SIZE} onPage={setPage} />

      {classId && listApi.data?.notTaken && (
        <div className="card" style={{ marginTop: 14, padding: 14 }}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>🙋 Chưa thi Speaking ({listApi.data.notTaken.length})</div>
          {listApi.data.notTaken.length
            ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{listApi.data.notTaken.map((s) => <span key={s.userId} className="badge badge-gray">{s.studentName}</span>)}</div>
            : <span className="muted">Cả lớp đã thi Speaking 🎉</span>}
        </div>
      )}

      {editing && <EditModal code={code} sp={sp} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); cfgApi.reload(); onChanged?.(); }} />}
    </div>
  );
}
