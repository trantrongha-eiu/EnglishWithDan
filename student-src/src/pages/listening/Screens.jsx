// Exam / result / review / "Bài lẻ" practice / Gap-fill / Warm-up screens +
// their modals, same markup as listening.html. engine.js fills and toggles
// them through their ids (question panels and transcripts are innerHTML
// with highlight spans; the tools bar is moved between boxes), so this
// renders once and never again: React must not touch what the engine wrote.
// The dictionary popup and the toast make themselves (shared scripts).
import { memo } from 'react';
import * as E from './engine';

const noFocusLoss = (e) => e.preventDefault(); // keep the text selection for "Dịch"
const warmUp = () => window.LtWarmUp;

// ×0.75 ×1 ×1.1 ×1.5 — the clicked button goes active on every bar
function SpeedBtns({ className = 'speed-btns', style }) {
  return (
    <div className={className} style={style}>
      <button className="speed-btn" onClick={(e) => E.setSpeed(0.75, e.currentTarget)}>×0.75</button>
      <button className="speed-btn active" onClick={(e) => E.setSpeed(1, e.currentTarget)}>×1</button>
      <button className="speed-btn" onClick={(e) => E.setSpeed(1.1, e.currentTarget)}>×1.1</button>
      <button className="speed-btn" onClick={(e) => E.setSpeed(1.5, e.currentTarget)}>×1.5</button>
    </div>
  );
}

function Volume({ which }) {
  return (
    <div className="volume-wrap">
      <span className="volume-icon" id={`vol-icon-${which}`} onClick={E.toggleMute}><i className="fas fa-volume-up" /></span>
      <input type="range" className="volume-seek" id={`volume-seek-${which}`} defaultValue="100" min="0" max="100" step="1"
        onInput={(e) => E.setVolume(e.currentTarget.value, which)} title="Volume" />
    </div>
  );
}

// The Gap-fill slider commits a seek on release (native "change" — React's
// onChange is the input event).
function gfSeekRef(el) {
  if (el && !el._gfWired) {
    el._gfWired = true;
    el.addEventListener('change', () => E.gfSeekCommit(el.value));
  }
}

function Screens() {
  return (
    <>
      {/* ══ SCREEN: EXAM ══ */}
      <div className="screen" id="screen-exam">
        {/* Computer-delivered IELTS look (css/cd-exam.css): logo · title
            over "mm:ss remaining" (audio time left) · Submit Test + tools. */}
        <div className="exam-topbar">
          <button className="exam-exit-btn" onClick={E.confirmExit} title="Thoát"><i className="fas fa-times" /></button>
          <img className="cd-logo" src="/img/favicon.svg" alt="" aria-hidden="true" />
          <div className="cd-title-block">
            <span className="exam-title" id="exam-title">IELTS Listening</span>
            <span className="cd-remaining" id="cd-remaining-ls"><i className="fas fa-volume-high" /> <span id="cd-remaining-ls-txt">Audio chưa phát</span></span>
          </div>
          <div id="exam-progress-pill" className="ls-progress-pill">
            <span id="prog-answered">0</span>/<span id="prog-total">40</span>
          </div>
          <span className="exam-autosave-lbl" id="exam-autosave" title="Tự động lưu"><i className="fas fa-cloud-upload-alt" /></span>
          <button className="btn-primary cd-submit-top" onClick={E.confirmSubmit}>Submit Test</button>
          <button id="btn-fullscreen" className="btn-icon-sm" onClick={E.toggleFullscreen} title="Toàn màn hình"><i className="fas fa-expand" id="fs-icon-exam" /></button>
          <button className="btn-icon-sm" id="btn-settings" onClick={E.toggleSettings} title="Cài đặt"><i className="fas fa-cog" /></button>
        </div>

        <div className="audio-bar exam-audio-bar" id="exam-audio-bar">
          {/* Practice only (same controls as "lẻ" practice) — engine's _updateExamToolbarForMode() */}
          <button className="audio-play-btn exam-pr-ctl" id="play-btn-ex" onClick={E.togglePlay} style={{ display: 'none' }} aria-label="Phát / dừng"><i className="fas fa-play" /></button>
          <span className="exam-audio-status" id="exam-audio-status"><i className="fas fa-headphones" /> Chờ audio...</span>
          <button id="aso-play-now-btn" className="aso-play-now-btn hidden" onClick={E.examPlayBtn}><i className="fas fa-play" /> Phát ngay</button>
          {/* Seek/skip/speed are unlocked only in Practice */}
          <button className="audio-skip-btn exam-skip-btn" onClick={() => E.skipAudio(-10)} style={{ display: 'none' }}><i className="fas fa-backward" /> 10s</button>
          <div className="audio-seek-wrap" style={{ flex: 1 }}>
            <input type="range" className="audio-seek exam-seek-readonly" id="audio-seek" defaultValue="0" min="0" max="100" step="0.1" tabIndex={-1} />
            <div className="audio-time">
              <span id="audio-current">00:00</span>
              <span id="audio-total">00:00</span>
            </div>
          </div>
          <button className="audio-skip-btn exam-skip-btn" onClick={() => E.skipAudio(10)} style={{ display: 'none' }}>10s <i className="fas fa-forward" /></button>
          <SpeedBtns className="speed-btns exam-pr-ctl" style={{ display: 'none' }} />
          <Volume which="exam" />
          {/* hidden play btn kept for JS parity with review */}
          <button id="play-btn" style={{ display: 'none' }} onClick={E.togglePlay}>▶</button>
          <audio id="audio-player" preload="metadata" />
        </div>

        {/* Audio start overlay (shows before exam audio begins) */}
        <div id="audio-start-overlay" className="audio-start-overlay hidden">
          <div className="aso-card">
            <div className="aso-icon"><i className="fas fa-headphones" /></div>
            <p className="aso-text">Audio sẽ được phát <strong>một lần duy nhất</strong>.<br />Bạn <strong>không được tạm dừng</strong> hoặc <strong>tua lại</strong> trong khi làm bài.</p>
            <p className="aso-sub">Sau khi nhấn bên dưới, bạn có <strong>10 giây</strong> để đọc câu hỏi trước khi audio tự phát.</p>
            <button className="aso-play-btn" onClick={E.startReadingTime}><i className="fas fa-book-open" /> Đã hiểu — Bắt đầu đọc đề</button>
          </div>
        </div>

        {/* Full mock test only: shown after Listening is graded, so Reading's
            own clock only starts once the student is ready. */}
        <div id="listening-done-overlay" className="audio-start-overlay hidden">
          <div className="aso-card">
            <div className="aso-icon"><i className="fas fa-circle-check" style={{ color: '#22c55e' }} /></div>
            <p className="aso-text">Đã hoàn thành <strong>Listening</strong>!<br />Tiếp theo là <strong>Reading</strong> — 60 phút, 3 bài đọc, 40 câu hỏi.</p>
            <p className="aso-sub">Đồng hồ Reading sẽ bắt đầu chạy ngay khi bạn bấm nút bên dưới — hãy chắc chắn bạn đã sẵn sàng.</p>
            <button className="aso-play-btn" onClick={E.continueToReadingFromMock}><i className="fas fa-book-open" /> Bắt đầu Reading</button>
          </div>
        </div>

        {/* "Part 1 / Listen and answer questions 1–10" (filled by switchPart) */}
        <div className="cd-part-header" id="cd-part-header-ls">
          <div className="cd-part-text">
            <div className="cd-part-title" id="cd-part-title-ls">Part 1</div>
            <div className="cd-part-sub" id="cd-part-sub-ls" />
          </div>
          <div className="cd-part-tools" id="cd-part-tools-ls">
            <div className="exam-toolbar" id="exam-toolbar">
              <span className="toolbar-label">Công cụ</span>
              <button className="tool-btn" id="tool-hl-exam" onClick={() => E.setToolExam('highlight')}>
                <i className="fas fa-highlighter" /><small>Bôi màu</small>
              </button>
              {/* Practice-mode full test only (engine shows it) */}
              <button className="tool-btn" id="tool-dict-exam" onClick={() => E.setToolExam('dict')} style={{ display: 'none' }}>
                <i className="fas fa-book" /><small>Tra từ</small>
              </button>
            </div>
          </div>
        </div>

        <div className="exam-body">
          <div className="questions-panel" id="questions-panel" />
          <div className="sidebar-panel">
            <div className="q-nav-label">Câu hỏi</div>
            <div className="q-nav-grid" id="q-nav-grid" />
          </div>
        </div>

        {/* Part blocks + question numbers + Submit Test (js/shared/cd-footer.js) */}
        <div className="exam-footer" id="cd-footer-ls" />
      </div>

      {/* ══ SCREEN: RESULT ══ */}
      <div className="screen" id="screen-result">
        <div className="result-wrap">
          <div className="result-left">
            <img id="result-img" src={undefined} alt="" style={{ display: 'none', width: '100%', maxWidth: 260, borderRadius: 12, marginBottom: 12, objectFit: 'cover' }} />
            <div className="result-mascot" id="result-emoji">🎉</div>
            <p className="result-msg" id="result-msg">Hãy tiếp tục – luyện tập đều đặn sẽ giúp bạn tiến bộ! 🌱</p>
          </div>
          <div className="result-right">
            <p className="result-label">Band Score:</p>
            <div className="result-band" id="result-band">0.0</div>
            <div className="result-total" id="result-total">0/40 câu đúng</div>
            <p className="result-band-note" style={{ fontSize: 11, color: '#6b7280', margin: '4px 0 0', lineHeight: 1.5 }}>
              Band ước tính theo bảng quy đổi Listening của British Council/IDP. Đề thi thật được cân bằng độ khó theo từng phiên nên có thể chênh khoảng ±0.5.
            </p>
            <div className="result-breakdown">
              <span className="rb-correct">● Đúng: <b id="r-correct">0</b> câu</span>
              <span className="rb-wrong">● Sai: <b id="r-wrong">0</b> câu</span>
              <span className="rb-skip">● Bỏ qua: <b id="r-skip">0</b> câu</span>
            </div>
            <div className="result-actions">
              <button className="btn-primary" onClick={E.goToReview}><i className="fas fa-search" /> Xem giải thích chi tiết</button>
              <button className="btn-ghost" onClick={E.showHistoryModal}><i className="fas fa-history" /> Lịch sử làm bài</button>
              <button className="btn-ghost" onClick={() => E.showScreen('list')}><i className="fas fa-list" /> Làm bài khác</button>
            </div>
          </div>
        </div>
      </div>

      {/* ══ SCREEN: REVIEW ══ */}
      <div className="screen" id="screen-review">
        <div className="review-topbar">
          <button className="btn-ghost" onClick={E.reviewHome}><i className="fas fa-arrow-left" /> Về trang chủ</button>
          <span className="exam-title" id="review-title" style={{ flex: 1 }}>Xem lại bài</span>
          <span className="exam-band-mid" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <img id="review-result-img" className="exam-band-thumb" src={undefined} alt="" style={{ display: 'none', width: 34, height: 34, borderRadius: 8, objectFit: 'cover' }} />
            <span className="review-band-badge" id="review-band-badge">Band –</span>
            <span className="exam-time-badge" id="review-time-badge" style={{ display: 'none' }} />
          </span>
          <button className="tool-btn-rv" id="tool-hl-rv" onClick={() => E.setTool('highlight')}><i className="fas fa-highlighter" /> Bôi màu</button>
          <button className="tool-btn-rv" id="tool-dict-rv" onClick={() => E.setTool('dict')}><i className="fas fa-book" /> Tra từ</button>
          <button className="tool-btn-rv" id="tool-translate-rv" onMouseDown={noFocusLoss} onClick={E.translateSelected}><i className="fas fa-language" /> Dịch (T)</button>
        </div>

        <div className="audio-bar" id="review-audio-bar">
          <button className="audio-play-btn" id="play-btn-rv" onClick={E.togglePlay}><i className="fas fa-play" id="play-icon-rv" /></button>
          <button className="audio-skip-btn" onClick={() => E.skipAudio(-10)}><i className="fas fa-backward" /> 10s</button>
          <div className="audio-seek-wrap">
            <input type="range" className="audio-seek" id="audio-seek-rv" defaultValue="0" min="0" max="100" step="0.1"
              onInput={(e) => E.onSeekInput(e.currentTarget.value)} />
            <div className="audio-time">
              <span id="audio-current-rv">00:00</span>
              <span id="audio-total-rv">00:00</span>
            </div>
          </div>
          <button className="audio-skip-btn" onClick={() => E.skipAudio(10)}>10s <i className="fas fa-forward" /></button>
          <SpeedBtns />
          <Volume which="rv" />
        </div>

        <div className="review-layout">
          <div className="transcript-panel">
            <div className="transcript-header">
              <span><i className="fas fa-scroll" /> Transcript</span>
              <span className="ls-transcript-hint">Double-click để tra từ</span>
            </div>
            <div className="transcript-body" id="transcript-body" />
          </div>

          <div className="review-questions-panel" id="review-questions-panel">
            <div className="review-qnav-bar">
              <span className="review-qnav-label">Chuyển đến câu:</span>
              <div className="q-nav-grid-horizontal" id="q-nav-grid-rv" />
            </div>
            <div id="review-questions-inner" />
            <div className="review-result-meme" id="review-result-meme" style={{ display: 'none' }}>
              <img id="review-result-meme-img" src={undefined} alt="" />
            </div>
          </div>
        </div>
      </div>

      {/* ══ SCREEN: PRACTICE (Bài lẻ Listening) ══ */}
      <div id="screen-practice" className="screen">
        <div className="exam-topbar">
          <button className="exam-exit-btn" onClick={E.confirmCloseLTPractice} title="Thoát"><i className="fas fa-times" /></button>
          <img className="cd-logo" src="/img/favicon.svg" alt="" aria-hidden="true" />
          <div className="cd-title-block">
            <span className="exam-title" id="lt-practice-title">Luyện tập Listening</span>
            <div id="lt-practice-stopwatch" className="practice-stopwatch" style={{ display: 'none' }}>00:00</div>
          </div>
          <span className="exam-time-badge" id="lt-practice-time-badge" style={{ display: 'none' }} />
          <span id="lt-practice-progress-txt" className="practice-progress-txt" style={{ display: 'none' }} />
          <button className="cd-submit-top cd-live-only" onClick={E.submitLTPractice}>Kiểm tra đáp án</button>
          <button id="btn-fullscreen-pr" className="btn-icon-sm" onClick={E.toggleFullscreen} title="Toàn màn hình"><i className="fas fa-expand" id="fs-icon-pr" /></button>
          <button className="btn-icon-sm" id="btn-settings-pr" onClick={E.toggleSettings} title="Cài đặt"><i className="fas fa-cog" /></button>
        </div>
        <div id="lt-practice-prog-bar" className="practice-prog-bar" style={{ display: 'none' }}>
          <div id="lt-practice-prog-fill" className="practice-prog-fill" />
        </div>
        <div className="audio-bar" id="practice-audio-bar">
          <button className="audio-play-btn" id="play-btn-pr" onClick={E.togglePlay}><i className="fas fa-play" id="play-icon-pr" /></button>
          <span className="exam-audio-status" id="lt-practice-audio-status" style={{ display: 'none' }} />
          <button className="audio-skip-btn" onClick={() => E.skipAudio(-10)}><i className="fas fa-backward" /> 10s</button>
          <div className="audio-seek-wrap">
            <input type="range" className="audio-seek" id="audio-seek-pr" defaultValue="0" min="0" max="100" step="0.1"
              onInput={(e) => E.onSeekInput(e.currentTarget.value)} />
            <div className="audio-time">
              <span id="audio-current-pr">00:00</span>
              <span id="audio-total-pr">00:00</span>
            </div>
          </div>
          <button className="audio-skip-btn" onClick={() => E.skipAudio(10)}>10s <i className="fas fa-forward" /></button>
          <SpeedBtns />
          <Volume which="pr" />
        </div>
        {/* "Part 1 / Listen and answer questions 1–10" — the engine moves
            #lt-practice-toolbar in here on skinned visits. */}
        <div className="cd-part-header" id="cd-part-header-pr">
          <div className="cd-part-text">
            <div className="cd-part-title" id="cd-part-title-pr">Part 1</div>
            <div className="cd-part-sub" id="cd-part-sub-pr" />
          </div>
          <div className="cd-part-tools" id="cd-part-tools-pr" />
        </div>
        <div className="lt-practice-body" id="lt-practice-body">
          <div id="lt-practice-toolbar" className="exam-toolbar">
            <span className="toolbar-label">Công cụ</span>
            <button className="tool-btn" id="tool-hl-pr" onClick={() => E.setTool('highlight')}>
              <i className="fas fa-highlighter" /><small>Bôi màu</small>
            </button>
            <button className="tool-btn" id="tool-dict-pr" onClick={() => E.setTool('dict')}>
              <i className="fas fa-book" /><small>Tra từ</small>
            </button>
            <button className="tool-btn" id="tool-translate-pr" onMouseDown={noFocusLoss} onClick={E.translateSelected}>
              <i className="fas fa-language" /><small>Dịch (T)</small>
            </button>
          </div>
          <div className="transcript-panel" id="lt-practice-transcript-panel" style={{ display: 'none' }}>
            <div className="transcript-header">
              <span><i className="fas fa-scroll" /> Transcript</span>
              <span className="ls-transcript-hint">Double-click để tra từ</span>
            </div>
            <div className="transcript-body" id="lt-practice-transcript-body" />
          </div>
          <div id="lt-practice-questions" className="lt-practice-questions-panel">
            <div id="lt-practice-questions-inner" />
          </div>
        </div>
        <div className="exam-footer">
          <div className="q-nav-scroll" id="lt-practice-q-nav" />
          {/* engine.js rewrites these (Về khóa học / Làm lại bài này…) */}
          <div className="exam-footer-btns" id="lt-practice-footer-btns">
            <button className="btn-ghost" onClick={E.closeLTPractice}><i className="fas fa-arrow-left" /> Chọn bài khác</button>
            <button className="btn-primary" onClick={E.submitLTPractice}><i className="fas fa-check" /> Kiểm tra đáp án</button>
          </div>
        </div>
        {/* While answering: Part block + question numbers + ← → (js/shared/cd-footer.js) */}
        <div className="exam-footer cd-footer-host" id="lt-practice-cd-footer" />
      </div>

      {/* ══ SCREEN: GAP-FILL — own <audio>, continuous playback ══ */}
      <div id="screen-gapfill" className="screen">
        <div className="gf-sticky-head">
          <div className="exam-topbar">
            <button className="exam-exit-btn" onClick={E.closeGapFillScreen} title="Thoát"><i className="fas fa-times" /></button>
            <span className="exam-title" id="gf-title" style={{ flex: 1 }}>Gap-fill</span>
          </div>
          <div className="audio-bar">
            <button className="audio-play-btn" id="gf-play-btn" onClick={E.gfTogglePlay}><i className="fas fa-play" id="gf-play-icon" /></button>
            <button className="audio-skip-btn" onClick={() => E.gfSkip(-10)}><i className="fas fa-backward" /> 10s</button>
            <div className="audio-seek-wrap">
              <input type="range" className="audio-seek" id="gf-seek" defaultValue="0" min="0" max="100" step="0.1" ref={gfSeekRef}
                onInput={(e) => E.gfSeekInput(e.currentTarget.value)}
                title="Tua: ← / → (5s) — khi đang gõ trong ô trống: Ctrl + ← / →" />
              <div className="audio-time">
                <span id="gf-time-cur">00:00</span>
                <span id="gf-time-total">00:00</span>
              </div>
            </div>
            <button className="audio-skip-btn" onClick={() => E.gfSkip(10)}>10s <i className="fas fa-forward" /></button>
            <button className="gf-speed-btn" id="gf-speed-btn" onClick={E.gfCycleSpeed}>1x</button>
          </div>
        </div>
        <div className="gf-body">
          <div className="gf-layout">
            <aside id="gf-wordbank" className="gf-wordbank" />
            <div className="gf-main">
              <div className="gf-tip">
                <div className="gf-tip-title"><i className="fas fa-headphones" /> Nghe kĩ và nói theo người bản xứ</div>
                <ul>
                  <li><b>Nối âm:</b> để ý cách speakers nối các từ vào nhau, nuốt âm và đọc lướt (vd. &quot;turn it off&quot; nghe như &quot;tur-ni-toff&quot;).</li>
                  <li><b>Nhấn nhá:</b> nghe từ nào được nhấn mạnh, chỗ nào lên giọng, xuống giọng, ngắt nghỉ.</li>
                  <li><b>Tập nói lại:</b> điền xong, mở lại audio và nói theo từng câu, bắt chước đúng phát âm và ngữ điệu của người nói.</li>
                </ul>
              </div>
              <div id="gf-result-bar" className="gf-result-bar" style={{ display: 'none' }} />
              <div id="gf-transcript" className="gf-transcript" />
            </div>
          </div>
        </div>
        <div className="exam-footer">
          <div className="exam-footer-btns">
            <button className="btn-ghost" onClick={E.closeGapFillScreen}><i className="fas fa-arrow-left" /> Chọn bài khác</button>
            <button className="btn-ghost" onClick={E.gfRetry}><i className="fas fa-redo" /> Làm lại</button>
            <button className="btn-primary" id="gf-submit-btn" onClick={E.gfSubmit}><i className="fas fa-check" /> Nộp bài</button>
          </div>
        </div>
        <audio id="gf-audio" preload="auto" />
      </div>

      {/* Settings panel – body level so exam and practice both reach it in fullscreen */}
      <div id="settings-panel" className="settings-panel hidden">
        <div className="settings-row">
          <span><i className="fas fa-eye" /> Chế độ bảo vệ mắt</span>
          <label className="toggle-switch">
            <input type="checkbox" id="toggle-eye" onChange={E.toggleEyeProtection} />
            <span className="toggle-knob" />
          </label>
        </div>
        <div className="settings-row">
          <span><i className="fas fa-text-height" /> Kích cỡ chữ</span>
          <div className="fs-group">
            <button className="fs-btn" onClick={() => E.setFontSize('S')}>S</button>
            <button className="fs-btn active" onClick={() => E.setFontSize('M')}>M</button>
            <button className="fs-btn" onClick={() => E.setFontSize('L')}>L</button>
          </div>
        </div>
      </div>

      {/* Translate Popup */}
      <div id="translate-popup" className="translate-popup hidden">
        <div className="translate-popup-header">
          <span className="translate-popup-lang"><i className="fas fa-language" /> Dịch sang tiếng Việt</span>
          <button className="translate-popup-close" onClick={E.closeTranslatePopup}><i className="fas fa-times" /></button>
        </div>
        <div id="translate-src" className="translate-src" />
        <div id="translate-result" className="translate-result" />
      </div>

      {/* Modal: History — Full đề + Bài lẻ in one list (js/shared/attempt-history.js) */}
      <div className="modal-overlay hidden" id="modal-history">
        <div className="modal-box modal-lg">
          <div className="modal-header">
            <h3>Lịch sử làm bài – Listening (Full đề + Bài lẻ)</h3>
            <button className="modal-close" onClick={() => E.closeModal('modal-history')}><i className="fas fa-times" /></button>
          </div>
          <div className="modal-body-scroll">
            <div id="attempt-history-root" />
          </div>
        </div>
      </div>

      {/* Modal: Submit */}
      <div className="modal-overlay hidden" id="modal-submit">
        <div className="modal-box modal-sm">
          <h3>Nộp bài?</h3>
          <p>Bạn đã trả lời <strong id="modal-answered">0</strong>/<strong id="modal-total">0</strong> câu hỏi.</p>
          <p id="modal-warning" className="ls-modal-warning" />
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => E.closeModal('modal-submit')}>Tiếp tục làm</button>
            <button className="btn-primary" onClick={E.submitExam}>Nộp bài</button>
          </div>
        </div>
      </div>

      {/* Warm-up screen — optional pre-listening drill (js/listening-warmup.js) */}
      <div id="screen-warmup" className="screen">
        <div className="exam-topbar">
          <button className="exam-exit-btn" onClick={() => warmUp()?.close()} title="Thoát"><i className="fas fa-times" /></button>
          <span className="exam-title wu-title" id="wu-title">Warm-up</span>
          <span id="wu-keybtn-slot" />
        </div>
        <div className="wu-steps" id="wu-steps" role="tablist" />
        <div className="wu-body" id="wu-body" />
        <div className="exam-footer wu-footer" id="wu-footer" />
      </div>

      {/* Modal: Exit Practice (Bài lẻ) */}
      <div className="modal-overlay hidden" id="modal-lt-practice-exit">
        <div className="modal-box modal-sm">
          <h3>Thoát luyện tập?</h3>
          <p>Bạn có chắc muốn thoát bài luyện tập này không?</p>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => E.closeModal('modal-lt-practice-exit')}>Ở lại</button>
            <button className="btn-danger" onClick={() => { E.closeModal('modal-lt-practice-exit'); E.closeLTPractice(); }}>Thoát</button>
          </div>
        </div>
      </div>

      {/* Modal: Exit */}
      <div className="modal-overlay hidden" id="modal-exit">
        <div className="modal-box modal-sm">
          <h3>Thoát bài thi?</h3>
          <p>Tiến trình và vị trí audio sẽ được <strong>lưu lại</strong>. Bạn có thể quay lại tiếp tục từ màn hình danh sách.</p>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => E.closeModal('modal-exit')}>Ở lại</button>
            <button className="btn-danger" onClick={E.forceExit}>Thoát &amp; lưu</button>
          </div>
        </div>
      </div>

      {/* FIXED SECTION NAVIGATION BAR (review; the exam uses the CD footer) */}
      <div id="section-nav-fixed" className="section-nav-fixed hidden">
        <div className="snf-inner">
          <div className="snf-sections" id="snf-section-btns" />
          <div className="snf-exam-controls" id="snf-exam-controls">
            <div className="snf-answered">Đã trả lời: <strong id="footer-answered">0</strong> / <span id="footer-total">0</span></div>
            <button className="btn-primary snf-submit-btn" onClick={E.confirmSubmit}><i className="fas fa-paper-plane" /> Nộp bài</button>
          </div>
        </div>
      </div>
    </>
  );
}

export default memo(Screens, () => true);
