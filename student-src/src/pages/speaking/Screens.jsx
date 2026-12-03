// speaking.html's markup: every screen + modal of the Speaking page.
// engine.js fills and toggles them through their ids (topic lists, the
// feedback, the run, the materials list, tips are innerHTML), so this renders
// once and never again: React must not touch what the engine wrote. The
// History screen, "Bài gần đây" and the Sổ lỗi are React components with
// their own state (History.jsx) — the engine never writes inside them.
// No `disabled` props here: React ignores clicks on a button rendered
// disabled even after the engine enables it (engine.mount() disables them).
import { memo } from 'react';
import * as E from './engine';
import { HistoryScreen, RecentHistory } from './History';

const scrollToSidebar = () => document.querySelector('.practice-sidebar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

function UpgradeScreen() {
  return (
    <div id="screen-upgrade" className="screen">
      <div className="sp-home-body" style={{ justifyContent: 'center', alignItems: 'center', minHeight: 'calc(100vh - 56px)' }}>
        <div style={{ maxWidth: 480, width: '100%', textAlign: 'center', padding: '40px 24px' }}>
          <div className="sp-upgrade-dan" data-dan="wink" style={{ fontSize: 56, marginBottom: 16 }}>🎙</div>
          <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 10px', background: 'linear-gradient(135deg,var(--brand),var(--brand-dark))', WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>Speaking Premium</h1>
          <p style={{ color: 'var(--text2,#555)', fontSize: 15, margin: '0 0 28px', lineHeight: 1.6 }}>Tính năng luyện Speaking với AI chỉ dành cho thành viên <strong>Premium</strong>. Nâng cấp để luyện tập Part 1·2·3 và nhận phản hồi từ Gemini AI ngay lập tức.</p>
          <div style={{ background: 'var(--surface2,#f9fafb)', borderRadius: 16, padding: 20, marginBottom: 28, textAlign: 'left' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text2,#555)', marginBottom: 12, textTransform: 'uppercase', letterSpacing: '.5px' }}>Bao gồm trong Premium</div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                'Luyện Speaking Part 1, 2, 3 với đề thi thật',
                'Chấm band score tự động bằng Gemini AI',
                'Nhận feedback: Fluency, Vocabulary, Grammar & Pronunciation chấm trực tiếp từ bản ghi âm',
                'Phiên bản cải thiện và danh sách lỗi cần sửa',
                'Tài liệu Speaking PDF theo quý',
              ].map((t) => (
                <li key={t} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14 }}><span style={{ color: '#22c55e', fontSize: 16, flexShrink: 0 }}>✓</span><span>{t}</span></li>
              ))}
            </ul>
          </div>
          <button type="button" className="sp-upgrade-cta" onClick={() => window.openUpgradeModal?.()} style={{ width: '100%', padding: 14, background: 'linear-gradient(135deg,var(--brand),var(--brand-dark))', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 700, cursor: 'pointer', marginBottom: 12 }}>
            ⭐ Nâng cấp Premium ngay
          </button>
          <p style={{ fontSize: 12, color: 'var(--text3,#888)' }}>Đã có Premium? <a href="/login.html" style={{ color: 'var(--brand)', fontWeight: 600 }}>Đăng nhập lại</a> để cập nhật.</p>
          <div style={{ marginTop: 20, borderTop: '1px solid var(--border,#e5e7eb)', paddingTop: 16 }}>
            <button type="button" onClick={() => E.goHistory('screen-upgrade')} style={{ width: '100%', padding: 10, background: 'transparent', border: '1px solid var(--border,#e5e7eb)', borderRadius: 10, fontSize: 14, color: 'var(--text2,#555)', cursor: 'pointer', fontFamily: 'inherit' }}>
              📋 Xem lịch sử luyện tập cũ
            </button>
            <p style={{ fontSize: 11, color: 'var(--text3,#888)', margin: '6px 0 0' }}>Bài đã làm khi có Premium vẫn được lưu lại.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function HomeCard({ card, id, icon, color, title, desc, onClick, href }) {
  const body = (
    <>
      <div className={`sp-home-card-icon-wrap ${color}`}><i className={`fas ${icon}`} /></div>
      <div className="sp-home-card-body">
        <div className="sp-home-card-title">{title}</div>
        <div className="sp-home-card-desc">{desc}</div>
      </div>
      <i className="fas fa-chevron-right sp-home-card-arrow" />
    </>
  );
  if (href) return <a className="sp-home-card" href={href} style={{ textDecoration: 'none', color: 'inherit' }}>{body}</a>;
  return (
    <div className="sp-home-card" id={id} data-card={card} role="button" tabIndex={0} onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}>
      {body}
    </div>
  );
}

function HomeScreen() {
  return (
    <div id="screen-home" className="screen active">
      <div className="sp-home-body">
        <div className="sp-home-hero">
          <div className="sp-home-icon" data-dan="excited">🎙</div>
          <h1 className="sp-home-title">IELTS Speaking</h1>
          <p className="sp-home-subtitle">Luyện nói Part 1 · 2 · 3 với AI feedback từ Gemini</p>
        </div>

        <div id="premium-promo-banner" style={{ display: 'none', alignItems: 'center', gap: 14, background: 'linear-gradient(135deg,rgba(229,57,53,.08),rgba(198,40,40,.06))', border: '1px solid rgba(229,57,53,.2)', borderRadius: 14, padding: '14px 18px', margin: '0 auto 16px', flexWrap: 'wrap', maxWidth: 640 }}>
          <div style={{ fontSize: 22 }}>⭐</div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand,#e53935)', marginBottom: 2 }}>Nâng cấp Premium để luyện Speaking với AI</div>
            <div style={{ fontSize: 12, color: 'var(--text2,#555)' }}>Chấm band score, feedback Fluency/Vocabulary/Grammar/Pronunciation từ Gemini AI</div>
          </div>
          <button type="button" onClick={() => window.openUpgradeModal?.()} style={{ background: 'linear-gradient(135deg,var(--brand,#e53935),var(--brand-dark,#c62828))', color: '#fff', border: 'none', borderRadius: 10, padding: '9px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' }}>Upgrade Premium</button>
        </div>

        <div className="sp-home-cards">
          <HomeCard card="practice" icon="fa-microphone" color="sp-card-red" title="Luyện tập" desc="Chọn đề Part 1, 2, 3 — ghi âm và nhận AI feedback ngay lập tức" onClick={() => E.goPractice()} />
          <HomeCard href="/app/shadowing" icon="fa-comment-dots" color="sp-card-blue" title="Shadowing (Video)" desc="Nghe từng câu trong video Part 1, Part 2, BBC 6 Minute English rồi nói theo — máy chấm từng từ" />
          <HomeCard id="btn-full-mock" icon="fa-graduation-cap" color="sp-card-purple" title="Thi thử đầy đủ" desc="Mô phỏng bài thi Speaking hoàn chỉnh — Part 1, 2, 3 random, AI chấm toàn bài" onClick={() => E.openFullMockPreviewModal()} />
          <HomeCard card="history" icon="fa-history" color="sp-card-blue" title="Lịch sử & Sổ lỗi" desc="Xem lại từng bài đã nói, điểm AI và mọi lỗi cần sửa" onClick={() => E.goHistory()} />
          <HomeCard card="materials" icon="fa-book-open" color="sp-card-green" title="Tài liệu" desc="Đề mẫu và tài liệu luyện tập theo quý" onClick={() => E.goMaterials()} />
          <HomeCard card="tips" icon="fa-lightbulb" color="sp-card-amber" title="Speaking Tips" desc="Chiến lược Part 1, 2, 3 và cách phát triển câu trả lời theo từng band điểm" onClick={() => E.goSpeakingTips()} />
        </div>

        <RecentHistory />
      </div>
    </div>
  );
}

function PracticeScreen() {
  return (
    <div id="screen-practice" className="screen">
      <div className="sp-topbar">
        <button type="button" className="sp-topbar-back" onClick={() => E.confirmGoHome()}>
          <i className="fas fa-arrow-left" /> Trang chủ
        </button>
        <span className="sp-topbar-title"><i className="fas fa-microphone" /> Luyện Speaking</span>
        <button type="button" className="sp-topbar-history" onClick={() => E.goHistory('screen-practice')} title="Xem lịch sử luyện tập và lỗi đã mắc">
          <i className="fas fa-clock-rotate-left" /> Lịch sử
        </button>
      </div>

      <div className="no-speech-warning" id="no-speech-warning">
        <i className="fas fa-circle-info" />
        {' '}Trình duyệt này không tạo phụ đề trực tiếp khi ghi âm. Cứ bấm mic và <strong>nói bình thường</strong> — sau khi bấm <strong>Dừng</strong>, AI sẽ <strong>nghe bản ghi âm và tự chép lại lời thoại</strong> để chấm. (Bạn cũng có thể tự gõ vào ô bên dưới nếu muốn.)
      </div>

      {/* Examiner voice picker, filled by renderExaminerVoicePickers() */}
      <div className="ev-box" data-voice-picker="open" hidden />

      <div className="practice-layout">
        <div className="practice-sidebar">
          <div className="part-tabs">
            {['1', '2', '3'].map((p) => (
              <button type="button" key={p} className={`part-tab${p === '1' ? ' active' : ''}`} id={`ptab-${p}`}
                onClick={(e) => E.setPartFilter(p, e.currentTarget)}>Part {p}</button>
            ))}
          </div>

          {/* Part 2/3 only: the 7 cue-card groups (renderGroupTabs) */}
          <div className="sidebar-section" id="sidebar-group-section" style={{ display: 'none' }}>
            <label className="sidebar-label">Nhóm chủ đề</label>
            <div className="group-tabs" id="group-tabs" />
          </div>

          <div className="sidebar-section sidebar-questions">
            <div className="sidebar-q-header">
              <label className="sidebar-label" style={{ marginBottom: 0 }}>Chủ đề</label>
              <button type="button" className="btn-random-sm" onClick={() => E.loadRandomQuestion()}>
                <i className="fas fa-random" /> Random
              </button>
            </div>
            <input type="text" className="sp-select full-width q-search-input" id="q-search-input"
              placeholder="🔍 Tìm câu hỏi..." onInput={() => E.filterQuestionList()} />
            <label className="q-hide-answered">
              <input type="checkbox" id="chk-hide-answered" onChange={() => E.onHideAnsweredChange()} />
              <span className="q-toggle-track"><span className="q-toggle-thumb" /></span>
              {' '}Ẩn câu đã trả lời
            </label>
            <div className="question-list" id="question-list"><div className="spinner" /></div>
          </div>
        </div>

        <div className="practice-main">
          <div className="topic-feed" id="topic-feed"><div className="spinner" /></div>

          <div id="practice-content" style={{ display: 'none' }}>
            <button type="button" className="mob-change-q-btn" onClick={scrollToSidebar}>
              <i className="fas fa-arrow-up" /> Đổi câu hỏi khác
            </button>

            <nav className="sp-qnav" id="sp-qnav" aria-label="Chuyển câu hỏi" hidden>
              <div className="sp-qnav-group">
                <button type="button" className="sp-qnav-btn" id="sp-qnav-prev-topic" onClick={() => E.gotoAdjacentTopic(-1)} title="Topic trước"><i className="fas fa-angles-left" /><span>Topic trước</span></button>
                <button type="button" className="sp-qnav-btn" id="sp-qnav-prev" onClick={() => E.gotoAdjacentQuestion(-1)} title="Câu trước"><i className="fas fa-angle-left" /><span>Câu trước</span></button>
              </div>
              <span className="sp-qnav-pos" id="sp-qnav-pos" />
              <div className="sp-qnav-group">
                <button type="button" className="sp-qnav-btn" id="sp-qnav-next" onClick={() => E.gotoAdjacentQuestion(1)} title="Câu sau"><span>Câu sau</span><i className="fas fa-angle-right" /></button>
                <button type="button" className="sp-qnav-btn" id="sp-qnav-next-topic" onClick={() => E.gotoAdjacentTopic(1)} title="Topic sau"><span>Topic sau</span><i className="fas fa-angles-right" /></button>
              </div>
            </nav>

            <div className="question-card" id="question-card">
              <div className="q-meta">
                <span className="q-part-badge" id="q-part-badge">Part 1</span>
                <span className="q-topic-badge" id="q-topic-badge" />
                <button type="button" className="q-read-btn" onClick={() => E.readQuestion()} title="Nghe câu hỏi"><i className="fas fa-volume-up" /></button>
                <button type="button" className="q-hints-btn ask-lulu" id="q-hints-btn" onClick={() => E.showHints()} title="Hỏi Lulu gợi ý từ vựng — không lộ hết câu trả lời mẫu">
                  <span className="ask-lulu-ic" /> Hỏi Lulu
                </button>
                <button type="button" className="q-sample-btn" id="q-sample-btn" onClick={() => E.showSampleAnswer()} title="Xem câu trả lời mẫu">
                  <i className="fas fa-lightbulb" /> Sample Answer
                </button>
              </div>
              <div className="q-text" id="q-text" />
              <div className="q-cue" id="q-cue" style={{ display: 'none' }} />
              <div className="hints-box" id="hints-box" style={{ display: 'none' }}>
                <div className="hints-header">🍊{' '}Lulu gợi ý từ vựng</div>
                <div className="hint-chips" id="hints-vocab" />
              </div>
              <div className="sample-answer-box" id="sample-answer-box" style={{ display: 'none' }}>
                <div className="sample-answer-header">
                  <span><i className="fas fa-lightbulb" /> Câu trả lời mẫu</span>
                  <button type="button" className="q-read-btn" onClick={() => E.replaySampleAnswer()} title="Nghe câu trả lời mẫu"><i className="fas fa-volume-up" /></button>
                </div>
                <div className="sample-answer-text" id="sample-answer-text" />
              </div>
            </div>

            {/* How this question went before (engine _renderQuestionPast) */}
            <div className="sph-past" id="sp-q-past" hidden />

            <div className="notes-box" id="notes-box">
              <div className="notes-box-header">
                <span className="box-label"><i className="fas fa-note-sticky" /> Ghi chú của bạn</span>
                <span className="transcript-hint">Ý tưởng, dàn ý, từ vựng... — không được chấm điểm</span>
              </div>
              <div className="notes-grid">
                {[
                  ['Ý 1', 'Ý chính / câu trả lời trực tiếp...'],
                  ['Ý 2', 'Lý do / giải thích...'],
                  ['Ý 3', 'Ví dụ / trải nghiệm cá nhân...'],
                  ['Ý 4', 'Từ vựng / cụm từ muốn dùng...'],
                ].map(([label, ph]) => (
                  <label className="notes-cell" key={label}><span className="notes-cell-label">{label}</span>
                    <textarea className="notes-textarea" placeholder={ph} /></label>
                ))}
              </div>
            </div>

            <div id="p2-prep" className="p2-prep" style={{ display: 'none' }}>
              <div className="p2-prep-phase"><i className="fas fa-book-open" /> Thời gian chuẩn bị (Part 2)</div>
              <div className="p2-prep-clock" id="p2-prep-clock">1:00</div>
              <div className="p2-prep-hint">Đọc cue card và lập dàn ý trước khi nói</div>
              <button type="button" className="p2-prep-skip" onClick={() => E.skipPrep()}>
                Bỏ qua — Bắt đầu nói ngay <i className="fas fa-arrow-right" />
              </button>
            </div>

            <div className="record-section">
              <div className="record-area">
                <button type="button" className="btn-record" id="btn-record" onClick={() => E.toggleRecord()}>
                  <span className="rec-ring" id="rec-ring" />
                  <i className="fas fa-microphone rec-mic" id="rec-icon" />
                  <span className="rec-label" id="rec-label">Bắt đầu</span>
                </button>
                <div className="rec-info">
                  <div className="rec-status" id="rec-status">Nhấn để ghi âm</div>
                  <div className="rec-timers">
                    <div className="rec-elapsed hidden" id="rec-elapsed">
                      <i className="fas fa-circle" style={{ fontSize: 7, color: '#e53935', verticalAlign: 2 }} />
                      {' '}<span id="rec-elapsed-time">0:00</span>
                    </div>
                    <div className="p2-countdown hidden" id="p2-speak-countdown">
                      <i className="fas fa-hourglass-half" /> <span id="p2-speak-time">3:00</span> còn lại
                    </div>
                  </div>
                  <button type="button" className="btn-playback-recording hidden" id="btn-playback-recording" onClick={() => E.playbackRecording()} title="Nghe lại bài ghi âm của bạn">
                    <i className="fas fa-play" /> Nghe lại bản ghi âm
                  </button>
                </div>
              </div>
              <div className="transcript-interim" id="transcript-interim" />
            </div>

            {/* editable / tb-locked / tb-result — setTranscriptView() */}
            <div className="transcript-box" id="transcript-box">
              <div className="transcript-box-header">
                <span className="box-label"><i className="fas fa-file-alt" /> Transcript</span>
                <span className="transcript-hint">Ẩn khi đang ghi âm — hiện lại kèm lỗi được đánh dấu sau khi AI chấm</span>
              </div>
              <div className="tb-locked-msg" id="tb-locked-msg">
                <i className="fas fa-microphone-lines" /> Transcript được ẩn trong lúc ghi âm — bấm &quot;Phân tích với Gemini AI&quot; để xem lại kèm lỗi được đánh dấu.
              </div>
              <textarea className="transcript-textarea" id="transcript-textarea"
                placeholder="Transcript sẽ hiện ở đây khi bạn nói... hoặc gõ thủ công." />
              <div className="transcript-display" id="transcript-display" />
              <div className="tb-scorepills" id="tb-scorepills" />
              <div className="transcript-footer">
                <button type="button" className="btn-clear" onClick={() => E.clearTranscript()}><i className="fas fa-trash-alt" /> Xóa</button>
                <button type="button" className="btn-analyze" id="btn-analyze" onClick={() => E.analyzeTranscript()}>
                  <i className="fas fa-robot" /> Phân tích với Gemini AI
                </button>
              </div>
            </div>

            <div className="feedback-section" id="feedback-section" style={{ display: 'none' }}>
              <div className="feedback-loading" id="feedback-loading">
                <div className="spinner" />
                <div className="sp-wave" aria-hidden="true"><span /><span /><span /><span /><span /></div>
                <p id="feedback-loading-text">Gemini AI đang phân tích câu trả lời của bạn...</p>
              </div>

              <div className="feedback-queued hidden" id="feedback-queued" role="status">
                <div className="feedback-queued-icon"><i className="fas fa-hourglass-half" /></div>
                <div>
                  <div className="feedback-queued-title">AI đang xử lý — điểm sẽ được gửi sau</div>
                  <div className="feedback-queued-text" id="feedback-queued-text">AI đang bận nên chưa chấm ngay được. Bài nói của bạn đã được lưu; khi chấm xong, điểm sẽ có trong mục <b>Lịch sử</b> và hộp thư. Bạn cứ luyện câu khác nhé!</div>
                </div>
              </div>

              <div className="feedback-error hidden" id="feedback-error">
                <div className="feedback-error-icon"><i className="fas fa-triangle-exclamation" /></div>
                <p className="feedback-error-text" id="feedback-error-text">Không thể phân tích. Vui lòng thử lại sau.</p>
                <button type="button" className="btn-primary" onClick={() => E.analyzeTranscript()}><i className="fas fa-redo" /> Thử lại</button>
              </div>

              <div id="feedback-results" style={{ display: 'none' }}>
                <div className="score-header"><i className="fas fa-chart-bar" /> Kết quả đánh giá</div>
                <div className="sph-saved-note" id="fb-saved-note" hidden>
                  <i className="fas fa-circle-check" />
                  <span>Đã lưu vào <b>Lịch sử</b> — lỗi của bài này cũng có trong <b>Sổ lỗi</b> để ôn lại.</span>
                  <button type="button" onClick={() => E.goHistory('screen-practice')}>Mở Lịch sử <i className="fas fa-arrow-right" /></button>
                </div>
                <div id="sp-result-lulu" />
                <div className="score-grid">
                  <div className="score-card score-overall">
                    <div className="score-label">Band tổng thể</div>
                    <div className="score-value" id="score-overall">—</div>
                    <div className="score-sub" id="score-overall-note" style={{ display: 'none' }}>tạm tính (chưa chấm phát âm)</div>
                  </div>
                  {[
                    ['fluency', 'Fluency & Coherence', 'Lưu loát & mạch lạc'],
                    ['vocabulary', 'Lexical Resource', 'Từ vựng'],
                    ['grammar', 'Grammatical Range', 'Ngữ pháp'],
                    ['pronunciation', 'Pronunciation', 'Phát âm'],
                  ].map(([k, label, sub]) => (
                    <div className="score-card" key={k}>
                      <div className="score-label">{label}</div>
                      <div className="score-value" id={`score-${k}`}>—</div>
                      <div className="score-sub">{sub}</div>
                    </div>
                  ))}
                </div>
                <div id="fb-compare-note" style={{ display: 'none' }} />

                <div id="fb-pron-note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: 'var(--text2,#555)', background: 'var(--surface2,#f9fafb)', borderRadius: 10, padding: '10px 14px', marginTop: 10 }}>
                  <i className="fas fa-circle-info" id="fb-pron-note-icon" style={{ marginTop: 2, flexShrink: 0 }} />
                  <span id="fb-pron-note-text">Điểm Pronunciation được AI ước tính dựa trên văn bản chuyển giọng nói (từ nối, ngập ngừng, lựa chọn từ), không phân tích trực tiếp âm thanh phát âm của bạn. Coi đây là tham khảo, không thay thế đánh giá phát âm từ giáo viên.</span>
                </div>

                <div id="fb-criteria" />

                <div className="fb-card fb-card-focus" id="fb-focus-card">
                  <div className="fb-card-title"><i className="fas fa-bullseye" /> Trọng tâm hôm nay</div>
                  <p id="fb-focus-text" className="fb-card-text" />
                </div>

                <div className="fb-card" id="fb-overall-card">
                  <div className="fb-card-title"><i className="fas fa-comment-alt" /> Nhận xét tổng thể</div>
                  <p id="fb-overall-text" className="fb-card-text" />
                </div>

                <div className="fb-card fb-card-green" id="fb-improve-card">
                  <div className="fb-card-title fb-card-title-row">
                    <span><i className="fas fa-check-circle" /> Cải thiện câu trả lời</span>
                    <button type="button" className="q-sample-btn" id="btn-improve-answer" onClick={() => E.showImprovedAnswer()} title="Xem câu trả lời của bạn ở trình độ Band 7-8">
                      <i className="fas fa-magic" /> Xem bản Band 7-8
                    </button>
                  </div>
                  <div id="fb-improve-text" className="fb-card-text" style={{ display: 'none' }} />
                </div>

                <div className="fb-card fb-card-blue" id="fb-strengths-card">
                  <div className="fb-card-title"><i className="fas fa-star" /> Điểm mạnh</div>
                  <ul id="fb-strengths-list" className="fb-list" />
                </div>

                <div className="fb-card fb-card-red" id="fb-errors-card">
                  <div className="fb-card-title"><i className="fas fa-times-circle" /> Lỗi cần sửa</div>
                  <div id="fb-errors-list" />
                </div>

                <div className="fb-card fb-card-green" id="fb-vocab-card">
                  <div className="fb-card-title"><i className="fas fa-arrow-up" /> Nâng cấp từ vựng</div>
                  <div id="fb-vocab-list" />
                </div>

                <div className="fb-card fb-card-yellow" id="fb-improvements-card">
                  <div className="fb-card-title"><i className="fas fa-lightbulb" /> Gợi ý cải thiện</div>
                  <ul id="fb-improvements-list" className="fb-list" />
                </div>
              </div>
            </div>

            <div className="practice-actions">
              <button type="button" className="btn-secondary" onClick={() => E.retryQuestion()}><i className="fas fa-redo" /> Thử lại</button>
              <button type="button" className="btn-primary" onClick={() => E.nextQuestion()}>Câu tiếp theo <i className="fas fa-arrow-right" /></button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SequentialScreen() {
  return (
    <div id="screen-sequential" className="screen">
      <div className="sp-topbar">
        <button type="button" className="sp-topbar-back" onClick={() => E.confirmExitSequential()}><i className="fas fa-times" /> Thoát</button>
        <span className="sp-topbar-title" id="seq-header-title">PART 1</span>
        <span className="seq-progress" id="seq-progress">1/5</span>
      </div>

      <div className="seq-body" id="seq-body">
        <p className="seq-hint">*Trả lời câu hỏi, sau đó nhấn nút &quot;Ghi nhận câu trả lời&quot; bên dưới để sang câu tiếp theo.</p>

        <div className="question-card" id="seq-question-card">
          <div className="q-meta">
            <span className="q-part-badge" id="seq-q-part-badge">Part 1</span>
            <span className="q-topic-badge" id="seq-q-topic-badge" />
          </div>
          <div className="q-text seq-question-text" id="seq-q-text" style={{ display: 'none' }} />
          <div className="q-cue" id="seq-q-cue" style={{ display: 'none' }} />
        </div>

        <div id="seq-p2-prep" className="p2-prep" style={{ display: 'none' }}>
          <div className="p2-prep-phase"><i className="fas fa-book-open" /> Thời gian chuẩn bị (Part 2)</div>
          <div className="p2-prep-clock" id="seq-p2-prep-clock">1:00</div>
          <div className="p2-prep-hint">Đọc cue card và lập dàn ý trước khi nói</div>
          <button type="button" className="p2-prep-skip" onClick={() => E.skipSeqPrep()}>
            Bỏ qua — Bắt đầu nói ngay <i className="fas fa-arrow-right" />
          </button>
        </div>

        <div className="seq-actions-row">
          <button type="button" className="btn-secondary" onClick={() => E.replaySeqQuestion()}><i className="fas fa-volume-up" /> Nghe lại</button>
          <button type="button" className="btn-secondary" onClick={() => E.toggleSeqQuestionText()}><i className="fas fa-eye" id="seq-toggle-icon" /> <span id="seq-toggle-label">Hiện câu hỏi</span></button>
        </div>

        <div className="seq-silence-hint hidden" id="seq-silence-hint">
          <i className="fas fa-clock" /> Chưa nói gì, qua câu mới sau <span id="seq-silence-count">6</span>s
        </div>

        <div className="record-section">
          <div className="record-area">
            <div className="btn-record" id="seq-rec-indicator" onClick={() => E.onSeqRecIndicatorClick()} role="button" tabIndex={0} title="Bấm để dừng ghi âm và ghi nhận câu trả lời"
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); E.onSeqRecIndicatorClick(); } }}>
              <span className="rec-ring" id="seq-rec-ring" />
              <i className="fas fa-microphone rec-mic" id="seq-rec-icon" />
            </div>
            <div className="rec-info">
              <div className="rec-status" id="seq-rec-status">Đang chuẩn bị...</div>
              <div className="rec-timers">
                <div className="rec-elapsed hidden" id="seq-rec-elapsed">
                  <i className="fas fa-circle" style={{ fontSize: 7, color: '#e53935', verticalAlign: 2 }} />
                  {' '}<span id="seq-rec-elapsed-time">0:00</span>
                </div>
                <div className="p2-countdown hidden" id="seq-p2-speak-countdown">
                  <i className="fas fa-hourglass-half" /> <span id="seq-p2-speak-time">3:00</span> còn lại
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="seq-confirm-row">
          <button type="button" className="btn-primary" id="seq-btn-confirm" onClick={() => E.confirmSeqAnswer()}>
            <i className="fas fa-check" /> Ghi nhận câu trả lời
          </button>
        </div>
      </div>

      <div className="seq-results feedback-section" id="seq-results" style={{ display: 'none' }}>
        <div className="feedback-loading" id="seq-feedback-loading">
          <div className="spinner" />
          <p id="seq-feedback-loading-text">Gemini AI đang phân tích cả buổi luyện tập...</p>
        </div>
        <div id="seq-feedback-body" style={{ display: 'none' }} />
        <div className="seq-results-actions" id="seq-results-actions" style={{ display: 'none' }}>
          <button type="button" className="btn-secondary" onClick={() => E.exitSequentialSession()}>Về danh sách câu hỏi</button>
          <button type="button" className="btn-primary" onClick={() => { E.exitSequentialSession(); E.goHistory(); }}><i className="fas fa-clock-rotate-left" /> Xem trong Lịch sử</button>
        </div>
      </div>
    </div>
  );
}

function MaterialsScreen() {
  return (
    <div id="screen-materials" className="screen">
      <div className="sp-page-header">
        <div className="sp-page-header-inner">
          <h2 className="sp-page-header-title">📚 Tài liệu Speaking</h2>
          <button type="button" className="btn-secondary" onClick={() => E.goHome()}><i className="fas fa-arrow-left" /> Quay lại</button>
        </div>
      </div>
      <div className="pv-layout sp-mat-layout">
        <div className="pv-sidebar">
          <div className="pv-sidebar-filter">
            <div className="pv-filter-title">Quý</div>
            <div className="pv-chip-group" id="quarter-chips">
              <span className="pv-chip active" data-quarter="all" onClick={(e) => E.setQuarterFilter('all', e.currentTarget)}>Tất cả</span>
            </div>
            <div className="pv-filter-title">Chủ đề</div>
            <div className="pv-chip-group" id="topic-chips">
              <span className="pv-chip active" data-topic="all" onClick={(e) => E.setTopicFilter('all', e.currentTarget)}>Tất cả</span>
            </div>
          </div>
          <div className="pv-doc-list" id="materials-list"><div className="spinner" /></div>
        </div>

        <div className="pv-viewer" id="materials-right">
          <button type="button" className="pv-back-btn" id="pdf-back-btn" onClick={() => E.closeMobilePdf()}>
            <i className="fas fa-arrow-left" /> Quay lại danh sách
          </button>
          <div className="pv-placeholder" id="pdf-placeholder">
            <div className="pv-placeholder-icon">📄</div>
            <p>Chọn tài liệu để xem</p>
          </div>
          <div className="pv-box" id="sp-viewer-wrap" style={{ display: 'none' }}>
            <div className="pv-toolbar">
              <span className="pv-toolbar-title" id="sp-viewer-title" />
              <div className="pv-toolbar-actions">
                <a className="pv-btn-action" id="sp-newtab-btn" href="#" target="_blank" rel="noopener noreferrer"><i className="fas fa-external-link-alt" /> Mở tab mới</a>
                <a className="pv-btn-action" id="sp-download-btn" href="#" target="_blank" rel="noopener noreferrer"><i className="fas fa-download" /> Tải về PDF</a>
              </div>
            </div>
            <iframe className="pv-frame" id="pdf-frame" title="Tài liệu Speaking" allowFullScreen />
          </div>
        </div>
      </div>
    </div>
  );
}

function TipsScreen() {
  return (
    <div id="screen-speaking-tips" className="screen">
      <div className="sp-page-header">
        <div className="sp-page-header-inner">
          <h2 className="sp-page-header-title">💡 Speaking Tips</h2>
          <button type="button" className="btn-secondary" onClick={() => E.goHome()}><i className="fas fa-arrow-left" /> Quay lại</button>
        </div>
      </div>
      <div className="sst-layout">
        <aside className="sst-sidebar" id="sst-sidebar"><div className="sst-cat-list" id="sst-cat-list" /></aside>
        <div className="sst-main">
          <div id="sst-main-content">
            <div className="sst-loading"><div className="sst-loading-icon"><i className="fas fa-spinner fa-spin" /></div>Đang tải...</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Modals() {
  return (
    <>
      <div className="modal-overlay" id="history-modal">
        <div className="sp-modal" role="dialog" aria-modal="true" aria-labelledby="history-modal-title">
          <div className="sp-modal-header">
            <h3 id="history-modal-title">Chi tiết bài luyện</h3>
            <button type="button" className="sp-modal-close" onClick={() => E.closeHistoryModal()} aria-label="Đóng"><i className="fas fa-times" /></button>
          </div>
          <div className="sp-modal-body" id="history-modal-body"><div className="spinner" /></div>
          <div className="sp-modal-footer">
            <button type="button" className="btn-primary" id="history-modal-practice" hidden onClick={() => E.practiceFromHistoryModal()}>
              <i className="fas fa-microphone" /> Luyện lại câu này
            </button>
            <button type="button" className="btn-secondary" onClick={() => E.closeHistoryModal()}>Đóng</button>
          </div>
        </div>
      </div>

      <div className="modal-overlay" id="seq-preview-modal">
        <div className="sp-modal" role="dialog" aria-modal="true" aria-labelledby="seq-preview-title">
          <div className="sp-modal-header">
            <h3 id="seq-preview-title">Luyện Part 1</h3>
            <button type="button" className="sp-modal-close" onClick={() => E.closeSeqPreviewModal()} aria-label="Đóng"><i className="fas fa-times" /></button>
          </div>
          <div className="sp-modal-body">
            <div className="ev-box ev-box-modal" data-voice-picker="closed" hidden />
            <div className="seq-preview-list" id="seq-preview-list" />
          </div>
          <div className="sp-modal-footer">
            <button type="button" className="btn-secondary" onClick={() => E.closeSeqPreviewModal()}>Thoát</button>
            <button type="button" className="btn-primary" onClick={() => E.confirmStartFromPreview()}>Bắt Đầu</button>
          </div>
        </div>
      </div>
    </>
  );
}

function Screens() {
  return (
    <>
      <UpgradeScreen />
      <HomeScreen />
      <PracticeScreen />
      <SequentialScreen />
      <div id="screen-history" className="screen"><HistoryScreen /></div>
      <MaterialsScreen />
      <TipsScreen />
      <Modals />
    </>
  );
}

export default memo(Screens);
