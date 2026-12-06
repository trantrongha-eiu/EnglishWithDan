import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';

// GET once per mount (the child view is keyed by the child, so a switch
// starts over and a late answer for the previous child is dropped).
// `retry()` asks again after a failure — the section's "Thử lại" button
// (a phone on a weak connection otherwise had to reload the whole page).
export function useLoad(path) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    apiFetch(path)
      .then((data) => { if (alive) setState({ status: 'ok', data }); })
      .catch(() => { if (alive) setState({ status: 'error' }); });
    return () => { alive = false; };
  }, [path, attempt]);
  const retry = useCallback(() => { setState({ status: 'loading' }); setAttempt((n) => n + 1); }, []);
  return { ...state, retry };
}

export function scrollToId(id) {
  const el = id && document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return !!el;
}
