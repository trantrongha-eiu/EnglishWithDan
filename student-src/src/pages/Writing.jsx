// Writing — /app/writing (was writing.html; ?legacy=1 keeps the old page).
// Same URLs as before: ?taskType=1|2[&taskId=&exam=], ?view=exam|samples|
// writing-tips[&tip=], ?examId=[&exam=&lock=1], ?rewrite=, ?mock=&skill=writing.
// Every screen runs on writing/engine.js — writing.js ported as a module,
// DOM-driven as before — over writing.html's markup (writing/Screens.jsx).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker, useLocation, useNavigationType } from 'react-router-dom';
import { loadScripts } from '../utils/legacyScripts';
import * as E from './writing/engine';
import Screens from './writing/Screens';

// The old page's script tags the app doesn't load already (order kept:
// later ones read earlier globals)
const SCRIPTS = [
  'shared/phrase-lookup', 'shared/proctor-capture', 'shared/proctor-engine', 'shared/mock-test',
  'shared/route-params', 'shared/exam-mode-select', 'shared/analysis-format',
];

export default function Writing() {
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
  return <WritingRoutes />;
}

// The engine moves between its own screens with history.pushState, which the
// router never sees; Back/Forward over those (POP) is the engine's popstate
// handler. A router navigation to /app/writing?… (menu Full đề → Task 1, a
// link) is a fresh page load in the old site: a new WritingPage.
function WritingRoutes() {
  const loc = useLocation();
  const navType = useNavigationType();
  const [gen, setGen] = useState({ key: loc.key, n: 0 });
  let n = gen.n;
  if (gen.key !== loc.key) {
    n = navType === 'POP' ? gen.n : gen.n + 1;
    setGen({ key: loc.key, n });
  }
  return <WritingPage key={n} />;
}

function WritingPage() {
  useEffect(() => {
    document.body.classList.add('wr-app');
    E.mount();
    // The old page's first-visit tour — not when opened straight onto a task
    if (!window.RouteParams?.openedOnItem?.()) window.EWSTour?.autoStart?.('writing.html');
    // review-required-popup.js: the app's writing pages run its check themselves
    window.WritingRewriteReminder?.check?.();
    return () => { E.unmount(); document.body.classList.remove('wr-app'); };
  }, []);

  // A menu link / Back to another app page mid-essay asks first (the old
  // page had the browser's "Rời trang?" for this), and so does a menu link
  // to Writing itself (Full đề / Task 1 / Task 2). Back/Forward between the
  // engine's own screens is the engine's and never blocked.
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b, historyAction }) =>
    (a.pathname !== b.pathname || historyAction !== 'POP') && E.isLive());

  return (
    <div id="pageBody" className="wr-page">
      <Screens />
      {blocker.state === 'blocked' && createPortal(
        <div className="modal-overlay open" style={{ zIndex: 10000 }}>
          <div className="review-modal" style={{ maxWidth: 420 }}>
            <div className="review-modal-header">
              <h3>Rời bài đang viết?</h3>
            </div>
            <div className="review-modal-body" style={{ padding: 20 }}>
              <p className="wr-modal-text">Bài viết được <strong>lưu tự động</strong>. Mở lại Writing và bấm <strong>Tiếp tục</strong> để viết tiếp từ chỗ đã dừng.</p>
            </div>
            <div className="review-modal-footer">
              <button className="btn-secondary" onClick={() => blocker.reset()}>Ở lại viết bài</button>
              <button className="btn-primary" onClick={() => { E.leave(); blocker.proceed(); }}>Rời trang</button>
            </div>
          </div>
        </div>,
        document.fullscreenElement || document.body, // fullscreen paints only its own subtree
      )}
    </div>
  );
}
