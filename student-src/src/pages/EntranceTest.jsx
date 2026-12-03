import { Fragment, useEffect, useRef, useSyncExternalStore } from 'react';
import { entranceTest as ctl, SECTION_ICON, SECTION_LABEL, isLastSection, sectionOrderOf } from './entranceTest/controller';
import Landing from './entranceTest/Landing';
import Result from './entranceTest/Result';
import { Embed, Grammar, Listening, Speaking, Writing } from './entranceTest/Sections';

// 🚪 Test đầu vào — /test-dau-vao (built as /app/entrance-test.html; was
// entrance-test.html + js/entrance-test.js). A page of its own, outside the
// student app: visitors take it without an account (name + phone → guest
// session), and the proctored test must not run the logged-in shell (chat,
// dictionary lookup, battle invites, online tracker). The exam logic lives
// in entranceTest/controller.js; this renders its view.

function Progress({ attempt }) {
  const order = sectionOrderOf(attempt);
  const idx = order.indexOf(attempt.currentSection);
  return (
    <div id="et-progress" className="et-progress">
      {order.map((s, i) => (
        <Fragment key={s}>
          {i > 0 && <div className="et-progress-sep"></div>}
          <div className={`et-progress-step${i < idx ? ' done' : i === idx ? ' active' : ''}`}>
            <i className={`fas ${SECTION_ICON[s]}`}></i> {SECTION_LABEL[s]}
          </div>
        </Fragment>
      ))}
    </div>
  );
}

function SectionBody({ view }) {
  const { attempt } = view;
  const section = attempt.currentSection;
  const data = attempt.sections[section];
  // Keyed by attempt + section: a re-sync onto the same section keeps the
  // inputs, the Reading/Listening frame and the recording as they are.
  const key = `${view.attemptId}:${section}`;
  if (section === 'grammar') return <Grammar key={key} section={data} />;
  if (section === 'reading') return <Embed key={key} kind="reading" ready={view.embedReady} />;
  if (section === 'listening') return <Listening key={key} section={data} ready={view.embedReady} />;
  if (section === 'writing') return <Writing key={key} section={data} />;
  if (section === 'speaking') return <Speaking key={key} section={data} sp={view.sp} />;
  return null;
}

function Runner({ view }) {
  const { attempt } = view;
  const section = attempt.currentSection;
  const last = isLastSection(attempt, section);
  return (
    <div id="et-runner">
      <div className="et-runner-topbar">
        <div id="et-section-title"><i className={`fas ${SECTION_ICON[section]}`}></i> {SECTION_LABEL[section]}</div>
        <div id="et-timer" className={`${view.timer.warn ? 'et-timer-warn' : ''}${view.timer.danger ? ' et-timer-danger' : ''}`.trim() || undefined}>{view.timer.text}</div>
      </div>
      <Progress attempt={attempt} />
      <div className="et-card et-runner-card">
        <div id="et-section-body"><SectionBody view={view} /></div>
        <div className="et-submit-row">
          <button id="et-submit-btn" className="et-btn-primary" disabled={view.submitDisabled} onClick={() => ctl.confirmSubmitSection(section)}>
            {last ? <><i className="fas fa-flag-checkered"></i> Nộp bài &amp; hoàn thành</> : <><i className="fas fa-paper-plane"></i> Nộp phần này</>}
          </button>
        </div>
      </div>
    </div>
  );
}

function DoneModal({ open, guest }) {
  const danRef = useRef(null);
  useEffect(() => {
    if (open && danRef.current && window.Mascot && !danRef.current.querySelector('.dan-svg')) window.Mascot.mount(danRef.current, 'excited');
  }, [open]);
  return (
    <div id="et-done-modal" className={`modal-overlay${open ? '' : ' hidden'}`}>
      <div className="modal-box modal-sm" role="dialog" aria-modal="true" aria-labelledby="et-done-title">
        <div className="modal-body" style={{ textAlign: 'center', paddingTop: 28 }}>
          <div ref={danRef} data-dan="excited" style={{ fontSize: 44, marginBottom: 10, width: 96, marginLeft: 'auto', marginRight: 'auto' }}></div>
          <h3 id="et-done-title" style={{ marginBottom: 8 }}>Đã hoàn thành Test đầu vào!</h3>
          <p style={{ color: 'var(--text2)', fontSize: 14, margin: 0 }}>
            {guest ? (
              <span id="et-done-text">Bài làm của bạn đã được ghi nhận. Giáo viên sẽ <b>chấm và duyệt</b> toàn bộ kết quả
                rồi <b>liên hệ với bạn qua số điện thoại</b> đã đăng ký. Bạn cũng có thể mở lại trang này trên thiết bị này để xem kết quả khi đã được duyệt.</span>
            ) : (
              <span id="et-done-text">Bài làm của bạn đã được ghi nhận. Giáo viên sẽ <b>chấm và duyệt</b> toàn bộ kết quả —
                bạn sẽ nhận được thông báo trong hộp thư ngay khi có kết quả.</span>
            )}
          </p>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'center' }}>
          <button className="btn btn-primary" id="et-done-ok" onClick={ctl.closeDoneModal}>Đã hiểu</button>
        </div>
      </div>
    </div>
  );
}

export default function EntranceTest() {
  const view = useSyncExternalStore(ctl.subscribe, ctl.getView);
  useEffect(() => { ctl.boot(); }, []);
  return (
    <>
      <div className={`et-shell${view.wide ? ' et-shell-wide' : ''}`} inert={view.busy ? true : undefined}>
        {view.screen === 'landing' && <Landing view={view} />}
        {view.screen === 'runner' && view.attempt && <Runner view={view} />}
        {view.screen === 'result' && <Result result={view.result} />}
        <DoneModal open={view.doneModal} guest={view.guest} />
      </div>
      {/* Blocks the page while a section is being submitted */}
      <div id="et-submit-overlay" className={`et-submit-overlay${view.busy ? '' : ' hidden'}`} role="alertdialog" aria-modal="true"
        aria-live="assertive" aria-labelledby="et-submit-title">
        <div className="et-submit-box">
          <div className="et-spinner" aria-hidden="true"></div>
          <div className="et-submit-title" id="et-submit-title">{view.busy ? view.busy.title : 'Đang nộp bài…'}</div>
          <div className="et-submit-sub" id="et-submit-sub">{view.busy ? view.busy.sub : 'Vui lòng không tắt hoặc tải lại trang.'}</div>
        </div>
      </div>
    </>
  );
}
