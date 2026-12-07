// Listening — /app/listening (was listening.html; ?legacy=1 keeps the old
// page). ?embed=entrance is Test đầu vào's Listening frame (one section, from
// the parent page: utils/entranceEmbed.js). Same URLs as before: ?mode=full|single|tips, &part=, &tip=, ?testId=, ?sectionId=,
// ?gapfillId=, ?review=, ?practiceReview=, ?mock=&skill=listening, &exam=,
// &parts=, &lock=, &returnTo=.
// The list screen is React (listening/ListScreen.jsx); the exam / review /
// "Bài lẻ" / Gap-fill screens run on listening/engine.js — listening.js +
// listening-practice.js ported as a module, DOM-driven as before.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker, useLocation, useNavigationType } from 'react-router-dom';
import { loadScripts } from '../utils/legacyScripts';
import { IS_ENTRANCE_EMBED } from '../utils/entranceEmbed';
import * as E from './listening/engine';
import { SCRIPTS } from './listening/boot';
import ListScreen from './listening/ListScreen';
import Screens from './listening/Screens';

export default function Listening() {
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
  return <ListeningRoutes />;
}

// The engine moves between its own screens with history.pushState, which the
// router never sees; Back/Forward over those (POP) is the engine's popstate
// handler. A router navigation to /app/listening?… (menu Full đề → Bài lẻ, a
// link) is a fresh page load in the old site: a new ListeningPage.
function ListeningRoutes() {
  const loc = useLocation();
  const navType = useNavigationType();
  const [gen, setGen] = useState({ key: loc.key, n: 0 });
  let n = gen.n;
  if (gen.key !== loc.key) {
    n = navType === 'POP' ? gen.n : gen.n + 1;
    setGen({ key: loc.key, n });
  }
  return <ListeningPage key={n} />;
}

function ListeningPage() {
  useEffect(() => {
    document.body.classList.add('ls-app');
    E.mount();
    // The old page's first-visit tour — not when opened straight onto a test
    if (!IS_ENTRANCE_EMBED && !window.RouteParams?.openedOnItem?.()) window.EWSTour?.autoStart?.('listening.html');
    return () => { E.unmount(); document.body.classList.remove('ls-app'); };
  }, []);

  // A menu link / Back to another app page mid-test asks first (the old
  // page had the browser's "Rời trang?" for this), and so does a menu link
  // to Listening itself (Full đề / Bài lẻ). Back/Forward between the
  // engine's own screens (?testId= → ?mode=full …) is the engine's.
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b, historyAction }) =>
    (a.pathname !== b.pathname || historyAction !== 'POP') && E.isLive());

  return (
    <div className="ls-page">
      <div id="screen-list" className="screen active">
        {!IS_ENTRANCE_EMBED && <ListScreen />}
      </div>
      <Screens />
      {blocker.state === 'blocked' && createPortal(
        <div className="modal-overlay" style={{ zIndex: 10000 }}>
          <div className="modal-box modal-sm">
            <h3>Rời bài đang làm?</h3>
            {E.liveKind() === 'practice'
              ? <p>Bài luyện tập này chưa kiểm tra đáp án — rời trang thì đáp án đã chọn <strong>không được lưu</strong>.</p>
              : <p>Đáp án và vị trí audio được <strong>lưu lại</strong>. Mở lại Listening và bấm <strong>Tiếp tục làm</strong> để làm tiếp từ chỗ đã dừng.</p>}
            <div className="modal-actions">
              <button className="btn-ghost" onClick={() => blocker.reset()}>Ở lại làm bài</button>
              <button className="btn-danger" onClick={() => { E.leave(); blocker.proceed(); }}>Rời trang</button>
            </div>
          </div>
        </div>,
        document.fullscreenElement || document.body, // fullscreen paints only its own subtree
      )}
    </div>
  );
}
