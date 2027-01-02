import { useCallback, useState } from 'react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import CourseCard from '../components/CourseCard';
import BookShelf from '../../components/books/BookShelf';
import { HOME_FALLBACK, useCourses } from '../lib/courses';
import { ZALO_MOBILE } from '../lib/links';
import { api, imgFallback, openConsult } from '../lib/shell';
import { useAffiliate, useScrollSpy } from './home/hooks';
import { FloatButtons, Lightbox, ShareButton } from './home/Parts';

// / (index.html): the landing page. Static sections, plus: the books on sale
// (components/books), the intake list,
// "Giới thiệu bạn bè" (terms from GET /affiliate/info), the courses from
// GET /courses, score reports in a lightbox, and the consult form under
// #contact. Logged-in visitors never see it: js/auth.js (in the head) sends
// them to the app first.

function links(cur) {
  return [
    { href: '/courses.html', label: 'Khóa học' },
    { href: '#sach', label: 'Sách', active: cur === 'sach' },
    { href: '/de-thi-ielts', label: 'Đề thi IELTS' },
    { href: '/about.html', label: 'Về chúng tôi' },
    { href: '/contact.html', label: 'Liên hệ' },
  ];
}

function mobile(aff) {
  const blue = { color: 'var(--blue)' };
  const list = [
    { href: '/courses.html', label: '📚 Khóa học' },
    { href: '#sach', label: '📖 Sách Writing, Speaking' },
    { href: '/de-thi-ielts', label: '📝 Đề thi IELTS Vol, Actual Tests' },
    { href: '#gioi-thieu', label: '🎁 Giới thiệu bạn bè — nhận hoa hồng' },
    { href: '/about.html', label: '👨‍🏫 Về chúng tôi' },
    { href: '/contact.html', label: '📞 Liên hệ' },
    { href: '/test-dau-vao', className: 'et-mobile-link', keepOpen: true, label: <>📝 Test đầu vào miễn phí <span className="et-new-tag">MỚI</span></> },
    { href: '/register.html', label: '→ Đăng ký miễn phí', style: blue, keepOpen: true },
    { href: '/login.html', label: '→ Đăng nhập', style: blue, keepOpen: true },
    ZALO_MOBILE,
  ];
  return aff.off ? list.filter((l) => l.href !== '#gioi-thieu') : list;
}

const cta = (
  <>
    <a href="/test-dau-vao" className="btn et-nav-pill" title="Làm Test đầu vào miễn phí — không cần tài khoản"><i className="fas fa-clipboard-check"></i> Test đầu vào</a>
    <a href="/register.html" className="btn btn-outline"><i className="fas fa-user-plus"></i> Đăng ký</a>
    <a href="/login.html" className="btn btn-outline"><i className="fas fa-sign-in-alt"></i> Đăng nhập</a>
  </>
);

// Student score reports: photos carry the "daniel ha" watermark, with the face,
// ID, birth date and report numbers covered before they are added here.
const RESULTS = [
  { img: 'AiVan7.5.jpg', name: 'Nguyễn Thị Ái Vân', band: '7.5', alt: 'Giấy báo điểm IELTS Overall 7.5 của học viên Nguyễn Thị Ái Vân' },
  { img: 'Tue7.0.jpg', name: 'Lai Nhã Tuệ', band: '7.0', alt: 'Giấy báo điểm IELTS Overall 7.0 của học viên Lai Nhã Tuệ' },
  { img: 'WeiCheng6.5.jpg', name: 'Ding Weicheng', band: '6.5', alt: 'Giấy báo điểm IELTS Overall 6.5 của học viên Ding Weicheng' },
  { img: 'Dieu6.5.jpg', name: 'Ngọc Diệu', band: '6.5', alt: 'Tin nhắn học viên Ngọc Diệu báo điểm IELTS Overall 6.5 cho thầy Daniel Hà' },
  { img: 'An6.0.jpg', name: 'Võ Trần Bình An', band: '6.0', alt: 'Giấy báo điểm IELTS Overall 6.0 của học viên Võ Trần Bình An' },
  { img: 'Nhu6.0.jpg', name: 'Võ Thị Huỳnh Như', band: '6.0', alt: 'Giấy báo điểm IELTS Overall 6.0 của học viên Võ Thị Huỳnh Như' },
  { img: 'Long6.0.jpg', name: 'Tôn Viết Thanh Long', band: '6.0', alt: 'Giấy báo điểm IELTS Overall 6.0 của học viên Tôn Viết Thanh Long, thi lại Speaking đạt 6.5' },
  { img: 'Long6.0-chat.jpg', name: 'Thanh Long: Speaking +1.5', band: '6.0', alt: 'Tin nhắn học viên Thanh Long báo Speaking tăng 1.5 band sau 3 tuần' },
  { img: 'Thuan6.0.jpg', name: 'Phạm Mỹ Thuận', band: '6.0', alt: 'Kết quả IELTS Overall 6.0 và tin nhắn của học viên Phạm Mỹ Thuận' },
  { img: 'QuangHa6.0.jpg', name: 'Nguyễn Quang Hà', band: '6.0', alt: 'Giấy báo điểm IELTS Overall 6.0 của học viên Nguyễn Quang Hà' },
  { img: 'QuangHa6.0-chat.jpg', name: 'Quang Hà báo điểm', band: '6.0', alt: 'Tin nhắn học viên Quang Hà báo điểm IELTS Overall 6.0' },
  { img: 'Hoan6.0.jpg', name: 'Nguyễn Văn Hoàn', band: '6.0', alt: 'Giấy báo điểm IELTS Overall 6.0 của học viên Nguyễn Văn Hoàn' },
];

export default function Home() {
  const aff = useAffiliate();
  const cur = useScrollSpy();
  const courses = useCourses(HOME_FALLBACK);
  const [shot, setShot] = useState(null);
  const zoom = (src, caption) => setShot({ src, caption });
  const closeShot = useCallback(() => setShot(null), []);

  // the form under #contact (the popup form is ConsultModal)
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { cls, text }
  const send = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const v = (id) => form.querySelector('#' + id).value;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(api() + '/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: v('f-name').trim(), phone: v('f-phone').trim(), email: v('f-email').trim(),
          course: v('f-course'), message: v('f-msg').trim(), hp_check: v('f-hp'),
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message);
      setMsg({ cls: 'success', text: '✅ ' + data.message });
      form.reset();
    } catch (err) {
      setMsg({ cls: 'error', text: '❌ ' + (err.message || 'Lỗi gửi form, thử lại sau.') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Header links={links(cur)} mobile={mobile(aff)} cta={cta} />

        {/* ════════════════════ HERO ════════════════════ */}
        <section className="hero">
          <div className="hero-content" data-reveal="">
            <h1>Chinh phục <span className="accent">Tiếng Anh</span> cùng Daniel Hà</h1>
            <p className="hero-sub">
              Từ mất gốc đến IELTS 7.5+ hay giao tiếp tự tin nơi công sở —
              lộ trình học cá nhân hoá, giáo viên tận tâm, kết quả thực chất.
            </p>
            <a href="/test-dau-vao" className="et-hero-card" aria-label="Làm Test đầu vào miễn phí">{' '}
              <span className="et-hero-glow" aria-hidden="true"></span>{' '}
              <span className="et-hero-icon" aria-hidden="true"><i className="fas fa-clipboard-check"></i></span>{' '}
              <span className="et-hero-text">{' '}
                <span className="et-hero-kicker"><span className="et-live-dot" aria-hidden="true"></span> Miễn phí · Không cần tài khoản</span>{' '}
                <strong>Làm Test đầu vào ngay</strong>{' '}
                <span className="et-hero-meta">74 phút · Grammar · Reading · Listening · Writing · Speaking — giáo viên chấm &amp; gọi báo kết quả</span>{' '}
              </span>{' '}
              <span className="et-hero-go" aria-hidden="true"><i className="fas fa-arrow-right"></i></span>{' '}
            </a>
            <div className="hero-actions">
              <a href="#contact" className="btn btn-red btn-lg"><i className="fas fa-phone-alt"></i> Tư vấn miễn phí</a>{' '}
              <a href="#sach" className="btn btn-outline btn-lg"><i className="fas fa-book"></i> Xem bộ sách</a>
            </div>
            <div className="hero-stats">
              <div className="hero-stat"><strong>100+</strong><span>Học viên</span></div>
              <div className="hero-stat"><strong>8.0</strong><span>IELTS của thầy</span></div>
              <div className="hero-stat"><strong>4+</strong><span>Năm kinh nghiệm</span></div>
              <div className="hero-stat"><strong>1-1</strong><span>Cam kết đầu ra</span></div>
            </div>
          </div>

          <div className="hero-img" data-reveal="right">
            <img src="/img/Dan.jpg" alt="Thầy Daniel Hà" onError={imgFallback} />
            <div className="hero-float-card">
              <div className="icon"><i className="fas fa-award"></i></div>
              <div>
                <strong>IELTS 8.0</strong>{' '}
                <span>Chứng chỉ IDP & BC</span>
              </div>
            </div>
          </div>
        </section>

        {/* ════════════════════ SÁCH ════════════════════
             The printed Student's Books (components/books; prices in
             backend/constants/studentBooks.json) */}
        <section id="sach" className="books-section">
          <div className="section-head" data-reveal="">
            <h2 className="section-title">Sách Writing và Speaking theo band điểm</h2>
            <p className="section-sub">Thầy Daniel Hà biên soạn. Mỗi quyển 16 buổi học, chọn đúng band bạn đang nhắm tới. Nhận sách tại lớp hoặc giao tận nơi.</p>
          </div>
          <BookShelf />
        </section>

        {/* ════════════════════ KHAI GIẢNG (new intakes) ════════════════════
             One start date for every course: change it in the heading when a new intake opens,
             with the early-bird deadline (one week before the start).
             Rows are static on purpose: the /api/courses cards further down are the
             long-running programmes; this block is the current intake only. */}
        <section id="khai-giang" className="intake-section">
          <div className="section-head" data-reveal="" style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 40px' }}>
            <h2 className="section-title">Khai giảng <span style={{ color: 'var(--blue)' }}>22/2/2027</span></h2>
            <p className="section-sub" style={{ margin: '0 auto' }}>Tất cả các khóa cùng khai giảng thứ Hai, 22/2/2027. Lớp nhỏ ≤ 12 học viên, lịch học linh hoạt. Học offline tại lớp, hoặc học online giảm 200.000đ mỗi tháng.</p>
            <p className="section-sub" style={{ margin: '10px auto 0' }}><strong>Giá đăng ký sớm áp dụng đến hết 15/2/2027.</strong></p>
          </div>

          <div className="intake-wrap">
            <div className="intake-list" data-reveal-children="">
              <div className="intake-item">
                <div className="intake-head">
                  <span className="intake-kind">Mất gốc</span>
                </div>
                <h3>IELTS Foundation <span className="intake-band">0 → 3.0</span></h3>
                <p>3 tháng · 2 buổi/tuần · 2h/buổi</p>
                <div className="intake-foot">
                  <div className="intake-price"><strong>6.480.000đ</strong>/3 tháng khi đăng ký sớm<small>Học phí gốc: 7.200.000đ/3 tháng</small><small>Online: 5.880.000đ/3 tháng khi đăng ký sớm</small></div>
                  <button type="button" className="btn btn-primary" onClick={() => openConsult('IELTS Foundation (0 → 3.0)')}>Đăng ký</button>
                </div>
              </div>
              <div className="intake-item">
                <div className="intake-head">
                  <span className="intake-kind">Giao tiếp</span>
                </div>
                <h3>Tiếng Anh Giao Tiếp <span className="intake-band">A1 → A2</span></h3>
                <p>3 tháng · 2 buổi/tuần · 2h/buổi</p>
                <div className="intake-foot">
                  <div className="intake-price"><strong>990.000đ</strong>/tháng<small>Online: 790.000đ/tháng</small></div>
                  <button type="button" className="btn btn-primary" onClick={() => openConsult('Tiếng Anh Giao Tiếp (A1 → A2)')}>Đăng ký</button>
                </div>
              </div>
              <div className="intake-item">
                <div className="intake-head">
                  <span className="intake-kind">Luyện thi</span>
                </div>
                <h3>IELTS <span className="intake-band">3.0 → 4.0</span></h3>
                <p>3 tháng · 2 buổi/tuần · 2h/buổi · Giáo trình Mindset 1 + bộ tài liệu Speaking &amp; Writing của thầy Daniel</p>
                <div className="intake-foot">
                  <div className="intake-price"><strong>6.480.000đ</strong>/3 tháng khi đăng ký sớm<small>Học phí gốc: 7.200.000đ/3 tháng</small><small>Online: 5.880.000đ/3 tháng khi đăng ký sớm</small></div>
                  <button type="button" className="btn btn-primary" onClick={() => openConsult('IELTS 3.0 → 4.0')}>Đăng ký</button>
                </div>
              </div>
              <div className="intake-item">
                <div className="intake-head">
                  <span className="intake-kind">Luyện thi</span>
                </div>
                <h3>IELTS <span className="intake-band">4.0 → 5.0</span></h3>
                <p>3 tháng · 12 buổi/tháng</p>
                <div className="intake-foot">
                  <div className="intake-price"><strong>6.480.000đ</strong>/3 tháng khi đăng ký sớm<small>Học phí gốc: 7.200.000đ/3 tháng</small><small>Online: 5.880.000đ/3 tháng khi đăng ký sớm</small></div>
                  <button type="button" className="btn btn-primary" onClick={() => openConsult('IELTS 4.0 → 5.0')}>Đăng ký</button>
                </div>
              </div>
              <div className="intake-item">
                <div className="intake-head">
                  <span className="intake-kind">Luyện thi</span>
                </div>
                <h3>IELTS <span className="intake-band">5.0 → 6.0</span></h3>
                <p>3 tháng · 3 buổi/tuần · 1h40/buổi · 6 tuần cuối luyện đề chuyên sâu · Speaking 1-1, nhận feedback trực tiếp từ giáo viên</p>
                <div className="intake-foot">
                  <div className="intake-price"><strong>6.930.000đ</strong>/3 tháng khi đăng ký sớm<small>Học phí gốc: 7.700.000đ/3 tháng</small><small>Online: 6.330.000đ/3 tháng khi đăng ký sớm</small></div>
                  <button type="button" className="btn btn-primary" onClick={() => openConsult('IELTS 5.0 → 6.0')}>Đăng ký</button>
                </div>
              </div>
              <div className="intake-item">
                <div className="intake-head">
                  <span className="intake-kind">Nâng cao</span>
                </div>
                <h3>IELTS <span className="intake-band">6.0 → 7.0+</span></h3>
                <p>3 tháng · 12 buổi/tháng</p>
                <div className="intake-foot">
                  <div className="intake-price"><strong>8.100.000đ</strong>/3 tháng khi đăng ký sớm<small>Học phí gốc: 9.000.000đ/3 tháng</small><small>Online: 7.500.000đ/3 tháng khi đăng ký sớm</small></div>
                  <button type="button" className="btn btn-primary" onClick={() => openConsult('IELTS 6.0 → 7.0+')}>Đăng ký</button>
                </div>
              </div>
            </div>
            <p className="intake-note"><i className="fas fa-map-marker-alt"></i> Học offline tại 1239 Đ. Mỹ Phước – Tân Vạn, Bình Dương, TP.HCM</p>
          </div>
        </section>

        {/* ════════════════════ WHY US ════════════════════ */}
        <section className="why-section">
          <div className="section-head" data-reveal="" style={{ textAlign: 'center', maxWidth: '600px', margin: '0 auto 48px' }}>
            <h2 className="section-title">Học tiếng Anh đúng cách — hiệu quả thật sự</h2>
          </div>
          <div className="why-grid" data-reveal-children="">
            <div className="why-card">
              <div className="why-icon" style={{ background: '#eff6ff', color: 'var(--blue)' }}><i className="fas fa-route"></i></div>
              <h3>Lộ trình cá nhân hoá</h3>
              <p>Đánh giá trình độ đầu vào, xây lộ trình riêng phù hợp mục tiêu và thời gian của từng học viên.</p>
            </div>
            <div className="why-card">
              <div className="why-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}><i className="fas fa-chalkboard-teacher"></i></div>
              <h3>Giáo viên IELTS 8.0</h3>
              <p>Thầy Daniel Hà — chứng chỉ IELTS 8.0, kinh nghiệm giảng dạy hơn 4 năm, phong cách giảng dễ hiểu và truyền
                động lực.</p>
            </div>
            <div className="why-card">
              <div className="why-icon" style={{ background: '#f0fdf4', color: '#16a34a' }}><i className="fas fa-laptop-code"></i></div>
              <h3>Nền tảng học tập tích hợp AI</h3>
              <p>Luyện thi Reading, Listening, Writing trực tuyến. Writing được AI chấm điểm 4 tiêu chí + phân tích lỗi từng câu — phản hồi trong vài giây, mọi lúc mọi nơi.</p>
            </div>
            <div className="why-card">
              <div className="why-icon" style={{ background: '#fff7ed', color: '#ea580c' }}><i className="fas fa-trophy"></i></div>
              <h3>Nỗ lực khác nhau, kết quả khác nhau</h3>
              <p>Không có phép màu nào thay được việc luyện tập mỗi ngày. Bạn bỏ công bao nhiêu, band điểm sẽ đáp lại bấy nhiêu – và chúng tôi đồng hành cùng bạn ở từng bước.</p>
            </div>
          </div>
        </section>

        {/* ════════════════════ PLATFORM ════════════════════ */}
        <section id="platform" className="platform-section">
          <div className="pl-top">
            <div data-reveal="">
              <h2 className="section-title">Nộp bài Writing, nhận phân tích từng câu</h2>
              <p className="section-sub">AI chấm trong vài giây, thầy Daniel Hà duyệt lại trước khi gửi cho bạn.</p>
              <ul className="pl-list">
                <li><b>Đủ 4 tiêu chí IELTS.</b> TA/TR, CC, LR, GRA theo Band Descriptors.</li>
                <li><b>Sửa ngay dưới câu sai.</b> Câu đúng được ghi nhận, câu sai có bản sửa tiếng Anh.</li>
                <li><b>Giải thích bằng tiếng Việt.</b> Đọc là hiểu, không cần tra từ điển.</li>
              </ul>
            </div>
            {/* Ví dụ phản hồi từng câu */}
            <div className="ai-example-card" style={{ borderRadius: '16px', padding: '28px 32px', minWidth: '0' }}>
              <div style={{ fontSize: '12px', fontWeight: '700', color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '.8px', marginBottom: '18px' }}>Ví dụ phản hồi từng câu</div>
              <div className="ai-ex-row" style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px 0' }}>
                <span style={{ color: '#16a34a', fontSize: '15px', flexShrink: '0', marginTop: '2px' }}>✔️</span>{' '}
                <span className="ai-ex-text" style={{ fontSize: '13.5px' }}>Online learning offers students greater flexibility and convenience.</span>
              </div>
              <div className="ai-ex-row" style={{ padding: '12px 0' }}>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', marginBottom: '8px' }}>
                  <span style={{ color: '#dc2626', fontSize: '15px', flexShrink: '0', marginTop: '2px' }}>❌</span>{' '}
                  <span style={{ fontSize: '13.5px', color: '#9ca3af', textDecoration: 'line-through' }}>It is also have many disadvantages such like limited social interaction.</span>
                </div>
                <div style={{ marginLeft: '26px' }}>
                  <span className="ai-ex-tag" style={{ display: 'inline-block', fontSize: '11px', fontWeight: '700', padding: '2px 8px', borderRadius: '10px', marginBottom: '6px' }}>GRA</span>
                  <p style={{ fontSize: '13px', color: '#6b7280', margin: '0 0 6px' }}>🔍 Dùng sai động từ: "is also have" → "also has". "such like" không đúng, dùng "such as".</p>
                  <p className="ai-ex-fix" style={{ fontSize: '13px', padding: '6px 12px', borderRadius: '8px', margin: '0' }}>✅ It also has many disadvantages, such as limited social interaction.</p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '10px 0' }}>
                <span style={{ color: '#16a34a', fontSize: '15px', flexShrink: '0', marginTop: '2px' }}>✔️</span>{' '}
                <span className="ai-ex-text" style={{ fontSize: '13.5px' }}>Therefore, students should balance online and offline learning methods carefully.</span>
              </div>
            </div>
          </div>

          <div className="pl-grid" data-reveal-children="">
            <div className="pl-card">
              <i className="fas fa-brain" aria-hidden="true"></i>
              <h3>Từ vựng lặp lại ngắt quãng</h3>
              <p>Lưu từ vào sổ riêng, học bằng Flashcard, Quiz, Điền từ, Nghe và Dịch nghĩa. Từ nào yếu sẽ gặp lại nhiều hơn.</p>
            </div>
            <div className="pl-card">
              <i className="fas fa-file-alt" aria-hidden="true"></i>
              <h3>Luyện đề 4 kỹ năng</h3>
              <p>Reading, Listening, Writing, Speaking. Chấm tự động sau mỗi bài và lưu lịch sử để xem lại.</p>
            </div>
            <div className="pl-card">
              <i className="fas fa-microphone-alt" aria-hidden="true"></i>
              <h3>Forecast Speaking theo quý</h3>
              <p>Bộ dự đoán Part 1 đến Part 3, kèm bài mẫu Band 7–8 do thầy Daniel Hà biên soạn.</p>
            </div>
          </div>
          <p className="pl-login">Đã là học viên? <a href="/login.html">Đăng nhập để vào học</a></p>
        </section>

        {/* ════════════════════ COURSES ════════════════════ */}
        <section id="courses" className="courses-section">
          <div className="section-head" data-reveal="">
            <h2 className="section-title">Chọn khóa học phù hợp với bạn</h2>
            <p className="section-sub">Từ mất gốc hoàn toàn đến mục tiêu 7.5+, chúng tôi có chương trình phù hợp cho mọi cấp độ.
            </p>
          </div>
          <div className="courses-grid" id="courses-grid" data-reveal-children="">
            {courses?.map((c, i) => <CourseCard key={i} c={c} variant="home" />)}
          </div>
        </section>

        {/* ════════════════════ TEACHER ════════════════════ */}
        <section id="teacher">
          <div className="teacher-wrap">
            <div className="teacher-img">
              <img src="/img/certificate.jpg" alt="Thầy Daniel Hà" onError={imgFallback} />
              <div className="teacher-badge-wrap">
                <div className="t-badge">
                  <div className="dot" style={{ background: '#eff6ff', color: 'var(--blue)' }}>🎓</div>
                  <div>IELTS 8.0<br /><small style={{ color: 'var(--gray)', fontWeight: '400' }}>IDP &amp; British Council</small></div>
                </div>
                <div className="t-badge">
                  <div className="dot" style={{ background: '#f0fdf4', color: '#16a34a' }}>🏆</div>
                  <div>4+ năm kinh nghiệm dạy Tiếng Anh</div>
                </div>
              </div>
            </div>

            <div className="teacher-info">
              <h2>Thầy <em style={{ fontStyle: 'normal', color: 'var(--blue)' }}>Daniel Hà</em></h2>
              <p className="teacher-name-en">IELTS Instructor & English Coach</p>
              <p>
                Thầy Daniel Hà là giảng viên IELTS với chứng chỉ Overall 8.0 (IDP & British Council), chứng chỉ giảng dạy
                TESOL 120h. Với
                hơn 4 năm kinh nghiệm giảng dạy, đã đồng hành cùng hơn 100 học viên chinh phục mục tiêu IELTS.
                Phong cách giảng dạy thực tế, gần gũi và truyền cảm hứng — học viên không chỉ học từ vựng mà hiểu cách tư duy
                bằng tiếng Anh.
              </p>
              <div className="certs-grid" data-reveal-children="">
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
                    <strong>Tốt nghiệp</strong>
                    <div>Eastern International University</div>
                  </div>
                </div>
                <div className="cert-item">
                  <span className="cert-icon">🏅</span>
                  <div>
                    <strong>TESOL 120h</strong>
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
              <a href="#contact" className="btn btn-red btn-lg">{' '}
                <i className="fas fa-calendar-alt"></i> Đăng ký tư vấn 1–1 miễn phí{' '}
              </a>
            </div>
          </div>
        </section>

        {/* ════════════════════ STUDENT RESULTS ════════════════════ */}
        <section id="results" className="results-section">
          <div className="section-head" data-reveal="" style={{ textAlign: 'center', maxWidth: '640px', margin: '0 auto 48px' }}>
            <h2 className="section-title">Giấy báo điểm của học viên</h2>
            <p className="section-sub">Không chỉ là lời nói — đây là giấy báo điểm IELTS thật của các học viên đã học cùng thầy Daniel Hà. Bấm vào ảnh để xem rõ hơn.</p>
          </div>

          <div className="results-grid" data-reveal-children="">
            {RESULTS.map(r => (
              <button key={r.img} type="button" className="result-card" onClick={() => zoom(`img/${r.img}`, `${r.name} · Overall ${r.band}`)}>
                <img src={`/img/${r.img}`} alt={r.alt} loading="lazy" />
                <div className="result-overlay" aria-hidden="true"><i className="fas fa-search-plus"></i></div>
                <div className="result-info"><strong>{r.name}</strong><span className="result-band">{`Overall ${r.band}`}</span></div>
              </button>
            ))}
          </div>

          <div className="result-quote">
            <i className="fas fa-quote-left"></i>
            <p>"Em có điểm rồi nè thầy ơi, lên hẳn 1 band luôn á 😝🤪🤓"</p>
            <span>— Ngọc Diệu, nhắn ngay cho thầy Dan khi vừa nhận kết quả</span>
          </div>
        </section>

        {/* Lightbox for result images */}
        <Lightbox shot={shot} onClose={closeShot} />

        {/* ════════════════════ TESTIMONIALS ════════════════════ */}
        <section id="testimonials" className="testimonials-section">
          <div className="section-head" data-reveal="" style={{ textAlign: 'center', maxWidth: '560px', margin: '0 auto 48px' }}>
            <h2 className="section-title">Học viên nói gì</h2>
          </div>
          <div className="testi-grid" data-reveal-children="">
            <div className="testi-card">
              <div className="testi-stars">★★★★★</div>
              <p className="testi-text">"When I came to study with Teacher Daniel, I was at a complete loss. My English was very
                poor and my pronunciation was a real disaster. But his patient and clear teaching style helped me improve
                significantly. After 11 months, I achieved an IELTS score of 6.5 and got accepted into RMIT University in Sai
                Gon!"</p>
              <div className="testi-author">
                <div className="testi-avatar">D</div>
                <div>
                  <strong>Ding Weicheng</strong>{' '}
                  <span>IELTS 0 → 6.5 · Bình Dương</span>
                </div>
              </div>
            </div>
            <div className="testi-card">
              <div className="testi-stars">★★★★★</div>
              <p className="testi-text">"Mình tìm đến thầy Hà với mục tiêu cải thiện kỹ năng Speaking cũng như điểm số overall để
                apply vào Đại Học Ngoại Thương. Thầy kiên nhẫn, giảng cực dễ hiểu. Sau 5 tháng mình đạt IELTS 7.5 và đặt chân
                vào trường đại học mơ ước!"</p>
              <div className="testi-author">
                <div className="testi-avatar" style={{ background: 'linear-gradient(135deg,#16a34a,#065f46)' }}>V</div>
                <div>
                  <strong>Nguyễn Thị Ái Vân</strong>{' '}
                  <span>IELTS 6.5 → 7.5 · Online (Vũng Tàu)</span>
                </div>
              </div>
            </div>
            <div className="testi-card">
              <div className="testi-stars">★★★★★</div>
              <p className="testi-text">"Khóa giao tiếp văn phòng của thầy giúp mình tự tin hơn rất nhiều khi meeting với đối tác
                nước ngoài. Thầy dạy sát với thực tế công việc, rất thiết thực."</p>
              <div className="testi-author">
                <div className="testi-avatar" style={{ background: 'linear-gradient(135deg,#7c3aed,#4f46e5)' }}>H</div>
                <div>
                  <strong>Hoàng Văn Dũng</strong>{' '}
                  <span>Khóa Business English · Online (Hà Nội)</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ════════════════════ GIỚI THIỆU BẠN BÈ (affiliate) ════════════════════
             Visitors (this page is logged-out only: auth.js sends members to the app)
             can share the site straight away; "Lấy link" logs in with Google and
             lands on /app/affiliate, the personal link + commission wallet.
             The % and payout minimum come from GET /api/affiliate/info (js/index.js). */}
        <section id="gioi-thieu" className="aff-home" style={aff.off ? { display: 'none' } : undefined} aria-labelledby="aff-home-title">
          <div className="aff-home-card" data-reveal="">
            <div className="aff-home-main">
              <div className="section-tag aff-home-tag"><i className="fas fa-gift"></i> Affiliate · Ai cũng tham gia được</div>
              <h2 className="section-title" id="aff-home-title">Giới thiệu bạn bè — nhận <span className="aff-home-pct">{aff.pct}</span> hoa hồng</h2>
              <p className="aff-home-sub">Gửi link cho bạn bè đăng ký tài khoản:</p>
              <ul className="aff-home-rates">
                <li><span className="aff-home-rate">💎 <b>{aff.pct}</b></span><span>mỗi gói <b>Premium</b> họ mua — cả mọi lần gia hạn sau này</span></li>
                <li><span className="aff-home-rate">🎓 <b>{aff.cash}</b></span><span>mỗi người <b>đăng ký học</b> — hoặc <b>trừ <span>{aff.credit}</span></b> vào học phí nếu bạn cũng đăng ký học</span></li>
              </ul>
              <ol className="aff-home-steps">
                <li><span className="aff-home-num">1</span><div><b>Lấy link riêng</b><small>Đăng nhập bằng Google, miễn phí, chỉ 1 chạm</small></div></li>
                <li><span className="aff-home-num">2</span><div><b>Gửi cho bạn bè</b><small>Qua Zalo, Facebook, Messenger…</small></div></li>
                <li><span className="aff-home-num">3</span><div><b>Nhận hoa hồng</b><small>Ví đủ <span>{aff.min}</span> là rút về ngân hàng</small></div></li>
              </ol>
              <div className="aff-home-actions">
                <a href="/login.html?next=%2Fapp%2Faffiliate" className="btn btn-red btn-lg"><i className="fas fa-link"></i> Lấy link giới thiệu của tôi</a>{' '}
                <ShareButton />
              </div>
              <p className="aff-home-note"><i className="fas fa-circle-info"></i> Chia sẻ trang không cần tài khoản. Muốn được tính hoa hồng thì gửi <b>link riêng</b> của bạn (lấy sau khi đăng nhập). Sách in không tính hoa hồng.</p>
            </div>
            <div className="aff-home-art" aria-hidden="true">
              <div className="aff-home-coin">💸</div>
              <div className="aff-home-bubble aff-home-bubble--a">+<span>{aff.pct}</span></div>
              <div className="aff-home-bubble aff-home-bubble--b">🎓 +<span>{aff.cash}</span></div>
            </div>
          </div>
        </section>

        {/* ════════════════════ CONTACT FORM ════════════════════ */}
        <section id="contact" className="contact-section">
          <div className="contact-wrap">
            <div className="contact-left">
              <h2>Đăng ký tư vấn<br />miễn phí ngay hôm nay</h2>
              <p>Điền form bên cạnh, thầy Daniel Hà sẽ liên hệ tư vấn lộ trình học phù hợp nhất với bạn — hoàn toàn miễn phí,
                không áp lực.</p>
              <div className="contact-info-list">
                <div className="contact-info-item">
                  <div className="ci-icon"><i className="fas fa-phone-alt"></i></div>
                  <div>
                    <div>Hotline / Zalo</div>
                    <strong>0914 769 618</strong>
                  </div>
                </div>
                <div className="contact-info-item">
                  <div className="ci-icon"><i className="fab fa-facebook-f"></i></div>
                  <div>
                    <div>Facebook</div>
                    <strong><a href="https://www.facebook.com/EnglishWithDan" target="_blank" rel="noopener" style={{ color: 'inherit' }}>facebook.com/EnglishWithDan</a></strong>
                  </div>
                </div>
                <div className="contact-info-item">
                  <div className="ci-icon"><i className="fas fa-map-marker-alt"></i></div>
                  <div>
                    <div>Địa chỉ</div>
                    <strong>1239 Đ. Mỹ Phước – Tân Vạn, Bình Dương, TP.HCM</strong>
                  </div>
                </div>
                <div className="contact-info-item">
                  <div className="ci-icon"><i className="fas fa-clock"></i></div>
                  <div>
                    <div>Giờ tư vấn</div>
                    <strong>T2–T7 · 8:00 – 21:00</strong>
                  </div>
                </div>
              </div>
              <div className="map-embed">
                <iframe src="https://maps.google.com/maps?q=Chung%20c%C6%B0%20Minh%20Qu%E1%BB%91c%20Plaza%2C%201239%20%C4%90.%20M%E1%BB%B9%20Ph%C6%B0%E1%BB%9Bc%20-%20T%C3%A2n%20V%E1%BA%A1n%2C%20B%C3%ACnh%20D%C6%B0%C6%A1ng&amp;hl=vi&amp;z=16&amp;output=embed" title="Bản đồ: 1239 Đ. Mỹ Phước – Tân Vạn, Bình Dương" loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen></iframe>
              </div>
            </div>

            <div className="form-card">
              <h3><i className="fas fa-paper-plane" style={{ color: 'var(--blue)' }}></i> Gửi thông tin tư vấn</h3>
              <form id="consultForm" onSubmit={send}>
                <input type="text" id="f-hp" name="hp_check" tabIndex="-1" autoComplete="off" aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' }} />
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="f-name">Họ &amp; tên <span style={{ color: 'var(--red)' }}>*</span></label>{' '}
                    <input type="text" id="f-name" placeholder="Nguyễn Văn A" required />
                  </div>
                  <div className="form-group">
                    <label htmlFor="f-phone">Số điện thoại <span style={{ color: 'var(--red)' }}>*</span></label>{' '}
                    <input type="tel" id="f-phone" placeholder="0912 345 678" required />
                  </div>
                </div>
                <div className="form-group">
                  <label htmlFor="f-email">Email</label>{' '}
                  <input type="email" id="f-email" placeholder="example@gmail.com" />
                </div>
                <div className="form-group">
                  <label htmlFor="f-course">Khóa học quan tâm</label>{' '}
                  <select id="f-course">
                    <option value="">-- Chọn khóa học --</option>
                    <option>IELTS Foundation (0 → 3.0)</option>
                    <option>Tiếng Anh Giao Tiếp (A1 → A2)</option>
                    <option>IELTS 3.0 → 4.0</option>
                    <option>IELTS 4.0 → 5.0</option>
                    <option>IELTS 5.0 → 6.0</option>
                    <option>IELTS 6.0 → 7.0+</option>
                    <option>IELTS Speaking/Writing Chuyên Sâu</option>
                    <option>Kèm 1-1 (cam kết đầu ra)</option>
                    <option>Tiếng Anh Giao Tiếp Văn Phòng</option>
                    <option>Chưa biết – cần tư vấn</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="f-msg">Tin nhắn thêm</label>{' '}
                  <textarea id="f-msg" placeholder="Trình độ hiện tại, mục tiêu, thời gian học..."></textarea>
                </div>
                <button type="submit" className="form-submit" id="submit-btn" disabled={busy}>{' '}
                  {busy ? <><i className="fas fa-spinner fa-spin"></i> Đang gửi...</> : <><i className="fas fa-paper-plane"></i> Gửi đăng ký tư vấn</>}{' '}
                </button>
                <div id="form-msg" className={msg?.cls}>{msg?.text}</div>
              </form>
            </div>
          </div>
        </section>

      <Footer variant="home" />
      <ConsultModal />
      <FloatButtons />
    </>
  );
}
