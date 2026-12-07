'use strict';

// Extracted from routes/reading.js, verbatim logic. gradeOne()/the pool-
// matching block here is NOT unified with listeningService's grading —
// this file has its own TFNG-exclusion rule and JSON-array-comparison
// shape that differs from listening's, and the review flagged the two as
// independently implemented; only proven-identical logic gets merged
// across files (see listeningService.js's own comment on this).
const mongoose = require('mongoose');
const Passage = require('../models/Passage');
const { NOT_COURSE } = require('../utils/courseContent');
const ReadingTest = require('../models/ReadingTest');
const TestAttempt = require('../models/TestAttempt');
const ReadingPracticeAttempt = require('../models/ReadingPracticeAttempt');
const { awardPracticeFlames, testBonusForAccuracy } = require('./streakBonusService');
const { bandScoreTable } = require('../utils/bandScore');
const reviewService = require('./reviewService');
const badgeService = require('./badgeService');
const examSimulationService = require('./examSimulationService');
const readingTestHealth = require('./readingTestHealth');
const { sanitizeHighlights, tooLarge } = require('./attemptHighlightService');
const { REAL_ATTEMPT, COUNTABLE_ATTEMPT } = require('./attemptVisibility');
const { disqualifiedAnswerFilter } = require('./proctorPolicy');
const { toCardThumbnail } = require('../utils/cardThumbnail');
const { normalizeParts, partsFilter, scaledCorrect } = require('../utils/partSelection');
const { questionTypesOf, cardGroupsExpr } = require('../utils/questionTypes');
const { createContentCache, collectionSignature } = require('../utils/ttlCache');
const { NotFoundError } = require('../errors/AppError');

// Stale-while-revalidate: re-read only when Passage changed (see ttlCache.js)
// (ReadingTest too: each card names the Full đề it belongs to)
const practiceListCache = createContentCache({ signature: collectionSignature(Passage, ReadingTest) });
// Full đề cards: the same for every student (lastAttempt is added per user).
// A hidden passage can drop a fixed test (readingTestHealth) → Passage too.
const testListCache = createContentCache({ signature: collectionSignature(ReadingTest, Passage) });
const { isFlameRole } = require('../constants/shop');

// Ids from the URL/body: a malformed one made Mongoose throw a CastError,
// which every route turned into a 500 instead of a "not found".
const isId = (v) => mongoose.isValidObjectId(v);

// Mongoose `.select()` string that strips a passage's answer key
// (correctAnswer + explanation, on both the modern questionGroups shape
// and the legacy flat `questions` array). Single source so the
// pre-submission fetch and the practice-history review can't drift apart —
// both must withhold the key (see BUG-001 for the pre-submission one, and
// the P1 regression-audit fix for practice-history: an expired-premium
// user was re-pulling full answer keys via /practice/history/:attemptId).
const PRACTICE_PASSAGE_SAFE_FIELDS =
  '-questionGroups.questions.correctAnswer -questionGroups.questions.explanation -questions.correctAnswer -questions.explanation';

// Drops `correctAnswer` from each persisted practice answer row
// (PracticeAnswerSchema = { questionNumber, userAnswer, correctAnswer,
// isCorrect }). `isCorrect` stays — "you got Q3 wrong" is fine to show,
// "the answer is B" is the part that must not leak post-access.
function stripAnswerKeyFromAttempt(attempt) {
  if (attempt && Array.isArray(attempt.answers)) {
    attempt.answers = attempt.answers.map(({ correctAnswer, ...rest }) => rest); // eslint-disable-line no-unused-vars
  }
  return attempt;
}

// questionNumber -> type, built from the passages already loaded for
// grading — reading's gradedAnswers[] doesn't carry `type` (unlike
// listening's, which gets it via extraFields), so this is the one piece of
// data the mandatory Review System needs that isn't already in scope.
function buildQuestionTypeMap(groupsPerPassage) {
  const map = {};
  for (const groups of groupsPerPassage) {
    for (const group of groups) {
      for (const q of (group.questions || [])) map[q.questionNumber] = q.type;
    }
  }
  return map;
}

function safeQ(q) {
  return {
    questionNumber: q.questionNumber,
    type: q.type,
    questionText: q.questionText,
    options: q.options,
    wordBank: q.wordBank,
    checkboxCount: q.checkboxCount,
    imageUrl: q.imageUrl
  };
}

function reviewQ(q, answerMap) {
  return {
    questionNumber: q.questionNumber,
    type: q.type,
    questionText: q.questionText,
    options: q.options,
    wordBank: q.wordBank,
    paragraphLabels: q.paragraphLabels,
    imageUrl: q.imageUrl,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    userAnswer: answerMap[q.questionNumber]?.userAnswer || '',
    isCorrect: answerMap[q.questionNumber]?.isCorrect || false
  };
}

function gradeOne(rawUser, rawCorrect) {
  if (!rawUser) return false;
  try {
    const userArr = JSON.parse(rawUser);
    const correctArr = JSON.parse(rawCorrect);
    if (Array.isArray(userArr) && Array.isArray(correctArr)) {
      const su = [...userArr].map(s => s.toLowerCase()).sort().join(',');
      const sc = [...correctArr].map(s => s.toLowerCase()).sort().join(',');
      return su === sc;
    }
  } catch { /* fall through */ }
  const userLow = rawUser.toLowerCase();
  const alts = rawCorrect.split(/\s*\/\s*/).map(s => s.toLowerCase().trim()).filter(Boolean);
  return alts.some(alt => alt === userLow);
}

// "Choose TWO/THREE letters A-G" clusters: the frontend writes the SAME
// selected-letters JSON array (e.g. '["A","D"]') to every question number
// in the cluster (toggleMultiAnswer() in reading-v2.js), while each
// individual question's own correctAnswer is a single letter — a question
// is correct if the student's one shared selection includes THAT
// question's letter (naturally gives partial credit per question, matching
// how IELTS scores these).
function gradeMultiAnswerGroup(rawUser, rawCorrect) {
  try {
    const userArr = JSON.parse(rawUser || '[]').map(s => String(s).toUpperCase().trim());
    return userArr.includes((rawCorrect || '').toUpperCase().trim());
  } catch { return false; }
}

// One answer from the body: text (a multi-answer pick is a JSON array
// string) or a number — anything else counts as unanswered. Capped: the
// longest real answer is a few words or a short JSON array.
function answerText(v) {
  if (typeof v === 'string') return v.slice(0, 500);
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function shortText(v) {
  return typeof v === 'string' ? v.slice(0, 300) : '';
}

// Shared by submitTest() and savePractice() — grades every question group
// of a passage against an answersMap ({questionNumber: userAnswer}) using
// the real correctAnswer/interchangeableAnswers-pool logic. Extracted so
// savePractice() re-grades server-side instead of trusting client-supplied
// isCorrect/correctCount/wrongCount/skippedCount (security audit finding).
function gradeGroups(groups, answersMap) {
  let correctCount = 0, wrongCount = 0, skippedCount = 0;
  const gradedAnswers = [];

  for (const group of groups) {
    const qs = group.questions || [];
    const isTFNG = qs.some(q => ['true-false-ng', 'yes-no-ng'].includes(q.type));
    // Admins toggle interchangeableAnswers ("Hoán đổi thứ tự") ON for
    // multi-answer-group clusters too (that's literally what the admin
    // UI's checkbox label means), but the pool-matching branch below
    // compares a whole JSON-array userAnswer against single-letter pool
    // entries via indexOf — never matches. Route these to
    // gradeMultiAnswerGroup() instead, same as the TFNG exclusion just
    // above (a real question type needing its own dedicated match logic,
    // not shared-pool matching).
    const isMultiAnswerGroup = qs.some(q => q.type === 'multi-answer-group');

    if (group.interchangeableAnswers && qs.length > 0 && !isTFNG && !isMultiAnswerGroup) {
      const correctPool = qs.map(q => (q.correctAnswer || '').trim().toLowerCase());
      const remainingPool = [...correctPool];
      for (const q of qs) {
        const rawUser = (answersMap[q.questionNumber] || '').toString().trim();
        const userLower = rawUser.toLowerCase();
        const poolIdx = rawUser !== '' ? remainingPool.indexOf(userLower) : -1;
        const answered = rawUser !== '';
        const isCorrect = poolIdx !== -1;
        if (isCorrect) remainingPool.splice(poolIdx, 1);
        if (!answered) skippedCount++;
        else if (isCorrect) correctCount++;
        else wrongCount++;
        gradedAnswers.push({ questionNumber: q.questionNumber, userAnswer: answersMap[q.questionNumber] || '', correctAnswer: q.correctAnswer, isCorrect });
      }
    } else {
      for (const q of qs) {
        const rawUser = (answersMap[q.questionNumber] || '').toString().trim();
        const rawCorrect = (q.correctAnswer || '').trim();
        const answered = rawUser !== '';
        const isCorrect = q.type === 'multi-answer-group'
          ? gradeMultiAnswerGroup(rawUser, rawCorrect)
          : gradeOne(rawUser, rawCorrect);
        if (!answered) skippedCount++;
        else if (isCorrect) correctCount++;
        else wrongCount++;
        gradedAnswers.push({ questionNumber: q.questionNumber, userAnswer: answersMap[q.questionNumber] || '', correctAnswer: q.correctAnswer, isCorrect });
      }
    }
  }

  return { gradedAnswers, correctCount, wrongCount, skippedCount };
}

function mapPassageGroups(groups, questionMapper) {
  return (groups || []).map(g => ({
    groupType: g.groupType,
    groupTitle: g.groupTitle,
    instruction: g.instruction,
    tableConfig: g.tableConfig,
    noteConfig: g.noteConfig,
    bulletConfig: g.bulletConfig,
    imageUrl: g.imageUrl,
    dragDropConfig: g.dragDropConfig,
    matchingOptionsTitle: g.matchingOptionsTitle,
    matchingOptions: g.matchingOptions,
    matchingReuseAllowed: g.matchingReuseAllowed,
    interchangeableAnswers: g.interchangeableAnswers,
    headingsConfig: g.headingsConfig,
    summaryConfig: g.summaryConfig,
    endingsConfig: g.endingsConfig,
    questions: (g.questions || []).map(questionMapper)
  }));
}

async function loadTestCards() {
  const broken = await readingTestHealth.brokenFixedTestIds();
  const tests = await ReadingTest.find({ isActive: true, ...(broken.length ? { _id: { $nin: broken } } : {}) })
    .collation({ locale: 'en', numericOrdering: true }).sort({ name: 1 }).lean();
  // Search: a passage's title ("Wegener") finds the Full đề it is in
  const ids = tests.flatMap(t => t.passageIds || []);
  const titles = new Map((await Passage.find({ _id: { $in: ids } }).select('title').lean()).map(p => [String(p._id), p.title]));
  return tests.map(t => ({ ...t, passageTitles: (t.passageIds || []).map(id => titles.get(String(id))).filter(Boolean) }));
}

// Server start: read the shared lists once so the first student after a
// deploy doesn't wait for them (see createContentCache).
async function warmListCaches() {
  await practiceListCache.get('cards', loadPracticePassageCards);
  await testListCache.get('all', loadTestCards);
}

async function listTestsForUser(userId) {
  const [tests, attempts] = await Promise.all([
    // Sort by name with numeric collation (not testNumber, which is only
    // meaningful within a fixed-size series like "Cam 20" and is otherwise
    // an arbitrary/default value) so "Test 2" sorts before "Test 10" instead
    // of lexicographically, matching what students expect to see.
    // A fixed test whose pinned passage was hidden can't be started — not listed.
    testListCache.get('all', loadTestCards),
    // Only whole-test attempts mark a card done — a P1-only run isn't the test.
    TestAttempt.find({ userId, status: 'completed', parts: { $exists: false } })
      .select('testId bandScore correctCount wrongCount skippedCount totalQuestions endTime duration').lean()
  ]);
  const attemptMap = {};
  attempts.forEach(a => {
    const key = a.testId.toString();
    if (!attemptMap[key] || attemptMap[key].endTime < a.endTime) attemptMap[key] = a;
  });
  // Per-test review-status badge (none/pending/completed) for the
  // student's own most recent attempt of that test — one extra query
  // instead of N, via the shared helper both reading/listening use.
  const reviewMap = await reviewService.getReviewStatusMap(userId, 'reading', Object.values(attemptMap).map(a => a._id));
  Object.values(attemptMap).forEach(a => {
    const rv = reviewMap[a._id.toString()];
    a.reviewStatus = rv ? rv.status : 'none';
    a.reviewMistakeCount = rv ? rv.mistakeCount : 0;
  });
  // isFixed tells the frontend whether to show the "câu hỏi ngẫu nhiên mỗi
  // lần" disclaimer — only true for the random-sample test(s); a fixed
  // test always serves the same 3 passages (see startTest()).
  return tests.map(t => ({ ...t, isFixed: (t.passageIds || []).length === 3, lastAttempt: attemptMap[t._id.toString()] || null }));
}

// rawParts: passage numbers (1–3) to do — "Chọn phần làm". Absent/all =
// the whole test. 20 minutes per passage (1 → 20', 2 → 40', 3 → 60').
async function startTest(testId, userId, rawMode = 'practice', rawParts = null) {
  // Anything else failed the attempt's mode enum on save → 500.
  const mode = rawMode === 'simulation' ? 'simulation' : 'practice';
  const parts = normalizeParts(rawParts, 3);
  if (mode === 'simulation') await examSimulationService.assertNotOnCooldown(userId);
  if (!isId(testId)) return { status: 'not_found' };

  const test = await ReadingTest.findById(testId);
  if (!test) return { status: 'not_found' };

  const safeFields = '-questionGroups.questions.correctAnswer -questionGroups.questions.explanation -questions.correctAnswer -questions.explanation';
  const safeProject = { $project: {
    'questionGroups.questions.correctAnswer': 0,
    'questionGroups.questions.explanation': 0,
    'questions.correctAnswer': 0,
    'questions.explanation': 0,
  } };

  // BUG-010: reuse an already-open in-progress attempt instead of creating
  // a new one every time /start is called (a refreshed tab, or a second
  // tab, previously left behind an unbounded trail of duplicate
  // 'in-progress' rows that never resolved). Deliberately REUSE, never
  // invalidate/supersede the old row: submitTest()'s findOneAndUpdate
  // requires status:'in-progress' in its own filter, so marking a stale
  // row anything else would silently reject a legitimate late submission
  // from that same session — a real student-data-loss risk this fix must
  // not introduce. Checked BEFORE passage selection — a resumed attempt
  // must show the SAME 3 passages it started with, not a freshly
  // re-randomized set from the $sample branch below.
  // Scoped to `mode` too — a still-open Practice attempt must never be
  // silently resumed as a Simulation one (or vice versa): they're two
  // different modes with different rules, not the same run.
  const existingAttempt = await TestAttempt.findOne({ userId, testId, status: 'in-progress', mode, ...partsFilter(parts) });

  let passages;
  if (existingAttempt) {
    const raw = await Passage.find({ _id: { $in: existingAttempt.passagesUsed } }).select(safeFields).lean();
    const byId = new Map(raw.map(p => [p._id.toString(), p]));
    passages = existingAttempt.passagesUsed.map(id => byId.get(id.toString())).filter(Boolean);
    if (passages.length !== existingAttempt.passagesUsed.length) return { status: 'insufficient_data' };
    // An attempt abandoned long ago (its whole time window + 30' grace has
    // passed) is being started over with a full clock and empty answers on
    // the client — restart the server clock too, or it gets submitted with a
    // multi-day duration. A recent one (reload mid mock test) keeps its real
    // start so the recorded duration stays honest.
    const windowMs = (1200 * passages.length + 1800) * 1000;
    if (existingAttempt.startTime && Date.now() - new Date(existingAttempt.startTime).getTime() > windowMs) {
      await TestAttempt.updateOne({ _id: existingAttempt._id }, { startTime: new Date() });
    }
  } else if (test.passageIds && test.passageIds.length === 3) {
    // Fixed test: always the same 3 passages, in the passage1/2/3 order
    // they were assigned at creation time — not $sample.
    const raw = await Passage.find({ _id: { $in: test.passageIds }, isActive: true }).select(safeFields).lean();
    const byId = new Map(raw.map(p => [p._id.toString(), p]));
    passages = test.passageIds.map(id => byId.get(id.toString())).filter(Boolean);
    // One of the pinned passages was hidden or deleted since — say so, not
    // the generic "database chưa đủ bài đọc" (which reads as a random test).
    if (passages.length !== 3) return { status: 'fixed_passage_missing' };
    if (parts) passages = parts.map(n => passages[n - 1]);
  } else if (parts) {
    const picked = await Promise.all(parts.map(n =>
      Passage.aggregate([{ $match: { category: `passage${n}`, isActive: true, ...NOT_COURSE } }, { $sample: { size: 1 } }, safeProject])));
    if (picked.some(a => !a[0])) return { status: 'insufficient_data' };
    passages = picked.map(a => a[0]);
  } else {
    const [p1arr, p2arr, p3arr] = await Promise.all([
      Passage.aggregate([{ $match: { category: 'passage1', isActive: true, ...NOT_COURSE } }, { $sample: { size: 1 } }, safeProject]),
      Passage.aggregate([{ $match: { category: 'passage2', isActive: true, ...NOT_COURSE } }, { $sample: { size: 1 } }, safeProject]),
      Passage.aggregate([{ $match: { category: 'passage3', isActive: true, ...NOT_COURSE } }, { $sample: { size: 1 } }, safeProject])
    ]);
    if (!p1arr[0] || !p2arr[0] || !p3arr[0]) return { status: 'insufficient_data' };
    passages = [p1arr[0], p2arr[0], p3arr[0]];
  }

  let attempt = existingAttempt;
  if (!attempt) {
    attempt = new TestAttempt({ userId, testId, passagesUsed: passages.map(p => p._id), startTime: new Date(), mode, ...(parts ? { parts } : {}) });
    await attempt.save();
  }

  const safePassages = passages.map(p => ({
    _id: p._id, title: p.title, category: p.category, content: p.content, questionRange: p.questionRange,
    questionGroups: mapPassageGroups(p.questionGroups, safeQ),
    questions: (p.questions || []).map(safeQ)
  }));

  return { status: 'ok', attemptId: attempt._id, testName: test.name, passages: safePassages, duration: 1200 * safePassages.length, mode, parts };
}

// opts.disqualified: the proctor just voided this attempt — save the answers
// given so far (graded, so the teacher sees the score), but leave it
// 'disqualified' with no streak/badge/review side effects. One time only —
// see proctorPolicy.disqualifiedAnswerFilter.
async function submitTest(attemptId, rawAnswers, user, { disqualified = false } = {}) {
  if (!isId(attemptId)) return null;
  // { [questionNumber]: text } only. An object / array value reached the
  // String answer field and failed the grading write AFTER the claim below
  // — the attempt was left 'completed' with no score.
  const answers = {};
  if (rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers)) {
    for (const [k, v] of Object.entries(rawAnswers)) {
      const text = answerText(v);
      if (text) answers[k] = text;
    }
  }
  // Atomically claim this attempt (status: 'in-progress' -> 'completed')
  // before doing any grading work, instead of a plain findOne() followed
  // later by attempt.save() — the read-then-write gap let two concurrent
  // submit calls (a double-click, or a client-side timeout retry racing a
  // slow-but-successful first request) both pass the read, both grade
  // independently, and both save with last-write-wins, with no protection
  // against a duplicate-processed submission. {new: false} returns the
  // PRE-claim snapshot (passagesUsed/startTime, needed below) while the
  // status flip itself has already atomically happened — a racing second
  // call's own claim attempt will find status no longer 'in-progress' and
  // get null back. Mirrors listeningService.js's equivalent fix.
  const attempt = await TestAttempt.findOneAndUpdate(
    disqualified
      ? { _id: attemptId, userId: user._id, ...disqualifiedAnswerFilter() }
      // 'timeout' = the 2-hour sweep (cron/attemptTimeoutSweep) closed a row
      // still open in its tab (a phone locked mid-test, a tab left in the
      // background) — it must hand in, not 404 on every retry while the
      // local backup keeps offering the same attempt back. Once in it is
      // 'completed', so it still goes in only once; 'disqualified' stays out.
      : { _id: attemptId, userId: user._id, status: { $in: ['in-progress', 'timeout'] } },
    disqualified
      ? { status: 'disqualified', 'proctor.answersSavedAt': new Date() }
      : { status: 'completed' },
    { returnDocument: 'before' }
  );
  if (!attempt) return null;

  const passagesRaw = await Passage.find({ _id: { $in: attempt.passagesUsed } }).lean();
  const idOrder = attempt.passagesUsed.map(id => id.toString());
  const passages = idOrder.map(id => passagesRaw.find(p => p._id.toString() === id)).filter(Boolean);

  let correctCount = 0, wrongCount = 0, skippedCount = 0;
  const gradedAnswers = [];
  const groupsPerPassage = [];

  for (const passage of passages) {
    const groups = passage.questionGroups?.length
      ? passage.questionGroups
      : [{ interchangeableAnswers: false, questions: passage.questions || [] }];
    groupsPerPassage.push(groups);

    const g = gradeGroups(groups, answers);
    gradedAnswers.push(...g.gradedAnswers);
    correctCount += g.correctCount;
    wrongCount += g.wrongCount;
    skippedCount += g.skippedCount;
  }

  const endTime = new Date();
  const duration = Math.max(0, Math.floor((endTime - attempt.startTime) / 1000));
  const totalQuestions = gradedAnswers.length;
  // Partial attempt ("Chọn phần làm"): band estimated from the score scaled
  // to 40 questions.
  const partial = Array.isArray(attempt.parts) && attempt.parts.length > 0;
  const bandScore = bandScoreTable('reading', partial ? scaledCorrect(correctCount, totalQuestions) : correctCount);

  // A plain findByIdAndUpdate rather than mutating+saving the `attempt`
  // instance above — that instance is the PRE-claim snapshot returned by
  // {new: false} (status still reads 'in-progress' in memory even though
  // the DB row was already atomically flipped to 'completed'); writing
  // through it directly risks Mongoose version-check friction against the
  // update that already happened. This second write only fills in the
  // grading fields, which is safe unconditionally now — the atomic claim
  // above already guarantees only one caller ever reaches this point.
  // Snapshot the passages as-submitted so a later admin edit to the live
  // Passage doc can't retro-change this student's review. Only when the full
  // set resolved (a passage deleted mid-session → skip, review falls back to
  // a live read, same as an old attempt).
  const snapshotComplete = passages.length > 0
    && passages.length === (attempt.passagesUsed || []).length;
  const passagesSnapshot = snapshotComplete ? passages.map(p => ({
    _id: p._id, title: p.title, category: p.category, content: p.content,
    questionRange: p.questionRange, questionGroups: p.questionGroups, questions: p.questions,
  })) : undefined;

  await TestAttempt.findByIdAndUpdate(attempt._id, {
    answers: gradedAnswers, correctCount, wrongCount, skippedCount,
    totalQuestions, bandScore, endTime, duration,
    ...(passagesSnapshot ? { passagesSnapshot } : {}),
  });

  if (disqualified) {
    return { attemptId: attempt._id, bandScore, correctCount, wrongCount, skippedCount, totalQuestions, duration, disqualified: true, ...(partial ? { parts: attempt.parts } : {}) };
  }

  let bonusApplied = 0;
  let newlyUnlocked = [];
  let streak = user.learningStreak;
  if (isFlameRole(user.role)) {
    // Accuracy → 🔥 (>=50% +1, >=70% +2, >=90% +3), within the shared
    // daily cap — see streakBonusService.awardPracticeFlames.
    const accuracy = totalQuestions > 0 ? correctCount / totalQuestions : 0;
    const award = await awardPracticeFlames(user._id, `reading-test:${attempt._id}`, testBonusForAccuracy(accuracy));
    bonusApplied = award.bonusApplied;
    if (award.streak != null) streak = award.streak;
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(user._id)).newlyUnlocked;
  }

  // Mandatory Review System — must be awaited (not fire-and-forget): the
  // gate needs to be active the instant the score is returned, since the
  // frontend's very next call checks pending-review status.
  await reviewService.createReviewIfNeeded({
    userId: user._id, attemptType: 'reading', attemptId: attempt._id,
    gradedAnswers, questionTypeMap: buildQuestionTypeMap(groupsPerPassage),
  });

  return {
    attemptId: attempt._id, bandScore, correctCount, wrongCount, skippedCount,
    totalQuestions, duration, bonusApplied, streak, newlyUnlocked,
    ...(partial ? { parts: attempt.parts } : {}),
  };
}

// userId === null means "don't scope by owner" — the teacher/admin
// mock-test-monitor review deep link (see the controller's comment).
async function getAttemptReview(attemptId, userId) {
  if (!isId(attemptId)) return null;
  // Staff (userId null) can also open a voided attempt whose answers were
  // saved on disqualification.
  const status = userId ? 'completed' : { $in: ['completed', 'disqualified'] };
  const attempt = await TestAttempt.findOne({ _id: attemptId, ...(userId ? { userId } : {}), status }).populate('testId', 'name testNumber').lean();
  if (!attempt) return null;

  // Prefer the as-submitted snapshot; fall back to a live read for attempts
  // finished before passagesSnapshot existed (or where it couldn't be taken).
  let passages;
  if (Array.isArray(attempt.passagesSnapshot) && attempt.passagesSnapshot.length) {
    passages = attempt.passagesSnapshot;
  } else {
    const passagesRaw = await Passage.find({ _id: { $in: attempt.passagesUsed } }).lean();
    const idOrder = (attempt.passagesUsed || []).map(id => id.toString());
    passages = idOrder.map(id => passagesRaw.find(p => p._id.toString() === id)).filter(Boolean);
  }

  const answerMap = {};
  attempt.answers.forEach(a => { answerMap[a.questionNumber] = a; });

  const passagesWithResult = passages.map(p => ({
    _id: p._id, title: p.title, category: p.category, content: p.content, questionRange: p.questionRange,
    questionGroups: mapPassageGroups(p.questionGroups, q => reviewQ(q, answerMap)),
    questions: (p.questions || []).map(q => reviewQ(q, answerMap))
  }));

  return {
    _id: attempt._id, testName: attempt.testId?.name || '', bandScore: attempt.bandScore,
    correctCount: attempt.correctCount, wrongCount: attempt.wrongCount, skippedCount: attempt.skippedCount,
    totalQuestions: attempt.totalQuestions, duration: attempt.duration, endTime: attempt.endTime,
    passages: passagesWithResult,
    highlights: attempt.highlights || null,
    parts: attempt.parts || null,
  };
}

// Audit finding BUG-013: this used to be a bare .limit(50) with no way for
// the student (or the frontend) to tell "these are all of them" from
// "there are more, silently cut off" — the exact class of bug
// /admin/recent-attempts was already fixed for (2026-07-25). total is a
// real countDocuments() over the SAME filter, independent of how many rows
// this call actually returned, so hasMore is always accurate even past the
// cap. Return shape changed (was a bare array) — the one caller
// (reading.controller.js) is updated alongside this.
async function getHistory(userId, limit = 50) {
  const filter = { userId, status: 'completed' };
  const [history, total] = await Promise.all([
    TestAttempt.find(filter)
      .populate('testId', 'name testNumber')
      .sort({ endTime: -1 })
      .limit(limit)
      .select('-answers -passagesUsed -passagesSnapshot -highlights'),
    TestAttempt.countDocuments(filter),
  ]);
  return { history, total };
}

const RD_CARD_CATEGORIES = ['passage1', 'passage2', 'passage3'];

// The card lists are the same for every student (only doneMap is theirs).
// ONE read serves every tab — Tất cả, Passage 1–3, Đề thật — split in
// memory (each tab used to be its own ~1 MB read, and a search fetched all
// of them). Returns { all, passage1, passage2, passage3, 'actual-test' }.
async function loadPracticePassageCards() {
  // The first <img> in the passage content becomes the card's cover image.
  // Extracted inside MongoDB so the full passage text never leaves the DB.
  // Search: "vol 6 test 2" finds that test's passages — most have no source,
  // the Full đề they sit in is their only test name (titles only, ~20 KB).
  const testsOf = new Map();
  (await ReadingTest.find({ isActive: true, 'passageIds.0': { $exists: true } }).select('name passageIds')
    .collation({ locale: 'en', numericOrdering: true }).sort({ name: 1 }).lean())
    .forEach(t => (t.passageIds || []).forEach(id => {
      const k = String(id);
      if (!testsOf.has(k)) testsOf.set(k, []);
      testsOf.get(k).push(t.name);
    }));
  const passages = await Passage.aggregate([
    { $match: { isActive: true, ...NOT_COURSE, $or: [{ category: { $in: RD_CARD_CATEGORIES } }, { isActualTest: true }] } },
    { $project: {
      // Only what a card + the "Dạng câu hỏi" filter read. Whole
      // questionGroups dragged every option + explanation along (~6.5 MB for
      // 'all', over a minute before the Bài lẻ list showed).
      title: 1, category: 1, isActualTest: 1, source: 1, questionRange: 1, thumbnailUrl: 1,
      questionGroups: cardGroupsExpr(),
      legacyCount: { $size: { $ifNull: ['$questions', []] } },
      firstImg: { $regexFind: { input: { $ifNull: ['$content', ''] }, regex: '<img[^>]*\\ssrc="([^"]+)"' } },
    } },
    { $sort: { _id: 1 } },
  ]);
  const cards = passages.map(p => ({
    _id: p._id, title: p.title, category: p.category, questionRange: p.questionRange,
    isActualTest: p.isActualTest === true,
    source: p.source || '',
    testNames: testsOf.get(String(p._id)) || [],
    // an explicit cover image wins; otherwise the first image inside the passage
    thumbnail: toCardThumbnail(p.thumbnailUrl || p.firstImg?.captures?.[0] || ''),
    questionCount: (p.questionGroups || []).reduce((s, g) => s + (g.questions?.length || 0), 0) || (p.legacyCount || 0),
    // IELTS question types for the list's "Dạng câu hỏi" filter + card labels
    qtypes: questionTypesOf(p.questionGroups, 'reading'),
    questionGroups: (p.questionGroups || []).map(g => ({
      groupType: g.groupType,
      questions: (g.questions || []).map(q => ({ questionNumber: q.questionNumber, type: q.type }))
    }))
  }));
  const lists = {
    // 'all' = Bài lẻ default view: every passage from Passage 1–3, newest first.
    all: cards.filter(c => RD_CARD_CATEGORIES.includes(c.category)).reverse(),
    'actual-test': cards.filter(c => c.isActualTest),
  };
  RD_CARD_CATEGORIES.forEach(cat => { lists[cat] = cards.filter(c => c.category === cat); });
  return lists;
}

// limit > 0: only the first `limit` cards — the list's page 1, asked for
// before the whole tab; doneMap then covers those only. total = whole tab.
async function listPracticePassages(category, userId, limit = 0) {
  const allPassages = (await practiceListCache.get('cards', loadPracticePassageCards))[category] || [];
  const safePassages = limit > 0 ? allPassages.slice(0, limit) : allPassages;
  const passageIds = safePassages.map(p => p._id);
  const attemptStats = await ReadingPracticeAttempt.aggregate([
    { $match: { userId, passageId: { $in: passageIds }, ...COUNTABLE_ATTEMPT } },
    { $sort: { submittedAt: 1 } },
    { $group: { _id: '$passageId', count: { $sum: 1 }, lastScore: { $last: '$correctCount' }, lastTotal: { $last: '$totalQuestions' } } }
  ]);
  const doneMap = {};
  attemptStats.forEach(a => { doneMap[a._id.toString()] = { count: a.count, lastScore: a.lastScore, lastTotal: a.lastTotal }; });

  return { passages: safePassages, doneMap, total: allPassages.length };
}

async function getPracticePassageById(id) {
  if (!isId(id)) return null;
  // Same field-stripping as startTest()'s safeFields — this is the
  // pre-submission fetch (starting or resuming an in-progress practice
  // attempt, see reading-v2.js's startPractice()/resumePractice()), never
  // the post-submission review. Without this, the raw document (every
  // question's correctAnswer + explanation, both `required` fields) was
  // sent straight to the client before the student had answered anything
  // — visible in a DevTools Network tab or by just replaying the request.
  return Passage.findOne({ _id: id, isActive: true }).select(PRACTICE_PASSAGE_SAFE_FIELDS).lean();
}

// Reveals a practice passage's answer key (correctAnswer + explanation per
// questionNumber) — called only at the moment the student submits their
// practice attempt (reading-v2.js's _doSubmitRetry()), never on opening the
// passage. getPracticePassageById() above deliberately withholds these same
// fields; the frontend's own instant local grading (no server round-trip
// needed to show a score/explanation) still works exactly as before, it
// just fetches the key at submit-time instead of already having it in hand
// from the moment practice started — closing the "read the Network tab
// before answering" gap without changing the review UX at all.
async function getPassageAnswerKey(id) {
  if (!isId(id)) return null;
  const passage = await Passage.findOne({ _id: id, isActive: true })
    .select('questionGroups.questions.questionNumber questionGroups.questions.correctAnswer questionGroups.questions.explanation questions.questionNumber questions.correctAnswer questions.explanation')
    .lean();
  if (!passage) return null;
  // Same source of truth as grading (gradeGroups callers above) and the
  // frontend renderer: questionGroups when present, the legacy flat
  // questions[] only for passages that have no groups. Merging both let a
  // stale legacy copy override the live group key (e.g. letter keys "G"
  // against a word bank that stores words), so practice "Kiểm tra đáp án"
  // marked correct answers wrong.
  const answerKey = {};
  const questions = passage.questionGroups?.length
    ? passage.questionGroups.flatMap(g => g.questions || [])
    : (passage.questions || []);
  questions.forEach(q => {
    answerKey[q.questionNumber] = { correctAnswer: q.correctAnswer, explanation: q.explanation || '' };
  });
  return answerKey;
}

// Test Simulation mode only — a "lẻ" practice attempt is otherwise never
// persisted until /practice/save (see savePractice below), but Simulation
// needs a row to exist from the START so a strike
// (examSimulationService.recordViolation) has something to attach to, and
// so the ~20min exam-condition timer is anchored server-side rather than
// trusted from the client. Practice mode is completely untouched by this —
// it never calls this endpoint and savePractice's default insert-only path
// (no attemptId in the body) behaves exactly as it always has.
async function startPracticeSimulation(passageId, passageTitle, category, userId) {
  await examSimulationService.assertNotOnCooldown(userId);
  if (!isId(passageId)) return { status: 'not_found' };
  const passage = await Passage.findOne({ _id: passageId, isActive: true }).select('_id').lean();
  if (!passage) return { status: 'not_found' };

  const attempt = await ReadingPracticeAttempt.create({
    userId, passageId, passageTitle: shortText(passageTitle), category: shortText(category),
    status: 'in-progress', mode: 'simulation',
    startTime: new Date(), duration: examSimulationService.READING_PRACTICE_DURATION_SEC,
  });
  return { status: 'ok', attemptId: attempt._id, duration: examSimulationService.READING_PRACTICE_DURATION_SEC };
}

async function savePractice(body, userId) {
  const { passageId } = body;
  // Junk in the body (null rows, objects as answers, a text timeTaken, an
  // object title) used to throw a TypeError / CastError, and the bài lẻ
  // was lost with a 500. Keep what is usable.
  const answers = (Array.isArray(body.answers) ? body.answers : [])
    .filter(a => a && typeof a === 'object')
    .map(a => ({ questionNumber: Number(a.questionNumber), userAnswer: answerText(a.userAnswer) }))
    .filter(a => Number.isInteger(a.questionNumber));
  const secs = Math.round(Number(body.timeTaken));
  const timeTaken = Number.isFinite(secs) && secs > 0 ? Math.min(secs, 6 * 60 * 60) : 0;
  const passageTitle = shortText(body.passageTitle);
  const category = shortText(body.category);
  const clientKey = typeof body.clientKey === 'string' && body.clientKey ? body.clientKey.slice(0, 100) : null;
  // Test Simulation mode: the client holds the attemptId returned by
  // startPracticeSimulation() and passes it back here at submit time so
  // this UPDATES that same in-progress row instead of inserting a second
  // one. Practice mode never sends this field, so it's always undefined
  // there and every existing behavior below is unchanged.
  const simulationAttemptId = typeof body.attemptId === 'string' && body.attemptId ? body.attemptId : null;
  // The proctor just voided this attempt — see submitTest()'s opts.disqualified.
  const disqualified = body.disqualified === true && !!simulationAttemptId;
  if (!isId(passageId) || (simulationAttemptId && !isId(simulationAttemptId))) {
    throw new NotFoundError('Không tìm thấy bài đọc');
  }
  // Highlights made while practising (the attempt has no id to PUT them to
  // until this very call) — see attemptHighlightService.
  const cleanHl = body.highlights ? sanitizeHighlights(body.highlights) : null;
  const highlights = cleanHl && !tooLarge(cleanHl) ? cleanHl : undefined;

  // BUG-A07: /practice/save is fire-and-forget from the review screen and
  // isn't idempotent — a double fire / retry used to create duplicate rows
  // AND duplicate AttemptReview docs (which pile up against the mandatory-
  // review gate). If the client sent an idempotency key and we already have
  // a row for it, return that row and do nothing else.
  if (clientKey && !disqualified) {
    const existing = await ReadingPracticeAttempt.findOne({ userId, clientKey }).select('_id').lean();
    if (existing) return existing._id;
  }

  // Re-grade server-side against the real passage instead of trusting
  // client-supplied isCorrect/correctCount/wrongCount/skippedCount
  // (security audit finding — these feed practice-history stats a
  // teacher may review). This is the "retry practice" flow, where the
  // student already sees correct answers/explanations mid-session, so
  // re-grading here reveals nothing new — it only stops inflated
  // self-reported results. A passage that no longer exists can't be graded:
  // "not found" (the client's own counts used to be saved as-is, and the
  // raw rows with them — whatever shape they had).
  const passage = await Passage.findById(passageId).lean();
  if (!passage) throw new NotFoundError('Không tìm thấy bài đọc');
  const passageGroups = passage.questionGroups?.length
    ? passage.questionGroups
    : [{ interchangeableAnswers: false, questions: passage.questions || [] }];
  const answersMap = {};
  answers.forEach(a => { answersMap[a.questionNumber] = a.userAnswer; });
  const { gradedAnswers: finalAnswers, correctCount, wrongCount, skippedCount } = gradeGroups(passageGroups, answersMap);

  let attempt;
  if (simulationAttemptId) {
    // Atomic claim, same pattern as the full-test submitTest() above — a
    // late report from recordViolation() flipping status to 'disqualified'
    // right before this lands makes the update match nothing, so a voided
    // Simulation run can't still be submitted for a real result.
    attempt = await ReadingPracticeAttempt.findOneAndUpdate(
      disqualified
        ? { _id: simulationAttemptId, userId, ...disqualifiedAnswerFilter() }
        // 'abandoned' = the 2-hour sweep closed the placeholder of a run
        // still open in its tab — it hands in instead of a 409.
        : { _id: simulationAttemptId, userId, status: { $in: ['in-progress', 'abandoned'] }, mode: 'simulation' },
      {
        answers: finalAnswers, totalQuestions: finalAnswers.length, correctCount,
        wrongCount, skippedCount, timeTaken,
        submittedAt: new Date(),
        ...(disqualified
          ? { status: 'disqualified', 'proctor.answersSavedAt': new Date() }
          : { status: 'completed' }),
        ...(highlights ? { highlights } : {}),
      },
      { returnDocument: 'after' }
    );
    if (!attempt) return null; // disqualified (or a duplicate submit) — nothing to save
    if (disqualified) return attempt._id; // voided — no review
  } else {
    try {
      attempt = await ReadingPracticeAttempt.create({
        userId, passageId, passageTitle, category,
        answers: finalAnswers, totalQuestions: finalAnswers.length, correctCount,
        wrongCount, skippedCount, timeTaken,
        submittedAt: new Date(),
        ...(highlights ? { highlights } : {}),
        ...(clientKey ? { clientKey } : {}),
      });
    } catch (err) {
      // Lost a race against a concurrent identical submit — the (userId,
      // clientKey) unique index rejected the second insert. Return the winner,
      // don't create a second review.
      if (err.code === 11000 && clientKey) {
        const winner = await ReadingPracticeAttempt.findOne({ userId, clientKey }).select('_id').lean();
        if (winner) return winner._id;
      }
      throw err;
    }
  }

  await reviewService.createReviewIfNeeded({
    userId, attemptType: 'reading-practice', attemptId: attempt._id,
    gradedAnswers: finalAnswers, questionTypeMap: buildQuestionTypeMap([passageGroups]),
  });

  // Bài lẻ earns 🔥 on the same tiers as a full test (once per passage per
  // day, topped up on a better redo) — always from the server's grading.
  await awardPracticeFlames(userId, `reading-practice:${passageId}`,
    finalAnswers.length ? testBonusForAccuracy(correctCount / finalAnswers.length) : 0);
  return attempt._id;
}

// BUG-A06: was a bare .limit(50) returning a plain array — no way for the
// caller to tell "that's all of them" from "silently cut off at 50", the
// exact gap getHistory() (full tests) was already fixed for (BUG-013).
// `total` is a real countDocuments() over the same filter, so `hasMore`
// stays accurate no matter the cap. Shape changed (was a bare array) — the
// one caller (reading.controller.js) is updated alongside this.
async function getPracticeHistory(userId, limit = 50) {
  const filter = { userId, ...REAL_ATTEMPT };
  const [attempts, total] = await Promise.all([
    ReadingPracticeAttempt.find(filter).select('-answers -highlights').sort({ submittedAt: -1 }).limit(limit).lean(),
    ReadingPracticeAttempt.countDocuments(filter),
  ]);
  return { attempts, total };
}

// Ownership-scoped ({ _id, userId }) — a user only ever sees their own
// attempts. The response deliberately withholds the answer key: the raw
// `passage` doc (correctAnswer + explanation per question) and the
// `correctAnswer` frozen onto each `attempt.answers` row. Without this a
// user could keep pulling full answer keys for passages they practised
// long after their premium/trial access lapsed (P1 regression finding).
// The review UI re-fetches the key from GET /practice/answer-key/:id,
// which is itself requirePremium-gated.
async function getPracticeHistoryDetail(attemptId, userId) {
  if (!isId(attemptId)) return null;
  // userId null = staff (admin "Lịch sử làm bài" → Xem bài) — any student's attempt.
  const attempt = await ReadingPracticeAttempt.findOne({ _id: attemptId, ...(userId ? { userId } : {}) }).lean();
  if (!attempt) return null;
  const passage = await Passage.findById(attempt.passageId).select(PRACTICE_PASSAGE_SAFE_FIELDS).lean();
  // No content snapshot for Bài lẻ practice attempts (unlike TestAttempt's
  // passagesSnapshot) — if the passage was permanently deleted since this
  // attempt, the review can never render again. Auto-resolve any pending
  // mandatory review pointing at it so a student doesn't stay stuck behind
  // an unloadable "Tiếp tục Review" forever (see reviewService.resolveOrphanedReview).
  if (!passage) await reviewService.resolveOrphanedReview('reading-practice', attemptId);
  return { attempt: stripAnswerKeyFromAttempt(attempt), passage };
}

// Same field-stripping as getPracticePassageById() above (security audit
// finding BUG-001) — this route used to return the raw document, correctAnswer
// + explanation included, before the student had answered anything.
// $project (not .select(), since this is an aggregation pipeline) excludes
// the same four paths.
async function getRandomPracticePassage(category) {
  const arr = await Passage.aggregate([
    { $match: { category, isActive: true, ...NOT_COURSE } },
    { $sample: { size: 1 } },
    { $project: {
      'questionGroups.questions.correctAnswer': 0,
      'questionGroups.questions.explanation': 0,
      'questions.correctAnswer': 0,
      'questions.explanation': 0
    } }
  ]);
  return arr[0] || null;
}

// ── Admin – Attempts history / stats ─────────────────────────────────────
// Mirrors listeningService's listAdminAttempts/getAdminAttemptsStats — the
// generic /admin/history and /admin/recent-attempts (routes/admin/stats.js)
// already surface individual Reading attempts, but neither does per-test
// aggregation (attempt count/avg band per bộ đề) or a top-students
// leaderboard, which is what a dedicated Reading analytics page needs.
async function listAdminAttempts({ testId, userId, page = 1, limit = 50 }) {
  // ?page=abc / a malformed id reached Mongo as NaN / a CastError → 500.
  if ((testId && !isId(testId)) || (userId && !isId(userId))) return { attempts: [], total: 0 };
  const pg = Math.max(parseInt(page, 10) || 1, 1);
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const filter = { status: 'completed' };
  if (testId) filter.testId = testId;
  if (userId) filter.userId = userId;
  const [attempts, total] = await Promise.all([
    TestAttempt.find(filter)
      .populate('userId', 'firstName lastName username email')
      .populate('testId', 'name testNumber')
      .sort({ endTime: -1 })
      .skip((pg - 1) * lim)
      .limit(lim)
      .select('-answers -passagesUsed -passagesSnapshot -highlights'),
    TestAttempt.countDocuments(filter)
  ]);
  return { attempts, total };
}

async function getAdminAttemptsStats(testId) {
  // Whole-test runs only: a "Chọn phần làm" run (parts) has 13–27 questions
  // and a band scaled up from them, which dragged "Đúng TB / 40 câu" down
  // and mixed estimated bands into the averages. Those runs still show in
  // the attempts list below the stats (labelled with their passages).
  const match = {
    status: 'completed', parts: { $exists: false },
    ...(testId && mongoose.isValidObjectId(testId) ? { testId: new mongoose.Types.ObjectId(testId) } : {}),
  };
  const [overview, byTest, topStudents] = await Promise.all([
    TestAttempt.aggregate([
      { $match: match },
      { $group: { _id: null, totalAttempts: { $sum: 1 }, avgBand: { $avg: '$bandScore' }, avgCorrect: { $avg: '$correctCount' }, maxBand: { $max: '$bandScore' }, minBand: { $min: '$bandScore' } } }
    ]),
    TestAttempt.aggregate([
      { $match: match },
      { $group: { _id: '$testId', totalAttempts: { $sum: 1 }, avgBand: { $avg: '$bandScore' }, avgCorrect: { $avg: '$correctCount' } } },
      { $sort: { totalAttempts: -1 } },
      { $limit: 20 },
      { $lookup: { from: 'readingtests', localField: '_id', foreignField: '_id', as: 'test' } },
      { $unwind: { path: '$test', preserveNullAndEmptyArrays: true } },
      { $project: { totalAttempts: 1, avgBand: 1, avgCorrect: 1, testName: { $ifNull: ['$test.name', 'Đã xóa'] } } }
    ]),
    TestAttempt.aggregate([
      { $match: match },
      { $group: { _id: '$userId', bestBand: { $max: '$bandScore' }, avgBand: { $avg: '$bandScore' }, attempts: { $sum: 1 } } },
      { $sort: { bestBand: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: '$user' },
      { $project: { bestBand: 1, avgBand: 1, attempts: 1, 'user.firstName': 1, 'user.lastName': 1, 'user.username': 1, 'user.email': 1 } }
    ])
  ]);
  return {
    overview: overview[0] || { totalAttempts: 0, avgBand: 0, avgCorrect: 0, maxBand: 0, minBand: 0 },
    byTest,
    topStudents
  };
}

module.exports = {
  listTestsForUser, startTest, submitTest, getAttemptReview, getHistory,
  listPracticePassages, warmListCaches, getPracticePassageById, getPassageAnswerKey, savePractice,
  startPracticeSimulation,
  getPracticeHistory, getPracticeHistoryDetail, getRandomPracticePassage,
  listAdminAttempts, getAdminAttemptsStats,
  // Exported for entranceTestService.js, which grades a single Passage's
  // questionGroups against a plain answersMap the exact same way a normal
  // Reading attempt does — no reason to re-implement this logic a third time.
  gradeGroups,
};
