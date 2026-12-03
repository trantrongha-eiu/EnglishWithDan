import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer, { ZaloFloat } from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';
import { imgFallback, openConsult } from '../lib/shell';
// /about (about.html): Về chúng tôi: the teacher, results, why us. Static content.
export default function About() {
  return (
    <>
      <Header links={siteLinks('/about.html')} mobile={siteMobile('/about.html')}
        cta={<><LoginCta /><ConsultButton /></>} />

      {/* ════════════════════ PAGE HERO ════════════════════ */}
      <div className="page-hero">
        <div className="page-hero-inner">
          <div className="breadcrumb">
            <a href="/index.html">Trang chủ</a>{' '}
            <i className="fas fa-chevron-right" style={{ fontSize: '10px' }}></i>{' '}
            <span>Về chúng tôi</span>
          </div>
          <h1>Về Daniel Hà English Center</h1>
          <p>Hơn 4 năm đồng hành cùng học viên chinh phục IELTS và giao tiếp tiếng Anh tự tin.</p>
        </div>
      </div>

      {/* ════════════════════ STATS BAR ════════════════════ */}
      <div className="stats-bar">
        <div className="stat-item"><strong>100+</strong><span>Học viên đã học</span></div>
        <div className="stat-item"><strong>8.0</strong><span>IELTS của thầy Daniel</span></div>
        <div className="stat-item"><strong>4+</strong><span>Năm kinh nghiệm</span></div>
        <div className="stat-item"><strong>1-1</strong><span>Cam kết đầu ra khi học kèm</span></div>
      </div>

      {/* ════════════════════ TEACHER PROFILE ════════════════════ */}
      <section id="teacher">
        <div className="teacher-wrap">
          <div className="teacher-img">
            <img src="/img/certificate.jpg" alt="Thầy Daniel Hà" onError={imgFallback} />
            <div className="teacher-badge-wrap">
              <div className="t-badge">
                <div className="dot" style={{ background: '#eff6ff', color: 'var(--blue)' }}>🎓</div>
                <div>IELTS 8.0<br /><small style={{ color: 'var(--gray)', fontWeight: '400' }}>IDP Certified</small></div>
              </div>
              <div className="t-badge">
                <div className="dot" style={{ background: '#f0fdf4', color: '#16a34a' }}>🏆</div>
                <div>4+ năm kinh nghiệm</div>
              </div>
            </div>
          </div>

          <div className="teacher-info">
            <div className="section-tag">Về giáo viên</div>
            <h2>Thầy <span style={{ color: 'var(--blue)' }}>Daniel Hà</span></h2>
            <p className="teacher-name-en">IELTS Instructor &amp; English Coach</p>
            <p>
              Thầy Daniel Hà là giảng viên IELTS với chứng chỉ Overall 8.0 (IDP &amp; British Council),
              hơn 4 năm kinh nghiệm giảng dạy, đã đồng hành cùng hơn 100 học viên chinh phục mục tiêu IELTS.
              Phong cách giảng dạy thực tế, gần gũi và truyền cảm hứng — học viên không chỉ học từ vựng mà hiểu cách tư duy bằng tiếng Anh.
            </p>
            <div className="certs-grid">
              <div className="cert-item">
                <span className="cert-icon">🎓</span>
                <div>
                  <strong>IELTS 8.0 Overall</strong>
                  <div>IDP &amp; British Council</div>
                </div>
              </div>
              <div className="cert-item">
                <span className="cert-icon">📜</span>
                <div>
                  <strong>Graduated from </strong>
                    <div>Eastern International University</div>
                </div>
              </div>
              <div className="cert-item">
                <span className="cert-icon">🏅</span>
                <div>
                  <strong>TESOL</strong>
                  <div>Chứng chỉ giảng dạy quốc tế</div>
                </div>
              </div>
              <div className="cert-item">
                <span className="cert-icon">⭐</span>
                <div>
                  <strong>100+ học viên</strong>
                  <div>Đồng hành từ mất gốc đến 7.5</div>
                </div>
              </div>
            </div>
            <a href="/contact.html" className="btn btn-red btn-lg">{' '}
              <i className="fas fa-calendar-alt"></i> Đăng ký tư vấn 1–1 miễn phí{' '}
            </a>
          </div>
        </div>
      </section>

      {/* ════════════════════ WHY US ════════════════════ */}
      <section className="why-section">
        <div className="section-head" style={{ textAlign: 'center', maxWidth: '600px', margin: '0 auto 48px' }}>
          <div className="section-tag">Tại sao chọn chúng tôi</div>
          <h2 className="section-title">Học tiếng Anh đúng cách — kết quả thật</h2>
        </div>
        <div className="why-grid">
          <div className="why-card">
            <div className="why-icon" style={{ background: '#eff6ff', color: 'var(--blue)' }}><i className="fas fa-route"></i></div>
            <h3>Lộ trình cá nhân hoá</h3>
            <p>Đánh giá trình độ đầu vào, xây lộ trình riêng phù hợp mục tiêu và thời gian của từng học viên.</p>
          </div>
          <div className="why-card">
            <div className="why-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}><i className="fas fa-chalkboard-teacher"></i></div>
            <h3>Giáo viên IELTS 8.0</h3>
            <p>Thầy Daniel Hà chứng chỉ IELTS 8.0, kinh nghiệm 4+ năm, phong cách giảng dễ hiểu và truyền động lực.</p>
          </div>
          <div className="why-card">
            <div className="why-icon" style={{ background: '#f0fdf4', color: '#16a34a' }}><i className="fas fa-laptop-code"></i></div>
            <h3>Nền tảng học tập riêng</h3>
            <p>Hệ thống luyện thi IELTS tích hợp AI — luyện Reading, Listening, Writing, Speaking mọi lúc, mọi nơi.</p>
          </div>
          <div className="why-card">
            <div className="why-icon" style={{ background: '#fff7ed', color: '#ea580c' }}><i className="fas fa-trophy"></i></div>
            <h3>Nỗ lực khác nhau, kết quả khác nhau</h3>
            <p>Không có phép màu nào thay được việc luyện tập mỗi ngày. Bạn bỏ công bao nhiêu, band điểm sẽ đáp lại bấy nhiêu – và chúng tôi đồng hành cùng bạn ở từng bước.</p>
          </div>
          <div className="why-card">
            <div className="why-icon" style={{ background: '#fef2f2', color: 'var(--red)' }}><i className="fas fa-users"></i></div>
            <h3>Lớp học nhỏ, sát sao</h3>
            <p>Tối đa 6–10 học viên mỗi lớp. Thầy có thể theo dõi sát tiến độ từng người và điều chỉnh kịp thời.</p>
          </div>
          <div className="why-card">
            <div className="why-icon" style={{ background: '#f0f9ff', color: '#0284c7' }}><i className="fas fa-clock"></i></div>
            <h3>Lịch học linh hoạt</h3>
            <p>Học buổi tối, cuối tuần hoặc theo lịch thoả thuận. Phù hợp cả người đi làm và sinh viên.</p>
          </div>
        </div>
      </section>

      {/* ════════════════════ 4 SKILLS ════════════════════ */}
      <section>
        <div className="section-head" style={{ textAlign: 'center', maxWidth: '600px', margin: '0 auto 48px' }}>
          <div className="section-tag">Nội dung đào tạo</div>
          <h2 className="section-title">Luyện đủ 4 kỹ năng IELTS</h2>
        </div>
        <div className="skills-grid">
          <div className="skill-card">
            <div className="skill-icon">🎤</div>
            <h3>Speaking</h3>
            <p>Phát âm chuẩn, fluency, từ vựng band 7+. Chiến lược trả lời Part 1, 2, 3. Mock test và AI feedback.</p>
          </div>
          <div className="skill-card">
            <div className="skill-icon">✏️</div>
            <h3>Writing</h3>
            <p>Task 1 biểu đồ/sơ đồ, Task 2 luận văn band 7. Cấu trúc bài viết, cohesion, coherence thực chiến.</p>
          </div>
          <div className="skill-card">
            <div className="skill-icon">📖</div>
            <h3>Reading</h3>
            <p>Kỹ thuật Skimming, Scanning, 14 dạng câu hỏi. 3 passage chuẩn thi với chấm điểm tự động.</p>
          </div>
          <div className="skill-card">
            <div className="skill-icon">🎧</div>
            <h3>Listening</h3>
            <p>4 sections audio chuẩn IELTS. Dự đoán đáp án, điền vào bảng, multiple choice và phân tích sau thi.</p>
          </div>
        </div>
      </section>

      {/* ════════════════════ CONTACT CTA ════════════════════ */}
      <section className="contact-section">
        <div className="contact-wrap">
          <div className="contact-left">
            <h2>Đăng ký tư vấn<br />miễn phí ngay hôm nay</h2>
            <p>Điền form bên cạnh, thầy Daniel Hà sẽ liên hệ tư vấn lộ trình học phù hợp nhất với bạn — hoàn toàn miễn phí.</p>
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


      <Footer variant="full" />
      <ConsultModal />
      <ZaloFloat />
    </>
  );
}
