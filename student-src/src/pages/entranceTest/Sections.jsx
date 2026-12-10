import { memo, useEffect, useRef, useState } from 'react';
import { entranceTest as ctl, SECTION_LABEL, fmtClock } from './controller';
import { attachAudioRecovery } from '../../utils/audioRecovery';

const countWords = (text) => String(text || '').trim().split(/\s+/).filter(Boolean).length;

// ── Grammar ──────────────────────────────────────────────────────────
// Inputs keep their own value (uncontrolled): a re-sync from the server
// never wipes what the student is typing. Radios save at once, text boxes
// half a second after the last keystroke.
// The runner re-renders every second (its timer): memo keeps these sections —
// every grammar question, the frames, the essay box — out of it when nothing of theirs changed.
function GrammarView({ section }) {
  const saved = {};
  (section.answers || []).forEach((a) => { saved[a.questionId] = a.userAnswer; });
  const save = (qid, answer) => ctl.saveAnswer({ section: 'grammar', questionId: qid, answer });
  return (
    <div className="et-grammar-list">
      {(section.questions || []).map((q, i) => (
        <div className="et-question" key={q._id}>
          <div className="et-q-num">Câu {i + 1}</div>
          <div className="et-q-prompt">{q.prompt}</div>
          {q.type === 'mcq' ? (
            <div className="et-options">
              {(q.options || []).map((o) => (
                <label className="et-option" key={o.id}>
                  <input type="radio" name={`gq-${q._id}`} value={o.id} defaultChecked={saved[q._id] === o.id}
                    data-q={q._id} data-kind="grammar" onChange={(e) => save(q._id, e.target.value)} /> {o.text}
                </label>
              ))}
            </div>
          ) : (
            <input type="text" className="et-text-input" data-q={q._id} data-kind="grammar" defaultValue={saved[q._id] || ''}
              placeholder="Nhập câu trả lời…"
              onChange={(e) => { const v = e.target.value; ctl.debounceSave(`grammar-${q._id}`, () => save(q._id, v)); }} />
          )}
        </div>
      ))}
    </div>
  );
}

// ── Reading & Listening: /app/reading, /app/listening ?embed=entrance ──
// The same split-screen view, question renderers and highlighter as "lẻ"
// practice, with dictionary/translation blocked. This page keeps the timer,
// submit, autosave, proctoring and the locked Listening audio.
function EmbedView({ kind, ready }) {
  const page = kind === 'reading' ? '/app/reading' : '/app/listening';
  return (
    <div className="et-embed-wrap">
      <div className={`et-embed-loading${ready ? ' hidden' : ''}`} id="et-embed-loading">
        <div className="et-spinner" aria-hidden="true"></div> Đang tải đề {SECTION_LABEL[kind]}…
      </div>
      <iframe className={`et-embed-frame et-embed-${kind}`} id="et-embed-frame" data-kind={kind} title={SECTION_LABEL[kind]}
        src={`${page}?embed=entrance`} />
    </div>
  );
}

const AUTOPLAY_DELAY_SEC = 30;

// One continuous play-through like the real test: no native controls, the
// audio starts on its own after 30 s of reading time, and any seek (a media
// key, "Hiện điều khiển" from the context menu) snaps back.
function LockedAudio({ src }) {
  const ref = useRef(null);
  const [phase, setPhase] = useState({ kind: 'countdown', left: AUTOPLAY_DELAY_SEC });
  const [pos, setPos] = useState({ cur: 0, dur: 0 });

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return undefined;
    let lastGood = 0;
    let started = false;
    // Audio stuck mid-test (expired link, dropped stream) → reloaded from a
    // fresh link at the same spot (utils/audioRecovery.js). That reload and
    // its seek back aren't the student seeking — the guards below skip them.
    const recovery = attachAudioRecovery(audio, {
      onGiveUp: () => setPhase({ kind: 'error' }),
    });
    const onTime = () => {
      if (recovery.busy()) return;
      if (!audio.seeking) lastGood = audio.currentTime;
      setPos({ cur: audio.currentTime, dur: audio.duration || 0 });
      setPhase((p) => (p.kind === 'playing' ? p : { kind: 'playing' }));
    };
    const onSeeking = () => {
      if (recovery.busy()) return;
      if (Math.abs(audio.currentTime - lastGood) > 1) audio.currentTime = lastGood;
    };
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('seeking', onSeeking);
    let remaining = AUTOPLAY_DELAY_SEC;
    const handle = setInterval(() => {
      remaining--;
      setPhase({ kind: 'countdown', left: Math.max(0, remaining) });
      if (remaining > 0 || started) return;
      clearInterval(handle);
      started = true;
      // Autoplay with sound can be blocked without a prior user gesture:
      // offer a "Nhấn để phát" button instead of a stuck countdown.
      audio.play().catch(() => setPhase({ kind: 'blocked' }));
    }, 1000);
    return () => {
      clearInterval(handle);
      recovery.detach();
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('seeking', onSeeking);
      audio.pause();
    };
  }, []);

  const pct = pos.dur ? Math.min(100, (pos.cur / pos.dur) * 100) : 0;
  return (
    <div className="et-audio-wrap">
      <audio id="et-listening-audio" ref={ref} preload="auto" src={src} tabIndex={-1}
        onContextMenu={(e) => e.preventDefault()} onKeyDown={(e) => e.preventDefault()} />
      <div id="et-audio-status">
        {phase.kind === 'countdown' && (
          <div className="et-audio-countdown">Âm thanh sẽ tự động phát sau <b>{phase.left}s</b></div>
        )}
        {phase.kind === 'blocked' && (
          <div className="et-audio-countdown">
            <button type="button" className="et-btn-primary" id="et-audio-manual-play"
              onClick={() => ref.current && ref.current.play().catch(() => {})}>
              <i className="fas fa-play"></i> Nhấn để phát âm thanh
            </button>
          </div>
        )}
        {phase.kind === 'error' && (
          <div className="et-warning">Lỗi tải âm thanh — tải lại trang để nghe tiếp.</div>
        )}
        {phase.kind === 'playing' && (
          <>
            <div className="et-audio-playing">
              <i className="fas fa-volume-up et-audio-icon"></i>
              <div className="et-audio-bar"><div className="et-audio-bar-fill" style={{ width: pct + '%' }}></div></div>
              <span className="et-audio-time">{fmtClock(pos.cur)} / {fmtClock(pos.dur)}</span>
            </div>
            <div className="et-audio-note">Bài nghe tự động phát — không thể tua lại hoặc tua tới.</div>
          </>
        )}
      </div>
    </div>
  );
}

function ListeningView({ section, ready }) {
  return (
    <div className="et-listening-layout">
      {section.audioUrlSnapshot
        ? <LockedAudio src={section.audioUrlSnapshot} />
        : <div className="et-warning">Không tìm thấy file âm thanh.</div>}
      <EmbedView kind="listening" ready={ready} />
    </div>
  );
}

// ── Writing ──────────────────────────────────────────────────────────
// Split screen (prompt + chart left, answer right) like the Writing exam.
function WritingView({ section }) {
  const prompt = section.prompt || {};
  const [words, setWords] = useState(() => countWords(section.writingAnswer));
  const taRef = useRef(null);
  useEffect(() => {
    if (taRef.current && window.PasteGuard) window.PasteGuard.attach(taRef.current, { hint: 'hãy tự gõ bài viết của bạn' });
  }, []);
  return (
    <div className="et-writing-layout">
      <div className="et-writing-task">
        <div className="et-task-instructions">{prompt.instructions || 'You should spend about 20 minutes on this task. Write at least 150 words.'}</div>
        <div className="et-task-prompt">{prompt.prompt || ''}</div>
        {prompt.imageUrl && <img className="et-task-image" src={prompt.imageUrl} alt="Task 1 chart" />}
      </div>
      <div className="et-writing-answer">
        <textarea id="et-writing-textarea" ref={taRef} className="et-writing-textarea" placeholder="Viết bài của bạn ở đây…"
          defaultValue={section.writingAnswer || ''}
          onChange={(e) => {
            const v = e.target.value;
            setWords(countWords(v));
            ctl.debounceSave('writing', () => ctl.saveAnswer({ section: 'writing', writingAnswer: v }));
          }} />
        <div className="et-word-count" id="et-word-count">{words} từ (tối thiểu 150 từ)</div>
      </div>
    </div>
  );
}

// ── Speaking (Part 2) ────────────────────────────────────────────────
// The recorder lives in the controller; this renders its `sp` snapshot.
export function Speaking({ section, sp }) {
  const q = section.question || {};
  const icon = sp.btn === 'recording' ? 'fa-stop' : sp.btn === 'done' ? 'fa-check' : 'fa-microphone';
  const label = sp.btn === 'recording' ? 'Dừng' : sp.btn === 'done' ? 'Đã ghi' : 'Bắt đầu';
  return (
    <div className="et-speaking">
      <div className="et-sp-card">
        <div className="et-sp-meta"><span className="et-sp-part">Part 2</span>{q.topic && <span className="et-sp-topic">{q.topic}</span>}</div>
        <div className="et-sp-q">{q.question || ''}</div>
        {q.cueCard && <div className="et-sp-cue">{q.cueCard}</div>}
      </div>
      <div className="et-sp-box et-sp-notes">
        <div className="et-sp-box-head">
          <span className="et-sp-label"><i className="fas fa-note-sticky"></i> Ghi chú của bạn</span>
          <span className="et-sp-hint">Dàn ý, ý tưởng, từ vựng… — không được chấm, không lưu</span>
        </div>
        <textarea className="et-sp-textarea" id="et-sp-notes" placeholder="Ghi nhanh dàn ý trong thời gian chuẩn bị…"></textarea>
      </div>
      <div id="et-sp-prep" className={`et-sp-prep${sp.prepVisible ? '' : ' hidden'}`}>
        <div className="et-sp-prep-phase"><i className="fas fa-book-open"></i> Thời gian chuẩn bị</div>
        <div className="et-sp-prep-clock" id="et-sp-prep-clock">{sp.prepClock}</div>
        <div className="et-sp-prep-hint">Đọc cue card và lập dàn ý — hết giờ chuẩn bị sẽ tự động bắt đầu ghi âm</div>
        <button type="button" className="et-sp-prep-skip" id="et-sp-prep-skip" onClick={ctl.spSkipPrep}>
          Bắt đầu nói ngay <i className="fas fa-arrow-right"></i>
        </button>
      </div>
      <div className="et-sp-record">
        <div className="et-sp-record-area">
          <button type="button" className={`et-sp-rec-btn${sp.btn === 'recording' ? ' recording' : ''}`} id="et-sp-rec-btn"
            disabled={sp.btn === 'disabled' || sp.btn === 'done'} onClick={ctl.spToggle}>
            <span className="et-sp-rec-ring"></span>
            <i className={`fas ${icon}`} id="et-sp-rec-icon"></i><span className="et-sp-rec-label" id="et-sp-rec-label">{label}</span>
          </button>
          <div className="et-sp-rec-info">
            <div className={`et-sp-rec-status${sp.statusLive ? ' live' : ''}`} id="et-sp-rec-status">{sp.status}</div>
            <div className="et-sp-rec-timers">
              <span className={`et-sp-elapsed${sp.elapsedVisible ? '' : ' hidden'}`} id="et-sp-elapsed">
                <i className="fas fa-circle" style={{ fontSize: 7 }}></i> <span id="et-sp-elapsed-time">{sp.elapsed}</span>
              </span>
              <span className={`et-sp-countdown${sp.countdownVisible ? '' : ' hidden'}`} id="et-sp-countdown">
                <i className="fas fa-hourglass-half"></i> <b id="et-sp-speak-time">{sp.speakLeft}</b> còn lại
              </span>
            </div>
          </div>
        </div>
        <div className="et-sp-interim" id="et-sp-interim">{sp.interim}</div>
      </div>
      <div className="et-sp-box">
        <div className="et-sp-box-head">
          <span className="et-sp-label"><i className="fas fa-file-alt"></i> Câu trả lời (transcript)</span>
          <span className="et-sp-hint">Tự điền khi bạn nói — bạn có thể gõ hoặc sửa trực tiếp</span>
        </div>
        <textarea className="et-sp-textarea" id="et-sp-transcript" placeholder="Lời bạn nói sẽ hiện ở đây… hoặc gõ câu trả lời của bạn."
          value={sp.transcript} readOnly={sp.readOnly} onChange={(e) => ctl.spType(e.target.value)} />
      </div>
    </div>
  );
}

export const Grammar = memo(GrammarView);
export const Embed = memo(EmbedView);
export const Listening = memo(ListeningView);
export const Writing = memo(WritingView);
