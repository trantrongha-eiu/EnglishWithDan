// One-shot API reads started when a route opens, while its chunk, CSS and
// old-page scripts are still loading — the page's first list then needs no
// round trip of its own. The page takes a read once; one that is missing,
// older than FRESH_MS or failed falls back to the page's own fetch.
import { apiFetch } from './api';

const FRESH_MS = 20000;
const reads = new Map(); // API path → { at, p }

export function prefetch(path) {
  const hit = reads.get(path);
  if (hit && Date.now() - hit.at < FRESH_MS) return;
  if (!localStorage.getItem('token')) return; // the page sends them to login
  const p = apiFetch(path);
  p.catch(() => {}); // the taker sees it (and falls back)
  reads.set(path, { at: Date.now(), p });
}

// The page answered from its own copy, or its copy went out of date (a test
// was just submitted): a read started before then must never be used.
export function dropPrefetched(path) {
  reads.delete(path);
}

export function takePrefetched(path, fallback) {
  const hit = reads.get(path);
  reads.delete(path);
  if (!hit || Date.now() - hit.at > FRESH_MS) return fallback();
  return hit.p.catch(() => fallback());
}
