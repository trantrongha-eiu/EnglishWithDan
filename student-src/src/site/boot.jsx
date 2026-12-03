import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import Hydrated from './components/Hydrated';

// A public page: its HTML was rendered at build time (scripts/prerender-site.mjs),
// React takes it over in place.
export function boot(Page) {
  hydrateRoot(document.getElementById('root'), <StrictMode><Hydrated><Page /></Hydrated></StrictMode>);
}
