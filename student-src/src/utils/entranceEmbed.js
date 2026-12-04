// Test đầu vào runs its Reading and Listening sections in an iframe of
// /app/reading?embed=entrance and /app/listening?embed=entrance (entrance
// test page: pages/entranceTest/Sections.jsx). The frame shows only the
// practice screen: no list, no vocab lock, no tour. The parent page keeps
// the timer, submit, autosave, proctoring and the Listening audio, and
// talks to the frame through window.parent.EntranceEmbedHost.
// The <html class="ews-embed"> that css/exam-embed.css keys on is set by
// an inline script in index.html, before anything renders.
export const IS_ENTRANCE_EMBED = (() => {
  try {
    return new URLSearchParams(window.location.search).get('embed') === 'entrance' && window.parent !== window;
  } catch { return false; }
})();

export function entranceEmbedHost() {
  if (!IS_ENTRANCE_EMBED) return null;
  try { return window.parent.EntranceEmbedHost || null; } catch { return null; }
}
