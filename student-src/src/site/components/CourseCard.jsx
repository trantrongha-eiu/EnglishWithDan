import { useState } from 'react';

// One course card (css/courses.css · css/index.css). Course text is
// admin-editable: React escapes it.
//   variant 'courses'  /courses: category filter, "Tư vấn ngay" → contact.html?course=…, Zalo
//   variant 'home'     home page: emoji in a tinted circle, "Tư vấn ngay" → #contact
const LEVEL = { red: 'lv-red', blue: 'lv-blue', green: 'lv-green', purple: 'lv-purple' };
const CIRCLE = { red: 'rgba(220,38,38,.13)', blue: 'rgba(37,99,235,.13)', green: 'rgba(22,163,74,.13)', purple: 'rgba(124,58,237,.13)' };

export default function CourseCard({ c, variant = 'courses', hidden = false }) {
  const [imgFailed, setImgFailed] = useState(false);
  const home = variant === 'home';
  const showImg = c.imageUrl && !imgFailed;
  const emoji = c.placeholder || '📚';
  const placeholderStyle = home ? { display: showImg ? 'none' : 'flex' } : (showImg ? { display: 'none' } : undefined);

  return (
    <div className="course-card" data-category={home ? undefined : c.category || ''} style={hidden ? { display: 'none' } : undefined}>
      <div className="course-thumb">
        {c.imageUrl && !imgFailed && <img src={c.imageUrl} alt={c.title || ''} onError={() => setImgFailed(true)} />}
        <span className="course-placeholder" style={placeholderStyle}>
          {home ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 88, height: 88, borderRadius: 22, background: CIRCLE[c.levelColor] || CIRCLE.blue, fontSize: 40 }}>{emoji}</span>
          ) : emoji}
        </span>
        <span className={`course-level ${home ? 'lv-' + (LEVEL[c.levelColor] ? c.levelColor : 'blue') : LEVEL[c.levelColor] || 'lv-blue'}`}>{c.level || ''}</span>
      </div>
      <div className="course-body">
        <h3>{c.title || ''}</h3>
        <div className="course-target">Dành cho: {c.subtitle || ''}</div>
        <p>{c.description || ''}</p>
        <div className="course-meta">
          {c.duration && <span><i className="fas fa-clock"></i> {c.duration}</span>}{' '}
          {c.classSize && <span><i className="fas fa-users"></i> {c.classSize}</span>}{' '}
          {!home && <span><i className="fas fa-chalkboard-teacher"></i> Thầy Daniel</span>}
        </div>
        <div className="course-price">{c.price || 'Liên hệ tư vấn'}</div>
        <div className="course-cta">
          {home ? (
            <a href="#contact" className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }}>Tư vấn ngay</a>
          ) : (
            <>
              <a href={'contact.html?course=' + encodeURIComponent(c.title || '')} className="btn btn-primary"><i className="fas fa-phone-alt"></i> Tư vấn ngay</a>{' '}
              <a href="https://zalo.me/0914769618" target="_blank" className="btn btn-outline">Zalo</a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
