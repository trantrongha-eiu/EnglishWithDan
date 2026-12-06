// What /app/listening needs before it can show its list, started all at
// once when the route opens (App.jsx, next to its stylesheets) instead of
// one after another: the page chunk, the old page's scripts and the first
// list. Kept apart from engine.js so App.jsx can import it without the engine.
import { createCardLists } from '../../utils/cardLists';
import { loadScripts } from '../../utils/legacyScripts';
import { prefetch } from '../../utils/prefetch';
import { IS_ENTRANCE_EMBED } from '../../utils/entranceEmbed';
import { captureQType } from '../../utils/qtypeDeepLink';

// The old page's script tags (order kept: later ones read earlier globals)
export const SCRIPTS = [
  'shared/route-params', 'shared/course-return', 'shared/highlight-store', 'shared/question-notes',
  'shared/transcript-sync', 'shared/attempt-history', 'shared/review-inline', 'shared/proctor-capture',
  'shared/proctor-engine', 'shared/mock-test', 'shared/cd-footer', 'shared/exam-mode-select',
  'shared/synonym-prompt', 'shared/series-nav', 'shared/qtype-filter', 'listening-warmup',
  'listening-tips', 'shared/tips-practice-shell', 'listening-tips-practice',
];

export const TESTS_PATH = '/listening/tests';
export const LT_PRACTICE_PAGE_SIZE = 15;
export const LT_PRACTICE_PARTS = [1, 2, 3, 4, 'actual'];

// Bài lẻ lists, one per tab ('all' = every section mixed)
export const listeningLists = createCardLists({
  url: (part, limit) => (part === 'actual' ? '/listening/practice/list?actualTest=true' : `/listening/practice/list?part=${part}`)
    + (limit ? `&limit=${limit}` : ''),
  itemsKey: 'sections',
  keys: ['all', ...LT_PRACTICE_PARTS],
  pageSize: LT_PRACTICE_PAGE_SIZE,
});

const loadChunk = () => import('../Listening');

// Same rule as engine.js _ltParsePart()
const parsePart = (raw) => {
  if (raw === 'actual') return 'actual';
  const n = parseInt(raw, 10);
  return [1, 2, 3, 4].includes(n) ? n : 'all';
};

// The reads engine.js init() makes for this URL (see its branches)
export function bootListening() {
  captureQType('listening');
  loadChunk().catch(() => {}); // lazy() in App.jsx reports a failure
  loadScripts(SCRIPTS).catch(() => {}); // Listening.jsx reports a failure
  const q = new URLSearchParams(window.location.search);
  // Test đầu vào's frame shows the one section the parent page hands it
  if (IS_ENTRANCE_EMBED || q.get('mock') || q.get('review') || q.get('practiceReview')) return;
  prefetch(TESTS_PATH);
  const mode = q.get('mode') ?? q.get('tab');
  if ((mode === 'single' || mode === 'lele') && !q.get('sectionId') && !q.get('gapfillId')) {
    listeningLists.prime(parsePart(q.get('part')));
  }
}
