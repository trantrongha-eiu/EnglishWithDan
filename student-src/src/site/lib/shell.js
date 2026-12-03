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
