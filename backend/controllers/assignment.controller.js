'use strict';

// Homework assignments. Teacher routes hang off /api/classes/:classId
// (guarded by staffOnly + loadOwnedClass from middleware/classAccess.js);
// student routes are /api/assignments/* and derive access purely from
// req.user._id + a live ClassEnrollment lookup — never from the request.

const mongoose = require('mongoose');
const Assignment = require('../models/Assignment');
const AssignmentProgress = require('../models/AssignmentProgress');
const ClassEnrollment = require('../models/ClassEnrollment');
const Message = require('../models/Message');
const rcs = require('../services/resourceCompletionService');
const svc = require('../services/assignmentService');
const mockTestService = require('../services/mockTestService');
const listeningService = require('../services/listeningService');
const speakingPart2Service = require('../services/speakingPart2Service');
const classAttendanceService = require('../services/classAttendanceService');
const vgs = require('../services/vocabGoalService');
const vocabBookService = require('../services/vocabBookService');
const ClassGroup = require('../models/ClassGroup');
const { SLOTS: DEFAULT_BOOK_SLOTS, canonicalName: canonicalBookName } = require('../utils/defaultVocabBooks');
const mediaStore = require('../services/mediaStore');
const r2Service = require('../services/r2Service');
const contentViewService = require('../services/contentViewService');
const { findActiveEnrollment } = require('../middleware/classAccess');
const logger = require('../utils/logger');
const { withRequestMemo } = require('../utils/requestMemo');
const { normalizeParts } = require('../utils/partSelection');
const ListeningTest = require('../models/ListeningTest');
const ListeningSection = require('../models/ListeningSection');

// Deadline / archive / resource edits change how many assignments each
// student is behind on, which feeds the enrollment's warning/failed status —
// recompute now rather than waiting for the nightly sweep. Best-effort: the
// edit itself already succeeded.
async function refreshClassStatus(classId) {
  try {
    await classAttendanceService.refreshClass(classId);
  } catch (err) {
    logger.error('[assignment] refreshClass failed', { classId: String(classId), error: err.message });
  }
}

// The admin's <input type="datetime-local"> sends a naive "YYYY-MM-DDTHH:mm"
// string with no timezone offset. `new Date(naiveString)` parses a
// date-time string lacking an offset in the RUNNING PROCESS's local
// timezone (ECMA-262 Date Time String Format) — i.e. the backend server's
// TZ, not the teacher's browser. If the server isn't pinned to Vietnam time
// (e.g. a cloud host defaulting to UTC), every deadline silently shifts by
// the server/VN offset. The whole Classroom feature already commits to
// Asia/Ho_Chi_Minh elsewhere (see utils/streak.js / userService.js's
// '+07:00' day-bucketing), so anchor a naive string to that same offset
// before parsing; a string that already carries its own offset/Z is left as-is.
function parseVnDeadline(input) {
  if (!input) return null;
  const s = String(input).trim();
  const hasOffset = /Z$|[+-]\d{2}:?\d{2}$/.test(s);
  const d = new Date(hasOffset ? s : `${s}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// The deadline field of a create/edit: empty = no deadline; anything else
// must be a real date — a garbled value used to be saved as "no deadline"
// without a word, silently lifting the deadline off the whole class.
function readDeadline(input) {
  if (input === null || input === undefined || (typeof input === 'string' && !input.trim())) return { value: null };
  if (typeof input !== 'string') return { error: 'Deadline không hợp lệ' };
  const d = parseVnDeadline(input);
  if (!d) return { error: 'Deadline không hợp lệ' };
  // a typo'd year (0202 / 20266) would read as missed by everyone / never due
  const y = d.getUTCFullYear();
  if (y < 2020 || y > 2100) return { error: 'Deadline không hợp lệ' };
  return { value: d };
}

// Title / instruction: text only, capped at the schema's limits (an over-long
// paste used to come back as a raw English Mongoose validation message).
const TITLE_MAX = 200;
const INSTRUCTION_MAX = 4000;
function readTitle(v) {
  if (typeof v !== 'string' || !v.trim()) return { error: 'Tên bài tập là bắt buộc' };
  return { value: v.trim().slice(0, TITLE_MAX) };
}
function readInstruction(v) {
  if (v === null || v === undefined) return { value: '' };
  if (typeof v !== 'string') return { error: 'Hướng dẫn không hợp lệ' };
  return { value: v.trim().slice(0, INSTRUCTION_MAX) };
}

const CLIENT_KEY_RE = /^[\w-]{8,80}$/;

// A create/edit that failed for a reason other than bad input is a server
// error (500, logged) — it used to come back as a 400 carrying the raw
// exception text.
function sendSaveError(res, err, where) {
  if (err && err.name === 'VersionError') {
    return res.status(409).json({ success: false, message: 'Bài tập vừa được sửa ở nơi khác — đóng lại, mở lại rồi sửa tiếp.' });
  }
  if (err && (err.name === 'ValidationError' || err.name === 'CastError')) {
    return res.status(400).json({ success: false, message: 'Dữ liệu bài tập không hợp lệ' });
  }
  logger.error(`[assignment] ${where} failed`, { error: err && err.message });
  return res.status(500).json({ success: false, message: 'Lỗi server' });
}

// Only files this feature uploaded itself (POST .../assignments/images puts
// them under "assignments/") are ever deleted with an assignment: an image
// item is just a URL the request supplied, so without this check deleting an
// assignment could delete any file on our storage it pointed at — a listening
// audio, a reading picture, another assignment's photo.
const ASSIGNMENT_MEDIA_PREFIX = 'assignments/';
function ownedImageFiles(resources) {
  const out = [];
  for (const r of resources || []) {
    if (r.kind !== 'image') continue;
    for (const im of r.images || []) {
      if (!im) continue;
      const key = r2Service.keyOf(im.url);
      if (key) {
        if (key.startsWith(ASSIGNMENT_MEDIA_PREFIX) && !key.includes('..')) out.push({ url: im.url, publicId: '' });
      } else if (typeof im.publicId === 'string' && im.publicId.startsWith(ASSIGNMENT_MEDIA_PREFIX)
        && !im.publicId.includes('..') && !/^https?:/i.test(im.publicId)) {
        out.push({ url: '', publicId: im.publicId });
      }
    }
  }
  return out;
}

// ...minus the ones another assignment still shows (the same photo given to
// a second class keeps working there).
async function imageFilesToDelete(resources) {
  const own = ownedImageFiles(resources);
  if (!own.length) return [];
  const urls = own.map((x) => x.url).filter(Boolean);
  const pids = own.map((x) => x.publicId).filter(Boolean);
  const or = [];
  if (urls.length) or.push({ 'resources.images.url': { $in: urls } });
  if (pids.length) or.push({ 'resources.images.publicId': { $in: pids } });
  const still = await Assignment.find({ $or: or }).select('resources.images.url resources.images.publicId').lean();
  const used = new Set();
  for (const a of still) for (const r of a.resources || []) for (const im of r.images || []) {
    if (im.url) used.add(`u:${im.url}`);
    if (im.publicId) used.add(`p:${im.publicId}`);
  }
  return own.filter((x) => !(x.url && used.has(`u:${x.url}`)) && !(x.publicId && used.has(`p:${x.publicId}`)));
}

// Content-based identity for a resource — used to carry an existing
// subdocument's _id over into an edit's rebuilt array (see buildResources'
// `existing` param) instead of every resource getting a fresh one on every
// save. Without this, editing an assignment (even just adding one more
// resource) would silently orphan AssignmentProgress.items[].resourceItemId
// for every external/image resource a student had already manually ticked —
// their checkbox would revert to unticked with no error shown anywhere.
// Internal resources don't strictly need this (their completion is matched
// by resourceType+resourceId, not _id), but keeping their _id stable too
// avoids needlessly resetting anything else keyed off it.
const MOCK_BUNDLE_KEYS = ['listeningTestId', 'readingTestId', 'writingExamId', 'speakingQuestionId'];
// Picked Listening sections / Reading passages are part of the exam too.
function partsSig(parts, count) {
  return (normalizeParts(parts && parts.length ? [...parts] : null, count) || []).join('.');
}
function mockBundleSig(b) {
  if (!b || !b.listeningTestId) return 'legacy';
  return MOCK_BUNDLE_KEYS.map((k) => String(b[k] || '')).join(',')
    + `|L${partsSig(b.listeningParts, 4)}|R${partsSig(b.readingParts, 3)}`;
}

function resourceIdentityKey(r) {
  // A different bundle is a different exam — fresh _id, so runs of the old
  // bundle (keyed by item _id) don't tick the new one.
  if (r.kind === 'internal' && r.resourceType === 'mock_test') return `internal:mock_test:${mockBundleSig(r.mockBundle)}`;
  // "Test 5" and "Test 5, Section 1+2" are different homework items.
  // So are "Test 5" in Luyện tập and "Test 5" in thi thật (examMode).
  if (r.kind === 'internal') {
    const parts = rcs.assignedParts(r);
    const mode = rcs.assignedMode(r);
    return `internal:${r.resourceType}:${r.resourceId || ''}${parts ? `:p${parts.join(',')}` : ''}${mode ? `:m${mode}` : ''}`;
  }
  if (r.kind === 'external') return `external:${r.url}`;
  if (r.kind === 'image') return `image:${(r.images || []).map((im) => im.url).sort().join(',')}`;
  // Changing N makes it a different goal (fresh _id) — a sticky "reached"
  // item for 50 words must not carry over to a raised 100-word quota.
  if (r.kind === 'vocab_goal') return `vocab_goal:${r.wordCount}:${r.bookSlot || 'any'}`;
  // Same words (any order, any meanings) = same list; adding/removing a
  // word makes it a new item, so an earlier "done" doesn't carry over.
  if (r.kind === 'vocab_list') return `vocab_list:${(r.words || []).map((w) => vgs.wordKey(w.word)).sort().join('|')}`;
  return null;
}

// "Thi thử full 4 kỹ năng" — the bundle is fixed HERE, once, for the whole
// class: the teacher may pick a test per skill, any skill left empty is drawn
// at random now (mockTestService.resolveMockBundle) and stored on the item, so
// every student's run uses the identical Listening/Reading/Writing/Speaking.
// On an edit, an unchanged bundle (or a legacy bundle-less item) is kept
// exactly as stored — never re-drawn.
// Listening / Reading / Writing tests this class was already given — inside
// an earlier mock bundle or as a stand-alone test item — so a random draw
// for a new mock never repeats one. Archived assignments count; the one
// being edited doesn't. `input` = this save's own resources[] (a stand-alone
// test given in the same assignment counts too). Speaking is not excluded.
const MOCK_EXCLUDE_TYPES = { listening_test: 'listeningTestId', reading_test: 'readingTestId', writing_exam: 'writingExamId' };
async function usedMockTestsForClass(classId, skipAssignmentId, input = []) {
  const sets = { listeningTestId: new Set(), readingTestId: new Set(), writingExamId: new Set() };
  const take = (resources) => {
    for (const r of resources || []) {
      if (!r || r.kind !== 'internal') continue;
      if (r.resourceType === 'mock_test' && r.mockBundle) {
        for (const k of Object.keys(sets)) if (r.mockBundle[k]) sets[k].add(String(r.mockBundle[k]));
      } else if (MOCK_EXCLUDE_TYPES[r.resourceType] && r.resourceId) {
        sets[MOCK_EXCLUDE_TYPES[r.resourceType]].add(String(r.resourceId));
      }
    }
  };
  if (classId) {
    const filter = { classId };
    if (skipAssignmentId) filter._id = { $ne: skipAssignmentId };
    const prior = await Assignment.find(filter).select('resources.kind resources.resourceType resources.resourceId resources.mockBundle').lean();
    for (const a of prior) take(a.resources);
  }
  take(input);
  const out = {};
  for (const [k, set] of Object.entries(sets)) {
    out[k] = [...set].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));
  }
  return out;
}

// "Điểm yêu cầu" of a class mock: a band 0–9 in .5 steps, else none.
function cleanRequiredBand(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= 9 && Number.isInteger(n * 2) ? n : null;
}

async function buildMockResource(r, existing, builtSoFar, ctx = {}, input = []) {
  const res = await buildMockResourceCore(r, existing, builtSoFar, ctx, input);
  const band = cleanRequiredBand(r.requiredBand);
  if (res.built && band != null && rcs.isFixedMock(res.built)) res.built.requiredBand = band;
  return res;
}

async function buildMockResourceCore(r, existing, builtSoFar, ctx = {}, input = []) {
  if (builtSoFar.some((x) => x.resourceType === 'mock_test')) {
    return { error: 'Mỗi bài tập chỉ giao 1 bài thi thử full' };
  }
  const prev = existing.find((x) => x.kind === 'internal' && x.resourceType === 'mock_test');
  const picks = r.mockBundle && typeof r.mockBundle === 'object' ? r.mockBundle : null;
  const label = 'Thi thử full 4 kỹ năng (cả lớp chung 1 đề)';

  if (prev && !picks && !rcs.isFixedMock(prev)) {
    // legacy item resubmitted untouched — keep its old "random per student" rule
    return { built: { kind: 'internal', resourceType: 'mock_test', resourceId: null, label: prev.label || label, resourceCode: '' } };
  }
  if (prev && rcs.isFixedMock(prev) && picks && mockBundleSig(picks) === mockBundleSig(prev.mockBundle)) {
    const b = prev.mockBundle.toObject ? prev.mockBundle.toObject() : prev.mockBundle;
    return { built: { kind: 'internal', resourceType: 'mock_test', resourceId: null, label: prev.label || label, resourceCode: '', mockBundle: b } };
  }
  try {
    const clean = {};
    for (const k of MOCK_BUNDLE_KEYS) if (picks && picks[k]) clean[k] = String(picks[k]);
    if (picks && Array.isArray(picks.listeningParts)) clean.listeningParts = picks.listeningParts;
    if (picks && Array.isArray(picks.readingParts)) clean.readingParts = picks.readingParts;
    const exclude = await usedMockTestsForClass(ctx.classId, ctx.assignmentId, input);
    const mockBundle = await mockTestService.resolveMockBundle(clean, { exclude });
    return { built: { kind: 'internal', resourceType: 'mock_test', resourceId: null, label, resourceCode: '', mockBundle } };
  } catch (err) {
    return { error: err.message };
  }
}

// A full Listening test given section by section plays each picked section's
// own audio (listeningService.startTest) — refuse a test that doesn't have it
// rather than hand students a link that can't start.
async function checkTestParts(r) {
  if (r.resourceType !== 'listening_test' || !rcs.assignedParts(r)) return null;
  const test = await ListeningTest.findById(r.resourceId).select('name sections.partNumber sections.title').lean();
  if (test && listeningService.testPartsPickable(test, await listeningService.sectionAudioKeys())) return null;
  return `Đề Listening "${(test && test.name) || ''}" chưa có audio riêng cho từng Section — chỉ giao được cả đề.`;
}

// ── validation of the resources[] payload ─────────────────────────────
// `existing` (optional, only passed on an edit): the assignment's CURRENT
// resources[] before this save — matched ones keep their _id (see
// resourceIdentityKey above); genuinely new resources get a fresh one as
// Mongoose normally would.
// `ctx` (optional): { classId, assignmentId } — lets a random mock draw skip
// the tests this class was already given (see usedMockTestsForClass).
async function buildResources(input, existing = [], ctx = {}) {
  if (!Array.isArray(input) || !input.length) {
    return { error: 'Bài tập cần ít nhất một tài nguyên' };
  }
  const existingIdByKey = new Map();
  for (const r of existing) {
    const k = resourceIdentityKey(r);
    if (k && !existingIdByKey.has(k)) existingIdByKey.set(k, r._id);
  }

  const out = [];
  const fresh = new Set(); // built items with no matching existing resource
  for (const r of input) {
    let built;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { error: 'Tài nguyên không hợp lệ' };
    if (r.kind === 'internal' && r.resourceType === 'mock_test') {
      const m = await buildMockResource(r, existing, out, ctx, input);
      if (m.error) return { error: m.error };
      built = m.built;
    } else if (r.kind === 'internal') {
      if (!rcs.isValidType(r.resourceType)) return { error: `Loại tài nguyên không hợp lệ: ${r.resourceType}` };
      const ok = await rcs.resourceExists(r.resourceType, r.resourceId || null);
      if (!ok) return { error: `Tài nguyên "${r.resourceType}" không tồn tại` };
      const partsErr = await checkTestParts(r);
      if (partsErr) return { error: partsErr };
      // examMode: '' / null = student picks; anything else must be a real
      // mode. Silently dropped on types that have no Practice/Simulation.
      if (r.examMode && !rcs.EXAM_MODES.includes(r.examMode)) return { error: `Chế độ làm bài không hợp lệ: ${r.examMode}` };
      const parts = rcs.assignedParts(r);
      const examMode = rcs.assignedMode(r);
      built = {
        kind: 'internal',
        resourceType: r.resourceType,
        resourceId: r.resourceId || null,
        label: (r.label && String(r.label).slice(0, 200)) || await rcs.labelFor(r.resourceType, r.resourceId),
        resourceCode: await rcs.deepLinkKeyFor(r.resourceType, r.resourceId),
        ...(parts ? { parts } : {}),
        ...(examMode ? { examMode } : {}),
      };
    } else if (r.kind === 'external') {
      const url = typeof r.url === 'string' ? r.url.trim() : '';
      if (!/^https?:\/\/\S/i.test(url)) return { error: 'Link ngoài phải bắt đầu bằng http(s)://' };
      built = {
        kind: 'external',
        url: url.slice(0, 2000),
        title: String(r.title || '').slice(0, 200),
        description: String(r.description || '').slice(0, 1000),
      };
    } else if (r.kind === 'image') {
      // http(s) only, same as an external link — the dashboard puts each url
      // straight into an <a href>/<img src>, so a "javascript:" url would run
      // script on every student who clicks the thumbnail.
      const images = Array.isArray(r.images)
        ? r.images.filter((im) => im && typeof im.url === 'string' && /^https?:\/\//i.test(im.url)).slice(0, 10) : [];
      if (!images.length) return { error: 'Bài tập ảnh cần ít nhất một ảnh đã upload' };
      built = {
        kind: 'image',
        images: images.map((im) => ({
          url: im.url.slice(0, 2000),
          publicId: typeof im.publicId === 'string' ? im.publicId.slice(0, 300) : '',
          width: Number.isFinite(Number(im.width)) ? Number(im.width) : undefined,
          height: Number.isFinite(Number(im.height)) ? Number(im.height) : undefined,
        })),
        title: String(r.title || '').slice(0, 200),
        instruction: String(r.instruction || '').slice(0, 2000),
      };
    } else if (r.kind === 'vocab_goal') {
      const n = Number(r.wordCount);
      if (!Number.isInteger(n) || n < vgs.MIN_WORD_COUNT || n > vgs.MAX_WORD_COUNT) {
        return { error: `Số từ phải là số nguyên từ ${vgs.MIN_WORD_COUNT} đến ${vgs.MAX_WORD_COUNT}` };
      }
      // bookSlot: one of the 5 fixed default books, or null/'' = any of them.
      let slot = null;
      if (r.bookSlot !== undefined && r.bookSlot !== null && r.bookSlot !== '') {
        slot = Number(r.bookSlot);
        if (!DEFAULT_BOOK_SLOTS.includes(slot)) return { error: 'Sổ phải là một trong Sổ 1–5' };
      }
      // Several goals per assignment ("50 từ Sổ 1 + 50 từ Sổ 2"), one per
      // book. "Any book" only on its own — it would pick the same book a
      // per-slot goal already counts.
      const goals = out.filter((x) => x.kind === 'vocab_goal');
      if (goals.some((x) => x.bookSlot === slot)) {
        return { error: slot ? `${canonicalBookName(slot)} đã có chỉ tiêu trong bài tập này` : 'Mỗi bài tập chỉ có một chỉ tiêu "sổ bất kỳ"' };
      }
      if (goals.length && (slot === null || goals.some((x) => x.bookSlot === null))) {
        return { error: 'Chỉ tiêu "1 sổ bất kỳ" không dùng chung với chỉ tiêu theo từng sổ' };
      }
      built = {
        kind: 'vocab_goal', wordCount: n, bookSlot: slot,
        label: slot ? `Học ${n} từ trong ${canonicalBookName(slot)}` : `Học ${n} từ trong 1 sổ bất kỳ`,
      };
    } else if (r.kind === 'vocab_list') {
      const made = buildVocabList(r);
      if (made.error) return { error: made.error };
      if (out.some((x) => x.kind === 'vocab_list' && resourceIdentityKey(x) === resourceIdentityKey(made.built))) {
        return { error: `Bộ từ "${made.built.title}" bị giao trùng trong bài tập này` };
      }
      built = made.built;
    } else {
      return { error: `kind không hợp lệ: ${r.kind}` };
    }
    const reuseId = existingIdByKey.get(resourceIdentityKey(built));
    if (reuseId) built._id = reuseId;
    else fresh.add(built);
    out.push(built);
  }
  // gapFillHandled: the admin editor already put each gap-fill in the list
  // (or the teacher removed it there on purpose) — don't add them again.
  if (ctx.gapFillHandled) return { resources: out };
  return { resources: await attachCompanions(out, fresh, existingIdByKey) };
}

// "Bộ từ của lớp": [{ word, meaning, example?, phonetic? }] — trimmed,
// de-duplicated (case-insensitive, first wins), every word needs a meaning
// (the quiz/flashcard modes are built on it).
function buildVocabList(r) {
  const seen = new Set();
  const words = [];
  const noMeaning = [];
  for (const w of Array.isArray(r.words) ? r.words : []) {
    const word = String((w && w.word) || '').trim().replace(/\s+/g, ' ').slice(0, 100);
    const k = vgs.wordKey(word);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const meaning = String(w.meaning || '').trim().slice(0, 300);
    if (!meaning) noMeaning.push(word);
    words.push({
      word, meaning,
      example: String(w.example || '').trim().slice(0, 500),
      phonetic: String(w.phonetic || '').trim().slice(0, 80),
    });
  }
  if (words.length < vgs.LIST_MIN_WORDS || words.length > vgs.LIST_MAX_WORDS) {
    return { error: `Bộ từ cần từ ${vgs.LIST_MIN_WORDS} đến ${vgs.LIST_MAX_WORDS} từ (hiện có ${words.length})` };
  }
  if (noMeaning.length) {
    return { error: `Các từ sau chưa có nghĩa: ${noMeaning.slice(0, 8).join(', ')}${noMeaning.length > 8 ? '…' : ''}` };
  }
  const title = String(r.title || '').trim().slice(0, 200) || `Bộ từ ${words.length} từ`;
  return { built: { kind: 'vocab_list', title, words, label: `${title} (${words.length} từ)` } };
}

// Some items bring "companion" items along, placed right after them:
//  - a Listening section / full test → its gap-fill drill(s) (one per part
//    that has a published gap-fill);
//  - a Speaking Part 2 story (e.g. Mrs Hoa) → the Vocab Topics lesson of its
//    group (e.g. "IELTS Speaking – Describing People").
// Only for items NEW in this save, so on an edit a companion the teacher
// deleted stays deleted. A companion already in the list is never duplicated.
const GAPFILL_SOURCE_TYPES = ['listening_practice', 'listening_test'];
const COMPANION_SOURCE_TYPES = [...GAPFILL_SOURCE_TYPES, 'speaking_part2'];

// One source item → [{ resourceType, _id, label? }] of its companions.
async function companionsFor(r) {
  if (GAPFILL_SOURCE_TYPES.includes(r.resourceType)) {
    const ids = await listeningService.gapFillSectionIdsFor(r.resourceType, r.resourceId, rcs.assignedParts(r));
    return ids.map((id) => ({ resourceType: 'listening_gapfill', _id: String(id) }));
  }
  if (r.resourceType === 'speaking_part2') {
    const rows = await speakingPart2Service.vocabLessonsForStory(r.resourceId);
    return rows.map((x) => ({ resourceType: 'vocabulary_lesson', _id: x._id, label: x.label }));
  }
  return [];
}

async function attachCompanions(out, fresh, existingIdByKey) {
  const have = new Set(out.filter((r) => r.kind === 'internal').map((r) => `${r.resourceType}:${r.resourceId}`));
  const res = [];
  for (const r of out) {
    res.push(r);
    if (!fresh.has(r) || r.kind !== 'internal' || !COMPANION_SOURCE_TYPES.includes(r.resourceType)) continue;
    for (const c of await companionsFor(r)) {
      const key = `${c.resourceType}:${c._id}`;
      if (have.has(key)) continue;
      have.add(key);
      const item = {
        kind: 'internal', resourceType: c.resourceType, resourceId: new mongoose.Types.ObjectId(c._id),
        label: await rcs.labelFor(c.resourceType, c._id), resourceCode: '',
      };
      const reuseId = existingIdByKey.get(resourceIdentityKey(item));
      if (reuseId) item._id = reuseId;
      res.push(item);
    }
  }
  return res;
}

// ════════════════════ TEACHER ════════════════════

// POST /api/classes/resources/writing-exams/custom  { task1Id, task2Id, name? }
// "Tự ghép đề Writing": the teacher pairs ONE Task 1 + ONE Task 2 from the
// practice banks into a WritingExam (isCustom) every student then gets
// verbatim (writingService.startExam). Returns a catalog-shaped row the editor
// adds as a writing_exam item (or a mock bundle's Writing). The same pair
// under the same name is reused, not duplicated — not class-scoped, so any
// class can be given it.
exports.createCustomWritingExam = async (req, res) => {
  try {
    const WritingExam = require('../models/WritingExam');
    const WritingTask1 = require('../models/WritingTask1');
    const WritingTask2 = require('../models/WritingTask2');
    const { task1Id, task2Id } = req.body || {};
    if (!mongoose.isValidObjectId(task1Id) || !mongoose.isValidObjectId(task2Id)) {
      return res.status(400).json({ success: false, message: 'Chọn 1 đề Task 1 và 1 đề Task 2' });
    }
    const [t1, t2] = await Promise.all([
      WritingTask1.findOne({ _id: task1Id, isActive: true }).select('_id').lean(),
      WritingTask2.findOne({ _id: task2Id, isActive: true }).select('_id').lean(),
    ]);
    if (!t1) return res.status(400).json({ success: false, message: 'Đề Task 1 không tồn tại hoặc đã bị ẩn' });
    if (!t2) return res.status(400).json({ success: false, message: 'Đề Task 2 không tồn tại hoặc đã bị ẩn' });
    const name = String((req.body && req.body.name) || '').replace(/\s+/g, ' ').trim().slice(0, 120)
      || `Đề Writing tự ghép ${new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' })}`;
    let exam = await WritingExam.findOne({ isCustom: true, isActive: true, task1Id, task2Id, name }).lean();
    if (!exam) {
      exam = (await WritingExam.create({ name, task1Id, task2Id, isCustom: true, createdBy: req.user._id, duration: 60, isActive: true })).toObject();
    }
    const [row] = await rcs.listCatalog('writing_exam', '', 1, { _id: exam._id });
    res.status(201).json({ success: true, exam: row || { _id: exam._id, label: exam.name, meta: '🧩 Tự ghép', isCustom: true } });
  } catch (err) {
    logger.error('[assignment] createCustomWritingExam failed', { error: err.message });
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/classes/resources/gapfill-companions
// body: { items: [{ resourceType, resourceId, parts? }] }
// → { results: [[{ _id, label, resourceType }], ...] } — same order as items.
// The companions each picked item brings along (gap-fill drills of a
// Listening section/test, the vocab lesson of a Part 2 story), so the admin
// editor can show them as soon as the item is ticked (same matching as on save).
const GAPFILL_LOOKUP_MAX = 500;
exports.getGapFillCompanions = async (req, res) => {
  try {
    const items = Array.isArray(req.body && req.body.items) ? req.body.items.slice(0, GAPFILL_LOOKUP_MAX) : [];
    const lists = await Promise.all(items.map((it) => (
      it && COMPANION_SOURCE_TYPES.includes(it.resourceType) ? companionsFor(it) : []
    )));
    const gapIds = [...new Set(lists.flat().filter((c) => c.resourceType === 'listening_gapfill').map((c) => c._id))];
    const labels = new Map();
    if (gapIds.length) {
      const docs = await ListeningSection.find({ _id: { $in: gapIds } }).select('title').lean();
      for (const d of docs) labels.set(String(d._id), d.title || '');
    }
    const results = lists.map((cs) => cs.map((c) => ({
      _id: c._id, resourceType: c.resourceType, label: c.label || labels.get(c._id) || '',
    })));
    res.json({ success: true, results });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/classes/resources/catalog?type=&search=&limit=&part=&topic=&level=
// part/topic: 'speaking' only, for the admin's "assign a whole topic group"
// bulk-pick (e.g. every Part 1 question under topic "Watching TV") — plain
// free-text `search` only ever matched the question wording, never the
// topic, so there was no way to actually filter down to one topic's set.
exports.getResourceCatalog = async (req, res) => {
  try {
    // ?topic=a&topic=b arrives as an array — one value only (was a 500)
    const one = (v) => (typeof v === 'string' ? v : '');
    const type = one(req.query.type);
    const search = one(req.query.search).slice(0, 200);
    const { limit, part, level } = req.query;
    const topic = one(req.query.topic);
    if (!rcs.isValidType(type)) return res.status(400).json({ success: false, message: 'type không hợp lệ' });
    const extraFilters = {};
    if (type === 'speaking') {
      if (part && ['1', '2', '3'].includes(String(part))) extraFilters.part = Number(part);
      if (topic.trim()) extraFilters.topic = topic.trim();
      // withPart3=1: the class mock's Speaking picker — only cue cards whose
      // topic has Part 3 questions (a full 3-part test, see mockTestService).
      else if (req.query.withPart3 === '1') extraFilters.topic = { $in: await mockTestService.part3Topics() };
    }
    // speaking_topic: '1' = Part 1 topics, '2' = Part 2 cards (+ their Part 3).
    if (type === 'speaking_topic' && ['1', '2'].includes(String(part))) extraFilters.part = Number(part);
    // level: 'task2_template' only — Band 6+ and Band 7+ are assigned separately.
    if (type === 'task2_template' && (level === 'band6' || level === 'band7')) extraFilters.level = level;
    const items = await rcs.listCatalog(type, search, limit, extraFilters);
    res.json({ success: true, type, items });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// Completion is computed LIVE (not from the AssignmentProgress cache) so the
// count is right even for an all-internal assignment nobody has ticked —
// batched per student across the whole class (svc.getClassAssignmentCounts).
async function classCounts(list) {
  return withRequestMemo(() => svc.getClassAssignmentCounts(list));
}

// GET /api/classes/:classId/assignments
// ?counts=0 → the rows only, fast; the page then asks .../assignments/counts
// for "Hoàn thành X/Y", so a slow count never blocks the list.
exports.listAssignments = async (req, res) => {
  try {
    const list = await Assignment.find({ classId: req.classGroup._id }).sort({ createdAt: -1 }).lean();
    const enrolledCount = await ClassEnrollment.countDocuments({ classId: req.classGroup._id, removedAt: null });
    // the editor pre-fills from these rows — show current names, not stale snapshots
    await rcs.refreshResourceSnapshots(list.flatMap((a) => a.resources));
    const counts = req.query.counts === '0' ? null : await classCounts(list);
    const rows = list.map((a) => ({
      ...a,
      resourceCount: a.resources.length,
      examEffective: svc.isExamAssignment(a),
      // denominator: active students this was actually assigned to — those
      // who joined after it was given are excluded (not_applicable)
      ...(counts ? counts.get(String(a._id)) : {}),
    }));
    res.json({ success: true, enrolledCount, assignments: rows });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/classes/:classId/assignments/counts
// → { counts: { [assignmentId]: { completedStudents, assignedStudents } } }
exports.listAssignmentCounts = async (req, res) => {
  try {
    const list = await Assignment.find({ classId: req.classGroup._id }).lean();
    const counts = await classCounts(list);
    res.json({ success: true, counts: Object.fromEntries(counts) });
  } catch (err) {
    logger.error('[assignment] class counts failed', { classId: String(req.classGroup._id), error: err.message });
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// "🧪 Bài thi" flag: true / false, anything else = automatic (null)
function parseIsExam(v) {
  return v === true || v === false ? v : null;
}

// POST /api/classes/:classId/assignments
exports.createAssignment = async (req, res) => {
  try {
    const body = req.body || {};
    const { resources, gapFillHandled = false, isExam } = body;
    const t = readTitle(body.title);
    if (t.error) return res.status(400).json({ success: false, message: t.error });
    const ins = readInstruction(body.instruction);
    if (ins.error) return res.status(400).json({ success: false, message: ins.error });
    const dl = readDeadline(body.deadline);
    if (dl.error) return res.status(400).json({ success: false, message: dl.error });
    const clientKey = typeof body.clientKey === 'string' && CLIENT_KEY_RE.test(body.clientKey) ? body.clientKey : undefined;

    // The same form sent again (response lost, double click): hand back the
    // assignment it already made — no second copy, no second inbox message.
    const already = clientKey && await Assignment.findOne({ classId: req.classGroup._id, clientKey }).lean();
    if (already) return res.status(200).json({ success: true, assignment: already, duplicate: true });

    const built = await buildResources(resources, [], { classId: req.classGroup._id, gapFillHandled: gapFillHandled === true });
    if (built.error) return res.status(400).json({ success: false, message: built.error });

    let assignment;
    try {
      assignment = await Assignment.create({
        classId: req.classGroup._id,
        teacherId: req.classGroup.teacherId,
        createdBy: req.user._id,
        title: t.value,
        instruction: ins.value,
        deadline: dl.value,
        resources: built.resources,
        isExam: parseIsExam(isExam),
        ...(clientKey ? { clientKey } : {}),
      });
    } catch (err) {
      // two copies of the same send raced past the findOne above
      if (err && err.code === 11000 && clientKey) {
        const won = await Assignment.findOne({ classId: req.classGroup._id, clientKey }).lean();
        if (won) return res.status(200).json({ success: true, assignment: won, duplicate: true });
      }
      throw err;
    }

    // Notify enrolled students in their inbox (decision: inbox for "new
    // assignment" + threshold only — not deadline-soon/overdue). Best-effort:
    // the assignment is already given — a failed notice used to answer the
    // teacher with an error, and their retry gave the class a second copy.
    try {
      const enrollments = await ClassEnrollment.find({ classId: req.classGroup._id, removedAt: null }).select('studentId').lean();
      if (enrollments.length) {
        const due = assignment.deadline
          ? ` Hạn nộp: ${assignment.deadline.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} ${assignment.deadline.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}.`
          : '';
        await Message.insertMany(enrollments.map((e) => ({
          fromId: req.user._id,
          fromName: req.user.username,
          toId: e.studentId,
          subject: `📚 Bài tập mới: ${assignment.title}`,
          body: `Lớp "${req.classGroup.name}" vừa có bài tập mới "${assignment.title}" (${built.resources.length} phần).${due} Xem trong "Bài tập cần làm" trên trang chủ.`,
          type: 'reminder',
        })));
      }
    } catch (err) {
      logger.error('[assignment] new-assignment inbox notice failed', { assignmentId: String(assignment._id), error: err.message });
    }
    // Given with a deadline that has already passed: it counts as missed right
    // away, so the warning/failed statuses must move now, not at the nightly sweep.
    if (assignment.deadline && assignment.deadline < new Date()) await refreshClassStatus(assignment.classId);
    logger.security('Assignment created', { actorId: String(req.user._id), classId: String(req.classGroup._id), assignmentId: String(assignment._id) });
    res.status(201).json({ success: true, assignment });
  } catch (err) {
    sendSaveError(res, err, 'createAssignment');
  }
};

// GET /api/classes/:classId/assignments/:assignmentId
exports.getAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findOne({ _id: req.params.assignmentId, classId: req.classGroup._id }).lean();
    if (!assignment) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    await rcs.refreshResourceSnapshots(assignment.resources);
    // every student's check reads the same lessons/topics — once per request
    const rows = await withRequestMemo(() => svc.getAssignmentProgressTable(assignment));
    res.json({ success: true, assignment, rows });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// PUT /api/classes/:classId/assignments/:assignmentId
exports.updateAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findOne({ _id: req.params.assignmentId, classId: req.classGroup._id });
    if (!assignment) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    const { title, instruction, deadline, resources, status, gapFillHandled = false, isExam } = req.body || {};
    // check every field before changing any — a bad one leaves the row as it was
    const t = title !== undefined ? readTitle(title) : null;
    const ins = instruction !== undefined ? readInstruction(instruction) : null;
    const dl = deadline !== undefined ? readDeadline(deadline) : null;
    const bad = [t, ins, dl].find((x) => x && x.error);
    if (bad) return res.status(400).json({ success: false, message: bad.error });
    if (isExam !== undefined) assignment.isExam = parseIsExam(isExam);
    if (t) assignment.title = t.value;
    if (ins) assignment.instruction = ins.value;
    if (dl) assignment.deadline = dl.value;
    if (status !== undefined && ['active', 'archived'].includes(status)) assignment.status = status;
    if (resources !== undefined) {
      // Pass the CURRENT resources so unchanged ones keep their _id — see
      // buildResources'/resourceIdentityKey's comment for why (otherwise a
      // student's existing manual ticks on external/image items would
      // silently un-tick themselves on every edit).
      const built = await buildResources(resources, assignment.resources, { classId: assignment.classId, assignmentId: assignment._id, gapFillHandled: gapFillHandled === true });
      if (built.error) return res.status(400).json({ success: false, message: built.error });
      assignment.resources = built.resources;
    }
    await assignment.save();
    if (deadline !== undefined || status !== undefined || resources !== undefined) await refreshClassStatus(assignment.classId);
    res.json({ success: true, assignment });
  } catch (err) {
    sendSaveError(res, err, 'updateAssignment');
  }
};

// POST /api/classes/:classId/assignments/:assignmentId/require
// body { studentIds: [id…], required: true|false }
// "Bắt làm": a student who joined after this was given normally doesn't owe
// it (not_applicable); required:true makes it theirs like everyone else's —
// it shows on their homework list, counts in X/Y and, past the deadline, as
// a miss. required:false undoes it. Only active students of this class.
exports.setRequiredStudents = async (req, res) => {
  try {
    const { studentIds, required } = req.body || {};
    const ids = [...new Set((Array.isArray(studentIds) ? studentIds : []).map(String))].filter((id) => mongoose.isValidObjectId(id));
    if (!ids.length || typeof required !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Cần studentIds và required (true/false)' });
    }
    const assignment = await Assignment.findOne({ _id: req.params.assignmentId, classId: req.classGroup._id }).lean();
    if (!assignment) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    const enrolled = await ClassEnrollment.find({ classId: req.classGroup._id, removedAt: null, studentId: { $in: ids } }).select('studentId').lean();
    if (!enrolled.length) return res.status(400).json({ success: false, message: 'Học viên không còn trong lớp' });
    const oids = enrolled.map((e) => e.studentId);
    const already = new Set((assignment.requiredStudentIds || []).map(String));
    const update = required
      ? { $addToSet: { requiredStudentIds: { $each: oids } } }
      : { $pull: { requiredStudentIds: { $in: oids } } };
    const updated = await Assignment.findOneAndUpdate({ _id: assignment._id }, update, { returnDocument: 'after' }).lean();
    await refreshClassStatus(assignment.classId);
    // tell the newly required students it's now on their list (best-effort)
    const fresh = required ? oids.filter((id) => !already.has(String(id))) : [];
    if (fresh.length) {
      try {
        const due = assignment.deadline
          ? ` Hạn nộp: ${assignment.deadline.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} ${assignment.deadline.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}.`
          : '';
        await Message.insertMany(fresh.map((sid) => ({
          fromId: req.user._id,
          fromName: req.user.username,
          toId: sid,
          subject: `📚 Bài tập cần làm: ${assignment.title}`,
          body: `Giáo viên lớp "${req.classGroup.name}" giao cho bạn bài tập "${assignment.title}" (giao trước khi bạn vào lớp).${due} Xem trong "Bài tập cần làm" trên trang chủ.`,
          type: 'reminder',
        })));
      } catch (err) {
        logger.error('[assignment] require-student inbox notice failed', { assignmentId: String(assignment._id), error: err.message });
      }
    }
    logger.security('Assignment required students changed', {
      actorId: String(req.user._id), classId: String(req.classGroup._id), assignmentId: String(assignment._id),
      required, studentIds: oids.map(String),
    });
    res.json({ success: true, requiredStudentIds: updated?.requiredStudentIds || [] });
  } catch (err) {
    logger.error('[assignment] setRequiredStudents failed', { error: err.message });
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/classes/:classId/assignments/:assignmentId/archive
exports.setAssignmentStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['active', 'archived'].includes(status)) return res.status(400).json({ success: false, message: 'status phải là active hoặc archived' });
    const assignment = await Assignment.findOneAndUpdate(
      { _id: req.params.assignmentId, classId: req.classGroup._id },
      { status }, { returnDocument: 'after' },
    );
    if (!assignment) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    await refreshClassStatus(assignment.classId);
    res.json({ success: true, assignment });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// DELETE /api/classes/:classId/assignments/:assignmentId — permanent, unlike
// archive. Also drops that assignment's AssignmentProgress rows (scoped to
// this one assignmentId — never an open filter) and its uploaded images, then
// recomputes the class's warn/fail statuses since a missed assignment that
// no longer exists must stop counting against anyone.
exports.deleteAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findOneAndDelete({ _id: req.params.assignmentId, classId: req.classGroup._id });
    if (!assignment) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    const { deletedCount } = await AssignmentProgress.deleteMany({ assignmentId: assignment._id });
    // Uploaded images live on the image resources, not on the assignment
    // itself — only our own uploads, and only those no other assignment shows.
    try {
      const images = await imageFilesToDelete(assignment.resources);
      if (images.length) mediaStore.destroy(images).catch(() => {});
    } catch (err) {
      logger.error('[assignment] image cleanup failed', { assignmentId: String(assignment._id), error: err.message });
    }
    await refreshClassStatus(assignment.classId);
    res.json({ success: true, deletedProgress: deletedCount || 0 });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/classes/:classId/assignments/images   (multer .array('images'))
exports.uploadAssignmentImages = async (req, res) => {
  try {
    if (!req.files || !req.files.length) return res.status(400).json({ success: false, message: 'Không có ảnh nào' });
    const uploaded = [];
    try {
      for (const f of req.files) {
        const dataUri = `data:${f.mimetype};base64,${f.buffer.toString('base64')}`;
        const r = await mediaStore.uploadImage(dataUri, ASSIGNMENT_MEDIA_PREFIX.slice(0, -1));
        uploaded.push({ url: r.url, publicId: r.publicId, width: r.width, height: r.height });
      }
    } catch (err) {
      // the batch failed part-way: the ones already stored would be orphans
      if (uploaded.length) mediaStore.destroy(uploaded).catch(() => {});
      throw err;
    }
    res.json({ success: true, images: uploaded });
  } catch (err) {
    logger.error('[assignment] image upload failed', { error: err.message });
    res.status(500).json({ success: false, message: 'Lỗi upload ảnh' });
  }
};

// ════════════════════ STUDENT ════════════════════

// GET /api/assignments/mine
exports.myAssignments = async (req, res) => {
  try {
    // ?archivedClasses=1 — "Xem lại lớp đã lưu trữ" on /app/classroom: the
    // archived classes' homework too (read-only view, nothing written)
    if (req.query.archivedClasses === '1') {
      const data = await svc.getStudentAssignments(req.user._id, new Date(), { readOnly: true, includeArchivedClasses: true });
      return res.json({ success: true, ...data });
    }
    // shared with the nav summary / class-card requests a page load fires at the same time
    const data = await svc.getStudentAssignmentsShared(req.user._id);
    res.json({ success: true, ...data });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/assignments/mine/summary  (nav.js)
exports.myHomeworkSummary = async (req, res) => {
  try {
    const summary = await svc.getStudentHomeworkSummary(req.user._id);
    res.json({ success: true, ...summary });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/assignments/:assignmentId
exports.getMyAssignment = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.assignmentId)) return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    const assignment = await Assignment.findById(req.params.assignmentId).lean();
    if (!assignment || assignment.status !== 'active') return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    const enrollment = await findActiveEnrollment(req.user._id, assignment.classId);
    if (!enrollment) return res.status(403).json({ success: false, message: 'Bạn không thuộc lớp của bài tập này' });
    // reuse the aggregate to get this one assignment fully shaped for the student
    const data = await svc.getStudentAssignments(req.user._id);
    const shaped = data.assignments.find((a) => String(a._id) === String(assignment._id));
    res.json({ success: true, assignment: shaped || null });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/assignments/viewed   { resourceType, resourceId }
// Beacon from the Tips pages / Vocab units: "the student opened this" —
// what a view-only homework item (rcs.VIEW_TYPES) needs to tick.
exports.recordView = async (req, res) => {
  try {
    const { resourceType, resourceId } = req.body || {};
    const r = await contentViewService.recordViewChecked(req.user._id, String(resourceType || ''), resourceId);
    if (r.error) return res.status(r.error).json({ success: false, message: r.message });
    res.json({ success: true });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/assignments/:assignmentId/items/:itemId/vocab-list/start
// Student "Bắt đầu" on a "Bộ từ của lớp" item: copies the words they don't
// have yet into "📚 Từ của lớp", returns the list as practice items.
exports.startVocabList = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.assignmentId).lean();
    if (!assignment || assignment.status !== 'active') return res.status(404).json({ success: false, message: 'Không tìm thấy bài tập' });
    const enrollment = await findActiveEnrollment(req.user._id, assignment.classId);
    if (!enrollment) return res.status(403).json({ success: false, message: 'Bạn không thuộc lớp của bài tập này' });
    const item = (assignment.resources || []).find((r) => String(r._id) === String(req.params.itemId));
    if (!item || item.kind !== 'vocab_list') return res.status(404).json({ success: false, message: 'Không tìm thấy bộ từ' });
    const r = await vocabBookService.startClassList(req.user._id, item.words || []);
    // Where the student stands on this list (same rule as the homework
    // check, vocabGoalService.evaluateList): the practice screen shows the
    // bar live and says "đã xong — dừng được rồi" the moment it is reached.
    const since = assignment.createdAt;
    const [books, prog] = await Promise.all([
      vgs.loadBooksForGoal(req.user._id, null, { since, listWords: item.words || [] }),
      AssignmentProgress.findOne({ assignmentId: assignment._id, studentId: req.user._id }).select('items').lean(),
    ]);
    const ev = vgs.evaluateList(item.words || [], books, since);
    const { latest } = vgs.latestAnswers(books, since);
    const sticky = (prog?.items || []).some((it) => String(it.resourceItemId) === String(item._id) && it.source === 'auto' && it.status === 'completed');
    // hwState: this word's newest answer since the homework was given, in any
    // book (true / false), null = not practised for it yet
    const words = r.items.map((it) => ({ ...it, hwState: latest.has(vgs.wordKey(it.word.word)) ? latest.get(vgs.wordKey(it.word.word)).correct : null }));
    res.json({
      success: true, title: item.title || 'Bộ từ của lớp', words, added: r.added, skippedLimit: r.skippedLimit,
      goal: {
        since, target: ev.target, needCorrect: ev.needCorrect, practiced: ev.practiced, correct: ev.correct,
        completed: sticky || ev.completed,
      },
    });
  } catch (err) {
    logger.error('startVocabList failed', { err: err.message });
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// GET /api/classes/resources/vocab-lists?search=
// "Dùng lại bộ đã giao": word lists from earlier assignments of the
// teacher's own classes (an admin: every class), newest first, one row per
// distinct list (same words = same list).
exports.listVocabLists = async (req, res) => {
  try {
    const filter = { 'resources.kind': 'vocab_list' };
    if (req.user.role !== 'admin') {
      const own = await ClassGroup.find({ teacherId: req.user._id }).select('_id').lean();
      filter.classId = { $in: own.map((c) => c._id) };
    }
    const docs = await Assignment.find(filter).sort({ createdAt: -1 }).limit(300)
      .select('classId title createdAt resources').lean();
    const classes = await ClassGroup.find({ _id: { $in: [...new Set(docs.map((d) => String(d.classId)))] } }).select('name').lean();
    const className = new Map(classes.map((c) => [String(c._id), c.name]));
    const q = vgs.wordKey(req.query.search || '');
    const seen = new Set();
    const lists = [];
    for (const a of docs) {
      for (const r of a.resources) {
        if (r.kind !== 'vocab_list' || lists.length >= 50) continue;
        const key = resourceIdentityKey(r);
        if (seen.has(key)) continue;
        seen.add(key);
        const hay = vgs.wordKey([r.title, a.title, className.get(String(a.classId)) || '', ...(r.words || []).map((w) => w.word)].join(' '));
        if (q && !hay.includes(q)) continue;
        lists.push({
          title: r.title, words: r.words || [], assignmentTitle: a.title,
          className: className.get(String(a.classId)) || '', createdAt: a.createdAt,
        });
      }
    }
    res.json({ success: true, lists });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// POST /api/assignments/:assignmentId/items/:itemId/complete   { done }
exports.completeItem = async (req, res) => {
  try {
    const done = req.body.done !== false;
    const r = await svc.markManualItem(req.user._id, req.params.assignmentId, req.params.itemId, done);
    if (r.error) return res.status(r.error).json({ success: false, code: r.code, message: r.message });
    res.json({ success: true, ...r });
  } catch {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};
