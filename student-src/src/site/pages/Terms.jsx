import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';

// /terms (terms.html): Điều khoản sử dụng. Static text; page styles stay in site/terms.html.
export default function Terms() {
  return (
    <>
      <Header links={siteLinks()} mobile={siteMobile(null, { consult: false })}
        cta={<><LoginCta /><ConsultButton /></>} />

      <main className="legal-wrap">
        <h1>Điều khoản dịch vụ</h1>
        <p className="legal-updated">Cập nhật lần cuối: 2026-07-10 · Áp dụng cho website và ứng dụng học tập EnglishWithDan.</p>

        <h2>1. Chấp nhận điều khoản</h2>
        <p>Khi tạo tài khoản hoặc sử dụng bất kỳ tính năng nào của EnglishWithDan (luyện Reading, Listening, Writing, Speaking, từ vựng, hoặc các khóa học đi kèm), bạn đồng ý với các điều khoản trong trang này. Nếu không đồng ý, vui lòng không sử dụng dịch vụ.</p>

        <h2>2. Mô tả dịch vụ</h2>
        <p>EnglishWithDan cung cấp nền tảng luyện thi IELTS trực tuyến, bao gồm bài luyện tập theo từng kỹ năng, chấm điểm/gợi ý bằng AI (hỗ trợ bởi Gemini), và các khóa học đi kèm do giáo viên phụ trách. Một số tính năng yêu cầu tài khoản trả phí (gói Premium/Nâng cấp).</p>

        <h2>3. Tài khoản người dùng</h2>
        <ul>
          <li>Bạn chịu trách nhiệm giữ bí mật mật khẩu và mọi hoạt động diễn ra dưới tài khoản của mình.</li>
          <li>Thông tin đăng ký (họ tên, email, số điện thoại) cần chính xác để chúng tôi liên hệ hỗ trợ hoặc xử lý học phí khi cần.</li>
          <li>Chúng tôi có quyền tạm khóa tài khoản vi phạm điều khoản hoặc có dấu hiệu gian lận/lạm dụng hệ thống.</li>
        </ul>

        <h2>4. Học phí và thanh toán</h2>
        <p>Học phí cho các gói Premium/khóa học được thông báo trực tiếp trên trang hoặc qua tư vấn viên trước khi thanh toán. Các giao dịch chuyển khoản được đối soát thủ công bởi đội ngũ quản trị; vui lòng giữ lại biên lai/ảnh chụp giao dịch cho đến khi được xác nhận trên hệ thống.</p>

        <h2>5. Nội dung do AI tạo ra</h2>
        <p>Điểm số và nhận xét từ AI (bao gồm điểm Speaking, Writing) mang tính chất tham khảo để hỗ trợ luyện tập, không phải kết quả thi IELTS chính thức và không được IDP/British Council/Cambridge công nhận. Một số chỉ số (ví dụ điểm Pronunciation trong phần Speaking) được ước tính gián tiếp và có thể không phản ánh đầy đủ khả năng phát âm thực tế — chi tiết được ghi chú ngay tại màn hình kết quả.</p>

        <h2>6. Sở hữu trí tuệ</h2>
        <p>Lời giải thích, bản dịch, bài giảng, bài mẫu, video, giao diện và tài liệu do EnglishWithDan / Daniel Hà English Center biên soạn thuộc bản quyền của chúng tôi. Không sao chép, phân phối lại hoặc sử dụng cho mục đích thương mại khi chưa có sự đồng ý bằng văn bản. Một số đề luyện tập thuộc bản quyền của tác giả, nhà xuất bản tương ứng — xem <a href="/ban-quyen">Bản quyền &amp; DMCA</a> để biết chi tiết và cách gửi yêu cầu gỡ bỏ.</p>

        <h2>7. Giới hạn trách nhiệm</h2>
        <p>Dịch vụ được cung cấp trên nguyên tắc "hiện có". Chúng tôi nỗ lực đảm bảo tính chính xác của nội dung và độ ổn định của hệ thống, nhưng không đảm bảo dịch vụ không gián đoạn hoặc không có lỗi.</p>

        <h2>8. Liên hệ</h2>
        <p>Mọi thắc mắc về điều khoản dịch vụ, vui lòng liên hệ <a href="tel:0914769618">0914 769 618</a> hoặc <a href="mailto:tranhaforwork@gmail.com">tranhaforwork@gmail.com</a>.</p>
      </main>

      <Footer variant="simple" />
      <ConsultModal />
    </>
  );
}
