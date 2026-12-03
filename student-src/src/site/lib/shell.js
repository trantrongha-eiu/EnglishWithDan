// The public pages keep the site's classic shell scripts (theme.js,
// site-guard, visit-tracker); these call into them, and let any page part
// open the one consult form (components/ConsultModal.jsx).

export const toggleDark = () => window.toggleDark?.();

const consultListeners = new Set();
export function onConsult(fn) {
  consultListeners.add(fn);
  return () => consultListeners.delete(fn);
}
export function openConsult(course) {
  consultListeners.forEach((fn) => fn(course));
}

export const api = () => window.AuthService?.API || 'https://englishwithdan.onrender.com/api';

// <a href="#" …> that opens the consult form
export const consultLink = (e) => { e.preventDefault(); openConsult(); };

// A teacher/result photo that fails: a soft gradient instead (as before)
export function imgFallback(e) {
  e.currentTarget.style.background = 'linear-gradient(135deg,#dbeafe,#fce4e4)';
  e.currentTarget.removeAttribute('src');
}
