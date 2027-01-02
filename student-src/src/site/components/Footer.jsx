import { useSyncExternalStore } from 'react';
import { openConsult } from '../lib/shell';

// The public pages' footer (css/main.css). variant:
//   'full'   about / contact / courses: brand, course links, resources, contact
//   'home'   the home page: links into its own sections, real Facebook link
//   'simple' legal pages, Đề thi IELTS, 404: the copyright line only

// Filled in after load, as before (the prerendered page is built once)
const noSubscribe = () => () => {};
export function Year() {
  const year = useSyncExternalStore(noSubscribe, () => String(new Date().getFullYear()), () => '');
  return <span id="footer-year">{year}</span>;
}

const consultClick = (e) => { e.preventDefault(); openConsult(); };
const FB = 'https://www.facebook.com/EnglishWithDan';
const ZALO = 'https://zalo.me/0914769618';

const COLS = {
  full: {
    courses: [['/courses.html', 'IELTS Mất Gốc → 6.0+'], ['/courses.html', 'IELTS 3.0 → 6.0+'], ['/courses.html', 'IELTS 6.0 → 7.0+'], ['/courses.html', 'IELTS Speaking'], ['/courses.html', 'Giao Tiếp Cơ Bản'], ['/courses.html', 'Giao Tiếp Văn Phòng']],
    before: [['/login.html', 'Đăng nhập học']],
    after: [['/about.html', 'Về giáo viên'], ['/contact.html', 'Tư vấn miễn phí']],
    contact: [{ href: '#', label: '📘 Facebook' }, { href: ZALO, label: '💬 Zalo', target: '_blank' }, { href: '#', label: '🎬 YouTube' }],
  },
  home: {
    courses: [['#khai-giang', 'IELTS Foundation 0 → 3.0'], ['#khai-giang', 'Tiếng Anh Giao Tiếp A1 → A2'], ['#khai-giang', 'IELTS 3.0 → 4.0'], ['#khai-giang', 'IELTS 4.0 → 5.0'], ['#khai-giang', 'IELTS 5.0 → 6.0'], ['#khai-giang', 'IELTS 6.0 → 7.0+'], ['#courses', 'Kèm 1-1']],
    before: [['/de-thi-ielts', 'Đề thi IELTS Vol 1–10'], ['/de-thi-ielts#recent-actual-tests', 'IELTS Recent Actual Tests'], ['/login.html', 'Đăng nhập học']],
    after: [['#teacher', 'Về giáo viên'], ['#contact', 'Tư vấn miễn phí']],
    contact: [{ href: FB, label: '📘 Facebook', target: '_blank', rel: 'noopener' }, { href: ZALO, label: '💬 Zalo', target: '_blank', rel: 'noopener' }],
  },
};

const SOCIALS = {
  full: [
    { href: '#', icon: 'fab fa-facebook-f' }, { href: '#', icon: 'fab fa-youtube' }, { href: '#', icon: 'fab fa-tiktok' },
    { href: 'mailto:tranhaforwork@gmail.com', icon: 'fas fa-envelope' },
  ],
  home: [
    { href: FB, target: '_blank', rel: 'noopener', title: 'Facebook', icon: 'fab fa-facebook-f' },
    { href: ZALO, target: '_blank', rel: 'noopener', title: 'Zalo', text: 'Zalo', style: { fontWeight: 800, fontSize: '11px' } },
    { href: 'mailto:tranhaforwork@gmail.com', title: 'Email', icon: 'fas fa-envelope' },
  ],
};

const Links = ({ list }) => list.map(([href, label]) => <li key={label}><a href={href}>{label}</a></li>);

export default function Footer({ variant = 'full' }) {
  const copy = <p>© <Year /> EnglishWithDan – Daniel Hà English Center. All rights reserved. · <a href="/ban-quyen">Bản quyền &amp; DMCA</a></p>;
  if (variant === 'simple') {
    return <footer className="footer"><div className="footer-bottom">{copy}</div></footer>;
  }
  const c = COLS[variant];
  return (
    <footer className="footer">
      <div className="footer-top">
        <div className="footer-brand">
          <img src="/img/big_logo.png" alt="Daniel Hà English Education" className="footer-logo-img" />
          <p>Trung tâm luyện thi IELTS và tiếng Anh giao tiếp. Nỗ lực khác nhau tạo ra kết quả khác nhau – học viên là ưu tiên số 1.</p>
        </div>
        <div className="footer-col">
          <h4>Khóa học</h4>
          <ul><Links list={c.courses} /></ul>
        </div>
        <div className="footer-col">
          <h4>Tài nguyên</h4>
          <ul>
            <Links list={c.before} />
            <li><a href="#" onClick={consultClick}>Tư vấn ngay</a></li>
            <Links list={c.after} />
          </ul>
        </div>
        <div className="footer-col">
          <h4>Liên hệ</h4>
          <ul>
            <li><a href="tel:0914769618">📞 0914 769 618</a></li>
            {c.contact.map(({ label, ...a }) => <li key={label}><a {...a}>{label}</a></li>)}
          </ul>
        </div>
      </div>
      <div className="footer-bottom">
        {copy}
        <div className="footer-socials">
          {SOCIALS[variant].map(({ icon, text, ...a }) => (
            <a key={icon || text} {...a} className="social-btn">{icon ? <i className={icon}></i> : text}</a>
          ))}
        </div>
      </div>
    </footer>
  );
}

export function ZaloFloat() {
  return (
    <a href={ZALO} target="_blank" className="zalo-float" title="Chat Zalo ngay">
      <img src="/img/zalo-icon.png" alt="Zalo" />
      <span className="zalo-float-label">Chat Zalo</span>
    </a>
  );
}
