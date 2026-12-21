import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../../components/ui/Modal';
import { useApi } from '../../hooks/useApi';
import { ErrorState, Skeleton } from '../../components/ui/States';
import { apiFetch, formatDate } from '../../utils/api';
import { useToast } from '../../contexts/ToastContext';
import { useConfirm } from '../../components/ConfirmDialog';
import { OpenResponse, TeacherBlock } from '../../components/Wt1ReviewModal';
import SpeakingCriteriaTable from '../../components/SpeakingCriteriaTable';
import SpeakingRecordings from '../../components/SpeakingRecordings';
import { MarkedText, MarkLegend, MarkList } from '../../components/SpeechMarks';
import { hasRecordings } from '../../utils/speakingRecordings';
import { unmatched } from '../../utils/speechMarks';
import { SCORE_LABELS, overallFromScores } from './grading';
import { parseExternalFeedback } from './externalAi';

// Grade one submission from the "Chấm bài khoá học & Speaking" queue:
// the student's work + the AI grade on top, the teacher's form below.
// Saving PUTs /admin/submission-reviews/:source/:id, which stores the
// teacher's grade on the row and messages the student. Course writing is
// held (d.held) — the student sees nothing until this is saved; speaking
// already got its AI grade, so a teacher grade there is optional.
//
// Highlights (teacherReview.highlights — 🔴 lỗi / 🟡 chưa tự nhiên) live in
// this modal's state so the transcript above repaints as they're pasted in
// from an outside AI, toggled or removed; the student sees the same marks.
// Also opened from the Speaking page's "Lịch sử luyện" (pages/Speaking.jsx).

const BANDS = Array.from({ length: 19 }, (_, i) => i / 2);
const num = (n) => (n == null || n === '' || Number.isNaN(Number(n)) ? '–' : Math.round(Number(n) * 10) / 10);
const bandTone = (b) => (b === '' || b == null ? '' : b >= 7 ? 'good' : b >= 5.5 ? 'mid' : 'low');

function BandSelect({ value, onChange, label, id, big }) {
  return (
    <label htmlFor={id} className={`rv-band${big ? ' rv-band--big' : ''} ${bandTone(value)}`}>
      <span>{label}</span>
      <select id={id} className="form-input" value={value ?? ''} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}>
        <option value="">—</option>
        {BANDS.map(b => <option key={b} value={b}>{b.toFixed(1)}</option>)}
      </select>
    </label>
  );
}

function Sec({ icon, title, right, children }) {
  return (
    <section className="rv-sec">
      <div className="rv-sec-h"><span>{icon} {title}</span>{right}</div>
      {children}
    </section>
  );
}

// Every text the student produced, for "không khớp transcript" flags.
function answerTexts(d) {
  if (!d) return [];
  if (d.source !== 'course') return [d.attempt?.transcript || ''];
  const r = d.review || {};
  if (r.speakingItems?.length) return r.speakingItems.map(s => s.transcript || '');
  return (r.responses || []).map(x => String(x || ''));
}

async function copyText(text, toast, okMsg, failMsg = 'Trình duyệt chặn copy tự động — bôi đen rồi Ctrl+C') {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMsg);
    return true;
  } catch {
    toast(failMsg, 'error');
    return false;
  }
}

// Standalone Speaking practice attempt (SpeakingAttempt).
function SpeakingAttemptView({ a, marks }) {
  const toast = useToast();
  const fb = a.aiFeedback || {};
  return (
    <>
      <Sec icon="❓" title="Câu hỏi"><div className="rv-question">{a.question || '—'}</div></Sec>
      <Sec icon="🔊" title="Bản ghi âm">
        {hasRecordings(a)
          ? <SpeakingRecordings attempt={a} />
          : <div className="muted" style={{ fontSize: 13 }}>Không có bản ghi âm được lưu (học sinh gõ/nhận diện giọng nói, hoặc upload lỗi) — chấm theo transcript.</div>}
      </Sec>
      <Sec icon="🎙" title="Transcript học sinh nói" right={a.transcript && (
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => copyText(a.transcript, toast, 'Đã copy transcript', 'Trình duyệt chặn copy — bôi đen transcript rồi Ctrl+C')}>📋 Copy</button>
      )}>
        <MarkLegend highlights={marks} />
        {a.transcript ? <MarkedText text={a.transcript} highlights={marks} className="sm-text rv-transcript" /> : <div className="rv-transcript"><i>(trống)</i></div>}
      </Sec>
      {a.status === 'error' && <div className="hint-box" style={{ marginTop: 10 }}>⚠️ AI chấm lỗi cho lượt này — học sinh chưa có điểm AI.</div>}
      {fb.overallBand > 0 && (
        <Sec icon="🤖" title="AI chấm">
          <div className="rv-pills">
            <span className={`rv-pill rv-pill--main ${bandTone(fb.overallBand)}`}>Band <b>{num(fb.overallBand)}</b></span>
            <span className="rv-pill">Fluency <b>{num(fb.fluency)}</b></span>
            <span className="rv-pill">Vocabulary <b>{num(fb.vocabulary)}</b></span>
            <span className="rv-pill">Grammar <b>{num(fb.grammar)}</b></span>
            <span className="rv-pill">Pronunciation <b>{fb.pronunciation ? num(fb.pronunciation) : 'N/A'}</b></span>
          </div>
          {fb.criteria && <div style={{ marginTop: 8 }}><SpeakingCriteriaTable feedback={fb} /></div>}
          {(fb.overallFeedback || fb.feedback) && <div className="rv-note">{fb.overallFeedback || fb.feedback}</div>}
          {fb.corrections?.length > 0 && (
            <div style={{ marginTop: 8 }}>
              {fb.corrections.map((c, i) => (
                <div key={i} style={{ fontSize: 13, marginTop: 3 }}>
                  ✎ <s style={{ color: 'var(--danger)' }}>{c.original}</s> → <b style={{ color: 'var(--green)' }}>{c.corrected}</b>
                  {c.explanation && <span className="muted"> ({c.explanation})</span>}
                </div>
              ))}
            </div>
          )}
        </Sec>
      )}
    </>
  );
}

function initialForm(d, prefill) {
  const t = d.teacherReview;
  const keys = d.scoreKeys || [];
  if (prefill) {
    const scores = {};
    keys.forEach(k => { scores[k] = prefill.scores?.[k] ?? ''; });
    const band = prefill.band !== '' ? prefill.band : (overallFromScores(scores, keys) ?? '');
    return { band, scores, note: prefill.note || t?.note || '' };
  }
  const scores = {};
  // A held speaking try (Mindset exam): the AI's 4 criteria pre-filled too,
  // so "Xác nhận & gửi" is one click.
  const aiFb = d.source === 'speaking' && d.held && !t ? (d.attempt?.aiFeedback || {}) : null;
  const half = (v) => (Number(v) > 0 ? Math.round(Number(v) * 2) / 2 : '');
  keys.forEach(k => { scores[k] = t?.scores?.[k] ?? (aiFb ? half(aiFb[k]) : ''); });
  // Pre-fill with the AI's band so confirming the AI grade is one click;
  // speaking leaves the criteria empty — the teacher grades by ear — unless
  // the grade is held for the teacher (then the student has seen nothing).
  const aiBand = d.source === 'course' ? d.review?.ai?.band : d.attempt?.aiFeedback?.overallBand;
  const band = t ? (t.band ?? '') : ((d.kind === 'writing' || d.held) && aiBand ? Math.round(Number(aiBand) * 2) / 2 : '');
  return { band, scores, note: t?.note || '' };
}

// "Chấm bằng AI ngoài": ① copy the grading prompt (question + rubric + the
// student's answer, asking for 🔴/🟡 highlights) — or just the transcript —
// for ChatGPT/Claude/…, ② paste its reply, ③ check the live preview and
// fill the teacher form below (band, criteria, comment, highlights).
function ExternalAiPanel({ d, onApply }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [info, setInfo] = useState(null); // { prompt, transcript, question }
  const [promptText, setPromptText] = useState('');
  const [reply, setReply] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);
  const isSpk = d.kind === 'speaking';
  const parsed = useMemo(() => (reply.trim() ? parseExternalFeedback(reply, d.kind, d.scoreKeys || []) : null), [reply, d.kind, d.scoreKeys]);

  // Fetched up front (cheap — no AI call) so a click copies straight away:
  // Safari refuses clipboard writes that wait on a network round-trip.
  const infoReq = useRef(null);
  function load() {
    if (!infoReq.current) {
      infoReq.current = apiFetch(`/admin/submission-reviews/${d.source}/${d.id}/ai-prompt`)
        .then((res) => { setInfo(res); setPromptText(res.prompt); return res; })
        .catch((e) => { infoReq.current = null; throw e; });
    }
    return infoReq.current;
  }
  useEffect(() => { load().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function copy(what) {
    setBusy(what);
    try {
      const res = info || await load();
      if (what === 'prompt') {
        const ok = await copyText(promptText || res.prompt, toast, `Đã copy prompt + đề + ${isSpk ? 'transcript' : 'bài làm'} — dán vào AI bên ngoài`,
          'Trình duyệt chặn copy — đã mở ô prompt bên dưới: bấm vào ô, Ctrl+A rồi Ctrl+C');
        if (!ok) setShowPrompt(true);
      }
      else {
        const t = (res.transcript || '').trim();
        if (!t) { toast(isSpk ? 'Bài này không có transcript' : 'Bài làm trống', 'error'); return; }
        await copyText(res.question ? `Question: ${res.question}\n\n${isSpk ? 'Transcript' : 'Answer'}:\n${t}` : t, toast,
          isSpk ? 'Đã copy câu hỏi + transcript' : 'Đã copy đề + bài làm');
      }
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(''); }
  }

  function apply() {
    onApply(parsed);
    toast(parsed.parsed ? 'Đã điền vào phiếu chấm — kiểm tra rồi bấm gửi' : 'Không thấy JSON — đã dán nguyên văn vào ô nhận xét');
  }

  const hs = parsed?.highlights || [];
  const nErr = hs.filter(h => h.type !== 'unnatural').length;
  const crit = (d.scoreKeys || []).filter(k => parsed?.scores?.[k] !== '' && parsed?.scores?.[k] != null);
  // the speaking prompt asks for criterion bands only — the overall is computed
  const previewBand = parsed && (parsed.band !== '' ? parsed.band : (overallFromScores(parsed.scores || {}, d.scoreKeys || []) ?? ''));

  return (
    <section className="xai">
      <header className="xai-head">
        <span className="xai-ico" aria-hidden>🧠</span>
        <div>
          <div className="xai-title">Chấm bằng AI bên ngoài</div>
          <div className="xai-sub">ChatGPT · Claude · Gemini — copy, dán kết quả, kiểm tra rồi gửi cho học sinh</div>
        </div>
      </header>

      <div className="xai-step">
        <span className="xai-num">1</span>
        <div className="xai-step-body">
          <div className="xai-step-t">Copy sang AI</div>
          <div className="xai-btns">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => copy('prompt')} disabled={!!busy}>
              {busy === 'prompt' ? '⏳ Đang tạo...' : `📋 Copy prompt chấm + ${isSpk ? 'transcript' : 'bài làm'}`}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy('transcript')} disabled={!!busy}>
              {busy === 'transcript' ? '⏳...' : isSpk ? '🎙 Chỉ copy transcript' : '📝 Chỉ copy bài làm'}
            </button>
          </div>
          <div className="xai-chips">
            <span>Prompt yêu cầu AI trả:</span>
            <span className="xai-chip">Band 4 tiêu chí</span>
            <span className="xai-chip">Nhận xét tiếng Việt</span>
            {isSpk && <span className="xai-chip err">🔴 Lỗi sai</span>}
            {isSpk && <span className="xai-chip unn">🟡 Cụm chưa tự nhiên</span>}
          </div>
          {info && (
            <details className="xai-details" open={showPrompt} onToggle={e => setShowPrompt(e.currentTarget.open)}>
              <summary>Xem / sửa prompt trước khi copy</summary>
              <textarea aria-label="Prompt gửi AI" className="form-input" rows={6} value={promptText} onChange={e => setPromptText(e.target.value)} onFocus={e => e.target.select()} />
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => copyText(promptText, toast, 'Đã copy prompt đã sửa')}>📋 Copy bản đã sửa</button>
            </details>
          )}
        </div>
      </div>

      <div className="xai-step">
        <span className="xai-num">2</span>
        <div className="xai-step-body">
          <label htmlFor="ext-reply" className="xai-step-t">Dán câu trả lời của AI</label>
          <textarea id="ext-reply" className="form-input xai-reply" rows={reply ? 6 : 3} value={reply} onChange={e => setReply(e.target.value)}
            placeholder='Dán nguyên câu trả lời (có khối ```json ... ```) — chữ thường cũng được, sẽ vào ô nhận xét' />
        </div>
      </div>

      <div className={`xai-step${parsed ? '' : ' xai-step--off'}`}>
        <span className="xai-num">3</span>
        <div className="xai-step-body">
          <div className="xai-step-t">Kiểm tra & điền vào phiếu chấm</div>
          {!parsed && <div className="muted" style={{ fontSize: 12.5 }}>Dán câu trả lời ở bước 2 để xem trước.</div>}
          {parsed && (
            <>
              <div className="rv-pills">
                {parsed.parsed ? (
                  <>
                    <span className={`rv-pill rv-pill--main ${bandTone(previewBand)}`}>Band <b>{num(previewBand)}</b></span>
                    {crit.map(k => <span key={k} className="rv-pill">{SCORE_LABELS[k] || k} <b>{num(parsed.scores[k])}</b></span>)}
                    {isSpk && <span className="rv-pill err">🔴 {nErr} lỗi</span>}
                    {isSpk && <span className="rv-pill unn">🟡 {hs.length - nErr} chưa tự nhiên</span>}
                    {previewBand === '' && !crit.length && (
                      <span className="rv-pill err" role="alert">⚠️ Không thấy điểm — câu trả lời của AI có thể bị cắt hoặc chưa đúng mẫu JSON, hãy copy lại toàn bộ (nút Copy của AI)</span>
                    )}
                  </>
                ) : <span className="rv-pill">⚠️ Không đọc được JSON — sẽ dán nguyên văn vào nhận xét</span>}
              </div>
              {parsed.note && <div className="xai-preview-note">{parsed.note.length > 280 ? `${parsed.note.slice(0, 280)}…` : parsed.note}</div>}
              <div className="xai-btns" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReply('')}>Xoá</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={apply}>⬇️ Điền vào phiếu chấm</button>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

// Manual "＋ Đánh dấu" row — for a teacher grading by ear.
function AddMark({ onAdd }) {
  const [m, setM] = useState({ quote: '', fix: '', note: '', type: 'error' });
  const set = (k) => (e) => setM(x => ({ ...x, [k]: e.target.value }));
  return (
    <details className="sm-add">
      <summary>＋ Tự thêm đánh dấu</summary>
      <div className="sm-add-grid">
        <input className="form-input" aria-label="Cụm học sinh nói" placeholder="Cụm học sinh nói (copy đúng từ transcript)" value={m.quote} onChange={set('quote')} />
        <input className="form-input" aria-label="Sửa thành" placeholder="Sửa thành…" value={m.fix} onChange={set('fix')} />
        <input className="form-input" aria-label="Giải thích" placeholder="Giải thích ngắn (tiếng Việt)" value={m.note} onChange={set('note')} />
        <select className="form-input" aria-label="Loại" value={m.type} onChange={set('type')}>
          <option value="error">🔴 Lỗi sai</option>
          <option value="unnatural">🟡 Chưa tự nhiên</option>
        </select>
        <button type="button" className="btn btn-ghost btn-sm" disabled={!m.quote.trim()}
          onClick={() => { onAdd({ ...m, quote: m.quote.trim(), fix: m.fix.trim(), note: m.note.trim() }); setM({ quote: '', fix: '', note: '', type: m.type }); }}>
          Thêm
        </button>
      </div>
    </details>
  );
}

function GradeForm({ d, onSaved, prefill, highlights, setHighlights, onDirty }) {
  const toast = useToast();
  const [form, setForm] = useState(() => initialForm(d, prefill));
  // Typed into since it was (re)filled? The modal asks before closing then.
  const initial = useRef(JSON.stringify(form));
  useEffect(() => { onDirty?.(JSON.stringify(form) !== initial.current); }, [form, onDirty]);
  const [saving, setSaving] = useState(false);
  const keys = d.scoreKeys || [];
  const isSpk = d.kind === 'speaking';
  // Writing grades only an overall band by default; criteria appear once an
  // outside AI's reply filled them.
  const showCriteria = isSpk || keys.some(k => form.scores[k] !== '' && form.scores[k] != null);
  const missing = useMemo(() => unmatched(answerTexts(d), highlights), [d, highlights]);

  function setScore(k, v) {
    setForm(f => {
      const scores = { ...f.scores, [k]: v };
      const auto = overallFromScores(scores, keys);
      return { ...f, scores, band: auto != null ? auto : f.band };
    });
  }

  async function save() {
    setSaving(true);
    try {
      const scores = {};
      keys.forEach(k => { if (form.scores[k] !== '' && form.scores[k] != null) scores[k] = form.scores[k]; });
      await apiFetch(`/admin/submission-reviews/${d.source}/${d.id}`, {
        method: 'PUT',
        body: JSON.stringify({ band: form.band === '' ? null : form.band, scores, note: form.note, highlights }),
      });
      toast(d.held ? 'Đã xác nhận điểm & gửi cho học sinh' : 'Đã lưu điểm & gửi feedback cho học sinh');
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  }

  return (
    <section className="rv-form">
      <div className="rv-form-h">
        🧑‍🏫 Phiếu chấm của giáo viên
        {d.teacherReview && <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}> (đã chấm — lưu lại sẽ cập nhật & báo học sinh)</span>}
      </div>
      {d.held && (
        <div className="hint-box" style={{ marginBottom: 10, fontSize: 13 }}>
          ⏳ Học sinh <b>chưa thấy điểm</b> bài này. Band AI đã điền sẵn bên dưới — kiểm tra/sửa rồi bấm xác nhận: học sinh nhận band của giáo viên + nhận xét, và phần nhận xét chi tiết của AI mở ra cho học sinh.
        </div>
      )}
      {!d.teacherReview && isSpk && !d.held && d.attempt?.status !== 'error' && d.attempt?.status !== 'pending' && (
        <div className="muted" style={{ marginBottom: 10, fontSize: 12 }}>Điểm AI đã gửi thẳng cho học sinh. Chấm/nhận xét thêm ở đây là không bắt buộc.</div>
      )}

      <div className="rv-bands">
        {showCriteria && keys.map(k => <BandSelect key={k} id={`sc-${k}`} label={SCORE_LABELS[k] || k} value={form.scores[k]} onChange={v => setScore(k, v)} />)}
        <BandSelect big id="sc-band" label={showCriteria ? 'Band tổng (tự tính)' : 'Band tổng'} value={form.band} onChange={v => setForm(f => ({ ...f, band: v }))} />
      </div>
      {isSpk && <div className="rv-hint">Chưa nghe ghi âm thì để trống Pronunciation — band tổng tính từ 3 tiêu chí còn lại.</div>}

      <label htmlFor="sc-note" className="rv-label">💬 Nhận xét gửi học sinh</label>
      <textarea id="sc-note" className="form-input" rows={6} maxLength={4000} value={form.note}
        placeholder={isSpk ? 'VD: Phát âm âm cuối /s/ còn thiếu… Lần sau thử mở rộng câu trả lời bằng ví dụ cá nhân.' : 'VD: Bài viết đủ ý, nhưng cần dùng thì quá khứ đơn nhất quán…'}
        onChange={e => setForm(f => ({ ...f, note: e.target.value }))} style={{ width: '100%', resize: 'vertical', lineHeight: 1.6 }} />
      <div className="rv-count">{form.note.length}/4000</div>

      <div className="rv-label" style={{ marginTop: 6 }}>
        🖍️ Đánh dấu trên {isSpk ? 'bài nói' : 'bài viết'} <span className="muted" style={{ fontWeight: 400 }}>— học sinh thấy tô màu ngay trong {isSpk ? 'transcript' : 'bài làm'} của mình</span>
      </div>
      {highlights.length
        ? <MarkList highlights={highlights} missing={missing}
            onRemove={i => setHighlights(highlights.filter((_, j) => j !== i))}
            onToggleType={i => setHighlights(highlights.map((h, j) => (j === i ? { ...h, type: h.type === 'unnatural' ? 'error' : 'unnatural' } : h)))} />
        : <div className="muted" style={{ fontSize: 12.5 }}>Chưa có — dán câu trả lời AI ở trên (tự điền), hoặc tự thêm.</div>}
      <AddMark onAdd={h => setHighlights([...highlights, h])} />

      <div className="rv-actions">
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || (form.band === '' && !form.note.trim() && !highlights.length)}>
          {saving ? '⏳ Đang gửi...' : d.held ? '✅ Xác nhận & gửi cho học sinh' : '✅ Lưu & gửi cho học sinh'}
        </button>
      </div>
    </section>
  );
}

export default function ReviewGradeModal({ source, id, onClose, onSaved }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [formDirty, setFormDirty] = useState(false);
  const { data, error, loading, reload } = useApi(`/admin/submission-reviews/${source}/${id}`);
  const [regrading, setRegrading] = useState(false);
  const [override, setOverride] = useState(null); // detail returned by an AI re-grade
  const [prefill, setPrefill] = useState(null); // { n, band, scores, note } from an outside AI's reply
  const [marks, setMarks] = useState(null); // null = the saved teacherReview.highlights
  const d0 = override || data;
  const d = d0 ? { ...d0, id } : null;
  const highlights = marks ?? d?.teacherReview?.highlights ?? [];

  async function regrade() {
    setRegrading(true);
    try {
      const res = await apiFetch(`/admin/submission-reviews/course/${id}/ai-grade`, { method: 'POST' });
      setOverride(res);
      toast('AI đã chấm lại bài này');
    } catch (e) { toast(e.message, 'error'); }
    finally { setRegrading(false); }
  }

  // Esc / a click beside the dialog used to drop a half-written grade and
  // comment without a word: ask first when anything was typed or pasted.
  function requestClose() {
    if (!formDirty && marks === null && prefill === null) { onClose(); return; }
    confirm('Đóng mà không gửi? Điểm, nhận xét và đánh dấu đang soạn sẽ mất.', onClose);
  }

  const r = d?.review;
  const title = d ? (d.source === 'course' ? r?.exercise?.title : 'Luyện Speaking') : 'Chấm bài';
  return (
    <Modal title={title || 'Chấm bài'} onClose={requestClose} width={820} busy={regrading}>
      {loading && <div style={{ display: 'grid', gap: 8 }}><Skeleton height={18} /><Skeleton height={60} /><Skeleton height={60} /></div>}
      {error && <ErrorState error={error} onRetry={reload} compact />}
      {d && (
        <div className="rv" style={{ maxHeight: '74vh', overflowY: 'auto' }}>
          <div className="rv-meta">
            <span className="rv-who">👤 <b>{d.student?.name}</b>{d.student?.username && <span className="muted"> @{d.student.username}</span>}</span>
            {d.context && <span className="rv-tag">{d.context}</span>}
            {r && <span className="rv-tag">Lượt {r.attempt}</span>}
            <span className="muted">{formatDate(r ? r.createdAt : d.attempt?.createdAt)}</span>
          </div>

          {d.source === 'course' ? (
            <>
              {r.exercise.instruction && <div className="rv-question" style={{ marginTop: 10 }}><b>Đề bài:</b> {r.exercise.instruction}</div>}
              {d.kind === 'writing' && (d.rubric?.minWords || d.rubric?.targetStructures?.length > 0) && (
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {d.rubric.minWords && <>Mục tiêu ≥ {d.rubric.minWords} từ{d.rubric.maxWords ? ` (≤ ${d.rubric.maxWords})` : ''}. </>}
                  {d.rubric.targetStructures?.length > 0 && <>Cấu trúc cần dùng: {d.rubric.targetStructures.join('; ')}</>}
                </div>
              )}
              {d.kind === 'writing' && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13 }}>
                    {r.ai ? <>🤖 AI chấm: <b>Band {num(r.ai.band)}</b></> : <>🤖 Chưa có điểm AI {r.local?.aiUnavailable ? '(AI bận lúc nộp — chỉ chấm theo rubric)' : '(bài viết câu chấm theo rubric)'}</>}
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={regrade} disabled={regrading}>
                    {regrading ? '⏳ AI đang chấm...' : r.ai ? '🔄 Chấm lại bằng AI' : '🤖 Chấm bằng AI'}
                  </button>
                </div>
              )}
              {highlights.length > 0 && <div style={{ marginTop: 10 }}><MarkLegend highlights={highlights} /></div>}
              <OpenResponse r={r} marks={highlights} />
            </>
          ) : <SpeakingAttemptView a={d.attempt} marks={highlights} />}

          {d.teacherReview && <TeacherBlock t={d.teacherReview} />}
          <ExternalAiPanel d={d} onApply={res => {
            setPrefill(p => ({ ...res, n: (p?.n || 0) + 1 }));
            if (res.highlights?.length) setMarks(res.highlights);
          }} />
          <GradeForm key={`${d.teacherReview?.reviewedAt || 'new'}${override ? '-ai' : ''}-${prefill?.n || 0}`} d={d} onSaved={onSaved} prefill={prefill}
            highlights={highlights} setHighlights={setMarks} onDirty={setFormDirty} />
        </div>
      )}
    </Modal>
  );
}
