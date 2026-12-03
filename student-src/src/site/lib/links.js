// Shared link lists (the about / contact / courses / legal / Đề thi pages)
const MAIN = [['/index.html', 'Trang chủ'], ['/courses.html', 'Khóa học'], ['/de-thi-ielts', 'Đề thi IELTS'], ['/about.html', 'Về chúng tôi'], ['/contact.html', 'Liên hệ']];
const MOBILE = {
  '/index.html': '🏠 Trang chủ', '/courses.html': '📚 Khóa học', '/de-thi-ielts': '📝 Đề thi IELTS', '/about.html': '👨‍🏫 Về chúng tôi', '/contact.html': '📞 Liên hệ',
};

// clean: the short URLs (/, /courses, /login) instead of the .html files
export const cleanHref = (href) => (href === '/index.html' ? '/' : href.replace(/\.html$/, ''));

// active: the href of this page; deThi: the "Đề thi IELTS" link is shown;
// consult: the phone menu has "→ Tư vấn ngay"
export function siteLinks(active, { deThi = false, clean = false } = {}) {
  return MAIN.filter(([h]) => deThi || h !== '/de-thi-ielts')
    .map(([href, label]) => ({ href: clean ? cleanHref(href) : href, label, active: href === active }));
}
export function siteMobile(active, { deThi = false, consult = true, clean = false } = {}) {
  const list = MAIN.filter(([h]) => deThi || h !== '/de-thi-ielts').map(([href]) => ({ href, label: MOBILE[href], active: href === active }));
  list.push({ href: '/login.html', label: '→ Luyện thi' });
  if (consult) list.push({ href: '#', label: '→ Tư vấn ngay', consult: true, style: { color: 'var(--red)' } });
  return clean ? list.map((l) => ({ ...l, href: l.consult ? l.href : cleanHref(l.href) })) : list;
}
