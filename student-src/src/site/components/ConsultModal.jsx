import { useEffect, useRef, useState } from 'react';
import { api, onConsult } from '../lib/shell';
import './ConsultModal.css';

// "Đăng ký tư vấn miễn phí": the one consult form of the public pages (was
// js/consult-modal.js). Any part of a page opens it through openConsult()
// (lib/shell.js); window.openConsultModal stays for the classic scripts.

const COURSES = [
  'IELTS Foundation (0 → 3.0)', 'Tiếng Anh Giao Tiếp (A1 → A2)', 'IELTS 3.0 → 4.0', 'IELTS 4.0 → 5.0', 'IELTS 5.0 → 6.0',
  'IELTS 6.0 → 7.0+', 'IELTS Speaking/Writing Chuyên Sâu', 'Kèm 1-1 (cam kết đầu ra)', 'Tiếng Anh Giao Tiếp Văn Phòng',
  'Chưa biết – cần tư vấn',
];
const EMPTY = { name: '', phone: '', email: '', course: '', message: '', hp: '' };

// A course title can be admin-edited (GET /api/courses) after this list was
// written: one not in it is added as an extra option, so the visitor's
// choice (the card they clicked "Tư vấn ngay" on) isn't lost.
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const courseValue = (name) => COURSES.find((c) => same(c, name)) || name.trim();
const withCourse = (extra, name) => (COURSES.some((c) => same(c, name)) || extra.some((c) => same(c, name)) ? extra : [name.trim(), ...extra]);

export default function ConsultModal() {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [extra, setExtra] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // { ok, text }
  const nameRef = useRef(null);
  const timer = useRef(0);

  useEffect(() => {
    const show = (course) => {
      setOpen(true);
      // a button for one course, else a ?course= landing link
      const want = course || new URLSearchParams(window.location.search).get('course') || '';
      if (want.trim()) {
        setExtra((ex) => withCourse(ex, want));
        setF((x) => ({ ...x, course: courseValue(want) }));
      }
    };
    const off = onConsult(show);
    window.openConsultModal = show;
    window.closeConsultModal = () => { setOpen(false); setResult(null); };
    return () => { off(); clearTimeout(timer.current); };
  }, []);

  // focus the name box once the popup shows, not on a timer that could
  // fire while someone is already typing in another box
  useEffect(() => { if (open) nameRef.current?.focus(); }, [open]);

  const close = () => { setOpen(false); setResult(null); };
  const set = (k) => (e) => { const v = e.target.value; setF((x) => ({ ...x, [k]: v })); };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch(api() + '/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim(),
          course: f.course, message: f.message.trim(), hp_check: f.hp,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      setResult({ ok: true, text: '✅ ' + (data.message || 'Gửi thành công! Thầy sẽ liên hệ bạn sớm.') });
      setF(EMPTY);
      timer.current = setTimeout(close, 3000);
    } catch (err) {
      setResult({ ok: false, text: '❌ ' + (err.message || 'Lỗi gửi form, vui lòng thử lại.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="_cmOverlay" className={open ? 'open' : undefined} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div id="_cmCard">
        <div className="_cm-header">
          <h3><i className="fas fa-paper-plane" style={{ color: '#3b82f6', marginRight: 8 }}></i>Đăng ký tư vấn miễn phí</h3>
          <button className="_cm-close" onClick={close} title="Đóng">✕</button>
        </div>
        <div className="_cm-body">
          <p style={{ fontSize: 13, color: '#6b7280', margin: 0 }}>Để lại thông tin, thầy Daniel Hà sẽ liên hệ tư vấn lộ trình học phù hợp — hoàn toàn miễn phí, không áp lực.</p>
          <form id="_cmForm" onSubmit={submit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="_cm-row">
                <div className="_cm-group">
                  <label>Họ &amp; tên <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="text" id="_cmName" ref={nameRef} placeholder="Nguyễn Văn A" required value={f.name} onChange={set('name')} />
                </div>
                <div className="_cm-group">
                  <label>Số điện thoại <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="tel" id="_cmPhone" placeholder="0912 345 678" required value={f.phone} onChange={set('phone')} />
                </div>
              </div>
              <div className="_cm-group">
                <label>Email</label>
                <input type="email" id="_cmEmail" placeholder="example@gmail.com" value={f.email} onChange={set('email')} />
              </div>
              <div className="_cm-group">
                <label>Khóa học quan tâm</label>
                <select id="_cmCourse" value={f.course} onChange={set('course')}>
                  <option value="">-- Chọn khóa học --</option>
                  {[...extra, ...COURSES].map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="_cm-group">
                <label>Tin nhắn thêm</label>
                <textarea id="_cmMsg" placeholder="Trình độ hiện tại, mục tiêu, thời gian học..." value={f.message} onChange={set('message')}></textarea>
              </div>
              <input type="text" id="_cmHp" name="hp_check" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.hp} onChange={set('hp')}
                style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} />
              <button type="submit" className="_cm-submit" id="_cmSubmit" disabled={busy}>
                {busy ? <><i className="fas fa-spinner fa-spin"></i> Đang gửi...</> : <><i className="fas fa-paper-plane"></i> Gửi đăng ký tư vấn</>}
              </button>
              <div className={'_cm-msg' + (result ? (result.ok ? ' success' : ' error') : '')} id="_cmResult">{result?.text}</div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
