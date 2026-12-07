// Speaking — /app/speaking (was speaking.html; ?legacy=1 keeps the old page).
// Same URLs as before: ?tab=practice[&part=&topic=&questionId=], ?questionId=,
// ?topicSet=, ?tab=history[&view=errors&attempt=], ?tab=materials,
// ?tab=speaking-tips[&tip=], ?tab=fullmock, ?mock=&skill=speaking.
// Every screen runs on speaking/engine.js — speaking.js ported as a module,
// DOM-driven as before — over speaking.html's markup (speaking/Screens.jsx);
// History, Sổ lỗi and "Bài gần đây" are React (speaking/History.jsx).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker, useLocation, useNavigationType } from 'react-router-dom';
import { loadScripts } from '../utils/legacyScripts';
import * as E from './speaking/engine';
import { historyStore } from './speaking/historyStore';
import Screens from './speaking/Screens';

// The old page's script tags the app doesn't load already (order kept:
// later ones read earlier globals)
const SCRIPTS = [
  'shared/proctor-capture', 'shared/proctor-engine', 'shared/mock-test', 'speaking-audio-store',
  'speaking-criteria', 'speaking-session-review', 'shared/route-params', 'shared/speech-marks',
];

export default function Speaking() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    loadScripts(SCRIPTS)
      .then(() => { if (alive) setReady(true); })
      .catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, []);
  if (error) {
    return (
      <div className="route-loading">
        {error} — <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Tải lại trang</button>
      </div>
    );
  }
  if (!ready) return <div className="route-loading">Đang tải…</div>;
  return <SpeakingRoutes />;
}

// The engine moves between its own screens with history.pushState, which the
// router never sees; Back/Forward over those (POP) is the engine's popstate
// handler. A router navigation to /app/speaking?… (menu Tài liệu / Tips, a
// homework link) is a fresh page load in the old site: a new SpeakingPage.
function SpeakingRoutes() {
  const loc = useLocation();
  const navType = useNavigationType();
  const [gen, setGen] = useState({ key: loc.key, n: 0 });
  let n = gen.n;
  if (gen.key !== loc.key) {
    n = navType === 'POP' ? gen.n : gen.n + 1;
    setGen({ key: loc.key, n });
  }
  return <SpeakingPage key={n} />;
}

function SpeakingPage() {
  useEffect(() => {
    document.body.classList.add('sp-app');
    historyStore.reset();
    E.mount();
    if (!window.RouteParams?.openedOnItem?.()) window.EWSTour?.autoStart?.('speaking.html');
    return () => { E.unmount(); document.body.classList.remove('sp-app'); };
  }, []);

  // A menu link / Back to another app page mid-answer or mid-run asks first
  // (the old page lost the recording without a word). Back/Forward between
  // the engine's own screens is the engine's and never blocked here.
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b, historyAction }) =>
    (a.pathname !== b.pathname || historyAction !== 'POP') && E.isLive());

  return (
    <div id="pageBody" className="sp-page">
      <Screens />
      {blocker.state === 'blocked' && createPortal(
        <div className="modal-overlay open sp-leave-overlay" style={{ zIndex: 10000 }}>
          <div className="sp-modal" style={{ maxWidth: 440 }} role="dialog" aria-modal="true" aria-labelledby="sp-leave-title">
            <div className="sp-modal-header">
              <h3 id="sp-leave-title">Rời bài đang nói?</h3>
            </div>
            <div className="sp-modal-body">
              <p className="sp-leave-text">Câu trả lời đang ghi âm / chưa chấm sẽ <strong>không được lưu</strong>. Các bài đã chấm xong vẫn nằm trong <strong>Lịch sử</strong>.</p>
            </div>
            <div className="sp-modal-footer">
              <button type="button" className="btn-secondary" onClick={() => blocker.reset()}>Ở lại</button>
              <button type="button" className="btn-primary" onClick={() => { E.leave(); blocker.proceed(); }}>Rời trang</button>
            </div>
          </div>
        </div>,
        document.fullscreenElement || document.body, // fullscreen paints only its own subtree
      )}
    </div>
  );
}
