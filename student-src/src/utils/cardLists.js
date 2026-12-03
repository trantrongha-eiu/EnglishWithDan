// Bài lẻ card lists (Reading passages, Listening sections), kept for the
// whole app session, one entry per tab:
//  - a tab opened again shows its cards at once and refreshes behind them;
//  - a tab not loaded yet asks for its first page alone (?limit=) next to
//    the whole list, so page 1 shows before the rest is in;
//  - once the open tab shows, the other tabs' first pages load in idle time,
//    so switching tab shows page 1 straight away.
import { useEffect, useState } from 'react';
import { apiFetch } from './api';

const STALE_MS = 60000; // search refetches a tab older than this (server caches a minute too)
const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 300));

// url(key, limit?) → API path; itemsKey: 'passages' | 'sections'
export function createCardLists({ url, itemsKey, keys, pageSize }) {
  const full = {};       // key → { items, doneMap, total, at }
  const first = {};      // key → { items, doneMap, total, at } — page 1 only
  const fullLoads = {};  // key → in-flight whole-list request
  const firstLoads = {}; // key → in-flight page-1 request

  const read = (r) => {
    if (r && r.success === false) throw new Error(r.message || 'Lỗi tải danh sách');
    const items = r[itemsKey] || [];
    return { items, doneMap: r.doneMap || {}, total: r.total ?? items.length, at: Date.now() };
  };

  function loadFull(key) {
    if (!fullLoads[key]) {
      // Not kept on failure: the next visit / keystroke retries.
      fullLoads[key] = apiFetch(url(key)).then(read)
        .then((d) => { full[key] = d; return d; })
        .finally(() => { delete fullLoads[key]; });
    }
    return fullLoads[key];
  }

  function loadFirst(key) {
    if (first[key]) return Promise.resolve(first[key]);
    if (!firstLoads[key]) {
      firstLoads[key] = apiFetch(url(key, pageSize)).then(read)
        .then((d) => { first[key] = d; return d; })
        .finally(() => { delete firstLoads[key]; });
    }
    return firstLoads[key];
  }

  const noop = () => {};

  // Started before the list screen is up (route boot): the hook picks the
  // in-flight requests up.
  function prime(key) {
    if (!full[key]) loadFirst(key).catch(noop);
    loadFull(key).catch(noop);
  }

  // Page 1 of every other tab, quietly — once per tab per session.
  function warmOthers(openKey) {
    idle(() => keys.forEach((k) => {
      if (String(k) !== String(openKey) && !full[k] && !first[k]) loadFirst(k).catch(noop);
    }));
  }

  // Every tab whole (search looks through all of them); returns when all are in.
  function loadAll(searchKeys) {
    return Promise.all(searchKeys.filter((k) => !full[k] || Date.now() - full[k].at > STALE_MS)
      .map((k) => loadFull(k).catch((e) => console.warn('[bài lẻ search] list failed', k, e))));
  }

  // { status: 'loading' | 'preview' | 'ok' | 'error', items, doneMap, total, message }
  // preview = page 1 only (total = whole tab). Keyed by visit: a new
  // visit/tab always refetches (after a practice the done ribbons change).
  function useList(key, visit) {
    const [res, setRes] = useState({ visit: -1 });
    useEffect(() => {
      if (!visit) return undefined;
      let alive = true;
      let shown = '';
      const show = (status, d) => {
        if (!alive) return;
        if (!shown) warmOthers(key);
        shown = status;
        setRes({ visit, key, status, ...d });
      };
      if (full[key]) show('ok', full[key]);
      else if (first[key]) show('preview', first[key]);
      const whole = loadFull(key);
      if (!shown) loadFirst(key).then((d) => { if (shown !== 'ok') show('preview', d); }, noop);
      whole.then((d) => show('ok', d), (e) => {
        // A refresh that fails keeps the whole list already shown
        if (alive && shown !== 'ok') { shown = 'error'; setRes({ visit, key, status: 'error', message: e?.message || '' }); }
      });
      return () => { alive = false; };
    }, [key, visit]);
    return res.visit === visit && res.key === key ? res : { status: 'loading' };
  }

  return { full, prime, loadAll, useList };
}

// The preview (page 1 only) can stand in for the list only on its own page 1
// with nothing filtering it.
export function previewUsable(list, { page, status, search, typeFiltered }) {
  return list.status === 'preview' && page === 1 && status === 'all' && !search && !typeFiltered;
}

// Covers of the first cards on screen load first, the rest lazily.
export const coverPriority = (index) => (index < 5 ? { loading: 'eager', fetchPriority: 'high' } : { loading: 'lazy' });
