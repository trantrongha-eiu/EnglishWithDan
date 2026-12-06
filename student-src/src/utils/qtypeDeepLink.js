// ?qtype=<key> on /app/reading or /app/listening (the dashboard's "Điểm cần
// cải thiện" card, recommendation actions) = open Bài lẻ with that "Dạng câu
// hỏi" box ticked. engine.js rewrites the URL to ?mode=single before the
// list mounts, so boot (route preload) captures the key first and the
// list's filter takes it once.
let pending = null;

export function captureQType(module) {
  const key = new URLSearchParams(window.location.search).get('qtype');
  pending = key ? { module, key } : null;
}

export function takeQType(module) {
  if (!pending || pending.module !== module) return null;
  const { key } = pending;
  pending = null;
  return key;
}
