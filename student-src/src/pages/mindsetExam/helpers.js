// Pure helpers of the Mindset midterm / final page (MindsetExam.jsx).

export const wordCount = (s) => String(s || '').split(/\s+/).filter(Boolean).length;

// How an mcq exercise is laid out:
//  'shared'  every item has the same long list (Listening 16–20, A–G) →
//            the list once, then a row of letter chips per item
//  'letters' the options ARE letters (Reading 31–35: A–D)
//  'plain'   a normal question with its own options
export function mcqLayout(ex) {
  const items = ex.items || [];
  const first = (items[0] && items[0].options) || [];
  const texts = first.map((o) => o.text).join('|');
  if (first.every((o) => /^[A-Z]$/.test(String(o.text).trim()))) return 'letters';
  if (first.length >= 5 && items.every((it) => (it.options || []).map((o) => o.text).join('|') === texts)) return 'shared';
  return 'plain';
}

// The question numbers an exercise covers (objective: one per item; writing: none).
export function itemCount(ex) {
  return ex.type === 'mcq' || ex.type === 'gap_fill' ? (ex.items || []).length : 0;
}

export function isAnswered(ex, it, a) {
  if (ex.type === 'mcq') return !!(a && a[it.id]);
  if (ex.type === 'gap_fill') {
    const v = a && a[it.id];
    return Array.isArray(v) && v.some((x) => String(x || '').trim());
  }
  return false;
}
