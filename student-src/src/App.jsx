import { lazy, Suspense, useEffect } from 'react';
import { createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider, useLocation, useSearchParams } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthProvider';
import { ToastProvider } from './contexts/ToastProvider';
import ProtectedRoute from './routes/ProtectedRoute';
import StudentLayout from './layouts/StudentLayout';
import PageCss from './components/PageCss';
import VocabGate from './components/VocabGate';
import { bootReading } from './pages/reading/boot';
import { bootListening } from './pages/listening/boot';
import { IS_ENTRANCE_EMBED } from './utils/entranceEmbed';

import Dashboard from './pages/Dashboard';
import Welcome from './pages/dashboard/Welcome';
const BookView = lazy(() => import('./pages/dashboard/BookView'));
const Practice = lazy(() => import('./pages/dashboard/Practice'));
const Browse = lazy(() => import('./pages/dashboard/Browse'));
const Lesson = lazy(() => import('./pages/dashboard/Lesson'));
const Classroom = lazy(() => import('./pages/Classroom'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const Shop = lazy(() => import('./pages/Shop'));
const Inbox = lazy(() => import('./pages/Inbox'));
const Profile = lazy(() => import('./pages/Profile'));
const Tuition = lazy(() => import('./pages/Tuition'));
const ReviewHistory = lazy(() => import('./pages/ReviewHistory'));
const Dictation = lazy(() => import('./pages/Dictation'));
const Shadowing = lazy(() => import('./pages/Shadowing'));
const EssentialGrammar = lazy(() => import('./pages/EssentialGrammar'));
const WritingPractice = lazy(() => import('./pages/WritingPractice'));
const Task1Grammar = lazy(() => import('./pages/Task1Grammar'));
const SpeakingPart2 = lazy(() => import('./pages/SpeakingPart2'));
const Task2Template = lazy(() => import('./pages/Task2Template'));
const Task2Practice = lazy(() => import('./pages/Task2Practice'));
const Affiliate = lazy(() => import('./pages/Affiliate'));
const VocabBattle = lazy(() => import('./pages/VocabBattle'));
const ReadingListeningStrategy = lazy(() => import('./pages/ReadingListeningStrategy'));
const Task2Foundations = lazy(() => import('./pages/Task2Foundations'));
const Reading = lazy(() => import('./pages/Reading'));
const Listening = lazy(() => import('./pages/Listening'));
const Writing = lazy(() => import('./pages/Writing'));
const Speaking = lazy(() => import('./pages/Speaking'));
const VocabDaily = lazy(() => import('./pages/VocabDaily'));
const Roadmap = lazy(() => import('./pages/Roadmap'));
const Course = lazy(() => import('./pages/Course'));
const MockTest = lazy(() => import('./pages/MockTest'));
const MindsetExam = lazy(() => import('./pages/MindsetExam'));
const NotFound = lazy(() => import('./pages/NotFound'));

// Classic scripts a route needs (PageCss js=…), loaded only when it opens —
// they used to be in index.html, on every page of the app
const REVIEW_JS = ['shared/review-required-popup']; // review gate notice + Writing "viết lại" reminder
const T2_TPL_JS = ['shared/task2-generic-tpl', 'shared/task2-highlight'];

// Each list is the page's stylesheets in the old static page's order
const LEADERBOARD_CSS = ['entrance-test', 'vocab-leaderboard', 'pf-pages'];
const SHOP_CSS = ['entrance-test', 'shop', 'pf-pages', 'cosmetics'];
const INBOX_CSS = ['inbox', 'pf-pages'];
const PROFILE_CSS = ['profile', 'pf-profile', 'inventory', 'cosmetics'];
const TUITION_CSS = ['tuition', 'pf-pages'];
const REVIEW_HISTORY_CSS = ['review-history', 'pf-pages'];
const DICTATION_CSS = ['dictation', 'pf-pages'];
const SHADOWING_CSS = ['shadowing', 'pf-pages'];
// playful again after the page's own sheet: same order as the old page, or .eg-hero wipes the banner colour
const GRAMMAR_CSS = ['writing-practice', 'essential-grammar', 'playful', 'pf-pages'];
const WRITING_PRACTICE_CSS = ['writing-practice', 'writing-practice-page', 'playful', 'pf-pages'];
const TASK1_CSS = ['writing-practice', 'task1-practice', 'playful', 'pf-pages'];
const SPEAKING_PART2_CSS = ['writing-practice', 'task2-practice', 'playful', 'pf-pages', 'speaking-part2'];
const TASK2_TEMPLATE_CSS = ['writing-practice', 'task2-highlight', 'task2-generic-tpl', 'task2-template', 'playful'];
const TASK2_PRACTICE_CSS = ['writing-practice', 'task2-practice', 'task2-generic-tpl', 'task2-highlight', 'playful', 'pf-pages'];
const AFFILIATE_CSS = ['pf-pages'];
// mock-test.html's sheets in its order (dashboard.css is global; playful again after entrance-test, or .et-hero centres the banner)
const MOCK_TEST_CSS = ['entrance-test', 'playful', 'pf-pages'];
const VOCAB_DAILY_CSS = ['vocab-daily'];
const ROADMAP_CSS = ['roadmap'];
// Mindset midterm / final test page (pages/MindsetExam.jsx)
const MINDSET_EXAM_CSS = ['mindset-exam'];
const VOCAB_BATTLE_CSS = ['playful', 'vocab-battle'];
const STRATEGY_CSS = ['reading-listening-strategy', 'playful', 'pf-pages'];
const F2_CSS = ['task2-foundations', 'playful', 'pf-pages'];
// Test đầu vào's Reading/Listening frame (?embed=entrance) hides all but the exam screen
const EMBED_CSS = IS_ENTRANCE_EMBED ? ['exam-embed'] : [];
// reading.html's sheets in its order (playful again after mobile, as there)
const READING_CSS = ['style', 'reading', 'mobile', 'playful', 'qtype-filter', 'reading-extra', 'reading-tips-practice', 'cd-exam', ...EMBED_CSS];
// listening.html's sheets in its order
const LISTENING_CSS = ['listening', 'mobile', 'playful', 'qtype-filter', 'listening-extra', 'listening-tips-practice', 'cd-exam', 'listening-warmup', ...EMBED_CSS];
// writing.html's sheets in its order (tokens/components/dictionary-popup are global in the app)
const WRITING_CSS = ['writing', 'pdf-viewer', 'mobile', 'phrase-lookup', 'writing-extra', 'task2-highlight', 'task2-generic-tpl', 'playful', 'pf-writing'];
// speaking.html's sheets in its order, then the History / Sổ lỗi styles
const SPEAKING_CSS = ['speaking', 'pdf-viewer', 'mobile', 'speaking-extra', 'speaking-criteria', 'speaking-session-review', 'playful', 'pf-speaking', 'speaking-history'];
// The course pages' sheets in their order (tokens/components/mobile/dictionary-popup are global in the app)
const COURSE_CSS = {
  'writing-task1': ['writing-task1', 'course-theory', 'playful', 'pf-pages', 'course-ui'],
  'writing-task2-course': ['writing-task2-course', 'course-theory', 'playful', 'pf-pages', 'course-ui'],
  // Speaking books, Writing books and Mindset: one look (mindset-course.css)
  mindset: ['writing-task2-course', 'course-theory', 'speaking-response', 'mindset-course', 'playful', 'pf-pages', 'course-ui'],
};

// Hồ sơ → Affiliate became its own page (/app/affiliate, under BXH vocab);
// Hồ sơ → Mục tiêu became /app/lo-trinh
function ProfileRoute() {
  const [params] = useSearchParams();
  if (params.get('tab') === 'affiliate') return <Navigate to="/affiliate" replace />;
  // Hồ sơ → Mục tiêu became 🗺️ Lộ trình của tôi (2026-12-08)
  if (params.get('tab') === 'goal') return <Navigate to="/lo-trinh" replace />;
  return <PageCss names={PROFILE_CSS}><Profile /></PageCss>;
}

// The one Speaking course became three, one per book (2026-12-29). A lesson
// code names its book (SP2-L05); old links and old codes open Quyển 1.
function OldSpeakingCourse() {
  const { search } = useLocation();
  const m = /[?&]lesson=SP([123])-/.exec(search);
  return <Navigate to={m ? `/speaking-${m[1]}${search}` : '/speaking-1'} replace />;
}

// Test đầu vào is its own page (entrance-test.html in this build, shown as
// /test-dau-vao): open to visitors, so outside ProtectedRoute
function ToEntranceTest() {
  useEffect(() => { window.location.replace('/test-dau-vao' + window.location.search + window.location.hash); }, []);
  return null;
}

// A data router: running quizzes use useBlocker to ask before leaving
const router = createBrowserRouter(createRoutesFromElements(
  <>
    <Route path="/" element={<ProtectedRoute><StudentLayout /></ProtectedRoute>}>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="dashboard" element={<Dashboard />}>
        <Route index element={<Welcome />} />
        <Route path="book/:bookId" element={<BookView />} />
        <Route path="book/:bookId/practice" element={<Practice />} />
        <Route path="practice" element={<Practice />} />
        <Route path="lesson/:lessonId" element={<Lesson />} />
        <Route path="unit/:unitNumber" element={<Practice />} />
        <Route path="topics" element={<Browse key="topics" kind="topics" />} />
        <Route path="paraphrase" element={<Browse key="paraphrase" kind="paraphrase" />} />
      </Route>
      <Route path="classroom" element={<Classroom />} />
      <Route path="leaderboard" element={<PageCss names={LEADERBOARD_CSS}><Leaderboard /></PageCss>} />
      <Route path="shop" element={<PageCss names={SHOP_CSS}><Shop /></PageCss>} />
      <Route path="inbox" element={<PageCss names={INBOX_CSS}><Inbox /></PageCss>} />
      <Route path="profile" element={<ProfileRoute />} />
      <Route path="tuition" element={<PageCss names={TUITION_CSS}><Tuition /></PageCss>} />
      <Route path="review-history" element={<PageCss names={REVIEW_HISTORY_CSS}><ReviewHistory /></PageCss>} />
      <Route path="dictation" element={<PageCss names={DICTATION_CSS}><VocabGate what="Dictation"><Dictation /></VocabGate></PageCss>} />
      <Route path="shadowing" element={<PageCss names={SHADOWING_CSS}><VocabGate what="Shadowing"><Shadowing /></VocabGate></PageCss>} />
      <Route path="essential-grammar" element={<PageCss names={GRAMMAR_CSS} js={['shared/answer-match']}><VocabGate what="Essential Grammar"><EssentialGrammar /></VocabGate></PageCss>} />
      {/* "Viết câu nâng cao" was removed 2026-12-12 — its 12 structures are Task 2 course Buổi 5–11 */}
      <Route path="advanced-sentences" element={<Navigate to="/writing-task2-course?lesson=T2-L12" replace />} />
      <Route path="writing-practice" element={<PageCss names={WRITING_PRACTICE_CSS} js={REVIEW_JS}><VocabGate what="Viết câu giao tiếp"><WritingPractice /></VocabGate></PageCss>} />
      <Route path="task1-practice" element={<PageCss names={TASK1_CSS} js={['shared/t1-chart', ...REVIEW_JS]}><VocabGate what="Task 1 Grammar"><Task1Grammar /></VocabGate></PageCss>} />
      <Route path="speaking-part2" element={<PageCss names={SPEAKING_PART2_CSS}><VocabGate what="Part 2 · 7 câu chuyện"><SpeakingPart2 /></VocabGate></PageCss>} />
      <Route path="task2-template" element={<PageCss names={TASK2_TEMPLATE_CSS} js={T2_TPL_JS}><VocabGate what="Task 2 Templates"><Task2Template /></VocabGate></PageCss>} />
      <Route path="task2-practice" element={<PageCss names={TASK2_PRACTICE_CSS} js={[...T2_TPL_JS, ...REVIEW_JS]}><VocabGate what="Task 2 Luyện đề tuần"><Task2Practice /></VocabGate></PageCss>} />
      <Route path="task2-practice/:topicId" element={<PageCss names={TASK2_PRACTICE_CSS} js={[...T2_TPL_JS, ...REVIEW_JS]}><VocabGate what="Task 2 Luyện đề tuần"><Task2Practice /></VocabGate></PageCss>} />
      <Route path="affiliate" element={<PageCss names={AFFILIATE_CSS}><Affiliate /></PageCss>} />
      <Route path="vocab-battle" element={<PageCss names={VOCAB_BATTLE_CSS}><VocabBattle /></PageCss>} />
      <Route path="vocab-battle/:id" element={<PageCss names={VOCAB_BATTLE_CSS}><VocabBattle /></PageCss>} />
      <Route path="reading-listening-strategy" element={<PageCss names={STRATEGY_CSS}><VocabGate what="Chiến lược luyện đề"><ReadingListeningStrategy /></VocabGate></PageCss>} />
      <Route path="task2-foundations" element={<PageCss names={F2_CSS}><VocabGate what="Task 2 Nền tảng"><Task2Foundations /></VocabGate></PageCss>} />
      <Route path="reading" element={<PageCss names={READING_CSS} js={REVIEW_JS} preload={bootReading}><VocabGate what="Reading"><Reading /></VocabGate></PageCss>} />
      <Route path="listening" element={<PageCss names={LISTENING_CSS} js={REVIEW_JS} preload={bootListening}><VocabGate what="Listening"><Listening /></VocabGate></PageCss>} />
      <Route path="writing" element={<PageCss names={WRITING_CSS} js={[...T2_TPL_JS, ...REVIEW_JS]}><VocabGate what="Writing"><Writing /></VocabGate></PageCss>} />
      <Route path="speaking" element={<PageCss names={SPEAKING_CSS}><VocabGate what="Speaking"><Speaking /></VocabGate></PageCss>} />
      <Route path="mock-test" element={<PageCss names={MOCK_TEST_CSS}><VocabGate what="Mock Test" roadmap={false}><MockTest /></VocabGate></PageCss>} />
      <Route path="lo-trinh" element={<PageCss names={ROADMAP_CSS}><Roadmap /></PageCss>} />
      {/* no VocabGate: a sitting already running must stay reachable — the
          server's start route applies the daily-vocab lock to NEW sittings */}
      <Route path="mindset-exam" element={<PageCss names={MINDSET_EXAM_CSS}><MindsetExam /></PageCss>} />
      <Route path="vocab-daily" element={<PageCss names={VOCAB_DAILY_CSS}><VocabDaily /></PageCss>} />
      {['writing-task1', 'writing-task2-course', 'writing-1', 'writing-2', 'writing-3', 'speaking-1', 'speaking-2', 'speaking-3', 'mindset-0', 'mindset-1', 'mindset-2'].map((k) => (
        <Route key={k} path={k} element={<PageCss names={COURSE_CSS[/^(mindset|speaking|writing)-\d/.test(k) ? 'mindset' : k]}><VocabGate what="khóa học"><Course kind={k} /></VocabGate></PageCss>} />
      ))}
      <Route path="speaking-course" element={<OldSpeakingCourse />} />
      <Route path="*" element={<NotFound />} />
    </Route>
    <Route path="entrance-test" element={<ToEntranceTest />} />
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </>,
), { basename: '/app' });

// Tell the site nav (js/nav.js) about route changes
router.subscribe(() => window.dispatchEvent(new Event('ews:route')));
// …and let it change route without a page load
window.ewsNavigate = (to, opts) => router.navigate(to, opts);

// Plain links to /app/… (site menu, list cards) go through the router, so
// they stay in its history and Back can be guarded during a quiz.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href^="/app/"]');
  if (!a || (a.target && a.target !== '_self') || !/^\/app(\/|$)/.test(location.pathname)) return;
  // /app/entrance-test.html, /app/parent.html… are pages of their own, not
  // routes here (the router would send them to its "*" → /dashboard)
  if (/\.html(?:[?#]|$)/.test(a.getAttribute('href'))) return;
  e.preventDefault();
  router.navigate(a.getAttribute('href').slice('/app'.length));
});

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Suspense fallback={<div className="route-loading">Đang tải…</div>}>
          <RouterProvider router={router} />
        </Suspense>
      </ToastProvider>
    </AuthProvider>
  );
}
