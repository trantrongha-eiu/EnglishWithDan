import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/api';

// GET once per mount (the child view is keyed by the child, so a switch
// starts over and a late answer for the previous child is dropped).
export function useLoad(path) {
  const [state, setState] = useState({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    apiFetch(path)
      .then((data) => { if (alive) setState({ status: 'ok', data }); })
      .catch(() => { if (alive) setState({ status: 'error' }); });
    return () => { alive = false; };
  }, [path]);
  return state;
}

export function scrollToId(id) {
  const el = id && document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return !!el;
}
