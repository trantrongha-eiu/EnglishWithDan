/* eslint-disable no-unused-vars, no-empty */
/* global escHtml, escAttr, showToast, toast, confirmDialog, openUpgradeModal, setupDictionaryDouble */
/* ═══════════════════════════════════════════════════════════════════════
   Speaking engine for /app/speaking (pages/Speaking.jsx).
   Ported from frontend/js/speaking.js + speaking-timer.js + speaking-tips.js
   (still used by speaking.html?legacy=1). Every screen stays DOM-driven as
   before: pages/speaking/Screens.jsx renders speaking.html's markup once,
   and this module fills and toggles it through its ids. The History
   screen, the home page's "Bài gần đây" and the per-question "Lần trước"
   strip are React (pages/speaking/History.jsx) over historyStore.js.
   What changed: no top-level side effects (mount()/unmount() add and
   remove every listener and global per visit), history entries keep React
   Router's shape, URLs are /app/speaking?… instead of speaking.html?….
═══════════════════════════════════════════════════════════════════════ */
import { historyStore } from './historyStore';
import { tryStatus, critLine } from '../../utils/mindsetSpeakingTry';

const API = (window.AuthService && window.AuthService.API && window.AuthService.API.replace(/\/api\/?$/, '')) || 'https://englishwithdan.onrender.com';
const PAGE = '/app/speaking';

/* ── History: entries carry React Router's own shape ({usr,key,idx}) so
   the app router keeps counting them right (Back, blockers). Same
   arguments as pushState (state, title, url). ───────────────────────── */
function _hUrl(url) {
  if (url == null || url === '') return undefined;
  const u = new URL(url, location.href);
  return u.pathname + u.search + u.hash;
}
function hPush(st, _title, url) {
  const idx = (window.history.state?.idx ?? 0) + 1;
  window.history.pushState({ usr: st, key: Math.random().toString(36).slice(2, 10), idx }, '', _hUrl(url));
}
function hReplace(st, _title, url) {
  const cur = window.history.state || {};
  window.history.replaceState({ usr: st, key: cur.key || 'default', idx: cur.idx ?? 0 }, '', _hUrl(url));
}

// showToast() and escHtml() moved to js/shared/toast.js and
// js/shared/utils.js (single source of truth — Phase 3 audit).

// ──────────────────────────────────────────────────────
// Auth
// ──────────────────────────────────────────────────────
// Delegates to AuthService (Phase 5) — kept as a local wrapper so the
// existing call sites below don't need to change.
function getToken() { return window.AuthService.getToken(); }

// logout() moved to js/auth.js (single source of truth — Phase 3 audit
// found this local copy never cleared 'lastLoginAt', unlike auth.js's).

// apiFetch keeps its own request-building (FormData-safe headers unchanged)
// and delegates response-handling to js/shared/api-client.js. The
// premium-expiry redirect (403 + requiresPremium) is speaking.html-specific
// UI behavior, so it stays here: it inspects the normalized error's
// .status/.body (attached by the shared handler) instead of re-parsing.
async function apiFetch(path, opts = {}) {
  const headers = { ...window.AuthService.authHeader() };
  if (!(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + path, { ...opts, headers: { ...headers, ...(opts.headers||{}) } });
  try {
    return await window.ApiClient.handleResponse(res);
  } catch (err) {
    if (err.status === 403 && err.body && err.body.requiresPremium) {
      showScreen('screen-upgrade');
    }
    throw err;
  }
}

// Set when this page is step 4/4 of a full mock test
// (?mock=<id>&skill=speaking) — see init() and shared/mock-test.js. In mock
// mode the student is locked to one assigned Part 2 cue card and, once it's
// graded, finishes the whole mock instead of returning to the practice list.
let _mockMode = false;

// 🎤 Speaking part of a Mindset midterm / final test
// (?mindsetExam=<lesson code>, from /app/mindset-exam): { code, title } while
// that run is open — exam conditions (no dictionary), the attempt is tagged
// with the test (courseExam) and "Thoát" / the result go back to the test.
// No access code. Backend: services/courseExamSpeakingService.js.
let _mindsetExam = null;
const mindsetExamUrl = (code) => '/app/mindset-exam?lesson=' + encodeURIComponent(code);
// The exam's answer caps (seconds, from the server — courseExamSpeakingService
// .TIMING): { part1, part2Prep, part2Speak, part3 } — every answer stops on
// its own so the whole test stays within 3–5 minutes. null = no caps (practice,
// mock test: Part 2 = 1′ prep + 3′, Part 1/3 open-ended).
const _examTiming = () => (_mindsetExam && _mindsetExam.timing) || null;
const _fmtSecs = (n) => (n >= 60 && n % 60 === 0 ? `${n / 60} phút` : n > 60 ? `${Math.floor(n / 60)} phút ${n % 60} giây` : `${n} giây`);

// ──────────────────────────────────────────────────────
// State
// ──────────────────────────────────────────────────────
const state = {
  currentQuestion:  null,
  recognition:      null,
  isRecording:      false,
  recordStartTime:  null,
  // Snapshot of getElapsedSeconds() taken the instant recording actually
  // stops (_finishRecordingUI) — analyzeTranscript() sends this, not a
  // fresh getElapsedSeconds() call, since a student can spend anywhere
  // from seconds to several minutes reviewing/editing the transcript
  // before clicking "Phân tích": calling getElapsedSeconds() live at that
  // point folded all of that idle review time into the reported duration,
  // so admin saw wildly inflated "thời gian" values (e.g. 12+ minutes for
  // a Part 1 answer) that didn't match how long the student actually spoke.
  _frozenDurationSeconds: 0,
  elapsedTimer:     null,
  prepTimer:        null,
  speakTimer:       null,
  prepSecondsLeft:  60,
  speakSecondsLeft: 180,
  practiceInited:   false,
  partFilter:       '1',
  groupFilter:      'all', // Part 2/3 only — one of speakingService.SPEAKING_GROUPS' codes, or 'all'
  groups:           [],    // last /api/speaking/topics response's `groups` (part 2/3 only)
  hideAnswered:     false, // "Ẩn câu đã trả lời" toggle — client-side view filter, doesn't touch lastQuestionList
  selectedTopic:    'all', // which topic's .tc-card is scrolled-to/highlighted — a jump target, not a filter (see scrollToTopicCard())
  seqTopicQueue:    [],    // set by openTopicPreviewModalFor(), read by startSequentialSession()
  _analyzing:       false,
  materialFilter:   { quarter: 'all', topic: 'all' },
  _pendingTopicFromUrl: null,

  // Speech recognition can stop itself mid-answer even with continuous:true
  // (a well-known Chrome limitation, especially on longer Part 2 monologues)
  // — see setupRecognition()'s onend for the auto-restart that keeps this
  // from silently truncating the student's transcript.
  finalTranscript:        '',
  _userStoppedRecording:  false,
  _restartAttempts:       0,
  // Separate from _restartAttempts (which now resets on real speech — see
  // onresult — so it only tracks a *consecutive* failure streak for the
  // dead-mic cap). This one only ever resets in _startRecordingGuarded, so
  // onstart can still tell "genuine first start of this session" apart from
  // "resumed after a transparent auto-restart" regardless of how many times
  // _restartAttempts itself has been reset by then.
  _recognitionEverStarted: false,
  // True from the moment the record button is clicked until start()/stop()
  // actually settles (onstart/onerror/onend, all async). Without this, a
  // second click landing in that gap — a fast double-tap, or just an
  // impatient click before the icon visibly changes on a slow device/first
  // permission prompt — used to be read as "stop" and cancel the session
  // before it ever began, with no visible error (see toggleRecord()).
  _recordBusy:            false,
  // Bumped on every start attempt so a stale watchdog timeout (see
  // toggleRecord()) can tell it's no longer about the current attempt and
  // skip firing, instead of misfiring against a later session.
  _recordWatchdogToken:   0,

  // Sequential (mock-test) topic practice — fully isolated from the fields above
  lastQuestionList:   [],
  seqQueue:           [],
  seqIndex:           0,
  seqAnswers:         [],
  seqRecognition:     null,
  seqIsRecording:     false,
  seqFinalTranscript: '',
  seqInterimTranscript: '', // words heard but not finalised yet — see confirmSeqAnswer
  _seqUserStoppedRecording: false,
  _seqRestartAttempts:      0,
  _seqRecognitionEverStarted: false,
  seqActive:          false,
  seqTextRevealed:    false,
  seqSilenceTimer:    null,
  seqSilenceSecondsLeft: 3,
  seqPrepTimer:       null,
  seqPrepSecondsLeft: 60,
  seqSpeakTimer:      null,
  seqSpeakSecondsLeft: 180,
  seqElapsedTimer:    null,
  seqRecordStartTime: null,
  seqTotalElapsed:    0,
  seqIsFullMock:      false,
  seqFromHomework:    false,   // run opened from a homework topic set (?topicSet=)
  seqPreviewMode:     'topic', // 'topic' | 'fullmock' — which flow opened #seq-preview-modal
};
// A fresh copy per visit (mount → _resetState)
const _STATE_INIT = JSON.stringify(state);

// ──────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────
// fmtTime() and clearAllTimers() moved to js/speaking-timer.js along with
// the rest of the exam-timer subsystem (prep countdown, speak countdown,
// elapsed timer) — kept together since they're all part of the same
// cohesive concern and only touch the `state` object above.

function bandColor(band) {
  if (band >= 7) return 'high';
  if (band >= 5.5) return 'medium';
  return 'low';
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('vi-VN', { day:'2-digit', month:'2-digit', year:'numeric' })
    + ' ' + d.toLocaleTimeString('vi-VN', { hour:'2-digit', minute:'2-digit' });
}

// ──────────────────────────────────────────────────────
// Screen navigation
// ──────────────────────────────────────────────────────
function showScreen(id) {
  document.querySelectorAll('.sp-page .screen').forEach(s => s.classList.remove('active'));
  const screen = document.getElementById(id);
  if (screen) screen.classList.add('active');
  window.scrollTo(0, 0);
  // Home shows "Bài gần đây" — keep it current (no-op while fresh)
  if (id === 'screen-home' && _alive) historyStore.load();
}

// ──────────────────────────────────────────────────────
// Init
// ──────────────────────────────────────────────────────
async function init() {

  // Delegates to the same AuthService.requirePageAuth() used by auth.js's
  // Guard 1 (Phase 5) — this used to be its own redundant `if(!token)`
  // check with no next= support.
  if (!window.AuthService.requirePageAuth(false)) return;

  // Premium gate: if localStorage shows free, re-verify with server
  // (catches stale cache after admin upgrades the account). hasPremiumAccess/
  // refreshPlan centralize logic that used to be hand-rolled here.
  //
  // Soft-gate (site-wide UX unification, 2026-08-26): used to hard-block
  // the entire page here (showScreen('screen-upgrade'); return), skipping
  // speech-recognition setup etc. for every free/expired user. Now matches
  // reading.html/listening.html's pattern instead — screen-home stays
  // browsable, a dismissible-by-upgrading banner nudges instead. The
  // actual gated actions (topics/random/questions/analyze — see
  // backend/routes/speaking.js) are still premium-only server-side;
  // apiFetch()'s existing 403 handler above already falls back to
  // showScreen('screen-upgrade') reactively the moment a free user tries
  // one, so nothing about actual access changed, only what's browsable
  // before that point.
  let _u = window.AuthService.getUser() || {};
  if (!window.AuthService.hasPremiumAccess(_u)) {
    const _refreshed = await window.AuthService.refreshPlan();
    if (_refreshed) _u = _refreshed;
  }
  const promoBanner = document.getElementById('premium-promo-banner');
  if (promoBanner) promoBanner.style.display = window.AuthService.hasPremiumAccess(_u) ? 'none' : 'flex';

  // Speech API check
  if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
    const warn = document.getElementById('no-speech-warning');
    if (warn) warn.classList.add('visible');
  } else {
    setupRecognition();
  }
  primeTtsVoice();
  window.SpeakingAudioStore?.pruneOldRecordings(); // best-effort, non-blocking housekeeping

  // Enable analyze button on manual typing
  const ta = document.getElementById('transcript-textarea');
  if (ta) {
    ta.addEventListener('input', function() {
      const btn = document.getElementById('btn-analyze');
      if (btn) btn.disabled = !this.value.trim();
    });

    // Anti-cheat: the transcript is meant to be speech-to-text output that
    // the student may correct by typing, never a pre-written answer smuggled
    // in from elsewhere. Block paste (Ctrl+V, right-click "Paste", middle-
    // click on Linux — all fire the same 'paste' event) and dragging text in
    // from another window/tab; typing and editing in place are untouched.
    // Shared with writing.js's essay boxes via js/shared/paste-guard.js.
    if (window.PasteGuard) window.PasteGuard.attach(ta, { hint: 'hãy nói hoặc gõ trực tiếp câu trả lời của bạn' });
  }

  // Navigate to the right screen/tab per the URL, also restoring the exact
  // Part/topic that was in the URL (?part=2&topic=Building) so reloading,
  // sharing, or bookmarking a filtered view lands back on the same
  // questions. Whichever tab this resolves to, replaceState so
  // `history.state` is populated for THIS entry (a direct load/bookmark
  // never runs through pushState, so `history.state` would otherwise be
  // null here) — popstate later relies on that to know what to restore.
  // Full mock test, step 4/4 (?mock=<id>&skill=speaking): lock the student
  // to the assigned Part 2 cue card, skip the browser/list entirely.
  if (window.MockTest && window.MockTest.active() && window.MockTest.params().skill === 'speaking') {
    // Mandatory screen share first — no exam clock runs behind its prompt.
    if (window.MockTest.ready) await window.MockTest.ready();
    await startSpeakingMockSession();
    return;
  }

  const urlParams = new URLSearchParams(location.search);
  if (urlParams.get('mindsetExam')) {
    await startMindsetExamSpeaking(urlParams.get('mindsetExam'));
    return;
  }
  const tabParam = urlParams.get('tab') || 'home';
  const partParam = urlParams.get('part');
  const topicParam = urlParams.get('topic');
  // ?questionId=<id> — deep link from the homework card (dashboard-homework.js's
  // hwResourceHref) straight into ONE assigned question, no `tab=` needed.
  // Also written by selectQuestion(), so a reload reopens the same question.
  const questionIdParam = urlParams.get('questionId');
  // ?topicSet=<id> — homework "Speaking (Theo topic)": a whole Part 1 topic,
  // or a Part 2 card + its Part 3, answered in one run (openTopicSetById).
  const topicSetParam = urlParams.get('topicSet');
  // ?tab=history&attempt=<id> — straight into one attempt's review (inbox,
  // "Bài gần đây" links); &view=errors opens the Sổ lỗi tab.
  const attemptParam = urlParams.get('attempt');
  hReplace({ tab: tabParam, part: partParam, topic: topicParam, questionId: questionIdParam }, '', location.href);

  if (topicSetParam) {
    await openTopicSetById(topicSetParam);
  } else if (tabParam === 'materials') {
    showScreen('screen-materials');
    loadMaterialFilters();
    loadMaterials();
  } else if (tabParam === 'practice' || questionIdParam) {
    showScreen('screen-practice');
    await initPractice({ part: partParam, topic: topicParam });
    if (questionIdParam) await openQuestionById(questionIdParam);
  } else if (tabParam === 'history') {
    showScreen('screen-history');
    loadHistory();
    if (attemptParam) openHistoryAttemptById(attemptParam);
  } else if (tabParam === 'speaking-tips') {
    showScreen('screen-speaking-tips');
    if (typeof initSpeakingTips === 'function') initSpeakingTips();
  } else if (tabParam === 'fullmock') {
    // Homework "Speaking full 3 parts" (speaking_full_mock): land on home
    // with the full mock test's preview already open.
    openFullMockPreviewModal();
  }
  // else 'home' — screen-home is already the active screen in the markup.
}

// Back/Forward between the page's own screens (entries made by syncTabUrl /
// syncUrlState). The router sees these as POP and leaves the page mounted.
function _onPopState(e) {
  if (!_alive) return;
  // Mid-run (topic practice / full mock): Back must not silently drop the
  // run — and a hidden run would keep the mic live. Stay, and ask.
  if (state.seqActive) {
    hPush({ tab: 'run' }, '', location.href);
    confirmExitSequential();
    return;
  }
  // A back/forward while the student is mid-recording must tear the
  // recording down first — otherwise SpeechRecognition keeps filling the
  // off-screen transcript, the 2-min countdown keeps running, and (worst)
  // the mic stream stays live so the browser's "recording" indicator stays
  // lit on whatever screen they land on. The in-page "Trang chủ" button
  // (confirmGoHome) already does this; browser back/forward was the gap.
  if (state.isRecording || _audioOnlyRecording) resetPractice();
  closeHistoryModal();
  closeSeqPreviewModal();

  const st = (e.state && e.state.usr) || {};
  const tab = st.tab || new URLSearchParams(location.search).get('tab') || 'home';
  if (tab === 'practice' || st.questionId) {
    showScreen('screen-practice');
    _restorePractice(st);
  } else if (tab === 'history') {
    showScreen('screen-history');
    loadHistory();
  } else if (tab === 'materials') {
    showScreen('screen-materials');
    loadMaterialFilters();
    loadMaterials();
  } else if (tab === 'speaking-tips') {
    showScreen('screen-speaking-tips');
    if (typeof initSpeakingTips === 'function') initSpeakingTips();
  } else {
    showScreen('screen-home');
    historyStore.load();
  }
}

// Practice entry restored by Back/Forward: its Part, then its question (or
// the topic list when the entry had none).
async function _restorePractice(st) {
  if (!state.practiceInited) await initPractice({ part: st.part, topic: st.topic });
  else if (st.part && String(st.part) !== String(state.partFilter)) await setPartFilter(String(st.part), document.getElementById('ptab-' + st.part));
  if (st.questionId) {
    if (String(state.currentQuestion?._id) !== String(st.questionId)) await openQuestionById(st.questionId);
    else _showPracticeContent();
  } else {
    _showTopicFeed();
  }
}

function _showPracticeContent() {
  const feed = document.getElementById('topic-feed');
  const content = document.getElementById('practice-content');
  if (feed) feed.style.display = 'none';
  if (content) content.style.display = 'block';
}
function _showTopicFeed() {
  const feed = document.getElementById('topic-feed');
  const content = document.getElementById('practice-content');
  if (content) content.style.display = 'none';
  if (feed) feed.style.display = '';
}

// ──────────────────────────────────────────────────────
// Tab navigation — every top-level screen reflected in the address bar
// (?tab=practice/history/materials, bare path for home) so refresh,
// sharing, and browser back/forward all work. Called from the home-screen
// cards and each screen's own "back" button; _onPopState above mirrors the
// same dispatch for browser back/forward.
// ──────────────────────────────────────────────────────
function syncTabUrl(tab, push = true) {
  const url = tab === 'home' ? PAGE : `${PAGE}?tab=${tab}`;
  if (push) hPush({ tab }, '', url);
  else hReplace({ tab }, '', url);
}
function goHome() { showScreen('screen-home'); syncTabUrl('home'); }

// Guards the single-question practice screen's "Trang chủ" back button —
// previously wired straight to goHome(), which discarded an in-progress or
// just-finished recording/transcript with zero warning (student UI audit,
// 2026-07-25). Only prompts when there's actually something to lose: an
// answer the AI already graded is in History, so leaving it loses nothing
// (the old page still warned "chưa được lưu" then).
function _hasUnsavedAnswer() {
  if (state.isRecording || _audioOnlyRecording || state._recordBusy || state._analyzing) return true;
  if (state._answerSaved) return false;
  const hasTranscript = !!document.getElementById('transcript-textarea')?.value.trim();
  return hasTranscript || !!(_lastRecordingBlob && _lastRecordingBlob.size > 0);
}
function confirmGoHome() {
  if (!_hasUnsavedAnswer()) { goHome(); return; }
  confirmDialog(
    'Thoát luyện tập?',
    'Câu trả lời hiện tại chưa được chấm và lưu — thoát ra sẽ mất bản ghi này.',
    () => { resetPractice(); goHome(); },
    { confirmLabel: 'Thoát', confirmClass: 'btn-danger' }
  );
}
function goPractice() { showScreen('screen-practice'); syncTabUrl('practice'); initPractice(); }
function goHistory(fromScreen) {
  // Not from under a live recording (the old page left the mic running on
  // the hidden practice screen).
  if (_recordingInFlight()) {
    showToast('Hãy bấm "Dừng" để kết thúc ghi âm trước khi mở Lịch sử.', 'warn');
    return;
  }
  state._historyReturnScreen = fromScreen || null;
  state._historyPushed = true;
  showScreen('screen-history');
  syncTabUrl('history');
  loadHistory();
}
function goMaterials() { showScreen('screen-materials'); syncTabUrl('materials'); loadMaterialFilters(); loadMaterials(); }
function goSpeakingTips() { showScreen('screen-speaking-tips'); syncTabUrl('speaking-tips'); if (typeof initSpeakingTips === 'function') initSpeakingTips(); }

// ══════════════════════════════════════════════════════
// PRACTICE SCREEN
// ══════════════════════════════════════════════════════

async function initPractice(opts = {}) {
  if (state.practiceInited) return;
  state.practiceInited = true;
  historyStore.load(); // bands on practised questions + the "Lần trước" strip

  if (opts.part && ['1', '2', '3'].includes(opts.part)) {
    state.partFilter = opts.part;
    document.querySelectorAll('.part-tab').forEach(b => b.classList.remove('active'));
    document.getElementById('ptab-' + opts.part)?.classList.add('active');
  }
  const groupSection = document.getElementById('sidebar-group-section');
  if (groupSection) groupSection.style.display = (state.partFilter === '2' || state.partFilter === '3') ? 'block' : 'none';
  // Consumed once by loadTopics() below (applied only after the real topic
  // list has loaded, so it can validate the URL's topic actually exists).
  state._pendingTopicFromUrl = opts.topic || null;

  await loadTopics();
  // Refines the URL with the actual part/topic now that topics have
  // loaded (goPractice()'s pushState above fires before this resolves) —
  // replaceState since this is just adding detail, not new navigation.
  syncUrlState();
}

// Keeps the address bar in sync with the current Part/topic selection —
// replaceState (not pushState) so switching tabs/topics doesn't spam
// browser history, it just makes the current view reloadable/shareable.
// The entry keeps its {tab, part, topic, questionId} state: the old page
// replaced it with null, so Back onto a practice entry (e.g. from History)
// fell through to the home screen. questionId = the question open now
// (selectQuestion), so a reload reopens it.
function syncUrlState() {
  if (_mockMode || !_alive) return;
  // Only while the practice screen is what's on screen — a topic list that
  // finishes loading after the student moved on must not rewrite that URL.
  if (!document.getElementById('screen-practice')?.classList.contains('active')) return;
  const url = new URL(location.href);
  url.searchParams.set('tab', 'practice');
  url.searchParams.set('part', state.partFilter);
  if (state.selectedTopic && state.selectedTopic !== 'all') url.searchParams.set('topic', state.selectedTopic);
  else url.searchParams.delete('topic');
  const content = document.getElementById('practice-content');
  const qid = content && content.style.display !== 'none' && state.currentQuestion?._id ? String(state.currentQuestion._id) : null;
  if (qid) url.searchParams.set('questionId', qid);
  else url.searchParams.delete('questionId');
  ['topicSet', 'attempt', 'view', 'tip', 'tcat'].forEach(k => url.searchParams.delete(k));
  hReplace({ tab: 'practice', part: state.partFilter, topic: state.selectedTopic !== 'all' ? state.selectedTopic : null, questionId: qid }, '', url.pathname + url.search);
}

// ── Part filter ──
async function setPartFilter(part, el) {
  state.partFilter = part;
  state.groupFilter = 'all'; // groups are part-specific — a stale group from the other part makes no sense
  state.selectedTopic = 'all';
  document.querySelectorAll('.part-tab').forEach(b => b.classList.remove('active'));
  if (el) el.classList.add('active');
  const groupSection = document.getElementById('sidebar-group-section');
  if (groupSection) groupSection.style.display = (part === '2' || part === '3') ? 'block' : 'none';
  await loadTopics();
  syncUrlState();
}

// ── Group filter (Part 2/3 only) — tappable pills (see speaking.html's
// comment on #group-tabs), not a <select>. `code` is the raw button value:
// a real group code, or '__ungrouped__' for the trailing "Khác" bucket, or
// 'all'. Reloads the full question set for the new group and resets which
// topic is scrolled-to/highlighted — a topic from the old group makes no sense.
function selectGroupTab(code) {
  state.groupFilter = code;
  state.selectedTopic = 'all';
  document.querySelectorAll('#group-tabs .group-pill').forEach(b => b.classList.toggle('active', b.dataset.code === code));
  loadQuestions();
  syncUrlState();
}

// Renders the "Nhóm chủ đề" pill row into #group-tabs from state.groups —
// every group is one tap away instead of hidden inside an opened dropdown.
function renderGroupTabs() {
  const box = document.getElementById('group-tabs');
  if (!box) return;
  const pill = (code, label) => `<button type="button" class="group-pill${code === state.groupFilter ? ' active' : ''}" data-code="${code}">${escHtml(label)}</button>`;
  box.innerHTML = pill('all', 'Tất cả') +
    state.groups.map(g => pill(g.code == null ? '__ungrouped__' : g.code, g.label)).join('');
  box.querySelectorAll('.group-pill').forEach(btn => {
    btn.addEventListener('click', () => selectGroupTab(btn.dataset.code));
  });
}

// ── Topics ──
async function loadTopics() {
  try {
    const qs = state.partFilter !== 'all' ? `?part=${state.partFilter}` : '';
    const data = await apiFetch(`/api/speaking/topics${qs}`);
    state.groups = data.groups || [];
    renderGroupTabs();
  } catch (e) {
    console.error('loadTopics:', e);
  }
  await loadQuestions();
  // A pending topic from the URL (first load only) scrolls to that topic's
  // card once the feed has actually rendered — silently ignored if it
  // doesn't exist in this part/group (e.g. a stale/bad link).
  const pending = state._pendingTopicFromUrl;
  state._pendingTopicFromUrl = null;
  if (pending) scrollToTopicCard(pending);
}

// ── Questions ──
// Turns an arbitrary topic string into a safe DOM id for #topic-feed's
// per-card anchors (scrollToTopicCard()) — topics are free text and can
// contain spaces/punctuation/diacritics.
function topicSlug(topic) {
  return 'tc-' + String(topic).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Groups `questions` by topic, in first-seen order — shared by
// renderTopicIndex() (left) and renderTopicFeed() (right) so both always
// agree on which topics exist and in what order.
function groupByTopic(questions) {
  const order = [];
  const byTopic = new Map();
  questions.forEach(q => {
    if (!byTopic.has(q.topic)) { byTopic.set(q.topic, []); order.push(q.topic); }
    byTopic.get(q.topic).push(q);
  });
  return { order, byTopic };
}

// Left sidebar — plain topic-name rows (jump-to index, not a filter —
// clicking one scrolls #topic-feed to that topic's card via
// scrollToTopicCard(), it never hides any other topic). Grouped under the 7
// cue-card group headers when browsing a whole part with no single group
// picked; Part 1 and a specific group both just get a flat topic list.
function renderTopicIndex(questions, emptyMessage) {
  const list = document.getElementById('question-list');
  if (!list) return;
  if (!questions.length) {
    list.innerHTML = `<div style="font-size:13px;color:#9ca3af;padding:12px 0;text-align:center">${emptyMessage || 'Không có câu hỏi'}</div>`;
    return;
  }
  const { order, byTopic } = groupByTopic(questions);
  const row = (topic) => `<div class="topic-row${topic === state.selectedTopic ? ' active' : ''}" data-topic="${escHtml(topic)}" title="${escHtml(topic)}">${escHtml(topic)}</div>`;

  const showGroups = state.groupFilter === 'all' && state.groups.length > 0;
  let html = '';
  if (showGroups) {
    state.groups.forEach(g => {
      const topicsHere = g.topics.filter(t => byTopic.has(t));
      if (!topicsHere.length) return;
      html += `<div class="q-group-header">${escHtml(g.label)}</div>`;
      topicsHere.forEach(t => { html += row(t); });
    });
  } else {
    order.forEach(t => { html += row(t); });
  }
  // The same order the student sees — what "Câu sau / Topic sau" walk.
  const shownTopics = showGroups
    ? state.groups.flatMap(g => g.topics.filter(t => byTopic.has(t)))
    : order;
  state.navTopics = shownTopics.map(t => ({ topic: t, questions: byTopic.get(t) || [] }));
  list.innerHTML = html;
  list.querySelectorAll('.topic-row').forEach(el => {
    el.addEventListener('click', () => scrollToTopicCard(el.dataset.topic));
  });
}

// Right panel — every topic stacked as its own card with a grid of its
// questions + a "Luyện topic này" button (reference UI this was modeled
// on), replacing the old bare "Chọn câu hỏi" placeholder.
// "Đã luyện" → "Đã luyện · 6.5" (the latest band from History), painted
// again whenever History (re)loads.
function _paintFeedBands() {
  if (!historyStore.loaded()) return;
  document.querySelectorAll('#topic-feed .tc-qbox').forEach(box => {
    const last = historyStore.forQuestion(box.dataset.id)[0];
    let badge = box.querySelector('.tc-done-badge');
    if (!last) return;
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'tc-done-badge';
      box.appendChild(badge);
      box.classList.add('done');
    }
    const band = last.attempt.aiFeedback?.overallBand;
    badge.textContent = band ? `Đã luyện · ${band}` : 'Đã luyện';
  });
}

function renderTopicFeed(questions, emptyMessage) {
  const feed = document.getElementById('topic-feed');
  if (!feed) return;
  if (!questions.length) {
    feed.innerHTML = `<div class="tc-empty">${emptyMessage || 'Không có câu hỏi'}</div>`;
    return;
  }
  const { order, byTopic } = groupByTopic(questions);
  feed.innerHTML = order.map(topic => {
    const items = byTopic.get(topic);
    const boxes = items.map(q => `
      <div class="tc-qbox${q.attempted ? ' done' : ''}" data-id="${q._id}">
        <span>${escHtml(q.question)}</span>
        ${q.attempted ? '<span class="tc-done-badge">Đã luyện</span>' : ''}
      </div>`).join('');
    const startBtn = items.length >= 2
      ? `<button type="button" class="tc-start-btn" data-topic="${escHtml(topic)}"><i class="fas fa-bullseye"></i> Luyện topic này</button>`
      : '';
    return `<div class="tc-card${topic === state.selectedTopic ? ' active' : ''}" id="${topicSlug(topic)}">
      <div class="tc-title">${escHtml(topic)}</div>
      <div class="tc-grid">${boxes}</div>
      ${startBtn}
    </div>`;
  }).join('');

  _paintFeedBands();
  feed.querySelectorAll('.tc-qbox').forEach(box => {
    const q = questions.find(x => String(x._id) === box.dataset.id);
    if (q) box.addEventListener('click', () => selectQuestion(q, box));
  });
  feed.querySelectorAll('.tc-start-btn').forEach(btn => {
    btn.addEventListener('click', () => openTopicPreviewModalFor(btn.dataset.topic));
  });
}

// Scrolls #topic-feed to the given topic's card and highlights both it and
// its row in the left index — the left list is a jump-to index, not a
// filter (every topic's questions stay visible in the feed at all times).
function scrollToTopicCard(topic) {
  state.selectedTopic = topic;
  document.querySelectorAll('.topic-row').forEach(el => el.classList.toggle('active', el.dataset.topic === topic));
  document.querySelectorAll('.tc-card').forEach(el => el.classList.toggle('active', el.id === topicSlug(topic)));
  // Clicking a topic in the left index while a specific question is open
  // (#practice-content showing) goes back to browsing that topic's card —
  // a no-op if the feed was already showing.
  const content = document.getElementById('practice-content');
  if (content && content.style.display !== 'none') content.style.display = 'none';
  const feed = document.getElementById('topic-feed');
  if (feed) feed.style.display = '';
  document.getElementById(topicSlug(topic))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  syncUrlState();
}

async function loadQuestions() {
  const params = [];
  if (state.partFilter !== 'all') params.push(`part=${state.partFilter}`);
  if (state.groupFilter !== 'all' && state.groupFilter !== '__ungrouped__') params.push(`group=${encodeURIComponent(state.groupFilter)}`);
  const qs = params.length ? '?' + params.join('&') : '';

  const list = document.getElementById('question-list');
  const feed = document.getElementById('topic-feed');
  if (list) list.innerHTML = '<div class="spinner"></div>';
  if (feed) feed.innerHTML = '<div class="spinner"></div>';
  const searchInput = document.getElementById('q-search-input');
  if (searchInput) searchInput.value = ''; // reset search whenever the part/group filter changes

  try {
    const data = await apiFetch(`/api/speaking/questions${qs}`);
    state.lastQuestionList = data.questions || [];
    applyListFilters();
  } catch (e) {
    if (list) list.innerHTML = '<div style="font-size:13px;color:#e53935;padding:8px 0">Lỗi tải câu hỏi</div>';
    if (feed) feed.innerHTML = '<div style="font-size:13px;color:#e53935;padding:8px 0">Lỗi tải câu hỏi</div>';
    console.error('loadQuestions:', e);
    state.lastQuestionList = [];
  }
}

// Client-side text search over the already-loaded list — no network call,
// keeps the (up to 565-question) flat list actually browsable.
// Applies both the search box and "Ẩn câu đã trả lời" toggle over the
// already-loaded state.lastQuestionList (no re-fetch) — never mutates
// lastQuestionList itself, so turning either filter back off restores the
// full list. Shared by the search input's oninput and the toggle's onchange.
function applyListFilters() {
  const q = (document.getElementById('q-search-input')?.value || '').trim().toLowerCase();
  let filtered = state.lastQuestionList;
  if (state.hideAnswered) filtered = filtered.filter(item => !item.attempted);
  // SearchMatch: every typed word, any order, no accents needed
  // ("hometown like" finds "What do you like about your hometown?").
  if (q) filtered = filtered.filter(item => window.SearchMatch
    ? window.SearchMatch.matches([item.question, item.topic], q)
    : item.question.toLowerCase().includes(q) || (item.topic || '').toLowerCase().includes(q)
  );
  const emptyMessage = state.hideAnswered
    ? 'Bạn đã trả lời hết câu hỏi ở đây rồi — bỏ chọn "Ẩn câu đã trả lời" để xem lại.'
    : 'Không tìm thấy câu hỏi phù hợp';
  const msg = (q || state.hideAnswered) ? emptyMessage : undefined;
  renderTopicIndex(filtered, msg);
  renderTopicFeed(filtered, msg);
}

function filterQuestionList() { applyListFilters(); }

function onHideAnsweredChange() {
  state.hideAnswered = !!document.getElementById('chk-hide-answered')?.checked;
  applyListFilters();
}

// Deep-link entry point — homework's "Bắt đầu" button on a Speaking item
// (dashboard-homework.js) links to speaking.html?questionId=<id> expecting
// to land directly in that question's recording screen; init() above was
// only ever wired for ?tab=practice&part=&topic=, so a homework question
// used to silently fall through to the plain home screen. Reuses the same
// /api/speaking/questions?questionId= lookup the mock-test flow already
// uses, then hands off to the normal selectQuestion() (no itemEl — nothing
// to highlight in a sidebar list the student didn't click through).
async function openQuestionById(qid) {
  try {
    const data = await apiFetch(`/api/speaking/questions?questionId=${encodeURIComponent(qid)}`);
    const q = data.question || (data.questions && data.questions[0]);
    if (!q) throw new Error('question not found');
    selectQuestion(q);
  } catch (e) {
    console.error('openQuestionById:', e);
    showToast('Không tìm thấy câu hỏi này — có thể đã bị xoá.', 'error');
  }
}

// From a review's "Luyện lại câu yếu nhất": open the practice screen on that
// question's own Part + topic list (so "Câu sau / Topic sau" work there too).
async function openPracticeForQuestion(qid) {
  // Its own history entry (the old page stayed on ?tab=history, so a reload
  // or Back from here went to the wrong screen).
  showScreen('screen-practice');
  syncTabUrl('practice');
  try {
    const data = await apiFetch(`/api/speaking/questions?questionId=${encodeURIComponent(qid)}`);
    const q = data.question || (data.questions && data.questions[0]);
    if (!q) throw new Error('question not found');
    if (!state.practiceInited) await initPractice({ part: String(q.part), topic: q.topic });
    else if (String(state.partFilter) !== String(q.part)) await setPartFilter(String(q.part), document.getElementById('ptab-' + q.part));
    const fresh = (state.navTopics || []).flatMap(t => t.questions).find(x => String(x._id) === String(q._id));
    selectQuestion(fresh || q);
  } catch (e) {
    console.error('openPracticeForQuestion:', e);
    showToast('Không mở được câu hỏi này — có thể đã bị xoá.', 'error');
  }
}

// Homework "Speaking (Theo topic)" — the server returns the whole set (a
// Part 1 topic's questions, or a Part 2 card + its topic's Part 3), shown in
// the same preview as "Luyện topic này" and then run in one go. The run's
// question ids go with the graded attempt so the homework can tick.
async function openTopicSetById(anchorId) {
  showScreen('screen-practice');
  try {
    const set = await apiFetch(`/api/speaking/topic-set/${encodeURIComponent(anchorId)}`);
    const queue = set.questions || [];
    if (!queue.length) throw new Error('empty set');
    await initPractice({ part: String(set.part), topic: set.topic });
    openTopicPreviewModalFor(set.topic, { queue, homework: true });
  } catch (e) {
    // 403 = not premium: apiFetch already switched to the upgrade screen.
    if (e && e.status === 403) return;
    console.error('openTopicSetById:', e);
    await initPractice({});
    showToast('Không tìm thấy chủ đề này — có thể đã bị xoá.', 'error');
  }
}

function selectQuestion(q, itemEl) {
  // Highlight selected
  document.querySelectorAll('.tc-qbox').forEach(i => i.classList.remove('active'));
  if (itemEl) itemEl.classList.add('active');
  // Keep the left topic-index in sync with whichever question was actually
  // opened — it can differ from state.selectedTopic if the student clicked
  // a question from a topic they hadn't jumped to via the left list.
  if (q?.topic) {
    state.selectedTopic = q.topic;
    document.querySelectorAll('.topic-row').forEach(el => el.classList.toggle('active', el.dataset.topic === q.topic));
  }

  setQuestion(q);
  resetPractice();
  renderQuestionNav(q);

  // Show practice content
  _showPracticeContent();
  syncUrlState();
  _renderQuestionPast();

  // On mobile, scroll to practice area
  if (window.innerWidth <= 768) {
    document.getElementById('practice-content')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ── "Lần trước" strip under the question: how this question went before,
// one tap from its mistakes (History has it; the old page only said
// "Đã luyện" in the list). Painted again when History (re)loads.
function _renderQuestionPast() {
  const el = document.getElementById('sp-q-past');
  if (!el) return;
  const q = state.currentQuestion;
  if (!q || _mockMode) { el.hidden = true; return; }
  if (!historyStore.loaded()) { historyStore.load(); el.hidden = true; return; }
  const past = historyStore.forQuestion(q._id);
  if (!past.length) { el.hidden = true; el.innerHTML = ''; return; }
  const last = past[0];
  const a = last.attempt;
  const band = a.aiFeedback?.overallBand;
  const errs = last.errors;
  const when = formatDate(a.createdAt);
  const prev = past.slice(1, 4).map(p => p.attempt.aiFeedback?.overallBand).filter(Boolean);
  el.innerHTML = `<div class="sph-past-ic"><i class="fas fa-clock-rotate-left"></i></div>
    <div class="sph-past-body">
      <div class="sph-past-title">Bạn đã luyện câu này ${past.length} lần${band ? ` · lần gần nhất <b class="sph-band-inline" data-band="${bandColor(band)}">Band ${band}</b>` : ''}</div>
      <div class="sph-past-sub">${escHtml(when)}${errs ? ` · <b>${errs} lỗi</b> cần nhớ` : ''}${prev.length ? ` · trước đó: ${prev.join(' → ')}` : ''}</div>
    </div>
    <button type="button" class="sph-past-btn" data-past-id="${escHtml(String(a._id))}"><i class="fas fa-magnifying-glass"></i> Xem lại lỗi</button>`;
  el.hidden = false;
}
function _onQuestionPastClick(e) {
  const btn = e.target.closest?.('[data-past-id]');
  if (!btn) return;
  const hit = historyStore.find(btn.dataset.pastId);
  if (hit) openHistoryModal(hit);
  else openHistoryAttemptById(btn.dataset.pastId);
}

// ── "Câu trước / Câu sau · Topic trước / Topic sau" on a single question ──
// Walks the list the student opened the question from (state.navTopics, in
// the order shown in the sidebar — search / "Ẩn câu đã trả lời" respected).
// "Câu sau" on a topic's last question carries on into the next topic.
function _navPosition(q) {
  const topics = state.navTopics || [];
  const ti = topics.findIndex(t => t.topic === (q && q.topic));
  if (ti === -1) return null;
  const qi = topics[ti].questions.findIndex(x => String(x._id) === String(q._id));
  return qi === -1 ? null : { ti, qi, topics };
}

function renderQuestionNav(q) {
  const nav = document.getElementById('sp-qnav');
  if (!nav) return;
  const pos = _mockMode ? null : _navPosition(q);
  nav.hidden = !pos;
  if (!pos) return;
  const { ti, qi, topics } = pos;
  const n = topics[ti].questions.length;
  const lastTopic = ti === topics.length - 1;
  document.getElementById('sp-qnav-pos').textContent = `Câu ${qi + 1}/${n} · ${topics[ti].topic}`;
  document.getElementById('sp-qnav-prev').disabled = ti === 0 && qi === 0;
  document.getElementById('sp-qnav-next').disabled = lastTopic && qi === n - 1;
  document.getElementById('sp-qnav-prev-topic').disabled = ti === 0;
  document.getElementById('sp-qnav-next-topic').disabled = lastTopic;
}

function _navGo(target) {
  if (!target) return;
  if (_recordingInFlight()) {
    showToast('Hãy bấm "Dừng" để kết thúc ghi âm trước khi chuyển câu.', 'warn');
    return;
  }
  const box = Array.from(document.querySelectorAll('.tc-qbox')).find(el => el.dataset.id === String(target._id));
  selectQuestion(target, box || undefined);
  document.getElementById('question-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function gotoAdjacentQuestion(delta) {
  const pos = _navPosition(state.currentQuestion);
  if (!pos) return;
  const flat = pos.topics.flatMap(t => t.questions);
  const at = flat.findIndex(x => String(x._id) === String(state.currentQuestion._id));
  _navGo(flat[at + delta]);
}

function gotoAdjacentTopic(delta) {
  const pos = _navPosition(state.currentQuestion);
  if (!pos) return;
  const t = pos.topics[pos.ti + delta];
  _navGo(t && t.questions[0]);
}

// Full mock test — Speaking step (since 2026-12-02): a full 3-part test like
// the Speaking page's "Thi thử full" — Part 1 (3 topics) → the run's Part 2
// cue card → Part 3 on its topic, fixed server-side on first open
// (GET /api/mock-test/current/speaking-queue), run on the same multi-question
// engine and graded as a session. The examiner starts after one tap (the
// browser only lets audio/mic start from a click). Always all 3 parts:
// the old single-cue-card fallback is gone (2026-12-05) — if the queue
// can't be loaded the student gets "Thử lại" instead of a Part 2-only test.
async function startSpeakingMockSession() {
  _mockMode = true;
  state.practiceInited = true; // keep initPractice()/loadTopics() from running
  if (window.MockTest) window.MockTest.showBanner('speaking');
  let queue = [];
  let errMsg = '';
  try {
    const d = await apiFetch('/api/mock-test/current/speaking-queue');
    queue = (d.questions || []).filter(q => q && q.question);
  } catch (e) {
    console.error('startSpeakingMockSession:', e);
    errMsg = e && e.message ? e.message : '';
  }
  const counts = [1, 2, 3].map(p => queue.filter(q => q.part === p).length);
  if (counts.some(n => !n)) { _showSpeakingMockLoadError(errMsg); return; }

  showScreen('screen-sequential');
  document.getElementById('seq-body')?.style.setProperty('display', 'none');
  const gate = document.createElement('div');
  gate.className = 'ssr';
  gate.id = 'mock-speaking-gate';
  gate.innerHTML = `<section class="ssr-card ssr-wait" style="max-width:620px;margin:40px auto">
      <div style="font-size:40px">🎙️</div>
      <h2 class="ssr-wait-title">Phần thi Speaking — đủ 3 Part như thi thật</h2>
      <p class="ssr-wait-text">Part 1: ${counts[0]} câu · Part 2: ${counts[1]} cue card (1 phút chuẩn bị, nói tối đa 2 phút) · Part 3: ${counts[2]} câu.<br>
      Giám khảo đọc từng câu hỏi, bạn trả lời ngay sau khi nghe. Mỗi câu được ghi âm để AI chấm từng câu và giáo viên nghe lại.</p>
      <button type="button" class="ssr-next-btn" id="mock-speaking-start" style="margin-top:18px">Bắt đầu phần Speaking</button>
    </section>`;
  document.getElementById('screen-sequential')?.prepend(gate);
  document.getElementById('mock-speaking-start')?.addEventListener('click', () => {
    gate.remove();
    state.seqIsFullMock = true;
    state.seqFromHomework = false;
    state._seqMockStep = true;
    beginSeqRun(queue, 'Bài thi thử — Speaking (Part 1 · 2 · 3)');
  }, { once: true });
}

// 🎤 Mindset midterm / final — the test's separate Speaking part (3–5′,
// no access code): its fixed questions (GET /api/wt1/exam/:code/speaking —
// a teacher's copy or the default set) run on the same multi-question
// engine as "Thi thử full" and are AI-graded as one session. The examiner
// starts after one tap (the browser only lets audio/mic start from a click).
async function startMindsetExamSpeaking(code) {
  state.practiceInited = true; // keep initPractice()/loadTopics() from running
  showScreen('screen-sequential');
  document.getElementById('seq-body')?.style.setProperty('display', 'none');
  const gate = document.createElement('div');
  gate.className = 'ssr';
  gate.id = 'mindset-speaking-gate';
  gate.innerHTML = '<section class="ssr-card ssr-wait mxs-gate"><div class="ssr-wait-text">Đang tải đề Speaking…</div></section>';
  // under the "Thoát" bar (prepending put the bar below the card)
  const seqScreen = document.getElementById('screen-sequential');
  const topbar = seqScreen && seqScreen.querySelector('.sp-topbar');
  if (topbar) topbar.after(gate); else seqScreen?.prepend(gate);
  _seqRunningClass(true); // the test starts here: 💡/💬 off on a phone
  let d;
  try {
    d = await apiFetch('/api/wt1/exam/' + encodeURIComponent(code) + '/speaking');
  } catch (e) {
    gate.innerHTML = `<section class="ssr-card ssr-wait mxs-gate">
        <div style="font-size:40px">😕</div>
        <h2 class="ssr-wait-title">Không mở được phần thi Speaking</h2>
        <p class="ssr-wait-text">${escHtml((e && e.message) || 'Thử lại sau nhé.')}</p>
        <a class="ssr-next-btn" style="margin-top:18px;display:inline-block;text-decoration:none" href="${mindsetExamUrl(code)}">Về bài thi</a>
      </section>`;
    return;
  }
  const queue = (d.questions || []).filter(q => q && q.question);
  if (!queue.length) return;
  _mindsetExam = { code, title: (d.lesson && d.lesson.title) || code, timing: d.timing || null };
  const T = _examTiming();
  const headerEl = document.getElementById('seq-header-title');
  if (headerEl) headerEl.textContent = `${_mindsetExam.title} — Speaking`;
  const progressEl = document.getElementById('seq-progress');
  if (progressEl) progressEl.textContent = `0/${queue.length}`;
  const count = (p) => queue.filter(q => q.part === p).length;
  const mins = (d.minutes ? `${d.minutes.min}–${d.minutes.max} phút nói` : '3–5 phút nói')
    + (T && T.part2Prep ? ` + tối đa ${_fmtSecs(T.part2Prep)} chuẩn bị Part 2` : '');
  gate.innerHTML = `<section class="ssr-card ssr-wait mxs-gate">
      <div class="mxs-gate-ic">🎤</div>
      <div class="ssr-wait-text mxs-gate-kicker">${escHtml(_mindsetExam.title)}</div>
      <h2 class="ssr-wait-title mxs-gate-title">Phần thi Speaking · ${mins}</h2>
      <ul class="mxs-gate-list">
        <li><span>💬</span><span><b>Part 1</b> · ${count(1)} câu${T ? ` · tối đa ${_fmtSecs(T.part1)}/câu` : ''}</span></li>
        <li><span>🗂️</span><span><b>Part 2</b> · ${count(2)} cue card · ${T ? `${_fmtSecs(T.part2Prep)} chuẩn bị, nói tối đa ${_fmtSecs(T.part2Speak)}` : '1 phút chuẩn bị, nói tối đa 2 phút'}</span></li>
        <li><span>💬</span><span><b>Part 3</b> · ${count(3)} câu${T ? ` · tối đa ${_fmtSecs(T.part3)}/câu` : ''}</span></li>
        <li><span>⏱️</span><span>Giám khảo đọc từng câu, bạn trả lời ngay. Hết giờ tự chuyển câu; nói xong sớm thì bấm <b>"Ghi nhận câu trả lời"</b>.</span></li>
        <li><span>🧑‍🏫</span><span>AI chấm từng câu, <b>giáo viên duyệt điểm rồi gửi kết quả</b> vào hộp thư. Đề cố định — thi lại vẫn là đề này.</span></li>
        <li><span>🎧</span><span>Nên đeo tai nghe, ngồi chỗ yên tĩnh. Không cần mã vào thi.</span></li>
      </ul>
      <button type="button" class="ssr-next-btn mxs-gate-start" id="mindset-speaking-start">Bắt đầu phần Speaking</button>
      <div class="mxs-gate-back"><a href="${mindsetExamUrl(code)}">← Về bài thi</a></div>
    </section>`;
  document.getElementById('mindset-speaking-start')?.addEventListener('click', () => {
    gate.remove();
    state.seqIsFullMock = true; // exam conditions: no dictionary / sentence lookup
    // given in Lớp học (mindset_exam_speaking, link has &hw=1): the results
    // say whether it counts — every question answered, no band needed
    state.seqFromHomework = new URLSearchParams(window.location.search).get('hw') === '1';
    const back = document.getElementById('seq-results-back');
    if (back) back.textContent = 'Về bài thi Mindset';
    beginSeqRun(queue, `${_mindsetExam.title} — Speaking`);
  }, { once: true });
}

// 🔁 "Thi lại" after handing in a Mindset exam's Speaking part: the same
// fixed questions from the start (a fresh page load = a clean run).
function _retakeMindsetSpeaking() {
  if (!_mindsetExam) return;
  const hw = new URLSearchParams(window.location.search).get('hw') === '1';
  window.location.href = '/app/speaking?mindsetExam=' + encodeURIComponent(_mindsetExam.code) + (hw ? '&hw=1' : '');
}

// 📋 The student's tries of this test's Speaking part (newest first), each
// with where it stands (AI đang chấm / chờ giáo viên duyệt / Band …),
// the criteria + teacher's note once released, and "Xem" (the review modal).
async function _renderMindsetTries(el, code, justSentId) {
  if (!el) return;
  el.innerHTML = '<div class="mxs-tries-h">📋 Lịch sử thi Speaking</div><div class="mxs-try-empty">Đang tải…</div>';
  let tries = [];
  try {
    const d = await apiFetch('/api/wt1/exam/' + encodeURIComponent(code));
    tries = (d.speaking && d.speaking.attempts) || [];
  } catch (_) {
    el.innerHTML = '';
    return;
  }
  if (!_alive || !el.isConnected) return;
  if (!tries.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="mxs-tries-h">📋 Lịch sử thi Speaking (${tries.length} lần)</div>` + tries.map((a, i) => {
    const st = tryStatus(a);
    const crit = critLine(a);
    const when = new Date(a.createdAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    const note = a.review && a.review.note
      ? `<div class="mxs-try-note"><b>💬 Giáo viên${a.review.reviewerName ? ' ' + escHtml(a.review.reviewerName) : ''}:</b> ${escHtml(a.review.note)}</div>` : '';
    return `<div class="mxs-try is-${st.tone}${a.id === justSentId ? ' is-new' : ''}">
      <div class="mxs-try-top"><b>Lần ${tries.length - i}</b>${a.id === justSentId ? ' <span class="mxs-try-new">vừa nộp</span>' : ''}<span class="mxs-try-when">${escHtml(when)}</span>
        <span class="mxs-badge is-${st.tone}">${escHtml(st.label)}</span></div>
      ${crit ? `<div class="mxs-try-crit">${escHtml(crit)}</div>` : ''}${note}
      <button type="button" class="mxs-try-open" data-mxs-open="${escHtml(a.id)}">${st.tone === 'done' ? 'Xem nhận xét chi tiết từng câu' : 'Xem bài đã nộp'} <i class="fas fa-chevron-right"></i></button>
    </div>`;
  }).join('');
  el.querySelectorAll('[data-mxs-open]').forEach((b) => b.addEventListener('click', () => openHistoryAttemptById(b.dataset.mxsOpen)));
}

// Full mock test — Speaking step could not be loaded with all 3 parts
// (network error, or the bank is missing a Part): say so and offer a retry —
// never fall back to a lone Part 2 cue card. The run stays on its Speaking
// step, so "Về trang chủ" keeps it for later.
function _showSpeakingMockLoadError(msg) {
  showScreen('screen-sequential');
  document.getElementById('seq-body')?.style.setProperty('display', 'none');
  document.getElementById('mock-speaking-gate')?.remove();
  const gate = document.createElement('div');
  gate.className = 'ssr';
  gate.id = 'mock-speaking-gate';
  gate.innerHTML = `<section class="ssr-card ssr-wait" style="max-width:620px;margin:40px auto">
      <div style="font-size:40px">⚠️</div>
      <h2 class="ssr-wait-title">Chưa tải được đề Speaking (Part 1 · 2 · 3)</h2>
      <p class="ssr-wait-text">${escHtml(msg || 'Lỗi mạng hoặc máy chủ. Hãy thử lại.')}<br>Bài thi thử của bạn vẫn được giữ ở phần Speaking.</p>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px">
        <button type="button" class="ssr-next-btn" id="mock-speaking-retry">Thử lại</button>
        <a class="ssr-next-btn" href="/app/" style="background:#64748b;text-decoration:none">Về trang chủ</a>
      </div>
    </section>`;
  document.getElementById('screen-sequential')?.prepend(gate);
  document.getElementById('mock-speaking-retry')?.addEventListener('click', () => {
    gate.remove();
    startSpeakingMockSession();
  }, { once: true });
}

// The single "finish the Speaking step / whole mock" affordance. Idempotent
// — created once the mock's Speaking run is submitted and just relabelled once an
// AI grade lands. A floating pill bottom-centre, nudged up off the peer-chat
// FAB.
function _ensureSpeakingMockFinish() {
  let btn = document.getElementById('mock-finish-btn');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'mock-finish-btn';
    btn.style.cssText = [
      'position:fixed', 'left:50%', 'bottom:20px', 'transform:translateX(-50%)',
      'z-index:2147483000', 'background:linear-gradient(135deg,#e53935,#c62828)',
      'color:#fff', 'border:none', 'border-radius:999px', 'padding:13px 26px',
      'font:800 14px inherit', 'cursor:pointer', 'box-shadow:0 6px 20px rgba(0,0,0,.3)',
      'max-width:92vw'
    ].join(';');
    btn.onclick = _finishMockSpeaking;
    document.body.appendChild(btn);
  }
  btn.textContent = state._mockSpeakingAttemptId
    ? 'Hoàn tất bài thi thử → xem kết quả'
    : 'Nộp & hoàn tất phần Nói';
}

// Ends the mock's Speaking step. If the answer was already AI-graded
// (analyzeTranscript set state._mockSpeakingAttemptId) we advance straight
// away; otherwise we create the SpeakingAttempt via /api/speaking/mock-submit
// (transcript optional — teacher grades it, or the server grades async if a
// transcript came through) and then advance.
async function _finishMockSpeaking() {
  // Don't finish out from under a live recording — the blob would be lost
  // and the mic stream would leak.
  if (state.isRecording || _audioOnlyRecording || state._recordBusy || _audioOnlyBusy) {
    showToast('Hãy bấm "Dừng" để kết thúc ghi âm trước khi hoàn tất phần Nói.', 'warn');
    return;
  }
  const btn = document.getElementById('mock-finish-btn');
  const ta = document.getElementById('transcript-textarea');
  const transcript = (ta && ta.value.trim()) || state.finalTranscript?.trim() || '';

  // The site's own dialog (was the browser's window.confirm)
  if (!state._mockSpeakingAttemptId && !transcript && !_lastRecordingBlob) {
    confirmDialog(
      'Chưa có câu trả lời',
      'Bạn chưa ghi âm và chưa nhập câu trả lời nào. Vẫn hoàn tất phần Nói?',
      () => _submitMockSpeaking(transcript),
      { confirmLabel: 'Hoàn tất', confirmClass: 'btn-danger' }
    );
    return;
  }
  return _submitMockSpeaking(transcript);
}

async function _submitMockSpeaking(transcript) {
  const btn = document.getElementById('mock-finish-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu…'; }

  try {
    let attemptId = state._mockSpeakingAttemptId;
    if (!attemptId) {
      const q = state.currentQuestion || {};
      const fields = {
        transcript,
        question: q.question || q.cueCard || '',
        questionId: q._id,
        topic: q.topic,
        part: q.part || 2,
        duration: state._frozenDurationSeconds || 0,
      };
      // With a recording: multipart, so the server saves it to History.
      let body;
      if (_lastRecordingBlob && _lastRecordingBlob.size > 0) {
        body = new FormData();
        Object.entries(fields).forEach(([k, v]) => { if (v != null && v !== '') body.append(k, v); });
        body.append('audio', _lastRecordingBlob, `answer.${_recordingExt(_lastRecordingBlob)}`);
      } else {
        body = JSON.stringify(fields);
      }
      const data = await apiFetch('/api/speaking/mock-submit', { method: 'POST', body });
      attemptId = data.attemptId || null;
      _keepLocalRecordingIfNotSaved(attemptId, data.audioUrl);
    }
    await window.MockTest.advance('speaking', attemptId);
  } catch (e) {
    console.error('_finishMockSpeaking:', e);
    showToast(e?.message || 'Không hoàn tất được phần Nói. Thử lại.', 'error');
    if (btn) { btn.disabled = false; _ensureSpeakingMockFinish(); }
  }
}

function _recordingInFlight() {
  return !!(state.isRecording || _audioOnlyRecording || state._recordBusy || _audioOnlyBusy);
}

// "Câu tiếp theo" under an answer: the next question of the list the
// student is working through (the old button jumped to a random question
// of the whole Part); random only when there is no list position.
function nextQuestion() {
  const pos = _navPosition(state.currentQuestion);
  if (pos) {
    const flat = pos.topics.flatMap(t => t.questions);
    const at = flat.findIndex(x => String(x._id) === String(state.currentQuestion._id));
    if (flat[at + 1]) { _navGo(flat[at + 1]); return; }
  }
  loadRandomQuestion();
}

async function loadRandomQuestion() {
  // Deliberately part-only (not scoped to the current group/topic) — the
  // backend's /random endpoint has no group filter, and "Random" reading
  // "any question in this Part" is the same behavior this always had.
  const params = [];
  if (state.partFilter !== 'all') params.push(`part=${state.partFilter}`);
  const qs = params.length ? '?' + params.join('&') : '';

  if (_recordingInFlight()) {
    showToast('Hãy bấm "Dừng" để kết thúc ghi âm trước khi chuyển câu.', 'warn');
    return;
  }
  try {
    const data = await apiFetch(`/api/speaking/random${qs}`);
    if (!data.question) { showToast('Không tìm thấy câu hỏi phù hợp.', 'warn'); return; }
    // Through selectQuestion (the old page set the question directly): the
    // "Câu trước / Câu sau" bar, the list highlight and the URL now follow
    // the random question instead of still showing the previous one.
    const fresh = (state.navTopics || []).flatMap(t => t.questions).find(x => String(x._id) === String(data.question._id));
    const box = Array.from(document.querySelectorAll('.tc-qbox')).find(el => el.dataset.id === String(data.question._id));
    selectQuestion(fresh || data.question, box || undefined);
  } catch (e) {
    console.error('loadRandomQuestion:', e);
    showToast('Không thể tải câu hỏi. Vui lòng thử lại.', 'error');
  }
}

function setQuestion(q) {
  state.currentQuestion = q;

  const partBadge  = document.getElementById('q-part-badge');
  const topicBadge = document.getElementById('q-topic-badge');
  const qText      = document.getElementById('q-text');
  const qCue       = document.getElementById('q-cue');

  if (partBadge)  partBadge.textContent  = `Part ${q.part}`;
  if (topicBadge) topicBadge.textContent = q.topic || '';
  if (qText)      qText.textContent      = q.question;
  if (qCue) {
    if (q.cueCard) { qCue.textContent = q.cueCard; qCue.style.display = 'block'; }
    else             qCue.style.display = 'none';
  }

  // Sample Answer — available for all 3 parts, each with its own shape
  // (see showSampleAnswer()); reset whenever the question changes so a
  // stale answer never carries over.
  const sampleBox = document.getElementById('sample-answer-box');
  if (sampleBox) { sampleBox.style.display = 'none'; sampleBox.dataset.forQuestion = ''; }
  _sampleAnswerText = '';

  // Hints box — same reset-on-question-change rule as the sample answer above.
  const hintsBox = document.getElementById('hints-box');
  if (hintsBox) { hintsBox.style.display = 'none'; hintsBox.dataset.forQuestion = ''; }

  // Scratch notes — same reset-on-question-change rule, but NOT cleared by
  // retryQuestion() (which calls resetPractice(), not setQuestion()), so
  // notes survive a retry of the same question.
  document.querySelectorAll('#notes-box .notes-textarea').forEach(ta => { ta.value = ''; });

  readQuestion();

  if (q.part === 2) {
    setTimeout(() => { if (state.currentQuestion === q) startPrepTimer(); }, 100);
  }

  setupDictionaryDouble('question-card', 'speaking-question');
  setupDictionaryDouble('transcript-textarea', 'speaking-transcript');

  // Slide the new question card in.
  const qCard = document.getElementById('question-card');
  if (qCard) { qCard.classList.remove('sp-q-enter'); void qCard.offsetWidth; qCard.classList.add('sp-q-enter'); }
}

// ──────────────────────────────────────────────────────
// Text-to-speech — shared by the single-question flow, sequential
// mode, and the full mock test below. Left-to-its-defaults, most
// browsers fall back to a robotic OS-level voice; explicitly picking
// a known natural-sounding engine (when the browser offers one) and
// a slightly faster, more conversational rate sounds far less robotic.
// ──────────────────────────────────────────────────────
let _ttsVoice = null;

function primeTtsVoice() {
  if (!('speechSynthesis' in window)) return;
  const load = () => {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length) _ttsVoice = pickNaturalVoice(voices);
  };
  load();
  // Chrome loads voices asynchronously — getVoices() can return [] on the
  // very first call, then fire this event once the real list is ready.
  window.speechSynthesis.onvoiceschanged = load;
}

function pickNaturalVoice(voices) {
  const preferredNames = [
    'Google US English',
    'Microsoft Aria Online (Natural) - English (United States)',
    'Microsoft Jenny Online (Natural) - English (United States)',
    'Microsoft Guy Online (Natural) - English (United States)',
    'Samantha',
    'Daniel',
    'Karen',
  ];
  for (const name of preferredNames) {
    const v = voices.find(v => v.name === name);
    if (v) return v;
  }
  // Any locally-installed (non-network) English voice beats an unknown default.
  const localEn = voices.find(v => v.lang?.startsWith('en') && v.localService);
  if (localEn) return localEn;
  return voices.find(v => v.lang?.startsWith('en')) || null;
}

let _speakSeq = 0;

function speakWithBrowserVoice(text, done) {
  if (!('speechSynthesis' in window)) { done(); return; }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang  = 'en-US';
  utter.rate  = 0.95;
  utter.pitch = 1.0;
  if (_ttsVoice) utter.voice = _ttsVoice;
  utter.onend = done;
  utter.onerror = done;
  setTimeout(done, 10000);
  window.speechSynthesis.speak(utter);
}

function stopExaminerSpeech() {
  _speakSeq++;
  if (window.WordAudio) window.WordAudio.stop();
  else window.speechSynthesis?.cancel();
}

// onEnd (optional) fires once the question has been read — used by sequential
// mode to delay starting recording until then (see loadSeqQuestion()). Guarded
// against firing twice; speakWithBrowserVoice() also has a timeout in case
// onend/onerror never arrive (a known flaky quirk in some browsers, e.g. after
// the tab was backgrounded).
function speakText(text, onEnd) {
  ++_speakSeq;
  let fired = false;
  const done = () => { if (!fired) { fired = true; if (onEnd) onEnd(); } };
  if (!text) { done(); return; }
  speakWithBrowserVoice(text, done);
}

function readQuestion() {
  const q = state.currentQuestion;
  if (!q) return;
  speakText(q.question);
}

// ──────────────────────────────────────────────────────
// Sample Answer (Part 1 only) — AI-generated 2-4 sentence model answer
// following the Opinion/Reason/Example structure with a natural filler
// word or discourse marker, per the coaching notes this was built from.
// ──────────────────────────────────────────────────────
let _sampleAnswerText = '';

// No reading the sample aloud while recording (2026-12-05): the instant a
// recording starts the Sample Answer box closes and its button stays locked
// until the recording ends (_finishRecordingUI / audio-only stop).
function _isRecordingNow() {
  return !!(state.isRecording || state._recordBusy || _audioOnlyRecording || _audioOnlyBusy);
}
const SAMPLE_BTN_TITLE = 'Xem câu trả lời mẫu';
function _lockSampleAnswer(locked) {
  const btn = document.getElementById('q-sample-btn');
  if (locked) {
    const box = document.getElementById('sample-answer-box');
    if (box) box.style.display = 'none';
    // Stop the "🔊 Nghe câu trả lời mẫu" read-aloud if it is what's playing.
    if (_sampleSpeakSeq && _sampleSpeakSeq === _speakSeq) { _sampleSpeakSeq = 0; stopExaminerSpeech(); }
  }
  if (btn) {
    btn.disabled = !!locked;
    btn.title = locked ? 'Đang thu âm — dừng thu âm rồi mới xem câu trả lời mẫu' : SAMPLE_BTN_TITLE;
  }
}

async function showSampleAnswer() {
  const q = state.currentQuestion;
  if (!q) return;

  const box    = document.getElementById('sample-answer-box');
  const textEl = document.getElementById('sample-answer-text');
  const btn    = document.getElementById('q-sample-btn');
  if (!box || !textEl || !btn) return;

  if (_isRecordingNow()) {
    _lockSampleAnswer(true);
    showToast('Đang thu âm — dừng thu âm rồi mới xem câu trả lời mẫu nhé.', 'warn');
    return;
  }

  // Toggle closed if it's already showing an answer for this exact question.
  if (box.style.display === 'block' && box.dataset.forQuestion === q.question) {
    box.style.display = 'none';
    return;
  }

  box.dataset.forQuestion = q.question;
  box.style.display = 'block';
  textEl.innerHTML = '<div class="spinner"></div>';
  btn.disabled = true;

  try {
    const data = await apiFetch('/api/speaking/sample-answer', {
      method: 'POST',
      body: JSON.stringify({ questionId: q._id, question: q.question, part: q.part, cueCard: q.cueCard || '' }),
    });
    _sampleAnswerText = data.sampleAnswer || '';
    textEl.textContent = _sampleAnswerText;
    // Recording started while the answer was loading — keep it hidden.
    if (_isRecordingNow()) box.style.display = 'none';
  } catch (e) {
    console.error('showSampleAnswer:', e);
    showToast('Không thể tạo câu trả lời mẫu. Vui lòng thử lại.', 'error');
    box.style.display = 'none';
  } finally {
    _lockSampleAnswer(_isRecordingNow());
  }
}

let _sampleSpeakSeq = 0;
function replaySampleAnswer() {
  if (!_sampleAnswerText || _isRecordingNow()) return;
  speakText(_sampleAnswerText);
  _sampleSpeakSeq = _speakSeq;
}

// ──────────────────────────────────────────────────────
// Hints (vocab generated alongside the sample answer, without revealing
// the sample text itself) — a lighter-touch nudge a student can reach for
// before jumping straight to the full Sample Answer. Mirrors
// showSampleAnswer()'s toggle-closed/loading/error handling exactly.
// ──────────────────────────────────────────────────────
async function showHints() {
  const q = state.currentQuestion;
  if (!q) return;

  const box   = document.getElementById('hints-box');
  const btn   = document.getElementById('q-hints-btn');
  if (!box || !btn) return;

  if (box.style.display === 'block' && box.dataset.forQuestion === q.question) {
    box.style.display = 'none';
    return;
  }

  box.dataset.forQuestion = q.question;
  box.style.display = 'block';
  document.getElementById('hints-vocab').innerHTML = '<div class="spinner"></div>';
  btn.disabled = true;

  try {
    const data = await apiFetch('/api/speaking/hints', {
      method: 'POST',
      body: JSON.stringify({ questionId: q._id, question: q.question, part: q.part, cueCard: q.cueCard || '' }),
    });
    renderHints(data.hints);
    if (window.AskLulu) window.AskLulu.say(btn, 'Thử dùng mấy từ này khi trả lời xem sao nè 🍊');
  } catch (e) {
    console.error('showHints:', e);
    showToast('Không thể tạo gợi ý. Vui lòng thử lại.', 'error');
    box.style.display = 'none';
  } finally {
    btn.disabled = false;
  }
}

function renderHints(hints) {
  const vocabEl = document.getElementById('hints-vocab');
  const vocab = hints?.vocab || [];

  vocabEl.innerHTML = vocab.length
    ? vocab.map(v => `<span class="hint-chip">${escHtml(v)}</span>`).join('')
    : '<span class="hints-empty">Không có gợi ý từ vựng.</span>';
}

function resetPractice() {
  clearAllTimers();
  state._userStoppedRecording = true; // abandon this session — don't let onend auto-restart it
  if (state.isRecording && state.recognition) state.recognition.stop();
  state.isRecording    = false;
  state._recordBusy    = false; // force-stopping here, outside toggleRecord()'s own flow
  // Abandoning mid-recording — release the mic stream now rather than
  // relying on a maybe-fires onend. Guarded so it's a no-op if the normal
  // stop path already finalized it. The blob isn't kept: this session is gone.
  if (!state._recordingFinalized) { state._recordingFinalized = true; _stopAudioCapture(); }
  state.recordStartTime = null;
  state._frozenDurationSeconds = 0;
  state._analyzing      = false;
  _audioOnlyRecording   = false;
  _lockSampleAnswer(false);
  // A retry in mock mode must re-submit the NEW answer, not silently advance
  // with the previously-graded attempt id.
  state._mockSpeakingAttemptId = null;
  state._answerSaved = false;
  const savedNote = document.getElementById('fb-saved-note');
  if (savedNote) savedNote.hidden = true;
  // Without this, an async onend still in flight from the abandoned
  // recording (recognition.stop() above is async) fires _finishRecordingUI()
  // afterward, sees the just-cleared textarea empty, and repopulates it with
  // this now-stale transcript from the question being left.
  state.finalTranscript = '';

  hidePrepTimer();
  hideSpeakCountdown();

  // Reset UI
  const ta          = document.getElementById('transcript-textarea');
  const btnAnalyze  = document.getElementById('btn-analyze');
  const fbSection   = document.getElementById('feedback-section');
  const interim     = document.getElementById('transcript-interim');
  const recStatus   = document.getElementById('rec-status');
  const btnRecord   = document.getElementById('btn-record');
  const elapsed     = document.getElementById('rec-elapsed');
  const recIcon     = document.getElementById('rec-icon');
  const recLabel    = document.getElementById('rec-label');

  if (ta)         ta.value           = '';
  if (btnAnalyze) btnAnalyze.disabled = true;
  if (fbSection)  fbSection.style.display = 'none';
  if (interim)    interim.textContent = '';
  if (recStatus)  { recStatus.textContent = 'Nhấn để ghi âm'; recStatus.classList.remove('live'); }
  if (btnRecord)  { btnRecord.classList.remove('recording'); btnRecord.disabled = false; }
  if (elapsed)    elapsed.classList.add('hidden');
  if (recIcon)    { recIcon.className = 'fas fa-microphone rec-mic'; }
  if (recLabel)   recLabel.textContent = 'Bắt đầu';
  setTranscriptView('editable');

  // New question → any previous recording no longer applies
  _lastRecordingBlob = null;
  const playbackBtn = document.getElementById('btn-playback-recording');
  if (playbackBtn) playbackBtn.classList.add('hidden');
}

function retryQuestion() {
  resetPractice();
  if (state.currentQuestion?.part === 2) {
    setTimeout(() => { if (state.currentQuestion?.part === 2) startPrepTimer(); }, 100);
  }
}

function clearTranscript() {
  const ta = document.getElementById('transcript-textarea');
  if (ta) ta.value = '';
  const btn = document.getElementById('btn-analyze');
  if (btn) btn.disabled = true;
  setTranscriptView('editable');
}

// #transcript-box has three view modes (see the comment on it in
// speaking.html): 'editable' (default — plain textarea, student can type),
// 'locked' (recording or waiting on the AI — nothing shown, so the student
// isn't reading a live caption of their own speech, or quietly fixing a
// mis-heard word before it's graded), 'result' (AI graded it — read-only
// #transcript-display with mistakes highlighted inline + score pills).
function setTranscriptView(mode) {
  const box = document.getElementById('transcript-box');
  if (!box) return;
  box.classList.remove('tb-locked', 'tb-result');
  if (mode === 'locked' || mode === 'result') box.classList.add(mode === 'locked' ? 'tb-locked' : 'tb-result');
  // The live interim caption sits outside #transcript-box (see
  // speaking.html) — hide it for the same reason 'locked' hides the
  // textarea, so recording no longer live-captions the student's speech.
  document.getElementById('transcript-interim')?.classList.toggle('hidden', mode === 'locked');
}

// Wraps each fb.mistakes[i].original occurrence found in `text` with a
// struck-through span followed by the corrected text, so the graded
// transcript reads like "...laid my hand ~~at~~ on a pencil..." instead of
// a separate list the student has to cross-reference against the sentence.
// Matches are found against the plain text first (not iteratively against
// already-HTML'd output) and applied non-overlapping, oldest-first, so two
// mistakes can't corrupt each other's markup or double-claim the same words.
// A mistake whose `original` doesn't literally appear in the transcript
// (paraphrased by the AI) is silently skipped here — it still shows in the
// "Lỗi cần sửa" list below, just without the inline highlight.
function buildHighlightedTranscript(text, mistakes) {
  if (!text) return '';
  if (!mistakes || !mistakes.length) return escHtml(text);
  const claimed = [];
  const overlaps = (s, e) => claimed.some(([cs, ce]) => s < ce && e > cs);
  mistakes.forEach(m => {
    const needle = String(m.original || '').trim();
    if (!needle) return;
    let idx = text.indexOf(needle);
    while (idx !== -1 && overlaps(idx, idx + needle.length)) idx = text.indexOf(needle, idx + 1);
    if (idx === -1) return;
    claimed.push([idx, idx + needle.length, m]);
  });
  claimed.sort((a, b) => a[0] - b[0]);
  let out = '', cursor = 0;
  claimed.forEach(([s, e, m]) => {
    out += escHtml(text.slice(cursor, s));
    out += `<s class="tb-err">${escHtml(text.slice(s, e))}</s> <span class="tb-fix">${escHtml(m.corrected || '')}</span>`;
    cursor = e;
  });
  out += escHtml(text.slice(cursor));
  return out;
}

function renderTranscriptScorePills(fb) {
  const items = [
    ['Trôi chảy', fb.fluency], ['Từ vựng', fb.vocabulary],
    ['Ngữ pháp', fb.grammar], ['Phát âm', fb.pronunciation],
  ].filter(([, v]) => v != null);
  return items.map(([label, val]) =>
    `<span class="tb-scorepill" data-band="${bandColor(val)}">${escHtml(label)}: ${val}</span>`).join('');
}

// Prep timer, speak countdown, and elapsed timer moved to
// js/speaking-timer.js (loaded before this file — see speaking.html).

// ──────────────────────────────────────────────────────
// Web Speech API
// ──────────────────────────────────────────────────────
// Called when the recording session is truly over (student pressed Stop,
// or the browser ended it and we've given up trying to seamlessly resume)
// — resets the recording UI and finalizes the transcript into the textarea.
function _finishRecordingUI() {
  state.isRecording = false;
  state._recordBusy = false;
  // Clears a session that recognition.onerror degraded to audio-only
  // (_audioOnlyRecording = true) and that then got force-ended through this
  // path instead of _toggleAudioOnlyRecording()'s own stop branch — e.g. the
  // Part 2 2-min timer or the 8s start watchdog. Without this the flag would
  // stay stuck true, making the NEXT record click misread as "stop" instead
  // of starting a new recording. A no-op for the ordinary (never-degraded)
  // recognition flow, which never sets this flag to begin with.
  _audioOnlyRecording = false;
  state._frozenDurationSeconds = getElapsedSeconds();
  stopElapsedTimer();
  hideSpeakCountdown();
  if (!_audioOnlyBusy) _lockSampleAnswer(false); // recording over — Sample Answer allowed again

  // Finalize the raw-audio capture exactly once per session, whatever ended
  // the recording — manual Stop already does this in toggleRecord(), but a
  // recording that ended any OTHER way (Part 2's 2-min timer, the restart
  // cap on a flaky mic, a fatal onerror, the 8s watchdog) previously never
  // stopped the MediaRecorder: the mic stream leaked (browser mic indicator
  // stuck on, next attempt could hit "micro đang được dùng") and no
  // playback blob was produced, so History had no audio for that attempt.
  if (!state._recordingFinalized) {
    state._recordingFinalized = true;
    _stopAudioCapture().then(blob => {
      // Late catch of the mic conflict (_onMicConflict normally fires
      // mid-answer): words were recognised but the recording is silent.
      // Don't upload silence as "the recording" — keep the transcript, and
      // record audio-only from the next answer on.
      if (blob && blob._silent && _wordCount(state.finalTranscript) >= 3) {
        _rememberMicConflict();
        blob = null;
        showToast('Bản ghi âm lần này bị trống (máy không cho vừa nhận diện giọng nói vừa ghi âm). Từ lần sau hệ thống sẽ chỉ ghi âm — hãy ghi âm lại để giáo viên nghe được bài nói.', 'warn', 9000);
      }
      _lastRecordingBlob = blob;
      const pb = document.getElementById('btn-playback-recording');
      if (pb) pb.classList.toggle('hidden', !blob);
      // Audio captured but no live transcript (mobile Safari/iOS, flaky
      // mobile STT, blocked recognition service) — the student can still
      // analyze: the server transcribes the recording. Enable the button
      // and say so, since the blob only resolves here, after the sync
      // button-enable check below has already run.
      const _ta  = document.getElementById('transcript-textarea');
      const _btn = document.getElementById('btn-analyze');
      const _rs  = document.getElementById('rec-status');
      if (blob && blob.size > 0 && _btn && (!_ta || !_ta.value.trim())) {
        _btn.disabled = false;
        if (_rs) _rs.textContent = '✓ Ghi âm hoàn tất — bấm "Phân tích" để AI nghe và chép lại lời thoại';
      }
    });
  }

  const recIcon   = document.getElementById('rec-icon');
  const recLabel  = document.getElementById('rec-label');
  const recStatus = document.getElementById('rec-status');
  const btnRecord = document.getElementById('btn-record');
  const interimEl = document.getElementById('transcript-interim');
  const ta        = document.getElementById('transcript-textarea');
  const btn       = document.getElementById('btn-analyze');

  if (recIcon)   recIcon.className  = 'fas fa-microphone rec-mic';
  if (recLabel)  recLabel.textContent = 'Bắt đầu';
  if (recStatus) recStatus.classList.remove('live');
  if (btnRecord) { btnRecord.classList.remove('recording'); btnRecord.disabled = false; }
  if (interimEl) interimEl.textContent = '';
  if (ta) ta.classList.remove('sp-rec-live');

  if (ta && !ta.value.trim() && state.finalTranscript.trim()) ta.value = state.finalTranscript.trim();

  if (ta && ta.value.trim()) {
    if (btn) btn.disabled = false;
    if (recStatus) recStatus.textContent = '✓ Ghi âm hoàn tất';
  } else if (_lastRecordingBlob && _lastRecordingBlob.size > 0) {
    // No transcript but we have audio → analyzable (server transcribes).
    // The blob may also land a moment later via the _stopAudioCapture()
    // promise above, which repeats this enable.
    if (btn) btn.disabled = false;
    if (recStatus) recStatus.textContent = '✓ Ghi âm hoàn tất — bấm "Phân tích" để AI nghe và chép lại lời thoại';
  } else {
    if (recStatus) recStatus.textContent = 'Ghi âm đã dừng';
  }
}

function setupRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  state.recognition = new SR();
  state.recognition.lang           = 'en-US';
  state.recognition.continuous     = true;
  state.recognition.interimResults = true;

  state.recognition.onstart = () => {
    const recIcon   = document.getElementById('rec-icon');
    const recLabel  = document.getElementById('rec-label');
    const recStatus = document.getElementById('rec-status');
    const btnRecord = document.getElementById('btn-record');

    if (recIcon)   recIcon.className  = 'fas fa-stop rec-mic';
    if (recLabel)  recLabel.textContent = 'Dừng';
    if (recStatus) { recStatus.textContent = '🔴 Đang ghi âm...'; recStatus.classList.add('live'); }
    if (btnRecord) { btnRecord.classList.add('recording'); btnRecord.disabled = false; }
    document.getElementById('transcript-textarea')?.classList.add('sp-rec-live');
    state._recordBusy = false;

    // Only (re)start the timers on the genuine first start of this session.
    // state._recognitionEverStarted is already true by the time onstart
    // fires again after a transparent auto-restart (see onend below), so the
    // elapsed/countdown timers keep running through the gap instead of
    // resetting. (Raw-audio capture is started in _startRecordingGuarded(),
    // independent of the recognition engine — see the comment there.)
    if (!state._recognitionEverStarted) {
      state._recognitionEverStarted = true;
      startElapsedTimer();
      startSpeakCountdown();
    }
  };

  state.recognition.onresult = (e) => {
    // Real speech came through this session, so the mic/recognition is
    // clearly alive — reset the restart-attempt counter (see onend below).
    // Without this, the cap counts restarts across the ENTIRE recording, so
    // Chrome's routine ~10-15s auto-restarts during a long, healthy Part 2
    // answer with a few natural pauses would exhaust the cap and cut the
    // recording off around a minute in — long before the actual 2-minute
    // limit — which is exactly what students were reporting.
    state._restartAttempts = 0;
    if (state._micConflictAbort) return; // this take was thrown away — see _onMicConflict()
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) state.finalTranscript += t + ' ';
      else interim += t;
    }
    // Speech-to-text hears words but the recording is flat silence: this
    // device can't do both — switch it to audio-only before the student
    // finishes an answer the teacher could never listen to.
    if (state.isRecording && _recordingLooksSilent(state.finalTranscript + ' ' + interim)) {
      _onMicConflict();
      return;
    }
    const interimEl = document.getElementById('transcript-interim');
    if (interimEl) interimEl.textContent = interim;

    const cleaned = state.finalTranscript.trim();
    if (cleaned) {
      const ta = document.getElementById('transcript-textarea');
      if (ta) ta.value = cleaned;
      const btn = document.getElementById('btn-analyze');
      if (btn) btn.disabled = false;
    }
  };

  state.recognition.onend = () => {
    // The speech-to-text SERVICE turned out to be unreachable this session
    // (onerror below flagged it) — recognition itself is done for good
    // (restarting would just hit the same network/service error again), but
    // the raw audio capture keeps running independently. Don't tear the
    // recording down here; the student stops it manually and the click
    // routes through _toggleAudioOnlyRecording() (see onerror).
    if (state._recognitionUnavailable) return;

    // Chrome can end a "continuous" recognition session on its own — a brief
    // pause while thinking, or just a long Part 2 monologue, is enough to
    // trigger it. That's not the student choosing to stop, so transparently
    // resume instead of cutting their transcript off mid-answer. Capped at
    // 6 CONSECUTIVE attempts with no speech captured in between (onresult
    // resets the counter) so a genuinely dead mic doesn't loop forever —
    // previously the cap counted restarts across the whole recording, so a
    // healthy long Part 2 answer with a few natural pauses could exhaust it
    // and get cut off around a minute in, well before the real 2-minute limit.
    if (state.isRecording && !state._userStoppedRecording && state._restartAttempts < 6) {
      state._restartAttempts++;
      const recStatus = document.getElementById('rec-status');
      if (recStatus) recStatus.textContent = '🔄 Đang kết nối lại micro...';
      setTimeout(() => {
        if (!state.isRecording || state._userStoppedRecording) return; // stopped while we waited
        try {
          state.recognition.start();
        } catch (e) {
          _finishRecordingUI();
        }
      }, 250);
      return;
    }
    _finishRecordingUI();
  };

  state.recognition.onerror = (e) => {
    console.error('Speech error:', e.error);
    // "no-speech" fires during an ordinary pause (thinking, breathing) —
    // not a real failure. Let onend's own restart-or-stop logic decide;
    // treating it as fatal here would kill the recording on every pause.
    if (e.error === 'no-speech') return;

    const msgs = {
      'not-allowed': 'Bạn chưa cấp quyền micro. Vui lòng cho phép trong cài đặt trình duyệt.',
      // "network" here = the browser's speech-to-text SERVICE is unreachable,
      // not the mic. Brave / Firefox / some privacy setups block Google's
      // speech backend entirely, so this fires every time. The recording
      // itself is fine (it's captured separately) — the student can still gõ
      // transcript và bấm Phân tích.
      'network':     'Trình duyệt không kết nối được dịch vụ nhận dạng giọng nói (hay gặp trên Brave/Firefox). Bản ghi âm vẫn tiếp tục — cứ nói bình thường, bấm "Dừng" khi xong rồi gõ lại lời thoại vào ô Transcript.',
      'audio-capture': 'Không tìm thấy micro, hoặc micro đang được ứng dụng khác sử dụng.',
      'service-not-allowed': 'Dịch vụ nhận dạng giọng nói bị chặn trong trình duyệt này. Bản ghi âm vẫn tiếp tục — cứ nói bình thường, bấm "Dừng" khi xong rồi gõ lại lời thoại vào ô Transcript.',
    };
    const message = msgs[e.error] || `Lỗi ghi âm (${e.error}). Vui lòng thử lại.`;
    const recStatus = document.getElementById('rec-status');

    // 'network' / 'service-not-allowed' mean only the live-transcript SERVICE
    // is unreachable — the mic and raw audio capture (started independently
    // in _startRecordingGuarded) are unaffected. Previously this fell through
    // to the same _finishRecordingUI() as a real mic failure below, which
    // stopped the raw capture within a second or two of the error (recognition
    // hits this almost immediately when the service is blocked outright, e.g.
    // Brave) — cutting the recording short while telling the student it "vẫn
    // được lưu". Degrade to audio-only instead: keep the mic/elapsed timer
    // running, and let the student's own "Dừng" click end it, same as the
    // browsers-without-SpeechRecognition fallback (_toggleAudioOnlyRecording).
    if ((e.error === 'network' || e.error === 'service-not-allowed') && state.isRecording && !state._recognitionUnavailable) {
      state._recognitionUnavailable = true;
      _audioOnlyRecording = true;
      if (recStatus) recStatus.textContent = message;
      showToast(message, 'error', 7000);
      return;
    }

    if (recStatus) recStatus.textContent = message;
    // Previously only the small status line above changed — easy to miss,
    // and exactly why "bấm mic nhưng không ghi âm được" looked like nothing
    // happened at all. A toast makes a real failure impossible to miss.
    showToast(message, 'error');
    state._userStoppedRecording = true; // a real error — don't let onend try to resume
    _finishRecordingUI();
  };
}

// ──────────────────────────────────────────────────────
// Raw audio capture (separate from SpeechRecognition, which does its own
// internal audio handling but never exposes the stream/blob) — lets the
// student play back their actual recording, stored locally via
// js/speaking-audio-store.js. Best-effort throughout: if getUserMedia or
// MediaRecorder isn't available/permitted, transcription still works
// exactly as before, the student just doesn't get a playback button.
// ──────────────────────────────────────────────────────
let _mediaRecorder = null;
let _mediaStream = null;
let _lastRecordingBlob = null;
let _captureStarting = null; // getUserMedia still pending — see _startAudioCapture
let _captureErrorName = '';  // why the last _startAudioCapture failed ('' = it didn't) — _seqMicProblem

// ── Mic-conflict guard ────────────────────────────────────
// On some devices (seen on phones: 2 of 161 saved recordings, 2026-11-14)
// the mic can't feed the browser's speech-to-text AND our MediaRecorder at
// once: speech-to-text hears the student, the recording is pure silence —
// so the teacher had nothing to listen to. A level meter on the recorder's
// own stream spots that within a few seconds (words recognised, recorder
// flat). The device is then remembered and every later answer is recorded
// audio-only (the server transcribes it), which always keeps the recording.
const MIC_CONFLICT_KEY = 'ews_sp_mic_conflict';
const SILENT_PEAK = 0.002;  // RMS; real speech is ~0.02–0.3, a starved track is ~0
const VOICE_LEVEL = 0.02;   // RMS that counts as "the student is talking"
const LEVEL_TICK_MS = 200;
function _micConflictKnown() {
  try { return localStorage.getItem(MIC_CONFLICT_KEY) === '1'; } catch (_) { return false; }
}
function _rememberMicConflict() {
  try { localStorage.setItem(MIC_CONFLICT_KEY, '1'); } catch (_) {}
}
function _wordCount(s) { return String(s || '').split(/\s+/).filter(Boolean).length; }

// One AudioContext for the whole page, resumed from a click (primeAudioMeter)
// so a recording that starts later without a gesture (Part 2 prep timer,
// the sequential run after the question is read) can still be measured.
let _meterCtx = null;
function _primeAudioMeter() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!_meterCtx) _meterCtx = new AC();
    if (_meterCtx.state === 'suspended') _meterCtx.resume().catch(() => {});
  } catch (_) { _meterCtx = null; }
}

let _level = null; // { src, timer, peak, samples, startedAt, onVoice }
function _startLevelMeter(stream) {
  _stopLevelMeter();
  try {
    _primeAudioMeter();
    if (!_meterCtx) return;
    const src = _meterCtx.createMediaStreamSource(stream);
    const an = _meterCtx.createAnalyser();
    an.fftSize = 2048;
    src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const lv = { src, peak: 0, samples: 0, voiced: 0, startedAt: Date.now(), onVoice: null };
    lv.timer = setInterval(() => {
      if (!_meterCtx || _meterCtx.state !== 'running') return; // a suspended context reads 0 — not evidence
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      lv.samples++;
      if (rms > lv.peak) lv.peak = rms;
      if (rms > VOICE_LEVEL) lv.voiced++;
      if (rms > VOICE_LEVEL && lv.onVoice) { const f = lv.onVoice; lv.onVoice = null; f(); }
    }, LEVEL_TICK_MS);
    _level = lv;
  } catch (e) {
    console.warn('_startLevelMeter:', e.message);
    _level = null;
  }
}
function _stopLevelMeter() {
  const lv = _level;
  _level = null;
  if (!lv) return null;
  clearInterval(lv.timer);
  try { lv.src.disconnect(); } catch (_) {}
  return { peak: lv.peak, measured: lv.samples >= 5, voicedMs: lv.voiced * LEVEL_TICK_MS };
}
// True once it's clear the recorder is getting silence while speech-to-text
// is hearing words — the mic conflict described above.
function _recordingLooksSilent(heardText) {
  const lv = _level;
  if (!lv || lv.samples < 10 || Date.now() - lv.startedAt < 2500) return false;
  return _wordCount(heardText) >= 3 && lv.peak < SILENT_PEAK;
}

function _startAudioCapture() {
  if (!('MediaRecorder' in window) || !navigator.mediaDevices?.getUserMedia) return Promise.resolve();
  if (_mediaRecorder) return Promise.resolve(); // idempotent — already capturing this session
  if (_captureStarting) return _captureStarting;
  _captureStarting = (async () => {
    try {
      // Explicit constraints (not just `audio: true`) — without these, some
      // browsers/devices don't enable echo cancellation by default, so the
      // recording picks up its own speaker output as a faint echo, especially
      // noticeable on laptops without headphones (student report).
      _mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const chunks = [];
      _mediaRecorder = new MediaRecorder(_mediaStream);
      _mediaRecorder._chunks = chunks; // per-recorder, so a stop still finishing can't mix with the next answer
      _mediaRecorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      // Timeslice: flush a chunk every second so an abrupt end (tab close,
      // crash, forced stop) still leaves a usable blob instead of nothing.
      _mediaRecorder.start(1000);
      _startLevelMeter(_mediaStream);
      _captureErrorName = '';
    } catch (e) {
      console.warn('_startAudioCapture:', e.name, e.message);
      _captureErrorName = (e && e.name) || 'Error';
      // If getUserMedia already resolved but `new MediaRecorder()` then threw
      // (unsupported container on some browsers), the mic stream is live and
      // would leak — release it before dropping the ref.
      try { _mediaStream?.getTracks().forEach(t => t.stop()); } catch (_) {}
      _mediaRecorder = null;
      _mediaStream = null;
      // Mic permission / hardware problems are the #1 "recording doesn't work"
      // report — say what's actually wrong instead of failing silently.
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
        showToast('Trình duyệt đang chặn micro. Bấm biểu tượng khoá 🔒 trên thanh địa chỉ → cho phép Micro → tải lại trang.', 'error', 7000);
      } else if (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError') {
        showToast('Không tìm thấy micro nào. Hãy cắm tai nghe/micro rồi thử lại.', 'error', 6000);
      } else if (e.name === 'NotReadableError' || e.name === 'TrackStartError') {
        showToast('Micro đang bị ứng dụng khác chiếm (Zoom, Meet…). Đóng ứng dụng đó rồi thử lại.', 'error', 6000);
      }
    }
  })().finally(() => { _captureStarting = null; });
  return _captureStarting;
}

// Resolves the recorded Blob (or null). The recorder is detached at once, so
// the next answer's capture can start while this one is still finishing.
// blob._silent = the level meter measured nothing but silence throughout.
function _stopAudioCapture() {
  if (_captureStarting) return _captureStarting.then(() => _stopAudioCapture());
  const recorder = _mediaRecorder;
  const stream = _mediaStream;
  if (!recorder) return Promise.resolve(null);
  _mediaRecorder = null;
  _mediaStream = null;
  const lvl = _stopLevelMeter();
  return new Promise(resolve => {
    const release = () => { try { stream?.getTracks().forEach(t => t.stop()); } catch (_) {} };
    recorder.onstop = () => {
      const chunks = recorder._chunks || [];
      const blob = chunks.length ? new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }) : null;
      if (blob) {
        blob._silent = !!(lvl && lvl.measured && lvl.peak < SILENT_PEAK);
        blob._voicedMs = lvl && lvl.measured ? lvl.voicedMs : null; // null = not measured
      }
      release();
      resolve(blob);
    };
    try { recorder.stop(); } catch (e) { release(); resolve(null); }
  });
}

// Single-question flow: the mic conflict showed up mid-answer. Throw this
// take away (its recording is silent), remember the device, and let the
// student answer again — this time audio-only (toggleRecord routes there).
const MIC_CONFLICT_MSG = 'Máy của bạn không cho vừa nhận diện giọng nói vừa ghi âm nên bản ghi bị trống. Đã chuyển sang chế độ chỉ ghi âm (AI sẽ tự chép lại lời bạn nói) — hãy bấm micro và trả lời lại từ đầu.';
function _onMicConflict() {
  _rememberMicConflict();
  state._micConflictAbort = true;
  state._userStoppedRecording = true;
  state.isRecording = false;
  try { state.recognition.stop(); } catch (_) {} // stop, not abort: abort fires an "aborted" error toast
  state._recordingFinalized = true; // _finishRecordingUI must not keep the silent blob
  _stopAudioCapture();
  state.finalTranscript = '';
  const ta = document.getElementById('transcript-textarea');
  if (ta) ta.value = '';
  _lastRecordingBlob = null;
  _finishRecordingUI();
  const btn = document.getElementById('btn-analyze');
  if (btn) btn.disabled = true;
  const recStatus = document.getElementById('rec-status');
  if (recStatus) recStatus.textContent = '⚠️ ' + MIC_CONFLICT_MSG;
  showToast(MIC_CONFLICT_MSG, 'warn', 9000);
}

function _recordingExt(blob) {
  const t = (blob && blob.type) || '';
  return t.includes('ogg') ? 'ogg' : t.includes('mp4') ? 'm4a' : 'webm';
}

// The server saves the recording to History (R2, kept 3 months) and returns
// its audioUrl. Only when it couldn't (upload failed / no cloud storage) keep
// a same-device copy in IndexedDB, keyed by the attempt, as before.
function _keepLocalRecordingIfNotSaved(attemptId, audioUrl) {
  if (audioUrl || !attemptId || !_lastRecordingBlob || !window.SpeakingAudioStore) return;
  window.SpeakingAudioStore.saveAudioRecording(attemptId, _lastRecordingBlob);
}

let _playbackAudio = null;

function _setPlaybackBtnState(playing) {
  const btn = document.getElementById('btn-playback-recording');
  if (!btn) return;
  btn.classList.toggle('playing', playing);
  btn.innerHTML = playing
    ? '<i class="fas fa-stop"></i> Đang phát...'
    : '<i class="fas fa-play"></i> Nghe lại bản ghi âm';
}

function playbackRecording() {
  // Second click while already playing = stop.
  if (_playbackAudio) {
    _playbackAudio.pause();
    return;
  }
  if (!_lastRecordingBlob) return;
  const url = URL.createObjectURL(_lastRecordingBlob);
  const audio = new Audio(url);
  _playbackAudio = audio;
  _setPlaybackBtnState(true);

  const cleanup = () => {
    URL.revokeObjectURL(url);
    _playbackAudio = null;
    _setPlaybackBtnState(false);
  };
  audio.addEventListener('ended', cleanup);
  audio.addEventListener('pause', cleanup);
  audio.play().catch(() => {
    cleanup();
    showToast('Không thể phát lại bản ghi âm.', 'error');
  });
}

// Shared guarded-start — used by toggleRecord()'s start branch AND the
// Part 2 prep-timer's auto-start/skip (startPrepTimer/skipPrep in
// speaking-timer.js). Those two used to call state.recognition.start() and
// set state.isRecording = true directly, bypassing the _recordBusy race
// guard built for toggleRecord() — leaving a window where the record button
// still showed "Bắt đầu" (idle) but state.isRecording was already true, so a
// student clicking it there silently STOPPED a recording they didn't know
// had started (student UI audit follow-up, 2026-07-26). Self-contained/
// idempotent — safe to call from any of the three sites with no pre-check.
function _startRecordingGuarded() {
  if (state.isRecording || state._recordBusy || _audioOnlyRecording || _audioOnlyBusy) return;
  // No speech-to-text (iPhone Safari, Firefox): record audio-only, as the
  // mic button does. The old page returned here, so the end of Part 2's
  // 1-minute prep (and "Bỏ qua") started nothing on those browsers.
  if (!state.recognition) {
    if ('MediaRecorder' in window && navigator.mediaDevices?.getUserMedia) {
      setTranscriptView('locked');
      _toggleAudioOnlyRecording();
    }
    return;
  }
  // A device known to starve the recorder while speech-to-text runs
  // (_micConflictKnown) records audio-only — the server transcribes it.
  if (_micConflictKnown() && !_audioOnlyRecording) {
    setTranscriptView('locked');
    _toggleAudioOnlyRecording();
    return;
  }
  const btnRecord = document.getElementById('btn-record');
  state._recordBusy = true;
  if (btnRecord) btnRecord.disabled = true;
  _lockSampleAnswer(true); // hide the Sample Answer the moment recording starts
  try {
    state._micConflictAbort = false;
    state._userStoppedRecording = false;
    state._restartAttempts = 0;
    state._recognitionEverStarted = false;
    state._recognitionUnavailable = false; // reset from any prior degraded (audio-only) session
    state._recordingFinalized = false; // guards the one-shot _stopAudioCapture()
    state._frozenDurationSeconds = 0;
    state.finalTranscript = '';
    state.recognition.start();
    state.isRecording = true;
    _lastRecordingBlob = null;
    document.getElementById('btn-playback-recording')?.classList.add('hidden');
    // Raw-audio capture (for the playback button + the mock's teacher-graded
    // recording) runs INDEPENDENTLY of SpeechRecognition. It used to be fired
    // from recognition.onstart, so when the browser has no SpeechRecognition
    // (Firefox / Safari / iOS) or its recognition service is unreachable, no
    // audio was ever captured and — in a mock — the student couldn't finish.
    // Starting it here decouples the two. _startAudioCapture() is idempotent
    // and best-effort, so a rare getUserMedia contention just no-ops.
    _startAudioCapture();
    // state._recordBusy / btnRecord.disabled are cleared in onstart, not
    // here — the click isn't "done" until the engine confirms it's live.

    // Backstop for when the browser's speech engine never calls back at
    // all (e.g. can't reach its recognition service — same class of
    // "browser API just hangs" issue speakText() above already guards
    // against with its own 10s timeout). Without this, that failure mode
    // would leave the button disabled forever with zero feedback, which
    // is worse than the original bug.
    const watchdogToken = ++state._recordWatchdogToken;
    setTimeout(() => {
      if (state._recordWatchdogToken !== watchdogToken || !state._recordBusy) return; // already resolved
      state._userStoppedRecording = true;
      try { state.recognition.stop(); } catch (e) {}
      showToast('Không thể kết nối micro (quá thời gian chờ). Vui lòng kiểm tra kết nối mạng và thử lại.', 'error');
      _finishRecordingUI();
    }, 8000);
  } catch (e) {
    state._recordBusy = false;
    if (btnRecord) btnRecord.disabled = false;
    if (!state.isRecording) _lockSampleAnswer(false);
    // "recognition has already started" — a previous session's recognition is
    // still live because its onend never fired. Tear it down so the NEXT tap
    // works, instead of just erroring on every tap.
    if (e && e.name === 'InvalidStateError') {
      state._userStoppedRecording = true;
      try { state.recognition.stop(); } catch (_) {}
      _finishRecordingUI();
      showToast('Đã đặt lại ghi âm — bấm micro để nói lại.', 'warn');
    } else {
      showToast('Không thể bắt đầu ghi âm, thử lại.', 'error');
    }
  }
}

// Audio-only recording — no live transcript. Used ONLY in the full mock
// test's Speaking step when the browser has no SpeechRecognition (Firefox /
// Safari / iOS): the student must still be able to record an answer for the
// teacher to grade. Drives the same record-button UI as the normal flow.
let _audioOnlyRecording = false;
let _audioOnlyBusy = false;   // start/stop still settling — ignore re-taps

function _toggleAudioOnlyRecording() {
  if (_audioOnlyBusy) return;
  const recIcon   = document.getElementById('rec-icon');
  const recLabel  = document.getElementById('rec-label');
  const recStatus = document.getElementById('rec-status');
  const btnRecord = document.getElementById('btn-record');

  if (_audioOnlyRecording) {
    _audioOnlyBusy = true;
    state._recordingFinalized = true; // this stop owns the blob — a later _finishRecordingUI() must not null it
    _audioOnlyRecording = false;
    state.isRecording = false;
    state._frozenDurationSeconds = getElapsedSeconds();
    stopElapsedTimer();
    hideSpeakCountdown();
    if (recIcon)   recIcon.className = 'fas fa-microphone rec-mic';
    if (recLabel)  recLabel.textContent = 'Bắt đầu';
    if (btnRecord) { btnRecord.classList.remove('recording'); btnRecord.disabled = true; }
    if (recStatus) { recStatus.textContent = 'Đang lưu bản ghi…'; recStatus.classList.remove('live'); }
    document.getElementById('transcript-textarea')?.classList.remove('sp-rec-live');
    _stopAudioCapture().then(blob => {
      _lastRecordingBlob = blob;
      const pb = document.getElementById('btn-playback-recording');
      if (pb) pb.classList.toggle('hidden', !blob);
      const _ta  = document.getElementById('transcript-textarea');
      const _btn = document.getElementById('btn-analyze');
      if (blob && blob.size > 0) {
        // Audio-only recording (no live transcript) — still analyzable: the
        // server transcribes the recording.
        if (_btn && (!_ta || !_ta.value.trim())) _btn.disabled = false;
        if (recStatus) recStatus.textContent = '✓ Ghi âm hoàn tất — bấm "Phân tích" để AI nghe và chép lại lời thoại';
      } else if (recStatus) {
        recStatus.textContent = 'Không ghi được âm thanh — kiểm tra micro';
      }
      // The floating "finish" pill is mock-test-only UI — don't spawn it on
      // the normal practice screen, which this fallback now also serves.
      if (_mockMode) _ensureSpeakingMockFinish();
    }).finally(() => {
      _audioOnlyBusy = false;
      if (btnRecord) btnRecord.disabled = false;
      if (!_isRecordingNow()) _lockSampleAnswer(false);
    });
    return;
  }

  _audioOnlyBusy = true;
  _audioOnlyRecording = true;
  state.isRecording = true;
  _lockSampleAnswer(true); // hide the Sample Answer the moment recording starts
  _lastRecordingBlob = null;
  document.getElementById('btn-playback-recording')?.classList.add('hidden');
  if (recIcon)   recIcon.className = 'fas fa-stop rec-mic';
  if (recLabel)  recLabel.textContent = 'Dừng';
  if (btnRecord) btnRecord.classList.add('recording');
  if (recStatus) { recStatus.textContent = '🔴 Đang ghi âm (AI sẽ tự chép lại lời thoại)'; recStatus.classList.add('live'); }
  document.getElementById('transcript-textarea')?.classList.add('sp-rec-live');
  state._recordingFinalized = false; // Part 2's 2-min cap ends it through _finishRecordingUI()
  startElapsedTimer();
  startSpeakCountdown(); // Part 2 only (no-op otherwise)
  // Wait for getUserMedia to actually settle before the button is live again,
  // so a fast double-tap can't stop a capture that hasn't started yet (which
  // would leak the mic stream).
  Promise.resolve(_startAudioCapture()).finally(() => { _audioOnlyBusy = false; });
}

function toggleRecord() {
  _primeAudioMeter(); // inside the click — lets the level meter run (see _primeAudioMeter)
  // A session that recognition.onerror already degraded to audio-only
  // mid-recording (speech-to-text service unreachable — see the
  // 'network'/'service-not-allowed' handling above) has a dead
  // SpeechRecognition object; route the stop click the same way the
  // no-SpeechRecognition-at-all fallback below does, instead of falling
  // through to the state.recognition.stop() branch further down.
  if (_audioOnlyRecording) { _toggleAudioOnlyRecording(); return; }
  if (!state.recognition) {
    // No native SpeechRecognition (Firefox never has it; some mobile
    // in-app browsers/webviews lack it too) — fall back to an audio-only
    // recording (no live transcript) so the student can still record and
    // submit, typing the transcript manually. Previously this fallback only
    // ran in _mockMode, so a normal practice-screen student on one of these
    // browsers got nothing but a "not supported, type instead" toast with no
    // way to actually record at all — reported as "không thể thu âm".
    if ('MediaRecorder' in window && navigator.mediaDevices?.getUserMedia) {
      setTranscriptView('locked');
      _toggleAudioOnlyRecording();
      return;
    }
    showToast('Trình duyệt không hỗ trợ ghi âm. Bạn có thể gõ câu trả lời vào ô bên dưới.', 'warn');
    return;
  }
  // See state._recordBusy's comment — ignore clicks while the previous
  // start/stop is still settling instead of racing it.
  if (state._recordBusy) return;

  // A click counts as STOP whenever the UI is in the recording state — even
  // if state.isRecording has desynced to false. That desync happens when
  // recognition.onend doesn't fire after a stop() / the 2-min cap (Chrome
  // and Brave both do this): the button stayed on "Dừng" with the timer
  // running, but state.isRecording was already false, so the next click fell
  // through to _startRecordingGuarded() and spammed "Không thể bắt đầu ghi âm".
  const btnRecord = document.getElementById('btn-record');
  const uiShowsRecording = !!btnRecord && btnRecord.classList.contains('recording');

  if (state.isRecording || uiShowsRecording) {
    state._recordBusy = true;
    if (btnRecord) btnRecord.disabled = true;
    state._userStoppedRecording = true;   // deliberate stop — onend must not auto-restart
    state.isRecording = false;
    try { state.recognition.stop(); } catch (e) {}
    // Run the shared teardown NOW (resets the button + status, stops the
    // elapsed timer, stops the MediaRecorder, reveals the playback button)
    // instead of waiting for recognition.onend, which is unreliable. Safe to
    // also run again if onend does fire — it's guarded/idempotent.
    _finishRecordingUI();
  } else {
    setTranscriptView('locked');
    _startRecordingGuarded();
  }
}

// ──────────────────────────────────────────────────────
// AI Analysis
// ──────────────────────────────────────────────────────

// Rotates the loading-state message every ~2.4s instead of leaving one
// static line for the whole (sometimes 10-20s+) Gemini call — makes the
// wait feel shorter and gives the student a sense of what's actually
// happening, rather than a bare spinner. Shared by both single-question
// analyzeTranscript() and the whole-session finishSequentialSession().
const FEEDBACK_LOADING_MESSAGES = [
  'Gemini AI đang nghe và đọc câu trả lời của bạn...',
  'Đang chấm Fluency & Coherence...',
  'Đang chấm Lexical Resource & Grammatical Range...',
  'Đang ước tính Pronunciation từ transcript...',
  'Đang tổng hợp nhận xét và gợi ý cải thiện...',
];
let _feedbackLoadingTimer = null;
function _startFeedbackLoadingMessages(textElId) {
  _stopFeedbackLoadingMessages();
  const el = document.getElementById(textElId);
  if (!el) return;
  let i = 0;
  el.textContent = FEEDBACK_LOADING_MESSAGES[0];
  _feedbackLoadingTimer = setInterval(() => {
    i = (i + 1) % FEEDBACK_LOADING_MESSAGES.length;
    el.textContent = FEEDBACK_LOADING_MESSAGES[i];
  }, 2400);
}
function _stopFeedbackLoadingMessages() {
  if (_feedbackLoadingTimer) { clearInterval(_feedbackLoadingTimer); _feedbackLoadingTimer = null; }
}

async function analyzeTranscript() {
  if (state._analyzing) return; // already in flight — ignore a double click
  // btn-analyze gets enabled as soon as the first final speech segment
  // arrives (mid-recording, not just after stopping) — without this guard,
  // clicking it while still recording sends duration:0 (only ever set by
  // _finishRecordingUI(), which hasn't run yet) and a partial transcript.
  if (state.isRecording) { toast('Hãy dừng ghi âm trước khi phân tích.', 'warn'); return; }
  const ta         = document.getElementById('transcript-textarea');
  const transcript = ta ? ta.value.trim() : '';
  const _audioForAnalyze = _lastRecordingBlob && _lastRecordingBlob.size > 0;
  // No typed/STT transcript is fine as long as we have a recording — the
  // server transcribes it (mobile Safari/iOS, flaky mobile STT, etc.).
  // Silently doing nothing here (audit finding) left a student who clicked
  // "Phân tích" right after a recording that somehow captured neither a
  // transcript nor a usable audio blob (flaky mic, recognition degraded
  // mid-session, a MediaRecorder race) with zero feedback at all — no
  // spinner, no toast, nothing — looking exactly like a dead button. The
  // course page's equivalent guard (speaking-course.html's submit()) always
  // toasted here; this one just never got the same fix.
  if (!transcript && !_audioForAnalyze) {
    toast('Chưa ghi được nội dung nào — hãy kiểm tra micro rồi ghi âm lại, hoặc tự gõ câu trả lời.', 'warn');
    return;
  }

  const question = state.currentQuestion?.question || '';
  // Frozen at the moment recording stopped, not live — see the
  // _frozenDurationSeconds field comment for why.
  const duration = state._frozenDurationSeconds;

  const section  = document.getElementById('feedback-section');
  const loading  = document.getElementById('feedback-loading');
  const results  = document.getElementById('feedback-results');
  const errorBox = document.getElementById('feedback-error');
  const btnAnalyze = document.getElementById('btn-analyze');

  state._analyzing = true;
  if (btnAnalyze) { btnAnalyze.disabled = true; btnAnalyze.classList.add('sp-analyzing'); }
  if (section) section.style.display = 'block';
  if (loading) loading.style.display = 'flex';
  if (results) results.style.display = 'none';
  if (errorBox) errorBox.classList.add('hidden');
  document.getElementById('feedback-queued')?.classList.add('hidden');
  state._queuedShownId = null;
  // Still 'locked' from recording — just swap the placeholder copy so it
  // doesn't keep telling the student to click a button they already clicked.
  const _lockedMsg = document.getElementById('tb-locked-msg');
  if (_lockedMsg) _lockedMsg.innerHTML = '<i class="fas fa-spinner fa-spin"></i> AI đang nghe và phân tích bài nói của bạn...';
  _startFeedbackLoadingMessages('feedback-loading-text');
  section?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const questionId = state.currentQuestion?._id;

  // Build the request body. When we captured the student's audio, send it
  // as multipart so the server can hand it to Gemini and grade Pronunciation
  // from the real recording; otherwise a plain JSON body grades from the
  // transcript only (unchanged behaviour).
  const _hasAudio = _lastRecordingBlob && _lastRecordingBlob.size > 0;
  let _reqBody;
  if (_hasAudio) {
    const fd = new FormData();
    fd.append('transcript', transcript);
    fd.append('question', question);
    if (questionId) fd.append('questionId', questionId);
    if (state.currentQuestion?.topic) fd.append('topic', state.currentQuestion.topic);
    if (state.currentQuestion?.part != null) fd.append('part', state.currentQuestion.part);
    fd.append('duration', duration || 0);
    fd.append('audio', _lastRecordingBlob, `answer.${_recordingExt(_lastRecordingBlob)}`);
    _reqBody = fd;
  } else {
    _reqBody = JSON.stringify({
      transcript, question, questionId,
      topic: state.currentQuestion?.topic,
      part:  state.currentQuestion?.part,
      duration,
    });
  }

  // Abort a hung grading request (Gemini grading legitimately takes ~15-25s,
  // longer with an audio part; the backend wraps it in its own timeout, so
  // this only fires when the HTTP layer itself stalls — a cold-started
  // backend or a dropped connection — which otherwise leaves the loading
  // state and the disabled button stuck forever). Must comfortably exceed
  // the server's own worst case, which is NOT just Gemini's timeout — on a
  // Gemini failure, speakingService.gradeSpeaking() falls back to Groq
  // (up to 20s, plus one retry on a JSON-parse failure = another 20s)
  // before giving up. Worst case ≈ 55s (audio) or 30s (no audio) for
  // Gemini + up to 40s for the Groq fallback. A shorter client timeout was
  // aborting (and showing a false "AI failed" error) while the server was
  // still legitimately mid-fallback and would otherwise have succeeded.
  const _ctrl = new AbortController();
  const _killer = setTimeout(() => _ctrl.abort(), _hasAudio ? 120000 : 90000);

  try {
    // Fetched in parallel with /analyze (not awaited first) so the
    // encouragement comparison below never adds perceptible latency to the
    // slow path — history is normally far faster than Gemini grading, and
    // this fetch naturally captures the "before" state since it races
    // ahead of (not after) the new attempt being saved server-side.
    const [data, histData] = await Promise.all([
      apiFetch('/api/speaking/analyze', {
        method: 'POST',
        signal: _ctrl.signal,
        body: _reqBody,
      }),
      questionId ? apiFetch('/api/speaking/history').catch(() => null) : Promise.resolve(null),
    ]);
    clearTimeout(_killer);

    // AI overloaded: the answer was saved and queued for a background
    // grade (202) — tell the student the band will come later and let them
    // carry on with another question instead of waiting or retrying.
    if (data.queued) {
      state._answerSaved = true;
      historyStore.invalidate();
      _showQueuedFeedback(data, question);
      if (_mockMode && window.MockTest && window.MockTest.active()) {
        state._mockSpeakingAttemptId = data.attemptId || null;
        _ensureSpeakingMockFinish();
      }
      _keepLocalRecordingIfNotSaved(data.attemptId, data.audioUrl);
      return;
    }

    if (loading) loading.style.display = 'none';
    if (results) results.style.display = 'block';

    let previousBand = null;
    if (histData && questionId) {
      const prev = (histData.attempts || []).find(a => a.status === 'analyzed' && String(a.questionId) === String(questionId));
      previousBand = prev?.aiFeedback?.overallBand ?? null;
    }
    // Audio-only submission (mobile with no local speech-to-text): the
    // server transcribed the recording — show it so the student can read
    // and check what the AI heard.
    const _serverTranscript = String(data.transcript || data.feedback?.transcript || '').trim();
    if (!transcript && _serverTranscript && ta) {
      ta.value = _serverTranscript;
      state.finalTranscript = _serverTranscript + ' ';
      const _btn = document.getElementById('btn-analyze');
      if (_btn) _btn.disabled = false;
      toast('AI đã nghe bản ghi âm và chép lại lời thoại của bạn.', 'info', 4000);
    }

    // No genuine answer detected (silent recording, mic issue, nothing
    // actually said) — confirmed real incident: a student's Band 0.0 after
    // what they believed was a normal recording. The AI correctly graded
    // "nothing to assess" as 0 across all 4 criteria, but rendering that
    // through the normal score grid read exactly like a real (and
    // devastating) assessment. Skip the score UI entirely and let the
    // student retry instead.
    if (data.feedback?.noGenuineAnswer) {
      if (loading) loading.style.display = 'none';
      if (section) section.style.display = 'none';
      toast('Không phát hiện được nội dung trả lời trong bản ghi — hãy kiểm tra micro và thử ghi âm lại.', 'error', 6000);
      state._analyzing = false;
      if (btnAnalyze) { btnAnalyze.disabled = false; btnAnalyze.classList.remove('sp-analyzing'); }
      setTranscriptView('editable');
      return;
    }

    renderFeedback(data.feedback || {}, previousBand);
    // Saved to History: say so, with the way back to it
    state._answerSaved = true;
    historyStore.invalidate();
    const savedNote = document.getElementById('fb-saved-note');
    if (savedNote) savedNote.hidden = false;
    if (window.showBadgeUnlocked && data.newlyUnlocked?.length) window.showBadgeUnlocked(data.newlyUnlocked);

    // Full mock test: this was the last skill — offer to finish and see the
    // combined result (advance() redirects to review-history.html?view=mock).
    if (_mockMode && window.MockTest && window.MockTest.active()) {
      toast('Đã chấm xong Speaking — đây là kỹ năng cuối của bài thi thử.', 'success');
      state._mockSpeakingAttemptId = data.attemptId || null;
      _ensureSpeakingMockFinish();
    }

    _keepLocalRecordingIfNotSaved(data.attemptId, data.audioUrl);
  } catch (e) {
    clearTimeout(_killer);
    if (loading) loading.style.display = 'none';
    if (results) results.style.display = 'none';
    // Grading failed — still locked (never reached renderFeedback), so put
    // the "click Phân tích" copy back for the retry the student is about to do.
    const _lockedMsg = document.getElementById('tb-locked-msg');
    if (_lockedMsg) _lockedMsg.innerHTML = '<i class="fas fa-microphone-lines"></i> Transcript được ẩn trong lúc ghi âm — bấm "Phân tích với Gemini AI" để xem lại kèm lỗi được đánh dấu.';
    const errorText = document.getElementById('feedback-error-text');
    const aborted = e && (e.name === 'AbortError' || /abort/i.test(e.message || ''));
    if (errorText) {
      errorText.textContent = (e?.coldStart || aborted)
        ? 'Server phản hồi quá lâu (có thể đang khởi động). Vui lòng thử lại sau vài giây.'
        : (e?.message || 'Không thể phân tích. Vui lòng thử lại sau.');
    }
    if (errorBox) errorBox.classList.remove('hidden');
    console.error('analyzeTranscript:', e);
  } finally {
    _stopFeedbackLoadingMessages();
    state._analyzing = false;
    if (btnAnalyze) {
      btnAnalyze.classList.remove('sp-analyzing');
      btnAnalyze.disabled = !(ta?.value.trim() || (_lastRecordingBlob && _lastRecordingBlob.size > 0));
    }
  }
}

// ──────────────────────────────────────────────────────
// Queued grading ("AI đang xử lý — điểm sẽ gửi sau")
// ──────────────────────────────────────────────────────
// When the AI is overloaded, /analyze saves the answer and queues it for a
// background grade (speakingGradeQueueService) instead of failing. The
// student sees a note and can move on; this page then checks History every
// 30s and announces the band when it lands — rendering it in place if the
// student is still looking at that same answer.
const _queuedAttempts = new Map(); // attemptId -> { question, since }
let _queuePollTimer = null;
const QUEUE_POLL_MS = 30000;
const QUEUE_WATCH_MAX_MS = 45 * 60 * 1000;

function _shortQ(q) {
  const s = String(q || '').replace(/\s+/g, ' ').trim();
  return s.length > 60 ? s.slice(0, 59) + '…' : s;
}

function _showQueuedFeedback(data, question) {
  const loading = document.getElementById('feedback-loading');
  const results = document.getElementById('feedback-results');
  const queued  = document.getElementById('feedback-queued');
  const text    = document.getElementById('feedback-queued-text');
  if (loading) loading.style.display = 'none';
  if (results) results.style.display = 'none';
  if (text && data.message) text.textContent = data.message;
  if (queued) queued.classList.remove('hidden');
  // Back to an editable transcript (it was locked for grading).
  const _lockedMsg = document.getElementById('tb-locked-msg');
  if (_lockedMsg) _lockedMsg.innerHTML = '<i class="fas fa-microphone-lines"></i> Transcript được ẩn trong lúc ghi âm — bấm "Phân tích với Gemini AI" để xem lại kèm lỗi được đánh dấu.';
  setTranscriptView('editable');
  toast('AI đang bận — bài nói đã được lưu, điểm sẽ được gửi sau. Bạn cứ luyện câu khác nhé!', 'info', 6000);
  if (data.attemptId) {
    state._queuedShownId = String(data.attemptId);
    _watchQueuedAttempt(data.attemptId, question);
  }
}

function _watchQueuedAttempt(attemptId, question) {
  _queuedAttempts.set(String(attemptId), { question, since: Date.now() });
  if (!_queuePollTimer) _queuePollTimer = setInterval(_pollQueuedAttempts, QUEUE_POLL_MS);
}

async function _pollQueuedAttempts() {
  if (!_queuedAttempts.size) { clearInterval(_queuePollTimer); _queuePollTimer = null; return; }
  if (document.visibilityState === 'hidden') return;
  let data;
  try { data = await apiFetch('/api/speaking/history'); } catch (_) { return; }
  const attempts = data.attempts || [];
  for (const [id, info] of Array.from(_queuedAttempts.entries())) {
    const a = attempts.find(x => String(x._id) === id);
    if (a && a.status === 'analyzed') {
      _queuedAttempts.delete(id);
      historyStore.invalidate();
      const band = a.aiFeedback?.overallBand;
      toast(`✅ Đã có điểm cho câu "${_shortQ(info.question)}": Band ${band ?? '—'} — xem chi tiết trong Lịch sử.`, 'success', 8000);
      if (state._queuedShownId === id) _revealQueuedResult(a);
    } else if (a && a.status === 'error') {
      _queuedAttempts.delete(id);
      toast(`AI chưa chấm được câu "${_shortQ(info.question)}" — vào Lịch sử và bấm "Thử chấm lại".`, 'error', 8000);
    } else if (!a && Date.now() - info.since > 5 * 60 * 1000) {
      // Discarded (no genuine answer) or scrolled out of the recent list.
      _queuedAttempts.delete(id);
    } else if (Date.now() - info.since > QUEUE_WATCH_MAX_MS) {
      _queuedAttempts.delete(id); // the inbox message still arrives
    }
  }
}

function _revealQueuedResult(attempt) {
  const queued  = document.getElementById('feedback-queued');
  const results = document.getElementById('feedback-results');
  const section = document.getElementById('feedback-section');
  if (queued) queued.classList.add('hidden');
  if (section) section.style.display = 'block';
  if (results) results.style.display = 'block';
  state._queuedShownId = null;
  renderFeedback(window.SpeakingCriteria.feedbackFromAttempt(attempt.aiFeedback), null);
}

// Animate a number from 0 → target over ~600ms, one decimal, honouring
// prefers-reduced-motion (jump straight to the value).
function _spCountUp(el, target) {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || typeof target !== 'number' || !isFinite(target)) { el.textContent = target != null ? target : '—'; return; }
  const start = performance.now();
  const dur = 620;
  el.classList.add('sp-counting');
  const step = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = (Math.round(target * eased * 2) / 2).toFixed(1).replace(/\.0$/, '');
    if (p < 1) requestAnimationFrame(step);
    else { el.textContent = target; el.classList.remove('sp-counting'); }
  };
  requestAnimationFrame(step);
}

function renderFeedback(fb, previousBand) {
  // Reveal the transcript now that it's graded — mistakes highlighted right
  // in the sentence instead of only in the "Lỗi cần sửa" list below, plus a
  // quick score-pill row. See setTranscriptView()'s comment for why it was
  // hidden up to this point.
  const _taForDisplay = document.getElementById('transcript-textarea');
  const _display = document.getElementById('transcript-display');
  if (_display) _display.innerHTML = buildHighlightedTranscript(_taForDisplay?.value.trim() || '', fb.mistakes);
  const _pills = document.getElementById('tb-scorepills');
  if (_pills) _pills.innerHTML = renderTranscriptScorePills(fb);
  setTranscriptView('result');

  // Retrigger the staggered reveal animation on every render.
  const resultsEl = document.getElementById('feedback-results');
  if (resultsEl) {
    resultsEl.classList.remove('sp-reveal');
    void resultsEl.offsetWidth; // force reflow so the animation restarts
    resultsEl.classList.add('sp-reveal');
  }

  // Scores
  const scores = [
    ['overall',       fb.overallBand],
    ['fluency',       fb.fluency],
    ['vocabulary',    fb.vocabulary],
    ['grammar',       fb.grammar],
    ['pronunciation', fb.pronunciation],
  ];
  const isV2 = !!fb.criteria;
  scores.forEach(([key, val]) => {
    const el = document.getElementById(`score-${key}`);
    if (!el) return;
    el.dataset.band = val != null ? bandColor(val) : '';
    // speaking-v2 never guesses Pronunciation without a recording — N/A.
    if (key === 'pronunciation' && val == null && isV2) { el.textContent = 'N/A'; return; }
    _spCountUp(el, val != null ? val : null);
  });
  const overallNote = document.getElementById('score-overall-note');
  if (overallNote) overallNote.style.display = fb.provisional ? 'block' : 'none';

  // Lulu reacts to the overall band (js/shared/playful.js).
  const spLulu = document.getElementById('sp-result-lulu');
  if (spLulu && window.Mascot && window.Mascot.react && fb.overallBand != null) {
    const b = Number(fb.overallBand);
    window.Mascot.react(spLulu, {
      band: b,
      text: b >= 7 ? 'Nói hay quá! Giám khảo chắc cũng phải gật gù 😍'
        : b >= 6 ? 'Ổn áp lắm! Đọc kỹ nhận xét bên dưới để lên band nữa nha 💪'
        : b >= 5 ? 'Khá rồi đó — thêm từ nối và mở rộng ý là lên điểm liền!'
        : 'Đừng ngại nha, nói nhiều là sẽ quen! Lulu ở đây cổ vũ cậu 🍊',
    });
  }

  // Pronunciation source note — heard from the real recording (multimodal),
  // not assessed (speaking-v2 without audio), or an older transcript-only
  // estimate (speaking-v1 results).
  const pronNoteText = document.getElementById('fb-pron-note-text');
  const pronNoteIcon = document.getElementById('fb-pron-note-icon');
  if (pronNoteText) {
    if (isV2 && !fb.pronunciationAssessable) {
      pronNoteText.textContent = 'Phát âm chưa được chấm vì hệ thống không có bản ghi âm của bạn (văn bản không cho biết bạn phát âm thế nào). Band tổng tạm tính từ 3 tiêu chí còn lại — lần sau hãy ghi âm để được chấm đủ 4 tiêu chí.';
      if (pronNoteIcon) { pronNoteIcon.className = 'fas fa-circle-info'; pronNoteIcon.style.color = ''; }
    } else if (fb.pronunciationFromAudio) {
      pronNoteText.textContent = 'Điểm Pronunciation được chấm trực tiếp từ bản ghi âm của bạn — âm tiết, trọng âm từ/câu, ngữ điệu, nhịp điệu và nối âm. Vẫn nên kết hợp nhận xét phát âm từ giáo viên.';
      if (pronNoteIcon) pronNoteIcon.className = 'fas fa-circle-check';
      if (pronNoteIcon) pronNoteIcon.style.color = '#22c55e';
    } else {
      pronNoteText.textContent = 'Điểm Pronunciation được AI ước tính dựa trên văn bản chuyển giọng nói (từ nối, ngập ngừng, lựa chọn từ), không phân tích trực tiếp âm thanh phát âm của bạn. Coi đây là tham khảo, không thay thế đánh giá phát âm từ giáo viên.';
      if (pronNoteIcon) { pronNoteIcon.className = 'fas fa-circle-info'; pronNoteIcon.style.color = ''; }
    }
  }

  // Comparison against this same question's own previous attempt — a
  // light, positive-framed encouragement signal (not a streak/mascot
  // system). Only shown when both bands exist and a real prior attempt on
  // this exact question was found.
  const compareNote = document.getElementById('fb-compare-note');
  if (compareNote) {
    if (previousBand != null && fb.overallBand != null) {
      const diff = Math.round((fb.overallBand - previousBand) * 2) / 2;
      let text;
      if (diff > 0) text = `🔼 Cải thiện +${diff} band so với lần trước (${previousBand} → ${fb.overallBand})`;
      else if (diff < 0) text = `So với lần trước: ${previousBand} → ${fb.overallBand} — cùng câu hỏi này, thử lại nhé!`;
      else text = `So với lần trước: giữ nguyên ${fb.overallBand} band cho câu hỏi này`;
      compareNote.textContent = text;
      compareNote.className = diff > 0 ? 'fb-compare-up' : diff < 0 ? 'fb-compare-down' : 'fb-compare-flat';
      compareNote.style.display = 'block';
    } else {
      compareNote.style.display = 'none';
    }
  }

  // Overall feedback
  const fbOverall = document.getElementById('fb-overall-card');
  const fbOverallText = document.getElementById('fb-overall-text');
  if (fb.overallFeedback) {
    if (fbOverallText) fbOverallText.textContent = fb.overallFeedback;
    if (fbOverall) fbOverall.style.display = 'block';
  } else {
    if (fbOverall) fbOverall.style.display = 'none';
  }

  // speaking-v2: per-criterion analysis (band, why, evidence, errors, how to
  // improve) + the top-3 priorities. It supersedes the older flat cards
  // below (focus / strengths / vocab upgrades / improvements are all
  // derived from it), so those are hidden for a v2 result.
  const fbCriteria = document.getElementById('fb-criteria');
  if (fbCriteria) fbCriteria.innerHTML = (isV2 && window.SpeakingCriteria) ? window.SpeakingCriteria.render(fb) : '';

  // Today's Focus — the one biggest thing to fix next
  const fbFocus = document.getElementById('fb-focus-card');
  const fbFocusText = document.getElementById('fb-focus-text');
  if (fb.todaysFocus && !isV2) {
    if (fbFocusText) fbFocusText.textContent = fb.todaysFocus;
    if (fbFocus) fbFocus.style.display = 'block';
  } else {
    if (fbFocus) fbFocus.style.display = 'none';
  }

  // Improve my answer (Stage 2) — reset for this attempt; only fetched if
  // the student clicks the button, never generated automatically.
  const improveText = document.getElementById('fb-improve-text');
  const improveBtn   = document.getElementById('btn-improve-answer');
  if (improveText) { improveText.style.display = 'none'; improveText.textContent = ''; improveText.dataset.forTranscript = ''; }
  if (improveBtn)  improveBtn.disabled = false;

  // Strengths
  const fbStrengths = document.getElementById('fb-strengths-card');
  const fbStrengthsList = document.getElementById('fb-strengths-list');
  if (fb.strengths?.length && !isV2) {
    if (fbStrengthsList) fbStrengthsList.innerHTML = fb.strengths.map(s => `<li>${escHtml(s)}</li>`).join('');
    if (fbStrengths) fbStrengths.style.display = 'block';
  } else {
    if (fbStrengths) fbStrengths.style.display = 'none';
  }

  // Mistakes
  const fbErrors = document.getElementById('fb-errors-card');
  const fbErrorsList = document.getElementById('fb-errors-list');
  if (fb.mistakes?.length) {
    if (fbErrorsList) {
      fbErrorsList.innerHTML = fb.mistakes.map(m => `
        <div class="error-item">
          <span class="error-wrong">${escHtml(m.original)}</span>
          <span class="error-arrow">→</span>
          <span class="error-right">${escHtml(m.corrected)}</span>
          ${m.reason ? `<div class="error-tip-row">💡 ${escHtml(m.reason)}</div>` : ''}
        </div>`).join('');
    }
    if (fbErrors) fbErrors.style.display = 'block';
  } else {
    if (fbErrors) fbErrors.style.display = 'none';
  }

  // Vocabulary upgrades — basic-but-correct words the candidate used that
  // could be swapped for something more sophisticated (distinct from
  // mistakes above, which are actual errors).
  const fbVocab = document.getElementById('fb-vocab-card');
  const fbVocabList = document.getElementById('fb-vocab-list');
  if (fb.vocabUpgrades?.length && !isV2) {
    if (fbVocabList) {
      fbVocabList.innerHTML = fb.vocabUpgrades.map(v => `
        <div class="vocab-item">
          <span class="vocab-original">${escHtml(v.original)}</span>
          <span class="error-arrow">→</span>
          <span class="vocab-upgrade">${escHtml(v.upgrade)}</span>
          ${v.reason ? `<div class="vocab-tip-row">💡 ${escHtml(v.reason)}</div>` : ''}
        </div>`).join('');
    }
    if (fbVocab) fbVocab.style.display = 'block';
  } else {
    if (fbVocab) fbVocab.style.display = 'none';
  }

  // Improvements
  const fbImprovements = document.getElementById('fb-improvements-card');
  const fbImprovementsList = document.getElementById('fb-improvements-list');
  if (fb.improvements?.length && !isV2) {
    if (fbImprovementsList) {
      fbImprovementsList.innerHTML = fb.improvements.map(i => `<li>${escHtml(i)}</li>`).join('');
    }
    if (fbImprovements) fbImprovements.style.display = 'block';
  } else {
    if (fbImprovements) fbImprovements.style.display = 'none';
  }

  setupDictionaryDouble('feedback-results', 'speaking-feedback');
}

// ──────────────────────────────────────────────────────
// Improve My Answer (Stage 2) — opt-in only, mirrors showSampleAnswer()'s
// fetch-and-toggle pattern. Reads the transcript live from the textarea
// (not a snapshot from analyze time) so edits the student makes before
// clicking are reflected.
// ──────────────────────────────────────────────────────
async function showImprovedAnswer() {
  const q = state.currentQuestion;
  const ta = document.getElementById('transcript-textarea');
  const transcript = ta ? ta.value.trim() : '';
  if (!q || !transcript) return;

  const box = document.getElementById('fb-improve-text');
  const btn = document.getElementById('btn-improve-answer');
  if (!box || !btn) return;

  // Toggle closed if already showing an answer for this exact transcript.
  if (box.style.display === 'block' && box.dataset.forTranscript === transcript) {
    box.style.display = 'none';
    return;
  }

  box.dataset.forTranscript = transcript;
  box.style.display = 'block';
  box.innerHTML = '<div class="spinner"></div>';
  btn.disabled = true;

  try {
    const data = await apiFetch('/api/speaking/improve', {
      method: 'POST',
      body: JSON.stringify({ question: q.question, part: q.part, transcript }),
    });
    box.textContent = data.improvedAnswer || '';
  } catch (e) {
    console.error('showImprovedAnswer:', e);
    showToast('Không thể cải thiện câu trả lời. Vui lòng thử lại.', 'error');
    box.style.display = 'none';
  } finally {
    btn.disabled = false;
  }
}

// ══════════════════════════════════════════════════════
// SEQUENTIAL (MOCK-TEST) TOPIC PRACTICE
// Fully isolated from the single-question flow above: its own
// SpeechRecognition instance, its own timers, its own feedback
// renderer — reuses only the existing /api/speaking/analyze
// endpoint and the same score-card/fb-card CSS classes.
// ══════════════════════════════════════════════════════

function seqPartLabel(queue) {
  const parts = [...new Set(queue.map(q => q.part))].sort();
  return parts.length > 1 ? parts.join('+') : String(parts[0]);
}

// state.seqPreviewMode tracks which flow opened the shared preview modal
// ('topic' | 'fullmock') so its single "Bắt Đầu" button knows which start
// function to dispatch to — see confirmStartFromPreview() below.

// Opens the preview for one topic's "Luyện topic này" button (rendered per
// .tc-card in renderTopicFeed()) — `topic` is passed explicitly since there
// is no longer a single global topic selection to read. Filters the FULL
// (unfiltered) state.lastQuestionList so a session always covers every
// question in the topic regardless of the search/hide-answered view filters.
// opts.queue / opts.homework: a homework set (openTopicSetById) — may mix
// Part 2 + Part 3 and may be a single question.
function openTopicPreviewModalFor(topic, opts = {}) {
  const queue = opts.queue || state.lastQuestionList.filter(q => q.topic === topic);
  if (queue.length < (opts.homework ? 1 : 2)) return;
  state.seqTopicQueue = queue;
  state.seqFromHomework = !!opts.homework;

  state.seqPreviewMode = 'topic';
  const title = document.getElementById('seq-preview-title');
  if (title) title.textContent = `${opts.homework ? 'Bài tập · ' : 'Luyện '}PART ${seqPartLabel(queue)} — ${topic}`;

  const mixed = new Set(queue.map(q => q.part)).size > 1;
  const list = document.getElementById('seq-preview-list');
  if (list) {
    const note = opts.homework
      ? `<div class="seq-preview-note">Trả lời lần lượt <strong>tất cả ${queue.length} câu</strong> trong một lượt — bỏ trống câu nào thì bài tập chưa được tính hoàn thành.</div>`
      : '';
    list.innerHTML = note + queue.map((q, i) => `
      <div class="seq-preview-item">
        <span class="seq-preview-num">${i + 1}</span>
        <span class="seq-preview-text">${mixed ? `<strong>Part ${q.part}</strong><br>` : ''}${escHtml(q.question)}</span>
      </div>`).join('');
  }

  document.getElementById('seq-preview-modal')?.classList.add('open');
}

function closeSeqPreviewModal() {
  document.getElementById('seq-preview-modal')?.classList.remove('open');
}


function confirmStartFromPreview() {
  if (state.seqPreviewMode === 'fullmock') startFullMockTest();
  else startSequentialSession();
}

// Shared by both entry points: single-topic sequential practice and the
// full mock test below. Fully replaces whatever sequential state existed
// before (queue/index/answers/timers) and drives the screen-sequential UI
// identically regardless of how the queue was composed.
// <html class="sp-seq-running"> while a multi-question run is on screen —
// on a phone the floating 💡/💬 buttons hide then (they sat on "Ghi nhận
// câu trả lời"; speaking.css).
function _seqRunningClass(on) {
  document.documentElement.classList.toggle('sp-seq-running', !!on);
}

function beginSeqRun(queue, headerTitle) {
  if (!queue.length) return;
  _seqRunningClass(true);

  state.seqQueue        = queue;
  state.seqIndex         = 0;
  state.seqAnswers       = [];
  state.seqActive        = true;
  state.seqTotalElapsed  = 0;
  state.seqClipJobs      = []; // per-question recording uploads (_seqUploadClip)
  state._seqAudioOnly    = false;
  state._seqStartPending = false; // (_seqStopping is kept: a previous run's session may still be ending)
  _primeAudioMeter(); // started from a click — see _primeAudioMeter

  const headerTitleEl = document.getElementById('seq-header-title');
  if (headerTitleEl) headerTitleEl.textContent = headerTitle;

  const resultsEl = document.getElementById('seq-results');
  const bodyEl    = document.getElementById('seq-body');
  if (resultsEl) resultsEl.style.display = 'none';
  if (bodyEl)    bodyEl.style.display    = 'flex';

  showScreen('screen-sequential');
  setupSeqRecognition();
  loadSeqQuestion();
}

function startSequentialSession() {
  const queue = state.seqTopicQueue || [];
  if (queue.length < (state.seqFromHomework ? 1 : 2)) return;
  closeSeqPreviewModal();
  state.seqIsFullMock = false;
  const topic = queue[0]?.topic || '';
  beginSeqRun([...queue], `PART ${seqPartLabel(queue)} — ${topic}`);
}

// ──────────────────────────────────────────────────────
// Full mock test — random 3 Part 1 topics (~9-12 questions), 1 random
// Part 2 cue card, and that same topic's Part 3 follow-ups. Composed
// client-side from the already-seeded question bank (no new backend
// endpoint needed) then handed to the exact same sequential-run engine
// used for single-topic practice above.
// ──────────────────────────────────────────────────────
let _fullMockQueue = null;

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Random subset of size n, but keeping the items in their original relative
// order — real Part 1 topics are seeded with follow-on questions ("Do you
// wear a watch?" -> "What kind?"), so shuffling within a topic reads oddly.
function pickRandomSubsetInOrder(arr, n) {
  const idxs = shuffleArray(arr.map((_, i) => i)).slice(0, Math.min(n, arr.length)).sort((a, b) => a - b);
  return idxs.map(i => arr[i]);
}

// Part 1 like the real exam's opening (2026-12-03): a Study topic ("Work /
// Study" — its study questions only — or "Study / Subject") → an
// Accommodation topic ("Home / Accommodation" or "Where you live now") → two
// other random topics; 3-4 questions each (max 4), always starting with the topic's
// opener and keeping bank order. Mirrors backend/utils/speakingPart1Plan.js
// (the 4-skill mock's Speaking step) — keep both in step.
function composeFullMockPart1(p1) {
  const STUDY_TOPIC = /stud/i;
  const HOME_TOPIC = /accommodation|where you live/i;
  const OPENER_LIKE = /stud|accommodation|where you live|hometown|neighbo/i;
  const byTopic = {};
  p1.forEach(q => { (byTopic[q.topic] = byTopic[q.topic] || []).push(q); });
  Object.keys(byTopic).forEach(t => {
    if (STUDY_TOPIC.test(t) && /work/i.test(t)) byTopic[t] = byTopic[t].filter(q => /stud/i.test(q.question));
  });
  const topics = Object.keys(byTopic).filter(t => byTopic[t].length);
  const pickOne = list => (list.length ? shuffleArray(list)[0] : null);

  const chosen = [];
  const study = pickOne(topics.filter(t => STUDY_TOPIC.test(t)));
  if (study) chosen.push(study);
  const home = pickOne(topics.filter(t => HOME_TOPIC.test(t) && !chosen.includes(t)));
  if (home) chosen.push(home);
  const others = shuffleArray(topics.filter(t => !OPENER_LIKE.test(t)));
  const spare = shuffleArray(topics.filter(t => OPENER_LIKE.test(t) && !chosen.includes(t)));
  for (const t of [...others, ...spare]) {
    if (chosen.length >= 4) break;
    if (!chosen.includes(t)) chosen.push(t);
  }
  return chosen.flatMap(t => {
    const qs = byTopic[t];
    const n = Math.random() < 0.5 ? 3 : 4; // max 4 per topic, then the next topic
    return [qs[0], ...pickRandomSubsetInOrder(qs.slice(1), n - 1)];
  });
}

async function composeFullMockQueue() {
  const [p1data, p2data, p3data] = await Promise.all([
    apiFetch('/api/speaking/questions?part=1'),
    apiFetch('/api/speaking/questions?part=2'),
    apiFetch('/api/speaking/questions?part=3'),
  ]);
  const p1 = p1data.questions || [];
  const p2 = p2data.questions || [];
  const p3 = p3data.questions || [];
  if (!p1.length || !p2.length) return [];

  const part1Queue = composeFullMockPart1(p1);

  // Only pick a Part 2 cue card whose topic actually has Part 3 follow-ups
  // seeded — a handful of topics in the bank don't, and a mock test must
  // always include a real Part 3 section.
  const p3Topics = new Set(p3.map(q => q.topic));
  const eligibleCues = p2.filter(q => p3Topics.has(q.topic));
  const cuePool = eligibleCues.length ? eligibleCues : p2;
  const cue = cuePool[Math.floor(Math.random() * cuePool.length)];
  // Real Part 3 is ~4-5 follow-ups, not the topic's whole bank (some have 10+).
  // A bank with no card that has its own Part 3 borrows another topic's, so
  // the test always has all 3 parts (mirrors mockTestService.composePart3).
  let p3OfCue = p3.filter(q => q.topic === cue.topic);
  if (!p3OfCue.length && p3Topics.size) {
    const t = [...p3Topics][Math.floor(Math.random() * p3Topics.size)];
    p3OfCue = p3.filter(q => q.topic === t);
  }
  const part3Queue = pickRandomSubsetInOrder(p3OfCue, Math.random() < 0.5 ? 4 : 5);
  if (!part1Queue.length || !part3Queue.length) return [];

  return [...part1Queue, cue, ...part3Queue];
}

async function openFullMockPreviewModal() {
  const card = document.getElementById('btn-full-mock');
  const descEl = card?.querySelector('.sp-home-card-desc');
  const originalDesc = descEl?.textContent;
  if (descEl) descEl.textContent = 'Đang tạo đề thi thử ngẫu nhiên...';
  if (card) card.style.pointerEvents = 'none';

  try {
    const queue = await composeFullMockQueue();
    if (queue.length < 3) {
      showToast('Không đủ câu hỏi để tạo bài thi thử. Vui lòng thử lại sau.', 'error');
      return;
    }
    _fullMockQueue = queue;
    state.seqPreviewMode = 'fullmock';

    const title = document.getElementById('seq-preview-title');
    if (title) title.textContent = `Bài thi thử Speaking đầy đủ (${queue.length} câu hỏi)`;

    const list = document.getElementById('seq-preview-list');
    if (list) {
      list.innerHTML = queue.map((q, i) => `
        <div class="seq-preview-item">
          <span class="seq-preview-num">${i + 1}</span>
          <span class="seq-preview-text"><strong>Part ${q.part} · ${escHtml(q.topic)}</strong><br>${escHtml(q.question)}</span>
        </div>`).join('');
    }

    document.getElementById('seq-preview-modal')?.classList.add('open');
  } catch (e) {
    console.error('openFullMockPreviewModal:', e);
    showToast('Không thể tạo bài thi thử. Vui lòng thử lại.', 'error');
  } finally {
    if (descEl && originalDesc) descEl.textContent = originalDesc;
    if (card) card.style.pointerEvents = '';
  }
}

function startFullMockTest() {
  if (!_fullMockQueue || _fullMockQueue.length < 3) return;
  closeSeqPreviewModal();
  state.seqIsFullMock = true;
  state.seqFromHomework = false;
  const queue = _fullMockQueue;
  _fullMockQueue = null;
  beginSeqRun(queue, 'Bài thi thử Speaking đầy đủ');
}

function loadSeqQuestion() {
  const q = state.seqQueue[state.seqIndex];
  if (!q) { finishSequentialSession(); return; }

  state.seqTextRevealed = false;
  state._seqRecStarted = false;
  // Reset synchronously (not just in seqRecognition.onstart) — otherwise a
  // student who confirms/exits before recognition has actually started
  // (widened by the TTS-first sequencing below) would carry the previous
  // question's leftover transcript into this one.
  state.seqFinalTranscript = '';
  state.seqInterimTranscript = '';

  const progress = document.getElementById('seq-progress');
  if (progress) progress.textContent = `${state.seqIndex + 1}/${state.seqQueue.length}`;

  const partBadge   = document.getElementById('seq-q-part-badge');
  const topicBadge  = document.getElementById('seq-q-topic-badge');
  const qText       = document.getElementById('seq-q-text');
  const qCue        = document.getElementById('seq-q-cue');
  const toggleIcon  = document.getElementById('seq-toggle-icon');
  const toggleLabel = document.getElementById('seq-toggle-label');
  const recIndicator = document.getElementById('seq-rec-indicator');
  const recIcon       = document.getElementById('seq-rec-icon');
  const recStatus     = document.getElementById('seq-rec-status');

  // Dict lookup was never wired up on this screen at all — off during a
  // full mock test (where it'd be an unfair aid), on during ordinary
  // part-by-part sequential practice (seqIsFullMock stays false there).
  setupDictionaryDouble('seq-question-card', 'speaking-sequential', () => !state.seqIsFullMock);

  // "tra câu" sentence-lookup icon (js/shared/sentence-lookup.js) — same
  // full-mock condition as the dict-lookup gate above. Single-question
  // practice (screen-practice) has no gate at all, same as dict-lookup.
  window.__ewsExamActive = () => state.seqIsFullMock;

  if (partBadge)  partBadge.textContent  = `Part ${q.part}`;
  if (topicBadge) topicBadge.textContent = q.topic || '';
  if (qText) { qText.textContent = q.question; qText.style.display = 'none'; }
  if (qCue) {
    // The cue card always shows its "Describe …" line on top — the student
    // plans from the card (the question-text toggle only hides Part 1/3).
    if (q.cueCard) {
      const title = q.part === 2 && q.question && !q.cueCard.startsWith(q.question)
        ? `<div class="q-cue-title">${escHtml(q.question)}</div>` : '';
      qCue.innerHTML = title + escHtml(q.cueCard);
      qCue.style.display = 'block';
    } else qCue.style.display = 'none';
  }
  if (toggleIcon)  toggleIcon.className = 'fas fa-eye';
  if (toggleLabel) toggleLabel.textContent = 'Hiện câu hỏi';
  if (recIndicator) recIndicator.classList.remove('recording');
  if (recIcon)       recIcon.className = 'fas fa-microphone rec-mic';
  if (recStatus)     { recStatus.classList.remove('live'); recStatus.textContent = 'Đang chuẩn bị...'; }

  // Briefly disable "Ghi nhận câu trả lời" right after a new question loads
  // so a leftover/rapid double-click from advancing the previous question
  // doesn't immediately skip this one too.
  const confirmBtn = document.getElementById('seq-btn-confirm');
  if (confirmBtn) {
    confirmBtn.disabled = true;
    setTimeout(() => { confirmBtn.disabled = false; }, 500);
  }

  hideSeqPrepTimer();
  hideSeqSpeakCountdown();
  clearSeqSilenceTimer();
  // Elapsed badge otherwise kept showing the PREVIOUS question's frozen
  // time for a moment after confirming an answer, until the next
  // question's recording actually starts (student UI audit follow-up,
  // 2026-07-26) — mirrors resetPractice()'s equivalent reset for the
  // single-question flow.
  stopSeqElapsedTimer();
  document.getElementById('seq-rec-elapsed')?.classList.add('hidden');

  if (q.part === 2) {
    speakText(q.question);
    setTimeout(() => { if (state.seqActive && state.seqQueue[state.seqIndex] === q) startSeqPrepTimer(); }, 100);
  } else {
    // Don't start recording (and its 3s silence auto-advance) until the
    // question has actually finished being read aloud — otherwise the
    // timer races the TTS and routinely skips the question before the
    // student even hears it, let alone gets to answer.
    speakText(q.question, () => {
      if (state.seqActive && state.seqQueue[state.seqIndex] === q) startSeqRecording();
    });
  }
}

function toggleSeqQuestionText() {
  state.seqTextRevealed = !state.seqTextRevealed;
  const qText       = document.getElementById('seq-q-text');
  const toggleIcon  = document.getElementById('seq-toggle-icon');
  const toggleLabel = document.getElementById('seq-toggle-label');
  if (qText)        qText.style.display = state.seqTextRevealed ? 'block' : 'none';
  if (toggleIcon)   toggleIcon.className = state.seqTextRevealed ? 'fas fa-eye-slash' : 'fas fa-eye';
  if (toggleLabel)  toggleLabel.textContent = state.seqTextRevealed ? 'Ẩn câu hỏi' : 'Hiện câu hỏi';
}

// The big mic indicator doubles as a manual stop control — voice-only, so
// there's no separate "pause"/"resume" state: tapping it while recording
// just does exactly what "Ghi nhận câu trả lời" does (stop + submit this
// answer, advance to the next question). Ignored while not recording.
function onSeqRecIndicatorClick() {
  if (state.seqIsRecording) confirmSeqAnswer();
}

function replaySeqQuestion() {
  const q = state.seqQueue[state.seqIndex];
  if (!q) return;
  speakText(q.question);
}

// Mirrors _finishRecordingUI() for the sequential (mock-test) flow.
function _finishSeqRecordingUI() {
  // Recognition ending (aborted by _seqSwitchToAudioOnly) while this question
  // is still being recorded audio-only — the answer isn't over yet.
  if (state._seqAudioOnly && state.seqActive && (_mediaRecorder || _captureStarting)) return;
  state.seqIsRecording = false;
  stopSeqElapsedTimer();
  hideSeqSpeakCountdown();
  const recIndicator = document.getElementById('seq-rec-indicator');
  const recIcon      = document.getElementById('seq-rec-icon');
  const recStatus    = document.getElementById('seq-rec-status');
  if (recIndicator) recIndicator.classList.remove('recording');
  if (recIcon)      recIcon.className = 'fas fa-microphone rec-mic';
  if (recStatus) {
    recStatus.classList.remove('live');
    recStatus.textContent = state.seqFinalTranscript.trim() ? '✓ Ghi âm hoàn tất' : 'Chưa ghi âm';
  }
}

// Recording UI + timers for one sequential question — from recognition's
// onstart, or straight away for an audio-only question.
function _seqRecordingStartedUI() {
  state.seqIsRecording = true;
  const recIndicator = document.getElementById('seq-rec-indicator');
  const recIcon      = document.getElementById('seq-rec-icon');
  const recStatus    = document.getElementById('seq-rec-status');
  if (recIndicator) recIndicator.classList.add('recording');
  if (recIcon)      recIcon.className = 'fas fa-stop rec-mic';
  if (recStatus) { recStatus.textContent = '🔴 Đang ghi âm... (bấm vào mic để dừng)'; recStatus.classList.add('live'); }
  // Only (re)start timers on the genuine first start — see the matching
  // comment in setupRecognition(); same Chrome auto-stop concern applies here.
  if (!state._seqRecognitionEverStarted) {
    state._seqRecognitionEverStarted = true;
    startSeqElapsedTimer();
    // Part 1/3 no longer auto-skip after 6s of silence (2026-12-03): the run
    // waits for the student to press "Ghi nhận câu trả lời" (or tap the mic).
    // Part 2 keeps its real-exam 2-minute-plus cap (3 min countdown).
    const q = state.seqQueue[state.seqIndex];
    if (q && (q.part === 2 || _examTiming())) startSeqSpeakCountdown();
  }
}

// The mic conflict (see _micConflictKnown) showed up mid-question: drop the
// silent take, record this question again audio-only (Whisper transcribes
// it when the student moves on — _seqUploadClip).
function _seqSwitchToAudioOnly() {
  _rememberMicConflict();
  state._seqAudioOnly = true;
  state._seqStartPending = false;
  _seqStopRecognition(); // stop, not abort: abort reports an "aborted" error
  state.seqFinalTranscript = '';
  state.seqInterimTranscript = '';
  _stopAudioCapture(); // the silent part — discarded
  _startAudioCapture().then(_seqWatchVoice);
  clearSeqSilenceTimer();
  const msg = 'Máy của bạn không cho vừa nhận diện giọng nói vừa ghi âm — đã chuyển sang chỉ ghi âm. Hãy trả lời lại câu này từ đầu.';
  const recStatus = document.getElementById('seq-rec-status');
  if (recStatus) recStatus.textContent = '⚠️ ' + msg;
  showToast(msg, 'warn', 8000);
}

// Audio-only: no speech-to-text to cancel the "haven't said anything yet"
// auto-advance, so the level meter does it the moment the student talks.
function _seqWatchVoice() {
  // No working meter (audio context not running) → nothing could ever cancel
  // the auto-advance; drop it rather than skip a question being answered.
  if (!_level || !_meterCtx || _meterCtx.state !== 'running') { if (state._seqAudioOnly) clearSeqSilenceTimer(); return; }
  _level.onVoice = () => { if (state._seqAudioOnly) clearSeqSilenceTimer(); };
}

// Live speech-to-text can come back empty for an answer the student really
// gave (2026-11-18: 22–28s answers saved as "không trả lời", so the homework
// never ticked). Such an answer is transcribed from its recording — but not
// a question the student let time out, or a recording with no voice in it,
// because Whisper tends to invent words from noise and those would count.
const SEQ_MIN_VOICED_MS = 3000;
const SEQ_MIN_UNMEASURED_BYTES = 30000; // ~2s of audio, when the level meter couldn't run
function seqClipNeedsTranscript(ans, blob) {
  if (ans.audioOnly) return true;
  if (_wordCount(ans.transcript) >= SEQ_ANSWER_MIN_WORDS) return false;
  if (ans.autoSkipped || blob._silent) return false;
  return blob._voicedMs == null ? blob.size >= SEQ_MIN_UNMEASURED_BYTES : blob._voicedMs >= SEQ_MIN_VOICED_MS;
}

// The server's verbatim Whisper transcript of this answer, with per-word
// timings: it is what the session is graded on (the browser's live
// speech-to-text drops "uh"/"um"/repeats, which made Fluency look better than
// it was) and what the review's karaoke follows. Kept only when it plausibly
// covers the answer — a Whisper text far shorter than the live one means
// Whisper missed most of it, so the live text stays (no timings then).
function _seqAdoptWhisper(ans, whisper) {
  if (!ans || !whisper || !whisper.text || !Array.isArray(whisper.words) || !whisper.words.length) return;
  const live = _wordCount(ans.transcript);
  const heard = _wordCount(whisper.text);
  if (live >= 6 && heard < live * 0.5) return;
  if (ans.transcript && ans.transcript !== whisper.text) ans.liveTranscript = ans.transcript;
  ans.transcript = whisper.text;
  ans.words = whisper.words;
}

// Stop this question's recording and upload it (POST /api/speaking/clip) in
// the background while the student goes on; finishSequentialSession waits
// for these before grading. Answers with no usable live transcript come back
// transcribed (seqClipNeedsTranscript).
async function _seqUploadClip(ansIdx) {
  const blob = await _stopAudioCapture();
  const ans = state.seqAnswers[ansIdx];
  if (!blob || !blob.size || !ans) return;
  if (blob._silent && !ans.audioOnly && _wordCount(ans.transcript) >= 3) {
    _rememberMicConflict(); // missed mid-question — the next questions go audio-only
    return;                 // nothing audible to keep; the transcript is still graded
  }
  const transcribe = seqClipNeedsTranscript(ans, blob);
  for (let tries = 0; tries < 2; tries++) {
    try {
      const fd = new FormData();
      fd.append('index', String(ansIdx));
      if (transcribe) fd.append('transcribe', '1');
      fd.append('audio', blob, `answer.${_recordingExt(blob)}`);
      const d = await apiFetch('/api/speaking/clip', { method: 'POST', body: fd });
      if (d && d.url) ans.audioUrl = d.url;
      if (transcribe && d && d.transcript) ans.transcript = d.transcript;
      _seqAdoptWhisper(ans, d && d.whisper);
      return;
    } catch (e) {
      console.warn('_seqUploadClip:', e && e.message);
    }
  }
}

// ── Stopping one answer's speech-to-text before the next starts ──
// recognition.stop() ends asynchronously: onend (and late results/errors) can
// land after the next question has already started. Before 2026-12-02 that
// late onend either blocked the next start (seqIsRecording still true) or
// reset the new question to "Chưa ghi âm" — Toni's 2026-11-30 runs saved every
// other question with no recording and "(không trả lời)", so the homework never
// ticked. A stop in flight is now marked _seqStopping: its events are ignored,
// and a start requested meanwhile records at once and starts speech-to-text
// as soon as the old session has ended.
function _seqStopRecognition() {
  state._seqUserStoppedRecording = true;
  if (!state.seqRecognition || !state._seqRecRunning) return;
  state._seqStopping = true;
  _seqArmStopFallback();
  try { state.seqRecognition.stop(); } catch (_) {}
}

// Some browsers never fire onend for a stopped session — don't wait forever.
function _seqArmStopFallback() {
  clearTimeout(state._seqStopFallbackTimer);
  state._seqStopFallbackTimer = setTimeout(() => {
    if (!state._seqStopping) return;
    state._seqStopping = false;
    state._seqRecRunning = false;
    _seqRunPendingStart();
  }, 3000);
}

function _seqRunPendingStart() {
  if (!state._seqStartPending) return;
  state._seqStartPending = false;
  if (state.seqActive && state.seqIsRecording && !state._seqAudioOnly && !state._seqUserStoppedRecording) {
    _seqStartRecognition();
  }
}

function _seqStartRecognition() {
  if (state._seqStopping || state._seqRecRunning) {
    // The previous answer's session hasn't ended yet — record now (the clip
    // starts with _startAudioCapture), speech-to-text follows on its onend.
    _seqRecordingStartedUI();
    state._seqStartPending = true;
    if (!state._seqStopping) _seqStopRecognitionForRestart();
    return;
  }
  try {
    state.seqRecognition.start();
    state._seqRecRunning = true;
  } catch (e) {
    // "Already started": a session we didn't track is still live — treat it
    // as stale and start again once it has ended.
    _seqRecordingStartedUI();
    state._seqRecRunning = true;
    state._seqStartPending = true;
    _seqStopRecognitionForRestart();
  }
}

function _seqStopRecognitionForRestart() {
  state._seqStopping = true;
  _seqArmStopFallback();
  try { state.seqRecognition.stop(); } catch (_) {}
}

function setupSeqRecognition() {
  if (state.seqRecognition) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  state.seqRecognition = new SR();
  state.seqRecognition.lang           = 'en-US';
  state.seqRecognition.continuous     = true;
  state.seqRecognition.interimResults = true;

  state.seqRecognition.onstart = () => _seqRecordingStartedUI();

  state.seqRecognition.onresult = (e) => {
    // See setupRecognition()'s onresult — resets the restart-attempt streak
    // on real speech so routine Chrome auto-restarts during a long, healthy
    // answer don't exhaust the dead-mic cap and cut the recording off early.
    if (state._seqStopping) return; // late results of a session being stopped (_seqStopRecognition)
    state._seqRestartAttempts = 0;
    if (state._seqAudioOnly) return; // late results of the take dropped by _seqSwitchToAudioOnly
    // Late results of an answer already recorded — not part of the next one.
    if (state._seqUserStoppedRecording) return;
    // Deliberately NOT rendered anywhere while recording — the student's
    // transcript only becomes visible after the whole session is submitted
    // (finishSequentialSession's results screen), never live as they speak.
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) state.seqFinalTranscript += t + ' ';
      else interim += t;
    }
    state.seqInterimTranscript = interim;
    if (!state._seqAudioOnly && state.seqIsRecording && _recordingLooksSilent(state.seqFinalTranscript + ' ' + interim)) {
      _seqSwitchToAudioOnly();
      return;
    }
    if (state.seqFinalTranscript.trim() || interim.trim()) clearSeqSilenceTimer();
  };

  state.seqRecognition.onend = () => {
    state._seqRecRunning = false;
    // The end of a session stopped on purpose (the previous answer, or a stale
    // one) — it says nothing about the question on screen now.
    if (state._seqStopping) {
      state._seqStopping = false;
      clearTimeout(state._seqStopFallbackTimer);
      _seqRunPendingStart();
      return;
    }
    // A session that ended on unfinalised words will never finalise them, and
    // the restarted one begins with an empty result list — keep them now.
    if (!state._seqUserStoppedRecording && state.seqInterimTranscript.trim()) {
      state.seqFinalTranscript += state.seqInterimTranscript.trim() + ' ';
      state.seqInterimTranscript = '';
    }
    // Same transparent-resume logic as the single-question flow's
    // setupRecognition() — Chrome can end "continuous" recognition on its
    // own mid-answer; don't let that silently truncate the transcript.
    if (state.seqIsRecording && !state._seqUserStoppedRecording && state._seqRestartAttempts < 6) {
      state._seqRestartAttempts++;
      const recStatus = document.getElementById('seq-rec-status');
      if (recStatus) recStatus.textContent = '🔄 Đang kết nối lại micro...';
      setTimeout(() => {
        if (!state.seqIsRecording || state._seqUserStoppedRecording) return;
        try {
          state.seqRecognition.start();
          state._seqRecRunning = true;
        } catch (e) {
          _finishSeqRecordingUI();
        }
      }, 250);
      return;
    }
    _finishSeqRecordingUI();
  };

  state.seqRecognition.onerror = (e) => {
    console.error('Seq speech error:', e.error);
    if (state._seqStopping) return; // a session being stopped — its onend cleans up
    // See setupRecognition()'s onerror — "no-speech" is a normal pause, not
    // a failure; let onend's restart-or-stop logic handle it.
    if (e.error === 'no-speech') return;
    state._seqSrError = e.error; // _seqMicProblem: tells "mic blocked / missing" apart

    const recStatus = document.getElementById('seq-rec-status');
    const msgs = {
      'not-allowed': 'Bạn chưa cấp quyền micro.',
      'audio-capture': 'Không mở được micro — máy không tìm thấy micro, hoặc micro đang bị ứng dụng khác dùng.',
      'network':     'Trình duyệt không kết nối được dịch vụ nhận dạng giọng nói (hay gặp trên Brave/Firefox). Vui lòng dùng Google Chrome, hoặc bấm "Ghi nhận câu trả lời" để bỏ qua câu này.',
      'service-not-allowed': 'Dịch vụ nhận dạng giọng nói bị chặn trong trình duyệt này. Vui lòng dùng Google Chrome, hoặc bấm "Ghi nhận câu trả lời" để bỏ qua câu này.',
    };
    const seqMsg = msgs[e.error] || `Lỗi: ${e.error}`;
    if (recStatus) recStatus.textContent = seqMsg;
    if ((e.error === 'network' || e.error === 'service-not-allowed') && typeof showToast === 'function') {
      showToast(seqMsg, 'error', 7000);
    }
    state._seqUserStoppedRecording = true;
    _finishSeqRecordingUI();
  };
}

function startSeqRecording() {
  if (state.seqIsRecording) return;
  const canRecord = 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
  // Audio-only (Whisper transcribes each answer server-side) on a device
  // known to starve the recorder during speech-to-text, and on browsers
  // with no speech-to-text at all (Firefox / some in-app webviews).
  const audioOnly = canRecord && (_micConflictKnown() || !state.seqRecognition);
  if (!state.seqRecognition && !audioOnly) {
    showToast('Trình duyệt không hỗ trợ ghi âm cho phần luyện nói này. Vui lòng dùng Google Chrome.', 'warn');
    return;
  }
  state._seqAudioOnly = audioOnly;
  state._seqRecStarted = true; // this question really tried to record — _seqMicProblem
  state._seqSrError = '';
  _captureErrorName = '';
  state._seqUserStoppedRecording = false;
  state._seqRestartAttempts = 0;
  state._seqRecognitionEverStarted = false;
  state.seqFinalTranscript = '';
  state.seqInterimTranscript = '';
  // Every answer is recorded for the teacher (uploaded in confirmSeqAnswer).
  const capture = _startAudioCapture();
  if (audioOnly) {
    _seqRecordingStartedUI();
    capture.then(_seqWatchVoice);
    return;
  }
  _seqStartRecognition();
}

// ── A dead mic in a multi-question run (2026-12-19) ───────────────────
// A student's Part 1 homework: every answer came back empty on her laptop AND
// her phone (mic blocked / silent there), yet the run let her go through all
// 4 questions, the AI found nothing, the session was discarded and all she
// got was "hãy kiểm tra micro" — with no idea what to check. Now an answer
// with no words and no sign of a working mic stops the run on that question:
// what's wrong, how to fix it on this device, a live mic test, then
// "Thử lại câu này" or "Bỏ qua câu này".
const MIC_HEARD_PEAK = 0.01; // RMS any voice reaches, even a quiet one; a dead/muted mic stays ~0

// null = nothing wrong seen; else 'blocked' | 'nomic' | 'busy' | 'silent'.
function _seqMicProblem(transcript) {
  if (!state._seqRecStarted || _wordCount(transcript) >= SEQ_ANSWER_MIN_WORDS) return null;
  const sr = state._seqSrError;
  if (sr === 'not-allowed') return 'blocked';
  if (sr === 'audio-capture') return 'nomic';
  const ce = _captureErrorName;
  if (ce === 'NotAllowedError' || ce === 'SecurityError') return 'blocked';
  if (ce === 'NotFoundError' || ce === 'DevicesNotFoundError' || ce === 'OverconstrainedError') return 'nomic';
  if (ce === 'NotReadableError' || ce === 'TrackStartError' || ce === 'AbortError') return 'busy';
  if (ce) return 'nomic';
  // Recorder running and really measured (a suspended audio context reads 0 —
  // not evidence): not one moment loud enough to be a voice.
  const lv = _level;
  if (lv && lv.samples >= 5 && _meterCtx && _meterCtx.state === 'running' && lv.peak < MIC_HEARD_PEAK) return 'silent';
  return null;
}

// Stop this question's take (nothing audible in it — dropped) and explain.
function _seqPauseForMic(kind) {
  clearSeqSilenceTimer();
  hideSeqPrepTimer();
  hideSeqSpeakCountdown();
  state._seqStartPending = false;
  _seqStopRecognition();
  state.seqIsRecording = false;
  stopSeqElapsedTimer();
  state.seqRecordStartTime = null; // the dropped take's time isn't answer time
  _stopAudioCapture();
  state._seqAudioOnly = false;
  _finishSeqRecordingUI();
  state.seqFinalTranscript = '';
  state.seqInterimTranscript = '';
  _showSeqMicHelp(kind);
}

function _micDevice() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Mac OS X/i.test(ua)) return 'mac';
  return 'pc';
}

function _micHelpContent(kind) {
  const dev = _micDevice();
  const inApp = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Line\//i.test(navigator.userAgent || '');
  const li = (s) => `<li style="margin:4px 0">${s}</li>`;
  const steps = [];
  if (inApp) steps.push(li('Bạn đang mở trang trong <b>Zalo / Facebook</b> — các ứng dụng này hay chặn micro. Hãy mở trang bằng <b>Chrome</b> (hoặc Safari trên iPhone).'));
  let title, lead;
  if (kind === 'blocked') {
    title = 'Micro đang bị chặn';
    lead = 'Trình duyệt hoặc máy chưa cho trang này dùng micro, nên không ghi được câu trả lời nào.';
    if (dev === 'android') {
      steps.push(li('Trong Chrome: bấm <b>⋮ → Cài đặt → Cài đặt trang web → Micrô</b> → bỏ chặn trang này (hoặc bấm biểu tượng cạnh địa chỉ trang → <b>Quyền → Micrô → Cho phép</b>).'));
      steps.push(li('Trong <b>Cài đặt</b> của điện thoại: <b>Ứng dụng → Chrome → Quyền → Micrô → Cho phép</b>.'));
    } else if (dev === 'ios') {
      steps.push(li('<b>Cài đặt → Safari (hoặc Chrome) → Micrô → Cho phép</b>, rồi tải lại trang.'));
    } else {
      steps.push(li('Bấm biểu tượng <b>🔒 / ⚙</b> ở đầu thanh địa chỉ → <b>Micrô → Cho phép</b>.'));
      if (dev === 'pc') steps.push(li('Nếu vẫn bị chặn: Windows <b>Settings → Privacy &amp; security → Microphone</b> → bật <b>Microphone access</b> và <b>Let desktop apps access your microphone</b>.'));
      if (dev === 'mac') steps.push(li('Nếu vẫn bị chặn: <b>System Settings → Privacy &amp; Security → Microphone</b> → bật Google Chrome.'));
    }
  } else if (kind === 'busy') {
    title = 'Micro đang bị ứng dụng khác giữ';
    lead = 'Một ứng dụng khác đang dùng micro nên trang này không mở được.';
    steps.push(li('Tắt các ứng dụng đang dùng micro: <b>Zoom, Google Meet, Teams, Zalo/Messenger gọi, ghi âm…</b>, rồi bấm "Thử lại câu này".'));
    steps.push(li('Vẫn lỗi: đóng hẳn trình duyệt rồi mở lại.'));
  } else if (kind === 'nomic') {
    title = 'Không mở được micro';
    lead = 'Máy không tìm thấy micro nào dùng được.';
    steps.push(li('Cắm tai nghe <b>có micro</b>, hoặc dùng micro có sẵn của máy.'));
    if (dev === 'pc') steps.push(li('Windows <b>Settings → System → Sound → Input</b>: chọn đúng micro, nói thử — thanh âm lượng phải nhảy.'));
    if (dev === 'pc' || dev === 'mac') steps.push(li('Chrome: bấm <b>🔒</b> cạnh địa chỉ → <b>Cài đặt trang web</b>, mục Micrô chọn đúng micro.'));
  } else {
    title = 'Không nghe thấy tiếng của bạn';
    lead = 'Micro đã bật nhưng không thu được tiếng nào. Nếu bạn đã nói mà vẫn thấy thông báo này, micro đang có vấn đề:';
    steps.push(li('Micro có bị <b>tắt tiếng</b> không: nút mute trên tai nghe, phím tắt micro của laptop (thường là <b>F4 / Fn+F4</b>, có đèn báo).'));
    if (dev === 'pc' || dev === 'mac') {
      steps.push(li('Chrome có thể đang dùng <b>sai micro</b>: bấm <b>🔒</b> cạnh địa chỉ → <b>Cài đặt trang web</b> → mục Micrô chọn đúng micro bạn đang dùng.'));
      if (dev === 'pc') steps.push(li('Windows <b>Settings → System → Sound → Input</b>: chọn đúng micro, kéo <b>Input volume</b> lên, nói thử thấy thanh nhảy.'));
    } else {
      steps.push(li('Tắt các ứng dụng khác đang dùng micro (ghi âm, gọi điện, trợ lý giọng nói), rồi đóng hẳn Chrome và mở lại.'));
    }
    steps.push(li('Tai nghe Bluetooth: thử tháo ra và dùng micro của máy.'));
  }
  return { title, lead, steps: steps.join('') };
}

let _micTest = null; // live test in the help dialog: { stream, src, timer, to }
function _stopMicTest() {
  const t = _micTest;
  _micTest = null;
  if (!t) return;
  clearInterval(t.timer);
  clearTimeout(t.to);
  try { t.src && t.src.disconnect(); } catch (_) {}
  try { t.stream && t.stream.getTracks().forEach(tr => tr.stop()); } catch (_) {}
}

async function _startMicTest(box) {
  _stopMicTest();
  _primeAudioMeter(); // from the click — the audio context may start suspended
  const status = box.querySelector('[data-mic-status]');
  const bar = box.querySelector('[data-mic-bar]');
  const say = (s) => { if (status) status.textContent = s; };
  if (!navigator.mediaDevices?.getUserMedia) { say('❌ Trình duyệt này không dùng được micro — hãy mở trang bằng Chrome.'); return; }
  say('Đang mở micro…');
  const mine = {};
  _micTest = mine;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (_micTest !== mine || !document.body.contains(box)) { stream.getTracks().forEach(tr => tr.stop()); return; }
    mine.stream = stream;
    if (!_meterCtx) { say('✅ Đã mở được micro — bấm "Thử lại câu này" để trả lời.'); return; }
    const src = _meterCtx.createMediaStreamSource(stream);
    const an = _meterCtx.createAnalyser();
    an.fftSize = 2048;
    src.connect(an);
    mine.src = src;
    const buf = new Float32Array(an.fftSize);
    let heard = false;
    const label = stream.getAudioTracks()[0]?.label || '';
    say(`Đang nghe${label ? ` (micro: ${label})` : ''} — hãy nói vài từ…`);
    mine.timer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      if (bar) bar.style.width = Math.min(100, Math.round(rms / 0.12 * 100)) + '%';
      if (!heard && rms > VOICE_LEVEL) {
        heard = true;
        say('✅ Micro đã nghe thấy bạn — bấm "Thử lại câu này" để trả lời.');
      }
    }, 100);
    mine.to = setTimeout(() => {
      if (!heard && _micTest === mine) say('❌ Vẫn chưa nghe thấy tiếng nào — làm theo các bước ở trên rồi bấm "Thử micro" lại.');
    }, 7000);
  } catch (e) {
    if (_micTest === mine) _micTest = null;
    const n = e && e.name;
    say('❌ ' + (n === 'NotAllowedError' || n === 'SecurityError' ? 'Micro vẫn đang bị chặn — làm theo các bước ở trên (có thể cần tải lại trang).'
      : n === 'NotReadableError' || n === 'TrackStartError' ? 'Micro đang bị ứng dụng khác dùng.'
      : 'Không tìm thấy micro nào.'));
  }
}

function _closeSeqMicHelp() {
  _stopMicTest();
  const el = document.getElementById('sp-mic-help');
  if (!el) return;
  el.remove();
  if (!document.querySelector('[data-ews-dialog]')) document.documentElement.removeAttribute('data-dialogs');
}

function _showSeqMicHelp(kind) {
  _closeSeqMicHelp();
  const { title, lead, steps } = _micHelpContent(kind);
  const el = document.createElement('div');
  el.id = 'sp-mic-help';
  el.className = 'modal-overlay open'; // speaking.css shows .modal-overlay only with .open
  el.style.zIndex = '1200'; // above the run's own layers
  el.setAttribute('data-ews-dialog', '');
  el.innerHTML = `<div class="modal-box" role="alertdialog" aria-modal="true" aria-labelledby="sp-mic-help-title" style="width:min(540px,100%);background:#fff;color:#111827;border-radius:16px;display:flex;flex-direction:column;max-height:90vh">
    <div class="modal-body" style="padding-top:20px">
      <h3 id="sp-mic-help-title" style="margin:0 0 8px">🎤 ${title}</h3>
      <p style="margin:0 0 8px;color:var(--text2)">${lead}</p>
      <ol style="margin:0 0 12px;padding-left:20px;font-size:14px;line-height:1.5">${steps}</ol>
      <div style="border:1px solid var(--border,#e5e7eb);border-radius:10px;padding:10px 12px">
        <button type="button" class="btn btn-ghost" data-act="test"><i class="fas fa-microphone"></i> Thử micro</button>
        <div style="height:10px;border-radius:5px;background:#e5e7eb;margin:10px 0 6px;overflow:hidden"><span data-mic-bar style="display:block;height:100%;width:0;background:#22c55e;transition:width .1s"></span></div>
        <div data-mic-status aria-live="polite" style="font-size:13px;color:var(--text2)">Bấm "Thử micro" rồi nói vài từ — thanh xanh nhảy lên là micro đã nghe thấy bạn.</div>
      </div>
      <p style="margin:10px 0 0;font-size:12.5px;color:var(--text2)">Câu không có tiếng sẽ không được tính — bài tập về nhà chỉ hoàn thành khi trả lời đủ các câu.</p>
    </div>
    <div class="modal-footer" style="justify-content:flex-end;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn btn-ghost" data-act="skip">Bỏ qua câu này</button>
      <button type="button" class="btn btn-primary" data-act="retry"><i class="fas fa-rotate-right"></i> Thử lại câu này</button>
    </div>
  </div>`;
  // No backdrop / Escape close: the run is paused on this question until one
  // of the two buttons decides what happens to it.
  el.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'test') { _startMicTest(el); return; }
    if (act === 'retry') { _closeSeqMicHelp(); if (state.seqActive) loadSeqQuestion(); return; }
    if (act === 'skip') { _closeSeqMicHelp(); if (state.seqActive) confirmSeqAnswer({ force: true }); }
  });
  document.body.appendChild(el);
  document.documentElement.setAttribute('data-dialogs', String(document.querySelectorAll('[data-ews-dialog]').length));
  el.querySelector('[data-act="retry"]')?.focus();
}

// autoSkipped: the "haven't said anything yet" timer ran out (speaking-timer.js).
// force: record the answer as it is, even with no voice (_seqPauseForMic's
// "Bỏ qua câu này", the mock's "Nộp bài").
function confirmSeqAnswer({ autoSkipped = false, force = false } = {}) {
  if (!state.seqActive) return;
  if (!force && !autoSkipped && !state._seqConfirming) {
    const kind = _seqMicProblem((state.seqFinalTranscript + state.seqInterimTranscript).trim());
    if (kind) { _seqPauseForMic(kind); return; }
  }
  // Re-entrancy guard — the 120s speak countdown can auto-call this exactly
  // as the student manually clicks "Ghi nhận câu trả lời" (the post-load
  // 500ms lock only disables the button, not this function). A second
  // concurrent call would run against the already-advanced seqIndex,
  // pushing a bogus answer for the next question and skipping it silently.
  if (state._seqConfirming) return;
  state._seqConfirming = true;
  try {
    clearSeqSilenceTimer();
    hideSeqPrepTimer();
    hideSeqSpeakCountdown();

    // Includes the words not finalised yet: stopping recognition delivers them
    // too late for this answer, and they can be the whole answer.
    const transcript = (state.seqFinalTranscript + state.seqInterimTranscript).trim();
    // Moving to the next question — don't auto-restart this session, and don't
    // wait for its async onend to say recording is over (see _seqStopRecognition).
    state._seqStartPending = false;
    _seqStopRecognition();
    state.seqIsRecording = false;
    state.seqTotalElapsed += getSeqElapsedSeconds();
    stopSeqElapsedTimer();

    const q = state.seqQueue[state.seqIndex];
    state.seqAnswers.push({ questionId: q._id, question: q.question, part: q.part, transcript, audioOnly: !!state._seqAudioOnly, autoSkipped });
    const ansIdx = state.seqAnswers.length - 1;
    (state.seqClipJobs = state.seqClipJobs || [])[ansIdx] = _seqUploadClip(ansIdx);
    if (state._seqAudioOnly) {
      state._seqAudioOnly = false; // capture is already detached — let the UI reset
      _finishSeqRecordingUI();
    }

    state.seqIndex++;
    if (state.seqIndex < state.seqQueue.length) {
      loadSeqQuestion();
    } else {
      finishSequentialSession();
    }
  } finally {
    state._seqConfirming = false;
  }
}

// Guards the sequential (multi-part mock test) screen's "Thoát" button —
// previously wired straight to exitSequentialSession(), discarding the
// whole in-progress Part 1-3 session on a single click with zero warning
// (student UI audit, 2026-07-25 — flagged Cao since a full mock test can
// represent 10-15+ minutes of answered questions). Once the session has
// already finished (results screen showing, seqActive is false), there's
// nothing left to lose, so exit immediately without nagging.
function confirmExitSequential() {
  // Mock test: leaving is not an option — offer to hand in what's answered.
  if (state._seqMockStep && window.MockTest && window.MockTest.active()) {
    if (!state.seqActive) return;
    confirmDialog(
      'Nộp phần Speaking ngay?',
      'Câu đang trả lời sẽ được ghi nhận; các câu còn lại bị bỏ qua và AI chấm phần đã nói.',
      () => {
        state.seqQueue = state.seqQueue.slice(0, state.seqIndex + 1);
        _closeSeqMicHelp();
        confirmSeqAnswer({ force: true });
      },
      { confirmLabel: 'Nộp bài', confirmClass: 'btn-danger' }
    );
    return;
  }
  if (!state.seqActive) { exitSequentialSession(); return; }
  confirmDialog(
    'Thoát bài thi thử?',
    'Bạn đang làm dở bài thi thử nhiều phần — thoát ra bây giờ sẽ mất toàn bộ tiến độ, không thể khôi phục.',
    exitSequentialSession,
    { confirmLabel: 'Thoát', confirmClass: 'btn-danger' }
  );
}

function exitSequentialSession() {
  _seqRunningClass(false);
  state.seqActive = false;
  _closeSeqMicHelp();
  clearSeqSilenceTimer();
  hideSeqPrepTimer();
  hideSeqSpeakCountdown();
  stopSeqElapsedTimer();
  state._seqStartPending = false;
  _seqStopRecognition(); // exiting the session — don't auto-restart
  // Set synchronously rather than left for the async onend -> _finishSeqRecordingUI()
  // to clear later — otherwise starting a new sequential session before that
  // onend fires hits startSeqRecording()'s `if (state.seqIsRecording) return;`
  // guard and silently never records the new session's first question.
  state.seqIsRecording = false;
  state._seqAudioOnly = false;
  _stopAudioCapture(); // abandoned run — release the mic, nothing is uploaded
  stopExaminerSpeech();
  // Mindset test: back to the test's page.
  if (_mindsetExam) { window.location.href = mindsetExamUrl(_mindsetExam.code); return; }
  // Full mock test was launched from the home card, not from browsing a
  // topic — return there instead of the (unvisited) practice sidebar.
  showScreen(state.seqIsFullMock ? 'screen-home' : 'screen-practice');
  state.seqIsFullMock = false;
}

// An answer counts toward a homework topic set only if something was really
// said — a skipped (silent) question or a one-word reply doesn't.
const SEQ_ANSWER_MIN_WORDS = 3;
function seqAnswerCounts(transcript) {
  return String(transcript || '').split(/\s+/).filter(Boolean).length >= SEQ_ANSWER_MIN_WORDS;
}

async function finishSequentialSession() {
  _seqRunningClass(false);
  state.seqActive = false;

  // Each answer's recording is uploaded as the student moves on; wait for
  // the last ones (and any Whisper transcripts) so the attempt lists them.
  const clipJobs = (state.seqClipJobs || []).filter(Boolean);
  if (clipJobs.length) {
    const bodyEl0 = document.getElementById('seq-body');
    const resultsEl0 = document.getElementById('seq-results');
    const loadingEl0 = document.getElementById('seq-feedback-loading');
    const textEl0 = document.getElementById('seq-feedback-loading-text');
    if (bodyEl0) bodyEl0.style.display = 'none';
    if (resultsEl0) resultsEl0.style.display = 'block';
    if (loadingEl0) loadingEl0.style.display = 'flex';
    if (textEl0) textEl0.textContent = 'Đang lưu bản ghi âm của bạn…';
    await Promise.race([Promise.allSettled(clipJobs), new Promise(r => setTimeout(r, 60000))]);
  }
  const audioClips = state.seqAnswers
    .map((a, i) => (a.audioUrl ? { index: i, questionId: a.questionId || '', question: a.question || '', url: a.audioUrl } : null))
    .filter(Boolean);

  let topic, questionLabel, partForApi;
  if (_mindsetExam) {
    topic = 'Mindset ' + (/-FIN-/.test(_mindsetExam.code) ? 'Final' : 'Midterm') + ' Test';
    questionLabel = `${_mindsetExam.title} — Speaking (Part 1 + 2 + 3, ${state.seqAnswers.length} câu hỏi)`;
    partForApi = 1;
  } else if (state.seqIsFullMock) {
    topic = 'Full Mock Test';
    questionLabel = `Bài thi thử Speaking đầy đủ — Part 1 + 2 + 3 (${state.seqAnswers.length} câu hỏi)`;
    partForApi = 1;
  } else {
    topic = state.seqQueue[0]?.topic || '';
    questionLabel = `PART ${seqPartLabel(state.seqQueue)} — ${topic} (${state.seqAnswers.length} câu hỏi)`;
    partForApi = state.seqQueue[0]?.part;
  }

  const combined = state.seqAnswers.map((a, i) =>
    `Q${i + 1} (Part ${a.part}): ${a.question}\nA${i + 1}: ${a.transcript || '(không trả lời)'}`
  ).join('\n\n');
  // Which questions the run asked / really answered — a homework topic set
  // only ticks when every one was answered (resourceCompletionService).
  const sessionQuestionIds = state.seqQueue.map(q => q._id).filter(Boolean);
  const answeredQuestionIds = state.seqAnswers
    .filter(a => a.questionId && seqAnswerCounts(a.transcript)).map(a => a.questionId);
  const skipped = state.seqAnswers.filter(a => !seqAnswerCounts(a.transcript)).length;
  const homeworkNote = state.seqFromHomework
    ? (skipped
      ? `<div class="seq-homework-note seq-homework-note--warn" role="status"><i class="fas fa-triangle-exclamation"></i> Còn <strong>${skipped} câu</strong> chưa trả lời (hoặc quá ngắn) — bài tập về nhà <strong>chưa được tính hoàn thành</strong>. ${_mindsetExam ? 'Hãy thi lại phần Speaking và trả lời đủ tất cả các câu.' : 'Hãy làm lại cả chủ đề và trả lời đủ tất cả các câu.'}</div>`
      : `<div class="seq-homework-note" role="status"><i class="fas fa-circle-check"></i> Bạn đã trả lời đủ tất cả các câu — ${_mindsetExam ? 'bài tập đã được tính hoàn thành.' : 'bài tập sẽ được tính hoàn thành khi AI chấm xong.'}</div>`)
    : '';

  const bodyEl       = document.getElementById('seq-body');
  const resultsEl    = document.getElementById('seq-results');
  const loadingEl    = document.getElementById('seq-feedback-loading');
  const feedbackBody = document.getElementById('seq-feedback-body');
  const actionsEl    = document.getElementById('seq-results-actions');

  if (bodyEl)        bodyEl.style.display        = 'none';
  if (resultsEl)      resultsEl.style.display      = 'block';
  if (loadingEl)      loadingEl.style.display      = 'flex';
  if (feedbackBody)   feedbackBody.style.display   = 'none';
  if (actionsEl)       actionsEl.style.display       = 'none';
  _startFeedbackLoadingMessages('seq-feedback-loading-text');

  // Same worst-case reasoning as the single-question flow above: Gemini's
  // own ~30s timeout, plus up to ~40s more if it fails over to Groq
  // (speakingService.gradeSpeaking's fallback chain) — grading here is
  // transcript-only (the per-question recordings are only listed on the
  // attempt, for the teacher), but the combined transcript can still take a
  // while to grade. A 45s client timeout was aborting (and showing
  // a false "AI failed" error) before the server's own fallback finished.
  const _ctrl = new AbortController();
  const _killer = setTimeout(() => _ctrl.abort(), 90000);
  // Every answer (said or skipped), with its verbatim text + word timings —
  // the server grades the run as a session (per-answer review) in the
  // background and answers 202 at once; the review is polled below.
  const answers = state.seqAnswers.map((a, i) => ({
    index: i, part: a.part, questionId: a.questionId || '', question: a.question || '',
    transcript: a.transcript || '', words: Array.isArray(a.words) ? a.words : [],
  }));
  const isMockStep = !!(state._seqMockStep && window.MockTest && window.MockTest.active());

  try {
    const data = await apiFetch('/api/speaking/analyze', {
      method: 'POST',
      signal: _ctrl.signal,
      body: JSON.stringify({
        transcript: combined,
        question:   questionLabel,
        topic,
        part:       partForApi,
        duration:   state.seqTotalElapsed,
        sessionQuestionIds,
        answeredQuestionIds,
        audioClips,
        answers,
        ...(isMockStep ? { mock: true } : {}),
        ...(_mindsetExam ? { courseExam: _mindsetExam.code } : {}),
      }),
    });
    clearTimeout(_killer);
    historyStore.invalidate();
    if (data.held && _mindsetExam) {
      // Mindset exam: the AI grades it in the background, but the grade is
      // HELD until a teacher confirms it — nothing to wait for here.
      _stopFeedbackLoadingMessages();
      if (loadingEl)    loadingEl.style.display    = 'none';
      if (feedbackBody) {
        feedbackBody.style.display = 'block';
        feedbackBody.innerHTML = homeworkNote + `<div class="feedback-queued" role="status" data-testid="mx-speaking-held">
          <div class="feedback-queued-icon"><i class="fas fa-circle-check"></i></div>
          <div><div class="feedback-queued-title">Đã nộp bài thi Speaking ✓</div>
          <div class="feedback-queued-text">AI đang chấm từng câu; <b>giáo viên sẽ nghe lại, duyệt điểm rồi gửi kết quả</b> (Band + nhận xét) vào hộp thư của bạn và hiện ngay trong lịch sử bên dưới.</div></div>
        </div>
        <div class="mxs-done-actions">
          <button type="button" class="btn-primary" id="mxs-retake" data-testid="mx-speaking-retake"><i class="fas fa-rotate-right"></i> Thi lại</button>
          <a class="btn-secondary" href="${mindsetExamUrl(_mindsetExam.code)}"><i class="fas fa-arrow-left"></i> Về bài thi Mindset</a>
        </div>
        <div class="mxs-tries" id="mxs-tries" data-testid="mx-speaking-history"></div>`;
        document.getElementById('mxs-retake')?.addEventListener('click', _retakeMindsetSpeaking);
        _renderMindsetTries(document.getElementById('mxs-tries'), _mindsetExam.code, String(data.attemptId || ''));
      }
      if (actionsEl)    actionsEl.style.display    = 'none'; // own buttons above
      return;
    }
    if (data.grading && data.attemptId) {
      if (isMockStep) {
        state._mockSpeakingAttemptId = data.attemptId;
        _ensureSpeakingMockFinish();
      }
      const graded = await _awaitSessionGrade(data.attemptId);
      if (graded.status === 'left') return; // the student left the page meanwhile
      historyStore.invalidate();
      _stopFeedbackLoadingMessages();
      if (loadingEl)    loadingEl.style.display    = 'none';
      if (feedbackBody) feedbackBody.style.display = 'block';
      // The mock's own "Hoàn tất bài thi thử" pill is the only way on.
      if (actionsEl)    actionsEl.style.display    = isMockStep ? 'none' : 'flex';
      _showSessionOutcome(graded, data.attemptId, questionLabel, homeworkNote);
      return;
    }
    _stopFeedbackLoadingMessages();
    if (loadingEl)    loadingEl.style.display    = 'none';
    if (feedbackBody) feedbackBody.style.display = 'block';
    if (actionsEl)    actionsEl.style.display    = 'flex';
    if (data.queued) {
      // AI overloaded — the session was saved and will be graded in the
      // background; the band arrives in History + the inbox.
      if (feedbackBody) {
        feedbackBody.innerHTML = homeworkNote + `<div class="feedback-queued" role="status">
          <div class="feedback-queued-icon"><i class="fas fa-hourglass-half"></i></div>
          <div><div class="feedback-queued-title">AI đang xử lý — điểm sẽ được gửi sau</div>
          <div class="feedback-queued-text">${escHtml(data.message || 'Bài nói của bạn đã được lưu; khi chấm xong, điểm sẽ có trong mục Lịch sử và hộp thư.')}</div></div>
        </div>`;
      }
      if (data.attemptId) _watchQueuedAttempt(data.attemptId, questionLabel);
      toast('AI đang bận — buổi luyện đã được lưu, điểm sẽ được gửi sau.', 'info', 6000);
      return;
    }
    renderSeqFeedback(data.feedback || {});
    if (homeworkNote && feedbackBody) feedbackBody.insertAdjacentHTML('afterbegin', homeworkNote);
    if (window.showBadgeUnlocked && data.newlyUnlocked?.length) window.showBadgeUnlocked(data.newlyUnlocked);

    // Priority 2C — only for a session launched via the Today's Learning
    // popup's "Start" button. AI feedback already rendered above is the
    // real review surface; this never recomputes or invents a score.
    if (window.EWSLearning && window.EWSLearning.consumeStart('speaking')) {
      window.EWSLearning.showReviewPopup('speaking', {
        emoji: '🗣️',
        scoreLabel: 'Hoàn thành buổi luyện',
        nextAction: 'Xem lại nhận xét AI ở trên, rồi tiếp tục lộ trình.',
      });
    }
  } catch (e) {
    clearTimeout(_killer);
    console.error('finishSequentialSession:', e);
    // A mock must never trap the student: the finish pill submits without
    // an AI grade (/mock-submit) — the teacher can still grade by ear.
    if (isMockStep) _ensureSpeakingMockFinish();
    _stopFeedbackLoadingMessages();
    if (loadingEl) loadingEl.style.display = 'none';
    const aborted = e && (e.name === 'AbortError' || /abort/i.test(e.message || ''));
    const msg = (aborted || e?.coldStart)
      ? 'Server phản hồi quá lâu (có thể đang khởi động). Bấm để thử lại.'
      : 'Không thể phân tích. Vui lòng thử lại sau.';
    if (feedbackBody) {
      feedbackBody.style.display = 'block';
      feedbackBody.innerHTML = `<div class="fb-card"><p class="fb-card-text">${msg}</p>
        <button class="btn-primary" style="margin-top:10px" onclick="_retrySeqAnalyze()"><i class="fas fa-rotate-right"></i> Thử lại</button></div>`;
    }
    if (actionsEl) actionsEl.style.display = 'flex';
    showToast(msg, 'error');
  }
}

// ── Session grade polling (POST /analyze answered 202 { grading }) ──────
// Returns { status: 'analyzed'|'error'|'queued'|'gone'|'timeout', attempt }.
const SESSION_POLL_MS = 4000;
const SESSION_POLL_MAX_MS = 6 * 60 * 1000;
async function _awaitSessionGrade(attemptId) {
  const started = Date.now();
  const textEl = document.getElementById('seq-feedback-loading-text');
  for (;;) {
    await new Promise(r => setTimeout(r, SESSION_POLL_MS));
    if (!_alive) return { status: 'left' };
    const secs = Math.round((Date.now() - started) / 1000);
    if (textEl && secs > 20) textEl.textContent = `AI đang nghe lại từng câu và chấm cả bài… (${secs}s — bài dài có thể mất 1–2 phút)`;
    let attempt;
    try {
      attempt = (await apiFetch(`/api/speaking/attempts/${encodeURIComponent(attemptId)}`)).attempt;
    } catch (e) {
      if (e && e.status === 404) return { status: 'gone' };
      if (Date.now() - started > SESSION_POLL_MAX_MS) return { status: 'timeout' };
      continue; // a network blip — keep waiting
    }
    if (attempt.status === 'analyzed') return { status: 'analyzed', attempt };
    if (attempt.status === 'error') return { status: 'error', attempt };
    if (attempt.gradingQueued) return { status: 'queued', attempt };
    if (Date.now() - started > SESSION_POLL_MAX_MS) return { status: 'timeout', attempt };
  }
}

function _showSessionOutcome(graded, attemptId, questionLabel, homeworkNote) {
  const body = document.getElementById('seq-feedback-body');
  if (!body) return;
  const note = (html) => { body.innerHTML = (homeworkNote || '') + html; };
  if (graded.status === 'analyzed' && window.SpeakingSessionReview) {
    body.innerHTML = (homeworkNote || '') + '<div id="seq-session-review"></div>';
    window.SpeakingSessionReview.render(document.getElementById('seq-session-review'), graded.attempt, {
      apiFetch,
      onPractice: (_mockMode || _mindsetExam) ? null : (qid) => { exitSequentialSession(); openPracticeForQuestion(qid); },
      hidePractice: _mockMode || !!_mindsetExam,
    });
    setupDictionaryDouble('seq-feedback-body', 'speaking-seq-feedback');
    if (window.EWSLearning && window.EWSLearning.consumeStart('speaking')) {
      window.EWSLearning.showReviewPopup('speaking', {
        emoji: '🗣️', scoreLabel: 'Hoàn thành buổi luyện',
        nextAction: 'Xem lại nhận xét AI ở trên, rồi tiếp tục lộ trình.',
      });
    }
    if (_mockMode && window.MockTest && window.MockTest.active()) toast('Đã chấm xong Speaking — bấm "Hoàn tất bài thi thử" để xem kết quả.', 'success', 7000);
    return;
  }
  if (graded.status === 'gone') {
    note(`<div class="fb-card"><p class="fb-card-text">Không phát hiện được câu trả lời nào trong bản ghi — hãy kiểm tra micro rồi luyện lại nhé.</p></div>`);
    return;
  }
  if (graded.status === 'error') {
    note(`<div class="fb-card"><p class="fb-card-text">AI chưa chấm được buổi này. Bài nói đã được lưu — vào <b>Lịch sử</b> và bấm "Thử chấm lại" khi rảnh.</p></div>`);
    return;
  }
  // queued / still running: the band arrives in History + the inbox.
  note(`<div class="feedback-queued" role="status">
    <div class="feedback-queued-icon"><i class="fas fa-hourglass-half"></i></div>
    <div><div class="feedback-queued-title">AI đang xử lý — điểm sẽ được gửi sau</div>
    <div class="feedback-queued-text">Bài nói của bạn đã được lưu; khi chấm xong, điểm và phần nhận xét từng câu sẽ có trong mục Lịch sử và hộp thư.</div></div>
  </div>`);
  _watchQueuedAttempt(attemptId, questionLabel);
}

// Re-run the whole-session grading after a failed/aborted finishSequentialSession()
// — the transcripts are still in state.seqAnswers, so it can just retry.
function _retrySeqAnalyze() {
  if (state.seqAnswers && state.seqAnswers.length) {
    state.seqActive = false;
    finishSequentialSession();
  }
}

function renderSeqFeedback(fb) {
  const isV2 = !!fb.criteria;
  const scores = [
    ['Band tổng thể',       fb.overallBand, ' score-overall'],
    ['Fluency & Coherence', fb.fluency,       ''],
    ['Lexical Resource',    fb.vocabulary,    ''],
    ['Grammatical Range',   fb.grammar,       ''],
    ['Pronunciation',       fb.pronunciation, ''],
  ];
  const scoreCards = scores.map(([label, val, extraClass]) => `
    <div class="score-card${extraClass}">
      <div class="score-label">${label}</div>
      <div class="score-value" data-band="${val != null ? bandColor(val) : ''}">${val != null ? val : (isV2 ? 'N/A' : '—')}</div>
      ${extraClass && fb.provisional ? '<div class="score-sub">tạm tính (chưa chấm phát âm)</div>' : ''}
    </div>`).join('');

  let html = `
    <div class="score-header"><i class="fas fa-chart-bar"></i> Kết quả đánh giá cả buổi</div>
    <div class="score-grid">${scoreCards}</div>`;

  if (fb.overallFeedback) {
    html += `
    <div class="fb-card">
      <div class="fb-card-title"><i class="fas fa-comment-alt"></i> Nhận xét tổng thể</div>
      <p class="fb-card-text">${escHtml(fb.overallFeedback)}</p>
    </div>`;
  }
  if (isV2 && window.SpeakingCriteria) html += window.SpeakingCriteria.render(fb);
  if (fb.todaysFocus && !isV2) {
    html += `
    <div class="fb-card fb-card-focus">
      <div class="fb-card-title"><i class="fas fa-bullseye"></i> Trọng tâm hôm nay</div>
      <p class="fb-card-text">${escHtml(fb.todaysFocus)}</p>
    </div>`;
  }
  if (fb.strengths?.length && !isV2) {
    html += `
    <div class="fb-card fb-card-blue">
      <div class="fb-card-title"><i class="fas fa-star"></i> Điểm mạnh</div>
      <ul class="fb-list">${fb.strengths.map(s => `<li>${escHtml(s)}</li>`).join('')}</ul>
    </div>`;
  }
  if (fb.mistakes?.length) {
    html += `
    <div class="fb-card fb-card-red">
      <div class="fb-card-title"><i class="fas fa-times-circle"></i> Lỗi cần sửa</div>
      ${fb.mistakes.map(m => `
        <div class="error-item">
          <span class="error-wrong">${escHtml(m.original)}</span>
          <span class="error-arrow">→</span>
          <span class="error-right">${escHtml(m.corrected)}</span>
          ${m.reason ? `<div class="error-tip-row">💡 ${escHtml(m.reason)}</div>` : ''}
        </div>`).join('')}
    </div>`;
  }
  if (fb.vocabUpgrades?.length && !isV2) {
    html += `
    <div class="fb-card fb-card-green">
      <div class="fb-card-title"><i class="fas fa-arrow-up"></i> Nâng cấp từ vựng</div>
      ${fb.vocabUpgrades.map(v => `
        <div class="vocab-item">
          <span class="vocab-original">${escHtml(v.original)}</span>
          <span class="error-arrow">→</span>
          <span class="vocab-upgrade">${escHtml(v.upgrade)}</span>
          ${v.reason ? `<div class="vocab-tip-row">💡 ${escHtml(v.reason)}</div>` : ''}
        </div>`).join('')}
    </div>`;
  }
  if (fb.improvements?.length && !isV2) {
    html += `
    <div class="fb-card fb-card-yellow">
      <div class="fb-card-title"><i class="fas fa-lightbulb"></i> Gợi ý cải thiện</div>
      <ul class="fb-list">${fb.improvements.map(i => `<li>${escHtml(i)}</li>`).join('')}</ul>
    </div>`;
  }

  // What the student actually said is only ever shown here — after the
  // whole session is submitted and graded, alongside the feedback above.
  // While recording (setupSeqRecognition's onresult), it's deliberately
  // never rendered live.
  if (state.seqAnswers?.length) {
    html += `
    <details class="fb-card seq-transcript-review">
      <summary><i class="fas fa-file-alt"></i> Xem lại lời nói của bạn</summary>
      <div class="seq-transcript-list">
        ${state.seqAnswers.map((a, i) => `
          <div class="seq-transcript-item">
            <div class="seq-transcript-q">Câu ${i + 1} (Part ${a.part}): ${escHtml(a.question)}</div>
            <div class="seq-transcript-a">${a.transcript ? escHtml(a.transcript) : '<em>(Không trả lời)</em>'}</div>
          </div>`).join('')}
      </div>
    </details>`;
  }

  const feedbackBody = document.getElementById('seq-feedback-body');
  if (feedbackBody) feedbackBody.innerHTML = html;
  setupDictionaryDouble('seq-feedback-body', 'speaking-seq-feedback');
}

// ══════════════════════════════════════════════════════
// HISTORY SCREEN — the list, its filters, the Sổ lỗi tab and the home
// page's "Bài gần đây" are React (pages/speaking/History.jsx) over
// historyStore.js; the engine only asks it to (re)load and opens one
// attempt's detail (openHistoryModal, below).
// ══════════════════════════════════════════════════════

function loadHistory() { historyStore.load({ force: true }); }

// Re-grades a stuck/failed attempt against its own stored transcript (no
// new recording needed) — the history card's "Thử chấm lại" action.
async function retrySpeakingGrading(attemptId, btn) {
  const original = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Đang chấm lại...'; }
  try {
    const r = await apiFetch(`/api/speaking/${attemptId}/retry`, { method: 'POST' });
    toast(r && r.held ? 'AI đã chấm xong — chờ giáo viên duyệt điểm.' : 'Đã chấm lại thành công!', 'success');
    historyStore.load({ force: true });
    return true;
  } catch (e) {
    toast(e.message || 'Chấm lại thất bại, vui lòng thử lại sau.', 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = original; }
    return false;
  }
}

// ?tab=history&attempt=<id> (and "Bài gần đây" rows not in the loaded list)
async function openHistoryAttemptById(id) {
  try {
    const d = await apiFetch(`/api/speaking/attempts/${encodeURIComponent(id)}`);
    if (d && d.attempt && _alive) openHistoryModal(d.attempt);
  } catch (e) {
    showToast('Không mở được bài này — có thể đã quá 3 tháng và bị xoá.', 'error');
  }
}

// Blob URL for the history modal's <audio> — revoked when the modal closes
// or the next entry opens, so reviewing many past recordings in one sitting
// doesn't leak an object URL (each a few MB) per open.
let _historyAudioUrl = null;
function _revokeHistoryAudioUrl() {
  if (_historyAudioUrl) { URL.revokeObjectURL(_historyAudioUrl); _historyAudioUrl = null; }
}

async function openHistoryModal(attempt) {
  _revokeHistoryAudioUrl();
  const modal = document.getElementById('history-modal');
  const title = document.getElementById('history-modal-title');
  const body  = document.getElementById('history-modal-body');

  const isFullMock = attempt.topic === 'Full Mock Test';
  if (title) title.textContent = isFullMock ? 'Bài thi thử Speaking đầy đủ' : `Part ${attempt.part} · ${attempt.topic || 'Speaking'}`;

  // A multi-question session graded as a session: the per-answer review
  // (bands, struck-through mistakes, karaoke audio). The history list leaves
  // out the word timings, so the full attempt is loaded first.
  if (attempt.status === 'analyzed' && window.SpeakingSessionReview && window.SpeakingSessionReview.hasSessionReview(attempt)
      && (attempt.aiFeedback?.answerReviews || []).length) {
    body.innerHTML = '<div class="ssr-wait"><span class="ssr-dots"><i></i><i></i><i></i></span><p class="ssr-wait-text">Đang mở bài…</p></div>';
    _setHistoryModalPractice(null); // each answer has its own "Luyện lại" inside
    if (modal) modal.classList.add('open');
    let full = attempt;
    try { full = (await apiFetch(`/api/speaking/attempts/${encodeURIComponent(attempt._id)}`)).attempt || attempt; } catch (_) {}
    body.innerHTML = `${_teacherReviewCard(full.teacherReview)}<div id="history-session-review"></div>`;
    window.SpeakingSessionReview.render(document.getElementById('history-session-review'), full, {
      apiFetch,
      onPractice: (qid) => { closeHistoryModal(); openPracticeForQuestion(qid); },
    });
    return;
  }

  const fb   = attempt.aiFeedback || {};
  const band = fb.overallBand || 0;
  const isV2 = !!fb.criteria;
  const corrections = (fb.corrections || []).filter(c => c && (c.original || c.corrected));
  const teacherMarks = _teacherMarks(attempt);

  // What the student came back for comes first: the mistakes, then the
  // transcript with those same mistakes struck through in place (the old
  // modal showed the plain transcript, and the list near the bottom).
  const transcriptHtml = attempt.transcript
    ? (teacherMarks.length && window.SpeechMarks
      ? window.SpeechMarks.legendHtml(teacherMarks) + '<div style="white-space:pre-wrap;line-height:1.9">' + window.SpeechMarks.markHtml(attempt.transcript, teacherMarks) + '</div>'
      : `<div class="sph-transcript">${buildHighlightedTranscript(attempt.transcript, corrections.map(c => ({ original: c.original, corrected: c.corrected })))}</div>`)
    : '';

  body.innerHTML = `
    <div class="modal-question-card">
      <div class="q-meta">
        <span class="q-part-badge">${isFullMock ? 'Mock Test' : `Part ${attempt.part}`}</span>
        ${attempt.topic && !isFullMock ? `<span class="q-topic-badge">${escHtml(attempt.topic)}</span>` : ''}
        <span class="sph-modal-date">${formatDate(attempt.createdAt)}</span>
      </div>
      <div class="q-text" style="font-size:15px">${escHtml(attempt.question || '')}</div>
    </div>

    ${attempt.heldForTeacher && attempt.status !== 'error' ? '<div class="history-status-note history-status-queued">⏳ Bài thi Mindset — giáo viên đang duyệt điểm. Khi duyệt xong, Band + nhận xét hiện ở đây và trong hộp thư.</div>' : ''}
    ${attempt.status === 'pending' ? (attempt.gradingQueued
      ? '<div class="history-status-note history-status-queued">⏳ AI đang xử lý — điểm sẽ được gửi sau (hộp thư sẽ báo khi có điểm).</div>'
      : '<div class="history-status-note history-status-pending">⏳ Đang chấm bài, vui lòng quay lại sau ít phút...</div>') : ''}
    ${attempt.status === 'error' ? `
    <div class="history-status-note history-status-error">⚠️ Chấm bài thất bại cho lượt này.
      <button class="history-retry-btn" data-sph-retry="${escHtml(String(attempt._id))}"><i class="fas fa-rotate-right"></i> Thử chấm lại</button>
    </div>` : ''}

    ${band ? `
    <div class="score-grid modal-score-grid">
      <div class="score-card score-overall">
        <div class="score-label">Band tổng</div>
        <div class="score-value" data-band="${bandColor(band)}">${band}</div>
        ${fb.provisional ? '<div class="score-sub">tạm tính</div>' : ''}
      </div>
      ${fb.fluency      ? `<div class="score-card"><div class="score-label">Fluency</div><div class="score-value" data-band="${bandColor(fb.fluency)}">${fb.fluency}</div></div>` : ''}
      ${fb.vocabulary   ? `<div class="score-card"><div class="score-label">Vocabulary</div><div class="score-value" data-band="${bandColor(fb.vocabulary)}">${fb.vocabulary}</div></div>` : ''}
      ${fb.grammar      ? `<div class="score-card"><div class="score-label">Grammar</div><div class="score-value" data-band="${bandColor(fb.grammar)}">${fb.grammar}</div></div>` : ''}
      ${fb.pronunciation? `<div class="score-card"><div class="score-label">Pronunciation</div><div class="score-value" data-band="${bandColor(fb.pronunciation)}">${fb.pronunciation}</div></div>` : (isV2 ? '<div class="score-card"><div class="score-label">Pronunciation</div><div class="score-value">N/A</div></div>' : '')}
    </div>` : ''}

    ${_teacherReviewCard(attempt.teacherReview)}

    ${corrections.length ? `
    <div class="fb-card fb-card-red sph-errors-card" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-times-circle"></i> Lỗi cần sửa (${corrections.length})</div>
      ${corrections.map(c=>`
        <div class="error-item">
          <span class="error-wrong">${escHtml(c.original)}</span>
          <span class="error-arrow">→</span>
          <span class="error-right">${escHtml(c.corrected)}</span>
          ${c.explanation ? `<div class="error-tip-row">💡 ${escHtml(c.explanation)}</div>` : ''}
        </div>`).join('')}
    </div>` : (attempt.status === 'analyzed' && attempt.transcript && !fb.noGenuineAnswer ? `
    <div class="fb-card fb-card-green" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-circle-check"></i> AI không thấy lỗi ngữ pháp / dùng từ nào trong câu trả lời này</div>
    </div>` : '')}

    <div id="history-audio-slot"></div>

    ${transcriptHtml ? `
    <div class="modal-transcript">
      <div class="modal-transcript-label">📝 Transcript của bạn${teacherMarks.length ? ' <span style="font-weight:400;opacity:.75">— giáo viên đã tô màu chỗ cần sửa</span>' : (corrections.length ? ' <span style="font-weight:400;opacity:.75">— chỗ sai bị gạch, cách sửa màu xanh</span>' : '')}</div>
      ${transcriptHtml}
    </div>` : ''}

    ${isV2 && window.SpeakingCriteria ? `<div style="margin-bottom:14px">${window.SpeakingCriteria.render(fb, { compact: true })}</div>` : ''}

    ${(fb.overallFeedback || fb.feedback) ? `
    <div class="fb-card" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-comment-alt"></i> Nhận xét</div>
      <p class="fb-card-text">${escHtml(fb.overallFeedback || fb.feedback)}</p>
    </div>` : ''}

    ${fb.todaysFocus && !isV2 ? `
    <div class="fb-card fb-card-focus" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-bullseye"></i> Trọng tâm hôm nay</div>
      <p class="fb-card-text">${escHtml(fb.todaysFocus)}</p>
    </div>` : ''}

    ${fb.correctedVersion ? `
    <div class="fb-card fb-card-green" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-check-circle"></i> Phiên bản cải thiện</div>
      <p class="fb-card-text">${escHtml(fb.correctedVersion)}</p>
    </div>` : ''}

    ${fb.strengths?.length && !isV2 ? `
    <div class="fb-card fb-card-blue" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-star"></i> Điểm mạnh</div>
      <ul class="fb-list">${fb.strengths.map(s=>`<li>${escHtml(s)}</li>`).join('')}</ul>
    </div>` : ''}

    ${fb.vocabUpgrades?.length && !isV2 ? `
    <div class="fb-card fb-card-green" style="margin-bottom:14px">
      <div class="fb-card-title"><i class="fas fa-arrow-up"></i> Nâng cấp từ vựng</div>
      ${fb.vocabUpgrades.map(v=>`
        <div class="vocab-item">
          <span class="vocab-original">${escHtml(v.original)}</span>
          <span class="error-arrow">→</span>
          <span class="vocab-upgrade">${escHtml(v.upgrade)}</span>
          ${v.reason ? `<div class="vocab-tip-row">💡 ${escHtml(v.reason)}</div>` : ''}
        </div>`).join('')}
    </div>` : ''}

    ${fb.suggestions?.length && !isV2 ? `
    <div class="fb-card fb-card-yellow">
      <div class="fb-card-title"><i class="fas fa-lightbulb"></i> Gợi ý cải thiện</div>
      <ul class="fb-list">${fb.suggestions.map(s=>`<li>${escHtml(s)}</li>`).join('')}</ul>
    </div>` : ''}
  `;

  _setHistoryModalPractice(isFullMock ? null : attempt.questionId);
  body.scrollTop = 0;
  setupDictionaryDouble('history-modal-body', 'speaking-history');
  if (modal) modal.classList.add('open');


  // Recording saved to History on the server — plays on any device.
  if (attempt.audioUrl) {
    const slot = document.getElementById('history-audio-slot');
    if (slot) {
      slot.innerHTML = `
        <div class="modal-audio-playback">
          <div class="modal-transcript-label">🔊 Bản ghi âm của bạn <span class="modal-audio-note">(lưu 3 tháng)</span></div>
          <audio controls preload="metadata" src="${escHtml(attempt.audioUrl)}"></audio>
        </div>`;
    }
    return;
  }

  // Older attempts: best-effort, async — only present if this exact browser/
  // device made the recording (IndexedDB is local-only, never syncs).
  if (window.SpeakingAudioStore && attempt._id) {
    const blob = await window.SpeakingAudioStore.getAudioRecording(attempt._id);
    const slot = document.getElementById('history-audio-slot');
    if (blob && slot) {
      _revokeHistoryAudioUrl();
      _historyAudioUrl = URL.createObjectURL(blob);
      slot.innerHTML = `
        <div class="modal-audio-playback">
          <div class="modal-transcript-label">🔊 Bản ghi âm (chỉ có trên thiết bị này)</div>
          <audio controls src="${_historyAudioUrl}"></audio>
        </div>`;
    }
  }
}

// Teacher highlights (🔴 lỗi / 🟡 chưa tự nhiên) — painted on the transcript
// below and listed in the teacher card (js/shared/speech-marks.js).
function _teacherMarks(attempt) {
  const t = attempt && attempt.teacherReview;
  return (t && t.reviewedAt && Array.isArray(t.highlights)) ? t.highlights : [];
}

// Teacher's grade + comment from the admin review queue
// (services/teacherReviewService.js) — shown above the AI feedback.
function _teacherReviewCard(t) {
  if (!t || !t.reviewedAt) return '';
  const sc = t.scores || {};
  const label = { fluency: 'Fluency', vocabulary: 'Vocabulary', grammar: 'Grammar', pronunciation: 'Pronunciation' };
  const parts = Object.keys(sc).filter(k => sc[k] != null).map(k => `${label[k] || k}: <b>${Number(sc[k]).toFixed(1)}</b>`);
  return `
    <div class="fb-card" style="margin-bottom:14px;border:1px solid #6ee7b7;background:rgba(16,185,129,.08)">
      <div class="fb-card-title" style="color:#059669">💬 Giáo viên chấm${t.band != null ? ` — Band ${Number(t.band).toFixed(1)}` : ''}</div>
      ${parts.length ? `<p class="fb-card-text" style="margin-bottom:6px">${parts.join(' · ')}</p>` : ''}
      ${t.note ? `<p class="fb-card-text" style="white-space:pre-wrap">${escHtml(t.note)}</p>` : ''}
      ${(t.highlights || []).length && window.SpeechMarks ? `<div class="fb-card-text" style="font-weight:700;margin-top:10px">🖍️ Lỗi & cụm chưa tự nhiên (${t.highlights.length}) — xem tô màu trong transcript bên dưới</div>${window.SpeechMarks.listHtml(t.highlights)}` : ''}
      <p class="fb-card-text" style="font-size:12px;opacity:.7;margin-top:6px">${escHtml(t.reviewerName || '')}${t.reviewedAt ? ' · ' + formatDate(t.reviewedAt) : ''}</p>
    </div>`;
}

function closeHistoryModal() {
  _revokeHistoryAudioUrl();
  const modal = document.getElementById('history-modal');
  if (modal) modal.classList.remove('open');
  modal?.querySelectorAll('audio').forEach(a => { try { a.pause(); } catch (_) {} });
}

// The detail's "Luyện lại câu này" (footer) — single answers with a question.
function _setHistoryModalPractice(questionId) {
  const btn = document.getElementById('history-modal-practice');
  if (!btn) return;
  btn.hidden = !questionId || _mockMode;
  btn.dataset.qid = questionId ? String(questionId) : '';
}
function practiceFromHistoryModal() {
  const qid = document.getElementById('history-modal-practice')?.dataset.qid;
  if (!qid) return;
  closeHistoryModal();
  openPracticeForQuestion(qid);
}

// Clicks inside the history modal: the dark backdrop closes it, and the
// "Thử chấm lại" button of a failed grade (no inline onclick any more).
function _onHistoryModalClick(e) {
  const modal = document.getElementById('history-modal');
  if (e.target === modal) { closeHistoryModal(); return; }
  const retry = e.target.closest?.('[data-sph-retry]');
  if (retry) {
    retrySpeakingGrading(retry.dataset.sphRetry, retry).then(ok => { if (ok) closeHistoryModal(); });
  }
}
function _onSeqPreviewClick(e) {
  if (e.target === document.getElementById('seq-preview-modal')) closeSeqPreviewModal();
}


// ══════════════════════════════════════════════════════
// MATERIALS SCREEN
// ══════════════════════════════════════════════════════

async function loadMaterialFilters() {
  try {
    const data = await apiFetch('/api/speaking/material-filters');

    const qChips = document.getElementById('quarter-chips');
    if (qChips) {
      qChips.innerHTML = `<span class="pv-chip active" data-quarter="all" onclick="setQuarterFilter('all',this)">Tất cả</span>`;
      (data.quarters || []).forEach(q => {
        const s = document.createElement('span');
        s.className = 'pv-chip'; s.dataset.quarter = q; s.textContent = q;
        s.onclick = () => setQuarterFilter(q, s);
        qChips.appendChild(s);
      });
    }

    const tChips = document.getElementById('topic-chips');
    if (tChips) {
      tChips.innerHTML = `<span class="pv-chip active" data-topic="all" onclick="setTopicFilter('all',this)">Tất cả</span>`;
      (data.topics || []).forEach(t => {
        const s = document.createElement('span');
        s.className = 'pv-chip'; s.dataset.topic = t; s.textContent = t;
        s.onclick = () => setTopicFilter(t, s);
        tChips.appendChild(s);
      });
    }
  } catch (e) { console.error('loadMaterialFilters:', e); }
}

function setQuarterFilter(q, el) {
  document.querySelectorAll('#quarter-chips .pv-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  state.materialFilter.quarter = q;
  loadMaterials();
}

function setTopicFilter(t, el) {
  document.querySelectorAll('#topic-chips .pv-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  state.materialFilter.topic = t;
  loadMaterials();
}

// Clicking two filter chips quickly: the slower (older) answer used to land
// last and show the wrong quarter/topic's documents under the active chips.
let _materialsSeq = 0;
async function loadMaterials() {
  const list = document.getElementById('materials-list');
  if (!list) return;
  const seq = ++_materialsSeq;
  list.innerHTML = '<div class="spinner"></div>';

  const { quarter, topic } = state.materialFilter;
  const params = [];
  if (quarter !== 'all') params.push(`quarter=${encodeURIComponent(quarter)}`);
  if (topic   !== 'all') params.push(`topic=${encodeURIComponent(topic)}`);
  const qs = params.length ? '?' + params.join('&') : '';

  try {
    const data      = await apiFetch(`/api/speaking/materials${qs}`);
    if (seq !== _materialsSeq) return;
    const materials = data.materials || [];

    if (!materials.length) {
      list.innerHTML = '<div class="materials-empty">Chưa có tài liệu nào.</div>';
      return;
    }

    list.innerHTML = '';
    materials.forEach(m => {
      const card = document.createElement('div');
      card.className = 'pv-doc-card';
      card.innerHTML = `
        <div class="pv-doc-icon">📄</div>
        <div class="pv-doc-info">
          <div class="pv-doc-title">${escHtml(m.title)}</div>
          <div class="pv-doc-meta">${escHtml(m.quarter)} · ${escHtml(m.topic)}</div>
        </div>`;
      card.onclick = () => openMaterial(m, card);
      list.appendChild(card);
    });
  } catch (e) {
    if (seq !== _materialsSeq) return;
    list.innerHTML = '<div class="materials-empty">Lỗi tải tài liệu.</div>';
    console.error('loadMaterials:', e);
  }
}

function openMaterial(m, card) {
  document.querySelectorAll('.pv-doc-card').forEach(c => c.classList.remove('active'));
  card.classList.add('active');

  const placeholder = document.getElementById('pdf-placeholder');
  const wrap        = document.getElementById('sp-viewer-wrap');
  const frame       = document.getElementById('pdf-frame');
  const right       = document.getElementById('materials-right');

  if (placeholder) placeholder.style.display = 'none';
  if (wrap)        wrap.style.display         = 'flex';
  if (frame)       frame.src = `https://docs.google.com/viewer?url=${encodeURIComponent(m.pdfUrl)}&embedded=true`;

  const titleEl = document.getElementById('sp-viewer-title');
  const dlBtn   = document.getElementById('sp-download-btn');
  const tabBtn  = document.getElementById('sp-newtab-btn');
  if (titleEl) titleEl.textContent = m.title;
  if (dlBtn)   dlBtn.href  = m.pdfUrl;
  if (tabBtn)  tabBtn.href = m.pdfUrl;

  if (window.innerWidth <= 768 && right) {
    right.classList.add('mobile-open');
    document.querySelector('#screen-materials .pv-sidebar').style.display = 'none';
    right.scrollIntoView({ behavior: 'smooth' });
  }
}

function closeMobilePdf() {
  const right   = document.getElementById('materials-right');
  const sidebar = document.querySelector('#screen-materials .pv-sidebar');
  if (right)   right.classList.remove('mobile-open');
  if (sidebar) sidebar.style.display = '';
}

// ──────────────────────────────────────────────────────
// Navigation helper — free user quay lại upgrade screen
// ──────────────────────────────────────────────────────
function goBackFromHistory() {
  // Origin-tracked explicitly (goHistory(fromScreen)) rather than inferred
  // from premium status — screen-home is browsable by free users now too
  // (soft-gate unification, 2026-08-26), so "free user" no longer implies
  // "must have come from screen-upgrade".
  if (state._historyReturnScreen === 'screen-upgrade') {
    state._historyReturnScreen = null;
    state._historyPushed = false;
    showScreen('screen-upgrade');
  } else if (state._historyPushed && (window.history.state?.idx ?? 0) > 0) {
    // Opened from a screen of this page: go back to exactly it (its Part
    // and open question too — the old button pushed a bare ?tab=practice).
    state._historyPushed = false;
    state._historyReturnScreen = null;
    window.history.back();
  } else if (state._historyReturnScreen === 'screen-practice') {
    state._historyReturnScreen = null;
    showScreen('screen-practice');
    syncTabUrl('practice');
  } else {
    goHome();
  }
}

// Premium upgrade modal (openUpgradeModal, closeUpgradeModal,
// selectUpgradePlan, submitUpgradeRequest, copyUpgradeAccount) is now the
// shared, site-wide js/upgrade-modal.js component — see speaking.html.
// (The old openSpeakingUpgradeModal()/submitSpeakingUpgradeRequest() here
// posted to a nonexistent /api/upgrade-request route and always 404'd.)

/* ═══════════════ speaking-timer.js ═══════════════ */

function fmtTime(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function clearAllTimers() {
  clearInterval(state.elapsedTimer);
  clearInterval(state.prepTimer);
  clearInterval(state.speakTimer);
  state.elapsedTimer = state.prepTimer = state.speakTimer = null;
}

// ──────────────────────────────────────────────────────
// Part 2 – Prep Timer (60s)
// ──────────────────────────────────────────────────────
function startPrepTimer() {
  clearInterval(state.prepTimer);
  state.prepSecondsLeft = 60;

  const prepEl    = document.getElementById('p2-prep');
  const clockEl   = document.getElementById('p2-prep-clock');
  const btnRecord = document.getElementById('btn-record');

  if (!prepEl) return;
  prepEl.style.display = 'block';
  if (clockEl)  clockEl.textContent = fmtTime(state.prepSecondsLeft);
  if (btnRecord) { btnRecord.disabled = true; btnRecord.classList.add('btn-record--disabled'); }

  state.prepTimer = setInterval(() => {
    state.prepSecondsLeft--;
    if (clockEl) clockEl.textContent = fmtTime(state.prepSecondsLeft);
    if (state.prepSecondsLeft <= 0) {
      clearInterval(state.prepTimer);
      state.prepTimer = null;
      hidePrepTimer();
      showToast('⏰ Hết thời gian chuẩn bị — Bắt đầu nói!', 'info');
      _startRecordingGuarded();
    }
  }, 1000);
}

function skipPrep() {
  clearInterval(state.prepTimer);
  state.prepTimer = null;
  hidePrepTimer();
  _startRecordingGuarded();
}

function hidePrepTimer() {
  const prepEl    = document.getElementById('p2-prep');
  const btnRecord = document.getElementById('btn-record');
  if (prepEl)    prepEl.style.display = 'none';
  if (btnRecord) { btnRecord.disabled = false; btnRecord.classList.remove('btn-record--disabled'); }
}

// ──────────────────────────────────────────────────────
// Part 2 – Speaking Countdown (3 min — student can stop any time)
// ──────────────────────────────────────────────────────
function startSpeakCountdown() {
  if (state.currentQuestion?.part !== 2) return;
  clearInterval(state.speakTimer);
  state.speakSecondsLeft = 180;

  const cdEl = document.getElementById('p2-speak-countdown');
  const tmEl = document.getElementById('p2-speak-time');
  if (cdEl) cdEl.classList.remove('hidden');
  if (tmEl) tmEl.textContent = fmtTime(state.speakSecondsLeft);

  state.speakTimer = setInterval(() => {
    state.speakSecondsLeft--;
    if (tmEl) tmEl.textContent = fmtTime(state.speakSecondsLeft);
    if (state.speakSecondsLeft === 30) showToast('⚠️ Còn 30 giây!', 'warn');
    if (state.speakSecondsLeft <= 0) {
      clearInterval(state.speakTimer);
      state.speakTimer = null;
      if (state.recognition) {
        // Mark it a deliberate stop so onend doesn't try to auto-restart.
        state._userStoppedRecording = true;
        try { state.recognition.stop(); } catch (e) {}
      }
      state.isRecording = false;
      showToast('⏰ Hết 3 phút — ghi âm đã dừng.', 'info');
      hideSpeakCountdown();
      // Run teardown directly — don't wait for recognition.onend. Chrome and
      // Brave frequently don't fire onend after stop(), which left the
      // elapsed timer running past the cap and the button stuck on "Dừng".
      if (typeof _finishRecordingUI === 'function') _finishRecordingUI();
    }
  }, 1000);
}

function hideSpeakCountdown() {
  const cdEl = document.getElementById('p2-speak-countdown');
  if (cdEl) cdEl.classList.add('hidden');
  clearInterval(state.speakTimer);
  state.speakTimer = null;
}

// ──────────────────────────────────────────────────────
// Elapsed timer
// ──────────────────────────────────────────────────────
function startElapsedTimer() {
  clearInterval(state.elapsedTimer);
  state.recordStartTime = Date.now();
  const el = document.getElementById('rec-elapsed');
  if (el) el.classList.remove('hidden');

  // Cache outside the interval, same pattern as startPrepTimer/startSpeakCountdown
  // above — was re-querying this id every tick.
  const t = document.getElementById('rec-elapsed-time');
  state.elapsedTimer = setInterval(() => {
    const secs = Math.floor((Date.now() - state.recordStartTime) / 1000);
    if (t) t.textContent = fmtTime(secs);
    // Hard backstop: nothing legitimately records for >5 min (Part 2 is
    // capped at 3). Getting here means the stop path desynced (onend never
    // fired) — force teardown so the button/timer can't stay stuck.
    if (secs >= 300) {
      stopElapsedTimer();
      if (typeof _finishRecordingUI === 'function') _finishRecordingUI();
      if (typeof showToast === 'function') showToast('Ghi âm đã tự dừng sau 5 phút.', 'info');
    }
  }, 1000);
}

function stopElapsedTimer() {
  clearInterval(state.elapsedTimer);
  state.elapsedTimer = null;
}

function getElapsedSeconds() {
  if (!state.recordStartTime) return 0;
  return Math.floor((Date.now() - state.recordStartTime) / 1000);
}

/* ──────────────────────────────────────────────────────
   Sequential (mock-test) topic practice — mirrors the timers
   above but targets seq- prefixed elements/state fields, fully
   isolated from the single-question flow's timers.
   ────────────────────────────────────────────────────── */

// Part 2 – Prep Timer (60s)
function startSeqPrepTimer() {
  clearInterval(state.seqPrepTimer);
  state.seqPrepSecondsLeft = (_examTiming() && _examTiming().part2Prep) || 60;

  const prepEl  = document.getElementById('seq-p2-prep');
  const clockEl = document.getElementById('seq-p2-prep-clock');
  if (!prepEl) return;
  prepEl.style.display = 'block';
  // nothing to record while preparing: the mic + "Ghi nhận" hide (is-prep)
  document.getElementById('seq-body')?.classList.add('is-prep');
  if (clockEl) clockEl.textContent = fmtTime(state.seqPrepSecondsLeft);

  state.seqPrepTimer = setInterval(() => {
    state.seqPrepSecondsLeft--;
    if (clockEl) clockEl.textContent = fmtTime(state.seqPrepSecondsLeft);
    if (state.seqPrepSecondsLeft <= 0) {
      clearInterval(state.seqPrepTimer);
      state.seqPrepTimer = null;
      hideSeqPrepTimer();
      showToast('⏰ Hết thời gian chuẩn bị — Bắt đầu nói!', 'info');
      startSeqRecording();
    }
  }, 1000);
}

function skipSeqPrep() {
  clearInterval(state.seqPrepTimer);
  state.seqPrepTimer = null;
  hideSeqPrepTimer();
  startSeqRecording();
}

function hideSeqPrepTimer() {
  const prepEl = document.getElementById('seq-p2-prep');
  if (prepEl) prepEl.style.display = 'none';
  document.getElementById('seq-body')?.classList.remove('is-prep');
}

// Part 2 – Speaking Countdown (3 min — student can stop any time). In a
// Mindset exam every answer has one (_examTiming: Part 1 / Part 2 / Part 3
// caps) so the test can't run past ~5 minutes.
function startSeqSpeakCountdown() {
  clearInterval(state.seqSpeakTimer);
  const T = _examTiming();
  const q = state.seqQueue[state.seqIndex];
  const part = q ? q.part : 2;
  const total = T ? ((part === 1 ? T.part1 : part === 3 ? T.part3 : T.part2Speak) || 180) : 180;
  const warnAt = total > 45 ? 30 : 10;
  state.seqSpeakSecondsLeft = total;

  const cdEl = document.getElementById('seq-p2-speak-countdown');
  const tmEl = document.getElementById('seq-p2-speak-time');
  if (cdEl) cdEl.classList.remove('hidden');
  if (tmEl) tmEl.textContent = fmtTime(state.seqSpeakSecondsLeft);

  state.seqSpeakTimer = setInterval(() => {
    state.seqSpeakSecondsLeft--;
    if (tmEl) tmEl.textContent = fmtTime(state.seqSpeakSecondsLeft);
    if (state.seqSpeakSecondsLeft === warnAt) showToast(`⚠️ Còn ${warnAt} giây!`, 'warn');
    if (state.seqSpeakSecondsLeft <= 0) {
      clearInterval(state.seqSpeakTimer);
      state.seqSpeakTimer = null;
      if (state.seqIsRecording && state.seqRecognition) {
        try { state.seqRecognition.stop(); } catch (e) {}
      }
      showToast(`⏰ Hết ${_fmtSecs(total)} — tự động chuyển câu tiếp theo.`, 'info');
      hideSeqSpeakCountdown();
      confirmSeqAnswer();
    }
  }, 1000);
}

function hideSeqSpeakCountdown() {
  const cdEl = document.getElementById('seq-p2-speak-countdown');
  if (cdEl) cdEl.classList.add('hidden');
  clearInterval(state.seqSpeakTimer);
  state.seqSpeakTimer = null;
}

// Elapsed timer (per-question, accumulated into state.seqTotalElapsed on confirm)
function startSeqElapsedTimer() {
  clearInterval(state.seqElapsedTimer);
  state.seqRecordStartTime = Date.now();
  const el = document.getElementById('seq-rec-elapsed');
  if (el) el.classList.remove('hidden');

  const t = document.getElementById('seq-rec-elapsed-time');
  state.seqElapsedTimer = setInterval(() => {
    const secs = Math.floor((Date.now() - state.seqRecordStartTime) / 1000);
    if (t) t.textContent = fmtTime(secs);
  }, 1000);
}

function stopSeqElapsedTimer() {
  clearInterval(state.seqElapsedTimer);
  state.seqElapsedTimer = null;
}

function getSeqElapsedSeconds() {
  if (!state.seqRecordStartTime) return 0;
  return Math.floor((Date.now() - state.seqRecordStartTime) / 1000);
}

// Part 1/3 – "haven't said anything yet" auto-advance grace timer.
// Cancelled the moment any speech (interim or final) is detected — see
// speaking.js's setupSeqRecognition() onresult handler. Was 3s, which
// fired before most students had even taken a breath to start answering —
// widened to 6s (student UI audit follow-up, 2026-07-26).
function startSeqSilenceTimer() {
  clearInterval(state.seqSilenceTimer);
  state.seqSilenceSecondsLeft = 6;

  const hintEl  = document.getElementById('seq-silence-hint');
  const countEl = document.getElementById('seq-silence-count');
  if (hintEl) hintEl.classList.remove('hidden');
  if (countEl) countEl.textContent = state.seqSilenceSecondsLeft;

  state.seqSilenceTimer = setInterval(() => {
    state.seqSilenceSecondsLeft--;
    if (countEl) countEl.textContent = state.seqSilenceSecondsLeft;
    if (state.seqSilenceSecondsLeft <= 0) {
      clearInterval(state.seqSilenceTimer);
      state.seqSilenceTimer = null;
      if (hintEl) hintEl.classList.add('hidden');
      confirmSeqAnswer({ autoSkipped: true });
    }
  }, 1000);
}

function clearSeqSilenceTimer() {
  const hintEl = document.getElementById('seq-silence-hint');
  if (hintEl) hintEl.classList.add('hidden');
  clearInterval(state.seqSilenceTimer);
  state.seqSilenceTimer = null;
}

/* ═══════════════ speaking-tips.js ═══════════════ */
const SST_LAST_LESSON_KEY = 'sst_last_lesson';
const SST_COLLAPSED_KEY = 'sst_collapsed_categories';
const SST_READ_KEY = 'sst_read_lessons';

let sstLessons = [];
let sstCategories = [];
let sstCurrentKey = null;
let sstLoaded = false; // guards against re-fetching every time the screen is reopened
// Guarded — a malformed value here (partial write from a storage-quota
// error, manual edit, future format change) previously threw synchronously
// at script-parse time, aborting this whole file (including initSpeakingTips)
// before speaking.js even loads, permanently stranding the Speaking Tips
// screen on its loading placeholder with no error shown.
function _sstSafeParse(json, fallback) {
  if (json == null) return fallback;
  try { return JSON.parse(json); } catch { return fallback; }
}
let sstCollapsed = new Set(_sstSafeParse(localStorage.getItem(SST_COLLAPSED_KEY), []));
let sstRead = new Set(_sstSafeParse(localStorage.getItem(SST_READ_KEY), []));

function sstKeyOf(l) { return l.category + '||' + l.lessonKey; }

function sstMarkRead(key) {
  if (sstRead.has(key)) return;
  sstRead.add(key);
  localStorage.setItem(SST_READ_KEY, JSON.stringify([...sstRead]));
}

// A load still on its way when the student leaves the page (or the page is
// opened again) is dropped: it used to write into the new visit's state and
// throw on the panel that was no longer there.
let _sstReq = 0;

async function initSpeakingTips() {
  if (sstLoaded) { _sstSyncFromUrl(); return; }
  sstLoaded = true;
  const req = ++_sstReq;
  const stale = () => req !== _sstReq || !_alive || !document.getElementById('sst-main-content');
  try {
    const data = await apiFetch('/api/speaking-tips/lessons');
    if (stale()) return;
    if (!data.success) throw new Error('load failed');
    sstLessons = data.lessons || [];
    sstCategories = [...new Set(sstLessons.map(l => l.category))];

    const savedKey = localStorage.getItem(SST_LAST_LESSON_KEY);
    const savedLesson = savedKey && sstLessons.find(l => sstKeyOf(l) === savedKey);
    // ?tip= (per-lesson URL) wins over the last-viewed lesson.
    const urlLesson = window.RouteParams ? window.RouteParams.findTip(sstLessons) : null;
    const initialLesson = urlLesson || savedLesson || sstLessons[0] || null;
    sstCurrentKey = initialLesson ? sstKeyOf(initialLesson) : null;

    sstRenderSidebar();
    if (sstCurrentKey) sstSelectLesson(sstCurrentKey, { history: 'replace' });
    else document.getElementById('sst-main-content').innerHTML = '<div class="sst-loading">Chưa có nội dung.</div>';
  } catch (err) {
    if (stale()) return;
    sstLoaded = false; // allow a retry (e.g. transient network error) next time the screen opens
    document.getElementById('sst-main-content').innerHTML =
      '<div class="sst-loading"><div class="sst-loading-icon">⚠️</div>Không tải được nội dung. Vui lòng thử lại sau.</div>';
    if (typeof showToast === 'function') showToast('Không tải được Speaking Tips', 'error');
  }
}

function sstRenderSidebar() {
  let html = '';
  sstCategories.forEach(cat => {
    const lessons = sstLessons.filter(l => l.category === cat).sort((a, b) => a.orderIndex - b.orderIndex);
    if (!lessons.length) return;
    const isCollapsed = sstCollapsed.has(cat);
    html += '<div class="sst-cat-group' + (isCollapsed ? ' collapsed' : '') + '" data-cat="' + escAttr(cat) + '">'
      + '<button class="sst-cat-header" onclick="sstToggleCategory(' + JSON.stringify(cat).replace(/"/g, '&quot;') + ')">'
      + '<span>' + escHtml(cat) + '</span>'
      + '<span class="sst-cat-count">' + lessons.length + '</span>'
      + '<i class="fas fa-chevron-down sst-cat-chevron"></i>'
      + '</button>'
      + '<div class="sst-lesson-list">'
      + lessons.map(l => {
          const k = sstKeyOf(l);
          const active = k === sstCurrentKey ? ' active' : '';
          const done = sstRead.has(k) ? '<i class="fas fa-check-circle sst-done-icon" title="Đã xem"></i>' : '';
          return '<button class="sst-lesson-item' + active + '" onclick="sstSelectLesson(' + JSON.stringify(k).replace(/"/g, '&quot;') + ')">'
            + '<span class="sst-lesson-icon">' + (l.icon || '🎙️') + '</span>'
            + '<span class="sst-lesson-title">' + escHtml(l.title) + '</span>' + done + '</button>';
        }).join('')
      + '</div></div>';
  });
  const el = document.getElementById('sst-cat-list');
  if (el) el.innerHTML = html || '<div class="sst-no-results">Chưa có nội dung.</div>';
}

function sstToggleCategory(cat) {
  if (sstCollapsed.has(cat)) sstCollapsed.delete(cat); else sstCollapsed.add(cat);
  localStorage.setItem(SST_COLLAPSED_KEY, JSON.stringify([...sstCollapsed]));
  sstRenderSidebar();
}

// opts.history: 'push' (default — a sidebar click gets its own Back step)
// or 'replace' (initial/restored selection).
function sstSelectLesson(key, opts) {
  const lesson = sstLessons.find(l => sstKeyOf(l) === key);
  if (!lesson) return;
  if (window.RouteParams && _sstTipsVisible()) {
    window.RouteParams.syncTip(lesson, sstLessons, !(opts && opts.history === 'replace'));
  }
  sstCurrentKey = key;
  localStorage.setItem(SST_LAST_LESSON_KEY, key);
  sstMarkRead(key);
  if (window.reportContentView) window.reportContentView('speaking_tip', lesson._id); // homework "mở xem là xong"
  sstRenderSidebar();
  sstRenderLessonContent(lesson);
  const panel = document.getElementById('screen-speaking-tips');
  if (panel) panel.scrollTo({ top: 0, behavior: 'smooth' });
}

// Only write ?tip= while the Tips view is what's on screen — the lesson
// fetch can resolve after the student already switched to another view.
function _sstTipsVisible() {
  return !!document.getElementById('screen-speaking-tips')?.classList.contains('active');
}

// Re-entering the Tips view (tab switch, Back/Forward): open the lesson the
// URL names, or put the current one back into the URL.
function _sstSyncFromUrl() {
  if (!sstLessons.length || !window.RouteParams) return;
  const want = window.RouteParams.findTip(sstLessons);
  if (want && sstKeyOf(want) !== sstCurrentKey) { sstSelectLesson(sstKeyOf(want), { history: 'replace' }); return; }
  const cur = sstLessons.find(l => sstKeyOf(l) === sstCurrentKey);
  if (cur && _sstTipsVisible()) window.RouteParams.syncTip(cur, sstLessons, false);
}

function sstRenderLessonContent(lesson) {
  // .pf-hero = the coloured banner from css/playful.css (Lulu & Lumi added by playful.js).
  let html = '<div class="sst-hero pf-hero pf-hero-tip pf-hero-orange" data-mascot="think"><div class="pf-hero-body">'
    + '<div class="sst-hero-cat"><span class="pf-tag">' + escHtml(lesson.category) + '</span></div>'
    + '<h1 class="sst-hero-title">' + (lesson.icon || '🎙️') + ' ' + escHtml(lesson.title) + '</h1>'
    + '</div></div>';
  html += '<div class="sst-content">' + lesson.blocks.map(sstRenderBlock).join('') + '</div>';
  document.getElementById('sst-main-content').innerHTML = html;
}

function sstRenderBlock(block) {
  switch (block.type) {
    case 'overview': return sstRenderOverview(block.data);
    case 'steps':    return sstRenderSteps(block.data);
    case 'list':     return sstRenderList(block.data);
    case 'example':  return sstRenderExample(block.data);
    case 'callout':  return sstRenderCallout(block.data);
    case 'table':    return sstRenderTable(block.data);
    case 'summary':  return sstRenderSummary(block.data);
    default: return '';
  }
}

function sstRenderOverview(text) {
  return '<div class="sst-block"><div class="sst-block-label"><i class="fas fa-book-open"></i> Tổng quan</div>'
    + '<div class="sst-overview-text">' + escHtml(text) + '</div></div>';
}

function sstRenderSteps(items) {
  const rows = (items || []).map(s =>
    '<div class="sst-step-item"><span class="sst-step-num"><i class="fas fa-arrow-right"></i></span>'
    + '<div><div class="sst-step-title">' + escHtml(s.title) + '</div>'
    + '<div class="sst-step-desc">' + escHtml(s.description) + '</div></div></div>'
  ).join('');
  return '<div class="sst-block"><div class="sst-block-label"><i class="fas fa-list-ol"></i> Quy trình</div>' + rows + '</div>';
}

function sstRenderList(data) {
  const items = (data.items || []).map(t =>
    '<div class="sst-list-item"><i class="fas fa-circle"></i><span>' + escHtml(t) + '</span></div>'
  ).join('');
  const title = data.title ? '<div class="sst-list-title">' + escHtml(data.title) + '</div>' : '';
  return '<div class="sst-block">' + title + items + '</div>';
}

// { label, lines: [{tag, text}], note }
function sstRenderExample(items) {
  const cards = (items || []).map(ex => {
    const label = ex.label ? '<div class="sst-example-label">' + escHtml(ex.label) + '</div>' : '';
    const lines = (ex.lines || []).map(ln =>
      '<div class="sst-example-row"><strong>' + escHtml(ln.tag) + ':</strong> ' + escHtml(ln.text) + '</div>'
    ).join('');
    const note = ex.note ? '<div class="sst-example-note">' + escHtml(ex.note) + '</div>' : '';
    return '<div class="sst-example-item">' + label + lines + note + '</div>';
  }).join('');
  return '<div class="sst-block"><div class="sst-block-label"><i class="fas fa-quote-left"></i> Ví dụ minh hoạ</div>' + cards + '</div>';
}

function sstRenderCallout(data) {
  const title = data.title ? '<div class="sst-callout-title">' + escHtml(data.title) + '</div>' : '';
  return '<div class="sst-block"><div class="sst-callout">' + title + '<div class="sst-callout-text">' + escHtml(data.text) + '</div></div></div>';
}

function sstRenderTable(data) {
  const headers = (data.headers || []).map(h => '<th>' + escHtml(h) + '</th>').join('');
  const rows = (data.rows || []).map(row => '<tr>' + row.map(c => '<td>' + escHtml(c) + '</td>').join('') + '</tr>').join('');
  const title = data.title ? '<div class="sst-table-title">' + escHtml(data.title) + '</div>' : '';
  return '<div class="sst-block">' + title
    + '<div class="sst-table-wrap"><table class="sst-table"><thead><tr>' + headers + '</tr></thead><tbody>' + rows + '</tbody></table></div></div>';
}

function sstRenderSummary(text) {
  return '<div class="sst-block"><div class="sst-block-label"><i class="fas fa-flag-checkered"></i> Tóm tắt</div>'
    + '<div class="sst-summary-box">' + escHtml(text) + '</div></div>';
}

// Reference material, not a gradeable drill — double-click word lookup is on
// unconditionally there (attached in mount()).

/* ══════════════════════════════════════════════════════════════════════
   MOUNT / UNMOUNT — Speaking.jsx
   The module outlives the page (it stays loaded when the student opens
   another app page), so every visit starts from a clean state and every
   listener/global this page adds goes away when it closes.
══════════════════════════════════════════════════════════════════════ */
let _alive = false;
let _restoreGlobals = null;
let _unsubHistory = null;

// Called from the markup built as HTML strings (onclick="sstSelectLesson('…')"),
// exactly as on the old page.
const INLINE_HANDLERS = {
  _retrySeqAnalyze, setQuarterFilter, setTopicFilter, sstToggleCategory, sstSelectLesson,
  gotoAdjacentQuestion, gotoAdjacentTopic,
};

function _exposeGlobals(obj) {
  const before = {};
  Object.keys(obj).forEach(k => { before[k] = Object.prototype.hasOwnProperty.call(window, k) ? window[k] : undefined; window[k] = obj[k]; });
  return () => Object.keys(obj).forEach(k => { if (before[k] === undefined) delete window[k]; else window[k] = before[k]; });
}

function _resetState() {
  clearAllTimers();
  clearInterval(state.seqPrepTimer);
  clearInterval(state.seqSpeakTimer);
  clearInterval(state.seqElapsedTimer);
  clearInterval(state.seqSilenceTimer);
  clearTimeout(state._seqStopFallbackTimer);
  Object.keys(state).forEach(k => { delete state[k]; });
  Object.assign(state, JSON.parse(_STATE_INIT));
  _mockMode = false;
  _mindsetExam = null;
  _seqRunningClass(false);
  _sampleAnswerText = '';
  _lastRecordingBlob = null;
  _audioOnlyRecording = false;
  _audioOnlyBusy = false;
  _fullMockQueue = null;
  _queuedAttempts.clear();
  clearInterval(_queuePollTimer);
  _queuePollTimer = null;
  _stopFeedbackLoadingMessages();
  // Tips: the panel is new and empty on each visit
  sstLessons = [];
  sstCategories = [];
  sstCurrentKey = null;
  sstLoaded = false;
  _sstReq++; // a Tips load from the last visit lands nowhere
  sstCollapsed = new Set(_sstSafeParse(localStorage.getItem(SST_COLLAPSED_KEY), []));
  sstRead = new Set(_sstSafeParse(localStorage.getItem(SST_READ_KEY), []));
}

function _onTranscriptInput() {
  const ta = document.getElementById('transcript-textarea');
  const btn = document.getElementById('btn-analyze');
  if (btn && ta) btn.disabled = !ta.value.trim();
}

// History (re)loaded: the bands on the question list and the strip under
// the open question follow it.
function _onHistoryChange() {
  if (!_alive) return;
  _paintFeedBands();
  if (document.getElementById('practice-content')?.style.display !== 'none') _renderQuestionPast();
}

export function mount() {
  _alive = true;
  _resetState();
  window.RouteParams?.newVisit?.();
  _restoreGlobals = _exposeGlobals(INLINE_HANDLERS);

  window.addEventListener('popstate', _onPopState);
  document.getElementById('history-modal')?.addEventListener('click', _onHistoryModalClick);
  document.getElementById('seq-preview-modal')?.addEventListener('click', _onSeqPreviewClick);
  document.getElementById('sp-q-past')?.addEventListener('click', _onQuestionPastClick);
  _unsubHistory = historyStore.subscribe(_onHistoryChange);

  // Enable analyze button on manual typing; no pasting into the transcript
  // (js/shared/paste-guard.js, as on the old page)
  const ta = document.getElementById('transcript-textarea');
  const analyzeBtn = document.getElementById('btn-analyze');
  if (analyzeBtn) analyzeBtn.disabled = true; // not a JSX prop — see Screens.jsx
  if (ta) {
    ta.addEventListener('input', _onTranscriptInput);
    if (window.PasteGuard) window.PasteGuard.attach(ta, { hint: 'hãy nói hoặc gõ trực tiếp câu trả lời của bạn' });
  }
  if (typeof setupDictionaryDouble === 'function') setupDictionaryDouble('sst-main-content', 'speaking-tips');
  // playful.js swaps <div data-dan> for Lulu once, at page load — this markup is newer
  if (window.Mascot && window.Mascot.mount) {
    document.querySelectorAll('.sp-page [data-dan]').forEach((el) => {
      if (!el.querySelector('.dan-svg')) window.Mascot.mount(el, el.getAttribute('data-dan') || 'happy');
    });
  }

  init().catch(e => console.error('[speaking init]', e));
}

export function unmount() {
  leave();
  _alive = false;
  if (window.ExamProctor && window.ExamProctor.isActive && window.ExamProctor.isActive()) window.ExamProctor.stop();

  window.removeEventListener('popstate', _onPopState);
  if (_unsubHistory) { _unsubHistory(); _unsubHistory = null; }
  if (_restoreGlobals) { _restoreGlobals(); _restoreGlobals = null; }
  delete window.__ewsExamActive;
  clearInterval(_queuePollTimer);
  _queuePollTimer = null;
  _stopFeedbackLoadingMessages();

  document.getElementById('mock-finish-btn')?.remove();
  if (typeof window.closeDictPopup === 'function') window.closeDictPopup();
  if (typeof window.showTopNav === 'function') window.showTopNav();
}

// The student is leaving (Speaking.jsx's "Rời trang", or the page closing):
// stop the mic, the examiner's voice and every clock now — the page stays
// mounted until the next route has loaded. An answer the AI already graded
// is in History; a recording not yet graded is dropped, as on the old page.
export function leave() {
  state._left = true; // isLive() is false from here: the next click must not be caught again
  try { stopExaminerSpeech(); } catch (_) {}
  _closeSeqMicHelp();
  if (state.seqActive || state.seqIsRecording || state.seqRecognition) {
    state.seqActive = false;
    state._seqStartPending = false;
    state._seqUserStoppedRecording = true;
    try { state.seqRecognition?.abort(); } catch (_) {}
    state.seqIsRecording = false;
    state._seqAudioOnly = false;
  }
  clearInterval(state.seqPrepTimer);
  clearInterval(state.seqSpeakTimer);
  clearInterval(state.seqElapsedTimer);
  clearInterval(state.seqSilenceTimer);
  if (state.isRecording || _audioOnlyRecording || state._recordBusy) {
    state._userStoppedRecording = true;
    try { state.recognition?.abort(); } catch (_) {}
    state.isRecording = false;
    _audioOnlyRecording = false;
  }
  clearAllTimers();
  _stopAudioCapture();
  if (_playbackAudio) { try { _playbackAudio.pause(); } catch (_) {} }
  closeHistoryModal();
}

// Is the student in the middle of something leaving would throw away?
// (Speaking.jsx asks before a menu link or Back leaves the page.)
export function isLive() {
  if (!_alive || state._left) return false;
  if (state.seqActive) return true;
  if (_mockMode && !state._mockSpeakingAttemptId && (state.isRecording || _audioOnlyRecording)) return true;
  return _hasUnsavedAnswer();
}

// ── Used by Screens.jsx / History.jsx ──────────────────────────────────
export {
  showScreen, goHome, confirmGoHome, goPractice, goHistory, goMaterials, goSpeakingTips, goBackFromHistory,
  openFullMockPreviewModal, setPartFilter, loadRandomQuestion, filterQuestionList, onHideAnsweredChange,
  gotoAdjacentTopic, gotoAdjacentQuestion, readQuestion, showHints, showSampleAnswer, replaySampleAnswer,
  skipPrep, toggleRecord, playbackRecording, clearTranscript, analyzeTranscript, showImprovedAnswer,
  retryQuestion, nextQuestion, confirmExitSequential, skipSeqPrep, replaySeqQuestion, toggleSeqQuestionText,
  onSeqRecIndicatorClick, confirmSeqAnswer, exitSequentialSession, closeMobilePdf, closeHistoryModal,
  closeSeqPreviewModal, confirmStartFromPreview, openHistoryModal, openHistoryAttemptById,
  retrySpeakingGrading, openPracticeForQuestion, practiceFromHistoryModal, setQuarterFilter, setTopicFilter,
  bandColor, formatDate,
};
