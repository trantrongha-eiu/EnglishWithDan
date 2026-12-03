// Test đầu vào — the exam logic of /test-dau-vao (was js/entrance-test.js),
// kept outside React like pages/shadowing/controller.js: this module owns the
// attempt, the timers, autosave, the proctor and the Speaking recorder, and
// publishes a `view` snapshot that pages/EntranceTest.jsx renders.
//
// Server timestamps are the only source of truth for timing: the countdown
// is a display; every GET/POST re-syncs against serverNow/sectionExpiresAt,
// and the backend finalizes an expired section on its own when any request
// arrives after the deadline. Backend: services/entranceTestService.js,
// routes/entranceTest.js.

export const SECTION_ORDER = ['grammar', 'reading', 'listening', 'writing', 'speaking'];
export const SECTION_LABEL = { grammar: 'Grammar', reading: 'Reading', listening: 'Listening', writing: 'Writing', speaking: 'Speaking' };
export const SECTION_ICON = { grammar: 'fa-spell-check', reading: 'fa-book-open', listening: 'fa-headphones', writing: 'fa-pen-nib', speaking: 'fa-microphone' };

const API = () => (window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api';
const authHeader = () => (window.AuthService ? window.AuthService.authHeader() : {});

export function apiFetch(path, opts = {}) {
  return fetch(API() + path, { headers: { 'Content-Type': 'application/json', ...authHeader() }, ...opts })
    .then((res) => window.ApiClient.handleResponse(res));
}

export function toast(msg, kind, ms) {
  if (window.toast) window.toast(msg, kind, ms);
  else if (kind === 'error') window.alert(msg);
}

export const isLoggedIn = () => !!(window.AuthService && window.AuthService.isLoggedIn());
export const currentUser = () => (window.AuthService && window.AuthService.getUser ? window.AuthService.getUser() : null);
export const isGuest = () => { const u = currentUser(); return !!(u && u.role === 'guest'); };

// Default order; each attempt also reports its own (attempt.sectionOrder) —
// attempts started before Speaking existed end after Writing.
export const sectionOrderOf = (attempt) => (attempt && attempt.sectionOrder && attempt.sectionOrder.length ? attempt.sectionOrder : SECTION_ORDER);
export const isLastSection = (attempt, section) => { const o = sectionOrderOf(attempt); return o[o.length - 1] === section; };

export const fmtClock = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
};

const BUSY_TITLE = { writing: 'Đang nộp bài Writing…', speaking: 'Đang nộp bài Speaking…' };

const SP_IDLE_VIEW = {
  btn: 'idle', status: 'Nhấn để ghi âm', statusLive: false, prepVisible: false, prepClock: '1:10',
  elapsedVisible: false, elapsed: '0:00', countdownVisible: false, speakLeft: '3:00', interim: '', transcript: '', readOnly: false,
};

function createController() {
  let view = {
    screen: 'landing',
    loggedIn: isLoggedIn(),
    guest: isGuest(),
    user: currentUser(),
    structure: null,          // { sections, totalMinutes }
    available: true,
    history: null,            // attempts, logged-in only
    startBusy: false,
    attemptId: null,
    attempt: null,
    mounted: null,            // "<attemptId>:<section>" the runner shows
    timer: { text: '--:--', warn: false, danger: false },
    submitDisabled: false,
    busy: null,               // { title, sub } while a submit is in flight
    doneModal: false,
    result: null,             // { loading } | { error } | { data }
    wide: false,
    embedReady: false,
    sp: SP_IDLE_VIEW,
  };
  const listeners = new Set();
  const set = (patch) => { view = { ...view, ...patch }; listeners.forEach((l) => l()); };
  const setSp = (patch) => set({ sp: { ...view.sp, ...patch } });

  const state = {
    attemptId: null, attempt: null, serverOffsetMs: 0,
    timerHandle: null, heartbeatHandle: null,
    saveTimers: {}, pendingSaves: {},
    submitting: false, pendingDoneAnnounce: false, currentSectionExpiresAt: 0,
  };

  // ── Screens ────────────────────────────────────────────────────────
  function showScreen(screen) {
    const patch = { screen };
    if (screen !== 'runner') patch.wide = false;
    set(patch);
    document.body.classList.toggle('et-running', screen === 'runner'); // hides the public header's "Trang chủ" link mid-test
  }

  // Full-screen overlay that blocks every click/keypress while a section
  // submit is in flight (a double click, or the timer firing at the same
  // moment, once sent several submits).
  function showBusy(title, sub) {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    set({ busy: { title: title || 'Đang nộp bài…', sub: sub || 'Vui lòng không tắt hoặc tải lại trang.' } });
  }
  const hideBusy = () => { if (view.busy) set({ busy: null }); };

  // The result has its own address (?result=<attemptId>) so it can be
  // refreshed / bookmarked; the landing drops it again.
  function setResultUrl(attemptId) {
    try {
      const params = new URLSearchParams(location.search);
      if (attemptId) params.set('result', attemptId); else params.delete('result');
      const qs = params.toString();
      const url = location.pathname + (qs ? '?' + qs : '');
      if (url !== location.pathname + location.search) history.replaceState(null, '', url);
    } catch { /* old browser */ }
  }

  // ── Landing ────────────────────────────────────────────────────────
  function refreshUser() { set({ loggedIn: isLoggedIn(), guest: isGuest(), user: currentUser() }); }

  function initLanding() {
    showScreen('landing');
    setResultUrl(null);
    refreshUser();
    // Public: the structure table shows before the visitor signs in.
    apiFetch('/entrance-test').then((d) => {
      set({ structure: { sections: d.sections || [], totalMinutes: d.totalMinutes || 70 }, available: !!d.available });
    }).catch(() => {});
    if (!isLoggedIn()) return; // the guest form's submit continues from here
    apiFetch('/entrance-test/history').then((d) => set({ history: d.attempts || [] })).catch(() => {});
  }

  // Visitor without an account: name + phone → POST /entrance-test/guest
  // returns a token limited to this test (backend middleware/auth.js).
  function guestLogin(name, phone, hp) {
    return apiFetch('/entrance-test/guest', {
      method: 'POST', body: JSON.stringify({ name, phone, hp_check: hp || '' }),
    }).then((d) => {
      window.AuthService.login(d.token, d.user);
      document.body.classList.add('et-public');
      initLanding();
      toast('Xin chào ' + name + '! Đọc kỹ hướng dẫn rồi bấm "Bắt đầu làm bài".', 'success', 5000);
      setTimeout(() => {
        const start = document.getElementById('et-start-btn');
        if (start && start.scrollIntoView) start.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 0);
    });
  }

  function switchCandidate(name) {
    // A guest has no password to come back with: this device's token is the
    // only way back to their results, so ask first.
    const msg = 'Đổi thí sinh? Thiết bị này sẽ không còn xem được lịch sử / kết quả của ' + name + '.';
    if (window.confirm(msg)) { window.AuthService.clearSession(); location.reload(); }
  }

  function startOrResume() {
    if (view.startBusy) return;
    set({ startBusy: true });
    // Proctored: on desktop the student shares their entire screen first so
    // each strike can carry a screenshot (shared/proctor-capture.js).
    const gate = window.ProctorCapture ? window.ProctorCapture.ensureShare({ cancelable: true }) : Promise.resolve(true);
    gate.then((ok) => {
      if (!ok) { set({ startBusy: false }); return; }
      startAttempt();
    });
  }

  function startAttempt() {
    apiFetch('/entrance-test/start', { method: 'POST' }).then((d) => {
      state.attemptId = d.attemptId;
      set({ attemptId: d.attemptId });
      loadRunner();
    }).catch((e) => {
      set({ startBusy: false });
      if (e && e.status === 429) {
        const mins = Math.max(1, Math.ceil(((e.body && e.body.cooldownSeconds) || 300) / 60));
        toast('Bạn vừa bị huỷ một lượt Test đầu vào do vi phạm giám sát. Vui lòng đợi khoảng ' + mins + ' phút.', 'error', 7000);
        return;
      }
      toast((e && e.message) || 'Không thể bắt đầu Test đầu vào', 'error');
    });
  }

  function viewHistoryResult(id) {
    state.attemptId = id;
    set({ attemptId: id });
    openResult();
  }

  // ── Runner ─────────────────────────────────────────────────────────
  // Retries transient failures (a network blip, a Render cold start) instead
  // of bouncing the student to the landing: the timer's expiry relies on
  // this call to collect a section, and the attempt is safe server-side.
  function loadRunner(retryCount = 0) {
    apiFetch('/entrance-test/' + state.attemptId).then((d) => {
      onAttemptLoaded(d.attempt);
    }).catch((e) => {
      if (retryCount < 6) { setTimeout(() => loadRunner(retryCount + 1), 2000); return; }
      state.submitting = false;
      hideBusy();
      toast((e && e.message) || 'Mất kết nối — vui lòng tải lại trang để tiếp tục bài làm', 'error', 8000);
    });
  }

  function onAttemptLoaded(attempt) {
    state.attempt = attempt;
    state.serverOffsetMs = new Date(attempt.serverNow).getTime() - Date.now();
    state.submitting = false;
    set({ attempt, busy: null });

    if (attempt.status !== 'in-progress' || attempt.currentSection === 'done') {
      stopTimer();
      stopHeartbeat();
      speakingTeardown();
      if (window.EntranceTestProctor) window.EntranceTestProctor.stop();
      if (state.pendingDoneAnnounce && attempt.status === 'completed') {
        state.pendingDoneAnnounce = false;
        showDoneModal();
        return;
      }
      state.pendingDoneAnnounce = false;
      openResult();
      return;
    }

    showScreen('runner');
    if (window.EntranceTestProctor && !window.EntranceTestProctor.isActive()) {
      const pr = attempt.proctor || {};
      window.EntranceTestProctor.start({ attemptId: state.attemptId, maxViolations: pr.maxViolations, initialCount: pr.violationCount });
    }
    enterSection(attempt);
    startTimer(attempt);
    startHeartbeat((attempt.heartbeatSec || 30) * 1000);
  }

  // A re-sync that lands on the section already on screen keeps it as it
  // is: reloading the Reading/Listening frame would restart the audio and
  // drop answers and highlights; re-rendering Speaking would throw away the
  // recording and the typed transcript.
  function enterSection(attempt) {
    const section = attempt.currentSection;
    const key = state.attemptId + ':' + section;
    const patch = { submitDisabled: false };
    if (view.mounted === key) { set(patch); return; }
    if (section !== 'speaking') speakingTeardown();
    patch.mounted = key;
    patch.embedReady = false;
    // Reading/Listening/Writing are split-screen: the shell spans the whole
    // viewport for them; Grammar/Speaking read better at the normal width.
    patch.wide = section === 'reading' || section === 'listening' || section === 'writing';
    set(patch);
    if (section === 'speaking') setupSpeaking(attempt.sections.speaking);
  }

  // Keep-alive: the server abandons an attempt whose runner tab has gone
  // silent for a few minutes (tab closed). If this tab was suspended past
  // that window, the reply says so and we stop.
  function sendHeartbeat() {
    if (!state.attemptId || !state.heartbeatHandle) return;
    apiFetch('/entrance-test/' + state.attemptId + '/heartbeat', { method: 'POST' }).then((d) => {
      if (!d || !d.status || d.status === 'in-progress' || !state.heartbeatHandle) return;
      stopHeartbeat();
      if (d.status === 'abandoned') {
        stopTimer();
        speakingTeardown();
        if (window.EntranceTestProctor) window.EntranceTestProctor.stop();
        toast('Lượt Test đầu vào đã bị huỷ vì bạn rời khỏi bài thi quá lâu.', 'error', 8000);
        openResult();
        return;
      }
      loadRunner();
    }).catch(() => {});
  }
  function startHeartbeat(intervalMs) {
    if (state.heartbeatHandle) return;
    state.heartbeatHandle = setInterval(sendHeartbeat, intervalMs);
  }
  function stopHeartbeat() {
    if (state.heartbeatHandle) { clearInterval(state.heartbeatHandle); state.heartbeatHandle = null; }
  }

  function startTimer(attempt) {
    stopTimer();
    const section = attempt.sections[attempt.currentSection];
    const expiresAt = new Date(section.sectionExpiresAt).getTime();
    state.currentSectionExpiresAt = expiresAt;
    let firedExpiry = false;
    let flushedEarly = false;
    function tick() {
      const now = Date.now() + state.serverOffsetMs;
      const remainingSec = Math.max(0, Math.round((expiresAt - now) / 1000));
      // Push still-debounced keystrokes a moment BEFORE the deadline: a save
      // landing after it is rejected (the section is finalized first).
      if (remainingSec <= 3 && !flushedEarly) { flushedEarly = true; flushSaves(); }
      const m = Math.floor(remainingSec / 60), s = remainingSec % 60;
      set({ timer: { text: (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s, warn: remainingSec <= 120 && remainingSec > 0, danger: remainingSec === 0 } });
      if (remainingSec <= 0 && !firedExpiry) {
        firedExpiry = true;
        stopTimer();
        if (state.submitting) return; // a manual submit is already on its way
        if (isLastSection(attempt, attempt.currentSection)) state.pendingDoneAnnounce = true;
        // Speaking: submit it ourselves WITH the recording; the server holds
        // the section open for a short grace period for exactly this.
        if (attempt.currentSection === 'speaking') {
          toast('Hết giờ phần Speaking — đang tự động nộp bài…', 'info', 4000);
          doSubmitSection('speaking');
          return;
        }
        toast('Hết giờ phần ' + SECTION_LABEL[attempt.currentSection] + ' — đang tự động chuyển sang phần tiếp theo…', 'info', 4000);
        if (attempt.currentSection === 'writing') showBusy('Đang nộp bài Writing…');
        loadRunner();
      }
    }
    tick();
    state.timerHandle = setInterval(tick, 1000);
  }
  function stopTimer() { if (state.timerHandle) { clearInterval(state.timerHandle); state.timerHandle = null; } }

  // A backgrounded tab's timers are throttled or suspended: re-sync with the
  // server the moment the tab is visible again, but only once the deadline
  // has passed (not on every tab switch).
  function onVisible() {
    if (document.visibilityState !== 'visible' || !state.attemptId || view.screen !== 'runner') return;
    sendHeartbeat(); // back from a long absence -> learn right away if the attempt was abandoned
    const now = Date.now() + state.serverOffsetMs;
    if (state.currentSectionExpiresAt && now >= state.currentSectionExpiresAt) loadRunner();
  }

  // ── Reading & Listening: the real practice UI, embedded ────────────
  // reading.html / listening.html run in an iframe (?embed=entrance) and
  // talk to this page through window.EntranceEmbedHost.
  function answersMapOf(list) {
    const map = {};
    (list || []).forEach((a) => { if (a.userAnswer) map[a.questionNumber] = a.userAnswer; });
    return map;
  }
  const embedHost = {
    getSection(kind) {
      const s = state.attempt && state.attempt.sections[kind];
      if (!s || state.attempt.currentSection !== kind) return null;
      return kind === 'reading'
        ? { attemptId: state.attemptId, passage: s.passage, answers: answersMapOf(s.answers) }
        : { attemptId: state.attemptId, section: s.section, answers: answersMapOf(s.answers) };
    },
    onAnswers(kind, map) {
      if (!state.attempt || state.attempt.currentSection !== kind) return;
      debounceSave('embed-' + kind, () => saveAnswer({ section: kind, answers: map }));
    },
    childReady(kind) {
      if (state.attempt && state.attempt.currentSection === kind) set({ embedReady: true });
    },
    childBlur() {
      if (window.EntranceTestProctor && window.EntranceTestProctor.childBlur) window.EntranceTestProctor.childBlur();
    },
  };

  // The frame debounces its own reports: read its answers directly so a
  // submit / timer expiry never misses the last change.
  function pullEmbedAnswers() {
    const frame = document.getElementById('et-embed-frame');
    const kind = frame && frame.getAttribute('data-kind');
    if (!kind || !state.attempt || state.attempt.currentSection !== kind) return;
    try {
      const api = frame.contentWindow && frame.contentWindow.__entranceEmbed;
      if (!api) return;
      const map = api.getAnswers();
      debounceSave('embed-' + kind, () => saveAnswer({ section: kind, answers: map }));
    } catch { /* frame still loading */ }
  }

  // ── Autosave ───────────────────────────────────────────────────────
  function debounceSave(key, fn) {
    clearTimeout(state.saveTimers[key]);
    state.pendingSaves[key] = fn;
    state.saveTimers[key] = setTimeout(() => {
      delete state.pendingSaves[key];
      fn();
    }, 500);
  }

  // Sends every still-debounced save now; resolves once they land.
  function flushSaves() {
    pullEmbedAnswers();
    const fns = Object.keys(state.pendingSaves).map((k) => {
      clearTimeout(state.saveTimers[k]);
      const fn = state.pendingSaves[k];
      delete state.pendingSaves[k];
      return fn;
    });
    return Promise.all(fns.map((fn) => Promise.resolve(fn()).catch(() => {})));
  }

  function saveAnswer(body) {
    return apiFetch('/entrance-test/' + state.attemptId + '/answer', { method: 'POST', body: JSON.stringify(body) })
      .catch((e) => {
        // 409: the section already ended (expired / submitted from another
        // tab): re-sync instead of silently dropping the keystroke.
        if (e && e.status === 409) loadRunner();
      });
  }

  // ── Submit ─────────────────────────────────────────────────────────
  function confirmSubmitSection(section) {
    if (state.submitting) return;
    const isLast = isLastSection(state.attempt, section);
    let msg = isLast
      ? 'Nộp phần ' + SECTION_LABEL[section] + ' và hoàn tất Test đầu vào? Bạn sẽ không thể sửa lại.'
      : 'Nộp phần ' + SECTION_LABEL[section] + '? Bạn sẽ không thể quay lại sửa câu trả lời.';
    if (section === 'speaking' && sp.recording) msg = 'Bạn đang ghi âm — bài ghi âm sẽ được dừng và nộp ngay. ' + msg;
    if (window.confirmDialog) {
      window.confirmDialog('Xác nhận nộp bài', msg, () => doSubmitSection(section), { confirmLabel: 'Nộp bài', confirmClass: 'btn-primary' });
    } else if (window.confirm(msg)) {
      doSubmitSection(section);
    }
  }

  // One submit at a time: `state.submitting` + the overlay block every other
  // button (and the timer's own auto-submit) until the next section loads.
  function doSubmitSection(section) {
    if (state.submitting) return;
    state.submitting = true;
    set({ submitDisabled: true });
    if (isLastSection(state.attempt, section)) state.pendingDoneAnnounce = true;
    showBusy(BUSY_TITLE[section] || ('Đang nộp phần ' + SECTION_LABEL[section] + '…'),
      section === 'speaking' ? 'Đang tải bản ghi âm lên — vui lòng không tắt hoặc tải lại trang.' : null);

    const send = section === 'speaking'
      ? () => submitSpeaking()
      : () => apiFetch('/entrance-test/' + state.attemptId + '/section/' + section + '/submit', { method: 'POST' });

    // Flush still-debounced keystrokes first so the last words typed before
    // "Nộp" are part of what gets graded.
    flushSaves()
      .then(send)
      .then(() => {
        if (section === 'speaking') speakingTeardown();
        loadRunner(); // hides the overlay once the next state has loaded
      })
      .catch((e) => {
        state.submitting = false;
        state.pendingDoneAnnounce = false;
        set({ busy: null, submitDisabled: false });
        if (e && e.status === 409) { loadRunner(); return; } // section already ended server-side
        toast((e && e.message) || 'Không nộp được phần này — vui lòng thử lại', 'error');
      });
  }

  function showDoneModal() {
    // PasteGuard's popup floats above everything and lingers ~3s after a
    // blocked paste: don't leave it over this modal.
    const pg = document.getElementById('paste-guard-popup');
    if (pg) pg.classList.remove('show');
    set({ doneModal: true });
  }
  function closeDoneModal() {
    set({ doneModal: false });
    openResult();
  }

  // ── Result ─────────────────────────────────────────────────────────
  function openResult() {
    showScreen('result');
    setResultUrl(state.attemptId);
    set({ result: { loading: true } });
    const id = state.attemptId;
    apiFetch('/entrance-test/' + id + '/result').then((data) => {
      if (state.attemptId === id) set({ result: { data } });
    }).catch((e) => {
      if (e && e.status === 409) {
        // Still in progress (a result link for a run that is still open):
        // back to the runner.
        loadRunner();
        return;
      }
      set({ result: { error: (e && e.message) || 'Không tải được kết quả' } });
    });
  }

  // ── Speaking (Part 2) ──────────────────────────────────────────────
  // Same exam UI as speaking practice (cue card, notes, prep countdown,
  // record button + time cap, live speech-to-text into an editable
  // transcript), minus the sample answer and hints, and no feedback: the
  // recording + transcript go to the teacher. SpeechRecognition restarts
  // transparently; MediaRecorder keeps the audio even where STT is missing.
  const sp = {
    active: false, recording: false, done: false,
    recognition: null, recognitionDead: false, userStopped: false, restartAttempts: 0,
    baseText: '', finalText: '',
    stream: null, recorder: null, chunks: [], blob: null, mimeType: '',
    recordStart: 0, durationSec: 0,
    prepHandle: null, speakHandle: null, elapsedHandle: null,
    prepSec: 70, maxSpeakSec: 180,
  };
  const spButton = (mode) => setSp({ btn: mode });
  const spStatus = (status, live) => setSp({ status, statusLive: !!live });

  function setupSpeaking(sSection) {
    sp.active = true;
    sp.prepSec = sSection.prepSec || 70;
    sp.maxSpeakSec = sSection.maxSpeakSec || 180;
    set({ sp: { ...SP_IDLE_VIEW, transcript: sSection.transcript || '', speakLeft: fmtClock(sp.maxSpeakSec) } });

    // The prep window counts from the server's section start, so a refresh
    // doesn't hand out a fresh 1:10.
    const startedMs = new Date(sSection.startedAt).getTime();
    let prepLeft = Math.round((startedMs + sp.prepSec * 1000 - (Date.now() + state.serverOffsetMs)) / 1000);
    if (prepLeft > 0) {
      setSp({ btn: 'disabled', prepVisible: true, prepClock: fmtClock(prepLeft), status: 'Đang trong thời gian chuẩn bị', statusLive: false });
      sp.prepHandle = setInterval(() => {
        prepLeft--;
        setSp({ prepClock: fmtClock(prepLeft) });
        if (prepLeft <= 0) {
          spEndPrep();
          toast('⏰ Hết thời gian chuẩn bị — bắt đầu nói!', 'info');
          spStartRecording();
        }
      }, 1000);
    } else {
      setSp({ btn: 'idle', status: 'Nhấn nút micro để bắt đầu ghi âm (tối đa 3 phút)', statusLive: false });
    }
    // Ask for the mic now, during prep, so the permission prompt doesn't eat
    // into the speaking minutes.
    spEnsureStream().catch(() => {});
  }

  function spEndPrep() {
    clearInterval(sp.prepHandle);
    sp.prepHandle = null;
    setSp({ prepVisible: false });
    if (!sp.recording && !sp.done) spButton('idle');
  }

  function spEnsureStream() {
    if (sp.stream) return Promise.resolve(sp.stream);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('no-media'));
    if (window.EntranceTestProctor && window.EntranceTestProctor.allowBlurFor) window.EntranceTestProctor.allowBlurFor(20000);
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    }).then((stream) => {
      if (!sp.active) { stream.getTracks().forEach((t) => t.stop()); throw new Error('inactive'); }
      sp.stream = stream;
      return stream;
    }).catch((e) => {
      const name = e && e.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        toast('Trình duyệt đang chặn micro. Bấm biểu tượng 🔒 trên thanh địa chỉ → cho phép Micro. Bạn vẫn có thể gõ câu trả lời.', 'error', 8000);
      } else if (name === 'NotFoundError') {
        toast('Không tìm thấy micro. Bạn có thể gõ câu trả lời vào ô bên dưới.', 'error', 7000);
      } else if (name === 'NotReadableError') {
        toast('Micro đang bị ứng dụng khác sử dụng (Zoom, Meet…). Đóng ứng dụng đó rồi thử lại.', 'error', 7000);
      }
      throw e;
    }).finally(() => {
      if (window.EntranceTestProctor && window.EntranceTestProctor.allowBlurFor) window.EntranceTestProctor.allowBlurFor(0);
    });
  }

  function spRenderTranscript(interim) {
    const spoken = sp.finalText.trim();
    setSp({ transcript: (sp.baseText ? sp.baseText + (spoken ? ' ' : '') : '') + spoken, interim: interim || '' });
  }

  function spStartRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      sp.recognitionDead = true;
      toast('Trình duyệt này không tự chuyển giọng nói thành chữ — bài vẫn được ghi âm, bạn có thể gõ lại câu trả lời sau khi dừng.', 'info', 7000);
      return;
    }
    const rec = new SR();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      sp.restartAttempts = 0;
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) sp.finalText += t + ' ';
        else interim += t;
      }
      spRenderTranscript(interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // Only the speech-to-text service is unavailable (Brave/Firefox,
      // blocked network) or permission was refused: the raw recording goes
      // on, the student types the answer afterwards.
      sp.recognitionDead = true;
      if (e.error === 'not-allowed' && !sp.stream) {
        toast('Bạn chưa cấp quyền micro. Hãy cho phép micro, hoặc gõ câu trả lời vào ô bên dưới.', 'error', 7000);
      } else {
        toast('Không nhận dạng được giọng nói trên trình duyệt này — bài vẫn đang được ghi âm. Sau khi dừng, hãy gõ lại câu trả lời.', 'info', 7000);
      }
    };
    rec.onend = () => {
      // Chrome ends "continuous" sessions on its own after a pause: resume
      // (capped when nothing is being heard).
      if (sp.recording && !sp.userStopped && !sp.recognitionDead && sp.restartAttempts < 6) {
        sp.restartAttempts++;
        setTimeout(() => {
          if (!sp.recording || sp.userStopped) return;
          try { rec.start(); } catch { sp.recognitionDead = true; }
        }, 250);
      }
    };
    sp.recognition = rec;
    try { rec.start(); } catch { sp.recognitionDead = true; }
  }

  function spStartRecording() {
    if (sp.recording || sp.done || !sp.active) return;
    spEndPrep();
    spButton('disabled');
    spStatus('Đang bật micro…');
    spEnsureStream().then((stream) => {
      if (!sp.active || sp.recording || sp.done) return;
      sp.recording = true;
      sp.userStopped = false;
      sp.recognitionDead = false;
      sp.restartAttempts = 0;
      sp.finalText = '';
      sp.baseText = view.sp.transcript.trim();

      sp.chunks = [];
      try {
        sp.recorder = new MediaRecorder(stream);
        sp.mimeType = sp.recorder.mimeType || 'audio/webm';
        sp.recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) sp.chunks.push(ev.data); };
        sp.recorder.start(1000);
      } catch {
        sp.recorder = null;
      }
      spStartRecognition();
      sp.recordStart = Date.now();
      let left = sp.maxSpeakSec;
      setSp({
        readOnly: true, btn: 'recording', status: '🔴 Đang ghi âm…', statusLive: true,
        elapsedVisible: true, elapsed: '0:00', countdownVisible: true, speakLeft: fmtClock(left),
      });
      sp.elapsedHandle = setInterval(() => setSp({ elapsed: fmtClock((Date.now() - sp.recordStart) / 1000) }), 1000);
      sp.speakHandle = setInterval(() => {
        left--;
        setSp({ speakLeft: fmtClock(left) });
        if (left === 30) toast('⚠️ Còn 30 giây!', 'warn');
        if (left <= 0) {
          toast('⏰ Hết ' + Math.round(sp.maxSpeakSec / 60) + ' phút — ghi âm đã dừng.', 'info');
          spStopRecording();
        }
      }, 1000);
    }).catch(() => {
      if (!sp.active) return;
      setSp({ btn: 'idle', status: 'Không bật được micro — bạn có thể gõ câu trả lời vào ô bên dưới', statusLive: false });
    });
  }

  // Resolves with the recorded Blob (or null). Safe to call when idle.
  function spStopRecording() {
    if (!sp.recording) return Promise.resolve(sp.blob);
    sp.recording = false;
    sp.userStopped = true;
    sp.durationSec = Math.round((Date.now() - sp.recordStart) / 1000);
    clearInterval(sp.elapsedHandle);
    clearInterval(sp.speakHandle);
    sp.elapsedHandle = sp.speakHandle = null;
    if (sp.recognition) { try { sp.recognition.stop(); } catch { /* already stopped */ } }
    spRenderTranscript('');
    setSp({ readOnly: false, countdownVisible: false });

    const recorder = sp.recorder;
    sp.recorder = null;
    return new Promise((resolve) => {
      if (!recorder || recorder.state === 'inactive') { resolve(null); return; }
      recorder.onstop = () => {
        resolve(sp.chunks.length ? new Blob(sp.chunks, { type: sp.mimeType || 'audio/webm' }) : null);
      };
      try { recorder.stop(); } catch { resolve(null); }
    }).then((blob) => {
      sp.blob = blob;
      if (sp.stream) { sp.stream.getTracks().forEach((t) => t.stop()); sp.stream = null; }
      if (blob && blob.size > 0) {
        sp.done = true; // one take, like the real exam
        setSp({ btn: 'done', status: '✓ Đã ghi âm xong — kiểm tra / sửa câu trả lời rồi bấm "Nộp bài & hoàn thành"', statusLive: false });
      } else {
        setSp({ btn: 'idle', status: 'Không ghi được âm thanh — thử lại hoặc gõ câu trả lời vào ô bên dưới', statusLive: false });
      }
      if (sp.active) saveAnswer({ section: 'speaking', transcript: view.sp.transcript });
      return blob;
    });
  }

  function speakingTeardown() {
    if (!sp.active) return;
    sp.active = false;
    clearInterval(sp.prepHandle);
    clearInterval(sp.elapsedHandle);
    clearInterval(sp.speakHandle);
    sp.userStopped = true;
    sp.recording = false;
    if (sp.recognition) { try { sp.recognition.abort(); } catch { /* gone */ } }
    if (sp.recorder && sp.recorder.state !== 'inactive') { try { sp.recorder.stop(); } catch { /* gone */ } }
    if (sp.stream) sp.stream.getTracks().forEach((t) => t.stop());
    sp.recognition = sp.recorder = sp.stream = sp.blob = null;
    sp.chunks = [];
    sp.done = false;
    sp.finalText = sp.baseText = '';
    sp.durationSec = 0;
  }

  // Stops a live recording, then ships recording + transcript + duration as
  // one multipart submit.
  function submitSpeaking() {
    return spStopRecording().then((blob) => {
      const fd = new FormData();
      fd.append('transcript', view.sp.transcript || '');
      fd.append('durationSec', String(sp.durationSec || 0));
      if (blob && blob.size > 0) {
        const ext = /ogg/.test(blob.type) ? 'ogg' : /mp4|m4a/.test(blob.type) ? 'm4a' : 'webm';
        fd.append('audio', blob, 'speaking.' + ext);
      }
      return fetch(API() + '/entrance-test/' + state.attemptId + '/section/speaking/submit', { method: 'POST', headers: authHeader(), body: fd })
        .then((res) => window.ApiClient.handleResponse(res));
    });
  }

  function spToggle() { if (sp.recording) spStopRecording(); else spStartRecording(); }
  function spSkipPrep() { spEndPrep(); spStartRecording(); }
  function spType(text) {
    setSp({ transcript: text });
    debounceSave('speaking', () => saveAnswer({ section: 'speaking', transcript: text }));
  }

  // ── Boot ───────────────────────────────────────────────────────────
  let booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    window.EntranceEmbedHost = embedHost;
    document.addEventListener('visibilitychange', onVisible);
    // No login needed: a visitor fills in name + phone; a logged-in student
    // goes straight to the normal landing.
    if (isGuest() && window.hideTopNav) window.hideTopNav();
    if (!isLoggedIn() || isGuest()) document.body.classList.add('et-public');
    if (isLoggedIn()) {
      let resultId = null;
      try { resultId = new URLSearchParams(location.search).get('result'); } catch { /* old browser */ }
      if (resultId && /^[0-9a-f]{24}$/i.test(resultId)) {
        state.attemptId = resultId;
        set({ attemptId: resultId });
        openResult();
        return;
      }
    }
    // Landed here from the proctor's disqualify redirect (a real page load,
    // see EntranceTestProctor in shared/proctor-engine.js): say what
    // happened, then drop the param so a refresh doesn't say it again.
    try {
      if (new URLSearchParams(location.search).get('voided') === '1') {
        toast('Lượt Test đầu vào đã bị huỷ do vi phạm giám sát nhiều lần. Kết quả không được tính — hãy đợi khoảng 5 phút rồi bắt đầu lượt mới.', 'error', 8000);
        history.replaceState(null, '', location.pathname);
      }
    } catch { /* old browser */ }
    initLanding();
  }

  return {
    getView: () => view,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    boot,
    guestLogin,
    switchCandidate,
    startOrResume,
    viewHistoryResult,
    confirmSubmitSection,
    closeDoneModal,
    debounceSave,
    saveAnswer,
    spToggle,
    spSkipPrep,
    spType,
  };
}

export const entranceTest = createController();
