'use strict';
// Extracted from backend/routes/admin.js — Stats, db-status, history, recent-attempts, listening-history sections.

const express = require('express');
const mongoose = require('mongoose');
const auth    = require('../../middleware/auth');
const { teacherOnly, adminOnly } = require('./_shared');
const { REAL_ATTEMPT } = require('../../services/attemptVisibility');

const TestAttempt     = require('../../models/TestAttempt');
const ReadingPracticeAttempt = require('../../models/ReadingPracticeAttempt');
const ListeningAttempt = require('../../models/ListeningAttempt');
const ListeningPracticeAttempt = require('../../models/ListeningPracticeAttempt');
const WritingAttempt  = require('../../models/WritingAttempt');
const WritingPracticeAttempt = require('../../models/WritingPracticeAttempt');
const Task1Attempt    = require('../../models/Task1Attempt');
const Task2Attempt    = require('../../models/Task2Attempt');
const SpeakingAttempt = require('../../models/SpeakingAttempt');
const Task2TemplateAttempt      = require('../../models/Task2TemplateAttempt');
const EssentialGrammarAttemptLog = require('../../models/EssentialGrammarAttemptLog');
const VocabularyLessonAttemptLog = require('../../models/VocabularyLessonAttemptLog');
const DictationAttempt = require('../../models/DictationAttempt');
const ShadowingAttempt = require('../../models/ShadowingAttempt');
const GapFillAttempt = require('../../models/GapFillAttempt');
const AdvSentenceAttempt = require('../../models/AdvSentenceAttempt');
const WT1Submission    = require('../../models/WT1Submission');
const WT1Exercise      = require('../../models/WT1Exercise');
const vocabBattleHistory = require('../../services/vocabBattleHistory');
const User            = require('../../models/User');
const Passage         = require('../../models/Passage');
const VocabUnit        = require('../../models/VocabUnit');
const PageVisit        = require('../../models/PageVisit');
const ReadingTest      = require('../../models/ReadingTest');
const ListeningTest    = require('../../models/ListeningTest');
const ListeningSection = require('../../models/ListeningSection');
const WritingExam      = require('../../models/WritingExam');
const SpeakingQuestion = require('../../models/SpeakingQuestion');
const { getVNDay }     = require('../../utils/streak');
const { dailyActivity } = require('../../services/adminActivityService');

const router = express.Router();

// ══════════════════════════════════════════════════
// THỐNG KÊ
// ══════════════════════════════════════════════════

router.get('/stats', auth, teacherOnly, async (req, res) => {
  try {
    const [
      totalStudents,
      totalTeachers,
      bannedUsers,
      readingFullCount,
      readingPracticeCount,
      listeningFullCount,
      listeningPracticeCount,
      writingFullCount,
      writingPracticeCount,
      task1Count,
      task2Count,
      avgBandReading,
      avgBandListening,
      newUsersThisWeek,
      passageCount,
      vocabUnitCount
    ] = await Promise.all([
      User.countDocuments({ role: 'student' }),
      User.countDocuments({ role: { $in: ['teacher', 'admin'] } }),
      User.countDocuments({ isBanned: true }),
      TestAttempt.countDocuments({ status: 'completed' }),
      ReadingPracticeAttempt.countDocuments(REAL_ATTEMPT),
      ListeningAttempt.countDocuments({ status: 'completed' }),
      ListeningPracticeAttempt.countDocuments(REAL_ATTEMPT),
      WritingAttempt.countDocuments(REAL_ATTEMPT),
      WritingPracticeAttempt.countDocuments(),
      Task1Attempt.countDocuments(),
      Task2Attempt.countDocuments(),
      TestAttempt.aggregate([
        { $match: { status: 'completed' } },
        { $group: { _id: null, avg: { $avg: '$bandScore' } } }
      ]),
      ListeningAttempt.aggregate([
        { $match: { status: 'completed' } },
        { $group: { _id: null, avg: { $avg: '$bandScore' } } }
      ]),
      User.countDocuments({ role: 'student', createdAt: { $gte: new Date(Date.now() - 7*24*60*60*1000) } }),
      Passage.countDocuments({ isActive: true }),
      VocabUnit.countDocuments({ isActive: true })
    ]);

    res.json({
      success: true,
      stats: {
        totalStudents,
        totalTeachers,
        bannedUsers,
        newUsersThisWeek,
        totalReadingAttempts:   readingFullCount + readingPracticeCount,
        readingFullCount,
        readingPracticeCount,
        totalListeningAttempts: listeningFullCount + listeningPracticeCount,
        listeningFullCount,
        listeningPracticeCount,
        totalWritingAttempts:   writingFullCount + writingPracticeCount + task1Count + task2Count,
        writingFullCount,
        writingPracticeCount:   writingPracticeCount + task1Count + task2Count,
        avgReadingBand:   avgBandReading[0]?.avg?.toFixed(1)  || '0.0',
        avgListeningBand: avgBandListening[0]?.avg?.toFixed(1) || '0.0',
        passageCount,
        vocabUnitCount
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/stats/visits – lượt truy cập theo ngày (dashboard traffic chart)
router.get('/stats/visits', auth, teacherOnly, async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days) || 30, 1), 90);
    const DAY_MS = 24 * 60 * 60 * 1000;
    const today = getVNDay(new Date());
    const start = new Date(today.getTime() - (days - 1) * DAY_MS);

    const rows = await PageVisit.find({ date: { $gte: start } }).select('date count').lean();
    const countByDay = {};
    rows.forEach(r => { countByDay[r.date.toISOString().slice(0, 10)] = r.count; });

    // Always return one point per day in range (0 for days with no visits),
    // so the chart doesn't silently skip gaps.
    const visits = [];
    for (let i = 0; i < days; i++) {
      const key = new Date(start.getTime() + i * DAY_MS).toISOString().slice(0, 10);
      visits.push({ date: key, count: countByDay[key] || 0 });
    }

    res.json({ success: true, visits });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/stats/overview – Dashboard KPIs + 14-day activity series.
// Site-wide (not per-caller) and ~20 aggregations, so it's memoized for 60s:
// every open admin tab polls the Dashboard once a minute.
let overviewCache = { at: 0, data: null };
router.get('/stats/overview', auth, teacherOnly, async (req, res) => {
  try {
    if (process.env.NODE_ENV !== 'test' && overviewCache.data && Date.now() - overviewCache.at < 60_000) {
      return res.json({ success: true, overview: overviewCache.data, cached: true });
    }
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const DAYS = 14;
    const student = { role: 'student' };
    const [
      totalStudents, active24h, active7d, newThisWeek, newLastWeek, premiumActive,
      activity, signupRows,
      readingTests, listeningTests, listeningSections, writingExams, speakingQuestions,
    ] = await Promise.all([
      User.countDocuments(student),
      User.countDocuments({ ...student, lastSeen: { $gte: new Date(now - DAY) } }),
      User.countDocuments({ ...student, lastSeen: { $gte: new Date(now - 7 * DAY) } }),
      User.countDocuments({ ...student, createdAt: { $gte: new Date(now - 7 * DAY) } }),
      User.countDocuments({ ...student, createdAt: { $gte: new Date(now - 14 * DAY), $lt: new Date(now - 7 * DAY) } }),
      User.countDocuments({ ...student, plan: 'premium', $or: [{ planExpiresAt: null }, { planExpiresAt: { $gt: new Date(now) } }] }),
      dailyActivity(DAYS),
      User.aggregate([
        { $match: { ...student, createdAt: { $gte: new Date(now - DAYS * DAY) } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'Asia/Ho_Chi_Minh' } }, n: { $sum: 1 } } },
      ]),
      ReadingTest.countDocuments({ isActive: { $ne: false } }).catch(() => 0),
      ListeningTest.countDocuments({ isActive: { $ne: false } }).catch(() => 0),
      ListeningSection.countDocuments({ isActive: { $ne: false } }).catch(() => 0),
      WritingExam.countDocuments({ isActive: { $ne: false } }).catch(() => 0),
      SpeakingQuestion.countDocuments({ isActive: { $ne: false } }).catch(() => 0),
    ]);
    const signups = {};
    signupRows.forEach(r => { signups[r._id] = r.n; });
    const data = {
      totalStudents, active24h, active7d, newThisWeek, newLastWeek, premiumActive,
      daily: activity.map(d => ({ ...d, signups: signups[d.date] || 0 })),
      content: { readingTests, listeningTests, listeningSections, writingExams, speakingQuestions },
      generatedAt: new Date().toISOString(),
    };
    overviewCache = { at: Date.now(), data };
    res.json({ success: true, overview: data });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/db-status – MongoDB storage stats (Atlas M0: 512 MB limit)
router.get('/db-status', auth, adminOnly, async (req, res) => {
  try {
    const raw = await mongoose.connection.db.command({ dbStats: 1, scale: 1 });
    const FREE_LIMIT = 512 * 1024 * 1024;
    const used = (raw.storageSize || 0) + (raw.indexSize || 0);
    res.json({
      success: true,
      db: {
        usedBytes:   used,
        limitBytes:  FREE_LIMIT,
        usedMB:      +(used / 1024 / 1024).toFixed(2),
        limitMB:     512,
        usedPct:     +(used / FREE_LIMIT * 100).toFixed(1),
        dataSize:    raw.dataSize    || 0,
        storageSize: raw.storageSize || 0,
        indexSize:   raw.indexSize   || 0,
        collections: raw.collections || 0,
        objects:     raw.objects     || 0,
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/history – lịch sử Reading
router.get('/history', auth, teacherOnly, async (req, res) => {
  try {
    const history = await TestAttempt.find({ status: 'completed' })
      .populate('userId', 'username firstName lastName')
      .populate('testId', 'name testNumber')
      .sort({ endTime: -1 })
      .limit(50)
      .select('-answers -passagesUsed')
      .lean();

    const normalized = history.map(h => {
      if (h.userId && typeof h.userId === 'object') {
        const u = h.userId;
        const first = (u.firstName || '').trim();
        const last  = (u.lastName  || '').trim();
        h.userId = { ...u, displayName: (first ? (last ? `${first} ${last}` : first) : '') || u.username || '–' };
      }
      return h;
    });

    res.json({ success: true, history: normalized });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/recent-attempts – tất cả bài nộp gần nhất (Reading + Listening +
// Writing + Speaking + Task1/Task2 + Task2 Templates + Essential Grammar + Vocabulary Lessons +
// Dictation + WT1-stack courses [Task 1/Task 2/Speaking/Noun Phrase course exercises])
// Fans out across 14 heterogeneous attempt collections (no single-collection
// union to page against), so this can't do textbook skip/limit pagination —
// each collection is queried for its own top-LIMIT rows, merged, sorted,
// then capped again in JS. What THIS fixes (StudentHistory.jsx admin-panel
// audit finding, 2026-07-25): the header used to show `filtered.length`
// (rows that happened to survive the cap) as if it were a true total, and
// once real attempt volume exceeded the cap, older rows just silently
// vanished with no indication anything was missing. Now `total` below is a
// real countDocuments() sum across all 9 collections (cheap — no document
// bodies fetched), and the frontend shows an explicit "loaded N of total"
// state with a "load more" action instead of a silently-wrong number.
//
// Optional ?userId= filter (added for StudentDetail.jsx's "Lịch sử làm bài"
// tab, audit finding #4) scopes every collection to one student instead of
// the site-wide feed — same handler, same merge/sort logic, just an extra
// $match clause per collection. WritingPracticeAttempt keys its owning
// field `studentId`, not `userId` — every other collection uses `userId`.
//
// ?skill=<row skill key> (2026-09-25) queries ONLY the matching collection
// instead of all 16 then discarding rows client-side, and ?noTotal=1 skips
// the 16 countDocuments() — the Dashboard's 10-row widget polls this every
// minute and never shows the total.
const WT1_SKILL_PREFIX = { 'wt1-t1': /^T1-/, 'wt1-t2': /^T2-/, 'wt1-speaking': /^SPK-/, 'wt1-noun-phrase': /^NP-/ };
router.get('/recent-attempts', auth, teacherOnly, async (req, res) => {
  try {
    const LIMIT = Math.min(parseInt(req.query.limit) || 80, 2000);
    const uid = req.query.userId || null;
    if (uid && !mongoose.isValidObjectId(uid)) {
      return res.status(400).json({ success: false, message: 'userId không hợp lệ' });
    }
    const skill = typeof req.query.skill === 'string' ? req.query.skill : '';
    const noTotal = req.query.noTotal === '1' || req.query.noTotal === 'true';
    const want = (key) => !skill || key === skill || (key === 'wt1' && skill.startsWith('wt1'));
    const wt1Prefix = WT1_SKILL_PREFIX[skill];
    const wt1Match = { status: { $ne: 'draft' }, ...(uid && { userId: uid }), ...(wt1Prefix && { lessonCode: wt1Prefix }) };
    const count = (key, fn) => (noTotal || !want(key) ? Promise.resolve(0) : fn());
    const rowsOf = (key, fn) => (want(key) ? fn() : Promise.resolve([]));
    // Task1Attempt stores one raw doc PER QUESTION, not per session (see the
    // grouping comment further down) — countDocuments() here used to count
    // those raw rows directly into `total`, wildly overstating it relative
    // to the per-session rows actually ever returned/displayed. hasMore =
    // all.length < total (StudentHistory.jsx) then never became false for
    // any student with real Task1 practice history: "Tải thêm" stayed
    // clickable forever past the true end of their data. Count distinct
    // sessions instead, using the exact same grouping key (sessionId, or an
    // hour-bucket fallback for older docs saved before sessionId existed)
    // as the row-building code below.
    async function countTask1Sessions() {
      const match = uid ? { userId: new mongoose.Types.ObjectId(uid) } : {};
      const result = await Task1Attempt.aggregate([
        { $match: match },
        { $group: { _id: {
          userId: '$userId',
          sessKey: { $ifNull: ['$sessionId', { $dateToString: { format: '%Y-%m-%dT%H', date: '$createdAt' } }] }
        } } },
        { $count: 'total' }
      ]).catch(() => []);
      return result[0]?.total || 0;
    }
    // Test Simulation mode voids a run by flipping status to 'disqualified'
    // instead of 'completed' (see examSimulationService.recordViolation) —
    // filtering to only 'completed' here silently hid every disqualified
    // Reading/Listening full-test run from the admin feed, so a teacher had
    // no way to see that a run happened at all, let alone that it was voided
    // for proctoring violations. Both terminal states now count/show.
    // The practice + Writing collections use REAL_ATTEMPT instead: their
    // Simulation placeholders (in-progress/abandoned/cancelled) showed up as
    // 0/0, 0m00s rows for every test a student merely opened.
    const READING_LISTENING_VISIBLE_STATUSES = ['completed', 'disqualified'];
    const counts = await Promise.all([
      count('reading', () => TestAttempt.countDocuments({ status: { $in: READING_LISTENING_VISIBLE_STATUSES }, ...(uid && { userId: uid }) })),
      count('listening', () => ListeningAttempt.countDocuments({ status: { $in: READING_LISTENING_VISIBLE_STATUSES }, ...(uid && { userId: uid }) }).catch(() => 0)),
      count('writing', () => WritingAttempt.countDocuments({ ...REAL_ATTEMPT, ...(uid && { userId: uid }) }).catch(() => 0)),
      count('listening-practice', () => ListeningPracticeAttempt.countDocuments({ ...REAL_ATTEMPT, ...(uid && { userId: uid }) }).catch(() => 0)),
      count('reading-practice', () => ReadingPracticeAttempt.countDocuments({ ...REAL_ATTEMPT, ...(uid && { userId: uid }) }).catch(() => 0)),
      count('writing-practice', () => WritingPracticeAttempt.countDocuments({ ...(uid && { studentId: uid }) }).catch(() => 0)),
      count('task1-practice', () => countTask1Sessions()),
      count('task2-practice', () => Task2Attempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('speaking', () => SpeakingAttempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('task2-template', () => Task2TemplateAttempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('essential-grammar', () => EssentialGrammarAttemptLog.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('vocabulary-lesson', () => VocabularyLessonAttemptLog.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('dictation', () => DictationAttempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('shadowing', () => ShadowingAttempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      // 'draft' = a multi-item speaking_response attempt still mid-recording
      // (see wt1Service.recordSpeakingItem) — never a real attempt yet.
      count('wt1', () => WT1Submission.countDocuments(wt1Match).catch(() => 0)),
      count('listening-gapfill', () => GapFillAttempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      count('adv-sentence', () => AdvSentenceAttempt.countDocuments({ ...(uid && { userId: uid }) }).catch(() => 0)),
      // ⚔️ Đấu trường từ vựng: one row per student per room played (services/vocabBattleHistory.js)
      count('vocab-battle', () => vocabBattleHistory.count(uid).catch(() => 0)),
    ]);
    const total = counts.reduce((a, b) => a + b, 0);
    function normUser(u) {
      if (!u || typeof u !== 'object') return { displayName: '–' };
      const first = (u.firstName || '').trim();
      const last  = (u.lastName  || '').trim();
      return { ...u, displayName: (first ? (last ? `${first} ${last}` : first) : '') || u.username || '–' };
    }

    const [reading, listening, writing, listeningPractice, readingPractice,
           wpAttempts, task1Attempts, task2Attempts, speakingAttempts,
           task2TemplateAttempts, grammarAttempts, vocabLessonAttempts, dictationAttempts,
           wt1Submissions, gapFillAttempts, advSentenceAttempts, shadowingAttempts, battleRows] = await Promise.all([
      rowsOf('reading', () => TestAttempt.find({ status: { $in: READING_LISTENING_VISIBLE_STATUSES }, ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .populate('testId', 'name testNumber')
        .sort({ endTime: -1 }).limit(LIMIT)
        // inclusion list: passagesSnapshot alone is ~30KB a row
        .select('userId testId endTime createdAt bandScore correctCount totalQuestions duration mode proctor.violationCount proctor.violated proctor.events proctor.shots status').lean()),
      rowsOf('listening', () => ListeningAttempt.find({ status: { $in: READING_LISTENING_VISIBLE_STATUSES }, ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        // sectionsSnapshot alone is ~30KB a row
        .select('userId testName submittedAt createdAt bandScore correctCount totalQuestions timeTaken mode proctor.violationCount proctor.violated proctor.events proctor.shots status').lean()
        .catch(() => [])),
      rowsOf('writing', () => WritingAttempt.find({ ...REAL_ATTEMPT, ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        // grading + aiGrading are ~35KB a row — only the band is shown
        .select('userId examName testName submittedAt createdAt grading.overallBand timeTaken mode proctor.violationCount proctor.violated proctor.events proctor.shots status').lean()
        .catch(() => [])),
      rowsOf('listening-practice', () => ListeningPracticeAttempt.find({ ...REAL_ATTEMPT, ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        .select('userId sectionTitle partNumber submittedAt createdAt correctCount totalQuestions timeTaken mode proctor.violationCount proctor.violated proctor.events proctor.shots status').lean()
        .catch(() => [])),
      rowsOf('reading-practice', () => ReadingPracticeAttempt.find({ ...REAL_ATTEMPT, ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        .select('userId passageTitle category submittedAt createdAt correctCount totalQuestions timeTaken mode proctor.violationCount proctor.violated proctor.events proctor.shots status').lean()
        .catch(() => [])),
      rowsOf('writing-practice', () => WritingPracticeAttempt.find({ ...(uid && { studentId: uid }) })
        .populate('studentId', 'username firstName lastName')
        .sort({ createdAt: -1 }).limit(LIMIT)
        .lean()
        .catch(() => [])),
      // Task1Attempt stores ONE row per individual question (saveBatch()
      // insertMany's the whole practice session's questions as separate
      // docs), unlike every sibling collection here which is already
      // one-doc-per-session — so LIMIT raw docs here is only a handful of
      // real sessions. Fetch a much larger raw window; grouped down to
      // LIMIT sessions below, same ratio the student's own history view
      // uses (task1-practice.html's renderHistory(): 200 raw -> 40 shown).
      rowsOf('task1-practice', () => Task1Attempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ createdAt: -1 }).limit(Math.min(LIMIT * 15, 3000))
        .select('-userAnswer -feedback').lean()
        .catch(() => [])),
      rowsOf('task2-practice', () => Task2Attempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ completedAt: -1 }).limit(LIMIT)
        .select('-questionsAttempted').lean()
        .catch(() => [])),
      rowsOf('speaking', () => SpeakingAttempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ createdAt: -1 }).limit(LIMIT)
        // aiFeedback is ~10KB a row — only the band + no-answer flag are shown
        .select('userId topic part createdAt status duration aiFeedback.overallBand aiFeedback.noGenuineAnswer').lean()
        .catch(() => [])),
      rowsOf('task2-template', () => Task2TemplateAttempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ createdAt: -1 }).limit(LIMIT)
        .lean()
        .catch(() => [])),
      rowsOf('essential-grammar', () => EssentialGrammarAttemptLog.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .populate('lessonId', 'title')
        .sort({ createdAt: -1 }).limit(LIMIT)
        .select('-wrongQuestions').lean()
        .catch(() => [])),
      rowsOf('vocabulary-lesson', () => VocabularyLessonAttemptLog.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .populate('lessonId', 'title')
        .sort({ createdAt: -1 }).limit(LIMIT)
        .select('-wrongWords').lean()
        .catch(() => [])),
      rowsOf('dictation', () => DictationAttempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        .select('-answers').lean()
        .catch(() => [])),
      // Every WT1-stack course (Task 1 Writing, Task 2 Writing, Speaking
      // course, Noun Phrase course) shares this one collection — exerciseCode
      // is a string code (not a $ref), so there's no populate; titles are
      // resolved below via a separate WT1Exercise lookup instead.
      rowsOf('wt1', () => WT1Submission.find(wt1Match)
        .populate('userId', 'username firstName lastName')
        .sort({ createdAt: -1 }).limit(LIMIT)
        .select('-answers -responses').lean()
        .catch(() => [])),
      rowsOf('listening-gapfill', () => GapFillAttempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        .select('-answers').lean()
        .catch(() => [])),
      rowsOf('adv-sentence', () => AdvSentenceAttempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ completedAt: -1 }).limit(LIMIT)
        .select('-sentencesAttempted').lean()
        .catch(() => [])),
      rowsOf('shadowing', () => ShadowingAttempt.find({ ...(uid && { userId: uid }) })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 }).limit(LIMIT)
        .select('userId lessonTitle mode accuracy totalSegments submittedAt createdAt answers.segmentIndex').lean()
        .catch(() => [])),
      rowsOf('vocab-battle', () => vocabBattleHistory.rows({ uid, limit: LIMIT }).catch(() => [])),
    ]);

    const wt1ExerciseTitles = {};
    if (wt1Submissions.length) {
      const codes = [...new Set(wt1Submissions.map(s => s.exerciseCode).filter(Boolean))];
      const exs = await WT1Exercise.find({ code: { $in: codes } }).select('code title').lean().catch(() => []);
      exs.forEach(e => { wt1ExerciseTitles[e.code] = e.title; });
    }

    // Group Task1Attempt's flat per-question docs into per-session rows —
    // same grouping the student's own history view already does client-side
    // (task1-practice.html's renderHistory(): group by sessionId, fallback
    // to an hour bucket for older docs saved before sessionId existed).
    // Grouped by userId too since, unlike that student-only view, this
    // endpoint can span every student — sessionId (a client Date.now()
    // string) is not guaranteed unique across different students.
    const TPL_MODE_LABELS = { cloze: 'Cloze', translation: 'Dịch câu', chunks: 'Chunks', build: 'Build', dictation: 'Dictation' };
    // The WT1-stack shares one collection across 4 different courses (Task 1,
    // Task 2, Speaking, Noun Phrase) — lessonCode's prefix is the only thing
    // that tells them apart (WT1Lesson.code / WT1Module.code follow this same
    // T1-/T2-/SPK-/NP- convention; see WT1Module seed data). Without this,
    // every course showed the same generic "Khoá học (T1/T2)" badge, so a
    // Speaking-course row looked like it belonged to Task 1/2 (BUG report:
    // dashboard mislabelled Speaking submissions as "Khoá học (T1/T2)").
    const WT1_PREFIX_SKILL = [['SPK-', 'wt1-speaking'], ['NP-', 'wt1-noun-phrase'], ['T2-', 'wt1-t2'], ['T1-', 'wt1-t1']];
    const wt1SkillFromLessonCode = (code) => {
      const found = WT1_PREFIX_SKILL.find(([prefix]) => String(code || '').startsWith(prefix));
      return found ? found[1] : 'wt1-course';
    };
    const TASK1_SKILL_LABELS = {
      noun_phrase: 'Noun Phrase', data_description: 'Mô tả Data',
      comparison: 'So sánh', trend_language: 'Xu hướng',
      paraphrase: 'Paraphrase', overview: 'Overview', introduction: 'Introduction'
    };
    const task1Sessions = {};
    for (const h of task1Attempts) {
      const uidKey = h.userId?._id ? String(h.userId._id) : String(h.userId || '');
      const sessKey = uidKey + '::' + (h.sessionId || new Date(h.createdAt).toISOString().slice(0, 13));
      if (!task1Sessions[sessKey]) task1Sessions[sessKey] = { _id: h._id, userId: h.userId, date: h.createdAt, attempts: [] };
      task1Sessions[sessKey].attempts.push(h);
      if (new Date(h.createdAt) > new Date(task1Sessions[sessKey].date)) task1Sessions[sessKey].date = h.createdAt;
    }
    const task1SessionRows = Object.values(task1Sessions)
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, LIMIT)
      .map(s => {
        const correctCount = s.attempts.filter(a => a.isCorrect).length;
        const skillLabels = [...new Set(s.attempts.map(a => TASK1_SKILL_LABELS[a.skillType] || a.skillType).filter(Boolean))];
        return {
          _id: s._id, skill: 'task1-practice',
          testName: skillLabels.slice(0, 3).join(', ') || 'Task 1',
          testMeta: skillLabels.length > 3 ? `+${skillLabels.length - 3} loại khác` : '',
          userId: normUser(s.userId),
          date: s.date,
          bandScore: null,
          correctCount,
          totalQuestions: s.attempts.length,
          duration: null
        };
      });

    // Test Simulation mode (Reading/Listening/Writing, full test + "lẻ"
    // practice — see backend/services/examSimulationService.js) writes
    // mode:'simulation' + a proctor{violationCount,violated} sub-doc onto
    // these 5 collections, same shape as MockTestAttempt's own `proctor`.
    // The .select() calls above only exclude answer bodies, so mode/proctor
    // were already coming back from Mongo — they just weren't being copied
    // into the row objects the frontend actually renders, so a teacher had
    // no way to see a "gậy" (violation) count or even that a run was a
    // monitored Simulation rather than ordinary practice. Mirrors
    // MockTests.jsx's `r.proctor.violationCount` / `r.proctor.violated`.
    function simFields(h) {
      const sim = h.mode === 'simulation';
      return {
        mode: sim ? 'simulation' : 'practice',
        violationCount: h.proctor?.violationCount || 0,
        violated: !!h.proctor?.violated,
        disqualified: h.status === 'disqualified',
        // Strike log + screenshots of the shared screen (proctorShotService)
        // for the row's "📷 N ảnh" viewer — Simulation rows only.
        ...(sim && {
          proctorEvents: (h.proctor?.events || []).slice(-20).map(e => ({ type: e.type, capture: e.capture, at: e.at })),
          shots: (h.proctor?.shots || []).map(s => ({ url: s.url, type: s.type, at: s.at })),
        }),
      };
    }
    const rows = [
      ...reading.map(h => ({
        _id: h._id, skill: 'reading',
        testName: h.testId?.name || `Test #${h.testId?.testNumber || ''}`,
        userId: normUser(h.userId),
        date: h.endTime || h.createdAt,
        bandScore: h.bandScore,
        correctCount: h.correctCount,
        totalQuestions: h.totalQuestions,
        duration: h.duration,
        ...simFields(h)
      })),
      ...listening.map(h => ({
        _id: h._id, skill: 'listening',
        testName: h.testName || '–',
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: h.bandScore,
        correctCount: h.correctCount,
        totalQuestions: h.totalQuestions,
        duration: h.timeTaken,
        ...simFields(h)
      })),
      ...writing.map(h => ({
        _id: h._id, skill: 'writing',
        testName: h.examName || h.testName || '–',
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: h.grading?.overallBand ?? null,
        correctCount: null,
        totalQuestions: null,
        duration: h.timeTaken || null,
        ...simFields(h)
      })),
      ...listeningPractice.map(h => ({
        _id: h._id, skill: 'listening-practice',
        testName: h.sectionTitle || '–',
        testMeta: `Part ${h.partNumber || '?'}`,
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: null,
        correctCount: h.correctCount,
        totalQuestions: h.totalQuestions,
        duration: h.timeTaken,
        ...simFields(h)
      })),
      ...readingPractice.map(h => ({
        _id: h._id, skill: 'reading-practice',
        testName: h.passageTitle || '–',
        testMeta: h.category || '',
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: null,
        correctCount: h.correctCount,
        totalQuestions: h.totalQuestions,
        duration: h.timeTaken,
        ...simFields(h)
      })),
      ...wpAttempts.map(h => ({
        _id: h._id, skill: 'writing-practice',
        testName: h.topic || '–',
        testMeta: `Lv${h.level || '?'}`,
        userId: normUser(h.studentId),
        date: h.createdAt,
        bandScore: null,
        correctCount: h.correctItems,
        totalQuestions: h.totalItems,
        duration: null
      })),
      ...task1SessionRows,
      ...task2Attempts.map(h => ({
        _id: h._id, skill: 'task2-practice',
        testName: h.topicName || '–',
        testMeta: `Week ${h.week || '?'} · ${h.level || ''}`,
        userId: normUser(h.userId),
        date: h.completedAt || h.createdAt,
        bandScore: null,
        correctCount: h.correctCount,
        totalQuestions: h.totalQuestions,
        duration: null
      })),
      ...speakingAttempts.map(h => ({
        _id: h._id, skill: 'speaking',
        testName: h.topic || 'Speaking',
        // noGenuineAnswer: the AI judged there was nothing to grade (silent
        // recording, mic issue) — surfaced here instead of a bare "Part N"
        // so this doesn't read in the admin table like a real completed
        // attempt that just happened to score 0.
        testMeta: h.aiFeedback?.noGenuineAnswer ? `Part ${h.part} · Không phát hiện nội dung` : `Part ${h.part}`,
        userId: normUser(h.userId),
        date: h.createdAt,
        // aiFeedback.overallBand schema-defaults to 0 (not null) on a
        // still-pending/failed row — only trust it once grading actually
        // completed, mirroring Writing's ungraded-row handling below.
        // Also null (not a real 0) when noGenuineAnswer — see above.
        bandScore: (h.status === 'analyzed' && !h.aiFeedback?.noGenuineAnswer) ? (h.aiFeedback?.overallBand ?? null) : null,
        status: h.status,
        noAnswer: h.status === 'analyzed' && !!h.aiFeedback?.noGenuineAnswer,
        correctCount: null,
        totalQuestions: null,
        duration: h.duration
      })),
      ...task2TemplateAttempts.map(h => ({
        _id: h._id, skill: 'task2-template',
        testName: h.templateName || h.templateType || '–',
        testMeta: `${TPL_MODE_LABELS[h.mode] || h.mode || 'Cloze'}${h.isExam ? ' · Thi thử' : ''}`,
        userId: normUser(h.userId),
        date: h.createdAt,
        bandScore: null,
        correctCount: h.correctItems,
        totalQuestions: h.totalItems,
        duration: h.timeTakenSec || null
      })),
      ...grammarAttempts.map(h => ({
        _id: h._id, skill: 'essential-grammar',
        testName: h.lessonId?.title || 'Essential Grammar',
        userId: normUser(h.userId),
        date: h.createdAt,
        bandScore: null,
        correctCount: h.correct,
        totalQuestions: h.total,
        duration: h.timeSpent || null
      })),
      ...vocabLessonAttempts.map(h => ({
        _id: h._id, skill: 'vocabulary-lesson',
        testName: h.lessonId?.title || 'Vocabulary Lesson',
        userId: normUser(h.userId),
        date: h.createdAt,
        bandScore: null,
        correctCount: h.correct,
        totalQuestions: h.total,
        duration: h.timeSpent || null
      })),
      ...dictationAttempts.map(h => ({
        _id: h._id, skill: 'dictation',
        testName: h.sectionTitle || '–',
        testMeta: `Part ${h.partNumber || '?'}`,
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: null,
        correctCount: h.correctCount,
        totalQuestions: h.totalSentences,
        duration: null
      })),
      ...gapFillAttempts.map(h => ({
        _id: h._id, skill: 'listening-gapfill',
        testName: h.sectionTitle || '–',
        testMeta: `Part ${h.partNumber || '?'}`,
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: null,
        correctCount: h.correctCount,
        totalQuestions: h.totalBlanks,
        duration: null
      })),
      ...wt1Submissions.map(h => ({
        _id: h._id, skill: wt1SkillFromLessonCode(h.lessonCode),
        testName: wt1ExerciseTitles[h.exerciseCode] || h.exerciseCode || '–',
        testMeta: `${h.lessonCode || ''}${h.attempt > 1 ? ` · lượt ${h.attempt}` : ''}`,
        userId: normUser(h.userId),
        date: h.createdAt,
        bandScore: h.aiFeedback?.bandEstimate ?? null,
        status: h.status,
        // `score` is a 0-100 percentage (see WT1Submission.js), NOT a raw
        // correct count — dividing it by maxScore (item count) produced
        // nonsense like "100/5" or "60/5". `correctCount` is the actual
        // number of items answered correctly (only set on objective-type
        // submissions going forward; older rows / AI-graded writing &
        // speaking submissions have neither and correctly fall back to '–').
        correctCount: h.correctCount ?? null,
        totalQuestions: h.correctCount != null ? h.maxScore : null,
        duration: h.timeSpentSeconds || null
      })),
      ...advSentenceAttempts.map(h => ({
        _id: h._id, skill: 'adv-sentence',
        testName: h.groupName || 'Viết câu nâng cao',
        testMeta: `${h.sessionType === 'exam' ? 'Kiểm tra' : 'Luyện tập'}${h.week ? ` · Tuần ${h.week}` : ''}`,
        userId: normUser(h.userId),
        date: h.completedAt || h.createdAt,
        bandScore: null,
        correctCount: h.correctCount ?? null,
        totalQuestions: h.totalQuestions ?? null,
        duration: null
      })),
      // Shadowing / Dictation on YouTube clips (shadowing.html) — was never
      // listed here, so a teacher couldn't see that practice at all.
      ...shadowingAttempts.map(h => ({
        _id: h._id, skill: 'shadowing',
        testName: h.lessonTitle || '–',
        testMeta: `${h.mode === 'dictation' ? 'Chép chính tả' : 'Nói theo'} · đúng ${h.accuracy ?? 0}% số từ`,
        userId: normUser(h.userId),
        date: h.submittedAt || h.createdAt,
        bandScore: null,
        correctCount: (h.answers || []).length,
        totalQuestions: h.totalSegments ?? null,
        duration: null
      })),
      ...battleRows.map(h => ({ ...h, userId: normUser(h.userId) })),
    ].filter(r => !skill || r.skill === skill);

    rows.sort((a, b) => new Date(b.date) - new Date(a.date));
    // `total` is the real grand-total across all 9 collections (see above) —
    // `attempts.length` is just how many of the most recent ones this
    // request actually returned, which callers should treat as "loaded so
    // far," not "all of them," whenever attempts.length < total.
    res.json({ success: true, attempts: rows.slice(0, LIMIT), total: noTotal ? null : total });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/admin/listening-history – lịch sử Listening
router.get('/listening-history', auth, teacherOnly, async (req, res) => {
  try {
    // ListeningAttempt có thể chưa có model — wrap try/catch riêng
    let history = [];
    try {
      history = await ListeningAttempt.find({ status: 'completed' })
        .populate('userId', 'username firstName lastName')
        .sort({ submittedAt: -1 })
        .limit(100)
        .select('-answers');
    } catch {
      // Model chưa tồn tại hoặc chưa có data
    }
    res.json({ success: true, history });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
