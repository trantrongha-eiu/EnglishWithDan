/* ═══════════════════════════════════════════════════════════════════════
   frontend/js/reading-v2.js  –  EnglishWithDan Reading Module v2
   Supports: questionGroups (table, note-form, bullet-list, map,
             matching-options, plain) + legacy questions[] flat array
═══════════════════════════════════════════════════════════════════════ */

const API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';   // backend on Render
const DURATION = 3600;  // 60 min in seconds

// Escapes a value for embedding inside a single-quoted JS string literal
// that itself sits inside a double-quoted HTML event-handler attribute
// (e.g. onclick="fn('${escH(word)}')") — escHtml() (which only escapes
// &/</>/") is NOT safe there: any drag-drop word/option/test name
// containing an apostrophe (e.g. "don't", "it's" — common in real IELTS
// passage word banks) breaks out of the JS string and leaves that
// element's handler silently non-functional. `'` is escaped to `\'`
// (a JS string escape, not an HTML entity) so it survives HTML
// attribute parsing intact and is correctly unescaped by the JS engine.
// Backslash MUST be escaped before the quote-escaping step below — otherwise
// a word/label ending in a literal backslash immediately followed by an
// apostrophe (e.g. "Anne\'s") lets that backslash pair with the escaped
// quote and consume the onclick="...('...')" JS string's real closing quote,
// corrupting the attribute and silently breaking that element's handler.
function escH(s) { return (s || '').replace(/\\/g, '\\\\').replace(/&/g, '&amp;').replace(/'/g, "\\'").replace(/"/g, '&quot;'); }

/* ── State ─────────────────────────────────────────────────────────── */
const state = {
  passages: [],          // passages for current exam
  attemptId: null,
  testId: null,
  testName: '',
  answers: {},           // { questionNumber: value }
  timer: null,
  secondsLeft: DURATION,
  currentPassageIdx: 0,
  tool: 'none',          // 'none' | 'highlight' | 'dict'
  isReview: false,
  submitted: false,
  reviewData: null,
  // 'practice' (default, today's only behavior) | 'simulation' (Test
  // Simulation mode — dictionary/lookup blocked, ExamProctor armed). Set by
  // startExam()/_enterPracticeScreen() from the server's own echoed mode,
  // never trusted from anywhere else client-side.
  mode: 'practice',
  // "Chọn phần làm": passage numbers picked for this attempt ([1, 3]), or
  // null = the whole test. Echoed by /api/reading/start.
  parts: null,
};

// ExamModeSelect's "Chọn phần làm" config for a full Reading test.
const READING_PARTS = { count: 3, unit: 'Passage', minutesEach: 20 };

// "Cam 19 - Test 1 · Passage 1, 3" for a partial attempt.
function _titleWithParts(name, parts) {
  return parts && parts.length ? `${name} · Passage ${parts.join(', ')}` : name;
}

let allTests = [];
let _userPlan = 'free';   // refreshed on loadTests
let _activeFilter = 'all';
let _rdPage = 1;
const RD_PAGE_SIZE = 8; // 4-column grid → exactly 2 full rows per page (matches Listening)
// "Bộ đề" column (js/shared/series-nav.js): '' | 's:Quýt 18' | 'f:Quýt'.
// Remembered for the tab so coming back from a test keeps the same book.
let _rdSeries = (() => { try { return sessionStorage.getItem('rd-series') || ''; } catch (e) { return ''; } })();
let _rdPracticePage = 1;
const RD_PRACTICE_PAGE_SIZE = 15;
let _allPracticePassages = [];
let _currentPracticeCategory = '';
const RD_PRACTICE_CATEGORIES = ['passage1', 'passage2', 'passage3', 'actual-test'];
// Bài lẻ list tab: 'all' (default, every passage mixed) | one of the above.
function _rdParseCategory(raw) { return RD_PRACTICE_CATEGORIES.includes(raw) ? raw : 'all'; }
function _rdListUrl(cat) { return cat === 'all' ? '?mode=single' : `?mode=single&category=${cat}`; }
let _rdCategoryCache = {};      // category → { passages, doneMap }
let _rdCategoryLoading = {};    // category → in-flight list request (search)
let _testsCache = null;         // { tests, userPlan, planExpiresAt } — avoids refetching /api/reading/tests on every list-screen return
let _testsCacheAt = 0;
const TESTS_CACHE_TTL_MS = 60000;
let _rdGlobalSearchActive = false;
let _rdGlobalSearchToken = 0;
let _rdListToken = 0;          // loadPracticePassages() — latest call wins
let _practiceMode = false;   // true khi đang luyện bài lẻ từ list screen
let _mockMode = false;       // true khi mở trang này là bước 2/4 của bài thi thử full (?mock=<id>&skill=reading) — xem shared/mock-test.js
let _practiceCategory = '';  // 'passage1' | 'passage2' | 'passage3'
let _practiceDoneMap = {};   // passageId → { count, lastScore, lastTotal }
let _practiceStatusFilter = 'all'; // 'all' | 'done' | 'new'
// "Dạng câu hỏi" checkboxes (js/shared/qtype-filter.js). Kept across tab
// switches so e.g. "Passage 3 + Matching Headings" works.
let _rdQTypeFilter = null;
function _rdQTypes() {
  if (!_rdQTypeFilter && window.QTypeFilter) {
    _rdQTypeFilter = window.QTypeFilter.create({ mount: 'rd-qtype-filter', module: 'reading', onChange: _applyPracticeFilters });
  }
  return _rdQTypeFilter;
}

/* ── Practice stopwatch ─────────────────────────────────────────────── */
let _practiceTimer     = null;
let _practiceStartTime = 0;
let _practiceElapsedSec = 0;

/* Highlight cache – preserve <span class="hl"> spans across passage switches */
const passageHlCache = {};   // exam mode  : { passageIdx: passageInnerHTML }
const reviewHlCache = {};   // review mode: { passageIdx: passageInnerHTML }

/* switchPassage()/switchReviewPassage() skip re-rendering when `idx` already
   equals state.currentPassageIdx (see the guard in each) — deliberately, so
   a redundant click on the already-open tab doesn't wipe in-progress
   highlights. That guard alone can't tell that apart from "a brand-new
   startExam()/resumeExam()/renderReview() call just reset currentPassageIdx
   back to 0 while #passage-inner/#review-passage-inner still holds a
   DIFFERENT passage's markup from the previous session" — idx(0) ===
   currentPassageIdx(0) is true either way, so the guard fired and the stale
   DOM was never replaced, silently "stuck" on whatever passage was showing
   before (reported bug: reviewing a new attempt, or starting a new exam,
   right after finishing one in the same page load, could leave the last
   passage's content on screen while every nav button/state thought passage
   1 was active). Tracking which `state.passages` ARRAY each panel was last
   rendered from — not just the index — lets the guard tell a genuine same-
   tab re-click (array unchanged) apart from a fresh session reusing index 0
   by coincidence (a new array, even if by chance also stopped at index 0).
   Each function updates its own var once it actually renders `idx`. */
let _passageInnerRenderedFor = null;
let _reviewPassageInnerRenderedFor = null;

/* Passage panel markup (title + text), shared by exam, review and the
   single-passage screens. The title is always shown unless the content
   opens with a heading that just repeats it — Cambridge passages open with
   a different subtitle ("The arid valleys of southern Peru…" under "The
   return of the huarango"), and hiding the title for every leading heading
   left students with no way to tell which passage it was. The element stays
   in the DOM either way (only .is-dup hides it) so saved highlight offsets
   over the panel's text don't shift. */
function _normTitle(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
// Same text give or take spacing/one word ("Teleworking" / "Tele-working",
// "…Discovery of Slowness" / "…Discovery of the Slowness").
function _headingRepeatsTitle(t, h) {
  if (!t || !h) return false;
  const a = t.replace(/ /g, ''), b = h.replace(/ /g, '');
  if (a === b || b.startsWith(a) || a.startsWith(b)) return true;
  const tw = t.split(' '), hw = h.split(' '), hs = new Set(hw);
  const hit = tw.filter(w => hs.has(w)).length;
  return hw.length <= tw.length + 2 && hit >= tw.length - 1 && hit >= Math.ceil(tw.length * 0.6);
}
function passageBodyHtml(p) {
  const m = /^\s*<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/i.exec(p.content || '');
  const dup = !!m && _headingRepeatsTitle(_normTitle(p.title), _normTitle(m[2]));
  return `<div class="passage-title${dup ? ' is-dup' : ''}">${escHtml(p.title || '')}</div>
     <div class="passage-text">${p.content || ''}</div>`;
}

/* ── Highlights surviving submission (localStorage, keyed by attemptId) ──
   Exam-mode highlights lived only in passageHlCache/reviewHlCache — both
   in-memory and both wiped the moment exam mode ended, so anything a
   student highlighted while taking the test was gone the instant they
   submitted. The passage panel renders identical markup in exam and review
   (see the shared `passage-title`/`passage-text` template), so its raw
   highlighted HTML can be reused directly; the questions panel does NOT
   (review adds correct/wrong indicators and explanations exam markup never
   has), so only the highlighted TEXT is saved for that panel and
   re-applied by matching it against the freshly-rendered review markup.
   Since 2026-10-07 the passage half is kept as text offsets (not HTML) and
   everything is also saved on the server — see js/shared/highlight-store.js
   for why localStorage alone kept losing them. */
// passageIdx -> { p: offset ranges, q: question texts } restored from
// storage/server for a tab not rendered yet this session. Applied (and
// dropped) by switchPassage()/switchReviewPassage()'s fresh-render path, and
// merged into every save until then so a tab the student never reopens
// keeps its highlights (a resumed exam used to overwrite them all with
// only what was highlighted after the reload).
let _pendingHl = {};

function _readingHlStorageKey(attemptId) { return `ews_reading_hl_${attemptId}`; }

// Applies a pending { p, q } entry to freshly rendered panels.
function _applyPendingHl(idx, passageInner, questionsInner) {
  window.HighlightStore.applyPending(_pendingHl, idx, passageInner, questionsInner, false);
}

// Called after every highlight is made in exam mode OR while viewing a
// review screen (renderReview() restores from this same storage key/server
// copy on open, so a highlight added directly in review must be saved back
// too). Flushes the current (live) passage tab into the right in-memory
// cache first — otherwise the tab the student is actively highlighting on
// would never get captured until they switch away from it — then saves
// everything highlighted so far, locally and on the server.
function _saveReadingHighlightsToStorage() {
  // Review mode has no state.attemptId (only ever set by exam start/resume)
  // — the attempt being reviewed lives in state.reviewData instead.
  const attemptId = state.isReview ? state.reviewData?.attempt?._id : state.attemptId;
  if (!attemptId) return;
  const cache = state.isReview ? reviewHlCache : passageHlCache;
  const passageInner = document.getElementById(state.isReview ? 'review-passage-inner' : 'passage-inner');
  const questionsInner = document.getElementById(state.isReview ? 'review-questions-inner' : 'questions-inner');
  if (passageInner || questionsInner) {
    cache[state.currentPassageIdx] = {
      passage: passageInner ? passageInner.innerHTML : null,
      questions: questionsInner ? questionsInner.innerHTML : null,
    };
  }
  const HS = window.HighlightStore;
  const parts = Object.assign({}, _pendingHl);
  for (const idx in cache) {
    const entry = cache[idx];
    parts[idx] = { p: HS.serializeHtml(entry.passage), q: window.HighlightStore.extractTexts(entry.questions) };
  }
  const data = HS.build(parts);
  HS.writeLocal(_readingHlStorageKey(attemptId), data);
  HS.saveRemote('reading', attemptId, data);
}

// Single-passage practice/retry ("Luyện: <passage title>") equivalent of
// _saveReadingHighlightsToStorage() above. A practice attempt only gets an
// id when it's submitted, so until then its highlights are a local draft
// keyed by passageId (lets resumePractice() bring them back after a reload);
// _doSubmitRetry() sends them along with the result, and from then on they
// belong to that attempt id (local copy + server), so redoing the same
// passage no longer overwrites — or, with nothing highlighted, wipes — the
// highlights an earlier attempt's review shows.
function _retryHlStorageKey(passageId) { return `ews_reading_hl_retry_${passageId}`; }
function _retryAttemptHlStorageKey(attemptId) { return `ews_reading_hl_rp_${attemptId}`; }

function _collectRetryHighlights() {
  const passageInner = document.getElementById('retry-passage-inner');
  const questionsInner = document.getElementById('retry-questions-inner');
  return window.HighlightStore.build({
    0: {
      p: window.HighlightStore.serialize(passageInner),
      q: window.HighlightStore.extractTexts(questionsInner ? questionsInner.innerHTML : ''),
    },
  });
}

function _saveRetryHighlightsToStorage() {
  const HS = window.HighlightStore;
  const attemptId = _retryState?.savedAttemptId;
  const passageId = _retryState?.practicePassageId;
  if (!attemptId && !passageId) return;
  const data = _collectRetryHighlights();
  if (attemptId) {
    HS.writeLocal(_retryAttemptHlStorageKey(attemptId), data);
    HS.saveRemote('reading-practice', attemptId, data);
  } else {
    HS.writeLocal(_retryHlStorageKey(passageId), data);
  }
}

// Re-applies a saved practice entry (part "0") to the retry screen panels.
function _applyRetryHighlights(saved, { passage = true, questions = true } = {}) {
  const part = saved?.parts?.[0];
  if (!part) return;
  if (passage && part.p?.length) window.HighlightStore.apply(document.getElementById('retry-passage-inner'), part.p);
  if (questions && part.q?.length) window.HighlightStore.applyTexts(document.getElementById('retry-questions-inner'), part.q);
}

/* ── Stopwatch helpers ──────────────────────────────────────────────── */
// `limitSec` (Test Simulation only — undefined/null for Practice, exactly
// today's behavior): once elapsed reaches this, auto-submits the attempt,
// same "time's up" convention the full-test exam's own countdown already
// uses. Still shown as a count-UP stopwatch (unchanged UI) rather than a
// new countdown widget — the enforcement is what makes this exam-condition
// timing, not which direction the display counts.
function _startPracticeTimer(totalQ, limitSec) {
  _practiceStartTime = Date.now();
  _practiceElapsedSec = 0;
  _clearPracticeTimer();

  const swEl   = document.getElementById('practice-stopwatch');
  const txtEl  = document.getElementById('practice-progress-txt');
  const barWrap = document.getElementById('practice-prog-bar');
  const barFill = document.getElementById('practice-prog-fill');

  if (swEl)   { swEl.textContent = '00:00'; swEl.className = 'practice-stopwatch'; swEl.style.display = ''; }
  if (txtEl)  { txtEl.textContent = `0 / ${totalQ} câu`; txtEl.style.display = ''; }
  if (barWrap){ barWrap.style.display = ''; }
  if (barFill){ barFill.style.width = '0%'; barFill.className = 'practice-prog-fill'; }

  _practiceTimer = setInterval(() => {
    const secs = Math.floor((Date.now() - _practiceStartTime) / 1000);
    _practiceElapsedSec = secs;
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    if (swEl) {
      swEl.textContent = `${m}:${s}`;
      swEl.className = secs >= 1200 ? 'practice-stopwatch sw-slow'
                     : secs >= 600  ? 'practice-stopwatch sw-medium'
                     : 'practice-stopwatch';
    }
    // Bypasses submitRetry()'s "answer at least 1 question" guard and
    // calls _doSubmitRetry() directly — same unconditional-submit-at-
    // timeout convention the full-test exam's own countdown uses
    // (startTimer() above calls submitExam() with no such guard either).
    // The `secs >= limitSec` check would otherwise refire every tick once
    // past the threshold; _clearPracticeTimer() makes this genuinely
    // one-shot.
    if (limitSec && secs >= limitSec) {
      _clearPracticeTimer();
      showVocabToast('Hết giờ Test Simulation — tự động nộp bài.', 'warning', 4000);
      _doSubmitRetry().catch(e => { console.error('[_startPracticeTimer timeout]', e); showVocabToast('Lỗi hiển thị kết quả: ' + e.message, 'error'); });
    }
  }, 1000);
}

function _stopPracticeTimer() {
  _clearPracticeTimer();
  const swEl = document.getElementById('practice-stopwatch');
  if (swEl) swEl.classList.add('sw-stopped');
  return _practiceElapsedSec;
}

function _clearPracticeTimer() {
  if (_practiceTimer) { clearInterval(_practiceTimer); _practiceTimer = null; }
}

function _hidePracticeHUD() {
  ['practice-stopwatch', 'practice-progress-txt', 'practice-prog-bar'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

function _updatePracticeProgress() {
  if (!_practiceTimer) return; // only while timer is running (before submit)
  const passage = state.passages[0];
  if (!passage) return;
  const allQ   = getAllQuestionsFromPassage(passage);
  const total  = allQ.length;
  const answered = allQ.filter(q => {
    const a = state.answers[q.questionNumber];
    return a && a !== '[]';
  }).length;

  const txtEl  = document.getElementById('practice-progress-txt');
  const barFill = document.getElementById('practice-prog-fill');
  const pct    = total ? Math.round(answered / total * 100) : 0;

  if (txtEl)  txtEl.textContent = `${answered} / ${total} câu`;
  if (barFill) {
    barFill.style.width = `${pct}%`;
    barFill.className = answered === total ? 'practice-prog-fill fill-done'
                      : pct >= 50          ? 'practice-prog-fill fill-half'
                      : 'practice-prog-fill';
  }

  // Highlight answered q-nav buttons
  document.querySelectorAll('#retry-q-nav .q-nav-btn').forEach(btn => {
    const m = (btn.getAttribute('onclick') || '').match(/\d+/);
    if (m) {
      const a = state.answers[+m[0]];
      btn.classList.toggle('q-nav-answered', !!(a && a !== '[]'));
    }
  });
  if (window.CDFooter && window.CDFooter.isMounted()) window.CDFooter.refresh();
}

/* ══════════════════════════════════════════════════════════════════════
   INIT
══════════════════════════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', async () => {
  if (!requireAuth()) return;
  // Was localStorage.getItem('userName') — that key is never written
  // anywhere in the app (confirmed project-wide, Phase 3 audit), so the
  // greeting always silently fell back to "bạn". Fixed as part of
  // centralizing session reads onto AuthService (Phase 5).
  const _greetUser = window.AuthService.getUser();
  const userName = (_greetUser && (_greetUser.firstName || _greetUser.username)) || 'bạn';
  const el = document.getElementById('userName');
  if (el) el.textContent = `👋 ${userName}`;

  initDividerDrag('split-divider', 'split-passage', 'split-questions');
  initDividerDrag('review-divider', 'review-passage', 'review-questions');
  initDividerDrag('retry-divider', 'retry-passage', 'retry-questions');
  document.addEventListener('keydown', handleKeyShortcuts);

  // Entrance Test's Reading section (this page inside its iframe).
  const entranceHost = _entranceEmbedHost();
  if (entranceHost) { _enterEntranceEmbed(entranceHost); return; }

  // Handle browser back/forward button
  window.addEventListener('popstate', async (e) => {
    const s        = e.state?.screen;
    const mode     = e.state?.mode ?? e.state?.tab; // support both new {mode} and old {tab} state keys
    const category = e.state?.category || 'all';
    const isSingle = mode === 'single' || mode === 'lele';

    // If an active practice session is running, clean it up before navigating.
    // Deliberately does NOT clearPracticeStorage() here (unlike closeRetry(),
    // the in-app "Chọn bài khác" exit, which does) — the browser Back button
    // bypasses that button's confirmCloseRetry() gate entirely, so this used
    // to silently discard the student's answer draft with no warning at all,
    // even though savePracticeToStorage() had already been saving it as they
    // worked specifically so the "Bài dở dang... Tiếp tục" resume banner
    // could offer it back. Leaving the draft alone here means Back just acts
    // like closing the tab — the existing resume flow recovers it naturally
    // the next time the student opens practice mode, no confirm dialog needed.
    if (_practiceMode || _retryState?.isPractice) {
      window.onbeforeunload = null;
      _clearPracticeTimer();
      _hidePracticeHUD();
      _setRetryCdSkin(false, false);
      _retryState = null;
      _practiceMode = false;
      // Browser Back from a practice opened by a course lesson → that lesson.
      if (window.CourseReturn?.go()) return;
      const listEl = document.getElementById('practice-passage-list');
      if (listEl) listEl.innerHTML = '';
      await loadTests(false);
      document.querySelectorAll('.plele-tab').forEach(t =>
        t.classList.toggle('plele-active', t.dataset.category === category)
      );
      setReadingMode(mode === 'full' ? 'full' : mode === 'tips' ? 'tips' : 'lele', false);
      return;
    }

    if (!s || s === 'list') {
      // Stop exam timer when navigating back — prevents practice answers contaminating exam localStorage
      if (state.timer && state.attemptId && !state.submitted) {
        saveExamToStorage();
        clearInterval(state.timer);
        state.timer = null;
      }
      await loadTests(false);
      if (isSingle) {
        document.querySelectorAll('.plele-tab').forEach(t =>
          t.classList.toggle('plele-active', t.dataset.category === category)
        );
        setReadingMode('lele', false);
      } else if (mode === 'tips') {
        setReadingMode('tips', false);
      } else {
        setReadingMode('full', false);
      }
    } else if (s === 'starting' && e.state.testId) {
      // Browser forward into a test start — treat as back to list
      await loadTests(false);
    } else if (s === 'practice' && e.state.passageId) {
      // Forward button to a saved practice URL — re-enter that practice (silent: no re-push)
      startPractice(e.state.passageId, e.state.category || 'passage1', true);
    }
  });

  // Full mock test, step 2/4 (?mock=<id>&skill=reading): skip the list
  // screen and start the assigned reading test straight away.
  if (window.MockTest && window.MockTest.active() && window.MockTest.params().skill === 'reading') {
    try {
      const mt = await window.MockTest.fetchCurrent();
      const tid = mt && mt.bundle && mt.bundle.readingTestId;
      if (!tid) { showVocabToast('Không tìm thấy đề Reading của bài thi thử', 'error'); location.href = 'dashboard.html'; return; }
      _mockMode = true;
      window.MockTest.showBanner('reading');
      // Run voided mid-Reading → save the answers so far for the teacher.
      if (window.MockTest.setDisqualifySaver) window.MockTest.setDisqualifySaver(_saveDisqualifiedReading);
      state.testId = tid;
      // Mandatory screen share first — no exam clock runs behind its prompt.
      if (window.MockTest.ready) await window.MockTest.ready();
      // Class homework may give only some passages (bundle.readingParts).
      const mtParts = mt.bundle.readingParts && mt.bundle.readingParts.length ? mt.bundle.readingParts : null;
      await _doStartExam(tid, 'practice', mtParts);
    } catch (e) {
      showVocabToast('Lỗi mở bài thi thử', 'error');
      location.href = 'dashboard.html';
    }
    return;
  }

  // Check URL params on load. Clean path-based deep links (/reading/test/:id,
  // /reading/review/:id — served via _redirects rewrites, see Phase 4
  // routing notes) are checked first via shared/route-params.js; when one
  // matches, the address bar is already showing the correct clean URL, so
  // the history.replaceState() calls below are skipped for that case
  // rather than overwriting it with the old ?testId=/?review= form.
  const cleanRoute = window.RouteParams ? window.RouteParams.match([
    { pattern: /^\/reading\/test\/([^/?#]+)$/,   param: 'testId' },
    { pattern: /^\/reading\/review\/([^/?#]+)$/, param: 'reviewId' }
  ]) : null;

  const params = new URLSearchParams(location.search);
  const reviewId       = (cleanRoute && cleanRoute.reviewId) || params.get('review');
  const testIdParam    = (cleanRoute && cleanRoute.testId) || params.get('testId');
  const passageIdParam = params.get('passageId');
  const modeParam      = params.get('mode') ?? params.get('tab'); // ?mode=single/full; legacy ?tab=lele accepted
  const categoryParam  = params.get('category') || 'passage1';
  const fromCleanPath  = !!cleanRoute;
  // ?exam=practice|simulation — the mode-specific start link (see
  // RouteParams.examMode). Practice starts straight away; Simulation still
  // goes through ExamModeSelect (pre-selected) so a link never starts a
  // proctored attempt without the student's click.
  const examParam      = window.RouteParams ? window.RouteParams.examMode() : null;
  // ?lock=1 — homework given in that mode only (no "Chọn chế độ khác").
  const examLocked     = window.RouteParams ? window.RouteParams.examLocked() : false;
  // ?parts=1,3 — a "Chọn phần làm" link: those passages only.
  const partsParam     = window.RouteParams ? window.RouteParams.examParts(READING_PARTS.count) : null;

  if (reviewId) {
    if (!fromCleanPath) history.replaceState({ screen: 'review', reviewId }, '', `?review=${reviewId}`);
    await loadReview(reviewId);
    return;
  }

  // ?practiceReview=<ReadingPracticeAttempt id> — one past "Bài lẻ" attempt.
  // Opened by admin "Lịch sử làm bài" (staff may view any student's).
  const practiceReviewId = params.get('practiceReview');
  if (practiceReviewId) {
    await loadPracticeReview(practiceReviewId);
    return;
  }

  await loadTests();

  if (testIdParam) {
    const test = allTests.find(t => t._id === testIdParam);
    // Reloading the exam's own URL mid-test: resume the saved attempt
    // (same as the "Tiếp tục" banner) instead of starting a fresh one,
    // which would wipe the in-progress answers via clearExamStorage().
    await checkResumeExam();
    const _saved = document.getElementById('resume-banner')?._resumeData;
    if (test && _saved && String(_saved.testId) === String(test._id) && !_saved.mockId) {
      resumeExam();
      return;
    }
    if (test) {
      // Same hasPremiumAccess() fix as goToStartTest() below (Phase 5
      // audit finding) — was raw `_userPlan === 'premium'` here too, which
      // never included the staff bypass or the free-trial 24h window
      // hasPremiumAccess() applies, wrongly paywalling a legitimate
      // trial/staff user who opens a direct/shared test link.
      if (window.AuthService.hasPremiumAccess()) {
        if (!fromCleanPath) history.replaceState({ screen: 'starting', testId: test._id, testName: test.name }, '', `?testId=${test._id}${window.RouteParams ? window.RouteParams.examSuffix(examParam) + window.RouteParams.partsSuffix(partsParam) + (examLocked ? '&lock=1' : '') : ''}`);
        state.testId = test._id;
        state.testName = test.name;
        if (examParam === 'simulation' && window.ExamModeSelect) {
          window.ExamModeSelect.open({
            skill: 'reading', preferred: 'simulation', locked: examLocked, parts: { ...READING_PARTS, picked: partsParam },
            onPractice: parts => _doStartExam(test._id, 'practice', parts),
            onSimulation: parts => _doStartExam(test._id, 'simulation', parts),
          });
        } else {
          _doStartExam(test._id, 'practice', partsParam);
        }
      } else {
        // Same fromCleanPath guard as the premium branch above — this was
        // missing (routing audit finding), so a free user opening the
        // clean /reading/test/:id link had it silently dirtied to
        // reading.html?mode=full the moment the upgrade modal opened.
        if (!fromCleanPath) history.replaceState({ screen: 'list', mode: 'full' }, '', '?mode=full');
        openUpgradeModal();
      }
    }
  } else if (passageIdParam) {
    // Shareable practice link: build a list entry first so Back works
    history.replaceState({ screen: 'list', mode: 'single', category: categoryParam }, '', `?mode=single&category=${categoryParam}`);
    document.querySelectorAll('.plele-tab').forEach(t =>
      t.classList.toggle('plele-active', t.dataset.category === categoryParam)
    );
    setReadingMode('lele', false);
    // No ?category= (homework links, /reading/practice/:id) is fine —
    // startPractice() corrects the tab/URL from the fetched passage itself.
    if (examParam === 'practice') await startPractice(passageIdParam, categoryParam, false, 'practice');
    else await startPractice(passageIdParam, categoryParam, false, null, examParam, examLocked);
  } else if (modeParam === 'single' || modeParam === 'lele') {
    // No ?category= on the Bài lẻ list = the 'all' tab (every passage mixed).
    const listCat = _rdParseCategory(params.get('category'));
    history.replaceState({ screen: 'list', mode: 'single', category: listCat }, '', _rdListUrl(listCat));
    document.querySelectorAll('.plele-tab').forEach(t =>
      t.classList.toggle('plele-active', t.dataset.category === listCat)
    );
    setReadingMode('lele', false);
  } else if (modeParam === 'tips' || modeParam === 'reading-tips') {
    // Keep ?tip=/&tcat= — initReadingTips() opens that lesson (per-tip URL).
    const tipQs = ['tip', 'tcat'].filter(k => params.get(k)).map(k => `&${k}=${encodeURIComponent(params.get(k))}`).join('');
    history.replaceState({ screen: 'list', mode: 'tips' }, '', `?mode=tips${tipQs}`);
    setReadingMode('tips', false);
  } else {
    history.replaceState({ screen: 'list', mode: 'full' }, '', '?mode=full');
  }
});

/* ══════════════════════════════════════════════════════════════════════
   SCREEN HELPERS
══════════════════════════════════════════════════════════════════════ */
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => {
    s.classList.remove('active');
    s.classList.add('hidden');
  });
  const el = document.getElementById(`screen-${name}`);
  if (el) { el.classList.remove('hidden'); el.classList.add('active'); }
  // Mid-test → ⚔️ invite popups wait during exam mode, inviters are warned (js/shared/battle-invites.js)
  if (window.EwdActivity) {
    let act = null;
    if (name === 'exam') act = { skill: 'reading', mode: _mockMode ? 'simulation' : state.mode };
    else if (name === 'retry') act = { skill: 'reading', mode: (_retryState && _retryState.mode) || 'practice' };
    window.EwdActivity.set(act);
  }
  if (typeof window.hideTopNav === 'function') {
    name === 'list' ? window.showTopNav() : window.hideTopNav();
  }
  closeDictPopup();
  closeTranslatePopup();
}

/* ══════════════════════════════════════════════════════════════════════
   SCREEN 1 – TEST LIST
══════════════════════════════════════════════════════════════════════ */
async function loadTests(fromNav = false) {
  // Clean URL when user explicitly navigates back to list (not on first load)
  if (fromNav) history.pushState({ screen: 'list', mode: 'full' }, '', '?mode=full');
  showScreen('list');
  const wrap = document.getElementById('tests-wrapper');

  // Reuse the last fetch if still fresh — list-screen re-entry (back nav,
  // closing a modal, exiting a practice) doesn't need a fresh round-trip.
  // submitExam() invalidates this cache on successful submit so a just-
  // completed test's lastAttempt badge is never shown stale.
  if (_testsCache && (Date.now() - _testsCacheAt) < TESTS_CACHE_TTL_MS) {
    allTests = _testsCache.tests;
    _userPlan = _testsCache.userPlan;
    const promoBanner = document.getElementById('premium-promo-banner');
    if (promoBanner) promoBanner.style.display = !window.AuthService.hasPremiumAccess() ? 'flex' : 'none';
    _rdPage = 1;
    rerenderFilteredTests();
    checkResumeExam();
    _checkPendingReviewBanner();
    return;
  }

  // Skeleton cards while loading
  const skCard = () => `
    <div class="test-card-skeleton">
      <div class="sk-cover sk-shimmer"></div>
      <div class="sk-body">
        <div class="sk-line sk-title sk-shimmer"></div>
        <div class="sk-line sk-meta sk-shimmer"></div>
        <div class="sk-line sk-btn sk-shimmer"></div>
      </div>
    </div>`;
  wrap.innerHTML = `<div class="test-group"><div class="test-grid">${Array(6).fill(0).map(skCard).join('')}</div></div>`;

  try {
    const res = await apiFetch('/api/reading/tests');
    allTests = res.tests || [];
    _userPlan = res.userPlan || 'free';
    _testsCache = { tests: allTests, userPlan: _userPlan };
    _testsCacheAt = Date.now();
    // Push fresh plan to localStorage so other pages stay in sync
    try {
      var _ru = window.AuthService.getUser() || {};
      _ru.plan = _userPlan;
      if (res.planExpiresAt !== undefined) _ru.planExpiresAt = res.planExpiresAt;
      window.AuthService.setUser(_ru);
    } catch(e) {}
    const promoBanner = document.getElementById('premium-promo-banner');
    if (promoBanner) promoBanner.style.display = !window.AuthService.hasPremiumAccess() ? 'flex' : 'none';
    _rdPage = 1;
    rerenderFilteredTests();
    checkResumeExam();
    _checkPendingReviewBanner();
  } catch (e) {
    // Fallback to cached plan so premium users aren't locked out on transient network failures
    try { _userPlan = (window.AuthService.getUser() || {}).plan || 'free'; } catch(ee) {}
    wrap.innerHTML = `
      <div class="loading-spinner">
        <div style="font-size:36px;margin-bottom:12px">😕</div>
        <div class="rd-load-error-title">Không tải được danh sách đề thi</div>
        <div class="rd-load-error-desc">Kiểm tra kết nối rồi thử lại</div>
        <button onclick="loadTests()" class="rd-retry-btn">↺ Thử lại</button>
      </div>`;
  }
}

function renderTestList(tests) {
  const wrap = document.getElementById('tests-wrapper');
  if (!tests.length) {
    wrap.innerHTML = '<div class="loading-spinner">Chưa có bộ đề nào</div>';
    return;
  }
  // Group by seriesName (matches how the admin panel organizes tests) — the
  // previous testNumber/5 bucketing lumped together unrelated series (most
  // standalone tests default to testNumber 1) and never even showed which
  // bucket a group was, just a repeated generic "Bộ đề" header.
  const groups = {};
  const groupOrder = [];
  tests.forEach(t => {
    const g = t.seriesName || 'Đề lẻ';
    if (!groups[g]) { groups[g] = []; groupOrder.push(g); }
    groups[g].push(t);
  });
  let html = '';
  for (const g of groupOrder) {
    const arr = groups[g];
    const done = arr.filter(t => t.lastAttempt).length;
    html += `<div class="test-group">
      <div class="test-group-title">
        ${escHtml(g)} <span class="test-group-progress">${done}/${arr.length} đã làm</span>
        <div class="progress-bar-mini"><div class="progress-bar-mini-fill" style="width:${Math.round(done / arr.length * 100)}%"></div></div>
      </div>
      <div class="test-grid">
        ${arr.map(testCard).join('')}
      </div>
    </div>`;
  }
  wrap.innerHTML = html;
}

// 🟠 pending / 🔵 completed badge for a test's lastAttempt — 'none'
// (perfect score, nothing to review) renders nothing, since the existing
// done-tick already covers that case.
function reviewStatusBadge(lastAttempt, testId) {
  if (!lastAttempt || !lastAttempt.reviewStatus || lastAttempt.reviewStatus === 'none') return '';
  if (lastAttempt.reviewStatus === 'pending') {
    return `<div class="review-status-badge pending" onclick="loadReviewByTest('${testId}')">🟠 Chờ Review — ${lastAttempt.reviewMistakeCount} câu</div>`;
  }
  return `<div class="review-status-badge completed" onclick="loadReviewByTest('${testId}')">🔵 Đã Review</div>`;
}

function testCard(t) {
  const done = !!t.lastAttempt;
  const band = t.lastAttempt?.bandScore?.toFixed(1) || '';
  const cor = t.lastAttempt?.correctCount ?? '';
  const tot = t.lastAttempt?.totalQuestions ?? '';
  // Colourful "TEST n" card (css/playful.css .tid-card) — two entry points
  // straight into ExamModeSelect, pre-picked.
  const locked = !window.AuthService.hasPremiumAccess();
  const testNo = window.TestCardArt ? window.TestCardArt.label(t) : escHtml(t.name);
  const lastDate = t.lastAttempt?.endTime ? new Date(t.lastAttempt.endTime).toLocaleDateString('vi-VN') : '';
  return `<div class="test-card tid-card tid-c${(t.testNumber || 1) % 4}" id="tcard-${t._id}" data-done="${done}" data-name="${escHtml((t.name || '').toLowerCase())}" title="${escH(t.name || '')}">
    <div class="tid-card-top">
      <span class="tid-brand">english | with | dan</span>
      ${window.SynonymPrompt ? window.SynonymPrompt.btnHtml('rd-test', t._id) : ''}
      <i class="fas fa-book-open tid-skill-ic"></i>
    </div>
    ${done ? `<div class="test-done-tick">✓</div>` : ''}
    <div class="tid-card-title">${testNo}</div>
    <div class="tid-card-stats">
      <span><i class="fas ${t.isFixed ? 'fa-list-ol' : 'fa-shuffle'}"></i> ${t.isFixed ? '40 câu · 60 phút' : 'Câu hỏi ngẫu nhiên'}</span>
      ${done ? `<span class="tid-sep"></span><span><i class="far fa-circle-check"></i> Band ${band} · ${cor}/${tot}</span>` : ''}
    </div>
    ${reviewStatusBadge(t.lastAttempt, t._id)}
    <div class="tid-card-actions">
      ${locked
        ? `<button class="tid-act tid-act-wide" onclick="goToStartTest('${t._id}','${escH(t.name)}')"><span class="tid-act-ic"><i class="fas fa-lock"></i></span>Upgrade gói<i class="fas fa-chevron-right"></i></button>`
        : `<button class="tid-act" onclick="goToStartTest('${t._id}','${escH(t.name)}','practice')"><span class="tid-act-ic"><i class="fas fa-pen"></i></span>Luyện tập<i class="fas fa-chevron-right"></i></button>
           <button class="tid-act" onclick="goToStartTest('${t._id}','${escH(t.name)}','simulation')"><span class="tid-act-ic"><i class="far fa-clock"></i></span>Thi thật<i class="fas fa-chevron-right"></i></button>`}
    </div>
    ${done ? `<button class="tid-review-link" onclick="loadReviewByTest('${t._id}')"><i class="fas fa-search"></i> Xem lại kết quả${lastDate ? ` · ${lastDate}` : ''}</button>` : ''}
  </div>`;
}

function filterTests(filter, btn) {
  document.querySelectorAll('#list-filter-bar .filter-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  _activeFilter = filter;
  _rdPage = 1;
  rerenderFilteredTests();
}

function applyTestFilters() {
  _rdPage = 1;
  // A search looks through every book, not just the one picked on the left.
  if ((document.getElementById('test-search')?.value || '').trim()) _setRdSeries('');
  rerenderFilteredTests();
}

function _setRdSeries(key) {
  _rdSeries = key || '';
  try { sessionStorage.setItem('rd-series', _rdSeries); } catch (e) {}
}

function pickRdSeries(key) {
  _setRdSeries(key);
  const inp = document.getElementById('test-search');
  if (inp && key) inp.value = '';
  _rdPage = 1;
  rerenderFilteredTests();
  const wrap = document.getElementById('tests-wrapper');
  if (wrap && wrap.getBoundingClientRect().top < 0) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function getFilteredTests() {
  const q = (document.getElementById('test-search')?.value || '').trim();
  const SN = window.SeriesNav;
  if (SN && !SN.exists(allTests, _rdSeries)) _setRdSeries('');
  const byStatus = allTests.filter(t => {
    if (SN && !SN.match(t, _rdSeries)) return false;
    const done = !!t.lastAttempt;
    return _activeFilter === 'all' || (_activeFilter === 'done' ? done : !done);
  });
  // SearchMatch (js/shared/search-match.js): accent/punctuation-insensitive,
  // any word order ("vol2 test 1", "test 1 vol 2"), best match first.
  if (q && window.SearchMatch) return window.SearchMatch.filter(byStatus, q, t => t.name);
  return byStatus
    // Random-passage tests (isFixed:false) bubble to the front — the API
    // sorts alphabetically by name, which buried "MockTest Đề Random" on
    // the last page since "M" sorts after "A" ("Actual Mocktest ..."), even
    // though it's the one test worth surfacing first. Stable sort keeps the
    // existing alphabetical order within each group.
    .sort((a, b) => (a.isFixed === b.isFixed) ? 0 : (a.isFixed ? 1 : -1));
}

function rerenderFilteredTests() {
  const filtered = getFilteredTests();
  const start = (_rdPage - 1) * RD_PAGE_SIZE;
  renderTestList(filtered.slice(start, start + RD_PAGE_SIZE));
  renderPagination(filtered.length, _rdPage);
  if (window.SeriesNav) window.SeriesNav.render(document.getElementById('series-nav'), allTests, _rdSeries, pickRdSeries);
}

function renderPagination(total, page) {
  const container = document.getElementById('tests-pagination');
  if (!container) return;
  const pages = Math.ceil(total / RD_PAGE_SIZE);
  if (pages <= 1) { container.innerHTML = ''; return; }
  let start = Math.max(1, page - 2);
  let end = Math.min(pages, page + 2);
  if (end - start < 4) {
    if (start === 1) end = Math.min(pages, 5);
    else start = Math.max(1, end - 4);
  }
  let html = '<div class="pg-wrap">';
  html += `<button class="pg-btn" onclick="goToRdPage(${page - 1})" ${page === 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>`;
  if (start > 1) {
    html += `<button class="pg-btn" onclick="goToRdPage(1)">1</button>`;
    if (start > 2) html += `<span class="pg-ellipsis">…</span>`;
  }
  for (let i = start; i <= end; i++) {
    html += `<button class="pg-btn${i === page ? ' pg-active' : ''}" onclick="goToRdPage(${i})">${i}</button>`;
  }
  if (end < pages) {
    if (end < pages - 1) html += `<span class="pg-ellipsis">…</span>`;
    html += `<button class="pg-btn" onclick="goToRdPage(${pages})">${pages}</button>`;
  }
  html += `<button class="pg-btn" onclick="goToRdPage(${page + 1})" ${page === pages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>`;
  html += `<span class="pg-info">Trang ${page}/${pages} · ${total} đề</span>`;
  html += '</div>';
  container.innerHTML = html;
}

function goToRdPage(p) {
  const filtered = getFilteredTests();
  const pages = Math.ceil(filtered.length / RD_PAGE_SIZE) || 1;
  if (p < 1 || p > pages) return;
  _rdPage = p;
  rerenderFilteredTests();
  document.getElementById('tests-wrapper')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ══════════════════════════════════════════════════════════════════════
   SCREEN 2 – START TEST (plan-gated)
══════════════════════════════════════════════════════════════════════ */
function goToStartTest(testId, testName, preferred = null) {
  // Was `_userPlan !== 'premium'` — that raw plan string never included
  // the staff bypass hasPremiumAccess() applies, unlike startPractice()
  // a few functions over, so admin/teacher accounts got the upgrade modal
  // instead of starting the test (Phase 5 audit finding).
  if (!window.AuthService.hasPremiumAccess()) {
    openUpgradeModal();
    return;
  }
  state.testId = testId;
  state.testName = testName;
  history.pushState({ screen: 'starting', testId, testName }, '', `?testId=${testId}`);
  // Full Mock Test (_mockMode) never reaches this function at all — it
  // jumps straight into _doStartExam() from the mock-detection block above,
  // bypassing the list screen entirely — so this popup only ever shows for
  // a standalone student-initiated start, exactly where it belongs.
  if (window.ExamModeSelect) {
    window.ExamModeSelect.open({
      skill: 'reading', preferred, parts: READING_PARTS,
      onPractice: parts => _doStartExam(testId, 'practice', parts),
      onSimulation: parts => _doStartExam(testId, 'simulation', parts),
    });
  } else {
    _doStartExam(testId, 'practice');
  }
}

// Stamps the chosen mode — and the "Chọn phần làm" pick (?parts=1,3) — into
// the current start URL (?testId=… or the clean /reading/test/:id path), so
// the Practice / Simulation / partial runs of one test each get their own
// link a teacher can copy and send. Mock mode owns its own URL; left alone.
function _stampExamMode(mode, parts = null) {
  if (_mockMode) return;
  const u = new URL(location.href);
  u.searchParams.set('exam', mode);
  if (parts && parts.length) u.searchParams.set('parts', parts.join(','));
  else u.searchParams.delete('parts');
  const next = u.pathname + u.search.replace(/%2C/gi, ',') + u.hash;
  if (next !== location.pathname + location.search + location.hash) history.replaceState(history.state, '', next);
}

// Reading's own equivalent of the 4-skill Mock Test's disqualify handoff
// (mock-test.js's _disqualify redirects to dashboard.html) — there's no
// dashboard hand-off needed for a standalone Simulation attempt, so this
// just abandons the exam UI and reloads the page fresh once
// ExamProctor's own full-screen notice has had time to be read.
// The proctor voided the attempt (Simulation, or the Full Mock Test run):
// send the answers given so far with disqualified:true — the server saves
// them graded but keeps the attempt voided (readingService.submitTest), so
// the teacher sees how far the student got. Resolves to the attempt id.
function _saveDisqualifiedReading() {
  if (!state.attemptId) return Promise.resolve(null);
  return apiFetch('/api/reading/submit', {
    method: 'POST', keepalive: true, skipAuthRedirect: true,
    body: JSON.stringify({ attemptId: state.attemptId, answers: state.answers || {}, disqualified: true }),
  }).then(res => (res && res.result && res.result.attemptId) || null);
}

function _onSimulationDisqualified() {
  clearInterval(state.timer);
  state.submitted = true;
  window.onbeforeunload = null;
  clearExamStorage();
  location.href = 'reading.html';
}

// parts: passage numbers to do ("Chọn phần làm") — null = the whole test.
async function _doStartExam(testId, mode = 'practice', parts = null) {
  // The test card's Luyện tập / Thi thật buttons (.tid-act): disabled + a
  // spinner while /start is in flight, so a double-click can't fire twice.
  const btns = document.querySelectorAll(`#tcard-${testId} .tid-act`);
  const setLoading = on => btns.forEach(b => { b.disabled = on; b.classList.toggle('is-loading', on); });
  setLoading(true);
  try {
    const res = await apiFetch(`/api/reading/start${_mockMode ? '?purpose=mocktest' : ''}`, {
      method: 'POST',
      body: JSON.stringify({ testId, mode, ...(parts ? { parts } : {}) })
    });
    if (!res.success) {
      showVocabToast(res.message || 'Không thể bắt đầu bài thi', 'error');
      history.replaceState({ screen: 'list', mode: 'full' }, '', '?mode=full');
      setLoading(false);
      return;
    }
    _stampExamMode(mode, res.parts || parts);
    startExam(res);
  } catch (e) {
    history.replaceState({ screen: 'list', mode: 'full' }, '', '?mode=full');
    setLoading(false);
    // Test Simulation cooldown after a 5-strike disqualification.
    if (e.status === 429 && e.body && e.body.code === 'SIMULATION_COOLDOWN') {
      showVocabToast(e.body.message || 'Vui lòng đợi trước khi bắt đầu Test Simulation mới', 'error', 6000);
      return;
    }
    // Trial expired between the proactive hasPremiumAccess() check and this
    // request — show the paywall, not a generic "Lỗi kết nối server".
    if (e.body && e.body.requiresPremium) { openUpgradeModal(); return; }
    // Mandatory Review System — same reactive pattern as the premium gate:
    // don't just show a generic error, jump straight into the pending review.
    if (e.body && e.body.code === 'REVIEW_REQUIRED') {
      showVocabToast('Bạn cần hoàn thành review bài trước đó trước khi bắt đầu bài mới', 'warning');
      _goToPendingReview(e.body);
      return;
    }
    showVocabToast('Lỗi kết nối server', 'error');
  }
}

// Mandatory Review System — proactive gate check shown on the test-list
// screen (mirrors the existing premium-promo-banner pattern), plus the
// shared jump-in helper both the proactive banner and the reactive
// REVIEW_REQUIRED catch blocks use.
//
// Below MAX_PENDING_REVIEWS (backend/services/reviewService.js) this is
// purely informational — a soft banner, never the modal popup — since 1-2
// pending reviews doesn't block anything. Re-run after saving an inline
// review form (via ReviewInline's onSaved) so this never goes stale:
// previously the banner element, once created, was never updated again
// even as the underlying pending count changed, which is what made a
// just-finished review look like it was still "stuck".
let _pendingReadingReview = null;
async function _checkPendingReviewBanner() {
  let count = 0, blocked = false, items = [];
  try {
    const res = await apiFetch('/api/review/pending?skill=reading');
    _pendingReadingReview = res.pending || null;
    count = res.count || 0;
    blocked = !!res.blocked;
    items = res.items || [];
  } catch { _pendingReadingReview = null; }

  // Every pending review is listed (name, date, reviewed x/y) — not just the
  // oldest one — so a student never mistakes another attempt's pending
  // review for the test they already finished reviewing.
  const goTo = (it) => _goToPendingReview(it || _pendingReadingReview);
  if (blocked && window.showReviewRequiredPopup) {
    window.showReviewRequiredPopup(_pendingReadingReview, count, goTo, items);
  }

  const wrap = document.getElementById('tests-wrapper');
  if (!wrap) return;
  let banner = document.getElementById('review-required-banner');
  if (count > 0) {
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'review-required-banner';
    }
    // Pin the banner to the top of the list screen. #tests-wrapper is only
    // the topmost block in "Full đề" mode — in "Bài lẻ" mode #practice-picker
    // sits above it in the DOM, so anchoring to #tests-wrapper alone dropped
    // the banner below the whole picker (it looked stuck at the page footer).
    // The mode-tabs bar is always rendered and always on top, so anchor there
    // instead; re-running this insert is a harmless no-op when already placed.
    // (listening.html doesn't hit this because its Bài lẻ picker comes *after*
    // #tests-wrapper in the DOM.)
    const anchor = document.querySelector('.rmode-tabs-bar') || wrap;
    anchor.parentNode.insertBefore(banner, anchor.nextSibling);
    banner.style.cssText = blocked
      ? 'background:#fef3c7;border:1px solid #f59e0b;border-radius:12px;padding:14px 18px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13.5px;color:#92400e'
      : 'background:#f8f9fb;border:1px solid #e5e7eb;border-radius:12px;padding:14px 18px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13.5px;color:#374151';
    banner.innerHTML = (blocked
        ? `<span>🔒 Bạn có ${count} bài đang chờ Review — hoàn thành ít nhất 1 bài để mở khóa bài Reading mới.</span>`
        : `<span>🟡 Bạn có ${count} bài đang chờ Review — review khi rảnh để tránh lặp lại lỗi cũ.</span>`) +
      '<span style="display:flex;gap:8px;align-items:center">' +
        '<button class="btn-primary" style="padding:8px 16px" onclick="_goToPendingReview(_pendingReadingReview)">Review bài cũ nhất</button>' +
        (blocked ? '<button style="padding:8px 12px;background:none;border:1px solid currentColor;border-radius:8px;color:inherit;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit" onclick="window.showReviewBypassPrompt&&window.showReviewBypassPrompt()">Nhập mã bỏ qua</button>' : '') +
      '</span>' +
      (window.ReviewPendingList ? window.ReviewPendingList.html(items) : '');
    if (window.ReviewPendingList) window.ReviewPendingList.wire(banner, items, goTo);
  } else if (banner) {
    banner.remove();
  }
}

function _goToPendingReview(info) {
  if (!info || !info.attemptId) return;
  if (info.attemptType === 'reading') loadReview(info.attemptId);
  else if (info.attemptType === 'reading-practice') loadPracticeReview(info.attemptId);
}

/* ══════════════════════════════════════════════════════════════════════
   LOCAL-STORAGE: AUTO-SAVE & RESUME
══════════════════════════════════════════════════════════════════════ */
const _EXAM_KEY     = 'ews_reading_progress';
const _PRACTICE_KEY = 'ews_reading_practice';

function saveExamToStorage() {
  if (!state.attemptId || state.submitted || _practiceMode) return;
  try {
    // Tag the backup with the mock run it belongs to (if any) so
    // checkResumeExam() can tell a stale backup — left behind by a run that
    // later got disqualified/abandoned — from a genuinely resumable one.
    const mockId = (window.MockTest && window.MockTest.active()) ? window.MockTest.params().mockId : null;
    localStorage.setItem(_EXAM_KEY, JSON.stringify({
      attemptId: state.attemptId,
      testId: state.testId,
      testName: state.testName,
      passages: state.passages,      // full passage data (no correct answers)
      answers: state.answers,
      secondsLeft: state.secondsLeft,
      mockId: mockId,
      // Test Simulation mode — without this, a page refresh mid-Simulation
      // would silently fall back to state's default 'practice' on resume
      // (a fresh script load re-initializes state from scratch), wrongly
      // re-enabling dictionary lookup and never re-arming the proctor. See
      // writing-autosave.js's identical fix for the full rationale.
      mode: state.mode,
      parts: state.parts,
      savedAt: Date.now()
    }));
    const lbl = document.getElementById('exam-autosave');
    if (lbl) { lbl.classList.add('saved'); clearTimeout(lbl._t); lbl._t = setTimeout(() => lbl.classList.remove('saved'), 1500); }
  } catch { /* quota exceeded – ignore */ }
}

function clearExamStorage() {
  localStorage.removeItem(_EXAM_KEY);
}

async function checkResumeExam() {
  try {
    const raw = localStorage.getItem(_EXAM_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data.attemptId || !data.passages?.length) { clearExamStorage(); return; }
    // Expire after 70 min (exam is 60 min)
    if (Date.now() - data.savedAt > 70 * 60 * 1000) { clearExamStorage(); return; }

    // Backup was made mid mock-test — only worth offering if that mock run
    // is still actually alive server-side. MockTest.fetchCurrent() (GET
    // /mock-test/current) only ever returns a run the student still has
    // steps left to take — so a null/mismatched _id here
    // means the run was disqualified (10 "gậy"), abandoned ("Bỏ qua & làm
    // lại" from the dashboard), or already finished. Rather than chase down
    // every place a mock run can end and remember to clearExamStorage()
    // there too, validate lazily right here against the one source of
    // truth that actually knows: the server.
    if (data.mockId) {
      try {
        const current = await window.MockTest.fetchCurrent();
        if (!current || String(current._id) !== String(data.mockId)) { clearExamStorage(); return; }
      } catch (_) { /* offline / API hiccup — offer the stale backup rather than losing it outright */ }
    }

    // BUG FIX (reported 2026-09-11): the clock keeps running in the real
    // world even while the tab is closed/reloaded, but resumeExam() used to
    // hand the countdown timer the exact secondsLeft last saved and start
    // ticking from there — so closing the tab (or losing wifi, or the phone
    // locking) for N minutes and coming back granted N free minutes of extra
    // time. That's how a 60-minute Reading test could show 91 real minutes
    // of wall-clock duration. Deduct the elapsed gap here so both this
    // banner and resumeExam() (which reuses this same mutated `data`) show
    // the TRUE remaining time — if it's already run out, startTimer()'s
    // existing <=0 check auto-submits within the first tick, exactly like
    // running out of time never having left the page.
    const elapsedSec = Math.floor((Date.now() - data.savedAt) / 1000);
    data.secondsLeft = Math.max(0, (data.secondsLeft || 0) - elapsedSec);
    const banner = document.getElementById('resume-banner');
    if (!banner) return;
    document.getElementById('resume-test-name').textContent = data.testName || 'bài thi';
    const totalSec = data.secondsLeft;
    const rm = Math.floor(totalSec / 60);
    const rs = totalSec % 60;
    document.getElementById('resume-time-left').textContent = totalSec <= 0
      ? 'đã hết giờ — bài sẽ được nộp ngay khi bạn tiếp tục'
      : (rs > 0 ? `còn ${rm} phút ${rs} giây` : `còn ${rm} phút`);
    banner._resumeData = data;
    banner.style.display = 'flex';
  } catch { clearExamStorage(); }
}

function resumeExam() {
  const banner = document.getElementById('resume-banner');
  const data = banner?._resumeData;
  if (!data) return;
  banner.style.display = 'none';
  banner._resumeData = null;

  state.passages = data.passages;
  state.attemptId = data.attemptId;
  state.testId = data.testId;
  // Bring back what was highlighted before the reload — each tab gets it
  // when first rendered (switchPassage) and every save keeps the rest.
  for (const k in passageHlCache) delete passageHlCache[k];
  _pendingHl = { ...(window.HighlightStore.readLocal(_readingHlStorageKey(data.attemptId))?.parts || {}) };
  state.testName = data.testName;
  state.answers = data.answers || {};
  // `?? DURATION`, not `||`: checkResumeExam() already deducted the time the
  // tab was closed, so 0 means "time's up" (startTimer() submits on the first
  // tick) — `|| DURATION` turned it into a fresh 60 minutes.
  state.secondsLeft = Number.isFinite(data.secondsLeft) ? data.secondsLeft : DURATION;
  state.currentPassageIdx = 0;
  state.isReview = false;
  state.submitted = false;
  // Restore the mode the attempt actually started as — pre-existing saved
  // payloads (from before this field existed) have no `mode` key, so this
  // correctly falls back to 'practice', matching their real mode.
  state.mode = data.mode || 'practice';
  state.parts = data.parts || null;

  // Give the resumed exam its own URL (was left on ?mode=full) so a reload
  // lands back here via the ?testId= resume path in the init block.
  if (!_mockMode && !data.mockId && data.testId) {
    const url = `?testId=${data.testId}&exam=${state.mode}${window.RouteParams ? window.RouteParams.partsSuffix(state.parts) : ''}`;
    const st = { screen: 'starting', testId: data.testId, testName: data.testName };
    if (new URLSearchParams(location.search).get('testId') === String(data.testId)) history.replaceState(st, '', url);
    else history.pushState(st, '', url);
  }

  document.getElementById('exam-title').textContent = _titleWithParts(state.testName, state.parts);
  renderPassageTabs('toolbar-passage-tabs', false);
  switchPassage(0);
  buildQNavFooter();
  startTimer();
  _updateExamToolbarForMode();

  if (state.mode === 'simulation' && !_mockMode && window.ExamProctor && !window.ExamProctor.isActive()) {
    window.ExamProctor.start({
      skill: 'reading', attemptType: 'full', attemptId: state.attemptId,
      onDisqualified: _onSimulationDisqualified,
      saveAnswers: _saveDisqualifiedReading,
    });
  }
  setTool('none'); // exam screen has no dict/highlight toolbar — clear any tool left active from a prior review/practice session
  showScreen('exam');
  window.onbeforeunload = () => 'Bạn đang làm bài thi. Rời trang sẽ dừng bài.';
}

function dismissResume() {
  const banner = document.getElementById('resume-banner');
  // Without clearing _resumeData too, setReadingMode()'s `banner._resumeData
  // ? 'flex' : 'none'` visibility check (it doesn't re-check storage) brings
  // the dismissed banner back the next time the student switches tabs back
  // to "Full đề" — and "Tiếp tục làm" would then resume with this stale
  // in-memory data even though clearExamStorage() below already discarded it.
  if (banner) { banner.style.display = 'none'; banner._resumeData = null; }
  clearExamStorage();
}

/* ══════════════════════════════════════════════════════════════════════
   LOCAL-STORAGE: PRACTICE MODE AUTO-SAVE
══════════════════════════════════════════════════════════════════════ */
function savePracticeToStorage() {
  // Not once graded: the answer listener on the questions panel stays wired
  // after submit (and on a history review), so clicks there re-created a
  // "Bài dở dang" draft of a bài already submitted.
  if (!_practiceMode || !_retryState || _retryState.submitted) return;
  try {
    const passage = state.passages[0];
    if (!passage) return;
    // Nothing answered yet — don't create a "resume" entry there's nothing to
    // resume. Otherwise merely opening a passage (or retrying one already
    // submitted, via retryReset -> startPractice) and leaving without
    // answering anything leaves a stale "đã trả lời 0 câu" banner that reads
    // as unfinished work even though the real, scored attempt was submitted.
    if (Object.keys(state.answers || {}).length === 0) { clearPracticeStorage(); return; }
    localStorage.setItem(_PRACTICE_KEY, JSON.stringify({
      passageId: _retryState.practicePassageId,
      category:  _retryState.practiceCategory,
      title:     passage.title || '',
      answers:   state.answers,
      // Test Simulation mode — see saveExamToStorage()'s identical fix for
      // the full rationale (without this, resumePractice() below would
      // silently reopen a Simulation attempt as Practice).
      mode:          _retryState.mode,
      simAttemptId:  _retryState.simAttemptId,
      simDurationSec: _retryState.simDurationSec,
      savedAt:   Date.now()
    }));
  } catch { /* quota – ignore */ }
}

function clearPracticeStorage() {
  localStorage.removeItem(_PRACTICE_KEY);
}

function _fmtTimeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  return `${Math.floor(s / 3600)} giờ trước`;
}

function checkResumePractice() {
  try {
    const raw = localStorage.getItem(_PRACTICE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data.passageId || !data.category) { clearPracticeStorage(); return; }
    if (Date.now() - data.savedAt > 4 * 60 * 60 * 1000) { clearPracticeStorage(); return; }
    const picker = document.getElementById('practice-picker');
    if (!picker) return;
    let banner = document.getElementById('practice-resume-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'practice-resume-banner';
      banner.className = 'rd-resume-banner';
      picker.prepend(banner);
    }
    const answered = Object.keys(data.answers || {}).length;
    const timeAgo  = _fmtTimeAgo(data.savedAt);
    banner.innerHTML = `
      <span style="flex:1;min-width:180px">
        📖 Bài dở dang: <strong>${escHtml(data.title || 'Không tên')}</strong>
        — đã trả lời <strong>${answered}</strong> câu
        <span class="rd-resume-time-ago">(${timeAgo})</span>
      </span>
      <button onclick="resumePractice()" class="rd-resume-continue-btn">Tiếp tục</button>
      <button onclick="dismissPracticeResume()" class="rd-resume-dismiss-btn">Bỏ qua</button>`;
    banner._resumeData = data;
    banner.style.display = 'flex';
  } catch { clearPracticeStorage(); }
}

async function resumePractice() {
  const banner = document.getElementById('practice-resume-banner');
  const data = banner?._resumeData;
  if (!data) return;
  if (banner) banner.style.display = 'none';
  showVocabToast('Đang tải bài...', 'info');
  try {
    const res = await apiFetch(`/api/reading/practice/by-id/${data.passageId}`);
    if (!res.success || !res.passage) { showVocabToast('Không thể tiếp tục bài cũ', 'error'); return; }
    history.pushState(
      { screen: 'practice', passageId: data.passageId, category: data.category, exam: data.mode || 'practice' },
      '',
      `?passageId=${data.passageId}&category=${encodeURIComponent(data.category)}&exam=${data.mode || 'practice'}`
    );
    _enterPracticeScreen(res.passage, data.category, data.passageId, data.mode || 'practice', data.simAttemptId || null, data.simDurationSec || null);
    const savedAnswers = data.answers || {};
    if (Object.keys(savedAnswers).length > 0) {
      state.answers = savedAnswers;
      const cleanPassage = state.passages[0];
      document.getElementById('retry-questions-inner').innerHTML =
        renderPassageQuestions(cleanPassage, false, {});
      initDropZones();
      savePracticeToStorage();
      const n = Object.keys(savedAnswers).length;
      showVocabToast(`Đã khôi phục ${n} câu trả lời`, 'success');
      setTimeout(_updatePracticeProgress, 100);
    }
    // Highlights made before the reload (local draft, see
    // _saveRetryHighlightsToStorage) — previously never restored here, and
    // the next highlight overwrote the draft with only the new ones.
    _applyRetryHighlights(window.HighlightStore.readLocal(_retryHlStorageKey(data.passageId)));
  } catch (e) {
    // Audit finding: this endpoint is gated by the same mandatory-review
    // check as starting a new practice — without this branch, a student
    // trying to resume an old draft while a review is pending just saw a
    // confusing generic error with no explanation or way forward.
    if (e.body && e.body.requiresPremium) { openUpgradeModal(); return; }
    if (e.body && e.body.code === 'REVIEW_REQUIRED') {
      showVocabToast('Bạn cần hoàn thành review bài trước đó trước khi tiếp tục', 'warning');
      _goToPendingReview(e.body);
    } else {
      showVocabToast('Không thể tiếp tục bài cũ', 'error');
    }
  }
}

function dismissPracticeResume() {
  const banner = document.getElementById('practice-resume-banner');
  if (banner) banner.style.display = 'none';
  clearPracticeStorage();
}

/* ══════════════════════════════════════════════════════════════════════
   MODE SWITCH: Full đề / Bài lẻ
══════════════════════════════════════════════════════════════════════ */
function setReadingMode(mode, pushHistory = true) {
  const isLele = mode === 'lele';
  const isTips = mode === 'tips';
  if (pushHistory) {
    const cat = document.querySelector('.plele-tab.plele-active')?.dataset.category || 'all';
    if (isLele) {
      history.pushState({ screen: 'list', mode: 'single', category: cat }, '', _rdListUrl(cat));
    } else if (isTips) {
      history.pushState({ screen: 'list', mode: 'tips' }, '', '?mode=tips');
    } else {
      history.pushState({ screen: 'list', mode: 'full' }, '', '?mode=full');
    }
  }
  document.getElementById('rmode-full')?.classList.toggle('rmode-active', !isLele && !isTips);
  document.getElementById('rmode-lele')?.classList.toggle('rmode-active', isLele);
  document.getElementById('rmode-tips')?.classList.toggle('rmode-active', isTips);

  const picker     = document.getElementById('practice-picker');
  const wrapper    = document.getElementById('tests-wrapper');
  const banner     = document.getElementById('resume-banner');
  const filterBar  = document.getElementById('list-filter-bar');
  const subtitle   = document.getElementById('list-mode-subtitle');
  const title      = document.getElementById('list-mode-title');
  const tipsPanel  = document.getElementById('reading-tips-panel');

  const leleHdrBtns = document.getElementById('lele-header-btns');
  const testsPag    = document.getElementById('tests-pagination');
  if (picker)       picker.classList.toggle('hidden', !isLele);
  if (wrapper)      wrapper.style.display    = (isLele || isTips) ? 'none' : '';
  if (banner)       banner.style.display     = (isLele || isTips) ? 'none' : (banner._resumeData ? 'flex' : 'none');
  if (filterBar)    filterBar.style.display  = (isLele || isTips) ? 'none' : '';
  if (leleHdrBtns)  leleHdrBtns.style.display = isLele ? 'flex' : 'none';
  if (testsPag)     testsPag.style.display   = (isLele || isTips) ? 'none' : '';
  const seriesNav   = document.getElementById('series-nav');
  if (seriesNav)    seriesNav.style.display  = (isLele || isTips) ? 'none' : '';
  if (tipsPanel)    tipsPanel.classList.toggle('hidden', !isTips);
  if (!isLele) { const inp = document.getElementById('practice-search-input'); if (inp) inp.value = ''; }
  if (subtitle)  subtitle.style.display  = (isLele || isTips) ? 'none' : '';
  if (title) {
    title.innerHTML = isLele
      ? 'Luyện tập <span class="rd-tag-blue">Reading Bài lẻ</span>'
      : isTips
      ? 'Luyện tập <span class="rd-tag-blue">Reading Tips</span>'
      : 'Luyện tập <span class="tag-red">Reading Full đề</span>';
  }

  if (isLele) {
    const listEl = document.getElementById('practice-passage-list');
    if (listEl && !listEl.children.length) {
      const activeTab = document.querySelector('.plele-tab.plele-active');
      const cat = activeTab?.dataset.category || 'all';
      loadPracticePassages(cat);
    }
    checkResumePractice();
  } else if (isTips) {
    if (typeof initReadingTips === 'function') initReadingTips();
  }
}

function filterPracticeCards() {
  _rdPracticePage = 1;
  const q = (document.getElementById('practice-search-input')?.value || '').trim();
  if (q) {
    _rdRunGlobalSearch();
  } else {
    _rdGlobalSearchActive = false;
    const cur = _rdCategoryCache[_currentPracticeCategory];
    if (cur) { _allPracticePassages = cur.passages; _practiceDoneMap = cur.doneMap; }
    rerenderPracticePassages();
  }
}

// Tìm kiếm xuyên suốt toàn bộ đề (Passage 1/2/3 + Actual Tests), không chỉ trong tab đang mở
async function _rdRunGlobalSearch() {
  const token = ++_rdGlobalSearchToken;
  const toFetch = RD_PRACTICE_CATEGORIES.filter(c => !_rdCategoryCache[c]);
  if (toFetch.length) {
    const listEl = document.getElementById('practice-passage-list');
    if (listEl && !_rdGlobalSearchActive) {
      listEl.innerHTML = `<div style="text-align:center;padding:40px 16px;color:#9ca3af"><i class="fas fa-spinner fa-spin" style="font-size:24px"></i><div style="font-size:14px;margin-top:10px">Đang tìm trong toàn bộ đề...</div></div>`;
    }
    // One request per category even while the student keeps typing (each
    // keystroke used to fire all 4 list requests again until they landed).
    await Promise.all(toFetch.map(c => {
      if (!_rdCategoryLoading[c]) {
        _rdCategoryLoading[c] = apiFetch(`/api/reading/practice/list?category=${c}`)
          .then(res => { _rdCategoryCache[c] = { passages: res.passages || [], doneMap: res.doneMap || {} }; })
          // Not cached on failure: an empty list stored here made every later
          // search come back empty until a page reload. The next keystroke retries.
          .catch(e => console.warn('[reading search] list failed', c, e))
          .finally(() => { delete _rdCategoryLoading[c]; });
      }
      return _rdCategoryLoading[c];
    }));
  }
  if (token !== _rdGlobalSearchToken) return; // một tìm kiếm mới hơn đã bắt đầu

  _rdGlobalSearchActive = true;
  const merged = new Map();
  RD_PRACTICE_CATEGORIES.forEach(c => {
    (_rdCategoryCache[c]?.passages || []).forEach(p => {
      const id = p._id?.toString();
      const existing = merged.get(id);
      if (!existing || (c === 'actual-test' && !existing.__isActual)) {
        merged.set(id, Object.assign({}, p, { __isActual: c === 'actual-test' }));
      }
    });
  });
  _practiceDoneMap = Object.assign({}, ...RD_PRACTICE_CATEGORIES.map(c => _rdCategoryCache[c]?.doneMap || {}));
  _allPracticePassages = [...merged.values()];
  rerenderPracticePassages();
}

function filterPracticeByStatus(filter, btn) {
  document.querySelectorAll('#practice-filter-bar .lele-status-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  _practiceStatusFilter = filter;
  _rdPracticePage = 1;
  rerenderPracticePassages();
}

function _applyPracticeFilters() {
  _rdPracticePage = 1;
  rerenderPracticePassages();
}

function getRdFilteredPassages(skipTypeFilter = false) {
  const q = (document.getElementById('practice-search-input')?.value || '').trim();
  const qtf = skipTypeFilter ? null : _rdQTypes();
  const list = _allPracticePassages.filter(p => {
    const isDone = !!_practiceDoneMap[p._id?.toString()];
    const passStatus = _practiceStatusFilter === 'all'
      || (_practiceStatusFilter === 'done' && isDone)
      || (_practiceStatusFilter === 'new'  && !isDone);
    return passStatus && (!qtf || qtf.matches(p));
  });
  if (!q) return list;
  const label = { passage1: 'passage 1', passage2: 'passage 2', passage3: 'passage 3' };
  const text = p => [p.title, p.source || '', (p.__isActual || p.isActualTest) ? 'actual test' : (label[p.category] || '')];
  return window.SearchMatch
    ? window.SearchMatch.filter(list, q, text)
    : list.filter(p => (p.title || '').toLowerCase().includes(q.toLowerCase()));
}

function rerenderPracticePassages() {
  const listEl = document.getElementById('practice-passage-list');
  if (!listEl) return;
  const qtf = _rdQTypes();
  if (qtf) qtf.setCounts(getRdFilteredPassages(true));
  const filtered = getRdFilteredPassages();
  if (filtered.length === 0 && _allPracticePassages.length > 0) {
    const q = (document.getElementById('practice-search-input')?.value || '').trim();
    const byType = !q && qtf?.hasSelection();
    const icon = q ? '🔍' : byType ? '🗂️' : (_practiceStatusFilter === 'done' ? '✅' : '🆕');
    const msg  = q ? `Không tìm thấy bài nào khớp với "<strong>${escHtml(q)}</strong>"`
                   : byType ? 'Không có bài nào thuộc dạng câu hỏi đã chọn trong mục này'
                   : _practiceStatusFilter === 'done' ? 'Chưa làm bài nào trong mục này'
                   : 'Đã làm tất cả bài trong mục này rồi!';
    listEl.innerHTML = `<div style="text-align:center;padding:40px 16px;color:#9ca3af"><div style="font-size:32px;margin-bottom:10px">${icon}</div><div style="font-size:14px">${msg}</div></div>`;
    const pag = document.getElementById('rd-practice-pagination');
    if (pag) pag.innerHTML = '';
    return;
  }
  const start = (_rdPracticePage - 1) * RD_PRACTICE_PAGE_SIZE;
  const pageItems = filtered.slice(start, start + RD_PRACTICE_PAGE_SIZE);
  listEl.innerHTML = `<div class="practice-card-grid">${pageItems.map(p => _rdRenderPassageCard(p)).join('')}</div>`;
  renderRdPracticePagination(filtered.length, _rdPracticePage);
}

function renderRdPracticePagination(total, page) {
  const container = document.getElementById('rd-practice-pagination');
  if (!container) return;
  const pages = Math.ceil(total / RD_PRACTICE_PAGE_SIZE);
  if (pages <= 1) { container.innerHTML = ''; return; }
  let start = Math.max(1, page - 2);
  let end   = Math.min(pages, page + 2);
  if (end - start < 4) { if (start === 1) end = Math.min(pages, 5); else start = Math.max(1, end - 4); }
  let html = '<div class="pg-wrap">';
  html += `<button class="pg-btn" onclick="goToRdPracticePage(${page - 1})" ${page === 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>`;
  if (start > 1) { html += `<button class="pg-btn" onclick="goToRdPracticePage(1)">1</button>`; if (start > 2) html += `<span class="pg-ellipsis">…</span>`; }
  for (let i = start; i <= end; i++) html += `<button class="pg-btn${i === page ? ' pg-active' : ''}" onclick="goToRdPracticePage(${i})">${i}</button>`;
  if (end < pages) { if (end < pages - 1) html += `<span class="pg-ellipsis">…</span>`; html += `<button class="pg-btn" onclick="goToRdPracticePage(${pages})">${pages}</button>`; }
  html += `<button class="pg-btn" onclick="goToRdPracticePage(${page + 1})" ${page === pages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>`;
  html += `<span class="pg-info">Trang ${page}/${pages} · ${total} bài</span></div>`;
  container.innerHTML = html;
}

function goToRdPracticePage(p) {
  const filtered = getRdFilteredPassages();
  const pages = Math.ceil(filtered.length / RD_PRACTICE_PAGE_SIZE) || 1;
  if (p < 1 || p > pages) return;
  _rdPracticePage = p;
  rerenderPracticePassages();
  document.getElementById('practice-passage-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function _rdRenderPassageCard(p) {
  // Mixed lists (search, 'all' tab) label each card with its own passage.
  const category  = (_rdGlobalSearchActive || _currentPracticeCategory === 'all')
    ? ((p.__isActual || p.isActualTest) ? 'actual-test' : p.category)
    : _currentPracticeCategory;
  const isActual  = category === 'actual-test';
  const cls       = isActual ? 'at' : ({ passage1:'p1', passage2:'p2', passage3:'p3' }[category] || 'p1');
  const pNum      = isActual ? null : ({ passage1:'1', passage2:'2', passage3:'3' }[category] || '1');
  const typeLabel = {
    'true-false-ng':'True / False / Not Given', 'yes-no-ng':'Yes / No / Not Given',
    'multiple-choice':'Multiple Choice', 'fill-blank':'Gap Filling',
    'sentence-completion':'Sentence Completion', 'matching-headings':'Matching Headings',
    'matching-info':'Matching Information', 'matching-options':'Matching Features',
    'map':'Map / Diagram', 'table':'Table Completion', 'note-form':'Note Completion',
    'bullet-list':'Bullet List', 'summary-completion':'Summary Completion',
    'sentence-endings':'Sentence Endings',
  };
  const qtypes    = (p.qtypes?.length && window.QTypeFilter
    ? window.QTypeFilter.labelsOf(p)
    : [...new Set(
      (p.questionGroups || []).flatMap(g =>
        g.questions?.map(q => typeLabel[q.type] || typeLabel[g.groupType] || g.groupType) || []
      )
    )]).slice(0, 3);
  const qCount    = p.questionCount || 0;
  const catCls    = { passage1:'p1', passage2:'p2', passage3:'p3' }[p.category] || 'p1';
  const catName   = { passage1:'P1', passage2:'P2', passage3:'P3' }[p.category] || '';
  // Cambridge passages: "Quýt 15" badge + "Quýt 15 - Test 1" line over the title (the label was "Cam N" before 2026-11-26)
  const camBook   = (/^(?:Quýt|Cam) \d+/.exec(p.source || '') || [''])[0];
  const badgeLabel= isActual
    ? `<div style="position:absolute;bottom:8px;left:8px;display:flex;gap:4px;align-items:center">
        <span class="practice-card-cat-badge at" style="position:static">${camBook ? escHtml(camBook) : 'Actual'}</span>
        <span class="practice-card-cat-badge ${catCls}" style="position:static;font-size:9px;padding:2px 6px">${catName}</span>
       </div>`
    : `<span class="practice-card-cat-badge ${cls}">Passage ${pNum}</span>`;
  const doneInfo  = _practiceDoneMap[p._id?.toString()];
  const doneAttr  = doneInfo ? ' data-done="1"' : '';
  const donePct   = doneInfo?.lastTotal ? Math.round(doneInfo.lastScore / doneInfo.lastTotal * 100) : 0;
  const doneRibbon= doneInfo ? `<span class="practice-done-ribbon">✓ ${doneInfo.count}x · ${donePct}%</span>` : '';
  const isPremium = window.AuthService.hasPremiumAccess();
  const btnText   = !isPremium
    ? '<i class="fas fa-lock" style="font-size:11px;margin-right:4px"></i> Upgrade gói'
    : (doneInfo ? `↺ Làm lại · ${qCount} câu` : `▶ Làm bài · ${qCount} câu`);
  const btnCls    = `practice-card-btn ${isActual ? catCls : cls}${!isPremium ? ' btn-upgrade-lock' : (doneInfo ? ' redo' : '')}`;
  // Cover: the passage's own image when it has one, otherwise the Daniel logo
  const cover = p.thumbnail
    ? `<img class="practice-cover-img" src="${escHtml(p.thumbnail)}" alt="" loading="lazy" onerror="this.remove()">`
    : '';
  return `<div class="practice-card" data-pid="${p._id}"${doneAttr} onclick="startPractice('${p._id}','${category}')">
    <div class="practice-card-cover${cover ? ' has-img' : ''}">
      <div class="practice-cover-logo"><span>D</span>aniel</div>
      ${cover}
      ${badgeLabel}
      ${doneRibbon}
      <button class="pc-share-btn" onclick="event.stopPropagation();copyRdPracticeLink('${p._id}','${category}')" title="Sao chép link bài này"><i class="fas fa-link"></i></button>
      ${window.SynonymPrompt ? window.SynonymPrompt.btnHtml('rd-passage', p._id, 'cover') : ''}
    </div>
    <div class="practice-card-body">
      ${p.source ? `<div class="practice-card-src">${escHtml(p.source)}</div>` : ''}
      <div class="practice-card-title">${escHtml(p.title)}</div>
      <div class="practice-card-qtypes">${qtypes.map(t => `· ${t}`).join('<br>')}</div>
      <button class="${btnCls}" onclick="event.stopPropagation();startPractice('${p._id}','${category}')">${btnText}</button>
    </div>
  </div>`;
}

async function loadPracticePassages(category, tabEl) {
  // Update URL to reflect active category tab
  history.replaceState({ screen: 'list', mode: 'single', category }, '', _rdListUrl(category));

  // Update active tab
  document.querySelectorAll('.plele-tab').forEach(b => b.classList.remove('plele-active'));
  const tab = tabEl || document.querySelector(`.plele-tab[data-category="${category}"]`);
  if (tab) tab.classList.add('plele-active');

  // Reset search & status filter when switching tabs so all cards are visible
  const searchInp = document.getElementById('practice-search-input');
  if (searchInp) searchInp.value = '';
  _practiceStatusFilter = 'all';
  document.querySelectorAll('#practice-filter-bar .lele-status-btn').forEach(b => b.classList.toggle('active', (b.getAttribute('onclick') || '').indexOf("'all'") !== -1));

  const listEl = document.getElementById('practice-passage-list');
  if (!listEl) return;

  const isActual = category === 'actual-test';
  const cls  = isActual ? 'at' : ({ passage1: 'p1', passage2: 'p2', passage3: 'p3' }[category] || 'p1');
  const pNum = isActual ? null : ({ passage1: '1', passage2: '2', passage3: '3' }[category] || '1');

  // Skeleton
  listEl.innerHTML = `<div class="practice-card-grid">${Array(4).fill(0).map(() => `
    <div class="practice-card practice-card-sk">
      <div class="practice-card-cover"></div>
      <div class="practice-card-body">
        <div class="sk-line sk-shimmer" style="height:13px;width:90%;margin-bottom:6px;border-radius:4px"></div>
        <div class="sk-line sk-shimmer" style="height:13px;width:65%;margin-bottom:10px;border-radius:4px"></div>
        <div class="sk-line sk-shimmer" style="height:28px;border-radius:7px"></div>
      </div>
    </div>`).join('')}</div>`;

  // Quick tab switches (or the default passage1 load racing a deep link's
  // real category) must not let a slower, older response repaint the list
  // with the wrong tab's cards — cards carry their category into
  // startPractice()/copyRdPracticeLink(), so that showed up as Passage 2
  // cards linking to category=passage1.
  const token = ++_rdListToken;
  try {
    const res = await apiFetch(`/api/reading/practice/list?category=${category}`);
    if (token !== _rdListToken) return;
    _currentPracticeCategory = category;
    const passages = res.passages || [];
    _practiceDoneMap = res.doneMap || {};

    if (!passages.length) {
      _allPracticePassages = [];
      listEl.innerHTML = `<div class="rd-empty-list">
        <div style="font-size:32px;margin-bottom:10px">📭</div>
        <div style="font-weight:600;margin-bottom:4px">Chưa có bài đọc nào</div>
        <div style="font-size:13px">Category này chưa có passage được thêm vào</div>
      </div>`;
      const countEl = document.getElementById('practice-done-count');
      if (countEl) countEl.textContent = '';
      const pag = document.getElementById('rd-practice-pagination');
      if (pag) pag.innerHTML = '';
      return;
    }

    // Store data for paginated rendering
    _rdCategoryCache[category] = { passages, doneMap: res.doneMap || {} };
    _rdGlobalSearchActive   = false;
    _allPracticePassages    = passages;
    _currentPracticeCategory = category;
    _practiceStatusFilter   = 'all';
    document.querySelectorAll('#practice-filter-bar .lele-status-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
    const searchInpReset = document.getElementById('practice-search-input');
    if (searchInpReset) searchInpReset.value = '';

    // Update done count label (based on all passages)
    const doneCount = passages.filter(p => _practiceDoneMap[p._id?.toString()]).length;
    const countEl = document.getElementById('practice-done-count');
    if (countEl) countEl.textContent = `${doneCount}/${passages.length} đã làm`;

    _rdPracticePage = 1;
    rerenderPracticePassages();
  } catch (e) {
    if (token !== _rdListToken) return;
    listEl.innerHTML = `<div style="text-align:center;padding:40px 0">
      <div class="rd-list-error">Lỗi tải danh sách bài đọc</div>
      <button onclick="loadPracticePassages('${category}')" class="rd-retry-btn">↺ Thử lại</button>
    </div>`;
  }
}

// The tab a passage really belongs to. The URL's ?category= can't be
// trusted for this: homework links and /reading/practice/:id carry no
// category at all (the init block then defaulted to 'passage1', so a
// Passage 2 opened that way showed — and shared/saved — as passage1).
// 'actual-test' is kept only when the passage really is an actual test.
function _rdPassageCategory(passage, hinted) {
  if (hinted === 'actual-test' && passage.isActualTest) return 'actual-test';
  return passage.category || hinted || 'passage1';
}

// locked: homework given in `preferred` mode only (?lock=1) — see ExamModeSelect.
async function startPractice(passageId, category, _silent = false, mode = null, preferred = null, locked = false) {
  if (!window.AuthService.hasPremiumAccess()) {
    openUpgradeModal(); return;
  }

  // Show the Practice/Test Simulation popup once per fresh start — not on
  // a popstate/URL-resume (_silent) or on the recursive call this popup's
  // own callbacks make with `mode` already decided.
  if (!_silent && !mode && window.ExamModeSelect) {
    window.ExamModeSelect.open({
      skill: 'reading', preferred, locked,
      onPractice: () => startPractice(passageId, category, _silent, 'practice'),
      onSimulation: () => startPractice(passageId, category, _silent, 'simulation'),
    });
    return;
  }
  mode = mode || 'practice';

  const cards = document.querySelectorAll('#practice-passage-list .practice-card');
  const clickedCard = document.querySelector(`.practice-card[data-pid="${passageId}"]`);
  const clickedBtn  = clickedCard?.querySelector('.practice-card-btn');
  if (clickedBtn) { clickedBtn._origHtml = clickedBtn.innerHTML; clickedBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang tải...'; clickedBtn.disabled = true; }
  cards.forEach(c => { c.style.opacity = c === clickedCard ? '1' : '0.5'; c.style.pointerEvents = 'none'; });

  try {
    const res = await apiFetch(`/api/reading/practice/by-id/${passageId}`);
    if (!res.success || !res.passage) { showVocabToast('Không tải được bài luyện tập'); return; }

    const realCategory = _rdPassageCategory(res.passage, category);
    if (realCategory !== category) {
      category = realCategory;
      // Still on the list entry the init block wrote with the guessed
      // category — fix it (and the highlighted tab/list) before the
      // practice entry is pushed on top of it.
      if (!_silent && history.state?.screen === 'list') loadPracticePassages(category);
    }
    _practiceCategory = category;

    // Test Simulation mode: get a server-tracked attempt row up front (so a
    // strike has something to attach to, and the ~20min exam-condition
    // timer is server-anchored) before entering the practice screen at all.
    let simAttemptId = null, simDurationSec = null;
    if (mode === 'simulation') {
      try {
        const simRes = await apiFetch('/api/reading/practice/start-simulation', {
          method: 'POST',
          body: JSON.stringify({ passageId, passageTitle: res.passage.title || '', category })
        });
        if (!simRes.success) { showVocabToast(simRes.message || 'Không thể bắt đầu Test Simulation', 'error'); return; }
        simAttemptId = simRes.attemptId;
        simDurationSec = simRes.duration;
      } catch (simErr) {
        if (simErr.status === 429 && simErr.body && simErr.body.code === 'SIMULATION_COOLDOWN') {
          showVocabToast(simErr.body.message || 'Vui lòng đợi trước khi bắt đầu Test Simulation mới', 'error', 6000);
          return;
        }
        showVocabToast('Lỗi kết nối server', 'error');
        return;
      }
    }

    const practiceUrl = `?passageId=${passageId}&category=${encodeURIComponent(category)}&exam=${mode}`;
    const practiceSt  = { screen: 'practice', passageId, category, exam: mode };
    if (!_silent) history.pushState(practiceSt, '', practiceUrl);
    else history.replaceState(practiceSt, '', practiceUrl);
    _enterPracticeScreen(res.passage, category, passageId, mode, simAttemptId, simDurationSec);
  } catch (e) {
    if (e.body && e.body.requiresPremium) { openUpgradeModal(); return; }
    if (e.body && e.body.code === 'REVIEW_REQUIRED') {
      showVocabToast('Bạn cần hoàn thành review bài trước đó trước khi bắt đầu bài mới', 'warning');
      _goToPendingReview(e.body);
    } else {
      showVocabToast('Lỗi kết nối server');
    }
  } finally {
    if (clickedBtn) { clickedBtn.innerHTML = clickedBtn._origHtml || 'Làm bài'; clickedBtn.disabled = false; }
    cards.forEach(c => { c.style.opacity = ''; c.style.pointerEvents = ''; });
  }
}

function _enterPracticeScreen(passage, category, passageId, mode = 'practice', simAttemptId = null, simDurationSec = null) {
  _practiceMode = true;
  // Stop any running exam timer to prevent practice answers contaminating exam localStorage
  if (state.timer && state.attemptId && !state.submitted) {
    saveExamToStorage();
    clearInterval(state.timer);
    state.timer = null;
  }

  // correctAnswer/explanation are no longer sent by the practice-fetch
  // endpoint at all (security fix — see backend/services/readingService.js's
  // getPracticePassageById) — correctMap starts empty and is fetched
  // just-in-time at submit time instead (see _doSubmitRetry()).
  const correctMap = {};

  // Deep-clone trước khi render (userAnswer/isCorrect never present on a
  // fresh practice fetch either, but stripped defensively in case this
  // passage object is ever reused from a state that had them)
  const cleanPassage = JSON.parse(JSON.stringify(passage));
  getAllQuestionsFromPassage(cleanPassage).forEach(q => {
    delete q.userAnswer;
    delete q.isCorrect;
  });

  // Lưu _retryState với flag isPractice để submitRetry/closeRetry dùng đúng
  _retryState = {
    passages: state.passages,
    answers: state.answers,
    isReview: state.isReview,
    currentPassageIdx: state.currentPassageIdx,
    correctMap,
    isPractice: true,
    practiceCategory: category,
    practicePassageId: passageId || passage._id,
    // Test Simulation only — practice mode leaves these null/undefined,
    // same as before this field existed.
    mode,
    simAttemptId,
    simDurationSec,
  };

  state.passages = [cleanPassage];
  state.answers = {};
  state.isReview = false;
  state.currentPassageIdx = 0;

  if (mode === 'simulation' && window.ExamProctor) {
    window.ExamProctor.start({
      skill: 'reading', attemptType: 'practice', attemptId: simAttemptId,
      onDisqualified: () => {
        clearPracticeStorage();
        window.onbeforeunload = null;
        _clearPracticeTimer();
        location.href = 'reading.html';
      },
      // Answers so far, kept voided server-side — see _saveDisqualifiedReading.
      saveAnswers: () => apiFetch('/api/reading/practice/save', {
        method: 'POST', keepalive: true, skipAuthRedirect: true,
        body: JSON.stringify({
          passageId: passageId || passage._id,
          passageTitle: passage.title || '',
          category: category || '',
          answers: Object.entries(state.answers || {}).map(([q, a]) => ({ questionNumber: Number(q), userAnswer: a })),
          timeTaken: _practiceStartTime ? Math.floor((Date.now() - _practiceStartTime) / 1000) : 0,
          attemptId: simAttemptId,
          disqualified: true,
        }),
      }),
    });
  }

  const catLabel = { passage1: 'Passage 1', passage2: 'Passage 2', passage3: 'Passage 3' };
  const label = passage.title || catLabel[category] || 'Passage';
  document.getElementById('retry-title').textContent = `🎯 Luyện: ${label}`;

  const badge = document.getElementById('retry-score-badge');
  if (badge) badge.style.display = 'none';
  window.setTimeBadge?.('retry-time-badge', 0);

  document.getElementById('retry-footer-btns').innerHTML = `
    <button class="btn-ghost" onclick="confirmCloseRetry()">${_rdExitLabel()}</button>
    <button class="btn-primary" onclick="submitRetry()"><i class="fas fa-check-circle"></i> Kiểm tra đáp án</button>`;

  document.getElementById('retry-passage-inner').innerHTML =
    passageBodyHtml(passage);

  document.getElementById('retry-questions-inner').innerHTML =
    renderPassageQuestions(cleanPassage, false, {});

  const nav = document.getElementById('retry-q-nav');
  if (nav) {
    nav.innerHTML = getAllQuestionsFromPassage(cleanPassage)
      .map(q => `<button class="q-nav-btn" id="qnav-${q.questionNumber}" onclick="jumpToRetryQuestion(${q.questionNumber})">${q.questionNumber}</button>`)
      .join('');
  }

  setTool('none');
  initDropZones();
  // Show copy-link button only in practice mode (URL has passageId)
  const copyLinkBtn = document.getElementById('btn-copy-link-rt');
  if (copyLinkBtn) copyLinkBtn.style.display = '';
  _setRetryCdSkin(true, true);
  _renderRetryCdPartHeader(cleanPassage, _retryPartNum(category));
  _mountRetryCdFooter(cleanPassage, _retryPartNum(category));
  showScreen('retry');

  // Start stopwatch + progress HUD (practice mode only)
  const totalQ = getAllQuestionsFromPassage(cleanPassage).length;
  _startPracticeTimer(totalQ, mode === 'simulation' ? simDurationSec : null);

  // Save initial state immediately and guard against accidental navigation
  savePracticeToStorage();
  window.onbeforeunload = e => {
    savePracticeToStorage();
    e.preventDefault();
    e.returnValue = '';
  };

  // Listen for answer changes to update progress live and auto-save.
  // Guard against re-adding on every call (this screen can be entered
  // multiple times per page load) — same _handler-on-element pattern used
  // by setupDictionaryDouble() in listening.html.
  const qi = document.getElementById('retry-questions-inner');
  if (qi) {
    if (qi._practiceAnswerHandler) {
      qi.removeEventListener('click', qi._practiceAnswerHandler);
      qi.removeEventListener('input', qi._practiceAnswerHandler);
      qi.removeEventListener('drop', qi._practiceAnswerHandler);
    }
    const onAnswer = () => { setTimeout(_updatePracticeProgress, 40); savePracticeToStorage(); };
    qi._practiceAnswerHandler = onAnswer;
    qi.addEventListener('click', onAnswer);
    qi.addEventListener('input', onAnswer);
    qi.addEventListener('drop', onAnswer);
  }
}

/* ══════════════════════════════════════════════════════════════════════
   ENTRANCE TEST EMBED (?embed=entrance)
   The Entrance Test (entrance-test.html) runs its Reading section in an
   iframe of this page, so students get the same split-screen UI, question
   renderers and highlighter as "lẻ" practice. The parent page owns the
   timer, the submit button, autosave and proctoring; this page only renders
   the passage and reports answers back through window.parent.EntranceEmbedHost.
   Dictionary and translation stay blocked: _retryState.mode is 'simulation',
   the same gate Test Simulation uses.
══════════════════════════════════════════════════════════════════════ */
function _entranceEmbedHost() {
  try {
    if (new URLSearchParams(location.search).get('embed') !== 'entrance' || window.parent === window) return null;
    return window.parent.EntranceEmbedHost || null;
  } catch { return null; }
}

function _enterEntranceEmbed(host) {
  const data = host.getSection('reading');
  if (!data || !data.passage) return;
  const passage = JSON.parse(JSON.stringify(data.passage));
  if (typeof window.hideTopNav === 'function') window.hideTopNav();

  _retryState = {
    passages: [], answers: {}, isReview: false, currentPassageIdx: 0, correctMap: {},
    isPractice: false, mode: 'simulation',
    // Highlights survive an iframe reload, keyed to this entrance attempt.
    practicePassageId: 'entrance-' + data.attemptId,
  };
  state.passages = [passage];
  state.answers = Object.assign({}, data.answers || {});
  state.isReview = false;
  state.currentPassageIdx = 0;

  document.getElementById('retry-title').textContent = passage.title || 'Reading';
  document.getElementById('retry-footer-btns').innerHTML = '';
  document.getElementById('retry-passage-inner').innerHTML =
    passageBodyHtml(passage);
  document.getElementById('retry-questions-inner').innerHTML = renderPassageQuestions(passage, false, {});
  const nav = document.getElementById('retry-q-nav');
  if (nav) {
    nav.innerHTML = getAllQuestionsFromPassage(passage)
      .map(q => `<button class="q-nav-btn" id="qnav-${q.questionNumber}" onclick="jumpToRetryQuestion(${q.questionNumber})">${q.questionNumber}</button>`)
      .join('');
    getAllQuestionsFromPassage(passage).forEach(q => updateQNavBtn(q.questionNumber));
  }
  _applyRetryHighlights(window.HighlightStore.readLocal(_retryHlStorageKey(_retryState.practicePassageId)));

  setTool('none');
  initDropZones();
  restoreAnswers(false); // drag-drop zones / matching selects from saved answers
  showScreen('retry');

  // Every answer change (click/type/drag/select) → the parent's autosave.
  const qi = document.getElementById('retry-questions-inner');
  let t = null;
  const report = () => {
    clearTimeout(t);
    t = setTimeout(() => host.onAnswers('reading', Object.assign({}, state.answers)), 250);
  };
  ['click', 'input', 'change', 'drop'].forEach(ev => qi.addEventListener(ev, report));
  // The parent's proctor can't see focus leaving the window while it's
  // inside this frame — forward it.
  window.addEventListener('blur', () => host.childBlur());
  window.__entranceEmbed = { getAnswers: () => Object.assign({}, state.answers) };
  host.childReady('reading');
}

/* ══════════════════════════════════════════════════════════════════════
   SCREEN 3 – EXAM
══════════════════════════════════════════════════════════════════════ */
function startExam(data) {
  clearExamStorage();          // Clear any previous in-progress exam
  for (const k in passageHlCache) delete passageHlCache[k];
  _pendingHl = {};
  state.passages = data.passages;
  state.attemptId = data.attemptId;
  state.testName = data.testName;
  state.answers = {};
  state.secondsLeft = data.duration || DURATION;
  state.currentPassageIdx = 0;
  state.isReview = false;
  state.submitted = false;
  state.mode = data.mode || 'practice';
  state.parts = data.parts || null;

  document.getElementById('exam-title').textContent = _titleWithParts(state.testName, state.parts);
  renderPassageTabs('toolbar-passage-tabs', false);
  switchPassage(0);
  buildQNavFooter();
  startTimer();
  setTool('none'); // clear any tool left active from a prior review/practice session
  _updateExamToolbarForMode();
  showScreen('exam');
  saveExamToStorage();         // Save initial state immediately
  window.onbeforeunload = () => 'Bạn đang làm bài thi. Rời trang sẽ dừng bài.';

  // Full Mock Test (_mockMode) has its own proctoring already armed by
  // mock-test.js's own auto-start — never double-arm both engines on the
  // same page.
  if (state.mode === 'simulation' && !_mockMode && window.ExamProctor) {
    window.ExamProctor.start({
      skill: 'reading', attemptType: 'full', attemptId: state.attemptId,
      onDisqualified: _onSimulationDisqualified,
      saveAnswers: _saveDisqualifiedReading,
    });
  }
}

function renderPassageTabs(containerId, isReview) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  wrap.innerHTML = state.passages.map((p, i) => `
    <button class="passage-tab-btn ${i === state.currentPassageIdx ? 'active' : ''}"
      onclick="${isReview ? `switchReviewPassage(${i})` : `switchPassage(${i})`}">
      ${p.category?.replace('passage', 'P') || `P${i + 1}`}
    </button>`).join('');
}

function switchPassage(idx) {
  const passageInner = document.getElementById('passage-inner');
  const questionsInner = document.getElementById('questions-inner');

  // Guard: same tab click (within the SAME exam session — see
  // _passageInnerRenderedFor's comment above) should not re-render (would
  // erase highlights).
  if (idx === state.currentPassageIdx && state.passages === _passageInnerRenderedFor && passageInner?.innerHTML?.trim()) {
    return;
  }

  // Save both panels' highlights before overwriting (skip on first load when idx === currentPassageIdx)
  if (state.currentPassageIdx !== idx) {
    passageHlCache[state.currentPassageIdx] = {
      passage: passageInner ? passageInner.innerHTML : null,
      questions: questionsInner ? questionsInner.innerHTML : null,
    };
  }

  state.currentPassageIdx = idx;
  const p = state.passages[idx];
  if (!p) return;

  const cached = passageHlCache[idx];
  if (cached !== undefined) {
    // Restore both panels with saved highlights
    if (passageInner) passageInner.innerHTML = cached.passage ?? '';
    if (questionsInner) questionsInner.innerHTML = cached.questions ?? '';
    restoreAnswers(false);
    initDropZones();
  } else {
    // Fresh render
    if (passageInner) {
      passageInner.innerHTML =
        passageBodyHtml(p);
    }
    if (questionsInner) questionsInner.innerHTML = renderPassageQuestions(p, false);
    _applyPendingHl(idx, passageInner, questionsInner);
    restoreAnswers(false);
    initDropZones();
  }
  _passageInnerRenderedFor = state.passages;

  // Scroll both panels to top when switching to a new passage
  const splitPassage = document.getElementById('split-passage');
  const splitQuestions = document.getElementById('split-questions');
  if (splitPassage) splitPassage.scrollTop = 0;
  if (splitQuestions) splitQuestions.scrollTop = 0;

  updateQNavFooter();
  renderPassageTabs('toolbar-passage-tabs', false);
  _renderCdPartHeader(idx);
  if (window.CDFooter && window.CDFooter.isMounted()) window.CDFooter.setActivePart(idx);
}

/* ── Render questions for a passage ──────────────────────────────── */
function renderPassageQuestions(passage, isReview, reviewMap = {}) {
  let html = '';
  const groups = getAllGroupsFromPassage(passage);
  for (const group of groups) {
    html += renderQuestionGroup(group, isReview, reviewMap);
  }
  return html;
}

/* ── getAllGroupsFromPassage: supports both questionGroups[] and legacy questions[] ── */
function getAllGroupsFromPassage(passage) {
  if (passage.questionGroups?.length) return passage.questionGroups;
  // Legacy: wrap flat questions in a single plain group
  if (passage.questions?.length) {
    return [{ groupType: 'plain', groupTitle: '', instruction: '', questions: passage.questions }];
  }
  return [];
}

/* ── getAllQuestionsFromPassage: flat list for answer collection ── */
// Template-based group types (summary-completion, note-form, table, ...)
// store the REAL gap-fill sentence/cell in a shared config on the GROUP
// (summaryConfig.text, noteConfig.lines, tableConfig.rows, ...), each blank
// marked `__Qn__` — the exact same marker/regex convention already used to
// render the live test (see renderSummaryCompletionGroup/renderNoteFormGroup
// etc.'s own `/__Q(\d+)__/g` replace calls). Each individual question's own
// `questionText` field is often left as a content-authoring placeholder
// ("Question 37") for these group types, since it's never shown during the
// live test — only the shared template is. Walking every config field
// generically (rather than hand-modeling table vs note vs summary shape)
// means this keeps working for any future template-based group type without
// a code change here.
function findTemplateContext(group, qNum) {
  if (!group) return null;
  const marker = `__Q${qNum}__`;
  let found = null;
  function walk(val) {
    if (found) return;
    if (typeof val === 'string') { if (val.includes(marker)) found = val; return; }
    if (Array.isArray(val)) { val.forEach(walk); return; }
    if (val && typeof val === 'object') Object.values(val).forEach(walk);
  }
  ['tableConfig', 'noteConfig', 'bulletConfig', 'summaryConfig', 'endingsConfig', 'dragDropConfig', 'headingsConfig']
    .forEach(key => { if (!found && group[key]) walk(group[key]); });
  // Blank out EVERY __Qn__ marker in the found line, not just this
  // question's own — a shared sentence/table row often carries several
  // sibling questions' blanks (see the Mozart summary-completion example),
  // and leaving those as raw "__Q38__" syntax would leak internal markup
  // into what's supposed to read as a plain sentence.
  return found ? found.replace(/__Q\d+__/g, '_____') : null;
}

function getAllQuestionsFromPassage(passage) {
  if (passage.questionGroups?.length) {
    return passage.questionGroups.flatMap(g => (g.questions || []).map(q => ({
      ...q,
      _templateContext: findTemplateContext(g, q.questionNumber),
    })));
  }
  return passage.questions || [];
}

/* ══════════════════════════════════════════════════════════════════════
   QUESTION GROUP RENDERER
══════════════════════════════════════════════════════════════════════ */
function renderQuestionGroup(group, isReview, reviewMap = {}) {
  const { groupType = 'plain', groupTitle = '', instruction = '', questions = [] } = group;

  let headerHtml = '';
  if (groupTitle) headerHtml += `<div class="q-group-title">${escHtml(groupTitle)}</div>`;
  if (instruction) headerHtml += `<div class="q-section-instruction">${escHtml(instruction)}</div>`;
  // diagram / flow-chart / picture that belongs to a non-map group (map groups render their own image)
  if (group.imageUrl && groupType !== 'map') {
    headerHtml += `<div class="rq-map-img-wrap"><img class="rq-map-img" src="${escHtml(group.imageUrl)}" alt="Diagram" loading="lazy" /></div>`;
  }

  let bodyHtml = '';
  switch (groupType) {
    case 'table': bodyHtml = renderTableGroup(group, isReview, reviewMap); break;
    case 'note-form':
    case 'bullet-list': bodyHtml = renderNoteFormGroup(group, isReview, reviewMap); break;
    case 'map': bodyHtml = renderMapGroup(group, isReview, reviewMap); break;
    case 'matching-options':
    case 'sentence-endings': bodyHtml = renderMatchingOptionsGroup(group, isReview, reviewMap); break;
    case 'matching-headings': bodyHtml = renderMatchingHeadingsGroup(group, isReview, reviewMap); break;
    case 'summary-completion': bodyHtml = renderSummaryCompletionGroup(group, isReview, reviewMap); break;
    case 'multi-answer-group': bodyHtml = renderMultiAnswerCluster(questions, isReview, reviewMap); break;
    default: bodyHtml = renderPlainGroup(questions, isReview, reviewMap); break;
  }

  // Student's own notes for this group — js/shared/question-notes.js
  const notesHtml = window.QuestionNotes ? window.QuestionNotes.html('reading', group) : '';
  return `<div class="question-group">${headerHtml}${bodyHtml}${notesHtml}</div>`;
}

/* ── PLAIN ────────────────────────────────────────────────────────── */
function renderPlainGroup(questions, isReview, reviewMap) {
  const items = [];
  let i = 0;
  while (i < questions.length) {
    const q = questions[i];
    if (q.type === 'multi-answer-group') {
      // Gom tất cả câu multi-answer-group liên tiếp trong cùng nhóm thành 1 cluster
      const cluster = [q];
      while (i + 1 < questions.length && questions[i + 1].type === 'multi-answer-group') {
        i++; cluster.push(questions[i]);
      }
      items.push(renderMultiAnswerCluster(cluster, isReview, reviewMap));
    } else {
      items.push(renderSingleQuestion(q, isReview, reviewMap));
    }
    i++;
  }
  return items.join('');
}

/* ── MULTI-ANSWER CLUSTER (Choose TWO/THREE Letters) ─────────────── */
function renderMultiAnswerCluster(cluster, isReview, reviewMap) {
  reviewMap = reviewMap || {};
  const count = cluster.length;
  const firstNum = cluster[0].questionNumber;
  const lastNum  = cluster[cluster.length - 1].questionNumber;
  const opts = cluster[0].options || [];
  const LETTERS = 'ABCDEFGHIJ';

  const caLetters = cluster.map(q => (q.correctAnswer || reviewMap[q.questionNumber]?.correctAnswer || '').trim().toUpperCase()).filter(Boolean);

  let uaArr = [];
  if (isReview) {
    try { uaArr = JSON.parse(reviewMap[firstNum]?.userAnswer || '[]').map(x => x.toUpperCase()); } catch { }
  } else {
    try { uaArr = JSON.parse(state.answers[firstNum] || '[]').map(x => x.toUpperCase()); } catch { }
  }

  // Badge matches every other question type (a bare number / range) rather
  // than the old English "Questions 3 and 4".
  let rangeLabel;
  if (count === 1) rangeLabel = String(firstNum);
  else {
    const nums = cluster.map(q => q.questionNumber);
    const contiguous = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
    rangeLabel = contiguous ? `${firstNum}–${lastNum}` : nums.join(', ');
  }

  const letterWord = String(count);

  const optHtml = opts.map((opt, idx) => {
    const letter = LETTERS[idx] || String.fromCharCode(65 + idx);
    let cls = '';
    if (isReview) {
      if (caLetters.includes(letter)) cls = 'correct-ans';
      else if (uaArr.includes(letter)) cls = 'wrong-ans';
    } else {
      if (uaArr.includes(letter)) cls = 'selected';
    }
    const onclick = isReview ? '' : `onclick="toggleMultiAnswer(${firstNum},'${letter}',${count},${lastNum})"`;
    return `<div class="checkbox-opt ${cls}" data-cluster="${firstNum}" data-value="${letter}" ${onclick}>
      <span class="check-box"></span>
      <label><strong class="cb-letter">${letter}</strong>&nbsp;&nbsp;${escHtml(opt.replace(/^[A-J][.)]\s+/, ''))}</label>
    </div>`;
  }).join('');

  let reviewExtra = '';
  if (isReview) {
    reviewExtra = cluster.map(q => {
      const r = reviewMap[q.questionNumber];
      const ok = !!r?.isCorrect;
      const ua = r?.userAnswer || '';
      const ca = (r?.correctAnswer || q.correctAnswer || '').toUpperCase();
      // Wrapped in its own data-qnum block (unlike the plain per-question
      // case, a cluster shares ONE .question-item across several question
      // numbers) so the inline review mount pass has a per-mistake anchor
      // to attach its toggle+form to — see _runInlineReviewMountPass().
      return `<div class="q-mistake-block" id="qfb-${q.questionNumber}" data-qnum="${q.questionNumber}">
        <div class="q-correct-ans ${ok ? 'right' : ua ? 'wrong' : 'skip'}" style="margin-top:4px">
          Q${q.questionNumber}: ${ok ? '✓ Đúng'
            : (ua ? '✗ Sai' : '⊘ Bỏ qua') + (ca ? ` — Đáp án: <strong>${escHtml(ca)}</strong>` : '')}
        </div>${r?.explanation ? `<div class="q-explanation"><strong>Giải thích:</strong> ${escHtmlNl(r.explanation)}</div>` : ''}
      </div>`;
    }).join('');
  }

  return `<div class="question-item" id="qi-${firstNum}" data-cluster-start="${firstNum}" data-cluster-end="${lastNum}">
    <div class="q-num-label"><span class="q-badge">${rangeLabel}</span></div>
    <div class="q-text">${escHtml(cluster[0].questionText || '')}</div>
    <div class="checkbox-hint">Chọn <strong>${letterWord}</strong> chữ cái, A–${LETTERS[opts.length - 1] || 'E'}</div>
    <div class="checkbox-opts">${optHtml}</div>
    ${reviewExtra}
  </div>`;
}

/* ── TABLE ────────────────────────────────────────────────────────── */
function renderTableGroup(group, isReview, reviewMap) {
  const { tableConfig = {}, questions = [] } = group;
  const headers = tableConfig.headers || [];
  const rows = tableConfig.rows || [];

  const qMap = {};
  questions.forEach(q => { qMap[q.questionNumber] = q; });

  // All-blank headers rendered as an empty grey strip above the table.
  const thead = headers.some(h => String(h || '').trim())
    ? `<thead><tr>${headers.map(h => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>`
    : '';

  const tbody = rows.map(row =>
    `<tr>${row.map(cell => `<td>${resolvePlaceholders(cell, qMap, isReview, reviewMap)}</td>`).join('')}</tr>`
  ).join('');

  return `<div class="rq-table-wrap"><table class="rq-table">${thead}<tbody>${tbody}</tbody></table></div>`;
}

/* ── NOTE FORM / BULLET LIST ──────────────────────────────────────── */
function renderNoteFormGroup(group, isReview, reviewMap) {
  const { groupType, noteConfig = {}, bulletConfig, questions = [] } = group;
  const title = noteConfig.title || '';
  const lines = noteConfig.lines?.length ? noteConfig.lines : (bulletConfig?.items || []);

  const qMap = {};
  questions.forEach(q => { qMap[q.questionNumber] = q; });

  if (groupType === 'bullet-list') {
    const itemsHtml = lines.map(line =>
      `<li class="rq-bullet-item">${resolvePlaceholders(line, qMap, isReview, reviewMap)}</li>`
    ).join('');
    return `<div class="rq-bullet-list"><ul>${itemsHtml}</ul></div>`;
  }

  const titleHtml = title ? `<div class="rq-note-title">${escHtml(title)}</div>` : '';
  const linesHtml = lines.map(line =>
    `<div class="rq-note-line">${resolvePlaceholders(line, qMap, isReview, reviewMap)}</div>`
  ).join('');
  return `<div class="rq-note-form">${titleHtml}<div class="rq-note-body">${linesHtml}</div></div>`;
}

/* ── MAP ──────────────────────────────────────────────────────────── */
function renderMapGroup(group, isReview, reviewMap) {
  const { imageUrl = '', dragDropConfig = {}, questions = [] } = group;
  const words = dragDropConfig.words || [];
  const imgHtml = imageUrl
    ? `<div class="rq-map-img-wrap"><img class="rq-map-img" src="${escHtml(imageUrl)}" alt="Map/Diagram" loading="lazy" /></div>`
    : '';

  // Drag-drop mode when word bank is configured
  if (words.length > 0) {
    const groupId = 'rmapg-' + questions.map(q => q.questionNumber).join('-');
    const qMap = {};
    questions.forEach(q => { qMap[q.questionNumber] = q; });

    const chipsHtml = words.map(word => {
      const isUsed = !isReview && questions.some(q => state.answers[q.questionNumber] === word);
      return `<span class="drag-chip sc-chip${isUsed ? ' used' : ''}"
        data-value="${escHtml(word)}" data-groupid="${groupId}" data-reuse="0"
        draggable="${isReview ? 'false' : 'true'}"
        ondragstart="dragStart(event,'${escH(word)}')"
        onclick="clickSCChip('${escH(word)}','${groupId}')">
        <i class="fas fa-grip-vertical" style="color:#c4b5fd;font-size:10px;flex-shrink:0"></i>${escHtml(word)}
      </span>`;
    }).join('');

    const qRowsHtml = questions.map(q => {
      const qNum = q.questionNumber;
      const review = reviewMap[qNum];
      const labelHtml = q.questionText ? `<span class="map-dd-label">${escHtml(q.questionText)}</span>` : '';
      if (isReview) {
        const rvUA = review?.userAnswer || '';
        const cls = review?.isCorrect ? 'rq-ans-ok' : rvUA ? 'rq-ans-wrong' : 'rq-ans-skip';
        const hint = !review?.isCorrect ? `<span class="rq-ans-correct">(✓${escHtml(review?.correctAnswer || '')})</span>` : '';
        return `<div class="map-dd-row" id="mapdd-${qNum}" data-qnum="${qNum}"><span class="rq-q-badge">${qNum}</span><span class="rq-inline-ans ${cls}">${escHtml(rvUA || '–')}</span>${hint}${labelHtml}</div>`;
      }
      const ans = state.answers[qNum] || '';
      return `<div class="map-dd-row">
        <span class="rq-q-badge">${qNum}</span>
        <span class="drop-zone sc-drop${ans ? ' filled' : ''}" data-qnum="${qNum}" data-groupid="${groupId}"
          ondragover="event.preventDefault();this.classList.add('dragover')"
          ondragleave="this.classList.remove('dragover')"
          ondrop="dropSC(event,${qNum},'${groupId}')">
          ${ans ? `${escHtml(ans)}<span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>` : 'Thả vào'}
        </span>${labelHtml}
      </div>`;
    }).join('');

    const explHtml = isReview
      ? questions.filter(q => reviewMap[q.questionNumber]?.explanation).map(q =>
          `<div class="q-explanation"><span class="rq-q-badge">${q.questionNumber}</span> <strong>Giải thích:</strong> ${escHtml(reviewMap[q.questionNumber].explanation)}</div>`
        ).join('')
      : '';

    return `<div class="rq-map-group rq-map-dd-group">
      ${imgHtml}
      <div class="rq-map-dd-body">
        <div class="rq-map-dd-questions">${qRowsHtml}${explHtml}</div>
        <div class="rq-sc-bank" id="${groupId}-bank">
          <div class="rq-sc-bank-header">
            <span class="rq-sc-bank-title">KÉO VÀO SƠ ĐỒ</span>
            <span class="rq-sc-bank-count">${words.length} lựa chọn</span>
          </div>
          <div class="rq-sc-bank-chips">${chipsHtml}</div>
        </div>
      </div>
    </div>`;
  }

  // Text-input fallback
  const questionsHtml = questions.map(q => renderSingleQuestion(q, isReview, reviewMap)).join('');
  return `<div class="rq-map-group">${imgHtml}<div class="rq-map-questions">${questionsHtml}</div></div>`;
}

/* ── MATCHING OPTIONS (drag-and-drop) — dùng cho Matching Features, Sentence Endings, Choose Letters ── */
function renderMatchingOptionsGroup(group, isReview, reviewMap) {
  const { matchingReuseAllowed = false, questions = [] } = group;
  // Backward compat: sentence-endings lưu trong endingsConfig.endings thay vì matchingOptions
  const matchingOptions = group.matchingOptions?.length
    ? group.matchingOptions
    : (group.endingsConfig?.endings || []).map(e => e.text || '');
  // sentence-endings: dùng letter lưu trong DB (admin có thể xóa/đổi thứ tự)
  // matching-options: dùng vị trí A=0, B=1, C=2...
  const isSentenceEndings = group.groupType === 'sentence-endings' && group.endingsConfig?.endings?.length;
  let optLetters = isSentenceEndings
    ? group.endingsConfig.endings.map((e, i) => e.letter || String.fromCharCode(65 + i))
    : matchingOptions.map((_, i) => String.fromCharCode(65 + i));

  // "Which SECTION contains…" paragraph-matching groups take their letter set
  // from the passage's paragraphs (A–G), not from a separate options list —
  // but that list is what we render. When the admin under-fills it (e.g. only
  // A–E entered for a 7-paragraph passage) students literally can't pick the
  // real answer, and review shows a "✓ G" they were never offered. Backfill
  // any letter that the instruction's "A–X" range OR a known correctAnswer
  // implies but the options list is missing. Position-based groups only —
  // sentence-endings letters are authoritative as stored.
  if (!isSentenceEndings) {
    const rangeText = [group.instruction, group.groupTitle, ...questions.map(q => q.questionText)]
      .filter(Boolean).join(' ');
    const m = rangeText.match(/\b([A-Z])\s*(?:[-–—]|to)\s*([A-Z])\b/);
    const implied = new Set();
    if (m && m[2].charCodeAt(0) > m[1].charCodeAt(0) && m[2].charCodeAt(0) - m[1].charCodeAt(0) <= 12) {
      for (let c = m[1].charCodeAt(0); c <= m[2].charCodeAt(0); c++) implied.add(String.fromCharCode(c));
    }
    questions.forEach(q => {
      const ca = (isReview ? reviewMap[q.questionNumber]?.correctAnswer : q.correctAnswer) || '';
      const L = ca.trim().toUpperCase();
      if (/^[A-Z]$/.test(L)) implied.add(L);
    });
    const have = new Set(optLetters);
    const extra = [...implied].filter(L => !have.has(L)).sort();
    if (extra.length) optLetters = [...optLetters, ...extra];
  }
  const groupId = 'mog-' + questions.map(q => q.questionNumber).join('-');

  // NB note (before chip bank)
  // A letter may be used more than once when the admin ticked it, when the
  // instruction says so, or when there are more questions than letters
  // (e.g. 9 "Which paragraph…" questions over paragraphs A–H) — otherwise
  // the bank runs dry before the last question. Same rule as Listening.
  const reuse = matchingReuseAllowed || optLetters.length < questions.length ||
    /more than once/i.test([group.instruction, group.groupTitle].filter(Boolean).join(' '));

  const reuseNote = reuse
    ? `<div class="match-reuse-note"><strong>NB</strong> &nbsp;You may use any letter more than once.</div>` : '';

  // Chip bank — each letter is a draggable chip. Iterate optLetters (which may
  // now include backfilled letters past the end of matchingOptions) and pull
  // the description from matchingOptions by position when there is one.
  const chipsHtml = optLetters.map((letter, i) => {
    const opt = matchingOptions[i] || '';
    const isUsed = !isReview && !reuse &&
      questions.some(q => state.answers[q.questionNumber] === letter);
    const label = opt && opt.trim().length > 1 ? `. ${escHtml(opt)}` : '';
    return `<span class="drag-chip mo-chip${isUsed ? ' used' : ''}"
      data-value="${escHtml(letter)}" data-groupid="${groupId}"
      data-reuse="${reuse ? 1 : 0}"
      draggable="${isReview ? 'false' : 'true'}"
      ondragstart="dragStart(event,'${escH(letter)}')"
      onclick="clickMOChip('${escH(letter)}','${groupId}')">
      <span><strong>${escHtml(letter)}</strong>${label}</span>
    </span>`;
  }).join('');

  // Question rows with drop zones
  const qRowsHtml = questions.map(q => {
    const qNum = q.questionNumber;
    const review = reviewMap[qNum];
    const ans = isReview ? (review?.userAnswer || '') : (state.answers[qNum] || '');

    if (isReview) {
      const isCorrect = review?.isCorrect;
      const expl = review?.explanation
        ? `<div class="match-feedback q-explanation">${escHtmlNl(review.explanation)}</div>` : '';
      return `<div class="match-question-row" id="q${qNum}" data-qnum="${qNum}">
        <div class="match-q-left">
          <span class="match-q-num">${qNum}</span>
          <span class="match-q-text">${escHtml(q.questionText || '')}</span>
        </div>
        <div class="match-q-right">
          <span class="match-answer-badge ${isCorrect ? 'match-ans-correct' : 'match-ans-wrong'}">${escHtml(ans || '–')}</span>
          ${!isCorrect ? `<span class="match-correct-ans">✓ ${escHtml(review?.correctAnswer || '')}</span>` : ''}
        </div>${expl}
      </div>`;
    }

    // Build display text for filled drop zone
    const optIdx = ans ? ans.charCodeAt(0) - 65 : -1;
    const optDesc = optIdx >= 0 ? (matchingOptions[optIdx] || '') : '';
    const short = optDesc.length > 30 ? optDesc.slice(0, 30) + '…' : optDesc;
    const displayText = ans
      ? `<span><strong>${escHtml(ans)}</strong>${short && short.length > 1 ? '. ' + escHtml(short) : ''}</span><span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')">✕</span>`
      : 'Kéo chữ cái vào đây';

    return `<div class="match-question-row" id="q${qNum}" data-qnum="${qNum}">
      <div class="match-q-left">
        <span class="match-q-num">${qNum}</span>
        <span class="match-q-text">${escHtml(q.questionText || '')}</span>
      </div>
      <div class="drop-zone rq-mo-drop${ans ? ' filled' : ''}"
           data-qnum="${qNum}" data-groupid="${groupId}"
           ondragover="event.preventDefault()"
           ondrop="dropMO(event,${qNum},'${groupId}')">
        ${displayText}
      </div>
    </div>`;
  }).join('');

  const title = group.matchingOptionsTitle?.trim();
  const chipBankHtml = title
    ? `<div class="mo-options-box"><div class="mo-options-title">${escHtml(title)}</div><div class="rq-chip-bank" id="${groupId}-bank">${chipsHtml}</div></div>`
    : `<div class="rq-chip-bank" id="${groupId}-bank">${chipsHtml}</div>`;

  return `<div class="rq-mo-group">
    ${reuseNote}
    ${chipBankHtml}
    <div class="rq-mo-questions">${qRowsHtml}</div>
  </div>`;
}

/* ── MATCHING HEADINGS ────────────────────────────────────────────── */
function renderMatchingHeadingsGroup(group, isReview, reviewMap) {
  const { headingsConfig = {}, questions = [] } = group;
  const headings = headingsConfig.headings || [];
  if (!headings.length || !questions.length) return '<div class="form-hint">Chưa có dữ liệu matching headings.</div>';

  const groupId = 'mhg-' + questions.map(q => q.questionNumber).join('-');

  const chipsHtml = headings.map(h => {
    const val = h.numeral || '';
    const isUsed = !isReview && questions.some(q => state.answers[q.questionNumber] === val);
    return `<span class="drag-chip mh-chip${isUsed ? ' used' : ''}"
      data-value="${escHtml(val)}" data-groupid="${groupId}"
      draggable="${isReview ? 'false' : 'true'}"
      ondragstart="dragStart(event,'${escH(val)}')"
      onclick="clickMHChip('${escH(val)}','${groupId}')">
      <em>${escHtml(val)}.</em> ${escHtml(h.text || '')}
    </span>`;
  }).join('');

  const qRowsHtml = questions.map(q => {
    const qNum = q.questionNumber;
    const review = reviewMap[qNum];
    const ans = isReview ? (review?.userAnswer || '') : (state.answers[qNum] || '');
    const ansObj = headings.find(h => h.numeral === ans);
    const displayText = ansObj ? `<span><em>${escHtml(ans)}</em>. ${escHtml(ansObj.text.slice(0, 40))}${ansObj.text.length > 40 ? '…' : ''}</span>` : '';

    if (isReview) {
      const isCorrect = review?.isCorrect;
      const expl = review?.explanation ? `<div class="match-feedback q-explanation">${escHtmlNl(review.explanation)}</div>` : '';
      return `<div class="match-question-row" id="q${qNum}" data-qnum="${qNum}">
        <div class="match-q-left">
          <span class="match-q-num">${qNum}</span>
          <span class="match-q-text">${escHtml(q.questionText || '')}</span>
        </div>
        <div class="match-q-right">
          <span class="match-answer-badge ${isCorrect ? 'match-ans-correct' : 'match-ans-wrong'}">${escHtml(ans || '–')}</span>
          ${!isCorrect ? `<span class="match-correct-ans">✓ ${escHtml(review?.correctAnswer || '')}</span>` : ''}
        </div>${expl}
      </div>`;
    }
    return `<div class="match-question-row" id="q${qNum}" data-qnum="${qNum}">
      <div class="match-q-left">
        <span class="match-q-num">${qNum}</span>
        <span class="match-q-text">${escHtml(q.questionText || '')}</span>
      </div>
      <div class="drop-zone rq-heading-drop${ans ? ' filled' : ''}"
           data-qnum="${qNum}" data-groupid="${groupId}"
           ondragover="event.preventDefault()"
           ondrop="dropMH(event,${qNum},'${groupId}')">
        ${ans ? `${displayText}<span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')">✕</span>` : 'Kéo tiêu đề vào đây'}
      </div>
    </div>`;
  }).join('');

  return `<div class="rq-mh-group">
    <div class="rq-chip-bank" id="${groupId}-bank">${chipsHtml}</div>
    <div class="rq-mh-questions">${qRowsHtml}</div>
  </div>`;
}

/* ── SUMMARY COMPLETION ───────────────────────────────────────────── */
function renderSummaryCompletionGroup(group, isReview, reviewMap) {
  const { summaryConfig = {}, questions = [] } = group;
  const { text = '', wordBank = [] } = summaryConfig;
  if (!wordBank.length) return '<div class="form-hint">Chưa có word bank.</div>';

  const groupId = 'scg-' + questions.map(q => q.questionNumber).join('-');
  const qMap = {};
  questions.forEach(q => { qMap[q.questionNumber] = q; });

  // Word bank chips (store the actual word as value)
  const chipsHtml = wordBank.map(w => {
    const word = w.word || '';
    const isUsed = !isReview && questions.some(q => state.answers[q.questionNumber] === word);
    return `<span class="drag-chip sc-chip${isUsed ? ' used' : ''}"
      data-value="${escHtml(word)}" data-groupid="${groupId}"
      draggable="${isReview ? 'false' : 'true'}"
      ondragstart="dragStart(event,'${escH(word)}')"
      onclick="clickSCChip('${escH(word)}','${groupId}')">
      <i class="fas fa-grip-vertical" style="color:#c4b5fd;font-size:10px;flex-shrink:0"></i><span><strong>${escHtml(w.letter || '')}</strong>. ${escHtml(word)}</span>
    </span>`;
  }).join('');

  // Replace __Qn__ in summary text with drop zones (or review spans)
  const summaryHtml = text.replace(/__Q(\d+)__/g, (_, numStr) => {
    const qNum = parseInt(numStr);
    const q = qMap[qNum];
    if (!q) return `[Q${qNum}]`;
    if (isReview) {
      const review = reviewMap[qNum];
      const rvUA = review?.userAnswer || '';
      const cls = review?.isCorrect ? 'rq-ans-ok' : rvUA ? 'rq-ans-wrong' : 'rq-ans-skip';
      const hint = !review?.isCorrect ? `<span class="rq-ans-correct">(✓${escHtml(review?.correctAnswer || '')})</span>` : '';
      return `<span class="rq-inline-wrap rq-inline-wrap--review" id="sc-q${qNum}" data-qnum="${qNum}"><span class="rq-q-badge">${qNum}</span><span class="rq-inline-ans ${cls}">${escHtml(rvUA || '–')}</span>${hint}</span>`;
    }
    const ans = state.answers[qNum] || '';
    return `<span class="rq-inline-wrap"><span class="rq-q-badge">${qNum}</span><span class="drop-zone sc-drop${ans ? ' filled' : ''}" data-qnum="${qNum}" data-groupid="${groupId}" ondragover="event.preventDefault();this.classList.add('dragover')" ondragleave="this.classList.remove('dragover')" ondrop="dropSC(event,${qNum},'${groupId}')">${ans ? `${escHtml(ans)}<span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>` : 'Thả vào'}</span></span>`;
  });

  // Explanation blocks (below summary text, one per question that has explanation)
  const explHtml = isReview
    ? questions
        .filter(q => reviewMap[q.questionNumber]?.explanation)
        .map(q => {
          const r = reviewMap[q.questionNumber];
          return `<div class="q-explanation"><span class="q-badge">${q.questionNumber}</span> <strong>Giải thích:</strong> ${escHtmlNl(r.explanation)}</div>`;
        })
        .join('')
    : '';

  return `<div class="rq-summary-group">
    <div class="rq-summary-text">${summaryHtml}${explHtml}</div>
    <div class="rq-sc-bank" id="${groupId}-bank">
      <div class="rq-sc-bank-header">
        <span class="rq-sc-bank-title">KÉO TỪ VÀO CÂU HỎI</span>
        <span class="rq-sc-bank-count">${wordBank.length} từ gợi ý</span>
      </div>
      <div class="rq-sc-bank-chips">${chipsHtml}</div>
    </div>
  </div>`;
}


/* ── SINGLE QUESTION (plain / map inner) ──────────────────────────── */
function renderSingleQuestion(q, isReview, reviewMap) {
  const { questionNumber: qNum, type, questionText, options = [], wordBank = [] } = q;
  const review = reviewMap[qNum];

  let inputHtml = '';

  if (type === 'true-false-ng') {
    inputHtml = renderTFNG(qNum, isReview, review, ['TRUE', 'FALSE', 'NOT GIVEN']);
  } else if (type === 'yes-no-ng') {
    inputHtml = renderTFNG(qNum, isReview, review, ['YES', 'NO', 'NOT GIVEN']);
  } else if (type === 'multiple-choice') {
    inputHtml = renderMC(qNum, options, isReview, review);
  } else if (type === 'multi-answer-group') {
    // fallback: nếu không được cluster từ renderPlainGroup, render riêng lẻ như 1-question cluster
    return renderMultiAnswerCluster([q], isReview, reviewMap);
  } else if (type === 'checkbox') {
    inputHtml = renderCheckbox(q, isReview, review);
  } else if (type === 'fill-blank' || type === 'sentence-completion' || type === 'map-labelling' || type === 'matching-headings' || type === 'matching-info') {
    if (wordBank?.length) {
      inputHtml = renderWordBank(qNum, wordBank, isReview, review);
    } else {
      inputHtml = renderFillBlank(qNum, isReview, review);
    }
  } else {
    inputHtml = renderFillBlank(qNum, isReview, review);
  }

  // Individual map image (map-labelling with per-question image)
  const imgHtml = (type === 'map-labelling' && q.imageUrl)
    ? `<div class="map-img-wrap"><img class="map-img" src="${escHtml(q.imageUrl)}" loading="lazy" /></div>` : '';

  const _ua = review?.userAnswer || '';
  const reviewFeedback = isReview && review
    ? `<div class="q-correct-ans ${review.isCorrect ? 'right' : _ua ? 'wrong' : 'skip'}">
        ${review.isCorrect ? '✓ Đúng'
          : (_ua ? '✗ Sai' : '⊘ Bỏ qua') + (review.correctAnswer ? ` — Đáp án: <strong>${escHtml(review.correctAnswer)}</strong>` : '')}
       </div>
       ${review.explanation ? `<div class="q-explanation"><strong>Giải thích:</strong> ${escHtmlNl(review.explanation)}</div>` : ''}` : '';

  return `<div class="question-item" id="q${qNum}" data-qnum="${qNum}">
    <div class="q-num-label"><span class="q-badge">${qNum}</span></div>
    <div class="q-text">${escHtml(questionText || '')}</div>
    ${imgHtml}
    ${inputHtml}
    ${reviewFeedback}
  </div>`;
}

/* ── True/False/NG  &  Yes/No/NG ─────────────────────────────────── */
function renderTFNG(qNum, isReview, review, labels = ['TRUE', 'FALSE', 'NOT GIVEN']) {
  const chosen = review ? review.userAnswer?.toUpperCase() : (state.answers[qNum] || '');
  if (isReview) {
    // a key may list accepted alternatives ("C / A"), same as the graders
    const okSet = (review?.correctAnswer || '').toUpperCase().split(/\s*\/\s*/);
    return `<div class="tfng-opts">${labels.map(l => {
      let cls = '';
      if (okSet.includes(l)) cls = 'correct-ans';
      else if (l === chosen) cls = 'wrong-ans';
      return `<div class="tfng-opt ${cls}">${l}</div>`;
    }).join('')}</div>`;
  }
  return `<div class="tfng-opts">${labels.map(l =>
    `<div class="tfng-opt ${chosen === l ? 'selected' : ''}"
          onclick="pickTFNG(${qNum},'${l}',this)">${l}</div>`
  ).join('')}</div>`;
}

/* ── Multiple Choice ──────────────────────────────────────────────── */
function renderMC(qNum, options, isReview, review) {
  const chosen = review ? review.userAnswer : (state.answers[qNum] || '');
  if (isReview) {
    const okSet = (review?.correctAnswer || '').toUpperCase().split(/\s*\/\s*/);
    return `<div class="q-options">${options.map((opt, i) => {
      const l = String.fromCharCode(65 + i);
      let cls = '';
      if (okSet.includes(l)) cls = 'correct-ans';
      else if (l === chosen) cls = 'wrong-ans';
      return `<label class="radio-opt ${cls}">
        <span class="radio-dot"></span>
        <span class="radio-letter">${l}.</span>
        ${escHtml(opt)}
      </label>`;
    }).join('')}</div>`;
  }
  return `<div class="q-options">${options.map((opt, i) => {
    const l = String.fromCharCode(65 + i);
    return `<label class="radio-opt ${chosen === l ? 'selected' : ''}"
                   onclick="pickMC(${qNum},'${l}',this)">
      <span class="radio-dot"></span>
      <span class="radio-letter">${l}.</span>
      ${escHtml(opt)}
    </label>`;
  }).join('')}</div>`;
}

/* ── Checkbox ─────────────────────────────────────────────────────── */
function renderCheckbox(q, isReview, review) {
  const { questionNumber: qNum, options = [], checkboxCount = 2 } = q;
  const rawAns = review ? review.userAnswer : (state.answers[qNum] || '');
  let chosen = [];
  try { chosen = JSON.parse(rawAns); } catch { if (rawAns) chosen = [rawAns]; }
  const correctArr = (() => { try { return JSON.parse(review?.correctAnswer || '[]'); } catch { return []; } })();
  const hint = !isReview ? `<div class="checkbox-hint">Chọn ${checkboxCount} đáp án</div>` : '';
  return `${hint}<div class="checkbox-opts">${options.map((opt, i) => {
    const l = String.fromCharCode(65 + i);
    const sel = chosen.includes(l);
    let cls = sel ? 'selected' : '';
    if (isReview) {
      if (correctArr.includes(l)) cls = 'correct-ans';
      else if (sel) cls = 'wrong-ans';
    }
    return `<label class="checkbox-opt ${cls}" onclick="${isReview ? '' : `toggleCheckbox(${qNum},'${l}',${checkboxCount},this)`}">
      <span class="check-box"></span>
      <span class="cb-letter">${l}.</span>
      ${escHtml(opt)}
    </label>`;
  }).join('')}</div>`;
}

/* ── Fill Blank ───────────────────────────────────────────────────── */
function renderFillBlank(qNum, isReview, review) {
  if (isReview) {
    const ua = review?.userAnswer || '';
    const cls = review?.isCorrect ? 'correct' : ua ? 'incorrect' : 'skipped';
    return `<input class="fill-input ${cls}" value="${escHtml(ua)}" readonly />`;
  }
  const val = state.answers[qNum] || '';
  return `<input class="fill-input" data-qnum="${qNum}" value="${escHtml(val)}"
           oninput="setAnswer(${qNum},this.value)" placeholder="Nhập đáp án..." autocomplete="off" />`;
}

/* ── Word Bank / Drag-drop ────────────────────────────────────────── */
function renderWordBank(qNum, wordBank, isReview, review) {
  if (isReview) {
    const ua = review?.userAnswer || '';
    const cls = review?.isCorrect ? 'correct' : ua ? 'incorrect' : 'skipped';
    return `<input class="fill-input ${cls}" value="${escHtml(ua)}" readonly />`;
  }
  const current = state.answers[qNum] || '';
  const chips = wordBank.map(w =>
    `<span class="word-chip ${current === w ? 'used' : ''}"
           draggable="true"
           ondragstart="dragStart(event,'${escH(w)}')"
           onclick="clickChip(${qNum},'${escH(w)}')">${escHtml(w)}</span>`
  ).join('');
  const dzContent = current
    ? `${escHtml(current)}<span class="clear-drop" onclick="clearDrop(${qNum})">✕</span>`
    : 'Kéo hoặc click';
  return `<div class="word-bank">${chips}</div>
    <div class="drop-zone ${current ? 'filled' : ''}"
         data-qnum="${qNum}"
         ondragover="event.preventDefault()"
         ondrop="dropWord(event,${qNum})">${dzContent}</div>`;
}

/* ── PLACEHOLDERS in table/note/bullet cells ──────────────────────── */
function resolvePlaceholders(text, qMap, isReview, reviewMap) {
  const sortedQNums = Object.keys(qMap).map(Number).sort((a, b) => a - b);
  return text.replace(/__Q(\d+)__/g, (_, numStr) => {
    const idx = parseInt(numStr);
    // Exact match first; fall back to 1-based position within group (admin convenience)
    let q = qMap[idx];
    if (!q && idx >= 1 && idx <= sortedQNums.length) {
      q = qMap[sortedQNums[idx - 1]];
    }
    if (!q) return `[Q${idx}]`;
    const qNum = q.questionNumber;

    if (isReview) {
      const review = reviewMap[qNum];
      const userAns = review?.userAnswer || '';
      const isCorrect = review?.isCorrect;
      const cls = isCorrect ? 'rq-ans-ok' : userAns ? 'rq-ans-wrong' : 'rq-ans-skip';
      const correctHint = !isCorrect && review?.correctAnswer
        ? `<span class="rq-ans-correct">(✓ ${escHtml(review.correctAnswer)})</span>` : '';
      const expl = review?.explanation
        ? `<span class="rq-inline-expl"><strong>Giải thích:</strong> ${escHtmlNl(review.explanation)}</span>` : '';
      return `<span class="rq-inline-wrap rq-inline-wrap--review" id="q${qNum}" data-qnum="${qNum}">
    <span class="rq-q-badge">${qNum}</span>
    <span class="rq-inline-ans ${cls}">${escHtml(userAns || '–')}</span>
    ${correctHint}${expl}
  </span>`;
    }
    const val = state.answers[qNum] || '';
    return `<span class="rq-inline-wrap" id="q${qNum}" data-qnum="${qNum}">
      <span class="rq-q-badge">${qNum}</span>
      <input class="rq-inline-input" data-qnum="${qNum}" value="${escHtml(val)}"
             oninput="setAnswer(${qNum},this.value)" placeholder="Q${qNum}" />
    </span>`;
  });
}

/* ══════════════════════════════════════════════════════════════════════
   ANSWER SETTERS
══════════════════════════════════════════════════════════════════════ */
function setAnswer(qNum, val) {
  state.answers[qNum] = val;
  updateQNavBtn(qNum);
  saveExamToStorage();
}

function pickTFNG(qNum, val, el) {
  state.answers[qNum] = val;
  el.closest('.tfng-opts').querySelectorAll('.tfng-opt').forEach(o => o.classList.remove('selected'));
  el.classList.add('selected');
  updateQNavBtn(qNum);
  saveExamToStorage();
}

function pickMC(qNum, val, el) {
  state.answers[qNum] = val;
  el.closest('.q-options').querySelectorAll('.radio-opt').forEach(o => o.classList.remove('selected'));
  el.classList.add('selected');
  updateQNavBtn(qNum);
  saveExamToStorage();
}

function toggleCheckbox(qNum, letter, maxCount, el) {
  let arr = [];
  try { arr = JSON.parse(state.answers[qNum] || '[]'); } catch { arr = []; }
  if (arr.includes(letter)) {
    arr = arr.filter(l => l !== letter);
    el.classList.remove('selected');
  } else {
    if (arr.length >= maxCount) return;
    arr.push(letter);
    el.classList.add('selected');
  }
  state.answers[qNum] = JSON.stringify(arr);
  updateQNavBtn(qNum);
  saveExamToStorage();
}

function toggleMultiAnswer(firstNum, letter, maxCount, lastNum) {
  let arr = [];
  try { arr = JSON.parse(state.answers[firstNum] || '[]'); } catch { }
  if (arr.includes(letter)) {
    arr = arr.filter(v => v !== letter);
  } else {
    if (arr.length >= maxCount) return;
    arr.push(letter);
  }
  arr.sort();
  const val = JSON.stringify(arr);
  for (let n = firstNum; n <= lastNum; n++) { state.answers[n] = val; updateQNavBtn(n); }
  document.querySelectorAll(`[data-cluster="${firstNum}"]`).forEach(o =>
    o.classList.toggle('selected', arr.includes(o.dataset.value))
  );
  if (_practiceMode) {
    savePracticeToStorage();
    setTimeout(_updatePracticeProgress, 40);
  } else {
    saveExamToStorage();
  }
}

function pickMatchAnswer(qNum, val) {
  state.answers[qNum] = val;
  updateQNavBtn(qNum);
  // Enforce reuse restriction if enabled
  const sel = document.querySelector(`.match-select[data-qnum="${qNum}"]`);
  if (sel && sel.dataset.reuse === '0') _refreshMatchingSelects(sel.dataset.groupid);
  saveExamToStorage();
}

/* Refresh disabled state of options in a matching-options group (reuse=false) */
function _refreshMatchingSelects(groupId) {
  const usedVals = new Set();
  document.querySelectorAll(`.match-select[data-groupid="${groupId}"]`).forEach(s => {
    const ans = state.answers[parseInt(s.dataset.qnum)];
    if (ans) usedVals.add(ans);
  });
  document.querySelectorAll(`.match-select[data-groupid="${groupId}"]`).forEach(s => {
    const ownAns = state.answers[parseInt(s.dataset.qnum)] || '';
    Array.from(s.options).forEach(opt => {
      if (!opt.value) return;
      opt.disabled = usedVals.has(opt.value) && opt.value !== ownAns;
    });
  });
}

/* ── Drag & drop ──────────────────────────────────────────────────── */
let _dragWord = '';
function dragStart(e, word) { _dragWord = word; e.dataTransfer.effectAllowed = 'copy'; }
function dropWord(e, qNum) {
  e.preventDefault();
  const word = _dragWord;
  if (!word) return;
  setAnswer(qNum, word);
  refreshWordBankZone(qNum, word);
}
function clickChip(qNum, word) {
  setAnswer(qNum, word);
  refreshWordBankZone(qNum, word);
}
function clearDrop(qNum) {
  const word = state.answers[qNum] || '';
  delete state.answers[qNum];
  const passage = state.passages[state.currentPassageIdx];
  const allQ = getAllQuestionsFromPassage(passage);
  const q = allQ.find(x => x.questionNumber === qNum);
  if (q) {
    const dz = document.querySelector(`.drop-zone[data-qnum="${qNum}"]`);
    if (dz) { dz.classList.remove('filled'); dz.innerHTML = 'Kéo hoặc click'; }
    if (word) {
      document.querySelectorAll('.word-chip').forEach(c => {
        if (c.textContent.trim() === word.trim()) c.classList.remove('used');
      });
    }
  }
  updateQNavBtn(qNum);
  saveExamToStorage();
}
function refreshWordBankZone(qNum, word) {
  const dz = document.querySelector(`.drop-zone[data-qnum="${qNum}"]`);
  if (dz) {
    dz.classList.add('filled');
    dz.innerHTML = `${escHtml(word)}<span class="clear-drop" onclick="clearDrop(${qNum})">✕</span>`;
  }
  updateQNavBtn(qNum);
}
function initDropZones() {
  document.querySelectorAll('.drop-zone').forEach(dz => {
    // Skip new-style zones (MH, MO, SC, endings) – they manage their own ondrop inline
    if (dz.hasAttribute('ondrop')) return;
    dz.addEventListener('dragover', e => e.preventDefault());
    dz.addEventListener('drop', e => {
      e.preventDefault();
      const qNum = parseInt(dz.dataset.qnum);
      if (_dragWord) { setAnswer(qNum, _dragWord); refreshWordBankZone(qNum, _dragWord); }
    });
  });
}

/* ── Generic clear for drag-drop group types ──────────────────────── */
function clearDragDrop(qNum, groupId) {
  delete state.answers[qNum];
  const dz = document.querySelector(`.drop-zone[data-qnum="${qNum}"]`);
  if (dz) {
    dz.classList.remove('filled', 'dragover');
    dz.innerHTML = dz.classList.contains('rq-heading-drop') ? 'Kéo tiêu đề vào đây'
      : dz.classList.contains('sc-drop') ? 'Thả vào'
        : dz.classList.contains('rq-mo-drop') ? 'Kéo chữ cái vào đây'
          : 'Thả vào đây';
  }
  _refreshGroupChips(groupId);
  updateQNavBtn(qNum);
  saveExamToStorage();
}

// Re-mark chips used/unused based on current answers for a group
function _refreshGroupChips(groupId) {
  const usedVals = new Set();
  document.querySelectorAll(`.drop-zone[data-groupid="${groupId}"]`).forEach(dz => {
    const ans = state.answers[parseInt(dz.dataset.qnum)];
    if (ans) usedVals.add(ans);
  });
  document.querySelectorAll(`[data-groupid="${groupId}"].drag-chip`).forEach(chip => {
    const isUsed = chip.dataset.reuse === '1' ? false : usedVals.has(chip.dataset.value);
    chip.classList.toggle('used', isUsed);
  });
}

/* ── MATCHING OPTIONS drag-drop ───────────────────────────────────── */
function dropMO(e, qNum, groupId) {
  e.preventDefault();
  if (!_dragWord) return;
  setAnswer(qNum, _dragWord);
  _refreshMOZone(qNum, groupId);
  _refreshGroupChips(groupId);
}
function clickMOChip(letter, groupId) {
  // Place chip into first empty drop zone; if all filled, place into last one
  const emptyDz = document.querySelector(`.rq-mo-drop[data-groupid="${groupId}"]:not(.filled)`);
  if (!emptyDz) return;
  const qNum = parseInt(emptyDz.dataset.qnum);
  _dragWord = letter;
  setAnswer(qNum, letter);
  _refreshMOZone(qNum, groupId);
  _refreshGroupChips(groupId);
}
function _refreshMOZone(qNum, groupId) {
  const dz = document.querySelector(`.rq-mo-drop[data-qnum="${qNum}"]`);
  if (!dz) return;
  const letter = state.answers[qNum] || '';
  const passage = state.passages[state.currentPassageIdx];
  if (!passage) return;
  const allGroups = getAllGroupsFromPassage(passage);
  let desc = '';
  for (const g of allGroups) {
    if (g.groupType !== 'matching-options' && g.groupType !== 'sentence-endings') continue;
    // Match by groupId to avoid cross-group description contamination
    const gId = 'mog-' + (g.questions || []).map(q => q.questionNumber).join('-');
    if (gId !== groupId) continue;
    if (g.groupType === 'sentence-endings' && g.endingsConfig?.endings?.length) {
      desc = g.endingsConfig.endings.find(e => e.letter === letter)?.text || '';
    } else {
      const idx = letter.charCodeAt(0) - 65;
      desc = (g.matchingOptions || [])[idx] || '';
    }
    break;
  }
  const short = desc.length > 30 ? desc.slice(0, 30) + '…' : desc;
  dz.classList.add('filled');
  dz.innerHTML = `<span><strong>${escHtml(letter)}</strong>${short && short.length > 1 ? '. ' + escHtml(short) : ''}</span><span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')">✕</span>`;
  updateQNavBtn(qNum);
}

/* ── MATCHING HEADINGS drag-drop ──────────────────────────────────── */
function dropMH(e, qNum, groupId) {
  e.preventDefault();
  if (!_dragWord) return;
  setAnswer(qNum, _dragWord);
  _refreshMHZone(qNum, groupId);
  _refreshGroupChips(groupId);
}
function clickMHChip(numeral, groupId) {
  const emptyDz = document.querySelector(`.rq-heading-drop[data-groupid="${groupId}"]:not(.filled)`);
  if (!emptyDz) return;
  const qNum = parseInt(emptyDz.dataset.qnum);
  _dragWord = numeral;
  setAnswer(qNum, numeral);
  _refreshMHZone(qNum, groupId);
  _refreshGroupChips(groupId);
}
function _refreshMHZone(qNum, groupId) {
  const passage = state.passages[state.currentPassageIdx];
  if (!passage) return;
  const allGroups = getAllGroupsFromPassage(passage);
  let headingText = '';
  for (const g of allGroups) {
    if (g.groupType === 'matching-headings') {
      const h = g.headingsConfig?.headings?.find(x => x.numeral === state.answers[qNum]);
      if (h) { headingText = h.text; break; }
    }
  }
  const dz = document.querySelector(`.rq-heading-drop[data-qnum="${qNum}"]`);
  if (!dz) return;
  const numeral = state.answers[qNum] || '';
  const short = headingText.length > 40 ? headingText.slice(0, 40) + '…' : headingText;
  dz.classList.add('filled');
  dz.innerHTML = `<span><em>${escHtml(numeral)}</em>${short ? '. ' + escHtml(short) : ''}</span><span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')">✕</span>`;
  updateQNavBtn(qNum);
}

/* ── SUMMARY COMPLETION drag-drop ─────────────────────────────────── */
function dropSC(e, qNum, groupId) {
  e.preventDefault();
  if (!_dragWord) return;
  setAnswer(qNum, _dragWord);
  _refreshSCZone(qNum, groupId);
  _refreshGroupChips(groupId);
}
function clickSCChip(word, groupId) {
  const emptyDz = document.querySelector(`.sc-drop[data-groupid="${groupId}"]:not(.filled)`);
  if (!emptyDz) return;
  const qNum = parseInt(emptyDz.dataset.qnum);
  _dragWord = word;
  setAnswer(qNum, word);
  _refreshSCZone(qNum, groupId);
  _refreshGroupChips(groupId);
}
function _refreshSCZone(qNum, groupId) {
  const dz = document.querySelector(`.sc-drop[data-qnum="${qNum}"]`);
  if (!dz) return;
  const word = state.answers[qNum] || '';
  dz.classList.remove('dragover');
  dz.classList.add('filled');
  dz.innerHTML = `${escHtml(word)}<span class="clear-drop" onclick="clearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>`;
  updateQNavBtn(qNum);
}


/* ── Restore saved answers back into DOM after re-render ──────────── */
function restoreAnswers(isReview) {
  if (isReview) return;
  const groupIdsRefreshed = new Set();
  Object.entries(state.answers).forEach(([qNumStr, val]) => {
    if (!val) return;
    const qNum = parseInt(qNumStr);

    // 1. Text inputs / textareas
    const inp = document.querySelector(`input[data-qnum="${qNum}"], textarea[data-qnum="${qNum}"]`);
    if (inp) { inp.value = val; return; }

    // 2. Radio / TFNG / Checkbox inside question container
    const container = document.getElementById(`q${qNum}`);
    if (container) {
      const radios = container.querySelectorAll('.radio-opt');
      if (radios.length) {
        radios.forEach(o => {
          const letter = (o.querySelector('.radio-letter')?.textContent || '').trim().replace('.', '');
          o.classList.toggle('selected', letter === val);
        });
        return;
      }
      const tfng = container.querySelectorAll('.tfng-opt');
      if (tfng.length) {
        const normVal = val.toUpperCase();
        tfng.forEach(o => o.classList.toggle('selected', o.textContent.trim().toUpperCase() === normVal));
        return;
      }
      const cbs = container.querySelectorAll('.checkbox-opt');
      if (cbs.length) {
        let arr = []; try { arr = JSON.parse(val); } catch {}
        cbs.forEach(o => {
          const letter = (o.querySelector('.cb-letter')?.textContent || '').trim().replace('.', '');
          o.classList.toggle('selected', arr.includes(letter));
        });
        return;
      }
    }

    // 3. Multi-answer-group cluster (options have data-cluster="firstNum")
    const clusterOpts = document.querySelectorAll(`[data-cluster="${qNum}"]`);
    if (clusterOpts.length) {
      let arr = []; try { arr = JSON.parse(val); } catch {}
      clusterOpts.forEach(o => o.classList.toggle('selected', arr.includes(o.dataset.value)));
      return;
    }

    // 4. Matching-options drop zone
    const moDz = document.querySelector(`.rq-mo-drop[data-qnum="${qNum}"]`);
    if (moDz) {
      const groupId = moDz.dataset.groupid;
      _refreshMOZone(qNum, groupId);
      if (!groupIdsRefreshed.has(groupId)) { groupIdsRefreshed.add(groupId); _refreshGroupChips(groupId); }
      return;
    }

    // 4. Matching-headings drop zone
    const mhDz = document.querySelector(`.rq-heading-drop[data-qnum="${qNum}"]`);
    if (mhDz) {
      const groupId = mhDz.dataset.groupid;
      _refreshMHZone(qNum, groupId);
      if (!groupIdsRefreshed.has(groupId)) { groupIdsRefreshed.add(groupId); _refreshGroupChips(groupId); }
      return;
    }

    // 5. Summary-completion drop zone
    const scDz = document.querySelector(`.sc-drop[data-qnum="${qNum}"]`);
    if (scDz) {
      const groupId = scDz.dataset.groupid;
      _refreshSCZone(qNum, groupId);
      if (!groupIdsRefreshed.has(groupId)) { groupIdsRefreshed.add(groupId); _refreshGroupChips(groupId); }
      return;
    }

    // 6. Generic word-bank drop zone
    const wbDz = document.querySelector(`.drop-zone[data-qnum="${qNum}"]`);
    if (wbDz) {
      wbDz.classList.add('filled');
      wbDz.innerHTML = `${escHtml(val)}<span class="clear-drop" onclick="clearDrop(${qNum})">✕</span>`;
      document.querySelectorAll('.word-chip').forEach(c =>
        c.classList.toggle('used', c.textContent.trim() === val));
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════
   QUESTION NAV FOOTER
══════════════════════════════════════════════════════════════════════ */
// Computer-delivered-IELTS footer (js/shared/cd-footer.js): one block per
// passage, the active one expanded into its question numbers. Buttons keep
// the qnav-N ids so updateQNavBtn() below still toggles them directly.
function buildQNavFooter() {
  const nav = document.getElementById('exam-cd-footer');
  if (!nav || !window.CDFooter) return;
  window.CDFooter.mount(nav, {
    parts: state.passages.map((p, i) => ({
      label: `Part ${i + 1}`,
      questions: getAllQuestionsFromPassage(p).map(q => q.questionNumber),
    })),
    activePart: state.currentPassageIdx,
    btnId: n => `qnav-${n}`,
    isAnswered: n => { const a = state.answers[n]; return a !== undefined && a !== '' && a !== '[]'; },
    onJump: n => { jumpToQuestion(n); _markCurrentQuestion(n); },
    onSubmit: confirmSubmit,
  });
  _wireCurrentQuestionTracking();
  updateProgressPill();
}

// The question the student is on gets the footer's "current" box and a
// soft row highlight, like the real test. Follows focus/clicks inside the
// questions column.
function _markCurrentQuestion(n) {
  document.querySelectorAll('#questions-inner .cd-current').forEach(el => el.classList.remove('cd-current'));
  const el = _findQuestionEl(n);
  if (el) el.classList.add('cd-current');
}
let _cdTrackingWired = false;
function _wireCurrentQuestionTracking() {
  if (_cdTrackingWired) return;
  const panel = document.getElementById('split-questions');
  if (!panel) return;
  _cdTrackingWired = true;
  const onTouch = e => {
    const host = e.target.closest('[data-qnum]');
    const n = host ? parseInt(host.dataset.qnum, 10) : NaN;
    if (!n || !window.CDFooter) return;
    window.CDFooter.setCurrent(n);
    _markCurrentQuestion(n);
  };
  panel.addEventListener('focusin', onTouch);
  panel.addEventListener('click', onTouch);
}

// "Part 2 / Read the text and answer questions 14–26" bar above the split.
function _renderCdPartHeader(idx) {
  const p = state.passages[idx];
  const t = document.getElementById('cd-part-title');
  const s = document.getElementById('cd-part-sub');
  if (!p || !t || !s) return;
  const nums = getAllQuestionsFromPassage(p).map(q => q.questionNumber);
  t.textContent = `Part ${idx + 1}`;
  s.textContent = nums.length
    ? `Read the text and answer questions ${Math.min(...nums)}–${Math.max(...nums)}`
    : 'Read the text and answer the questions';
}

function updateQNavFooter() {
  state.passages.forEach(p => {
    getAllQuestionsFromPassage(p).forEach(q => updateQNavBtn(q.questionNumber));
  });
}

function updateQNavBtn(qNum) {
  const btn = document.getElementById(`qnav-${qNum}`);
  if (!btn) return;
  const ans = state.answers[qNum];
  const answered = ans !== undefined && ans !== '' && ans !== '[]';
  btn.classList.toggle('answered', answered);
  updateProgressPill();
}

// Mirrors listening.html's updateFooter() pill logic — reading-v2.js never
// had this wired up, so the exam-progress-pill sat frozen at its "0/40"
// HTML placeholder no matter how many questions were answered.
function updateProgressPill() {
  const allQ = state.passages.flatMap(p => getAllQuestionsFromPassage(p));
  const total = allQ.length;
  const answered = allQ.filter(q => {
    const a = state.answers[q.questionNumber];
    return a !== undefined && a !== '' && a !== '[]';
  }).length;
  const progAns = document.getElementById('prog-answered');
  const progTot = document.getElementById('prog-total');
  if (progAns) progAns.textContent = answered;
  if (progTot) progTot.textContent = total;
  const pill = document.getElementById('exam-progress-pill');
  if (pill) {
    const pct = total > 0 ? (answered / total) * 100 : 0;
    if (pct === 100) { pill.style.background = '#ecfdf5'; pill.style.color = '#065f46'; pill.style.borderColor = '#6ee7b7'; }
    else if (pct > 50) { pill.style.background = '#fffbeb'; pill.style.color = '#92400e'; pill.style.borderColor = '#fde68a'; }
    else { pill.style.background = ''; pill.style.color = ''; pill.style.borderColor = ''; }
  }
  if (window.CDFooter && window.CDFooter.isMounted()) window.CDFooter.refresh(); // "x of 13" per part
}

/* Find a question element by number — works for both plain (id="qN") and cluster (id="qi-N") */
function _findQuestionEl(qNum) {
  return document.getElementById(`q${qNum}`)
    || document.getElementById(`qi-${qNum}`)
    || document.querySelector(`[data-cluster-start="${qNum}"]`)
    || document.querySelector(`[data-cluster-end="${qNum}"]`);
}

function jumpToQuestion(qNum) {
  // Find which passage contains this question
  let pIdx = state.currentPassageIdx;
  state.passages.forEach((p, i) => {
    if (getAllQuestionsFromPassage(p).some(q => q.questionNumber === qNum)) pIdx = i;
  });
  if (pIdx !== state.currentPassageIdx) switchPassage(pIdx);
  setTimeout(() => {
    const el = _findQuestionEl(qNum);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 100);
}

/* ══════════════════════════════════════════════════════════════════════
   TIMER
══════════════════════════════════════════════════════════════════════ */
function startTimer() {
  clearInterval(state.timer);
  updateTimerDisplay();
  state.timer = setInterval(() => {
    state.secondsLeft--;
    updateTimerDisplay();
    if (state.secondsLeft % 10 === 0) saveExamToStorage(); // save every 10s, not every second
    if (state.secondsLeft <= 0) {
      clearInterval(state.timer);
      submitExam();
    } else {
      const el = timerEl();
      if (el) {
        el.classList.toggle('danger', state.secondsLeft <= 300);
        el.classList.toggle('warn', state.secondsLeft > 300 && state.secondsLeft <= 600);
      }
    }
  }, 1000);
}
function timerEl() { return document.getElementById('exam-timer'); }
function updateTimerDisplay() {
  const s = state.secondsLeft;
  const h = String(Math.floor(s / 3600)).padStart(2, '0');
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  const el = document.getElementById('timer-display');
  if (el) el.textContent = `${h}:${m}:${sec}`;
  // Computer-delivered-test wording under the title: "57:12 remaining".
  const rem = document.getElementById('cd-remaining');
  if (rem) rem.textContent = `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${sec} remaining`;
}

/* ══════════════════════════════════════════════════════════════════════
   SUBMIT
══════════════════════════════════════════════════════════════════════ */
function confirmSubmit() {
  const allQ = state.passages.flatMap(p => getAllQuestionsFromPassage(p));
  const unanswered = allQ.filter(q => { const a = state.answers[q.questionNumber]; return !a || a === '' || a === '[]'; }).length;
  const warn = document.getElementById('submit-unanswered-warn');
  if (warn) warn.textContent = unanswered > 0 ? `⚠️ Còn ${unanswered} câu chưa trả lời.` : '';
  openModal('modal-submit');
}

// Full mock test only: the student clicked through the waiting screen shown
// after Reading was graded — start Writing now. Waits for the background
// advance('reading') first: navigating mid-request could abort it and open
// Writing while the run's progress cursor still says Reading. A failed
// advance has already navigated away itself (null nav) — don't follow it.
let _mockReadingAdvance = null;
function continueToWritingFromMock() {
  const btn = document.querySelector('#reading-done-overlay .mock-done-btn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang lưu kết quả…'; }
  Promise.resolve(_mockReadingAdvance).then(nav => {
    if (_mockReadingAdvance && !nav) return;
    window.onbeforeunload = null;
    location.href = window.MockTest.pageUrl('writing', window.MockTest.params().mockId);
  });
}

async function submitExam() {
  closeModal('modal-submit');
  clearInterval(state.timer);
  state.submitted = true;
  window.onbeforeunload = null;
  window.HighlightStore?.flush(); // don't leave the last highlights waiting on the debounce

  // Show loading overlay
  let overlay = document.getElementById('submit-loading-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'submit-loading-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;';
    overlay.innerHTML = '<div style="width:48px;height:48px;border:5px solid #fff;border-top-color:#3d8bff;border-radius:50%;animation:spin 1s linear infinite"></div><p style="color:#fff;font-size:16px;font-weight:600;margin:0">Đang nộp bài, vui lòng chờ…</p>';
    if (!document.getElementById('submit-spin-style')) {
      const s = document.createElement('style');
      s.id = 'submit-spin-style';
      s.textContent = '@keyframes spin{to{transform:rotate(360deg)}}';
      document.head.appendChild(s);
    }
    (document.fullscreenElement || document.body).appendChild(overlay);
  }
  overlay.style.display = 'flex';

  const hideOverlay = () => { overlay.style.display = 'none'; };

  const controller = new AbortController();
  const submitTimeout = setTimeout(() => controller.abort(), 30000);

  try {
    // skipAuthRedirect: a 401 here (session expired mid-exam) must not let
    // ApiClient hard-redirect to login right now — see the 401 branch below.
    const res = await apiFetch('/api/reading/submit', {
      method: 'POST',
      body: JSON.stringify({ attemptId: state.attemptId, answers: state.answers }),
      signal: controller.signal,
      skipAuthRedirect: true
    });
    clearTimeout(submitTimeout);
    hideOverlay();
    if (!res.success) { showVocabToast('Lỗi nộp bài: ' + res.message); return; }
    if (state.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
    clearExamStorage();
    _testsCache = null; // force a fresh /api/reading/tests fetch next time so the new lastAttempt badge isn't stale
    if (window.showBadgeUnlocked && res.result?.newlyUnlocked?.length) window.showBadgeUnlocked(res.result.newlyUnlocked);
    showResult(res.result);
  } catch (e) {
    clearTimeout(submitTimeout);
    hideOverlay();
    // A slow / timed-out request can still have completed server-side —
    // readingService.submitTest atomically claims the attempt, so a naive
    // retry just 404s ("không tìm thấy bài thi đang làm") and the student
    // is stuck on the error modal even though their bài was actually
    // graded. Try to recover the real result first (mirrors listening.html).
    if (state.attemptId) {
      try {
        const rec = await apiFetch(`/api/reading/attempt/${state.attemptId}/review`, { skipAuthRedirect: true });
        if (rec.success && rec.attempt && rec.attempt.bandScore != null) {
          clearExamStorage();
          _testsCache = null;
          showResult({
            attemptId:     state.attemptId,
            bandScore:     rec.attempt.bandScore,
            correctCount:  rec.attempt.correctCount,
            wrongCount:    rec.attempt.wrongCount,
            skippedCount:  rec.attempt.skippedCount,
            totalQuestions: rec.attempt.totalQuestions,
            parts:         rec.attempt.parts,
          });
          return;
        }
      } catch (_) { /* fall through to the error modal */ }
    }

    // BUG FIX (mirrors listening.html, reported 2026-09-11 for that page):
    // a 401 here means the session expired mid-exam. Without skipAuthRedirect
    // above, ApiClient would already have force-navigated to login while, in
    // mock mode, js/shared/mock-test.js's proctor beforeunload listener was
    // still armed (stopProctor() only runs after a successful submit reaches
    // MockTest.advance()) — tripping the browser's native "Leave site?"
    // dialog and wiping the token before the student could do anything.
    // Disarm the proctor ourselves, explain plainly, and send them to log
    // back in on this same page — the local backup (never cleared) is still
    // here waiting, so checkResumeExam() offers it back to retry submit.
    if (e && e.status === 401) {
      if (window.MockTest && window.MockTest.stopProctor) window.MockTest.stopProctor();
      if (state.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
      (window.showToast || showVocabToast)('Phiên đăng nhập đã hết hạn — bài làm của bạn vẫn được lưu, hãy đăng nhập lại để nộp bài.', 'info', 6000);
      if (window.AuthService && window.AuthService.clearSession) window.AuthService.clearSession();
      state.submitted = false;
      const next = (window.AuthService && window.AuthService.buildLoginUrl)
        ? window.AuthService.buildLoginUrl(location.pathname + location.search)
        : ('/login.html?next=' + encodeURIComponent(location.pathname + location.search));
      location.href = next;
      return;
    }

    openSubmitErrorModal();
  }
}

function openSubmitErrorModal() {
  let m = document.getElementById('modal-submit-error');
  if (!m) {
    m = document.createElement('div');
    m.id = 'modal-submit-error';
    m.className = 'modal-overlay';
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = `
      <div class="rd-error-modal-box">
        <div style="font-size:40px;margin-bottom:12px">⚠️</div>
        <h3 class="rd-error-modal-title">Kết nối bị gián đoạn</h3>
        <p class="rd-error-modal-desc">
          Bài thi có thể đã được lưu trên server.<br>Kiểm tra lịch sử để xem kết quả.
        </p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
          <button onclick="showHistoryModal();document.getElementById('modal-submit-error').remove()"
            class="btn-primary">
            Xem lịch sử
          </button>
          <button onclick="document.getElementById('modal-submit-error').remove();state.submitted=false;submitExam()"
            class="rd-error-modal-retry">
            Nộp lại
          </button>
        </div>
      </div>`;
    (document.fullscreenElement || document.body).appendChild(m);
  }
  m.style.display = 'flex';
}

// Shared band→result-image mapping (also used on the review screen so the
// same funny/celebratory picture that appears right after submitting still
// shows up when reopening the review later, e.g. via "Xem lại kết quả").
function resultImgSrcForBand(band) {
  return band >= 7.5 ? (window.memeSrc || String)('img/above7.5.jpg')
       : band >= 6.0 ? (window.memeSrc || String)('img/band_6_7.jpg')
       : band >= 5.0 ? (window.memeSrc || String)('img/listening_readingbelow60%25.jpg')
       : band >= 4.0 ? (window.memeSrc || String)('img/listening_readingbelow50%25.jpg')
       : band >= 2.0 ? (window.memeSrc || String)('img/listening_readingbelow40%25.jpg')
       : band >= 1.0 ? (window.memeSrc || String)('img/listening_readingbelow30%25.jpg')
       :                (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');
}

function showResult(r) {
  document.getElementById('result-band').textContent = r.bandScore?.toFixed(1) || '–';
  document.getElementById('result-total').textContent = `${r.correctCount}/${r.totalQuestions} câu đúng`
    + (r.parts && r.parts.length ? ` · Passage ${r.parts.join(', ')} (band quy đổi theo 40 câu)` : '');
  document.getElementById('r-correct').textContent = r.correctCount;
  document.getElementById('r-wrong').textContent = r.wrongCount;
  document.getElementById('r-skip').textContent = r.skippedCount;
  document.getElementById('result-band').dataset.attemptId = r.attemptId;

  const band = r.bandScore || 0;

  // Result image (full reading test only — passage practice uses inline rd-result-bar)
  const imgEl = document.getElementById('result-img');
  if (imgEl) { imgEl.src = resultImgSrcForBand(band); imgEl.style.display = ''; }

  // Motivational message (funny/sarcastic for very low scores)
  const isLow = band < 5.0;
  const msgEl = document.getElementById('result-msg');
  if (msgEl) {
    if (isLow) {
      const funnyMsgs = [
        'Band dưới 5 rồi... thôi không nói gì thêm 😶 Cày từ vựng đi bạn ơi, mỗi ngày 10 từ là lên điểm liền!',
        'Não đang offline hả bạn? 🧠💤 Log in lại rồi luyện đọc thêm mỗi ngày đi nào!',
        'Band này mà đi thi thật thì... 😅 Nhưng không sao, ôn thêm một thời gian rồi quay lại chinh phục thôi!',
        'Điểm này thấp hơn cả nhiệt độ điều hòa 🥶 Nhưng ai cũng phải bắt đầu từ đâu đó — cứ cày là lên!',
      ];
      msgEl.textContent = funnyMsgs[Math.floor(Math.random() * funnyMsgs.length)];
    } else {
      const highMsgs = [
        'Band 7+ rồi nè! Chắc coi phim Mỹ không cần phụ đề nữa 😎🔥',
        'Ôi giỏi dữ vậy! Band 7+ thì đi dạy lại đi chứ còn ngồi luyện làm gì nữa 😏',
      ];
      msgEl.textContent = band >= 7.0
        ? highMsgs[Math.floor(Math.random() * highMsgs.length)]
        : band >= 6.0 ? 'Band 6+, ngon đó! Nhưng Band 7 mới đúng mục tiêu nha 👀 Cày thêm tí là lên liền!'
        : 'Band 5, chưa ổn lắm đâu bạn ơi 😬 Cày vocab + đọc thật nhiều là lên điểm ngay thôi!';
    }
  }
  // Lulu reads the message out in a speech bubble (js/shared/playful.js);
  // the plain paragraph stays as the fallback when the mascot isn't loaded.
  const luluEl = document.getElementById('result-lulu');
  if (luluEl && msgEl && window.Mascot && window.Mascot.react) {
    window.Mascot.react(luluEl, { band, text: msgEl.textContent, stacked: true });
    msgEl.hidden = true;
  }

  // Practice mode (full test or chosen passages): skip the result screen
  // and open the review straight away — the review header carries the
  // band + result image, and its ✕ still returns to this result screen.
  // Test Simulation keeps the exam-like result screen first.
  const directReview = !_mockMode && state.mode === 'practice' && !!r.attemptId;
  const openFirstScreen = () => {
    if (!directReview) { showScreen('result'); return; }
    // Keep the "Đang nộp bài…" overlay up while the review loads, so the
    // finished exam doesn't sit there looking editable.
    const ov = document.getElementById('submit-loading-overlay');
    if (ov) { document.body.appendChild(ov); ov.style.display = 'flex'; }
    loadReview(r.attemptId).then(ok => {
      if (ov) ov.style.display = 'none';
      if (!ok) showScreen('result');
    });
  };
  // screen-result is outside the fullscreen container (screen-exam), so exit fullscreen first
  if (document.fullscreenElement) {
    document.exitFullscreen().then(openFirstScreen).catch(openFirstScreen);
  } else {
    openFirstScreen();
  }

  // Full mock test: sitting 1 is Listening → Reading → Writing. Record
  // Reading in the background (advanceWithoutNav keeps advance()'s
  // 401/retry/pending-recovery handling, it just doesn't self-navigate) and
  // show a waiting screen so Writing's own 60-minute clock only starts once
  // the student clicks through — same as listening.html after Listening.
  if (_mockMode && window.MockTest && window.MockTest.active()) {
    _mockReadingAdvance = window.MockTest.advanceWithoutNav('reading', state.attemptId || r.attemptId);
    // Sitting 1 runs straight through: warn before closing/reloading the
    // tab on this screen. Armed only once Reading is recorded, so the
    // failure paths' own redirects (login / mock-test.html) aren't blocked.
    _mockReadingAdvance.then(nav => {
      if (nav) window.onbeforeunload = e => { e.preventDefault(); e.returnValue = ''; return 'Bạn chưa làm Writing — rời trang sẽ dừng bài thi thử.'; };
    });
    const ov = document.getElementById('reading-done-overlay');
    if (ov) { ov.hidden = false; document.body.appendChild(ov); }
    return;
  }

  if (window.showPostSubmitReminder) window.showPostSubmitReminder({ skill: 'reading', onReview: _rdOpenReviewOrJump });

  // Priority 2C — only fires for a session actually launched via the
  // Today's Learning popup's "Start" button (see learning-popups.js's
  // markStart/consumeStart); a student practicing normally never sees this.
  if (window.EWSLearning && window.EWSLearning.consumeStart('reading')) {
    const attemptId = r.attemptId;
    window.EWSLearning.showReviewPopup('reading', {
      emoji: band >= 6.5 ? '🎉' : '📊',
      scoreLabel: `${r.correctCount}/${r.totalQuestions} câu đúng`,
      subLabel: r.bandScore != null ? `Band ${r.bandScore.toFixed(1)}` : '',
      nextAction: r.wrongCount > 0 ? 'Xem lại các câu sai và lưu từ vựng hữu ích.' : 'Kết quả tốt — giữ vững nhé!',
      onReview: attemptId ? _rdOpenReviewOrJump : null,
    });
  }
}

function goToReview() {
  const aid = document.getElementById('result-band').dataset.attemptId;
  if (aid) loadReview(aid);
}

// "Xem lại" buttons on the post-submit popups: open the review, or — when
// it is already showing (Practice mode lands there directly) — jump to the
// first question answered wrong or skipped.
function _rdOpenReviewOrJump() {
  const aid = document.getElementById('result-band').dataset.attemptId;
  const data = state.reviewData;
  const onReview = state.isReview && !!document.getElementById('screen-review')?.classList.contains('active');
  if (!onReview || !data || String(data.attempt?._id) !== String(aid)) { goToReview(); return; }
  const firstWrong = Object.keys(data.reviewMap).map(Number).sort((a, b) => a - b)
    .find(n => !data.reviewMap[n].isCorrect);
  if (firstWrong != null) jumpToReviewQuestion(firstWrong);
}

/* ══════════════════════════════════════════════════════════════════════
   SCREEN 5 – REVIEW
══════════════════════════════════════════════════════════════════════ */
// Resolves true once the review is on screen, false if it failed to load.
async function loadReview(attemptId) {
  try {
    const res = await apiFetch(`/api/reading/attempt/${attemptId}/review`);
    if (!res.success) { showVocabToast('Không tải được bài review'); return false; }
    // Push URL để có thể bookmark/share link review
    if (!location.search.includes(`review=${attemptId}`)) {
      history.pushState({ screen: 'review', reviewId: attemptId }, '', `?review=${attemptId}`);
    }
    renderReview(res.attempt, res.answerKeyWithheld);
    return true;
  } catch (e) { showVocabToast('Lỗi tải bài review. Thử lại sau.'); return false; }
}

// Shown at the top of the review question list when the server withheld
// the answer key (correctAnswer + explanation) because the account no
// longer has full access. Scores / band / right-wrong are still shown.
function _reviewLockedNotice() {
  return `<div class="review-locked-notice" style="background:#fef3c7;border:1px solid #fcd34d;color:#92400e;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:13px;line-height:1.5">
    🔒 Bản dùng thử / Premium đã hết hạn — bạn vẫn xem được kết quả và câu đúng/sai, nhưng <strong>đáp án đúng và giải thích chi tiết</strong> chỉ dành cho tài khoản Premium.
  </div>`;
}

async function loadReviewByTest(testId) {
  // The card's own result (band · x/40) is its lastAttempt — the latest
  // WHOLE-test run. Open exactly that one: the newest history row for the
  // test can be a "Chọn phần làm" run, and history stops at 50 rows.
  const cardAttempt = allTests.find(t => String(t._id) === String(testId))?.lastAttempt;
  if (cardAttempt?._id) { loadReview(cardAttempt._id); return; }
  try {
    const histRes = await apiFetch('/api/reading/history');
    const attempts = histRes.history || [];
    const attempt = attempts.find(a => (a.testId?._id?.toString() === testId) || (a.testId === testId));
    if (attempt) loadReview(attempt._id);
    else showVocabToast('Không tìm thấy lịch sử làm bài', 'info');
  } catch { showVocabToast('Lỗi tải lịch sử'); }
}

// Mandatory Review System — after showing the normal review screen, fetch
// this attempt's guided-review doc (if any) and mount an inline "Review
// lỗi này" form (shared/review-inline.js) next to each wrong/skipped
// question's own already-visible answer/explanation. Runs regardless of
// review status (not just 'pending') so a student revisiting an already-
// completed review still sees their "✓ Đã review" badges. Silent on
// failure: the actual gate is enforced server-side regardless of whether
// this UI hook manages to show up.
let _mountInlineReviewsToken = 0;
async function _mountInlineReviews(attemptType, attemptId, allQuestions, containerId = 'review-questions-inner') {
  if (!window.ReviewInline) return;
  // Guards against opening review A, then quickly opening review B before
  // A's fetch resolves — same class of race as _rdGlobalSearchToken above.
  // Without it, A's response arriving after B's silently overwrites
  // state.inlineReviewCtx with A's mistake data while the DOM shows B.
  const token = ++_mountInlineReviewsToken;
  try {
    const res = await apiFetch(`/api/review/by-attempt/${attemptType}/${attemptId}`);
    if (token !== _mountInlineReviewsToken) return;
    const review = res.review;
    if (!review) { state.inlineReviewCtx = null; window.ReviewInline.setContext(null); return; }
    const qByNum = {};
    allQuestions.forEach(q => { qByNum[q.questionNumber] = q; });
    const mistakesByQNum = {};
    review.mistakes.forEach(m => { mistakesByQNum[m.questionNumber] = m; });
    // Stored on state so passage-tab switches can re-run the mount pass
    // against the already-fetched data (see switchReviewPassage's
    // cache-restore branch) without another round-trip.
    state.inlineReviewCtx = { reviewId: review._id, mistakesByQNum, qByNum, containerId };
    // Every passage's mistakes, not just the visible tab's — drives the
    // "Lưu review" bar's x/y count and draft auto-save. onSaved fires when
    // a mistake flips reviewed, from any save path (auto-save, per-question
    // "Lưu câu này", or the bar).
    window.ReviewInline.setContext({
      reviewId: review._id, skill: 'reading', mistakes: review.mistakes,
      onSaved: (updated) => {
        const c = state.inlineReviewCtx;
        if (!c || String(c.reviewId) !== String(review._id)) return;
        c.mistakesByQNum[updated.questionNumber] = updated;
        _checkPendingReviewBanner();
        _updatePassageTabBadges();
      },
    });
    _runInlineReviewMountPass();
    _updatePassageTabBadges();
  } catch { /* server-side gate stands regardless */ }
}

// A multi-passage full test's review screen only ever mounts ONE passage's
// mistakes at a time (tab-switched — see switchReviewPassage), with nothing
// on the tabs themselves indicating the OTHER tabs still have unreviewed
// mistakes. A student who fully reviews just the (default-active) first
// tab has no way to know passages 2/3 need attention too — confirmed as
// the actual cause of "I reviewed everything but the gate still blocks me"
// reports: the mandatory-review gate itself was working correctly the
// whole time, the student just never discovered the other tabs' mistakes.
// Badges each passage tab with its own still-pending count so that's no
// longer invisible. No-op for single-passage practice (nothing to badge).
function _updatePassageTabBadges() {
  const ctx = state.inlineReviewCtx;
  const tabsWrap = document.getElementById('toolbar-passage-tabs-rv');
  if (!ctx || !tabsWrap || !Array.isArray(state.passages) || state.passages.length < 2) return;
  const buttons = tabsWrap.querySelectorAll('.passage-tab-btn');
  state.passages.forEach((p, i) => {
    const btn = buttons[i];
    if (!btn) return;
    const remaining = getAllQuestionsFromPassage(p).filter(q => {
      const m = ctx.mistakesByQNum[q.questionNumber];
      return m && !m.completedAt;
    }).length;
    let dot = btn.querySelector('.passage-tab-pending-dot');
    if (remaining > 0) {
      if (!dot) {
        dot = document.createElement('span');
        dot.className = 'passage-tab-pending-dot';
        btn.appendChild(dot);
      }
      dot.textContent = String(remaining);
    } else if (dot) {
      dot.remove();
    }
  });
}

// The actual DOM pass — separated from the fetch above so a passage-tab
// switch's cache-restore can re-run it cheaply. Covers every question-group
// rendering variant the review screen uses; see each renderer's own
// data-qnum wiring (renderSingleQuestion, the multi-answer-cluster
// q-mistake-block wrapper, resolvePlaceholders'/renderSummaryCompletionGroup's
// rq-inline-wrap span, and renderMapGroup's map-dd-row). containerId
// differs between the full-test review screen (review-questions-inner)
// and the single-passage practice review screen (retry-questions-inner)
// — see loadPracticeReview.
function _runInlineReviewMountPass() {
  const ctx = state.inlineReviewCtx;
  if (!ctx || !window.ReviewInline) return;
  const root = document.getElementById(ctx.containerId);
  if (!root) return;

  function mountFor(qnum, anchorEl, mode) {
    const mistake = ctx.mistakesByQNum[qnum];
    if (!mistake) return;
    const q = ctx.qByNum[qnum];
    // Saves report back through setContext()'s onSaved (see
    // _mountInlineReviews), which keeps ctx.mistakesByQNum current for
    // _updatePassageTabBadges().
    window.ReviewInline.mount(anchorEl, mistake, {
      skill: 'reading', mode, reviewId: ctx.reviewId, questionType: q && q.type,
    });
  }

  // Plain questions, multi-answer-cluster sub-question rows, and matching-
  // headings/matching-options rows all use the same container convention
  // (a block-level element carrying its own data-qnum), so one selector
  // covers all of them.
  root.querySelectorAll('.question-item[data-qnum], .q-mistake-block[data-qnum], .match-question-row[data-qnum]').forEach(el => {
    mountFor(+el.dataset.qnum, el, 'beforeend');
  });
  // Table/note-form/bullet-list templated blanks — the answer is an inline
  // span mid-sentence/mid-cell; mount at the end of its block-level
  // container (td/note-line/bullet-item) instead of splicing into the
  // middle of the text.
  root.querySelectorAll('.rq-inline-wrap[data-qnum]').forEach(span => {
    const container = span.closest('td, .rq-note-line, .rq-bullet-item, .rq-summary-text') || span.parentElement;
    mountFor(+span.dataset.qnum, container, 'beforeend');
  });
  // Map drag-drop rows — sibling insert; parent .rq-map-dd-questions is a
  // column-flex container so a new row-level sibling stacks for free.
  root.querySelectorAll('.map-dd-row[data-qnum]').forEach(row => {
    mountFor(+row.dataset.qnum, row, 'afterend');
  });
}

function renderReview(attempt, answerKeyWithheld) {
  state.isReview = true;
  state.reviewAnswerKeyWithheld = !!answerKeyWithheld;
  state.passages = attempt.passages;
  state.currentPassageIdx = 0;
  for (const k in reviewHlCache) delete reviewHlCache[k];

  // Restore highlights made while taking this exam (and in earlier visits
  // to this review) — the server copy (attempt.highlights) or this
  // browser's, whichever is newer (see _saveReadingHighlightsToStorage).
  // Re-applied per tab by switchReviewPassage()'s fresh-render path.
  const savedHl = window.HighlightStore.choose('reading', attempt._id,
    window.HighlightStore.readLocal(_readingHlStorageKey(attempt._id)), attempt.highlights);
  _pendingHl = { ...(savedHl?.parts || {}) };

  document.getElementById('review-title').textContent = attempt.testName || 'Xem lại';
  const badge = document.getElementById('review-band-badge');
  if (badge) badge.textContent = `Band: ${attempt.bandScore?.toFixed(1)}`;
  window.setTimeBadge?.('review-time-badge', attempt.duration);
  const reviewImgEl = document.getElementById('review-result-img');
  if (reviewImgEl) reviewImgEl.style.display = 'none';
  // Big meme under the questions (was a small thumb in the topbar).
  const reviewMemeEl = document.getElementById('review-result-meme');
  const reviewMemeImg = document.getElementById('review-result-meme-img');
  if (reviewMemeEl && reviewMemeImg) { reviewMemeImg.src = resultImgSrcForBand(attempt.bandScore || 0); reviewMemeEl.style.display = ''; }

  // Build reviewMap: { questionNumber: { userAnswer, correctAnswer, isCorrect, explanation } }
  const reviewMap = {};
  attempt.passages.forEach(p => {
    getAllQuestionsFromPassage(p).forEach(q => {
      reviewMap[q.questionNumber] = {
        userAnswer: q.userAnswer,
        correctAnswer: q.correctAnswer,
        isCorrect: q.isCorrect,
        explanation: q.explanation
      };
    });
  });
  state.reviewData = { attempt, reviewMap };

  renderPassageTabs('toolbar-passage-tabs-rv', true);
  switchReviewPassage(0);
  buildReviewQNav(attempt, reviewMap);
  showScreen('review');
  setTool('dict', true); // double-click lookup + "Lưu từ" ready right away

  const allQ = attempt.passages.flatMap(getAllQuestionsFromPassage);
  _mountInlineReviews('reading', attempt._id, allQ);
}

function switchReviewPassage(idx) {
  const rvPassageInner = document.getElementById('review-passage-inner');
  const rvQuestionsInner = document.getElementById('review-questions-inner');

  // Guard: same tab click (within the SAME review session — see
  // _reviewPassageInnerRenderedFor's comment above) should not re-render
  // (would erase highlights).
  if (idx === state.currentPassageIdx && state.passages === _reviewPassageInnerRenderedFor && rvPassageInner?.innerHTML?.trim()) {
    return;
  }

  // Save both panels' highlights before overwriting
  if (state.currentPassageIdx !== idx) {
    reviewHlCache[state.currentPassageIdx] = {
      passage: rvPassageInner ? rvPassageInner.innerHTML : null,
      questions: rvQuestionsInner ? rvQuestionsInner.innerHTML : null,
    };
  }

  state.currentPassageIdx = idx;
  const p = state.passages[idx];
  if (!p) return;
  if (!state.reviewData) return;
  const { reviewMap } = state.reviewData;

  // A tab already rendered this session is restored from the in-memory
  // cache; otherwise it's freshly rendered and any saved highlights
  // (renderReview's _pendingHl) are applied on top.
  const cached = reviewHlCache[idx];
  if (cached !== undefined) {
    if (rvPassageInner) rvPassageInner.innerHTML = cached.passage ?? '';
    if (rvQuestionsInner) rvQuestionsInner.innerHTML = cached.questions ?? '';
  } else {
    if (rvPassageInner) {
      rvPassageInner.innerHTML = passageBodyHtml(p);
    }
    if (rvQuestionsInner) {
      rvQuestionsInner.innerHTML = (state.reviewAnswerKeyWithheld ? _reviewLockedNotice() : '')
        + renderPassageQuestions(p, true, reviewMap);
    }
    _applyPendingHl(idx, rvPassageInner, rvQuestionsInner);
  }
  _reviewPassageInnerRenderedFor = state.passages;
  // Whichever branch ran above, #review-questions-inner's HTML was just
  // replaced wholesale (either freshly rendered or restored from a cached
  // string) — any inline review toggle/form event listeners from before
  // this switch are gone with the old nodes, so re-run the mount pass
  // against the current DOM. Cheap: reuses state.inlineReviewCtx, no
  // network call. A form that was mid-open (not yet saved) collapses back
  // to its toggle button — accepted trade-off, see the redesign plan.
  _runInlineReviewMountPass();

  // Scroll both panels to top when switching to a new passage
  const rvPassagePanel = document.getElementById('review-passage');
  const rvQPanel = document.getElementById('review-questions');
  if (rvPassagePanel) rvPassagePanel.scrollTop = 0;
  if (rvQPanel) rvQPanel.scrollTop = 0;

  renderPassageTabs('toolbar-passage-tabs-rv', true);
  _updatePassageTabBadges(); // renderPassageTabs above rebuilds the tab buttons from scratch, wiping any badge from before this switch
}

function buildReviewQNav(attempt, reviewMap) {
  const nav = document.getElementById('review-q-nav');
  if (!nav) return;
  const parts = attempt.passages.map((p, i) => {
    const label = p.category?.replace('passage', 'P') || `P${i + 1}`;
    const btns = getAllQuestionsFromPassage(p).map(q => {
      const r = reviewMap[q.questionNumber];
      const cls = !r?.userAnswer ? 'skipped' : r.isCorrect ? 'correct' : 'wrong';
      return `<button class="q-nav-btn ${cls}" title="Câu ${q.questionNumber}" onclick="jumpToReviewQuestion(${q.questionNumber})">${q.questionNumber}</button>`;
    }).join('');
    return `<span class="q-nav-passage-label">${label}</span>${btns}`;
  });
  nav.innerHTML = parts.join('');
}

function jumpToReviewQuestion(qNum) {
  // Find which passage contains this question
  let pIdx = state.currentPassageIdx;
  state.passages.forEach((p, i) => {
    const allQ = getAllQuestionsFromPassage(p);
    if (allQ.some(q => q.questionNumber === qNum)) pIdx = i;
  });
  // Switch passage if needed, then scroll
  if (pIdx !== state.currentPassageIdx) {
    switchReviewPassage(pIdx);
    // Wait for DOM to render before scrolling
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = _findQuestionEl(qNum);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  } else {
    const el = _findQuestionEl(qNum);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

/* ══════════════════════════════════════════════════════════════════════
   SCREEN 6 – RETRY PASSAGE
══════════════════════════════════════════════════════════════════════ */
let _retryState = null;

function retryCurrentPassage() {
  if (!state.isReview) return;
  setTool('none');   // reset highlight/dict cursor before entering retry mode
  const passageIdx = state.currentPassageIdx;
  const passage = state.passages[passageIdx];
  if (!passage) return;

  // Capture correct answers before cloning (review data has them on each question)
  const correctMap = {};
  getAllQuestionsFromPassage(passage).forEach(q => {
    correctMap[q.questionNumber] = q.correctAnswer;
  });

  // Deep-clone and strip student-specific fields so questions render in exam mode
  const cleanPassage = JSON.parse(JSON.stringify(passage));
  getAllQuestionsFromPassage(cleanPassage).forEach(q => {
    delete q.userAnswer;
    delete q.isCorrect;
  });

  // Stash full state for restoration
  _retryState = {
    passages: state.passages,
    answers: state.answers,
    isReview: state.isReview,
    currentPassageIdx: passageIdx,
    correctMap,
  };

  // Switch to retry state
  state.passages = [cleanPassage];
  state.answers = {};
  state.isReview = false;
  state.currentPassageIdx = 0;

  const label = passage.title
    || (passage.category?.replace('passage', 'Passage '))
    || `Passage ${passageIdx + 1}`;
  document.getElementById('retry-title').textContent = `Làm lại: ${label}`;

  const badge = document.getElementById('retry-score-badge');
  if (badge) badge.style.display = 'none';
  window.setTimeBadge?.('retry-time-badge', 0);

  document.getElementById('retry-footer-btns').innerHTML = `
    <button class="btn-ghost" onclick="closeRetry()"><i class="fas fa-arrow-left"></i> Về review</button>
    <button class="btn-primary" onclick="submitRetry()"><i class="fas fa-check-circle"></i> Kiểm tra đáp án</button>`;

  document.getElementById('retry-passage-inner').innerHTML =
    passageBodyHtml(cleanPassage);

  document.getElementById('retry-questions-inner').innerHTML =
    renderPassageQuestions(cleanPassage, false, {});

  // Q-nav for retry
  const nav = document.getElementById('retry-q-nav');
  if (nav) {
    nav.innerHTML = getAllQuestionsFromPassage(cleanPassage)
      .map(q => `<button class="q-nav-btn" id="qnav-${q.questionNumber}" onclick="jumpToRetryQuestion(${q.questionNumber})">${q.questionNumber}</button>`)
      .join('');
  }

  initDropZones();
  // Hide copy-link button for retry-from-review (URL is ?review=..., not passageId)
  const copyLinkBtn = document.getElementById('btn-copy-link-rt');
  if (copyLinkBtn) copyLinkBtn.style.display = 'none';
  _setRetryCdSkin(true, true);
  _renderRetryCdPartHeader(cleanPassage, passageIdx + 1);
  _mountRetryCdFooter(cleanPassage, passageIdx + 1);
  showScreen('retry');
}

function jumpToRetryQuestion(qNum) {
  const el = _findRetryQuestionEl(qNum) || _findQuestionEl(qNum);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// _findQuestionEl() scoped to the retry column — the exam screen can hold
// the same q/qi ids while it sits hidden.
function _findRetryQuestionEl(qNum) {
  const qi = document.getElementById('retry-questions-inner');
  if (!qi) return null;
  return qi.querySelector(`#q${qNum}`)
    || qi.querySelector(`#qi-${qNum}`)
    || qi.querySelector(`[data-cluster-start="${qNum}"]`)
    || qi.querySelector(`[data-cluster-end="${qNum}"]`);
}

/* ── Full-test look for bài lẻ (css/cd-exam.css, "Bài lẻ" section) ─────
   skin: logo, Part box, serif passage for the whole visit; live: exam-style
   questions + the CD footer while answering (dropped once checked, so the
   review keeps its correct/wrong look). The Entrance Test embed never calls
   this and keeps its old look. */
function _setRetryCdSkin(skin, live) {
  const scr = document.getElementById('screen-retry');
  if (!scr) return;
  scr.classList.toggle('cd-skin', !!skin);
  scr.classList.toggle('cd-live', !!(skin && live));
}

function _renderRetryCdPartHeader(passage, partNum) {
  const t = document.getElementById('cd-part-title-rt');
  const s = document.getElementById('cd-part-sub-rt');
  if (!passage || !t || !s) return;
  const nums = getAllQuestionsFromPassage(passage).map(q => q.questionNumber);
  t.textContent = `Part ${partNum || 1}`;
  s.textContent = nums.length
    ? `Read the text and answer questions ${Math.min(...nums)}–${Math.max(...nums)}`
    : 'Read the text and answer the questions';
}

// passage1/2/3 → 1/2/3 (practice list category).
function _retryPartNum(category) {
  const m = /(\d)$/.exec(category || '');
  return m ? +m[1] : 1;
}

function _markRetryCurrentQuestion(n) {
  document.querySelectorAll('#retry-questions-inner .cd-current').forEach(el => el.classList.remove('cd-current'));
  const el = _findRetryQuestionEl(n);
  if (el) el.classList.add('cd-current');
}

let _retryCdWired = false;
function _mountRetryCdFooter(passage, partNum) {
  const el = document.getElementById('retry-cd-footer');
  if (!el || !passage || !window.CDFooter) return;
  window.CDFooter.mount(el, {
    parts: [{ label: `Part ${partNum || 1}`, questions: getAllQuestionsFromPassage(passage).map(q => q.questionNumber) }],
    btnId: n => `rtcdq-${n}`,
    isAnswered: n => { const a = state.answers[n]; return a !== undefined && a !== '' && a !== '[]'; },
    onJump: n => { jumpToRetryQuestion(n); _markRetryCurrentQuestion(n); },
    onSubmit: submitRetry,
    submitLabel: 'Kiểm tra đáp án',
  });
  if (_retryCdWired) return;
  const panel = document.getElementById('retry-questions');
  if (!panel) return;
  _retryCdWired = true;
  const isLive = () => document.getElementById('screen-retry')?.classList.contains('cd-live');
  const onTouch = e => {
    if (!isLive()) return;
    const host = e.target.closest('[data-qnum]');
    const n = host ? parseInt(host.dataset.qnum, 10) : NaN;
    if (!n) return;
    window.CDFooter.setCurrent(n);
    _markRetryCurrentQuestion(n);
  };
  panel.addEventListener('focusin', onTouch);
  panel.addEventListener('click', onTouch);
  // "Làm lại passage" (from a full-test review) runs no practice timer, so
  // _updatePracticeProgress() never fires there — recount on any answer.
  const onAnswer = () => { if (isLive()) setTimeout(() => window.CDFooter.refresh(), 40); };
  ['click', 'input', 'change', 'drop'].forEach(ev => panel.addEventListener(ev, onAnswer));
}

function confirmCloseRetry() {
  const fromPractice = _retryState?.isPractice || _practiceMode;
  if (fromPractice) {
    document.getElementById('modal-retry-exit').classList.remove('hidden');
  } else {
    closeRetry();
  }
}

// Practice footer exit button: "Về khóa học" when opened from a course lesson.
// done = on the result screen (a Mindset lesson then says "Bài tiếp theo")
function _rdExitLabel(done) {
  return window.CourseReturn ? window.CourseReturn.exitLabel(null, done) : '<i class="fas fa-arrow-left"></i> Chọn bài khác';
}

function closeRetry() {
  if (document.fullscreenElement) document.exitFullscreen();
  const fromPractice = _retryState?.isPractice || _practiceMode;
  _clearPracticeTimer();
  _hidePracticeHUD();
  _setRetryCdSkin(false, false);
  if (fromPractice) clearPracticeStorage();
  window.onbeforeunload = null;
  // Leaving without submitting must disarm proctoring too — only the
  // submit path did this before, so a Simulation "lẻ" attempt abandoned
  // via "Thoát" kept the badge, violation counting and nav-lock armed
  // indefinitely (BUG-108). Read mode before _retryState is nulled below.
  if (_retryState?.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
  if (_retryState) {
    if (!fromPractice) {
      state.passages = _retryState.passages;
      state.answers = _retryState.answers;
      state.isReview = _retryState.isReview;
      state.currentPassageIdx = _retryState.currentPassageIdx;
    }
    _retryState = null;
  }
  _practiceMode = false;
  if (fromPractice) {
    // Opened from a course lesson (?returnTo=) — go back there, not to the list.
    if (window.CourseReturn?.go()) return;
    // Clear list so setReadingMode reloads it fresh
    const listEl = document.getElementById('practice-passage-list');
    if (listEl) listEl.innerHTML = '';
    const cat = document.querySelector('.plele-tab.plele-active')?.dataset.category || 'all';
    history.replaceState({ screen: 'list', mode: 'single', category: cat }, '', _rdListUrl(cat));
    loadTests(false).then(() => setReadingMode('lele', false)).catch(() => setReadingMode('lele', false));
  } else {
    showScreen('review');
  }
}

function submitRetry() {
  if (!_retryState) { showVocabToast('Lỗi: không tìm thấy dữ liệu bài luyện', 'error'); return; }
  const answered = Object.values(state.answers).filter(a => a && a !== '[]').length;
  if (answered === 0) { showVocabToast('Hãy trả lời ít nhất 1 câu trước khi kiểm tra', 'info'); return; }
  _doSubmitRetry().catch(e => { console.error('[submitRetry]', e); showVocabToast('Lỗi hiển thị kết quả: ' + e.message, 'error'); });
}
async function _doSubmitRetry() {
  const passage = state.passages[0];
  const allQ = getAllQuestionsFromPassage(passage);
  let { correctMap } = _retryState;

  // Standalone practice mode's initial passage fetch no longer includes
  // correctAnswer (security fix — see backend/services/readingService.js's
  // getPracticePassageById: answers used to be visible in the Network tab
  // before the student answered anything), so correctMap starts empty here
  // for a genuine first-time practice submit. Fetch it now, at the moment
  // of submitting — the student has already committed their answers, so
  // this reveals nothing they haven't already locked in. The "retry from
  // exam review" and "view a past practice attempt" paths already populate
  // correctMap from legitimate post-submission data, so this is skipped
  // for them (they're not backend-stripped, so correctMap is never empty).
  if (_retryState.isPractice && _retryState.practicePassageId && !Object.keys(correctMap || {}).length) {
    try {
      const keyRes = await apiFetch(`/api/reading/practice/answer-key/${_retryState.practicePassageId}`);
      if (keyRes.success && keyRes.answerKey) {
        correctMap = {};
        Object.entries(keyRes.answerKey).forEach(([qNum, v]) => { correctMap[qNum] = v.correctAnswer; });
        allQ.forEach(q => {
          const key = keyRes.answerKey[q.questionNumber];
          if (key) q.explanation = key.explanation;
        });
        _retryState.correctMap = correctMap;
      }
    } catch (e) {
      console.error('[_doSubmitRetry] answer-key fetch failed', e);
      if (e && e.body && e.body.requiresPremium) { openUpgradeModal(); return; }
    }
    // No key → every answer would be marked "Sai" on screen (the server
    // re-grades correctly, but the student only sees the local result). Keep
    // the bài open and let them press "Kiểm tra đáp án" again.
    if (!Object.keys(correctMap || {}).length) {
      showVocabToast('Không tải được đáp án — kiểm tra kết nối rồi bấm "Kiểm tra đáp án" lại.', 'error', 6000);
      return;
    }
  }

  let correct = 0, wrong = 0, skipped = 0;
  const retryReviewMap = {};

  // Per-question grading (unchanged from before) — used directly for a
  // non-interchangeable question, and as the fallback inside a group that
  // isn't eligible for pool-matching (see the group loop below).
  function gradeOneRetryQuestion(q) {
    const qNum = q.questionNumber;
    const userAns = state.answers[qNum] || '';
    const correctAns = correctMap[qNum] || '';
    let isCorrect = false;

    if (!userAns || userAns === '[]') {
      skipped++;
    } else if (q.type === 'multi-answer-group' || (q.type !== 'checkbox' && userAns.startsWith('['))) {
      // multi-answer cluster: userAns là JSON array, correctAns là 1 chữ cái
      try {
        const uaArr = JSON.parse(userAns).map(x => x.toUpperCase().trim());
        isCorrect = uaArr.includes(correctAns.toUpperCase().trim());
      } catch { isCorrect = false; }
      if (isCorrect) correct++; else wrong++;
    } else if (q.type === 'checkbox') {
      try {
        const a = JSON.parse(userAns).sort();
        const b = JSON.parse(correctAns || '[]').sort();
        isCorrect = JSON.stringify(a) === JSON.stringify(b);
      } catch { isCorrect = false; }
      if (isCorrect) correct++; else wrong++;
    } else {
      const userLow = userAns.trim().toLowerCase();
      const alts = correctAns.split(/\s*\/\s*/).map(s => s.toLowerCase().trim()).filter(Boolean);
      isCorrect = alts.length > 0 ? alts.some(a => a === userLow) : false;
      if (isCorrect) correct++; else wrong++;
    }

    retryReviewMap[qNum] = {
      userAnswer: userAns,
      correctAnswer: correctAns,
      isCorrect,
      explanation: q.explanation || '',
    };
  }

  // Group-aware grading — mirrors backend readingService.gradeGroups()'s
  // interchangeableAnswers pool-match exactly, so a "Choose TWO/THREE
  // letters" group (each slot its own single-letter sub-question) accepts
  // either order here too, not just in the server's post-submit re-grade.
  // Without this, a student who picked both correct letters into the
  // "wrong" slot saw an on-screen "Sai" even though savePractice() would
  // score it correctly once persisted (audit finding — screenshot showed
  // "Luyện: Procrastination" Q25/26 rejecting a valid swapped-order answer).
  // getAllQuestionsFromPassage() shallow-copies each question ({...q}), so
  // allQ's entries — not the raw passage.questionGroups[].questions objects
  // — are the ones carrying the `explanation` mutated in above (from the
  // practice answer-key fetch). Resolve each group's question NUMBERS
  // against allQ so grading here sees the same explanation/type data the
  // rest of this function already fetched.
  const allQByNum = new Map(allQ.map(q => [q.questionNumber, q]));
  const groups = passage.questionGroups?.length
    ? passage.questionGroups
    : [{ interchangeableAnswers: false, questions: passage.questions || [] }];

  groups.forEach(group => {
    const qs = (group.questions || []).map(q => allQByNum.get(q.questionNumber) || q);
    const isTFNG = qs.some(q => ['true-false-ng', 'yes-no-ng'].includes(q.type));
    const isMultiAnswerGroup = qs.some(q => q.type === 'multi-answer-group');

    if (group.interchangeableAnswers && qs.length > 0 && !isTFNG && !isMultiAnswerGroup) {
      const correctPool = qs.map(q => (correctMap[q.questionNumber] || '').trim().toLowerCase());
      const remainingPool = [...correctPool];
      qs.forEach(q => {
        const qNum = q.questionNumber;
        const userAns = state.answers[qNum] || '';
        const correctAns = correctMap[qNum] || '';
        const rawUser = (userAns === '[]' ? '' : userAns).trim();
        const poolIdx = rawUser !== '' ? remainingPool.indexOf(rawUser.toLowerCase()) : -1;
        let isCorrect = false;
        if (rawUser === '') {
          skipped++;
        } else if (poolIdx !== -1) {
          remainingPool.splice(poolIdx, 1);
          isCorrect = true;
          correct++;
        } else {
          wrong++;
        }
        retryReviewMap[qNum] = { userAnswer: userAns, correctAnswer: correctAns, isCorrect, explanation: q.explanation || '' };
      });
    } else {
      qs.forEach(gradeOneRetryQuestion);
    }
  });

  const total = allQ.length;
  const pct    = total ? Math.round(correct / total * 100) : 0;
  const barVar = pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'bad';

  // Stop stopwatch, build time display for practice mode
  const fromPractice = _retryState?.isPractice;
  if (fromPractice) {
    clearPracticeStorage();
    window.onbeforeunload = null;
    if (_retryState.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
  }
  // Graded — this screen is now a review, so lookups open up even after a
  // Test Simulation (see the dictionary gate's `submitted` clause).
  if (_retryState) _retryState.submitted = true;
  setTool('dict', true); // double-click lookup + "Lưu từ" ready right away
  let elapsed = 0;
  let timeLine = '';
  if (fromPractice) {
    elapsed = _stopPracticeTimer();
    const tm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ts = String(elapsed % 60).padStart(2, '0');
    const perQ = total ? Math.round(elapsed / total) : 0;
    const encourage = pct >= 80 ? 'Ôi học giỏi vậy? Đi dạy lại đi chứ 😏🔥'
                    : pct >= 60 ? 'Tạm ổn đó... nhưng mà Daniel biết bạn làm được hơn 👀'
                    : pct >= 40 ? 'Được hơn 40% rồi nhưng sai nhiều vậy là chưa ổn nha 🥲 Cày thêm đi!'
                    : 'Học cho đàng hoàng zô coiii 😤';
    const speed = perQ <= 45 ? '⚡ Rất nhanh' : perQ <= 75 ? 'Ổn' : 'Cần tăng tốc';
    timeLine = `<div class="rd-rb-time">
      <span>⏱ Thời gian: <strong>${tm}:${ts}</strong></span>
      <span>${speed} · ${perQ}s/câu</span>
      <span style="font-style:italic">${encourage}</span>
    </div>`;

    // Lưu kết quả lên server. clientKey (BUG-A07) khiến server chống trùng:
    // gọi lại cùng key (double-click / render lại / trình duyệt retry) sẽ trả
    // về bản ghi cũ, không tạo thêm. Gắn 1 lần cho mỗi lượt luyện.
    _retryState.clientKey = _retryState.clientKey
      || (crypto.randomUUID ? crypto.randomUUID() : 'rk-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    // Highlights travel with the result (the attempt has no id to save them
    // under before this); once the id comes back they're keyed to it.
    const submittedRetryState = _retryState;
    const draftHlKey = _retryHlStorageKey(_retryState.practicePassageId);
    const sentHl = _collectRetryHighlights();
    apiFetch('/api/reading/practice/save', {
      method: 'POST',
      body: JSON.stringify({
        clientKey:    _retryState.clientKey,
        passageId:    _retryState.practicePassageId,
        passageTitle: passage.title || '',
        category:     _retryState.practiceCategory || '',
        answers:      Object.entries(retryReviewMap).map(([qNum, r]) => ({
          questionNumber: Number(qNum),
          userAnswer:     r.userAnswer    || '',
          correctAnswer:  r.correctAnswer || '',
          isCorrect:      !!r.isCorrect
        })),
        correctCount: correct,
        wrongCount:   wrong,
        skippedCount: skipped,
        timeTaken:    elapsed,
        // Test Simulation only — undefined for Practice, so the backend
        // takes the exact same plain-insert path it always has.
        attemptId: _retryState.mode === 'simulation' ? _retryState.simAttemptId : undefined,
        highlights: sentHl,
      })
    }).then(res => {
      if (!res || !res.attemptId) return;
      submittedRetryState.savedAttemptId = res.attemptId;
      if (_retryState === submittedRetryState) {
        // Still on this review — save whatever is highlighted now (may
        // include highlights added while the request was in flight).
        window.HighlightStore.removeLocal(draftHlKey);
        _saveRetryHighlightsToStorage();
      } else {
        // Already moved on: the draft key may hold a NEW session's
        // highlights by now, so leave it alone.
        window.HighlightStore.writeLocal(_retryAttemptHlStorageKey(res.attemptId), sentHl);
      }
    }).catch(() => {
      showVocabToast('Không thể lưu kết quả lên server. Vui lòng chụp màn hình lưu lại.', 'error');
    });
  }

  const rdPracImgSrc = pct >= 75 ? (window.memeSrc || String)('img/above7.5.jpg')
                      : pct >= 60 ? (window.memeSrc || String)('img/band_6_7.jpg')
                      : pct >= 50 ? (window.memeSrc || String)('img/listening_readingbelow60%25.jpg')
                      : pct >= 40 ? (window.memeSrc || String)('img/listening_readingbelow50%25.jpg')
                      : pct >= 30 ? (window.memeSrc || String)('img/listening_readingbelow40%25.jpg')
                      : pct >= 20 ? (window.memeSrc || String)('img/listening_readingbelow30%25.jpg')
                      : (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');
  const rdPracImgHtml = fromPractice
    ? `<img src="${rdPracImgSrc}" alt="" loading="lazy" style="display:block;width:100%;max-width:200px;border-radius:12px;margin:0 auto 12px;object-fit:cover">`
    : '';
  const qi = document.getElementById('retry-questions-inner');
  if (qi) {
    // Capture highlights made during practice before the innerHTML swap
    // below wipes them (review markup adds correct/wrong indicators the
    // live practice markup doesn't have, so raw HTML can't be reused).
    const savedQuestionHl = window.HighlightStore.extractTexts(qi.innerHTML);
    qi.innerHTML =
      `<div class="rd-result-bar rd-result-bar--${barVar}">
        ${rdPracImgHtml}
        <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
          <span>Kết quả: <strong>${correct}/${total}</strong> câu đúng (${pct}%)</span>
          <span class="rd-rb-correct">● Đúng: ${correct}</span>
          <span class="rd-rb-wrong">● Sai: ${wrong}</span>
          <span class="rd-rb-skip">● Bỏ qua: ${skipped}</span>
        </div>${timeLine}
      </div>`
      + renderPassageQuestions(passage, true, retryReviewMap);
    if (savedQuestionHl.length) window.HighlightStore.applyTexts(qi, savedQuestionHl);
    _saveRetryHighlightsToStorage();
  }

  const badge = document.getElementById('retry-score-badge');
  if (badge) { badge.textContent = `${correct}/${total} câu đúng`; badge.style.display = ''; }
  // Bài lẻ only — "Làm lại" from a full-test review has no stopwatch (elapsed 0 → hidden).
  window.setTimeBadge?.('retry-time-badge', fromPractice ? elapsed : 0);

  // Rebuild q-nav with correct/wrong/skipped colours
  const nav = document.getElementById('retry-q-nav');
  if (nav) {
    nav.innerHTML = allQ.map(q => {
      const r = retryReviewMap[q.questionNumber];
      const cls = !r?.userAnswer ? 'skipped' : r.isCorrect ? 'correct' : 'wrong';
      return `<button class="q-nav-btn ${cls}" id="qnav-${q.questionNumber}" onclick="jumpToRetryQuestion(${q.questionNumber})">${q.questionNumber}</button>`;
    }).join('');
  }

  document.getElementById('retry-footer-btns').innerHTML = fromPractice
    ? `<button class="${window.CourseReturn?.url() ? 'btn-primary' : 'btn-ghost'}" onclick="closeRetry()">${_rdExitLabel(true)}</button>
       <button class="${window.CourseReturn?.url() ? 'btn-ghost' : 'btn-primary'}" onclick="retryReset()"><i class="fas fa-redo"></i> Làm lại bài này</button>`
    : `<button class="btn-ghost" onclick="closeRetry()"><i class="fas fa-arrow-left"></i> Quay lại review</button>
       <button class="btn-primary" onclick="retryReset()"><i class="fas fa-redo"></i> Làm lại từ đầu</button>`;
  _setRetryCdSkin(true, false); // review look for questions + footer

  // Bài lẻ: this screen already is the review — the button jumps to the
  // first question answered wrong (or skipped).
  if (fromPractice && window.showPostSubmitReminder) {
    const firstWrong = allQ.find(q => !retryReviewMap[q.questionNumber]?.isCorrect);
    window.showPostSubmitReminder({
      skill: 'reading',
      onReview: () => firstWrong
        ? jumpToRetryQuestion(firstWrong.questionNumber)
        : document.querySelector('#retry-questions-inner .rd-result-bar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    });
  }
}

function retryReset() {
  if (!_retryState) return;
  const isPractice = _retryState.isPractice;
  const practicePassageId = _retryState.practicePassageId;
  const practiceCategory  = _retryState.practiceCategory;
  if (isPractice) {
    _retryState = null;
    _practiceMode = false;
    startPractice(practicePassageId, practiceCategory);
  } else {
    closeRetry();
    retryCurrentPassage();
  }
}

/* ══════════════════════════════════════════════════════════════════════
   HISTORY MODAL — Full đề + Bài lẻ in ONE list
   GET /api/reading/history/combined (backend attemptHistoryService) merges
   both attempt kinds newest-first, names each row clearly (test name +
   passages used, "Mock test" tag, Passage N for Bài lẻ) and carries its
   review status so pending ones show "Chưa review". Rendering is shared
   with listening.html via js/shared/attempt-history.js. Both "Lịch sử"
   buttons (Full đề and Bài lẻ tabs) open this same modal.
══════════════════════════════════════════════════════════════════════ */
const READING_HISTORY_STEP = 50; // matches the backend's own default limit
let _readingHistoryLimit = READING_HISTORY_STEP;

async function showHistoryModal() {
  _readingHistoryLimit = READING_HISTORY_STEP;
  const root = document.getElementById('attempt-history-root');
  if (root) root.removeAttribute('data-ah-filter');
  window.AttemptHistory.loading(root);
  openModal('modal-history');
  await loadHistoryModalPage();
}
// Old name (Bài lẻ tab's button) — same combined modal now.
const showPracticeHistoryModal = showHistoryModal;

async function loadHistoryModalPage() {
  const root = document.getElementById('attempt-history-root');
  try {
    const res = await apiFetch(`/api/reading/history/combined?limit=${_readingHistoryLimit}`);
    window.AttemptHistory.render(root, res, {
      onOpen: (row) => {
        closeModal('modal-history');
        if (row.kind === 'practice') loadPracticeReview(row._id);
        else loadReview(row._id);
      },
      onMore: _loadMoreReadingHistory,
    });
  } catch {
    window.AttemptHistory.loading(root, 'Không tải được lịch sử, thử lại sau.');
    showVocabToast('Lỗi tải lịch sử');
  }
}

function _loadMoreReadingHistory() {
  _readingHistoryLimit += READING_HISTORY_STEP;
  loadHistoryModalPage();
}

async function loadPracticeReview(attemptId) {
  closeModal('modal-history');
  showVocabToast('Đang tải bài...', 'info');
  try {
    const res = await apiFetch(`/api/reading/practice/history/${attemptId}`);
    if (!res.success || !res.passage) { showVocabToast('Không tải được bài', 'error'); return; }
    const { attempt, passage } = res;

    // The history endpoint no longer ships the answer key (backend
    // getPracticeHistoryDetail — P1 fix: it was an answer-key faucet for
    // lapsed-access users). Re-fetch it from the requirePremium-gated
    // answer-key endpoint, exactly like _doSubmitRetry() does. A
    // free/expired user gets 403 here → keyMap stays empty → the review
    // renders with their answers + score but no correct-answer hints.
    const keyMap = {};
    try {
      const keyRes = await apiFetch(`/api/reading/practice/answer-key/${attempt.passageId}`);
      if (keyRes && keyRes.success && keyRes.answerKey) {
        Object.entries(keyRes.answerKey).forEach(([qNum, v]) => { keyMap[qNum] = v; });
      }
    } catch (e) { /* 403 for a lapsed-access user, or transient — degrade to no key */ }

    // Build reviewMap from saved answers
    const reviewMap = {};
    (attempt.answers || []).forEach(a => {
      reviewMap[a.questionNumber] = {
        userAnswer:    a.userAnswer    || '',
        correctAnswer: a.correctAnswer || keyMap[a.questionNumber]?.correctAnswer || '',
        isCorrect:     !!a.isCorrect,
        explanation:   ''
      };
    });
    // Merge explanation — passage doc no longer carries it, so take it from
    // the answer-key fetch above (present only for a premium/trial user).
    getAllQuestionsFromPassage(passage).forEach(q => {
      const expl = q.explanation || keyMap[q.questionNumber]?.explanation;
      if (reviewMap[q.questionNumber] && expl) {
        reviewMap[q.questionNumber].explanation = expl;
      }
    });

    // Reuse the retry screen with read-only review
    const cleanPassage = JSON.parse(JSON.stringify(passage));
    // Strip correct answers from passage so they don't auto-appear
    (cleanPassage.questionGroups || []).forEach(g =>
      (g.questions || []).forEach(q => { delete q.correctAnswer; delete q.explanation; })
    );

    // Temporarily enter practice screen to show the review
    _retryState = {
      passages: [cleanPassage],
      answers:  {},
      isReview: false,
      currentPassageIdx: 0,
      correctMap: Object.fromEntries(
        (attempt.answers || []).map(a => [a.questionNumber, a.correctAnswer ?? keyMap[a.questionNumber]?.correctAnswer])
      ),
      isPractice:         true,
      practicePassageId:  attempt.passageId,
      practiceCategory:   attempt.category || '',
      // Highlights added while viewing this review save to this attempt.
      savedAttemptId:     attempt._id,
      // Already graded — counts as a review for the dictionary gate.
      submitted:          true,
    };
    _practiceMode = true;
    state.passages = [cleanPassage];
    state.answers  = Object.fromEntries(
      (attempt.answers || []).map(a => [a.questionNumber, a.userAnswer])
    );

    document.getElementById('retry-title').textContent = passage.title || 'Xem lại bài lẻ';
    document.getElementById('retry-score-badge').style.display = 'none';
    window.setTimeBadge?.('retry-time-badge', 0);

    // Highlights of this attempt (see _saveRetryHighlightsToStorage): the
    // server copy or this browser's, whichever is newer. An attempt saved
    // before highlights were stored per attempt has neither — fall back to
    // the old per-passage local copy then (and pin it to this attempt).
    const HS = window.HighlightStore;
    let localHl = HS.readLocal(_retryAttemptHlStorageKey(attempt._id));
    if (!localHl && !attempt.highlights) {
      localHl = HS.readLocal(_retryHlStorageKey(attempt.passageId));
      if (localHl) { localHl.ts = 0; HS.writeLocal(_retryAttemptHlStorageKey(attempt._id), localHl); }
    }
    const savedRetryHl = window.HighlightStore.choose('reading-practice', attempt._id, localHl, attempt.highlights);

    // Fill passage text (left panel)
    document.getElementById('retry-passage-inner').innerHTML =
      passageBodyHtml(passage);
    _applyRetryHighlights(savedRetryHl, { questions: false });

    // Q-nav footer với màu đúng/sai/bỏ qua
    const nav = document.getElementById('retry-q-nav');
    if (nav) {
      nav.innerHTML = getAllQuestionsFromPassage(cleanPassage)
        .map(q => {
          const r = reviewMap[q.questionNumber];
          const cls = !r?.userAnswer ? 'skipped' : r.isCorrect ? 'correct' : 'wrong';
          return `<button class="q-nav-btn ${cls}" id="qnav-${q.questionNumber}" onclick="jumpToRetryQuestion(${q.questionNumber})">${q.questionNumber}</button>`;
        })
        .join('');
    }

    // loadPracticeReview has no passageId URL — hide copy-link
    const copyLinkBtnPr = document.getElementById('btn-copy-link-rt');
    if (copyLinkBtnPr) copyLinkBtnPr.style.display = 'none';
    _setRetryCdSkin(true, false);
    _renderRetryCdPartHeader(cleanPassage, _retryPartNum(attempt.category));
    showScreen('retry');
    setTool('dict', true); // double-click lookup + "Lưu từ" ready right away

    const inner = document.getElementById('retry-questions-inner');
    const pct    = attempt.totalQuestions ? Math.round(attempt.correctCount / attempt.totalQuestions * 100) : 0;
    const barVar = pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'bad';
    const tm = String(Math.floor(attempt.timeTaken / 60)).padStart(2, '0');
    const ts = String(attempt.timeTaken % 60).padStart(2, '0');
    const rdHistImgSrc = pct >= 75 ? (window.memeSrc || String)('img/above7.5.jpg')
                        : pct >= 60 ? (window.memeSrc || String)('img/band_6_7.jpg')
                        : pct >= 50 ? (window.memeSrc || String)('img/listening_readingbelow60%25.jpg')
                        : pct >= 40 ? (window.memeSrc || String)('img/listening_readingbelow50%25.jpg')
                        : pct >= 30 ? (window.memeSrc || String)('img/listening_readingbelow40%25.jpg')
                        : pct >= 20 ? (window.memeSrc || String)('img/listening_readingbelow30%25.jpg')
                        : (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');
    inner.innerHTML =
      `<div class="rd-result-bar rd-result-bar--${barVar}">
        <img src="${rdHistImgSrc}" alt="" loading="lazy" style="display:block;width:100%;max-width:200px;border-radius:12px;margin:0 auto 12px;object-fit:cover">
        <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
          <span>Kết quả: <strong>${attempt.correctCount}/${attempt.totalQuestions}</strong> câu đúng (${pct}%)</span>
          <span class="rd-rb-correct">● Đúng: ${attempt.correctCount}</span>
          <span class="rd-rb-wrong">● Sai: ${attempt.wrongCount}</span>
          <span class="rd-rb-skip">● Bỏ qua: ${attempt.skippedCount}</span>
        </div>
        <div class="rd-rb-time">
          ⏱ Thời gian: <strong>${tm}:${ts}</strong>
          &nbsp;·&nbsp; ${new Date(attempt.submittedAt).toLocaleDateString('vi-VN')}
        </div>
      </div>`
      + renderPassageQuestions(passage, true, reviewMap);
    _applyRetryHighlights(savedRetryHl, { passage: false });

    document.getElementById('retry-footer-btns').innerHTML =
      `<button class="btn-ghost" onclick="closeRetry()"><i class="fas fa-arrow-left"></i> Chọn bài khác</button>
       <button class="btn-primary" onclick="retryReset()"><i class="fas fa-redo"></i> Làm lại bài này</button>`;
    document.getElementById('retry-score-badge').textContent = `${attempt.correctCount}/${attempt.totalQuestions} câu đúng`;
    document.getElementById('retry-score-badge').style.display = '';
    window.setTimeBadge?.('retry-time-badge', attempt.timeTaken);
    inner.scrollTop = 0;
    showVocabToast('Đã tải bài xem lại', 'success');

    _mountInlineReviews('reading-practice', attemptId, getAllQuestionsFromPassage(passage), 'retry-questions-inner');
  } catch (e) {
    console.error(e);
    // Backend detected the passage behind this review was permanently
    // deleted and already auto-resolved the pending review for it — refresh
    // the banner/popup so it stops pointing at this now-cleared item (a
    // student stuck here previously had no way forward: every "Tiếp tục
    // Review" click retried this exact same unloadable attempt).
    if (e && e.status === 410 && e.body && e.body.code === 'CONTENT_REMOVED') {
      showVocabToast('Bài đọc này đã bị gỡ khỏi hệ thống — đã tự động bỏ qua review này.', 'info');
      _checkPendingReviewBanner();
    } else {
      showVocabToast('Lỗi tải bài xem lại', 'error');
    }
  }
}

/* ══════════════════════════════════════════════════════════════════════
   DICTIONARY (review only) — js/shared/dictionary-lookup.js does the actual
   lookup/render/save-to-vocab now; this page only supplies the gate (dict
   lookup fires only while the "Dict" toolbar tool is on, in review/practice/
   retry mode) by attaching the shared handler to the whole page body.
══════════════════════════════════════════════════════════════════════ */
// Dictionary/translate lookups hit 3rd-party APIs with no SLA — abort instead of hanging forever.
function fetchWithTimeout(url, ms = 7000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// Individual-passage practice (_practiceMode/_retryState) is now ALSO
// gated by mode: _retryState.mode is 'simulation' only when
// _enterPracticeScreen() was entered via the Test Simulation choice (see
// startPractice()) — undefined/'practice' for every other case (real
// practice, and "retry wrong questions from a reviewed exam", which was
// never a timed/monitored flow and stays hint-enabled exactly as before).
// `!_mockMode && state.mode === 'practice'` extends this to the FULL-TEST
// exam screen too (previously that screen always blocked hints outright,
// full stop — the Practice/Test Simulation split now makes that
// conditional: per the feature spec, Practice mode allows dictionary/
// translate even for a full test, Test Simulation does not). Excludes the
// 4-skill Full Mock Test (_mockMode) explicitly — that flow always starts
// Reading with mode defaulted to 'practice' server-side (it never offers
// this mode-select popup at all, see goToStartTest), so without this
// exclusion the Mock Test's Reading sitting would wrongly gain dictionary
// access it never had and must never have.
//
// BUG: state.mode defaults to 'practice' and is ONLY ever reassigned by the
// full-test start/resume paths — individual-passage practice never touches
// it. So during a "lẻ" passage Test Simulation attempt (_retryState.mode
// === 'simulation'), state.mode was still sitting at its untouched default
// 'practice', and this third clause — meant ONLY for the full-test screen —
// fired anyway and handed back full dictionary/translate access despite the
// (correctly evaluating) second clause already blocking it. `!_practiceMode
// && !_retryState` makes the third clause fire only when we're genuinely
// NOT in a "lẻ" practice/retry session, i.e. only for the real full-test
// screen state.mode actually describes.
//
// On a graded review (full-test review screen, or a submitted / history-
// loaded bài lẻ on the retry screen) lookup works without the Tra từ tool
// being on — students kept losing it there (it was never switched on after
// submit, and Esc / a click on the button switches it off). Only Highlight
// mode suppresses it, since its own mouseup handler owns the selection.
function _rdOnGradedReview() {
  const on = id => !!document.getElementById(id)?.classList.contains('active');
  return (state.isReview && on('screen-review'))
    || (!!(_retryState && _retryState.submitted) && on('screen-retry'));
}
setupDictionaryDouble('pageBody', 'reading', () => state.tool !== 'highlight' && (
  _rdOnGradedReview()
  || (state.tool === 'dict' && (
    state.isReview
    || !!(_retryState && _retryState.submitted)
    || ((_practiceMode || _retryState) && (!_retryState || _retryState.mode !== 'simulation'))
    || (!_practiceMode && !_retryState && !_mockMode && state.mode === 'practice')
  ))
));

// Own Tra từ toggle + Highlight tool decide lookups here — keep the page-wide
// double-click fallback in js/shared/dictionary-lookup.js out of it.
window.__ewsDictFallbackOff = true;

// "tra câu" sentence-lookup icon (js/shared/sentence-lookup.js) must not
// help during a live timed attempt — same condition as the dictionary-
// lookup gate above, just without that feature's own "Dict tool toggled
// on" requirement (the icon isn't tied to that toolbar).
window.__ewsExamActive = () => !(
  state.isReview
  || !!(_retryState && _retryState.submitted)
  || ((_practiceMode || _retryState) && (!_retryState || _retryState.mode !== 'simulation'))
  || (!_practiceMode && !_retryState && !_mockMode && state.mode === 'practice')
);

/* ══════════════════════════════════════════════════════════════════════
   TRANSLATE POPUP  (T key / toolbar button)
   Toolbar buttons use onmousedown=preventDefault to keep selection alive
   so window.getSelection() works the same for both code paths.
══════════════════════════════════════════════════════════════════════ */
async function translateSelected() {
  // Same Practice/Test Simulation gating as the dictionary-lookup and
  // "tra câu" gates above (window.__ewsExamActive) — this toolbar "T"
  // translate popup is the same class of hint tool and must be blocked
  // under the identical conditions.
  if (window.__ewsExamActive && window.__ewsExamActive()) return;

  const sel = window.getSelection();
  const text = sel ? sel.toString().trim() : '';
  if (!text) return;

  // Position popup: below selection when there's space, else above
  const PW = 350, PH = 180;
  let lx = window.innerWidth / 2 - PW / 2;
  let ly = 200;
  try {
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    lx = rect.left + rect.width / 2 - PW / 2;
    // rect coords are viewport-relative; popup is position:fixed — no scrollY offset needed
    ly = (window.innerHeight - rect.bottom >= PH + 16)
      ? rect.bottom + 10
      : rect.top - PH - 10;
  } catch (e) {}

  const srcEl = document.getElementById('translate-src');
  const resEl = document.getElementById('translate-result');
  srcEl.textContent = text;
  resEl.innerHTML = '<span class="translate-loading">Đang dịch...</span>';
  positionTranslatePopup(lx, ly);
  document.getElementById('translate-popup').classList.remove('hidden');

  // Google Translate free endpoint — limit query to 500 chars to avoid URL overflow
  const query = text.length > 500 ? text.slice(0, 500) : text;
  try {
    const res = await fetchWithTimeout(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=${encodeURIComponent(query)}`);
    const data = await res.json();
    const translated = data?.[0]?.map(s => s?.[0]).filter(Boolean).join('') || 'Không dịch được';
    resEl.textContent = translated;
  } catch (e) {
    resEl.textContent = 'Lỗi kết nối';
  }
}

function positionTranslatePopup(x, y) {
  const popup = document.getElementById('translate-popup');
  const PW = 350;
  popup.style.left = Math.max(8, Math.min(x, window.innerWidth - PW - 8)) + 'px';
  popup.style.top = Math.max(8, y) + 'px';
}

function closeTranslatePopup() { document.getElementById('translate-popup').classList.add('hidden'); }

// Close translate popup when clicking outside it (but not on the toolbar buttons)
document.addEventListener('mousedown', e => {
  const popup = document.getElementById('translate-popup');
  if (popup && !popup.classList.contains('hidden')) {
    if (!popup.contains(e.target) &&
        e.target.id !== 'tool-translate-rv' &&
        e.target.id !== 'tool-translate-rt' &&
        !e.target.closest('#tool-translate-rv') &&
        !e.target.closest('#tool-translate-rt')) {
      closeTranslatePopup();
    }
  }
});

// speakDictWord/saveVocab/openVocabBookPicker/createNewBookAndSave/saveWordToBook
// moved to js/shared/dictionary-lookup.js (speakDictWord, saveDictWordToVocab,
// openVocabBookPicker, createDictBookAndSave, saveDictWordToBook) — the
// dict-vocab-modal markup above uses those names now.

// showVocabToast() moved to js/shared/toast.js (single source of truth —
// Phase 3 audit). reading.html's old static #vocab-toast element is no
// longer referenced (shared/toast.js builds its own container) but was
// left in the markup rather than removed, to avoid touching unrelated HTML.

/* ══════════════════════════════════════════════════════════════════════
   HIGHLIGHT
══════════════════════════════════════════════════════════════════════ */
// The exam screen's Tra từ/Dịch toolbar buttons only exist to be clickable
// when they'd actually work — hidden outright during Test Simulation and
// the 4-skill Full Mock Test (same condition setupDictionaryDouble's own
// gate uses, window.__ewsExamActive), shown for a Practice-mode full test.
// Called from startExam()/resumeExam() after state.mode is set.
function _updateExamToolbarForMode() {
  const show = !_mockMode && state.mode === 'practice';
  const dictBtn = document.getElementById('tool-dict-exam');
  const translateBtn = document.getElementById('tool-translate-exam');
  if (dictBtn) dictBtn.style.display = show ? '' : 'none';
  if (translateBtn) translateBtn.style.display = show ? '' : 'none';
}

// force: turn the tool ON without toggling it off if it's already on (used
// to auto-enable Tra từ when a review screen opens).
function setTool(tool, force) {
  const next = (!force && tool !== 'none' && state.tool === tool) ? 'none' : tool;
  state.tool = next;
  ['tool-hl', 'tool-hl-rv', 'tool-hl-rt', 'rtp-tool-hl'].forEach(id => {
    const b = document.getElementById(id);
    if (b) b.classList.toggle('active', next === 'highlight');
  });
  ['tool-dict', 'tool-dict-rt', 'tool-dict-exam'].forEach(id => {
    const td = document.getElementById(id);
    if (td) td.classList.toggle('active', next === 'dict');
  });
  document.body.style.cursor = next === 'highlight' ? 'crosshair' : 'default';
  // .radio-opt/.checkbox-opt default to user-select:none (see reading.css) so
  // a quick answer-pick click doesn't flash a text selection. Lift that while
  // Highlight OR Dict is active — the Dict tool's double-click word lookup
  // reads window.getSelection(), which never populates while
  // user-select:none is in effect. (Note: this 'tool-hl' is a body CLASS,
  // unrelated to the '#tool-hl*' button ELEMENT IDs looped over above.)
  document.body.classList.toggle('tool-hl', next === 'highlight' || next === 'dict');
}

document.addEventListener('mouseup', e => {
  if (state.tool !== 'highlight') return;
  const inPassage = e.target.closest('.split-passage') || e.target.closest('.review-passage');
  const inQuestions = e.target.closest('.split-questions') || e.target.closest('.review-q-panel');
  if (!inPassage && !inQuestions) return;
  // Don't highlight when clicking on interactive inputs — .radio-opt/
  // .checkbox-opt are display:flex with a gap, so surroundContents()
  // splitting their text node into [before, <span class="hl">, after]
  // turns each fragment into its own flex item, and the gap gets inserted
  // between them too — the option's letters visibly spread apart.
  if (e.target.closest('input, textarea, select, button, .drag-chip, .drop-zone, .radio-opt, .checkbox-opt')) return;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  const span = document.createElement('span');
  span.className = 'hl';
  try { range.surroundContents(span); } catch { }
  sel.removeAllRanges();
  if (_retryState) _saveRetryHighlightsToStorage();
  else _saveReadingHighlightsToStorage();
});

// Fired by js/shared/highlight-store.js after the student re-colors or
// deletes an EXISTING highlight (the click handler there is self-contained
// and doesn't know about this page's save functions) — same routing as the
// mouseup handler right above, so a recolor/removal persists exactly like
// a fresh highlight does.
document.addEventListener('hl:changed', () => {
  if (_retryState) _saveRetryHighlightsToStorage();
  else _saveReadingHighlightsToStorage();
});

/* ══════════════════════════════════════════════════════════════════════
   SETTINGS
══════════════════════════════════════════════════════════════════════ */
function toggleSettings() {
  document.getElementById('settings-panel').classList.toggle('hidden');
}
function toggleEyeProtection() {
  document.body.classList.toggle('eye-protection',
    document.getElementById('toggle-eye').checked);
}
function setFontSize(s) {
  const map = { S: '13px', M: '15px', L: '17px' };
  document.documentElement.style.setProperty('--reading-font-size', map[s]);
  document.querySelectorAll('.fs-btn').forEach(b => b.classList.toggle('active', b.textContent === s));
}

/* ══════════════════════════════════════════════════════════════════════
   KEYBOARD SHORTCUTS
══════════════════════════════════════════════════════════════════════ */
function handleKeyShortcuts(e) {
  if (e.key === 'Escape') {
    closeDictPopup();
    closeTranslatePopup();
    closeModal('dict-vocab-modal');
    const sp = document.getElementById('settings-panel');
    if (sp && !sp.classList.contains('hidden')) sp.classList.add('hidden');
    setTool('none');
    return;
  }
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === 'h' || e.key === 'H') setTool('highlight');
  // D key only in review/practice/retry — exam mode has no dict UI
  if ((e.key === 'd' || e.key === 'D') && (state.isReview || _practiceMode || _retryState)) setTool('dict');
  if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.altKey && !e.metaKey) translateSelected();
  if (['1', '2', '3'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const idx = parseInt(e.key) - 1;
    if (state.isReview && state.passages[idx]) switchReviewPassage(idx);
    else if (!state.isReview && state.passages[idx]) switchPassage(idx);
  }
}

/* ══════════════════════════════════════════════════════════════════════
   CONFIRM / EXIT MODALS
══════════════════════════════════════════════════════════════════════ */
function confirmExit() { openModal('modal-exit'); }
function forceExit() {
  closeModal('modal-exit');
  // Leaving without submitting must disarm proctoring too — only the
  // submit path did this before, so a Simulation attempt abandoned via
  // "Thoát" kept the badge, violation counting and nav-lock armed
  // indefinitely (BUG-108).
  if (state.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
  saveExamToStorage();
  clearInterval(state.timer);
  window.onbeforeunload = null;
  history.replaceState({ screen: 'list', mode: 'full' }, '', '?mode=full');
  loadTests(false);
}

/* ══════════════════════════════════════════════════════════════════════
   RESIZABLE DIVIDER
══════════════════════════════════════════════════════════════════════ */
function initDividerDrag(dividerId, leftId, rightId) {
  const divider = document.getElementById(dividerId);
  const left = document.getElementById(leftId);
  const right = document.getElementById(rightId);
  if (!divider || !left || !right) return;
  let dragging = false, startX = 0, startW = 0;
  divider.addEventListener('mousedown', e => {
    dragging = true; startX = e.clientX; startW = left.offsetWidth;
    divider.classList.add('dragging');
    document.body.style.userSelect = 'none';
  });
  document.addEventListener('mousemove', e => {
    if (!dragging) return;
    const newW = Math.max(240, Math.min(startW + e.clientX - startX, window.innerWidth - 300));
    left.style.width = newW + 'px';
  });
  document.addEventListener('mouseup', () => {
    dragging = false; divider.classList.remove('dragging');
    document.body.style.userSelect = '';
  });
}

/* ══════════════════════════════════════════════════════════════════════
   MODAL HELPERS
══════════════════════════════════════════════════════════════════════ */
function openModal(id) { const m = document.getElementById(id); if (m) { m.classList.remove('hidden'); } }
function closeModal(id) { const m = document.getElementById(id); if (m) m.classList.add('hidden'); }

/* ══════════════════════════════════════════════════════════════════════
   AUTH HELPERS (uses auth.js)
══════════════════════════════════════════════════════════════════════ */
// Delegates to the same AuthService.requirePageAuth() used by auth.js's
// Guard 1 (Phase 5) — this used to be its own redundant `if(!token)` check
// with no next= support, duplicating the page-load guard that already ran
// before this script.
function requireAuth() {
  return window.AuthService.requirePageAuth(false);
}
// logout() moved to js/auth.js (single source of truth — Phase 3 audit).
// This local copy was a real bug: it cleared 'token' + 'userName' (a key
// that is never actually set anywhere in the codebase — see fmtDuration
// area) instead of 'token' + 'user', so the real user object was left in
// localStorage after "logging out." auth.js's version clears the correct
// keys plus 'lastLoginAt', which no local copy did.
// apiFetch keeps its own request-building (URL-prefix handling unchanged)
// and delegates response-handling to js/shared/api-client.js (Phase 3 audit).
async function apiFetch(url, opts = {}) {
  // skipAuthRedirect is ours, not fetch()'s — pull it out before spreading
  // the rest into RequestInit, and forward it to ApiClient so a caller can
  // opt OUT of the automatic hard-logout-on-401 (see submitExam()'s use).
  const { skipAuthRedirect, ...fetchOpts } = opts;
  // Prepend API base for relative paths
  const fullUrl = url.startsWith('/api/') ? API + url.slice(4) : url;
  const res = await fetch(fullUrl, {
    ...fetchOpts,
    headers: {
      'Content-Type': 'application/json',
      ...window.AuthService.authHeader(),
      ...(fetchOpts.headers || {})
    }
  });
  return window.ApiClient.handleResponse(res, { skipAuthRedirect });
}

/* ══════════════════════════════════════════════════════════════════════
   SHARE URL
══════════════════════════════════════════════════════════════════════ */
function copyReadingUrl() {
  const url = location.href;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url)
      .then(() => showVocabToast('Đã sao chép link chia sẻ!', 'success'))
      .catch(() => _fallbackCopyReading(url));
  } else {
    _fallbackCopyReading(url);
  }
}
function _fallbackCopyReading(url) {
  const ta = document.createElement('textarea');
  ta.value = url; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); showVocabToast('Đã sao chép link!', 'success'); }
  catch { showVocabToast('Không thể sao chép link', 'info'); }
  document.body.removeChild(ta);
}
function copyRdPracticeLink(passageId, category) {
  const base = location.origin + location.pathname.split('?')[0];
  const url = `${base}?passageId=${passageId}&category=${category}`;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url)
      .then(() => showVocabToast('Đã sao chép link bài này!', 'success'))
      .catch(() => _fallbackCopyReading(url));
  } else {
    _fallbackCopyReading(url);
  }
}

/* ══════════════════════════════════════════════════════════════════════
   UTILITY
   escHtml() / escHtmlNl() moved to js/shared/utils.js (single source of
   truth — Phase 3 audit).
══════════════════════════════════════════════════════════════════════ */
function fmtDuration(s) {
  if (!s) return '–';
  const m = Math.floor(s / 60), sec = s % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/* ── Click outside to close settings panel ──────────────────────────── */
document.addEventListener('click', e => {
  const panel = document.getElementById('settings-panel');
  if (!panel || panel.classList.contains('hidden')) return;
  if (e.target.closest('#settings-panel')) return;
  // Đừng đóng khi click vào bất kỳ nút ⚙️ nào (exam / review / retry)
  const settingsBtns = ['btn-settings', 'btn-settings-rv', 'btn-settings-rt'];
  if (settingsBtns.some(id => { const b = document.getElementById(id); return b && (b === e.target || b.contains(e.target)); })) return;
  panel.classList.add('hidden');
});

// Premium upgrade modal (openUpgradeModal, closeUpgradeModal,
// selectUpgradePlan, submitUpgradeRequest, copyUpgradeAccount) is now the
// shared, site-wide js/upgrade-modal.js component — see reading.html.

window.goToRdPage = goToRdPage;
window.goToRdPracticePage = goToRdPracticePage;
window.goToStartTest = goToStartTest;

// ── Fullscreen toggle ───────────────────────────────────
ExamFullscreen.install({
  target: () => {
    // Fullscreen trên màn hình đang active (exam hoặc retry/practice)
    const retry = document.getElementById('screen-retry');
    return (retry && !retry.classList.contains('hidden')) ? retry : document.getElementById('screen-exam');
  },
  buttons: [['btn-fullscreen', 'fs-icon-exam'], ['btn-fullscreen-rt', 'fs-icon-retry']],
  carry: ['dict-popup', 'translate-popup', 'dict-vocab-modal', 'modal-history', 'vocab-toast', 'settings-panel', 'modal-retry-exit'],
});
