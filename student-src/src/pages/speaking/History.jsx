// Speaking History — the History screen (Bài đã làm + Sổ lỗi), and the home
// page's "Bài gần đây". Data: historyStore (GET /api/speaking/history); one
// attempt's full review opens in the engine's history modal
// (E.openHistoryModal), the same detail the old page showed.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import * as E from './engine';
import { errorsOf, historyStore, isFullMock, isSession } from './historyStore';
import { onHistoryView, openHistoryView } from './historyView';

const useHistory = () => useSyncExternalStore(historyStore.subscribe, historyStore.getSnapshot);

const bandTier = (b) => (b == null || !b ? '' : b >= 7 ? 'high' : b >= 5.5 ? 'medium' : 'low');
const fmtBand = (b) => (b ? Number(b).toFixed(1).replace(/\.0$/, '') : '—');

function partLabel(a) {
  if (isFullMock(a)) return 'Thi thử';
  if (isSession(a)) {
    const parts = [...new Set(a.sessionAnswers.map((x) => x.part))].sort();
    return `Part ${parts.join('+')} · cả topic`;
  }
  return `Part ${a.part}`;
}
function partClass(a) {
  if (isFullMock(a)) return 'sph-tag--mock';
  if (isSession(a)) return 'sph-tag--topic';
  return `sph-tag--p${a.part}`;
}

function dayKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
// "Hôm nay" / "Hôm qua" / "Thứ 3, 02/12" — relative to when the list loaded
function dayLabel(iso, now) {
  const d = new Date(iso);
  const today = new Date(now);
  const y = new Date(now - 86400000);
  if (dayKey(d) === dayKey(today)) return 'Hôm nay';
  if (dayKey(d) === dayKey(y)) return 'Hôm qua';
  const wd = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][d.getDay()];
  return `${wd}, ${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: d.getFullYear() !== today.getFullYear() ? 'numeric' : undefined })}`;
}
const timeOf = (iso) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function ago(iso, now) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'vừa xong';
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const d = Math.round(h / 24);
  return d === 1 ? 'hôm qua' : `${d} ngày trước`;
}

// What a card says about grading that isn't finished / failed
function statusOf(a) {
  if (a.status === 'pending') return a.gradingQueued ? 'queued' : 'pending';
  if (a.status === 'error') return 'error';
  if (a.aiFeedback?.noGenuineAnswer) return 'empty';
  // Mindset exam: graded, but held until the teacher confirms (utils/speakingHeld)
  if (a.heldForTeacher) return 'held';
  return 'ok';
}

function Band({ a, big }) {
  const st = statusOf(a);
  const b = a.aiFeedback?.overallBand;
  const teacher = a.teacherReview?.reviewedAt && a.teacherReview.band != null ? a.teacherReview.band : null;
  if (st === 'held') return <div className={`sph-band sph-band--wait${big ? ' sph-band--big' : ''}`} title="Chờ giáo viên duyệt"><i className="fas fa-user-check" /></div>;
  if (st === 'pending' || st === 'queued') return <div className={`sph-band sph-band--wait${big ? ' sph-band--big' : ''}`} title="Đang chấm"><i className="fas fa-hourglass-half" /></div>;
  if (st === 'error') return <div className={`sph-band sph-band--err${big ? ' sph-band--big' : ''}`} title="Chấm thất bại"><i className="fas fa-triangle-exclamation" /></div>;
  if (st === 'empty' || !b) return <div className={`sph-band sph-band--na${big ? ' sph-band--big' : ''}`} title="Không phát hiện nội dung">—</div>;
  return (
    <div className={`sph-band${big ? ' sph-band--big' : ''}`} data-band={bandTier(b)} title={`Band ${b}`}>
      <span className="sph-band-num">{fmtBand(b)}</span>
      <span className="sph-band-lbl">{teacher != null ? `GV ${fmtBand(teacher)}` : 'Band'}</span>
    </div>
  );
}

function ErrorPreview({ errors, max = 2 }) {
  if (!errors.length) return null;
  const shown = errors.slice(0, max);
  return (
    <div className="sph-errprev">
      {shown.map((e, i) => (
        <span className={`sph-errchip${e.kind === 'unnatural' ? ' sph-errchip--soft' : ''}`} key={i}>
          <s>{e.wrong}</s>{e.fix ? <> <i className="fas fa-arrow-right" /> <b>{e.fix}</b></> : null}
        </span>
      ))}
      {errors.length > max && <span className="sph-errmore">+{errors.length - max} lỗi khác</span>}
    </div>
  );
}

function AttemptCard({ a }) {
  const errors = useMemo(() => errorsOf(a), [a]);
  const st = statusOf(a);
  const fb = a.aiFeedback || {};
  const [retrying, setRetrying] = useState(false);
  const crit = [['Fluency', fb.fluency], ['Vocab', fb.vocabulary], ['Grammar', fb.grammar], ['Pron.', fb.pronunciation]].filter(([, v]) => v);
  const open = () => E.openHistoryModal(a);
  const retry = async (ev) => {
    ev.stopPropagation();
    setRetrying(true);
    const ok = await E.retrySpeakingGrading(a._id);
    if (!ok) setRetrying(false);
  };
  const practiceQid = !isSession(a) && !isFullMock(a) && a.questionId ? String(a.questionId) : null;
  return (
    <div className={`sph-card sph-card--${st}`} role="button" tabIndex={0} onClick={open}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
      <Band a={a} />
      <div className="sph-card-main">
        <div className="sph-card-tags">
          <span className={`sph-tag ${partClass(a)}`}>{partLabel(a)}</span>
          {a.topic && !isFullMock(a) && <span className="sph-tag sph-tag--topic-name">{a.topic}</span>}
          {a.teacherReview?.reviewedAt && <span className="sph-tag sph-tag--gv" title="Giáo viên đã chấm bài này">💬 GV đã chấm</span>}
          {(a.audioUrl || (a.audioClips || []).length > 0) && <span className="sph-tag sph-tag--audio" title="Có bản ghi âm (lưu 3 tháng)"><i className="fas fa-microphone" /></span>}
          <span className="sph-card-time">{timeOf(a.createdAt)}</span>
        </div>
        <div className="sph-card-q">{a.question || 'Không có câu hỏi'}</div>
        {st === 'queued' && <div className="sph-note sph-note--wait">⏳ AI đang xử lý — điểm sẽ được gửi sau (hộp thư sẽ báo khi có điểm).</div>}
        {st === 'pending' && <div className="sph-note sph-note--wait">⏳ Đang chấm bài, quay lại sau ít phút nhé.</div>}
        {st === 'held' && <div className="sph-note sph-note--wait">⏳ Bài thi Mindset — giáo viên đang duyệt điểm, kết quả sẽ gửi vào hộp thư.</div>}
        {st === 'empty' && <div className="sph-note">Không phát hiện được nội dung trả lời trong bản ghi.</div>}
        {st === 'error' && (
          <div className="sph-note sph-note--err">⚠️ Chấm bài thất bại cho lượt này.
            <button type="button" className="history-retry-btn" onClick={retry}>
              {retrying ? <><i className="fas fa-spinner fa-spin" /> Đang chấm lại...</> : <><i className="fas fa-rotate-right" /> Thử chấm lại</>}
            </button>
          </div>
        )}
        {st === 'ok' && crit.length > 0 && (
          <div className="sph-crit">{crit.map(([l, v]) => <span key={l}>{l} <b>{v}</b></span>)}</div>
        )}
        {st === 'ok' && <ErrorPreview errors={errors} />}
      </div>
      <div className="sph-card-side">
        {st === 'ok' && (
          <span className={`sph-errcount${errors.length ? '' : ' sph-errcount--zero'}`}>
            {errors.length ? <><b>{errors.length}</b> lỗi</> : <><i className="fas fa-check" /> 0 lỗi</>}
          </span>
        )}
        <span className="sph-open">Xem lại <i className="fas fa-chevron-right" /></span>
        {practiceQid && (
          <button type="button" className="sph-mini-btn" title="Luyện lại câu này" onClick={(e) => { e.stopPropagation(); E.openPracticeForQuestion(practiceQid); }}>
            <i className="fas fa-microphone" /> Luyện lại
          </button>
        )}
      </div>
    </div>
  );
}

const FILTERS = [
  ['all', 'Tất cả'], ['1', 'Part 1'], ['2', 'Part 2'], ['3', 'Part 3'], ['run', 'Cả topic / Thi thử'],
  ['errors', 'Có lỗi'], ['teacher', 'GV đã chấm'],
];
function matchFilter(a, f) {
  if (f === 'all') return true;
  if (f === 'run') return isSession(a) || isFullMock(a);
  if (f === 'errors') return errorsOf(a).length > 0;
  if (f === 'teacher') return !!a.teacherReview?.reviewedAt;
  return !isSession(a) && !isFullMock(a) && String(a.part) === f;
}

// Numbers over what's loaded: practice count, recent average, best, mistakes
function Summary({ snap }) {
  const graded = snap.attempts.filter((a) => statusOf(a) === 'ok' && a.aiFeedback?.overallBand);
  const recent = graded.slice(0, 10).map((a) => a.aiFeedback.overallBand);
  const avg = recent.length ? Math.round((recent.reduce((x, y) => x + y, 0) / recent.length) * 2) / 2 : null;
  const best = graded.length ? Math.max(...graded.map((a) => a.aiFeedback.overallBand)) : null;
  const errs = groupErrors(snap.attempts).length; // same count as the Sổ lỗi tab
  const trend = graded.slice(0, 12).reverse();
  return (
    <div className="sph-summary">
      <div className="sph-stat"><span className="sph-stat-num">{snap.total}</span><span className="sph-stat-lbl">lượt luyện (3 tháng)</span></div>
      <div className="sph-stat"><span className="sph-stat-num" data-band={bandTier(avg)}>{avg != null ? fmtBand(avg) : '—'}</span><span className="sph-stat-lbl">band TB 10 lần gần nhất</span></div>
      <div className="sph-stat"><span className="sph-stat-num" data-band={bandTier(best)}>{best != null ? fmtBand(best) : '—'}</span><span className="sph-stat-lbl">band cao nhất</span></div>
      <div className="sph-stat"><span className="sph-stat-num sph-stat-num--err">{errs}</span><span className="sph-stat-lbl">lỗi đã ghi nhận</span></div>
      {trend.length >= 3 && (
        <div className="sph-trend" aria-label="Xu hướng band các lần gần đây">
          <span className="sph-stat-lbl">Xu hướng</span>
          <div className="sph-trend-bars">
            {trend.map((a) => {
              const b = a.aiFeedback.overallBand;
              return <span key={a._id} className="sph-trend-bar" data-band={bandTier(b)} style={{ height: `${Math.max(12, (b / 9) * 100)}%` }} title={`Band ${b} · ${new Date(a.createdAt).toLocaleDateString('vi-VN')}`} />;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function AttemptsTab({ snap }) {
  const [filter, setFilter] = useState('all');
  const list = useMemo(() => snap.attempts.filter((a) => matchFilter(a, filter)), [snap.attempts, filter]);
  // Over the loaded attempts (the pager below says when more are on the server)
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, snap.attempts.filter((a) => matchFilter(a, k)).length])), [snap.attempts]);
  const groups = useMemo(() => {
    const out = [];
    list.forEach((a) => {
      const k = dayKey(a.createdAt);
      if (!out.length || out[out.length - 1].k !== k) out.push({ k, iso: a.createdAt, items: [] });
      out[out.length - 1].items.push(a);
    });
    return out;
  }, [list]);
  return (
    <>
      <div className="sph-filters" role="group" aria-label="Lọc bài đã làm">
        {FILTERS.map(([k, l]) => (
          <button type="button" key={k} className={`sph-chip${filter === k ? ' active' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} ({counts[k]})</button>
        ))}
      </div>
      {!list.length && <div className="sph-empty-small">Không có bài nào khớp bộ lọc này.</div>}
      {groups.map((g) => (
        <section className="sph-day" key={g.k}>
          <h3 className="sph-day-title">{dayLabel(g.iso, snap.loadedAtMs)} <span>{g.items.length} bài</span></h3>
          <div className="sph-list">{g.items.map((a) => <AttemptCard a={a} key={a._id} />)}</div>
        </section>
      ))}
      <div className="sph-pager">
        <span>Đang hiển thị {snap.attempts.length}/{snap.total} lượt luyện</span>
        {historyStore.canLoadMore() && (
          <button type="button" className="btn-secondary" onClick={() => historyStore.more()} disabled={snap.status === 'loading'}>
            {snap.status === 'loading' ? 'Đang tải…' : 'Tải thêm'}
          </button>
        )}
      </div>
    </>
  );
}

// ── Sổ lỗi: every mistake from the loaded attempts, the same one counted
// once (with how often it came back), most repeated first.
const KNOWN_KEY = () => `sp_err_known:${window.AuthService?.getUser?.()?._id || 'me'}`;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
function readKnown() {
  try { return new Set(JSON.parse(localStorage.getItem(KNOWN_KEY()) || '[]')); } catch { return new Set(); }
}

// The same mistake (same wrong → fix) counted once, with how often it came
// back. The Sổ lỗi list, its tab count and the home page's "Sổ lỗi (N)" all
// count these, so the numbers agree (they used to count every raw mistake).
function groupErrors(attempts) {
  const map = new Map();
  attempts.forEach((a) => {
    errorsOf(a).forEach((e) => {
      const key = `${norm(e.wrong)}→${norm(e.fix)}`;
      if (!norm(e.wrong)) return;
      let it = map.get(key);
      if (!it) { it = { key, ...e, count: 0, attempts: [], questions: new Set(), last: a.createdAt }; map.set(key, it); }
      it.count += 1;
      if (e.question) it.questions.add(e.question);
      if (!it.attempts.includes(a)) it.attempts.push(a);
      if (!it.note && e.note) it.note = e.note;
      if (!it.questionId && e.questionId) it.questionId = e.questionId;
      if (e.by === 'teacher') it.by = 'teacher';
    });
  });
  return [...map.values()].sort((x, y) => y.count - x.count || new Date(y.last) - new Date(x.last));
}

// How many other questions the same mistake came up in
const otherQs = (it) => Math.max(0, it.questions.size - 1);

const KIND_TEST = {
  all: () => true,
  repeat: (it) => it.count >= 2,
  error: (it) => it.kind === 'error',
  unnatural: (it) => it.kind === 'unnatural',
  teacher: (it) => it.by === 'teacher',
};
const KIND_LABEL = [['all', 'Tất cả'], ['repeat', 'Lặp lại'], ['error', 'Lỗi sai'], ['unnatural', 'Chưa tự nhiên'], ['teacher', 'Giáo viên chỉ ra']];

function ErrorsTab({ snap }) {
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [hideKnown, setHideKnown] = useState(true);
  const [known, setKnown] = useState(readKnown);
  const items = useMemo(() => groupErrors(snap.attempts), [snap.attempts]);
  // Chip counts = what each chip would list (known ones left out while hidden)
  const visible = hideKnown ? items.filter((it) => !known.has(it.key)) : items;
  const shown = visible.filter((it) => {
    if (!KIND_TEST[kind](it)) return false;
    if (q.trim()) {
      const hay = `${it.wrong} ${it.fix} ${it.note} ${it.question}`;
      return window.SearchMatch ? window.SearchMatch.matches([hay], q) : hay.toLowerCase().includes(q.toLowerCase());
    }
    return true;
  });
  const toggleKnown = (key) => {
    const next = new Set(known);
    if (next.has(key)) next.delete(key); else next.add(key);
    setKnown(next);
    try { localStorage.setItem(KNOWN_KEY(), JSON.stringify([...next])); } catch { /* private mode */ }
  };
  const knownCount = items.filter((it) => known.has(it.key)).length;
  return (
    <>
      <p className="sph-errintro">
        Mọi lỗi AI và giáo viên đã chỉ ra trong {snap.attempts.length} bài gần đây — <b>lỗi lặp lại nhiều lần xếp trên cùng</b>.
        Đọc to câu đã sửa vài lần, rồi bấm <b>Đã nhớ</b> để cất khỏi danh sách.
      </p>
      <div className="sph-filters" role="group" aria-label="Lọc lỗi">
        {KIND_LABEL.map(([k, l]) => (
          <button type="button" key={k} className={`sph-chip${kind === k ? ' active' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{l} ({visible.filter(KIND_TEST[k]).length})</button>
        ))}
      </div>
      <div className="sph-errtools">
        <input type="search" className="sph-search" placeholder="🔍 Tìm trong sổ lỗi…" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="sph-check"><input type="checkbox" checked={hideKnown} onChange={(e) => setHideKnown(e.target.checked)} /> Ẩn lỗi đã nhớ ({knownCount})</label>
      </div>
      {!items.length && <div className="sph-empty-small">Chưa có lỗi nào được ghi nhận — luyện thêm vài câu để AI chỉ ra chỗ cần sửa nhé.</div>}
      {items.length > 0 && !visible.length && !q.trim() && <div className="sph-empty-small">🎉 Bạn đã nhớ hết các lỗi trong sổ. Bỏ tick “Ẩn lỗi đã nhớ” để ôn lại.</div>}
      {visible.length > 0 && !shown.length && <div className="sph-empty-small">Không có lỗi nào khớp bộ lọc này.</div>}
      {items.length > 0 && !visible.length && q.trim() && <div className="sph-empty-small">Không có lỗi nào khớp bộ lọc này.</div>}
      <div className="sph-errlist">
        {shown.map((it) => {
          const isKnown = known.has(it.key);
          const latest = it.attempts[0];
          return (
            <div className={`sph-err${isKnown ? ' sph-err--known' : ''}`} key={it.key}>
              <div className="sph-err-main">
                <div className="sph-err-line">
                  <s className="sph-err-wrong">{it.wrong}</s>
                  {it.fix && <><i className="fas fa-arrow-right sph-err-arrow" /><b className="sph-err-fix">{it.fix}</b></>}
                </div>
                {it.note && <div className="sph-err-note">💡 {it.note}</div>}
                <div className="sph-err-meta">
                  {it.count >= 2 && <span className="sph-tag sph-tag--repeat">Gặp {it.count} lần</span>}
                  <span className={`sph-tag ${it.kind === 'unnatural' ? 'sph-tag--soft' : 'sph-tag--err'}`}>{it.kind === 'unnatural' ? 'Chưa tự nhiên' : 'Lỗi sai'}</span>
                  {it.by === 'teacher' && <span className="sph-tag sph-tag--gv">💬 GV</span>}
                  {it.question && <span className="sph-err-q" title={it.question}>Câu: {it.question}{otherQs(it) > 0 ? ` (+${otherQs(it)} câu khác)` : ''}</span>}
                </div>
              </div>
              <div className="sph-err-actions">
                <button type="button" className={`sph-mini-btn${isKnown ? ' on' : ''}`} onClick={() => toggleKnown(it.key)} aria-pressed={isKnown}>
                  <i className={`fas ${isKnown ? 'fa-rotate-left' : 'fa-check'}`} /> {isKnown ? 'Ôn lại' : 'Đã nhớ'}
                </button>
                {latest && <button type="button" className="sph-mini-btn" onClick={() => E.openHistoryModal(latest)}><i className="fas fa-magnifying-glass" /> Xem bài</button>}
                {it.questionId && <button type="button" className="sph-mini-btn" onClick={() => E.openPracticeForQuestion(it.questionId)}><i className="fas fa-microphone" /> Luyện lại</button>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// The view (Bài đã làm / Sổ lỗi) goes into the address bar as &view=errors,
// keeping the entry's state; "Sổ lỗi" links elsewhere open it directly.
function writeView(view) {
  if (!document.getElementById('screen-history')?.classList.contains('active')) return;
  const url = new URL(window.location.href);
  if (url.searchParams.get('tab') !== 'history') return;
  if (view === 'errors') url.searchParams.set('view', 'errors'); else url.searchParams.delete('view');
  window.history.replaceState(window.history.state, '', url.pathname + url.search);
}

// An answer still being graded ("Đang chấm") used to stay that way until the
// student reloaded the page — the list now re-reads itself every 20 s while
// one is waiting (for up to 15 min: a queued re-grade can take longer, and
// the inbox tells the student when it lands).
const GRADING_POLL_MS = 20 * 1000;
const GRADING_POLL_MAX_MS = 15 * 60 * 1000;
function useRefreshWhileGrading(snap) {
  const waiting = snap.status === 'ready' && snap.attempts.some((a) => a.status === 'pending');
  const [since] = useState(() => Date.now());
  useEffect(() => {
    if (!waiting || Date.now() - since > GRADING_POLL_MAX_MS) return undefined;
    const t = setTimeout(() => { if (!document.hidden) historyStore.load({ force: true }); }, GRADING_POLL_MS);
    return () => clearTimeout(t);
  }, [waiting, snap.loadedAtMs, since]);
}

export function HistoryScreen() {
  const snap = useHistory();
  const [view, setView] = useState(() => (new URLSearchParams(window.location.search).get('view') === 'errors' ? 'errors' : 'attempts'));
  useEffect(() => onHistoryView(setView), []);
  useEffect(() => { writeView(view); }, [view]);
  useRefreshWhileGrading(snap);
  const errCount = useMemo(() => groupErrors(snap.attempts).length, [snap.attempts]);
  const first = snap.status === 'loading' && !snap.attempts.length;
  return (
    <>
      <div className="sp-page-header">
        <div className="sp-page-header-inner">
          <h2 className="sp-page-header-title">📋 Lịch sử luyện Speaking</h2>
          <button type="button" className="btn-secondary" onClick={() => E.goBackFromHistory()}>
            <i className="fas fa-arrow-left" /> Quay lại
          </button>
        </div>
      </div>
      <div className="history-body sph-body">
        {(first || snap.status === 'idle') && <div className="spinner" />}
        {snap.status === 'error' && !snap.attempts.length && (
          <div className="state-error">
            <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Lỗi tải lịch sử</p>
            <p style={{ fontSize: 13, color: 'var(--text3,#6b7280)' }}>Vui lòng kiểm tra kết nối mạng và thử lại.</p>
            <button type="button" className="btn-primary retry-btn" onClick={() => historyStore.load({ force: true })}><i className="fas fa-rotate-right" /> Thử lại</button>
          </div>
        )}
        {snap.status === 'ready' && !snap.attempts.length && (
          <div className="history-empty">
            <p style={{ fontSize: 48, marginBottom: 16 }}>🎙</p>
            <p style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>Chưa có bài luyện nào</p>
            <p>Hãy bắt đầu luyện tập và nhận AI feedback ngay! Mỗi bài nói được lưu ở đây 3 tháng, kèm điểm và lỗi cần sửa.</p>
            <button type="button" className="btn-primary" style={{ marginTop: 20 }} onClick={() => E.goPractice()}>
              <i className="fas fa-microphone" /> Luyện ngay
            </button>
          </div>
        )}
        {snap.attempts.length > 0 && (
          <>
            <Summary snap={snap} />
            <div className="sph-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={view === 'attempts'} className={`sph-tab${view === 'attempts' ? ' active' : ''}`} onClick={() => setView('attempts')}>
                <i className="fas fa-list" /> Bài đã làm <span className="sph-tab-n">{snap.total}</span>
              </button>
              <button type="button" role="tab" aria-selected={view === 'errors'} className={`sph-tab${view === 'errors' ? ' active' : ''}`} onClick={() => setView('errors')}>
                <i className="fas fa-book-bookmark" /> Sổ lỗi <span className="sph-tab-n sph-tab-n--err">{errCount}</span>
              </button>
              {snap.status === 'loading' && <span className="sph-refresh"><i className="fas fa-spinner fa-spin" /> Đang cập nhật…</span>}
            </div>
            {view === 'attempts' ? <AttemptsTab snap={snap} /> : <ErrorsTab snap={snap} />}
          </>
        )}
      </div>
    </>
  );
}

// Home page: the last few answers, one tap from their mistakes
export function RecentHistory() {
  const snap = useHistory();
  useEffect(() => { historyStore.load(); }, []);
  useRefreshWhileGrading(snap);
  const errs = useMemo(() => groupErrors(snap.attempts).length, [snap.attempts]);
  if (snap.status !== 'loading' && !snap.attempts.length) return null;
  const recent = snap.attempts.slice(0, 5);
  return (
    <section className="sph-recent" aria-labelledby="sph-recent-title">
      <div className="sph-recent-head">
        <h2 id="sph-recent-title"><i className="fas fa-clock-rotate-left" /> Bài gần đây</h2>
        <div className="sph-recent-links">
          {errs > 0 && <button type="button" className="sph-link sph-link--err" onClick={() => openHistoryView('errors')}><i className="fas fa-book-bookmark" /> Sổ lỗi ({errs})</button>}
          <button type="button" className="sph-link" onClick={() => openHistoryView('attempts')}>Xem tất cả <i className="fas fa-arrow-right" /></button>
        </div>
      </div>
      {!recent.length && <div className="sph-recent-skel"><span /><span /><span /></div>}
      <div className="sph-recent-list">
        {recent.map((a) => {
          const n = errorsOf(a).length;
          const st = statusOf(a);
          return (
            <button type="button" className="sph-recent-row" key={a._id} onClick={() => E.openHistoryModal(a)}>
              <Band a={a} />
              <span className="sph-recent-main">
                <span className="sph-recent-q">{a.question || 'Không có câu hỏi'}</span>
                <span className="sph-recent-meta">
                  <span className={`sph-tag ${partClass(a)}`}>{partLabel(a)}</span>
                  {ago(a.createdAt, snap.loadedAtMs)}
                  {st === 'ok' && (n ? <b className="sph-recent-err"> · {n} lỗi cần sửa</b> : <span className="sph-recent-ok"> · không có lỗi</span>)}
                  {(st === 'pending' || st === 'queued') && <span> · đang chấm</span>}
                  {st === 'error' && <span className="sph-recent-err"> · chấm lỗi — bấm để thử lại</span>}
                </span>
              </span>
              <i className="fas fa-chevron-right sph-recent-go" />
            </button>
          );
        })}
      </div>
    </section>
  );
}
