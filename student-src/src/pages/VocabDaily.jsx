import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import LevelBadge from '../components/LevelBadge';
import LevelStack from '../components/LevelStack';
import MemeImg from '../components/MemeImg';
import { playSound, prefetchAudio, speakWord } from '../utils/vocab';
import SlowSpeechButton from '../components/SlowSpeechButton';
import { resultImage, siteConfirm, siteToast, spawnConfetti, useLeaveWarning, showBadges } from '../utils/shell';
import { LEVELS, STEPS, dailyApi, hhmm, levelName, whenText } from '../utils/vocabDaily';

// 📅 Học từ vựng bắt buộc — /app/vocab-daily (backend services/vocabDailyService.js).
// Home: today's 2 sessions on the book the student's class assigned (or, with
// no such class, the one their band suggests — self-study), the "giờ vàng" (words
// due by memory level), the 5-level distribution, other books, history.
// Session: ① review last session's mistakes + due words → ② learn the new
// words → ③ test them → ④ redo every miss. All grading is on the server.

const badgeOf = (b) => ({ levelBook: b.key || b.levelKey, levelBadge: b.badge });

export default function VocabDaily() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [session, setSession] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(() => dailyApi.status().then((st) => {
    setStatus(st);
    setError('');
  }).catch((e) => {
    setError(e.body?.requiresPremium ? 'premium' : (e.message || 'Không tải được'));
  }), []);

  useEffect(() => {
    let alive = true;
    dailyApi.status().then((st) => { if (alive) setStatus(st); })
      .catch((e) => { if (alive) setError(e.body?.requiresPremium ? 'premium' : (e.message || 'Không tải được')); });
    return () => { alive = false; };
  }, []);

  const start = useCallback(async (book, extra = false) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await dailyApi.start({ book, extra });
      if (r.session) {
        setSession(r.session);
        setParams(p => { p.set('s', r.session._id); return p; }, { replace: true });
      } else {
        setNotice(r);
      }
    } catch (e) {
      siteToast(e.message || 'Không bắt đầu được', 'error');
    } finally {
      setBusy(false);
    }
  }, [setParams]);

  // "Bỏ qua phiên này": 1 lần / ngày, mở các bài trong 3 giờ (phiên vẫn còn nợ)
  const skip = useCallback(() => {
    const n = (status?.today?.completed || 0) + 1;
    const hours = status?.today?.skipHours || 3;
    siteConfirm(
      '⏭️ Bỏ qua phiên từ vựng?',
      `Mỗi ngày bạn chỉ được bỏ qua 1 lần. Reading, Listening, Writing, Speaking và Mock Test sẽ mở trong ${hours} giờ — sau đó khóa lại nếu bạn vẫn chưa học phiên ${n}.`,
      `Bỏ qua ${hours} giờ`,
      async () => {
        setBusy(true);
        try {
          const r = await dailyApi.skip();
          siteToast(`Đã bỏ qua — các bài mở tới ${hhmm(r.until)}.`, 'success', 6000);
        } catch (e) {
          siteToast(e.message || 'Chưa bỏ qua được', 'error', 6000);
        } finally {
          setBusy(false);
          load();
        }
      },
    );
  }, [status, load]);

  // ?s=<id> reopens a session after a reload; ?go=1 starts today's at once
  const sid = params.get('s');
  const go = params.get('go');
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !status) return;
    opened.current = true;
    if (sid) {
      dailyApi.session(sid).then(r => { if (r.session?.status === 'active') setSession(r.session); }).catch(() => {});
    } else if (go && !status.today.canSkip && (status.today.available || status.active.length)) {
      // (with today's skip still unused the home shows both choices instead)
      dailyApi.start({ book: params.get('book') || undefined }).then((r) => {
        if (!r.session) return;
        setSession(r.session);
        setParams(p => { p.set('s', r.session._id); p.delete('go'); return p; }, { replace: true });
      }).catch(() => {});
    }
  }, [status, sid, go, params, setParams]);

  const exit = useCallback(() => {
    setSession(null);
    setParams(p => { p.delete('s'); p.delete('go'); return p; }, { replace: true });
    load();
  }, [load, setParams]);

  if (error === 'premium') {
    return (
      <div className="vd-page"><div className="vd-card vd-empty">
        <h2>📅 Học từ vựng mỗi ngày</h2>
        <p>Tính năng này dành cho tài khoản Premium.</p>
        <button type="button" className="btn btn-primary" onClick={() => window.openUpgradeModal?.()}>Nâng cấp Premium</button>
      </div></div>
    );
  }
  if (error) return <div className="vd-page"><div className="vd-card vd-empty">{error} <button type="button" className="btn btn-ghost btn-sm" onClick={load}>Thử lại</button></div></div>;
  if (!status) return <div className="route-loading">Đang tải…</div>;
  // keyed: "Bắt đầu phiên N+1" on the done screen swaps in a new session
  if (session) return <SessionRunner key={session._id} initial={session} onExit={exit} onStartNext={() => start(session.levelKey)} busy={busy} />;
  // ?book=<key> (from a book page's "Vào phiên học"): that book comes first
  return <DailyHome status={status} busy={busy} notice={notice} onStart={start} onSkip={skip} focusKey={params.get('book')} />;
}

/* ───────────────────────── Home ───────────────────────── */

function DailyHome({ status, busy, notice, onStart, onSkip, focusKey }) {
  const { assigned, today, books, history, settings, carryCount, active } = status;
  const mine = books.find(b => b.key === assigned.key) || {};
  const others = books.filter(b => b.key !== assigned.key);
  const activeMine = active.find(a => a.levelKey === assigned.key);
  const focus = focusKey && focusKey !== assigned.key ? books.find(b => b.key === focusKey) : null;
  const done = today.completed >= today.need;

  let headline;
  let action;
  if (activeMine) {
    headline = 'Bạn đang có một phiên học dở — học tiếp nhé!';
    action = <button type="button" className="btn btn-primary vd-go" disabled={busy} onClick={() => onStart(assigned.key, !activeMine.counted)}><i className="fas fa-play" /> Học tiếp</button>;
  } else if (done) {
    headline = `Tuyệt vời! Hôm nay bạn đã xong ${today.need}/${today.need} phiên 🎉`;
    action = <button type="button" className="btn btn-ghost vd-go" disabled={busy} onClick={() => onStart(assigned.key, true)}><i className="fas fa-plus" /> Học thêm (không bắt buộc)</button>;
  } else if (today.available) {
    headline = today.completed === 0
      ? `Bắt đầu phiên 1 hôm nay: ôn ${carryCount} từ sai + ${settings.newPerSession} từ mới`
      : `Đến giờ phiên ${today.completed + 1}: ôn ${carryCount} từ sai phiên trước + ${settings.newPerSession} từ mới`;
    action = <button type="button" className="btn btn-primary vd-go" disabled={busy} onClick={() => onStart(assigned.key)}><i className="fas fa-play" /> Bắt đầu phiên {today.completed + 1}</button>;
  } else {
    headline = `Phiên ${today.completed + 1} mở lúc ${whenText(today.nextSessionAt)} — nghỉ ngơi rồi quay lại nhé`;
    action = <button type="button" className="btn btn-ghost vd-go" disabled={busy} onClick={() => onStart(assigned.key, true)}><i className="fas fa-plus" /> Học thêm trong lúc chờ</button>;
  }

  return (
    <div className="vd-page">
      {focus && (
        <section className={`vd-card vd-focus lvl-${focus.key}`}>
          <LevelBadge book={badgeOf(focus)} size="lg" />
          <div className="vd-focus-body">
            <b>Học thêm sổ {focus.name}</b>
            <span className="vd-muted">Band {focus.band} · {focus.started || 0}/{focus.total || 0} từ đã học{focus.dueNow ? ` · ${focus.dueNow} từ đến hạn ôn` : ''}. Phiên này không tính vào phiên bắt buộc mỗi ngày{assigned.fromClass ? ` (sổ của lớp là ${assigned.name})` : ''}.</span>
            <LevelStack byLevel={focus.byLevel} total={focus.total} />
          </div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onStart(focus.key, true)}>
            <i className="fas fa-play" /> {active.some(a => a.levelKey === focus.key) ? 'Học tiếp' : 'Học sổ này'}
          </button>
        </section>
      )}
      <section className={`vd-card vd-hero lvl-${assigned.key}`}>
        <div className="vd-hero-top">
          <LevelBadge book={badgeOf(assigned)} size="lg" />
          <div className="vd-hero-title">
            <h1>📅 Học từ vựng mỗi ngày</h1>
            <div className="vd-hero-sub">
              Sổ <b>{assigned.name}</b> · dành cho band {assigned.band}
              {assigned.fromClass
                ? <> · lớp <b>{assigned.className}</b> giao</>
                : assigned.targetBand ? <> · gợi ý theo mục tiêu <b>{assigned.targetBand}</b></> : <> · <Link to="/profile">đặt band mục tiêu</Link> để được gợi ý đúng sổ</>}
            </div>
          </div>
        </div>
        <div className="vd-hero-stack">
          <LevelStack byLevel={mine.byLevel} total={mine.total} />
          <span className="vd-muted"><b>{mine.started || 0}</b>/{mine.total || 0} từ đã học · còn <b>{mine.fresh || 0}</b> từ mới</span>
        </div>
        <div className="vd-today">
          {Array.from({ length: today.need }, (_, i) => {
            const s = today.sessions.find(x => x.sessionNumber === i + 1);
            return (
              <div key={i} className={`vd-dot${s ? ' is-done' : ''}`}>
                <span>{s ? '✓' : i + 1}</span>
                <small>{s ? `Phiên ${i + 1} · ${whenText(s.completedAt)}` : `Phiên ${i + 1}${settings.sessionTimes?.[i] ? ` · mở ${settings.sessionTimes[i]}` : ''}`}</small>
              </div>
            );
          })}
          <div className="vd-today-count"><b>{Math.min(today.completed, today.need)}/{today.need}</b> phiên hôm nay</div>
        </div>
        <div className="vd-headline">{headline}</div>
        {today.locked && (
          <div className="vd-lock"><i className="fas fa-lock" /> Reading, Listening, Writing, Speaking và Mock Test đang khóa — học xong phiên này sẽ tự mở.</div>
        )}
        {today.skippedUntil && (
          <div className="vd-lock is-soft"><i className="fas fa-forward" /> Bạn đã bỏ qua phiên {today.completed + 1} — các bài mở tới <b>{hhmm(today.skippedUntil)}</b>, sau đó khóa lại nếu bạn vẫn chưa học xong.</div>
        )}
        {today.required && !today.locked && !done && today.nextSessionAt && (
          <div className="vd-lock is-soft"><i className="fas fa-unlock" /> Các bài khác đang mở. Phiên {today.completed + 1} sẽ khóa lại các bài lúc {whenText(today.nextSessionAt)} cho tới khi bạn học xong.</div>
        )}
        {!today.required && !assigned.fromClass && (
          <div className="vd-lock is-soft"><i className="fas fa-book-open" /> Không bắt buộc: bạn chưa ở lớp nào được giao sổ từ vựng. Bạn vẫn tự học được bất cứ lúc nào, các bài khác không bị khóa.</div>
        )}
        {notice?.status === 'wait' && <div className="vd-note">Phiên tiếp theo mở lúc {whenText(notice.nextSessionAt)}.</div>}
        <div className="vd-actions">
          {action}
          {today.locked && today.canSkip && !activeMine && (
            <button type="button" className="btn btn-ghost vd-skip" disabled={busy} onClick={onSkip}>
              <i className="fas fa-forward" /> Bỏ qua phiên này ({today.skipHours || 3} giờ · 1 lần/ngày)
            </button>
          )}
        </div>
        {today.locked && !today.canSkip && today.skipUsedToday && <div className="vd-note">Hôm nay bạn đã dùng lượt bỏ qua.</div>}
        <div className="vd-rules">
          Mỗi ngày <b>{settings.sessionsPerDay} phiên</b> mở theo giờ cố định: {(settings.sessionTimes || []).map((t, i) => <span key={i}>{i ? ', ' : ''}phiên {i + 1} lúc <b>{t}</b></span>)}. Mỗi phiên: ① ôn lại từ sai của phiên trước + từ đến “giờ vàng” → ② học <b>{settings.newPerSession} từ mới</b> → ③ kiểm tra → ④ làm lại câu sai đến khi đúng.
        </div>
      </section>

      <GoldenTime book={mine} carryCount={carryCount} />
      <LevelChart book={mine} />

      {others.length > 0 && (
        <section className="vd-card">
          <h2 className="vd-h2">📚 Học thêm sổ khác</h2>
          <p className="vd-muted">Không tính vào yêu cầu mỗi ngày — dùng khi bạn muốn học thêm hoặc ôn lại.</p>
          <div className="vd-books">
            {others.map(b => (
              <div key={b.key} className={`vd-book lvl-${b.key}${focus?.key === b.key ? ' is-focus' : ''}`}>
                <LevelBadge book={badgeOf(b)} />
                <div className="vd-book-body">
                  <b>{b.name}</b>
                  <span className="vd-muted">band {b.band} · {b.started || 0}/{b.total || 0} từ đã học · {b.dueNow || 0} đến hạn</span>
                  <LevelStack byLevel={b.byLevel} total={b.total} />
                </div>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onStart(b.key, true)}>Học thêm</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <History history={history} books={books} />
    </div>
  );
}

function GoldenTime({ book, carryCount }) {
  const due = book.dueByLevel || [0, 0, 0, 0, 0];
  return (
    <section className="vd-card vd-golden">
      <div className="vd-golden-head">
        <h2 className="vd-h2">⏰ Giờ vàng hôm nay</h2>
        <div className="vd-golden-big"><b>{book.dueToday || 0}</b> từ đến hạn ôn</div>
      </div>
      <div className="vd-golden-row">
        <div className="vd-stat"><b>{carryCount || 0}</b><span>từ sai phiên trước</span></div>
        <div className="vd-stat"><b>{book.dueNow || 0}</b><span>cần ôn ngay</span></div>
        <div className="vd-stat"><b>{book.overdue || 0}</b><span>quá hạn &gt; 1 ngày</span></div>
        <div className="vd-stat"><b>{book.nextReviewAt ? whenText(book.nextReviewAt) : '—'}</b><span>lượt ôn kế tiếp</span></div>
      </div>
      <div className="vd-due-levels">
        {LEVELS.map((l, i) => (
          <span key={l.n} className="vd-chip" style={{ '--c': l.color }}>
            <i>L{l.n}</i> {l.name}: <b>{due[i]}</b>
          </span>
        ))}
      </div>
      <p className="vd-muted">Ưu tiên ôn: từ sai phiên trước → từ cấp thấp (L1, L2…) → từ quá hạn lâu nhất. Từ chưa tới hạn không bị bắt ôn lại.</p>
    </section>
  );
}

function LevelChart({ book }) {
  const by = book.byLevel || [0, 0, 0, 0, 0];
  const max = Math.max(1, ...by, book.fresh || 0);
  return (
    <section className="vd-card">
      <h2 className="vd-h2">🧠 5 cấp độ ghi nhớ · {book.name}</h2>
      <div className="vd-levels">
        {LEVELS.map((l, i) => (
          <div key={l.n} className="vd-level">
            <div className="vd-level-bar"><span style={{ height: `${Math.round((by[i] / max) * 100)}%`, background: l.color }} /></div>
            <b>{by[i]}</b>
            <span className="vd-level-name">L{l.n} · {l.name}</span>
            <span className="vd-muted vd-level-wait">ôn sau {l.wait}</span>
          </div>
        ))}
        <div className="vd-level is-fresh">
          <div className="vd-level-bar"><span style={{ height: `${Math.round(((book.fresh || 0) / max) * 100)}%` }} /></div>
          <b>{book.fresh || 0}</b>
          <span className="vd-level-name">Chưa học</span>
          <span className="vd-muted vd-level-wait">{book.total || 0} từ cả sổ</span>
        </div>
      </div>
      <p className="vd-muted">Trả lời đúng khi đến hạn: lên 1 cấp. Trả lời sai: xuống 1–2 cấp và ôn lại sau 10 phút. Cấp 5 vẫn được kiểm tra định kỳ để không quên.
        {book.bookId && <> <Link to={`/dashboard/book/${book.bookId}`}>Xem cấp độ từng từ →</Link></>}
      </p>
    </section>
  );
}

function History({ history, books }) {
  if (!history?.length) return null;
  const nameOf = (k) => books.find(b => b.key === k)?.name || k;
  return (
    <section className="vd-card">
      <h2 className="vd-h2">🗓️ Lịch sử phiên học</h2>
      <div className="vd-table-wrap">
        <table className="vd-table">
          <thead><tr><th>Ngày</th><th>Phiên</th><th>Sổ</th><th>Từ mới</th><th>Ôn</th><th>Đúng / Sai</th><th>Từ sai mang sang</th><th>Trạng thái</th></tr></thead>
          <tbody>
            {history.map(h => (
              <tr key={h._id}>
                <td>{h.studyDate.split('-').reverse().join('/')}</td>
                <td>{h.counted ? `Phiên ${h.sessionNumber}` : 'Học thêm'}</td>
                <td>{nameOf(h.levelKey)}</td>
                <td>{h.fresh}</td>
                <td>{h.reviewed}</td>
                <td><span className="vd-ok">{h.correct}</span> / <span className="vd-bad">{h.wrong}</span></td>
                <td>{h.status === 'completed' ? h.carry : '—'}</td>
                <td>{h.status === 'completed' ? '✅ Xong' : h.status === 'active' ? '⏳ Đang học' : '⏹️ Bỏ dở'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ───────────────────────── Session ───────────────────────── */

function SessionRunner({ initial, onExit, onStartNext, busy }) {
  const navigate = useNavigate();
  const [s, setS] = useState(initial);
  const [result, setResult] = useState(null); // feedback of the last answer
  const [sending, setSending] = useState(false);
  const [final, setFinal] = useState(null);
  useLeaveWarning(s.status === 'active');

  // every word this session will read aloud, review questions first (they
  // come first) — so no 🔊 waits on a dictionary lookup mid-session
  useEffect(() => {
    const said = (q) => q.audio || q.word;
    prefetchAudio([...s.review.map(said), ...s.learn.map(c => c.word), ...s.test.map(said)].filter(Boolean));
  }, [s._id]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = [...s.review, ...s.test, ...s.retry];
  const answered = all.filter(q => q.answered).length + (s.seenIds?.length || 0);
  const total = all.length + s.learn.length;
  const pct = total ? Math.round((answered / total) * 100) : 0;

  const pool = s.step === 'review' ? s.review : s.step === 'test' ? s.test : s.step === 'retry' ? s.retry : [];
  const current = result ? result.question : pool.find(q => !q.answered);
  // "Kiểm tra · 5/30" — the question on screen inside the current step (`s`
  // still has it unanswered while its feedback shows)
  const stepCount = s.step === 'learn'
    ? `${Math.min((s.seenIds?.length || 0) + 1, s.learn.length)}/${s.learn.length}`
    : pool.length ? `${Math.min(pool.filter(q => q.answered).length + 1, pool.length)}/${pool.length}` : '';

  async function submit(body) {
    if (sending) return;
    setSending(true);
    try {
      const r = await dailyApi.answer(s._id, { qid: current.qid, ...body });
      playSound(r.correct ? 'correct' : 'wrong');
      setResult(r);
      if (r.newlyUnlocked?.length) showBadges({ newlyUnlocked: r.newlyUnlocked });
      if (r.completed) setFinal(r);
    } catch (e) {
      if (e.body?.code === 'expired') { siteToast(e.message, 'warning'); onExit(); return; }
      siteToast(e.message || 'Không gửi được câu trả lời', 'error');
    } finally {
      setSending(false);
    }
  }

  function next() {
    if (!result) return;
    setS(result.session);
    setResult(null);
  }

  if (s.status === 'completed' && !result) return <DoneScreen s={s} final={final} busy={busy} onExit={onExit} onNext={onStartNext} onHome={() => navigate('/dashboard')} />;

  const stepIdx = STEPS.findIndex(x => x.key === s.step);
  return (
    <div className="vd-page vd-run">
      <div className="vd-run-head">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onExit} title="Tiến độ đã được lưu — quay lại học tiếp bất cứ lúc nào"><i className="fas fa-arrow-left" /> Thoát</button>
        <div className="vd-run-title">
          <LevelBadge book={{ levelBook: s.levelKey, levelBadge: s.badge }} />
          <span>{s.bookName} · {s.counted ? `Phiên ${s.sessionNumber} hôm nay` : 'Học thêm'}</span>
        </div>
        <span className="vd-run-pct">{pct}%</span>
      </div>
      <div className="vd-progress"><span style={{ width: `${pct}%` }} /></div>
      <ol className="vd-steps">
        {STEPS.map((st, i) => {
          const empty = (st.key === 'review' && !s.review.length) || (st.key === 'learn' && !s.learn.length) || (st.key === 'test' && !s.test.length);
          const now = st.key === s.step;
          return (
            <li key={st.key} className={`${i < stepIdx || (empty && !now) ? 'is-done' : ''}${now ? ' is-now' : ''}`}>
              <span>{i < stepIdx || (empty && !now) ? '✓' : i + 1}</span>
              <em>{st.label}{now && stepCount ? <small> · {stepCount}</small> : null}</em>
            </li>
          );
        })}
      </ol>

      {s.step === 'learn' && !result
        ? <LearnCards s={s} onSeen={setS} />
        : current && <QuestionCard key={current.qid} q={current} result={result} sending={sending} onSubmit={submit} onNext={next} step={s.step} />}
    </div>
  );
}

// The example sentence with the word (or a phrase's main words) highlighted.
const SKIP_TOKENS = new Set(['be', 'sb', 'sth', 'sb\'s', 'one\'s', 'somebody', 'something', 'the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'and', 'or', 'up', 'out', 'off', 'by', 'your', 'my']);
function Example({ text, word }) {
  if (!text) return null;
  const stems = String(word || '').toLowerCase().replace(/\(.*?\)/g, '').split(/[^a-z']+/)
    .filter(t => t.length >= 2 && !SKIP_TOKENS.has(t))
    .map(t => (t.length > 5 ? t.slice(0, t.length - 2) : t.length > 3 ? t.slice(0, t.length - 1) : t))
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!stems.length) return <div className="vd-example">“{text}”</div>;
  const re = new RegExp(`\\b((?:${stems.join('|')})[a-z'-]*)`, 'gi');
  const parts = String(text).split(re);
  return (
    <div className="vd-example">
      “{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}”
    </div>
  );
}

function WordMeta({ phonetic, pos }) {
  if (!phonetic && !pos) return null;
  return (
    <div className="vd-word-meta">
      {phonetic && <span className="vd-ipa">{phonetic}</span>}
      {pos && <span className="vd-pos">{pos}</span>}
    </div>
  );
}

// skip window shortcuts while typing, or when Enter would also click the focused button
const typingTarget = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
const enterOnButton = (e) => e.key === 'Enter' && e.target?.tagName === 'BUTTON';

function LearnCards({ s, onSeen }) {
  const seen = useMemo(() => new Set(s.seenIds || []), [s.seenIds]);
  const firstUnseen = Math.max(0, s.learn.findIndex(c => !seen.has(String(c.wordId))));
  const [i, setI] = useState(firstUnseen);
  const [saving, setSaving] = useState(false);
  const pending = useRef(new Set());
  const inflight = useRef(Promise.resolve());
  const card = s.learn[i];

  useEffect(() => { if (card) speakWord(card.word); }, [card?.wordId]); // eslint-disable-line react-hooks/exhaustive-deps

  // seen words go to the server a few at a time; the last batch waits for
  // any earlier one still on its way, so the step only moves on once every
  // word is saved (otherwise the reload could still say "learn")
  function flush(final) {
    const ids = [...pending.current];
    pending.current = new Set();
    const run = inflight.current.then(async () => {
      try {
        if (ids.length) await dailyApi.seen(s._id, ids);
        if (final) onSeen((await dailyApi.session(s._id)).session);
      } catch (e) {
        ids.forEach(id => pending.current.add(id));
        siteToast(e.message || 'Không lưu được', 'error');
      }
    });
    inflight.current = run;
    return run;
  }

  async function forward() {
    if (saving || !card) return;
    pending.current.add(String(card.wordId));
    if (i >= s.learn.length - 1) {
      setSaving(true);
      await flush(true);
      setSaving(false);
      return;
    }
    if (pending.current.size >= 5) flush(false);
    setI(i + 1);
  }

  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || typingTarget(e) || enterOnButton(e)) return;
      if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); forward(); }
      else if (e.key === 'ArrowLeft' && i > 0) setI(i - 1);
      else if (e.key === ' ' && card) { e.preventDefault(); speakWord(card.word); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!card) return null;
  const last = i >= s.learn.length - 1;
  return (
    <div className="vd-card vd-learn" key={card.wordId}>
      <div className="vd-learn-top">
        <span className="vd-q-phase ph-learn">Từ mới {i + 1}/{s.learn.length}</span>
      </div>
      <div className="vd-learn-word">
        <span>{card.word}</span>
        <button type="button" className="vd-audio" onClick={() => speakWord(card.word)} aria-label="Nghe" title="Nghe (phím cách)"><i className="fas fa-volume-up" /></button>
      </div>
      <WordMeta phonetic={card.phonetic} pos={card.partOfSpeech} />
      <div className="vd-slow"><SlowSpeechButton word={card.word} /></div>
      <div className="vd-learn-meaning">{card.meaning}</div>
      <Example text={card.example} word={card.word} />
      <div className="vd-learn-nav">
        <button type="button" className="btn btn-ghost" disabled={i === 0 || saving} onClick={() => setI(i - 1)}><i className="fas fa-arrow-left" /> Trước</button>
        <button type="button" className="btn btn-primary vd-learn-next" disabled={saving} onClick={forward}>
          {saving ? <><i className="fas fa-spinner fa-spin" /> Đang lưu…</>
            : last ? <>Làm bài kiểm tra <i className="fas fa-check" /></> : <>Đã nhớ, tiếp <i className="fas fa-arrow-right" /></>}
        </button>
      </div>
      <div className="vd-learn-dots">{s.learn.map((c, k) => <span key={c.wordId} className={k === i ? 'is-now' : k < i || seen.has(String(c.wordId)) ? 'is-seen' : ''} />)}</div>
      <div className="vd-keys"><kbd>Enter</kbd> / <kbd>→</kbd> tiếp · <kbd>←</kbd> quay lại · <kbd>Space</kbd> nghe lại</div>
    </div>
  );
}

const PHASE_LABEL = { review: 'Từ sai phiên trước', due: 'Giờ vàng · đến hạn ôn', test: 'Kiểm tra từ mới', retry: 'Làm lại câu sai' };
const LEVEL_COLOR = (n) => LEVELS[n - 1]?.color || '#94a3b8';

function QuestionCard({ q, result, sending, onSubmit, onNext }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState(null); // option clicked, shown at once while the server checks it
  // `picked` only shows while `sending`, and every pick() sets it first, so it never needs resetting.
  const pick = (i) => { if (result || sending) return; setPicked(i); onSubmit({ choice: i }); };
  const inputRef = useRef(null);
  const nextRef = useRef(null);

  useEffect(() => {
    if (q.kind === 'listen' && !result) speakWord(q.audio);
    if (q.kind === 'type' && !result) inputRef.current?.focus();
  }, [q.qid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!result) return undefined;
    nextRef.current?.focus();
    // a miss: hear the right word once more
    if (!result.correct && result.word?.word) speakWord(result.word.word);
    const t = result.correct ? setTimeout(onNext, 1100) : null;
    return () => t && clearTimeout(t);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e) => {
      if (e.repeat || enterOnButton(e)) return;
      if (result) { if (e.key === 'Enter') { e.preventDefault(); onNext(); } return; }
      if (typingTarget(e)) return;
      if (q.kind !== 'type' && /^[1-4]$/.test(e.key) && q.options[Number(e.key) - 1] != null) pick(Number(e.key) - 1);
      else if (e.key === ' ' && (q.kind === 'listen' || q.kind === 'meaning')) { e.preventDefault(); speakWord(q.audio || q.word); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const prompt = {
    meaning: <><div className="vd-q-label">Chọn nghĩa đúng của từ</div><div className="vd-q-word">{q.word} <button type="button" className="vd-audio" onClick={() => speakWord(q.word)} aria-label="Nghe"><i className="fas fa-volume-up" /></button></div><WordMeta phonetic={q.phonetic} pos={q.partOfSpeech} /><div className="vd-slow"><SlowSpeechButton word={q.word} /></div></>,
    listen: <><div className="vd-q-label">Nghe và chọn nghĩa đúng</div><button type="button" className="vd-listen" onClick={() => speakWord(q.audio)} aria-label="Nghe lại"><i className="fas fa-volume-up" /></button><div className="vd-q-sub">Bấm để nghe lại (phím cách)</div><div className="vd-slow"><SlowSpeechButton word={q.audio} /></div></>,
    word: <><div className="vd-q-label">Chọn từ tiếng Anh có nghĩa</div><div className="vd-q-meaning">{q.meaning}</div></>,
    type: <><div className="vd-q-label">Gõ từ tiếng Anh có nghĩa</div><div className="vd-q-meaning">{q.meaning}</div><div className="vd-q-hint">{q.hint}{q.partOfSpeech && <i> ({q.partOfSpeech})</i>}</div></>,
  }[q.kind];

  const right = result?.answer;
  const w = result?.word;
  const moved = result && result.levelFrom !== result.levelTo;
  return (
    <div className={`vd-card vd-q${result ? (result.correct ? ' is-right' : ' is-wrong') : ''}`}>
      <div className={`vd-q-phase ph-${q.phase}`}>{PHASE_LABEL[q.phase]}</div>
      <div className="vd-q-prompt">{prompt}</div>
      {q.kind === 'type' ? (
        <form className="vd-type" onSubmit={(e) => { e.preventDefault(); if (!result && text.trim()) onSubmit({ text }); }}>
          <input ref={inputRef} value={result ? (result.question.given || '') : text} onChange={(e) => setText(e.target.value)} disabled={!!result || sending}
            className={result ? (result.correct ? 'is-right' : 'is-wrong') : ''}
            autoComplete="off" autoCapitalize="off" spellCheck="false" placeholder="Gõ từ…" />
          {!result && <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()}>{sending ? <><i className="fas fa-spinner fa-spin" /> Đang chấm…</> : 'Kiểm tra'}</button>}
        </form>
      ) : (
        <div className="vd-options">
          {q.options.map((o, i) => {
            let cls = '';
            if (result) {
              if (o === right) cls = ' is-right';
              else if (o === result.question.given) cls = ' is-wrong';
              else cls = ' is-dim';
            } else if (sending && picked === i) cls = ' is-picked';
            return (
              <button type="button" key={i} className={`vd-opt${cls}`} disabled={!!result || sending} onClick={() => pick(i)}>
                <span className="vd-opt-key">{sending && picked === i ? <i className="fas fa-spinner fa-spin" /> : result && o === right ? '✓' : result && cls === ' is-wrong' ? '✗' : i + 1}</span>
                <span className="vd-opt-text">{o}</span>
              </button>
            );
          })}
        </div>
      )}
      {!result && <div className="vd-keys">{q.kind === 'type' ? <><kbd>Enter</kbd> kiểm tra</> : <>Phím <kbd>1</kbd>–<kbd>4</kbd> để chọn{(q.kind === 'listen' || q.kind === 'meaning') && <> · <kbd>Space</kbd> nghe lại</>}</>}</div>}
      {result && (
        <div className={`vd-feedback ${result.correct ? 'is-right' : 'is-wrong'}`}>
          <div className="vd-feedback-main">
            {result.correct ? <><i className="fas fa-circle-check" /> Chính xác!</> : <><i className="fas fa-circle-xmark" /> Chưa đúng — đáp án đúng:</>}
            {moved
              ? <span className="vd-level-move">
                <span style={{ background: LEVEL_COLOR(result.levelFrom) }}>{result.levelFrom ? `L${result.levelFrom}` : 'Mới'}</span>
                <i className={`fas fa-arrow-${result.levelTo > result.levelFrom ? 'up' : 'down'}`} />
                <span style={{ background: LEVEL_COLOR(result.levelTo) }}>L{result.levelTo} · {levelName(result.levelTo)}</span>
              </span>
              : q.phase !== 'retry' && result.levelTo > 0 && <span className="vd-level-keep" title={result.correct ? 'Chưa tới hạn ôn nên giữ nguyên cấp' : ''}>Giữ L{result.levelTo} · {levelName(result.levelTo)}</span>}
          </div>
          {w && (
            <div className="vd-answer-card">
              <div className="vd-answer-word">
                <b>{w.word}</b>
                <button type="button" className="vd-audio vd-audio-sm" onClick={() => speakWord(w.word)} aria-label="Nghe"><i className="fas fa-volume-up" /></button>
                <WordMeta phonetic={w.phonetic} pos={w.partOfSpeech} />
              </div>
              <div className="vd-answer-meaning">{w.meaning}</div>
              <Example text={w.example} word={w.word} />
            </div>
          )}
          {!result.correct && <div className="vd-muted">Từ này sẽ được hỏi lại ở cuối phiên và ở đầu phiên sau.</div>}
          <div className="vd-feedback-actions">
            <button type="button" ref={nextRef} className="btn btn-primary" onClick={onNext}>Tiếp <i className="fas fa-arrow-right" /></button>
            <span className="vd-keys"><kbd>Enter</kbd> để tiếp{result.correct ? ' · tự chuyển sau 1 giây' : ''}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// After a session: what today still asks for (answer response `today`,
// null for an extra session or one finished past midnight) — the student is
// told plainly whether they can stop now.
function DoneScreen({ s, final, busy, onExit, onNext, onHome }) {
  const c = s.counts;
  const pct = c.answered ? Math.round((c.correct / c.answered) * 100) : 100;
  useEffect(() => { spawnConfetti(70); }, []);
  // learningStreak counts 🔥 lửa (several a day), not days — say what this
  // session earned, or why it earned none yet (below today's word target).
  const fire = final?.practice;
  const streak = fire && fire.status === 'ok' ? fire.streak : null;
  let fireLine = null;
  if (streak != null) {
    const gained = fire.bonusApplied || 0;
    const short = fire.wordTarget && fire.wordsToday < fire.wordTarget;
    fireLine = gained > 0 ? `🔥 +${gained} lửa · Chuỗi lửa: ${streak} 🔥`
      : short ? `🔥 Chuỗi lửa: ${streak} · hôm nay đã học ${fire.wordsToday}/${fire.wordTarget} từ — đủ ${fire.wordTarget} từ mới được tính lửa`
      : `🔥 Chuỗi lửa: ${streak} · phiên này chưa được thêm lửa (cần đúng ≥70%, tối đa 10 lửa/ngày)`;
  }
  const today = s.counted ? final?.today : null;
  const allDone = !!today && today.completed >= today.need;
  const nextNow = !!today && !allDone && today.available; // next session already due
  let verdict = null;
  if (allDone) {
    verdict = (
      <div className="vd-done-verdict is-done">
        <b>✅ Đã xong {today.need}/{today.need} phiên hôm nay — bạn có thể dừng học.</b>
        <span>{today.required ? 'Reading, Listening, Writing, Speaking và Mock Test đã mở. ' : ''}Mai quay lại ôn tiếp nhé!</span>
      </div>
    );
  } else if (nextNow) {
    verdict = (
      <div className="vd-done-verdict is-next">
        <b>⏰ Phiên {today.completed + 1} cũng đã đến giờ.</b>
        <span>{today.locked ? 'Các bài khác vẫn khóa cho tới khi bạn học xong phiên này — học luôn nhé.' : 'Học luôn để xong phần hôm nay.'}</span>
      </div>
    );
  } else if (today) {
    verdict = (
      <div className="vd-done-verdict is-done">
        <b>✅ Xong phiên này — bạn có thể dừng học.</b>
        <span>
          {today.required ? 'Các bài khác đã mở. ' : ''}
          Phiên {today.completed + 1} mở {whenText(today.nextSessionAt)}{today.required ? ' — khi đó các bài sẽ khóa lại cho tới khi bạn học xong' : ''}.
        </span>
      </div>
    );
  }
  return (
    <div className="vd-page">
      <section className="vd-card vd-done">
        <MemeImg src={resultImage(pct)} className="vd-done-meme" />
        <h1>{s.counted ? `Xong phiên ${s.sessionNumber} hôm nay! 🎉` : 'Xong phiên học thêm! 🎉'}</h1>
        <div className="vd-done-score"><b>{pct}%</b> đúng ngay lần đầu</div>
        <div className="vd-golden-row">
          <div className="vd-stat"><b>{c.fresh}</b><span>từ mới đã học</span></div>
          <div className="vd-stat"><b>{c.review + c.due}</b><span>từ đã ôn</span></div>
          <div className="vd-stat"><b className="vd-ok">{c.correct}</b><span>đúng ngay lần đầu</span></div>
          <div className="vd-stat"><b className="vd-bad">{c.wrong}</b><span>sai</span></div>
        </div>
        {s.carryCount > 0
          ? <p><b>{s.carryCount}</b> từ bạn đã sai sẽ được ôn lại đầu phiên sau — dù hôm nay đã làm lại đúng.</p>
          : <p>Không có từ nào phải mang sang phiên sau. Giỏi lắm!</p>}
        {verdict}
        {s.counted && !today && <p className="vd-unlock"><i className="fas fa-unlock" /> Đã ghi nhận phiên {s.sessionNumber}.</p>}
        {fireLine && <p className="vd-muted vd-fire">{fireLine}</p>}
        <div className="vd-actions">
          {nextNow && onNext && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onNext}><i className="fas fa-play" /> Bắt đầu phiên {today.completed + 1}</button>
          )}
          <button type="button" className={`btn ${nextNow ? 'btn-ghost' : 'btn-primary'}`} onClick={onExit}>Xem tiến độ</button>
          <button type="button" className="btn btn-ghost" onClick={onHome}>Về trang từ vựng</button>
        </div>
      </section>
    </div>
  );
}
