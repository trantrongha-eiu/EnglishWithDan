import { useEffect, useState } from 'react';
import { api } from '../lib/shell';

// /verify-email (verify-email.html): the link from the sign-up email
// (?token=…) turns the 1-day trial on and signs in; without a token, or
// when it fails, the page offers to send the link again. Mounted fresh
// (boot.jsx mount): the build prints the "Đang xác minh…" state only.

const CHECKING = { icon: 'fa-spinner fa-spin', cls: 've-spin', title: 'Đang xác minh…', msg: 'Vui lòng chờ trong giây lát.' };
const INBOX = {
  icon: 'fa-envelope-open-text', cls: 've-spin', title: 'Kiểm tra hộp thư của bạn',
  msg: 'Chúng tôi đã gửi một liên kết xác minh tới email của bạn. Mở email đó để kích hoạt bản dùng thử miễn phí 1 ngày. Không thấy email? Gửi lại bên dưới.',
};
const toast = (msg, type, ms) => window.showToast?.(msg, type, ms);

// What the URL and the session say, read once in the browser
function start() {
  if (typeof window === 'undefined') return { token: null, view: CHECKING, form: false, signedIn: false, email: '' };
  const qs = new URLSearchParams(window.location.search);
  const AS = window.AuthService;
  const signedIn = !!AS?.isLoggedIn();
  const token = qs.get('token');
  return {
    token,
    view: token ? CHECKING : INBOX,
    form: !token,
    // here already signed in (an unverified account sent on by login): a way through
    signedIn,
    email: qs.get('email') || (signedIn && AS.getUser()?.email) || '',
  };
}

export default function VerifyEmail() {
  const [init] = useState(start);
  const [view, setView] = useState(init.view);
  const [form, setForm] = useState(init.form);
  const [email, setEmail] = useState(init.email);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!init.token) return undefined;
    let alive = true;
    (async () => {
      try {
        const AS = window.AuthService;
        const res = await fetch(api() + '/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: init.token, deviceId: AS?.getDeviceId ? AS.getDeviceId() : '' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.ok && data.success && data.token) {
          AS?.login(data.token, data.user);
          setView({ icon: 'fa-circle-check', cls: 've-ok', title: 'Xác minh thành công!', msg: 'Bản dùng thử miễn phí 1 ngày của bạn đã được kích hoạt. Đang chuyển đến trang học…' });
          setTimeout(() => { window.location.href = '/dashboard.html'; }, 1600);
          return;
        }
        setView({ icon: 'fa-circle-xmark', cls: 've-bad', title: 'Liên kết không hợp lệ', msg: (data && data.message) || 'Liên kết xác minh không hợp lệ hoặc đã hết hạn. Nhập email để nhận liên kết mới.' });
        setForm(true);
      } catch {
        if (!alive) return;
        setView({ icon: 'fa-triangle-exclamation', cls: 've-bad', title: 'Có lỗi xảy ra', msg: 'Không kết nối được server. Vui lòng thử lại sau ít phút.' });
        setForm(true);
      }
    })();
    return () => { alive = false; };
  }, [init.token]);

  // always the same answer, so nobody can probe which emails have accounts
  const resend = async (e) => {
    e.preventDefault();
    const to = email.trim();
    if (!to) return;
    setSending(true);
    try {
      await fetch(api() + '/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: to }),
      });
      toast('Nếu email chưa xác minh, chúng tôi đã gửi lại liên kết.', 'success', 4000);
      setView((v) => ({ ...v, msg: 'Đã gửi. Hãy kiểm tra hộp thư (và mục spam) của bạn.' }));
    } catch {
      toast('Không kết nối được server, vui lòng thử lại.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="ve-wrap">
      <div className="ve-card">
        <div className="ve-icon" id="ve-icon"><i className={`fas ${view.icon} ${view.cls}`}></i></div>
        <h1 className="ve-title" id="ve-title">{view.title}</h1>
        <p className="ve-msg" id="ve-msg">{view.msg}</p>

        <form className={form ? 've-form show' : 've-form'} id="ve-form" onSubmit={resend}>
          <input type="email" id="ve-email" placeholder="Nhập email của bạn" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />{' '}
          <button type="submit" className="ve-btn" id="ve-submit" disabled={sending}>{sending ? 'Đang gửi…' : 'Gửi lại liên kết xác minh'}</button>
        </form>

        <div className="ve-links">
          <a href="/login.html" id="ve-back" style={init.signedIn ? { display: 'none' } : undefined}>← Quay lại đăng nhập</a>{' '}
          <a href="/dashboard.html" id="ve-continue" style={init.signedIn ? undefined : { display: 'none' }}>Tiếp tục vào trang học →</a>
        </div>
      </div>
    </div>
  );
}
