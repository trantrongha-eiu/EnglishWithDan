import { useEffect, useState } from 'react';
import { api } from '../../lib/shell';

// The home page's live bits (was js/index.js).

// "Giới thiệu bạn bè": the terms from the admin settings; the printed ones
// stay if the API is asleep. off: the programme is turned off.
const vnd = (n) => `${n.toLocaleString('vi-VN')}đ`;
export function useAffiliate() {
  const [aff, setAff] = useState({ pct: '20%', cash: '200.000đ', credit: '300.000đ', min: '100.000đ', off: false });
  useEffect(() => {
    let alive = true;
    fetch(api() + '/affiliate/info')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d || !d.success) return;
        if (d.enabled === false) { setAff((a) => ({ ...a, off: true })); return; }
        const pct = Number.isFinite(d.premiumPercent) ? d.premiumPercent : d.percent;
        setAff((a) => ({
          ...a,
          pct: Number.isFinite(pct) ? `${pct}%` : a.pct,
          cash: Number.isFinite(d.tuitionCash) ? vnd(d.tuitionCash) : a.cash,
          credit: Number.isFinite(d.tuitionCredit) ? vnd(d.tuitionCredit) : a.credit,
          min: Number.isFinite(d.minPayout) ? vnd(d.minPayout) : a.min,
        }));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return aff;
}

// The id of the section scrolled to (the top bar marks its link)
export function useScrollSpy() {
  const [cur, setCur] = useState('');
  useEffect(() => {
    const onScroll = () => {
      let id = '';
      document.querySelectorAll('section[id]').forEach((s) => { if (window.scrollY >= s.offsetTop - 100) id = s.id; });
      setCur(id);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return cur;
}

// Scrolled past y (the "back to top" button)
export function useScrolledPast(y) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const onScroll = () => setPast(window.scrollY > y);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, [y]);
  return past;
}
