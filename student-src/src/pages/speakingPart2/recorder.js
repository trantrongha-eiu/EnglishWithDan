// 🎙️ Nhại: hearing one take of a sentence, outside React (it runs on timers,
// the mic and the browser's recognizer). The screen gets what changed
// through `ui` callbacks. Same behaviour as the old js/speaking-part2.js:
//
//  'sr'     the browser's own speech-to-text (desktop Chrome / Edge, Android
//           Chrome) + a parallel recording for "Giọng tôi".
//  'server' record only, then POST /speaking-part2/transcribe (Whisper).
//           iPhone/iPad (Safari, Zalo, Google app…) and in-app browsers:
//           there the recognizer and the recorder fight over the mic and the
//           student got "Chưa nghe thấy bạn nói" on every take (2026-11-16).
//           Also any browser with no SpeechRecognition, and a device where
//           'sr' missed a voiced take twice (SH_SERVER_KEY).
//  Either way a take the recognizer heard nothing of, but that has a
//  recording, goes to the server instead of failing.
//
// One take can need several recognizers (2026-12-12, same as Shadowing):
// Chrome's ends by itself after a pause / "no-speech" / a dropped connection,
// Android's at the first pause. The words heard so far are kept (rec.bank) and
// a new one listens on; on Android, where the recorder holds the mic, the
// recording finishes the take and the server hears it — the better of the
// two transcripts counts. A stopped recognizer gets up to 1 s to hand over
// its last words (they used to be dropped: "I'm Neil and I'm" with no "Pippa").
import { API } from '../../utils/api';
import { siteToast } from '../../utils/shell';
import { gradeTake, wc } from '../../utils/speakingPart2';

const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const UA = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
export const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const IS_ANDROID = /Android/i.test(UA);
export const IS_ZALO = /Zalo/i.test(UA);
const IN_APP = /Zalo|FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|GSA\/|; wv\)/i.test(UA);
const canRec = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const SH_SERVER_KEY = 'sp2_sh_server';
const VOICE_LEVEL = 0.02; // RMS that counts as talking (speech ≈ 0.02–0.3)

function serverMode() {
  if (!canRec()) return false;
  if (!SR() || IS_IOS || IN_APP) return true;
  try { return localStorage.getItem(SH_SERVER_KEY) === '1'; } catch { return false; }
}
export const canShadow = () => !!SR() || canRec();

// ui (setUi): { phase(p), interim(t), heard(text), noVoice(info), failed(title, sub),
//       mine(hasUrl), level(0..1), active() → the shadow screen is up }
const NO_UI = { phase() {}, interim() {}, heard() {}, noVoice() {}, failed() {}, mine() {}, level() {}, active: () => false };
export function createRecorder() {
  let ui = NO_UI;
  const rec = {
    on: false, busy: false, mode: 'sr', recog: null, media: null, stream: null, text: '', bank: '', silence: null, hard: null,
    session: 0, url: null, audio: null, ctx: null, lv: null, peak: 0, voiced: false, srDead: false, srErr: '', micErr: '',
    onBlob: null, misses: 0, idx: -1, sentence: '', ends: 0, restarts: 0,
  };
  const heard = () => `${rec.bank} ${rec.text}`.replace(/\s+/g, ' ').trim();
  const cover = (said) => gradeTake(rec.sentence, said).pct;

  function startRecognition(session) {
    let recog;
    try { recog = new (SR())(); } catch { srGone(); return; }
    rec.recog = recog;
    recog.lang = 'en-US';
    recog.continuous = !IS_ANDROID;
    recog.interimResults = true;
    recog.maxAlternatives = 1;
    recog.onresult = (e) => {
      if (session !== rec.session) return;
      let interim = ''; let fin = '';
      for (let k = 0; k < e.results.length; k++) {
        if (e.results[k].isFinal) fin += e.results[k][0].transcript + ' ';
        else interim += e.results[k][0].transcript;
      }
      // Grade on everything heard, not just isFinal results (iOS Safari
      // often ends with the whole sentence still interim)
      rec.text = fin + interim;
      const said = heard();
      ui.interim(said || 'Đang nghe bạn nói…');
      if (!rec.on) return; // stop() is collecting the last words
      clearTimeout(rec.silence);
      // Quiet for a moment once the whole sentence is in; a longer wait while
      // words are still missing (a breath in the middle of the sentence)
      rec.silence = setTimeout(() => stop(), cover(said) >= 100 ? 800 : 2000);
    };
    let failed = false;
    recog.onerror = (e) => {
      if (session !== rec.session) return;
      rec.srErr = e.error;
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // The recognizer gave up (mic clash, offline, service blocked): keep
      // recording, the take is graded by the server instead
      failed = true;
      if (e.error === 'network' && !rec.media) siteToast('Không kết nối được dịch vụ nhận diện giọng nói — kiểm tra mạng rồi thử lại.', 'error');
    };
    recog.onend = () => {
      if (session !== rec.session || !rec.on || rec.recog !== recog) return;
      rec.bank = heard();
      rec.text = '';
      rec.recog = null;
      if (rec.bank && cover(rec.bank) >= 100) { stop(); return; }
      // Ended early — words still to come, or none yet: listen on with a new
      // one; not on Android while the recorder holds the mic
      const recorderLive = !!(rec.media && rec.media.state === 'recording');
      if (!failed && !(IS_ANDROID && recorderLive) && rec.restarts < 4 && Date.now() < rec.ends - 1000) {
        rec.restarts++;
        setTimeout(() => {
          if (session === rec.session && rec.on && !rec.recog && !rec.srDead) startRecognition(session);
        }, 120);
        return;
      }
      srGone();
    };
    try { recog.start(); } catch { rec.recog = null; srGone(); }
  }

  // No recognizer for the rest of the take. With a recording the level meter
  // ends it (a fresh quiet window: the pause that ended the recognizer is not
  // the end of the sentence); with nothing recording, the take ends now.
  function srGone() {
    rec.srDead = true;
    clearTimeout(rec.silence);
    if (rec.lv) rec.lv.quietSince = 0;
    if (!canRec()) { stop(); return; }
    // No working meter by then (no AudioContext, iOS kept it suspended, the
    // mic never came): nothing would end the take before the hard timer
    rec.silence = setTimeout(() => {
      if (!rec.lv || !rec.lv.samples || !rec.ctx || rec.ctx.state !== 'running') stop();
    }, 2500);
  }

  // Ask a stopped recognizer for its final words, up to 1 s
  function flushRecognition(recog) {
    return new Promise((resolve) => {
      let t = null;
      const done = () => {
        clearTimeout(t);
        recog.onresult = null; recog.onend = null; recog.onerror = null;
        try { recog.abort(); } catch { /* ended */ }
        resolve();
      };
      recog.onend = done;
      t = setTimeout(done, 1000);
      try { recog.stop(); } catch { done(); }
    });
  }

  function captureOwnVoice(session, recIdx) {
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((stream) => {
      if (!rec.on || session !== rec.session) { stream.getTracks().forEach((t) => t.stop()); return; }
      rec.stream = stream;
      startMeter(stream, session);
      const chunks = [];
      let mr;
      try { mr = new MediaRecorder(stream); } catch { return; }
      rec.media = mr;
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        const blob = chunks.length ? new Blob(chunks, { type: mr.mimeType || chunks[0].type || 'audio/webm' }) : null;
        if (session === rec.session && rec.onBlob) { const f = rec.onBlob; rec.onBlob = null; f(blob); }
        if (rec.idx !== recIdx || !ui.active()) return;
        if (rec.url) { try { URL.revokeObjectURL(rec.url); } catch { /* gone */ } }
        rec.url = blob ? URL.createObjectURL(blob) : null;
        ui.mine(!!rec.url);
      };
      mr.start();
    }).catch((err) => {
      if (session !== rec.session) return;
      rec.micErr = err?.name || 'Error';
      // Audio-only take with no mic = nothing to grade; recognition mode
      // still scores without the recording
      if (rec.on && (rec.mode === 'server' || rec.srDead)) stop();
    });
  }

  function primeMeter() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!rec.ctx) rec.ctx = new AC();
      if (rec.ctx.state === 'suspended') rec.ctx.resume().catch(() => {});
    } catch { rec.ctx = null; }
  }
  // Live level → the ring around the mic (the student SEES the mic hear
  // them), "voiced" for the server fallback, and stop-on-silence for takes
  // with no recognizer to say they're done
  function startMeter(stream, session) {
    stopMeter();
    if (!rec.ctx) return;
    try {
      const src = rec.ctx.createMediaStreamSource(stream); const an = rec.ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      const buf = new Float32Array(an.fftSize);
      let loud = 0;
      const lv = { src, samples: 0, quietSince: 0 };
      lv.timer = setInterval(() => {
        if (!rec.on || session !== rec.session || !rec.ctx || rec.ctx.state !== 'running') return;
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        lv.samples++;
        if (rms > rec.peak) rec.peak = rms;
        ui.level(Math.min(1, rms / 0.12).toFixed(2));
        if (rms > VOICE_LEVEL) { loud++; lv.quietSince = 0; if (loud >= 2) rec.voiced = true; } else if (!lv.quietSince) lv.quietSince = Date.now();
        if (rec.voiced && lv.quietSince && Date.now() - lv.quietSince > 1700 && (rec.mode === 'server' || rec.srDead)) stop();
      }, 100);
      rec.lv = lv;
    } catch { rec.lv = null; }
  }
  function stopMeter() {
    const lv = rec.lv;
    rec.lv = null;
    if (!lv) return false;
    clearInterval(lv.timer);
    try { lv.src.disconnect(); } catch { /* gone */ }
    return lv.samples >= 5;
  }

  // fallback: the part of the take the browser heard — the better of it and
  // the server's transcript counts, and it stands in when the server can't answer
  function serverGrade(blob, session, idx, mode, measured, fallback = '', sentence = '') {
    const stale = () => session !== rec.session || rec.idx !== idx || !ui.active();
    const done = () => { rec.busy = false; if (!stale()) ui.phase('idle'); };
    if (!blob || blob.size < 800) { done(); if (!stale()) { if (fallback) ui.heard(fallback); else noVoice(measured); } return; }
    const type = blob.type || '';
    const fd = new FormData();
    fd.append('audio', blob, 'take.' + (/mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm'));
    const token = localStorage.getItem('token');
    fetch(API + '/speaking-part2/transcribe', { method: 'POST', headers: token ? { Authorization: 'Bearer ' + token } : {}, body: fd })
      .then((res) => res.json().catch(() => ({})).then((d) => ({ ok: res.ok, d: d || {} })))
      .then((x) => {
        done();
        if (stale()) return;
        if (!x.ok || !x.d.success) {
          if (fallback) { ui.heard(fallback); return; }
          ui.failed(x.d.message || 'Chưa chấm được lần này', 'Bấm micro để thử lại nhé.'); ui.interim(''); return;
        }
        const t = String(x.d.transcript || '').trim();
        if (fallback) { ui.heard(!t || gradeTake(sentence, fallback).pct >= gradeTake(sentence, t).pct ? fallback : t); return; }
        if (!t) { noVoice(measured); return; }
        // The browser's recognizer missed a take that had words in it:
        // twice and this device is switched to server grading for good
        if (mode === 'sr' && ++rec.misses >= 2) { try { localStorage.setItem(SH_SERVER_KEY, '1'); } catch { /* storage off */ } }
        ui.heard(t);
      })
      .catch(() => {
        done();
        if (stale()) return;
        if (fallback) { ui.heard(fallback); return; }
        ui.interim('');
        ui.failed('Mất kết nối khi gửi bản ghi', 'Kiểm tra mạng rồi bấm micro thử lại.');
      });
  }
  function noVoice(measured) {
    ui.interim('');
    const denied = /NotAllowed|Security|PermissionDenied/i.test(rec.micErr) || rec.srErr === 'not-allowed' || rec.srErr === 'service-not-allowed';
    const noMic = /NotFound|NotReadable|Overconstrained/i.test(rec.micErr) || rec.srErr === 'audio-capture';
    ui.noVoice({ denied, noMic, silent: !!(measured && !rec.voiced) });
  }

  // silent: leaving the screen / another sentence, stop without grading
  function stop(silent) {
    if (!rec.on) return;
    rec.on = false;
    clearTimeout(rec.silence); clearTimeout(rec.hard);
    const recog = rec.recog; rec.recog = null;
    const measured = stopMeter();
    const mr = rec.media; rec.media = null;
    const live = !!(mr && mr.state !== 'inactive');
    const { session, idx, mode, sentence } = rec;
    const quit = silent === true || !ui.active();
    const blob = live && !quit ? new Promise((res) => { rec.onBlob = res; }) : null;
    if (live) { try { mr.stop(); } catch { /* done */ } }
    if (rec.stream) { rec.stream.getTracks().forEach((t) => t.stop()); rec.stream = null; }
    const drop = (r) => { if (r) { r.onend = null; r.onresult = null; r.onerror = null; try { r.abort(); } catch { /* done */ } } };
    if (quit) { drop(recog); rec.onBlob = null; rec.busy = false; ui.phase('idle'); return; }
    const finish = () => {
      clearTimeout(rec.silence);
      if (session !== rec.session || !ui.active()) return;
      rec.busy = false;
      const text = heard();
      // Nothing recognised but there is a recording → the server hears it.
      // Always, not only when the level meter saw a voice: a meter that reads
      // zeros (iOS quirk) must never leave a student stuck again. Part of the
      // sentence heard and then the recognizer quit for good (Android's ends
      // at the first pause): the server hears the whole take too.
      const toServer = live && (!text || (mode === 'sr' && rec.srDead && rec.voiced && cover(text) < 100));
      if (toServer) {
        rec.busy = true;
        ui.phase('busy');
        ui.interim('Đang chấm phát âm…');
        // a recorder that never hands its take over must not leave the mic
        // on "Đang chấm…" for good
        const late = new Promise((res) => { setTimeout(() => res(null), 4000); });
        Promise.race([blob, late]).then((b) => serverGrade(b, session, idx, mode, measured, text, sentence));
        return;
      }
      ui.phase('idle');
      if (text) { if (mode === 'sr') rec.misses = 0; ui.heard(text); } else noVoice(measured);
    };
    // The whole sentence already in (or no recognizer): nothing to wait for
    if (!recog || cover(heard()) >= 100) { drop(recog); finish(); return; }
    // "Đang chấm…" while the recognizer hands over its last words
    rec.busy = true;
    ui.phase('busy');
    flushRecognition(recog).then(finish);
  }

  return {
    setUi(x) { ui = x || NO_UI; },
    get on() { return rec.on; },
    get busy() { return rec.busy; },
    start(sentence, idx) {
      if (rec.on || rec.busy || !canShadow()) return;
      if (rec.audio) rec.audio.pause();
      const session = ++rec.session;
      Object.assign(rec, { on: true, text: '', bank: '', peak: 0, voiced: false, srDead: false, srErr: '', micErr: '', onBlob: null, idx, sentence, restarts: 0 });
      rec.mode = SR() && !serverMode() ? 'sr' : 'server';
      primeMeter(); // inside the click: iOS only starts an AudioContext from a gesture
      ui.interim(rec.mode === 'sr' ? 'Đang nghe bạn nói…' : 'Đang ghi âm — đọc to câu trên…');
      ui.phase('rec');
      const limit = Math.max(7000, wc(sentence) * 900 + 4000);
      rec.ends = Date.now() + limit;
      rec.hard = setTimeout(() => stop(), limit);
      // Recognition first, own-voice capture after (Android lets only one hold the mic)
      if (rec.mode === 'sr') startRecognition(session);
      if (canRec()) captureOwnVoice(session, idx);
    },
    stop,
    // Another sentence / leaving: drop a server grade still in flight and the last take
    reset() {
      stop(true);
      const wasBusy = rec.busy;
      rec.session++; rec.busy = false; rec.onBlob = null;
      if (wasBusy) ui.phase('idle'); // a grade dropped mid-way must not leave the mic on "Đang chấm…"
      if (rec.audio) rec.audio.pause();
      if (rec.url) { try { URL.revokeObjectURL(rec.url); } catch { /* gone */ } rec.url = null; }
      rec.idx = -1;
    },
    playMine() {
      if (!rec.url) return;
      if (rec.audio) rec.audio.pause();
      rec.audio = new Audio(rec.url);
      rec.audio.play().catch(() => siteToast('Không phát được bản ghi âm.', 'error'));
    },
    hasMine: () => !!rec.url,
    dispose() {
      this.reset();
      try { rec.ctx?.close(); } catch { /* closed */ }
      rec.ctx = null;
    },
  };
}
