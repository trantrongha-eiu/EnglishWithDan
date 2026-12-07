import AuthShell from '../components/AuthShell';
import { api } from '../lib/shell';

// /register (register.html): sign-up is Google-only. mode=register makes the
// backend create the account, then send the student to
// login.html?registered=google to sign in with the Google button there.
function googleSignUp() {
  const params = new URLSearchParams({ mode: 'register' });
  const next = new URLSearchParams(window.location.search).get('next');
  if (next) params.set('next', next); // the backend keeps only safe same-site paths
  window.location.href = `${api()}/auth/google?` + params.toString();
}

const BENEFITS = [
  ['🤖', 'AI chấm Writing', 'Phân tích từng câu theo 4 tiêu chí chuẩn IELTS'],
  ['🔥', 'Reading & Listening luôn "dính"', 'Đề thi thật mới nhất, vào phòng thi gặp lại bài đã luyện'],
  ['📚', 'Ngân hàng đề thật', 'Reading · Listening · Writing cập nhật liên tục'],
  ['📊', 'Theo dõi tiến độ', 'Biết rõ điểm mạnh, điểm yếu từng kỹ năng'],
  ['🎁', 'Dùng thử 3 ngày miễn phí', 'Mở toàn bộ tính năng, không cần thẻ tín dụng'],
];

export default function Register() {
  return (
    <AuthShell>
      <div className="register-card">
        <div className="logo-container">
          <img src="/img/big_logo.png" alt="Daniel Hà English Education" style={{ height: '90px', width: 'auto', display: 'block', margin: '0 auto 8px' }} />
          <p className="tagline">IELTS Practice Platform</p>
        </div>

        <h2 className="welcome-text">Bắt đầu hành trình IELTS! 🚀</h2>
        <p className="subtitle">Tạo tài khoản để truy cập đầy đủ tính năng</p>

        {/* shown on every screen size: the benefits sidebar is hidden below 992px */}
        <div className="register-promo">
          <span className="register-promo-icon" aria-hidden="true">🔥</span>
          <div>
            <strong>Đề Reading &amp; Listening luôn &quot;dính&quot; đề thi thật</strong>
            <span>Dùng thử 3 ngày miễn phí · không cần thẻ tín dụng</span>
          </div>
        </div>

        <div className="social-login">
          <button type="button" className="btn-social google" onClick={googleSignUp}>{' '}
            <i className="fab fa-google"></i>
            {' '}Đăng ký bằng Google{' '}
          </button>
        </div>

        <p className="terms-note">Khi đăng ký, bạn đồng ý với <a href="/terms.html" target="_blank" rel="noopener">Điều khoản dịch vụ</a> và <a href="/privacy.html" target="_blank" rel="noopener">Chính sách bảo mật</a>.</p>

        <div className="login-prompt">
          <p>Đã có tài khoản?{' '}
            <a href="/login.html" className="login-link">Đăng nhập ngay</a>
          </p>
        </div>
      </div>

      <div className="benefits-sidebar">
        <div className="teacher-profile">
          <img src="/img/Dan.jpg" alt="Thầy Daniel Hà" className="teacher-avatar" />
          <div className="teacher-info">
            <div className="teacher-name">Thầy Daniel Hà</div>
            <div className="teacher-title">IELTS Instructor · 8.0 Overall</div>
          </div>
        </div>
        <h3>Tại sao chọn EnglishWithDan?</h3>
        {BENEFITS.map(([icon, title, text]) => (
          <div className="benefit-item" key={title}>
            <div className="benefit-number">{icon}</div>
            <div>
              <h4>{title}</h4>
              <p>{text}</p>
            </div>
          </div>
        ))}
      </div>
    </AuthShell>
  );
}
