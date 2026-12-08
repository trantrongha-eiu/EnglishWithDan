import { Suspense, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Watermark from '../components/Watermark';

const TITLES = {
  '/dashboard': 'Vocabulary',
  '/classroom': 'Lớp học',
  '/lo-trinh': 'Lộ trình của tôi',
  '/leaderboard': 'BXH Vocab',
  '/shop': 'Cửa hàng lửa',
  '/inbox': 'Hộp thư',
  '/profile': 'Hồ sơ',
  '/tuition': 'Học phí',
  '/review-history': 'Lịch sử Review',
  '/dictation': 'Luyện Dictation',
  '/shadowing': 'Luyện Shadowing',
  '/essential-grammar': 'Essential Grammar',
  '/advanced-sentences': 'Viết câu nâng cao',
  '/writing-practice': 'Luyện viết câu giao tiếp',
  '/task1-practice': 'Task 1 Grammar',
  '/speaking-part2': 'Speaking Part 2 · 7 câu chuyện gốc',
  '/reading-listening-strategy': 'Chiến lược luyện đề',
  '/task2-foundations': 'Task 2 – Nền tảng & Ngữ pháp nâng band',
  '/reading': 'Reading',
  '/listening': 'Listening',
};

// The top nav comes from the site shell (js/bundles/app-shell.js → nav.js).
export default function StudentLayout() {
  const { pathname } = useLocation();

  useEffect(() => {
    const page = Object.keys(TITLES).find((p) => pathname.startsWith(p));
    document.title = page ? `${TITLES[page]} – EnglishWithDan` : 'EnglishWithDan';
    // A new page starts at the top (the vocab home handles its own scrolling)
    if (!pathname.startsWith('/dashboard')) window.scrollTo(0, 0);
  }, [pathname]);

  // The lazy pages suspend HERE, inside the router. A boundary only above
  // RouterProvider hid the whole router while a page's chunk loaded, which
  // drops its route subscription (a layout effect): a menu click in that
  // moment changed the address but left the old page on screen.
  return (
    <>
      <Suspense fallback={<div className="route-loading">Đang tải…</div>}>
        <Outlet />
      </Suspense>
      <Watermark />
    </>
  );
}
