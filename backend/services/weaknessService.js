'use strict';

// Weakness Detection: aggregates a student's existing practice/exam history
// into "which question type / grading criterion do they struggle with most"
// signals, per skill. No new attempt data is collected — everything here is
// derived from data already saved by Reading/Listening/Writing/Speaking.
const ReadingPracticeAttempt = require('../models/ReadingPracticeAttempt');
const TestAttempt = require('../models/TestAttempt');
const Passage = require('../models/Passage');
const ListeningPracticeAttempt = require('../models/ListeningPracticeAttempt');
const ListeningAttempt = require('../models/ListeningAttempt');
const ListeningSection = require('../models/ListeningSection');
const ListeningTest = require('../models/ListeningTest');
const WritingAttempt = require('../models/WritingAttempt');
const SpeakingAttempt = require('../models/SpeakingAttempt');
const vocabBookService = require('./vocabBookService');
const { COUNTABLE_ATTEMPT } = require('./attemptVisibility');
const { classifyGroup } = require('../utils/questionTypes');

// A question type / grading criterion needs at least this many answered
// questions (or graded attempts) before it's surfaced as a real weakness —
// mirrors vocabBookService's WEAK_WRONG_COUNT_THRESHOLD convention of not
// flagging something off a single unlucky attempt.
const MIN_SAMPLE_SIZE = 3;

// Buckets are the IELTS question types the Bài lẻ "Dạng câu hỏi" filter
// uses (utils/questionTypes.js), not the raw Question.type — 'fill-blank'
// alone lumps note/table/summary/sentence/short-answer together, and a
// 'matching-info' block can be Matching Information or Matching Features.
// Same keys as the filter, so the dashboard card deep-links to the list
// pre-filtered (/app/reading?mode=single&qtype=<key>).
const QTYPE_LABELS = {
  matching: 'Matching',
  'matching-features': 'Matching Features',
  'matching-headings': 'Matching Headings',
  'matching-information': 'Matching Information',
  'sentence-endings': 'Matching Sentence Endings',
  'multiple-choice': 'Multiple Choice',
  'diagram-labelling': 'Map / Diagram Labelling',
  'sentence-completion': 'Sentence Completion',
  'short-answer': 'Short-answer Questions',
  'summary-completion': 'Summary / Note / Table / Form',
  tfng: 'True / False / Not Given',
  ynng: 'Yes / No / Not Given',
};

// Legacy flat Passage.questions[] (no group to classify) and the rare group
// classifyGroup() can't place: map the raw question type instead.
function rawToQType(type, module) {
  switch (type) {
    case 'true-false-ng': return 'tfng';
    case 'yes-no-ng': return 'ynng';
    case 'matching-headings': return 'matching-headings';
    case 'multiple-choice': case 'multi-answer-group': case 'checkbox': return 'multiple-choice';
    case 'matching': case 'matching-info': return module === 'reading' ? 'matching-features' : 'matching';
    case 'map-labelling': return 'diagram-labelling';
    case 'fill-blank': case 'sentence-completion': return 'sentence-completion';
    default: return type || null;
  }
}

// Only what classifyGroup() + the questionNumber join read — tables, word
// banks and passage text stay in the DB (this runs on every dashboard load).
const GROUP_FIELDS = ['groupType', 'groupTitle', 'instruction', 'questions.questionNumber', 'questions.type'];
const groupProjection = prefix => GROUP_FIELDS.map(f => `${prefix}.${f}`).join(' ');

function buildQuestionTypeMap(questionGroups = [], flatQuestions = [], module = 'reading') {
  const map = new Map();
  for (const g of questionGroups) {
    const groupKey = classifyGroup(g, module);
    for (const q of (g.questions || [])) map.set(q.questionNumber, groupKey || rawToQType(q.type, module));
  }
  for (const q of flatQuestions) {
    if (!map.has(q.questionNumber)) map.set(q.questionNumber, rawToQType(q.type, module));
  }
  return map;
}

function tallyByType(typeStats, typeMap, answers = []) {
  for (const ans of answers) {
    const type = typeMap.get(ans.questionNumber);
    if (!type) continue;
    if (!typeStats[type]) typeStats[type] = { correct: 0, total: 0 };
    typeStats[type].total += 1;
    if (ans.isCorrect) typeStats[type].correct += 1;
  }
}

// Ranking weight: a type's accuracy is pulled toward the student's overall
// accuracy in that skill as if SMOOTHING_WEIGHT extra answers sat at that
// average — so 1/4 on a rare type doesn't outrank 30/80 on a common one,
// while a real gap with a good sample still comes first. Only the order
// uses it; `accuracy` stays the raw share the card shows.
const SMOOTHING_WEIGHT = 5;

function summarizeTypeStats(typeStats) {
  const rows = Object.entries(typeStats);
  const allCorrect = rows.reduce((s, [, v]) => s + v.correct, 0);
  const allTotal = rows.reduce((s, [, v]) => s + v.total, 0);
  const overall = allTotal ? allCorrect / allTotal : 0;
  const rank = t => (t.correct + SMOOTHING_WEIGHT * overall) / (t.total + SMOOTHING_WEIGHT);
  return rows
    .map(([type, { correct, total }]) => ({
      type, label: QTYPE_LABELS[type] || type, correct, total, accuracy: total ? correct / total : 0,
    }))
    .filter(t => t.total >= MIN_SAMPLE_SIZE)
    .sort((a, b) => rank(a) - rank(b) || a.accuracy - b.accuracy || b.total - a.total);
}

// Reading: joins ReadingPracticeAttempt (single passage) + TestAttempt (full
// mock test, 3 random passages) back to Passage.questionGroups[].questions[]
// to find each answered question's type — attempt documents themselves only
// store questionNumber, not type. One $in fetch for all passages involved,
// not a query per attempt.
async function getReadingWeakness(userId) {
  const [practiceAttempts, testAttempts] = await Promise.all([
    ReadingPracticeAttempt.find({ userId, ...COUNTABLE_ATTEMPT }).select('passageId answers').lean(),
    TestAttempt.find({ userId, status: 'completed' }).select('passagesUsed answers').lean(),
  ]);
  if (!practiceAttempts.length && !testAttempts.length) return [];

  const passageIds = new Set();
  practiceAttempts.forEach(a => a.passageId && passageIds.add(String(a.passageId)));
  testAttempts.forEach(a => (a.passagesUsed || []).forEach(id => passageIds.add(String(id))));

  const passages = await Passage.find({ _id: { $in: [...passageIds] } })
    .select(`${groupProjection('questionGroups')} questions.questionNumber questions.type`).lean();
  const typeMapByPassage = new Map();
  for (const p of passages) {
    typeMapByPassage.set(String(p._id), buildQuestionTypeMap(p.questionGroups, p.questions, 'reading'));
  }

  const typeStats = {};
  for (const a of practiceAttempts) {
    const typeMap = typeMapByPassage.get(String(a.passageId));
    if (typeMap) tallyByType(typeStats, typeMap, a.answers);
  }
  for (const a of testAttempts) {
    // A test spans 3 passages with non-overlapping question numbers, so a
    // single merged map is safe to look answers up against.
    const combined = new Map();
    for (const pid of (a.passagesUsed || [])) {
      const m = typeMapByPassage.get(String(pid));
      if (m) for (const [k, v] of m) combined.set(k, v);
    }
    tallyByType(typeStats, combined, a.answers);
  }

  return summarizeTypeStats(typeStats);
}

// Listening: same idea as Reading. ListeningPracticeAttempt (single section)
// joins to ListeningSection; ListeningAttempt (full mock test) joins to
// ListeningTest, which embeds its own sections (not a ref to
// ListeningSection docs), so it's looked up separately.
async function getListeningWeakness(userId) {
  const [practiceAttempts, testAttempts] = await Promise.all([
    ListeningPracticeAttempt.find({ userId, ...COUNTABLE_ATTEMPT }).select('sectionId answers').lean(),
    ListeningAttempt.find({ userId, status: 'completed' }).select('testId answers').lean(),
  ]);
  if (!practiceAttempts.length && !testAttempts.length) return [];

  const sectionIds = new Set();
  practiceAttempts.forEach(a => a.sectionId && sectionIds.add(String(a.sectionId)));
  const testIds = new Set();
  testAttempts.forEach(a => a.testId && testIds.add(String(a.testId)));

  const [sections, tests] = await Promise.all([
    sectionIds.size
      ? ListeningSection.find({ _id: { $in: [...sectionIds] } }).select(groupProjection('questionGroups')).lean()
      : [],
    testIds.size
      ? ListeningTest.find({ _id: { $in: [...testIds] } }).select(groupProjection('sections.questionGroups')).lean()
      : [],
  ]);

  const typeMapBySection = new Map();
  for (const s of sections) {
    typeMapBySection.set(String(s._id), buildQuestionTypeMap(s.questionGroups, [], 'listening'));
  }
  const typeMapByTest = new Map();
  for (const t of tests) {
    const combined = new Map();
    for (const sec of (t.sections || [])) {
      for (const [k, v] of buildQuestionTypeMap(sec.questionGroups, [], 'listening')) combined.set(k, v);
    }
    typeMapByTest.set(String(t._id), combined);
  }

  const typeStats = {};
  for (const a of practiceAttempts) {
    const typeMap = typeMapBySection.get(String(a.sectionId));
    if (typeMap) tallyByType(typeStats, typeMap, a.answers);
  }
  for (const a of testAttempts) {
    const typeMap = typeMapByTest.get(String(a.testId));
    if (typeMap) tallyByType(typeStats, typeMap, a.answers);
  }

  return summarizeTypeStats(typeStats);
}

const WRITING_CRITERIA = ['ta', 'cc', 'lr', 'gra'];

// Writing: no question-type join needed — every graded attempt already
// carries its own per-criterion band scores. Prefer teacher-confirmed
// `grading` over `aiGrading` for a given task, same "best available grade"
// rule userService.getStats() already uses for the overall band average.
async function getWritingWeakness(userId) {
  // Cancelled / voided runs carry no real grade
  const attempts = await WritingAttempt.find({ userId, ...COUNTABLE_ATTEMPT })
    .select('grading.task1 grading.task2 aiGrading.task1 aiGrading.task2')
    .lean();

  const criterionStats = {};
  for (const a of attempts) {
    for (const taskKey of ['task1', 'task2']) {
      const graded = a.grading?.[taskKey]?.bandScore != null ? a.grading[taskKey] : null;
      const aiGraded = a.aiGrading?.[taskKey]?.bandScore != null ? a.aiGrading[taskKey] : null;
      const source = graded || aiGraded;
      if (!source) continue;
      for (const c of WRITING_CRITERIA) {
        const score = source[c]?.score;
        if (typeof score !== 'number' || !Number.isFinite(score)) continue;
        if (!criterionStats[c]) criterionStats[c] = { sum: 0, count: 0 };
        criterionStats[c].sum += score;
        criterionStats[c].count += 1;
      }
    }
  }

  return Object.entries(criterionStats)
    .map(([criterion, { sum, count }]) => ({ criterion, avgScore: sum / count, count }))
    .filter(c => c.count >= MIN_SAMPLE_SIZE)
    .sort((a, b) => a.avgScore - b.avgScore);
}

const SPEAKING_CRITERIA = ['fluency', 'vocabulary', 'grammar', 'pronunciation'];

async function getSpeakingWeakness(userId) {
  const attempts = await SpeakingAttempt.find({ userId, status: 'analyzed', 'aiFeedback.noGenuineAnswer': { $ne: true }, ...require('../utils/speakingHeld').NOT_HELD })
    .select('aiFeedback.fluency aiFeedback.vocabulary aiFeedback.grammar aiFeedback.pronunciation')
    .lean();

  const criterionStats = {};
  for (const a of attempts) {
    for (const c of SPEAKING_CRITERIA) {
      const score = a.aiFeedback?.[c];
      // 0 = not scored, not a band: mapFeedbackToAiFeedback() writes `x || 0`
      // when the AI left a criterion out (16 fluency + 24 pronunciation zeros
      // in prod, 2026-12-06) and each one dragged that criterion's average
      // down until it showed as the "weakest".
      if (typeof score !== 'number' || !(score > 0)) continue;
      if (!criterionStats[c]) criterionStats[c] = { sum: 0, count: 0 };
      criterionStats[c].sum += score;
      criterionStats[c].count += 1;
    }
  }

  return Object.entries(criterionStats)
    .map(([criterion, { sum, count }]) => ({ criterion, avgScore: sum / count, count }))
    .filter(c => c.count >= MIN_SAMPLE_SIZE)
    .sort((a, b) => a.avgScore - b.avgScore);
}

// BUG-024: vocabulary weakness was already surfaced to users everywhere
// they'd see it — recommendationService, studyPlanService, and dashboard.js
// all separately call vocabBookService.getVocabStats() and merge it in at
// their own layer (a deliberate, working, tested pattern — see
// recommendationService.js's header comment). What this profile itself
// never included is that same signal, so a direct caller of
// getWeaknessProfile() (including the raw GET /api/weakness this backs)
// got an incomplete picture. Reuses getVocabStats() as-is (same shape the
// 3 existing consumers already read: totalWords/mastered/reviewing/notYet/
// weak/dueToday) rather than force-fitting it into the {type,accuracy,
// total}-array shape the other 4 skills use, which doesn't naturally apply
// to a single aggregate stat — read-only, no new query pattern, no write
// path anywhere near VocabBook.
async function getWeaknessProfile(userId) {
  const [reading, listening, writing, speaking, vocabulary] = await Promise.all([
    getReadingWeakness(userId),
    getListeningWeakness(userId),
    getWritingWeakness(userId),
    getSpeakingWeakness(userId),
    vocabBookService.getVocabStats(userId),
  ]);

  return { reading, listening, writing, speaking, vocabulary };
}

module.exports = {
  getWeaknessProfile,
  getReadingWeakness,
  getListeningWeakness,
  getWritingWeakness,
  getSpeakingWeakness,
  MIN_SAMPLE_SIZE,
  QTYPE_LABELS,
};
