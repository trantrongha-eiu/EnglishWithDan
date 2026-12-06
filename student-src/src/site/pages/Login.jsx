import { useEffect, useRef, useState } from 'react';
import AuthShell from '../components/AuthShell';
import ForgotPassword from './login/ForgotPassword';
import { authCall, toast } from './login/auth';
import { api } from '../lib/shell';

// /login (login.html): email/username + password, Google, "Quên mật khẩu?".
// A visitor already signed in is sent on by the template's inline script
// before React starts. The session itself is AuthService's (js/shared/auth-service.js).

const GOOGLE_ERRORS = {
  not_configured: 'Đăng nhập Google hiện chưa khả dụng.',
  google_failed: 'Đăng nhập Google thất bại. Vui lòng thử lại.',
  oauth_state_mismatch: 'Phiên đăng nhập Google đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.',
  banned: 'Tài khoản của bạn đã bị cấm. Vui lòng liên hệ giáo viên để mở khóa.',
  social_auth_failed: 'Đăng nhập Google thất bại. Vui lòng thử lại.',
};

// What the URL says happened before this page: logged out, just signed up, Google failed
function landingNotice(qs, { email, password, google }) {
  const reason = qs.get('reason');
  if (reason === 'inactive') {
    toast('error', 'Phiên đăng nhập hết hạn', 'Bạn đã không đăng nhập trong 10 ngày. Vui lòng đăng nhập lại.');
  } else if (reason === 'replaced') {
    toast('error', 'Đã đăng nhập trên thiết bị khác',
      'Tài khoản của bạn vừa được đăng nhập trên một thiết bị khác nên phiên ở đây đã kết thúc. Mỗi tài khoản chỉ dùng được trên 1 máy tính và 1 điện thoại cùng lúc.', 0);
  } else if (reason === 'banned') {
    toast('banned', 'Tài khoản bị khóa', 'Tài khoản của bạn đã bị cấm. Vui lòng liên hệ giáo viên để mở khóa.', 0);
  }
  // signed up with Google on register.html: one click on the Google button logs in
  if (qs.get('registered') === 'google') {
    google.classList.add('just-registered');
    google.scrollIntoView({ block: 'center' });
    google.focus();
    toast('success', 'Đăng ký thành công 🎉', 'Bấm "Đăng nhập bằng Google" để đăng nhập và bắt đầu học ngay.');
  }
  if (qs.get('registered') === '1') {
    if (qs.get('email')) email.value = qs.get('email');
    password.focus();
    toast('success', 'Đăng ký thành công 🎉', 'Nhập mật khẩu để đăng nhập và bắt đầu học ngay.');
  }
  const error = qs.get('error');
  if (error && GOOGLE_ERRORS[error]) toast('error', 'Đăng nhập Google thất bại', GOOGLE_ERRORS[error]);
}

export default function Login() {
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const email = useRef(null);
  const password = useRef(null);
  const google = useRef(null);
  const forgotLink = useRef(null);

  useEffect(() => {
    landingNotice(new URLSearchParams(window.location.search), { email: email.current, password: password.current, google: google.current });
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const AS = window.AuthService;
      const data = await authCall('/auth/login', {
        email: email.current.value.trim(), password: password.current.value,
        deviceId: AS?.getDeviceId ? AS.getDeviceId() : '',
      });
      AS.login(data.token, data.user);
      // never clicked the verification link: no trial yet → the verify page
      if (data.user && data.user.emailVerified === false) {
        window.location.href = 'verify-email.html?email=' + encodeURIComponent(data.user.email || '');
        return;
      }
      window.location.href = AS.getPostLoginRedirect(data.user);
    } catch (err) {
      console.error('Login error:', err);
      if (err.coldStart) {
        toast('error', 'Server đang khởi động', 'Server đang khởi động lại (thường mất khoảng 30 giây), vui lòng thử lại.');
      } else if (err.body) {
        if (err.body.message && err.body.message.includes('bị cấm')) toast('banned', 'Tài khoản bị khóa', 'Vui lòng liên hệ giáo viên để mở khóa.', 0);
        else toast('error', 'Đăng nhập thất bại', err.body.message || 'Vui lòng thử lại.');
      } else {
        toast('error', 'Lỗi kết nối', 'Không kết nối được server! Vui lòng thử lại.');
      }
    } finally {
      setBusy(false);
    }
  };

  const googleLogin = () => {
    const next = window.AuthService?.getSafeNext();
    window.location.href = api() + '/auth/google' + (next ? '?next=' + encodeURIComponent(next.url) : '');
  };

  return (
    <AuthShell>
      <div className="login-card">
        <div className="logo-container">
          <img src="/img/big_logo.png" alt="Daniel Hà English Education" style={{ height: '90px', width: 'auto', display: 'block', margin: '0 auto 8px' }} />
          <p className="tagline">IELTS Practice Platform</p>
        </div>

        <h2 className="welcome-text">Chào mừng trở lại! 👋</h2>
        <p className="subtitle">Đăng nhập để tiếp tục luyện tập</p>

        <form className="login-form" id="loginForm" onSubmit={submit}>
          <div className="form-group">
            <label htmlFor="email">Email hoặc Username</label>
            <div className="input-wrapper">
              <i className="fas fa-user input-icon"></i>{' '}
              <input ref={email} type="text" id="email" name="email" placeholder="Nhập email hoặc username" required />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="password">Mật khẩu</label>
            <div className="input-wrapper">
              <i className="fas fa-lock input-icon"></i>{' '}
              <input ref={password} type={showPass ? 'text' : 'password'} id="password" name="password" placeholder="Nhập mật khẩu" required />{' '}
              <button type="button" className="toggle-password" onClick={() => setShowPass(!showPass)}>{' '}
                <i className={showPass ? 'fas eye-icon fa-eye-slash' : 'fas fa-eye eye-icon'}></i>{' '}
              </button>
            </div>
          </div>

          <div className="form-options">
            <label className="remember-me">{' '}
              <input type="checkbox" id="remember" />{' '}
              <span>Ghi nhớ đăng nhập</span>{' '}
            </label>{' '}
            <a ref={forgotLink} href="#" className="forgot-password" onClick={(e) => { e.preventDefault(); setForgot(true); }}>Quên mật khẩu?</a>
          </div>

          <button type="submit" className="btn-login" disabled={busy}>
            {busy ? <span>Đang đăng nhập...</span> : <>{' '}<span>Đăng Nhập</span>{' '}<i className="fas fa-arrow-right arrow-icon"></i>{' '}</>}
          </button>
        </form>

        {/* the old in-card toast; toasts come from js/shared/toast.js now */}
        <div className="login-toast" id="loginToast">
          <div className="toast-icon" id="toastIcon"></div>
          <div className="toast-body">
            <div className="toast-title" id="toastTitle"></div>
            <div className="toast-msg" id="toastMsg"></div>
          </div>
        </div>

        <div className="divider">
          <span>HOẶC</span>
        </div>

        <div className="social-login">
          <button ref={google} className="btn-social google" onClick={googleLogin}>{' '}
            <i className="fab fa-google"></i>
            {' '}Đăng nhập bằng Google{' '}
          </button>
        </div>

        <div className="register-prompt">
          <p>Chưa có tài khoản?{' '}
            <a href="/register.html" className="register-link">Đăng ký miễn phí</a>
          </p>
        </div>
      </div>

      <ForgotPassword open={forgot} onClose={() => { setForgot(false); forgotLink.current?.focus(); }}
        onReset={(addr) => { if (email.current && addr) email.current.value = addr; password.current?.focus(); }} />

      <div className="features-sidebar">
        <h3>Tại sao chọn Daniel Hà?</h3>
        <div className="feature-item">
          <div className="feature-icon">🤖</div>
          <div>
            <h4>AI chấm Writing</h4>
            <p>Phân tích từng câu, 4 tiêu chí chuẩn IELTS</p>
          </div>
        </div>
        <div className="feature-item">
          <div className="feature-icon">📚</div>
          <div>
            <h4>Luyện đủ 4 kỹ năng</h4>
            <p>Reading, Listening, Writing, Speaking</p>
          </div>
        </div>
        <div className="feature-item">
          <div className="feature-icon">📊</div>
          <div>
            <h4>Theo dõi tiến độ</h4>
            <p>Biết rõ điểm mạnh, điểm yếu</p>
          </div>
        </div>
      </div>
    </AuthShell>
  );
}
