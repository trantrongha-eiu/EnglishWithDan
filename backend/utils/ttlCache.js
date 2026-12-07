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



// Catalogue lists (Bài lẻ / Full đề cards) served stale-while-revalidate.
// Why: the prod Atlas cluster is on the free tier and gets throttled to
// ~90 KB/s once over its weekly transfer cap — a whole Bài lẻ list (~1 MB)
// then took 12+ s to read, and with a plain 60 s cache a student paid that
// wait every minute or so (2026-12-07: "20–30 s mới hiện bài").
// Now only the very first load waits. After `ttlMs` the cached value is
// still served at once, while in the background a tiny `signature()` query
// (count + last updatedAt — a few bytes) decides whether anything changed;
// only then is the list read again. Every `maxAgeMs` it is re-read anyway,
// for edits that skip updatedAt (raw-driver scripts). A failed refresh
// keeps the old value.
function createContentCache({ ttlMs = 60 * 1000, maxAgeMs = 30 * 60 * 1000, signature = null } = {}) {
  const store = new Map(); // key -> { value, at, loadedAt, sig, pending, refreshing }
  const off = process.env.NODE_ENV === 'test';
  const sigOf = async () => (signature ? signature() : null);

  async function loadInto(key, load) {
    const sig = await sigOf().catch(() => null); // taken first: an edit during load → reload next time
    const value = await load();
    const now = Date.now();
    store.set(key, { value, at: now, loadedAt: now, sig });
    return value;
  }

  async function refresh(key, entry, load) {
    if (signature && entry.sig != null && Date.now() - entry.loadedAt < maxAgeMs) {
      const sig = await sigOf();
      if (sig === entry.sig) { entry.at = Date.now(); return; }
    }
    await loadInto(key, load);
  }

  return {
    async get(key, load) {
      if (off) return load();
      const hit = store.get(key);
      if (!hit || hit.value === undefined) {
        if (hit && hit.pending) return hit.pending;
        const pending = loadInto(key, load).catch((err) => { store.delete(key); throw err; });
        store.set(key, { pending });
        return pending;
      }
      if (Date.now() - hit.at >= ttlMs && !hit.refreshing) {
        hit.refreshing = refresh(key, hit, load)
          .catch(() => { hit.at = Date.now(); }) // keep serving the old list, retry after ttl
          .finally(() => { hit.refreshing = null; });
      }
      return hit.value;
    },
    // Admin edits that must show at once
    clear() { store.clear(); },
  };
}

// count + newest updatedAt of each model's whole collection, as one string
function collectionSignature(...models) {
  return async () => {
    const parts = await Promise.all(models.map(async (M) => {
      const [r] = await M.aggregate([{ $group: { _id: null, n: { $sum: 1 }, u: { $max: '$updatedAt' } } }]);
      return r ? `${r.n}@${r.u ? new Date(r.u).getTime() : 0}` : '0';
    }));
    return parts.join('|');
  };
}
module.exports = { createTtlCache, createContentCache, collectionSignature };
