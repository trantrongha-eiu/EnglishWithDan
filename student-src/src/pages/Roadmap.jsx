import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../utils/api';
import { hasPremiumAccess } from '../utils/plan';
import { openUpgrade, siteConfirm, useLeaveWarning } from '../utils/shell';
import { useToast } from '../contexts/ToastContext';
import { readHomeworkCache, writeHomeworkCache } from '../utils/homework';
import { addDays, fmtDM, freshTemplates, homeworkForWeek, minutesLabel, newBlockId, safeNext, setRoadmapReady } from '../utils/roadmap';
import GoalForm from './roadmap/GoalForm';
import Priorities from './roadmap/Priorities';
import { WeekEdit, WeekView } from './roadmap/WeekGrid';
import WeekReview from './roadmap/WeekReview';
import ClassTemplates from './roadmap/ClassTemplates';

// 🗺️ Lộ trình của tôi — /app/lo-trinh (2026-12-08). The student's own week:
//   setup  goal + free days → priorities per category → suggested timetable
//   view   this week, blocks tick themselves from practice (backend
//          roadmapService), "this week only" moves / skips / manual ticks
//   edit   the repeating timetable: change, add, delete, drag between days
// Replaced Hồ sơ › Mục tiêu (its goal form, "Kế hoạch tuần này", AI plan)
// and the read-only weekly-plan popup. Data: GET/PUT/PATCH /api/roadmap.
// v2 (2026-12-08): 📌 the class's lộ trình mẫu (copy into the editor) and
// 📊 Tổng kết tuần (GET /api/roadmap/review).
// 2026-12-12: required — practice pages are locked until one is saved
// (components/VocabGate.jsx sends the student here with ?next=<page>, and
// the first save goes back there). An exam date that has passed asks for a
// new one; the goal's feasibility note shows under the chips.

const SLOW = { timeout: 90000 };
const json = (method, body) => ({ ...SLOW, method, body: JSON.stringify(body) });

function AiCard({ hasTarget }) {
  const premium = useMemo(() => hasPremiumAccess(), []);
  const [state, setState] = useState({ open: false });
  const load = (refresh) => {
    setState({ open: true, loading: true });
    apiFetch(`/goals/ai-plan${refresh ? '?refresh=1' : ''}`, SLOW)
      .then((d) => setState({ open: true, text: d.aiPlan || '' }))
      .catch(() => setState({ open: true, failed: true }));
  };
  const paragraphs = (state.text || '').split(/\n\n+/).filter((p) => p.trim());
  return (
    <details className="rm-card rm-panel rm-ai" onToggle={(e) => { if (e.currentTarget.open && !state.open && premium && hasTarget) load(false); }}>
      <summary><span>🤖 Nhận xét lộ trình từ AI</span></summary>
      {!premium && (
        <p className="rm-muted">Nhận xét AI dành cho tài khoản Premium.{' '}
          <button type="button" className="rm-link" onClick={() => openUpgrade()}>Nâng cấp</button></p>
      )}
      {premium && !hasTarget && <p className="rm-muted">Đặt band mục tiêu để AI nhận xét lộ trình của bạn.</p>}
      {premium && hasTarget && (
        <>
          {state.loading && <p className="rm-muted">Đang tải nhận xét AI…</p>}
          {state.failed && <p className="rm-muted">Không tải được nhận xét AI.</p>}
          {!state.loading && paragraphs.map((p, i) => <p key={i} className="rm-ai-p">{p.trim()}</p>)}
          {!state.loading && state.open && (
            <button type="button" className="rm-btn" onClick={() => load(true)}><i className="fas fa-sync-alt" /> Tạo lại nhận xét</button>
          )}
        </>
      )}
    </details>
  );
}

const FEASIBILITY_WARN = { tight: '⏳', challenging: '⚠️' };

function GoalChips({ goal }) {
  if (!goal?.hasGoal) return null;
  const warn = FEASIBILITY_WARN[goal.feasibility?.level];
  return (
    <>
    <div className="rm-goal-chips">
      {goal.targetBand != null && <span className="rm-goal-chip">🎯 Mục tiêu <b>{Number(goal.targetBand).toFixed(1)}</b></span>}
      {goal.examDate && (
        <span className={`rm-goal-chip${goal.examUrgency === 'critical' || goal.examUrgency === 'high' ? ' is-hot' : ''}`}>
          📅 Thi {fmtDM(String(goal.examDate).slice(0, 10))}{goal.daysRemaining != null && !goal.isPastExamDate ? <> · còn <b>{goal.daysRemaining}</b> ngày</> : ' · đã qua'}
        </span>
      )}
      {!!goal.weeklyStudyMinutes && <span className="rm-goal-chip">⏱️ {minutesLabel(goal.weeklyStudyMinutes)}/tuần</span>}
    </div>
    {warn && <p className="rm-feasible">{warn} {goal.feasibility.message}</p>}
    </>
  );
}

function Progress({ summary }) {
  const pct = summary.blocks ? Math.round((summary.done / summary.blocks) * 100) : 0;
  return (
    <div className="rm-progress" aria-label="Tiến độ tuần">
      <div className="rm-progress-text">
        <b>{summary.done}</b>/{summary.blocks} buổi xong · {minutesLabel(summary.doneMinutes)}/{minutesLabel(summary.plannedMinutes)}
        {summary.missed > 0 && <span className="rm-progress-late"> · {summary.missed} buổi bị lỡ — dời sang ngày khác hoặc học bù</span>}
      </div>
      <div className="rm-bar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export default function Roadmap() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [week, setWeek] = useState(null); // null = this week
  const [mode, setMode] = useState('view'); // view | edit
  const [draft, setDraft] = useState(null); // { blocks, weights, tracks, fresh }
  const [panel, setPanel] = useState(null); // goal | prio (settings, after setup)
  const [step, setStep] = useState(1); // setup wizard
  const [busy, setBusy] = useState(false);
  const [homework, setHomework] = useState(() => readHomeworkCache());
  const reqId = useRef(0);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next')); // the locked page that sent the student here

  const load = useCallback((w = week) => {
    const id = ++reqId.current;
    return apiFetch(`/roadmap${w ? `?week=${w}` : ''}`, SLOW)
      .then((d) => {
        if (d.roadmap?.setupDone) setRoadmapReady(true);
        if (id === reqId.current) { setData(d); setError(null); }
      })
      .catch((e) => { if (id === reqId.current) setError(e.coldStart ? 'Server đang khởi động, thử lại sau vài giây.' : (e.message || 'Không tải được lộ trình.')); });
  }, [week]);

  useEffect(() => { load(week); }, [week]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    apiFetch('/assignments/mine').then((d) => { writeHomeworkCache(d); setHomework(d); }).catch(() => {});
  }, []);

  const editing = mode === 'edit' && !!draft;
  useLeaveWarning(editing);

  const setup = data && !data.roadmap.setupDone && !editing;
  const hw = useMemo(() => (data ? homeworkForWeek(homework, data.week.weekStart) : { byDate: {}, open: [] }), [homework, data]);

  if (error && !data) {
    return (
      <div className="rm-page">
        <div className="rm-card rm-empty">
          <p>{error}</p>
          <button type="button" className="rm-btn rm-btn-primary" onClick={() => load()}>Thử lại</button>
        </div>
      </div>
    );
  }
  if (!data) return <div className="rm-page"><div className="rm-card rm-empty">Đang tải lộ trình…</div></div>;

  const { roadmap, goal, auto, options } = data;
  const classTemplates = data.classTemplates || [];
  const thisWeek = data.week;
  const isCurrentWeek = thisWeek.today >= thisWeek.weekStart && thisWeek.today <= thisWeek.weekEnd;

  function startEdit(blocks, extra = {}) {
    setDraft({
      blocks: blocks.map((b) => ({ ...b })),
      weights: extra.weights || roadmap.weights,
      tracks: extra.tracks || roadmap.tracks,
      fresh: !!extra.fresh,
      fromClassId: extra.fromClassId || null,
    });
    setMode('edit');
    setPanel(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function suggest(weights, tracks) {
    setBusy(true);
    try {
      const d = await apiFetch('/roadmap/suggest', json('POST', { weights, tracks }));
      if (!d.blocks.length) { toast('Chưa xếp được buổi nào — hãy chọn ngày rảnh và để ít nhất một mục khác 0.', 'info'); return; }
      startEdit(d.blocks, { weights, tracks, fresh: true });
    } catch (e) {
      toast(e.message || 'Không tạo được lịch gợi ý.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!draft.blocks.length) { toast('Lộ trình cần ít nhất 1 buổi học mỗi tuần — bấm "+ Thêm buổi" ở một ngày.', 'error'); return; }
    const bad = draft.blocks.find((b) => !(Number(b.minutes) >= options.limits.minBlockMinutes && Number(b.minutes) <= options.limits.maxBlockMinutes));
    if (bad) { toast(`Mỗi buổi từ ${options.limits.minBlockMinutes} đến ${options.limits.maxBlockMinutes} phút.`, 'error'); return; }
    setBusy(true);
    try {
      const d = await apiFetch('/roadmap', json('PUT', {
        blocks: draft.blocks.map((b) => ({ ...b, minutes: Number(b.minutes) })),
        weights: draft.weights, tracks: draft.tracks, week: week || undefined,
        fromClassId: draft.fromClassId || undefined,
      }));
      const first = !roadmap.setupDone;
      setData(d);
      setMode('view');
      setDraft(null);
      setRoadmapReady(true);
      if (first && next) {
        toast('Đã lưu lộ trình! Đang mở lại trang bạn định học…', 'success');
        navigate(next, { replace: true });
        return;
      }
      toast(first ? 'Đã lưu lộ trình! Mỗi ngày Dan sẽ nhắc bạn các buổi cần học.' : 'Đã lưu lộ trình!', 'success');
    } catch (e) {
      toast(e.message || 'Không lưu được lộ trình.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function savePriorities(p) {
    setBusy(true);
    try {
      setData(await apiFetch('/roadmap', json('PUT', { weights: p.weights, tracks: p.tracks, week: week || undefined })));
      toast('Đã lưu mức ưu tiên.', 'success');
    } catch (e) {
      toast(e.message || 'Không lưu được.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function onAction(block, type, arg) {
    const body = { weekStart: thisWeek.weekStart, blockId: block.id };
    if (type === 'done') body.done = arg;
    if (type === 'move') body.moveTo = arg;
    if (type === 'skip') body.removed = true;
    if (type === 'restore') body.reset = true;
    setBusy(true);
    try {
      setData(await apiFetch('/roadmap/week', json('PATCH', body)));
    } catch (e) {
      toast(e.message || 'Không cập nhật được.', 'error');
    } finally {
      setBusy(false);
    }
  }

  // 📌 copy the class template into the editor (saved only on 💾)
  function applyTemplate(t) {
    const go = () => startEdit(t.blocks.map((b) => ({ ...b, id: newBlockId() })), {
      fresh: true, fromClassId: t.classId,
      weights: draft?.weights, tracks: draft?.tracks,
    });
    const hasOwn = editing ? draft.blocks.length > 0 : roadmap.blocks.length > 0;
    if (hasOwn) siteConfirm('Dùng lịch mẫu của lớp?', `Lịch đang có sẽ được thay bằng lịch mẫu của lớp ${t.className} (bạn xem và chỉnh trước khi lưu).`, 'Dùng lịch mẫu', go);
    else go();
  }

  function cancelEdit() {
    const close = () => { setMode('view'); setDraft(null); };
    if (draft?.fresh || roadmap.blocks.length) siteConfirm('Bỏ thay đổi?', 'Các thay đổi chưa lưu sẽ mất.', 'Bỏ thay đổi', close);
    else close();
  }

  function resetAll() {
    siteConfirm('Lập lại từ đầu?', 'Lịch học và mức ưu tiên đã lưu sẽ bị xoá (mục tiêu và lịch sử luyện tập vẫn giữ).', 'Xoá & lập lại', async () => {
      setBusy(true);
      try {
        setData(await apiFetch('/roadmap', { ...SLOW, method: 'DELETE' }));
        setRoadmapReady(false);
        setMode('view'); setDraft(null); setStep(1); setPanel(null);
      } catch (e) {
        toast(e.message || 'Không xoá được.', 'error');
      } finally {
        setBusy(false);
      }
    });
  }

  const goalReady = goal?.targetBand != null && goal?.studyDays?.length && goal?.preferredSessionMinutes;

  return (
    <div className="rm-page">
      <div className="rm-hero pf-hero pf-hero-teal" data-mascot="none">
        <div className="rm-hero-top">
          <div className="pf-hero-body">
            <h1>Lộ trình <span className="pf-tag">của tôi</span></h1>
            <p className="rm-hero-sub pf-hero-sub">Lịch học tuần cho Reading · Listening · Writing · Speaking · Từ vựng · Ngữ pháp — học xong buổi nào, buổi đó tự đánh dấu.</p>
          </div>
          {!setup && !editing && (
            <div className="rm-hero-actions">
              <button type="button" className="rm-btn rm-btn-primary" onClick={() => startEdit(roadmap.blocks)} disabled={busy}>✏️ Chỉnh lịch</button>
              <button type="button" className={`rm-btn${panel === 'goal' ? ' is-on' : ''}`} onClick={() => setPanel(panel === 'goal' ? null : 'goal')}>🎯 Mục tiêu</button>
              <button type="button" className={`rm-btn${panel === 'prio' ? ' is-on' : ''}`} onClick={() => setPanel(panel === 'prio' ? null : 'prio')}>⚖️ Ưu tiên</button>
            </div>
          )}
        </div>
        <GoalChips goal={goal} />
      </div>

      {setup && (
        <div className="rm-card rm-required" role="note">
          <b>🔒 Bắt buộc trước khi luyện tập</b>
          <span>
            Các trang Reading · Listening · Writing · Speaking và khóa học mở sau khi bạn lưu lộ trình
            {next ? ' — lưu xong bạn quay lại đúng trang vừa mở' : ''}. Chỉ 3 bước, khoảng 1–2 phút; sau này vẫn chỉnh được bất cứ lúc nào.
          </span>
        </div>
      )}

      {!setup && !editing && goal?.isPastExamDate && panel !== 'goal' && (
        <div className="rm-card rm-exam-past">
          <span>📅 Ngày thi {fmtDM(String(goal.examDate).slice(0, 10))} đã qua. Cập nhật ngày thi mới để Dan tính lại mức gấp và xếp lịch cho đúng.</span>
          <button type="button" className="rm-btn rm-btn-primary" onClick={() => setPanel('goal')}>Cập nhật mục tiêu</button>
        </div>
      )}

      {setup && classTemplates.length > 0 && (
        <>
          <p className="rm-muted rm-tpl-intro">Giáo viên đã soạn sẵn lịch học cho lớp — dùng luôn (vẫn chỉnh được), hoặc tự lập lịch theo mục tiêu ở dưới.</p>
          <ClassTemplates templates={classTemplates} options={options} onUse={applyTemplate} busy={busy} />
        </>
      )}

      {setup && (
        <div className="rm-card rm-setup">
          <ol className="rm-steps">
            <li className={step === 1 ? 'is-on' : 'is-done'}>Mục tiêu &amp; thời gian rảnh</li>
            <li className={step === 2 ? 'is-on' : ''}>Ưu tiên &amp; bài học</li>
            <li>Chỉnh lịch &amp; lưu</li>
          </ol>
          {step === 1 && (
            <GoalForm goal={goal} submitLabel="Tiếp tục →" onSaved={(g) => { setData((d) => ({ ...d, goal: g })); setStep(2); }} />
          )}
          {step === 2 && (
            <SetupPriorities options={options} auto={auto} roadmap={roadmap} busy={busy} goal={goal}
              onBack={() => setStep(1)} onSuggest={suggest} />
          )}
        </div>
      )}

      {!setup && panel === 'goal' && !editing && (
        <div className="rm-card">
          <h2 className="rm-h2">🎯 Mục tiêu &amp; thời gian rảnh</h2>
          <GoalForm goal={goal} onSaved={(g) => {
            setData((d) => ({ ...d, goal: g }));
            siteConfirm('Xếp lại lịch?', 'Tạo lịch gợi ý mới theo ngày rảnh và thời gian bạn vừa đặt? (Bạn xem và chỉnh trước khi lưu.)', 'Tạo lịch gợi ý',
              () => suggest(roadmap.weights, roadmap.tracks));
          }} />
        </div>
      )}

      {!setup && panel === 'prio' && !editing && (
        <PrioritiesPanel options={options} auto={auto} roadmap={roadmap} busy={busy}
          onSave={savePriorities} onSuggest={suggest} />
      )}

      {editing && (
        <div className="rm-card rm-editbar">
          <div>
            <b>{draft.fresh ? '✨ Lịch gợi ý — chưa lưu' : '✏️ Đang chỉnh lịch'}</b>
            <p className="rm-muted">Lịch này lặp lại mỗi tuần. Kéo thả buổi học sang ngày khác (hoặc đổi ở ô ngày), đổi mục, số phút, ghi chú. Tổng: <b>{minutesLabel(draft.blocks.reduce((t, b) => t + (Number(b.minutes) || 0), 0))}</b>/tuần.</p>
          </div>
          <div className="rm-hero-actions">
            <button type="button" className="rm-btn rm-btn-primary" onClick={saveDraft} disabled={busy}>{busy ? 'Đang lưu…' : '💾 Lưu lộ trình'}</button>
            <button type="button" className="rm-btn" onClick={() => suggest(draft.weights, draft.tracks)} disabled={busy || !goalReady}
              title={goalReady ? 'Xếp lại từ mục tiêu + ưu tiên' : 'Đặt mục tiêu trước'}>✨ Gợi ý lại</button>
            {classTemplates.map((t) => (
              <button key={t.classId} type="button" className="rm-btn" onClick={() => applyTemplate(t)} disabled={busy}>📌 Lịch mẫu lớp {t.className}</button>
            ))}
            <button type="button" className="rm-btn" onClick={cancelEdit} disabled={busy}>Huỷ</button>
            {roadmap.setupDone && <button type="button" className="rm-btn is-danger" onClick={resetAll} disabled={busy}>Lập lại từ đầu</button>}
          </div>
        </div>
      )}

      {editing && (
        <WeekEdit blocks={draft.blocks} options={options} sessionMinutes={goal?.preferredSessionMinutes}
          setBlocks={(fn) => setDraft((d) => ({ ...d, blocks: typeof fn === 'function' ? fn(d.blocks) : fn }))} />
      )}

      {!setup && !editing && (
        <>
          <ClassTemplates templates={freshTemplates(classTemplates, roadmap)} options={options} onUse={applyTemplate} busy={busy} dismissible compact />

          <div className="rm-card rm-weekbar">
            <div className="rm-weeknav">
              <button type="button" className="rm-btn" aria-label="Tuần trước" onClick={() => setWeek(addDays(thisWeek.weekStart, -7))}>‹</button>
              <b className="rm-weeklabel">Tuần {fmtDM(thisWeek.weekStart)} – {fmtDM(thisWeek.weekEnd)}</b>
              <button type="button" className="rm-btn" aria-label="Tuần sau" onClick={() => setWeek(addDays(thisWeek.weekStart, 7))}>›</button>
              {!isCurrentWeek && <button type="button" className="rm-btn" onClick={() => setWeek(null)}>Tuần này</button>}
            </div>
            <Progress summary={thisWeek.summary} />
          </div>

          {hw.open.length > 0 && (
            <div className="rm-card rm-hwstrip">
              <b>📚 Bài tập về nhà chưa xong ({hw.open.length})</b>
              <div className="rm-hwlist">
                {hw.open.slice(0, 6).map((h) => (
                  <a key={h.id} href="/app/classroom" className={`rm-hw ${h.status === 'missed' ? 'is-missed' : ''}`}>
                    {h.title}{h.deadline ? ` · hạn ${fmtDM(new Date(new Date(h.deadline).getTime() + 7 * 3600e3).toISOString())}` : ''}
                  </a>
                ))}
              </div>
            </div>
          )}

          {!roadmap.blocks.length && (
            <div className="rm-card rm-empty">
              <p>Lộ trình chưa có buổi học nào.</p>
              <button type="button" className="rm-btn rm-btn-primary" onClick={() => startEdit([])}>+ Thêm buổi học</button>
            </div>
          )}

          <WeekView week={thisWeek} options={options} homework={hw} onAction={onAction} busy={busy} />

          {thisWeek.skipped?.length > 0 && (
            <div className="rm-card rm-skipped">
              <b>Đã bỏ trong tuần này:</b>
              {thisWeek.skipped.map((b) => {
                const c = options.categories.find((x) => x.key === b.category);
                return (
                  <button type="button" key={b.id} className="rm-btn" disabled={busy} onClick={() => onAction(b, 'restore')}>
                    ↺ {c?.icon} {c?.label} {minutesLabel(b.minutes)} ({fmtDM(b.date)})
                  </button>
                );
              })}
            </div>
          )}

          {thisWeek.weekStart <= thisWeek.today && (
            <WeekReview week={isCurrentWeek ? null : thisWeek.weekStart} isCurrentWeek={isCurrentWeek}
              refreshKey={`${thisWeek.summary.done}-${thisWeek.summary.blocks}`} />
          )}

          <AiCard hasTarget={goal?.targetBand != null} />
        </>
      )}
    </div>
  );
}

function SetupPriorities({ options, auto, roadmap, busy, goal, onBack, onSuggest }) {
  const [p, setP] = useState({ weights: roadmap.weights, tracks: roadmap.tracks });
  const f = goal?.feasibility;
  return (
    <div>
      {f?.message && <p className={`rm-feasible${FEASIBILITY_WARN[f.level] ? '' : ' is-ok'}`}>{FEASIBILITY_WARN[f.level] || '✅'} {f.message}</p>}
      <p className="rm-muted">Dan đã đặt sẵn mức ưu tiên <b>tự động</b> theo mục tiêu và điểm yếu của bạn. Kéo thanh để tự chỉnh (0 = không học mục đó), và chọn bài học/khóa học cho từng mục.</p>
      <Priorities options={options} auto={auto} weights={p.weights} tracks={p.tracks} onChange={setP} />
      <div className="rm-form-actions">
        <button type="button" className="rm-btn" onClick={onBack}>← Quay lại</button>
        <button type="button" className="rm-btn rm-btn-primary" disabled={busy} onClick={() => onSuggest(p.weights, p.tracks)}>
          {busy ? 'Đang xếp lịch…' : '✨ Tạo lịch gợi ý'}
        </button>
      </div>
    </div>
  );
}

function PrioritiesPanel({ options, auto, roadmap, busy, onSave, onSuggest }) {
  const [p, setP] = useState({ weights: roadmap.weights, tracks: roadmap.tracks });
  return (
    <div className="rm-card">
      <h2 className="rm-h2">⚖️ Mức ưu tiên &amp; bài học</h2>
      <Priorities options={options} auto={auto} weights={p.weights} tracks={p.tracks} onChange={setP} />
      <div className="rm-form-actions">
        <button type="button" className="rm-btn rm-btn-primary" disabled={busy} onClick={() => onSave(p)}>Lưu ưu tiên</button>
        <button type="button" className="rm-btn" disabled={busy} onClick={() => onSuggest(p.weights, p.tracks)}>✨ Xếp lại lịch theo ưu tiên</button>
      </div>
      <p className="rm-muted">"Lưu ưu tiên" giữ nguyên lịch hiện tại (bài học mới áp dụng cho các buổi chưa chọn bài riêng). "Xếp lại lịch" tạo lịch gợi ý mới để bạn xem và lưu.</p>
    </div>
  );
}
