// writing.html's markup: every screen + modal of the Writing page. engine.js
// fills and toggles them through their ids (history, feedback, task lists,
// samples are innerHTML), so this renders once and never again: React must
// not touch what the engine wrote.
import { memo } from 'react';
import * as E from './engine';
import BookShelf from '../../components/books/BookShelf';

// writing.html's inline <style> for the rewrite modal (same rules)
const REWRITE_CSS = `
  .pw-sample-staff{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;flex-shrink:0}
  .pw-sample-staff-note{margin-right:auto;font-size:11.5px;color:#6b7280}
  [data-theme="dark"] .pw-sample-staff-note{color:#9ca3af}
  .pw-sample-shot .t2hl-legend{position:static!important;box-shadow:none!important}
  .pw-sample-shot .pw-sample-section-body{font-size:15px;line-height:1.85}
  .pw-shot-head{border-bottom:2px solid #e53935;padding-bottom:12px;margin-bottom:2px}
  .pw-shot-brand{font-size:12px;font-weight:800;letter-spacing:.08em;color:#e53935}
  .pw-shot-prompt{margin-top:8px;font-size:15.5px;line-height:1.65;font-weight:600;color:#111827;white-space:pre-wrap}
  .pw-shot-chart{display:block;max-width:100%;margin-top:10px;border:1px solid #e5e7eb;border-radius:8px}
  #rewrite-modal-overlay{padding:0}
  #rewrite-modal-overlay .review-modal{max-width:none;width:100vw;height:100vh;height:100dvh;max-height:100vh;max-height:100dvh;border-radius:0}
  .rw-split{display:flex;gap:22px;align-items:flex-start}
  .rw-col{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:12px}
  .rw-col-left,.rw-col-right{max-height:calc(100vh - 150px);max-height:calc(100dvh - 150px);overflow-y:auto}
  .rw-col-left{border-right:1px solid var(--border,#e5e7eb);padding-right:20px}
  .rw-task-box{border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:12px}
  .rw-task-box h4{margin:0 0 6px;font-size:13px}
  .rw-prompt{font-size:12.5px;color:var(--text2,#4b5563);background:var(--surface2,#f9fafb);border-radius:8px;padding:8px 10px;margin-bottom:8px;white-space:pre-wrap}
  .rw-chart-img{display:block;max-width:100%;border:1px solid var(--border,#e5e7eb);border-radius:8px;margin:0 0 10px}
  .rw-orig{font-size:12.5px;color:var(--text3,#6b7280);white-space:pre-wrap;line-height:1.6;max-height:220px;overflow-y:auto}
  .rw-ta{width:100%;min-height:220px;resize:vertical;border:1.5px solid var(--border,#d1d5db);border-radius:8px;padding:10px;font:inherit;font-size:14px;line-height:1.6}
  .rw-ta:focus{outline:none;border-color:var(--brand,#e53935)}
  .rw-wc{font-size:12px;font-weight:700;margin-top:4px}
  .rw-wc.ok{color:#16a34a}.rw-wc.short{color:#d97706}
  .rw-note{font-size:12px;color:var(--text3,#6b7280);background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:8px 10px}
  [data-theme="dark"] .rw-note{background:#0f1e33;border-color:#1e3a5f}
  .rw-note-warn{font-size:13px;color:#92400e;background:#fffbeb;border:1.5px solid #fcd34d;padding:10px 12px}
  .rw-note-title{font-weight:800;font-size:13.5px;margin-bottom:4px}
  .rw-note-warn ol{margin:4px 0 6px;padding-left:20px;line-height:1.55}
  .rw-note-foot{font-size:12px;opacity:.85}
  [data-theme="dark"] .rw-note-warn{color:#fcd34d;background:#2a1f05;border-color:#78530f}
  .rw-ai-fb{border:1px dashed #c7d2fe;border-radius:10px;background:#f5f7ff;margin-bottom:4px}
  [data-theme="dark"] .rw-ai-fb{background:#0f1533;border-color:#3730a3}
  .rw-ai-fb>summary{cursor:pointer;padding:10px 12px;font-size:12.5px;font-weight:700;color:#4338ca;list-style:none}
  [data-theme="dark"] .rw-ai-fb>summary{color:#a5b4fc}
  .rw-ai-fb>summary::-webkit-details-marker{display:none}
  .rw-ai-fb>summary::before{content:"▸ "}
  .rw-ai-fb[open]>summary::before{content:"▾ "}
  .rw-ai-fb-inner{padding:0 12px 12px;display:flex;flex-direction:column;gap:12px}
  .rw-chk{border:1px solid #fecaca;background:#fff7f7;border-radius:8px;margin-bottom:8px;font-size:12.5px}
  .rw-chk>summary{cursor:pointer;padding:7px 10px;font-weight:700;color:#b91c1c}
  .rw-chk ul{margin:0;padding:0 10px 8px 28px;max-height:170px;overflow-y:auto;line-height:1.7}
  .rw-chk li s{color:#dc2626}.rw-chk li b{color:#15803d}
  .rw-chk li.hit{background:#fee2e2;border-radius:4px;font-weight:600}
  .rw-chk li.hit::after{content:" ⚠️ còn lặp lại";color:#b91c1c;font-size:11px}
  .rw-chk-cat{font-size:10.5px;color:#6d28d9;background:#ede9fe;border-radius:5px;padding:0 5px}
  .rw-repeat{margin-top:6px;font-size:12.5px;color:#991b1b;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:7px 10px;line-height:1.55}
  [data-theme="dark"] .rw-chk{background:#1f0a0a;border-color:#7f1d1d}
  [data-theme="dark"] .rw-chk>summary{color:#fca5a5}
  [data-theme="dark"] .rw-chk li s{color:#f87171}[data-theme="dark"] .rw-chk li b{color:#4ade80}
  [data-theme="dark"] .rw-chk li.hit{background:#450a0a}
  [data-theme="dark"] .rw-chk-cat{background:#2e1065;color:#c4b5fd}
  [data-theme="dark"] .rw-repeat{background:#1f0a0a;border-color:#7f1d1d;color:#fca5a5}
  .rw-sample-slot{margin-bottom:8px}
  .review-task-section .rw-sample-slot{margin:10px 0 0}
  .rw-sample-btn{width:100%;display:flex;align-items:center;gap:8px;justify-content:flex-start;padding:8px 12px;border:1.5px solid #86efac;background:#f0fdf4;color:#15803d;border-radius:8px;font:inherit;font-size:13px;font-weight:700;cursor:pointer}
  .rw-sample-btn:hover,.rw-sample-btn.open{background:#dcfce7}
  .rw-sample-caret{margin-left:auto}
  .rw-sample-panel{margin-top:8px;display:flex;flex-direction:column;gap:10px;max-height:420px;overflow-y:auto;padding:2px}
  .rw-sample-panel.t2hl-root .pw-sample-section-body{background:#fffefa;color:#1f2937}
  .rw-sample-tip{font-size:12px;color:#166534;background:#f0fdf4;border-radius:8px;padding:7px 10px;line-height:1.5}
  [data-theme="dark"] .rw-sample-btn{background:#052e16;border-color:#14532d;color:#86efac}
  [data-theme="dark"] .rw-sample-btn:hover,[data-theme="dark"] .rw-sample-btn.open{background:#064e3b}
  [data-theme="dark"] .rw-sample-tip{background:#052e16;color:#86efac}
  [data-theme="dark"] .rw-sample-panel.t2hl-root .pw-sample-section-body{background:#0f172a;color:#e5e7eb}
  @media(max-width:900px){.rw-split{flex-direction:column}.rw-col-left,.rw-col-right{max-height:none;overflow:visible}.rw-col-left{border-right:none;border-bottom:1px solid var(--border,#e5e7eb);padding-right:0;padding-bottom:14px}}
`;

const PROMO = {
  display: 'none', alignItems: 'center', gap: 14, background: 'linear-gradient(135deg,rgba(229,57,53,.08),rgba(198,40,40,.06))',
  border: '1px solid rgba(229,57,53,.2)', borderRadius: 14, padding: '14px 18px', marginBottom: 16, flexWrap: 'wrap', textAlign: 'left',
};
const PROMO_BTN = {
  background: 'linear-gradient(135deg,var(--brand,#e53935),var(--brand-dark,#c62828))', color: '#fff', border: 'none', borderRadius: 10,
  padding: '9px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
};
const SMALL_MODAL = { maxWidth: 420 };
const MODAL_BODY = { padding: 20 };
const selfClose = (fn) => (e) => { if (e.target === e.currentTarget) fn(); };

function Screens() {
  return (
    <>
      {/* SCREEN 1 – HOME */}
      <div id="screen-key" className="screen active">
        <div className="key-screen-body">
          <div className="key-card">
            {/* Hero (css/pf-writing.css) — Lulu peeks from the right. */}
            <div className="pfw-hero">
              <div className="pfw-hero-text">
                <h2>IELTS <span className="pfw-tag">Writing</span></h2>
                <p className="key-desc">Viết bài, AI chấm từng câu, thầy duyệt lại band điểm</p>
              </div>
              <div className="key-card-icon pfw-hero-dan" data-dan="think">✏️</div>
            </div>

            {/* Premium promo banner (ẩn khi user đã premium) */}
            <div id="premium-promo-banner" style={PROMO}>
              <div style={{ fontSize: 22 }}>⭐</div>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand,#e53935)', marginBottom: 2 }}>Nâng cấp Premium để làm bài thi IELTS thật</div>
                <div style={{ fontSize: 12, color: 'var(--text2,#555)' }}>Reading · Listening · Writing · Speaking · Full Mock Test — ngân hàng đề cập nhật thường xuyên. Từ vựng vẫn miễn phí.</div>
              </div>
              <button onClick={() => window.openUpgradeModal?.()} style={PROMO_BTN}>Upgrade Premium</button>
            </div>

            {/* Restore banner (shown only when unsaved exam exists) */}
            <div id="restore-banner" className="wr-restore-banner" style={{ display: 'none' }}>
              <p className="wr-restore-banner-title"><i className="fas fa-file-alt" /> Bạn có bài làm chưa hoàn thành</p>
              <p id="restore-banner-desc" className="wr-restore-banner-desc" />
              <div className="wr-restore-btn-row">
                <button onClick={() => E.restoreExam()} className="wr-restore-btn-primary"><i className="fas fa-play" /> Tiếp tục làm</button>
                <button onClick={() => E.discardSaved()} className="wr-restore-btn-secondary">Bỏ qua</button>
              </div>
            </div>

            {/* Restore banner for practice-mode drafts (Task 1/2 luyện tập lẻ) */}
            <div id="key-practice-restore-banner" className="wr-restore-banner" style={{ display: 'none' }}>
              <p className="wr-restore-banner-title"><i className="fas fa-file-alt" /> <span id="key-practice-restore-title-text">Bạn có bài luyện tập chưa nộp</span></p>
              <div id="key-practice-restore-list" />
            </div>

            {/* Main CTA tile: full test (Task 1 + Task 2, 60 phút). */}
            <div className="pfw-main-tile">
              <div className="pfw-main-text">
                <div className="pfw-main-kicker">Thi thử Full đề</div>
                <div className="pfw-main-title">TASK 1 + TASK 2</div>
                <div className="pfw-main-meta"><span><i className="far fa-clock" /> 60 phút</span><span><i className="fas fa-shuffle" /> Đề ngẫu nhiên</span><span><i className="fas fa-user-check" /> AI + giáo viên chấm</span></div>
              </div>
              <button className="btn-primary key-start-btn" id="btn-start" onClick={() => E.startExam()}><i className="fas fa-pen" /> Bắt đầu làm bài</button>
            </div>
            <div className="key-card-actions pfw-tiles">
              {/* "Luyện tập lẻ", straight to each task's list */}
              <a className="btn-secondary pfw-tile pfw-tile--task pfw-t-pink" href="/app/writing?taskType=1">
                <span className="pfw-tile-ic"><i className="fas fa-chart-bar" /></span>
                <span className="pfw-tile-txt"><strong>Luyện Task 1</strong><small>Biểu đồ, bản đồ, quy trình · có bài mẫu</small></span>
                <i className="fas fa-chevron-right pfw-tile-go" />
              </a>
              <a className="btn-secondary pfw-tile pfw-tile--task pfw-t-amber" href="/app/writing?taskType=2">
                <span className="pfw-tile-ic"><i className="fas fa-edit" /></span>
                <span className="pfw-tile-txt"><strong>Luyện Task 2</strong><small>7 dạng essay · có bài mẫu</small></span>
                <i className="fas fa-chevron-right pfw-tile-go" />
              </a>
              <button className="btn-secondary pfw-tile pfw-t-blue" onClick={() => E.openHistoryModal()}>
                <span className="pfw-tile-ic"><i className="fas fa-history" /></span>
                <span className="pfw-tile-txt"><strong>Xem lịch sử</strong><small>Điểm band &amp; nhận xét</small></span>
                <i className="fas fa-chevron-right pfw-tile-go" />
              </button>
              <button className="btn-secondary pfw-tile pfw-t-green" onClick={() => E.loadWritingSamples()}>
                <span className="pfw-tile-ic"><i className="fas fa-file-alt" /></span>
                <span className="pfw-tile-txt"><strong>Tài liệu mẫu</strong><small>Bài mẫu theo quý</small></span>
                <i className="fas fa-chevron-right pfw-tile-go" />
              </button>
              <button className="btn-secondary pfw-tile pfw-t-tips" onClick={() => E.openWritingTips()}>
                <span className="pfw-tile-ic"><i className="fas fa-lightbulb" /></span>
                <span className="pfw-tile-txt"><strong>Writing Tips</strong><small>Chiến lược từng dạng bài</small></span>
                <i className="fas fa-chevron-right pfw-tile-go" />
              </button>
            </div>

            <div className="pf-books"><BookShelf skill="Writing" courses /></div>
          </div>
        </div>
      </div>

      {/* SCREEN 2 – EXAM */}
      <div id="screen-exam" className="screen">
        <div className="exam-topbar">
          <div className="exam-topbar-left">
            <button className="exam-topbar-btn exam-exit-btn" onClick={() => E.confirmExit()} title="Thoát (bài được lưu tự động)"><i className="fas fa-arrow-left" /> Thoát</button>
            <span id="exam-candidate" />
          </div>
          <div className="exam-topbar-center" id="exam-timer">
            <span><i className="fas fa-stopwatch" /></span>
            <span id="timer-display">60:00</span>
          </div>
          <div className="exam-topbar-right">
            <span className="exam-autosave-label" id="btn-autosave" title="Tự động lưu"><i className="fas fa-cloud-upload-alt" /></span>
            <button className="exam-topbar-btn" id="btn-fullscreen" onClick={() => E.toggleFullscreen()} title="Toàn màn hình" aria-label="Toàn màn hình"><i className="fas fa-expand" id="fs-icon-exam" /></button>
            <button className="exam-topbar-btn" onClick={() => E.toggleHideTimer()} id="btn-hide-timer">Ẩn</button>
            <button className="exam-topbar-btn exam-submit-topbar-btn" onClick={() => E.confirmSubmit()}><i className="fas fa-paper-plane" /> Nộp bài</button>
          </div>
        </div>

        <div className="task-titlebar">
          <strong id="task-title-label">Academic Writing Task 1</strong>
          <p id="task-instructions-label" />
        </div>

        <div className="exam-body">
          <div className="exam-left" id="exam-left-panel" />
          <div className="exam-right">
            <textarea className="answer-textarea" id="answer-textarea" placeholder="Viết bài của bạn vào đây..." spellCheck="false" onInput={() => E.onAnswerInput()} />
            <div className="word-count-bar">
              Số từ: <strong id="word-count" style={{ marginLeft: 4 }}>0</strong>
              <span id="word-count-target" style={{ marginLeft: 6, fontSize: 12 }} />
              <div className="wc-progress-wrap"><div className="wc-progress-bar" id="wc-progress-bar" /></div>
            </div>
          </div>
        </div>

        <div className="exam-footer">
          <label className="review-label">
            <input type="checkbox" id="review-check" onChange={() => E.toggleFlag()} />
            {' '}Đánh dấu
          </label>
          <div id="footer-wc-summary" className="wr-footer-wc">
            <span>T1: <strong id="footer-wc1">0</strong></span>
            <span>T2: <strong id="footer-wc2">0</strong></span>
          </div>
          <div className="task-nav-btns" id="task-nav-btns">
            <button className="task-nav-btn active" id="btn-task-1" onClick={() => E.switchTask(1)}>1</button>
            <button className="task-nav-btn" id="btn-task-2" onClick={() => E.switchTask(2)}>2</button>
          </div>
          <div className="footer-spacer" />
          <button className="arrow-btn" id="btn-prev" onClick={() => E.prevTask()} title="Task trước" aria-label="Task trước"><i className="fas fa-chevron-left" /></button>
          <button className="arrow-btn" id="btn-next" onClick={() => E.nextTask()} title="Task sau" aria-label="Task sau"><i className="fas fa-chevron-right" /></button>
          <button className="btn-submit-exam" data-proctor-dock="" onClick={() => E.confirmSubmit()}><i className="fas fa-paper-plane" /> Nộp bài</button>
        </div>
      </div>

      {/* SCREEN 3 – DONE */}
      <div id="screen-done" className="screen">
        <div className="done-body">
          <div className="done-card">
            <div className="done-icon" data-dan="excited">✅</div>
            <h2>Đã nộp bài!</h2>
            <p id="done-exam-name" className="wr-done-label" />
            <p>Bài của bạn sẽ được AI và giáo viên chấm. Điểm band + nhận xét chi tiết sẽ xuất hiện trong <strong>Lịch sử</strong> khi có kết quả.</p>
            <div className="done-stats">
              <div className="done-stat">
                <div className="done-stat-val" id="done-wc1">0</div>
                <div className="done-stat-label">Số từ Task 1</div>
              </div>
              <div className="done-stat">
                <div className="done-stat-val" id="done-wc2">0</div>
                <div className="done-stat-label">Số từ Task 2</div>
              </div>
            </div>
            <div className="done-actions">
              <button className="btn-secondary" onClick={() => E.openHistoryModal()}><i className="fas fa-history" /> Xem lịch sử</button>
              <button className="btn-primary" onClick={() => E.showScreen('screen-key')}><i className="fas fa-pen" /> Làm bài mới</button>
            </div>
          </div>
        </div>
      </div>

      {/* screen-history kept as empty shell (history now shown via wr-history-modal) */}
      <div id="screen-history" className="screen" />

      {/* MODAL – LỊCH SỬ LÀM BÀI WRITING */}
      <div className="modal-overlay" id="wr-history-modal" onClick={selfClose(E.closeHistoryModal)}>
        <div className="review-modal">
          <div className="review-modal-header">
            <h3><i className="fas fa-history" /> Lịch sử làm bài Writing</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn-hist-filter active" id="hf-all" onClick={(e) => E.setHistoryFilter('all', e.currentTarget)}>Tất cả <span className="hf-n" data-hf-n="all" /></button>
              <button className="btn-hist-filter" id="hf-exam" onClick={(e) => E.setHistoryFilter('exam', e.currentTarget)}><i className="fas fa-trophy" /> Thi <span className="hf-n" data-hf-n="exam" /></button>
              <button className="btn-hist-filter" id="hf-practice" onClick={(e) => E.setHistoryFilter('practice', e.currentTarget)}><i className="fas fa-pencil-alt" /> Luyện <span className="hf-n" data-hf-n="practice" /></button>
              <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closeHistoryModal()}><i className="fas fa-times" /></button>
            </div>
          </div>
          <div className="review-modal-body" id="history-content">
            <div className="spinner" />
          </div>
        </div>
      </div>

      {/* SCREEN 5 – TÀI LIỆU MẪU */}
      <div id="screen-samples" className="screen">
        <div className="wsampl-topbar">
          <h2 className="wsampl-topbar-title"><i className="fas fa-file-alt" /> Tài liệu mẫu Writing</h2>
          <button className="btn-secondary" onClick={() => E.exitSamples()}><i className="fas fa-arrow-left" /> Quay lại</button>
        </div>
        <div className="pv-layout">
          <div className="pv-sidebar samples-list-col">
            <div className="pv-sidebar-filter">
              <div className="pv-filter-title">Quý</div>
              <div className="pv-chip-group" id="wsampl-quarter-chips">
                <span className="pv-chip active" data-val="all" onClick={(e) => E.setSampleFilter('quarter', 'all', e.currentTarget)}>Tất cả</span>
              </div>
              <div className="pv-filter-title">Chủ đề</div>
              <div className="pv-chip-group" id="wsampl-topic-chips">
                <span className="pv-chip active" data-val="all" onClick={(e) => E.setSampleFilter('topic', 'all', e.currentTarget)}>Tất cả</span>
              </div>
              <div className="pv-filter-title">Loại</div>
              <div className="pv-chip-group" id="wsampl-task-chips">
                <span className="pv-chip active" data-val="all" onClick={(e) => E.setSampleFilter('taskType', 'all', e.currentTarget)}>Tất cả</span>
                <span className="pv-chip" data-val="task1" onClick={(e) => E.setSampleFilter('taskType', 'task1', e.currentTarget)}>Task 1</span>
                <span className="pv-chip" data-val="task2" onClick={(e) => E.setSampleFilter('taskType', 'task2', e.currentTarget)}>Task 2</span>
                <span className="pv-chip" data-val="both" onClick={(e) => E.setSampleFilter('taskType', 'both', e.currentTarget)}>Task 1 &amp; 2</span>
              </div>
            </div>
            <div className="pv-doc-list" id="wsampl-list">
              <div className="spinner" />
            </div>
          </div>
          <div className="pv-viewer" id="wsampl-viewer-col">
            <button className="pv-back-btn" id="wsampl-back-btn" onClick={() => E.closeWritingMobilePdf()}><i className="fas fa-arrow-left" /> Quay lại danh sách</button>
            <div className="pv-placeholder" id="wsampl-placeholder">
              <div className="pv-placeholder-icon"><i className="fas fa-file-pdf" style={{ fontSize: 48, color: '#9ca3af' }} /></div>
              <p>Chọn tài liệu để xem</p>
            </div>
            <div className="pv-box" id="wsampl-viewer-wrap" style={{ display: 'none' }}>
              <div className="pv-toolbar">
                <span className="pv-toolbar-title" id="wsampl-viewer-title" />
                <div className="pv-toolbar-actions">
                  <a className="pv-btn-action" id="wsampl-newtab-btn" href="#" target="_blank" rel="noopener"><i className="fas fa-external-link-alt" /> Mở tab mới</a>
                  <a className="pv-btn-action" id="wsampl-download-btn" href="#" target="_blank" rel="noopener"><i className="fas fa-download" /> Tải về PDF</a>
                </div>
              </div>
              <iframe className="pv-frame" id="wsampl-frame" title="Tài liệu mẫu" allowFullScreen />
            </div>
          </div>
        </div>
      </div>

      {/* SCREEN 5b – WRITING TIPS */}
      <div id="screen-writing-tips" className="screen">
        <div className="wsampl-topbar">
          <h2 className="wsampl-topbar-title"><i className="fas fa-lightbulb" /> Writing Tips</h2>
          <button className="btn-secondary" onClick={() => E.exitWritingTips()}><i className="fas fa-arrow-left" /> Quay lại</button>
        </div>
        <div className="wst-layout">
          <aside className="wst-sidebar" id="wst-sidebar">
            <div className="wst-cat-list" id="wst-cat-list" />
          </aside>
          <div className="wst-main">
            <div id="wst-main-content">
              <div className="wst-loading"><div className="wst-loading-icon"><i className="fas fa-spinner fa-spin" /></div>Đang tải...</div>
            </div>
          </div>
        </div>
      </div>

      {/* SCREEN 6 – CHỌN ĐỀ LUYỆN TẬP */}
      <div id="screen-practice" className="screen">
        <div className="history-body">
          <div id="practice-restore-banner" className="wr-restore-banner" style={{ display: 'none' }}>
            <p className="wr-restore-banner-title"><i className="fas fa-file-alt" /> <span id="practice-restore-title-text">Bạn có bài luyện tập chưa nộp</span></p>
            <div id="practice-restore-list" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 28 }} id="practice-task-select">
            <div className="wr-pcard" id="pcard-t1" onClick={() => E.showPracticeTaskList(1)}>
              <span id="pcard-t1-badge" className="wr-pcard-badge" style={{ display: 'none' }} />
              <div className="wr-pcard-emoji">📊</div>
              <div className="wr-pcard-name">Task 1</div>
              <div className="wr-pcard-desc">Graph / Chart / Table / Map<br />Tối thiểu <strong>150 từ</strong></div>
              <button id="btn-practice-t1" className="btn-primary" style={{ marginTop: 14, width: '100%', fontSize: 13 }} onClick={(e) => { e.stopPropagation(); E.showPracticeTaskList(1); }}>Chọn đề Task 1</button>
            </div>
            <div className="wr-pcard" id="pcard-t2" onClick={() => E.showPracticeTaskList(2)}>
              <span id="pcard-t2-badge" className="wr-pcard-badge" style={{ display: 'none' }} />
              <div className="wr-pcard-emoji">📝</div>
              <div className="wr-pcard-name">Task 2</div>
              <div className="wr-pcard-desc">Essay / Discussion / Opinion<br />Tối thiểu <strong>250 từ</strong></div>
              <button id="btn-practice-t2" className="btn-primary" style={{ marginTop: 14, width: '100%', fontSize: 13 }} onClick={(e) => { e.stopPropagation(); E.showPracticeTaskList(2); }}>Chọn đề Task 2</button>
            </div>
          </div>

          <div id="practice-task-list" style={{ display: 'none', marginBottom: 28 }}>
            <div className="practice-task-list-header">
              <button className="btn-secondary" onClick={() => E.hidePracticeTaskList()}><i className="fas fa-arrow-left" /> Quay lại</button>
              <h3 id="practice-list-title" className="practice-task-list-title">Chọn đề Task 1</h3>
              <input type="search" id="writing-task-search" className="wt-search-input" placeholder="🔍 Tìm đề..." onInput={() => E.filterWritingTasks()} />
            </div>
            <div id="practice-task-items"><div className="spinner" /></div>
          </div>

          <div id="practice-side">
            <div id="practice-hist-section">
              <h3 id="practice-hist-title" style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}><i className="fas fa-history" /> Lịch sử luyện tập</h3>
              <div id="practice-history-list"><div className="spinner" /></div>
            </div>
            <div id="practice-cat-section" style={{ display: 'none' }}>
              <h3 className="practice-cat-title"><i className="fas fa-layer-group" /> Dạng đề Task 2</h3>
              <div id="practice-cat-list" className="practice-cat-list" />
            </div>
          </div>
        </div>
      </div>

      {/* SCREEN 7 – VIẾT BÀI LUYỆN TẬP */}
      <div id="screen-practice-write" className="screen">
        <div className="exam-topbar">
          <div className="exam-topbar-left">
            <button className="exam-topbar-btn exam-exit-btn" onClick={() => E.confirmExitPractice()}><i className="fas fa-arrow-left" /> Thoát</button>
            <span id="pw-task-label" style={{ fontWeight: 600, fontSize: 14, color: 'var(--text2,#555)' }}>Task 1 – Luyện tập</span>
          </div>
          <div className="exam-topbar-center">
            <span style={{ fontSize: 13, color: 'var(--text3,#888)' }}>⏱ <span id="pw-stopwatch">00:00</span></span>
          </div>
          <div className="exam-topbar-right">
            <span id="pw-save-status" style={{ fontSize: 11, fontWeight: 500, color: '#9ca3af', marginRight: 2 }} />
            <button className="exam-topbar-btn" onClick={() => E.saveDraftManual()} title="Lưu nháp để tiếp tục sau"><i className="fas fa-save" /> Lưu nháp</button>
            <button className="exam-topbar-btn exam-submit-topbar-btn" onClick={() => E.confirmSubmitPractice()}><i className="fas fa-paper-plane" /> Nộp bài</button>
          </div>
        </div>

        <div className="task-titlebar">
          <strong id="pw-title-label">Task 1 – Luyện tập</strong>
          <p id="pw-instructions-label" className="pw-instructions-text" />
        </div>

        <div className="exam-body">
          <div className="exam-left" id="pw-left-panel" />
          <div className="exam-right">
            <div id="pw-sample-bar" className="pw-sample-bar">
              <label className="pw-sample-toggle" title="Xem bài mẫu từ Daniel">
                <input type="checkbox" id="pw-sample-chk" onChange={(e) => E.togglePracticeSample(e.target.checked)} />
                <span className="pw-sample-slider" />
                <span className="pw-sample-label">Bài mẫu từ Daniel</span>
              </label>
              <span id="pw-sample-hint" className="pw-sample-hint" style={{ display: 'none' }}>↩ Tắt để tiếp tục viết</span>
              <span id="pw-wc-inline" className="wr-label-sm" style={{ marginLeft: 'auto' }}>Số từ: <strong id="pw-wc-inline-n">0</strong></span>
            </div>

            <div id="pw-write-panel" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <textarea className="answer-textarea" id="pw-textarea" placeholder="Viết bài của bạn vào đây..." spellCheck="false" onInput={() => E.onPracticeInput()} />
              <div className="word-count-bar">
                Số từ: <strong id="pw-wc" style={{ marginLeft: 4 }}>0</strong>
                <span id="pw-wc-target" className="wr-label-sm" style={{ marginLeft: 6 }} />
                <div className="wc-progress-wrap"><div className="wc-progress-bar" id="pw-progress-bar" /></div>
              </div>
            </div>

            <div id="pw-sample-panel" className="pw-sample-panel" style={{ display: 'none' }} />
          </div>
        </div>

        <div className="exam-footer" style={{ justifyContent: 'flex-end', gap: 12 }}>
          <button className="btn-submit-exam" data-proctor-dock="" onClick={() => E.confirmSubmitPractice()}><i className="fas fa-paper-plane" /> Nộp bài</button>
        </div>
      </div>

      {/* SCREEN 8 – ĐÃ NỘP BÀI LUYỆN TẬP */}
      <div id="screen-practice-done" className="screen">
        <div className="done-body">
          <div className="done-card">
            <div className="done-icon">📬</div>
            <h2>Đã nộp bài!</h2>
            <p id="pw-done-label" className="wr-done-label" />
            <p>Bài của bạn đã được gửi đến giáo viên.<br />Kết quả sẽ xuất hiện trong lịch sử luyện tập sau khi giáo viên trả bài.</p>
            <div className="wr-done-note-box">
              <p className="wr-done-note-title"><i className="fas fa-lightbulb" /> Mẹo</p>
              <p className="wr-done-note-body">Bạn có thể luyện tập và nộp bài mới ngay bây giờ, <strong>không cần chờ</strong> giáo viên chấm xong bài này.</p>
            </div>
            <div className="done-actions">
              <button type="button" id="pw-done-course" className="btn-primary" style={{ display: 'none' }} onClick={() => window.CourseReturn?.go()} />
              <button className="btn-secondary" onClick={() => E.showPracticeMode()}><i className="fas fa-history" /> Lịch sử luyện tập</button>
              <button className="btn-primary" onClick={() => E.showScreen('screen-key')}><i className="fas fa-home" /> Trang chủ</button>
            </div>
          </div>
        </div>
      </div>

      {/* Confirm exit practice modal */}
      <div className="modal-overlay" id="practice-exit-modal">
        <div className="review-modal" style={SMALL_MODAL}>
          <div className="review-modal-header">
            <h3>Thoát bài luyện?</h3>
            <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closePracticeExitModal()}><i className="fas fa-times" /></button>
          </div>
          <div className="review-modal-body" style={MODAL_BODY}>
            <p className="wr-modal-text">Bài viết chưa nộp sẽ được <strong>lưu nháp tự động</strong>. Bạn có thể vào lại để tiếp tục viết sau.</p>
          </div>
          <div className="review-modal-footer">
            <button className="btn-secondary" onClick={() => E.closePracticeExitModal()}>Tiếp tục viết</button>
            <button className="btn-primary" onClick={() => E.exitPracticeWrite()}>Thoát</button>
          </div>
        </div>
      </div>

      {/* Confirm submit practice modal */}
      <div className="modal-overlay" id="practice-submit-modal">
        <div className="review-modal" style={SMALL_MODAL}>
          <div className="review-modal-header">
            <h3>Nộp bài luyện tập?</h3>
            <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closePracticeSubmitModal()}><i className="fas fa-times" /></button>
          </div>
          <div className="review-modal-body" style={MODAL_BODY}>
            <p className="wr-modal-text">
              Số từ: <strong id="ps-wc-confirm">0</strong><br />
              Kiểm tra lại bài làm trước khi nộp — bạn vẫn có thể luyện tập thêm ngay sau đó.
            </p>
          </div>
          <div className="review-modal-footer">
            <button className="btn-secondary" onClick={() => E.closePracticeSubmitModal()}>Tiếp tục viết</button>
            <button className="btn-primary" id="btn-confirm-submit-practice" onClick={() => E.submitPractice()}>Nộp bài</button>
          </div>
        </div>
      </div>

      {/* MODAL – Xem lại bài làm */}
      <div className="modal-overlay" id="review-modal-overlay">
        <div className="review-modal">
          <div className="review-modal-header">
            <h3 id="review-modal-title">Xem lại bài làm</h3>
            <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closeReviewModal()}><i className="fas fa-times" /></button>
          </div>
          <div className="review-modal-body" id="review-modal-body">
            <div className="spinner" />
          </div>
          <div className="review-modal-footer">
            <button className="btn-secondary" onClick={() => E.downloadAttempt()} id="btn-download" title="Bài làm + toàn bộ feedback, dạng văn bản"><i className="fas fa-file-alt" /> Tải văn bản (.txt)</button>
            <button className="btn-secondary" onClick={() => E.downloadAttemptImage()} id="btn-download-img" title="Bài làm + toàn bộ feedback, dạng ảnh"><i className="fas fa-image" /> Tải ảnh (.png)</button>
            <button className="btn-secondary" onClick={() => E.closeReviewModal()}>Đóng</button>
          </div>
        </div>
      </div>

      {/* REWRITE MODAL — left: bài đã chấm + feedback · right: viết lại (gõ tay).
          No disabled prop on its submit button: React drops clicks on a button
          whose PROP is disabled even after the engine enables it (openRewrite
          disables it itself). */}
      <style>{REWRITE_CSS}</style>
      <div className="modal-overlay" id="rewrite-modal-overlay" onClick={selfClose(E.closeRewriteModal)}>
        <div className="review-modal">
          <div className="review-modal-header">
            <h3 id="rewrite-modal-title"><i className="fas fa-pen-fancy" /> Viết lại bài</h3>
            <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closeRewriteModal()}><i className="fas fa-times" /></button>
          </div>
          <div className="review-modal-body" id="rewrite-modal-body"><div className="spinner" /></div>
          <div className="review-modal-footer">
            <button className="btn-secondary" onClick={() => E.closeRewriteModal()}>Đóng</button>
            <button className="btn-primary" id="rw-submit-btn" onClick={() => E.submitRewrite()}><i className="fas fa-paper-plane" /> Nộp bài viết lại</button>
          </div>
        </div>
      </div>

      {/* CONFIRM EXIT MODAL */}
      <div className="modal-overlay" id="exit-modal-overlay">
        <div className="review-modal" style={SMALL_MODAL}>
          <div className="review-modal-header">
            <h3>Thoát khỏi bài thi?</h3>
            <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closeExitModal()}><i className="fas fa-times" /></button>
          </div>
          <div className="review-modal-body" style={MODAL_BODY}>
            <p className="wr-modal-text">
              Bài làm đã được <strong>tự động lưu</strong>. Bạn có thể quay lại trang và tiếp tục sau.
            </p>
          </div>
          <div className="review-modal-footer">
            <button className="btn-secondary" onClick={() => E.closeExitModal()}>Tiếp tục làm bài</button>
            <button className="btn-primary" onClick={() => E.forceExit()}>Thoát</button>
          </div>
        </div>
      </div>

      {/* CONFIRM SUBMIT MODAL */}
      <div className="modal-overlay" id="confirm-modal-overlay">
        <div className="review-modal" style={SMALL_MODAL}>
          <div className="review-modal-header">
            <h3>Nộp bài?</h3>
            <button className="review-modal-close" aria-label="Đóng" onClick={() => E.closeConfirmModal()}><i className="fas fa-times" /></button>
          </div>
          <div className="review-modal-body" style={MODAL_BODY}>
            <p className="wr-modal-text">
              Bạn có chắc muốn nộp bài không?<br />
              Task 1: <strong id="confirm-wc1">0</strong> từ &nbsp;|&nbsp;
              Task 2: <strong id="confirm-wc2">0</strong> từ
            </p>
          </div>
          <div className="review-modal-footer">
            <button className="btn-secondary" onClick={() => E.closeConfirmModal()}>Tiếp tục làm</button>
            <button className="btn-primary" onClick={() => E.submitExam()}>Nộp bài</button>
          </div>
        </div>
      </div>
    </>
  );
}

export default memo(Screens, () => true);
