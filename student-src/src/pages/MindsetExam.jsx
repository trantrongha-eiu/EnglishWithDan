import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiFetch } from '../utils/api';
import { siteConfirm, siteToast, useLeaveWarning } from '../utils/shell';
import { AudioCard, ExerciseBlock, Rich } from './mindsetExam/parts';
import { isAnswered, itemCount } from './mindsetExam/helpers';
import Result from './mindsetExam/Result';
import { tryStatus, critLine, fmtSec } from '../utils/mindsetSpeakingTry';

// 📝 Mindset midterm / final test — /app/mindset-exam?lesson=M0-MID-L1
// (backend services/courseExamService.js, content scripts/mindset/<m>/exams).
//   intro   parts, minutes, rules, past sittings → "Bắt đầu" (a NEW sitting
//           needs the teacher's 🔑 access code — info.access.needCode)
//   run     ONE clock for the whole test (the server's endsAt), parts as
//           tabs, answers autosaved (server every 15 s + this browser), the
//           recordings limited to N plays, auto hand-in at 0:00
//   result  ?session=<id>: score per part + review with key and "why"
// A sitting survives a reload / another device: start() resumes it.

const SAVE_EVERY_MS = 15000;
const SLOW = { timeout: 90000 };
const post = (body) => ({ ...SLOW, method: 'POST', body: JSON.stringify(body || {}) });
const localKey = (sid) => 'mx-ans:' + sid;
function readLocal(sid) {
  try { return JSON.parse(localStorage.getItem(localKey(sid)) || 'null'); } catch { return null; }
}

function courseOf(code) {
  const m = /^M(\d+)-/.exec(code || '');
  return m ? `/app/mindset-${m[1]}` : '/app/mindset-0';
}
function clock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
}

// 🎤 The test's separate Speaking part — no access code, 3–5 minutes of
// speaking (+ up to 2′ to prepare the cue card), ONE fixed set of questions
// per test (every retake gets the same set), run and AI-graded on the
// Speaking page (/app/speaking?mindsetExam=<code>, backend
// services/courseExamSpeakingService.js). The grade is held until a teacher
// confirms it; each try then shows band, 4 criteria and the teacher's note.
// info.speaking = null when the test has none or the teacher switched it off.
function SpeakingCard({ code, sp }) {
  const tries = sp.attempts || [];
  const href = '/app/speaking?mindsetExam=' + encodeURIComponent(code);
  const T = sp.timing;
  return (
    <div className="mx-card mx-speaking" data-testid="mx-speaking">
      <h2 className="mx-h2">🎤 Speaking <span className="mx-muted">· thi riêng, không cần mã</span></h2>
      <p className="mx-sub">
        Khoảng {sp.minutes ? `${sp.minutes.min}–${sp.minutes.max}` : '3–5'} phút nói{sp.prepSeconds ? ` (+ tối đa ${fmtSec(sp.prepSeconds)} chuẩn bị cue card)` : ''}, như phòng thi IELTS thật:
        giám khảo đọc câu hỏi, bạn trả lời và được ghi âm (hết giờ mỗi câu tự chuyển câu sau). Đề cố định — thi lại vẫn là đề này.
        AI chấm từng câu, giáo viên duyệt điểm rồi gửi Band + nhận xét vào hộp thư của bạn.
      </p>
      <div className="mx-plan">
        {(sp.parts || []).filter((p) => p.count).map((p) => (
          <div key={p.part} className="mx-plan-i">
            <div className="mx-plan-ic">{p.part === 2 ? '🗂️' : '💬'}</div>
            <div><b>{p.title}</b><span>{p.part === 2
                ? `1 cue card · ${T ? `${fmtSec(T.part2Prep)} chuẩn bị, nói tối đa ${fmtSec(T.part2Speak)}` : '1′ chuẩn bị, nói tối đa 2′'}`
                : `${p.count} câu${T ? ` · tối đa ${fmtSec(p.part === 1 ? T.part1 : T.part3)}/câu` : ''}`}{p.topics && p.topics.length ? ' · ' + p.topics.join(', ') : ''}</span></div>
          </div>
        ))}
      </div>
      {!!tries.length && (
        <div className="mx-sp-tries" data-testid="mx-speaking-tries">
          <div className="mx-sp-tries-h">📋 Lịch sử thi Speaking ({tries.length} lần)</div>
          {tries.map((a, i) => {
            const st = tryStatus(a);
            const crit = critLine(a);
            const open = st.tone === 'done';
            return (
              <div key={a.id} className={`mx-sp-try is-${st.tone}`}>
                <div className="mx-sp-try-top">
                  <span className="mx-sp-try-n">Lần {tries.length - i}</span>
                  <span className="mx-muted">{new Date(a.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                  <span className={`mx-sp-badge is-${st.tone}`}>{st.label}</span>
                </div>
                {crit && <div className="mx-sp-crit">{crit}</div>}
                {a.review && a.review.note && (
                  <div className="mx-sp-note"><b>💬 Nhận xét của giáo viên{a.review.reviewerName ? ` (${a.review.reviewerName})` : ''}:</b> {a.review.note}</div>
                )}
                {!open && st.tone !== 'bad' && <div className="mx-muted">Khi giáo viên duyệt xong, Band + nhận xét hiện ở đây và trong hộp thư.</div>}
                <a className="mx-sp-link" href={`/app/speaking?tab=history&attempt=${a.id}`}>
                  {open ? 'Xem nhận xét chi tiết từng câu →' : 'Xem bài đã nộp →'}
                </a>
              </div>
            );
          })}
        </div>
      )}
      <div className="mx-actions">
        <a className="mx-btn mx-btn-primary mx-btn-big" href={href}><i className="fas fa-microphone" /> {tries.length ? '🔁 Thi Speaking lại' : 'Vào thi Speaking'}</a>
      </div>
    </div>
  );
}

function Intro({ info, onStart, busy, vocabLock }) {
  const { exam, sessions, lesson } = info;
  const access = info.access || {};
  const active = sessions.find((s) => s.status === 'active');
  const [key, setKey] = useState('');
  const askCode = !active && !!access.needCode;
  const go = () => onStart(askCode ? key : '');
  const done = sessions.filter((s) => s.status === 'submitted');
  const q = exam.questionCounts || {};
  const range = exam.units && exam.units.length ? `Unit ${exam.units[0]}–${exam.units[1]}` : '';
  return (
    <div className="mx-page">
      <div className="mx-card mx-hero">
        <div className="mx-kicker">Mindset for IELTS · {exam.kind === 'final' ? 'Final Test' : 'Midterm Test'}</div>
        <h1 className="mx-h1">{lesson.title}</h1>
        <p className="mx-sub">Bài thi tổng hợp {range}: {exam.minutes} phút làm một lượt, một đồng hồ chung cho cả bài.</p>
        <div className="mx-plan">
          {exam.parts.map((p) => (
            <div key={p.key} className="mx-plan-i">
              <div className="mx-plan-ic">{p.icon}</div>
              <div><b>{p.title}</b><span>~{p.minutes} phút · {p.key === 'writing' ? '1 bài viết' : `${q[p.key] || 0} câu`}</span></div>
            </div>
          ))}
        </div>
        <ul className="mx-rules">
          <li>⏱️ Đồng hồ chạy theo máy chủ: đóng trang hay tải lại vẫn tính giờ. Mở lại trang để làm tiếp.</li>
          <li>💾 Bài làm tự lưu. Hết giờ bài tự nộp với những gì bạn đã làm.</li>
          <li>🎧 Mỗi bài nghe được nghe tối đa 2 lần, không tua được. Hãy đọc câu hỏi trước khi bấm nghe.</li>
          <li>🔀 Bạn làm các phần theo thứ tự nào cũng được. Nên làm Listening trước.</li>
          {exam.parts.some((p) => p.key === 'writing')
            ? <li>✍️ Writing do giáo viên chấm. Kết quả các phần còn lại có ngay sau khi nộp.</li>
            : <li>✅ Kết quả, đáp án và giải thích có ngay sau khi nộp.</li>}
        </ul>
        {askCode && (
          <div className={'mx-access' + (access.open ? '' : ' is-locked')}>
            <label htmlFor="mx-access-code">🔑 Mã vào thi</label>
            <input id="mx-access-code" className="mx-access-input" value={key} maxLength={12} autoComplete="off" spellCheck={false}
              placeholder="Nhập mã giáo viên đưa" onChange={(e) => setKey(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())}
              onKeyDown={(e) => { if (e.key === 'Enter' && key.length >= 4 && !busy) go(); }} />
            <span className="mx-access-hint">
              {access.open ? 'Giáo viên sẽ đọc hoặc ghi mã lên bảng khi bắt đầu giờ thi.' : '🔒 Bài thi chưa mở. Chờ giáo viên cho mã vào thi.'}
            </span>
          </div>
        )}
        {!active && access.assigned && (
          <div className="mx-access is-assigned">
            <label>📚 Bài thi lớp đã giao</label>
            <span className="mx-access-hint">Giáo viên đã giao bài thi này cho lớp bạn trong Lớp học, nên bạn vào thi không cần mã.</span>
          </div>
        )}
        {access.staff && (
          <div className={'mx-access mx-access-staff' + (access.studentsOpen ? '' : ' is-locked')}>
            <label>🔑 Mã vào thi (giáo viên / admin)</label>
            <span className="mx-access-hint">
              {access.studentsOpen
                ? <>Học sinh đang vào thi bằng mã <b className="mx-access-code">{access.code}</b>. </>
                : <>🔒 Học sinh đang bị khóa: chưa có mã vào thi. </>}
              Lớp nào được giao bài thi này trong Lớp học thì học sinh lớp đó vào thẳng, không cần mã.
              Bạn vào thử không cần mã. Đặt mã / khóa lại ở{' '}
              <a href="/admin/mindset-exams" target="_blank" rel="noopener noreferrer">trang admin Bài thi Mindset</a>.
            </span>
          </div>
        )}
        {vocabLock && (
          <div className="mx-access mx-vocab-lock" role="alert">
            <label>🔒 Học từ vựng trước đã</label>
            <span className="mx-access-hint">{vocabLock} Học xong quay lại đây bấm Bắt đầu.</span>
            <a className="mx-btn mx-btn-primary" href="/app/vocab-daily">📅 Học từ vựng ngay</a>
          </div>
        )}
        <div className="mx-actions">
          <a className="mx-btn" href={courseOf(lesson.code) + '?lesson=' + encodeURIComponent(lesson.code)}><i className="fas fa-arrow-left" /> Về khóa học</a>
          <button type="button" className="mx-btn mx-btn-primary mx-btn-big" disabled={busy || (askCode && key.length < 4)} onClick={go}>
            {busy ? <i className="fas fa-spinner fa-spin" /> : <i className="fas fa-play" />}{' '}
            {active ? `Làm tiếp (hết giờ lúc ${new Date(active.endsAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })})` : done.length ? 'Thi lại' : 'Bắt đầu làm bài'}
          </button>
        </div>
      </div>
      {info.speaking && <SpeakingCard code={lesson.code} sp={info.speaking} />}
      {!!done.length && (
        <div className="mx-card">
          <h2 className="mx-h2">Các lần thi của bạn</h2>
          <table className="mx-table">
            <thead><tr><th>Lần</th><th>Ngày</th><th>Điểm (trừ Writing)</th><th /></tr></thead>
            <tbody>
              {done.map((s) => (
                <tr key={s.id}>
                  <td>{s.attempt}</td>
                  <td>{new Date(s.submittedAt).toLocaleString('vi-VN')}</td>
                  <td><b>{s.result ? `${s.result.percent}%` : '–'}</b>{s.result ? ` (${s.result.correct}/${s.result.total})` : ''}</td>
                  <td><a href={`/app/mindset-exam?lesson=${encodeURIComponent(lesson.code)}&session=${s.id}`}>Xem kết quả</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Runner({ data, onSubmitted }) {
  const { exam, exercises, session } = data;
  const code = data.lesson.code;
  const sid = session.id;
  const [part, setPart] = useState((exam.parts[0] || {}).key);
  const [answers, setAnswers] = useState(() => ({ ...(session.answers || {}), ...(readLocal(sid) || {}) }));
  const [plays, setPlays] = useState(session.plays || {});
  const [submitting, setSubmitting] = useState(false);
  const dirty = useRef(false);
  // what save / submit send — written by the change handlers, never in render
  const state = useRef({ answers, plays });
  // server clock: endsAt is the server's; data.offset = server now − our
  // now, measured when start() answered (MindsetExam)
  const offset = data.offset || 0;
  const endsAt = new Date(session.endsAt).getTime();
  const [left, setLeft] = useState((endsAt - new Date(session.now).getTime()) / 1000);
  const doneRef = useRef(false);

  useLeaveWarning(!submitting);

  const save = useCallback(async () => {
    if (!dirty.current || doneRef.current) return;
    dirty.current = false;
    try {
      const r = await apiFetch(`/wt1/exam/${code}/answers`, { method: 'PUT', body: JSON.stringify({ sessionId: sid, ...state.current }) });
      if (r.expired) siteToast('Đã hết giờ — bài đang được nộp.', 'warning');
    } catch { dirty.current = true; }
  }, [code, sid]);

  const submit = useCallback(async (auto) => {
    if (doneRef.current) return;
    doneRef.current = true;
    setSubmitting(true);
    try {
      const r = await apiFetch(`/wt1/exam/${code}/submit`, post({ sessionId: sid, auto: !!auto, ...state.current }));
      try { localStorage.removeItem(localKey(sid)); } catch { /* quota / private mode */ }
      onSubmitted(r);
    } catch (e) {
      doneRef.current = false;
      setSubmitting(false);
      siteToast(e.message || 'Nộp bài lỗi — thử lại.', 'error');
    }
  }, [code, sid, onSubmitted]);

  // tick + hand in at 0:00
  useEffect(() => {
    const t = setInterval(() => {
      const s = (endsAt - (Date.now() + offset)) / 1000;
      setLeft(s);
      if (s <= 0) { clearInterval(t); submit(true); }
    }, 500);
    return () => clearInterval(t);
  }, [endsAt, offset, submit]);
  useEffect(() => {
    const t = setInterval(save, SAVE_EVERY_MS);
    const hide = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', hide);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', hide); };
  }, [save]);
  useEffect(() => { save(); window.scrollTo(0, 0); }, [part, save]);

  const setAnswer = (exCode, v) => {
    dirty.current = true;
    const next = { ...state.current.answers, [exCode]: v };
    state.current = { ...state.current, answers: next };
    try { localStorage.setItem(localKey(sid), JSON.stringify(next)); } catch { /* quota */ }
    setAnswers(next);
  };
  const newPlay = (key) => {
    dirty.current = true;
    const next = { ...state.current.plays, [key]: (state.current.plays[key] || 0) + 1 };
    state.current = { ...state.current, plays: next };
    setPlays(next);
    save();
  };

  // question numbers 1…N across the whole test, and what is answered
  const { startOf, byPart, total, answered } = useMemo(() => {
    const so = {}; const bp = {}; let n = 1, tot = 0, ans = 0;
    for (const ex of exercises) {
      so[ex.code] = n;
      const list = (bp[ex.examPart] = bp[ex.examPart] || []);
      if (ex.type === 'mcq' || ex.type === 'gap_fill') {
        ex.items.forEach((it, i) => {
          const ok = isAnswered(ex, it, answers[ex.code]);
          list.push({ n: n + i, ok });
          tot++; if (ok) ans++;
        });
      } else {
        const ok = !!String(answers[ex.code] || '').trim();
        list.push({ n: 'W', ok });
        tot++; if (ok) ans++;
      }
      n += itemCount(ex);
    }
    return { startOf: so, byPart: bp, total: tot, answered: ans };
  }, [exercises, answers]);

  const askSubmit = () => {
    const missing = total - answered;
    siteConfirm('Nộp bài thi?', (missing ? `Bạn còn ${missing} câu chưa làm. ` : 'Bạn đã làm hết các câu. ') +
      'Nộp rồi thì không sửa được nữa.', 'Nộp bài', () => submit(false));
  };
  const jump = (n) => {
    const el = document.getElementById(n === 'W' ? 'mx-q-w' : `mx-q-${n}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Every part stays mounted (the others hidden): leaving Listening mid-play
  // must not lose the play — its player pauses and "Nghe tiếp" is free.
  // Reading: exercises on the same text share one split page.
  const groupsOf = (pk) => {
    const groups = [];
    for (const ex of exercises.filter((e) => e.examPart === pk)) {
      const g = groups[groups.length - 1];
      const key = pk === 'listening' ? 'a:' + ex.examAudio : (ex.stimulus && ex.stimulus.text ? 't:' + ex.stimulus.text : 'x:' + ex.code);
      if (g && g.key === key) g.list.push(ex); else groups.push({ key, list: [ex] });
    }
    return groups;
  };
  const low = left <= 300;

  return (
    <div className="mx-run">
      <div className="mx-bar-top">
        <div className="mx-bar-title">{data.lesson.title}</div>
        <div className="mx-tabs" role="tablist">
          {exam.parts.map((p) => {
            const l = byPart[p.key] || [];
            return (
              <button key={p.key} type="button" role="tab" aria-selected={part === p.key} className={'mx-tab' + (part === p.key ? ' is-on' : '')} onClick={() => setPart(p.key)}>
                {p.icon} {p.title} <span className="mx-tab-c">{l.filter((x) => x.ok).length}/{l.length}</span>
              </button>
            );
          })}
        </div>
        <div className={'mx-timer' + (low ? ' is-low' : '')} aria-live={low ? 'polite' : 'off'}><i className="far fa-clock" /> {clock(left)}</div>
        <button type="button" className="mx-btn mx-btn-primary" disabled={submitting} onClick={askSubmit}>
          {submitting ? <><i className="fas fa-spinner fa-spin" /> Đang nộp…</> : <><i className="fas fa-paper-plane" /> Nộp bài</>}
        </button>
      </div>

      <div className="mx-page">
        {exam.parts.map((p) => (
          <div key={p.key} className="mx-part" hidden={p.key !== part}>
            {p.intro && <div className="mx-part-intro">{p.intro}</div>}
            {groupsOf(p.key).map((g) => {
              const first = g.list[0];
              const blocks = g.list.map((ex) => (
                <ExerciseBlock key={ex.code} ex={ex} start={startOf[ex.code]} answer={answers[ex.code]} onChange={(v) => setAnswer(ex.code, v)} />
              ));
              if (p.key === 'listening') {
                const a = exam.audio.find((x) => x.key === first.examAudio);
                return (
                  <div key={g.key} className="mx-card">
                    {a && <AudioCard a={a} used={plays[a.key] || 0} active={part === p.key} onNewPlay={() => newPlay(a.key)} />}
                    {blocks}
                  </div>
                );
              }
              if (first.stimulus && first.stimulus.text) {
                return (
                  <div key={g.key} className="mx-split">
                    <div className="mx-card mx-split-l"><Rich text={first.stimulus.text} className="mx-passage" /></div>
                    <div className="mx-card mx-split-r">{blocks}</div>
                  </div>
                );
              }
              return <div key={g.key} className="mx-card">{blocks}</div>;
            })}
          </div>
        ))}
        <div className="mx-card mx-palette">
          <div className="mx-pal-h">Câu hỏi phần này <span className="mx-muted">· đã làm {answered}/{total} câu cả bài</span></div>
          <div className="mx-pal">
            {(byPart[part] || []).map((x) => (
              <button key={x.n} type="button" className={'mx-pal-n' + (x.ok ? ' is-done' : '')} onClick={() => jump(x.n)}>{x.n === 'W' ? '✍️' : x.n}</button>
            ))}
          </div>
          <div className="mx-actions">
            {exam.parts.findIndex((p) => p.key === part) < exam.parts.length - 1 && (
              <button type="button" className="mx-btn" onClick={() => setPart(exam.parts[exam.parts.findIndex((p) => p.key === part) + 1].key)}>
                Phần tiếp theo <i className="fas fa-arrow-right" />
              </button>
            )}
            <button type="button" className="mx-btn mx-btn-primary" disabled={submitting} onClick={askSubmit}><i className="fas fa-paper-plane" /> Nộp bài</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MindsetExam() {
  const [params, setParams] = useSearchParams();
  const code = params.get('lesson') || '';
  const sessionId = params.get('session') || '';
  const here = code + '|' + sessionId;
  // view.for = the address it belongs to; anything else renders "Đang tải…"
  const [view, setView] = useState({ kind: 'loading', for: '' });
  // the result just handed back by submit — no second fetch when the URL
  // gains ?session=<id>
  const shown = useRef('');

  useEffect(() => {
    if (!code) return undefined;
    if (sessionId && shown.current === sessionId) return undefined;
    let alive = true;
    const info = () => apiFetch(`/wt1/exam/${encodeURIComponent(code)}`).then((d) => ({ kind: 'intro', info: d }));
    const load = sessionId
      ? apiFetch(`/wt1/exam/${encodeURIComponent(code)}/result/${encodeURIComponent(sessionId)}`)
        .then((d) => ({ kind: 'result', data: d })).catch(info)
      : info();
    load.catch((e) => ({ kind: 'error', message: e.message })).then((v) => {
      if (!alive) return;
      shown.current = v.kind === 'result' ? sessionId : '';
      setView({ ...v, for: code + '|' + sessionId });
    });
    return () => { alive = false; };
  }, [code, sessionId]);

  const start = (accessCode) => {
    setView((v) => ({ ...v, busy: true }));
    apiFetch(`/wt1/exam/${encodeURIComponent(code)}/start`, post({ accessCode: accessCode || '' }))
      .then((d) => {
        if (d.expired) { siteToast('Lượt thi trước đã hết giờ và được nộp tự động.', 'info'); setParams({ lesson: code, session: d.sessionId }); return; }
        setView({ kind: 'run', for: here, data: { ...d, offset: new Date(d.session.now).getTime() - Date.now() } });
      })
      .catch((e) => {
        // 📅 Học từ vựng bắt buộc is the top lock — the exam too (a running
        // sitting is never stopped): say so on the page, with the way out
        const vocabLock = e.body && e.body.code === 'VOCAB_DAILY_REQUIRED' ? e.message : '';
        if (!vocabLock) siteToast(e.message || 'Không bắt đầu được bài thi.', 'error');
        setView((v) => ({ ...v, busy: false, vocabLock }));
      });
  };
  const onSubmitted = useCallback((r) => {
    shown.current = r.session.id;
    setView({ kind: 'result', data: r, for: code + '|' + r.session.id });
    setParams({ lesson: code, session: r.session.id }, { replace: true });
    window.scrollTo(0, 0);
  }, [code, setParams]);

  const errorCard = (message) => (
    <div className="mx-page"><div className="mx-card">
      <h1 className="mx-h1">Không mở được bài thi</h1>
      <p className="mx-muted">{message}</p>
      <a className="mx-btn" href={courseOf(code)}><i className="fas fa-arrow-left" /> Về khóa Mindset</a>
    </div></div>
  );
  if (!code) return errorCard('Thiếu mã bài thi.');
  if (view.for !== here) return <div className="route-loading">Đang tải…</div>;
  if (view.kind === 'error') return errorCard(view.message);
  if (view.kind === 'intro') return <Intro info={view.info} busy={!!view.busy} vocabLock={view.vocabLock || ''} onStart={start} />;
  if (view.kind === 'run') return <Runner data={view.data} onSubmitted={onSubmitted} />;
  return (
    <Result data={view.data} courseHref={courseOf(code) + '?lesson=' + encodeURIComponent(code)}
      onRetake={() => { setParams({ lesson: code }); window.scrollTo(0, 0); }} />
  );
}
