import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import BanQuyen from './pages/BanQuyen';
import NotFound from './pages/NotFound';

// Build-time render of the public pages (scripts/prerender-site.mjs).
// Keys = student-src/site/<key>.html; out = the file written in frontend/.
export const PAGES = {
  privacy: { Page: Privacy, out: 'privacy.html' },
  terms: { Page: Terms, out: 'terms.html' },
  'ban-quyen': { Page: BanQuyen, out: 'ban-quyen.html' },
  404: { Page: NotFound, out: '404.html' },
};

export function render(key) {
  const { Page } = PAGES[key];
  return renderToString(<StrictMode><Page /></StrictMode>);
}
