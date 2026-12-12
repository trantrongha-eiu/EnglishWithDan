// 🗺️ Lộ trình của tôi (pages/Roadmap.jsx) — small pure helpers.
// Categories, tracks and limits come from GET /api/roadmap (options), never
// kept here: backend/constants/roadmap.js is the one list.

export const DAY_SHORT = { mon: 'T2', tue: 'T3', wed: 'T4', thu: 'T5', fri: 'T6', sat: 'T7', sun: 'CN' };
export const DAY_LONG = { mon: 'Thứ 2', tue: 'Thứ 3', wed: 'Thứ 4', thu: 'Thứ 5', fri: 'Thứ 6', sat: 'Thứ 7', sun: 'Chủ nhật' };
export const BANDS = Array.from({ length: 8 }, (_, i) => 4 + i * 0.5); // 4.0 .. 7.5 (goalService scope)

// "2026-12-08" → "08/12"
export function fmtDM(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}` : '';
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Vietnam calendar day of a timestamp (deadlines are stored as instants)
export function vnDay(t) {
  return new Date(new Date(t).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function newBlockId() {
  return Math.random().toString(36).slice(2, 10);
}

export function minutesLabel(m) {
  if (!m) return '0′';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h}h${r ? String(r).padStart(2, '0') : ''}` : `${r}′`;
}

// Class homework not done yet → the week's fixed blocks (on the deadline day)
// and the rest (no deadline / already overdue) for the strip above the grid.
export function homeworkForWeek(data, weekStart) {
  const weekEnd = addDays(weekStart, 7);
  const byDate = {};
  const open = [];
  for (const a of data?.assignments || []) {
    if (a.status === 'completed' || a.archived) continue;
    const item = {
      id: `hw-${a._id}`, fixed: true, homework: true, title: a.title, className: a.className,
      deadline: a.deadline, href: '/app/classroom', status: a.status === 'overdue' ? 'missed' : 'todo',
      done: a.done, total: a.total,
    };
    const day = a.deadline ? vnDay(a.deadline) : null;
    if (day && day >= weekStart && day < weekEnd) (byDate[day] = byDate[day] || []).push(item);
    else open.push(item);
  }
  return { byDate, open };
}

export const blocksTotal = (blocks) => blocks.reduce((t, b) => t + (Number(b.minutes) || 0), 0);

export function byDay(blocks, days) {
  const out = Object.fromEntries(days.map((d) => [d, []]));
  for (const b of blocks) (out[b.day] = out[b.day] || []).push(b);
  return out;
}

// 📌 class lộ trình mẫu (pages/roadmap/ClassTemplates.jsx): "Ẩn" is per
// template version — a teacher's later change shows it again
const hideKey = (t) => `rm-tpl-hide:${t.classId}:${t.updatedAt || ''}`;

export function isTemplateHidden(t) {
  try { return localStorage.getItem(hideKey(t)) === '1'; } catch { return false; }
}

export function hideTemplate(t) {
  try { localStorage.setItem(hideKey(t), '1'); } catch { /* private mode */ }
}

// templates the student has not seen since the teacher last changed them
export function freshTemplates(templates, roadmap) {
  return (templates || []).filter((t) => {
    if (isTemplateHidden(t)) return false;
    const changed = t.updatedAt ? new Date(t.updatedAt).getTime() : 0;
    const ft = roadmap?.fromTemplate;
    if (ft && ft.classId === t.classId) return changed > new Date(ft.appliedAt || 0).getTime();
    if (!roadmap?.setupDone) return true;
    return changed > new Date(roadmap.updatedAt || 0).getTime();
  });
}

// Today in Vietnam (YYYY-MM-DD) — exam dates are compared as VN days
export const vnToday = () => vnDay(Date.now());

// 🔒 Lộ trình bắt buộc (components/VocabGate.jsx): a student must build a
// roadmap before practising. GET /api/roadmap/status says whether one exists;
// once it does, the answer is kept per user so later page loads don't wait
// on it (only "Lập lại từ đầu" clears it — see clearRoadmapReady).
const readyKey = () => `ews_rm_ready:${window.AuthService?.getUser?.()?._id || 'me'}`;

export function isRoadmapReady() {
  try { return localStorage.getItem(readyKey()) === '1'; } catch { return false; }
}

export function setRoadmapReady(on) {
  try {
    if (on) localStorage.setItem(readyKey(), '1');
    else localStorage.removeItem(readyKey());
  } catch { /* private mode */ }
}

// Where the lock sends the student back after saving: an /app path only
export function safeNext(next) {
  const s = String(next || '');
  return /^\/(?!\/)[\w\-/?=&%.#:]*$/.test(s) && !s.startsWith('/lo-trinh') ? s : null;
}
