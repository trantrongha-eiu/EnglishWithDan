import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import BanQuyen from './pages/BanQuyen';
import NotFound from './pages/NotFound';
import About from './pages/About';
import Contact from './pages/Contact';
import Courses from './pages/Courses';
import TestCatalog from './pages/TestCatalog';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import AuthCallback from './pages/AuthCallback';
import { catalogHead } from './lib/testCatalogHead';

// Build-time render of the public pages (scripts/prerender-site.mjs).
// Keys = student-src/site/<key>.html; out = the file written in frontend/;
// slots: () => { name: html } for <!--name--> comments in the shell (head tags).
export const PAGES = {
  index: { Page: Home, out: 'index.html' },
  privacy: { Page: Privacy, out: 'privacy.html' },
  terms: { Page: Terms, out: 'terms.html' },
  'ban-quyen': { Page: BanQuyen, out: 'ban-quyen.html' },
  404: { Page: NotFound, out: '404.html' },
  about: { Page: About, out: 'about.html' },
  contact: { Page: Contact, out: 'contact.html' },
  courses: { Page: Courses, out: 'courses.html' },
  'de-thi-ielts': { Page: TestCatalog, out: 'de-thi-ielts.html', slots: catalogHead },
  login: { Page: Login, out: 'login.html' },
  register: { Page: Register, out: 'register.html' },
  // these two: their loading state; the browser draws the rest (boot.jsx mount)
  'verify-email': { Page: VerifyEmail, out: 'verify-email.html' },
  'auth-callback': { Page: AuthCallback, out: 'auth-callback.html' },
};

export function render(key) {
  const { Page } = PAGES[key];
  return renderToString(<StrictMode><Page /></StrictMode>);
}

export function slots(key) {
  return PAGES[key].slots?.() || {};
}
