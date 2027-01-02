import { useEffect, useRef, useState } from 'react';
import { useDialogMark } from '../../utils/dialogs';
import { BOOKS, priceVnd } from './catalog';

// "Đặt sách": pick quantities, leave a name + phone. POST /api/books/orders
// saves the order; the teacher calls back (no online payment).
const MAX = 50;
const apiBase = () => window.AuthService?.API || 'https://englishwithdan.onrender.com/api';

function me() {
  try {
    const u = JSON.parse(localStorage.getItem('user')) || {};
    return { name: [u.lastName, u.firstName].filter(Boolean).join(' '), phone: u.phone || '' };
  } catch {
    return { name: '', phone: '' };
  }
}

export default function OrderDialog({ initial, onClose }) {
  useDialogMark();
  const [qty, setQty] = useState(initial);
  const [f, setF] = useState(() => ({ delivery: 'class', address: '', note: '', hp: '', ...me() }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // { code, total }
  const box = useRef(null);

  // focus in, page behind stays put, Esc closes, focus back to the button
  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box.current.focus();
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const all = [...box.current.querySelectorAll('button:not(:disabled), input:not([tabindex="-1"]):not([type=radio]:not(:checked)), textarea, a[href]')];
    const last = all[all.length - 1];
    if (e.shiftKey && (document.activeElement === all[0] || document.activeElement === box.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); all[0].focus(); }
  };

  const items = BOOKS.filter((b) => qty[b.id] > 0);
  const total = items.reduce((sum, b) => sum + b.price * qty[b.id], 0);
  const step = (id, d) => setQty((q) => ({ ...q, [id]: Math.min(MAX, Math.max(0, (q[id] || 0) + d)) }));
  const set = (k) => (e) => { const v = e.target.value; setF((x) => ({ ...x, [k]: v })); };

  async function send(e) {
    e.preventDefault();
    if (!items.length) { setError('Bạn chưa chọn quyển nào.'); return; }
    setBusy(true);
    setError('');
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(apiBase() + '/books/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ name: f.name, phone: f.phone, delivery: f.delivery, address: f.delivery === 'ship' ? f.address : '', note: f.note, hp_check: f.hp, items: items.map((b) => ({ id: b.id, qty: qty[b.id] })) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.success) throw new Error(data.message || 'Chưa gửi được đơn, vui lòng thử lại.');
      setDone({ code: data.code, total: data.total });
      box.current?.focus();
    } catch (err) {
      setError(err instanceof TypeError ? 'Không kết nối được máy chủ. Kiểm tra mạng rồi bấm gửi lại.' : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bks-overlay" data-ews-dialog="" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="bks-dialog" role="dialog" aria-modal="true" aria-labelledby="bks-title" tabIndex={-1} ref={box} onKeyDown={onKeyDown}>
        <div className="bks-dhead">
          <h3 id="bks-title">{done ? 'Đã nhận đơn của bạn' : 'Đặt sách'}</h3>
          <button type="button" className="bks-x" onClick={onClose} aria-label="Đóng">×</button>
        </div>
        {done ? (
          <div className="bks-done" role="status">
            <p>Mã đơn <strong>{done.code}</strong>, tiền sách <strong>{priceVnd(done.total)}</strong>.</p>
            <p>Thầy Daniel sẽ gọi hoặc nhắn Zalo theo số {f.phone} {f.delivery === 'class' ? 'để hẹn buổi nhận sách tại lớp và thanh toán.' : 'để xác nhận đơn, báo phí giao và cách thanh toán.'}</p>
            <div className="bks-dacts">
              <a className="bks-online" href="https://zalo.me/0914769618" target="_blank" rel="noopener">Nhắn Zalo cho thầy</a>
              <button type="button" className="bks-btn" onClick={onClose}>Xong</button>
            </div>
          </div>
        ) : (
          <form onSubmit={send}>
            <ul className="bks-lines">
              {BOOKS.map((b) => {
                const n = qty[b.id] || 0;
                const name = `${b.skill} Quyển ${b.n}`;
                return (
                  <li key={b.id} className={n ? 'is-on' : ''}>
                    <img src={`/img/books/${b.id}-sm.webp`} alt="" width="160" height="226" />
                    <div><b>{name}</b><span>Band {b.band}</span><span>{priceVnd(b.price)}</span></div>
                    <div className="bks-step">
                      <button type="button" onClick={() => step(b.id, -1)} disabled={!n} aria-label={`Bớt một cuốn ${name}`}>−</button>
                      <output aria-label={`Số cuốn ${name}`}>{n}</output>
                      <button type="button" onClick={() => step(b.id, 1)} disabled={n >= MAX} aria-label={`Thêm một cuốn ${name}`}>+</button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="bks-fields">
              <label>Họ và tên<input name="name" autoComplete="name" required maxLength={100} value={f.name} onChange={set('name')} /></label>
              <label>Số điện thoại / Zalo<input name="phone" type="tel" autoComplete="tel" required maxLength={30} value={f.phone} onChange={set('phone')} /></label>
              <fieldset className="bks-wide bks-way">
                <legend>Cách nhận sách</legend>
                <label><input type="radio" name="delivery" value="class" checked={f.delivery === 'class'} onChange={set('delivery')} /><span><b>Nhận tại lớp</b><small>Không mất phí giao</small></span></label>
                <label><input type="radio" name="delivery" value="ship" checked={f.delivery === 'ship'} onChange={set('delivery')} /><span><b>Giao tận nơi</b><small>Thầy báo phí giao khi xác nhận</small></span></label>
              </fieldset>
              {f.delivery === 'ship' && <label className="bks-wide">Địa chỉ nhận sách<input name="address" autoComplete="street-address" required maxLength={300} value={f.address} onChange={set('address')} /></label>}
              <label className="bks-wide">Ghi chú <small>không bắt buộc</small><textarea name="note" rows={2} maxLength={500} value={f.note} onChange={set('note')} /></label>
            </div>
            <input className="bks-hp" name="hp_check" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.hp} onChange={set('hp')} />
            {error && <p className="bks-err" role="alert">{error}</p>}
            <div className="bks-dfoot">
              <p>Tiền sách <strong>{priceVnd(total)}</strong></p>
              <button type="submit" className="bks-btn" disabled={busy || !items.length}>{busy ? 'Đang gửi…' : 'Gửi đơn đặt sách'}</button>
            </div>
            <p className="bks-fine">Chưa cần trả tiền lúc này. Thầy sẽ liên hệ để xác nhận trước.</p>
          </form>
        )}
      </div>
    </div>
  );
}
