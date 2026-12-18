import { useLayoutEffect, useRef } from 'react';

// A ref that always holds the latest `value` (typically a loader function
// declared in the component body). An effect can call `ref.current()` and
// list only what should RE-RUN it (e.g. [cls._id]) — not the loader itself,
// which is a new function every render and would re-fetch on every render.
// Updated in a layout effect (react-hooks: no ref writes during render), which
// runs before any useEffect of the same commit, so the effect sees this
// render's function.
export function useLatest(value) {
  const ref = useRef(value);
  useLayoutEffect(() => { ref.current = value; });
  return ref;
}
