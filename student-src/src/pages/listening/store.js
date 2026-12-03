// Shared state between the Listening engine (engine.js — exam, review,
// "Bài lẻ" practice and Gap-fill screens, still DOM-driven like the old
// listening.js) and the React list screen. The engine writes, the list renders.
import { useSyncExternalStore } from 'react';

const INITIAL = {
  mode: 'full',            // list view: 'full' | 'lele' | 'tips'
  part: 'all',             // Bài lẻ tab: 'all' | 1–4 | 'actual'
  practiceVisit: 0,        // bumps when the Bài lẻ list is (re)entered → fresh list
  tests: null,             // /listening/tests (null while loading)
  testsError: '',          // the old page's "Error loading tests: …" message
  testsNonce: 0,           // bumps on each tests (re)load → page 1
  loadingSectionId: null,  // section card whose practice is being opened
  gapfillLoadingId: null,  // section card whose Gap-fill is being opened
  resume: null,            // unfinished full test (ews_listening_progress)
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

export function useListeningStore() {
  return useSyncExternalStore(store.subscribe, store.get);
}
