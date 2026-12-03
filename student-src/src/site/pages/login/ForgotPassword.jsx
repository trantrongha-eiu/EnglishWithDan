import { useEffect, useRef, useState } from 'react';
import { authCall, failText } from './auth';

// "Quên mật khẩu?": email → 6-digit code from the email → new password.
// Same markup and inline styles as the static page had (css/login.css .fm-*).
const TITLES = {
  1: ['Quên mật khẩu?', 'Nhập email để nhận mã xác nhận OTP'],
  2: ['Nhập mã OTP', 'Kiểm tra email của bạn'],
  3: ['Đặt mật khẩu mới', 'Nhập mật khẩu mới cho tài khoản'],
};
const MSG_STYLE = {
  error: { display: 'block', background: '#fce4e4', color: '#c62828', border: '1px solid #ef9a9a' },
  ok: { display: 'block', background: '#ecfdf5', color: '#065f46', border: '1px solid #6ee7b7' },
};
const EMPTY_OTP = ['', '', '', '', '', ''];

export default function ForgotPassword({ open, onClose }) {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [otp, setOtp] = useState(EMPTY_OTP);
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState(null); // { text, error }
  const token = useRef('');
  const emailBox = useRef(null);
  const digits = useRef([]);
  const closer = useRef(0);

  // every opening starts at step 1, the email kept
  const [shownFor, setShownFor] = useState(open);
  if (open !== shownFor) {
    setShownFor(open);
    if (open) { setStep(1); setMsg(null); }
  }
  useEffect(() => { if (open) emailBox.current?.focus(); }, [open]);
  useEffect(() => { if (step === 2) digits.current[0]?.focus(); }, [step]);
  useEffect(() => () => clearTimeout(closer.current), []);

  const fail = (text) => setMsg({ text, error: true });

  const sendCode = async (resend = false) => {
    const to = email.trim();
    if (!to) return fail('Vui lòng nhập email');
    setSending(true);
    try {
      const data = await authCall('/auth/forgot-password', { email: to });
      if (data.success) {
        setSentTo(to);
        setOtp(EMPTY_OTP);
        setStep(2);
        setMsg(resend ? { text: 'Đã gửi lại mã OTP!', error: false } : null);
      }
    } catch (err) {
      fail(failText(err));
    }
    setSending(false);
    return undefined;
  };

  const verify = async () => {
    const code = otp.join('');
    if (code.length !== 6) return fail('Vui lòng nhập đủ 6 số');
    try {
      const data = await authCall('/auth/verify-otp', { email: sentTo, otp: code });
      token.current = data.resetToken;
      setStep(3);
      setMsg(null);
    } catch (err) {
      fail(failText(err));
    }
    return undefined;
  };

  const reset = async () => {
    if (pass.length < 8) return fail('Mật khẩu phải có ít nhất 8 ký tự');
    if (pass !== confirm) return fail('Mật khẩu xác nhận không khớp');
    try {
      await authCall('/auth/reset-password', { resetToken: token.current, newPassword: pass });
      setMsg({ text: 'Đặt lại mật khẩu thành công! Đang chuyển hướng...', error: false });
      closer.current = setTimeout(onClose, 2000);
    } catch (err) {
      fail(failText(err));
    }
    return undefined;
  };

  const typeDigit = (i) => (e) => {
    const v = e.target.value.slice(-1);
    setOtp((o) => o.map((d, j) => (j === i ? v : d)));
    if (v && i < 5) digits.current[i + 1]?.focus();
  };
  const backDigit = (i) => (e) => {
    if (e.key === 'Backspace' && !otp[i] && i > 0) digits.current[i - 1]?.focus();
  };

  const [title, subtitle] = TITLES[step];
  const shown = (n) => (step === n ? undefined : { display: 'none' });
  return (
    <div id="forgotModal" style={{ display: open ? 'flex' : 'none', position: 'fixed', inset: '0', background: 'rgba(0,0,0,.5)', zIndex: '2000', alignItems: 'center', justifyContent: 'center', padding: '20px' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="fm-modal-box" role="dialog" aria-modal="true" aria-labelledby="fmTitle">
        <div style={{ textAlign: 'center', marginBottom: '24px' }}>
          <div style={{ fontSize: '48px', marginBottom: '8px' }}>🔐</div>
          <h3 id="fmTitle" className="fm-title">{title}</h3>
          <p id="fmSubtitle" className="fm-subtitle">{subtitle}</p>
        </div>

        {/* Step 1: Email */}
        <div id="fmStep1" style={shown(1)}>
          <div className="form-group">
            <label htmlFor="fmEmail">Email đã đăng ký</label>{' '}
            <input ref={emailBox} id="fmEmail" type="email" placeholder="yourname@email.com" className="fm-input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <button onClick={() => sendCode()} className="fm-btn-primary" id="fmSendBtn" disabled={sending}>{sending ? 'Đang gửi...' : 'Gửi mã OTP'}</button>
        </div>

        {/* Step 2: OTP */}
        <div id="fmStep2" style={shown(2)}>
          <p className="fm-hint">Nhập mã 6 chữ số đã gửi đến <strong id="fmEmailDisplay">{sentTo}</strong></p>
          <div className="otp-row" role="group" aria-label="Mã OTP 6 chữ số" style={{ display: 'flex', gap: '8px', justifyContent: 'center', marginBottom: '20px' }}>
            {otp.map((d, i) => (
              <input key={i} ref={(el) => { digits.current[i] = el; }} className="otp-input" aria-label={`Số ${i + 1}`} maxLength="1" type="text" inputMode="numeric" pattern="[0-9]"
                value={d} onChange={typeDigit(i)} onKeyDown={backDigit(i)} />
            )).flatMap((el, i) => (i ? [' ', el] : [el]))}
          </div>
          <button onClick={verify} className="fm-btn-primary">Xác nhận</button>
          <p className="fm-resend-hint">Không nhận được? <button onClick={() => sendCode(true)} className="fm-link-btn">Gửi lại</button></p>
        </div>

        {/* Step 3: New password */}
        <div id="fmStep3" style={shown(3)}>
          <div className="form-group" style={{ marginBottom: '16px' }}>
            <label htmlFor="fmNewPass">Mật khẩu mới</label>{' '}
            <input id="fmNewPass" type="password" placeholder="Ít nhất 8 ký tự" minLength="8" className="fm-input" value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: '20px' }}>
            <label htmlFor="fmConfirmPass">Xác nhận mật khẩu</label>{' '}
            <input id="fmConfirmPass" type="password" placeholder="Nhập lại mật khẩu" className="fm-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <button onClick={reset} className="fm-btn-primary">Đặt lại mật khẩu</button>
        </div>

        <div id="fmMsg" role="alert" style={{ display: 'none', padding: '12px 16px', borderRadius: '10px', marginTop: '16px', fontSize: '14px', ...(msg ? MSG_STYLE[msg.error ? 'error' : 'ok'] : {}) }}>{msg?.text}</div>
        <button onClick={onClose} style={{ width: '100%', marginTop: '14px', padding: '10px', background: 'none', border: '1px solid var(--border)', borderRadius: '12px', fontSize: '14px', cursor: 'pointer', color: 'var(--text2)', fontFamily: 'var(--font-family)' }}>Hủy</button>
      </div>
    </div>
  );
}
