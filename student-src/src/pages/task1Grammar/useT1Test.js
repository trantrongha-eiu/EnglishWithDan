import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../utils/api';
import { hasPremiumAccess } from '../../utils/plan';
import { handleLockError, openUpgrade, siteToast } from '../../utils/shell';
import { clearTest, loadTest, saveTest } from './testDraft';

export const SECONDS_PER_QUESTION = 90;

// 📋 Thi thử: random Task 1 questions, no hints, 90 s each; graded on submit.
// Left halfway it is kept on this device, its clock stopped (testDraft.js).
export function useT1Test() {
  const [level, setLevel] = useState('beginner');
  const [count, setCount] = useState(10);
  const [phase, setPhase] = useState('intro'); // intro | loading | progress | results
  const [run, setRun] = useState({ exercises: [], answers: [], idx: 0 });
  const [deadline, setDeadline] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [result, setResult] = useState(null); // { status: 'grading'|'done'|'error', data, msg, answers }
  const [saved, setSaved] = useState(loadTest); // a test left halfway, offered on the intro
  const draft = useRef(null); // what is written on the current question
  const live = useRef({});
  useEffect(() => { live.current = { run, phase, deadline }; });

  const running = phase === 'progress';

  function keep() {
    const { run: r, phase: ph, deadline: end } = live.current;
    if (ph !== 'progress' || !r.exercises[r.idx] || (!r.idx && !draft.current)) return;
    saveTest({ id: r.id, exercises: r.exercises, answers: r.answers, idx: r.idx, draft: draft.current, left: Math.max(1, Math.ceil((end - Date.now()) / 1000)) });
  }
  const keepRef = useRef(keep);
  useEffect(() => { keepRef.current(); }, [run, running]);
  // Leaving the page (another app page, the tab closed or reloaded)
  useEffect(() => {
    const onHide = () => keepRef.current();
    window.addEventListener('pagehide', onHide);
    return () => { window.removeEventListener('pagehide', onHide); onHide(); };
  }, []);

  function begin(r, seconds) {
    draft.current = r.draft || null;
    setRun(r);
    setTimeLeft(seconds);
    setDeadline(Date.now() + seconds * 1000);
    setResult(null);
    setPhase('progress');
  }

  function resume() {
    if (!hasPremiumAccess()) { openUpgrade(); return; }
    if (!saved || phase !== 'intro') return;
    setSaved(null);
    const { id, exercises, answers, idx } = saved;
    if (saved.handIn) { setRun({ id, exercises, answers, idx: exercises.length }); submit(answers, { id, exercises }); return; }
    begin({ id, exercises, answers, idx, draft: saved.draft }, saved.left);
  }
  function discard() { clearTest(); setSaved(null); }

  async function start() {
    if (!hasPremiumAccess()) { openUpgrade(); return; }
    if (phase === 'loading') return;
    setPhase('loading');
    try {
      const d = await apiFetch(`/task1/test-questions?level=${level}&count=${count}`);
      if (!d.success || !d.exercises?.length) {
        siteToast('Chưa có bài tập. Vui lòng thử lại!', 'error');
        setPhase('intro');
        return;
      }
      discard(); // the one left before goes only now that a new one is here
      begin({ id: Date.now(), exercises: d.exercises, answers: [], idx: 0 }, d.exercises.length * SECONDS_PER_QUESTION);
    } catch (e) {
      if (handleLockError(e)) { /* lock shown */ }
      else siteToast('Lỗi tải đề: ' + e.message, 'error');
      setPhase('intro');
    }
  }

  const grading = useRef(false);
  async function submit(answers, { id, exercises } = live.current.run) {
    if (grading.current) return;
    grading.current = true;
    // kept until graded: a failed hand-in can be sent again, even after a reload
    if (answers.length) saveTest({ id, exercises, answers, handIn: true });
    else clearTest(id);
    setPhase('results');
    setResult({ status: 'grading', answers });
    try {
      const d = await apiFetch('/task1/check-test', { method: 'POST', body: JSON.stringify({ answers }), timeout: 45000 });
      if (!d.success) throw new Error(d.message || 'Lỗi chấm bài');
      clearTest(id);
      setSaved((s) => (s?.id === id ? null : s));
      setResult({ status: 'done', data: d, answers });
    } catch (err) {
      const msg = err?.coldStart
        ? 'Chấm bài quá lâu — server có thể đang khởi động. Bài làm của bạn vẫn còn, hãy thử chấm lại.'
        : 'Lỗi chấm bài: ' + (err?.message || '');
      setSaved(loadTest());
      setResult({ status: 'error', msg, answers });
    } finally {
      grading.current = false;
    }
  }
  const submitRef = useRef(submit);
  useEffect(() => { submitRef.current = submit; });

  // The clock: hands the paper in at 0
  useEffect(() => {
    if (!running || !deadline) return undefined;
    const timer = setInterval(() => {
      const rest = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimeLeft(rest);
      if (rest <= 0) {
        clearInterval(timer);
        siteToast('Hết giờ! Tự động nộp bài.', 'warn', 4000);
        submitRef.current(live.current.run.answers);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [running, deadline]);

  function next(answer) {
    const { id, exercises, answers, idx } = run;
    const ex = exercises[idx];
    if (!answer) { siteToast('Vui lòng nhập/chọn câu trả lời trước khi tiếp tục!', 'warn'); return; }
    const all = [...answers, { exerciseId: ex._id, userAnswer: answer }];
    draft.current = null;
    setRun({ id, exercises, answers: all, idx: idx + 1 });
    if (idx + 1 >= exercises.length) submit(all);
  }

  // Back to the intro (Dừng / Thi lại / leaving the mode); a test under way is kept
  function reset() {
    keep();
    setSaved(loadTest());
    setRun({ exercises: [], answers: [], idx: 0 });
    setResult(null);
    setDeadline(0);
    setPhase('intro');
  }

  return {
    level, setLevel, count, setCount, phase, run, timeLeft, result, running,
    saved, resume, discard, onDraft: (v) => { draft.current = v; keep(); },
    start, next, reset, retry: () => submit(result?.answers || run.answers),
    started: running && run.idx > 0,
    starting: phase === 'loading',
  };
}
