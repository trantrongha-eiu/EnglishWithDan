import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer, { ZaloFloat } from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';
import { openConsult } from '../lib/shell';
import { useState } from 'react';

// /contact (contact.html): Liên hệ: contact details, the consult form button, FAQ.
const FAQ = [
  ["Khóa học phù hợp với người mất gốc không?",
    "Có. Thầy Daniel có khóa dành riêng cho người chưa có nền tảng, bắt đầu từ phát âm và ngữ pháp cơ bản nhất."],
  ["Học phí bao nhiêu?",
    "Học phí tuỳ theo khóa và hình thức học. Giao tiếp từ 900.000đ/tháng, IELTS Speaking từ 2.500.000đ/khóa. Điền form để được báo giá chi tiết."],
  ["Học online hay offline?",
    "Thầy dạy cả online (Zoom/Google Meet) và offline (TP.HCM). Bạn có thể chọn hình thức phù hợp với lịch trình cá nhân."],
  ["Có cam kết đầu ra không?",
    "Cam kết đầu ra chỉ áp dụng cho học viên học kèm 1-1 với thầy Daniel: nếu chưa đạt band mục tiêu sau khi hoàn thành lộ trình, học viên được học lại miễn phí cho đến khi đạt. Với các lớp nhóm, trung tâm không cam kết band điểm — nỗ lực khác nhau tạo ra kết quả khác nhau, và giáo viên luôn theo sát, chấm chữa bài để bạn tiến bộ nhanh nhất."],
  ["Lớp học có bao nhiêu người?",
    "Tối đa 12 học viên mỗi lớp. Thầy cũng nhận học 1–1 cho các bạn cần lộ trình riêng hoặc muốn tăng tốc nhanh hơn."],
  ["Làm thế nào để đăng ký?",
    "Điền form tư vấn phía trên hoặc nhắn Zalo 0914 769 618. Thầy sẽ liên hệ trong vòng 24 giờ để sắp xếp buổi tư vấn miễn phí."],
];

// One answer open at a time (same markup/classes as before)
function Faq() {
  const [open, setOpen] = useState(-1);
  return (
    <div className="faq-grid">
      {FAQ.map(([q, a], i) => (
        <div key={q} className="faq-item">
          <button className={i === open ? 'faq-question open' : 'faq-question'} onClick={() => setOpen(i === open ? -1 : i)}>
            {' '}{q}{' '}
            <i className="fas fa-chevron-down chevron"></i>{' '}
          </button>
          <div className={i === open ? 'faq-answer open' : 'faq-answer'}>{a}</div>
        </div>
      ))}
    </div>
  );
}

export default function Contact() {
  return (
    <>
      <Header links={siteLinks('/contact.html')} mobile={siteMobile('/contact.html')}
        cta={<><LoginCta /><ConsultButton /></>} />

      {/* ════════════════════ PAGE HERO ════════════════════ */}
      <div className="page-hero">
        <div className="page-hero-inner">
          <div className="breadcrumb">
            <a href="/index.html">Trang chủ</a>{' '}
            <i className="fas fa-chevron-right" style={{ fontSize: '10px' }}></i>{' '}
            <span>Liên hệ</span>
          </div>
          <h1>Liên hệ &amp; Tư vấn miễn phí</h1>
          <p>Để lại thông tin, thầy Daniel Hà sẽ liên hệ tư vấn lộ trình học phù hợp nhất cho bạn — không áp lực, không phí.</p>
        </div>
      </div>

      {/* ════════════════════ QUICK CONTACTS ════════════════════ */}
      <div className="quick-contacts">
        <a href="tel:0914769618" className="qc-card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="qc-icon" style={{ background: '#eff6ff', color: 'var(--blue)' }}><i className="fas fa-phone-alt"></i></div>
          <div>
            <h3>Gọi điện / Zalo</h3>
            <p>0914 769 618</p>
          </div>
        </a>{' '}
        <a href="mailto:tranhaforwork@gmail.com" className="qc-card" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="qc-icon" style={{ background: '#f0fdf4', color: '#16a34a' }}><i className="fas fa-envelope"></i></div>
          <div>
            <h3>Email</h3>
            <p>tranhaforwork@gmail.com</p>
          </div>
        </a>
        <div className="qc-card">
          <div className="qc-icon" style={{ background: '#fff7ed', color: '#ea580c' }}><i className="fas fa-clock"></i></div>
          <div>
            <h3>Giờ tư vấn</h3>
            <p>Thứ 2 – Thứ 7 · 8:00 – 21:00</p>
          </div>
        </div>
      </div>

      {/* ════════════════════ CONTACT FORM ════════════════════ */}
      <section className="contact-section" style={{ marginTop: '40px' }}>
        <div className="contact-wrap">
          <div className="contact-left">
            <h2>Đăng ký tư vấn<br />miễn phí ngay hôm nay</h2>
            <p>Điền form bên cạnh, thầy Daniel Hà sẽ liên hệ tư vấn lộ trình học phù hợp nhất với bạn — hoàn toàn miễn phí, không áp lực.</p>
            <div className="contact-info-list">
              <div className="contact-info-item">
                <div className="ci-icon"><i className="fas fa-phone-alt"></i></div>
                <div><div>Hotline / Zalo</div><strong>0914 769 618</strong></div>
              </div>
              <div className="contact-info-item">
                <div className="ci-icon"><i className="fab fa-facebook-f"></i></div>
                <div><div>Facebook</div><strong>facebook.com/EnglishWithDan</strong></div>
              </div>
              <div className="contact-info-item">
                <div className="ci-icon"><i className="fas fa-map-marker-alt"></i></div>
                <div><div>Địa chỉ</div><strong>1239 Đ. Mỹ Phước – Tân Vạn, Bình Dương, TP.HCM</strong></div>
              </div>
              <div className="contact-info-item">
                <div className="ci-icon"><i className="fas fa-clock"></i></div>
                <div><div>Giờ tư vấn</div><strong>T2–T7 · 8:00 – 21:00</strong></div>
              </div>
            </div>
            <div className="map-embed">
              <iframe src="https://maps.google.com/maps?q=Chung%20c%C6%B0%20Minh%20Qu%E1%BB%91c%20Plaza%2C%201239%20%C4%90.%20M%E1%BB%B9%20Ph%C6%B0%E1%BB%9Bc%20-%20T%C3%A2n%20V%E1%BA%A1n%2C%20B%C3%ACnh%20D%C6%B0%C6%A1ng&amp;hl=vi&amp;z=16&amp;output=embed" title="Bản đồ: 1239 Đ. Mỹ Phước – Tân Vạn, Bình Dương" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen></iframe>
            </div>
          </div>

          <div className="form-card">
            <h3><i className="fas fa-paper-plane" style={{ color: 'var(--blue)' }}></i> Gửi thông tin tư vấn</h3>
            <p style={{ color: 'var(--gray)', fontSize: '14px', lineHeight: '1.7', margin: '0 0 22px' }}>Để lại thông tin, thầy Daniel Hà sẽ liên hệ tư vấn lộ trình học phù hợp — hoàn toàn miễn phí, không áp lực.</p>
            <button type="button" className="form-submit" onClick={() => openConsult()}>{' '}
              <i className="fas fa-paper-plane"></i> Gửi đăng ký tư vấn{' '}
            </button>
          </div>
        </div>
      </section>

      {/* ════════════════════ FAQ ════════════════════ */}
      <section className="faq-section">
        <div className="section-head" style={{ textAlign: 'center', maxWidth: '560px', margin: '0 auto' }}>
          <div className="section-tag">FAQ</div>
          <h2 className="section-title">Câu hỏi thường gặp</h2>
        </div>
        <Faq />
      </section>


      <Footer variant="full" />
      <ConsultModal />
      <ZaloFloat />
    </>
  );
}
