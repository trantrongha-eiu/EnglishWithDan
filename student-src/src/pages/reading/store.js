// Shared state between the Reading engine (engine.js — exam, review and
// practice screens, still DOM-driven like the old reading-v2.js) and the
// React list screen. The engine writes, the list renders.
import { useSyncExternalStore } from 'react';

const INITIAL = {
  mode: 'full',            // list view: 'full' | 'lele' | 'tips'
  category: 'all',         // Bài lẻ tab
  practiceVisit: 0,        // bumps when the Bài lẻ view is (re)entered → fresh list
  tests: null,             // /reading/tests (null while loading)
  testsError: false,
  testsNonce: 0,           // bumps on each tests (re)load → page 1
  startingTestId: null,    // test card whose /start is in flight
  loadingPassageId: null,  // passage card being opened
  resume: null,            // unfinished full test (ews_reading_progress)
  practiceResume: null,    // unfinished passage (ews_reading_practice)
  pending: { count: 0, blocked: false, items: [], first: null },
};

let state = INITIAL;
const subs = new Set();

export const store = {
  get: () => state,
  set(patch) {
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
    subs.forEach((f) => f());
  },
  reset() { state = INITIAL; subs.forEach((f) => f()); },
  subscribe(f) { subs.add(f); return () => subs.delete(f); },
};

export function useReadingStore() {
  return useSyncExternalStore(store.subscribe, store.get);
}
