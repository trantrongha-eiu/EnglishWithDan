// Speaking History, shared by the History screen, the home page's "Bài gần
// đây", the question list's "Đã luyện · 6.5" badges and the "Lần trước"
// strip under an open question (engine.js). One list from
// GET /api/speaking/history, loaded on demand and reloaded after a new
// answer is graded (invalidate()).

const API = () => ((window.AuthService && window.AuthService.API) || 'https://englishwithdan.onrender.com/api').replace(/\/+$/, '');
const STEP = 60;           // attempts per load / "Tải thêm"
const MAX = 200;           // the backend's own cap
const STALE_MS = 2 * 60 * 1000;

let snap = { status: 'idle', attempts: [], total: 0, hasMore: false, error: '', loadedAtMs: 0 };
let limit = STEP;
let stale = true;
let loadedAt = 0;
let inflight = null;
let byQuestion = null; // questionId → [{ attempt, errors }] newest first
const subs = new Set();

function emit() { subs.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }
function set(patch) { snap = { ...snap, ...patch }; byQuestion = null; emit(); }

async function fetchJson(path) {
  const headers = window.AuthService ? window.AuthService.authHeader() : { Authorization: `Bearer ${localStorage.getItem('token')}` };
  const res = await fetch(API() + path, { headers });
  if (window.ApiClient) return window.ApiClient.handleResponse(res);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Every mistake an attempt records, in one shape:
//   { wrong, fix, note, kind: 'error'|'unnatural', by: 'ai'|'teacher', question, part }
// — a single answer's corrections, each answer's edits in a graded session,
// and the teacher's highlights.
export function errorsOf(a) {
  if (!a) return [];
  const fb = a.aiFeedback || {};
  const out = [];
  const t = a.teacherReview;
  if (t && t.reviewedAt && Array.isArray(t.highlights)) {
    t.highlights.forEach((h) => {
      if (!h || !h.quote) return;
      out.push({ wrong: h.quote, fix: h.fix || '', note: h.note || '', kind: h.type === 'unnatural' ? 'unnatural' : 'error', by: 'teacher', question: a.question || '', part: a.part,
        // a single answer's question → "Luyện lại" on the teacher's mistakes too
        questionId: a.questionId && !isSession(a) ? String(a.questionId) : '' });
    });
  }
  const answers = Array.isArray(a.sessionAnswers) ? a.sessionAnswers : [];
  const reviews = Array.isArray(fb.answerReviews) ? fb.answerReviews : [];
  if (reviews.length) {
    reviews.forEach((r) => {
      const ans = answers.find((x) => Number(x.index) === Number(r.index)) || {};
      (r.edits || []).forEach((e) => {
        if (!e || !e.quote) return;
        out.push({ wrong: e.quote, fix: e.fix || '', note: e.note || '', kind: e.type === 'unnatural' ? 'unnatural' : 'error', by: 'ai', question: ans.question || a.question || '', part: ans.part || a.part, questionId: ans.questionId || '' });
      });
    });
  } else {
    (fb.corrections || []).forEach((c) => {
      if (!c || !(c.original || c.corrected)) return;
      out.push({ wrong: c.original || '', fix: c.corrected || '', note: c.explanation || '', kind: 'error', by: 'ai', question: a.question || '', part: a.part, questionId: a.questionId ? String(a.questionId) : '' });
    });
  }
  return out;
}

export const isFullMock = (a) => a && a.topic === 'Full Mock Test';
export const isSession = (a) => !!(a && Array.isArray(a.sessionAnswers) && a.sessionAnswers.length > 1);

function index() {
  if (byQuestion) return byQuestion;
  byQuestion = new Map();
  const add = (qid, attempt, errors) => {
    if (!qid) return;
    const k = String(qid);
    if (!byQuestion.has(k)) byQuestion.set(k, []);
    const list = byQuestion.get(k);
    if (!list.some((x) => x.attempt === attempt)) list.push({ attempt, errors });
  };
  snap.attempts.forEach((a) => {
    const errs = errorsOf(a);
    if (a.questionId && !isSession(a)) add(a.questionId, a, errs.length);
    (a.sessionAnswers || []).forEach((ans) => {
      if (ans && ans.questionId) add(ans.questionId, a, errs.filter((e) => e.questionId === ans.questionId).length);
    });
  });
  return byQuestion;
}

export const historyStore = {
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  getSnapshot() { return snap; },
  loaded() { return snap.status === 'ready' || (snap.status === 'loading' && snap.attempts.length > 0); },

  // Loads (or reloads) the list. Without force, a fresh list is kept.
  load({ force = false } = {}) {
    const fresh = !stale && snap.status === 'ready' && Date.now() - loadedAt < STALE_MS;
    if (!force && fresh) return Promise.resolve(snap);
    if (inflight) return inflight;
    set({ status: 'loading', error: '' });
    inflight = fetchJson(`/speaking/history?limit=${limit}`)
      .then((d) => {
        stale = false;
        loadedAt = Date.now();
        set({ status: 'ready', attempts: d.attempts || [], total: d.total || 0, hasMore: !!d.hasMore, error: '', loadedAtMs: loadedAt });
        return snap;
      })
      .catch((e) => {
        set({ status: 'error', error: (e && e.message) || 'Lỗi tải lịch sử' });
        return snap;
      })
      .finally(() => { inflight = null; });
    return inflight;
  },

  more() {
    if (limit >= MAX) return Promise.resolve(snap);
    limit = Math.min(MAX, limit + STEP);
    return this.load({ force: true });
  },
  canLoadMore() { return snap.hasMore && limit < MAX; },

  // A new answer was saved/graded: the next view reloads.
  invalidate() { stale = true; },

  // A new visit to the page (another account may have logged in since).
  reset() {
    stale = true;
    limit = STEP;
    loadedAt = 0;
    snap = { status: 'idle', attempts: [], total: 0, hasMore: false, error: '', loadedAtMs: 0 };
    byQuestion = null;
  },

  find(id) { return snap.attempts.find((a) => String(a._id) === String(id)) || null; },
  forQuestion(qid) { return qid ? (index().get(String(qid)) || []) : []; },
};
