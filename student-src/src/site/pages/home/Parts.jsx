import { useEffect, useRef, useState } from 'react';
import { useScrolledPast } from './hooks';

// "Chia sẻ trang này ngay": the phone's share sheet, else copy the link.
// Needs no account (the personal link is on /app/affiliate).
export function ShareButton() {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const share = async () => {
    const url = `${window.location.origin}/`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'English with Dan', text: 'Học IELTS & tiếng Anh cùng thầy Daniel Hà — xem thử nhé:', url });
      } catch { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } finally { ta.remove(); }
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 2200);
  };
  return (
    <button type="button" className={'btn btn-outline btn-lg' + (done ? ' aff-home-share-done' : '')} id="aff-home-share" onClick={share}>
      {done ? <><i className="fas fa-check"></i> Đã sao chép link trang</> : <><i className="fas fa-share-nodes"></i> Chia sẻ trang này ngay</>}
    </button>
  );
}

// A score report or the intake flyer, full size. Click anywhere or Esc closes.
export function Lightbox({ shot, onClose }) {
  useEffect(() => {
    if (!shot) return undefined;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [shot, onClose]);
  return (
    <div className={'result-lightbox' + (shot ? ' open' : '')} id="result-lightbox" onClick={onClose}>
      <button type="button" className="result-lightbox-close" onClick={onClose} aria-label="Đóng">&times;</button>
      <figure>
        <img id="result-lightbox-img" src={shot?.src || undefined} alt="" />
        <figcaption id="result-lightbox-caption">{shot?.caption || ''}</figcaption>
      </figure>
    </div>
  );
}

// Facebook, Zalo and "back to top" (styles in site/index.html)
export function FloatButtons() {
  const past = useScrolledPast(400);
  return (
    <div className="float-btns" id="float-btns">
      <a href="https://www.facebook.com/EnglishWithDan" target="_blank" rel="noopener" className="fb-float" title="Nhắn tin Facebook">
        <i className="fab fa-facebook-messenger"></i>
        <span className="float-label">Facebook</span>
      </a>
      <a href="https://zalo.me/0914769618" target="_blank" rel="noopener" className="zalo-btn" title="Chat Zalo ngay">
        <img src="/img/zalo-icon.png" alt="Zalo" />
        <span className="zalo-btn-label">Chat Zalo</span>
      </a>
      <button className={'scroll-top-btn' + (past ? ' visible' : '')} id="scroll-top-btn" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} title="Lên đầu trang">
        <i className="fas fa-chevron-up"></i>
      </button>
    </div>
  );
}
