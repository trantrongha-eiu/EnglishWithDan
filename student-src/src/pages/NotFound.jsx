import { Link, useLocation } from 'react-router-dom';

// An /app/… address that no route knows (old bookmark, mistyped link).
// Styles: playful.css "APP 404" block.
export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <div className="app-404">
      <div className="app-404-card">
        <div className="app-404-icon" aria-hidden="true">🔍</div>
        <span className="app-404-code">Lỗi 404</span>
        <h2 className="app-404-title">Không tìm thấy trang này</h2>
        <p className="app-404-msg">
          Đường dẫn <code>/app{pathname}</code> không có hoặc đã được đổi.
          Có thể bạn mở từ một link cũ — chọn trang bên dưới để học tiếp nhé.
        </p>
        <div className="app-404-actions">
          <Link to="/dashboard" className="app-404-btn is-main"><i className="fas fa-house" /> Về Trang chủ</Link>
          <Link to="/classroom" className="app-404-btn"><i className="fas fa-school" /> Lớp học</Link>
        </div>
      </div>
    </div>
  );
}
