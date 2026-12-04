import { useState } from 'react';
import { toggleDark } from '../lib/shell';
import { ZALO_URL } from '../lib/links';

// The public pages' top bar + phone menu (the same markup and classes as the
// static pages, styled by css/main.css). Links are data: the pages never had
// quite the same list, and each keeps its own.
//   links:  [{ href, label, active?, className?, style? }]  desktop row
//   mobile: [{ href, label, active?, className?, style?, keepOpen?, external?, children? }]
//   cta:    what follows the dark-mode button

// The dark-mode icon is the shell's (theme.js sets it from the saved theme,
// before and after React): React renders 🌙 once and never touches it again.
export function DarkIcon() {
  return <span className="dark-toggle-icon" suppressHydrationWarning>🌙</span>;
}

// The top bar's "Tư vấn qua Zalo": straight to the teacher's Zalo (was the
// consult popup until 2026-12-04).
export function ConsultButton({ className = 'btn btn-primary', children }) {
  return (
    <a href={ZALO_URL} target="_blank" rel="noopener" className={className}>
      {children || <><i className="fas fa-comment-dots"></i> Tư vấn qua Zalo</>}
    </a>
  );
}

const linkClick = (fn) => (e) => { e.preventDefault(); fn(); };

export default function Header({ home = "/index.html", links, mobile, cta }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const logo = <img src="/img/big_logo.png" alt="Daniel Hà English Education" className="nav-logo-img" />;
  return (
    <>
      <nav className="navbar" id="navbar">
        <a href={home} className="nav-logo">{logo}</a>
        <div className="nav-links">
          {links.map((l) => (
            <a key={l.href + l.label} href={l.href} className={[l.className, l.active && 'active'].filter(Boolean).join(' ') || undefined} style={l.style}>{l.label}</a>
          ))}
        </div>
        <div className="nav-cta">
          <button className="btn-dark-toggle" onClick={toggleDark} title="Chế độ tối/sáng"><DarkIcon /></button>
          {cta}
        </div>
        <button className="nav-hamburger" onClick={() => setOpen(!open)} aria-label="Menu"><i className={open ? 'fas fa-times' : 'fas fa-bars'} id="ham-icon"></i></button>
      </nav>

      <div className={open ? 'mobile-menu open' : 'mobile-menu'} id="mobile-menu">
        {mobile.map((l) => {
          const onClick = l.keepOpen ? undefined : close;
          const style = l.style || (l.active ? { color: 'var(--blue)' } : undefined);
          const ext = l.external ? { target: '_blank', rel: 'noopener' } : {};
          return <a key={l.href + String(l.label)} href={l.href} className={l.className} style={style} onClick={onClick} {...ext}>{l.label}</a>;
        })}
        <a href="#" className="mobile-dark-toggle" onClick={linkClick(toggleDark)}><DarkIcon /> Chế độ tối/sáng</a>
      </div>
    </>
  );
}

export function LoginCta({ href = '/login.html' }) {
  return <a href={href} className="btn btn-outline"><i className="fas fa-sign-in-alt"></i> Luyện thi</a>;
}
