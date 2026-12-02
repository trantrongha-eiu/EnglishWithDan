'use strict';

// Tiny in-process cache for catalogue reads that every student shares
// (the Bài lẻ lists). One in-flight load per key, so a burst of students
// opening the page triggers a single DB query. Values must not be mutated
// by callers. Each Render instance has its own copy — fine for data that
// may lag admin edits by `ttlMs`.
function createTtlCache(ttlMs) {
  const store = new Map(); // key -> { at, value?, pending? }
  // Tests seed content and list it again straight away.
  const off = process.env.NODE_ENV === 'test';
  return {
    async get(key, load) {
      if (off) return load();
      const hit = store.get(key);
      if (hit && hit.value !== undefined && Date.now() - hit.at < ttlMs) return hit.value;
      if (hit && hit.pending) return hit.pending;
      const pending = Promise.resolve().then(load).then(
        (value) => { store.set(key, { at: Date.now(), value }); return value; },
        (err) => { store.delete(key); throw err; },
      );
      store.set(key, { ...(hit || {}), pending });
      return pending;
    },
    clear() { store.clear(); },
  };
}

module.exports = { createTtlCache };
