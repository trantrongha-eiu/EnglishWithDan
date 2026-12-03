import Header, { ConsultButton, LoginCta } from '../components/Header';
import Footer, { ZaloFloat } from '../components/Footer';
import ConsultModal from '../components/ConsultModal';
import { siteLinks, siteMobile } from '../lib/links';
import { Fragment, useState } from 'react';
import CourseCard from '../components/CourseCard';
import { COURSES_FALLBACK, useCourses } from '../lib/courses';

// /courses (courses.html): the course list (GET /api/courses, a fixed list if
// the API is down) with the category filter. Loads after the page is shown,
// as before: the prerendered page says "Đang tải...".
const FILTERS = [['all', 'fa-th', 'Tất cả'], ['ielts', 'fa-graduation-cap', 'Luyện thi IELTS'], ['speaking', 'fa-microphone', 'Speaking chuyên sâu'], ['comm', 'fa-comments', 'Giao tiếp']];

export default function Courses() {
  const list = useCourses(COURSES_FALLBACK);
  const [filter, setFilter] = useState('all');
  const shows = (c) => filter === 'all' || (c.category || '').includes(filter);
  const visible = list ? list.filter(shows).length : 0;
  return (
    <>
      <Header links={siteLinks('/courses.html')} mobile={siteMobile('/courses.html')}
        cta={<><LoginCta /><ConsultButton /></>} />

      {/* ════════════════════ PAGE HERO ════════════════════ */}
      <div className="page-hero">
        <div className="page-hero-inner">
          <div className="breadcrumb">
            <a href="/index.html">Trang chủ</a>{' '}
            <i className="fas fa-chevron-right" style={{ fontSize: '10px' }}></i>{' '}
            <span>Khóa học</span>
          </div>
          <h1>Khóa học IELTS &amp; Giao Tiếp</h1>
          <p>Lộ trình học cá nhân hoá từ mất gốc đến 7.0+. Nhóm nhỏ, giáo viên tận tâm – nỗ lực khác nhau tạo ra kết quả khác nhau.</p>
        </div>
      </div>

      {/* ════════════════════ SUBNAV (nav con) ════════════════════ */}
      <nav className="subnav" id="subnav" aria-label="Lọc khóa học">
        <div className="subnav-list">
          {FILTERS.map(([key, icon, label], i) => (
            <Fragment key={key}>
              {i > 0 && ' '}
              <a href="#" className={key === filter ? 'active' : undefined} data-filter={key}
                onClick={(e) => { e.preventDefault(); setFilter(key); }}><i className={'fas ' + icon}></i> {label}</a>
            </Fragment>
          ))}
        </div>
      </nav>

      {/* ════════════════════ COURSE LIST ════════════════════ */}
      <section id="course-list">
        <div className="section-head">
          <div className="section-tag" id="course-count-tag">{list ? list.length + ' Khóa học' : 'Đang tải...'}</div>
          <h2 className="section-title">Chọn khóa phù hợp với bạn</h2>
          <p className="section-sub">Từ mất gốc hoàn toàn đến mục tiêu 7.0+, chúng tôi có chương trình dành riêng cho mọi cấp
            độ.</p>
        </div>

        <div className="courses-grid" id="courses-grid" style={list ? undefined : { display: 'none' }}>
          {list?.map((c, i) => <CourseCard key={c._id || c.title || i} c={c} hidden={!shows(c)} />)}
        </div>
        {/* empty state */}
        <div id="no-results" style={{ display: list && visible === 0 ? 'block' : 'none', textAlign: 'center', padding: '60px 20px', color: 'var(--gray)', fontSize: '16px' }}>
          Không có khóa học nào phù hợp với bộ lọc này.
        </div>
      </section>

      {/* ════════════════════ CTA BANNER ════════════════════ */}
      <div className="cta-banner">
        <h2>Chưa biết chọn khóa nào?</h2>
        <p>Để lại thông tin, thầy Daniel Hà sẽ tư vấn lộ trình học phù hợp nhất cho bạn — hoàn toàn miễn phí.</p>
        <div className="cta-actions">
          <a href="/contact.html" className="btn-white btn"><i className="fas fa-calendar-alt"></i> Đặt lịch tư vấn miễn phí</a>{' '}
          <a href="https://zalo.me/0914769618" target="_blank" className="btn-ghost btn"><i className="fas fa-comment-dots"></i>
            {' '}Nhắn Zalo ngay</a>
        </div>
      </div>


      <Footer variant="full" />
      <ConsultModal />
      <ZaloFloat />
    </>
  );
}
