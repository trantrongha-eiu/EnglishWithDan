// The Shadowing player: YouTube, the microphone and scoring, one per opened
// lesson. It holds the fast-changing state (a 50 ms poll reads it) and hands
// React a snapshot through `view` whenever something on screen changes.
import { API, apiFetch } from '../../utils/api';
import { siteToast } from '../../utils/shell';
import { buildGaps, GAP_LEVELS, gapRight, gapText, lettersShown } from './gaps';
import { normWord, tokens } from './words';

export const MODES = ['watch', 'shadowing', 'gapfill', 'dictation'];
const SCORED = ['shadowing', 'gapfill', 'dictation'];
export const SPEEDS = [1, 0.75, 0.5, 1.25];
const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
export const hasSpeechRecognition = () => !!SR();

// Who grades a take (same split as Part 2's 🎙️ Nhại, speakingPart2/recorder.js):
//  'sr'     the browser's speech-to-text (desktop Chrome / Edge, Android Chrome)
//  'server' record only, then POST /shadowing/transcribe (Whisper): iPhone/iPad
//           and in-app browsers (there recognition and the recorder fight over
//           the mic and every take came back empty), any browser without
//           SpeechRecognition, and a device where 'sr' missed voiced takes twice.
// A take 'sr' heard nothing of, but whose recording has a voice, also goes to
// the server — Shadowing homework needs a score, a phone must not be stuck.
const UA = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/i.test(UA);
const IN_APP = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|GSA\/|; wv\)/i.test(UA);
const canRec = () => !!(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
const SERVER_KEY = 'ews_shadowing_server';
function serverMode() {
  if (!canRec()) return false;
  if (!SR() || IS_IOS || IN_APP) return true;
  try { return localStorage.getItem(SERVER_KEY) === '1'; } catch { return false; }
}
// Can this browser score "Nói theo" at all?
export const canScoreSpeech = () => !!SR() || canRec();
const VOICE_LEVEL = 0.02; // RMS that counts as talking

const PREFS_KEY = 'ews_shadowing_prefs';
export function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
}
export function savePrefs(patch) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch })); } catch { /* storage unavailable */ }
}

// Same numbers as backend/utils/shadowingClip.js: a silence of SKIP_GAP s or
// more between two sentences is a part cut out of the lesson (an ad, the Part 2
// preparation minute). Straight-through play jumps it.
const SKIP_GAP = 6;
const GAP_TAIL = 1;
const GAP_LEAD = 0.4;
// Subtitles go off between two sentences at least this far apart
const SUB_GAP = 2;
const SUB_HOLD = 0.6;
const DC_MAX_ASKS = 3; // "Hỏi Lulu" letters per sentence (the sentence is graded)
export const GF_MAX_TRIES = 3; // Điền từ: the 3rd wrong try shows the answer, the sentence is redone
export const GF_MAX_ASKS = 3;

// What Dictation grades: just the name / number when the sentence has one
export const dictRef = (seg) => seg.answer || seg.text;
export const scoreClass = (pct) => (pct >= 85 ? 'good' : pct >= 60 ? 'mid' : 'low');
export const maskText = (text) => text.split(/\s+/)
  .map((w) => w.replace(/([A-Za-z0-9])([A-Za-z0-9']*)/, (_, f, r) => f + r.replace(/[A-Za-z0-9]/g, '_'))).join(' ');
export const hintText = (seg) => `${tokens(dictRef(seg), !!seg.answer).length} từ · ${maskText(dictRef(seg))}`;

// LCS word alignment → which reference / attempt indices matched
export function diffWords(refWords, saidWords) {
  const a = refWords.map(normWord);
  const b = saidWords.map(normWord);
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const refHit = new Set();
  const saidHit = new Set();
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) { refHit.add(i - 1); saidHit.add(j - 1); i--; j--; }
    else if (dp[i - 1][j] >= dp[i][j - 1]) i--;
    else j--;
  }
  return { refHit, saidHit };
}

// The IFrame API script, loaded once for the whole app. A script that can't
// load (ad blocker, school network, offline) rejects and the next lesson
// opened tries again — it used to wait forever, so every player button
// silently did nothing.
let ytApi = null;
function loadYouTubeApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve, reject) => {
    if (window.YT?.Player) { resolve(); return; }
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { before?.(); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { s.remove(); ytApi = null; reject(new Error('YouTube API unavailable')); };
    document.head.appendChild(s);
  });
  return ytApi;
}

const wide = () => window.matchMedia('(min-width: 800px)').matches;
const LULU_ALL = {
  shadowing: 'Nói theo trọn cả bài luôn! Phát âm xịn ghê 🎙🍊',
  gapfill: 'Điền đúng hết cả bài luôn! Tai cậu thính quá trời 🎧🍊',
  dictation: 'Chép đúng hết cả bài luôn! Tai cậu thính quá trời 🎧🍊',
};
const emptyGapfill = () => ({ values: [], ok: [], bad: [], tries: 0, done: false, letters: [], asks: 0, focus: null, score: null });
const emptyDictation = { dcDiff: null, dcVi: '', dcScore: null, dcChecked: false };

export function createShadowing({ lesson, onModeChange }) {
  const segs = lesson.segments;
  const stored = loadPrefs();
  // Read when the lesson opens: a card opened later has no mode in its address
  const urlParams = new URLSearchParams(window.location.search);
  const urlMode = urlParams.get('mode');
  // Opened from a homework item (?hw=1): Shadowing ≥ homeworkPass% of the lesson ticks it
  const hw = urlParams.get('hw') === '1';
  const startMode = MODES.includes(urlMode) ? urlMode : hw ? 'shadowing' : MODES.includes(stored.lastMode) ? stored.lastMode : 'shadowing';
  const homeworkPass = Number(lesson.homeworkPass) || 70;
  // Best score per sentence from earlier sessions: { mode: { index: score } }
  const prior = { shadowing: {}, gapfill: {}, dictation: {}, ...(lesson.myBest || {}) };
  // "Làm tiếp": a lesson left halfway reopens on the first sentence this
  // mode has no score for yet (all done before, or never started: the top)
  function resumeIndex(m) {
    const old = prior[m] || {};
    if (!Object.keys(old).length) return 0;
    for (let i = 0; i < segs.length; i++) if (old[i] == null) return i;
    return 0;
  }

  const view = {
    // a link naming the mode skips the picker: open where the student left off
    idx: MODES.includes(urlMode) ? resumeIndex(urlMode) : 0,
    mode: startMode,
    lastMode: hw ? 'shadowing' : MODES.includes(stored.lastMode) ? stored.lastMode : 'shadowing',
    chooser: !MODES.includes(urlMode), // a link naming the mode skips the picker
    hw,
    homeworkPass,
    grading: false, // a take is with the server
    playing: false,
    paused: false,
    continuous: false,
    subGap: false,
    speedIdx: Number.isInteger(stored.speedIdx) && SPEEDS[stored.speedIdx] ? stored.speedIdx : 0,
    autorec: !!stored.autorec,
    hide: !!stored.hide,
    vi: stored.vi !== false,
    sub: stored.sub !== false,
    bigVideo: stored.bigVideo !== false,
    gfLevel: GAP_LEVELS.some(([k]) => k === stored.gfLevel) ? stored.gfLevel : 'medium',
    gfCover: !!stored.gfCover,
    gf: emptyGapfill(),
    gfRedo: [], // sentences failed in Điền từ, still to be done again
    gfRedoing: false,
    answers: { shadowing: {}, gapfill: {}, dictation: {} },
    recording: false,
    interim: '',
    spoken: null, // words of the last graded attempt
    shScore: null,
    wtDone: null,
    hasMine: false,
    coverLifted: false,
    hintOpen: false,
    hint: null,
    ...emptyDictation,
  };

  let onView = null;
  let ui = {};
  let attached = false;
  function set(patch) {
    Object.assign(view, patch);
    onView?.({ ...view });
  }

  const dirty = { shadowing: false, gapfill: false, dictation: false };
  // One id per opening: a repeat save updates that session's row on the server
  const sessionId = Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  let dcHintShown = [];
  let dcAsks = 0;

  // ══ YouTube ══
  let player = null;
  let playerReady = new Promise(() => {});
  let stopAt = null;
  let pollTimer = null;
  let lastPollT = null;
  let isPlaying = false;
  // Video stuck "loading" mid-play (dropped stream, flaky Wi-Fi) — reported
  // for Listening as "audio đang nghe thì bị đứng im" (2026-12-10). After
  // STUCK_MS of buffering, seek to the same spot so YouTube refetches;
  // a few tries per 2 minutes, then leave it be.
  const STUCK_MS = 8000;
  let bufTimer = null;
  let bufTries = [];
  function watchBuffering(state, p) {
    clearTimeout(bufTimer);
    bufTimer = null;
    if (state !== window.YT.PlayerState.BUFFERING) return;
    bufTimer = setTimeout(() => {
      bufTimer = null;
      if (!attached || p !== player || p.getPlayerState?.() !== window.YT.PlayerState.BUFFERING) return;
      const now = Date.now();
      bufTries = bufTries.filter((t) => now - t < 120000);
      if (bufTries.length >= 3) return;
      bufTries.push(now);
      const t = p.getCurrentTime?.() || 0;
      console.warn('[shadowing] video stuck buffering — reloading at', Math.round(t), 's');
      try { p.seekTo(t, true); p.playVideo(); } catch { /* player gone */ }
    }, STUCK_MS);
  }

  const ready = async () => {
    const p = await playerReady.catch(() => null);
    return attached ? p : null;
  };

  function hideCaptions() {
    // Undocumented but harmless if it goes away; the cover is the real safeguard
    try { player?.unloadModule?.('captions'); } catch { /* ignore */ }
  }

  function stopPoll() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    lastPollT = null;
  }

  // Playing straight through, just past a sentence followed by a cut part:
  // jump over it. A student dragging the seek bar into it is left there.
  function skipCut(t) {
    const prev = lastPollT;
    lastPollT = t;
    if (prev == null || t < prev || t - prev > 2) return false;
    for (let k = 0; k + 1 < segs.length; k++) {
      const from = segs[k].end + GAP_TAIL;
      const to = segs[k + 1].start - GAP_LEAD;
      if (segs[k + 1].start - segs[k].end >= SKIP_GAP && prev < from && t >= from && t < to) {
        player.seekTo(to, true);
        lastPollT = null;
        return true;
      }
    }
    return false;
  }

  function syncSubtitleGap(t) {
    const seg = segs[view.idx];
    const next = segs[view.idx + 1];
    const gap = t > seg.end + SUB_HOLD && (!next || (next.start - seg.end >= SUB_GAP && t < next.start));
    if (gap !== view.subGap) set({ subGap: gap });
  }

  // Free play: the current sentence moves with the video. Not in Dictation /
  // Điền từ, where a sentence change would wipe what the student is typing.
  function followVideo(t) {
    if (view.mode === 'dictation' || view.mode === 'gapfill' || t < segs[0].start || t > segs[segs.length - 1].end + 1) return;
    let i = view.idx;
    while (i + 1 < segs.length && t >= segs[i + 1].start) i++;
    while (i > 0 && t < segs[i].start) i--;
    if (i !== view.idx) goTo(i, { keepPlaying: true });
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(() => {
      if (!player) return;
      const t = player.getCurrentTime();
      if (stopAt == null || view.continuous) {
        if (skipCut(t)) return;
        followVideo(t);
        if (view.mode === 'watch') syncSubtitleGap(t);
      }
      if (stopAt != null && t >= stopAt) {
        player.pauseVideo();
        stopAt = null;
        stopPoll();
        if (view.continuous) {
          set({ continuous: false });
          if (view.mode === 'watch') {
            set({ wtDone: { cls: 'good', title: '🎉 Xem hết bài rồi!', sub: 'Giờ chọn tab Shadowing để nói theo từng câu, Điền từ để nghe và gõ từ còn thiếu, hoặc Dictation để chép lại.' } });
          }
        } else if (view.mode === 'shadowing' && view.autorec && !view.recording) startRecord();
      }
    }, 50);
  }

  function onPlayerState(e) {
    watchBuffering(e.data, player);
    isPlaying = e.data === window.YT.PlayerState.PLAYING;
    set({ playing: isPlaying, paused: !isPlaying });
    if (isPlaying) startPoll(); else stopPoll();
    if (view.mode !== 'shadowing') hideCaptions();
  }

  // A fresh player for every lesson: reusing one left the previous video's
  // caption box frozen over the new video.
  function createPlayer() {
    playerReady = loadYouTubeApi().then(() => new Promise((resolve) => {
      if (!attached) return;
      const el = document.createElement('div');
      el.id = 'yt-player';
      ui.host.replaceChildren(el);
      const p = new window.YT.Player(el, {
        videoId: lesson.youtubeId,
        width: '100%',
        height: '100%',
        playerVars: {
          start: Math.floor(lesson.clipStart), rel: 0, modestbranding: 1, playsinline: 1,
          iv_load_policy: 3, cc_load_policy: 0, origin: window.location.origin,
        },
        events: {
          onReady: () => resolve(p),
          onStateChange: (e) => { if (p === player) onPlayerState(e); },
          // The captions module loads a moment after the video starts, too late
          // for the hideCaptions of onPlayerState: its subtitles would show the answer
          onApiChange: () => { if (p === player && view.mode !== 'shadowing') hideCaptions(); },
          onError: (e) => {
            console.error('[shadowing] YouTube error', e?.data);
            siteToast('Không phát được video này — vui lòng thử lại sau.', 'error');
          },
        },
      });
      player = p;
    }));
    playerReady.catch(() => {
      if (attached) siteToast('Không tải được trình phát YouTube — kiểm tra mạng (hoặc tắt chặn quảng cáo) rồi mở lại bài.', 'error');
    });
  }

  function run(p, from, rate = SPEEDS[view.speedIdx]) {
    p.seekTo(from, true);
    p.setPlaybackRate(rate);
    p.playVideo();
  }

  async function playSegment() {
    if (view.recording) stopRecord();
    const p = await ready();
    if (!p) return;
    if (isPlaying && stopAt != null) { p.pauseVideo(); stopAt = null; set({ continuous: false }); return; }
    set({ continuous: false });
    stopAt = segs[view.idx].end;
    run(p, segs[view.idx].start);
  }

  // "Nghe chậm": this sentence once, slower; the speed button stays as it is
  async function playSlow() {
    const p = await ready();
    if (!p) return;
    set({ continuous: false });
    stopAt = segs[view.idx].end;
    run(p, segs[view.idx].start, SPEEDS[view.speedIdx] > 0.75 ? 0.75 : 0.5);
  }

  async function playAll() {
    if (view.recording) stopRecord();
    const p = await ready();
    if (!p) return;
    if (view.continuous) { p.pauseVideo(); stopAt = null; set({ continuous: false }); return; }
    set({ continuous: true });
    stopAt = segs[segs.length - 1].end;
    run(p, segs[view.idx].start);
  }

  // Plays from sentence i (default: where the student is) to the end of the clip
  async function watchFrom(i) {
    if (i != null && i !== view.idx) goTo(i);
    const p = await ready();
    if (!p) return;
    set({ wtDone: null, continuous: true });
    stopAt = segs[segs.length - 1].end;
    run(p, segs[view.idx].start);
  }

  // Resumes where it paused, unless the student has moved to another sentence
  async function watchToggle() {
    const p = await ready();
    if (!p) return;
    if (isPlaying) { p.pauseVideo(); return; }
    const t = p.getCurrentTime();
    const seg = segs[view.idx];
    const next = segs[view.idx + 1];
    const inCurrent = t >= seg.start - 0.2 && (next ? t < next.start : t < seg.end - 0.2);
    if (!inCurrent) { watchFrom(); return; }
    set({ wtDone: null, continuous: true });
    stopAt = segs[segs.length - 1].end;
    p.setPlaybackRate(SPEEDS[view.speedIdx]);
    p.playVideo();
  }

  function cycleSpeed() {
    const speedIdx = (view.speedIdx + 1) % SPEEDS.length;
    set({ speedIdx });
    player?.setPlaybackRate?.(SPEEDS[speedIdx]);
    savePrefs({ speedIdx });
  }

  // ══ Scores ══
  function recordAnswer(m, i, matched, total) {
    if (!attached) return;
    const before = lessonScore(m).pct;
    const prev = view.answers[m][i];
    const best = !prev || matched / total >= prev.matched / prev.total ? { matched, total } : prev;
    dirty[m] = true;
    set({ answers: { ...view.answers, [m]: { ...view.answers[m], [i]: best } } });
    const after = lessonScore(m).pct;
    if (m === 'shadowing' && before < homeworkPass && after >= homeworkPass) {
      siteToast(`🎉 Shadowing cả bài đạt ${after}%${hw ? ' — bài tập về nhà đã đạt!' : '!'}`, 'success');
      clearTimeout(saveTimer);
      save(); // the homework ticks now, not only when the lesson is left
    } else {
      scheduleSave();
    }
  }

  // The whole lesson's score of a mode — same rule as the card and the
  // homework: best score per sentence (this session or an earlier one) over
  // ALL the sentences, an untried one counting 0.
  function lessonScore(m) {
    const mine = view.answers[m] || {};
    const old = prior[m] || {};
    let sum = 0;
    let tried = 0;
    for (let i = 0; i < segs.length; i++) {
      const a = mine[i];
      const s = Math.max(Number(old[i]) || 0, a ? Math.round((a.matched / a.total) * 100) : 0);
      if (a || old[i] != null) tried++;
      sum += s;
    }
    return { pct: segs.length ? Math.round(sum / segs.length) : 0, tried };
  }

  // Scores go up a few seconds after each answer (one row per session, so a
  // repeat save only updates it): homework ticks while the student is still
  // on the page, and a phone killing the tab loses at most a few seconds.
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (attached) save(); }, 4000);
  }

  // Corner Lulu: hops on a great sentence, cheers once all of them are great
  function luluReact(pct, m) {
    if (!window.Mascot || pct < 85) return;
    const all = segs.every((_, i) => {
      const a = view.answers[m][i];
      return a && a.matched / a.total >= 0.85;
    });
    if (all) window.Mascot.cheer(100, LULU_ALL[m]);
    else window.Mascot.hop('excited');
  }

  // ══ Recording ══
  let recognition = null;
  let mediaRecorder = null;
  let mediaStream = null;
  let myAudioUrl = null;
  let myAudio = null;
  // What the browser heard this take. One take can need several recognizers:
  // Chrome's stops by itself after a pause / a "no-speech" / a dropped
  // connection, Android's at the first pause — srBank keeps the ones that ended.
  let srBank = '';
  let finalText = '';
  let interimText = ''; // iOS Safari often never marks the sentence final
  let silenceTimer = null;
  let hardTimer = null;
  let takeEnds = 0; // when the hard timer stops the take
  let recSession = 0; // a late mic grant / server answer from an older take is dropped
  let recMode = 'sr';
  let recIdx = 0;
  let srDead = false; // no recognizer for the rest of the take: the recording finishes it
  let srRestarts = 0;
  let onBlob = null; // set by stopRecord, gets the take's recording
  let misses = 0; // voiced takes 'sr' heard nothing of (2 → server for good)
  let audioCtx = null;
  let meter = null; // { timer, src, voiced, quietSince }

  const heard = () => `${srBank} ${finalText}${interimText}`.replace(/\s+/g, ' ').trim();
  // Share of sentence i's words in `said` (0–1)
  function coverage(said, i = recIdx) {
    const ref = tokens(segs[i]?.text);
    if (!ref.length) return 1;
    return diffWords(ref, tokens(said)).refHit.size / ref.length;
  }

  function dropMyAudio() {
    if (myAudioUrl) URL.revokeObjectURL(myAudioUrl);
    myAudioUrl = null;
  }

  // i: the sentence the take was of — a server answer can land after the
  // student moved on; it still counts for that sentence, shown only if on screen
  function gradeShadow(said, i = view.idx) {
    const here = i === view.idx;
    if (!said) {
      if (here) set({ interim: '', shScore: { cls: 'low', title: 'Chưa nghe thấy bạn nói', sub: 'Bấm "Nói theo" và đọc to câu trên, gần micro hơn một chút.' } });
      return;
    }
    const ref = tokens(segs[i].text);
    if (!ref.length) { if (here) set({ interim: '' }); return; } // a caption with no words (♪): nothing to grade
    const { refHit } = diffWords(ref, tokens(said));
    const pct = Math.round((refHit.size / ref.length) * 100);
    const cls = scoreClass(pct);
    const msg = cls === 'good' ? 'Tuyệt vời!' : cls === 'mid' ? 'Khá tốt — luyện thêm các từ màu đỏ.' : 'Nghe lại và thử thêm lần nữa nhé.';
    if (here) {
      set({
        interim: `Máy nghe được: "${said}"`,
        spoken: ref.map((w, k) => ({ w, hit: refHit.has(k) })),
        shScore: { cls, title: `${pct}% — ${msg}`, sub: `Đúng ${refHit.size}/${ref.length} từ. Bấm "Giọng của tôi" để so với bản gốc.` },
      });
    }
    recordAnswer('shadowing', i, refHit.size, ref.length);
    if (here) luluReact(pct, 'shadowing');
  }

  // ── level meter: "voiced" for the server fallback + stop on silence when
  // no recognizer says the take is over
  function startMeter(stream, session) {
    stopMeter();
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      const src = audioCtx.createMediaStreamSource(stream);
      const an = audioCtx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      const m = { src, voiced: false, samples: 0, quietSince: 0 };
      let loud = 0;
      m.timer = setInterval(() => {
        if (!view.recording || session !== recSession || audioCtx.state !== 'running') return;
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let k = 0; k < buf.length; k++) sum += buf[k] * buf[k];
        const rms = Math.sqrt(sum / buf.length);
        m.samples++;
        if (rms > VOICE_LEVEL) { loud++; m.quietSince = 0; if (loud >= 2) m.voiced = true; } else if (!m.quietSince) m.quietSince = Date.now();
        if (m.voiced && m.quietSince && Date.now() - m.quietSince > 1700 && (recMode === 'server' || srDead)) stopRecord();
      }, 100);
      meter = m;
    } catch { meter = null; }
  }
  // → did the meter work, and did it hear a voice?
  function stopMeter() {
    const m = meter;
    meter = null;
    if (!m) return { measured: false, voiced: false };
    clearInterval(m.timer);
    try { m.src.disconnect(); } catch { /* gone */ }
    return { measured: m.samples >= 5, voiced: m.voiced };
  }

  // fallback: what the browser's recognizer heard of the take (part of it) —
  // the better of it and the server's transcript counts, and it stands in
  // when the server can't answer
  function serverGrade(blob, session, i, mode, fallback = '') {
    const stale = () => session !== recSession || !attached;
    const done = () => { if (!stale()) set({ grading: false }); };
    if (!blob || blob.size < 800) { done(); if (!stale()) gradeShadow(fallback, i); return; }
    const type = blob.type || '';
    const fd = new FormData();
    fd.append('audio', blob, `take.${/mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm'}`);
    // multipart: no JSON Content-Type, so not apiFetch
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 30000);
    fetch(`${API}/shadowing/transcribe`, {
      method: 'POST', body: fd, signal: ctl.signal, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    })
      .then((res) => res.json().catch(() => ({})).then((d) => {
        clearTimeout(to);
        if (!res.ok || !d.success) throw new Error(d.message || 'Chưa chấm được lần này');
        return d;
      }))
      .then((d) => {
        done();
        if (!attached) return;
        const t = String(d.transcript || '').trim();
        // The browser's recognizer missed a take that had words in it: twice
        // and this device grades on the server from now on
        if (t && mode === 'sr' && !fallback && ++misses >= 2) { try { localStorage.setItem(SERVER_KEY, '1'); } catch { /* storage off */ } }
        gradeShadow(fallback && coverage(fallback, i) >= coverage(t, i) ? fallback : t, i);
      })
      .catch((e) => {
        done();
        if (stale()) return;
        if (fallback) { gradeShadow(fallback, i); return; }
        if (i !== view.idx) return;
        set({ interim: '', shScore: { cls: 'low', title: e?.name === 'AbortError' || e instanceof TypeError ? 'Mất kết nối khi gửi bản ghi' : (e?.message || 'Chưa chấm được lần này'), sub: 'Kiểm tra mạng rồi bấm "Nói theo" thử lại nhé.' } });
      });
  }

  // A recognizer stopped mid-word drops the words it was still working on —
  // the last one or two of the sentence ("I'm Neil and I'm" without "Pippa").
  // Ask it to stop and wait for its final results, up to 1 s.
  function flushRecognition(sr) {
    if (!sr) return Promise.resolve();
    return new Promise((resolve) => {
      let t = null;
      const done = () => {
        clearTimeout(t);
        sr.onresult = null;
        sr.onend = null;
        sr.onerror = null;
        try { sr.abort(); } catch { /* already ended */ }
        resolve();
      };
      sr.onend = done;
      t = setTimeout(done, 1000);
      try { sr.stop(); } catch { done(); }
    });
  }

  // now: grade at once from what is already heard (leaving the lesson — the
  // save that follows must include this take)
  function stopRecord(now = false) {
    if (!view.recording) return;
    clearTimeout(silenceTimer);
    clearTimeout(hardTimer);
    const session = recSession;
    const i = recIdx;
    const mode = recMode;
    const sr = recognition;
    recognition = null;
    const { measured, voiced } = stopMeter();
    const mr = mediaRecorder;
    const live = !!(mr && mr.state !== 'inactive');
    const blob = live ? new Promise((res) => { onBlob = res; }) : null;
    if (live) { try { mr.stop(); } catch { /* done */ } }
    mediaRecorder = null;
    mediaStream?.getTracks().forEach((t) => t.stop());
    mediaStream = null;
    const finish = () => {
      clearTimeout(silenceTimer);
      if (session !== recSession || !attached) return;
      set({ grading: false });
      const text = heard();
      // Nothing recognised but there is a recording → the server hears it. In
      // 'sr' mode only when the meter heard a voice (or couldn't tell): a silent
      // desktop take stays "Chưa nghe thấy bạn nói" without a Whisper call.
      // Part of the sentence heard and then the recognizer quit (Android's ends
      // at the first pause, a dropped connection): the server hears the whole
      // take, and the better of the two counts.
      const toServer = !now && live && (text
        ? mode === 'sr' && srDead && voiced && coverage(text, i) < 1
        : mode === 'server' || voiced || !measured);
      if (toServer) {
        set({ grading: true, interim: 'Đang chấm phát âm…' });
        // a recorder that never hands its take over must not leave the
        // button on "Đang chấm…" for good
        const late = new Promise((res) => { setTimeout(() => res(null), 4000); });
        Promise.race([blob, late]).then((b) => serverGrade(b, session, i, mode, text));
        return;
      }
      if (text) { if (mode === 'sr') misses = 0; gradeShadow(text, i); return; }
      if (SR() || mode === 'server') gradeShadow('', i);
      else set({ interim: '' });
    };
    // The whole sentence already in (or leaving): nothing worth waiting for
    if (!sr || now || coverage(heard(), i) >= 1) {
      if (sr) { sr.onresult = null; sr.onend = null; sr.onerror = null; try { sr.abort(); } catch { /* ended */ } }
      set({ recording: false });
      finish();
      return;
    }
    // "Đang chấm…" (button off) while the recognizer hands over its last words
    set({ recording: false, grading: true });
    flushRecognition(sr).then(finish);
  }

  // The recording: "Giọng của tôi", and what the server grades when the
  // browser can't. Best-effort next to recognition.
  async function startAudioCapture(session, idx) {
    if (!canRec()) {
      if (!SR()) { stopRecord(); siteToast('Trình duyệt này không hỗ trợ ghi âm.', 'error'); }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!view.recording || session !== recSession) { stream.getTracks().forEach((t) => t.stop()); return; }
      mediaStream = stream;
      startMeter(stream, session);
      const chunks = [];
      const rec = new MediaRecorder(stream);
      mediaRecorder = rec;
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        const blob = chunks.length ? new Blob(chunks, { type: rec.mimeType || chunks[0].type || 'audio/webm' }) : null;
        if (onBlob && session === recSession) { const f = onBlob; onBlob = null; f(blob); }
        if (idx !== view.idx || !attached) return; // already on another sentence
        dropMyAudio();
        myAudioUrl = blob ? URL.createObjectURL(blob) : null;
        set({ hasMine: !!myAudioUrl });
      };
      rec.start();
    } catch (err) {
      console.warn('[shadowing] audio capture unavailable', err);
      if (view.recording && session === recSession && (recMode === 'server' || srDead)) {
        stopRecord();
        siteToast('Không truy cập được micro — hãy cho phép quyền micro trên trình duyệt.', 'error');
      }
    }
  }

  // No recognizer for the rest of the take. With a recording the meter ends
  // the take (a fresh quiet window: the pause that ended the recognizer is not
  // the end of the sentence) and stopRecord sends it to the server; with
  // nothing to record, the take ends now.
  function srGone() {
    srDead = true;
    clearTimeout(silenceTimer); // the meter decides from here
    if (meter) meter.quietSince = 0;
    if (!canRec()) { stopRecord(); return; }
    // No working meter by then (no AudioContext, iOS kept it suspended, the
    // mic never came): nothing would end the take before the hard timer
    silenceTimer = setTimeout(() => {
      if (!meter || !meter.samples || audioCtx?.state !== 'running') stopRecord();
    }, 2500);
  }

  function startRecognition(session) {
    let r;
    try {
      r = new (SR())();
      r.lang = 'en-US';
      // Android Chrome repeats words across results in continuous mode
      r.continuous = !IS_ANDROID;
      r.interimResults = true;
      r.maxAlternatives = 1;
    } catch (err) { console.warn('[shadowing] recognition unavailable', err); srGone(); return; }
    recognition = r;
    let failed = false;
    r.onresult = (e) => {
      if (session !== recSession) return;
      let interim = '';
      finalText = '';
      for (let k = 0; k < e.results.length; k++) {
        if (e.results[k].isFinal) finalText += `${e.results[k][0].transcript} `;
        else interim += e.results[k][0].transcript;
      }
      interimText = interim;
      const said = heard();
      if (recIdx === view.idx) set({ interim: said || 'Đang nghe bạn nói…' });
      if (!view.recording) return; // stopRecord is collecting the last words
      clearTimeout(silenceTimer);
      // Quiet for a moment once the whole sentence is in; a longer wait while
      // words are still missing (a breath in the middle of the sentence)
      silenceTimer = setTimeout(stopRecord, coverage(said) >= 1 ? 800 : 2000);
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // The recognizer gave up (mic clash, offline, blocked): the recording
      // carries on and the server grades the take
      failed = true;
      if ((e.error === 'not-allowed' || e.error === 'service-not-allowed') && !canRec()) {
        siteToast('Không truy cập được micro — hãy cho phép quyền micro trên trình duyệt.', 'error');
      } else if (e.error !== 'not-allowed' && e.error !== 'service-not-allowed' && e.error !== 'network') {
        console.warn('[shadowing] recognition error', e.error);
      }
    };
    r.onend = () => {
      if (session !== recSession || !view.recording || recognition !== r) return;
      // Bank its words: the next recognizer starts from nothing
      srBank = heard();
      finalText = '';
      interimText = '';
      recognition = null;
      if (srBank && coverage(srBank) >= 1) { stopRecord(); return; }
      // Ended early — words still to come, or none yet (it used to end the
      // take right there: "Chưa nghe thấy bạn nói" before the student spoke).
      // Listen on with a new one; not on Android while the recorder holds the
      // mic (there the recording finishes the take and the server hears it).
      const recorderLive = !!(mediaRecorder && mediaRecorder.state === 'recording');
      if (!failed && !(IS_ANDROID && recorderLive) && srRestarts < 4 && Date.now() < takeEnds - 1000) {
        srRestarts++;
        setTimeout(() => {
          if (session === recSession && view.recording && !recognition && !srDead) startRecognition(session);
        }, 120);
        return;
      }
      srGone();
    };
    try { r.start(); } catch (err) {
      recognition = null;
      console.warn('[shadowing] recognition start failed', err);
      srGone();
    }
  }

  function startRecord() {
    if (view.recording || view.grading) return;
    const session = ++recSession;
    recMode = SR() && !serverMode() ? 'sr' : 'server';
    recIdx = view.idx;
    srDead = false;
    srRestarts = 0;
    onBlob = null;
    if (player && isPlaying) { player.pauseVideo(); stopAt = null; }
    srBank = '';
    finalText = '';
    interimText = '';
    set({ continuous: false, recording: true, interim: recMode === 'sr' ? 'Đang nghe bạn nói…' : 'Đang ghi âm — đọc to câu trên…', shScore: null });
    // iOS starts an AudioContext only inside the click
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !audioCtx) audioCtx = new AC();
      if (audioCtx?.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch { audioCtx = null; }

    const seg = segs[view.idx];
    const length = (seg.end - seg.start) / SPEEDS[view.speedIdx];
    const limit = Math.max(6000, length * 2500 + 3000);
    takeEnds = Date.now() + limit;
    hardTimer = setTimeout(stopRecord, limit);

    // Recognition first: on Android only one of them can hold the mic, and the
    // score matters more than the playback button.
    if (recMode === 'sr') startRecognition(session);
    startAudioCapture(session, view.idx);
  }

  const toggleRecord = () => { if (view.recording) stopRecord(); else startRecord(); };

  function playMine() {
    if (!myAudioUrl) return;
    if (player && isPlaying) player.pauseVideo();
    myAudio?.pause();
    myAudio = new Audio(myAudioUrl);
    myAudio.play().catch(() => siteToast('Không phát được bản ghi âm.', 'error'));
  }

  // ══ Dictation ══
  const focusInput = () => ui.input?.()?.focus({ preventScroll: true });

  function resetDictation() {
    const input = ui.input?.();
    if (input) input.value = '';
    set({ ...emptyDictation });
  }

  function dcCheck() {
    const seg = segs[view.idx];
    let typed = tokens((ui.input?.()?.value || '').trim(), !!seg.answer);
    if (!typed.length) return;
    const ref = tokens(dictRef(seg), !!seg.answer);
    if (!ref.length) return;
    // A name / number also counts when only the spacing differs
    const compact = (ws) => ws.map(normWord).join('');
    if (seg.answer && compact(typed) === compact(ref)) typed = ref.slice();
    const { refHit, saidHit } = diffWords(ref, typed);
    const extra = typed.filter((_, k) => !saidHit.has(k));
    const perfect = refHit.size === ref.length && !extra.length;
    const pct = Math.round((refHit.size / ref.length) * 100);
    const vi = view.vi ? seg.vi || '' : '';
    set({
      dcDiff: { ref: ref.map((w, k) => ({ w, hit: refHit.has(k) })), extra },
      // The Vietnamese meaning is the reward for a sentence typed right
      dcVi: [seg.answer ? seg.text : '', perfect ? vi : ''].filter(Boolean).join(' — '),
      dcScore: {
        cls: perfect ? 'good' : scoreClass(pct),
        title: perfect ? '✓ Chính xác!' : `Đúng ${refHit.size}/${ref.length} từ`,
        sub: perfect ? '' : `Từ bôi đỏ là từ bạn thiếu/sai${extra.length ? ', xám gạch ngang là từ thừa' : ''}.`,
      },
      dcChecked: true,
    });
    recordAnswer('dictation', view.idx, refHit.size, ref.length);
    luluReact(perfect ? 100 : pct, 'dictation');
  }

  function dcRetry() {
    resetDictation();
    ui.input?.()?.focus();
  }

  // Next sentence, played straight away: Enter → check, Enter → next
  function dcNext() {
    if (view.idx >= segs.length - 1) return;
    goTo(view.idx + 1);
    focusInput();
    playSegment();
  }

  // The first ask shows the first-letter pattern; each later one opens ONE
  // more letter of the first word not typed right yet.
  function toggleHint() {
    const btn = ui.hintBtn?.();
    const lulu = window.AskLulu;
    if (!view.hintOpen) {
      set({ hintOpen: true });
      if (lulu) {
        lulu.left(btn, DC_MAX_ASKS);
        lulu.say(btn, `Chữ cái đầu mỗi từ đây nè! Bí nữa thì hỏi Lulu tiếp (tối đa ${DC_MAX_ASKS} lần) 🍊`);
      }
      return;
    }
    if (!lulu || dcAsks >= DC_MAX_ASKS) return;
    const seg = segs[view.idx];
    const ref = dictRef(seg);
    const res = lulu.letterHint(ref, ui.input?.()?.value || '', dcHintShown);
    set({ hint: `${tokens(ref, !!seg.answer).length} từ · ${res.pattern}` });
    if (!res.done) { dcAsks += 1; lulu.left(btn, DC_MAX_ASKS - dcAsks); }
    lulu.say(btn, lulu.line(res));
  }

  // ══ Điền từ ══
  const gapCache = new Map();
  function gapsOf(i, level = view.gfLevel) {
    const key = `${level}:${i}`;
    if (!gapCache.has(key)) gapCache.set(key, buildGaps(segs[i], i, level));
    return gapCache.get(key);
  }
  const setGf = (patch) => set({ gf: { ...view.gf, ...patch } });
  // A new object every time: the page focuses that blank when it changes
  const focusGap = (g) => setGf({ focus: { g } });

  function gfType(g, value) {
    const { gf } = view;
    if (gf.done || gf.ok[g]) return;
    const values = gf.values.slice();
    const bad = gf.bad.slice();
    values[g] = value;
    bad[g] = false;
    setGf({ values, bad });
  }

  // The first blank from `from` on (then from the start) with nothing typed
  function emptyGap(from = 0) {
    const n = gapsOf(view.idx).answers.length;
    for (let k = 0; k < n; k++) {
      const g = (from + k) % n;
      if (!view.gf.ok[g] && !(view.gf.values[g] || '').trim()) return g;
    }
    return -1;
  }

  // Enter in a blank: on to the next empty one, else check
  function gfEnter(g) {
    const next = emptyGap(g + 1);
    if (next >= 0 && next !== g) focusGap(next); else gfCheck();
  }

  function gfCheck() {
    const { gf } = view;
    const { answers } = gapsOf(view.idx);
    if (gf.done || !answers.length) return;
    const blank = emptyGap();
    if (blank >= 0) { // no try spent on a half-filled sentence
      setGf({ focus: { g: blank }, score: { cls: 'mid', title: 'Còn ô chưa điền', sub: 'Nghe lại rồi điền nốt. Bí thì hỏi Lulu, hoặc bấm "Xem đáp án".' } });
      return;
    }
    const ok = answers.map((a, g) => !!gf.ok[g] || gapRight(gf.values[g], a));
    const right = ok.filter(Boolean).length;
    if (right === answers.length || gf.tries + 1 >= GF_MAX_TRIES) { gfSettle(ok, gf.tries + 1); return; }
    const tries = gf.tries + 1;
    setGf({
      ok, bad: ok.map((x) => !x), tries, focus: { g: ok.indexOf(false) },
      score: { cls: 'mid', title: `Đúng ${right}/${answers.length} từ`, sub: `Sửa ô màu đỏ nhé — còn ${GF_MAX_TRIES - tries} lần thử.` },
    });
  }

  // "Xem đáp án": the blanks not right yet count as wrong
  function gfReveal() {
    const { gf } = view;
    const { answers } = gapsOf(view.idx);
    if (gf.done || !answers.length) return;
    gfSettle(answers.map((a, g) => !!gf.ok[g] || gapRight(gf.values[g], a)), gf.tries);
  }

  function gfSettle(ok, tries) {
    const i = view.idx;
    const right = ok.filter(Boolean).length;
    const perfect = right === ok.length;
    set({
      gf: {
        ...view.gf, ok, bad: ok.map((x) => !x), tries, done: true,
        score: perfect
          ? { cls: 'good', title: tries === 1 ? '✓ Chính xác!' : `✓ Đúng rồi — sau ${tries} lần thử`, sub: '' }
          : { cls: scoreClass(Math.round((right / ok.length) * 100)), title: `Đúng ${right}/${ok.length} từ`, sub: 'Nghe lại câu này với đáp án nhé — cuối bài bạn sẽ làm lại nó.' },
      },
      gfRedo: perfect ? view.gfRedo.filter((k) => k !== i) : [...new Set([...view.gfRedo, i])].sort((a, b) => a - b),
    });
    recordAnswer('gapfill', i, right, ok.length);
    luluReact(perfect ? 100 : 0, 'gapfill');
    const all = lessonScore('gapfill');
    if (perfect && !gfNextTarget() && all.tried === segs.length) siteToast(`🎉 Xong bài Điền từ — cả bài ${all.pct}%!`, 'success');
  }

  // Straight through the lesson, then the failed sentences until none is left
  function gfNextTarget() {
    const { idx, gfRedo } = view;
    if (!view.gfRedoing && idx < segs.length - 1) return { i: idx + 1, redo: false };
    if (!gfRedo.length) return null;
    return { i: gfRedo.find((k) => k > idx) ?? gfRedo[0], redo: true };
  }
  function gfGo(i, redo) {
    goTo(i);
    set({ gfRedoing: redo });
    focusGap(0);
    playSegment();
  }
  function gfNext() {
    const t = gfNextTarget();
    if (t) gfGo(t.i, t.redo);
  }

  function gfRetry() {
    set({ gf: { ...emptyGapfill(), focus: { g: 0 } } });
  }

  // Each ask opens one more letter of the first blank not right yet
  function gfHint(btn) {
    const { gf } = view;
    if (gf.done || gf.asks >= GF_MAX_ASKS) return;
    const { answers } = gapsOf(view.idx);
    const g = answers.findIndex((a, k) => !gf.ok[k] && !gapRight(gf.values[k], a));
    if (g < 0) { window.AskLulu?.say(btn, 'Cậu điền đúng hết rồi đó, bấm Kiểm tra thôi! 🎉'); return; }
    const letters = gf.letters.slice();
    letters[g] = Math.min(answers[g].length, (letters[g] || 0) + 1);
    setGf({ letters, asks: gf.asks + 1, focus: { g } });
    window.AskLulu?.say(btn, `Ô thứ ${g + 1} bắt đầu bằng “${answers[g].slice(0, letters[g])}” nè 🍊`);
  }

  // ══ Moving around ══
  // keepPlaying: the video plays on and only the sentence on screen moves
  function goTo(i, { keepPlaying = false } = {}) {
    if (i < 0 || i >= segs.length) return;
    if (view.recording) stopRecord();
    const patch = {};
    if (!keepPlaying) {
      if (player && isPlaying) player.pauseVideo();
      stopAt = null;
      patch.continuous = false;
    }
    dropMyAudio();
    dcHintShown = [];
    dcAsks = 0;
    const hintBtn = ui.hintBtn?.();
    if (hintBtn) {
      hintBtn.querySelector('.ask-lulu-left')?.remove();
      hintBtn.disabled = false; // AskLulu.left turned it off on the last ask
    }
    resetDictation();
    set({ ...patch, idx: i, subGap: false, interim: '', spoken: null, shScore: null, hasMine: false, hintOpen: false, hint: null, gf: emptyGapfill(), gfRedoing: false });
    if (view.mode === 'watch') hideCaptions();
    if (view.mode === 'dictation' && !keepPlaying && wide()) focusInput();
    if (view.mode === 'gapfill' && !keepPlaying && wide()) focusGap(0);
  }

  // ← / → / "Câu tiếp": move and play it straight away; in watch mode a
  // playing video carries on from the new sentence.
  function step(delta) {
    const i = view.idx + delta;
    if (i < 0 || i >= segs.length) return;
    const wasPlaying = isPlaying;
    goTo(i);
    if (view.mode !== 'watch') playSegment();
    else if (wasPlaying) watchFrom();
  }

  function clickSentence(i) {
    if (view.mode === 'gapfill' && i === view.idx) { // hear it again, keep what is typed
      stopAt = null; // playSegment would pause a sentence still playing
      playSegment();
      return;
    }
    goTo(i);
    if (view.mode === 'shadowing' || view.mode === 'gapfill') playSegment();
    else if (view.mode === 'watch') watchFrom();
  }

  function setMode(m) {
    const mode = MODES.includes(m) ? m : 'shadowing';
    if (view.recording) stopRecord();
    if (view.lastMode !== mode) savePrefs({ lastMode: mode });
    set({ mode, lastMode: mode, wtDone: null, coverLifted: false });
    if (mode !== 'shadowing') hideCaptions();
    onModeChange(mode);
    goTo(view.idx);
  }

  // The click that picks a mode is also the gesture that lets the video start
  function chooseMode(m) {
    // nothing practised in this opening yet: carry on where the last one stopped
    const fresh = SCORED.every((k) => !Object.keys(view.answers[k]).length);
    const from = fresh && m !== 'watch' ? resumeIndex(m) : view.idx;
    set({ chooser: false, idx: from });
    if (fresh && from > 0) siteToast(`Làm tiếp từ câu ${from + 1} — câu có ↺ là điểm lần trước.`, 'info', 4000);
    setMode(m);
    if (m === 'watch') watchFrom(0);
    else playSegment();
  }

  function setOption(name, value) {
    if (name === 'vi') {
      set({ vi: value });
      savePrefs({ vi: value });
      return;
    }
    set({ [name]: value, ...(name === 'gfCover' && { coverLifted: false }) });
    savePrefs({ [name]: value });
    if (name === 'hide' || name === 'gfLevel') goTo(view.idx);
    if (name === 'sub' && view.mode === 'watch') hideCaptions(); // ours replace YouTube's
  }

  function toggleBigVideo() {
    const bigVideo = !view.bigVideo;
    set({ bigVideo });
    savePrefs({ bigVideo });
  }

  function toggleSubtitles() { setOption('sub', !view.sub); }

  // ══ Saving ══
  // Settles once the server has the scores (the list then shows them)
  function save() {
    const pending = [];
    for (const m of SCORED) {
      if (!dirty[m]) continue;
      const answers = Object.entries(view.answers[m]).map(([i, a]) => ({ segmentIndex: Number(i), matchedWords: a.matched, totalWords: a.total }));
      if (!answers.length) continue;
      dirty[m] = false;
      // A failed save (offline, server waking up) stays dirty, so the next
      // one (tab hidden, leaving the lesson) sends it again — it was dropped.
      pending.push(apiFetch(`/shadowing/lessons/${encodeURIComponent(lesson.slug)}/attempt`, {
        method: 'POST', keepalive: true, body: JSON.stringify({ mode: m, answers, sessionId }),
      }).catch(() => { dirty[m] = true; }));
    }
    return Promise.all(pending);
  }
  // Phones often kill a hidden tab without any pagehide
  const onHidden = () => { if (document.visibilityState === 'hidden') save(); };

  function onKey(e) {
    if (view.chooser) {
      if (e.key === 'Escape') set({ chooser: false });
      else if (/^[1-4]$/.test(e.key)) chooseMode(MODES[Number(e.key) - 1]);
      return;
    }
    const play = view.mode === 'watch' ? watchToggle : playSegment;
    if (e.ctrlKey && e.code === 'Space') { e.preventDefault(); play(); return; }
    const t = e.target;
    if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter' && view.mode === 'gapfill' && view.gf.done && t?.tagName !== 'BUTTON' && t?.tagName !== 'A') { e.preventDefault(); gfNext(); return; }
    if (e.code === 'Space') {
      // A focused button would also "click" itself on keyup
      if (t?.tagName === 'BUTTON') t.blur();
      e.preventDefault();
      play();
    } else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if ((e.key === 'r' || e.key === 'R') && view.mode === 'shadowing') toggleRecord();
    else if ((e.key === 'c' || e.key === 'C') && view.mode === 'watch') toggleSubtitles();
  }

  return {
    view: { ...view },

    attach(elements, listener) {
      ui = elements;
      onView = listener;
      attached = true;
      document.addEventListener('keydown', onKey);
      // pagehide is fired on window: the old document listener never ran
      window.addEventListener('pagehide', save);
      document.addEventListener('visibilitychange', onHidden);
      createPlayer();
      onModeChange(view.mode);
      if (view.mode === 'dictation' && !view.chooser && wide()) focusInput();
      if (view.mode === 'gapfill' && !view.chooser && wide()) focusGap(0);
    },

    // Leaving the lesson. Returns the save, so the list can show the new scores.
    detach() {
      if (view.recording) stopRecord(true);
      clearTimeout(saveTimer);
      const saved = save();
      attached = false;
      recSession++; // a server grade still on its way lands nowhere
      stopMeter();
      try { audioCtx?.close(); } catch { /* closed */ }
      audioCtx = null;
      onView = null;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onHidden);
      stopPoll();
      clearTimeout(bufTimer);
      bufTimer = null;
      stopAt = null;
      isPlaying = false;
      myAudio?.pause();
      dropMyAudio();
      try { player?.destroy(); } catch { /* ignore */ }
      player = null;
      ui.host?.replaceChildren();
      return saved;
    },

    setMode, chooseMode, closeChooser: () => set({ chooser: false }),
    goTo, step, clickSentence, playSegment, playAll, watchFrom, watchToggle, cycleSpeed,
    toggleRecord, playMine, dcCheck, dcRetry, dcNext, toggleHint, setOption, playSlow,
    gfType, gfEnter, gfCheck, gfReveal, gfNext, gfNextTarget, gfRedoNow: (i) => gfGo(i, true), gfRetry, gfHint,
    gapsOf, gapMask: (i, level) => gapText(gapsOf(i, level)), gapHint: (g) => lettersShown(gapsOf(view.idx).answers[g], view.gf.letters[g]), toggleBigVideo, toggleSubtitles,
    liftCover: () => set({ coverLifted: true }),
    lessonScore,
    prior,
  };
}
