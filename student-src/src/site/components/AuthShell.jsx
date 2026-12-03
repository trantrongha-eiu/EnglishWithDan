import { DarkIcon } from './Header';
import { Year, ZaloFloat } from './Footer';
import { toggleDark } from '../lib/shell';

// Login / register (css/login.css, css/register.css): the dark-mode and
// language buttons in the corner, the card area, the one-line footer and
// the Zalo button. The template sets #root{display:contents}: body is the
// flex column that keeps the footer at the bottom.
// The language button belongs to js/shared/i18n.js (loaded after React
// takes over, see Hydrated.jsx): it writes EN/VI into it.
export default function AuthShell({ children }) {
  return (
    <>
      <button className="btn-dark-toggle" onClick={toggleDark} title="Chế độ tối/sáng" aria-label="Chuyển chế độ tối/sáng"><DarkIcon /></button>{' '}
      <button className="btn-dark-toggle" id="globalLangBtn" data-i18n-skip="" onClick={() => window.EWSI18n?.toggle()} title="Switch to English" aria-label="Switch to English"
        style={{ right: '70px', fontSize: '13px', fontWeight: '800', letterSpacing: '.5px' }} suppressHydrationWarning>EN</button>
      <div className="page-center">
        <div className="container">
          <div className="background-shapes">
            <div className="shape shape1"></div>
            <div className="shape shape2"></div>
            <div className="shape shape3"></div>
          </div>
          {children}
        </div>
      </div>

      <footer className="site-footer">
        © <Year /> EnglishWithDan – Daniel Hà English Center{'  ·  '}
        <a href="tel:0914769618">0914 769 618</a>{'  ·  '}
        <a href="/">Trang chủ</a>{'  ·  '}
        <a href="/ban-quyen">Bản quyền &amp; DMCA</a>
      </footer>
      <ZaloFloat />
    </>
  );
}
