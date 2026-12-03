import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';

// /ban-quyen (ban-quyen.html): Bản quyền & DMCA. Static text; page styles stay in site/ban-quyen.html.
export default function BanQuyen() {
  return (
    <>
      <Header links={siteLinks(null, { deThi: true })} mobile={siteMobile(null, { deThi: true, consult: false })}
        cta={<><LoginCta /><ConsultButton /></>} />

      <main className="legal-wrap">
        <h1>Bản quyền &amp; DMCA</h1>
        <p className="legal-updated">Cập nhật lần cuối: 2026-11-04 · Áp dụng cho website ieltsthayha.com và ứng dụng học tập EnglishWithDan.</p>

        {/* THAY: dán mã huy hiệu DMCA.com (có ID của trang) vào đây sau khi đăng ký tại dmca.com */}
        <div id="dmca-badge"></div>

        <h2>1. Nội dung thuộc bản quyền của EnglishWithDan</h2>
        <p>Các nội dung sau do EnglishWithDan / Daniel Hà English Center biên soạn và giữ toàn bộ bản quyền:</p>
        <ul>
          <li>Lời giải thích đáp án, bản dịch, phân tích từ vựng và ngữ pháp bằng tiếng Việt cho từng câu hỏi Reading, Listening;</li>
          <li>Transcript đã biên tập, bài tập chép chính tả (dictation), điền từ, shadowing, flashcard và bộ từ vựng theo chủ đề;</li>
          <li>Bài giảng, khóa học Writing / Speaking, bài mẫu, template và video của giáo viên;</li>
          <li>Giao diện, mã nguồn, cơ sở dữ liệu, hình minh họa tự vẽ, logo và thương hiệu EnglishWithDan.</li>
        </ul>
        <p>Không được sao chép, tải xuống hàng loạt (scraping), đăng lại, bán lại hoặc dùng để huấn luyện mô hình AI khi chưa có sự đồng ý bằng văn bản của chúng tôi. Mỗi lần vi phạm bị phát hiện, chúng tôi có thể khóa tài khoản liên quan và gửi yêu cầu gỡ bỏ (DMCA takedown) tới nhà cung cấp hosting, công cụ tìm kiếm và mạng xã hội đang lưu trữ bản sao.</p>

        <h2>2. Tài liệu của bên thứ ba</h2>
        <p>Một số đề luyện tập (ví dụ các bài đọc, bài nghe trong bộ Cambridge IELTS hoặc các đề sưu tầm) thuộc bản quyền của tác giả và nhà xuất bản tương ứng. Chúng tôi sử dụng chúng cho mục đích luyện tập, kèm lời giải thích do chúng tôi tự biên soạn, và tôn trọng quyền của chủ sở hữu. Nếu bạn là chủ sở hữu và không đồng ý với việc sử dụng này, vui lòng gửi yêu cầu theo mục 3 — chúng tôi sẽ gỡ nội dung liên quan.</p>

        <h2>3. Gửi yêu cầu gỡ bỏ nội dung (DMCA takedown)</h2>
        <p>Nếu bạn cho rằng một nội dung trên ieltsthayha.com vi phạm bản quyền của bạn, hãy gửi email tới <a href="mailto:tranhaforwork@gmail.com">tranhaforwork@gmail.com</a> với tiêu đề “DMCA” và các thông tin sau:</p>
        <ol>
          <li>Mô tả tác phẩm bị vi phạm (tên sách/đề, nhà xuất bản, đường dẫn tới bản gốc nếu có);</li>
          <li>Đường dẫn chính xác tới nội dung trên trang của chúng tôi, hoặc tên đề / tên bài cụ thể;</li>
          <li>Họ tên, địa chỉ, số điện thoại và email liên hệ của bạn;</li>
          <li>Tuyên bố rằng bạn tin một cách thiện chí rằng việc sử dụng nội dung đó không được chủ sở hữu, đại diện của chủ sở hữu hoặc pháp luật cho phép;</li>
          <li>Tuyên bố rằng thông tin trong yêu cầu là chính xác và bạn là chủ sở hữu hoặc được ủy quyền hành động thay mặt chủ sở hữu;</li>
          <li>Chữ ký (điện tử hoặc tay) của bạn.</li>
        </ol>
        <p>Chúng tôi phản hồi trong vòng 5 ngày làm việc. Với yêu cầu hợp lệ, nội dung liên quan sẽ được ẩn ngay trong thời gian xem xét.</p>

        <h2>4. Phản đối yêu cầu gỡ bỏ (counter-notice)</h2>
        <p>Nếu nội dung bạn đăng (ví dụ bài viết, bài nói gửi lên nền tảng) bị gỡ do nhầm lẫn, bạn có thể gửi phản đối tới cùng địa chỉ email, nêu rõ nội dung bị gỡ, lý do bạn cho rằng việc gỡ bỏ là nhầm lẫn, thông tin liên hệ và chữ ký của bạn.</p>

        <h2>5. Báo cáo bản sao trái phép nội dung của EnglishWithDan</h2>
        <p>Nếu bạn thấy lời giải, bài giảng hay tài liệu của EnglishWithDan bị đăng lại ở nơi khác mà không ghi nguồn, xin gửi đường dẫn cho chúng tôi qua email hoặc Zalo <a href="https://zalo.me/0914769618" target="_blank" rel="noopener">0914 769 618</a>. Cảm ơn bạn đã giúp bảo vệ công sức của giáo viên.</p>

        <div className="legal-note">Xem thêm: <a href="/terms">Điều khoản dịch vụ</a> · <a href="/privacy">Chính sách bảo mật</a></div>
      </main>

      <Footer variant="simple" />
      <ConsultModal />
    </>
  );
}
