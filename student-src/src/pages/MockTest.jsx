import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { API, apiFetch, authHeaders } from '../utils/api';
import { hasPremiumAccess } from '../utils/plan';
import { openUpgrade } from '../utils/shell';

// 🎯 Full Mock Test — /app/mock-test (was mock-test.html + js/dashboard-mocktest.js).
// - "Bài thi Full Mock Test của lớp": the class mock(s) the teacher set up in
//   admin Lớp học (GET /mock-test/class); start = POST /mock-test/start with
//   { assignmentId, itemId }.
// - The random-bundle card: no open run → "Bắt đầu thi thử"; a run open →
//   "Tiếp tục — <skill>" + "Bỏ qua & làm lại". Finished runs live in
//   /app/review-history?view=mock.
// The exam pages themselves are opened with a real page load, as before:
// js/shared/mock-test.js arms the proctor when it loads on a ?mock=&skill= URL.

const SKILL_LABEL = { listening: 'Listening', reading: 'Reading', writing: 'Writing', speaking: 'Speaking' };
const STEP_INDEX = { listening: 1, reading: 2, writing: 3, speaking: 4 };
const SKILL_PAGE = { listening: '/app/listening', reading: '/app/reading', writing: '/app/writing', speaking: '/app/speaking' };
const DEFAULT_CARD = { title: 'Thi thử 4 kỹ năng', meta: 'Đề ngẫu nhiên · Listening → Reading → Writing → Speaking', btnLabel: 'Bắt đầu thi thử', open: null };
// Shown while the open run is looked up, so the page doesn't jump when it lands
const LOADING_CARD = { ...DEFAULT_CARD, btnLabel: 'Đang tải…', loading: true };

// The 4 steps of a run, in 2 sittings — the stepper on the random-mock card.
const STEPS = [
  { key: 'listening', icon: 'fa-headphones', time: '~30 phút' },
  { key: 'reading', icon: 'fa-book-open', time: '60 phút' },
  { key: 'writing', icon: 'fa-pen', time: '60 phút' },
  { key: 'speaking', icon: 'fa-microphone', time: '11–14 phút' },
];
function MockSteps({ progress }) {
  const cur = progress && progress !== 'done' ? STEP_INDEX[progress] : 0;
  const tile = (st) => {
    const i = STEP_INDEX[st.key];
    const state = !cur ? 'todo' : i < cur ? 'done' : i === cur ? 'current' : 'todo';
    return (
      <li key={st.key} className={`mt-step is-${state}`}>
        <span className="mt-step-ic"><i className={`fas ${state === 'done' ? 'fa-check' : st.icon}`} /></span>
        <span className="mt-step-name">{SKILL_LABEL[st.key]}</span>
        <span className="mt-step-time">{state === 'current' ? 'Tiếp theo' : st.time}</span>
      </li>
    );
  };
  return (
    <div className="mt-steps" aria-label="Các bước của bài thi thử">
      <div className="mt-sit"><div className="mt-sit-label">Lượt 1 · làm liền mạch</div><ol>{STEPS.slice(0, 3).map(tile)}</ol></div>
      <div className="mt-sit mt-sit-2"><div className="mt-sit-label">Lượt 2 · làm sau</div><ol>{tile(STEPS[3])}</ol></div>
    </div>
  );
}

const PROCTOR_RULES = [
  ['fa-person-walking-arrow-right', <>Rời màn hình làm bài, chuyển tab / cửa sổ hoặc đóng / tải lại trang → tính <b>1 gậy</b>. Đủ <b>5 gậy</b> thì lượt thi thử bị huỷ, không tính kết quả và phải đợi khoảng 5 phút mới bắt đầu lượt mới.</>],
  ['fa-paper-plane', <>Khi bị huỷ, bài làm của kỹ năng đang làm (tính đến lúc bị huỷ) vẫn được gửi cho giáo viên.</>],
  ['fa-display', <>Trên máy tính, bạn phải <b>chia sẻ toàn bộ màn hình</b> trước mỗi kỹ năng. Mỗi lần vi phạm, hệ thống chụp 1 ảnh màn hình gửi cho giáo viên (không quay video).</>],
  ['fa-eye-slash', <>Trong lúc làm bài, đừng bấm nút <b>&quot;Ẩn&quot;</b> / <b>&quot;Dừng chia sẻ&quot;</b> trên thanh chia sẻ màn hình của trình duyệt — bấm vào cũng bị tính 1 gậy. Muốn ẩn thanh đó thì bấm &quot;Ẩn&quot; trong 10 giây đầu ngay sau khi vừa chia sẻ.</>],
  ['fa-forward', <>Listening → Reading → Writing làm liền mạch, không dừng giữa chừng; Speaking làm sau.</>],
];

const pageForSkill = (skill, mockId) => `${SKILL_PAGE[skill] || SKILL_PAGE.listening}?mock=${encodeURIComponent(mockId)}&skill=${skill}`;
const toast = (msg, type, ms) => (window.toast ? window.toast(msg, type, ms) : window.alert(msg));
const errMsg = (e, fallback) => (e && e.body && e.body.message) || (e && e.message) || fallback;
const goExam = (attempt) => {
  const skill = attempt.progress && attempt.progress !== 'done' ? attempt.progress : 'listening';
  window.location.href = pageForSkill(skill, attempt._id);
};

// js/shared/mock-test.js's flushPendingAdvance(): a skill's /advance cut off by
// an expired session is kept in localStorage and finished here once the
// student is signed in again (idempotent server-side), so the card below shows
// the real next step. A 401 leaves it for a later visit.
const PENDING_KEY = 'ews_mock_pending_advance';
async function flushPendingAdvance() {
  let pending = null;
  try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); } catch { /* broken record */ }
  const drop = () => { try { localStorage.removeItem(PENDING_KEY); } catch { /* private mode */ } };
  if (!pending) return;
  if (!pending.mockId || !pending.skill || Date.now() - (pending.ts || 0) > 24 * 60 * 60 * 1000) { drop(); return; }
  try {
    const res = await fetch(`${API}/mock-test/${encodeURIComponent(pending.mockId)}/advance`, {
      method: 'POST', headers: authHeaders(),
      body: JSON.stringify({ skill: pending.skill, attemptId: pending.subAttemptId || null }),
    });
    if (res.status === 401) return;
    drop(); // done, or a definitive rejection (409 wrong step / 404 run gone)
  } catch { /* offline — try again next visit */ }
}

function cardFor(a) {
  if (!a || !a.progress || a.progress === 'done') return DEFAULT_CARD;
  const next = SKILL_LABEL[a.progress] || a.progress;
  return {
    title: `${a.assignmentId ? 'Đang làm bài thi của lớp — Bước ' : 'Đang thi thử — Bước '}${STEP_INDEX[a.progress] || 1}/4`,
    meta: `${a.progress === 'speaking' ? 'Lượt 2: Speaking (Nói)' : 'Lượt 1: Listening + Reading + Writing'} · tiếp theo: ${next}`,
    btnLabel: a.progress === 'speaking' ? `Bắt đầu ${next}` : `Tiếp tục — ${next}`,
    open: a,
  };
}

const fmtDeadline = (d) => {
  try {
    return new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', weekday: 'long', day: '2-digit', month: '2-digit' });
  } catch { return ''; }
};
const partsText = (p) => [
  `Listening: ${p?.listening?.length ? `Section ${p.listening.join(', ')}` : 'cả đề'}`,
  `Reading: ${p?.reading?.length ? `Passage ${p.reading.join(', ')}` : 'cả đề'}`,
  'Writing: Task 1 + Task 2',
].join(' · ');

function ClassMockCard({ m }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = !!m.open;
  const next = open && m.mock ? (SKILL_LABEL[m.mock.progress] || m.mock.progress) : '';
  const btnLabel = open ? (m.mock.progress === 'speaking' ? 'Bắt đầu Speaking' : `Tiếp tục — ${next}`) : 'Bắt đầu làm bài thi';
  const band = m.requiredBand ? (Number(m.requiredBand) % 1 ? String(m.requiredBand) : Number(m.requiredBand).toFixed(1)) : '';
  const disq = m.mock && m.mock.status === 'disqualified';

  const start = async () => {
    if (!hasPremiumAccess()) { openUpgrade(); return; }
    setBusy(true);
    const post = () => apiFetch('/mock-test/start', { method: 'POST', body: JSON.stringify({ assignmentId: m.assignmentId, itemId: m.itemId }) });
    try {
      let data;
      try {
        data = await post();
      } catch (e) {
        if (e.status !== 409) throw e;
        if (e.body?.code !== 'MOCK_OPEN_OTHER') throw e;
        if (!window.confirm('Bạn đang có một bài thi thử khác làm dở. Bỏ bài đó để làm bài thi của lớp?')) { setBusy(false); return; }
        await apiFetch('/mock-test/current', { method: 'DELETE' });
        data = await post();
      }
      if (!data.attempt) throw new Error('Không mở được bài thi');
      goExam(data.attempt);
    } catch (e) {
      setBusy(false);
      toast(errMsg(e, 'Không mở được bài thi'), 'error');
    }
  };

  return (
    <div className="cm-card">
      <span className="cm-kicker"><i className="fas fa-school" /> Bài thi Full Mock Test của lớp {m.className}</span>
      <div className="cm-title">{m.title}</div>
      <div className="cm-meta">
        {m.teacherName && <span><i className="fas fa-chalkboard-user" /> GV <b>{m.teacherName}</b></span>}
        {m.deadline && <span><i className="far fa-clock" /> Hạn: <b>{fmtDeadline(m.deadline)}</b></span>}
        {band && <span><i className="fas fa-bullseye" /> Điểm yêu cầu: <b>Overall {band}</b></span>}
      </div>
      <div className="cm-meta" style={{ marginTop: 6 }}>{partsText(m.parts)} · Speaking làm sau</div>
      {m.instruction && <div className="cm-teacher-note">{m.instruction}</div>}
      <div className="cm-rules">
        <div className="cm-rules-title"><i className="fas fa-triangle-exclamation" /> Lưu ý trước khi thi</div>
        <ul>
          <li>Làm bài <b>nghiêm túc, tự lực</b> — <b>không gian lận</b>, không dùng tài liệu, từ điển, AI hay người khác hỗ trợ. Hệ thống giám sát và gửi ảnh màn hình mỗi lần vi phạm cho giáo viên.</li>
          <li><b>Ôn bài đầy đủ</b> trước khi thi (template Writing trong sách / trên web, từ vựng, cách làm từng dạng bài).</li>
          <li>Làm đúng thời gian của từng kỹ năng; Listening → Reading → Writing làm liền mạch.</li>
          <li className="cm-penalty">Bài thi dưới điểm yêu cầu{band ? ` (Overall ${band})` : ''} sẽ phải <u>chép phạt</u>.</li>
        </ul>
      </div>
      {disq && <div className="cm-lock" style={{ color: '#b45309' }}>Lượt trước bị huỷ do rời màn hình thi — hãy làm lại nghiêm túc.</div>}
      {m.locked ? (
        <div className="cm-lock"><i className="fas fa-lock" /> Bài thi đang bị khoá vì bạn còn bài tập cũ chưa xong — vào <Link to="/classroom">Lớp học</Link> để làm bài cũ trước.</div>
      ) : (
        <>
          {!open && (
            <label className="cm-commit">
              <input type="checkbox" className="cm-commit-box" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> Tôi đã ôn bài đầy đủ và cam kết làm bài nghiêm túc, không gian lận.
            </label>
          )}
          <div className="cm-actions">
            <button type="button" className="btn btn-primary cm-start" disabled={busy || (!open && !agreed)} onClick={start}>{busy ? 'Đang mở đề…' : btnLabel}</button>
            {open && <span className="cm-status">Đang làm — bước tiếp theo: <b>{next}</b></span>}
          </div>
        </>
      )}
    </div>
  );
}

// Toasts for the ?mockbreak= / ?mockvoid= a skill page sends the student back with
function useReturnToast() {
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const brk = params.get('mockbreak');
    if (brk === 'writing') toast('Đã nộp Writing. Khi sẵn sàng, bấm "Bắt đầu Speaking" để thi phần Nói (bạn có thể chờ giáo viên chấm trực tiếp).', 'success', 7000);
    else if (brk === 'reading' || brk === '1') toast('Đã xong Listening + Reading. Khi sẵn sàng, bấm "Tiếp tục" để làm Writing.', 'success', 6000);
    else if (params.get('mockvoid') === '1') toast('Lượt thi thử đã bị huỷ do vi phạm giám sát 5 lần. Kết quả lượt đó không được tính (bài làm đến lúc bị huỷ vẫn được gửi cho giáo viên) — hãy đợi khoảng 5 phút rồi bắt đầu lượt mới.', 'error', 9000);
    else return;
    setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function MockTest() {
  useReturnToast();
  const [card, setCard] = useState(LOADING_CARD);
  const [classMocks, setClassMocks] = useState([]);
  const [busy, setBusy] = useState('');

  const loadCard = () => apiFetch('/mock-test/current')
    .then((d) => setCard(cardFor(d.attempt)))
    .catch(() => setCard(DEFAULT_CARD)); // keep the card usable even if the check failed

  useEffect(() => {
    apiFetch('/mock-test/class').then((d) => setClassMocks(d?.mocks || [])).catch(() => setClassMocks([]));
    flushPendingAdvance().then(loadCard);
  }, []);

  const startNew = async () => {
    if (!hasPremiumAccess()) { openUpgrade(); return; }
    setBusy('start');
    try {
      const data = await apiFetch('/mock-test/start', { method: 'POST' });
      if (!data.attempt) throw new Error('no attempt');
      goExam(data.attempt);
    } catch (e) {
      setBusy('');
      toast(errMsg(e, 'Không tạo được bài thi thử'), 'error');
    }
  };

  // Discard the open run; its finished Listening/Reading stay in their own histories
  const abandon = async () => {
    if (!window.confirm('Bỏ qua bài thi thử đang làm dở? Tiến trình 4 kỹ năng của lượt này sẽ bị huỷ và bạn có thể bắt đầu một bài thi thử mới.')) return;
    setBusy('abandon');
    try {
      await apiFetch('/mock-test/current', { method: 'DELETE' });
      toast('Đã huỷ bài thi thử đang làm dở.', 'success');
      await loadCard();
    } catch (e) {
      toast(errMsg(e, 'Không huỷ được bài thi thử'), 'error');
    }
    setBusy('');
  };

  return (
    <div className="et-shell mt-page">
      <div className="et-hero pf-hero pf-hero-purple">
        <div className="pf-hero-body">
          <h1>Full <span className="pf-tag">Mock Test</span></h1>
          <p className="pf-hero-sub">Thi thử đủ 4 kỹ năng IELTS với đề ngẫu nhiên, có giám sát như phòng thi thật.</p>
        </div>
      </div>
      {classMocks.length > 0 && (
        <div id="class-mock-list" className="cm-list">
          {classMocks.map((m) => <ClassMockCard key={`${m.assignmentId}-${m.itemId}`} m={m} />)}
          <div className="cm-practice-label">Hoặc tự luyện thêm với đề ngẫu nhiên:</div>
        </div>
      )}
      <div className="et-card mt-run">
        {card && (
          <div className={`mocktest-card${card.open ? ' is-open' : ''}`} id="mocktest-card">
            <div className="mt-run-head">
              <div className="mocktest-icon"><i className="fas fa-graduation-cap" /></div>
              <div className="mocktest-info">
                <div className="mocktest-label">IELTS Full Mock Test</div>
                <div className="mocktest-title" id="mocktest-title">{card.title}</div>
                <div className="mocktest-meta" id="mocktest-meta">{card.meta}</div>
              </div>
            </div>
            <MockSteps progress={card.open && card.open.progress} />
            <div className="mocktest-actions">
              <button className="btn btn-primary" id="mocktest-btn" disabled={busy === 'start' || card.loading}
                onClick={card.open ? () => goExam(card.open) : startNew}>{busy === 'start' ? 'Đang tạo đề…' : card.btnLabel}</button>
              <Link className="mocktest-history-link" to="/review-history?view=mock"><i className="fas fa-clock-rotate-left" /> Lịch sử thi thử</Link>
              {card.open && (
                <button type="button" className="mocktest-abandon-link" id="mocktest-abandon" disabled={busy === 'abandon'} onClick={abandon}>
                  {busy === 'abandon' ? 'Đang huỷ…' : 'Bỏ qua & làm lại'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="et-card mt-rules-card">
        <div className="mt-rules-title"><span className="mt-rules-ic"><i className="fas fa-shield-halved" /></span> Quy định giám sát</div>
        <ul className="mt-rules">
          {PROCTOR_RULES.map(([icon, text]) => (
            <li key={icon}><span className="mt-rule-ic"><i className={`fas ${icon}`} /></span><span>{text}</span></li>
          ))}
        </ul>
      </div>
    </div>
  );
}
