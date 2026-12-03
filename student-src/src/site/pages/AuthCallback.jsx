// /auth-callback (auth-callback.html), css/auth-callback.css. The sign-in
// itself is authCallback/finish.js; this draws its outcome. The build prints
// the "Đang đăng nhập..." card (no outcome).
export default function AuthCallback({ outcome = { busy: true } }) {
  if (outcome.error === 'bad_reply') {
    return (
      <div className="card" id="card">
        <h2 style={{ color: '#ef4444' }}>Lỗi xử lý phản hồi</h2>
        <p>Vui lòng thử lại</p>
        <a href="/login.html" className="btn">Quay lại đăng nhập</a>
      </div>
    );
  }
  if (outcome.error) {
    return (
      <div className="card error-state" id="card">
        <div className="spinner"></div>
        <h2>Đăng nhập thất bại</h2>
        <p>{outcome.error === 'not_configured' ? 'Google OAuth chưa được cấu hình.' : 'Đã xảy ra lỗi. Vui lòng thử lại.'}</p>
        <a href="/login.html" className="btn">Quay lại đăng nhập</a>
      </div>
    );
  }
  return (
    <div className="card" id="card">
      <div className="spinner"></div>
      <h2>Đang đăng nhập...</h2>
      <p>Vui lòng chờ trong giây lát</p>
    </div>
  );
}
