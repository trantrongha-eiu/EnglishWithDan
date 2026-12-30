import { useEffect, useRef } from 'react';
import { siteToast } from '../../utils/shell';
import { GF_MAX_ASKS, GF_MAX_TRIES } from './controller';
import { GAP_LEVELS } from './gaps';

// 🧩 Điền từ: hear the sentence, type the missing words into it. 3 tries a
// sentence; one that fails (or "Xem đáp án") comes back after the last one.
export default function GapFill({ v, ctrl, seg, count, vi, playLabel, viToggle }) {
  const box = useRef(null);
  const nextBtn = useRef(null);
  const hintBtn = useRef(null);
  const { gf } = v;
  const { parts, answers } = ctrl.gapsOf(v.idx);
  const next = ctrl.gfNextTarget();
  const lesson = ctrl.lessonScore('gapfill');

  useEffect(() => {
    if (!gf.focus) return;
    const el = box.current?.querySelector(`[data-gap="${gf.focus.g}"]`);
    el?.focus({ preventScroll: true });
    el?.select?.();
  }, [gf.focus]);
  // Enter again goes to the next sentence
  useEffect(() => { if (gf.done) nextBtn.current?.focus({ preventScroll: true }); }, [gf.done]);

  function gap(p) {
    const { gap: g } = p;
    if (gf.ok[g]) return <span className="gf-word good">{answers[g]}</span>;
    if (gf.done) {
      const typed = (gf.values[g] || '').trim();
      return <>{typed && <s className="gf-typed">{typed}</s>} <span className="gf-word low">{answers[g]}</span></>;
    }
    const value = gf.values[g] || '';
    return (
      <input className={`gf-input${gf.bad[g] ? ' bad' : ''}`} data-gap={g} type="text" value={value}
        style={{ width: `${Math.max(7, value.length + 2)}ch` }}
        aria-label={`Từ còn thiếu số ${g + 1}`} aria-invalid={!!gf.bad[g]}
        autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint={g < answers.length - 1 ? 'next' : 'done'}
        onChange={(e) => ctrl.gfType(g, e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault(); // or the button focused next is clicked by this same Enter
          if (!e.repeat) ctrl.gfEnter(g);
        }}
        onPaste={(e) => { e.preventDefault(); siteToast('Không thể dán văn bản vào đây — hãy nghe và gõ lại.', 'warn', 3000); }}
        onDrop={(e) => e.preventDefault()} />
    );
  }

  const hints = answers.map((_, g) => g).filter((g) => gf.letters[g] && !gf.ok[g]);
  return (
    <div id="pane-gapfill">
      <div className="gf-top">
        <div className="gf-levels" role="group" aria-label="Độ khó">
          {GAP_LEVELS.map(([key, name, note]) => (
            <button key={key} type="button" className={`gf-level${v.gfLevel === key ? ' active' : ''}`} data-level={key} aria-pressed={v.gfLevel === key} title={note} onClick={() => ctrl.setOption('gfLevel', key)}>{name}</button>
          ))}
        </div>
        <span className="gf-lesson">🧩 Cả bài: <b>{lesson.pct}%</b> · {lesson.tried}/{count} câu</span>
      </div>

      <div className="sh-actions gf-listen">
        <button className="sh-btn sh-btn-primary" id="gf-play" title="Nghe câu (Ctrl+Space)" onClick={ctrl.playSegment}>{playLabel}</button>
        <button className="sh-btn sh-btn-ghost" id="gf-slow" title="Phát chậm lại riêng câu này" onClick={ctrl.playSlow}><span aria-hidden="true">🐢</span> Nghe chậm</button>
      </div>

      {seg.answer && <div className="gf-note">Chỉ cần gõ tên / con số bạn nghe được.</div>}
      <div className="sh-sentence gf-sentence" id="gf-sentence" ref={box}>
        {parts.map((p, k) => (
          <span key={`${v.idx}:${k}`} className={p.text == null ? 'gf-slot' : undefined}>
            {k > 0 && ' '}{p.text != null ? p.text : <>{p.pre}{gap(p)}{p.post}</>}
          </span>
        ))}
      </div>
      {!gf.done && hints.length > 0 && (
        <div className="gf-hints" id="gf-hints">{hints.map((g) => <span key={g}>Ô {g + 1}: <b>{ctrl.gapHint(g)}</b></span>)}</div>
      )}
      {gf.done && vi && <div className="sh-vi" id="gf-vi">{vi}</div>}

      <div className="sh-actions">
        {!gf.done && answers.length > 0 && <>
          <button className="sh-btn sh-btn-primary" id="gf-check" onClick={ctrl.gfCheck}>Kiểm tra</button>
          <button className="sh-btn sh-btn-ghost ask-lulu" id="gf-hint-btn" ref={hintBtn} title="Hỏi Lulu gợi ý từng chữ" disabled={gf.asks >= GF_MAX_ASKS} onClick={() => ctrl.gfHint(hintBtn.current)}>
            <span className="ask-lulu-ic" /> Hỏi Lulu ({GF_MAX_ASKS - gf.asks})
          </button>
          <button className="sh-btn sh-btn-ghost" id="gf-reveal" onClick={ctrl.gfReveal}>Xem đáp án</button>
        </>}
        {gf.done && <button className="sh-btn sh-btn-ghost" id="gf-retry" onClick={ctrl.gfRetry}>Làm lại câu này</button>}
        {(gf.done || !answers.length) && next && (
          <button className="sh-btn sh-btn-primary" id="gf-next" ref={nextBtn} onClick={ctrl.gfNext}>
            {next.redo ? `Làm lại câu ${next.i + 1}` : 'Câu tiếp'} <i className="fas fa-arrow-right" />
          </button>
        )}
      </div>
      <div className={`sh-score${gf.score ? ` show ${gf.score.cls}` : ''}`} id="gf-score" role="status">
        {gf.score?.title}{gf.score?.sub && <small>{gf.score.sub}</small>}
      </div>

      {v.gfRedo.length > 0 && (
        <div className="gf-redo" id="gf-redo">🔁 Câu cần làm lại:
          {v.gfRedo.map((i) => <button key={i} type="button" className="gf-redo-n" onClick={() => ctrl.gfRedoNow(i)}>{i + 1}</button>)}
        </div>
      )}
      <div className="sh-opts">
        <label className="sh-toggle"><input type="checkbox" id="opt-gfcover" checked={v.gfCover} onChange={(e) => ctrl.setOption('gfCover', e.target.checked)} /> Che video</label>
        <label className="sh-toggle">{viToggle} Hiện tiếng Việt sau khi làm</label>
        <div className="sh-hint sh-kbd" style={{ margin: '0 0 0 auto' }}><kbd>Enter</kbd> ô tiếp / kiểm tra / câu tiếp · <kbd>Ctrl</kbd>+<kbd>Space</kbd> nghe lại · {GF_MAX_TRIES} lần thử mỗi câu</div>
      </div>
    </div>
  );
}
