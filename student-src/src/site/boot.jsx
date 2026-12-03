import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import Hydrated from './components/Hydrated';

// A public page: its HTML was rendered at build time (scripts/prerender-site.mjs),
// React takes it over in place.
export function boot(Page) {
  hydrateRoot(document.getElementById('root'), <StrictMode><Hydrated><Page /></Hydrated></StrictMode>);
}

// A page whose state comes from the URL (a sign-in or verification token):
// the build prints its loading state, React draws it afresh in its place.
export function mount(Page) {
  createRoot(document.getElementById('root')).render(<StrictMode><Hydrated><Page /></Hydrated></StrictMode>);
}
