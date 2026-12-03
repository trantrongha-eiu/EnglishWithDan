// Exam / result / review / "làm lại" screens + their modals, same markup as
// reading.html. engine.js fills and toggles them through their ids (the
// passage and question panels are innerHTML with highlight spans), so this
// renders once and never again: React must not touch what the engine wrote.
import { memo } from 'react';
import * as E from './engine';

const noFocusLoss = (e) => e.preventDefault(); // keep the text selection for "Dịch"

function Screens() {
  return (
    <>
      {/* SCREEN 3 – LÀM BÀI THI */}
      <div id="screen-exam" className="screen hidden">
        <div className="exam-bar">
          <div className="exam-bar-left">
            <button className="exam-exit-btn" onClick={E.confirmExit} title="Thoát" aria-label="Thoát"><i className="fas fa-times" /></button>
            <img className="cd-logo" src="/img/favicon.svg" alt="" aria-hidden="true" />
            <div className="cd-title-block">
              <span className="exam-title-txt" id="exam-title">Loading...</span>
              <div className="exam-timer" id="exam-timer">
                <i className="fas fa-stopwatch" />
                <span id="timer-display">01:00:00</span>
                <span className="cd-remaining" id="cd-remaining" />
              </div>
            </div>
          </div>
          <div className="exam-bar-right" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div id="exam-progress-pill" className="rd-progress-pill">
              <span id="prog-answered">0</span>/<span id="prog-total">40</span>
            </div>
            <span className="exam-autosave-lbl" id="exam-autosave" title="Tự động lưu"><i className="fas fa-cloud-upload-alt" /></span>
            <button className="cd-submit-top" onClick={E.confirmSubmit}>Submit Test</button>
            <button className="btn-icon-sm" onClick={E.toggleFullscreen} title="Toàn màn hình" aria-label="Toàn màn hình" id="btn-fullscreen"><i className="fas fa-expand" id="fs-icon-exam" /></button>
            <button className="btn-icon-sm" id="btn-settings" onClick={E.toggleSettings} title="Cài đặt" aria-label="Cài đặt"><i className="fas fa-cog" /></button>
          </div>
        </div>

        <div className="rd-progress-bar-wrap">
          <div id="exam-progress-bar" style={{ height: '100%', background: 'linear-gradient(90deg,#3d8bff,#7c3aed)', width: '0%', transition: 'width .3s ease' }} />
        </div>

        <div className="cd-part-header">
          <div className="cd-part-text">
            <div className="cd-part-title" id="cd-part-title">Part 1</div>
            <div className="cd-part-sub" id="cd-part-sub" />
          </div>
          <div className="exam-toolbar">
            <button className="tool-btn" id="tool-hl" onClick={() => E.setTool('highlight')}>
              <i className="fas fa-highlighter" /> <small>Bôi màu (H)</small>
            </button>
            {/* Tra từ / Dịch: Practice-mode full test only (engine shows them) */}
            <button className="tool-btn" id="tool-dict-exam" onClick={() => E.setTool('dict')} style={{ display: 'none' }}>
              <i className="fas fa-book" /> <small>Tra từ (D)</small>
            </button>
            <button className="tool-btn" id="tool-translate-exam" onMouseDown={noFocusLoss} onClick={E.translateSelected} style={{ display: 'none' }}>
              <i className="fas fa-language" /> <small>Dịch (T)</small>
            </button>
            <div className="toolbar-passage-tabs" id="toolbar-passage-tabs" />
          </div>
        </div>

        <div className="exam-split" id="exam-split">
          <div className="split-passage" id="split-passage">
            <div className="passage-inner" id="passage-inner" />
          </div>
          <div className="split-divider" id="split-divider" title="Kéo để thay đổi tỉ lệ">
            <div className="divider-handle" />
          </div>
          <div className="split-questions" id="split-questions">
            <div className="questions-inner" id="questions-inner" />
          </div>
        </div>

        <div className="exam-footer" id="exam-cd-footer" />

        {/* inside screen-exam so it shows in fullscreen */}
        <div id="modal-submit" className="modal-overlay hidden" style={{ position: 'absolute', zIndex: 9999 }}>
          <div className="modal-box modal-sm">
            <h3>Hoàn thành bài tập</h3>
            <p>
              Bạn có chắc chắn muốn nộp phần bài tập đã làm chưa?
              Nếu chắc chắn với các đáp án đã làm hãy bấm nút <strong>hoàn thành</strong>.
              <span id="submit-unanswered-warn" className="rd-submit-warn" />
            </p>
            <div className="modal-actions">
              <button className="btn-ghost" onClick={() => E.closeModal('modal-submit')}>Quay lại</button>
              <button className="btn-primary" onClick={E.submitExam}>Hoàn thành</button>
            </div>
          </div>
        </div>

        <div id="modal-exit" className="modal-overlay hidden" style={{ position: 'absolute', zIndex: 9999 }}>
          <div className="modal-box modal-sm">
            <h3>Thoát khỏi bài thi?</h3>
            <p>Tiến trình và đáp án sẽ được <strong>lưu lại</strong>. Quay lại trang danh sách và nhấn <strong>Tiếp tục làm</strong> để tiếp tục từ chỗ đã dừng.</p>
            <div className="modal-actions">
              <button className="btn-ghost" onClick={() => E.closeModal('modal-exit')}>Tiếp tục làm bài</button>
              <button className="btn-danger" onClick={E.forceExit}>Thoát &amp; lưu</button>
            </div>
          </div>
        </div>
      </div>

      {/* SCREEN 4 – KẾT QUẢ */}
      <div id="screen-result" className="screen hidden">
        <div className="result-wrap">
          <div className="result-left">
            <img id="result-img" src={undefined} alt="" style={{ display: 'none', width: '100%', maxWidth: 260, borderRadius: 12, marginBottom: 12, objectFit: 'cover' }} />
            <div className="result-lulu" id="result-lulu" />
            <p className="result-msg" id="result-msg">
              Đề IELTS hơi khó bạn nhỉ, mình cố tiếp cùng nhau nha, từ từ sẽ giỏi thôi!
            </p>
          </div>
          <div className="result-right">
            <p className="result-label">Band Score:</p>
            <div className="result-band" id="result-band">1.0</div>
            <div className="result-total" id="result-total">1/40 câu đúng</div>
            <p className="result-band-note" style={{ fontSize: 11, color: '#6b7280', margin: '4px 0 0', lineHeight: 1.5 }}>
              Band ước tính theo bảng quy đổi Academic Reading của British Council/IDP. Đề thi thật được cân bằng độ khó theo từng phiên nên có thể chênh khoảng ±0.5.
            </p>
            <div className="result-breakdown">
              <span className="rb-correct">● Đúng: <b id="r-correct">0</b> câu</span>
              <span className="rb-wrong">● Sai: <b id="r-wrong">0</b> câu</span>
              <span className="rb-skip">● Bỏ qua: <b id="r-skip">0</b> câu</span>
            </div>
            <div className="result-actions">
              <button className="btn-primary" onClick={E.goToReview}><i className="fas fa-search" /> Xem giải thích chi tiết</button>
              <button className="btn-ghost" onClick={E.showHistoryModal}><i className="fas fa-history" /> Lịch sử làm bài</button>
              <button className="btn-ghost" onClick={() => E.loadTests(true)}><i className="fas fa-list" /> Làm bài khác</button>
            </div>
          </div>
        </div>
      </div>

      {/* SCREEN 5 – REVIEW */}
      <div id="screen-review" className="screen hidden">
        <div className="exam-bar">
          <div className="exam-bar-left">
            <button className="exam-exit-btn" title="Thoát" aria-label="Thoát" onClick={E.reviewExit}><i className="fas fa-times" /></button>
            <span className="exam-title-txt" id="review-title">Xem lại</span>
          </div>
          <div className="exam-band-mid">
            <img id="review-result-img" className="exam-band-thumb" src={undefined} alt="" style={{ display: 'none' }} />
            <div className="exam-band-badge" id="review-band-badge">Band Score: –</div>
            <div className="exam-time-badge" id="review-time-badge" style={{ display: 'none' }} />
          </div>
          <div className="exam-bar-right">
            <button className="btn-icon-sm" onClick={E.copyReadingUrl} title="Sao chép link chia sẻ" aria-label="Sao chép link chia sẻ"><i className="fas fa-link" /></button>
            <button className="btn-icon-sm" id="btn-settings-rv" onClick={E.toggleSettings} title="Cài đặt" aria-label="Cài đặt"><i className="fas fa-cog" /></button>
          </div>
        </div>

        <div className="exam-toolbar">
          <button className="tool-btn" id="tool-hl-rv" onClick={() => E.setTool('highlight')}>
            <i className="fas fa-highlighter" /> <small>Bôi màu (H)</small>
          </button>
          <button className="tool-btn" id="tool-dict" onClick={() => E.setTool('dict')}>
            <i className="fas fa-book" /> <small>Tra từ (D)</small>
          </button>
          <button className="tool-btn" id="tool-translate-rv" onMouseDown={noFocusLoss} onClick={E.translateSelected}>
            <i className="fas fa-language" /> <small>Dịch (T)</small>
          </button>
          <button className="tool-btn" id="tool-retry" onClick={E.retryCurrentPassage} title="Làm lại passage đang xem">
            <i className="fas fa-redo" /> <small>Làm lại</small>
          </button>
          <div className="toolbar-passage-tabs" id="toolbar-passage-tabs-rv" />
        </div>

        <div className="exam-split" id="review-split">
          <div className="split-passage" id="review-passage">
            <div className="passage-inner" id="review-passage-inner" />
          </div>
          <div className="split-divider" id="review-divider">
            <div className="divider-handle" />
          </div>
          <div className="split-questions review-q-panel" id="review-questions">
            <div className="questions-inner" id="review-questions-inner" />
            <div className="review-result-meme" id="review-result-meme" style={{ display: 'none' }}>
              <img id="review-result-meme-img" src={undefined} alt="" />
            </div>
          </div>
        </div>

        <div className="exam-footer">
          <div className="q-nav-scroll" id="review-q-nav" />
          <div className="exam-footer-btns">
            <button className="btn-ghost" onClick={E.showHistoryModal}><i className="fas fa-history" /> Lịch sử</button>
            <button className="btn-primary" onClick={() => E.loadTests(true)}><i className="fas fa-list" /> Làm bài khác</button>
          </div>
        </div>
      </div>

      {/* SCREEN 6 – LÀM LẠI PASSAGE / BÀI LẺ */}
      <div id="screen-retry" className="screen hidden">
        <div className="exam-bar">
          <div className="exam-bar-left">
            <button className="exam-exit-btn" onClick={E.confirmCloseRetry} title="Thoát" aria-label="Thoát"><i className="fas fa-times" /></button>
            <img className="cd-logo" src="/img/favicon.svg" alt="" aria-hidden="true" />
            <div className="cd-title-block">
              <span className="exam-title-txt" id="retry-title">Làm lại passage</span>
              <div id="practice-stopwatch" className="practice-stopwatch" style={{ display: 'none' }}>00:00</div>
            </div>
          </div>
          <div className="exam-band-mid">
            <div className="exam-band-badge" id="retry-score-badge" style={{ display: 'none' }} />
            <div className="exam-time-badge" id="retry-time-badge" style={{ display: 'none' }} />
          </div>
          <div className="exam-bar-right" id="retry-bar-right" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span id="practice-progress-txt" className="practice-progress-txt" style={{ display: 'none' }} />
            <button className="cd-submit-top cd-live-only" onClick={E.submitRetry}>Kiểm tra đáp án</button>
            <button className="btn-icon-sm" onClick={E.copyReadingUrl} title="Sao chép link chia sẻ" aria-label="Sao chép link chia sẻ" id="btn-copy-link-rt"><i className="fas fa-link" /></button>
            <button className="btn-icon-sm" onClick={E.toggleFullscreen} title="Toàn màn hình" aria-label="Toàn màn hình" id="btn-fullscreen-rt"><i className="fas fa-expand" id="fs-icon-retry" /></button>
            <button className="btn-icon-sm" id="btn-settings-rt" onClick={E.toggleSettings} title="Cài đặt" aria-label="Cài đặt"><i className="fas fa-cog" /></button>
          </div>
        </div>
        <div id="practice-prog-bar" className="practice-prog-bar" style={{ display: 'none' }}>
          <div id="practice-prog-fill" className="practice-prog-fill" />
        </div>

        <div className="cd-part-header">
          <div className="cd-part-text">
            <div className="cd-part-title" id="cd-part-title-rt">Part 1</div>
            <div className="cd-part-sub" id="cd-part-sub-rt" />
          </div>
          <div className="exam-toolbar">
            <button className="tool-btn" id="tool-hl-rt" onClick={() => E.setTool('highlight')}>
              <i className="fas fa-highlighter" /> <small>Bôi màu (H)</small>
            </button>
            <button className="tool-btn" id="tool-dict-rt" onClick={() => E.setTool('dict')}>
              <i className="fas fa-book" /> <small>Tra từ (D)</small>
            </button>
            <button className="tool-btn" id="tool-translate-rt" onMouseDown={noFocusLoss} onClick={E.translateSelected}>
              <i className="fas fa-language" /> <small>Dịch (T)</small>
            </button>
          </div>
        </div>

        <div className="exam-split" id="retry-split">
          <div className="split-passage" id="retry-passage">
            <div className="passage-inner" id="retry-passage-inner" />
          </div>
          <div className="split-divider" id="retry-divider">
            <div className="divider-handle" />
          </div>
          <div className="split-questions" id="retry-questions">
            <div className="questions-inner" id="retry-questions-inner" />
          </div>
        </div>

        <div className="exam-footer">
          <div className="q-nav-scroll" id="retry-q-nav" />
          {/* engine.js writes its buttons (Về review / Chọn bài khác / Làm lại…) */}
          <div className="exam-footer-btns" id="retry-footer-btns" />
        </div>
        {/* While answering: Part block + question numbers (js/shared/cd-footer.js) */}
        <div className="exam-footer cd-footer-host" id="retry-cd-footer" />
      </div>

      {/* MODAL – LỊCH SỬ LÀM BÀI */}
      <div id="modal-history" className="modal-overlay hidden">
        <div className="modal-box modal-lg">
          <div className="modal-header">
            <h3>Lịch sử làm bài – Reading (Full đề + Bài lẻ)</h3>
            <button className="modal-close" aria-label="Đóng" onClick={() => E.closeModal('modal-history')}><i className="fas fa-times" /></button>
          </div>
          <div className="modal-body-scroll">
            <div id="attempt-history-root" />
          </div>
        </div>
      </div>

      {/* MODAL – THOÁT LUYỆN BÀI LẺ */}
      <div id="modal-retry-exit" className="modal-overlay hidden">
        <div className="modal-box modal-sm">
          <h3>Thoát luyện tập?</h3>
          <p>Bạn có chắc muốn thoát bài luyện tập này không?</p>
          <div className="modal-actions">
            <button className="btn-ghost" onClick={() => E.closeModal('modal-retry-exit')}>Ở lại</button>
            <button className="btn-danger" onClick={() => { E.closeModal('modal-retry-exit'); E.closeRetry(); }}>Thoát</button>
          </div>
        </div>
      </div>

      {/* TRANSLATE POPUP */}
      <div id="translate-popup" className="translate-popup hidden">
        <div className="translate-popup-header">
          <span className="translate-popup-lang">🌐 Dịch sang tiếng Việt</span>
          <button className="translate-popup-close" onClick={E.closeTranslatePopup} aria-label="Đóng"><i className="fas fa-times" /></button>
        </div>
        <div id="translate-src" className="translate-src" />
        <div id="translate-result" className="translate-result" />
      </div>

      {/* Settings panel – reachable from exam / review / retry */}
      <div id="settings-panel" className="settings-panel hidden">
        <div className="settings-row">
          <span><i className="fas fa-eye" /> Bảo vệ mắt</span>
          <label className="toggle-switch">
            <input type="checkbox" id="toggle-eye" onChange={E.toggleEyeProtection} />
            <span className="toggle-knob" />
          </label>
        </div>
        <div className="settings-row">
          <span><i className="fas fa-text-height" /> Cỡ chữ</span>
          <div className="fs-group">
            <button className="fs-btn" onClick={() => E.setFontSize('S')}>S</button>
            <button className="fs-btn active" onClick={() => E.setFontSize('M')}>M</button>
            <button className="fs-btn" onClick={() => E.setFontSize('L')}>L</button>
          </div>
        </div>
      </div>
    </>
  );
}

export default memo(Screens, () => true);
