// Reading — /app/reading (was reading.html; ?legacy=1 keeps the old page).
// Same URLs as before: ?mode=full|single|tips, &category=, ?testId=,
// ?passageId=, ?review=, ?practiceReview=, ?mock=&skill=reading, &exam=,
// &parts=, &lock=, &returnTo=.
// The list screen is React (reading/ListScreen.jsx); the exam / review /
// practice screens run on reading/engine.js — reading-v2.js ported as a
// module, DOM-driven as before (passage + question panels hold highlight
// spans and innerHTML React must not own).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker, useLocation, useNavigationType } from 'react-router-dom';
import { loadScripts } from '../utils/legacyScripts';
import * as E from './reading/engine';
import ListScreen from './reading/ListScreen';
import Screens from './reading/Screens';

// The old page's script tags (order kept: later ones read earlier globals)
const SCRIPTS = [
  'shared/route-params', 'shared/course-return', 'shared/highlight-store', 'shared/question-notes',
  'shared/attempt-history', 'shared/review-inline', 'shared/proctor-capture', 'shared/proctor-engine',
  'shared/mock-test', 'shared/exam-mode-select', 'shared/synonym-prompt', 'shared/series-nav',
  'shared/cd-footer', 'shared/qtype-filter', 'reading-tips', 'shared/tips-practice-shell', 'reading-tips-practice',
];

export default function Reading() {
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
  return <ReadingRoutes />;
}

// The engine moves between its own screens with history.pushState, which the
// router never sees; Back/Forward over those (POP) is the engine's popstate
// handler. A router navigation to /app/reading?… (menu Full đề → Bài lẻ, a
// link) is a fresh page load in the old site: a new ReadingPage.
function ReadingRoutes() {
  const loc = useLocation();
  const navType = useNavigationType();
  const [gen, setGen] = useState({ key: loc.key, n: 0 });
  let n = gen.n;
  if (gen.key !== loc.key) {
    n = navType === 'POP' ? gen.n : gen.n + 1;
    setGen({ key: loc.key, n });
  }
  return <ReadingPage key={n} />;
}

function ReadingPage() {
  useEffect(() => {
    document.body.classList.add('rd-app');
    E.mount();
    // The old page's first-visit tour — not when opened straight onto a test
    if (!window.RouteParams?.openedOnItem?.()) window.EWSTour?.autoStart?.('reading.html');
    return () => { E.unmount(); document.body.classList.remove('rd-app'); };
  }, []);

  // A menu link / Back to another app page mid-test asks first (the old
  // page had the browser's "Rời trang?" for this), and so does a menu link
  // to Reading itself (Full đề / Bài lẻ). Back/Forward between the engine's
  // own screens (?testId= → ?mode=full …) is the engine's and never blocked.
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b, historyAction }) =>
    (a.pathname !== b.pathname || historyAction !== 'POP') && E.isLive());

  return (
    <div id="pageBody" className="rd-page">
      <div id="screen-list" className="screen active">
        <ListScreen />
      </div>
      <Screens />
      {blocker.state === 'blocked' && createPortal(
        <div className="modal-overlay" style={{ zIndex: 10000 }}>
          <div className="modal-box modal-sm">
            <h3>Rời bài đang làm?</h3>
            <p>Đáp án đã làm được <strong>lưu lại</strong>. Mở lại Reading và bấm <strong>Tiếp tục</strong> để làm tiếp từ chỗ đã dừng.</p>
            <div className="modal-actions">
              <button className="btn-ghost" onClick={() => blocker.reset()}>Ở lại làm bài</button>
              <button className="btn-danger" onClick={() => { E.leave(); blocker.proceed(); }}>Rời trang</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
