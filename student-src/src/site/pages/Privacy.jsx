import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';

// /privacy (privacy.html): Chính sách bảo mật. Static text; the legal-review
// note and the page styles stay in site/privacy.html's head.
export default function Privacy() {
  return (
    <>
      <Header links={siteLinks()} mobile={siteMobile(null, { consult: false })}
        cta={<><LoginCta /><ConsultButton /></>} />

      <main className="legal-wrap">
        <h1>Chính sách bảo mật</h1>
        <p className="legal-updated">Cập nhật lần cuối: 2026-07-10 · Áp dụng cho website và ứng dụng học tập EnglishWithDan.</p>

        <h2>1. Dữ liệu chúng tôi thu thập</h2>
        <ul>
          <li><strong>Thông tin tài khoản:</strong> họ tên, email, số điện thoại, mật khẩu (được mã hóa), ảnh đại diện (nếu tải lên).</li>
          <li><strong>Dữ liệu học tập:</strong> bài làm Reading/Listening/Writing/Speaking, điểm số, lịch sử luyện tập, streak, sổ từ vựng.</li>
          <li><strong>Dữ liệu thanh toán:</strong> thông tin học phí và trạng thái chuyển khoản (chúng tôi không lưu trữ số thẻ ngân hàng).</li>
          <li><strong>Dữ liệu kỹ thuật:</strong> nhật ký đăng nhập, loại trình duyệt, để phục vụ bảo mật và khắc phục lỗi.</li>
        </ul>

        <h2>2. Cách chúng tôi sử dụng dữ liệu</h2>
        <ul>
          <li>Vận hành tài khoản, lưu tiến độ học tập và hiển thị lịch sử luyện tập của bạn.</li>
          <li>Chấm điểm/gợi ý bài Writing và Speaking bằng công nghệ AI của bên thứ ba (Google Gemini) — bài làm dạng văn bản có thể được gửi đến dịch vụ này để phân tích.</li>
          <li>Liên hệ tư vấn lộ trình học, nhắc học phí, hoặc hỗ trợ kỹ thuật khi cần.</li>
          <li>Cải thiện chất lượng nội dung và trải nghiệm học tập.</li>
        </ul>

        <h2>3. Chia sẻ dữ liệu với bên thứ ba</h2>
        <p>Chúng tôi sử dụng các dịch vụ hạ tầng sau để vận hành nền tảng, mỗi dịch vụ chỉ nhận dữ liệu cần thiết cho chức năng tương ứng:</p>
        <ul>
          <li><strong>Cloudinary</strong> — lưu trữ ảnh đại diện người dùng.</li>
          <li><strong>Google OAuth</strong> — xác thực đăng nhập nếu bạn chọn "Đăng nhập bằng Google".</li>
          <li><strong>Google Gemini AI</strong> — chấm điểm/gợi ý cho bài Writing và bản ghi Speaking.</li>
          <li><strong>MongoDB / Render</strong> — lưu trữ cơ sở dữ liệu và vận hành máy chủ.</li>
        </ul>
        <p>Chúng tôi không bán dữ liệu cá nhân của bạn cho bên thứ ba vì mục đích quảng cáo.</p>

        <h2>4. Lưu trữ và bảo mật</h2>
        <p>Mật khẩu được mã hóa (hash) trước khi lưu trữ. Chúng tôi áp dụng các biện pháp bảo mật hợp lý để bảo vệ dữ liệu, tuy nhiên không có hệ thống nào an toàn tuyệt đối 100%.</p>

        <h2>5. Quyền của bạn</h2>
        <p>Bạn có thể yêu cầu xem, chỉnh sửa hoặc xóa dữ liệu cá nhân của mình bất cứ lúc nào bằng cách liên hệ với chúng tôi. Bạn cũng có thể tự cập nhật hồ sơ trong trang Tài khoản.</p>

        <h2>6. Liên hệ</h2>
        <p>Mọi câu hỏi về chính sách bảo mật, vui lòng liên hệ <a href="tel:0914769618">0914 769 618</a> hoặc <a href="mailto:tranhaforwork@gmail.com">tranhaforwork@gmail.com</a>.</p>
      </main>

      <Footer variant="simple" />
      <ConsultModal />
    </>
  );
}
