// A step left halfway (① ③ ④, ⚡ Ôn nhanh, 🎯 Luyện câu yếu): its state is
// kept on this device, per account + level + type, after every move, and
// dropped when the step ends. ⑤ saves its text on the account; Thi thử is
// timed and never kept.
import { useEffect, useRef } from 'react';
import { allSentencesOf } from '../../utils/task2Template';

export const MAX_AGE = 30 * 86400000;
export const RUN_VIEWS = ['warmup', 'drill', 'assemble', 'review', 'fix'];

export function userId() {
  try { const u = JSON.parse(localStorage.getItem('user') || '{}'); return String(u._id || u.id || ''); } catch { return ''; }
}
export function hashText(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}-${h}`;
}
function key(ctx, view) {
  return `tpl_run:${userId()}:${ctx.level}:${ctx.typeId}:${view}`;
}
// A run only fits the template text it was started on
function signature(tpl) {
  return hashText(allSentencesOf(tpl).map((s) => s.key + s.en).join('|'));
}

export function clearRun(ctx, view) {
  try { localStorage.removeItem(key(ctx, view)); } catch { /* private mode */ }
}
export function clearRuns(ctx) { RUN_VIEWS.forEach((v) => clearRun(ctx, v)); }

function saveRun(ctx, view, v) {
  try { localStorage.setItem(key(ctx, view), JSON.stringify({ v, sig: signature(ctx.tpl), at: Date.now() })); } catch { /* full / private mode */ }
}

// The saved state, or null. `spent` ms (timed steps) comes back as `start`.
export function loadRun(ctx, view) {
  try {
    const d = JSON.parse(localStorage.getItem(key(ctx, view)) || 'null');
    if (!d || !d.v || Date.now() - d.at > MAX_AGE || d.sig !== signature(ctx.tpl)) return null;
    const { spent, ...v } = d.v;
    if (view === 'drill') {
      // the round must still be the one to do (another device may have gone on)
      const rounds = ctx.row.drillRounds || [];
      const n = rounds[v.p] || 0;
      if (v.p > 0 && (rounds[v.p - 1] || 0) < 3) return null;
      if (n < 3 && n !== v.stage - 1) return null;
    }
    if (view === 'review' || view === 'fix') {
      // kept by key: a sentence holds a Set, which JSON would lose
      const all = allSentencesOf(ctx.tpl);
      v.items = v.items.map(({ key: k, redo }) => {
        const s = all.find((x) => x.key === k);
        return redo ? { ...s, redo } : s;
      });
      if (v.items.some((s) => !s?.key)) return null;
    }
    return spent == null ? v : { ...v, start: Date.now() - spent };
  } catch { return null; }
}

// Saves `state` whenever it changes (not the state the step opened with).
// pack(state) → what to keep · null = nothing worth keeping, drop it ·
// undefined = leave what is saved.
export function useRunDraft(ctx, view, state, pack) {
  const first = useRef(state);
  useEffect(() => {
    if (state === first.current) return;
    const v = pack(state);
    if (v === null) clearRun(ctx, view);
    else if (v !== undefined) saveRun(ctx, view, v);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
}
