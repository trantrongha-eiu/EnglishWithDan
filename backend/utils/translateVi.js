'use strict';

// English → Vietnamese via Google's public gtx endpoint (same one the student
// pages call from the browser). Server-side so a student whose network or
// browser blocks/rate-limits translate.googleapis.com still gets the text.
// Best effort: resolves '' on any failure, never throws.

const GTX_URL = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=';

async function translateEnToVi(text, { timeoutMs = 6000 } = {}) {
  const q = String(text || '').trim();
  if (!q || typeof fetch !== 'function') return '';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(GTX_URL + encodeURIComponent(q), { signal: ctrl.signal });
    if (!res.ok) return '';
    const data = await res.json();
    const parts = Array.isArray(data?.[0]) ? data[0] : [];
    return parts.map(s => (Array.isArray(s) ? s[0] : '')).filter(Boolean).join('').trim();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { translateEnToVi };
