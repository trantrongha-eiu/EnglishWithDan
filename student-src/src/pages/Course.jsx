// Khóa học — /app/writing-task1, /app/writing-task2-course,
// /app/writing-1|2|3, /app/speaking-1|2|3 (one per book), /app/mindset-0|1|2. Same URLs as before: ?lesson=<code>[&ex=<code>]
// (Mindset also &after=<test id> on the way back from a Reading/Listening
// test). Every screen runs on course/engine.js — js/shared/course-engine.js
// ported as a module, DOM-driven as before — inside #app.
import { useEffect, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { loadScripts } from '../utils/legacyScripts';
import { start } from './course/engine';
import { speakingCourse } from './course/speaking';
import { speakingBookOverride } from './course/speakingBook';
import { writingBookOverride } from './course/writingBook';
import { mindsetOverride } from './course/mindset';

// The old pages' script tags the app doesn't load already
const SCRIPTS = ['shared/route-params', 'shared/highlight-store', 'shared/speech-marks'];

// Module 2 (Bảy dạng đề) lessons T2-L05..T2-L11 map 1:1 onto the 7 typeIds
// of the Task 2 Templates page: each links to its "Dịch câu" / "Chunks" drills.
const LESSON_TPL_TYPE = {
  'T2-L05': 'type01', 'T2-L06': 'type02', 'T2-L07': 'type03', 'T2-L08': 'type04',
  'T2-L09': 'type05', 'T2-L10': 'type06', 'T2-L11': 'type07',
};

// Each course's identity — the old pages' js/writing-task1.js,
// writing-task2-course.js, speaking-course.js, mindset-course.js
const COURSES = {
  'writing-task1': () => ({
    courseCode: 'IELTS-W-T1',
    overviewPath: '/wt1/overview',
    pagePath: '/app/writing-task1',
    cleanPath: /^\/app\/writing-task1\/([^/?#]+)$/,
    dictionaryKey: 'writing-task1-course',
    title: '📊 IELTS Task 1 Writing',
    heroTitle: 'IELTS <span class="pf-tag">Task 1 Writing</span>',
    heroColor: 'pf-hero-sky',
    paywallTitle: 'Khoá học Task 1 chỉ dành cho Premium',
    paywallBlurb: '5 module · 22 buổi học + 5 bài kiểm tra · nền tảng, biểu đồ động, biểu đồ tĩnh & kết hợp, bản đồ (Maps), sơ đồ quy trình (Process)',
    premiumBlurb: 'Toàn bộ 5 module · 22 buổi học + 5 bài kiểm tra Task 1',
    heroFallback: 'Khoá học Task 1: biểu đồ, bản đồ và quy trình',
  }),
  'writing-task2-course': () => ({
    courseCode: 'IELTS-W-T2',
    overviewPath: '/wt1/overview?course=IELTS-W-T2',
    pagePath: '/app/writing-task2-course',
    cleanPath: /^\/app\/writing-task2-course\/([^/?#]+)$/,
    dictionaryKey: 'writing-task2-course',
    title: '✍️ IELTS Task 2 Writing',
    heroTitle: 'IELTS <span class="pf-tag">Task 2 Writing</span>',
    heroColor: 'pf-hero-pink',
    paywallTitle: 'Khoá học Task 2 chỉ dành cho Premium',
    paywallBlurb: '3 module · 18 buổi học · nền tảng Task 2, 7 dạng đề (Adv/Disadv, Discuss Both Views, Cause–Solution…) và 12 cấu trúc câu nâng band',
    premiumBlurb: 'Toàn bộ 3 module · 18 buổi học Task 2',
    heroFallback: 'Khoá học Task 2: nền tảng 4 tiêu chí + 9 chức năng câu, và 7 dạng đề',
    lessonExtra(l) {
      const tplType = LESSON_TPL_TYPE[l.code];
      if (!tplType) return '';
      return '<div class="t1-tpl-drill"><div class="t1-tpl-drill-t">🧠 Luyện thuộc template dạng này</div>' +
        '<div class="t1-tpl-drill-links">' +
        '<a class="t1-btn" href="/app/task2-template?type=' + tplType + '&mode=translation" target="_blank" rel="noopener"><i class="fas fa-language"></i> Luyện Dịch câu</a>' +
        '<a class="t1-btn" href="/app/task2-template?type=' + tplType + '&mode=chunks" target="_blank" rel="noopener"><i class="fas fa-puzzle-piece"></i> Luyện Chunks</a>' +
        '</div></div>';
    },
  }),
  'writing-1': () => speakingCourse(writingBookOverride('1')),
  'writing-2': () => speakingCourse(writingBookOverride('2')),
  'writing-3': () => speakingCourse(writingBookOverride('3')),
  'speaking-1': () => speakingCourse(speakingBookOverride('1')),
  'speaking-2': () => speakingCourse(speakingBookOverride('2')),
  'speaking-3': () => speakingCourse(speakingBookOverride('3')),
  'mindset-0': () => speakingCourse(mindsetOverride('0')),
  'mindset-1': () => speakingCourse(mindsetOverride('1')),
  'mindset-2': () => speakingCourse(mindsetOverride('2')),
};

export default function Course({ kind }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    loadScripts(SCRIPTS)
      .then(() => { if (alive) setReady(true); })
      .catch((e) => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, []);
  if (error) {
    return (
      <div className="route-loading">
        {error} — <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Tải lại trang</button>
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="cx-boot" role="status" aria-label="Đang tải khoá học">
        <span style={{ height: 150 }} /><span style={{ height: 84 }} /><span style={{ height: 84 }} />
      </div>
    );
  }
  return <CourseRoutes kind={kind} />;
}

// The engine moves between its own screens with history.pushState, which the
// router never sees; Back/Forward over those (POP) is the engine's popstate
// handler. A router navigation (menu link, homework link, another course) is
// a fresh page load in the old site: a new CoursePage.
function CourseRoutes({ kind }) {
  const loc = useLocation();
  const navType = useNavigationType();
  const [gen, setGen] = useState({ key: loc.key, n: 0 });
  let n = gen.n;
  if (gen.key !== loc.key) {
    n = navType === 'POP' ? gen.n : gen.n + 1;
    setGen({ key: loc.key, n });
  }
  return <CoursePage key={kind + ':' + n} kind={kind} />;
}

function CoursePage({ kind }) {
  useEffect(() => {
    document.body.classList.add('ce-app');
    const E = start(COURSES[kind]());
    return () => { E.stop(); document.body.classList.remove('ce-app'); };
  }, [kind]);

  return (
    <>
      {/* .ce-wrap = the old page's 8px body margin (no reset there) */}
      <div className="ce-wrap"><div id="app" className="ce-page" /></div>
      {/* Test-lesson unlock: a locked "Kiểm tra" lesson (isTest) needs a code
          an admin/teacher issues (ReviewBypassCode kind:'wt1-test-unlock') —
          see wt1Service.assertLessonUnlocked. */}
      <div id="t1-code-modal" className="t1-hist-modal hidden">
        <div className="t1-hist-box" style={{ maxWidth: 360 }}>
          <div className="t1-hist-header">
            <h3><i className="fas fa-lock" /> <span id="t1-code-title">Mã mở khoá bài kiểm tra</span></h3>
            <button type="button" className="t1-hist-close" id="t1-code-close-btn"><i className="fas fa-times" /></button>
          </div>
          <div style={{ padding: 16 }}>
            <p id="t1-code-desc" style={{ fontSize: 13, color: 'var(--text2,#4b5563)', margin: '0 0 12px' }}>Bài kiểm tra này cần mã do giáo viên cấp để mở khoá.</p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="t1-code-input" maxLength={16} placeholder="NHẬP MÃ" autoComplete="off" spellCheck={false}
                style={{ flex: 1, minWidth: 0, padding: '9px 11px', border: '1.5px solid var(--border,#e5e7eb)', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', textTransform: 'uppercase', letterSpacing: 1, background: 'var(--bg,#fff)', color: 'var(--text,#111827)' }}
              />
              <button type="button" id="t1-code-submit" className="t1-btn" style={{ whiteSpace: 'nowrap' }}>Áp dụng</button>
            </div>
            <div id="t1-code-msg" style={{ fontSize: 12, marginTop: 8, minHeight: 16 }} />
          </div>
        </div>
      </div>
    </>
  );
}
