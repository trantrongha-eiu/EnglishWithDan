// What /app/reading needs before it can show its list, started all at once
// when the route opens (App.jsx, next to its stylesheets) instead of one
// after another: the page chunk, the old page's scripts and the first list.
// Kept apart from engine.js so App.jsx can import it without the engine.
import { createCardLists } from '../../utils/cardLists';
import { loadScripts } from '../../utils/legacyScripts';
import { prefetch } from '../../utils/prefetch';
import { IS_ENTRANCE_EMBED } from '../../utils/entranceEmbed';
import { captureQType } from '../../utils/qtypeDeepLink';

// The old page's script tags (order kept: later ones read earlier globals)
export const SCRIPTS = [
  'shared/route-params', 'shared/course-return', 'shared/highlight-store', 'shared/question-notes',
  'shared/attempt-history', 'shared/review-inline', 'shared/proctor-capture', 'shared/proctor-engine',
  'shared/mock-test', 'shared/exam-mode-select', 'shared/synonym-prompt', 'shared/series-nav',
  'shared/cd-footer', 'shared/qtype-filter', 'reading-tips', 'shared/tips-practice-shell', 'reading-tips-practice',
];

export const TESTS_PATH = '/reading/tests';
export const RD_PRACTICE_PAGE_SIZE = 15;
export const RD_PRACTICE_CATEGORIES = ['passage1', 'passage2', 'passage3', 'actual-test'];

// Bài lẻ lists, one per tab ('all' = every passage mixed)
export const readingLists = createCardLists({
  url: (cat, limit) => `/reading/practice/list?category=${cat}${limit ? `&limit=${limit}` : ''}`,
  itemsKey: 'passages',
  keys: ['all', ...RD_PRACTICE_CATEGORIES],
  pageSize: RD_PRACTICE_PAGE_SIZE,
});

const loadChunk = () => import('../Reading');

// The reads engine.js init() makes for this URL (see its branches)
export function bootReading() {
  captureQType('reading');
  loadChunk().catch(() => {}); // lazy() in App.jsx reports a failure
  loadScripts(SCRIPTS).catch(() => {}); // Reading.jsx reports a failure
  const q = new URLSearchParams(window.location.search);
  // Test đầu vào's frame shows the one passage the parent page hands it
  if (IS_ENTRANCE_EMBED || q.get('mock') || q.get('review') || q.get('practiceReview')) return;
  prefetch(TESTS_PATH);
  const mode = q.get('mode') ?? q.get('tab');
  if ((mode === 'single' || mode === 'lele') && !q.get('passageId') && !q.get('testId')) {
    const cat = q.get('category');
    readingLists.prime(RD_PRACTICE_CATEGORIES.includes(cat) ? cat : 'all');
  }
}
