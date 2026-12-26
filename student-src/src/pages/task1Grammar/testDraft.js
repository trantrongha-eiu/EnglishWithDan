// A Thi thử left halfway, kept on this device per account for 30 days:
// { id, exercises, answers, idx, draft (the answer being written), left (s) },
// or { …, handIn: true } once handed in, until the server has graded it.
const MAX_AGE = 30 * 86400000;

function key() {
  let uid = '';
  try { const u = JSON.parse(localStorage.getItem('user') || '{}'); uid = String(u._id || u.id || ''); } catch { /* none */ }
  return `t1_test:${uid}`;
}

export function saveTest(t) {
  try { localStorage.setItem(key(), JSON.stringify({ ...t, at: Date.now() })); } catch { /* full / private mode */ }
}

export function loadTest() {
  try {
    const d = JSON.parse(localStorage.getItem(key()) || 'null');
    if (!d || Date.now() - d.at > MAX_AGE || !Array.isArray(d.exercises) || !Array.isArray(d.answers)) return null;
    if (d.handIn) return d.answers.length ? d : null;
    return d.exercises[d.idx] && d.answers.length === d.idx && d.left > 0 ? d : null;
  } catch { return null; }
}

// `id`: only that test — one started meanwhile is left alone
export function clearTest(id) {
  try {
    if (id != null && (JSON.parse(localStorage.getItem(key()) || 'null') || {}).id !== id) return;
    localStorage.removeItem(key());
  } catch { /* private mode */ }
}
