/* global __PAGE_CSS__ */
import { useEffect, useState } from 'react';
import { loadScripts } from '../utils/legacyScripts';

// Some pages keep the stylesheets of their old static version, and those are
// written for a page of their own (inbox.css restyles .btn and body). They are
// linked only while the route is open, so they can't touch the other routes.
const links = new Map(); // href → { el, users, ready }

function acquire(href) {
  let entry = links.get(href);
  if (!entry) {
    const el = document.createElement('link');
    el.rel = 'stylesheet';
    el.href = href;
    // A stylesheet that fails must not hold the page back
    const ready = new Promise((resolve) => {
      el.addEventListener('load', resolve, { once: true });
      el.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 5000);
    });
    document.head.appendChild(el);
    entry = { el, users: 0, ready };
    links.set(href, entry);
  }
  entry.users += 1;
  return entry;
}

function release(href) {
  const entry = links.get(href);
  if (!entry) return;
  entry.users -= 1;
  if (entry.users > 0) return;
  entry.el.remove();
  links.delete(href);
}

// preload: started next to the stylesheets (the page's chunk, scripts and
// first API reads), so none of it waits for the CSS.
// js: classic scripts only this route needs (PAGE_JS names, e.g.
// 'shared/t1-chart'): loaded with the stylesheets instead of on every page of
// the app; the route renders once both are in. A script that fails to load
// does not hold the page back: its window global is simply missing, which the
// pages already allow for.
export default function PageCss({ names, js, preload, children }) {
  const key = names.join(',') + '|' + (js || []).join(',');
  const [readyKey, setReadyKey] = useState(null);

  useEffect(() => {
    preload?.();
  }, [preload]);

  useEffect(() => {
    let alive = true;
    const [cssKey, jsKey] = key.split('|');
    const hrefs = cssKey.split(',').filter(Boolean).map((n) => __PAGE_CSS__[n]);
    const scripts = jsKey ? loadScripts(jsKey.split(',')).catch((e) => console.warn('[PageCss]', e.message)) : null;
    Promise.all([...hrefs.map((h) => acquire(h).ready), scripts]).then(() => { if (alive) setReadyKey(key); });
    return () => {
      alive = false;
      hrefs.forEach(release);
    };
  }, [key]);

  if (readyKey !== key) return <div className="route-loading">Đang tải…</div>;
  return children;
}
