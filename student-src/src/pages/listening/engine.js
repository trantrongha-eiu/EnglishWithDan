/* eslint-disable no-unused-vars, no-empty, no-useless-escape, no-control-regex, no-useless-assignment */
/* global escHtml, escAttr, openUpgradeModal, closeDictPopup, setupDictionaryDouble, openVocabBookPickerBulk, ExamFullscreen */
/* ══════════════════════════════════════════════════════════════════════
   Listening engine for /app/listening (pages/Listening.jsx).
   Ported from frontend/js/listening.js + listening-practice.js (both still
   used by listening.html?legacy=1). The exam,
   review, "Bài lẻ" practice and Gap-fill screens stay DOM-driven exactly as
   before — question panels and transcripts are innerHTML + highlight spans
   React must not own — and the list screen is React
   (pages/listening/ListScreen.jsx), fed through ./store.js.

   Globals used as before: AuthService, ApiClient, escHtml/escAttr, toast,
   openUpgradeModal, setupDictionaryDouble, HighlightStore, CDFooter,
   ExamProctor, MockTest, ExamModeSelect, RouteParams, TranscriptSync, …
══════════════════════════════════════════════════════════════════════ */
import { store } from './store';
import { TESTS_PATH } from './boot';
import { dropPrefetched, takePrefetched } from '../../utils/prefetch';
import { entranceEmbedHost } from '../../utils/entranceEmbed';
import { handleLockError } from '../../utils/shell';
import { attachAudioRecovery, refreshMediaUrl } from '../../utils/audioRecovery';
import { clipFor } from '../../utils/evidence';

/* ── History: entries carry React Router's own shape ({usr,key,idx}) so
   the app router keeps counting them right (Back, blockers). ─────────── */
// Same arguments as pushState (state, title, url). "?mode=full" is resolved
// against this page — <base href="/"> would otherwise send it to "/".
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
function hState() {
    const s = window.history.state;
    return s && typeof s === 'object' && 'usr' in s ? s.usr : s;
}
// js/shared/toast.js (wrapped by playful.js) — looked up per call.
function toast(...args) { return window.toast ? window.toast(...args) : undefined; }

/* ══════════════════════════════════════════════════════════════════════
   FULL TEST (was js/listening.js)
══════════════════════════════════════════════════════════════════════ */

/* ── Fullscreen (what ExamFullscreen.install did on listening.html, but
   added/removed with the page: its listener and window.toggleFullscreen
   would otherwise outlive this route and serve Reading's button). ─── */
const FS_BUTTONS = [['btn-fullscreen', 'fs-icon-exam'], ['btn-fullscreen-pr', 'fs-icon-pr']];
const FS_CARRY = ['dict-popup', 'translate-popup', 'dict-vocab-modal', 'modal-submit', 'modal-exit', 'modal-lt-practice-exit', 'modal-history', 'toast', 'section-nav-fixed', 'settings-panel'];
function toggleFullscreen() {
    if (document.fullscreenElement) {
        document.exitFullscreen && document.exitFullscreen();
        return;
    }
    // Fullscreen trên màn hình đang active (exam hoặc practice)
    const practice = document.getElementById('screen-practice');
    const el = (practice && practice.classList.contains('active')) ? practice : document.getElementById('screen-exam');
    el && el.requestFullscreen && el.requestFullscreen();
}
function _onFullscreenChange() {
    const fsEl = document.fullscreenElement;
    FS_BUTTONS.forEach(([btnId, iconId]) => {
        const btn = document.getElementById(btnId);
        const icon = document.getElementById(iconId);
        if (btn) btn.title = fsEl ? 'Thoát toàn màn hình' : 'Toàn màn hình';
        if (icon) icon.className = fsEl ? 'fas fa-compress' : 'fas fa-expand';
    });
    FS_CARRY.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (fsEl) {
            if (!fsEl.contains(el)) { el._fsPrev = el.parentNode; fsEl.appendChild(el); }
        } else if (el._fsPrev) {
            el._fsPrev.appendChild(el);
            el._fsPrev = null;
        }
    });
}

const API = (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';

// Escapes a value for embedding inside a single-quoted JS string
// literal that itself sits inside a double-quoted HTML event-handler
// attribute (e.g. onclick="fn('${escH(word)}')") — escHtml() (which
// only escapes &/</>/") is NOT safe there: a drag-drop word/option
// containing an apostrophe (e.g. "don't", "it's" — common in real
// IELTS word banks, and sentence-endings "letter" is admin-editable
// free text) breaks out of the JS string and leaves that element's
// handler silently non-functional. `'` is escaped to `\'` (a JS
// string escape, not an HTML entity) so it survives HTML attribute
// parsing intact and is correctly unescaped by the JS engine.
function escH(s) { return (s || '').replace(/&/g, '&amp;').replace(/'/g, "\\'").replace(/"/g, '&quot;'); }

const state = {
    tests: [],
    currentTestId: null,
    currentTest: null,
    attemptId: null,      // ListeningAttempt._id created by /start — sent back on /submit so it updates that same row instead of inserting a second one
    pendingTestId: null,   // testId đang chờ xác thực key
    answers: {},
    dragItem: null,
    partIdx: 0,
    isReview: false,
    reviewResult: null,
    tool: 'none',
    dictWord: '', dictMeaning: '', dictExample: '',
    submitted: false,
    startTime: null,
    // 'practice' (default) | 'simulation' — see reading-v2.js's
    // identical field for the full rationale.
    mode: 'practice',
    // "Chọn phần làm": section numbers picked for this attempt ([1, 3]),
    // or null = the whole test on its one recording. A partial attempt's
    // sections each carry their own audioUrl (the part's đề lẻ audio).
    parts: null,
    audioPartIdx: null,   // partial attempt: index of the section whose audio is loaded
};

// Partial attempt: where each section's audio was left (Practice — the
// student hops between parts and comes back to the same spot).
let _partAudioPos = {};

function _hasPartAudio(isReview) {
    const s = getSortedSections(isReview)[0];
    return !!(s && s.audioUrl);
}

// "Cam 19 - Test 1 · Section 1, 3" for a partial attempt.
function _titleWithParts(name, parts) {
    return parts && parts.length ? `${name} · Section ${parts.join(', ')}` : name;
}

// Partial attempt: put section idx's own audio in the player (no-op when
// it's already there). Practice resumes where that part was left.
function _loadPartAudio(idx, isReview) {
    const s = getSortedSections(isReview)[idx];
    if (!s || !s.audioUrl) return;
    if (state.audioPartIdx === idx && audio.getAttribute('src') === s.audioUrl) return;
    if (state.audioPartIdx != null) _partAudioPos[state.audioPartIdx] = audio.currentTime || 0;
    audio.pause();
    state.audioPartIdx = idx;
    audio.src = s.audioUrl;
    audio.load();
    const pos = _partAudioPos[idx];
    if (pos > 0) {
        audio.addEventListener('loadedmetadata', function seekOnce() {
            audio.currentTime = pos;
            audio.removeEventListener('loadedmetadata', seekOnce);
        });
    }
    if (!isReview) _syncPartPlayBtn();
}

// Practice on a partial attempt: no one-shot auto-play — the student
// plays each section's audio themself with this button (play/pause).
function _isPartPractice() {
    return _isFreePractice() && _hasPartAudio(false);
}
// Practice on a full test (whole or some sections): the audio bar has the
// same free controls as "lẻ" practice — ▶/⏸, ±10s, seek, speed — so there
// is no "plays once" overlay, countdown or "Phát tiếp" prompt.
function _isFreePractice() {
    return state.mode === 'practice' && !_mockMode && !state.isReview;
}
// Practice plays with the bar's own ▶/⏸ (#play-btn-ex), so the
// "Phát ngay / Phát tiếp" button never shows there.
function _syncPartPlayBtn() {
    if (_isFreePractice()) _hidePlayNowBtn();
}
function examPlayBtn() {
    if (_isPartPractice()) { togglePlay(); return; }
    startAudioPlay();
}

// Set when this page was opened as step 1 of a full mock test
// (?mock=<id>&skill=listening) — see the DOMContentLoaded handler and
// shared/mock-test.js. Changes /start's review-gate opt-out and makes
// the result screen hand off to the next skill instead of stopping.
let _mockMode = false;

/* Highlight cache – preserve <span class="hl"> spans across part switches */
const partHlCache = {};  // exam mode  : { partIdx: questionsPanelHTML }
const partHlCacheRv = {};  // review mode: { partIdx: { transcript, questions } }

/* ── Highlights surviving submission (localStorage, keyed by attemptId) ──
   goToReview() re-renders review-questions-inner fresh (adds correct/
   wrong indicators live exam markup doesn't have), which used to wipe
   any highlight made in questions-panel during the live exam. Passage
   markup (transcript) is identical live/review so raw HTML can be
   reused directly; questions markup can't, so only the highlighted
   TEXT is persisted and re-applied afterward via HighlightStore.applyTexts().
   Since 2026-10-07 the transcript half is kept as text offsets (not
   HTML) and everything is also saved on the server — see
   js/shared/highlight-store.js for why localStorage alone kept
   losing them. */
// partIdx -> { p: transcript offset ranges, q: question texts } restored
// from storage/server for a part not rendered yet this session.
// Applied (and dropped) by the fresh-render paths, and merged into
// every save until then so a part the student never reopens keeps its
// highlights (a resumed exam used to overwrite them all with only
// what was highlighted after the reload).
let _pendingHl = {};

function _lHlStorageKey(attemptId) { return `ews_listening_hl_${attemptId}`; }

// Applies a pending { p, q } entry to freshly rendered panels.
function _applyPendingHl(idx, transcriptEl, questionsEl) {
    window.HighlightStore.applyPending(_pendingHl, idx, transcriptEl, questionsEl, true);
}

function _saveListeningHighlightsToStorage() {
    const attemptId = state.isReview ? state.reviewResult?.attemptId : state.attemptId;
    if (!attemptId) return;
    if (state.isReview) {
        const tb = document.getElementById('transcript-body');
        const rv = document.getElementById('review-questions-inner');
        if (tb && rv) partHlCacheRv[state.partIdx] = { transcript: tb.innerHTML, questions: rv.innerHTML };
    } else {
        const qp = document.getElementById('questions-panel');
        if (qp) partHlCache[state.partIdx] = qp.innerHTML;
    }
    const HS = window.HighlightStore;
    const parts = Object.assign({}, _pendingHl);
    if (state.isReview) {
        for (const idx in partHlCacheRv) {
            const entry = partHlCacheRv[idx];
            parts[idx] = { p: HS.serializeHtml(entry.transcript), q: window.HighlightStore.extractTexts(entry.questions) };
        }
    } else {
        for (const idx in partHlCache) {
            parts[idx] = { p: _pendingHl[idx]?.p || [], q: window.HighlightStore.extractTexts(partHlCache[idx]) };
        }
    }
    const data = HS.build(parts);
    HS.writeLocal(_lHlStorageKey(attemptId), data);
    HS.saveRemote('listening', attemptId, data);
}

// The page's <audio id="audio-player"> — a new element on each visit
// (Screens.jsx), picked up by mount().
let audio = null;

// ══════════════════════════════════════════════
// LOCAL-STORAGE: AUTO-SAVE & RESUME
// ══════════════════════════════════════════════
const _LS_KEY = 'ews_listening_progress';
const _LS_MAX_MS = 2 * 60 * 60 * 1000; // expire after 2 hours
let _saveInterval = null;

function saveExamToStorage() {
    if (!state.currentTestId || state.submitted) return;
    try {
        // Tag the backup with the mock run it belongs to (if any) so
        // checkResumeExam() can tell a stale backup — left behind by a
        // run that later got disqualified/abandoned — from a
        // genuinely resumable one.
        const mockId = (window.MockTest && window.MockTest.active()) ? window.MockTest.params().mockId : null;
        localStorage.setItem(_LS_KEY, JSON.stringify({
            currentTestId: state.currentTestId,
            currentTest: state.currentTest,
            attemptId: state.attemptId,
            answers: state.answers,
            partIdx: state.partIdx,
            audioTime: audio.currentTime,
            startTime: state.startTime,
            mockId: mockId,
            // Test Simulation mode — see reading-v2.js's identical
            // fix (saveExamToStorage/resumeExam) for the full
            // rationale: without this, a page refresh
            // mid-Simulation would silently fall back to 'practice'
            // on resume.
            mode: state.mode,
            parts: state.parts,
            audioPartIdx: state.audioPartIdx,
            savedAt: Date.now()
        }));
        const lbl = document.getElementById('exam-autosave');
        if (lbl) { lbl.classList.add('saved'); clearTimeout(lbl._t); lbl._t = setTimeout(() => lbl.classList.remove('saved'), 1500); }
    } catch { /* storage quota – ignore */ }
}

function clearExamStorage() {
    localStorage.removeItem(_LS_KEY);
    clearInterval(_saveInterval);
    _saveInterval = null;
}

async function checkResumeExam() {
    try {
        const raw = localStorage.getItem(_LS_KEY);
        if (!raw) return;
        const data = JSON.parse(raw);
        if (!data.currentTestId || !data.currentTest) { clearExamStorage(); return; }
        if (Date.now() - data.savedAt > _LS_MAX_MS) { clearExamStorage(); return; }

        // Backup was made mid mock-test — only worth offering if that
        // mock run is still actually alive server-side. See the
        // identical check + comment in js/reading-v2.js's
        // checkResumeExam() (same bug class, fixed together
        // 2026-09-11): MockTest.fetchCurrent() only ever returns a
        // doc while status is 'in-progress'/'awaiting-grading', so a
        // null/mismatched _id here means the run was disqualified
        // (10 "gậy"), abandoned, or already finished elsewhere.
        if (data.mockId) {
            try {
                const current = await window.MockTest.fetchCurrent();
                if (!current || String(current._id) !== String(data.mockId)) { clearExamStorage(); return; }
            } catch (_) { /* offline / API hiccup — offer the stale backup rather than losing it outright */ }
        }

        // The banner itself is ListScreen.jsx's (same markup)
        if (_alive) store.set({ resume: data });
    } catch { clearExamStorage(); }
}

function resumeExam() {
    // Same gate as goToStartTest() — without it, a plan downgrade/
    // expiry after an exam was started but before it was finished
    // let the student resume and complete the whole premium exam
    // free via this banner (localStorage still had the in-progress
    // exam saved, resumeExam() never re-checked the plan).
    if (!window.AuthService.hasPremiumAccess()) { openUpgradeModal(); return; }
    const data = store.get().resume;
    if (!data) return;
    store.set({ resume: null });

    const t = data.currentTest;
    state.currentTestId = data.currentTestId;
    state.currentTest = t;
    {
        const _url = `?testId=${data.currentTestId}&exam=${data.mode || 'practice'}${window.RouteParams ? window.RouteParams.partsSuffix(data.parts) : ''}`;
        const _st = { screen: 'exam', testId: data.currentTestId, testName: t.name };
        if (new URLSearchParams(location.search).get('testId') !== String(data.currentTestId)) hPush(_st, '', _url);
        else hReplace(_st, '', _url);
    }
    state.attemptId = data.attemptId || t.attemptId || null;
    state.answers = data.answers || {};
    state.partIdx = data.partIdx || 0;
    state.submitted = false;
    state.isReview = false;
    state.startTime = data.startTime || new Date().toISOString();
    // Restore the mode the attempt actually started as — pre-
    // existing saved payloads (from before this field existed)
    // have no `mode` key, so this correctly falls back to
    // 'practice', matching their real mode.
    state.mode = data.mode || 'practice';
    state.parts = data.parts || null;
    state.audioPartIdx = null;
    _partAudioPos = {};
    for (const k in partHlCache) delete partHlCache[k];
    for (const k in partHlCacheRv) delete partHlCacheRv[k];
    // Bring back what was highlighted before the reload — each part
    // gets it when first rendered and every save keeps the rest.
    _pendingHl = { ...(window.HighlightStore.readLocal(_lHlStorageKey(state.attemptId))?.parts || {}) };
    clearInterval(_asoTimer);
    audio.playbackRate = 1;
    document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b.textContent.trim() === '×1'));

    document.getElementById('exam-title').textContent = _titleWithParts(t.name, state.parts);
    if (_hasPartAudio(false)) {
        // Partial attempt: back to the section whose audio was playing.
        const _aIdx = data.audioPartIdx || 0;
        _partAudioPos[_aIdx] = data.audioTime || 0;
        audio.src = '';
        _loadPartAudio(_aIdx, false);
    } else {
        audio.src = t.audioUrl || '';
        audio.load();

        // Restore audio position after metadata is ready
        if (data.audioTime > 0) {
            audio.addEventListener('loadedmetadata', function seekOnce() {
                audio.currentTime = data.audioTime;
                audio.removeEventListener('loadedmetadata', seekOnce);
            });
        }
    }

    buildPartTabs('part-tabs', false);
    renderPartQuestions(data.partIdx || 0);
    renderQNav('q-nav-grid', false);
    updateFooter();
    setToolExam('none');
    _updateExamToolbarForMode();
    showScreen('exam');

    // Resume mode: skip overlay, auto-play after 5s countdown
    document.getElementById('audio-start-overlay').classList.add('hidden');
    if (_isFreePractice()) {
        // Practice: the student plays the audio themself.
        _syncPartPlayBtn();
        clearInterval(_saveInterval);
        _saveInterval = setInterval(saveExamToStorage, 10000);
        window.onbeforeunload = e => { if (!state.submitted) { e.preventDefault(); e.returnValue = ''; } };
        return;
    }
    let _rCount = 5;
    updateExamAudioStatus(false, _rCount);
    clearInterval(_asoTimer);
    _asoTimer = setInterval(() => {
        _rCount--;
        if (_rCount <= 0) {
            clearInterval(_asoTimer);
            startAudioPlay();
        } else {
            updateExamAudioStatus(false, _rCount);
        }
    }, 1000);

    // Start periodic auto-save
    clearInterval(_saveInterval);
    _saveInterval = setInterval(saveExamToStorage, 10000);
    window.onbeforeunload = e => { if (!state.submitted) { e.preventDefault(); e.returnValue = ''; } };

    if (state.mode === 'simulation' && !_mockMode && window.ExamProctor && !window.ExamProctor.isActive()) {
        window.ExamProctor.start({
            skill: 'listening', attemptType: 'full', attemptId: state.attemptId,
            onDisqualified: _onSimulationDisqualified,
            saveAnswers: _saveDisqualifiedListening,
        });
    }
}

function dismissResume() {
    store.set({ resume: null });
    clearExamStorage();
}

// ══════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════
// Browser Back/Forward over the entries this page pushed itself (exam,
// review, practice, list tabs). Same choices as the old page's handler.
async function _onPopState(e) {
    // Leaving /app/listening altogether: the router unmounts the page.
    if (!/^\/app\/listening\/?$/.test(location.pathname)) return;
    const est = (e.state && typeof e.state === 'object' && 'usr' in e.state) ? e.state.usr : e.state;
    // An entry the router pushed (a menu link) has no screen state: read its URL
    const urlQ = est?.screen ? null : new URLSearchParams(location.search);
    const screen = est?.screen || (urlQ.get('testId') ? 'exam' : urlQ.get('review') ? 'review' : 'list');

    // Full-test exam / review deep-link states. Forward-navigating onto
    // one re-opens that test/review; pressing Back while the exam/review
    // screen is showing falls through to the list instead (the exam
    // auto-saves + checkResumeExam() offers to resume). Mirrors Reading.
    const _inTestFlow = ['screen-exam', 'screen-result', 'screen-review']
        .some(id => document.getElementById(id)?.classList.contains('active'));
    if (!_inTestFlow && screen === 'exam' && (est?.testId || urlQ?.get('testId'))) {
        goToStartTest(est?.testId || urlQ.get('testId'));
        return;
    }
    if (!_inTestFlow && screen === 'review' && (est?.reviewId || urlQ?.get('review'))) {
        reviewFromHistory(est?.reviewId || urlQ.get('review'));
        return;
    }
    // Back out of a running full test: kept the way closing the tab kept
    // it — answers + audio position saved for the "Tiếp tục" banner — and
    // its audio stops (the old page left it playing behind the list).
    const leftExam = _pauseLiveExam();
    // Back out of a review / result: its audio stops too.
    if (_inTestFlow && audio && !_ltPracticeActive) audio.pause();
    _stopGapFill();
    if (document.getElementById('screen-warmup')?.classList.contains('active')) window.LtWarmUp?.close();

    // Support both new {mode} and old {tab} history state keys for backward compat
    const mode = est?.mode ?? est?.tab ?? urlQ?.get('mode') ?? urlQ?.get('tab');
    const part = est ? (est.part ?? 'all') : _ltParsePart(urlQ.get('part'));
    const isSingle = mode === 'single' || mode === 'lele';
    const fromPractice = _ltPracticePopstate();
    if (fromPractice === 'left') return; // opened from a course lesson → back there
    showScreen('list');
    const fresh = !!fromPractice || String(store.get().part) !== String(part);
    if (isSingle || screen === 'practice') store.set({ part });
    if (fromPractice) {
        setListeningMode(mode === 'full' ? 'full' : mode === 'tips' ? 'tips' : 'lele', false, fresh);
    } else if (isSingle || screen === 'practice') {
        setListeningMode('lele', false, fresh);
    } else if (mode === 'tips') {
        setListeningMode('tips', false);
    } else {
        setListeningMode('full', false);
    }
    if (leftExam) checkResumeExam();
}

/* INIT — Listening.jsx calls this (via mount) once the markup and the
   shared scripts are in. */
async function init() {
    // Delegates to the same AuthService.requirePageAuth() used by
    // auth.js's Guard 1 (Phase 5).
    if (!window.AuthService.requirePageAuth(false)) return;
    setupDictionaryDouble('questions-panel', 'listening', _ltDictGate);   // dict trong exam
    // Listening Tips: reference material, lookup always on (js/listening-tips.js
    // did this when it loaded — #lst-main-content is new on each visit now).
    setupDictionaryDouble('lst-main-content', 'listening-tips');
    setupAudioEvents();

    // Test đầu vào's Listening section (this page inside its iframe).
    const entranceHost = entranceEmbedHost();
    if (entranceHost) { _enterEntranceEmbedLT(entranceHost); return; }

    // Full mock test, step 1/4 (?mock=<id>&skill=listening): skip the
    // list screen entirely and jump straight into the assigned test.
    if (window.MockTest && window.MockTest.active() && window.MockTest.params().skill === 'listening') {
        try {
            const mt = await window.MockTest.fetchCurrent();
            if (!_alive) return;
            const tid = mt && mt.bundle && mt.bundle.listeningTestId;
            if (!tid) { toast('Không tìm thấy đề Listening của bài thi thử', 'error'); location.href = '/app/dashboard'; return; }
            window.MockTest.showBanner('listening');
            _mockMode = true;
            // Run voided mid-Listening → save the answers so far for the teacher.
            if (window.MockTest.setDisqualifySaver) window.MockTest.setDisqualifySaver(_saveDisqualifiedListening);
            // Mandatory screen share first — no exam clock runs behind its prompt.
            if (window.MockTest.ready) await window.MockTest.ready();
            if (!_alive) return;
            // Class homework may give only some sections (bundle.listeningParts).
            const mtParts = mt.bundle.listeningParts && mt.bundle.listeningParts.length ? mt.bundle.listeningParts : null;
            await startTest(tid, 'practice', mtParts);
        } catch (e) {
            if (window.MockTest.startFailed) { window.MockTest.startFailed('listening', (e && e.body && e.body.message) || 'Lỗi mở bài thi thử'); return; }
            toast('Lỗi mở bài thi thử', 'error');
            location.href = '/app/dashboard';
        }
        return;
    }

    // Deep-link into a past Listening review (?review=<attemptId>).
    // Used by review-history's mock-test history rows so students can
    // open the Listening portion of a full mock. reviewFromHistory() is
    // self-contained (fetches /listening/history/:id → goToReview()), so
    // the test list isn't needed here.
    const params = new URLSearchParams(location.search);
    const _ltReviewParam = params.get('review');
    if (_ltReviewParam) {
        hReplace({ screen: 'review', reviewId: _ltReviewParam }, '', `?review=${_ltReviewParam}`);
        await reviewFromHistory(_ltReviewParam);
        return;
    }
    // ?practiceReview=<ListeningPracticeAttempt id> — one past "Bài lẻ"
    // attempt. Opened by admin "Lịch sử làm bài" (staff may view any
    // student's — see listening.controller getPracticeHistoryDetail).
    const _ltPracticeReviewParam = params.get('practiceReview');
    if (_ltPracticeReviewParam) {
        await loadLTPracticeReview(_ltPracticeReviewParam);
        return;
    }

    // Check URL params — ?sectionId=xxx&part=1 deep-links into a section;
    // ?mode=single[&part=N] opens bài lẻ list; ?mode=full (or no param) opens full test list.
    // Legacy ?tab=lele is also accepted for backward compat with old shared links.
    // Read before anything rewrites the address (?exam= / ?parts= / ?lock=).
    const sectionIdParam = params.get('sectionId');
    const modeParam      = params.get('mode') ?? params.get('tab');
    const partRaw        = params.get('part');
    // No ?part= on the Bài lẻ list = the 'all' tab (every section mixed).
    const partParam      = _ltParsePart(partRaw);
    // ?exam=practice|simulation — mode-specific start link (see
    // RouteParams.examMode). Always via the ExamModeSelect popup here:
    // the click is also the user gesture listening audio needs.
    const _rp            = window.RouteParams;
    const examParam      = _rp ? _rp.examMode() : null;
    const examLocked     = _rp ? _rp.examLocked() : false;
    const partsParam     = _rp ? _rp.examParts(4) : null;
    const testIdParam    = params.get('testId');
    // ?gapfillId=<sectionId> — homework deep link straight into a
    // section's Gap-fill screen (homework listening_gapfill).
    const gapfillParam = params.get('gapfillId');

    // The Bài lẻ / Tips list shows without waiting for the Full đề one
    // (that keeps loading behind it, for the Full đề tab).
    const testsLoad = loadTestList();
    const listOnly = !gapfillParam && !sectionIdParam && ['single', 'lele', 'tips'].includes(modeParam);
    if (listOnly) testsLoad.then(() => { if (_alive) checkResumeExam(); });
    else {
        await testsLoad;
        if (!_alive) return;
        checkResumeExam();
    }

    if (gapfillParam) {
        hReplace({ screen: 'list', mode: 'single', part: 'all' }, '', '?mode=single');
        store.set({ part: 'all' });
        setListeningMode('lele', false);
        showScreen('list');
        await startGapFillSection(gapfillParam);
    } else if (sectionIdParam) {
        const partForSection = partRaw === 'actual' ? 'actual' : (parseInt(partRaw) || 1);
        hReplace({ screen: 'list', mode: 'single', part: partForSection }, '', `?mode=single&part=${partForSection}`);
        store.set({ part: partForSection });
        setListeningMode('lele', false);
        // No ?part= (homework links, /listening/practice/:id) is fine —
        // startPracticeSection() corrects it from the fetched section.
        await startPracticeSection(sectionIdParam, partForSection, false, null, examParam, examLocked);
    } else if (modeParam === 'single' || modeParam === 'lele') {
        hReplace({ screen: 'list', mode: 'single', part: partParam }, '', _ltListUrl(partParam));
        store.set({ part: partParam });
        setListeningMode('lele', false);
        showScreen('list');
    } else if (modeParam === 'tips') {
        // Keep ?tip=/&tcat= — initListeningTips() opens that lesson.
        const tipQs = ['tip', 'tcat'].filter(k => params.get(k)).map(k => `&${k}=${encodeURIComponent(params.get(k))}`).join('');
        hReplace({ screen: 'list', mode: 'tips' }, '', `?mode=tips${tipQs}`);
        setListeningMode('tips', false);
        showScreen('list');
    } else {
        hReplace({ screen: 'list', mode: 'full' }, '', '?mode=full');
        setListeningMode('full', false);
        showScreen('list');
        // ?history=1 — the menu's "Lịch sử" item: the list with the "Lịch
        // sử làm bài" modal open on top (address back to ?mode=full).
        if (params.get('history') === '1' && !testIdParam) showHistoryModal();
        // ?testId= (shareable link to one test, homework): open its "Chọn
        // chế độ" popup — or, reloading a running exam's URL, point at its
        // "Tiếp tục" banner instead (starting a new attempt here would
        // clear the saved answers: startTest → clearExamStorage).
        const _t = testIdParam && (state.tests || []).find(t => String(t._id) === testIdParam);
        if (_t) setTimeout(() => {
            if (!_alive) return;
            const _saved = store.get().resume;
            if (_saved && String(_saved.currentTestId) === testIdParam) {
                document.getElementById('resume-banner')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                return;
            }
            goToStartTest(testIdParam, examParam, partsParam, examLocked);
        }, 80);
    }
}

// ══════════════════════════════════════════════
// AUTH
// ══════════════════════════════════════════════
// Delegates to AuthService (Phase 5) — kept as local wrappers so
// existing call sites below don't need to change.
function getToken() { return window.AuthService.getToken(); }
function authH() { return { ...window.AuthService.authHeader(), 'Content-Type': 'application/json' }; }
// logout() moved to js/auth.js (single source of truth — Phase 3 audit
// found this local copy never cleared 'lastLoginAt', unlike auth.js's).

// ══════════════════════════════════════════════
// SCREENS
// ══════════════════════════════════════════════
function showScreen(name) {
    // Returning to the list from an exam/review — drop the ?testId= /
    // ?review= param so the URL reflects the list again. Guarded on the
    // param still being present, so this is a no-op when the popstate
    // handler (which restores the correct ?mode= URL itself) calls us.
    if (name === 'list' && /[?&](testId|review)=/.test(location.search)) {
        hReplace({ screen: 'list', mode: 'full' }, '', '?mode=full');
    }
    document.querySelectorAll('.screen').forEach(s => { s.classList.remove('active'); });
    const el = document.getElementById(`screen-${name}`);
    if (el) el.classList.add('active');
    // Show/hide fixed section nav bar only on exam and review screens
    const navBar = document.getElementById('section-nav-fixed');
    if (navBar) {
        navBar.classList.toggle('hidden', name !== 'exam' && name !== 'review');
    }
    // Exam screen uses the computer-delivered-test footer instead of
    // #section-nav-fixed (css/cd-exam.css keys off this class).
    document.body.classList.toggle('cd-exam-on', name === 'exam');
    // Mid-test → ⚔️ invite popups wait during exam mode, inviters are warned (js/shared/battle-invites.js)
    if (window.EwdActivity) {
        let _act = null;
        if (name === 'exam') _act = { skill: 'listening', mode: _mockMode ? 'simulation' : state.mode };
        else if (name === 'practice') _act = { skill: 'listening', mode: typeof _ltPracticeMode !== 'undefined' ? _ltPracticeMode : 'practice' };
        else if (name === 'gapfill') _act = { skill: 'listening', mode: 'practice' };
        window.EwdActivity.set(_act);
    }
    if (typeof window.hideTopNav === 'function') {
        name === 'list' ? window.showTopNav() : window.hideTopNav();
    }
}
function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
// toast() moved to js/shared/toast.js (single source of truth — Phase 3 audit).

// ══════════════════════════════════════════════
// SCREEN: LIST
// ══════════════════════════════════════════════
let _userPlan = 'free';
// Premium upgrade modal state now lives in the shared js/upgrade-modal.js
let _testListCache = null; // { tests, userPlan } — avoids refetching /listening/tests on every list-screen return
let _testListCacheAt = 0;
const TEST_LIST_CACHE_TTL_MS = 60000;

// The list itself is ListScreen.jsx's: this fills store.tests (a reload
// keeps the cards already shown until the new list is in, as before).
async function loadTestList() {
    // Reuse the last fetch if still fresh — list-screen re-entry doesn't need
    // a fresh round-trip. Submit handler invalidates this cache so a just-
    // completed test's "done" status is never shown stale.
    if (_testListCache && (Date.now() - _testListCacheAt) < TEST_LIST_CACHE_TTL_MS) {
        dropPrefetched(TESTS_PATH); // not needed — and would be stale after a submit
        state.tests = _testListCache.tests;
        _userPlan = _testListCache.userPlan;
        store.set(s => ({ tests: state.tests, testsError: '', testsNonce: s.testsNonce + 1 }));
        _checkPendingReviewBanner();
        return;
    }
    // An older list (past the minute) shows at once, replaced when the fresh
    // one is in (a submit drops it, so a just-done test never shows stale).
    const staleShown = !!_testListCache;
    if (staleShown) {
        state.tests = _testListCache.tests;
        _userPlan = _testListCache.userPlan;
        store.set(s => ({ tests: state.tests, testsError: '', testsNonce: s.testsNonce + 1 }));
    }
    try {
        // Started when the route opened (./boot.js), alongside the page's scripts
        const data = await takePrefetched(TESTS_PATH,
            () => fetch(`${API}/listening/tests`, { headers: authH() }).then(res => safeJson(res)));
        if (!data.success) throw new Error(data.message);
        state.tests = data.tests;
        _userPlan = data.userPlan || 'free';
        _testListCache = { tests: state.tests, userPlan: _userPlan };
        _testListCacheAt = Date.now();
        // Push fresh plan to localStorage so other pages stay in sync
        try {
            var _lu = window.AuthService.getUser() || {};
            _lu.plan = _userPlan;
            if (data.planExpiresAt !== undefined) _lu.planExpiresAt = data.planExpiresAt;
            window.AuthService.setUser(_lu);
        } catch(e) {}
        if (!_alive) return;
        // Same nonce while a stale list was showing: the page they are on stays
        store.set(s => ({ tests: state.tests, testsError: '', testsNonce: s.testsNonce + (staleShown ? 0 : 1) }));
        _checkPendingReviewBanner();
    } catch (err) {
        // A stale list stays on screen; the next visit retries
        if (staleShown) { if (_alive) _checkPendingReviewBanner(); return; }
        // Fallback to cached plan so premium users aren't locked out on transient network failures
        try { _userPlan = (window.AuthService.getUser() || {}).plan || 'free'; } catch(e) {}
        if (_alive) store.set({ testsError: `Error loading tests: ${err.message}` });
    }
}

// Mandatory Review System — proactive gate-check banner (mirrors
// reading-v2.js's _checkPendingReviewBanner()) + the jump-in helper
// both the proactive banner and reactive REVIEW_REQUIRED catches use.
let _pendingListeningReview = null;
let _checkingPendingReviewBanner = false;
async function _checkPendingReviewBanner() {
    // Re-entrancy guard — rapid repeated navigation to the list
    // screen (loadTestList's cache-hit path calls this every time)
    // can start a second call before the first's awaited fetch
    // resolves; both would otherwise see #review-required-banner as
    // not-yet-created and each insert their own copy.
    if (_checkingPendingReviewBanner) return;
    _checkingPendingReviewBanner = true;
    let count = 0, blocked = false, items = [];
    try {
        const res = await fetch(`${API}/review/pending?skill=listening`, { headers: authH() });
        const data = await safeJson(res);
        _pendingListeningReview = data.pending || null;
        count = data.count || 0;
        blocked = !!data.blocked;
        items = data.items || [];
    } catch (e) { _pendingListeningReview = null; }

    // Every pending review is listed (name, date, reviewed x/y) —
    // see reading-v2.js's _checkPendingReviewBanner().
    const goTo = (it) => _goToPendingReview(it || _pendingListeningReview);
    if (blocked && window.showReviewRequiredPopup) {
        window.showReviewRequiredPopup(_pendingListeningReview, count, goTo, items);
    }

    // The banner itself is ListScreen.jsx's PendingBanner (same markup).
    if (_alive) store.set({ pending: { count, blocked, items, first: _pendingListeningReview } });
    _checkingPendingReviewBanner = false;
}

function _goToPendingReview(info) {
    if (!info || !info.attemptId) return;
    if (info.attemptType === 'listening') reviewFromHistory(info.attemptId);
    else if (info.attemptType === 'listening-practice') loadLTPracticeReview(info.attemptId);
}

// Mandatory Review System — after showing the normal review screen,
// fetch this attempt's guided-review doc (if any) and mount an
// inline "Review lỗi này" form (shared/review-inline.js) next to
// each wrong/skipped question's own already-visible answer. Runs
// regardless of review status (not just 'pending') so a returning
// student still sees their "✓ Đã review" badges. `questions` is a
// flat array with {questionNumber, questionText, options,
// audioTimestamp} per question — already fetched by the caller.
async function _mountInlineReviews(attemptType, attemptId, questions, containerId = 'review-questions-inner') {
    if (!window.ReviewInline) return;
    try {
        const res = await fetch(`${API}/review/by-attempt/${attemptType}/${attemptId}`, { headers: authH() });
        const data = await safeJson(res);
        const review = data.review;
        if (!review) { state.inlineReviewCtx = null; window.ReviewInline.setContext(null); return; }
        const qByNum = {};
        (questions || []).forEach(q => { qByNum[q.questionNumber] = q; });
        const mistakesByQNum = {};
        review.mistakes.forEach(m => { mistakesByQNum[m.questionNumber] = m; });
        // Stored on state so part-tab switches can re-run the mount
        // pass against the already-fetched data (see switchPart's
        // cache-restore branch) without another round-trip.
        state.inlineReviewCtx = { reviewId: review._id, mistakesByQNum, qByNum, containerId };
        // Every part's mistakes, not just the visible tab's — drives
        // the "Lưu review" bar's x/y count and draft auto-save.
        // onSaved fires when a mistake flips reviewed, from any save
        // path (auto-save, per-question "Lưu câu này", or the bar).
        window.ReviewInline.setContext({
            reviewId: review._id, skill: 'listening', mistakes: review.mistakes,
            onSaved: (updated) => {
                const c = state.inlineReviewCtx;
                if (!c || String(c.reviewId) !== String(review._id)) return;
                c.mistakesByQNum[updated.questionNumber] = updated;
                _checkPendingReviewBanner();
                _updatePartTabBadges();
            },
        });
        _runInlineReviewMountPass();
        _updatePartTabBadges();
    } catch (e) { /* server-side gate stands regardless */ }
}

// A 4-part full test's review screen only ever mounts ONE part's
// mistakes at a time (tab-switched — see switchPart), with nothing
// on the part tabs themselves indicating the OTHER parts still have
// unreviewed mistakes. A student who fully reviews just the
// (default-active) Section 1 has no way to know Sections 2-4 need
// attention too — confirmed as the actual cause of "I reviewed
// everything but the gate still blocks me" reports (same root cause
// as reading-v2.js's identical _updatePassageTabBadges): the
// mandatory-review gate itself works correctly, the student just
// never discovered the other parts' mistakes. Badges each part tab
// with its own still-pending count. Unlike reading's tabs, these
// buttons are never rebuilt on switchPart (just .active toggled), so
// a badge added here survives tab switching on its own.
function _updatePartTabBadges() {
    const ctx = state.inlineReviewCtx;
    const btnContainer = document.getElementById('snf-section-btns');
    if (!ctx || !btnContainer) return;
    const sections = getSortedSections(true);
    if (sections.length < 2) return;
    const buttons = btnContainer.querySelectorAll('.snf-section-btn');
    sections.forEach((section, i) => {
        const btn = buttons[i];
        if (!btn) return;
        const remaining = _ltGetAllQs(section).filter(q => {
            const m = ctx.mistakesByQNum[q.questionNumber];
            return m && !m.completedAt;
        }).length;
        let dot = btn.querySelector('.snf-section-pending-dot');
        if (remaining > 0) {
            if (!dot) {
                dot = document.createElement('span');
                dot.className = 'snf-section-pending-dot';
                btn.appendChild(dot);
            }
            dot.textContent = String(remaining);
        } else if (dot) {
            dot.remove();
        }
    });
}

// "Nghe lại đoạn này" next to "Review lỗi này": plays only the stretch of
// audio holding this question's answer (quoted in its explanation), then
// stops. Pressing it again while it plays stops it. No button when the
// stretch can't be found (no timing, or the answer key is withheld).
let _clip = null; // { from, to, btn, started }

function _replayFor(q, section, times) {
    if (!q || !times || !audio?.getAttribute('src')) return null;
    const saved = (state.reviewResult?.questions || []).find(x => x.questionNumber === q.questionNumber);
    const clip = clipFor(section?.transcript, times,
        q.explanation || (state.isReview ? saved?.explanation : ''));
    if (!clip) return null;
    return { icon: 'fa-headphones', label: 'Nghe lại đoạn này', onClick: btn => _playClip(clip, btn) };
}

function _clipBtnLook(btn, playing) {
    btn.classList.toggle('is-playing', playing);
    btn.innerHTML = playing
        ? '<i class="fas fa-pause"></i> <span>Dừng</span>'
        : '<i class="fas fa-headphones"></i> <span>Nghe lại đoạn này</span>';
}

function _stopClip() {
    if (!_clip) return;
    _clipBtnLook(_clip.btn, false);
    _clip = null;
}

function _playClip(clip, btn) {
    if (_clip && _clip.btn === btn) { audio.pause(); _stopClip(); return; }
    _stopClip();
    const seek = () => { audio.currentTime = clip.from; };
    // play() has to run inside the tap (iPhone), so a file that hasn't
    // loaded yet is moved to the right spot as soon as it can be.
    if (audio.readyState >= 1) seek();
    else audio.addEventListener('loadedmetadata', seek, { once: true });
    _clip = { from: clip.from, to: clip.to, btn };
    _clipBtnLook(btn, true);
    const mine = _clip;
    audio.play().catch(() => { if (_clip === mine) _stopClip(); });
}

// Ends the clip at its last word. Seeking elsewhere (the bar, ±10s) or
// pausing by hand gives the audio back to the student.
function _watchClip() {
    if (!_clip || audio.seeking || audio.readyState < 1) return;
    const t = audio.currentTime;
    // A first tick can still report the old position (the seek is on its way).
    if (!_clip.started) { _clip.started = t >= _clip.from - 1 && t < _clip.to; return; }
    if (t >= _clip.to && t < _clip.to + 3) { audio.pause(); _stopClip(); }
    else if (t >= _clip.to || t < _clip.from - 1) _stopClip();
}

// The actual DOM pass — separated from the fetch above so a part-tab
// switch's cache-restore can re-run it cheaply. Covers every
// question-group rendering variant the review screen uses; see each
// renderer's own data-qnum wiring (renderStandaloneQuestion, the
// multi-answer-cluster q-mistake-block wrapper,
// resolvePlaceholders' inline-answer-wrap span, and
// renderMatchingOptionsGroup's mo-q-row).
function _runInlineReviewMountPass() {
    const ctx = state.inlineReviewCtx;
    if (!ctx || !window.ReviewInline) return;
    const root = document.getElementById(ctx.containerId);
    if (!root) return;
    _stopClip(); // its button is about to be replaced
    // The part on screen — its transcript, timing and audio are what
    // "Nghe lại đoạn này" plays.
    const section = ctx.containerId === 'review-questions-inner' ? getSortedSections(true)[state.partIdx] : _ltOrigSection;
    const times = window.TranscriptSync?.decode(section?.transcriptTiming);

    function mountFor(qnum, anchorEl, mode) {
        const mistake = ctx.mistakesByQNum[qnum];
        if (!mistake) return;
        const q = ctx.qByNum[qnum];
        // Saves report back through setContext()'s onSaved (see
        // _mountInlineReviews), which keeps ctx.mistakesByQNum
        // current for _updatePartTabBadges().
        window.ReviewInline.mount(anchorEl, mistake, {
            skill: 'listening', mode, reviewId: ctx.reviewId, questionType: q && q.type,
            replay: _replayFor(q, section, times),
        });
    }

    // Plain questions + multi-answer-cluster sub-question rows —
    // both use the same container convention (a block-level element
    // carrying its own data-qnum).
    root.querySelectorAll('.question-item[data-qnum], .q-mistake-block[data-qnum]').forEach(el => {
        mountFor(+el.dataset.qnum, el, 'beforeend');
    });
    // Table/note-form/bullet-list/summary-completion templated
    // blanks — inline span mid-sentence/mid-cell; mount at the end
    // of its block-level container instead of splicing into the
    // middle of the text. Two different class names in this file
    // for the same pattern: resolvePlaceholders() (table/note-form/
    // bullet-list) uses .inline-answer-wrap, renderSummaryCompletionGroup
    // uses .rq-inline-wrap — both handled the same way.
    root.querySelectorAll('.inline-answer-wrap[data-qnum], .rq-inline-wrap[data-qnum]').forEach(span => {
        const container = span.closest('td, .note-line, .bullet-item, .rq-summary-text, .dd-text-col') || span.parentElement;
        mountFor(+span.dataset.qnum, container, 'beforeend');
    });
    // Map drag-drop rows — sibling insert; parent .map-dd-questions
    // is a column-flex container so a new row-level sibling stacks
    // for free.
    root.querySelectorAll('.map-dd-row[data-qnum]').forEach(row => {
        mountFor(+row.dataset.qnum, row, 'afterend');
    });
    // Matching-options rows — mount as an OUTER sibling (the row
    // itself is a flex row, not a column, so an inner append would
    // wrap awkwardly — same reason the existing .match-feedback
    // element for this row hard-codes width:100%).
    root.querySelectorAll('.mo-q-row[data-qnum]').forEach(row => {
        mountFor(+row.dataset.qnum, row, 'afterend');
    });
}


// ══════════════════════════════════════════════
// PLAN-GATED START
// ══════════════════════════════════════════════
// pickedParts: sections to pre-pick in "Chọn phần làm" (a ?parts= link).
// locked: homework given in `preferred` mode only (?lock=1).
function goToStartTest(testId, preferred = null, pickedParts = null, locked = false) {
    // Was `_userPlan !== 'premium'` — see reading-v2.js's identical
    // fix (Phase 5 audit finding): staff accounts were incorrectly
    // blocked here even though startPracticeSection() already
    // correctly used hasPremiumAccess().
    if (!window.AuthService.hasPremiumAccess()) { openUpgradeModal(); return; }
    state.pendingTestId = testId;
    // Full Mock Test (_mockMode) never reaches this function — it
    // calls startTest(tid) directly from the mock-detection block,
    // bypassing the list screen entirely — so this popup only ever
    // shows for a standalone student-initiated start.
    if (window.ExamModeSelect) {
        const _t = (state.tests || []).find(t => String(t._id) === String(testId));
        window.ExamModeSelect.open({
            skill: 'listening', preferred, locked,
            parts: { count: 4, unit: 'Section', available: !!(_t && _t.partsPickable), picked: pickedParts },
            onPractice: parts => startTest(testId, 'practice', parts),
            onSimulation: parts => startTest(testId, 'simulation', parts),
        });
    } else {
        startTest(testId, 'practice');
    }
}

// Listening's own equivalent of the 4-skill Mock Test's disqualify
// handoff — see reading-v2.js's _onSimulationDisqualified for why
// this just abandons the exam UI and reloads rather than redirecting
// to a dashboard.
// The proctor voided the attempt (Simulation, or the Full Mock Test
// run): send the answers given so far with disqualified:true — the
// server saves them graded but keeps the attempt voided
// (listeningService.submitTest), so the teacher sees how far the
// student got. Resolves to the attempt id.
function _saveDisqualifiedListening() {
    if (!state.attemptId || !state.currentTestId) return Promise.resolve(null);
    return fetch(`${API}/listening/tests/${state.currentTestId}/submit`, {
        method: 'POST', headers: authH(), keepalive: true,
        body: JSON.stringify({ answers: state.answers || {}, startTime: state.startTime, attemptId: state.attemptId, disqualified: true }),
    }).then(r => r.json()).then(d => (d && d.result && d.result.attemptId) || null);
}

function _onSimulationDisqualified() {
    clearInterval(_asoTimer);
    clearInterval(_saveInterval);
    try { audio.pause(); } catch (_) {}
    state.submitted = true;
    window.onbeforeunload = null;
    clearExamStorage();
    location.href = '/app/listening';
}

// Premium upgrade modal (openUpgradeModal, closeUpgradeModal,
// selectUpgradePlan, submitUpgradeRequest, copyUpgradeAccount) is
// now the shared, site-wide js/upgrade-modal.js component.


// Delegates to js/shared/api-client.js so a 401 here (e.g. an expired
// session during a 40-60min listening exam) triggers the same
// logout+redirect-to-login as every other page, instead of silently
// surfacing as a generic error forever (student UI audit, 2026-07-25).
// `opts` lets submitExam() opt OUT of that auto-redirect (see its own
// comment) — everywhere else keeps the default hard-logout behavior.
async function safeJson(res, opts) {
    return window.ApiClient.handleResponse(res, opts);
}

// A dropped connection (Render redeploy / instance swap, flaky wifi)
// rejects fetch() with "Failed to fetch" and the student saw "Lỗi tải
// bài thi" on the first click, then it worked on the second. Retry those
// and Render's 502/503/504 gateway errors a couple of times before
// giving up. Safe for /start: the server reuses the open in-progress
// attempt (BUG-010), so a repeated request never creates a second one.
async function _fetchRetryTransient(url, opts, tries = 3) {
    for (let i = 1; ; i++) {
        try {
            const res = await fetch(url, opts);
            if (i < tries && [502, 503, 504].includes(res.status)) throw new TypeError('HTTP ' + res.status);
            return res;
        } catch (err) {
            if (!(err instanceof TypeError) || i >= tries) throw err;
            await new Promise(r => setTimeout(r, 1000 * i));
        }
    }
}

// ══════════════════════════════════════════════
// START EXAM
// ══════════════════════════════════════════════
// parts: section numbers to do ("Chọn phần làm") — null = the whole test.
async function startTest(testId, mode = 'practice', parts = null) {
    // Guards against clicking "Bắt đầu" on test B before test A's
    // /start request resolves — without this, whichever response
    // arrives last wins and silently overwrites state.currentTest/
    // audio.src/screen back to the test the student already navigated
    // away from.
    state.pendingTestId = testId;
    try {
        clearExamStorage(); // clear any previous in-progress exam
        const res = await _fetchRetryTransient(`${API}/listening/tests/${encodeURIComponent(testId)}/start${_mockMode ? '?purpose=mocktest' : ''}`, {
            method: 'POST', headers: authH(),
            body: JSON.stringify({ mode, ...(parts ? { parts } : {}) })
        });
        const data = await safeJson(res);
        if (testId !== state.pendingTestId) return; // superseded by a later startTest() call
        if (!data.success) throw new Error(data.message);
        const t = data.test;
        state.currentTestId = testId;
        state.currentTest = t;
        // Shareable / bookmarkable per-test URL, same as Reading's
        // ?testId=. Skipped in mock-test mode (mock-test.js owns the
        // URL there) and when we're already on this test's URL
        // (deep-link auto-start — renderTestList()).
        if (!_mockMode) {
            // Practice and Simulation runs of one test get different
            // links (?exam=), and so does a "Chọn phần làm" pick (?parts=1,2)
            // — the teacher copies the address bar to send exactly that
            // attempt. A clean /listening/test/:id keeps its path.
            const _u = new URL(location.href);
            const _st = { screen: 'exam', testId, testName: t.name };
            const _onClean = /^\/listening\/test\/[^/]+$/.test(_u.pathname);
            const _parts = t.parts || parts;
            if (_u.searchParams.get('testId') === String(testId) || _onClean) {
                _u.searchParams.set('exam', mode);
                if (_parts && _parts.length) _u.searchParams.set('parts', _parts.join(','));
                else _u.searchParams.delete('parts');
                hReplace(_st, '', _u.pathname + _u.search.replace(/%2C/gi, ','));
            } else {
                hPush(_st, '', `?testId=${testId}&exam=${mode}${window.RouteParams ? window.RouteParams.partsSuffix(_parts) : ''}`);
            }
        }
        state.attemptId = t.attemptId || null;
        state.answers = {};
        state.partIdx = 0;
        state.submitted = false;
        state.isReview = false;
        state.startTime = new Date().toISOString();
        state.mode = t.mode || mode;
        state.parts = t.parts || null;
        state.audioPartIdx = null;
        _partAudioPos = {};
        for (const k in partHlCache) delete partHlCache[k];
        for (const k in partHlCacheRv) delete partHlCacheRv[k];
        _pendingHl = {};
        clearInterval(_asoTimer);
        audio.playbackRate = 1;
        document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b.textContent.trim() === '×1'));
        document.getElementById('exam-title').textContent = _titleWithParts(t.name, state.parts);
        if (_hasPartAudio(false)) {
            // Partial attempt: each picked section plays its own audio,
            // starting with the first one.
            audio.src = '';
            _loadPartAudio(0, false);
        } else {
            audio.src = t.audioUrl || '';
            audio.load();
        }
        const _cdRem = document.getElementById('cd-remaining-ls-txt');
        if (_cdRem) _cdRem.textContent = 'Audio chưa phát';
        buildPartTabs('part-tabs', false);
        renderPartQuestions(0);
        renderQNav('q-nav-grid', false);
        updateFooter();
        setToolExam('none');
        _updateExamToolbarForMode();
        showScreen('exam');
        const playNowBtn = document.getElementById('aso-play-now-btn');
        if (_isFreePractice()) {
            // Practice: no "plays once" warning or countdown — the student
            // plays / pauses / seeks with the bar's own controls.
            document.getElementById('audio-start-overlay').classList.add('hidden');
            _syncPartPlayBtn();
        } else if (state.mode === 'simulation' && !_mockMode) {
            // Test Simulation: no overlay to click through — audio
            // auto-plays 10s after the test opens, like the real exam.
            document.getElementById('audio-start-overlay').classList.add('hidden');
            if (playNowBtn) playNowBtn.classList.remove('hidden');
            startAudioCountdown(10);
        } else {
            // Show overlay — học sinh đọc cảnh báo rồi tự bấm để bắt đầu đếm ngược
            document.getElementById('audio-start-overlay').classList.remove('hidden');
            if (playNowBtn) playNowBtn.classList.add('hidden');
            updateExamAudioStatus(false);
        }
        window.onbeforeunload = e => { if (!state.submitted) { e.preventDefault(); e.returnValue = ''; } };
        // Start periodic auto-save every 10s
        clearInterval(_saveInterval);
        _saveInterval = setInterval(saveExamToStorage, 10000);

        // Full Mock Test (_mockMode) has its own proctoring already
        // armed by mock-test.js's own auto-start — never double-arm
        // both engines on the same page.
        if (state.mode === 'simulation' && !_mockMode && window.ExamProctor) {
            window.ExamProctor.start({
                skill: 'listening', attemptType: 'full', attemptId: state.attemptId,
                onDisqualified: _onSimulationDisqualified,
                saveAnswers: _saveDisqualifiedListening,
            });
        }
    } catch (err) {
        if (testId !== state.pendingTestId) return; // superseded — don't surface a stale error
        // Full Mock Test: stop the proctor and say so — a toast alone left a
        // blank page that counted every way out as a strike.
        if (_mockMode && window.MockTest && window.MockTest.startFailed) {
            window.MockTest.startFailed('listening', (err.body && err.body.message) || err.message);
            return;
        }
        if (err.status === 429 && err.body && err.body.code === 'SIMULATION_COOLDOWN') {
            toast(err.body.message || 'Vui lòng đợi trước khi bắt đầu Test Simulation mới', 'error');
        } else if (err.body && err.body.code === 'VOCAB_DAILY_REQUIRED') {
            handleLockError(err);
        } else if (err.body && err.body.code === 'REVIEW_REQUIRED') {
            toast('Bạn cần hoàn thành review bài trước đó trước khi bắt đầu bài mới', 'warning');
            _goToPendingReview(err.body);
        } else if (err.body && err.body.code === 'PARTS_UNAVAILABLE') {
            toast(err.body.message, 'warning');
        } else {
            toast('Lỗi tải bài thi: ' + err.message, 'error');
        }
    }
}

// ══════════════════════════════════════════════
// AUDIO PLAYER
// ══════════════════════════════════════════════
// Audio stopped mid-test (expired media link, dropped stream) → reload it
// from a fresh link at the same spot — utils/audioRecovery.js.
let _audioRecovery = null;
// Swap the old link for the fresh one everywhere the test keeps it, so a
// section switch or a "Tiếp tục" resume doesn't pick up the dead one.
function _swapAudioUrl(oldUrl, newUrl) {
    const seen = new WeakSet();
    const walk = (node, depth) => {
        if (!node || typeof node !== 'object' || depth > 8 || seen.has(node)) return;
        seen.add(node);
        for (const k of Object.keys(node)) {
            if (node[k] === oldUrl) node[k] = newUrl;
            else if (node[k] && typeof node[k] === 'object') walk(node[k], depth + 1);
        }
    };
    walk(state.currentTest, 0);
    if (state.reviewResult) walk(state.reviewResult, 0);
}
function _showAudioLoadError() {
    if (state.isReview || state.submitted || !audio.getAttribute('src')) return;
    const el = document.getElementById('exam-audio-status');
    if (el) {
        el.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Lỗi tải audio — tải lại trang để nghe tiếp';
        el.style.color = '#dc2626';
    }
    if (_isOneShotExamAudio() && audio.currentTime > 0) _showPlayNowBtn('<i class="fas fa-exclamation-triangle"></i> Audio bị dừng — bấm "Phát tiếp"', 'Phát tiếp');
}

function setupAudioEvents() {
    if (_audioRecovery) _audioRecovery.detach();
    _audioRecovery = attachAudioRecovery(audio, {
        refreshUrl: refreshMediaUrl,
        onNewUrl: _swapAudioUrl,
        onGiveUp: _showAudioLoadError,
    });
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('timeupdate', _watchClip);
    audio.addEventListener('pause', () => { if (audio.paused) _stopClip(); }); // not a late event from before a new clip
    audio.addEventListener('loadedmetadata', () => {
        const dur = audio.duration || 0;
        setTimeDisplay('audio-current', 0); setTimeDisplay('audio-total', dur);
        setTimeDisplay('audio-current-rv', 0); setTimeDisplay('audio-total-rv', dur);
        setTimeDisplay('audio-current-pr', 0); setTimeDisplay('audio-total-pr', dur);
        document.getElementById('audio-seek').max = dur;
        document.getElementById('audio-seek-rv').max = dur;
        const prSeek = document.getElementById('audio-seek-pr');
        if (prSeek) { prSeek.max = dur; prSeek.value = 0; }
    });
    audio.addEventListener('play', () => {
        ['play-btn', 'play-btn-rv', 'play-btn-pr', 'play-btn-ex'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '<i class="fas fa-pause"></i>';
        });
        if (!state.isReview) updateExamAudioStatus(true);
        if (!state.isReview) _syncPartPlayBtn();
        // Playing again (e.g. after "Phát tiếp") — hide the resume button.
        if (_isOneShotExamAudio()) _hidePlayNowBtn();
    });
    audio.addEventListener('pause', () => {
        ['play-btn', 'play-btn-rv', 'play-btn-pr', 'play-btn-ex'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = '<i class="fas fa-play"></i>';
        });
        if (!state.isReview) updateExamAudioStatus(false);
        if (!state.isReview) _syncPartPlayBtn();
        // Stopped mid-test without the student asking (the full-test screen
        // has no pause button): earbuds taken out, a Bluetooth glitch, a
        // media key… Before, the bar just said "Chờ audio..." with no way
        // to carry on short of reloading the page. Offer a button instead.
        // (The end of the audio also fires 'pause' — audio.ended skips it.)
        if (_isOneShotExamAudio() && !audio.ended && audio.currentTime > 0) {
            _showPlayNowBtn('<i class="fas fa-pause-circle"></i> Audio bị dừng — bấm "Phát tiếp"', 'Phát tiếp');
        }
    });
    // Keyboard Play/Pause keys, headset buttons and earbuds' in-ear
    // detection reach the page through the Media Session. With no handler,
    // Chrome pauses whatever played last — the test audio, even when the
    // student meant the Spotify tab (reported 2026-10-31: "audio bị tự
    // ngắt"). During a full test there is no pausing, so ignore them there.
    if ('mediaSession' in navigator) {
        const guard = () => { if (!_isOneShotExamAudio()) audio.pause(); };
        for (const action of ['pause', 'stop']) {
            try { navigator.mediaSession.setActionHandler(action, guard); } catch (_) {}
        }
        try { navigator.mediaSession.setActionHandler('play', () => { audio.play().catch(() => {}); }); } catch (_) {}
    }
    audio.addEventListener('ended', () => {
        if (!state.isReview) updateExamAudioStatus(false);
        if (!state.isReview) _syncPartPlayBtn();
        // Full Mock Test / Test Simulation: audio is over, nothing
        // left to play — give the student a short window to check
        // their answers before the exam force-submits. Practice keeps
        // today's behavior (submit whenever they like, no timer).
        // "Lẻ" practice shares this audio element but runs its own
        // countdown from audio.onended (_enterLTPracticeScreen).
        if (state.isReview || state.submitted || _ltPracticeActive) return;
        // Partial Simulation (or a mock test given section by section):
        // one section's audio is over — go straight on to the next picked
        // section (questions + its audio), like the real exam running
        // through the parts.
        if ((state.mode === 'simulation' || _mockMode) && _hasPartAudio(false)) {
            const next = (state.audioPartIdx ?? 0) + 1;
            if (next < getSortedSections(false).length) {
                switchPart(next, false);
                _loadPartAudio(next, false);
                startAudioPlay();
                return;
            }
        }
        const secs = _mockMode ? LISTENING_REVIEW_SECONDS
                   : state.mode === 'simulation' ? SIMULATION_REVIEW_SECONDS : 0;
        if (secs) _startListeningReviewCountdown(secs, () => { if (!state.submitted) submitExam(); });
    });
    // Genuine load failure (bad/missing audioUrl, network error,
    // unsupported format) — previously nothing listened for this at
    // all, so a broken audio file failed completely silently with no
    // indication to the student that anything was wrong.
    audio.addEventListener('error', () => {
        // submitExam() / closing a part-practice clear the player
        // with `audio.src = ''`, which the browser reports as an
        // error too — that showed this "contact your teacher"
        // message right after submitting a Full Mock Test even
        // though the audio itself was fine.
        if (state.isReview || state.submitted || !audio.getAttribute('src')) return;
        console.error('[audio] load error:', audio.error);
        // Being reloaded from a fresh link — it says so itself if that fails.
        if (_audioRecovery && _audioRecovery.busy()) return;
        const el = document.getElementById('exam-audio-status');
        if (el) {
            el.innerHTML = '<i class="fas fa-exclamation-triangle"></i> Lỗi tải audio — vui lòng liên hệ giáo viên';
            el.style.color = '#dc2626';
        }
    });
}

// Cached seek-bar elements — onTimeUpdate fires many times/sec during
// playback, was re-querying these 3 ids on every tick.
let _audioSeekEl = null, _audioSeekRvEl = null, _audioSeekPrEl = null;
function onTimeUpdate() {
    const t = audio.currentTime;
    setTimeDisplay('audio-current', t);
    setTimeDisplay('audio-current-rv', t);
    setTimeDisplay('audio-current-pr', t);
    if (!_audioSeekEl) _audioSeekEl = document.getElementById('audio-seek');
    if (_audioSeekEl) _audioSeekEl.value = t;
    if (!_audioSeekRvEl) _audioSeekRvEl = document.getElementById('audio-seek-rv');
    if (_audioSeekRvEl) _audioSeekRvEl.value = t;
    if (!_audioSeekPrEl) _audioSeekPrEl = document.getElementById('audio-seek-pr');
    if (_audioSeekPrEl) _audioSeekPrEl.value = t;
    // Exam top bar: "29:56 remaining" of audio, like the real test.
    if (!_cdRemainingEl) _cdRemainingEl = document.getElementById('cd-remaining-ls-txt');
    if (_cdRemainingEl && audio.duration) {
        const left = Math.max(0, Math.round(audio.duration - t));
        _cdRemainingEl.textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)} remaining`;
    }
}
let _cdRemainingEl = null;

// Cached by id — setTimeDisplay is called from both the (low-frequency)
// loadedmetadata handler and the (high-frequency) onTimeUpdate above;
// memoizing here benefits every caller without changing the signature.
const _timeDisplayElCache = {};
function setTimeDisplay(id, secs) {
    let el = _timeDisplayElCache[id];
    if (el === undefined) { el = document.getElementById(id); _timeDisplayElCache[id] = el; }
    if (el) el.textContent = `${pad(Math.floor(secs / 60))}:${pad(Math.floor(secs % 60))}`;
}
function togglePlay() { if (audio.paused) audio.play(); else audio.pause(); }
function skipAudio(secs) { audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + secs)); }
function onSeekInput(val) { audio.currentTime = parseFloat(val); }
let _prevVolume = 1;

const _allVolSliders = ['volume-seek-exam', 'volume-seek-rv', 'volume-seek-pr'];
const _allVolIcons   = ['vol-icon-exam', 'vol-icon-rv', 'vol-icon-pr'];

function setVolume(val, source) {
    const v = parseInt(val) / 100;
    audio.volume = v;
    _allVolSliders.forEach(id => {
        if (id !== `volume-seek-${source}`) {
            const el = document.getElementById(id);
            if (el) el.value = val;
        }
    });
    const iconHTML = v === 0 ? '<i class="fas fa-volume-mute"></i>' : v < 0.4 ? '<i class="fas fa-volume-down"></i>' : '<i class="fas fa-volume-up"></i>';
    _allVolIcons.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = iconHTML;
    });
    if (v > 0) _prevVolume = v;
}

function toggleMute() {
    if (audio.volume > 0) {
        _prevVolume = audio.volume;
        audio.volume = 0;
        _allVolSliders.forEach(id => { const el = document.getElementById(id); if (el) el.value = 0; });
        _allVolIcons.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = '<i class="fas fa-volume-mute"></i>'; });
    } else {
        const restore = Math.round(_prevVolume * 100);
        audio.volume = _prevVolume;
        _allVolSliders.forEach(id => { const el = document.getElementById(id); if (el) el.value = restore; });
        const iconHTML = _prevVolume < 0.4 ? '<i class="fas fa-volume-down"></i>' : '<i class="fas fa-volume-up"></i>';
        _allVolIcons.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = iconHTML; });
    }
}

function setSpeed(speed, btn) {
    audio.defaultPlaybackRate = speed;   // kept when another section's audio loads
    audio.playbackRate = speed;
    document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.speed-btn').forEach(b => {
        if (b.textContent.trim() === (btn?.textContent?.trim() || '')) b.classList.add('active');
    });
}
function jumpToTime(start) { audio.currentTime = start; if (audio.paused) audio.play(); }

let _asoTimer = null;

// Student clicks "Understood" on overlay → close overlay, start 10s countdown in audio bar
function startReadingTime() {
    document.getElementById('audio-start-overlay').classList.add('hidden');
    const playNowBtn = document.getElementById('aso-play-now-btn');
    if (playNowBtn) playNowBtn.classList.remove('hidden');
    startAudioCountdown();
}

function startAudioCountdown(seconds) {
    let count = seconds || 10;
    updateExamAudioStatus(false, count);
    clearInterval(_asoTimer);
    _asoTimer = setInterval(() => {
        count--;
        if (count <= 0) {
            clearInterval(_asoTimer);
            startAudioPlay();
        } else {
            updateExamAudioStatus(false, count);
        }
    }, 1000);
}

function startAudioPlay() {
    clearInterval(_asoTimer);
    document.getElementById('audio-start-overlay').classList.add('hidden');
    const playNowBtn = document.getElementById('aso-play-now-btn');
    // "Playing" status is set by the audio element's own 'play' event
    // listener (setupAudioEvents()) — only fires on genuine playback
    // start, unlike the unconditional updateExamAudioStatus(true) this
    // used to call immediately regardless of outcome. That's what let
    // audio.play()'s rejection get silently swallowed: this is called
    // from unattended setInterval countdowns (the 10s reading-time
    // auto-start, or resumeExam()'s 5s auto-countdown) with no user
    // gesture in the call stack, exactly when a browser's autoplay
    // policy is most likely to block it — the student would see a
    // confident green "Playing" pill while hearing nothing, with no
    // way to recover on a one-time-only, no-rewind audio.
    if (playNowBtn) playNowBtn.classList.add('hidden');
    _playExamAudio(true);
}

// AbortError = this play() got cut off (a pause/media key arriving while
// it was still starting) rather than refused — just try again once.
function _playExamAudio(retry) {
    audio.play().catch(err => {
        console.error('[startAudioPlay] play() failed:', err && err.name, err);
        if (retry && err && err.name === 'AbortError' && _isOneShotExamAudio()) {
            setTimeout(() => { if (audio.paused) _playExamAudio(false); }, 400);
            return;
        }
        if (audio.currentTime > 0) _showPlayNowBtn('<i class="fas fa-exclamation-triangle"></i> Audio bị dừng — bấm "Phát tiếp"', 'Phát tiếp');
        else _showPlayNowBtn('<i class="fas fa-exclamation-triangle"></i> Không tự phát được — bấm "Phát ngay"', 'Phát ngay');
    });
}

// The full test's single run-through audio is on screen (not review, a
// partial Practice with its own play/pause button, or "lẻ" practice).
function _isOneShotExamAudio() {
    return !state.isReview && !state.submitted && !_isFreePractice()
        && !_ltPracticeActive
        && !!audio.getAttribute('src')
        && !!document.getElementById('screen-exam')?.classList.contains('active');
}
function _showPlayNowBtn(statusHtml, label) {
    const btn = document.getElementById('aso-play-now-btn');
    if (btn) { btn.innerHTML = `<i class="fas fa-play"></i> ${label}`; btn.classList.remove('hidden'); }
    const el = document.getElementById('exam-audio-status');
    if (el) { el.innerHTML = statusHtml; el.style.color = '#dc2626'; }
}
function _hidePlayNowBtn() {
    const btn = document.getElementById('aso-play-now-btn');
    if (btn) { btn.classList.add('hidden'); btn.innerHTML = '<i class="fas fa-play"></i> Phát ngay'; }
}

function updateExamAudioStatus(playing, countdown) {
    const el = document.getElementById('exam-audio-status');
    if (!el) return;
    if (playing) {
        el.innerHTML = '<i class="fas fa-headphones"></i> Playing';
        el.style.color = '#22c55e';
    } else if (countdown != null) {
        el.innerHTML = `<i class="fas fa-clock"></i> Auto-play in: ${countdown}s`;
        el.style.color = countdown <= 10 ? '#f59e0b' : '';
    } else {
        el.innerHTML = '<i class="fas fa-headphones"></i> Chờ audio...';
        el.style.color = '';
    }
}

// ══════════════════════════════════════════════
// PART TABS
// ══════════════════════════════════════════════
// Sort sections theo partNumber để tránh lỗi render sai Part khi data không theo thứ tự
function getSortedSections(isReview) {
    const raw = isReview ? (state.reviewResult?.sections || []) : (state.currentTest?.sections || []);
    return [...raw].sort((a, b) => (a.partNumber || 0) - (b.partNumber || 0));
}

function buildPartTabs(containerId, isReview) {
    const sections = getSortedSections(isReview);
    // Build buttons in unified fixed nav bar
    const btnContainer = document.getElementById('snf-section-btns');
    if (btnContainer) {
        btnContainer.innerHTML = sections.map((s, i) =>
            `<button class="snf-section-btn ${i === 0 ? 'active' : ''}"
                             onclick="switchPart(${i}, ${isReview})"
                             data-part-idx="${i}">
                        <span class="snf-btn-section-label">Section</span>
                        <span class="snf-btn-num">${s.partNumber}</span>
                    </button>`
        ).join('');
    }
    // Show/hide exam-only controls (answered count + submit)
    const examControls = document.getElementById('snf-exam-controls');
    if (examControls) examControls.style.display = isReview ? 'none' : 'flex';
}

function switchPart(idx, isReview) {
    const prevIdx = state.partIdx;

    // Save current part's highlights before switching
    if (prevIdx !== idx) {
        if (isReview) {
            const tb = document.getElementById('transcript-body');
            const rv = document.getElementById('review-questions-inner');
            if (tb && rv) partHlCacheRv[prevIdx] = { transcript: tb.innerHTML, questions: rv.innerHTML };
        } else {
            const qp = document.getElementById('questions-panel');

            if (qp) {
                // ✅ THÊM: flush input values vào DOM trước khi snapshot
                qp.querySelectorAll('input.fill-input, input.fill-input-inline').forEach(inp => {
                    inp.setAttribute('value', inp.value);
                });
                partHlCache[prevIdx] = qp.innerHTML;
            }
        }
    }

    state.partIdx = idx;
    // Update active state in fixed nav bar
    document.querySelectorAll('#snf-section-btns .snf-section-btn')
        .forEach((b, i) => b.classList.toggle('active', i === idx));
    if (isReview) {
        // A part already rendered this session is restored from the
        // in-memory cache; otherwise it's freshly rendered and any saved
        // highlights (goToReview's _pendingHl) are applied on top.
        const cachedRv = partHlCacheRv[idx];
        if (cachedRv !== undefined) {
            document.getElementById('transcript-body').innerHTML = cachedRv.transcript;
            document.getElementById('review-questions-inner').innerHTML = cachedRv.questions;
        } else {
            const section = getSortedSections(true)[idx];
            renderTranscript(section?.transcript || '');
            renderReviewPartQuestions(idx);
            _applyPendingHl(idx, document.getElementById('transcript-body'), document.getElementById('review-questions-inner'));
        }
        // Whichever branch ran above, #review-questions-inner's HTML
        // was just replaced wholesale — any inline review toggle/form
        // listeners from before this switch are gone with the old
        // nodes, so re-run the mount pass. Cheap: reuses
        // state.inlineReviewCtx, no network call. See reading-v2.js's
        // identical switchReviewPassage wiring.
        _runInlineReviewMountPass();
        _updatePartTabBadges();
        if (_hasPartAudio(true)) _loadPartAudio(idx, true);
        _syncReviewTranscript(idx);
        // Scroll về đầu sau khi switch part
        const rvInner = document.getElementById('review-questions-inner');
        if (rvInner) rvInner.scrollTop = 0;
        const rvPanel = document.getElementById('review-questions-panel');
        if (rvPanel) rvPanel.scrollTop = 0;
    } else {
        if (partHlCache[idx] !== undefined) {
            // Restore highlights from cache, then re-setup event listeners
            const panel = document.getElementById('questions-panel');
            panel.innerHTML = partHlCache[idx];
            setupDragDrop(panel);
            setupDictionaryDouble('questions-panel', 'listening', _ltDictGate);
            const section = getSortedSections(false)[idx];
            (section?.questionGroups || []).forEach(g =>
                (g.questions || []).forEach(q => restoreAnswer(q))
            );
            refreshWordChips();
        } else {
            renderPartQuestions(idx);
        }
        _renderCdPartHeaderLs(idx);
        if (window.CDFooter && window.CDFooter.isMounted()) window.CDFooter.setActivePart(idx);
        // Partial Practice: each section's tab brings its own audio.
        if (_isPartPractice()) _loadPartAudio(idx, false);
        // Scroll về đầu sau khi switch part
        const qPanel = document.getElementById('questions-panel');
        if (qPanel) qPanel.scrollTop = 0;
    }
}

// ══════════════════════════════════════════════
// RENDER QUESTIONS (với questionGroups)
// ══════════════════════════════════════════════
function renderPartQuestions(partIdx) {
    const section = getSortedSections(false)[partIdx];
    if (!section) return;
    const panel = document.getElementById('questions-panel');
    let html = `
                <div class="section-header-card">
                    <div class="section-part-label">Part ${section.partNumber}</div>
                    <div class="section-title-text">${escHtml(section.title)}</div>
                    ${section.description ? `<div class="section-desc">${escHtml(section.description)}</div>` : ''}
                    <div class="section-range">Câu ${section.questionRange?.start ?? ''}–${section.questionRange?.end ?? ''}</div>
                </div>`;
    (section.questionGroups || []).forEach((group, gi) => {
        html += renderQuestionGroup(group, gi, false);
    });
    panel.innerHTML = html;
    _renderCdPartHeaderLs(partIdx);
    _applyPendingHl(partIdx, null, panel);
    (section.questionGroups || []).forEach(g => g.questions.forEach(q => restoreAnswer(q)));
    refreshWordChips();
    setupDragDrop(panel);
    // re-attach dict to questions-panel sau khi re-render
    setupDictionaryDouble('questions-panel', 'listening', _ltDictGate);
}

// ── Helpers ───────────────────────────────────────────────
// escHtml() moved to js/shared/utils.js (single source of truth — Phase 3 audit).

// ── Group dispatcher ──────────────────────────────────────
function renderQuestionGroup(group, gi, isReview) {
    const groupType = group.groupType || 'plain';
    const titleHtml = group.groupTitle
        ? `<div class="group-title">${escHtml(group.groupTitle)}</div>` : '';
    const instruction = group.instruction
        ? `<div class="group-instruction">${escHtml(group.instruction)}</div>` : '';

    let wordBankHtml = '';
    if (!isReview) {
        const wbQs = group.questions.filter(q => ['sentence-completion', 'matching'].includes(q.type) && q.wordBank?.length);
        if (wbQs.length) {
            const allWords = [...new Set(wbQs.flatMap(q => q.wordBank))];
            wordBankHtml = renderWordBankHtml(allWords, group.questions[0]?.questionNumber || gi);
        }
    }

    let contentHtml = '';
    switch (groupType) {
        case 'table': contentHtml = renderTableGroup(group, isReview); break;
        case 'note-form': contentHtml = renderNoteFormGroup(group, isReview); break;
        case 'bullet-list': contentHtml = renderBulletListGroup(group, isReview); break;
        case 'map': contentHtml = renderMapGroup(group, isReview); break;
        case 'matching-options':
        case 'sentence-endings': contentHtml = renderMatchingOptionsGroup(group, isReview); break;
        case 'drag-drop':          contentHtml = renderDragDropGroup(group, isReview); break;
        case 'summary-completion': contentHtml = renderSummaryCompletionGroup(group, isReview); break;
        default: contentHtml = renderPlainGroup(group, isReview); break;
    }

    // Pasted full-document HTML (<style> body{…}) must not restyle the page.
    if (window.scopeEmbeddedHtml) contentHtml = window.scopeEmbeddedHtml(contentHtml);

    const summary = isReview ? renderGroupReviewSummary(group) : '';
    // Student's own notes for this group — js/shared/question-notes.js
    const notesHtml = window.QuestionNotes ? window.QuestionNotes.html('listening', group) : '';
    return `<div class="question-group" data-type="${groupType}">${titleHtml}${instruction}${wordBankHtml}${contentHtml}${notesHtml}${summary}</div>`;
}

function renderTableGroup(group, isReview) {
    const { headers = [], rows = [] } = group.tableConfig || {};
    // All-blank headers rendered as an empty grey strip above the table.
    const headerHtml = headers.some(h => String(h || '').trim())
        ? `<thead><tr>${headers.map(h => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>` : '';
    const bodyHtml = rows.map(cells =>
        `<tr>${cells.map(cell =>
            `<td>${resolvePlaceholders(cell, group.questions, isReview)}</td>`
        ).join('')}</tr>`
    ).join('');
    return `<div class="group-table-wrap"><table class="group-table">${headerHtml}<tbody>${bodyHtml}</tbody></table></div>`;
}

function renderNoteFormGroup(group, isReview) {
    const { title = '', lines = [] } = group.noteConfig || {};
    const linesHtml = lines.map(line => {
        const isIndent = line.startsWith('>>');
        const cleanLine = isIndent ? line.slice(2) : line;
        // Dòng trống → khoảng cách
        if (cleanLine.trim() === '') return `<div class="note-line-spacer"></div>`;
        return `<div class="note-line${isIndent ? ' note-line-indent' : ''}">${resolvePlaceholders(cleanLine, group.questions, isReview)}</div>`;
    }).join('');
    return `<div class="group-note-form">
                ${title ? `<div class="note-form-title">${escHtml(title)}</div>` : ''}
                <div class="note-form-body">${linesHtml}</div>
            </div>`;
}

function renderBulletListGroup(group, isReview) {
    const { items = [] } = group.bulletConfig || {};
    const itemsHtml = items.map(item => {
        const isIndent = item.startsWith('>>');
        const cleanItem = isIndent ? item.slice(2) : item;
        // Item trống → khoảng cách
        if (cleanItem.trim() === '') return `<li class="bullet-item-spacer"></li>`;
        return `<li class="bullet-item${isIndent ? ' bullet-item-indent' : ''}">${resolvePlaceholders(cleanItem, group.questions, isReview)}</li>`;
    }).join('');
    return `<div class="group-bullet-list"><ul>${itemsHtml}</ul></div>`;
}

function renderMapGroup(group, isReview) {
    const { imageUrl = '', dragDropConfig = {}, questions = [] } = group;
    const words = dragDropConfig.words || [];
    const imgHtml = imageUrl
        ? `<div class="map-img-wrap"><img src="${escHtml(imageUrl)}" class="map-img" alt="Diagram" loading="lazy"/></div>`
        : '';

    // ── Drag-drop mode when word bank is configured ───────────
    if (words.length > 0) {
        const groupId = 'lmapg-' + questions.map(q => q.questionNumber).join('-');
        const qMap = {};
        questions.forEach(q => { qMap[q.questionNumber] = q; });

        const chipsHtml = words.map(word => {
            const isUsed = !isReview && questions.some(q => state.answers[q.questionNumber] === word);
            return `<span class="drag-chip sc-chip${isUsed ? ' used' : ''}"
                        data-value="${escHtml(word)}" data-groupid="${groupId}" data-reuse="0"
                        draggable="${isReview ? 'false' : 'true'}"
                        ondragstart="ltDragStart(event,'${escH(word)}')"
                        onclick="ltClickSCChip('${escH(word)}','${groupId}')">
                        <i class="fas fa-grip-vertical" style="color:#c4b5fd;font-size:10px;flex-shrink:0"></i>${escHtml(word)}
                    </span>`;
        }).join('');

        const qRowsHtml = questions.map(q => {
            const num = q.questionNumber;
            const labelHtml = q.questionText ? `<span class="map-dd-label">${escHtml(q.questionText)}</span>` : '';
            if (isReview) {
                const cls = q.isCorrect ? 'rq-ans-ok' : q.userAnswer ? 'rq-ans-wrong' : 'rq-ans-skip';
                const hint = !q.isCorrect ? `<span class="rq-ans-correct">(✓${escHtml(q.correctAnswer || '')})</span>` : '';
                return `<div class="map-dd-row" id="mapdd-${num}" data-qnum="${num}"><span class="rq-q-badge">${num}</span><span class="rq-inline-ans ${cls}">${escHtml(q.userAnswer || '–')}</span>${hint}${labelHtml}</div>`;
            }
            const ans = state.answers[num] || '';
            return `<div class="map-dd-row">
                        <span class="rq-q-badge">${num}</span>
                        <span class="drop-zone sc-drop${ans ? ' filled' : ''}" data-qnum="${num}" data-groupid="${groupId}"
                            ondragover="event.preventDefault();this.classList.add('dragover')"
                            ondragleave="this.classList.remove('dragover')"
                            ondrop="ltDropSC(event,${num},'${groupId}')">
                            ${ans ? `${escHtml(ans)}<span class="clear-drop" onclick="ltClearDragDrop(${num},'${groupId}')"><i class="fas fa-times"></i></span>` : 'Thả vào'}
                        </span>${labelHtml}
                    </div>`;
        }).join('');

        const explHtml = isReview
            ? questions.filter(q => q.explanation).map(q =>
                `<div class="q-explanation"><span class="rq-q-badge">${q.questionNumber}</span> <strong>Giải thích:</strong> ${escHtml(q.explanation)}</div>`
              ).join('')
            : '';

        return `<div class="map-dd-group">
                    ${imgHtml}
                    <div class="map-dd-body">
                        <div class="map-dd-questions">${qRowsHtml}${explHtml}</div>
                        <div class="dd-bank-col" id="${groupId}-bank">
                            <div class="dd-bank-header">
                                <span class="dd-bank-title">KÉO VÀO SƠ ĐỒ</span>
                                <span class="dd-bank-count">${words.length} lựa chọn</span>
                            </div>
                            <div class="dd-bank-chips">${chipsHtml}</div>
                        </div>
                    </div>
                </div>`;
    }

    // ── Fallback: text-input mode ─────────────────────────────
    const qsHtml = questions.map(q => renderStandaloneQuestion(q, isReview)).join('');
    return `<div class="group-map">
                ${imgHtml}
                <div class="map-questions">${qsHtml}</div>
            </div>`;
}

// ── Matching-options / sentence-endings ───────────────────
function renderMatchingOptionsGroup(group, isReview) {
    const { matchingReuseAllowed = false, questions = [] } = group;
    // sentence-endings stores options in endingsConfig.endings
    const matchingOptions = group.matchingOptions?.length
        ? group.matchingOptions
        : (group.endingsConfig?.endings || []).map(e => e.text || '');
    // L7: sentence-endings use stored letter; matching-options use positional A,B,C...
    const optLetters = (group.groupType === 'sentence-endings' && group.endingsConfig?.endings?.length)
        ? group.endingsConfig.endings.map((e, i) => e.letter || String.fromCharCode(65 + i))
        : matchingOptions.map((_, i) => String.fromCharCode(65 + i));
    const groupId = 'lmog-' + questions.map(q => q.questionNumber).join('-');
    // Fewer options than questions (e.g. A/B/C for Q11-16) → letters
    // must be reusable, or the last questions can never be answered.
    const reuse = matchingReuseAllowed || matchingOptions.length < questions.length ||
        /more than once/i.test([group.instruction, group.groupTitle].filter(Boolean).join(' '));

    const reuseNote = reuse
        ? `<div class="match-reuse-note"><strong>NB</strong> &nbsp;You may use any letter more than once.</div>` : '';

    // Cột trái: danh sách options dọc (A–G)
    const optListHtml = matchingOptions.map((opt, i) => {
        const letter = optLetters[i];
        const isUsed = !isReview && !reuse &&
            questions.some(q => state.answers[q.questionNumber] === letter);
        // Only the letter square drags / picks — the option text stays
        // selectable so the student can highlight it.
        return `<div class="mo-opt-row${isUsed ? ' mo-opt-used' : ''}"
                    data-value="${letter}" data-groupid="${groupId}"
                    data-reuse="${reuse ? 1 : 0}">
                    <span class="mo-opt-letter${isReview ? '' : ' mo-opt-handle'}"
                        draggable="${isReview ? 'false' : 'true'}"
                        ${isReview ? '' : `ondragstart="ltDragStart(event,'${escH(letter)}')" onclick="ltClickMOChip('${escH(letter)}','${groupId}')" title="Kéo thả hoặc bấm để điền"`}>${letter}</span>
                    <span class="mo-opt-text">${escHtml(opt)}</span>
                </div>`;
    }).join('');

    // Cột phải: các câu hỏi với ô điền
    const qRowsHtml = questions.map(q => {
        const qNum = q.questionNumber;
        const ans = isReview ? (q.userAnswer || '') : (state.answers[qNum] || '');
        if (isReview) {
            const isCorrect = !!q.isCorrect;
            const expl = q.explanation
                ? `<div class="match-feedback q-explanation" style="width:100%;font-size:12px;margin-top:4px"><strong>Giải thích:</strong> ${escHtml(q.explanation)}</div>` : '';
            return `<div class="mo-q-row" id="qi-${qNum}" data-qnum="${qNum}">
                        <span class="mo-q-num">${qNum}</span>
                        <span class="mo-q-text">${escHtml(q.questionText || '')}</span>
                        <div class="mo-q-answer">
                            <span class="mo-ans-letter ${isCorrect ? 'correct' : ans ? 'wrong' : 'skip'}">${escHtml(ans || '–')}</span>
                            ${!isCorrect ? `<span class="mo-correct-ans">✓ ${escHtml(q.correctAnswer || '')}</span>` : ''}
                        </div>
                        ${expl}
                    </div>`;
        }
        const dropInner = ans
            ? `<span class="mo-ans-letter">${escHtml(ans)}</span><span class="clear-drop" onclick="event.stopPropagation();ltClearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>`
            : `<span class="mo-ans-placeholder">?</span>`;
        return `<div class="mo-q-row" id="qi-${qNum}" data-qnum="${qNum}">
                    <span class="mo-q-num">${qNum}</span>
                    <span class="mo-q-text">${escHtml(q.questionText || '')}</span>
                    <div class="mo-q-answer">
                        <div class="mo-ans-drop rq-mo-drop${ans ? ' filled' : ''}"
                             data-qnum="${qNum}" data-groupid="${groupId}"
                             ondragover="event.preventDefault();this.classList.add('dragover')"
                             ondragleave="this.classList.remove('dragover')"
                             ondrop="this.classList.remove('dragover');ltDropMO(event,${qNum},'${groupId}')">
                            ${dropInner}
                        </div>
                    </div>
                </div>`;
    }).join('');

    const moTitle = group.matchingOptionsTitle?.trim();
    const optColHtml = moTitle
        ? `<div class="mo-options-box"><div class="mo-options-title">${escHtml(moTitle)}</div><div class="mo-options-col" id="${groupId}-bank">${optListHtml}</div></div>`
        : `<div class="mo-options-col" id="${groupId}-bank">${optListHtml}</div>`;
    return `<div class="rq-mo-group">
                ${reuseNote}
                <div class="mo-two-col">
                    ${optColHtml}
                    <div class="mo-questions-col">${qRowsHtml}</div>
                </div>
            </div>`;
}

// ── Drag & Drop (Listening) ───────────────────────────────
function renderDragDropGroup(group, isReview) {
    const { dragDropConfig = {}, questions = [] } = group;
    const { text = '', words = [] } = dragDropConfig;
    if (!words.length && !text) return '<div class="form-hint">Chưa có nội dung. Vui lòng cấu hình nhóm câu hỏi này.</div>';
    const groupId = 'lddg-' + questions.map(q => q.questionNumber).join('-');
    const qMap = {};
    questions.forEach(q => { qMap[q.questionNumber] = q; });
    // Same rule as matching-options: fewer chips than blanks → reusable.
    const reuse = group.matchingReuseAllowed || words.length < questions.length ||
        /more than once/i.test([group.instruction, group.groupTitle].filter(Boolean).join(' '));

    const chipsHtml = words.map(word => {
        const isUsed = !isReview && !reuse && questions.some(q => state.answers[q.questionNumber] === word);
        return `<span class="drag-chip sc-chip${isUsed ? ' used' : ''}"
                    data-value="${escHtml(word)}" data-groupid="${groupId}"
                    data-reuse="${reuse ? 1 : 0}"
                    draggable="${isReview ? 'false' : 'true'}"
                    ondragstart="ltDragStart(event,'${escH(word)}')"
                    onclick="ltClickSCChip('${escH(word)}','${groupId}')">
                    <i class="fas fa-grip-vertical" style="color:#c4b5fd;font-size:10px;flex-shrink:0"></i>${escHtml(word)}
                </span>`;
    }).join('');

    const contentHtml = text.replace(/__Q(\d+)__/g, (_, numStr) => {
        const qNum = parseInt(numStr);
        const q = qMap[qNum];
        if (!q) return `[Q${qNum}]`;
        if (isReview) {
            const cls = q.isCorrect ? 'rq-ans-ok' : q.userAnswer ? 'rq-ans-wrong' : 'rq-ans-skip';
            const hint = !q.isCorrect ? `<span class="rq-ans-correct">(✓${escHtml(q.correctAnswer || '')})</span>` : '';
            return `<span class="rq-inline-wrap" id="rv-q${qNum}" data-qnum="${qNum}"><span class="rq-q-badge">${qNum}</span><span class="rq-inline-ans ${cls}">${escHtml(q.userAnswer || '–')}</span>${hint}</span>`;
        }
        const ans = state.answers[qNum] || '';
        return `<span class="rq-inline-wrap"><span class="rq-q-badge">${qNum}</span><span class="drop-zone sc-drop${ans ? ' filled' : ''}" data-qnum="${qNum}" data-groupid="${groupId}" ondragover="event.preventDefault();this.classList.add('dragover')" ondragleave="this.classList.remove('dragover')" ondrop="ltDropSC(event,${qNum},'${groupId}')">${ans ? `${escHtml(ans)}<span class="clear-drop" onclick="ltClearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>` : 'Thả vào'}</span></span>`;
    });

    const explHtml = isReview
        ? questions.filter(q => q.explanation).map(q => `<div class="q-explanation"><span class="rq-q-badge">${q.questionNumber}</span> <strong>Giải thích:</strong> ${escHtml(q.explanation)}</div>`).join('')
        : '';

    return `<div class="rq-drag-drop-group">
                <div class="dd-text-col">${contentHtml}${explHtml}</div>
                <div class="dd-bank-col" id="${groupId}-bank">
                    <div class="dd-bank-header">
                        <span class="dd-bank-title">KÉO OPTION VÀO CÂU HỎI</span>
                        <span class="dd-bank-count">${words.length} lựa chọn</span>
                    </div>
                    <div class="dd-bank-chips">${chipsHtml}</div>
                </div>
            </div>`;
}

// ── Summary completion ────────────────────────────────────
function renderSummaryCompletionGroup(group, isReview) {
    const { summaryConfig = {}, questions = [] } = group;
    const { text = '', wordBank = [] } = summaryConfig;
    if (!wordBank.length) return '<div class="form-hint">No word bank available.</div>';
    const groupId = 'lscg-' + questions.map(q => q.questionNumber).join('-');
    const qMap = {};
    questions.forEach(q => { qMap[q.questionNumber] = q; });

    const chipsHtml = wordBank.map(w => {
        const word = w.word || '';
        const isUsed = !isReview && questions.some(q => state.answers[q.questionNumber] === word);
        return `<span class="drag-chip sc-chip${isUsed ? ' used' : ''}"
                    data-value="${escHtml(word)}" data-groupid="${groupId}"
                    data-reuse="0"
                    draggable="${isReview ? 'false' : 'true'}"
                    ondragstart="ltDragStart(event,'${escH(word)}')"
                    onclick="ltClickSCChip('${escH(word)}','${groupId}')">
                    <i class="fas fa-grip-vertical" style="color:#c4b5fd;font-size:10px;flex-shrink:0"></i><span><strong>${escHtml(w.letter || '')}</strong>. ${escHtml(word)}</span>
                </span>`;
    }).join('');

    const summaryHtml = text.replace(/__Q(\d+)__/g, (_, numStr) => {
        const qNum = parseInt(numStr);
        const q = qMap[qNum];
        if (!q) return `[Q${qNum}]`;
        if (isReview) {
            const cls = q.isCorrect ? 'rq-ans-ok' : q.userAnswer ? 'rq-ans-wrong' : 'rq-ans-skip';
            const hint = !q.isCorrect ? `<span class="rq-ans-correct">(✓${escHtml(q.correctAnswer || '')})</span>` : '';
            return `<span class="rq-inline-wrap" id="rv-q${qNum}" data-qnum="${qNum}"><span class="rq-q-badge">${qNum}</span><span class="rq-inline-ans ${cls}">${escHtml(q.userAnswer || '–')}</span>${hint}</span>`;
        }
        const ans = state.answers[qNum] || '';
        return `<span class="rq-inline-wrap"><span class="rq-q-badge">${qNum}</span><span class="drop-zone sc-drop${ans ? ' filled' : ''}" data-qnum="${qNum}" data-groupid="${groupId}" ondragover="event.preventDefault();this.classList.add('dragover')" ondragleave="this.classList.remove('dragover')" ondrop="ltDropSC(event,${qNum},'${groupId}')">${ans ? `${escHtml(ans)}<span class="clear-drop" onclick="ltClearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>` : 'Thả vào'}</span></span>`;
    });

    // Explanation blocks (below summary text, one per question that has explanation)
    const explHtml = isReview
        ? questions
            .filter(q => q.explanation)
            .map(q => `<div class="q-explanation"><span class="rq-q-badge">${q.questionNumber}</span> <strong>Giải thích:</strong> ${escHtml(q.explanation)}</div>`)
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

function renderPlainGroup(group, isReview) {
    // Gom các câu multi-answer-group liên tiếp có chung options thành 1 cluster UI
    // Cũng hỗ trợ legacy 'checkbox' type (backward-compatible)
    const isMAGType = t => t === 'multi-answer-group';
    const normOpts = opts => JSON.stringify((opts || []).map(o => (o || '').trim().toLowerCase()));
    const items = [];
    let i = 0;
    while (i < group.questions.length) {
        const q = group.questions[i];
        if (isMAGType(q.type)) {
            const cluster = [q];
            while (
                i + 1 < group.questions.length &&
                isMAGType(group.questions[i + 1].type) &&
                normOpts(group.questions[i + 1].options) === normOpts(q.options)
            ) {
                i++;
                cluster.push(group.questions[i]);
            }
            items.push(renderMultiAnswerCluster(cluster, isReview));
        } else {
            items.push(renderStandaloneQuestion(q, isReview));
        }
        i++;
    }
    return items.join('');
}

// Render nhóm "Choose N letters A-G" gộp thành 1 UI chung
// Hỗ trợ 2, 3, 4 letters (Q18-20 Choose THREE letters, etc.)
function renderMultiAnswerCluster(cluster, isReview) {
    const count = cluster.length;   // = số đáp án cần chọn = số câu trong cluster
    const firstNum = cluster[0].questionNumber;
    const lastNum = cluster[cluster.length - 1].questionNumber;
    const opts = cluster[0].options || [];

    // Đáp án đúng từng câu trong cluster (mảng chữ cái)
    const caLetters = cluster.map(q => (q.correctAnswer || '').trim().toUpperCase()).filter(Boolean);

    // Đáp án học sinh (lưu chung tại firstNum)
    // Review: đọc từ cluster[0].userAnswer (được merge từ reviewMap)
    let uaArr = [];
    if (isReview) {
        // Thử đọc từ câu đầu cluster (sau khi merge reviewMap)
        const rawUA = cluster[0].userAnswer || '';
        try { uaArr = JSON.parse(rawUA).map(x => x.toUpperCase()); } catch { uaArr = []; }
    } else {
        try { uaArr = JSON.parse(state.answers[firstNum] || '[]').map(x => x.toUpperCase()); } catch { }
    }

    // Label range: "Questions 18, 19 and 20" hoặc "Questions 17 and 18"
    let rangeLabel;
    if (count === 1) {
        rangeLabel = `Câu ${firstNum}`;
    } else if (count === 2) {
        rangeLabel = `Câu ${firstNum} và ${lastNum}`;
    } else {
        const nums = cluster.map(q => q.questionNumber);
        rangeLabel = `Câu ${nums.slice(0, -1).join(', ')} và ${nums[nums.length - 1]}`;
    }

    // Tên chữ cái: A, B, C, D, E, F, G
    const LETTERS = 'ABCDEFGHIJ';
    const optHtml = opts.map((opt, idx) => {
        const letter = LETTERS[idx] || String.fromCharCode(65 + idx);
        let cls = '';
        if (isReview) {
            if (caLetters.includes(letter)) cls = 'correct-ans';
            else if (uaArr.includes(letter)) cls = 'wrong-ans';
        } else {
            if (uaArr.includes(letter)) cls = 'selected';
        }
        const onclick = isReview ? '' : `onclick="toggleMultiAnswer(${firstNum}, '${letter}', ${count}, ${lastNum})"`;
        // Only strip a typed letter label ("A. " / "A) ") — never the article in "a summary…" / "A large sample…"
        const label = opt.replace(/^[A-J][.)]\s+/, '');
        return `<div class="checkbox-opt ${cls}" data-cluster="${firstNum}" data-value="${letter}" ${onclick}>
                    <span class="check-box"></span>
                    <label><strong>${letter}</strong>&nbsp;&nbsp;${label}</label>
                </div>`;
    }).join('');

    // Review: kết quả từng câu riêng
    let reviewExtra = '';
    if (isReview) {
        reviewExtra = cluster.map(q => {
            // q.isCorrect đã được tính ở backend
            const ok = !!q.isCorrect;
            const qUA = (q.userAnswer || '').trim();
            const qCA = (q.correctAnswer || '').trim().toUpperCase();
            // Wrapped in its own data-qnum block (unlike the plain
            // per-question case, a cluster shares ONE .question-item
            // across several question numbers) so the inline review
            // mount pass has a per-mistake anchor — see
            // _runInlineReviewMountPass().
            return `<div class="q-mistake-block" id="qfb-${q.questionNumber}" data-qnum="${q.questionNumber}">
                        <div class="q-correct-ans ${ok ? 'right' : qUA ? 'wrong' : 'skip'}" style="margin-top:4px">
                            Q${q.questionNumber}: ${ok ? '✓ Đúng'
                      : (qUA ? '✗ Sai' : '⊘ Bỏ qua') + (qCA ? ` — Đáp án: <strong>${escHtml(qCA)}</strong>` : '')}
                        </div>${q.explanation ? `<div class="q-explanation"><strong>Giải thích:</strong> ${escHtml(q.explanation)}</div>` : ''}
                    </div>`;
        }).join('');
    }

    // Hint text
    const letterWord = count.toString();

    return `<div class="question-item" id="qi-${firstNum}" data-cluster-start="${firstNum}" data-cluster-end="${lastNum}">
                <div class="q-header">
                    <span class="q-badge">${rangeLabel}</span>
                    <div class="q-text">${escHtml(cluster[0].questionText || '')}</div>
                </div>
                <div class="checkbox-hint">Chọn <strong>${letterWord}</strong> chữ cái, A–${LETTERS[opts.length - 1] || 'E'}</div>
                <div class="checkbox-opts">${optHtml}</div>
                ${reviewExtra}
            </div>`;
}

function renderStandaloneQuestion(q, isReview) {
    const num = q.questionNumber;
    const ua = isReview ? (q.userAnswer || '') : (state.answers[num] || '');
    const ca = isReview ? (q.correctAnswer || '') : '';
    const ok = isReview ? !!q.isCorrect : false;

    let inputHtml = '';
    switch (q.type) {
        case 'multiple-choice': inputHtml = renderRadioOpts(num, q.options || [], ua, ca, isReview); break;
        case 'checkbox': inputHtml = renderCheckboxOpts(num, q.options || [], ua, ca, isReview, q.checkboxCount || 2); break;
        case 'multi-answer-group': inputHtml = renderMultiAnswerCluster([q], isReview); break;
        case 'fill-blank':
        case 'map-labelling':
        case 'matching-info': inputHtml = renderFillBlank(num, ua, ca, isReview); break;
        case 'sentence-completion':
        case 'matching': inputHtml = renderInlineDrop(num, q.questionText, ua, ca, isReview); break;
        default: inputHtml = renderFillBlank(num, ua, ca, isReview);
    }

    // Typed-answer question whose text has a blank ("... as that of
    // the _____.") — put the box right in the blank instead of a
    // full-width input under the sentence.
    const inlineFill = !['multiple-choice', 'checkbox', 'multi-answer-group', 'sentence-completion', 'matching'].includes(q.type)
        && INLINE_BLANK_RE.test(q.questionText || '');
    const showText = !['sentence-completion', 'matching'].includes(q.type);
    const textHtml = inlineFill
        ? `<div class="q-text">${renderInlineFill(num, q.questionText, ua, ok, isReview)}</div>`
        : showText ? `<div class="q-text">${escHtml(q.questionText || '')}</div>` : '';
    const reviewExtra = isReview ? `
                <div class="q-correct-ans ${ok ? 'right' : ua ? 'wrong' : 'skip'}">
                    ${ok ? '✓ Đúng' : (ua ? '✗ Sai' : '⊘ Bỏ qua') + (ca ? ` — Đáp án: <strong>${escHtml(ca)}</strong>` : '')}
                </div>
                ${q.explanation ? `<div class="q-explanation"><strong>Giải thích:</strong> ${escHtml(q.explanation)}</div>` : ''}` : '';

    return `<div class="question-item" id="qi-${num}" data-qnum="${num}">
                <div class="q-header">
                    <span class="q-badge">${num}</span>
                    ${textHtml}
                </div>
                ${inlineFill ? '' : inputHtml}${reviewExtra}
            </div>`;
}

function resolvePlaceholders(template, questions, isReview) {
    return template.replace(/__Q(\d+)__/g, (match, numStr) => {
        const num = parseInt(numStr);
        const q = questions.find(q => q.questionNumber === num);
        if (!q) return match;
        const ua = isReview ? (q.userAnswer || '') : (state.answers[num] || '');
        const ca = isReview ? (q.correctAnswer || '') : '';
        if (isReview) {
            const ok = !!q.isCorrect;
            // NOT injecting the explanation here as a trailing block
            // element — __Qn__ can sit mid-sentence (more text may
            // follow on the same line/cell), so a block-level div
            // right in the replacement would break the surrounding
            // text flow. The mount pass appends the explanation
            // (and the review form) at the END of the whole line's
            // container instead — see _runInlineReviewMountPass().
            return `<span class="inline-answer-wrap" id="rv-q${num}" data-qnum="${num}">
                        <span class="q-badge-inline">${num}</span>
                        <span class="inline-answer ${ok ? 'inline-correct' : ua ? 'inline-wrong' : 'inline-skip'}">${escHtml(ua || '–')}</span>
                        ${!ok ? `<span class="inline-correct-ans">(${escHtml(ca)})</span>` : ''}
                    </span>`;
        }
        return `<span class="inline-input-wrap" id="q${num}" data-qnum="${num}">
                    <span class="q-badge-inline">${num}</span>
                    <input id="fi-${num}" class="fill-input-inline" type="text"
                        value="${escAttr(ua)}" placeholder="..." autocomplete="off"
                        oninput="saveText(${num}, this.value)" />
                </span>`;
    });
}

function renderGroupReviewSummary(group) {
    if (!group.questions?.length) return '';
    const total = group.questions.length;
    const correct = group.questions.filter(q => q.isCorrect).length;
    return `<div class="group-review-summary">
                Nhóm này: <strong style="color:${correct === total ? '#16a34a' : '#e53935'}">${correct}/${total}</strong> đúng
            </div>`;
}

// ══════════════════════════════════════════════
// REVIEW
// ══════════════════════════════════════════════
// Shared band→result-image mapping (also used on the review screen so
// the same funny/celebratory picture that appears right after
// submitting still shows up when reopening the review later, e.g.
// via "Xem lại" from the test list or history).
function resultImgSrcForBand(band) {
    return band >= 7.5 ? (window.memeSrc || String)('img/above7.5.jpg')
         : band >= 6.0 ? (window.memeSrc || String)('img/band_6_7.jpg')
         : band >= 5.0 ? (window.memeSrc || String)('img/listening_readingbelow60%25.jpg')
         : band >= 4.0 ? (window.memeSrc || String)('img/listening_readingbelow50%25.jpg')
         : band >= 2.0 ? (window.memeSrc || String)('img/listening_readingbelow40%25.jpg')
         : band >= 1.0 ? (window.memeSrc || String)('img/listening_readingbelow30%25.jpg')
         :                (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');
}

function goToReview() {
    const r = state.reviewResult;
    if (!r) return;
    // Shareable review URL (mirrors reading.html?review=). Don't stack a
    // duplicate entry when we're already on this attempt's ?review= URL
    // (i.e. arrived via a deep link, which replaceState'd it already).
    if (r.attemptId && new URLSearchParams(location.search).get('review') !== String(r.attemptId)) {
        hPush({ screen: 'review', reviewId: r.attemptId }, '', `?review=${r.attemptId}`);
    }
    state.isReview = true;
    state.partIdx = 0;
    for (const k in partHlCacheRv) delete partHlCacheRv[k];

    // Restore highlights made while taking this exam (and in earlier
    // visits to this review) — the server copy (r.highlights) or this
    // browser's, whichever is newer (see _saveListeningHighlightsToStorage).
    const savedHl = window.HighlightStore.choose('listening', r.attemptId,
        window.HighlightStore.readLocal(_lHlStorageKey(r.attemptId)), r.highlights);
    _pendingHl = { ...(savedHl?.parts || {}) };

    document.getElementById('review-title').textContent = r.testName;
    document.getElementById('review-band-badge').textContent = `Band Score: ${r.bandScore.toFixed(1)}`;
    window.setTimeBadge?.('review-time-badge', r.timeTaken);
    const reviewImgEl = document.getElementById('review-result-img');
    if (reviewImgEl) reviewImgEl.style.display = 'none';
    // Big meme under the questions (was a 34px thumb in the topbar).
    const reviewMemeEl = document.getElementById('review-result-meme');
    const reviewMemeImg = document.getElementById('review-result-meme-img');
    if (reviewMemeEl && reviewMemeImg) { reviewMemeImg.src = resultImgSrcForBand(r.bandScore || 0); reviewMemeEl.style.display = ''; }
    state.audioPartIdx = null;
    _partAudioPos = {};
    if (_hasPartAudio(true)) {
        audio.src = '';
        _loadPartAudio(0, true);
    } else {
        audio.src = r.audioUrl || '';
        audio.load();
        audio.currentTime = 0;
    }
    const firstSection = (r.sections || [])[0];
    renderTranscript(firstSection?.transcript || '');
    buildPartTabs('part-tabs-rv', true);
    renderReviewPartQuestions(0);
    _applyPendingHl(0, document.getElementById('transcript-body'), document.getElementById('review-questions-inner'));
    renderQNav('q-nav-grid-rv', true);
    setupDictionaryDouble('transcript-body', 'listening', _ltDictGate);
    setupDictionaryDouble('review-questions-inner', 'listening', _ltDictGate);
    _syncReviewTranscript(0);
    // Auto-enable Dict lookup on entering review — the transcript's
    // own hint text ("Double-click để tra từ") promises this works
    // immediately, and leaving Highlight mode's crosshair cursor
    // dangling here would be the actual leftover-state problem, not
    // Dict (which has no such visual side effect to clean up).
    setTool('dict', true);
    showScreen('review');

    // Built from r.sections (not the flatter r.questions) so each
    // question carries its group's tableConfig/noteConfig/
    // summaryConfig/etc. — needed for findTemplateContext to find
    // the real gap-fill sentence, see _ltGetAllQs.
    const _reviewAllQs = (r.sections || []).flatMap(_ltGetAllQs);
    _mountInlineReviews('listening', r.attemptId, _reviewAllQs);
}

// Shown atop the review question list when the server withheld the
// answer key (correctAnswer + explanation) — account no longer has
// full access. Scores / band / right-wrong are still shown.
function _ltReviewLockedNotice() {
    return `<div class="review-locked-notice" style="background:#fef3c7;border:1px solid #fcd34d;color:#92400e;border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:13px;line-height:1.5">
                🔒 Bản dùng thử / Premium đã hết hạn — bạn vẫn xem được kết quả và câu đúng/sai, nhưng <strong>đáp án đúng và giải thích chi tiết</strong> chỉ dành cho tài khoản Premium.
            </div>`;
}

function renderReviewPartQuestions(partIdx) {
    const r = state.reviewResult;
    if (!r) return;
    const section = getSortedSections(true)[partIdx];
    if (!section) return;

    const reviewMap = {};
    (r.questions || []).forEach(q => { reviewMap[q.questionNumber] = q; });

    let html = (state.reviewAnswerKeyWithheld ? _ltReviewLockedNotice() : '') + `
                <div class="section-header-card">
                    <div class="section-part-label">Part ${section.partNumber}</div>
                    <div class="section-title-text">${escHtml(section.title)}</div>
                    ${section.description ? `<div class="section-desc">${escHtml(section.description)}</div>` : ''}
                    <div class="section-range">Câu ${section.questionRange?.start ?? ''}–${section.questionRange?.end ?? ''}</div>
                </div>`;

    (section.questionGroups || []).forEach((group, gi) => {
        const groupWithReview = {
            ...group,
            questions: group.questions.map(q => { const r = reviewMap[q.questionNumber]; return r ? { ...q, ...r } : q; })
        };
        html += renderQuestionGroup(groupWithReview, gi, true);
    });

    document.getElementById('review-questions-inner').innerHTML = html;
}

// Review transcript follows the audio — the sentence being spoken is
// highlighted (js/shared/transcript-sync.js). Timing is per part, in the
// timeline of whatever audio that part plays (the test's, or its own đề lẻ
// audio on a partial attempt); the server sends '' when it has none.
function _syncReviewTranscript(idx) {
    const section = getSortedSections(true)[idx];
    window.TranscriptSync?.attach({
        container: document.getElementById('transcript-body'), audio,
        text: section?.transcript || '', timing: section?.transcriptTiming || '',
    });
}

function renderTranscript(transcript) {
    const tb = document.getElementById('transcript-body');
    if (!transcript) { tb.innerHTML = '<p class="ls-transcript-empty">Chưa có transcript.</p>'; return; }
    tb.innerHTML = transcript.split('\n').map(line =>
        line.trim() ? `<p style="margin-bottom:8px">${line}</p>` : '<br>'
    ).join('');
}

// ══════════════════════════════════════════════
// INPUT RENDERERS
// ══════════════════════════════════════════════
function renderRadioOpts(num, opts, ua, ca, isReview) {
    const LETTERS = ['A', 'B', 'C', 'D', 'E'];
    // Chuẩn hoá: so sánh chỉ bằng chữ cái (A/B/C/D), bỏ qua text đầy đủ
    const uaNorm = (ua || '').trim().toUpperCase();
    const caNorm = (ca || '').trim().toUpperCase();
    return `<div class="q-options">${opts.map((opt, idx) => {
        const letter = LETTERS[idx] || String.fromCharCode(65 + idx);
        // Strip a typed letter label ("A. text" / "A) text") — not a bare "A "/"a ", which is the article
        // ("a games room", "A plus" grade) and was being cut off
        const displayText = opt.replace(/^[A-E][.)]\s+/, '').trim() || opt;
        let cls = '';
        if (isReview) {
            if (letter === caNorm) cls = 'correct-ans';
            else if (letter === uaNorm && letter !== caNorm) cls = 'wrong-ans';
        } else {
            if (letter === uaNorm) cls = 'selected';
        }
        return `<div class="radio-opt ${cls}" data-qnum="${num}" data-value="${letter}" ${isReview ? '' : `onclick="pickRadio(${num}, '${letter}')"`}>
                    <span class="radio-dot"></span><label><strong>${letter}.</strong> ${escHtml(displayText)}</label>
                </div>`;
    }).join('')}</div>`;
}

function renderCheckboxOpts(num, opts, ua, ca, isReview, count) {
    let uaArr = [], caArr = [];
    try { uaArr = JSON.parse(ua || '[]'); } catch { }
    try { caArr = JSON.parse(ca || '[]'); } catch { }
    // Normalize to uppercase letters for comparison
    const normLetter = str => str ? str.trim().charAt(0).toUpperCase() : '';
    const caLetters = caArr.map(x => normLetter(x));
    const uaLetters = uaArr.map(x => normLetter(x));
    return `
                <div class="checkbox-hint">Chọn <strong>${count}</strong> đáp án đúng</div>
                <div class="checkbox-opts">${opts.map((opt, idx) => {
        const letter = String.fromCharCode(65 + idx);
        let cls = '';
        if (isReview) {
            if (caLetters.includes(letter)) cls = 'correct-ans';
            else if (uaLetters.includes(letter) && !caLetters.includes(letter)) cls = 'wrong-ans';
        } else {
            if (uaLetters.includes(letter)) cls = 'selected';
        }
        return `<div class="checkbox-opt ${cls}" data-qnum="${num}" data-value="${letter}" data-count="${count}" ${isReview ? '' : `onclick="toggleCheckbox(${num}, '${letter}', ${count})"`}>
                        <span class="check-box"></span><label><strong>${letter}</strong> ${escHtml(opt.replace(/^[A-G][.)]\s+/, ''))}</label>
                    </div>`;
    }).join('')}</div>`;
}

function renderFillBlank(num, ua, ca, isReview) {
    if (isReview) {
        const alts = ca.split(/\s*\/\s*/).map(s => s.toLowerCase().trim()).filter(Boolean);
        const ok = alts.length > 0 && alts.some(a => a === ua.toLowerCase().trim());
        const cls = ok ? 'inline-correct' : ua ? 'inline-wrong' : 'inline-skip';
        return `<span class="inline-answer ${cls}" style="display:inline-block;min-width:80px;padding:4px 14px;border-radius:6px;font-size:14px;font-weight:600;margin:4px 0">${escHtml(ua || '–')}</span>`;
    }
    return `<input id="fi-${num}" class="fill-input" type="text"
                placeholder="Nhập câu trả lời..." value="${escAttr(ua)}" autocomplete="off"
                oninput="saveText(${num}, this.value)" />`;
}

// Blank marker in a typed-answer question's text: "_____", "…" or "[blank]".
const INLINE_BLANK_RE = /_{2,}|…|\[blank\]/i;

// Question text with the answer box spliced into its blank — same
// escape-then-splice order as renderInlineDrop below.
function renderInlineFill(num, questionText, ua, ok, isReview) {
    const boxHtml = isReview
        ? `<span class="inline-answer ${ok ? 'inline-correct' : ua ? 'inline-wrong' : 'inline-skip'}">${escHtml(ua || '–')}</span>`
        : `<input id="fi-${num}" class="fill-input-inline" type="text"
                    value="${escAttr(ua)}" placeholder="..." autocomplete="off"
                    oninput="saveText(${num}, this.value)" />`;
    return escHtml(questionText || '').replace(INLINE_BLANK_RE, boxHtml);
}

function renderInlineDrop(num, questionText, ua, ca, isReview) {
    // Same accepted-alternates split as renderFillBlank (ca can be
    // "colour/color") — without it, an answer the backend already
    // graded correct rendered wrong-drop here, visibly contradicting
    // the "✓ Đúng" shown by the standalone question block below it.
    const cls = isReview
        ? (ca.split(/\s*\/\s*/).map(s => s.toLowerCase().trim()).filter(Boolean).includes(ua.toLowerCase().trim())
            ? 'correct-drop' : ua ? 'wrong-drop' : 'skip-drop')
        : '';
    const dzHtml = `<div class="drop-zone ${ua ? 'filled' : ''} ${isReview ? cls : ''}" data-qnum="${num}"
                ${isReview ? '' : `ondragover="dzOver(event)" ondrop="dzDrop(event,${num})" onclick="dzClick(event,${num})"`}>
                ${ua ? `${escHtml(ua)}<span class="clear-drop" onclick="clearDz(event,${num})"><i class="fas fa-times"></i></span>` : '&nbsp;&nbsp;kéo vào&nbsp;&nbsp;'}
            </div>`;
    // Escape the surrounding admin-authored text first, then splice in
    // the (already-safe, self-built) drop-zone markup at the blank
    // marker — this must happen in that order so dzHtml's real tags
    // don't get escaped along with the text around them.
    const safeText = escHtml(questionText || '');
    const filled = safeText.replace(/_{2,}|\[blank\]/i, dzHtml);
    return `<div class="q-text" style="margin-top:-6px">${filled !== safeText ? filled : safeText + ' ' + dzHtml}</div>`;
}

function renderWordBankHtml(words, startNum) {
    return `<div style="margin-bottom:16px">
                <div class="word-bank-label">📦 Word Bank – kéo thả vào ô trống</div>
                <div class="word-bank" id="bank-${startNum}">
                    ${words.map(w => `<div class="word-chip" data-word="${escAttr(w)}" draggable="true">${escHtml(w)}</div>`).join('')}
                </div>
            </div>`;
}

// ══════════════════════════════════════════════
// ANSWER HANDLERS
// ══════════════════════════════════════════════
function pickRadio(qnum, value) {
    if (state._justHighlighted) return;
    state.answers[qnum] = value;
    document.getElementById(`qi-${qnum}`)?.querySelectorAll('.radio-opt')
        .forEach(o => o.classList.toggle('selected', o.dataset.value === value));
    updateQNav(); updateFooter(); saveExamToStorage();
}

function toggleCheckbox(qnum, value, maxCount) {
    if (state._justHighlighted) return;
    let arr = [];
    try { arr = JSON.parse(state.answers[qnum] || '[]'); } catch { }
    if (arr.includes(value)) { arr = arr.filter(v => v !== value); }
    else {
        if (arr.length >= maxCount) { toast(`Chỉ được chọn tối đa ${maxCount} đáp án`, 'info'); return; }
        arr.push(value);
    }
    arr.sort();
    state.answers[qnum] = JSON.stringify(arr);
    document.getElementById(`qi-${qnum}`)?.querySelectorAll('.checkbox-opt')
        .forEach(o => o.classList.toggle('selected', arr.includes(o.dataset.value)));
    updateQNav(); updateFooter(); saveExamToStorage();
}

// Toggle đáp án cho nhóm multi-answer-group (Choose TWO letters)
// firstNum: số câu đầu cluster, lastNum: số câu cuối
function toggleMultiAnswer(firstNum, letter, maxCount, lastNum) {
    let arr = [];
    try { arr = JSON.parse(state.answers[firstNum] || '[]'); } catch { }

    if (arr.includes(letter)) {
        arr = arr.filter(v => v !== letter);
    } else {
        if (arr.length >= maxCount) {
            toast(`Chỉ chọn tối đa ${maxCount} đáp án`, 'info');
            return;
        }
        arr.push(letter);
    }
    arr.sort();
    const val = JSON.stringify(arr);

    // Lưu cùng giá trị cho TẤT CẢ câu trong cluster
    for (let n = firstNum; n <= lastNum; n++) {
        state.answers[n] = val;
    }

    // Cập nhật UI
    document.querySelectorAll(`[data-cluster="${firstNum}"]`).forEach(o =>
        o.classList.toggle('selected', arr.includes(o.dataset.value))
    );
    updateQNav(); updateFooter(); saveExamToStorage();
}

function saveText(qnum, value) {
    state.answers[qnum] = value.trim();
    updateQNav(); updateFooter(); saveExamToStorage();
}

function restoreAnswer(q) {
    const num = q.questionNumber;
    const saved = state.answers[num];
    if (!saved) return;

    // Radio (multiple-choice)
    if (q.type === 'multiple-choice') {
        const container = document.getElementById(`qi-${num}`);
        if (container) {
            container.querySelectorAll('.radio-opt').forEach(o => {
                o.classList.toggle('selected', o.dataset.value === saved);
            });
        }
        return;
    }

    // Checkbox
    if (q.type === 'checkbox') {
        const container = document.getElementById(`qi-${num}`);
        if (container) {
            let arr = []; try { arr = JSON.parse(saved); } catch {}
            container.querySelectorAll('.checkbox-opt').forEach(o => {
                o.classList.toggle('selected', arr.includes(o.dataset.value));
            });
        }
        return;
    }

    if (['sentence-completion', 'matching'].includes(q.type)) {
        const dz = document.querySelector(`.drop-zone[data-qnum="${num}"]`);
        if (dz) { dz.classList.add('filled'); dz.innerHTML = `${escHtml(saved)}<span class="clear-drop" onclick="clearDz(event,${num})"><i class="fas fa-times"></i></span>`; }
    } else if (['fill-blank', 'map-labelling', 'matching-info'].includes(q.type)) {
        const inp = document.getElementById(`fi-${num}`);
        if (inp) inp.value = saved;
    }
    // matching-options / sentence-endings drop zones
    const moDz = document.querySelector(`.rq-mo-drop[data-qnum="${num}"]`);
    if (moDz) {
        const groupId = moDz.dataset.groupid;
        _ltRefreshMOZone(num, groupId);
        _ltRefreshGroupChips(groupId);
    }
    // summary-completion drop zones
    const scDz = document.querySelector(`.sc-drop[data-qnum="${num}"]`);
    if (scDz) {
        const groupId = scDz.dataset.groupid;
        _ltRefreshSCZone(num, groupId);
        _ltRefreshGroupChips(groupId);
    }
}

// ══════════════════════════════════════════════
// DRAG & DROP – matching-options / summary
// ══════════════════════════════════════════════
let _ltDragVal = '';
function ltDragStart(e, val) { _ltDragVal = val; e.dataTransfer.effectAllowed = 'copy'; }

function _ltRefreshGroupChips(groupId) {
    const usedVals = new Set();
    // Gom tất cả drop-zones của group (rq-mo-drop + sc-drop + drop-zone cũ)
    document.querySelectorAll(`.rq-mo-drop[data-groupid="${groupId}"],.sc-drop[data-groupid="${groupId}"],.drop-zone[data-groupid="${groupId}"]`).forEach(dz => {
        const ans = state.answers[parseInt(dz.dataset.qnum)];
        if (ans) usedVals.add(ans);
    });
    // Cập nhật matching option rows (mo-opt-row) và summary chips (drag-chip)
    document.querySelectorAll(`[data-groupid="${groupId}"].mo-opt-row,[data-groupid="${groupId}"].drag-chip`).forEach(el => {
        const isUsed = el.dataset.reuse === '1' ? false : usedVals.has(el.dataset.value);
        el.classList.toggle('mo-opt-used', isUsed);
        el.classList.toggle('used', isUsed);
    });
}

function ltDropMO(e, qNum, groupId) {
    e.preventDefault();
    const val = _ltDragVal || e.dataTransfer.getData('text');
    if (!val) return;
    state.answers[qNum] = val;
    _ltRefreshMOZone(qNum, groupId);
    _ltRefreshGroupChips(groupId);
    updateQNav(); updateFooter(); saveExamToStorage();
}
function ltClickMOChip(letter, groupId) {
    const optRow = document.querySelector(`.mo-opt-row[data-groupid="${groupId}"][data-value="${letter}"]`);
    if (optRow && optRow.dataset.reuse === '0' && optRow.classList.contains('mo-opt-used')) return;
    const emptyDz = document.querySelector(`.rq-mo-drop[data-groupid="${groupId}"]:not(.filled)`);
    if (!emptyDz) return;
    const qNum = parseInt(emptyDz.dataset.qnum);
    state.answers[qNum] = letter;
    _ltRefreshMOZone(qNum, groupId);
    _ltRefreshGroupChips(groupId);
    updateQNav(); updateFooter(); saveExamToStorage();
}
function _ltRefreshMOZone(qNum, groupId) {
    const dz = document.querySelector(`.rq-mo-drop[data-qnum="${qNum}"]`);
    if (!dz) return;
    const letter = state.answers[qNum] || '';
    if (!letter) {
        dz.classList.remove('filled');
        dz.innerHTML = `<span class="mo-ans-placeholder">?</span>`;
        return;
    }
    dz.classList.add('filled');
    dz.innerHTML = `<span class="mo-ans-letter">${escHtml(letter)}</span><span class="clear-drop" onclick="event.stopPropagation();ltClearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>`;
}

function ltDropSC(e, qNum, groupId) {
    e.preventDefault();
    const val = _ltDragVal || e.dataTransfer.getData('text');
    if (!val) return;
    state.answers[qNum] = val;
    _ltRefreshSCZone(qNum, groupId);
    _ltRefreshGroupChips(groupId);
    updateQNav(); updateFooter(); saveExamToStorage();
}
function ltClickSCChip(word, groupId) {
    const chips = document.querySelectorAll(`.sc-chip[data-groupid="${groupId}"]`);
    const matchingChip = Array.from(chips).find(c => c.dataset.value === word);
    if (matchingChip && matchingChip.dataset.reuse === '0' && matchingChip.classList.contains('used')) return;
    const emptyDz = document.querySelector(`.sc-drop[data-groupid="${groupId}"]:not(.filled)`);
    if (!emptyDz) return;
    const qNum = parseInt(emptyDz.dataset.qnum);
    state.answers[qNum] = word;
    _ltRefreshSCZone(qNum, groupId);
    _ltRefreshGroupChips(groupId);
    updateQNav(); updateFooter(); saveExamToStorage();
}
function _ltRefreshSCZone(qNum, groupId) {
    const dz = document.querySelector(`.sc-drop[data-qnum="${qNum}"]`);
    if (!dz) return;
    const word = state.answers[qNum] || '';
    if (!word) {
        dz.classList.remove('filled', 'dragover');
        dz.textContent = 'Thả vào';
        return;
    }
    dz.classList.add('filled');
    dz.innerHTML = `${escHtml(word)}<span class="clear-drop" onclick="ltClearDragDrop(${qNum},'${groupId}')"><i class="fas fa-times"></i></span>`;
}

function ltClearDragDrop(qNum, groupId) {
    delete state.answers[qNum];
    const dz = document.querySelector(`.rq-mo-drop[data-qnum="${qNum}"],.sc-drop[data-qnum="${qNum}"],.drop-zone[data-qnum="${qNum}"]`);
    if (dz) {
        dz.classList.remove('filled');
        dz.innerHTML = dz.classList.contains('sc-drop') ? 'Thả vào' : '<span class="mo-ans-placeholder">?</span>';
    }
    _ltRefreshGroupChips(groupId);
    updateQNav(); updateFooter(); saveExamToStorage();
}

// ══════════════════════════════════════════════
// DRAG & DROP – word bank (sentence-completion/matching)
// ══════════════════════════════════════════════
function setupDragDrop(container) {
    container.querySelectorAll('.word-chip:not(.used)').forEach(chip => {
        chip.addEventListener('dragstart', e => { state.dragItem = chip.dataset.word; chip.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
        chip.addEventListener('dragend', () => chip.classList.remove('dragging'));
    });
}

function dzOver(e) { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }

function dzDrop(e, qnum) {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-over');
    const word = state.dragItem || e.dataTransfer.getData('text');
    if (word) placeAnswer(qnum, word);
}

function dzClick(e, qnum) {
    if (e.target.classList.contains('clear-drop')) return;
    const section = (state.currentTest?.sections || [])[state.partIdx];
    let wordBank = [];
    for (const g of (section?.questionGroups || [])) {
        const q = g.questions.find(q => q.questionNumber === qnum);
        if (q?.wordBank?.length) { wordBank = q.wordBank; break; }
    }
    if (!wordBank.length) return;
    const existing = document.getElementById('word-picker');
    if (existing) existing.remove();
    const rect = e.currentTarget.getBoundingClientRect();
    const picker = document.createElement('div');
    picker.id = 'word-picker';
    Object.assign(picker.style, {
        position: 'fixed', top: (rect.bottom + 6) + 'px', left: rect.left + 'px',
        background: '#fff', border: '1px solid #e5e7eb', borderRadius: '12px',
        padding: '12px', boxShadow: '0 8px 24px rgba(0,0,0,.15)', zIndex: '500',
        display: 'flex', flexWrap: 'wrap', gap: '8px', maxWidth: '300px'
    });
    const usedElsewhere = new Set(
        Object.entries(state.answers)
            .filter(([k]) => Number(k) !== qnum)
            .map(([, v]) => v)
    );
    wordBank.filter(w => !usedElsewhere.has(w)).forEach(w => {
        const chip = document.createElement('div');
        chip.className = 'word-chip'; chip.textContent = w;
        chip.onclick = () => { placeAnswer(qnum, w); picker.remove(); };
        picker.appendChild(chip);
    });
    (document.fullscreenElement || document.body).appendChild(picker);
    setTimeout(() => document.addEventListener('click', function closeP(ev) {
        if (!picker.contains(ev.target)) { picker.remove(); document.removeEventListener('click', closeP); }
    }), 0);
}

function updateDropZone(qnum) {
    const dz = document.querySelector(`.drop-zone[data-qnum="${qnum}"]`);
    if (!dz) { renderPartQuestions(state.partIdx); return; }
    const ua = state.answers[qnum] || '';
    if (ua) {
        dz.classList.add('filled');
        dz.innerHTML = `${escHtml(ua)}<span class="clear-drop" onclick="clearDz(event,${qnum})"><i class="fas fa-times"></i></span>`;
    } else {
        dz.classList.remove('filled');
        dz.innerHTML = '&nbsp;&nbsp;kéo vào&nbsp;&nbsp;';
    }
}

function clearDz(e, qnum) {
    e.stopPropagation();
    delete state.answers[qnum];
    saveExamToStorage();
    updateDropZone(qnum);
    refreshWordChips();
    updateQNav(); updateFooter();
}

function placeAnswer(qnum, word) {
    state.answers[qnum] = word;
    updateDropZone(qnum);
    refreshWordChips();
    updateQNav(); state.dragItem = null; updateFooter(); saveExamToStorage();
}

function refreshWordChips() {
    const used = new Set(Object.values(state.answers));
    document.querySelectorAll('.word-chip[data-word]').forEach(c => {
        c.classList.toggle('used', used.has(c.dataset.word));
    });
}

// ══════════════════════════════════════════════
// Q NAV
// ══════════════════════════════════════════════
function getAllQuestions(isReview) {
    if (isReview) return state.reviewResult?.questions || [];
    return getSortedSections(false)
        .flatMap(s => (s.questionGroups || []).flatMap(g => g.questions))
        .sort((a, b) => a.questionNumber - b.questionNumber);
}

function renderQNav(gridId, isReview) {
    const grid = document.getElementById(gridId);
    if (!grid) return;
    const sections = getSortedSections(isReview);
    const rvMap = {};
    if (isReview) (state.reviewResult?.questions || []).forEach(q => { rvMap[q.questionNumber] = q; });
    const parts = sections.map(s => {
        const qs = (s.questionGroups || []).flatMap(g => g.questions || [])
            .sort((a, b) => a.questionNumber - b.questionNumber);
        const btns = qs.map(q => {
            const num = q.questionNumber;
            let cls = '';
            if (isReview) { const r = rvMap[num]; cls = r?.isCorrect ? 'correct' : (r?.userAnswer ? 'wrong' : 'skipped'); }
            else cls = state.answers[num] ? 'answered' : '';
            return `<button class="q-nav-btn ${cls}" id="qnb-${num}" onclick="scrollToQ(${num})">${num}</button>`;
        }).join('');
        return `<span class="q-nav-section-label">S${s.partNumber}</span>${btns}`;
    });
    grid.innerHTML = parts.join('');
    if (!isReview && gridId === 'q-nav-grid') _mountCdFooterLs();
}

// Computer-delivered-IELTS footer for the exam screen (see
// js/shared/cd-footer.js). Its buttons use cdq-N ids so they never
// collide with the (hidden) sidebar grid's qnb-N buttons.
function _mountCdFooterLs() {
    const el = document.getElementById('cd-footer-ls');
    if (!el || !window.CDFooter) return;
    const sections = getSortedSections(false);
    window.CDFooter.mount(el, {
        parts: sections.map(s => ({
            label: `Part ${s.partNumber}`,
            questions: (s.questionGroups || []).flatMap(g => g.questions || [])
                .map(q => q.questionNumber).sort((a, b) => a - b),
        })),
        activePart: state.partIdx || 0,
        btnId: n => `cdq-${n}`,
        isAnswered: n => isAnswered(n),
        onJump: n => { scrollToQ(n); _markCurrentQuestionLs(n); },
        onSubmit: confirmSubmit,
    });
    if (!el._cdTracking) {
        el._cdTracking = true;
        const panel = document.getElementById('questions-panel');
        const onTouch = e => {
            const host = e.target.closest('[data-qnum], [id^="qi-"]');
            const n = host ? parseInt(host.dataset.qnum || host.id.slice(3), 10) : NaN;
            if (!n) return;
            window.CDFooter.setCurrent(n);
            _markCurrentQuestionLs(n);
        };
        panel?.addEventListener('focusin', onTouch);
        panel?.addEventListener('click', onTouch);
    }
}
function _markCurrentQuestionLs(n) {
    document.querySelectorAll('#questions-panel .cd-current').forEach(x => x.classList.remove('cd-current'));
    const el = document.getElementById(`qi-${n}`) || document.getElementById(`q${n}`);
    if (el) el.classList.add('cd-current');
}
// Part bar text, with the section's name: "Part 2: Oceanic Island Travelling".
// The bar is the only place it shows in the exam layout, and Part 2/3 sheets
// (multiple choice, matching) have no heading of their own. Placeholder
// titles like "Cam 20 - Test 1 – Part 2" are left off. Also used by
// listening-practice.js.
function lsPartBarTitle(section, partNum) {
    const name = String((section && section.title) || '').trim();
    const placeholder = !name || /(^|\s)part\s*\d+\s*$/i.test(name);
    return `Part ${partNum}` + (placeholder ? '' : `: ${name}`);
}

function _renderCdPartHeaderLs(idx) {
    const s = getSortedSections(false)[idx];
    const t = document.getElementById('cd-part-title-ls');
    const sub = document.getElementById('cd-part-sub-ls');
    if (!s || !t || !sub) return;
    t.textContent = lsPartBarTitle(s, s.partNumber);
    const r = s.questionRange || {};
    sub.textContent = (r.start && r.end)
        ? `Listen and answer questions ${r.start}–${r.end}`
        : 'Listen and answer the questions';
}

function isAnswered(qnum) {
    const val = state.answers[qnum];
    if (val) {
        try { const arr = JSON.parse(val); return Array.isArray(arr) ? arr.length > 0 : !!val; } catch { }
        return !!val;
    }
    // Multi-answer-group: câu 2..N không có key riêng, answer lưu ở firstNum của cluster
    // Tìm cluster element chứa câu này
    const clusterEl = [...document.querySelectorAll('[data-cluster-start]')].find(el => {
        const s = parseInt(el.dataset.clusterStart);
        const e = parseInt(el.dataset.clusterEnd);
        return qnum >= s && qnum <= e;
    });
    if (clusterEl) {
        const firstNum = parseInt(clusterEl.dataset.clusterStart);
        const clusterVal = state.answers[firstNum];
        if (clusterVal) {
            try { const arr = JSON.parse(clusterVal); return Array.isArray(arr) ? arr.length > 0 : !!clusterVal; } catch { }
            return !!clusterVal;
        }
    }
    return false;
}

function updateQNav() {
    getAllQuestions(false).forEach(q => {
        const btn = document.getElementById(`qnb-${q.questionNumber}`);
        if (!btn) return;
        let answered = isAnswered(q.questionNumber);
        // Với multi-answer-group: câu có thể được lưu ở firstNum của cluster
        // isAnswered đã handle qua state.answers[num]
        btn.className = `q-nav-btn ${answered ? 'answered' : ''}`;
    });
    if (window.CDFooter && window.CDFooter.isMounted()) window.CDFooter.refresh();
}

function scrollToQ(num) {
    // Nếu câu thuộc part khác → switch part trước
    const sections = getSortedSections(state.isReview);
    let partIdx = sections.findIndex(s =>
        s.questionRange && num >= s.questionRange.start && num <= s.questionRange.end
    );
    if (partIdx < 0) {
        // questionRange missing/stale on this section (known to happen —
        // see b2affd66) silently broke jump-to-question across parts:
        // findIndex above returned -1, needSwitch stayed false, and
        // switchPart() was never called, leaving whichever part was
        // already on screen "stuck". Fall back to scanning each
        // section's actual authored question numbers instead of
        // trusting the range metadata (same approach reading-v2.js
        // already uses via getAllQuestionsFromPassage).
        partIdx = sections.findIndex(s =>
            (s.questionGroups || []).some(g => (g.questions || []).some(q => q.questionNumber === num))
        );
    }
    const needSwitch = partIdx >= 0 && partIdx !== state.partIdx;
    if (needSwitch) {
        switchPart(partIdx, state.isReview);
    }
    // Dùng requestAnimationFrame để chờ DOM render xong sau switchPart
    const doScroll = () => {
        // 1. Standalone question (matching, plain, map, mo-q-row)
        let el = document.getElementById(`qi-${num}`);
        if (!el && state.isReview) {
            // 2a. Review inline: note-form / bullet / table / summary inline answer
            const rv = document.getElementById(`rv-q${num}`);
            if (rv) el = rv.closest('.note-line, .bullet-item, td, .rq-summary-text') || rv;
        }
        if (!el) {
            // 2b. Exam inline fill-blank: note-form / bullet / table
            const fi = document.getElementById(`fi-${num}`);
            if (fi) {
                el = fi.closest('.note-line, .bullet-item, td') ||
                    fi.closest('.group-note-form, .group-bullet-list, .group-table-wrap') || fi;
            }
        }
        if (!el) {
            // 2c. Exam inline wrap (q${num} id added by resolvePlaceholders)
            el = document.getElementById(`q${num}`);
        }
        if (!el) {
            // 3. Multi-answer cluster
            document.querySelectorAll('[data-cluster-start]').forEach(c => {
                const s = parseInt(c.dataset.clusterStart);
                const e = parseInt(c.dataset.clusterEnd);
                if (num >= s && num <= e) el = c;
            });
        }
        if (!el) return;
        // Scroll element vào view
        const panelId = state.isReview ? 'review-questions-panel' : 'questions-panel';
        const panel = document.getElementById(panelId);
        if (panel) {
            const panelRect = panel.getBoundingClientRect();
            const elRect = el.getBoundingClientRect();
            // Tính offset: 16px margin từ top của panel (trừ sticky nav trong review)
            const stickyBar = panel.querySelector('.review-qnav-bar');
            const stickyH = stickyBar ? stickyBar.offsetHeight + 8 : 16;
            panel.scrollTop += (elRect.top - panelRect.top) - stickyH;
        } else {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        // Flash highlight để người dùng dễ nhận ra câu vừa nhảy tới
        el.classList.remove('q-scroll-flash');
        void el.offsetWidth; // reflow để reset animation
        el.classList.add('q-scroll-flash');
        setTimeout(() => el.classList.remove('q-scroll-flash'), 950);
    };
    if (needSwitch) {
        // Double rAF: chờ render 2 frame sau khi switch
        requestAnimationFrame(() => requestAnimationFrame(doScroll));
    } else {
        requestAnimationFrame(doScroll);
    }
}

function updateFooter() {
    const allQs = getAllQuestions(false);
    const total = allQs.length;
    const answered = allQs.filter(q => isAnswered(q.questionNumber)).length;
    document.getElementById('footer-answered').textContent = answered;
    document.getElementById('footer-total').textContent = total;
    document.getElementById('modal-answered').textContent = answered;
    document.getElementById('modal-total').textContent = total;
    const unanswered = total - answered;
    document.getElementById('modal-warning').innerHTML = unanswered > 0 ? `<i class="fas fa-exclamation-triangle"></i> Còn ${unanswered} câu chưa trả lời.` : '';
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
}

// ══════════════════════════════════════════════
// SUBMIT
// ══════════════════════════════════════════════
function confirmSubmit() { updateFooter(); openModal('modal-submit'); }

// "Check your answers" window after the audio finishes, then a
// forced auto-submit — mirrors reading-v2.js's time's-up auto-submit
// for the 60-minute Reading clock. Every exam mode gets the real
// computer-delivered IELTS window of 2 minutes — Full Mock Test and Test
// Simulation (full test and "lẻ" part) alike (Simulation was 30 s until
// 2026-12-05); Practice has no timer. A manual submit at any point short-circuits straight to
// submitExam()/submitLTPractice(), which clear this timer themselves.
const LISTENING_REVIEW_SECONDS = 2 * 60;
const SIMULATION_REVIEW_SECONDS = LISTENING_REVIEW_SECONDS;
let _reviewTimer = null;

function _startListeningReviewCountdown(seconds, onTimeUp) {
    if (_reviewTimer) return;
    // Counted down to a fixed end time — a tab in the background or a
    // locked phone gets few or no ticks, and counting ticks stretched the
    // 2 minutes for as long as the student stayed away.
    const end = Date.now() + seconds * 1000;
    _renderReviewBanner(seconds);
    _reviewTimer = setInterval(() => {
        const secondsLeft = Math.ceil((end - Date.now()) / 1000);
        if (secondsLeft <= 0) {
            _cancelListeningReviewCountdown();
            onTimeUp();
        } else {
            _renderReviewBanner(secondsLeft);
        }
    }, 1000);
}

function _cancelListeningReviewCountdown() {
    if (_reviewTimer) { clearInterval(_reviewTimer); _reviewTimer = null; }
    _hideReviewBanner();
}

function _renderReviewBanner(secondsLeft) {
    let el = document.getElementById('listening-review-banner');
    if (!el) {
        el = document.createElement('div');
        el.id = 'listening-review-banner';
        el.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483600;'
            + 'background:#111827;color:#fff;font:700 13px/1.35 inherit;padding:10px 16px;border-radius:10px;'
            + 'box-shadow:0 6px 20px rgba(0,0,0,.3);max-width:90vw;text-align:center;pointer-events:none';
        (document.fullscreenElement || document.body).appendChild(el);
    }
    const m = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
    const s = String(secondsLeft % 60).padStart(2, '0');
    el.innerHTML = `<i class="fas fa-clock"></i> Audio đã kết thúc — kiểm tra lại đáp án, tự nộp bài sau ${m}:${s}`;
    el.style.background = secondsLeft <= 10 ? '#b91c1c' : '#111827';
}

function _hideReviewBanner() {
    const el = document.getElementById('listening-review-banner');
    if (el) el.remove();
}

// Full mock test only: the student clicked through the waiting
// screen shown after Listening was graded — start Reading now.
function continueToReadingFromMock() {
    window.onbeforeunload = null;
    location.href = window.MockTest.pageUrl('reading', window.MockTest.params().mockId);
}

// Shared by submitExam()'s success path and its timeout-retry recovery
// path (fetches the same shape from GET /listening/history/:attemptId
// when a resubmit is correctly rejected because the exam was actually
// already saved server-side).
function _renderExamResult(r, answerKeyWithheld) {
    state.reviewResult = r;
    state.reviewAnswerKeyWithheld = !!answerKeyWithheld;
    state.submitted = true;
    // refresh test list để cập nhật trạng thái đã làm — bỏ qua ở
    // mock mode vì sắp điều hướng sang trang kỹ năng kế tiếp ngay.
    if (!_mockMode) {
        _testListCache = null; dropPrefetched(TESTS_PATH); // force a fresh fetch so the new "done" status isn't stale
        loadTestList();
    }
    document.getElementById('result-band').textContent = r.bandScore.toFixed(1);
    document.getElementById('result-total').textContent = `${r.correctCount}/${r.totalQuestions || 40} câu đúng`
        + (r.parts && r.parts.length ? ` · Section ${r.parts.join(', ')} (band quy đổi theo 40 câu)` : '');
    document.getElementById('r-correct').textContent = r.correctCount;
    document.getElementById('r-wrong').textContent = r.wrongCount;
    document.getElementById('r-skip').textContent = r.skippedCount;

    const band = r.bandScore || 0;

    // Result image (full listening test only — section practice uses inline ls-result-bar)
    const imgEl = document.getElementById('result-img');
    if (imgEl) { imgEl.src = resultImgSrcForBand(band); imgEl.style.display = ''; }

    // Message (funny/sarcastic for very low scores)
    const isLow = band < 5.0;
    const resultEmojiEl = document.getElementById('result-emoji');
    resultEmojiEl.textContent = band >= 7 ? '🎉' : band >= 5.5 ? '💪' : '📚';
    if (isLow) {
        const funnyMsgs = [
            'Hmm, hôm nay tai không muốn làm việc à? 😅 Nghe lại nhiều lần, tốc độ sẽ quen thôi!',
            'Lần này nghe hơi... trật nhỉ 🎧 Luyện shadowing mỗi ngày, tuần sau sẽ khác liền!',
            'Band này thấp hơn cả giọng hát của mình 🎤 Nhưng không sao, cứ luyện là lên!',
        ];
        document.getElementById('result-msg').textContent = funnyMsgs[Math.floor(Math.random() * funnyMsgs.length)];
    } else {
        document.getElementById('result-msg').textContent = getBandMsg(r.bandScore);
    }
    // Lulu reads the message out (js/shared/playful.js); emoji + plain
    // paragraph above stay as the fallback without the mascot.
    const resultMsgEl = document.getElementById('result-msg');
    if (window.Mascot && window.Mascot.react) {
        window.Mascot.react(resultEmojiEl, { band, text: resultMsgEl.textContent, stacked: true });
        resultMsgEl.hidden = true;
    } else {
        resultMsgEl.hidden = false;
    }
    // Practice mode (full test or chosen sections): skip the result screen
    // and open the review straight away — the review header carries the
    // band + result image.
    // Test Simulation keeps the exam-like result screen first.
    const directReview = !_mockMode && state.mode === 'practice';
    if (!directReview) showScreen('result');

    // Full mock test: don't auto-navigate to Reading — record this
    // sub-attempt in the background (advanceWithoutNav still runs
    // stopProctor() + the same 401/retry/pending-recovery handling
    // as advance(), it just doesn't self-navigate on success) and
    // show a waiting screen so Reading's own 60-minute clock only
    // starts once the student clicks through on their own terms.
    if (_mockMode && window.MockTest && window.MockTest.active()) {
        window.MockTest.advanceWithoutNav('listening', state.attemptId);
        const ov = document.getElementById('listening-done-overlay');
        // Out of the (now hidden) exam screen — but inside the app's root, where
        // its React click handler is listened for (not <body> as on the old page).
        if (ov) { ov.classList.remove('hidden'); (document.fullscreenElement || document.querySelector('.ls-page') || document.body).appendChild(ov); }
        return;
    }

    if (directReview) goToReview();

    if (window.showPostSubmitReminder) window.showPostSubmitReminder({ skill: 'listening', onReview: _ltOpenReviewOrJump });

    // Priority 2C — only fires for a session launched via the
    // Today's Learning popup's "Start" button; normal practice is
    // unaffected (see learning-popups.js's markStart/consumeStart).
    if (window.EWSLearning && window.EWSLearning.consumeStart('listening')) {
        window.EWSLearning.showReviewPopup('listening', {
            emoji: band >= 6.5 ? '🎉' : '📊',
            scoreLabel: `${r.correctCount}/${r.totalQuestions || 40} câu đúng`,
            subLabel: r.bandScore != null ? `Band ${r.bandScore.toFixed(1)}` : '',
            nextAction: r.wrongCount > 0 ? 'Nghe lại các câu sai và xem transcript.' : 'Kết quả tốt — giữ vững nhé!',
            onReview: _ltOpenReviewOrJump,
        });
    }
}

// "Xem lại" buttons on the post-submit popups: open the review, or — when
// it is already showing (Practice mode lands there directly) — jump to
// the first question answered wrong or skipped.
function _ltOpenReviewOrJump() {
    const r = state.reviewResult;
    const onReview = state.isReview && !!document.getElementById('screen-review')?.classList.contains('active');
    if (!onReview || !r) { goToReview(); return; }
    const firstWrong = (r.sections || []).flatMap(_ltGetAllQs)
        .filter(q => !q.isCorrect)
        .sort((a, b) => a.questionNumber - b.questionNumber)[0];
    if (firstWrong) scrollToQ(firstWrong.questionNumber);
}

async function submitExam() {
    closeModal('modal-submit');
    if (state.submitted) return;
    state.submitted = true;
    // BUG FIX: used to clearExamStorage() right here, before the submit
    // even reached the server. If that request then failed (network
    // blip, a 401 mid-exam forcing a re-login, a timeout) the local
    // backup was ALREADY gone — the student lost every answer and had
    // to redo the whole test (reported 2026-09). Now mirrors
    // js/reading-v2.js's submitExam(): only cleared once success (or
    // the timeout-recovery path below) is confirmed. window.onbeforeunload
    // also stays armed until then, so a stray reload still warns first.
    clearInterval(_asoTimer);
    _cancelListeningReviewCountdown();
    audio.pause();
    audio.src = '';
    if (state.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
    window.HighlightStore?.flush(); // don't leave the last highlights waiting on the debounce

    // Show loading overlay (works in both normal and fullscreen mode)
    let overlay = document.getElementById('submit-loading-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'submit-loading-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;';
        overlay.innerHTML = '<div style="width:52px;height:52px;border:5px solid rgba(255,255,255,.3);border-top-color:#fff;border-radius:50%;animation:submitSpin .8s linear infinite"></div><p style="color:#fff;font-size:16px;font-weight:600;margin:0;text-shadow:0 1px 4px rgba(0,0,0,.4)">Đang nộp bài, vui lòng chờ…</p>';
        if (!document.getElementById('submit-spin-style')) {
            const s = document.createElement('style');
            s.id = 'submit-spin-style';
            s.textContent = '@keyframes submitSpin{to{transform:rotate(360deg)}}';
            document.head.appendChild(s);
        }
        document.body.appendChild(overlay);
    }
    // Nếu đang ở fullscreen, chuyển overlay vào fullscreen element
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl && !fsEl.contains(overlay)) {
        fsEl.appendChild(overlay);
        overlay.style.position = 'absolute';
    }
    overlay.style.display = 'flex';

    const controller = new AbortController();
    const submitTimeout = setTimeout(() => controller.abort(), 30000);
    try {
        const res = await fetch(`${API}/listening/tests/${state.currentTestId}/submit`, {
            method: 'POST', headers: authH(),
            body: JSON.stringify({ answers: state.answers, startTime: state.startTime, attemptId: state.attemptId }),
            signal: controller.signal
        });
        clearTimeout(submitTimeout);
        // skipAuthRedirect: a 401 here (session expired mid-exam) must
        // NOT let ApiClient hard-redirect to login right now — see the
        // 401 branch in the catch block below for why.
        const data = await safeJson(res, { skipAuthRedirect: true });
        if (!data.success) throw new Error(data.message);
        clearExamStorage(); // confirmed saved server-side — safe to drop the local backup now
        overlay.style.display = 'none';
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
        if (window.showBadgeUnlocked && data.result?.newlyUnlocked?.length) window.showBadgeUnlocked(data.result.newlyUnlocked);
        _renderExamResult(data.result);
    } catch (err) {
        clearTimeout(submitTimeout);
        // A slow/timed-out request can still succeed server-side after the
        // client gives up waiting (see backend/services/listeningService.js's
        // submitTest — attemptId no longer matches an in-progress row once
        // it's completed, so a naive retry used to silently create a
        // duplicate attempt; it now correctly 404s instead). Recover the
        // REAL already-graded result from history rather than just
        // showing "submission failed" when the exam was actually saved.
        if (state.attemptId) {
            try {
                const rres = await fetch(`${API}/listening/history/${state.attemptId}`, { headers: authH() });
                // Same skipAuthRedirect as the submit call above — an
                // expired token 401s this recovery check too.
                const rdata = await safeJson(rres, { skipAuthRedirect: true });
                if (rdata.success && rdata.result) {
                    clearExamStorage(); // it really was saved — safe to drop the local backup now
                    overlay.style.display = 'none';
                    toast('Bài thi đã được nộp trước đó — đang hiện kết quả.', 'info');
                    _renderExamResult(rdata.result, rdata.answerKeyWithheld);
                    return;
                }
            } catch { /* fall through to the generic error below */ }
        }
        overlay.style.display = 'none';

        // BUG FIX (reported 2026-09-11): a 401 here means the session
        // expired mid-exam (Listening + Reading back-to-back in a mock
        // sitting can outlast the token). Before the skipAuthRedirect
        // change above, safeJson()'s ApiClient.handleResponse would
        // immediately window.location.href to login — while, in mock
        // mode, js/shared/mock-test.js's proctor beforeunload listener
        // was STILL ARMED (stopProctor() only ever runs after a
        // successful submit reaches MockTest.advance(), which a failed
        // submit never reaches). That forced navigation tripped the
        // proctor's own beforeunload handler, popping the browser's
        // native "Leave site? Changes may not be saved" dialog — and
        // AuthService.logout() had already wiped the token by then, so
        // the student was stuck: no way to submit, no clear reason why.
        // Now: disarm the proctor ourselves, explain plainly what
        // happened, and send them to log back in on THIS SAME page —
        // the local backup (never cleared) is still here waiting, so
        // checkResumeExam() offers it back and they can retry submit.
        if (err.status === 401) {
            if (window.MockTest && window.MockTest.stopProctor) window.MockTest.stopProctor();
            // Same fix as reading-v2.js's equivalent 401 branch — this file's
            // own Test Simulation engine (ExamProctor) is a SEPARATE proctor
            // from MockTest's; stopping only the latter left the former's
            // beforeunload listener armed through this exact forced redirect.
            if (state.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
            (window.showToast || toast)('Phiên đăng nhập đã hết hạn — bài làm của bạn vẫn được lưu, hãy đăng nhập lại để nộp bài.', 'info', 6000);
            if (window.AuthService && window.AuthService.clearSession) window.AuthService.clearSession();
            state.submitted = false;
            const next = (window.AuthService && window.AuthService.buildLoginUrl)
                ? window.AuthService.buildLoginUrl(location.pathname + location.search)
                : ('/login.html?next=' + encodeURIComponent(location.pathname + location.search));
            location.href = next;
            return;
        }

        // Genuinely failed (or we couldn't confirm either way) — the local
        // backup (state.answers etc., autosaved every 10s) is deliberately
        // left in place so checkResumeExam() offers it back next load,
        // including after a forced re-login. Re-arm the periodic autosave
        // too, in case the student keeps working before retrying submit.
        toast('Lỗi nộp bài: ' + err.message + ' — bài làm của bạn vẫn được lưu, hãy thử nộp lại.', 'error');
        state.submitted = false;
        if (!_saveInterval) _saveInterval = setInterval(saveExamToStorage, 10000);
        saveExamToStorage();
    }
}

function getBandMsg(band) {
    if (band >= 7.5) return 'Xuất sắc! Kết quả vượt trội 🎉';
    if (band >= 6.5) return 'Tốt lắm! Tiếp tục luyện tập để đạt band cao hơn 💪';
    if (band >= 5.5) return 'Cố gắng tốt! Bạn đang tiến bộ rõ rệt 📚';
    return 'Hãy tiếp tục – luyện tập đều đặn sẽ giúp bạn tiến bộ! 🌱';
}

// ══════════════════════════════════════════════
// HIGHLIGHT
// ══════════════════════════════════════════════
// Document listeners — added by mount(), removed by unmount().
function _onHlMouseup(e) {
    if (state.tool !== 'highlight') return;
    // Don't highlight when clicking on interactive inputs. .radio-opt/
    // .checkbox-opt themselves ARE display:flex, but their option text
    // sits inside a nested <label> (not a flex item's direct text node),
    // so surroundContents() splitting it doesn't create new flex items —
    // safe to allow highlighting inside them.
    if (e.target.closest('input, textarea, select, button, .drag-chip, .drop-zone, .lt-drop, .mo-opt-handle')) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const tb  = document.getElementById('transcript-body');
    const qp  = document.getElementById('questions-panel');
    const rv  = document.getElementById('review-questions-inner');
    const pq  = document.getElementById('lt-practice-questions-inner');
    const ptb = document.getElementById('lt-practice-transcript-body');
    const inTranscript  = tb  && tb.contains(range.commonAncestorContainer);
    const inQPanel      = qp  && qp.contains(range.commonAncestorContainer);
    const inReviewQ     = rv  && rv.contains(range.commonAncestorContainer);
    const inPracticeQ   = pq  && pq.contains(range.commonAncestorContainer);
    const inPracticeTb  = ptb && ptb.contains(range.commonAncestorContainer);
    if (!inTranscript && !inQPanel && !inReviewQ && !inPracticeQ && !inPracticeTb) return;
    const span = document.createElement('span');
    span.className = 'hl';
    try { range.surroundContents(span); } catch { }
    state._justHighlighted = true;
    setTimeout(() => { state._justHighlighted = false; }, 0);
    sel.removeAllRanges();
    if (inPracticeQ || inPracticeTb) _saveLtPracticeHighlightsToStorage();
    else _saveListeningHighlightsToStorage();
}

// Fired by js/shared/highlight-store.js after the student re-colors
// or deletes an EXISTING highlight (that module is self-contained and
// doesn't know about this page's two separate highlight-storage
// systems). 'hl:willChange' fires first, span still attached, so the
// same practice-vs-main routing as the mouseup handler above can run;
// 'hl:changed' fires after the DOM mutation, once the span may already
// be detached (removal unwraps it) — that's when the actual save runs.
let _hlChangeIsPractice = false;
function _onHlWillChange(e) {
    const span = e.detail && e.detail.span;
    const pq  = document.getElementById('lt-practice-questions-inner');
    const ptb = document.getElementById('lt-practice-transcript-body');
    _hlChangeIsPractice = !!span && ((pq && pq.contains(span)) || (ptb && ptb.contains(span)));
}
function _onHlChanged() {
    if (_hlChangeIsPractice) _saveLtPracticeHighlightsToStorage();
    else _saveListeningHighlightsToStorage();
}

// ══════════════════════════════════════════════
// DICTIONARY — js/shared/dictionary-lookup.js does the actual lookup/
// render/save-to-vocab now; this page only supplies the gate (dict
// lookup fires only while the "Dict" toolbar tool is on, in review/
// lt-practice mode) via setupDictionaryDouble(containerId, source, gate).
// ══════════════════════════════════════════════
// lt-practice (isLtPracticeActive/isLtPracticeSubmitted) is now ALSO
// gated by mode: _ltPracticeMode is 'simulation' only when
// _enterLTPracticeScreen() was entered via the Test Simulation
// choice (see startPracticeSection()) — 'practice' for every other
// case. `!_mockMode && state.mode === 'practice'` extends this to
// the FULL-TEST exam screen too (previously always blocked hints
// outright — see reading-v2.js's identical gate for the full
// rationale, incl. why the 4-skill Full Mock Test is excluded).
//
// BUG: state.mode defaults to 'practice' and is only ever reassigned
// by the full-test start/resume paths — lt-practice never touches
// it. So during an lt-practice Test Simulation attempt
// (_ltPracticeMode === 'simulation'), state.mode was still sitting
// at its untouched default 'practice', and this third clause —
// meant ONLY for the full-test screen — fired anyway and handed
// back dictionary/translate access despite the (correctly
// evaluating) second clause already blocking it. Requiring
// `!inLtPractice` makes the third clause fire only when we're
// genuinely NOT in an lt-practice session, i.e. only for the real
// full-test screen state.mode actually describes.
//
// A SUBMITTED lt-practice (the post-submit screen, or "Xem lại" from
// history) is a review, so lookups are allowed whatever the mode —
// _ltPracticeMode keeps 'simulation' after a Test Simulation attempt
// (loadLTPracticeReview never resets it), which used to leave the
// forced review after a simulation with double-click lookup dead.
//
// On a graded review (state.isReview / submitted lt-practice) lookup works
// without the Tra từ tool being on — Esc or a click on the (already
// active) button used to switch it off and leave double-click dead. Only
// Highlight mode suppresses it, since its mouseup handler owns the selection.
function _ltDictGate() {
    const ltSubmitted = _ltPracticeSubmitted;
    const inLtPractice = ltSubmitted || _ltPracticeActive;
    if (state.tool === 'highlight') return false;
    // state.isReview lingers after leaving the review, so also require the
    // review screen to be the one showing.
    const onReview = state.isReview && !!document.getElementById('screen-review')?.classList.contains('active');
    if (onReview || ltSubmitted) return true;
    return state.tool === 'dict' && (
        state.isReview
        || ltSubmitted
        || (inLtPractice && _ltPracticeMode !== 'simulation')
        || (!inLtPractice && !_mockMode && state.mode === 'practice')
    );
}

// "tra câu" sentence-lookup icon (js/shared/sentence-lookup.js) must not
// help during a live timed attempt — same condition as _ltDictGate
// above, minus its own "Dict tool toggled on" requirement.
// mount() sets it as window.__ewsExamActive (+ __ewsDictFallbackOff: own
// Tra từ toggle + Highlight tool decide lookups here — keep the page-wide
// double-click fallback in js/shared/dictionary-lookup.js out of it).
function _examActive() {
    const ltSubmitted = _ltPracticeSubmitted;
    const inLtPractice = ltSubmitted || _ltPracticeActive;
    return !(
        state.isReview
        || ltSubmitted
        || (inLtPractice && _ltPracticeMode !== 'simulation')
        || (!inLtPractice && !_mockMode && state.mode === 'practice')
    );
}

// Dictionary/translate lookups hit 3rd-party APIs with no SLA — abort instead of hanging forever.
function fetchWithTimeout(url, ms = 7000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// ── Translate Popup ────────────────────────────────────────────────
async function translateSelected() {
    // Same Practice/Test Simulation gating as _ltDictGate/
    // window.__ewsExamActive above — this toolbar "T" translate
    // popup is the same class of hint tool.
    if (window.__ewsExamActive && window.__ewsExamActive()) return;
    const sel = window.getSelection();
    let text = sel ? sel.toString().trim() : '';
    // On a phone, tapping "Dịch" clears the selection before this runs —
    // js/shared/touch-select.js keeps the last one.
    const kept = !text && window.EwsTouchSelect ? window.EwsTouchSelect.recent() : null;
    if (kept) text = kept.text;
    if (!text) return;
    const PW = 350, PH = 180;
    let lx = window.innerWidth / 2 - PW / 2;
    let ly = 200;
    try {
        const rect = kept ? kept.rect : sel.getRangeAt(0).getBoundingClientRect();
        lx = rect.left + rect.width / 2 - PW / 2;
        ly = (window.innerHeight - rect.bottom >= PH + 16) ? rect.bottom + 10 : rect.top - PH - 10;
    } catch (_) {}
    const srcEl = document.getElementById('translate-src');
    const resEl = document.getElementById('translate-result');
    srcEl.textContent = text;
    resEl.innerHTML = '<span class="translate-loading">Đang dịch...</span>';
    positionTranslatePopup(lx, ly);
    document.getElementById('translate-popup').classList.remove('hidden');
    const query = text.length > 500 ? text.slice(0, 500) : text;
    try {
        const res = await fetchWithTimeout(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=${encodeURIComponent(query)}`);
        const data = await res.json();
        resEl.textContent = data?.[0]?.map(s => s?.[0]).filter(Boolean).join('') || 'Không dịch được';
    } catch (_) {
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

// saveVocabWord/openBookPicker/createBookAndSave/pickBook moved to
// js/shared/dictionary-lookup.js (saveDictWordToVocab, openVocabBookPicker,
// createDictBookAndSave, saveDictWordToBook) — the dict-vocab-modal
// markup near #dict-popup uses those names now.

// ══════════════════════════════════════════════
// TOOL
// ══════════════════════════════════════════════
function setTool(tool, force) {
    // force skips the toggle-off check — used to unconditionally turn a
    // tool ON (e.g. auto-enabling Dict when a review screen appears)
    // without accidentally toggling it back off if it happened to
    // already be on.
    const next = (!force && tool !== 'none' && state.tool === tool) ? 'none' : tool;
    state.tool = next;
    document.querySelectorAll('.tool-btn-rv, #lt-practice-toolbar .tool-btn').forEach(b => b.classList.remove('active'));
    if (next === 'highlight') {
        document.getElementById('tool-hl-rv')?.classList.add('active');
        document.getElementById('tool-hl-pr')?.classList.add('active');
    }
    if (next === 'dict') {
        document.getElementById('tool-dict-rv')?.classList.add('active');
        document.getElementById('tool-dict-pr')?.classList.add('active');
    }
    document.body.style.cursor = next === 'highlight' ? 'crosshair' : 'default';
    // .radio-opt/.checkbox-opt default to user-select:none (so a quick
    // answer-pick click doesn't flash a text selection) — 'tool-hl'
    // lifts that. The Dict tool needs it too: double-click word lookup
    // reads window.getSelection(), which the browser never populates
    // while user-select:none is in effect.
    document.body.classList.toggle('tool-hl', next === 'highlight' || next === 'dict');
}

// The exam screen's Tra từ button only exists to be clickable when
// it'd actually work — see reading-v2.js's identical helper for
// the full rationale. Called from startTest()/resumeExam() after
// state.mode is set. Practice also unlocks the audio seek bar and
// ±5s skips; Simulation and Mock Test keep them read-only, like
// the real exam.
function _updateExamToolbarForMode() {
    const show = !_mockMode && state.mode === 'practice';
    const dictBtn = document.getElementById('tool-dict-exam');
    if (dictBtn) dictBtn.style.display = show ? '' : 'none';
    const seek = document.getElementById('audio-seek');
    if (seek) {
        seek.classList.toggle('exam-seek-readonly', !show);
        seek.tabIndex = show ? 0 : -1;
        seek.oninput = show ? () => onSeekInput(seek.value) : null;
    }
    document.querySelectorAll('.exam-skip-btn, .exam-pr-ctl').forEach(b => { b.style.display = show ? '' : 'none'; });
    // the ▶/⏸ button replaces the status pill + "Phát ngay" button
    const status = document.getElementById('exam-audio-status');
    if (status) status.style.display = show ? 'none' : '';
    if (show) _hidePlayNowBtn();
    // a timed run never inherits a practice speed
    else if (audio.playbackRate !== 1 || audio.defaultPlaybackRate !== 1) setSpeed(1, document.querySelector('#exam-audio-bar .speed-btn:nth-child(2)'));
}

function setToolExam(tool) {
    const next = (tool !== 'none' && state.tool === tool) ? 'none' : tool;
    state.tool = next;
    document.querySelectorAll('#exam-toolbar .tool-btn').forEach(b => b.classList.remove('active'));
    if (next === 'highlight') document.getElementById('tool-hl-exam')?.classList.add('active');
    if (next === 'dict') document.getElementById('tool-dict-exam')?.classList.add('active');
    document.body.style.cursor = next === 'highlight' ? 'crosshair' : 'default';
    document.body.classList.toggle('tool-hl', next === 'highlight' || next === 'dict');
}

// ══════════════════════════════════════════════
// REVIEW FROM HISTORY
// ══════════════════════════════════════════════
async function reviewFromHistory(attemptId) {
    closeModal('modal-history');
    toast('Đang tải kết quả...', 'info');
    try {
        const res = await fetch(`${API}/listening/history/${encodeURIComponent(attemptId)}`, { headers: authH() });
        const data = await safeJson(res);
        if (!data.success) throw new Error(data.message);
        state.reviewResult = data.result;
        state.reviewAnswerKeyWithheld = !!data.answerKeyWithheld;
        goToReview();
    } catch (err) {
        toast('Lỗi tải kết quả: ' + err.message, 'error');
    }
}

// ══════════════════════════════════════════════
// HISTORY MODAL
// BUG-013 fix: /api/listening/history now reports an honest
// total/hasMore instead of silently cutting off past its .limit()
// with no indication — rendered as "Đang hiển thị N/Y" + "Tải thêm"
// instead of just dumping whatever page-1 happened to return.
// ══════════════════════════════════════════════
const LISTENING_HISTORY_STEP = 50; // matches the backend's own default limit
let _listeningHistoryLimit = LISTENING_HISTORY_STEP;

// Full đề + Bài lẻ merged (GET /listening/history/combined), rows
// named clearly + "Chưa review" flag — rendered by the shared
// js/shared/attempt-history.js (same table as Reading).
async function showHistoryModal() {
    _listeningHistoryLimit = LISTENING_HISTORY_STEP;
    const root = document.getElementById('attempt-history-root');
    if (root) root.removeAttribute('data-ah-filter');
    window.AttemptHistory.loading(root);
    openModal('modal-history');
    await loadListeningHistoryPage();
}

async function loadListeningHistoryPage() {
    const root = document.getElementById('attempt-history-root');
    try {
        const res = await fetch(`${API}/listening/history/combined?limit=${_listeningHistoryLimit}`, { headers: authH() });
        const data = await safeJson(res);
        if (!data.success) throw new Error(data.message || 'Lỗi tải lịch sử');
        window.AttemptHistory.render(root, data, {
            onOpen: (row) => {
                closeModal('modal-history');
                if (row.kind === 'practice') loadLTPracticeReview(row._id);
                else reviewFromHistory(row._id);
            },
            onMore: _loadMoreListeningHistory,
        });
    } catch (err) {
        window.AttemptHistory.error(root, 'Không tải được lịch sử: ' + err.message, loadListeningHistoryPage);
    }
}

function _loadMoreListeningHistory() {
    _listeningHistoryLimit += LISTENING_HISTORY_STEP;
    loadListeningHistoryPage();
}

// ══════════════════════════════════════════════
// MODALS & EXIT
// ══════════════════════════════════════════════
function confirmExit() { openModal('modal-exit'); }
async function forceExit() {
    closeModal('modal-exit');
    // Leaving without submitting must disarm proctoring too — only the
    // submit path did this before, so a Simulation attempt abandoned
    // via "Thoát" kept the badge, violation counting and nav-lock
    // armed indefinitely (BUG-108).
    if (state.mode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    // Save current position so resume banner appears on list screen
    saveExamToStorage();
    setToolExam('none'); // reset cursor before leaving exam
    clearInterval(_asoTimer);
    _cancelListeningReviewCountdown();
    clearInterval(_saveInterval);
    _saveInterval = null;
    audio.pause();
    audio.playbackRate = 1;
    document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b.textContent.trim() === '×1'));
    window.onbeforeunload = null;
    showScreen('list');
    checkResumeExam();
}

// ══════════════════════════════════════════════
// SETTINGS
// ══════════════════════════════════════════════
function toggleSettings() {
    document.getElementById('settings-panel').classList.toggle('hidden');
}
function toggleEyeProtection() {
    document.body.classList.toggle('eye-protection', document.getElementById('toggle-eye').checked);
}
function setFontSize(s) {
    const map = { S: '13px', M: '15px', L: '17px' };
    document.documentElement.style.setProperty('--ls-font-size', map[s]);
    document.querySelectorAll('.fs-btn').forEach(b => b.classList.toggle('active', b.textContent === s));
}

// ── Keyboard shortcuts ─────────────────────────────────────
function _onKeydown(e) {
    if (e.key === 'Escape') { closeDictPopup(); closeTranslatePopup(); setTool('none'); setToolExam('none'); return; }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    const onExam = document.getElementById('screen-exam')?.classList.contains('active');
    const onReview = document.getElementById('screen-review')?.classList.contains('active');
    const onPractice = document.getElementById('screen-practice')?.classList.contains('active');
    if (!onExam && !onReview && !onPractice) return;
    if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (onExam) setToolExam('highlight');
        else setTool('highlight');
    }
    if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!onExam) setTool('dict');
    }
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.altKey && !e.metaKey) translateSelected();
    // switchPart() operates on exam/review-only DOM and state
    // (state.partIdx, #questions-panel/#transcript-body/
    // #review-questions-inner) — LT Practice (onPractice) uses its
    // own separate part mechanism, so this must not fire there. It
    // previously fired regardless of screen, silently corrupting a
    // stale exam's state.partIdx/partHlCache while the student was
    // actually in an unrelated practice session.
    if ((onExam || onReview) && ['1', '2', '3', '4'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const idx = parseInt(e.key) - 1;
        const sections = getSortedSections(state.isReview);
        if (sections[idx]) switchPart(idx, state.isReview);
    }
}

// ── Click-outside to close translate popup ─────────────────
function _onDocMousedown(e) {
    const popup = document.getElementById('translate-popup');
    if (popup && !popup.classList.contains('hidden')) {
        if (!popup.contains(e.target) &&
            !e.target.closest('#tool-translate-rv') &&
            !e.target.closest('#tool-translate-pr')) {
            closeTranslatePopup();
        }
    }
}

// ── Click-outside to close settings ───────────────────────
function _onDocClick(e) {
    const panel = document.getElementById('settings-panel');
    if (!panel || panel.classList.contains('hidden')) return;
    const btn  = document.getElementById('btn-settings');
    const btnPr = document.getElementById('btn-settings-pr');
    if (!e.target.closest('#settings-panel')
        && !btn?.contains(e.target) && e.target !== btn
        && !btnPr?.contains(e.target) && e.target !== btnPr) {
        panel.classList.add('hidden');
    }
}

// ══════════════════════════════════════════════
// UTILS
// ══════════════════════════════════════════════
function pad(n) { return String(n).padStart(2, '0'); }

function copyTestLink(testId, e) {
    e.stopPropagation();
    const url = `${location.origin}/app/listening?testId=${testId}`;
    navigator.clipboard.writeText(url).then(
        () => toast('Link bài thi đã được sao chép!', 'success'),
        () => toast('Không thể sao chép link', 'error')
    );
}


/* ══════════════════════════════════════════════════════════════════════
   BÀI LẺ + GAP-FILL (was js/listening-practice.js)
══════════════════════════════════════════════════════════════════════ */

/* ── State ─────────────────────────────────────────────────────────── */
let _ltOrigSection      = null;  // full section with correctAnswer
let _ltCleanSection     = null;  // stripped (no correctAnswer) for display
let _ltPracticePartNum  = null;
let _ltPracticeSectionId= null;
let _ltPracticeClientKey= null;  // BUG-A07: idempotency key for /practice/save, one per attempt
let _ltPracticeBackup   = null;  // saves state.answers etc. when entering practice
let _ltPracticeTimer    = null;
let _ltPracticeStartTime= 0;
let _ltPracticeElapsed  = 0;
let _ltPracticeSubmitted= false; // true after submitLTPractice() so dict/highlight work in result view
let _ltPracticeActive   = false; // true while practice screen is open (before submit)
// Test Simulation mode — 'practice' (default) | 'simulation'; set by
// _enterLTPracticeScreen() from what the student chose in
// startPracticeSection()'s ExamModeSelect popup. simAttemptId is the
// server-tracked ListeningPracticeAttempt row's _id (Simulation only —
// see listeningService.startPracticeSimulation).
let _ltPracticeMode        = 'practice';
let _ltPracticeSimAttemptId = null;

/* ── Helper ──────────────────────────────────────────────────────────── */
// Mirrors reading-v2.js's identical helper. Table/note-form/summary-
// completion groups store the REAL gap-fill sentence/cell on the
// GROUP's shared template (tableConfig/noteConfig/summaryConfig/...),
// each blank marked __Qn__ (same convention the live-test renderers
// already use, see this file's own /__Q(\d+)__/g replace calls) —
// each individual question's own questionText is frequently left as
// an unfilled content-authoring placeholder ("Question 9") for these
// group types.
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
    // question's own — see reading-v2.js's identical comment for why
    // (a shared sentence/row/table cell often carries sibling
    // questions' blanks too).
    return found ? found.replace(/__Q\d+__/g, '_____') : null;
}

function _ltGetAllQs(section) {
    return (section?.questionGroups || []).flatMap(g => (g.questions || []).map(q => ({
        ...q,
        _templateContext: findTemplateContext(g, q.questionNumber),
    })));
}

// Single-section practice equivalent of _saveListeningHighlightsToStorage()
// (defined in js/listening.js, shared via the page's global
// lexical scope). A practice attempt only gets an id when it's submitted,
// so until then its highlights are a local draft keyed by sectionId —
// _doSubmitLTPractice() replaces lt-practice-questions-inner wholesale on
// submit (review adds correct/wrong indicators the live practice markup
// doesn't have) and re-applies them from that draft. The submit sends them
// along with the result, and from then on they belong to that attempt id
// (local copy + server), so redoing the same section no longer
// overwrites — or wipes — what an earlier attempt's review shows.
function _ltHlStorageKey(sectionId) { return `ews_listening_hl_lt_${sectionId}`; }
function _ltAttemptHlStorageKey(attemptId) { return `ews_listening_hl_ltp_${attemptId}`; }
let _ltSavedAttemptId = null; // set once the practice attempt exists on the server

function _collectLtPracticeHighlights() {
    const questionsInner  = document.getElementById('lt-practice-questions-inner');
    const transcriptInner = document.getElementById('lt-practice-transcript-body');
    return window.HighlightStore.build({
        0: {
            p: window.HighlightStore.serialize(transcriptInner),
            q: window.HighlightStore.extractTexts(questionsInner ? questionsInner.innerHTML : ''),
        },
    });
}

function _saveLtPracticeHighlightsToStorage() {
    const HS = window.HighlightStore;
    const sectionId = _ltPracticeSectionId;
    if (!_ltSavedAttemptId && !sectionId) return;
    const data = _collectLtPracticeHighlights();
    if (_ltSavedAttemptId) {
        HS.writeLocal(_ltAttemptHlStorageKey(_ltSavedAttemptId), data);
        HS.saveRemote('listening-practice', _ltSavedAttemptId, data);
    } else {
        HS.writeLocal(_ltHlStorageKey(sectionId), data);
    }
}

/* ── Stopwatch ───────────────────────────────────────────────────────── */
function _startLTPracticeTimer(totalQ) {
    _ltPracticeStartTime = Date.now();
    _ltPracticeElapsed   = 0;
    _clearLTPracticeTimer();
    const swEl   = document.getElementById('lt-practice-stopwatch');
    const txtEl  = document.getElementById('lt-practice-progress-txt');
    const barWrap= document.getElementById('lt-practice-prog-bar');
    const barFill= document.getElementById('lt-practice-prog-fill');
    if (swEl)    { swEl.textContent = '00:00'; swEl.className = 'practice-stopwatch'; swEl.style.display = ''; }
    if (txtEl)   { txtEl.textContent = `0 / ${totalQ} câu`; txtEl.style.display = ''; }
    if (barWrap) barWrap.style.display = '';
    if (barFill) { barFill.style.width = '0%'; barFill.className = 'practice-prog-fill'; }
    _ltPracticeTimer = setInterval(() => {
        const secs = Math.floor((Date.now() - _ltPracticeStartTime) / 1000);
        _ltPracticeElapsed = secs;
        const m = String(Math.floor(secs / 60)).padStart(2, '0');
        const s = String(secs % 60).padStart(2, '0');
        if (swEl) {
            swEl.textContent = `${m}:${s}`;
            swEl.className = secs >= 1200 ? 'practice-stopwatch sw-slow'
                           : secs >= 600  ? 'practice-stopwatch sw-medium'
                           : 'practice-stopwatch';
        }
    }, 1000);
}

function _stopLTPracticeTimer() {
    _clearLTPracticeTimer();
    const swEl = document.getElementById('lt-practice-stopwatch');
    if (swEl) swEl.classList.add('sw-stopped');
    return _ltPracticeElapsed;
}

function _clearLTPracticeTimer() {
    if (_ltPracticeTimer) { clearInterval(_ltPracticeTimer); _ltPracticeTimer = null; }
    _cancelLTAutoPlay();
    _cancelListeningReviewCountdown();
}

/* ── Test Simulation: audio auto-plays after a short countdown ───────── */
let _ltAutoPlayTimer = null;
function _setLTAudioStatus(html, color) {
    const el = document.getElementById('lt-practice-audio-status');
    if (!el) return;
    el.innerHTML = html || '';
    el.style.color = color || '';
    el.style.display = html ? '' : 'none';
}
function _cancelLTAutoPlay() {
    if (_ltAutoPlayTimer) { clearInterval(_ltAutoPlayTimer); _ltAutoPlayTimer = null; }
    audio.removeEventListener('play', _cancelLTAutoPlay);
    _setLTAudioStatus('');
}
function _startLTAutoPlay(secs) {
    _cancelLTAutoPlay();
    let left = secs;
    const show = () => _setLTAudioStatus(`<i class="fas fa-clock"></i> Audio tự phát sau ${left}s`, left <= 3 ? '#f59e0b' : '');
    show();
    // Student pressing ▶ early just starts it — drop the countdown.
    audio.addEventListener('play', _cancelLTAutoPlay);
    _ltAutoPlayTimer = setInterval(() => {
        if (--left > 0) return show();
        _cancelLTAutoPlay();
        // No user gesture in this call stack — the browser's autoplay
        // policy can refuse; say so instead of failing silently.
        audio.play().catch(err => {
            console.error('[_startLTAutoPlay] play() failed:', err);
            _setLTAudioStatus('<i class="fas fa-exclamation-triangle"></i> Không tự phát được — bấm ▶', '#dc2626');
            audio.addEventListener('play', () => _setLTAudioStatus(''), { once: true });
        });
    }, 1000);
}

function _hideLTPracticeHUD() {
    ['lt-practice-stopwatch', 'lt-practice-progress-txt', 'lt-practice-prog-bar'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
}

function _updateLTPracticeProgress() {
    if (!_ltPracticeTimer) return;
    const allQ   = _ltGetAllQs(_ltCleanSection);
    const total  = allQ.length;
    const answered = allQ.filter(q => {
        const a = state.answers[q.questionNumber];
        return a && a !== '[]';
    }).length;
    const txtEl  = document.getElementById('lt-practice-progress-txt');
    const barFill= document.getElementById('lt-practice-prog-fill');
    const pct    = total ? Math.round(answered / total * 100) : 0;
    if (txtEl)   txtEl.textContent = `${answered} / ${total} câu`;
    if (barFill) {
        barFill.style.width = `${pct}%`;
        barFill.className = answered === total ? 'practice-prog-fill fill-done'
                          : pct >= 50          ? 'practice-prog-fill fill-half'
                          : 'practice-prog-fill';
    }
    // Highlight answered q-nav buttons
    document.querySelectorAll('#lt-practice-q-nav .q-nav-btn').forEach(btn => {
        const m = (btn.getAttribute('onclick') || '').match(/\d+/);
        if (m) {
            const a = state.answers[+m[0]];
            btn.classList.toggle('q-nav-answered', !!(a && a !== '[]'));
        }
    });
    if (window.CDFooter && window.CDFooter.isMounted()) window.CDFooter.refresh();
}

/* ── Bài lẻ list part: 'all' (default, every section) | 1–4 | 'actual' ── */
function _ltParsePart(raw) {
    if (raw === 'actual') return 'actual';
    const n = parseInt(raw);
    return [1, 2, 3, 4].includes(n) ? n : 'all';
}
function _ltListUrl(part) {
    return part === 'all' ? '?mode=single' : `?mode=single&part=${part}`;
}

/* ── Mode switch: Full đề / Bài lẻ / Listening Tips (ListScreen.jsx renders it) ── */
// fresh: the Bài lẻ list starts over (search/filter cleared, list
// refetched) even when it is already the open view — after a practice.
function setListeningMode(mode, pushHistory = true, fresh = false) {
    const isLele = mode === 'lele';
    const isTips = mode === 'tips';
    if (pushHistory) {
        const part = store.get().part ?? 'all';
        if (isLele) {
            hPush({ screen: 'list', mode: 'single', part }, '', _ltListUrl(part));
        } else if (isTips) {
            hPush({ screen: 'list', mode: 'tips' }, '', '?mode=tips');
        } else {
            hPush({ screen: 'list', mode: 'full' }, '', '?mode=full');
        }
    }
    const prev = store.get().mode;
    store.set(st => ({
        mode: isLele ? 'lele' : isTips ? 'tips' : 'full',
        practiceVisit: isLele && (prev !== 'lele' || fresh || !st.practiceVisit) ? st.practiceVisit + 1 : st.practiceVisit,
    }));
    if (isTips) {
        // After React has shown the panel (listening-tips.js checks it's visible)
        setTimeout(() => { if (_alive && typeof window.initListeningTips === 'function') window.initListeningTips(); }, 0);
    }
}

/* ── A Bài lẻ tab: the list starts over on that tab (search + "Đã làm"
   filter reset, refetched — ListScreen.jsx) ─────────────────────────── */
function loadPracticeSections(partNum) {
    // Update URL to reflect active section tab
    hReplace({ screen: 'list', mode: 'single', part: partNum }, '', _ltListUrl(partNum));
    store.set(st => ({ part: partNum, practiceVisit: st.practiceVisit + 1 }));
}

/* ── Start practice for one section ─────────────────────────────────── */
// The tab a section really belongs to — ?part= can be missing (homework
// links) or stale; same bug/fix as reading-v2.js's _rdPassageCategory.
function _ltSectionPart(section, hinted) {
    if (hinted === 'actual' && section.isActualTest) return 'actual';
    return section.partNumber || hinted || 1;
}

// locked: homework given in `preferred` mode only (?lock=1) — see ExamModeSelect.
async function startPracticeSection(sectionId, partNum, _silent = false, mode = null, preferred = null, locked = false) {
    if (!window.AuthService.hasPremiumAccess()) {
        openUpgradeModal(); return;
    }

    // Show the Practice/Test Simulation popup once per fresh start — not
    // on a popstate/URL-resume (_silent) or the recursive call this
    // popup's own callbacks make with `mode` already decided.
    if (!_silent && !mode && window.ExamModeSelect) {
        window.ExamModeSelect.open({
            skill: 'listening', preferred, locked,
            onPractice: () => startPracticeSection(sectionId, partNum, _silent, 'practice'),
            onSimulation: () => startPracticeSection(sectionId, partNum, _silent, 'simulation'),
        });
        return;
    }
    mode = mode || 'practice';

    // The clicked card shows "⏳ Đang tải...", the others dim (ListScreen.jsx)
    store.set({ loadingSectionId: String(sectionId) });
    try {
        const res  = await fetch(`${API}/listening/practice/by-id/${encodeURIComponent(sectionId)}`, { headers: authH() });
        const data = await safeJson(res);
        if (!data.success || !data.section) { toast('Không tải được bài luyện tập', 'error'); return; }

        const _realPart = _ltSectionPart(data.section, partNum);
        if (String(_realPart) !== String(partNum)) {
            partNum = _realPart;
            // Still on the list entry the init block wrote with the
            // guessed part — fix it and the highlighted tab/list.
            if (!_silent && hState()?.screen === 'list') loadPracticeSections(partNum);
        }

        // Test Simulation mode: get a server-tracked attempt row up
        // front (so a strike has something to attach to) before
        // entering the practice screen — see reading-v2.js's identical
        // startPractice() flow for the full rationale.
        let simAttemptId = null;
        if (mode === 'simulation') {
            try {
                const simRes = await fetch(`${API}/listening/practice/start-simulation`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json', ...authH() },
                    body: JSON.stringify({ sectionId, sectionTitle: data.section.title || '', partNumber: partNum })
                });
                const simData = await safeJson(simRes);
                if (!simData.success) { toast(simData.message || 'Không thể bắt đầu Test Simulation', 'error'); return; }
                simAttemptId = simData.attemptId;
            } catch (simErr) {
                if (simErr.status === 429 && simErr.body && simErr.body.code === 'SIMULATION_COOLDOWN') {
                    toast(simErr.body.message || 'Vui lòng đợi trước khi bắt đầu Test Simulation mới', 'error');
                } else {
                    toast('Lỗi kết nối server', 'error');
                }
                return;
            }
        }

        {
            const _url = `?sectionId=${sectionId}&part=${partNum}&exam=${mode}`;
            const _st = { screen: 'practice', sectionId, part: partNum, exam: mode };
            if (!_silent) hPush(_st, '', _url);
            else hReplace(_st, '', _url);
        }
        _enterLTPracticeScreen(data.section, partNum, sectionId, mode, simAttemptId);
    } catch(e) {
        if (e.body && e.body.code === 'VOCAB_DAILY_REQUIRED') {
            handleLockError(e);
        } else if (e.body && e.body.code === 'REVIEW_REQUIRED') {
            toast('Bạn cần hoàn thành review bài trước đó trước khi bắt đầu bài mới', 'warning');
            _goToPendingReview(e.body);
        } else {
            toast('Lỗi: ' + (e?.message || 'Không xác định'), 'error');
            console.error('[startPracticeSection]', e);
        }
    }
    finally {
        if (_alive) store.set({ loadingSectionId: null });
    }
}

/* ── Enter practice screen ───────────────────────────────────────────── */
function _enterLTPracticeScreen(section, partNum, sectionId, mode = 'practice', simAttemptId = null) {
    _ltOrigSection       = section;
    _ltPracticePartNum   = partNum;
    _ltPracticeSectionId = sectionId;
    _ltSavedAttemptId    = null;
    _ltPracticeSubmitted = false;
    _ltPracticeActive    = true;
    _ltPracticeMode        = mode;
    _ltPracticeSimAttemptId = simAttemptId;
    if (mode === 'simulation' && window.ExamProctor) {
        window.ExamProctor.start({
            skill: 'listening', attemptType: 'practice', attemptId: simAttemptId,
            onDisqualified: () => {
                window.onbeforeunload = null;
                location.href = '/app/listening';
            },
            // Answers so far, kept voided server-side — see _saveDisqualifiedListening.
            saveAnswers: () => fetch(`${API}/listening/practice/save`, {
                method: 'POST', headers: authH(), keepalive: true,
                body: JSON.stringify({
                    sectionId, sectionTitle: section.title || '', partNumber: partNum || section.partNumber || 1,
                    answers: Object.entries(state.answers || {}).map(([q, a]) => ({ questionNumber: Number(q), userAnswer: String(a ?? '') })),
                    timeTaken: _ltPracticeStartTime ? Math.floor((Date.now() - _ltPracticeStartTime) / 1000) : 0,
                    attemptId: simAttemptId, disqualified: true,
                }),
            }),
        });
    }
    // BUG-A07: fresh idempotency key per practice attempt — the save is
    // fire-and-forget, so a double fire must not duplicate the row.
    _ltPracticeClientKey = (crypto.randomUUID && crypto.randomUUID())
        || ('lk-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    const tpEnter = document.getElementById('lt-practice-transcript-panel');
    if (tpEnter) tpEnter.style.display = 'none';
    setTool('none');

    // Backup exam state so we can restore on close
    _ltPracticeBackup = { answers: state.answers, currentTestId: state.currentTestId,
                          currentTest: state.currentTest, partIdx: state.partIdx, isReview: state.isReview };

    // Swap answers to a fresh object (all existing answer funcs write here)
    state.answers = {};
    state.isReview = false;

    // Clean section: strip correctAnswer (keep explanation for after submit)
    _ltCleanSection = JSON.parse(JSON.stringify(section));
    _ltGetAllQs(_ltCleanSection).forEach(q => {
        delete q.correctAnswer;
        delete q.userAnswer;
        delete q.isCorrect;
    });

    // Render header + questions
    const inner = document.getElementById('lt-practice-questions-inner');
    let html = `<div class="section-header-card">
            <div class="section-part-label">Section ${partNum}</div>
            <div class="section-title-text">${escHtml(section.title || '')}</div>
            ${section.description ? `<div class="section-desc">${escHtml(section.description)}</div>` : ''}
            <div class="section-range">Câu ${section.questionRange?.start ?? ''}–${section.questionRange?.end ?? ''}</div>
        </div>`;
    (_ltCleanSection.questionGroups || []).forEach((group, gi) => {
        html += renderQuestionGroup(group, gi, false);
    });
    inner.innerHTML = html;
    _ltGetAllQs(_ltCleanSection).forEach(q => restoreAnswer(q));
    refreshWordChips();
    setupDragDrop(inner);
    setupDictionaryDouble('lt-practice-questions', 'listening', _ltDictGate);

    // Q-nav
    const nav = document.getElementById('lt-practice-q-nav');
    if (nav) {
        nav.innerHTML = _ltGetAllQs(_ltCleanSection)
            .map(q => `<button class="q-nav-btn" id="lt-qnb-${q.questionNumber}" onclick="ltScrollToQ(${q.questionNumber})">${q.questionNumber}</button>`)
            .join('');
    }

    // Audio
    audio.pause();
    audio.src = section.audioUrl || '';
    audio.load();
    const prBtn = document.getElementById('play-btn-pr');
    if (prBtn) prBtn.innerHTML = '<i class="fas fa-play"></i>';
    // Test Simulation: 2 minutes to check answers once the audio ends, then
    // auto-submit (same banner as the full test — see
    // _startListeningReviewCountdown). Practice just gets a nudge.
    audio.onended = mode === 'simulation'
        ? () => {
            if (!_ltPracticeActive || _ltPracticeSubmitted) return;
            _startListeningReviewCountdown(SIMULATION_REVIEW_SECONDS, () => {
                if (_ltPracticeActive && !_ltPracticeSubmitted) submitLTPractice();
            });
        }
        : () => toast('Audio đã kết thúc — hãy kiểm tra đáp án!', 'info');

    // Title + footer
    document.getElementById('lt-practice-title').innerHTML = `<i class="fas fa-headphones"></i> Luyện: ${escHtml(section.title || `Section ${partNum}`)}`;
    document.getElementById('lt-practice-footer-btns').innerHTML = `
            <button class="btn-ghost" onclick="closeLTPractice()">${_ltExitLabel()}</button>
            <button class="btn-primary" onclick="submitLTPractice()"><i class="fas fa-check"></i> Kiểm tra đáp án</button>`;

    // Stopwatch + progress
    _startLTPracticeTimer(_ltGetAllQs(_ltCleanSection).length);
    if (mode === 'simulation' && section.audioUrl) _startLTAutoPlay(10);

    // Listen for answer changes. Guard against re-adding on every call
    // (this screen can be entered multiple times per page load) — same
    // _handler-on-element pattern used by setupDictionaryDouble() above.
    const qi = document.getElementById('lt-practice-questions-inner');
    if (qi) {
        if (qi._practiceAnswerHandler) {
            qi.removeEventListener('click', qi._practiceAnswerHandler);
            qi.removeEventListener('input', qi._practiceAnswerHandler);
        }
        const onAnswer = () => setTimeout(_updateLTPracticeProgress, 40);
        qi._practiceAnswerHandler = onAnswer;
        qi.addEventListener('click', onAnswer);
        qi.addEventListener('input', onAnswer);
    }

    _ltSetCdSkin(true, true);
    _renderLtCdPartHeader(_ltCleanSection, partNum);
    _mountLtCdFooter(_ltCleanSection, partNum);
    window.setTimeBadge?.('lt-practice-time-badge', 0);
    showScreen('practice');
}

/* ══════════════════════════════════════════════════════════════════════
   TEST ĐẦU VÀO FRAME (?embed=entrance, utils/entranceEmbed.js)
   The Entrance Test runs its Listening section in an iframe of this page,
   so students get the same question renderers, drag-drop and highlighter
   as "lẻ" practice. The parent page owns the locked single-play audio, the
   timer, the submit button, autosave and proctoring; this page only renders
   the questions and reports answers through window.parent.EntranceEmbedHost.
   Dictionary and translation stay blocked: _ltPracticeMode is 'simulation',
   the Test Simulation gate.
   ══════════════════════════════════════════════════════════════════ */
let _embedCleanup = null;

function _enterEntranceEmbedLT(host) {
    const data = host.getSection('listening');
    if (!data || !data.section) return;
    _ltPracticeActive = true;
    _ltPracticeSubmitted = false;
    _ltPracticeMode = 'simulation';
    _ltCleanSection = JSON.parse(JSON.stringify(data.section));
    state.answers = Object.assign({}, data.answers || {});
    state.isReview = false;
    setTool('none');

    const section = _ltCleanSection;
    const inner = document.getElementById('lt-practice-questions-inner');
    let html = `<div class="section-header-card">
            <div class="section-part-label">Section ${section.partNumber || ''}</div>
            <div class="section-title-text">${escHtml(section.title || '')}</div>
            ${section.description ? `<div class="section-desc">${escHtml(section.description)}</div>` : ''}
            <div class="section-range">Câu ${section.questionRange?.start ?? ''}–${section.questionRange?.end ?? ''}</div>
        </div>`;
    (section.questionGroups || []).forEach((group, gi) => { html += renderQuestionGroup(group, gi, false); });
    inner.innerHTML = html;
    _ltGetAllQs(section).forEach(q => restoreAnswer(q));
    refreshWordChips();
    setupDragDrop(inner);

    const nav = document.getElementById('lt-practice-q-nav');
    const markNav = () => nav && nav.querySelectorAll('.q-nav-btn').forEach(btn => {
        const a = state.answers[+btn.dataset.q];
        btn.classList.toggle('q-nav-answered', !!(a && a !== '[]'));
    });
    if (nav) {
        nav.innerHTML = _ltGetAllQs(section)
            .map(q => `<button class="q-nav-btn" data-q="${q.questionNumber}" id="lt-qnb-${q.questionNumber}" onclick="ltScrollToQ(${q.questionNumber})">${q.questionNumber}</button>`)
            .join('');
        markNav();
    }

    // The parent plays the audio (locked, single play) — keep this
    // page's own player silent.
    if (audio) { audio.pause(); audio.removeAttribute('src'); }
    document.getElementById('lt-practice-title').innerHTML = `<i class="fas fa-headphones"></i> ${escHtml(section.title || 'Listening')}`;
    document.getElementById('lt-practice-footer-btns').innerHTML = '';
    window.setTimeBadge?.('lt-practice-time-badge', 0);
    showScreen('practice');

    // Every answer change (click/type/drag/select) → the parent's autosave.
    let t = null;
    const report = () => {
        clearTimeout(t);
        t = setTimeout(() => { markNav(); host.onAnswers('listening', Object.assign({}, state.answers)); }, 250);
    };
    const EVENTS = ['click', 'input', 'change', 'drop'];
    EVENTS.forEach(ev => inner.addEventListener(ev, report));
    // The parent's proctor can't see focus leaving the window while it's
    // inside this frame — forward it.
    const onBlur = () => host.childBlur();
    window.addEventListener('blur', onBlur);
    window.__entranceEmbed = { getAnswers: () => Object.assign({}, state.answers) };
    _embedCleanup = () => {
        clearTimeout(t);
        EVENTS.forEach(ev => inner.removeEventListener(ev, report));
        window.removeEventListener('blur', onBlur);
        delete window.__entranceEmbed;
    };
    host.childReady('listening');
}

/* ══════════════════════════════════════════════════════════════════════
   GAP-FILL — full-transcript fill-in-the-blank drill. Self-contained:
   its own <audio id="gf-audio"> and its own state below, deliberately
   NOT sharing the page's global `audio` element/state used by
   screen-exam/screen-review/screen-practice, since this screen can be
   entered from the section grid independently of those. Continuous
   playback (no per-sentence seeking like dictation.html) — student
   plays/pauses/seeks the whole audio freely while typing into blanks
   inline in the flowing transcript.
   ══════════════════════════════════════════════════════════════════ */
let _gfSection = null;
let _gfSubmitted = false;
const _gfSpeeds = [1, 0.75, 1.25, 1.5];
let _gfSpeedIdx = 0;

async function startGapFillSection(sectionId) {
    if (!window.AuthService.hasPremiumAccess()) { openUpgradeModal(); return; }
    // The card's Gap-fill button shows "⏳ Đang tải..." (ListScreen.jsx)
    store.set({ gapfillLoadingId: String(sectionId) });
    try {
        const res  = await fetch(`${API}/listening/gapfill/section/${encodeURIComponent(sectionId)}`, { headers: authH() });
        const data = await safeJson(res);
        if (!_alive) return;
        if (!data.success || !data.section) { toast('Không tải được bài Gap-fill', 'error'); return; }
        _enterGapFillScreen(data.section);
    } catch (e) {
        toast('Lỗi: ' + (e?.message || 'Không xác định'), 'error');
        console.error('[startGapFillSection]', e);
    } finally {
        if (_alive) store.set({ gapfillLoadingId: null });
    }
}

function _gfAudioEl() { return document.getElementById('gf-audio'); }

// Some source transcripts embed authoring annotations marking where a
// real exam question's answer falls (e.g. "...harbour. Q1" or "...raw
// (31) materials") — generateGapFillBlanks keeps these verbatim (the
// transcript-fidelity requirement), but they're meaningless clutter in
// a gap-fill drill, whose blanks aren't tied to those question numbers.
// Stripped here for DISPLAY only — grading still uses the real template.
function _gfCleanAnnotations(s) {
    return String(s || '')
        .replace(/[ \t]*\(\d{1,3}\)/g, '')
        .replace(/[ \t]*\bQ\d{1,3}\b\.?/g, '');
}

// [[n]] blank tokens -> real <input>, everything else HTML-escaped.
function _gfRenderInline(text) {
    const parts = text.split(/\[\[(\d+)\]\]/g);
    let html = '';
    for (let i = 0; i < parts.length; i++) {
        if (i % 2 === 0) {
            html += escHtml(parts[i]);
        } else {
            const idx = parseInt(parts[i], 10) - 1;
            html += `<span class="gf-blank-wrap"><input type="text" class="gf-blank" data-idx="${idx}" placeholder="•••" autocomplete="off" autocapitalize="off" spellcheck="false"></span>`;
        }
    }
    return html;
}

// Groups the transcript into per-speaker-turn <p> blocks instead of one
// wall of text joined by <br> — handles both authoring conventions seen
// in real content: "LEON:   dialogue" all on one line (turns separated
// by a blank line), and "Woman:" alone on its own line followed by the
// dialogue on the next line(s). A line only counts as a speaker label
// when every word in it starts with a capital letter (up to 3 words) —
// rejects ordinary sentences that happen to contain an early colon
// (e.g. "It costs: 60 pounds", "costs" isn't capitalized so no match).
const GF_SPEAKER_RE = /^\s*([A-Z][A-Za-z'.-]*(?:\s+[A-Z][A-Za-z'.-]*){0,2}):\s*(.*)$/;
function _gfRenderTranscript(template) {
    const lines = _gfCleanAnnotations(template).split('\n');
    const turns = [];
    let cur = null;
    function flush() { if (cur && (cur.speaker || cur.lines.some(l => l.trim()))) turns.push(cur); cur = null; }
    lines.forEach(line => {
        if (!line.trim()) { flush(); return; }
        const m = line.match(GF_SPEAKER_RE);
        if (m) { flush(); cur = { speaker: m[1], lines: m[2] ? [m[2]] : [] }; }
        else { if (!cur) cur = { speaker: null, lines: [] }; cur.lines.push(line); }
    });
    flush();
    return turns.map(t => {
        const body = _gfRenderInline(t.lines.join('\n')).replace(/\n/g, '<br>');
        const speakerHtml = t.speaker ? `<span class="gf-speaker">${escHtml(t.speaker)}</span> ` : '';
        return `<p class="gf-turn">${speakerHtml}${body}</p>`;
    }).join('');
}

function _enterGapFillScreen(section) {
    _gfSection = section;
    _gfSubmitted = false;
    _gfSpeedIdx = 0;

    document.getElementById('gf-title').innerHTML = `<i class="fas fa-pen"></i> Gap-fill: ${escHtml(section.title || '')}`;
    document.getElementById('gf-transcript').innerHTML = _gfRenderTranscript(section.gapFillTemplate);
    const resultBar = document.getElementById('gf-result-bar');
    resultBar.style.display = 'none';
    resultBar.innerHTML = '';
    document.getElementById('gf-submit-btn').disabled = false;
    document.getElementById('gf-submit-btn').innerHTML = '<i class="fas fa-check"></i> Nộp bài';

    const tArea = document.getElementById('gf-transcript');
    // Block paste — same anti-cheat convention as dictation.html's #dict-input.
    tArea.querySelectorAll('.gf-blank').forEach(inp => {
        inp.addEventListener('paste', e => e.preventDefault());
        inp.addEventListener('input', _gfMarkUsedWords);
    });

    _gfRenderWordBank();
    if ((section.wordBank || []).some(w => !w.hasGloss)) _gfLoadGlossary(section._id);

    const gfAudio = _gfAudioEl();
    const audioUrl = section.audioUrl || '';
    gfAudio.pause();
    gfAudio.defaultPlaybackRate = 1;
    gfAudio.playbackRate = 1;
    _gfDragging = false;
    if (_gfBlobUrl && _gfBlobFor === audioUrl) {
        // Retry on the same section — the full file is already local.
        gfAudio.src = _gfBlobUrl;
    } else {
        _gfResetBlob();
        gfAudio.src = audioUrl;
        if (audioUrl) _gfPrefetchAudio(audioUrl);
    }
    gfAudio.load();
    document.getElementById('gf-play-icon').className = 'fas fa-play';
    document.getElementById('gf-speed-btn').textContent = '1x';

    showScreen('gapfill');
    // Highlight the sentence being spoken; never yank the page while the
    // student is typing in a blank.
    window.TranscriptSync?.attach({
        container: tArea, audio: gfAudio,
        text: section.gapFillTemplate, timing: section.gapFillTiming,
        blankSelector: '.gf-blank', skipSelector: '.gf-speaker, .gf-answer-hint',
        autoScroll: () => !document.activeElement?.classList?.contains('gf-blank'),
        topInset: () => document.querySelector('#screen-gapfill .gf-sticky-head')?.offsetHeight || 0,
    });
    // The word bank sticks just under the sticky head — measure it, since
    // the topbar wraps to two lines for long titles / on narrow screens.
    const head = document.querySelector('#screen-gapfill .gf-sticky-head');
    if (head) document.getElementById('screen-gapfill').style.setProperty('--gf-head-h', head.offsetHeight + 'px');
}

// ── Word bank (left column) ──────────────────────────────────────────
// Every answer once, A→Z (server-sorted, so it never reveals which blank
// a word fills), with its in-context Vietnamese meaning. Meanings come
// from GET /gapfill/section/:id/glossary, which Gemini fills once per
// section — the first student to open a section waits a few seconds.
let _gfGlossLoading = false;
const _gfNorm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function _gfRenderWordBank() {
    const el = document.getElementById('gf-wordbank');
    const bank = (_gfSection && _gfSection.wordBank) || [];
    if (!bank.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.style.display = '';
    const saveable = bank.filter(w => !w.skip);
    const items = bank.map(w => {
        const meaning = w.meaning
            ? `<div class="gf-wb-meaning">${escHtml(w.meaning)}</div>`
            : (_gfGlossLoading && !w.hasGloss ? '<div class="gf-wb-meaning gf-wb-loading">Đang tải nghĩa…</div>' : '');
        return `<li class="gf-wb-item${w.skip ? ' gf-wb-skip' : ''}" data-key="${escHtml(_gfNorm(w.word))}">
                <div class="gf-wb-word">${escHtml(w.word)}${w.count > 1 ? ` <span class="gf-wb-count">×${w.count}</span>` : ''}${w.partOfSpeech && !w.skip ? ` <span class="gf-wb-pos">${escHtml(w.partOfSpeech)}</span>` : ''}</div>
                ${meaning}
            </li>`;
    }).join('');
    el.innerHTML = `
            <div class="gf-wb-head">
                <div class="gf-wb-title"><i class="fas fa-list-ul"></i> Từ cần điền <span class="gf-wb-total">${bank.length}</span></div>
                <div class="gf-wb-note">Xếp theo A → Z, không theo thứ tự chỗ trống</div>
                <button class="gf-wb-save" onclick="gfSaveWordBank()" ${saveable.length && !_gfGlossLoading ? '' : 'disabled'}>
                    <i class="fas fa-bookmark"></i> Lưu tất cả vào sổ${saveable.length ? ` (${saveable.length})` : ''}
                </button>
            </div>
            <ul class="gf-wb-list">${items}</ul>`;
    _gfMarkUsedWords();
}

async function _gfLoadGlossary(sectionId) {
    _gfGlossLoading = true;
    _gfRenderWordBank();
    try {
        const res  = await fetch(`${API}/listening/gapfill/section/${encodeURIComponent(sectionId)}/glossary`, { headers: authH() });
        const data = await safeJson(res);
        if (_gfSection && String(_gfSection._id) === String(sectionId) && data.success && Array.isArray(data.wordBank)) {
            _gfSection.wordBank = data.wordBank;
        }
    } catch (e) {
        console.warn('[gapfill] glossary failed', e);
    } finally {
        _gfGlossLoading = false;
        if (_gfSection && String(_gfSection._id) === String(sectionId)) _gfRenderWordBank();
    }
}

// Fades out a word once some blank holds it — a "used" tick, nothing
// more: it says the word was typed somewhere, not that it's in the right blank.
function _gfMarkUsedWords() {
    const typed = new Set(Array.from(document.querySelectorAll('#gf-transcript .gf-blank'))
        .map(inp => _gfNorm(inp.value)).filter(Boolean));
    document.querySelectorAll('#gf-wordbank .gf-wb-item').forEach(li => {
        li.classList.toggle('gf-wb-used', typed.has(li.dataset.key));
    });
}

function gfSaveWordBank() {
    const items = ((_gfSection && _gfSection.wordBank) || [])
        .filter(w => !w.skip)
        .map(w => ({ word: w.word, meaning: w.meaning || '', partOfSpeech: w.partOfSpeech || '', source: 'listening' }));
    if (!items.length) return;
    if (typeof openVocabBookPickerBulk !== 'function') { toast('Không mở được sổ từ vựng, thử tải lại trang.', 'error'); return; }
    openVocabBookPickerBulk(items);
}

function gfTogglePlay() {
    const gfAudio = _gfAudioEl();
    if (gfAudio.paused) gfAudio.play().catch(() => toast('Không phát được audio.', 'error'));
    else gfAudio.pause();
}
// Seeking lag: the audio src is the /api/media/listening proxy (Render →
// Cloudinary), so every seek outside the buffered range is a fresh Range
// round-trip (~2s). Fix: download the whole file once in the background
// and switch the <audio> to a local blob: URL — seeks are then instant.
// Until the blob is ready, playback streams from the proxy as before.
let _gfBlobUrl = null;      // object URL of the fully-downloaded audio
let _gfBlobFor = '';        // the proxy URL that blob was downloaded from
let _gfPrefetchCtrl = null; // AbortController of the in-flight download
let _gfSwapping = false;    // src is being switched proxy → blob
let _gfSwapTarget = 0;      // where to land once that switch finishes
let _gfDragging = false;    // student is dragging the seek slider

function _gfResetBlob() {
    if (_gfPrefetchCtrl) { _gfPrefetchCtrl.abort(); _gfPrefetchCtrl = null; }
    if (_gfBlobUrl) { URL.revokeObjectURL(_gfBlobUrl); _gfBlobUrl = null; }
    _gfBlobFor = '';
    _gfSwapping = false;
}

async function _gfPrefetchAudio(url) {
    const ctrl = new AbortController();
    _gfPrefetchCtrl = ctrl;
    try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) return;
        const blob = await res.blob();
        if (ctrl.signal.aborted || _gfPrefetchCtrl !== ctrl) return;
        _gfPrefetchCtrl = null;
        _gfBlobUrl = URL.createObjectURL(blob);
        _gfBlobFor = url;
        // Paused → switch now (no audible glitch). Playing → switch on the
        // next seek, where a ~50ms hiccup is hidden by the jump itself.
        if (_gfAudioEl().paused) _gfSwapToBlob(_gfAudioEl().currentTime);
    } catch (e) {
        // Aborted or network error — keep streaming from the proxy.
        if (e?.name !== 'AbortError') console.warn('[gapfill] audio prefetch failed', e);
    }
}

function _gfOnBlob() { const a = _gfAudioEl(); return !!_gfBlobUrl && a.src === _gfBlobUrl; }

function _gfSwapToBlob(targetTime) {
    const a = _gfAudioEl();
    const wasPlaying = !a.paused;
    const rate = a.playbackRate;
    _gfSwapping = true;
    _gfSwapTarget = targetTime;
    a.src = _gfBlobUrl;
    a.addEventListener('loadedmetadata', () => {
        a.defaultPlaybackRate = rate;
        a.playbackRate = rate;
        a.currentTime = Math.max(0, Math.min(a.duration || 0, _gfSwapTarget));
        _gfSwapping = false;
        if (wasPlaying) a.play().catch(() => {});
    }, { once: true });
    a.load();
}

function _gfSeekTo(t) {
    const a = _gfAudioEl();
    if (!a.src) return;
    const target = Math.max(0, Math.min(a.duration || 0, t));
    if (_gfBlobUrl && !_gfOnBlob() && !_gfSwapping) { _gfSwapToBlob(target); return; }
    if (_gfSwapping) { _gfSwapTarget = target; _gfRenderTime(target); return; }
    a.currentTime = target;
    _gfRenderTime(target);
}

function _gfRenderTime(t) {
    const seek = document.getElementById('gf-seek');
    if (seek && !_gfDragging) seek.value = t;
    document.getElementById('gf-time-cur').textContent = `${pad(Math.floor(t/60))}:${pad(Math.floor(t%60))}`;
}

function gfSkip(secs) {
    _gfSeekTo(_gfAudioEl().currentTime + secs);
}
// While dragging only preview the time (streaming from the proxy, a seek
// per input event queued a Range request each); commit on release. Once
// the audio is local, scrub live since seeks cost nothing.
function gfSeekInput(val) {
    const t = parseFloat(val);
    _gfDragging = true;
    document.getElementById('gf-time-cur').textContent = `${pad(Math.floor(t/60))}:${pad(Math.floor(t%60))}`;
    if (_gfOnBlob() && !_gfSwapping) _gfAudioEl().currentTime = t;
}
function gfSeekCommit(val) {
    _gfDragging = false;
    _gfSeekTo(parseFloat(val));
}
function gfCycleSpeed() {
    _gfSpeedIdx = (_gfSpeedIdx + 1) % _gfSpeeds.length;
    const a = _gfAudioEl();
    a.defaultPlaybackRate = _gfSpeeds[_gfSpeedIdx];
    a.playbackRate = _gfSpeeds[_gfSpeedIdx];
    document.getElementById('gf-speed-btn').textContent = _gfSpeeds[_gfSpeedIdx] + 'x';
}

// ← / → seek 5s on the gap-fill screen. Inside a blank plain arrows keep
// moving the caret (needed to fix a typo), so there it's Ctrl/⌘ + ← / →.
const GF_ARROW_SKIP = 5;
function _onGfKeydown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (!document.getElementById('screen-gapfill')?.classList.contains('active')) return;
    if (e.altKey || e.shiftKey) return;
    const t = e.target;
    const inBlank = t.classList?.contains('gf-blank');
    const inOtherField = !inBlank && t !== document.getElementById('gf-seek')
        && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);
    if (inOtherField) return;
    if (inBlank && !(e.ctrlKey || e.metaKey)) return;
    if (!inBlank && (e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    gfSkip(e.key === 'ArrowLeft' ? -GF_ARROW_SKIP : GF_ARROW_SKIP);
}

// #gf-audio is a new element on each visit — mount() wires it.
let _gfRecovery = null;
function _wireGfAudioEvents() {
    const gfAudio = _gfAudioEl();
    if (!gfAudio) return;
    // Audio stuck mid-section (expired link, dropped stream) → reload from
    // a fresh link at the same spot (utils/audioRecovery.js). Not while the
    // src is being switched to the downloaded blob; a blob never needs it.
    if (_gfRecovery) _gfRecovery.detach();
    _gfRecovery = attachAudioRecovery(gfAudio, {
        isActive: () => !!_gfSection && !_gfSwapping,
        onNewUrl: (oldUrl, newUrl) => {
            if (_gfSection && _gfSection.audioUrl === oldUrl) _gfSection.audioUrl = newUrl;
            if (_gfBlobFor === oldUrl) _gfBlobFor = newUrl;
            // The background download died with the old link — start it again.
            if (!_gfBlobUrl) { _gfResetBlob(); _gfPrefetchAudio(newUrl); }
        },
        onGiveUp: () => toast('Không tải được audio — tải lại trang để nghe tiếp.', 'error'),
    });
    gfAudio.addEventListener('play',  () => { document.getElementById('gf-play-icon').className = 'fas fa-pause'; });
    gfAudio.addEventListener('pause', () => { if (!_gfSwapping) document.getElementById('gf-play-icon').className = 'fas fa-play'; });
    gfAudio.addEventListener('loadedmetadata', () => {
        const seek = document.getElementById('gf-seek');
        if (seek) seek.max = gfAudio.duration || 0;
        document.getElementById('gf-time-total').textContent = `${pad(Math.floor((gfAudio.duration||0)/60))}:${pad(Math.floor((gfAudio.duration||0)%60))}`;
    });
    gfAudio.addEventListener('timeupdate', () => {
        if (_gfSwapping) return; // src switch briefly reports 0 — don't flash the slider back
        _gfRenderTime(gfAudio.currentTime);
    });
}

// Leaving the Gap-fill screen without its ✕ (Back, another page): stop it.
function _stopGapFill() {
    if (!_gfSection) return;
    const gfAudio = _gfAudioEl();
    window.TranscriptSync?.detach(document.getElementById('gf-transcript'));
    if (gfAudio) { gfAudio.pause(); gfAudio.removeAttribute('src'); gfAudio.load(); }
    _gfResetBlob();
    _gfSection = null;
}

async function gfSubmit() {
    if (!_gfSection || _gfSubmitted) return;
    const inputs = Array.from(document.querySelectorAll('#gf-transcript .gf-blank'));
    if (!inputs.length) return;
    const answers = inputs.map(inp => ({ blankIndex: parseInt(inp.dataset.idx, 10), userAnswer: inp.value }));
    const btn = document.getElementById('gf-submit-btn');
    btn.disabled = true;
    btn.innerHTML = '⏳ Đang chấm...';
    try {
        const res = await fetch(`${API}/listening/gapfill/save-attempt`, {
            method: 'POST', headers: authH(),
            body: JSON.stringify({ sectionId: _gfSection._id, sectionTitle: _gfSection.title, partNumber: _gfSection.partNumber, answers })
        });
        const data = await safeJson(res);
        if (!data.success) { toast('Không chấm được bài, thử lại.', 'error'); btn.disabled = false; btn.innerHTML = '<i class="fas fa-check"></i> Nộp bài'; return; }
        _gfSubmitted = true;
        const byIdx = {};
        (data.answers || []).forEach(a => { byIdx[a.blankIndex] = a; });
        inputs.forEach(inp => {
            const g = byIdx[parseInt(inp.dataset.idx, 10)];
            if (!g) return;
            inp.readOnly = true;
            inp.classList.add(g.isCorrect ? 'gf-correct' : 'gf-wrong');
            if (!g.isCorrect) {
                const hint = document.createElement('span');
                hint.className = 'gf-answer-hint';
                hint.textContent = `→ ${g.correctAnswer}`;
                inp.insertAdjacentElement('afterend', hint);
            }
        });
        const resultBar = document.getElementById('gf-result-bar');
        resultBar.style.display = '';
        resultBar.innerHTML = `Bạn đúng <strong>${data.correctCount}/${data.totalBlanks}</strong> chỗ trống`;
        btn.innerHTML = '<i class="fas fa-check"></i> Đã nộp';
    } catch (e) {
        toast('Lỗi: ' + (e?.message || 'Không xác định'), 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-check"></i> Nộp bài';
    }
}

function gfRetry() {
    if (!_gfSection) return;
    _enterGapFillScreen(_gfSection);
}

function closeGapFillScreen() {
    const gfAudio = _gfAudioEl();
    window.TranscriptSync?.detach(document.getElementById('gf-transcript'));
    gfAudio.pause();
    gfAudio.removeAttribute('src');
    gfAudio.load();
    _gfResetBlob();
    _gfSection = null;
    showScreen('list');
}

/* ── Submit + grade ──────────────────────────────────────────────────── */
function submitLTPractice() {
    if (!_ltCleanSection || !_ltOrigSection) { toast('Lỗi: không tìm thấy dữ liệu bài luyện. Vui lòng tải lại trang.', 'error'); return; }
    _cancelListeningReviewCountdown();
    _doSubmitLTPractice().catch(e => { console.error('[submitLTPractice]', e); toast('Lỗi hiển thị kết quả: ' + e.message, 'error'); });
}
async function _doSubmitLTPractice() {

    // Fresh practice sessions (startPracticeSection -> _enterLTPracticeScreen)
    // no longer get correctAnswer/explanation in the initial fetch at all
    // (security fix — see backend/services/listeningService.js's
    // getPracticeSectionById: answers used to be visible in the Network tab
    // before the student had even pressed play), so fetch them now, at the
    // moment of submitting — the student has already committed their
    // answers, so this reveals nothing they haven't already locked in.
    // loadLTPracticeReview() (viewing a PAST submitted attempt) already
    // populates _ltOrigSection with real correctAnswer values from that
    // attempt's own history endpoint and sets _ltPracticeSubmitted=true
    // before this function could ever run again, so this fetch is skipped
    // for that path.
    const _ltFirstQ = _ltGetAllQs(_ltOrigSection)[0];
    if (_ltPracticeSectionId && _ltFirstQ && !_ltFirstQ.correctAnswer) {
        try {
            const keyRes = await fetch(`${API}/listening/practice/answer-key/${_ltPracticeSectionId}`, { headers: authH() });
            const keyData = await safeJson(keyRes);
            if (keyData.success && keyData.answerKey) {
                for (const group of _ltOrigSection.questionGroups || []) {
                    for (const q of group.questions || []) {
                        const key = keyData.answerKey[q.questionNumber];
                        if (key) { q.correctAnswer = key.correctAnswer; q.explanation = key.explanation; }
                    }
                }
            }
        } catch (e) { console.error('[_doSubmitLTPractice] answer-key fetch failed', e); }
        // Still no key → every answer would show "Sai" (the server re-grades
        // correctly, but the student only sees this screen). Keep the bài
        // open — the stopwatch keeps running — and let them press again.
        // (_ltGetAllQs returns copies — read the key back off the section.)
        if (!_ltGetAllQs(_ltOrigSection).some(q => q.correctAnswer)) {
            if (!window.AuthService.hasPremiumAccess()) { openUpgradeModal(); return; }
            toast('Không tải được đáp án — kiểm tra kết nối rồi bấm nộp bài lại.', 'error');
            return;
        }
    }

    const elapsed = _stopLTPracticeTimer();
    const allQ    = _ltGetAllQs(_ltOrigSection);
    const total   = allQ.length;
    let correct = 0, wrong = 0, skipped = 0;

    // Build reviewed groups: merge user answers + correctAnswer + isCorrect
    const reviewSection = JSON.parse(JSON.stringify(_ltOrigSection));
    for (const group of reviewSection.questionGroups || []) {
        const qs = group.questions || [];
        // TFNG/yes-no-ng never uses pool matching — each question has its own fixed answer
        const isTFNGLt = qs.some(q => ['true-false-ng', 'yes-no-ng'].includes(q.type));
        // "Choose TWO/THREE letters" clusters store one JSON array per
        // question — pool matching never finds it among single letters, so
        // (like the server's gradeQuestionGroups) they take the per-type
        // check below even with "Hoán đổi thứ tự" ticked.
        const isMultiLt = qs.some(q => q.type === 'multi-answer-group');
        if (group.interchangeableAnswers && qs.length > 0 && !isTFNGLt && !isMultiLt) {
            // Pool matching: đáp án trong nhóm có thể hoán đổi thứ tự (như backend)
            const remainingPool = qs.map(q => (q.correctAnswer || '').trim().toLowerCase());
            for (const q of qs) {
                const userAns = state.answers[q.questionNumber] || '';
                const poolIdx = userAns ? remainingPool.indexOf(userAns.trim().toLowerCase()) : -1;
                const isCorrect = poolIdx !== -1;
                if (isCorrect) remainingPool.splice(poolIdx, 1);
                if (!userAns || userAns === '[]') skipped++;
                else if (isCorrect) correct++;
                else wrong++;
                q.userAnswer = userAns;
                q.isCorrect  = isCorrect;
            }
        } else {
            for (const q of qs) {
                const qNum      = q.questionNumber;
                const userAns   = state.answers[qNum] || '';
                const correctAns= q.correctAnswer || '';
                let isCorrect   = false;
                if (!userAns || userAns === '[]') {
                    skipped++;
                } else if (q.type === 'multi-answer-group') {
                    try {
                        const uaArr = JSON.parse(userAns || '[]').map(x => x.toUpperCase().trim());
                        isCorrect = uaArr.includes(correctAns.toUpperCase().trim());
                    } catch { isCorrect = false; }
                    if (isCorrect) correct++; else wrong++;
                } else if (q.type === 'checkbox') {
                    try {
                        const a = JSON.parse(userAns).map(x => x.toLowerCase().trim()).sort();
                        const b = JSON.parse(correctAns || '[]').map(x => x.toLowerCase().trim()).sort();
                        isCorrect = JSON.stringify(a) === JSON.stringify(b);
                    } catch { isCorrect = false; }
                    if (isCorrect) correct++; else wrong++;
                } else {
                    const userLow = userAns.trim().toLowerCase();
                    const alts    = correctAns.split(/\s*\/\s*/).map(s => s.toLowerCase().trim()).filter(Boolean);
                    isCorrect     = alts.length > 0 ? alts.some(a => a === userLow) : false;
                    if (isCorrect) correct++; else wrong++;
                }
                q.userAnswer = userAns;
                q.isCorrect  = isCorrect;
            }
        }
    }

    const pct    = total ? Math.round(correct / total * 100) : 0;
    const barVar = pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'bad';

    // Time line
    const tm = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const ts = String(elapsed % 60).padStart(2, '0');
    const perQ = total ? Math.round(elapsed / total) : 0;
    const speed = perQ <= 45 ? '<i class="fas fa-bolt"></i> Rất nhanh' : perQ <= 80 ? 'Ổn' : 'Cần tăng tốc';
    const encourage = pct >= 80 ? 'Ôi học giỏi vậy? Đi dạy lại đi chứ 😏🔥'
                    : pct >= 60 ? 'Tạm ổn đó... nhưng mà Daniel biết bạn làm được hơn 👀'
                    : pct >= 40 ? 'Được hơn 40% rồi nhưng sai nhiều vậy là chưa ổn nha 🥲 Cày thêm đi!'
                    : 'Học cho đàng hoàng zô coiii 😤';
    const timeLine = `<div class="ls-rb-time">
            <span><i class="fas fa-clock"></i> Thời gian: <strong>${tm}:${ts}</strong></span>
            <span>${speed} · ${perQ}s/câu</span>
            <span style="font-style:italic">${encourage}</span>
        </div>`;

    // Re-render with review data
    const inner = document.getElementById('lt-practice-questions-inner');
    // Capture highlights made during practice before the innerHTML swap
    // below wipes them (review markup adds correct/wrong indicators the
    // live practice markup doesn't have, so raw HTML can't be reused).
    const savedQuestionHl = window.HighlightStore.extractTexts(inner.innerHTML);
    const ltPracImgSrc = pct >= 75 ? (window.memeSrc || String)('img/above7.5.jpg')
                        : pct >= 60 ? (window.memeSrc || String)('img/band_6_7.jpg')
                        : pct >= 50 ? (window.memeSrc || String)('img/listening_readingbelow60%25.jpg')
                        : pct >= 40 ? (window.memeSrc || String)('img/listening_readingbelow50%25.jpg')
                        : pct >= 30 ? (window.memeSrc || String)('img/listening_readingbelow40%25.jpg')
                        : pct >= 20 ? (window.memeSrc || String)('img/listening_readingbelow30%25.jpg')
                        : (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');
    let html = `<div class="ls-result-bar ls-result-bar--${barVar}">
            <img src="${ltPracImgSrc}" alt="" loading="lazy" style="display:block;width:100%;max-width:200px;border-radius:12px;margin:0 auto 12px;object-fit:cover">
            <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
                <span>Kết quả: <strong>${correct}/${total}</strong> câu đúng (${pct}%)</span>
                <span class="ls-rb-correct">● Đúng: ${correct}</span>
                <span class="ls-rb-wrong">● Sai: ${wrong}</span>
                <span class="ls-rb-skip">● Bỏ qua: ${skipped}</span>
            </div>${timeLine}
        </div>
        <div class="section-header-card">
            <div class="section-part-label">Section ${_ltPracticePartNum}</div>
            <div class="section-title-text">${escHtml(_ltOrigSection.title || '')}</div>
        </div>`;
    (reviewSection.questionGroups || []).forEach((group, gi) => {
        try { html += renderQuestionGroup(group, gi, true); }
        catch (e) { console.error('[lt-review] group', gi, e); }
    });

    inner.innerHTML = html;
    inner.scrollTop = 0;
    if (savedQuestionHl.length) window.HighlightStore.applyTexts(inner, savedQuestionHl);

    // Update Q-nav with correct/wrong/skipped colors
    const navPr = document.getElementById('lt-practice-q-nav');
    if (navPr) {
        navPr.innerHTML = _ltGetAllQs(reviewSection)
            .map(q => {
                const cls = !q.userAnswer ? 'skipped' : q.isCorrect ? 'correct' : 'wrong';
                return `<button class="q-nav-btn ${cls}" onclick="ltScrollToQ(${q.questionNumber})">${q.questionNumber}</button>`;
            })
            .join('');
    }

    // Show transcript panel (left side, like full-test review)
    const tp = document.getElementById('lt-practice-transcript-panel');
    const tb = document.getElementById('lt-practice-transcript-body');
    if (tp && tb) {
        if (_ltOrigSection.transcript) {
            tb.innerHTML = _ltOrigSection.transcript.split('\n').map(l =>
                l.trim() ? `<p style="margin-bottom:8px">${escHtml(l)}</p>` : '<br>'
            ).join('');
            tp.style.display = '';
            setupDictionaryDouble('lt-practice-transcript-body', 'listening', _ltDictGate);
            _ltSyncTranscript(tb, _ltOrigSection);
        } else {
            tp.style.display = 'none';
        }
    }

    _saveLtPracticeHighlightsToStorage();

    _ltPracticeSubmitted = true;
    // Auto-enable Dict lookup now that the transcript is visible — same
    // reasoning as goToReview(): the hint text promises double-click
    // works immediately, and a student who had Dict on while answering
    // (to look up words in the questions) would otherwise have it
    // silently switched off right as the transcript they actually want
    // to look words up in appears.
    setTool('dict', true);

    // Lưu kết quả lên server — server tự grade lại để đảm bảo tính chính xác
    const answersToSave = (reviewSection.questionGroups || []).flatMap(g =>
        (g.questions || []).map(q => ({
            questionNumber: q.questionNumber,
            userAnswer:    q.userAnswer || ''
        }))
    );
    if (_ltPracticeMode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
    _ltSavePracticeResult({
        clientKey:    _ltPracticeClientKey,
        sectionId:    _ltPracticeSectionId,
        sectionTitle: _ltOrigSection.title || '',
        partNumber:   _ltPracticePartNum || 1,
        answers:      answersToSave,
        timeTaken:    elapsed,
        // Test Simulation only — undefined for Practice, so the
        // backend takes the exact same plain-insert path it always has.
        attemptId: _ltPracticeMode === 'simulation' ? _ltPracticeSimAttemptId : undefined,
        // Highlights travel with the result (no attempt id to save them
        // under before this); once the id comes back they are keyed to it.
        highlights:   _collectLtPracticeHighlights(),
    });

    // Update footer
    document.getElementById('lt-practice-footer-btns').innerHTML = `
            <button class="${window.CourseReturn?.url() ? 'btn-primary' : 'btn-ghost'}" onclick="closeLTPractice()">${_ltExitLabel(true)}</button>
            <button class="${window.CourseReturn?.url() ? 'btn-ghost' : 'btn-primary'}" onclick="retryLTPractice()"><i class="fas fa-redo"></i> Làm lại bài này</button>`;
    _ltSetCdSkin(true, false); // review look for questions + footer
    window.setTimeBadge?.('lt-practice-time-badge', elapsed);

    // This screen already is the review — the button jumps to the first
    // question answered wrong (or skipped).
    if (window.showPostSubmitReminder) {
        const firstWrong = _ltGetAllQs(reviewSection).find(q => !q.isCorrect);
        window.showPostSubmitReminder({
            skill: 'listening',
            onReview: () => {
                if (firstWrong) ltScrollToQ(firstWrong.questionNumber);
                else inner.scrollTop = 0;
            },
        });
    }
} // end _doSubmitLTPractice

// Lưu kết quả luyện tập lên server và báo lỗi rõ ràng nếu thất bại.
// Cố ý KHÔNG tự động thử lại: /listening/practice/save luôn tạo bản ghi mới
// (không idempotent), nên gọi lại tự động có thể tạo bản ghi trùng lặp nếu
// request đầu tiên thực ra đã thành công ở server nhưng phản hồi bị mất.
async function _ltSavePracticeResult(payload) {
    try {
        const res = await fetch(`${API}/listening/practice/save`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authH() },
            body: JSON.stringify(payload)
        });
        const data = await safeJson(res);
        if (data && data.attemptId) {
            if (_ltPracticeClientKey === payload.clientKey && _ltPracticeSubmitted && !_ltSavedAttemptId) {
                // Still on this review — key the highlights to the attempt
                // (incl. any added while the request was in flight).
                window.HighlightStore.removeLocal(_ltHlStorageKey(payload.sectionId));
                _ltSavedAttemptId = data.attemptId;
                _saveLtPracticeHighlightsToStorage();
            } else if (payload.highlights) {
                window.HighlightStore.writeLocal(_ltAttemptHlStorageKey(data.attemptId), payload.highlights);
            }
        }
    } catch (e) {
        toast('Không thể lưu kết quả lên server. Vui lòng chụp màn hình lưu lại.', 'error');
    }
}

// Review transcript follows the audio: the sentence being spoken is
// highlighted (js/shared/transcript-sync.js; timing from the section fetch).
function _ltSyncTranscript(tb, section) {
    window.TranscriptSync?.attach({
        container: tb, audio,
        text: section?.transcript || '', timing: section?.transcriptTiming || '',
    });
}

// Footer exit button: "Về khóa học" when opened from a course lesson.
// done = on the result screen (a Mindset lesson then says "Bài tiếp theo")
function _ltExitLabel(done) {
    return window.CourseReturn ? window.CourseReturn.exitLabel(null, done) : '<i class="fas fa-arrow-left"></i> Chọn bài khác';
}

/* ── Close practice → back to section list ───────────────────────────── */
function closeLTPractice() {
    // Leaving without submitting must disarm proctoring too — only the
    // submit path did this before, so a Simulation "lẻ" attempt
    // abandoned via "Thoát" kept the badge, violation counting and
    // nav-lock armed indefinitely (BUG-108).
    if (_ltPracticeMode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    _clearLTPracticeTimer();
    _hideLTPracticeHUD();
    _ltPracticeSubmitted = false;
    _ltPracticeActive    = false;
    _ltSetCdSkin(false, false);
    const tpClose = document.getElementById('lt-practice-transcript-panel');
    if (tpClose) tpClose.style.display = 'none';
    window.TranscriptSync?.detach(document.getElementById('lt-practice-transcript-body'));
    setTool('none');
    audio.onended = null;
    audio.pause();
    audio.src = '';

    // Restore exam state
    if (_ltPracticeBackup) {
        state.answers      = _ltPracticeBackup.answers;
        state.currentTestId= _ltPracticeBackup.currentTestId;
        state.currentTest  = _ltPracticeBackup.currentTest;
        state.partIdx      = _ltPracticeBackup.partIdx;
        state.isReview     = _ltPracticeBackup.isReview;
        _ltPracticeBackup  = null;
    }
    _ltOrigSection = _ltCleanSection = null;

    // Opened from a course lesson (?returnTo=) — go back there, not to the list.
    if (window.CourseReturn?.go()) return;

    // The list reloads fresh; replaceState keeps correct URL without adding history entry
    // Back to the list tab the student came from ('all' or one section).
    const partNum = store.get().part ?? 'all';
    hReplace({ screen: 'list', mode: 'single', part: partNum }, '', _ltListUrl(partNum));
    showScreen('list');
    setListeningMode('lele', false, true);
}

/* ── Retry same section ───────────────────────────────────────────────── */
function retryLTPractice() {
    if (!_ltPracticeSectionId || !_ltPracticePartNum) return;
    const sectionId = _ltPracticeSectionId;
    const partNum   = _ltPracticePartNum;
    // Restore backup so _enterLTPracticeScreen can re-save it — all 5
    // fields, matching closeLTPractice()/handleLtPracticePopstate. Missing
    // partIdx/isReview here left the fresh _enterLTPracticeScreen() call
    // backing up isReview:false regardless of the real value (e.g. true
    // when this practice session was entered from exam review), silently
    // and permanently resetting state.isReview once this retry's session
    // eventually closes.
    if (_ltPracticeBackup) {
        state.answers      = _ltPracticeBackup.answers;
        state.currentTestId= _ltPracticeBackup.currentTestId;
        state.currentTest  = _ltPracticeBackup.currentTest;
        state.partIdx      = _ltPracticeBackup.partIdx;
        state.isReview     = _ltPracticeBackup.isReview;
        _ltPracticeBackup  = null;
    }
    startPracticeSection(sectionId, partNum);
}

/* ── Q-nav scroll for practice ───────────────────────────────────────── */
function ltScrollToQ(num) {
    let el = _ltFindQuestionEl(num);
    if (!el) {
        document.querySelectorAll('#lt-practice-questions-inner [data-cluster-start]').forEach(c => {
            const s = parseInt(c.dataset.clusterStart);
            const e = parseInt(c.dataset.clusterEnd);
            if (num >= s && num <= e) el = c;
        });
    }
    if (!el) return;
    const panel = document.getElementById('lt-practice-questions');
    if (panel) {
        const pr = panel.getBoundingClientRect();
        const er = el.getBoundingClientRect();
        panel.scrollTop += (er.top - pr.top) - 16;
    } else {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    el.classList.remove('q-scroll-flash');
    void el.offsetWidth;
    el.classList.add('q-scroll-flash');
    setTimeout(() => el.classList.remove('q-scroll-flash'), 950);
}

function _ltFindQuestionEl(num) {
    const inner = document.getElementById('lt-practice-questions-inner');
    if (!inner) return null;
    return inner.querySelector(`#qi-${num}`) || inner.querySelector(`#fi-${num}`) || inner.querySelector(`#q${num}`);
}

/* ── Full-test look for bài lẻ (css/cd-exam.css, "Bài lẻ" section) ───── */
// skin: logo, Part box and white bars for the whole visit; live: exam-
// style questions + the CD footer while answering (dropped once checked,
// so the review keeps its correct/wrong look). The Entrance Test embed
// never calls this and keeps its old look.
function _ltSetCdSkin(skin, live) {
    const scr = document.getElementById('screen-practice');
    if (!scr) return;
    scr.classList.toggle('cd-skin', !!skin);
    scr.classList.toggle('cd-live', !!(skin && live));
    // Tool buttons sit on the Part box when skinned, in the body's left
    // column otherwise.
    const tb = document.getElementById('lt-practice-toolbar');
    const dest = document.getElementById(skin ? 'cd-part-tools-pr' : 'lt-practice-body');
    if (tb && dest && tb.parentElement !== dest) dest.prepend(tb);
}
function _renderLtCdPartHeader(section, partNum) {
    const t = document.getElementById('cd-part-title-pr');
    const sub = document.getElementById('cd-part-sub-pr');
    if (!t || !sub || !section) return;
    const nums = _ltGetAllQs(section).map(q => q.questionNumber);
    t.textContent = lsPartBarTitle(section, partNum || section.partNumber || 1);
    sub.textContent = nums.length
        ? `Listen and answer questions ${Math.min(...nums)}–${Math.max(...nums)}`
        : 'Listen and answer the questions';
}
function _ltIsAnswered(n) {
    const filled = v => {
        if (!v) return false;
        try { const a = JSON.parse(v); return Array.isArray(a) ? a.length > 0 : true; } catch { return true; }
    };
    if (filled(state.answers[n])) return true;
    // Multi-answer clusters keep the answer on their first number.
    const c = [...document.querySelectorAll('#lt-practice-questions-inner [data-cluster-start]')]
        .find(el => n >= +el.dataset.clusterStart && n <= +el.dataset.clusterEnd);
    return !!c && filled(state.answers[+c.dataset.clusterStart]);
}
function _ltMarkCurrentQ(n) {
    document.querySelectorAll('#lt-practice-questions-inner .cd-current').forEach(x => x.classList.remove('cd-current'));
    const el = _ltFindQuestionEl(n);
    if (el) el.classList.add('cd-current');
}
function _mountLtCdFooter(section, partNum) {
    const el = document.getElementById('lt-practice-cd-footer');
    if (!el || !window.CDFooter || !section) return;
    window.CDFooter.mount(el, {
        parts: [{
            label: `Part ${partNum || section.partNumber || 1}`,
            questions: _ltGetAllQs(section).map(q => q.questionNumber).sort((a, b) => a - b),
        }],
        btnId: n => `ltcdq-${n}`,
        isAnswered: _ltIsAnswered,
        onJump: n => { ltScrollToQ(n); _ltMarkCurrentQ(n); },
        onSubmit: submitLTPractice,
        submitLabel: 'Kiểm tra đáp án',
    });
    if (!el._cdTracking) {
        el._cdTracking = true;
        const panel = document.getElementById('lt-practice-questions');
        const onTouch = e => {
            if (!document.getElementById('screen-practice')?.classList.contains('cd-live')) return;
            const host = e.target.closest('[data-qnum], [id^="qi-"]');
            const n = host ? parseInt(host.dataset.qnum || host.id.slice(3), 10) : NaN;
            if (!n) return;
            window.CDFooter.setCurrent(n);
            _ltMarkCurrentQ(n);
        };
        panel?.addEventListener('focusin', onTouch);
        panel?.addEventListener('click', onTouch);
    }
}

function confirmCloseLTPractice() { openModal('modal-lt-practice-exit'); }

/* ── Practice history — now the same combined Full đề + Bài lẻ modal ── */
function showLTPracticeHistoryModal() { return window.showHistoryModal(); }

async function loadLTPracticeReview(attemptId) {
    closeModal('modal-history');
    try {
        const res  = await fetch(`${API}/listening/practice/history/${encodeURIComponent(attemptId)}`, { headers: authH() });
        const data = await safeJson(res);
        if (!data.success || !data.section) { toast('Không tải được bài đã làm.', 'error'); return; }
        const { attempt, section } = data;

        // The history endpoint no longer ships the answer key (backend
        // getPracticeHistoryDetail — P1 fix). Re-fetch it from the
        // requirePremium-gated answer-key endpoint, exactly like
        // _doSubmitLTPractice(). A free/expired user gets 403 → keyMap
        // stays empty → the review shows their answers + score without
        // correct-answer hints.
        const keyMap = {};
        try {
            const keyRes  = await fetch(`${API}/listening/practice/answer-key/${attempt.sectionId}`, { headers: authH() });
            const keyData = await safeJson(keyRes);
            if (keyData.success && keyData.answerKey) Object.assign(keyMap, keyData.answerKey);
        } catch (e) { /* 403 for lapsed access, or transient — degrade to no key */ }

        // Highlights of this attempt (see _saveLtPracticeHighlightsToStorage):
        // the server copy or this browser's, whichever is newer. An attempt
        // saved before highlights were stored per attempt has neither —
        // fall back to the old per-section local copy then (and pin it to
        // this attempt).
        const HS = window.HighlightStore;
        let localLtHl = HS.readLocal(_ltAttemptHlStorageKey(attempt._id));
        if (!localLtHl && !attempt.highlights) {
            localLtHl = HS.readLocal(_ltHlStorageKey(attempt.sectionId));
            if (localLtHl) { localLtHl.ts = 0; HS.writeLocal(_ltAttemptHlStorageKey(attempt._id), localLtHl); }
        }
        const savedLtPart = window.HighlightStore.choose('listening-practice', attempt._id, localLtHl, attempt.highlights)?.parts?.[0] || null;

        // Build reviewSection: merge saved answers onto the full section
        const reviewSection = JSON.parse(JSON.stringify(section));
        const answerMap = {};
        (attempt.answers || []).forEach(a => { answerMap[a.questionNumber] = a; });

        for (const group of reviewSection.questionGroups || []) {
            for (const q of group.questions || []) {
                const saved = answerMap[q.questionNumber];
                q.userAnswer = saved?.userAnswer || '';
                q.isCorrect  = saved?.isCorrect  || false;
                // correctAnswer/explanation no longer come from the history
                // response — take them from the premium-gated key fetch
                // above (empty for a lapsed-access user). Prefer the
                // attempt's frozen value if an older payload still has it.
                const k = keyMap[q.questionNumber];
                if (saved?.correctAnswer !== undefined) q.correctAnswer = saved.correctAnswer;
                else if (k?.correctAnswer !== undefined) q.correctAnswer = k.correctAnswer;
                if (k?.explanation !== undefined) q.explanation = k.explanation;
            }
        }

        // Enter the practice screen in "review from history" mode
        _ltOrigSection       = section;
        _ltCleanSection      = reviewSection;
        _ltPracticePartNum   = attempt.partNumber;
        _ltPracticeSectionId = attempt.sectionId;
        _ltSavedAttemptId    = attempt._id; // highlights added in this review save to it
        _ltPracticeSubmitted = true;
        _ltPracticeActive    = true;  // needed so closeLTPractice cleans up correctly

        // Backup current state
        _ltPracticeBackup = {
            answers:       { ...state.answers },
            currentTestId: state.currentTestId,
            currentTest:   state.currentTest,
            partIdx:       state.partIdx,
            isReview:      state.isReview
        };
        state.answers = Object.fromEntries(
            (attempt.answers || []).map(a => [a.questionNumber, a.userAnswer || ''])
        );

        // Show practice screen
        showScreen('practice');
        window.setTimeBadge?.('lt-practice-time-badge', attempt.timeTaken);
        _ltSetCdSkin(true, false);
        _renderLtCdPartHeader(section, attempt.partNumber);
        document.getElementById('lt-practice-title').innerHTML = `<i class="fas fa-headphones"></i> Xem lại – ${escHtml(section.title || `Section ${attempt.partNumber}`)}`;

        const pct    = attempt.totalQuestions ? Math.round(attempt.correctCount / attempt.totalQuestions * 100) : 0;
        const barVar = pct >= 70 ? 'good' : pct >= 40 ? 'mid' : 'bad';
        const tm = String(Math.floor(attempt.timeTaken / 60)).padStart(2, '0');
        const ts = String(attempt.timeTaken % 60).padStart(2, '0');
        const ltHistImgSrc = pct >= 75 ? (window.memeSrc || String)('img/above7.5.jpg')
                            : pct >= 60 ? (window.memeSrc || String)('img/band_6_7.jpg')
                            : pct >= 50 ? (window.memeSrc || String)('img/listening_readingbelow60%25.jpg')
                            : pct >= 40 ? (window.memeSrc || String)('img/listening_readingbelow50%25.jpg')
                            : pct >= 30 ? (window.memeSrc || String)('img/listening_readingbelow40%25.jpg')
                            : pct >= 20 ? (window.memeSrc || String)('img/listening_readingbelow30%25.jpg')
                            : (window.memeSrc || String)('img/listening_readingbelow20%25.jpg');

        let html = `<div class="ls-result-bar ls-result-bar--${barVar}">
                <img src="${ltHistImgSrc}" alt="" loading="lazy" style="display:block;width:100%;max-width:200px;border-radius:12px;margin:0 auto 12px;object-fit:cover">
                <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
                    <span>Kết quả: <strong>${attempt.correctCount}/${attempt.totalQuestions}</strong> câu đúng (${pct}%)</span>
                    <span class="ls-rb-correct">● Đúng: ${attempt.correctCount}</span>
                    <span class="ls-rb-wrong">● Sai: ${attempt.wrongCount}</span>
                    <span class="ls-rb-skip">● Bỏ qua: ${attempt.skippedCount}</span>
                </div>
                <div class="ls-rb-time">
                    <i class="fas fa-clock"></i> Thời gian: <strong>${tm}:${ts}</strong>
                    &nbsp;·&nbsp; ${new Date(attempt.submittedAt).toLocaleDateString('vi-VN')}
                </div>
            </div>
            <div class="section-header-card">
                <div class="section-part-label">Section ${attempt.partNumber}</div>
                <div class="section-title-text">${escHtml(section.title || '')}</div>
            </div>`;
        (reviewSection.questionGroups || []).forEach((group, gi) => {
            html += renderQuestionGroup(group, gi, true);
        });

        const inner = document.getElementById('lt-practice-questions-inner');
        inner.innerHTML = html;
        inner.scrollTop = 0;
        if (savedLtPart?.q?.length) window.HighlightStore.applyTexts(inner, savedLtPart.q);
        // Opened straight from history, this panel never went through
        // _enterLTPracticeScreen() — bind lookup here too, or double-click
        // on a question / explanation does nothing.
        setupDictionaryDouble('lt-practice-questions', 'listening', _ltDictGate);

        // Show transcript if available
        const tp = document.getElementById('lt-practice-transcript-panel');
        const tb = document.getElementById('lt-practice-transcript-body');
        if (tp && tb) {
            if (section.transcript) {
                tb.innerHTML = section.transcript.split('\n').map(l =>
                    l.trim() ? `<p style="margin-bottom:8px">${escHtml(l)}</p>` : '<br>'
                ).join('');
                if (savedLtPart?.p?.length) HS.apply(tb, savedLtPart.p);
                tp.style.display = '';
                setupDictionaryDouble('lt-practice-transcript-body', 'listening', _ltDictGate);
                _ltSyncTranscript(tb, section);
            } else {
                tp.style.display = 'none';
            }
        }

        // Q-nav: build scroll buttons for review with correct/wrong/skipped colors
        const nav = document.getElementById('lt-practice-q-nav');
        if (nav) {
            nav.innerHTML = _ltGetAllQs(reviewSection)
                .map(q => {
                    const cls = !q.userAnswer ? 'skipped' : q.isCorrect ? 'correct' : 'wrong';
                    return `<button class="q-nav-btn ${cls}" onclick="ltScrollToQ(${q.questionNumber})">${q.questionNumber}</button>`;
                })
                .join('');
        }

        // Set up audio so user can replay while reviewing
        audio.pause();
        audio.src = section.audioUrl || '';
        if (section.audioUrl) {
            audio.load();
            const prBtn = document.getElementById('play-btn-pr');
            if (prBtn) prBtn.innerHTML = '<i class="fas fa-play"></i>';
        }

        _hideLTPracticeHUD();
        document.getElementById('lt-practice-footer-btns').innerHTML = `
                <button class="btn-ghost" onclick="closeLTPractice()"><i class="fas fa-arrow-left"></i> Chọn bài khác</button>
                <button class="btn-primary" onclick="retryLTPractice()"><i class="fas fa-redo"></i> Làm lại bài này</button>`;

        // Same as the post-submit screen and goToReview(): the transcript's
        // "Double-click a word to look it up" hint should work right away.
        setTool('dict', true);

        _mountInlineReviews('listening-practice', attemptId, _ltGetAllQs(reviewSection), 'lt-practice-questions-inner');
    } catch (e) {
        console.error(e);
        // Backend detected the section behind this review was permanently
        // deleted and already auto-resolved the pending review for it —
        // refresh the banner/popup so it stops pointing at this now-cleared
        // item (a student stuck here previously had no way forward: every
        // "Tiếp tục Review" click retried this exact same unloadable attempt).
        if (e && e.status === 410 && e.body && e.body.code === 'CONTENT_REMOVED') {
            toast('Bài nghe này đã bị gỡ khỏi hệ thống — đã tự động bỏ qua review này.', 'info');
            if (typeof _checkPendingReviewBanner === 'function') _checkPendingReviewBanner();
        } else {
            toast('Không tải được bài đã làm.', 'error');
        }
    }
}

function copyLtPracticeLink(sectionId, partNum) {
    const url = `${location.origin}/app/listening?sectionId=${sectionId}&part=${partNum}`;
    navigator.clipboard.writeText(url).then(
        () => toast('Link bài lẻ đã được sao chép!', 'success'),
        () => toast('Không thể sao chép link', 'error')
    );
}

// Browser Back while a "Bài lẻ" practice is open: close it (no confirm —
// like closing the tab; the old page's handleLtPracticePopstate).
// Returns false (no practice open), true, or 'left' (opened from a course
// lesson: on the way back there).
function _ltPracticePopstate() {
    if (!_ltPracticeActive) return false;
    // A Simulation "lẻ" attempt left this way must disarm proctoring too.
    if (_ltPracticeMode === 'simulation' && !_ltPracticeSubmitted && window.ExamProctor) window.ExamProctor.stop();
    // closeLTPractice()/forceExit() both do this on exit — without it,
    // leaving LT Practice via the browser Back button (rather than the
    // in-page close button) leaves the page stuck in fullscreen with the
    // toolbar hidden even though the section list is now showing.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    _clearLTPracticeTimer();
    _hideLTPracticeHUD();
    _ltPracticeSubmitted = false;
    _ltPracticeActive    = false;
    _ltSetCdSkin(false, false);
    const tp = document.getElementById('lt-practice-transcript-panel');
    if (tp) tp.style.display = 'none';
    window.TranscriptSync?.detach(document.getElementById('lt-practice-transcript-body'));
    setTool('none');
    audio.onended = null;
    audio.pause();
    audio.src = '';
    if (_ltPracticeBackup) {
        state.answers       = _ltPracticeBackup.answers;
        state.currentTestId = _ltPracticeBackup.currentTestId;
        state.currentTest   = _ltPracticeBackup.currentTest;
        state.partIdx       = _ltPracticeBackup.partIdx;
        state.isReview      = _ltPracticeBackup.isReview;
        _ltPracticeBackup   = null;
    }
    _ltOrigSection = _ltCleanSection = null;
    // Browser Back from a practice opened by a course lesson → that lesson.
    if (window.CourseReturn?.go()) return 'left';
    return true;
}

// A full test is being answered right now (its screen is up, not submitted).
function _examLive() {
    return !!(state.currentTestId && !state.submitted && !state.isReview
        && document.getElementById('screen-exam')?.classList.contains('active'));
}

// Leaving a running full test without "Thoát" (Back, another app page):
// what forceExit() does minus the screen change — answers + audio position
// saved for the "Tiếp tục" banner, audio and timers stopped.
function _pauseLiveExam() {
    if (!_examLive()) return false;
    if (state.mode === 'simulation' && !_mockMode && window.ExamProctor) window.ExamProctor.stop();
    saveExamToStorage();
    setToolExam('none');
    clearInterval(_asoTimer);
    _cancelListeningReviewCountdown();
    clearInterval(_saveInterval);
    _saveInterval = null;
    if (audio) audio.pause();
    window.onbeforeunload = null;
    return true;
}

/* ══════════════════════════════════════════════════════════════════════
   MOUNT / UNMOUNT — Listening.jsx
   The module outlives the page (it stays loaded when the student opens
   another app page), so every visit starts from a clean state and every
   listener/global this page adds goes away when it closes.
══════════════════════════════════════════════════════════════════════ */
let _alive = false;
let _restoreGlobals = null;

// Called from the question/footer/card markup built as HTML strings
// (onclick="pickRadio(…)"), exactly as on the old page.
const INLINE_HANDLERS = {
    pickRadio, toggleCheckbox, toggleMultiAnswer, saveText,
    dzOver, dzDrop, dzClick, clearDz, updateDropZone,
    ltDragStart, ltClickMOChip, ltDropMO, ltClickSCChip, ltDropSC, ltClearDragDrop,
    switchPart, scrollToQ, jumpToTime, ltScrollToQ,
    closeLTPractice, submitLTPractice, retryLTPractice, startPracticeSection, startGapFillSection,
    loadPracticeSections, reviewFromHistory, goToStartTest, copyTestLink, copyLtPracticeLink,
    gfSaveWordBank, _goToPendingReview, loadLTPracticeReview, showHistoryModal,
    showScreen, openModal, closeModal,
    // Top-level names of listening.js that listening-warmup.js /
    // listening-tips.js / listening-tips-practice.js read as globals
    // (classic scripts share one scope)
    API, authH, safeJson,
};

function _exposeGlobals(obj) {
    const before = {};
    Object.keys(obj).forEach(k => { before[k] = Object.prototype.hasOwnProperty.call(window, k) ? window[k] : undefined; window[k] = obj[k]; });
    return () => Object.keys(obj).forEach(k => { if (before[k] === undefined) delete window[k]; else window[k] = before[k]; });
}

// js/shared/course-return.js reads ?returnTo= once, when it loads — an app
// visit can come later than that, so read it again for this one.
function _refreshCourseReturn() {
    let url = null;
    try {
        const raw = new URLSearchParams(location.search).get('returnTo');
        if (raw && /^\/(?![\/\\])/.test(raw) && !/[\u0000-\u001f\u007f\s\\]/.test(raw)) {
            const u = new URL(raw, location.origin);
            if (u.origin === location.origin) url = u.pathname + u.search + u.hash;
        }
    } catch (e) { /* no return link */ }
    window.CourseReturn = {
        url: () => url,
        exitLabel: (fallback, done) => {
            if (done && url && /[?&]after=/.test(url)) return 'Bài tiếp theo <i class="fas fa-arrow-right"></i>';
            return url ? '<i class="fas fa-graduation-cap"></i> Về khóa học'
                : '<i class="fas fa-arrow-left"></i> ' + (fallback || 'Chọn bài khác');
        },
        go: () => {
            if (!url) return false;
            window.onbeforeunload = null;
            location.href = url;
            return true;
        },
    };
}

function _resetState() {
    Object.assign(state, {
        tests: [], currentTestId: null, currentTest: null, attemptId: null, pendingTestId: null,
        answers: {}, dragItem: null, partIdx: 0, isReview: false, reviewResult: null, tool: 'none',
        dictWord: '', dictMeaning: '', dictExample: '', submitted: false, startTime: null,
        mode: 'practice', parts: null, audioPartIdx: null, inlineReviewCtx: null,
        reviewAnswerKeyWithheld: false, _justHighlighted: false,
    });
    _partAudioPos = {};
    for (const k in partHlCache) delete partHlCache[k];
    for (const k in partHlCacheRv) delete partHlCacheRv[k];
    _pendingHl = {};
    _mockMode = false;
    _saveInterval = null;
    _asoTimer = null;
    _reviewTimer = null;
    // Elements cached by id belong to the previous visit's markup
    _audioSeekEl = _audioSeekRvEl = _audioSeekPrEl = null;
    _cdRemainingEl = null;
    for (const k in _timeDisplayElCache) delete _timeDisplayElCache[k];
    _prevVolume = 1;
    _listeningHistoryLimit = LISTENING_HISTORY_STEP;
    _pendingListeningReview = null;
    _checkingPendingReviewBanner = false;
    _ltOrigSection = _ltCleanSection = null;
    _ltPracticePartNum = _ltPracticeSectionId = _ltPracticeClientKey = null;
    _ltPracticeBackup = null;
    _ltPracticeTimer = null;
    _ltPracticeSubmitted = false;
    _ltPracticeActive = false;
    _ltPracticeMode = 'practice';
    _ltPracticeSimAttemptId = null;
    _ltSavedAttemptId = null;
    _ltAutoPlayTimer = null;
    _gfSection = null;
    _gfSubmitted = false;
    _gfSpeedIdx = 0;
    _gfGlossLoading = false;
    _gfDragging = false;
}

export function mount() {
    _alive = true;
    _resetState();
    store.reset();
    _refreshCourseReturn();
    // Each visit is a page load of the old site: "opened straight onto a test"
    // (sticky Chọn chế độ popup, no tour) is read from this visit's URL.
    window.RouteParams?.newVisit?.();
    window.ExamModeSelect?.newVisit?.();
    // listening-tips.js keeps "already loaded" — its panel is new markup now
    window.resetListeningTips?.();
    _restoreGlobals = _exposeGlobals(INLINE_HANDLERS);

    audio = document.getElementById('audio-player');
    _wireGfAudioEvents();
    // Own Tra từ toggle + Highlight tool decide lookups here — keep the page-wide
    // double-click fallback in js/shared/dictionary-lookup.js out of it.
    window.__ewsDictFallbackOff = true;
    window.__ewsExamActive = _examActive;

    document.addEventListener('keydown', _onKeydown);
    document.addEventListener('keydown', _onGfKeydown);
    document.addEventListener('mousedown', _onDocMousedown);
    document.addEventListener('click', _onDocClick);
    document.addEventListener('mouseup', _onHlMouseup);
    document.addEventListener('hl:willChange', _onHlWillChange);
    document.addEventListener('hl:changed', _onHlChanged);
    document.addEventListener('fullscreenchange', _onFullscreenChange);
    window.addEventListener('popstate', _onPopState);

    init().catch(e => { console.error('[listening init]', e); });
}

// Leaving /app/listening for another app page. A running test is kept the
// way closing the tab kept it: answers stay saved for the "Tiếp tục" banner.
export function unmount() {
    _alive = false;
    if (_embedCleanup) { _embedCleanup(); _embedCleanup = null; }
    leave();
    if (window.ExamProctor && window.ExamProctor.isActive()) window.ExamProctor.stop();
    window.onbeforeunload = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (_audioRecovery) { _audioRecovery.detach(); _audioRecovery = null; }
    if (_gfRecovery) { _gfRecovery.detach(); _gfRecovery = null; }
    _stopClip();
    if (audio) { audio.onended = null; audio.pause(); audio.removeAttribute('src'); }
    _stopGapFill();
    _clearLTPracticeTimer();
    clearInterval(_asoTimer);
    clearInterval(_saveInterval);
    _saveInterval = null;
    window.TranscriptSync?.detach(document.getElementById('transcript-body'));
    window.TranscriptSync?.detach(document.getElementById('lt-practice-transcript-body'));
    if ('mediaSession' in navigator) {
        for (const action of ['pause', 'stop', 'play']) {
            try { navigator.mediaSession.setActionHandler(action, null); } catch (_) {}
        }
    }

    document.removeEventListener('keydown', _onKeydown);
    document.removeEventListener('keydown', _onGfKeydown);
    document.removeEventListener('mousedown', _onDocMousedown);
    document.removeEventListener('click', _onDocClick);
    document.removeEventListener('mouseup', _onHlMouseup);
    document.removeEventListener('hl:willChange', _onHlWillChange);
    document.removeEventListener('hl:changed', _onHlChanged);
    document.removeEventListener('fullscreenchange', _onFullscreenChange);
    window.removeEventListener('popstate', _onPopState);
    delete window.__ewsDictFallbackOff;
    delete window.__ewsExamActive;
    if (_restoreGlobals) { _restoreGlobals(); _restoreGlobals = null; }
    if (window.HighlightStore?.flush) window.HighlightStore.flush();

    // Added to <body> by the engine (the done overlay is moved there)
    ['submit-loading-overlay', 'listening-review-banner', 'listening-done-overlay'].forEach(id => document.getElementById(id)?.remove());
    closeDictPopup();
    document.body.classList.remove('tool-hl', 'eye-protection', 'cd-exam-on');
    document.body.style.cursor = '';
    document.documentElement.style.removeProperty('--ls-font-size');
    if (window.EwdActivity) window.EwdActivity.set(null);
    if (typeof window.showTopNav === 'function') window.showTopNav();
    if (window.ReviewInline?.setContext) window.ReviewInline.setContext(null);
    audio = null;
}

// The student confirmed leaving mid-test (Listening.jsx's "Rời trang"):
// stop the audio and clocks now — the page stays mounted until the next
// route has loaded, and a still-live test would make its blocker catch the
// next click too.
export function leave() {
    _pauseLiveExam();
    if (_ltPracticeActive && !_ltPracticeSubmitted) {
        _clearLTPracticeTimer();
        if (_ltPracticeMode === 'simulation' && window.ExamProctor) window.ExamProctor.stop();
        _ltPracticeSubmitted = true; // no longer live: the next click is not asked again
        if (audio) audio.pause();
    }
}

// Is a test / section being answered right now (Listening.jsx asks before
// a menu link or Back leaves the page)?
export function isLive() {
    return !!liveKind();
}
// 'exam' (saved for "Tiếp tục làm") | 'practice' (a Bài lẻ section: not saved) | null
export function liveKind() {
    if (_examLive()) return 'exam';
    return _ltPracticeActive && !_ltPracticeSubmitted ? 'practice' : null;
}

// Review screen "Về trang chủ": back to the list, its audio stops.
function reviewHome() {
    if (audio) audio.pause();
    showScreen('list');
}

// ── Used by the React list screen + screens markup ─────────────────────
export {
    setListeningMode, loadPracticeSections, startPracticeSection, startGapFillSection, goToStartTest,
    reviewFromHistory, resumeExam, dismissResume, showHistoryModal, copyTestLink, copyLtPracticeLink,
    loadTestList, _goToPendingReview as goToPendingReview,
    confirmExit, forceExit, confirmSubmit, submitExam, closeModal, toggleFullscreen, toggleSettings,
    toggleEyeProtection, setFontSize, setTool, setToolExam, translateSelected, closeTranslatePopup,
    togglePlay, skipAudio, onSeekInput, setSpeed, setVolume, toggleMute, examPlayBtn, startReadingTime,
    continueToReadingFromMock, goToReview, showScreen, reviewHome, confirmCloseLTPractice, closeLTPractice,
    submitLTPractice, gfTogglePlay, gfSkip, gfSeekInput, gfSeekCommit, gfCycleSpeed, closeGapFillScreen,
    gfRetry, gfSubmit,
};
