import { useEffect } from 'react';

// Marks the page as taken over (e2e waits for it before clicking), then
// runs the classic scripts that rewrite page text and so must not start
// before React has matched the prerendered HTML: a template lists them as
// <script type="text/x-after-hydrate" src="…"> (js/shared/i18n.js).
export default function Hydrated({ children }) {
  useEffect(() => {
    if (document.documentElement.dataset.hydrated) return;
    document.documentElement.dataset.hydrated = '1';
    document.querySelectorAll('script[type="text/x-after-hydrate"]').forEach((s) => {
      const run = document.createElement('script');
      run.src = s.src;
      run.async = false; // in order
      s.replaceWith(run);
    });
  }, []);
  return children;
}
