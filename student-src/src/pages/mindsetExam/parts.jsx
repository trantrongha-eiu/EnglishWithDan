import { Fragment, useEffect, useRef, useState } from 'react';
import { isAnswered, mcqLayout, wordCount } from './helpers';

// Building blocks of the Mindset midterm / final page (MindsetExam.jsx):
// text with the course's **bold** marks, the question renderers (mcq,
// gap_fill, writing) and the limited-plays audio player.

const LETTERS = 'ABCDEFGHIJKLMNOP';

// "**bold**" inside a line → <b>
function Inline({ text }) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => (/^\*\*[^*]+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : <Fragment key={i}>{p}</Fragment>));
}

// Paragraphs (blank line) and line breaks, with **bold**.
export function Rich({ text, className }) {
  const paras = String(text || '').split(/\n{2,}/).filter((p) => p.trim());
  return (
    <div className={className}>
      {paras.map((p, i) => (
        <p key={i}>{p.split('\n').map((line, k) => <Fragment key={k}>{k > 0 && <br />}<Inline text={line} /></Fragment>)}</p>
      ))}
    </div>
  );
}

function McqOptions({ it, value, onPick, compact }) {
  return (
    <div className={'mx-opts' + (compact ? ' is-compact' : '')} role="radiogroup">
      {(it.options || []).map((o, k) => {
        const id = o.id || LETTERS[k];
        const on = value === id;
        return (
          <button key={id} type="button" role="radio" aria-checked={on} className={'mx-opt' + (on ? ' is-on' : '')}
            onClick={() => onPick(on ? null : id)}>
            <span className="mx-opt-l">{id}</span>
            {!compact && <span className="mx-opt-t">{o.text}</span>}
          </button>
        );
      })}
    </div>
  );
}

function GapPrompt({ prompt, value, onChange, n }) {
  const parts = String(prompt || '').split('____');
  const vals = Array.isArray(value) ? value : [];
  return (
    <span className="mx-gap-line">
      {parts.map((p, k) => (
        <Fragment key={k}>
          <Inline text={p} />
          {k < parts.length - 1 && (
            <input className="mx-gap" type="text" value={vals[k] || ''} autoComplete="off" spellCheck={false} autoCapitalize="off"
              aria-label={`Câu ${n}${parts.length > 2 ? ` ô ${k + 1}` : ''}`}
              onChange={(e) => { const next = parts.slice(0, -1).map((_, j) => vals[j] || ''); next[k] = e.target.value; onChange(next); }} />
          )}
        </Fragment>
      ))}
    </span>
  );
}

// One exercise of the running test. `start` = number of its first question.
export function ExerciseBlock({ ex, start, answer, onChange }) {
  const a = answer || {};
  const set = (id, v) => onChange({ ...a, [id]: v });
  if (ex.type === 'mcq') {
    const layout = mcqLayout(ex);
    const opts = (ex.items[0] && ex.items[0].options) || [];
    return (
      <section className="mx-ex">
        <h3 className="mx-ex-t">{ex.title}</h3>
        {ex.instruction && <p className="mx-ex-i">{ex.instruction}</p>}
        {layout === 'shared' && (
          <ul className="mx-list">
            {opts.map((o, k) => <li key={k}><b>{o.id || LETTERS[k]}</b> {o.text}</li>)}
          </ul>
        )}
        <ol className="mx-qs">
          {ex.items.map((it, i) => (
            <li key={it.id} id={`mx-q-${start + i}`} className={'mx-q' + (layout === 'plain' ? '' : ' is-row') + (isAnswered(ex, it, a) ? ' is-done' : '')}>
              <span className="mx-qn">{start + i}</span>
              <span className="mx-qp"><Inline text={it.prompt} /></span>
              <McqOptions it={it} value={a[it.id] || null} compact={layout !== 'plain'} onPick={(v) => set(it.id, v)} />
            </li>
          ))}
        </ol>
      </section>
    );
  }
  if (ex.type === 'gap_fill') {
    return (
      <section className="mx-ex">
        <h3 className="mx-ex-t">{ex.title}</h3>
        {ex.instruction && <p className="mx-ex-i">{ex.instruction}</p>}
        <ol className="mx-qs">
          {ex.items.map((it, i) => (
            <li key={it.id} id={`mx-q-${start + i}`} className={'mx-q is-gap' + (isAnswered(ex, it, a) ? ' is-done' : '')}>
              <span className="mx-qn">{start + i}</span>
              <GapPrompt prompt={it.prompt} n={start + i} value={a[it.id]} onChange={(v) => set(it.id, v)} />
            </li>
          ))}
        </ol>
      </section>
    );
  }
  // writing (paragraph_writing)
  const text = typeof answer === 'string' ? answer : '';
  const r = ex.rubric || {};
  const n = wordCount(text);
  const range = r.minWords ? `${r.minWords}${r.maxWords ? '–' + r.maxWords : '+'} từ` : '';
  return (
    <section className="mx-ex mx-writing" id="mx-q-w">
      <h3 className="mx-ex-t">{ex.title}</h3>
      <Rich text={ex.instruction} className="mx-ex-i" />
      <textarea className="mx-textarea" value={text} spellCheck={false} placeholder="Hi Sam, …"
        onChange={(e) => onChange(e.target.value)} />
      <div className={'mx-wc' + (r.minWords && n < r.minWords ? ' is-low' : '') + (r.maxWords && n > r.maxWords ? ' is-high' : '')}>
        {n} từ{range ? ` · yêu cầu ${range}` : ''}
      </div>
    </section>
  );
}

function fmt(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// A recording with a play limit: each start from the beginning uses one
// play (onNewPlay, saved with the answers), pause / resume inside a play is
// free, no seeking. `review` = after the test: a plain player. `active` =
// false while another part is on screen: it pauses (resuming stays free).
export function AudioCard({ a, used, onNewPlay, review, active = true }) {
  const ref = useRef(null);
  const [st, setSt] = useState({ playing: false, t: 0, d: 0, started: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const up = () => setSt((s) => ({ ...s, t: el.currentTime, d: el.duration || s.d }));
    const end = () => setSt((s) => ({ ...s, playing: false, started: false, t: 0 }));
    el.addEventListener('timeupdate', up);
    el.addEventListener('loadedmetadata', up);
    el.addEventListener('ended', end);
    return () => { el.removeEventListener('timeupdate', up); el.removeEventListener('loadedmetadata', up); el.removeEventListener('ended', end); };
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (active || !el || el.paused) return;
    el.pause();
    // the 'pause' is ours, not the student's: show "Nghe tiếp"
    queueMicrotask(() => setSt((s) => ({ ...s, playing: false })));
  }, [active]);
  if (review) {
    return (
      <div className="mx-audio is-review">
        <div className="mx-audio-t"><i className="fas fa-headphones" /> {a.title}</div>
        <audio src={a.url} controls preload="none" />
      </div>
    );
  }
  const max = a.maxPlays || 2;
  const left = Math.max(0, max - (used || 0));
  const play = () => {
    const el = ref.current;
    if (!el) return;
    if (st.started) { el.play(); setSt((s) => ({ ...s, playing: true })); return; }
    if (left <= 0) return;
    el.currentTime = 0;
    onNewPlay();
    el.play().then(() => setSt((s) => ({ ...s, playing: true, started: true }))).catch(() => {});
  };
  const pause = () => { if (ref.current) ref.current.pause(); setSt((s) => ({ ...s, playing: false })); };
  return (
    <div className="mx-audio">
      <audio ref={ref} src={a.url} preload="auto" />
      <div className="mx-audio-t"><i className="fas fa-headphones" /> {a.title}</div>
      <div className="mx-audio-row">
        {st.playing
          ? <button type="button" className="mx-btn" onClick={pause}><i className="fas fa-pause" /> Tạm dừng</button>
          : st.started
            ? <button type="button" className="mx-btn mx-btn-primary" onClick={play}><i className="fas fa-play" /> Nghe tiếp</button>
            : <button type="button" className="mx-btn mx-btn-primary" disabled={left <= 0} onClick={play}>
                <i className="fas fa-play" /> {left <= 0 ? 'Đã hết lượt nghe' : `Nghe (lần ${max - left + 1}/${max})`}
              </button>}
        <div className="mx-audio-bar"><span style={{ width: st.d ? `${(st.t / st.d) * 100}%` : 0 }} /></div>
        <span className="mx-audio-time">{fmt(st.t)} / {fmt(st.d)}</span>
      </div>
      <div className="mx-audio-note">Còn {left}/{max} lượt nghe · không tua được</div>
    </div>
  );
}
