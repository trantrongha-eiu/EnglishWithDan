'use strict';

// Request-scoped memo for CONTENT lookups (lessons, topics, templates…) that
// the homework completion checks repeat once per student: a teacher's class
// list used to re-read the same WT1Lesson / Task2Topic / SpeakingQuestion rows
// for every student × every assignment (2026-12-18: ~2,500 queries, 22 s for
// one 12-student class). Inside withRequestMemo(fn), memo(key, load) runs
// `load` once per key and hands every later caller the same promise; outside
// it (the student pages, crons) memo() just calls `load` — no caching, no
// change in behaviour.
//
// Only for reads that do not depend on the student and are not mutated by the
// caller (the shared result is handed to everyone). A rejected load is
// forgotten, so the next caller tries again.

const { AsyncLocalStorage } = require('async_hooks');

const als = new AsyncLocalStorage();

function withRequestMemo(fn) {
  return als.run(new Map(), fn);
}

function memo(key, load) {
  const store = als.getStore();
  if (!store) return load();
  if (!store.has(key)) {
    const p = Promise.resolve().then(load);
    store.set(key, p);
    p.catch(() => { if (store.get(key) === p) store.delete(key); });
  }
  return store.get(key);
}

// Documents by _id, memoised PER ID: students whose id sets only overlap
// still share the loads — a later caller loads just the ids nobody asked for
// yet. load(ids) -> docs (each with _id). Resolves to the docs found, in `ids`
// order, missing ones dropped (same as a find({ _id: { $in } }) result).
function memoDocs(name, ids, load) {
  const store = als.getStore();
  if (!store) return Promise.resolve().then(() => load(ids));
  const uniq = [...new Set(ids.map(String))];
  const keyOf = (id) => `${name}#${id}`;
  const missing = uniq.filter((id) => !store.has(keyOf(id)));
  if (missing.length) {
    const byId = Promise.resolve()
      .then(() => load(ids.filter((id) => missing.includes(String(id)))))
      .then((docs) => new Map(docs.map((d) => [String(d._id), d])));
    for (const id of missing) {
      const one = byId.then((m) => m.get(id) || null);
      store.set(keyOf(id), one);
      one.catch(() => { if (store.get(keyOf(id)) === one) store.delete(keyOf(id)); });
    }
  }
  return Promise.all(uniq.map((id) => store.get(keyOf(id)))).then((docs) => docs.filter(Boolean));
}

// Stable key for a model + query parts. ObjectIds stringify to their hex;
// id lists are sorted so the same set in another order shares one entry.
function memoKey(name, ...parts) {
  return name + '|' + parts.map((p) => JSON.stringify(Array.isArray(p) ? p.map(String).sort() : p)).join('|');
}

module.exports = { withRequestMemo, memo, memoDocs, memoKey };
