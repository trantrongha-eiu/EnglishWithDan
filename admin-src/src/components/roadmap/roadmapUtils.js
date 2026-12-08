// Pure helpers for the staff Lộ trình views (roadmapUi.jsx).

export const DAY_SHORT = { mon: 'T2', tue: 'T3', wed: 'T4', thu: 'T5', fri: 'T6', sat: 'T7', sun: 'CN' };

export function fmtDM(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}` : '';
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function minutesLabel(m) {
  if (!m) return '0′';
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? `${h}h${r ? String(r).padStart(2, '0') : ''}` : `${r}′`;
}

export function catOf(options, key) {
  return options.categories.find((c) => c.key === key) || { label: key, icon: '', color: '#6b7280' };
}
