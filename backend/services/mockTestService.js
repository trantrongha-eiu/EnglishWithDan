'use strict';

/**
 * mockTestService — the full 4-skill IELTS mock test.
 *
 * A run is one MockTestAttempt (see the model for the two-sitting shape).
 * We never re-implement any skill's exam engine: `startMockTest` just picks
 * a random active test per skill and stores the bundle; each skill page,
 * in "mock mode", starts that assigned test through its own existing
 * /start endpoint and calls `advance` after its own /submit. `advance`
 * reads the freshly-created per-skill attempt to record a back-reference
 * (and the band, when the skill grades synchronously).
 */
const mongoose = require('mongoose');
const { ValidationError, NotFoundError, AppError } = require('../errors/AppError');
const MockTestAttempt = require('../models/MockTestAttempt');
const ListeningTest = require('../models/ListeningTest');
const ReadingTest = require('../models/ReadingTest');
const WritingExam = require('../models/WritingExam');
const SpeakingQuestion = require('../models/SpeakingQuestion');
const ListeningAttempt = require('../models/ListeningAttempt');
const TestAttempt = require('../models/TestAttempt');           // Reading
const WritingAttempt = require('../models/WritingAttempt');
const SpeakingAttempt = require('../models/SpeakingAttempt');

const SKILL_ORDER = ['listening', 'reading', 'writing', 'speaking'];
const NEXT = { listening: 'reading', reading: 'writing', writing: 'speaking', speaking: 'done' };

// Best-effort proctoring: the MAX_VIOLATIONS-th time the student leaves the
// exam screen the run is voided ('disqualified') and they must wait out
// DQ_COOLDOWN_SECONDS before starting a fresh one. Shared 5-strike rule —
// see proctorPolicy.js. Teachers/admins are exempt (see recordViolation /
// startMockTest callers).
const proctorPolicy = require('./proctorPolicy');
const { normalizeParts } = require('../utils/partSelection');
const { composePart1 } = require('../utils/speakingPart1Plan');
const readingTestHealth = require('./readingTestHealth');
const { userIdsMatching, USER_FIELDS } = require('../utils/userSearch');
const { MAX_VIOLATIONS, PROCTOR_TYPES, PROCTOR_EVENT_CAP } = proctorPolicy;
const DQ_COOLDOWN_SECONDS = 300; // 5 minutes

// Kept out of every history list (student + admin) and the resume lookup:
// 'abandoned' = student discarded it, 'deleted' = admin removed it.
// ('disqualified' still shows in history — voided but visible.)
const LIST_EXCLUDED_STATUSES = ['abandoned', 'deleted'];

// Valid IELTS band values a teacher may type into the manual-score editor.
// Band 0 is deliberately excluded: numericBand() treats 0 as "not graded"
// everywhere in this service (AI/reading attempts default overallBand to 0),
// so a hand-entered 0 would silently read back as blank — leave the skill
// empty instead.
const BAND_VALUES = new Set([1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9]);

// Same random-doc pattern as writingService.randomDoc — count then skip.
async function randomActive(Model, extraFilter = {}) {
  const filter = { isActive: true, ...extraFilter };
  const count = await Model.countDocuments(filter);
  if (!count) return null;
  return Model.findOne(filter).skip(Math.floor(Math.random() * count)).lean();
}

// Official IELTS/IDP overall band: the arithmetic mean of the four skill
// bands, rounded to the NEAREST half band — an average ending in .25 rounds
// up to .5, one ending in .75 up to the next whole, one ending in .125
// rounds down to the whole, .375/.625 to the half. `Math.round` gives
// exactly this half-up-at-the-midpoint behaviour.
function roundOverall(avg) {
  return Math.round(avg * 2) / 2;
}

function numericBand(v) {
  return typeof v === 'number' && v > 0 ? v : null;
}

// Pull the band for one already-graded sub-attempt of THIS student (a
// sub-attempt id that isn't theirs reads as no band). Returns null when the
// skill grades asynchronously and isn't done yet (Writing: teacher/AI;
// Speaking: AI) — history re-checks those later. Speaking: a teacher's grade
// from the review queue (teacherReview.band) wins over the AI band.
async function readBand(skill, attemptId, userId) {
  if (!attemptId || !mongoose.isValidObjectId(attemptId)) return null;
  const q = userId ? { _id: attemptId, userId } : { _id: attemptId };
  if (skill === 'listening') {
    const a = await ListeningAttempt.findOne(q).select('bandScore').lean();
    return numericBand(a && a.bandScore);
  }
  if (skill === 'reading') {
    const a = await TestAttempt.findOne(q).select('bandScore').lean();
    return numericBand(a && a.bandScore);
  }
  if (skill === 'writing') {
    const a = await WritingAttempt.findOne(q).select('grading.overallBand').lean();
    return numericBand(a && a.grading && a.grading.overallBand);
  }
  if (skill === 'speaking') {
    const a = await SpeakingAttempt.findOne(q).select('aiFeedback.overallBand teacherReview.band teacherReview.reviewedAt').lean();
    if (!a) return null;
    const teacher = a.teacherReview && a.teacherReview.reviewedAt ? numericBand(a.teacherReview.band) : null;
    return teacher !== null ? teacher : numericBand(a.aiFeedback && a.aiFeedback.overallBand);
  }
  return null;
}

// The sub-attempt a skill page reports on /advance must be this student's
// own, made for this run: same test as the bundle (Listening / Reading /
// Writing) and started after the run itself. Before this check any
// attemptId was taken as sent — a run could pick up another student's (or
// an older, better) attempt's band.
const SUB_MODELS = { listening: ListeningAttempt, reading: TestAttempt, writing: WritingAttempt, speaking: SpeakingAttempt };
const SUB_TEST_FIELD = {
  listening: ['testId', 'listeningTestId'],
  reading: ['testId', 'readingTestId'],
  writing: ['examId', 'writingExamId'],
};
const CLOCK_SKEW_MS = 60 * 1000;
async function assertOwnSubAttempt(doc, skill, attemptId) {
  if (!mongoose.isValidObjectId(attemptId)) throw new ValidationError('attemptId không hợp lệ');
  const [field, bundleKey] = SUB_TEST_FIELD[skill] || [];
  const sub = await SUB_MODELS[skill].findOne({ _id: attemptId, userId: doc.userId })
    .select(`createdAt${field ? ` ${field}` : ''}`).lean();
  const wrongTest = sub && field && doc.bundle[bundleKey] && String(sub[field] || '') !== String(doc.bundle[bundleKey]);
  const tooOld = sub && doc.createdAt && sub.createdAt && new Date(sub.createdAt).getTime() < new Date(doc.createdAt).getTime() - CLOCK_SKEW_MS;
  if (!sub || wrongTest || tooOld) {
    throw new ValidationError('Bài làm này không thuộc lượt thi thử hiện tại.');
  }
}

// Recomputes overallBand + status from whatever bands are currently on the
// doc. Mutates in place; caller saves.
//
// `adminManual`: the caller is a teacher hand-entering bands via the admin
// monitor. That IS the finalisation signal for this run — the student may
// never have walked the mock flow to its end (Speaking run live in person,
// or they dropped off mid-test) — so finalise the status now regardless of
// the `progress` cursor instead of leaving it stuck on 'Đang làm dở'.
function recomputeOverall(doc, { adminManual = false } = {}) {
  // A voided / discarded run keeps its terminal status and a null overall
  // band no matter what bands sit on its steps.
  if (doc.status === 'disqualified' || doc.status === 'abandoned') {
    doc.overallBand = null;
    return;
  }
  const bands = SKILL_ORDER.map(s => numericBand(doc.steps[s] && doc.steps[s].band));
  const allNumeric = bands.every(b => b !== null);
  const overall = allNumeric ? roundOverall(bands.reduce((a, b) => a + b, 0) / 4) : null;
  doc.overallBand = overall;

  // Normal path: while the student is still in the mock (progress !== 'done')
  // a manual early edit may surface a preview overall once all four bands
  // exist, but must never flip the run to 'completed' before they're done.
  if (doc.progress !== 'done' && !adminManual) return;

  // Admin hand-entered every skill → the run is graded and finished; move the
  // cursor too so status/progress stay consistent. A partial manual score
  // still lifts it out of the student-facing 'in-progress' limbo.
  if (adminManual && allNumeric) doc.progress = 'done';
  doc.status = allNumeric ? 'completed' : 'awaiting-grading';
}

// The one still-open mock for this user — a run the student still has steps
// left to take, newest first. A run they've finished (progress 'done') is
// NOT open even while Writing/Speaking await grading: it lives on in history
// (refreshGrades() patches the bands in there) and the student is free to
// start a fresh mock straight away. 'awaiting-grading' stays in the status
// list only for the case of a teacher's partial manual score landing mid-run.
async function getCurrentDoc(userId) {
  return MockTestAttempt.findOne({
    userId,
    status: { $in: ['in-progress', 'awaiting-grading'] },
    progress: { $ne: 'done' }
  }).sort({ createdAt: -1 });
}

// Server-side proof that `userId` is genuinely partway through a real mock
// run and is CURRENTLY on the `skill` step — the only thing that legitimises
// skipping the mandatory-review gate on that skill's /start route
// (middleware/requireReviewComplete.js). Nothing here is client-supplied:
//   • userId          → user A can never ride user B's run
//   • status 'in-progress' → a completed / awaiting-grading / abandoned run
//                            can't be replayed to keep bypassing the gate
//   • progress: skill → the bypass is scoped to the exact step the run is
//                       on; once they advance past Listening, a Listening
//                       /start no longer bypasses, and vice-versa.
// (Writing/Speaking never hit requireReviewComplete, so `skill` is only ever
// 'listening' or 'reading' in practice — the SKILL_ORDER guard just keeps a
// bad value from building a nonsense query.)
async function hasActiveMockStep(userId, skill) {
  if (!SKILL_ORDER.includes(skill)) return false;
  const doc = await MockTestAttempt.findOne({
    userId,
    status: 'in-progress',
    progress: skill,
  }).select('_id').lean();
  return !!doc;
}

// The bundle snapshot stored on both MockTestAttempt.bundle and a homework
// item's Assignment.resources[].mockBundle.
function bundleFrom(lt, rt, we, sq) {
  return {
    listeningTestId: lt._id,
    readingTestId: rt._id,
    writingExamId: we._id,
    speakingQuestionId: sq._id,
    speakingTopic: sq.topic || '',
    speakingCueCard: sq.cueCard || sq.question || '',
    listeningTestName: lt.name || '',
    readingTestName: rt.name || '',
    writingExamName: we.name || ''
  };
}

// Homework "giao bài thi thử full" — fix the ONE bundle a whole class takes.
// `picks` may name a specific test per skill; any skill left empty is drawn
// at random right here, ONCE, so every student gets the identical set.
// Speaking = a full 3-part test anchored on a Part 2 cue card: the card is
// stored here, Part 1 + Part 3 (that card's topic) are drawn when the
// student opens the step (speakingQueue). So a cue card must have Part 3
// questions on its topic — hand-picked ones are refused without, random
// draws only land on one that has them (see randomCueCard).
const BUNDLE_SKILLS = [
  { key: 'listeningTestId', label: 'Listening', model: ListeningTest, filter: {} },
  { key: 'readingTestId', label: 'Reading', model: ReadingTest, filter: {} },
  // A teacher's "đề tự ghép" (WritingExam.isCustom) can be picked by hand but
  // is never drawn at random — randomFilter applies to random draws only.
  { key: 'writingExamId', label: 'Writing', model: WritingExam, filter: {}, randomFilter: { isCustom: { $ne: true } } },
  { key: 'speakingQuestionId', label: 'Speaking', model: SpeakingQuestion, filter: { part: 2 } },
];

// Topics with at least one active Part 3 question.
function part3Topics() {
  return SpeakingQuestion.distinct('topic', { isActive: true, part: 3 });
}

// A random active Part 2 cue card that makes a full 3-part test (its topic
// has Part 3 questions). Only a bank with no such card at all falls back to
// any cue card — speakingQueue then borrows another topic's Part 3.
async function randomCueCard(extra = {}) {
  const topics = await part3Topics();
  const full = topics.length ? await randomActive(SpeakingQuestion, { ...extra, part: 2, topic: { $in: topics } }) : null;
  return full || randomActive(SpeakingQuestion, { ...extra, part: 2 });
}
// `exclude` (optional): { listeningTestId: [ids], readingTestId: [...], ... }
// — tests this class was already given; a random draw never lands on one.
// A test the teacher picks by hand is still allowed (the picker labels it
// "đã giao").
// `picks.listeningParts` / `picks.readingParts` (optional): only these
// sections (1–4) / passages (1–3) — normalised, kept on the bundle. A
// Listening subset needs a test whose parts each have their own audio, so a
// hand-picked test without it is refused and a random draw only lands on one
// that has it.
async function resolveMockBundle(picks = {}, { exclude = {} } = {}) {
  const listeningParts = normalizeParts(picks && picks.listeningParts, 4);
  const readingParts = normalizeParts(picks && picks.readingParts, 3);
  // lazy: listeningService pulls in a lot, and nothing else here needs it
  const listeningService = listeningParts ? require('./listeningService') : null;
  const audioKeys = listeningParts ? await listeningService.sectionAudioKeys() : null;
  const docs = await Promise.all(BUNDLE_SKILLS.map(async ({ key, label, model, filter, randomFilter = {} }) => {
    const id = picks && picks[key];
    const splitListening = key === 'listeningTestId' && listeningParts;
    if (id) {
      if (!mongoose.isValidObjectId(id)) throw new ValidationError(`Đề ${label} không hợp lệ`);
      const doc = await model.findOne({ _id: id, isActive: true, ...filter }).lean();
      if (!doc) throw new ValidationError(`Đề ${label} không tồn tại hoặc đã bị ẩn`);
      if (key === 'readingTestId' && !(await readingTestHealth.isStartable(doc))) {
        throw new ValidationError(`Đề ${label} "${doc.name}" đang thiếu bài đọc (có passage bị ẩn) — học sinh không làm được. Hãy chọn đề khác.`);
      }
      if (splitListening && !listeningService.testPartsPickable(doc, audioKeys)) {
        throw new ValidationError(`Đề ${label} "${doc.name}" chưa có audio riêng cho từng Section — không giao lẻ Section được. Hãy giao cả đề hoặc chọn đề khác.`);
      }
      if (key === 'speakingQuestionId'
          && !(await SpeakingQuestion.exists({ isActive: true, part: 3, topic: doc.topic }))) {
        throw new ValidationError(`Cue card Speaking "${doc.topic || doc.question}" chưa có câu Part 3 cùng chủ đề — bài Speaking thi thử phải đủ 3 phần (Part 1 + Part 2 + Part 3). Hãy chọn cue card khác hoặc thêm câu Part 3 cho chủ đề này.`);
      }
      return doc;
    }
    let used = (exclude && exclude[key]) || [];
    // A Reading test pinning a hidden passage can't be started — never drawn.
    if (key === 'readingTestId') used = [...used, ...(await readingTestHealth.brokenFixedTestIds())];
    let doc;
    if (splitListening) {
      const usedSet = new Set(used.map(String));
      const pool = (await model.find({ isActive: true, ...filter }).select('_id sections.partNumber sections.title').lean())
        .filter((t) => !usedSet.has(String(t._id)) && listeningService.testPartsPickable(t, audioKeys));
      const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
      doc = pick ? await model.findById(pick._id).lean() : null;
      if (!doc) {
        throw new ValidationError('Không còn đề Listening nào (chưa giao cho lớp) có audio riêng từng Section để bốc ngẫu nhiên. Hãy chọn tay 1 đề hoặc giao cả 4 Section.');
      }
      return doc;
    }
    const pool = { ...filter, ...randomFilter };
    const notUsed = used.length ? { _id: { $nin: used } } : {};
    doc = key === 'speakingQuestionId'
      ? await randomCueCard(notUsed)
      : await randomActive(model, { ...pool, ...notUsed });
    if (!doc) {
      throw new ValidationError(used.length
        ? `Lớp đã được giao hết các đề ${label} hiện có — không còn đề mới để bốc ngẫu nhiên. Hãy chọn tay 1 đề ${label}.`
        : `Chưa có đề ${label} nào để ghép bài thi thử`);
    }
    return doc;
  }));
  const bundle = bundleFrom(...docs);
  if (listeningParts) bundle.listeningParts = listeningParts;
  if (readingParts) bundle.readingParts = readingParts;
  return bundle;
}

// `assigned` (optional): { assignmentId, itemId, bundle } — the run is the
// class homework's fixed bundle instead of a random draw. Resolved and
// authorised by assignmentService.getAssignedMock (enrollment etc.).
async function startMockTest(userId, { assigned = null } = {}) {
  // Resume rather than stacking a second open run.
  const existing = await getCurrentDoc(userId);
  if (existing) {
    // An assigned start must land on THAT homework's bundle. Another open run
    // (a self-started random mock, or a different homework) is not silently
    // resumed in its place — the client asks the student to discard it first.
    if (assigned && String(existing.assignmentItemId || '') !== String(assigned.itemId)) {
      const err = new AppError(
        'Bạn đang có một bài thi thử khác làm dở. Hãy bỏ bài đó để bắt đầu bài thi thử giáo viên giao.',
        409
      );
      err.code = 'MOCK_OPEN_OTHER';
      throw err;
    }
    return { resumed: true, attempt: publicShape(existing) };
  }

  // Proctoring cooldown: a run voided for too many exam-screen exits locks
  // the student out of starting a new one for DQ_COOLDOWN_SECONDS.
  const lastDq = await MockTestAttempt.findOne({ userId, status: 'disqualified' })
    .sort({ 'proctor.disqualifiedAt': -1, createdAt: -1 })
    .select('proctor.disqualifiedAt createdAt')
    .lean();
  if (lastDq) {
    const startedAt = new Date((lastDq.proctor && lastDq.proctor.disqualifiedAt) || lastDq.createdAt).getTime();
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs < DQ_COOLDOWN_SECONDS * 1000) {
      const waitSec = Math.ceil((DQ_COOLDOWN_SECONDS * 1000 - elapsedMs) / 1000);
      const waitMin = Math.max(1, Math.ceil(waitSec / 60));
      const err = new AppError(
        `Lượt thi thử trước đã bị huỷ do rời màn hình thi ${MAX_VIOLATIONS} lần. `
        + `Vui lòng quay lại trang chủ và đợi khoảng ${waitMin} phút nữa rồi bắt đầu lượt mới.`,
        429
      );
      err.cooldownSeconds = waitSec;
      throw err;
    }
  }

  if (assigned) {
    const b = assigned.bundle;
    // The teacher's Reading test lost a passage since the homework was given
    // (hidden as incomplete) — refuse now, before the student sits Listening,
    // rather than leave them stuck on a Reading page that can't open.
    if (b.readingTestId && !(await readingTestHealth.isStartable(b.readingTestId))) {
      const err = new AppError(
        `Đề Reading của bài thi này ("${b.readingTestName || 'Reading'}") đang thiếu bài đọc nên chưa làm được. Hãy báo giáo viên để đổi đề.`,
        409
      );
      err.code = 'MOCK_BUNDLE_BROKEN';
      throw err;
    }
    const doc = await MockTestAttempt.create({
      userId,
      assignmentId: assigned.assignmentId,
      assignmentItemId: assigned.itemId,
      bundle: {
        listeningTestId: b.listeningTestId,
        readingTestId: b.readingTestId,
        writingExamId: b.writingExamId,
        speakingQuestionId: b.speakingQuestionId,
        speakingTopic: b.speakingTopic || '',
        speakingCueCard: b.speakingCueCard || '',
        listeningTestName: b.listeningTestName || '',
        readingTestName: b.readingTestName || '',
        writingExamName: b.writingExamName || '',
        ...(b.listeningParts && b.listeningParts.length ? { listeningParts: [...b.listeningParts] } : {}),
        ...(b.readingParts && b.readingParts.length ? { readingParts: [...b.readingParts] } : {})
      },
      progress: 'listening'
    });
    return { resumed: false, attempt: publicShape(doc) };
  }

  const [lt, rt, we, sq] = await Promise.all([
    randomActive(ListeningTest),
    readingTestHealth.brokenFixedTestIds()
      .then(broken => randomActive(ReadingTest, broken.length ? { _id: { $nin: broken } } : {})),
    randomActive(WritingExam, { isCustom: { $ne: true } }),
    randomCueCard()
  ]);

  const missing = [];
  if (!lt) missing.push('Listening');
  if (!rt) missing.push('Reading');
  if (!we) missing.push('Writing');
  if (!sq) missing.push('Speaking');
  if (missing.length) {
    throw new ValidationError(`Chưa đủ đề cho bài thi thử (thiếu: ${missing.join(', ')}). Vui lòng liên hệ giáo viên.`);
  }

  const doc = await MockTestAttempt.create({
    userId,
    bundle: bundleFrom(lt, rt, we, sq),
    progress: 'listening'
  });

  return { resumed: false, attempt: publicShape(doc) };
}

// ── Speaking step = a full 3-part test (2026-12-02) ──────────────────────
// Was a single Part 2 cue card. Now, like the Speaking page's "Thi thử full":
// Part 1 = Study → Accommodation → 2 other topics, 3-4 questions each
// (utils/speakingPart1Plan.js, 2026-12-03), Part 2 = the bundle's cue card (a class
// mock keeps the teacher's pick), Part 3 = 4-5 of that topic's questions.
// Composed the first time the student opens the Speaking step and stored on
// the run, so a reload asks the same questions. The draw is seeded by the
// homework item (or the run), so a whole class sitting the same assigned mock
// gets the same Part 1 topics.
function seededRandom(seedStr) {
  let h = 2166136261;
  for (const ch of String(seedStr)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => {
    h += 0x6D2B79F5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWith(rand, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// n items from `arr`, keeping their original order (follow-on questions).
function pickInOrder(rand, arr, n) {
  const idx = shuffleWith(rand, arr.map((_, i) => i)).slice(0, Math.min(n, arr.length)).sort((a, b) => a - b);
  return idx.map(i => arr[i]);
}

const SPEAKING_Q_FIELDS = '_id part topic question cueCard';

// Part 3 = 4-5 questions on the cue card's topic. A card whose topic has
// none (an old bundle, or its Part 3 hidden since) borrows a seeded-random
// other topic's Part 3, so the test still has all 3 parts.
async function composePart3(rand, cue) {
  const find = (topic) => SpeakingQuestion.find({ isActive: true, part: 3, topic }).select(SPEAKING_Q_FIELDS).sort({ _id: 1 }).lean();
  let p3 = cue && cue.topic ? await find(cue.topic) : [];
  if (!p3.length) {
    const topics = (await part3Topics()).sort();
    if (topics.length) p3 = await find(topics[Math.floor(rand() * topics.length)]);
  }
  return pickInOrder(rand, p3, rand() < 0.5 ? 4 : 5);
}

async function composeSpeakingParts(cue, seed) {
  const rand = seededRandom(seed);
  const p1 = await SpeakingQuestion.find({ isActive: true, part: 1 }).select(SPEAKING_Q_FIELDS).sort({ topic: 1, _id: 1 }).lean();
  const part1 = composePart1(rand, p1);
  const part3 = await composePart3(rand, cue);
  return { part1, part3 };
}

/**
 * The ordered Speaking questions of the student's current run (Part 1 →
 * Part 2 → Part 3), composing + storing Part 1/3 on first call.
 * Only while the run is on its Speaking step.
 */
async function speakingQueue(userId) {
  const doc = await getCurrentDoc(userId);
  if (!doc || doc.progress !== 'speaking') throw new NotFoundError('Không có bài thi thử nào đang ở phần Speaking');
  const b = doc.bundle || {};
  const cue = b.speakingQuestionId
    ? await SpeakingQuestion.findById(b.speakingQuestionId).select(SPEAKING_Q_FIELDS).lean()
    : null;

  let part1, part3;
  if (Array.isArray(b.speakingPart1Ids) && b.speakingPart1Ids.length) {
    const ids = [...b.speakingPart1Ids, ...(b.speakingPart3Ids || [])];
    const found = await SpeakingQuestion.find({ _id: { $in: ids } }).select(SPEAKING_Q_FIELDS).lean();
    const byId = new Map(found.map(q => [String(q._id), q]));
    part1 = b.speakingPart1Ids.map(id => byId.get(String(id))).filter(Boolean);
    part3 = (b.speakingPart3Ids || []).map(id => byId.get(String(id))).filter(Boolean);
    // Stored before every run had to have a Part 3 (or its questions deleted
    // since): draw one now and keep it.
    if (!part3.length) {
      part3 = await composePart3(seededRandom(`${doc.assignmentItemId || doc._id}:p3`), cue);
      if (part3.length) await MockTestAttempt.updateOne({ _id: doc._id }, { $set: { 'bundle.speakingPart3Ids': part3.map(q => q._id) } });
    }
  } else {
    ({ part1, part3 } = await composeSpeakingParts(cue, String(doc.assignmentItemId || doc._id)));
    await MockTestAttempt.updateOne({ _id: doc._id }, { $set: {
      'bundle.speakingPart1Ids': part1.map(q => q._id),
      'bundle.speakingPart3Ids': part3.map(q => q._id),
    } });
  }
  // A cue card deleted since the run started: the snapshot text still works.
  const cueItem = cue || (b.speakingCueCard
    ? { _id: b.speakingQuestionId || null, part: 2, topic: b.speakingTopic || '', question: b.speakingCueCard, cueCard: b.speakingCueCard }
    : null);
  const questions = [...part1, ...(cueItem ? [cueItem] : []), ...part3];
  // The Speaking step is always the full test — never a lone cue card.
  const missing = [[1, part1.length], [2, cueItem ? 1 : 0], [3, part3.length]].filter(([, n]) => !n).map(([p]) => `Part ${p}`);
  if (missing.length) {
    throw new ValidationError(`Đề Speaking của bài thi thử chưa đủ 3 phần (thiếu ${missing.join(', ')}). Vui lòng báo giáo viên.`);
  }
  return { mockId: String(doc._id), questions };
}

async function getCurrent(userId) {
  const doc = await getCurrentDoc(userId);
  return doc ? publicShape(doc) : null;
}

// Student discarded the still-open run from the dashboard. Mark it
// 'abandoned' (kept out of history + the resume lookup) so startMockTest()
// will build a fresh bundle on their next go. No-op if nothing is open.
async function abandonCurrent(userId) {
  const doc = await getCurrentDoc(userId);
  if (!doc) return { abandoned: false };
  doc.status = 'abandoned';
  await doc.save();
  return { abandoned: true, attemptId: String(doc._id) };
}

// A mock skill page reported the student leaving the exam tab. Bump the
// counter + flag the run. Only counts while the run is still open; once
// it's graded/completed/abandoned this is a no-op that just echoes the
// current tally back.
async function recordViolation(userId, mockId, { type, skill, capture } = {}) {
  if (!mongoose.isValidObjectId(mockId)) throw new ValidationError('mockId không hợp lệ');
  if (!PROCTOR_TYPES.includes(type)) throw new ValidationError('Loại vi phạm không hợp lệ');

  const doc = await MockTestAttempt.findOne({ _id: mockId, userId });
  if (!doc) throw new NotFoundError('Không tìm thấy bài thi thử');

  if (!doc.proctor) doc.proctor = { violationCount: 0, violated: false, events: [] };

  if (doc.status !== 'in-progress') {
    // Late report (e.g. a keepalive POST that landed after the run was
    // already voided) — echo the terminal state so the client still tears
    // down and bounces the student home.
    const dq = doc.status === 'disqualified';
    return {
      violationCount: doc.proctor.violationCount || 0,
      violated: !!doc.proctor.violated,
      disqualified: dq,
      cooldownSeconds: dq ? DQ_COOLDOWN_SECONDS : 0
    };
  }

  // Same absence reported twice (e.g. reload = beforeunload + hidden).
  if (proctorPolicy.isDuplicateEvent(doc.proctor.events)) {
    return { violationCount: doc.proctor.violationCount || 0, violated: !!doc.proctor.violated, disqualified: false, cooldownSeconds: 0, duplicate: true };
  }

  doc.proctor.violationCount = (doc.proctor.violationCount || 0) + 1;
  doc.proctor.violated = true;
  doc.proctor.events.push({
    type,
    capture: ['screen', 'unsupported', 'none'].includes(capture) ? capture : undefined,
    skill: SKILL_ORDER.includes(skill) ? skill : undefined,
    at: new Date()
  });
  if (doc.proctor.events.length > PROCTOR_EVENT_CAP) {
    doc.proctor.events = doc.proctor.events.slice(-PROCTOR_EVENT_CAP);
  }

  // Strike limit reached → void the run. The four sub-attempts (if any were
  // already submitted) stay in their own per-skill histories; only this
  // wrapper is closed, and no overall band is ever computed for it.
  let disqualified = false;
  if (doc.proctor.violationCount >= MAX_VIOLATIONS) {
    doc.status = 'disqualified';
    doc.proctor.disqualifiedAt = new Date();
    doc.overallBand = null;
    disqualified = true;
  }

  await doc.save();

  return {
    violationCount: doc.proctor.violationCount,
    violated: true,
    disqualified,
    cooldownSeconds: disqualified ? DQ_COOLDOWN_SECONDS : 0
  };
}

// The run was just voided mid-skill. The skill page has saved what the
// student answered so far as a 'disqualified' sub-attempt (see the skill
// services' `disqualified` submit option); link it to the step it belongs
// to so the teacher's monitor shows how far they got. The run itself stays
// voided — no completedAt, no progress move, no overall band.
const DQ_STEP_SKILLS = { listening: ListeningAttempt, reading: TestAttempt, writing: WritingAttempt };
async function attachDisqualifiedStep(userId, mockId, { skill, attemptId }) {
  if (!mongoose.isValidObjectId(mockId)) throw new ValidationError('mockId không hợp lệ');
  if (!DQ_STEP_SKILLS[skill]) throw new ValidationError('skill không hợp lệ');
  if (!mongoose.isValidObjectId(attemptId)) throw new ValidationError('attemptId không hợp lệ');

  const doc = await MockTestAttempt.findOne({ _id: mockId, userId });
  if (!doc) throw new NotFoundError('Không tìm thấy bài thi thử');
  const dqAt = doc.proctor && doc.proctor.disqualifiedAt ? new Date(doc.proctor.disqualifiedAt).getTime() : 0;
  if (doc.status !== 'disqualified' || doc.progress !== skill
      || Date.now() - dqAt > proctorPolicy.DQ_ANSWER_WINDOW_MS) {
    throw new AppError('Không thể lưu bài cho lượt thi thử này.', 409);
  }
  const prev = (doc.steps && doc.steps[skill]) || {};
  if (prev.attemptId) return { attached: false };

  const sub = await DQ_STEP_SKILLS[skill].findOne({ _id: attemptId, userId, status: 'disqualified' }).select('_id').lean();
  if (!sub) throw new NotFoundError('Không tìm thấy bài làm');

  doc.steps[skill] = {
    attemptId,
    band: prev.manual ? prev.band : await readBand(skill, attemptId, userId),
    manual: !!prev.manual,
    manualBy: prev.manualBy,
    manualAt: prev.manualAt
  };
  await doc.save();
  return { attached: true };
}

async function advance(userId, mockId, { skill, attemptId }) {
  if (!mongoose.isValidObjectId(mockId)) throw new ValidationError('mockId không hợp lệ');
  if (!SKILL_ORDER.includes(skill)) throw new ValidationError('skill không hợp lệ');

  const doc = await MockTestAttempt.findOne({ _id: mockId, userId });
  if (!doc) throw new NotFoundError('Không tìm thấy bài thi thử');

  // A run voided for proctoring violations (or discarded) can't take any more
  // steps — the client should already have bounced the student home, but a
  // submit that raced the disqualification lands here.
  if (doc.status === 'disqualified' || doc.status === 'abandoned') {
    throw new AppError('Lượt thi thử này đã kết thúc (bị huỷ do vi phạm hoặc đã bỏ qua).', 409);
  }

  // Idempotent: a double-tap / back-forward that re-fires advance for a step
  // already recorded just returns the current navigation target again.
  const alreadyDone = !!(doc.steps[skill] && doc.steps[skill].completedAt);
  if (doc.progress !== skill && !alreadyDone) {
    throw new AppError(`Bước hiện tại là "${doc.progress}", không phải "${skill}"`, 409);
  }

  if (!alreadyDone) {
    if (attemptId) await assertOwnSubAttempt(doc, skill, attemptId);
    // A teacher may have pre-entered this skill's band by hand (Speaking run
    // live, in person) before the student's own sub-attempt lands — keep the
    // manual band + flags, never overwrite with the auto-graded one.
    const prev = doc.steps[skill] || {};
    const band = prev.manual ? prev.band : await readBand(skill, attemptId, userId);
    doc.steps[skill] = {
      attemptId: attemptId || prev.attemptId || undefined,
      band,
      completedAt: new Date(),
      manual: !!prev.manual,
      manualBy: prev.manualBy,
      manualAt: prev.manualAt
    };
    doc.progress = NEXT[skill];
    if (skill === 'writing') doc.sitting1CompletedAt = new Date();
    if (skill === 'speaking') doc.sitting2CompletedAt = new Date();
    recomputeOverall(doc);
    await doc.save();
  }

  return { attempt: publicShape(doc), nav: navFor(doc, skill) };
}

// Where the frontend should send the student after `skill` was recorded.
function navFor(doc, skill) {
  if (skill === 'listening') {
    return { nextSkill: 'reading', nextTargetId: String(doc.bundle.readingTestId) };
  }
  if (skill === 'reading') {
    // Sitting 1 is Listening → Reading → Writing back-to-back: the Reading
    // page shows a "ready?" screen, then opens Writing itself.
    return { nextSkill: 'writing', nextTargetId: String(doc.bundle.writingExamId) };
  }
  if (skill === 'writing') {
    // End of sitting 1. Speaking is its own self-started step: send the
    // student back to the dashboard so they tap "Bắt đầu Speaking" when
    // they're ready (e.g. waiting for a teacher to run the Speaking part
    // live).
    return { sittingBreak: true, nextSkill: 'speaking', breakAfter: 'writing' };
  }
  return { done: true };
}

// Re-reads any sub-attempt whose band is still null (Writing graded later by
// admin/cron, Speaking by AI) and patches it in. Writing / Speaking are
// re-read even once they have a band: a teacher may grade (or re-grade)
// them after the AI did — the Speaking review queue, Writing confirmation.
// Mutates + saves if changed.
const REGRADABLE = new Set(['writing', 'speaking']);
async function refreshGrades(doc) {
  let changed = false;
  const userId = doc.userId && doc.userId._id ? doc.userId._id : doc.userId;
  // A manually-entered band is authoritative — never re-read over it.
  const toRead = SKILL_ORDER.filter((skill) => {
    const step = doc.steps[skill];
    return step && !step.manual && step.completedAt && step.attemptId
      && (numericBand(step.band) === null || REGRADABLE.has(skill));
  });
  const bands = await Promise.all(toRead.map((skill) => readBand(skill, doc.steps[skill].attemptId, userId)));
  toRead.forEach((skill, i) => {
    const step = doc.steps[skill];
    if (bands[i] !== null && bands[i] !== step.band) { step.band = bands[i]; changed = true; }
  });
  if (changed) {
    recomputeOverall(doc);
    await doc.save();
  }
  return doc;
}

async function getHistory(userId, { page = 1, limit = 10 } = {}) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(50, Math.max(1, Number(limit) || 10));
  const histFilter = { userId, status: { $nin: LIST_EXCLUDED_STATUSES } };
  const [docs, total] = await Promise.all([
    MockTestAttempt.find(histFilter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    MockTestAttempt.countDocuments(histFilter)
  ]);
  // Each run re-reads up to 4 sub-attempt bands: refresh the page's runs in
  // parallel, not one after another (10 runs = up to 40 round-trips in a row).
  await Promise.all(docs.map((doc) => refreshGrades(doc)));
  return { items: docs.map(publicShape), total, page, limit };
}

async function getHistoryDetail(userId, id) {
  if (!mongoose.isValidObjectId(id)) return null;
  const doc = await MockTestAttempt.findOne({ _id: id, userId, status: { $nin: LIST_EXCLUDED_STATUSES } });
  if (!doc) return null;
  await refreshGrades(doc);
  return publicShape(doc);
}

// Serializer — the frontend never needs the raw Mongoose doc.
function publicShape(doc) {
  const step = s => ({
    attemptId: doc.steps[s] && doc.steps[s].attemptId ? String(doc.steps[s].attemptId) : null,
    band: doc.steps[s] && numericBand(doc.steps[s].band) !== null ? doc.steps[s].band : null,
    completedAt: doc.steps[s] && doc.steps[s].completedAt ? doc.steps[s].completedAt : null,
    manual: !!(doc.steps[s] && doc.steps[s].manual)
  });
  return {
    _id: String(doc._id),
    progress: doc.progress,
    status: doc.status,
    assignmentId: doc.assignmentId ? String(doc.assignmentId) : null,
    overallBand: numericBand(doc.overallBand),
    createdAt: doc.createdAt,
    sitting1CompletedAt: doc.sitting1CompletedAt || null,
    sitting2CompletedAt: doc.sitting2CompletedAt || null,
    bundle: {
      listeningTestId: String(doc.bundle.listeningTestId || ''),
      readingTestId: String(doc.bundle.readingTestId || ''),
      writingExamId: String(doc.bundle.writingExamId || ''),
      speakingQuestionId: String(doc.bundle.speakingQuestionId || ''),
      speakingTopic: doc.bundle.speakingTopic || '',
      speakingCueCard: doc.bundle.speakingCueCard || '',
      listeningTestName: doc.bundle.listeningTestName || '',
      readingTestName: doc.bundle.readingTestName || '',
      writingExamName: doc.bundle.writingExamName || '',
      // homework subset ("Section 1, 2, 4") — null = the whole test
      listeningParts: doc.bundle.listeningParts && doc.bundle.listeningParts.length ? [...doc.bundle.listeningParts] : null,
      readingParts: doc.bundle.readingParts && doc.bundle.readingParts.length ? [...doc.bundle.readingParts] : null
    },
    steps: {
      listening: step('listening'),
      reading: step('reading'),
      writing: step('writing'),
      speaking: step('speaking')
    },
    proctor: {
      violationCount: (doc.proctor && doc.proctor.violationCount) || 0,
      violated: !!(doc.proctor && doc.proctor.violated),
      disqualifiedAt: (doc.proctor && doc.proctor.disqualifiedAt) || null,
      events: ((doc.proctor && doc.proctor.events) || []).map(e => ({
        type: e.type, skill: e.skill || null, at: e.at
      }))
    }
  };
}

// ── Admin: cross-student mock-test monitoring ────────────────────────────
// A teacher/admin view of every student's full-mock runs. Reuses the exact
// refreshGrades + publicShape the student history path uses (single source
// of truth for a run's serialized form) and just attaches who ran it. The
// full 4-skill mock had no admin surface at all before this — the runs and
// the proctoring ("gậy") log lived in the DB unread.
function shapeAdmin(doc) {
  const shape = publicShape(doc);
  const u = doc.userId && typeof doc.userId === 'object' ? doc.userId : null;
  shape.user = {
    _id: u ? String(u._id) : null,
    username: (u && u.username) || '',
    displayName: (u && ([u.firstName, u.lastName].filter(Boolean).join(' ') || u.username)) || '–',
    className: (u && u.className) || ''
  };
  shape.adminNote = doc.adminNote || '';
  shape.scoreEditedAt = doc.scoreEditedAt || null;
  return shape;
}

// Mirror a hand-entered mock band onto the underlying per-skill attempt so
// the student's STANDALONE skill history (Speaking / Writing) shows the same
// number, not a stale AI draft or "chờ chấm". Best-effort — a failure here
// never fails setManualScores (the mock step is already saved). Only fires
// when a numeric band is set; clearing an override (band → null) does NOT
// roll the sub-attempt back — that band was already shown to the student.
// Listening / Reading are objective (band derives from the correct-answer
// count) and are left mock-only on purpose.
async function mirrorBandToSubAttempt(skill, attemptId, band, { actorName, note } = {}) {
  if (!attemptId || numericBand(band) === null) return;
  try {
    if (skill === 'speaking') {
      const sa = await SpeakingAttempt.findById(attemptId).select('aiFeedback.overallFeedback').lean();
      const patch = { 'aiFeedback.overallBand': band, status: 'analyzed' };
      // Don't clobber a real AI/teacher write-up if one is already there.
      if (!sa || !sa.aiFeedback || !sa.aiFeedback.overallFeedback) {
        patch['aiFeedback.overallFeedback'] = note
          ? `Giáo viên chấm trực tiếp trong bài thi thử full. Ghi chú: ${note}`
          : 'Giáo viên chấm trực tiếp trong bài thi thử full.';
      }
      await SpeakingAttempt.findByIdAndUpdate(attemptId, { $set: patch });
    } else if (skill === 'writing') {
      // Set only these fields ($set with dotted paths) so any earlier
      // per-task AI breakdown on grading.task1/task2 is preserved. No email
      // is sent from here — that's the dedicated Writing grading screen's
      // job (full per-criterion feedback + notification).
      await WritingAttempt.findByIdAndUpdate(attemptId, {
        $set: {
          'grading.overallBand': band,
          'grading.adminNote': note || 'Chấm trong bài thi thử full.',
          'grading.confirmedAt': new Date(),
          'grading.confirmedBy': actorName || 'admin',
          gradingStatus: 'confirmed',
          feedbackRead: false
        }
      });
    }
  } catch (err) {
    console.error('[mockTestService] mirrorBandToSubAttempt failed', {
      skill, attemptId: String(attemptId), error: err.message
    });
  }
}

// ── Admin: manually enter / correct a run's skill bands ─────────────────
// A teacher who ran (say) the Speaking part live, in person, types the band
// straight in here. Any subset of the four skills may be given; a numeric
// value pins that skill (marks it `manual` so the lazy re-grade never
// overwrites it), `null` clears the override so the auto-graded band takes
// over again. The overall band is recomputed with the same official-IELTS
// rounding used everywhere else. A numeric Speaking/Writing band is also
// mirrored onto the sub-attempt (mirrorBandToSubAttempt) so the student's
// per-skill history matches.
async function setManualScores(id, { steps = {}, note, actorId, actorName } = {}) {
  if (!mongoose.isValidObjectId(id)) throw new ValidationError('id không hợp lệ');
  // Populate the student so the returned shapeAdmin() carries a real
  // `user` block (the caller drops it straight back into the admin modal).
  const doc = await MockTestAttempt.findById(id)
    .populate('userId', 'username firstName lastName className');
  if (!doc) throw new NotFoundError('Không tìm thấy bài thi thử');
  if (doc.status === 'deleted') throw new NotFoundError('Lượt thi thử đã bị xoá');

  let touched = false;
  const applied = []; // numeric bands set in this call → mirror onto sub-attempts
  for (const skill of SKILL_ORDER) {
    if (!Object.prototype.hasOwnProperty.call(steps, skill)) continue;
    let v = steps[skill];
    if (v === '' || v === undefined) v = null;
    if (typeof v === 'string' && v.trim() !== '') v = Number(v);
    if (v !== null && !BAND_VALUES.has(v)) {
      throw new ValidationError(`Band cho ${skill} không hợp lệ — nhập 1 đến 9, bước 0.5 (để trống nếu chưa chấm).`);
    }
    const cur = doc.steps[skill] || {};
    doc.steps[skill] = v === null
      ? { attemptId: cur.attemptId, band: null, completedAt: cur.completedAt,
          manual: false, manualBy: undefined, manualAt: undefined }
      : { attemptId: cur.attemptId, band: v, completedAt: cur.completedAt || new Date(),
          manual: true, manualBy: actorId || undefined, manualAt: new Date() };
    if (v !== null) applied.push(skill);
    touched = true;
  }

  if (typeof note === 'string') {
    doc.adminNote = note.trim().slice(0, 2000);
    touched = true;
  }
  if (!touched) throw new ValidationError('Không có thay đổi nào để lưu.');

  doc.scoreEditedBy = actorId || undefined;
  doc.scoreEditedAt = new Date();
  recomputeOverall(doc, { adminManual: true });
  await doc.save();
  // A step just cleared back to null should pick its auto-graded band back up.
  await refreshGrades(doc);
  // Push each hand-entered Speaking/Writing band onto its sub-attempt so the
  // student's standalone skill history matches (best-effort, post-save).
  await Promise.all(applied.map(skill => mirrorBandToSubAttempt(
    skill,
    doc.steps[skill] && doc.steps[skill].attemptId,
    doc.steps[skill] && doc.steps[skill].band,
    { actorName: actorName || (actorId ? String(actorId) : 'admin'), note: doc.adminNote }
  )));
  return shapeAdmin(doc);
}

// ── Admin: remove a run from the monitor (soft delete) ─────────────────
// Marks status 'deleted' — dropped from every history list + the resume
// lookup, recoverable straight from the DB if needed. The four per-skill
// sub-attempts (ListeningAttempt / TestAttempt / WritingAttempt /
// SpeakingAttempt) are NOT touched: they keep living in their own histories,
// same as an 'abandoned' or 'disqualified' run.
async function deleteRun(id, actorId) {
  if (!mongoose.isValidObjectId(id)) throw new ValidationError('id không hợp lệ');
  const doc = await MockTestAttempt.findById(id);
  if (!doc) throw new NotFoundError('Không tìm thấy bài thi thử');
  if (doc.status === 'deleted') return { deleted: true, id: String(doc._id), already: true };
  doc.status = 'deleted';
  doc.deletedBy = actorId || undefined;
  doc.deletedAt = new Date();
  await doc.save();
  return { deleted: true, id: String(doc._id) };
}

async function getAdminHistory({ page = 1, limit = 20, userId = null, status = null, violatedOnly = false, search = '' } = {}) {
  page = Math.max(1, Number(page) || 1);
  limit = Math.min(50, Math.max(1, Number(limit) || 20));
  const filter = { status: { $nin: LIST_EXCLUDED_STATUSES } };
  if (userId && mongoose.isValidObjectId(userId)) filter.userId = userId;
  if (status && ['in-progress', 'awaiting-grading', 'completed', 'disqualified'].includes(status)) filter.status = status;
  if (violatedOnly) filter['proctor.violated'] = true;
  // Name / username / email / class typed in the admin search box — across
  // every page, not just the one on screen.
  const ids = await userIdsMatching(String(search || '').slice(0, 80), { fields: [...USER_FIELDS, 'className'] });
  if (ids) filter.userId = filter.userId ? { $in: ids.filter((x) => String(x) === String(filter.userId)) } : { $in: ids };

  const [docs, total, violatedTotal] = await Promise.all([
    MockTestAttempt.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('userId', 'username firstName lastName className'),
    MockTestAttempt.countDocuments(filter),
    MockTestAttempt.countDocuments({ status: { $nin: LIST_EXCLUDED_STATUSES }, 'proctor.violated': true })
  ]);

  await Promise.all(docs.map((doc) => refreshGrades(doc)));
  return { items: docs.map(shapeAdmin), total, page, limit, violatedTotal };
}

async function getAdminHistoryDetail(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  const doc = await MockTestAttempt.findOne({ _id: id, status: { $nin: LIST_EXCLUDED_STATUSES } })
    .populate('userId', 'username firstName lastName className');
  if (!doc) return null;
  await refreshGrades(doc);
  const shape = shapeAdmin(doc);
  shape.speaking = await adminSpeakingInfo(doc);
  return shape;
}

// Admin run detail → the Speaking step as asked: Part 1 / Part 2 (cue card)
// / Part 3 questions (null until the student opened the step — Part 1 and 3
// are drawn then) and the student's SpeakingAttempt (grading state), so a
// teacher can open the grading modal (copy prompt AI + transcript).
async function adminSpeakingInfo(doc) {
  const b = doc.bundle || {};
  const ids = [...(b.speakingPart1Ids || []), ...(b.speakingPart3Ids || [])];
  const found = ids.length ? await SpeakingQuestion.find({ _id: { $in: ids } }).select('question topic').lean() : [];
  const byId = new Map(found.map(q => [String(q._id), q]));
  const list = arr => (arr || []).map(id => byId.get(String(id))).filter(Boolean).map(q => ({ topic: q.topic || '', question: q.question || '' }));
  const drawn = Array.isArray(b.speakingPart1Ids) && b.speakingPart1Ids.length > 0;
  const step = doc.steps && doc.steps.speaking;
  let attempt = null;
  if (step && step.attemptId) {
    const a = await SpeakingAttempt.findById(step.attemptId)
      .select('status aiFeedback.overallBand teacherReview.reviewedAt teacherReview.band sessionAnswers.part transcript audioClips.url audioUrl').lean();
    if (a) {
      const parts = [...new Set((a.sessionAnswers || []).map(x => Number(x.part)).filter(Boolean))].sort();
      attempt = {
        _id: String(a._id),
        status: a.status,
        aiBand: numericBand(a.aiFeedback && a.aiFeedback.overallBand),
        teacherBand: a.teacherReview && a.teacherReview.reviewedAt ? numericBand(a.teacherReview.band) : null,
        teacherReviewed: !!(a.teacherReview && a.teacherReview.reviewedAt),
        parts,
        hasTranscript: !!String(a.transcript || '').trim(),
        hasAudio: !!(a.audioUrl || (a.audioClips && a.audioClips.length)),
      };
    }
  }
  return {
    part1: drawn ? list(b.speakingPart1Ids) : null,
    part2: { topic: b.speakingTopic || '', cueCard: b.speakingCueCard || '' },
    part3: drawn ? list(b.speakingPart3Ids) : null,
    attempt,
  };
}

module.exports = {
  startMockTest, resolveMockBundle, getCurrent, speakingQueue, abandonCurrent, recordViolation,
  advance, attachDisqualifiedStep, getHistory, getHistoryDetail, hasActiveMockStep,
  getAdminHistory, getAdminHistoryDetail, setManualScores, deleteRun, part3Topics,
  // exported for tests
  roundOverall, randomActive, SKILL_ORDER, MAX_VIOLATIONS, DQ_COOLDOWN_SECONDS
};
