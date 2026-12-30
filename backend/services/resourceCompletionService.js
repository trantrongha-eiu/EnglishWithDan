'use strict';

// Single source of truth for "which existing site resources can a teacher
// assign, and has this student completed one" — used by the assignments
// feature so it never copies content and never re-implements completion
// per resource type.
//
// REGISTRY maps a resourceType to:
//   catalog     : the content model + how to turn a doc into { _id, label, meta }
//   attempt     : the attempt model + the (userField, idField, filter) that
//                 means "this student did this resource"
// `mock_test` is special — it has no catalog id (each MockTestAttempt bundles
// a random set), so it's a single synthetic catalog entry and completion is
// "any completed MockTestAttempt since the assignment was created".

const mongoose = require('mongoose');
const SearchMatch = require('../utils/searchMatch');

const ReadingTest = require('../models/ReadingTest');
const ListeningTest = require('../models/ListeningTest');
const Passage = require('../models/Passage');
const ListeningSection = require('../models/ListeningSection');
const DictationDrill = require('../models/DictationDrill');
const WritingExam = require('../models/WritingExam');
const WritingTask1 = require('../models/WritingTask1');
const WritingTask2 = require('../models/WritingTask2');
// Dạng đề labels for the Writing pickers (WritingTask1.chartType /
// WritingTask2.essayType — same names as admin WritingTests.jsx).
const T1_CHART_LABEL = { static: 'Static', dynamic: 'Dynamic', mixed: 'Mixed charts', process: 'Process', map: 'Map' };
const T2_TYPE_LABEL = {
  type01: 'Adv & Disadv', type02: 'Discuss Both Views', type03: 'Cause & Solution', type04: 'Effect & Solution',
  type05: 'Cause & Effect', type06: 'Agree / Disagree', type07: 'Positive / Negative',
};
const Task2Topic = require('../models/Task2Topic');
const SpeakingQuestion = require('../models/SpeakingQuestion');
const EssentialGrammarLesson = require('../models/EssentialGrammarLesson');
const VocabularyLesson = require('../models/VocabularyLesson');
const WT1Lesson = require('../models/WT1Lesson');
const WT1Module = require('../models/WT1Module');
const WT1Exercise = require('../models/WT1Exercise');

const TestAttempt = require('../models/TestAttempt');
const ListeningAttempt = require('../models/ListeningAttempt');
const ReadingPracticeAttempt = require('../models/ReadingPracticeAttempt');
const ListeningPracticeAttempt = require('../models/ListeningPracticeAttempt');
const DictationAttempt = require('../models/DictationAttempt');
const GapFillAttempt = require('../models/GapFillAttempt');
const WritingAttempt = require('../models/WritingAttempt');
const Task2Attempt = require('../models/Task2Attempt');
const SpeakingAttempt = require('../models/SpeakingAttempt');
// Loaded on use — speakingService pulls in badge/streak services, which keeps
// a top-level require here clear of any load-order cycle.
const speakingSvc = () => require('./speakingService');
const EssentialGrammarAttemptLog = require('../models/EssentialGrammarAttemptLog');
const VocabularyLessonAttemptLog = require('../models/VocabularyLessonAttemptLog');
const MockTestAttempt = require('../models/MockTestAttempt');
const Task2LessonWork = require('../models/Task2LessonWork');
const WT1Progress = require('../models/WT1Progress');
const { COUNTABLE_ATTEMPT } = require('./attemptVisibility');
const ShadowingLesson = require('../models/ShadowingLesson');
const ListeningTip = require('../models/ListeningTip');
const ReadingTip = require('../models/ReadingTip');
const WritingTip = require('../models/WritingTip');
const SpeakingTip = require('../models/SpeakingTip');
const VocabUnit = require('../models/VocabUnit');
const Task2Template = require('../models/Task2Template');
const Task2TemplateAttempt = require('../models/Task2TemplateAttempt');
const Task2TemplateProgress = require('../models/Task2TemplateProgress');
const WPTopic = require('../models/WPTopic');
const WPExercise = require('../models/WPExercise');
const WritingPracticeAttempt = require('../models/WritingPracticeAttempt');
const ContentView = require('../models/ContentView');
const Task1Exercise = require('../models/Task1Exercise');
const Task1Attempt = require('../models/Task1Attempt');
const speakingPart2Service = require('./speakingPart2Service');

const { normalizeParts } = require('../utils/partSelection');
// content lookups below are shared per request (teacher class lists) — see utils/requestMemo
const { memo, memoDocs, memoKey } = require('../utils/requestMemo');

// A homework item is "hoàn thành" only once the student clears this % — for
// resource types that HAVE a clean score/total (quiz-style: reading/listening
// tests & practice, dictation, task2, grammar, vocabulary lessons). AI/band-
// graded skills (writing_exam, mock_test — IELTS band 0–9, not a %) have no
// `scoreGate` below and keep the old "submitted = done" rule; a 70%-of-9
// cutoff would be an arbitrary, undiscussed pass mark for those. `speaking`
// uses `bandGate` instead (see speakingAttemptCounts) — submission-based,
// but it must be a real spoken answer.
const PASS_PERCENT = 70;

// Every Reading / Listening item — full tests, single passages / sections
// ("bài đọc lẻ", "bài nghe lẻ") and dictation — passes at 50% (owner:
// bài lẻ 2026-10-07, extended to full tests + dictation 2026-11-11).
// Gap-fill keeps its own count rule (GAPFILL_MIN_CORRECT); everything else
// with a score keeps PASS_PERCENT.
const PRACTICE_PASS_PERCENT = 50;

// Listening Gap-fill (full-transcript fill-in-the-blank, GapFillAttempt): a
// section has ~25–40 blanks, so the bar is a count of correct blanks rather
// than a % — owner's rule "đúng ít nhất 18 câu / tổng câu". A section with
// fewer blanks than that needs every blank right.
const GAPFILL_MIN_CORRECT = 18;
function gapFillPasses(d) {
  const total = Number(d.totalBlanks) || 0;
  return total > 0 && (Number(d.correctCount) || 0) >= Math.min(GAPFILL_MIN_CORRECT, total);
}

// Writing tasks have no score to gate on, but DO have a real pass/fail bar
// students already see on the page itself (writing.html's "Tối thiểu 150/250
// từ") — completion requires actually meeting it, not just clicking submit.
// Fixed site-wide minimums (not stored per-prompt on WritingTask1/2 — their
// `instructions` field is free text) matching the standard IELTS requirement.
const MIN_WORDS = { task1: 150, task2: 250 };

// Speaking homework = "the student really answered", NOT a band pass mark —
// the owner's rule for AI/band-graded skills is "submission = done". The old
// band >= 5 bar meant most of a 6.0-target class (typical AI band 4) could
// never complete a speaking item. What still does NOT count:
//   - an analyzed attempt the grader scored 0 (silence / no usable speech),
//   - a recording with almost no words in the transcript,
//   - a still-'pending' one (grading not finished yet).
// An 'error' attempt (the AI call failed — e.g. the 14–15/09 grading outage,
// 220+ failed attempts with real 20–50-word transcripts) DOES count when the
// transcript shows a real answer: the failure was ours, not the student's.
const MIN_SPEAKING_WORDS = 15;
function speakingWordCount(transcript) {
  return String(transcript || '').split(/\s+/).filter(Boolean).length;
}
function speakingAttemptCounts(d) {
  if (speakingWordCount(d.transcript) < MIN_SPEAKING_WORDS) return false;
  if (d.status === 'analyzed') return Number(d?.aiFeedback?.overallBand || 0) > 0;
  return d.status === 'error';
}

// "Speaking (Theo topic)" — a Part 1 topic, or a Part 2 card + its Part 3,
// answered in ONE whole-topic run (speaking.html saves it as one attempt
// with sessionQuestionIds / answeredQuestionIds). Done = a run since the
// assignment that answered every question of the set — the questions that
// existed when the run was made (a question added to the topic later
// doesn't undo it) — and was graded like any speaking answer
// (speakingAttemptCounts). The full mock's random picks never count.
// ids = anchor question ids → Map<anchorId, { completed, completedAt, attemptId }>.
async function checkSpeakingTopicSets(studentId, ids, since) {
  const out = new Map();
  const anchors = await memoDocs('SpeakingQuestion.anchor', ids,
    (need) => SpeakingQuestion.find({ _id: { $in: need } }).select('topic part').lean());
  if (!anchors.length) return out;
  const sets = await memo(memoKey('speaking.topicSets', anchors.map((a) => a._id)),
    () => speakingSvc().topicSetsFor(anchors, { select: '_id topic part' }));
  const q = { userId: studentId, sessionQuestionIds: { $in: anchors.map((a) => a._id) }, topic: { $ne: 'Full Mock Test' } };
  if (since) q.createdAt = { $gte: since };
  const rows = await SpeakingAttempt.find(q).sort({ createdAt: -1 }).limit(200)
    .select('_id createdAt status aiFeedback.overallBand transcript sessionQuestionIds answeredQuestionIds').lean().catch(() => []);
  for (const r of rows) {
    const inRun = new Set((r.sessionQuestionIds || []).map(String));
    const answered = new Set((r.answeredQuestionIds || []).map(String));
    for (const [anchorId, set] of sets) {
      if (!inRun.has(anchorId)) continue;
      const due = set.questions.filter((x) => x._id.getTimestamp() <= new Date(r.createdAt));
      const passes = speakingAttemptCounts(r) && due.length > 0 && due.every((x) => answered.has(String(x._id)));
      const prev = out.get(anchorId);
      // rows are newest-first: keep the latest passing run, else the latest run
      if (!prev || (passes && !prev.completed)) {
        out.set(anchorId, { completed: passes, completedAt: r.createdAt, attemptId: String(r._id) });
      }
    }
  }
  return out;
}

// "Mở xem là xong" types — completion is any ContentView of the resource
// since the assignment (see models/ContentView.js for who records it).
function viewAttempt(type) {
  return { model: ContentView, userField: 'userId', idField: 'resourceId', filter: { resourceType: type } };
}
// Types whose page reports "opened" (POST /assignments/viewed, ContentView).
// `shadowing` is still recorded but no longer ticks on its own — see
// checkShadowing; the views only keep the old rule for homework given before.
const VIEW_TYPES = ['shadowing', 'listening_tip', 'reading_tip', 'writing_tip', 'speaking_tip', 'vocab_unit'];

// Shadowing (Video) homework — owner 2026-12-06: "học sinh làm phải đạt 70%
// mới tick". Done once the lesson's Shadowing score (best per sentence over
// the whole lesson, shadowingService.homeworkCompletion) is >= 70%. Homework
// given before SHADOWING_SCORE_RULE_FROM keeps the old rule (opened since the
// assignment = done), carried on the hit as legacyCompleted + legacyUntil
// (see hitPasses).
const SHADOWING_SCORE_RULE_FROM = new Date('2026-12-06T01:45:00Z'); // 08:45 +07
async function checkShadowing(studentId, ids, since) {
  const shadowingService = require('./shadowingService'); // lazy: shadowingService → streak services
  const viewQ = { userId: studentId, resourceType: 'shadowing', resourceId: { $in: ids } };
  if (since) viewQ.createdAt = { $gte: since };
  const [scores, views] = await Promise.all([
    shadowingService.homeworkCompletion(studentId, ids),
    ContentView.find(viewQ).select('resourceId createdAt').sort({ createdAt: -1 }).lean().catch(() => []),
  ]);
  const out = new Map();
  for (const id of ids.map(String)) {
    const s = scores.get(id);
    const view = views.find((v) => String(v.resourceId) === id);
    if (!s && !view) continue;
    out.set(id, {
      completed: !!(s && s.completed),
      completedAt: s && s.completed ? s.completedAt : (view ? view.createdAt : s.completedAt),
      ...(s ? { scorePercent: s.scorePercent } : { scorePercent: 0 }),
      ...(view ? { legacyCompleted: true, legacyUntil: SHADOWING_SCORE_RULE_FROM } : {}),
    });
  }
  return out;
}

// Tips lessons are unique by (category, lessonKey) — the student pages take
// ?tip=<lessonKey>&tcat=<category>, so both go in the deep-link key.
function tipCatalog(model) {
  return { model, filter: { isActive: true }, sort: { orderIndex: 1, category: 1 },
    shape: (d) => ({ _id: d._id, label: d.title, meta: d.category || '' }),
    deepLinkKey: (d) => `${d.lessonKey}||${d.category}` };
}

// Task 2 Templates (task2-template.html), one essay type at one level.
// Done when BOTH hold:
//   1. the student finished all 5 steps of that type's practice path
//      (Task2TemplateProgress.steps — durable, may predate the assignment);
//   2. since the assignment, one whole-template recall run — step ④ "Ghép cả
//      bài" or the mock test, both saved with mode 'path' — got >= PASS_PERCENT
//      of ALL the template's sentences memorised.
// Attempts are keyed by (templateType, level), not the template's _id.
// Since 2026-10-29 the practice path drills the full template from the
// Template Bank book (frontend/js/task2-generic-templates.js), which has
// fewer lines than this DB row — so a path run is scored against its own
// totalItems (the page always sends every sentence, an unanswered one counts
// as wrong). Legacy runs keep the larger of totalItems and the DB count.
// Runs saved by the old separate modes (cloze/translation/…, before the
// 2026-10-28 practice-path redesign) keep the old rule — one run >= 70% —
// so homework already ticked that way stays ticked.
const T2_PATH_STEPS = ['warmup', 'read', 'drill', 'assemble', 'apply'];
const T2_RECALL_MODES = new Set(['path']);
const T2_LEGACY_MODES = new Set(['cloze', 'translation', 'chunks', 'build', 'dictation']);
async function checkTask2Templates(studentId, ids, since) {
  const out = new Map();
  const tpls = await memoDocs('Task2Template', ids,
    (need) => Task2Template.find({ _id: { $in: need } }).select('_id typeId level sections').lean());
  if (!tpls.length) return out;
  const typeIds = [...new Set(tpls.map((t) => t.typeId))];
  const q = { userId: studentId, templateType: { $in: typeIds } };
  if (since) q.createdAt = { $gte: since };
  const [rows, progress] = await Promise.all([
    Task2TemplateAttempt.find(q).sort({ createdAt: -1 })
      .select('_id templateType level mode totalItems correctItems createdAt').lean().catch(() => []),
    Task2TemplateProgress.find({ userId: studentId, typeId: { $in: typeIds } }).select('typeId level steps').lean().catch(() => []),
  ]);
  for (const t of tpls) {
    const level = t.level || 'band7';
    const itemCount = (t.sections || []).reduce((n, sec) => n + ((sec.items || []).length), 0);
    const prog = progress.find((p) => p.typeId === t.typeId && p.level === level);
    const steps = (prog && prog.steps) || {};
    const stepsDone = T2_PATH_STEPS.filter((k) => steps[k]).length;
    const pathDone = stepsDone === T2_PATH_STEPS.length;
    const pathDoneAt = pathDone ? new Date(Math.max(...T2_PATH_STEPS.map((k) => new Date(steps[k]).getTime()))) : null;

    let best = null;
    for (const r of rows) {
      if (r.templateType !== t.typeId || (r.level || 'band7') !== level) continue;
      const legacy = !r.mode || T2_LEGACY_MODES.has(r.mode);
      if (!legacy && !T2_RECALL_MODES.has(r.mode)) continue; // e.g. 'review' — only a few sentences
      const denom = legacy ? Math.max(Number(r.totalItems) || 0, itemCount, 1) : Math.max(Number(r.totalItems) || 0, 1);
      const pct = ((Number(r.correctItems) || 0) / denom) * 100;
      const passes = pct >= PASS_PERCENT && (legacy || pathDone);
      if (!best || (passes && !best.passes) || (passes === best.passes && pct > best.pct)) best = { r, pct, passes, legacy };
      if (passes) break; // newest passing run — rows are newest-first
    }
    if (!best && !prog) continue;
    // The tick lands when the LATER of the two conditions was met.
    let completedAt = best ? best.r.createdAt : pathDoneAt;
    if (best && best.passes && !best.legacy && pathDoneAt && pathDoneAt > new Date(completedAt)) completedAt = pathDoneAt;
    out.set(String(t._id), {
      completed: !!(best && best.passes), completedAt, attemptId: best ? String(best.r._id) : undefined,
      scorePercent: best ? Math.round(best.pct) : 0, stepsDone, stepsTotal: T2_PATH_STEPS.length,
    });
  }
  return out;
}

// Writing practice ("Luyện viết câu giao tiếp", writing-practice.html), one
// topic. Answers are saved one by one or in batches as WritingPracticeAttempt
// rows keyed by topic key, so they're summed since the assignment: done once
// the student answered at least WP_MIN_ANSWERS of the topic's exercises (all
// of them if it has fewer) with >= PASS_PERCENT correct.
const WP_MIN_ANSWERS = 10;
async function checkWritingPractice(studentId, ids, since) {
  const out = new Map();
  const topics = await memoDocs('WPTopic', ids, (need) => WPTopic.find({ _id: { $in: need } }).select('_id key').lean());
  if (!topics.length) return out;
  const keys = topics.map((t) => t.key);
  const q = { studentId, topic: { $in: keys } };
  if (since) q.createdAt = { $gte: since };
  const [rows, counts] = await Promise.all([
    WritingPracticeAttempt.find(q).select('topic totalItems correctItems createdAt').lean().catch(() => []),
    memo(memoKey('WPExercise.count', keys),
      () => WPExercise.aggregate([{ $match: { isActive: true, topicKey: { $in: keys } } }, { $group: { _id: '$topicKey', n: { $sum: 1 } } }])).catch(() => []),
  ]);
  const countOf = new Map(counts.map((c) => [c._id, c.n]));
  for (const t of topics) {
    const mine = rows.filter((r) => r.topic === t.key);
    if (!mine.length) continue;
    const answered = mine.reduce((n, r) => n + (Number(r.totalItems) || 0), 0);
    const correct = mine.reduce((n, r) => n + (Number(r.correctItems) || 0), 0);
    const need = Math.max(1, Math.min(WP_MIN_ANSWERS, countOf.get(t.key) || WP_MIN_ANSWERS));
    const pct = answered ? (correct / answered) * 100 : 0;
    const last = mine.reduce((a, r) => (!a || r.createdAt > a ? r.createdAt : a), null);
    out.set(String(t._id), { completed: answered >= need && pct >= PASS_PERCENT, completedAt: last, scorePercent: Math.round(pct) });
  }
  return out;
}

// Task 1 Practice (task1-practice.html) is organised by skill, and a skill
// has no document of its own — so the picker lists this fixed set, each with
// a stable made-up ObjectId (resourceId must be one). Never renumber: the id
// is what assignments store.
const T1_SKILLS = [
  ['noun_phrase', 'Noun Phrase'], ['data_description', 'Mô tả Data'], ['comparison', 'So sánh'],
  ['trend_language', 'Xu hướng'], ['paraphrase', 'Paraphrase'], ['overview', 'Overview'], ['introduction', 'Introduction'],
];
const T1_SKILL_ROWS = T1_SKILLS.map(([code, name], i) => ({
  _id: new mongoose.Types.ObjectId(`7731${String(i + 1).padStart(20, '0')}`), code, name,
}));

// Same rule as writing_practice: since the assignment, at least
// WP_MIN_ANSWERS answers in that skill (all of them if it has fewer), with
// >= PASS_PERCENT correct. Task1Attempt is one row per answered exercise.
async function checkTask1Skills(studentId, ids, since) {
  const out = new Map();
  const want = T1_SKILL_ROWS.filter((s) => ids.some((id) => String(id) === String(s._id)));
  if (!want.length) return out;
  const codes = want.map((s) => s.code);
  const q = { userId: studentId, skillType: { $in: codes } };
  if (since) q.createdAt = { $gte: since };
  const [rows, counts] = await Promise.all([
    Task1Attempt.find(q).select('skillType isCorrect createdAt').lean().catch(() => []),
    memo(memoKey('Task1Exercise.count', codes),
      () => Task1Exercise.aggregate([{ $match: { isActive: true, skillType: { $in: codes } } }, { $group: { _id: '$skillType', n: { $sum: 1 } } }])).catch(() => []),
  ]);
  const countOf = new Map(counts.map((c) => [c._id, c.n]));
  for (const s of want) {
    const mine = rows.filter((r) => r.skillType === s.code);
    if (!mine.length) continue;
    const correct = mine.filter((r) => r.isCorrect).length;
    const need = Math.max(1, Math.min(WP_MIN_ANSWERS, countOf.get(s.code) || WP_MIN_ANSWERS));
    const pct = (correct / mine.length) * 100;
    const last = mine.reduce((a, r) => (!a || r.createdAt > a ? r.createdAt : a), null);
    out.set(String(s._id), { completed: mine.length >= need && pct >= PASS_PERCENT, completedAt: last, scorePercent: Math.round(pct) });
  }
  return out;
}

// Task 1 Grammar — Bộ 2 (the newer exercises, Task1Exercise.tags 'set2',
// 5 per skill; scripts/addTask1GrammarSet2.js). One row per skill plus one
// for the whole set, stable made-up ids like T1_SKILL_ROWS (prefix 7733 —
// 7731 = T1 skills, 7732 = speaking Part 2 stories). Never renumber.
const T1_SET2_TAG = 'set2';
const T1_SET2_ROWS = [['all', 'Cả 7 kỹ năng'], ...T1_SKILLS].map(([code, name], i) => ({
  _id: new mongoose.Types.ObjectId(`7733${String(i + 1).padStart(20, '0')}`), code, name,
}));
// Task 1 Grammar — Bộ 1 + Bộ 2 together (the whole Task1Exercise bank;
// task1-practice.html?skill=<code>). Same row layout, prefix 7734. Replaced
// task1_grammar_set2 in the picker on 2026-11-14 (old Bộ 2 homework still works).
const T1_GRAMMAR_ROWS =[['all', 'Cả 7 kỹ năng'], ...T1_SKILLS].map(([code, name], i) => ({
  _id: new mongoose.Types.ObjectId(`7734${String(i + 1).padStart(20, '0')}`), code, name,
}));

// Passed when, since the assignment, the student has answered EVERY active
// Bộ 2 exercise of that skill (all 35 for the 'all' row) and >= PASS_PERCENT
// of the exercises are correct on their latest answer (re-doing the set only
// ever helps; changed 2026-11-19 — before, every re-try counted).
// task1_grammar (Bộ 1 + Bộ 2) uses the same rule over the whole bank.
function checkTask1Set2(studentId, ids, since) {
  return checkTask1SetRows(T1_SET2_ROWS, { tags: T1_SET2_TAG }, studentId, ids, since);
}
function checkTask1Grammar(studentId, ids, since) {
  return checkTask1SetRows(T1_GRAMMAR_ROWS, {}, studentId, ids, since);
}
async function checkTask1SetRows(setRows, setFilter, studentId, ids, since) {
  const out = new Map();
  const want = setRows.filter((s) => ids.some((id) => String(id) === String(s._id)));
  if (!want.length) return out;
  const exs = await memo(memoKey('Task1Exercise.set', setFilter),
    () => Task1Exercise.find({ isActive: true, ...setFilter }).select('_id skillType').lean()).catch(() => []);
  if (!exs.length) return out;
  const q = { userId: studentId, exerciseId: { $in: exs.map((e) => e._id) } };
  if (since) q.createdAt = { $gte: since };
  const rows = await Task1Attempt.find(q).select('exerciseId isCorrect createdAt').sort({ createdAt: 1, _id: 1 }).lean().catch(() => []);
  for (const s of want) {
    const pool = new Set(exs.filter((e) => s.code === 'all' || e.skillType === s.code).map((e) => String(e._id)));
    if (!pool.size) continue;
    const mine = rows.filter((r) => pool.has(String(r.exerciseId)));
    if (!mine.length) continue;
    // Judged on the LATEST answer of each exercise — redoing the set must
    // never pull the score down (a 38% first run used to sink a later 86% run).
    const latest = new Map();
    for (const r of mine) {
      const k = String(r.exerciseId);
      const prev = latest.get(k);
      if (!prev || r.createdAt >= prev.createdAt) latest.set(k, r);
    }
    const covered = latest.size;
    const pct = ([...latest.values()].filter((r) => r.isCorrect).length / covered) * 100;
    const last = mine.reduce((a, r) => (!a || r.createdAt > a ? r.createdAt : a), null);
    out.set(String(s._id), { completed: covered >= pool.size && pct >= PASS_PERCENT, completedAt: last, scorePercent: Math.round(pct) });
  }
  return out;
}

// Catalog rows for a `static` catalog (no model) — see T1_SKILL_ROWS.
function staticDoc(catalog, id) {
  return (catalog.static || []).find((d) => String(d._id) === String(id)) || null;
}

// Mindset for IELTS — every book in one homework type (mindset_course_lesson).
const MINDSET_COURSES = ['MINDSET-0', 'MINDSET-1', 'MINDSET-2'];
function mindsetLessonRow(d) {
  // Midterm / final test lessons: M<book>-MID-L1 / M<book>-FIN-L1
  const t = /^M(\d+)-(MID|FIN)\b/.exec(d.code || '');
  if (t) return { _id: d._id, label: `Mindset ${t[1]} · ${d.title}`, meta: `Mindset ${t[1]} · Bài thi` };
  const m = /^M(\d+)-U(\d+)-L(\d+)/.exec(d.code || '');
  if (!m) return { _id: d._id, label: d.title, meta: d.moduleCode || '' };
  const unit = `Mindset ${m[1]} · Unit ${Number(m[2])}`;
  return { _id: d._id, label: `${unit} · Buổi ${m[3]} — ${d.title}`, meta: unit };
}

// IELTS Speaking — one course per Student's Book, all in one homework type
// (speaking_course_lesson). Lesson codes: SP<book>-L<nn>.
const SPEAKING_COURSES = ['SPEAKING-1', 'SPEAKING-2', 'SPEAKING-3'];
function speakingLessonRow(d) {
  const m = /^SP(\d)-L\d+/.exec(d.code || '');
  if (!m) return { _id: d._id, label: d.title, meta: d.moduleCode || '' };
  const p = /-P(\d)$/.exec(d.moduleCode || '');
  const book = `Speaking Quyển ${m[1]}`;
  return { _id: d._id, label: `${book} · ${d.title}`, meta: p ? `${book} · ${p[1] === '4' ? 'Phụ lục' : `Giai đoạn ${p[1]}`}` : book };
}

// IELTS Writing — one course per printed book, all in one homework type
// (writing_course_lesson). Lesson codes: WR<book>-L<nn> | -TEST | -PB…
const WRITING_COURSES = ['WRITING-1', 'WRITING-2', 'WRITING-3'];
// the cheat-sheet appendix has nothing to hand in → not a homework choice
const WRITING_LESSON_FILTER = { published: true, $or: [{ exerciseCount: { $gt: 0 } }, { 'practiceLinks.0': { $exists: true } }] };
function writingLessonRow(d) {
  const m = /^WR(\d)-/.exec(d.code || '');
  if (!m) return { _id: d._id, label: d.title, meta: d.moduleCode || '' };
  const p = /-M(\d)$/.exec(d.moduleCode || '');
  const book = `Writing Quyển ${m[1]}`;
  return { _id: d._id, label: `${book} · ${d.title}`, meta: p ? `${book} · ${p[1] === '5' ? 'Phụ lục' : `Phần ${p[1]}`}` : book,
    // printed pages of the Student's Book, shown next to the row in the picker
    ...(d.page ? { pages: d.pageEnd > d.page ? `${d.page}–${d.pageEnd}` : String(d.page) } : {}) };
}

// 🎤 Speaking part of a Mindset midterm / final test (mindset_exam_speaking):
// one picker row per exam lesson that has a Speaking part.
function mindsetExamSpeakingRow(d, cfg) {
  const t = /^M(\d+)-(MID|FIN)\b/.exec(d.code || '');
  const book = t ? `Mindset ${t[1]}` : 'Mindset';
  return { _id: d._id, label: `${book} · ${d.title} · 🎤 Speaking`,
    meta: `${book} · Bài thi${cfg && cfg.enabled === false ? ' · Speaking đang tắt' : ''}` };
}

// Done = a Speaking run of that test (SpeakingAttempt.courseExam = lesson
// code) since the assignment in which EVERY question was answered — the
// same "really said something" bar as a homework topic set (the page's
// seqAnswerCounts: ≥ 3 words). Owner 2026-12-18: handing it in with every
// question answered is enough — no band, and no need to wait for the AI.
const MINDSET_SPEAKING_MIN_WORDS = 3;
function mindsetSpeakingAnswered(r) {
  const answers = Array.isArray(r.sessionAnswers) ? r.sessionAnswers : [];
  const said = answers.filter((a) => speakingWordCount(a && a.transcript) >= MINDSET_SPEAKING_MIN_WORDS).length;
  return { said, total: answers.length, complete: answers.length > 0 && said === answers.length };
}
async function checkMindsetExamSpeaking(studentId, ids, since) {
  const out = new Map();
  const lessons = await memoDocs('WT1Lesson', ids,
    (need) => WT1Lesson.find({ _id: { $in: need } }).select('_id code practiceLinks exerciseCount exam.kind').lean());
  const idOf = new Map(lessons.map((l) => [l.code, String(l._id)]));
  if (!idOf.size) return out;
  const q = { userId: studentId, courseExam: { $in: [...idOf.keys()] } };
  if (since) q.createdAt = { $gte: since };
  const rows = await SpeakingAttempt.find(q).sort({ createdAt: -1 }).limit(100)
    .select('_id createdAt courseExam sessionAnswers.transcript').lean().catch(() => []);
  for (const r of rows) {
    const id = idOf.get(r.courseExam);
    if (!id) continue;
    const { said, total, complete } = mindsetSpeakingAnswered(r);
    const prev = out.get(id);
    // newest first: keep the latest complete run, else the latest run
    if (!prev || (complete && !prev.completed)) {
      out.set(id, { completed: complete, completedAt: r.createdAt, attemptId: String(r._id),
        ...(total ? { scorePercent: Math.round((said / total) * 100) } : {}) });
    }
  }
  return out;
}

const REGISTRY = {
  reading_test: {
    label: 'Full đề Reading',
    catalog: { model: ReadingTest, filter: { isActive: true }, sort: { testNumber: -1 }, select: 'name testNumber',
      shape: (d) => ({ _id: d._id, label: d.name, meta: `Test ${d.testNumber}` }) },
    attempt: { model: TestAttempt, userField: 'userId', idField: 'testId', filter: { status: 'completed' } },
    scoreGate: { fields: 'correctCount totalQuestions', passPercent: PRACTICE_PASS_PERCENT, percent: (d) => (d.totalQuestions ? (d.correctCount / d.totalQuestions) * 100 : 0) },
  },
  listening_test: {
    label: 'Full đề Listening',
    catalog: { model: ListeningTest, filter: { isActive: true }, sort: { testNumber: -1 },
      // only what shape + decorate read — whole tests (questions, transcripts)
      // are ~8MB for 140 tests and made the mock picker hang ~90s.
      select: 'name testNumber sections.partNumber sections.title',
      shape: (d) => ({ _id: d._id, label: d.name, meta: `Test ${d.testNumber}` }),
      // partsPickable: every section has its own audio, so the teacher can
      // assign just some sections (same rule as the student's "Chọn phần làm").
      decorate: async (rows, docs) => {
        const listeningService = require('./listeningService'); // lazy — heavy module
        const keys = await listeningService.sectionAudioKeys();
        const ok = new Set(docs.filter((d) => listeningService.testPartsPickable(d, keys)).map((d) => String(d._id)));
        for (const row of rows) row.partsPickable = ok.has(String(row._id));
      } },
    attempt: { model: ListeningAttempt, userField: 'userId', idField: 'testId', filter: { status: 'completed' } },
    scoreGate: { fields: 'correctCount totalQuestions', passPercent: PRACTICE_PASS_PERCENT, percent: (d) => (d.totalQuestions ? (d.correctCount / d.totalQuestions) * 100 : 0) },
  },
  reading_practice: {
    label: 'Bài lẻ Reading (Passage)',
    catalog: { model: Passage, filter: { isActive: true }, sort: { createdAt: -1 },
      // only what shape reads — whole passages (text, questions, explanations)
      // for ~620 rows made the homework picker hang ~110s.
      select: 'title category',
      shape: (d) => ({ _id: d._id, label: d.title, meta: d.category }) },
    attempt: { model: ReadingPracticeAttempt, userField: 'userId', idField: 'passageId', filter: COUNTABLE_ATTEMPT },
    scoreGate: { fields: 'correctCount totalQuestions', passPercent: PRACTICE_PASS_PERCENT, percent: (d) => (d.totalQuestions ? (d.correctCount / d.totalQuestions) * 100 : 0) },
  },
  listening_practice: {
    label: 'Bài lẻ Listening (Section)',
    catalog: { model: ListeningSection, filter: { isActive: true }, sort: { createdAt: -1 }, sectionSearch: true,
      // only what shape reads — whole sections (questions, transcripts, word
      // timings) for ~660 rows made the homework picker hang ~120s.
      select: 'title partNumber',
      shape: (d) => ({ _id: d._id, label: d.title, meta: d.partNumber ? `Part ${d.partNumber}` : '' }) },
    attempt: { model: ListeningPracticeAttempt, userField: 'userId', idField: 'sectionId', filter: COUNTABLE_ATTEMPT },
    scoreGate: { fields: 'correctCount totalQuestions', passPercent: PRACTICE_PASS_PERCENT, percent: (d) => (d.totalQuestions ? (d.correctCount / d.totalQuestions) * 100 : 0) },
  },
  // Gap-fill on a listening section (listening.html "Gap-fill" screen). Only
  // sections whose gap-fill an admin reviewed and published are pickable —
  // the same set students see (listeningService.listGapFillSections).
  listening_gapfill: {
    label: 'Bài lẻ Listening (Gap-fill)',
    catalog: { model: ListeningSection, filter: { isActive: true, gapFillPublished: true }, sort: { createdAt: -1 }, sectionSearch: true,
      select: 'title partNumber gapFillAnswers', // only what shape reads (see listening_practice)
      shape: (d) => ({ _id: d._id, label: d.title,
        meta: [d.partNumber ? `Part ${d.partNumber}` : '', `${(d.gapFillAnswers || []).length} chỗ trống`].filter(Boolean).join(' · ') }) },
    attempt: { model: GapFillAttempt, userField: 'userId', idField: 'sectionId', filter: {} },
    scoreGate: {
      fields: 'correctCount totalBlanks',
      percent: (d) => (d.totalBlanks ? (d.correctCount / d.totalBlanks) * 100 : 0),
      pass: gapFillPasses,
    },
  },
  // A Listening section's sentence-by-sentence dictation — only sections that
  // have dictation sentences, the same set the Dictation page lists
  // (listeningService.listDictationSections: course sections excluded,
  // dictation-only full-test parts included).
  dictation: {
    label: 'Dictation (Section)',
    catalog: { model: ListeningSection, filter: { isActive: true, 'dictationSentences.0': { $exists: true }, courseRef: { $in: [null, ''] } },
      sort: { partNumber: 1, title: 1 }, sectionSearch: true,
      // only what shape reads; one small field per sentence is enough to count them
      select: 'title partNumber isActualTest dictationSentences.start',
      shape: (d) => ({ _id: d._id, label: d.title,
        meta: [d.partNumber ? `Part ${d.partNumber}` : '', d.isActualTest ? 'Actual Test' : '', (d.dictationSentences || []).length ? `${d.dictationSentences.length} câu` : ''].filter(Boolean).join(' · ') }) },
    attempt: { model: DictationAttempt, userField: 'userId', idField: 'sectionId', filter: {} },
    scoreGate: { fields: 'correctCount totalSentences', passPercent: PRACTICE_PASS_PERCENT, percent: (d) => (d.totalSentences ? (d.correctCount / d.totalSentences) * 100 : 0) },
  },
  // "Đánh vần tên" / "Số dài & mã số" sets on the Dictation page
  // (DictationAttempt with drillId). Linked by slug (?drill=).
  dictation_drill: {
    label: 'Dictation – Đánh vần tên / Số & mã số',
    catalog: { model: DictationDrill, filter: { isPublished: true }, sort: { category: -1, order: 1 },
      shape: (d) => ({ _id: d._id, label: d.title,
        meta: [d.category === 'spelling' ? '🔤 Đánh vần tên' : '🔢 Số & mã số', `${(d.items || []).length} câu`].join(' · ') }),
      deepLinkKey: (d) => d.slug },
    attempt: { model: DictationAttempt, userField: 'userId', idField: 'drillId', filter: {} },
    scoreGate: { fields: 'correctCount totalSentences', passPercent: PRACTICE_PASS_PERCENT, percent: (d) => (d.totalSentences ? (d.correctCount / d.totalSentences) * 100 : 0) },
  },
  writing_exam: {
    label: 'Full đề Writing (Task 1+2)',
    catalog: { model: WritingExam, filter: { isActive: true }, sort: { createdAt: -1 },
      shape: (d) => ({ _id: d._id, label: d.name, meta: '', isCustom: !!d.isCustom }),
      // "Đề tự ghép": say which Task 1 + Task 2 it pairs (dạng đề of each).
      decorate: async (rows, docs) => {
        const custom = docs.filter((d) => d.task1Id || d.task2Id);
        if (!custom.length) return;
        const [t1s, t2s] = await Promise.all([
          WritingTask1.find({ _id: { $in: custom.map((d) => d.task1Id).filter(Boolean) } }).select('chartType prompt').lean(),
          WritingTask2.find({ _id: { $in: custom.map((d) => d.task2Id).filter(Boolean) } }).select('essayType prompt').lean(),
        ]);
        const t1 = new Map(t1s.map((t) => [String(t._id), t]));
        const t2 = new Map(t2s.map((t) => [String(t._id), t]));
        docs.forEach((d, i) => {
          if (!d.task1Id && !d.task2Id) return;
          const a = t1.get(String(d.task1Id));
          const b = t2.get(String(d.task2Id));
          rows[i].meta = ['🧩 Tự ghép',
            `T1: ${(a && T1_CHART_LABEL[a.chartType]) || (a ? 'Task 1' : 'đã xoá')}`,
            `T2: ${(b && T2_TYPE_LABEL[b.essayType]) || (b ? 'Task 2' : 'đã xoá')}`].join(' · ');
          rows[i].task1Prompt = a ? String(a.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
          rows[i].task2Prompt = b ? String(b.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 160) : '';
        });
      } },
    attempt: { model: WritingAttempt, userField: 'userId', idField: 'examId', filter: COUNTABLE_ATTEMPT },
    // No score gate (AI-graded band, not a %) — but a submission only counts
    // once BOTH tasks meet their real minimum word count, not just "clicked
    // submit" (an exam attempt always carries both wordCount1 and wordCount2).
    wordCountGate: {
      fields: 'wordCount1 wordCount2',
      ok: (d) => (d.wordCount1 || 0) >= MIN_WORDS.task1 && (d.wordCount2 || 0) >= MIN_WORDS.task2,
    },
  },
  // Standalone "Chọn đề Task 1/2" practice prompts (writing.html) — distinct
  // from writing_exam (the timed full Task1+2 exam) and task1_lesson (the
  // structured WT1 course). No score gate (AI-graded IELTS band 0–9, same as
  // speaking — see PASS_PERCENT's comment), but wordCountGate below still
  // requires actually meeting the task's real minimum, not just submitting.
  task1_practice: {
    label: 'Đề Task 1 (Đề lẻ)',
    catalog: { select: 'prompt chartType imageUrl', model: WritingTask1, filter: { isActive: true }, sort: { createdAt: -1 },
      // chartType / imageUrl: the "Tự ghép đề Writing" picker filters + previews by them.
      shape: (d) => ({ _id: d._id, label: String(d.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 90),
        meta: T1_CHART_LABEL[d.chartType] || '', chartType: d.chartType || '', imageUrl: d.imageUrl || '' }) },
    attempt: { model: WritingAttempt, userField: 'userId', idField: 'task1Id', filter: { submissionType: 'practice', ...COUNTABLE_ATTEMPT } },
    wordCountGate: { fields: 'wordCount1', ok: (d) => (d.wordCount1 || 0) >= MIN_WORDS.task1 },
    equivalence: { model: WritingTask1 },
  },
  task2_practice: {
    label: 'Đề Task 2 (Đề lẻ)',
    catalog: { select: 'prompt essayType', model: WritingTask2, filter: { isActive: true }, sort: { createdAt: -1 },
      // t2Type (type01–07, not Task2Topic's essayType keys): "Tự ghép đề" filter.
      shape: (d) => ({ _id: d._id, label: String(d.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 90),
        meta: T2_TYPE_LABEL[d.essayType] || '', t2Type: d.essayType || '' }) },
    attempt: { model: WritingAttempt, userField: 'userId', idField: 'task2Id', filter: { submissionType: 'practice', ...COUNTABLE_ATTEMPT } },
    wordCountGate: { fields: 'wordCount2', ok: (d) => (d.wordCount2 || 0) >= MIN_WORDS.task2 },
    equivalence: { model: WritingTask2 },
  },
  task2: {
    label: 'Task 2 Luyện đề tuần',
    // task2-practice.html only jumps straight to a topic when it has BOTH
    // ?week & ?topicId (loadWeeks: `if (urlWeek && urlTopicId)`), so snapshot
    // the week into resourceCode at assign time. Without this the homework "Bắt đầu" link had no
    // params and just dumped the student on the week picker.
    catalog: { select: 'topicName week essayType', model: Task2Topic, filter: { isActive: true }, sort: { week: 1, orderIndex: 1 },
      // essayType: shown as a badge + filter in the admin assign picker.
      shape: (d) => ({ _id: d._id, label: d.topicName, meta: d.week ? `Week ${d.week}` : '', essayType: d.essayType || '' }),
      deepLinkKey: (d) => String(d.week || '') },
    attempt: { model: Task2Attempt, userField: 'userId', idField: 'topicId', filter: {} },
    scoreGate: {
      fields: 'correctCount totalQuestions scorePercentage',
      percent: (d) => (d.scorePercentage != null ? d.scorePercentage : (d.totalQuestions ? (d.correctCount / d.totalQuestions) * 100 : 0)),
    },
    // A partial session (do 2 easy questions, hit "Xem kết quả") posts an
    // attempt whose scorePercentage is 2/2 = 100% — enough to clear the
    // scoreGate above even though the student never did the topic. Require
    // the passing attempt to also have covered most of the topic's
    // questions in one sitting. `arrayField` is the question bank on the
    // catalog doc; `minRatio` of it must be present in attempt.totalQuestions.
    coverage: { model: Task2Topic, arrayField: 'questions', field: 'totalQuestions', minRatio: 0.8 },
    // The weekly lesson's last step is the full essay ("Nộp bài chấm AI" /
    // "Viết bài ngay" → writing.html, saved as a WritingAttempt on the topic's
    // WritingTask2). Submitting it — at the real 250-word minimum — also
    // completes the item; the quiz rule above alone never did for the lesson
    // flow, whose "Dịch câu" step only runs the sentence-building questions in
    // chunks, so no single sitting reaches the coverage bar (prod 2026-10-21:
    // 8 students had submitted the essay and the homework stayed unticked).
    essay: true,
    // Admin rule (2026-10-31): a weekly Task 2 homework is only "hoàn thành"
    // once the essay is written and handed in at ≥ MIN_WORDS.task2 — passing
    // the sentence quiz alone no longer ticks it. The quiz score is still
    // reported (scorePercent) for display.
    essayOnly: true,
  },
  speaking: {
    label: 'Speaking (Câu hỏi)',
    catalog: { model: SpeakingQuestion, filter: { isActive: true }, sort: { part: 1, createdAt: -1 },
      shape: (d) => ({ _id: d._id, label: `Part ${d.part}: ${String(d.question || '').slice(0, 70)}`, meta: d.topic || '' }) },
    attempt: { model: SpeakingAttempt, userField: 'userId', idField: 'questionId', filter: {} },
    // See speakingAttemptCounts — a real spoken answer counts, whatever band.
    bandGate: {
      fields: 'status aiFeedback.overallBand transcript',
      ok: speakingAttemptCounts,
    },
  },
  // One row per Part 1 topic (all its questions) or per Part 2 card (the
  // card + its topic's Part 3) — resourceId is the set's anchor question,
  // see speakingService.getTopicSet. The student answers the whole set in
  // one run (speaking.html?topicSet=<id>); see checkSpeakingTopicSets.
  speaking_topic: {
    label: 'Speaking forecast (Theo topic)',
    catalog: { model: SpeakingQuestion, filter: { isActive: true, part: { $in: [1, 2] } },
      shape: (d) => ({ _id: d._id, label: speakingSvc().topicSetLabel(d), meta: d.topic || '' }),
      list: ({ words, extraFilters }) => speakingSvc().listTopicSets({ part: extraFilters.part || null, words }) },
    attempt: { check: checkSpeakingTopicSets },
  },
  grammar: {
    label: 'Essential Grammar',
    // essential-grammar.html picks which lesson to open from ?lesson=<lessonKey>
    // (falling back to localStorage's last-viewed lesson, then the very first
    // lesson by orderIndex, if no key is given) — without deepLinkKey here,
    // resourceCode was never populated and the student's "Bắt đầu" link opened
    // whatever lesson that fallback chain landed on instead of the one assigned.
    // meta = the lesson's group (Tenses, Writing Foundation, …) — the admin
    // picker filters by it to assign a whole group / every lesson at once.
    catalog: { select: 'title category lessonKey', model: EssentialGrammarLesson, filter: { isActive: true }, sort: { orderIndex: 1 },
      shape: (d) => ({ _id: d._id, label: d.title, meta: d.category || '' }),
      deepLinkKey: (d) => d.lessonKey },
    attempt: { model: EssentialGrammarAttemptLog, userField: 'userId', idField: 'lessonId', filter: {} },
    // Owner's rule (2026-11-11): the lesson must be finished — every graded
    // question answered (blanks no longer just "count as wrong") — AND ≥ 70%
    // correct. `answered` is null on logs saved before it was recorded.
    scoreGate: {
      fields: 'correct total answered',
      percent: (d) => (d.total ? (d.correct / d.total) * 100 : 0),
      pass: (d) => d.total > 0
        && (d.answered == null || d.answered >= d.total)
        && (d.correct / d.total) * 100 >= PASS_PERCENT,
    },
  },
  vocabulary_lesson: {
    label: 'Học Vocab Topics',
    catalog: { select: 'title difficulty targetClass', model: VocabularyLesson, filter: {}, sort: { createdAt: -1 },
      shape: (d) => ({ _id: d._id, label: d.title, meta: [d.difficulty, d.targetClass && `Lớp ${d.targetClass}`].filter(Boolean).join(' · ') }) },
    attempt: { model: VocabularyLessonAttemptLog, userField: 'userId', idField: 'lessonId', filter: {} },
    scoreGate: { fields: 'correct total', percent: (d) => (d.total ? (d.correct / d.total) * 100 : 0) },
  },
  mock_test: {
    label: 'Full Mock Test (4 kỹ năng)',
    catalog: null, // synthetic — a single pickable entry, no id
    attempt: { model: MockTestAttempt, userField: 'userId', idField: null, filter: { status: 'completed' } },
  },
  // speaking.html's "Thi thử Speaking đầy đủ" (Part 1 + 2 + 3). Its questions
  // are drawn at random per run in the browser (composeFullMockQueue), so
  // like mock_test there's no id to pick — any full-mock run since the
  // assignment counts. The finished run is saved as ONE SpeakingAttempt with
  // topic 'Full Mock Test' (finishSequentialSession), held to the same
  // "really answered" bar as a single speaking question.
  speaking_full_mock: {
    label: 'Speaking thi thử full (Part 1+2+3)',
    catalog: null,
    syntheticMeta: 'Đề ngẫu nhiên Part 1 + 2 + 3',
    attempt: { model: SpeakingAttempt, userField: 'userId', idField: null, filter: { topic: 'Full Mock Test' } },
    bandGate: { fields: 'status aiFeedback.overallBand transcript', ok: speakingAttemptCounts },
  },
  task1_lesson: {
    label: 'Khóa Task 1 Writing (Buổi học)',
    // WT1Lesson's real Mongo _id is used as the assignment's resourceId (so
    // it fits the same ObjectId-keyed schema every other type uses), but the
    // course itself tracks progress by `code` — a re-seeding-safe id, not
    // _id (see WT1Lesson.js/WT1Progress.js) — and that's also what the
    // student-facing deep link (writing-task1.html?lesson=<code>) needs.
    // deepLinkKey lets the controller snapshot that at assign time
    // (Assignment.resources[].resourceCode) without every other type's
    // labelFor/resourceExists plumbing having to know about it.
    // courseScope: the WT2 and Speaking courses reuse this exact stack and
    // their lessons live in the SAME WT1Lesson collection (see wt1Service
    // COURSES) — without scoping, the picker would list all three and a
    // "Buổi 1" from Speaking would deep-link into writing-task1.html.
    // WT1Lesson has no courseCode of its own; it's only reachable through
    // WT1Module.courseCode, so the scope is resolved to a moduleCode $in.
    catalog: { select: 'title isTest moduleCode code', model: WT1Lesson, filter: { published: true }, courseScope: 'IELTS-W-T1',
      sort: { moduleCode: 1, order: 1 },
      shape: (d) => ({ _id: d._id, label: d.title, meta: d.isTest ? 'Test' : (d.moduleCode || '') }),
      deepLinkKey: (d) => d.code },
    // A lesson mixes objective (quiz) AND AI-graded essay exercises. Done =
    // WT1Progress.completedAt (set once EVERY exercise has been attempted —
    // wt1Service.js's _recompute/allDone) AND the objective exercises'
    // average >= PASS_PERCENT — see checkCompleted's `custom` branch.
    attempt: { model: WT1Progress, custom: true },
  },
  // The WT2 and Speaking "khóa học" pages (writing-task2-course.html /
  // /app/speaking-1|2|3) are the SAME multi-tier stack as task1_lesson —
  // their lessons live in WT1Lesson, progress in WT1Progress (by lessonCode,
  // course-agnostic) — just a different courseScope and a different
  // student-facing page for the deep link. checkCompleted's `custom` branch
  // is already course-agnostic so nothing there needs to change.
  task2_course_lesson: {
    label: 'Khóa Task 2 Writing (Buổi học)',
    catalog: { select: 'title isTest moduleCode code', model: WT1Lesson, filter: { published: true }, courseScope: 'IELTS-W-T2',
      sort: { moduleCode: 1, order: 1 },
      shape: (d) => ({ _id: d._id, label: d.title, meta: d.isTest ? 'Test' : (d.moduleCode || '') }),
      deepLinkKey: (d) => d.code },
    attempt: { model: WT1Progress, custom: true },
  },
  writing_course_lesson: {
    label: 'Khóa Writing theo sách (Buổi học)',
    catalog: { select: 'title isTest moduleCode code', model: WT1Lesson, filter: WRITING_LESSON_FILTER, courseScope: WRITING_COURSES,
      sort: { moduleCode: 1, order: 1 },
      shape: writingLessonRow,
      deepLinkKey: (d) => d.code,
      list: async ({ words }) => {
        const docs = await WT1Lesson.find({ ...WRITING_LESSON_FILTER, moduleCode: { $in: await wt1ModuleCodesForCourse(WRITING_COURSES) } })
          .select('_id code title moduleCode order page pageEnd').sort({ moduleCode: 1, order: 1 }).lean();
        return docs.map((d) => ({ ...writingLessonRow(d), resourceCode: d.code }))
          .filter((row) => words.every((re) => re.test(`${row.label} ${row.meta}`)));
      } },
    attempt: { model: WT1Progress, custom: true },
  },
  speaking_course_lesson: {
    label: 'Khóa học Speaking (Buổi học)',
    catalog: { select: 'title isTest moduleCode code', model: WT1Lesson, filter: { published: true }, courseScope: SPEAKING_COURSES,
      sort: { moduleCode: 1, order: 1 },
      shape: speakingLessonRow,
      deepLinkKey: (d) => d.code,
      // searched by the built label too ("quyển 2 buổi 5"), like Mindset
      list: async ({ words }) => {
        const docs = await WT1Lesson.find({ published: true, moduleCode: { $in: await wt1ModuleCodesForCourse(SPEAKING_COURSES) } })
          .select('_id code title moduleCode order').sort({ moduleCode: 1, order: 1 }).lean();
        return docs.map((d) => ({ ...speakingLessonRow(d), resourceCode: d.code }))
          .filter((row) => words.every((re) => re.test(`${row.label} ${row.meta}`)));
      } },
    attempt: { model: WT1Progress, custom: true },
  },
  // Mindset for IELTS (mindset-<level>.html) — every level in one type; the
  // lesson code's M<level>- prefix picks the student page for the deep link.
  // Label/meta are built from the lesson code (M<book>-U<nn>-L<n>) so the
  // teacher sees "Mindset 1 · Unit 3 · Buổi 2 — 📖 Reading…" and can filter
  // or "Chọn tất cả" by meta "Mindset 1 · Unit 3"; `list` searches those
  // words too ("mindset 2 unit 5"), which live in no DB field.
  mindset_course_lesson: {
    label: 'Khóa Mindset (Buổi học)',
    catalog: { model: WT1Lesson, filter: { published: true }, courseScope: MINDSET_COURSES,
      sort: { moduleCode: 1, order: 1 },
      shape: mindsetLessonRow,
      deepLinkKey: (d) => d.code,
      list: async ({ words }) => {
        const docs = await WT1Lesson.find({ published: true, moduleCode: { $in: await wt1ModuleCodesForCourse(MINDSET_COURSES) } })
          .select('_id code title moduleCode order').sort({ moduleCode: 1, order: 1 }).lean();
        return docs.map((d) => ({ ...mindsetLessonRow(d), resourceCode: d.code }))
          .filter((row) => words.every((re) => re.test(`${row.label} ${row.meta}`)));
      } },
    attempt: { model: WT1Progress, custom: true },
  },
  // 🎤 The Speaking part of a Mindset midterm / final test (no access code,
  // services/courseExamSpeakingService.js) — the student link opens it on
  // /app/speaking?mindsetExam=<code>; see checkMindsetExamSpeaking.
  mindset_exam_speaking: {
    label: 'Speaking bài thi Mindset (Giữa kỳ / Cuối kỳ)',
    catalog: { model: WT1Lesson, filter: { published: true, code: /^M\d+-(MID|FIN)-/ }, courseScope: MINDSET_COURSES,
      sort: { moduleCode: 1, order: 1 },
      shape: (d) => mindsetExamSpeakingRow(d),
      deepLinkKey: (d) => d.code,
      list: async ({ words }) => {
        const docs = await WT1Lesson.find({ published: true, code: /^M\d+-(MID|FIN)-/, moduleCode: { $in: await wt1ModuleCodesForCourse(MINDSET_COURSES) } })
          .select('_id code title moduleCode order').sort({ moduleCode: 1, order: 1 }).lean();
        const speaking = require('./courseExamSpeakingService'); // lazy — cycle-safe
        const rows = [];
        for (const d of docs) {
          const cfg = await speaking.configOf(d.code);
          if (cfg) rows.push({ ...mindsetExamSpeakingRow(d, cfg), resourceCode: d.code });
        }
        return rows.filter((row) => words.every((re) => re.test(`${row.label} ${row.meta}`)));
      } },
    attempt: { check: checkMindsetExamSpeaking },
  },
  // Shadowing (Video) — Shadowing score of the whole lesson >= 70%
  // (checkShadowing; opened = done for homework given before 2026-12-06).
  // `category` lets the admin picker filter to the Speaking videos.
  shadowing: {
    label: 'Shadowing (Video)',
    catalog: { select: 'title category level slug', model: ShadowingLesson, filter: { isPublished: true }, sort: { order: 1, createdAt: 1 },
      shape: (d) => ({ _id: d._id, label: d.title, category: d.category, meta: [ShadowingLesson.CATEGORY_LABELS[d.category] || d.category, d.level].filter(Boolean).join(' · ') }),
      deepLinkKey: (d) => d.slug },
    attempt: { check: checkShadowing, priorCounts: true },
  },
  // ── "Mở xem là xong" — opened = done (VIEW_TYPES) ──
  listening_tip: { label: 'Listening Tips (Bài giảng)', catalog: tipCatalog(ListeningTip), attempt: viewAttempt('listening_tip') },
  reading_tip:   { label: 'Reading Tips (Bài giảng)',   catalog: tipCatalog(ReadingTip),   attempt: viewAttempt('reading_tip') },
  writing_tip:   { label: 'Writing Tips (Bài giảng)',   catalog: tipCatalog(WritingTip),   attempt: viewAttempt('writing_tip') },
  speaking_tip:  { label: 'Speaking Tips (Bài giảng)',  catalog: tipCatalog(SpeakingTip),  attempt: viewAttempt('speaking_tip') },
  // Vocab Topics / Paraphrase units (dashboard.html?view=unit&unit=N).
  vocab_unit: {
    label: 'Học Paraphrase (Unit)',
    catalog: { select: 'title unitNumber type', model: VocabUnit, filter: { isActive: true }, sort: { sortOrder: 1, unitNumber: 1 },
      shape: (d) => ({ _id: d._id, label: `Unit ${d.unitNumber}: ${d.title}`, meta: d.type === 'paraphrase' ? 'Paraphrase' : 'Vocab' }),
      deepLinkKey: (d) => String(d.unitNumber) },
    attempt: viewAttempt('vocab_unit'),
  },
  // ── score-based, attempts not keyed by an ObjectId — custom `check` ──
  task2_template: {
    label: 'Task 2 Templates',
    catalog: { model: Task2Template, filter: { isActive: true }, sort: { level: 1, orderIndex: 1 },
      // The level is part of the label: Band 6+ and Band 7+ are separate
      // homework items with the same type name, and the label is what the
      // student's homework list shows.
      shape: (d) => {
        const lvl = d.level === 'band6' ? 'Band 6+' : 'Band 7+';
        return { _id: d._id, label: `${[d.label, d.name].filter(Boolean).join(' – ')} (${lvl})`, meta: '' };
      },
      deepLinkKey: (d) => `${d.typeId}||${d.level || 'band7'}` },
    attempt: { check: checkTask2Templates },
  },
  writing_practice: {
    label: 'Viết câu giao tiếp (Chủ đề)',
    catalog: { model: WPTopic, filter: { isActive: true }, sort: { orderIndex: 1 },
      shape: (d) => ({ _id: d._id, label: d.titleVi ? `${d.titleVi} (${d.title})` : d.title, meta: '' }),
      deepLinkKey: (d) => d.key },
    attempt: { check: checkWritingPractice },
  },
  task1_skill: {
    label: 'Task 1 Grammar (Luyện theo kỹ năng · 10 câu)',
    catalog: { static: T1_SKILL_ROWS,
      shape: (d) => ({ _id: d._id, label: `Task 1 Practice: ${d.name}`, meta: '' }),
      deepLinkKey: (d) => d.code },
    attempt: { check: checkTask1Skills },
  },
  // Task 1 Grammar Bộ 1 + Bộ 2 in one row per skill — task1-practice.html
  // ?skill=<code> opens every exercise of the skill. Skills hold 13–36
  // exercises, so rows carry no fixed count.
  task1_grammar: {
    label: 'Task 1 Grammar (Làm hết Bộ 1 + Bộ 2)',
    catalog: { static: T1_GRAMMAR_ROWS,
      shape: (d) => ({ _id: d._id, label: `Task 1 Grammar: ${d.name}`, meta: '' }),
      deepLinkKey: (d) => d.code },
    attempt: { check: checkTask1Grammar },
  },
  // Bộ 2 only (task1-practice.html?set=set2) — no longer in the picker
  // (merged into task1_grammar), kept so homework given before still ticks.
  task1_grammar_set2: {
    label: 'Task 1 Grammar – Bộ 2 (mới)',
    catalog: { static: T1_SET2_ROWS,
      shape: (d) => ({ _id: d._id, label: `Task 1 Grammar Bộ 2: ${d.name}`, meta: d.code === 'all' ? '35 câu' : '5 câu' }),
      deepLinkKey: (d) => d.code },
    attempt: { check: checkTask1Set2 },
  },
  // Speaking Part 2 · 7 câu chuyện gốc (speaking-part2.html) — one row per
  // master story (fixed list, stable made-up ids like task1_skill). Passed
  // once the story is >= 70% learnt — nhại (shadowing) + dịch over its 7
  // khung; like a course lesson, a story learnt before the assignment counts
  // (priorCounts).
  speaking_part2: {
    label: 'Part 2 · 7 câu chuyện gốc',
    catalog: { static: speakingPart2Service.STORY_ROWS,
      shape: (d) => ({ _id: d._id, label: `Speaking Part 2: ${d.name}`, meta: '' }),
      deepLinkKey: (d) => d.code },
    attempt: { check: (studentId, ids) => speakingPart2Service.checkCompletion(studentId, ids), priorCounts: true },
  },
};

const TYPES = Object.keys(REGISTRY);

function isValidType(t) {
  return Object.prototype.hasOwnProperty.call(REGISTRY, t);
}

// Course lessons (the WT1-stack `custom` types) count a completion from
// before the assignment existed — see the `custom` branch of checkCompleted.
function countsPriorCompletion(t) {
  return !!(REGISTRY[t] && REGISTRY[t].attempt && (REGISTRY[t].attempt.custom || REGISTRY[t].attempt.priorCounts));
}

// A stricter pass rule only binds homework given AFTER it went live (owner,
// 2026-11-11: "đã tick thì giữ tick, luật mới chỉ áp dụng cho các lần giao
// sau"). Course lessons gained the quiz ≥70% bar at this moment; homework
// given before it still passes on the old rule (`legacyCompleted`: every
// exercise done).
const COURSE_SCORE_RULE_FROM = new Date('2026-11-11T08:23:36Z'); // 15:23:36 +07

// Does checkCompleted's hit satisfy THIS assignment's item? Applies the
// "only count attempts since the assignment" window (course lessons and other
// priorCounts types are exempt) and the old-rule grace above.
function hitPasses(hit, resourceType, assignmentCreatedAt) {
  if (!hit) return false;
  const created = new Date(assignmentCreatedAt);
  const passes = hit.completed || (hit.legacyCompleted && created < (hit.legacyUntil || COURSE_SCORE_RULE_FROM));
  if (!passes) return false;
  // Old-rule pass of Shadowing (opened): still only an opening since the
  // assignment counts, as before (the score rule itself counts prior practice).
  if (!hit.completed && hit.legacyUntil && new Date(hit.completedAt) < created) return false;
  return countsPriorCompletion(resourceType) || new Date(hit.completedAt) >= created;
}

// Teacher resource picker. Returns [{ _id, label, meta }]. For mock_test,
// one synthetic row with _id null. `extraFilters` (e.g. { part, topic } for
// 'speaking') is merged straight into the Mongo query — harmless for types
// whose catalog model has no such field (no doc has a stray null-only path
// to spuriously match), so callers only ever pass it for the types they
// know support it (see getResourceCatalog).
// WT1Lesson (and the WT2/Speaking courses that share its collection) carries
// no courseCode — resolve a course to the set of its module codes so a
// `moduleCode $in [...]` clause can scope a lesson query to one course.
async function wt1ModuleCodesForCourse(courseCode) {
  const mods = await WT1Module.find({ courseCode: Array.isArray(courseCode) ? { $in: courseCode } : courseCode }).select('code').lean();
  return mods.map((m) => m.code);
}

// Hard ceiling for one picker page — above every type's full catalog today
// (largest: ~800 speaking questions), so the admin picker can list a whole
// category instead of silently stopping at the first 100.
const CATALOG_MAX = 2000;

// Search "Vol 2 Test 1" / "cam 18 test 3" in a listening-section picker →
// that full test's parts. Full tests embed copies of their parts, so the
// stand-alone sections are found by part number + title. Spaces and
// punctuation are ignored ("vol2 - test1" works too). null = no test by that name.
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
async function sectionsOfTestNamed(search) {
  const key = squash(search);
  if (key.length < 4) return null;
  const tests = await ListeningTest.find({}).select('name sections.partNumber sections.title').lean();
  const parts = tests.filter((t) => squash(t.name) === key).flatMap((t) => t.sections || []);
  if (!parts.length) return null;
  return { $or: parts.map((p) => ({ partNumber: p.partNumber, title: p.title })) };
}

async function listCatalog(type, search = '', limit = 100, extraFilters = {}) {
  const entry = REGISTRY[type];
  if (!entry) return [];
  if (!entry.catalog) {
    return [{ _id: null, label: entry.label, meta: entry.syntheticMeta || 'Cả lớp làm chung 1 bộ đề' }];
  }
  // Every word must appear somewhere, in any order: "fossil park" finds
  // "Green Mountain Fossil Park".
  // Accents optional ("de" finds "Đề") and numbers whole ("test 1" ≠ "Test 10").
  const words = String(search || '').trim().split(/\s+/).filter(Boolean).slice(0, 8)
    .map((w) => new RegExp(SearchMatch.wordRegexSource(w), 'i'));
  if (entry.catalog.list) return (await entry.catalog.list({ words, extraFilters })).slice(0, Math.min(Number(limit) || 100, CATALOG_MAX));
  if (entry.catalog.static) {
    const { shape, deepLinkKey } = entry.catalog;
    return entry.catalog.static
      .map((d) => ({ ...shape(d), resourceCode: deepLinkKey ? deepLinkKey(d) : '' }))
      .filter((row) => words.every((re) => re.test(row.label)));
  }
  const q = { ...entry.catalog.filter, ...extraFilters };
  if (entry.catalog.courseScope) {
    q.moduleCode = { $in: await wt1ModuleCodesForCourse(entry.catalog.courseScope) };
  }
  if (words.length) {
    // every catalog model has one of these text fields — `prompt` for
    // WritingTask1/2 (task1_practice/task2_practice), which have no name/
    // title/question field at all.
    const fields = ['name', 'title', 'topicName', 'question', 'prompt',
      'label', 'titleVi', 'category']; // Task2Template / WPTopic / Tips
    // Listening sections: also the heading on the question sheet ("Study of
    // Fossil Park" — what a teacher holding the book sees).
    if (entry.catalog.sectionSearch) fields.push('questionGroups.noteConfig.title');
    const byWords = { $and: words.map((re) => ({ $or: fields.map((f) => ({ [f]: re })) })) };
    const byTest = entry.catalog.sectionSearch ? await sectionsOfTestNamed(search) : null;
    q.$or = byTest ? [byWords, byTest] : [byWords];
  }
  let find = entry.catalog.model.find(q);
  if (entry.catalog.select) find = find.select(entry.catalog.select);
  const docs = await find
    .sort(entry.catalog.sort)
    .limit(Math.min(Number(limit) || 100, CATALOG_MAX))
    .lean();
  // resourceCode lets the admin picker preview-link a row whose student page
  // isn't keyed by _id (lesson code / week) — same value buildResources stores.
  const { shape, deepLinkKey, decorate } = entry.catalog;
  const rows = docs.map((d) => (deepLinkKey ? { ...shape(d), resourceCode: deepLinkKey(d) || '' } : shape(d)));
  if (decorate) await decorate(rows, docs);
  return rows;
}

// Verify an internal resource id really exists for its type — called before
// an assignment is saved so a client can't attach a bogus/foreign id.
async function resourceExists(type, resourceId) {
  const entry = REGISTRY[type];
  if (!entry) return false;
  if (!entry.catalog) return resourceId == null; // mock_test: only the null id is valid
  if (!mongoose.isValidObjectId(resourceId)) return false;
  if (entry.catalog.static) return !!staticDoc(entry.catalog, resourceId);
  const scope = {};
  if (entry.catalog.courseScope) {
    scope.moduleCode = { $in: await wt1ModuleCodesForCourse(entry.catalog.courseScope) };
  }
  return !!(await entry.catalog.model.exists({ _id: resourceId, ...entry.catalog.filter, ...scope }));
}

async function labelFor(type, resourceId) {
  const entry = REGISTRY[type];
  if (!entry) return '';
  if (!entry.catalog) return entry.label;
  const doc = entry.catalog.static ? staticDoc(entry.catalog, resourceId) : await entry.catalog.model.findById(resourceId).lean();
  return doc ? entry.catalog.shape(doc).label : '';
}

// For the few types whose student-facing deep link isn't keyed by resourceId
// (task1_lesson links by WT1Lesson.code) — snapshotted onto
// Assignment.resources[].resourceCode at assign time, same pattern as label.
// '' for every other type.
async function deepLinkKeyFor(type, resourceId) {
  const entry = REGISTRY[type];
  if (!entry || !entry.catalog || !entry.catalog.deepLinkKey) return '';
  const doc = entry.catalog.static ? staticDoc(entry.catalog, resourceId) : await entry.catalog.model.findById(resourceId).lean();
  return doc ? entry.catalog.deepLinkKey(doc) : '';
}

// label/resourceCode on an Assignment are snapshots taken at assign time. A
// lesson renumbered later ("Buổi 10" → "Buổi 17") or a Task 2 topic moved to
// another week would otherwise keep showing the old name, and its deep link
// (?week=<old>&topicId=…) would open the wrong week. Overwrites both IN PLACE
// on lean resource objects with the resource's current values — one query
// per type; a deleted resource keeps its snapshot.
async function refreshResourceSnapshots(resources) {
  const idsByType = new Map();
  for (const r of resources) {
    if (r.kind !== 'internal' || !r.resourceId || !REGISTRY[r.resourceType] || !REGISTRY[r.resourceType].catalog
      || REGISTRY[r.resourceType].catalog.static) continue; // static rows never change
    if (!idsByType.has(r.resourceType)) idsByType.set(r.resourceType, new Set());
    idsByType.get(r.resourceType).add(String(r.resourceId));
  }
  const docByKey = new Map();
  await Promise.all([...idsByType].map(async ([type, ids]) => {
    const docs = await REGISTRY[type].catalog.model.find({ _id: { $in: [...ids] } }).lean();
    for (const d of docs) docByKey.set(resourceKey(type, d._id), d);
  }));
  for (const r of resources) {
    const doc = r.kind === 'internal' && docByKey.get(resourceKey(r.resourceType, r.resourceId));
    if (!doc) continue;
    const { catalog } = REGISTRY[r.resourceType];
    const label = catalog.shape(doc).label;
    if (label) r.label = label;
    if (catalog.deepLinkKey) r.resourceCode = catalog.deepLinkKey(doc) || r.resourceCode || '';
  }
  return resources;
}

// Internal homework items whose resource has since been DELETED (a lesson,
// unit, test… removed from the admin) — Set of item _id strings. Such an
// item can never be completed, so the homework status code leaves it out
// instead of counting the whole assignment as missed (and toward the
// class's warning / fail thresholds). Only deletion counts: a hidden /
// unpublished resource may come back, so it is not "gone". Static catalogs
// and catalog-less types (mock_test) never go missing.
async function missingResourceItemIds(resources) {
  const byType = new Map(); // type -> [resource]
  for (const r of resources) {
    const entry = r.kind === 'internal' && r.resourceId && REGISTRY[r.resourceType];
    if (!entry || !entry.catalog || entry.catalog.static || !mongoose.isValidObjectId(r.resourceId)) continue;
    if (!byType.has(r.resourceType)) byType.set(r.resourceType, []);
    byType.get(r.resourceType).push(r);
  }
  const gone = new Set();
  await Promise.all([...byType].map(async ([type, list]) => {
    const ids = [...new Set(list.map((r) => String(r.resourceId)))];
    const found = await REGISTRY[type].catalog.model.find({ _id: { $in: ids } }).select('_id').lean();
    const have = new Set(found.map((d) => String(d._id)));
    for (const r of list) if (!have.has(String(r.resourceId))) gone.add(String(r._id));
  }));
  return gone;
}

// key used to match an assignment resource against a completion result
function resourceKey(type, resourceId) {
  return `${type}:${resourceId || '*'}`;
}

// A mock_test homework item with a fixed class bundle (Assignment
// resources[].mockBundle) is completed by a run started FROM that item —
// matched on the item's own _id, not "any mock". Legacy bundle-less items
// keep the "any completed run" rule.
function isFixedMock(r) {
  return r.resourceType === 'mock_test' && !!(r.mockBundle && r.mockBundle.listeningTestId);
}

// Full Reading/Listening tests can be assigned part by part ("Section 1, 2,
// 4" — Assignment resources[].parts). PART_COUNTS = how many parts each has.
const PART_COUNTS = { reading_test: 3, listening_test: 4 };

// The assigned parts of an item, normalised (sorted, de-duplicated) — null =
// the whole test (also when every part is listed).
function assignedParts(r) {
  const count = PART_COUNTS[r && r.resourceType];
  if (!count || !Array.isArray(r.parts) || !r.parts.length) return null;
  return normalizeParts([...r.parts], count);
}

// key suffix that keeps "Test 5" and "Test 5, Section 1+2" apart
function partsSuffix(parts) {
  return parts && parts.length ? `:p${parts.join(',')}` : '';
}

// Reading / Listening items the teacher can pin to one mode (Assignment
// resources[].examMode): only an attempt made in that mode counts.
// writing_exam too: a full Task 1+2 exam (incl. a teacher's "đề tự ghép").
const MODE_TYPES = new Set(['reading_test', 'listening_test', 'reading_practice', 'listening_practice', 'writing_exam']);
const EXAM_MODES = ['practice', 'simulation'];

// The required mode of an item — null = any mode counts (student picks).
function assignedMode(r) {
  return r && MODE_TYPES.has(r.resourceType) && EXAM_MODES.includes(r.examMode) ? r.examMode : null;
}

// key suffix that keeps "Test 5" and "Test 5, thi thật" apart
function modeSuffix(mode) {
  return mode ? `:m${mode}` : '';
}

// Does an attempt's mode (absent on old rows = practice) count for an item?
function attemptMatchesMode(attemptMode, wanted) {
  return !wanted || (attemptMode || 'practice') === wanted;
}

// Does an attempt (its own `parts`, absent = whole test) count for an item
// assigned with `wanted` parts? Whole-test items need a whole-test attempt; a
// part item takes any attempt that included every assigned part.
function attemptCoversParts(attemptParts, wanted) {
  const done = Array.isArray(attemptParts) && attemptParts.length ? attemptParts.map(Number) : null;
  if (!wanted) return !done;
  return !done || wanted.every((n) => done.includes(n));
}

// Assignment resource -> the item checkCompleted() takes. Callers build their
// internal-item lists through this and look results up with completionKey().
function completionItem(r) {
  return {
    resourceType: r.resourceType, resourceId: r.resourceId, mockItemId: isFixedMock(r) ? r._id : null,
    parts: assignedParts(r), examMode: assignedMode(r),
  };
}

function completionKey(r) {
  return isFixedMock(r) ? `mock_test:item:${r._id}`
    : resourceKey(r.resourceType, r.resourceId) + partsSuffix(assignedParts(r)) + modeSuffix(assignedMode(r));
}

// An assigned full mock counts as done once sitting 1 (Listening → Reading →
// Writing — the part every student sits on the same bundle) is submitted, on
// a run that wasn't voided. Speaking is its own later sitting (often run live
// by the teacher), so it isn't required for the homework tick; its band still
// shows in the teacher's table once there. Not 'completed' status either: that
// waits on Writing being graded, which is the teacher's job, not the student's.
// A run discarded ('abandoned') AFTER sitting 1 still counts — the student
// may drop the pending Speaking step to start another mock; one discarded
// before finishing sitting 1 is ignored entirely.
async function checkFixedMocks(studentId, itemIds, out) {
  const runs = await MockTestAttempt.find({
    userId: studentId,
    assignmentItemId: { $in: itemIds.map((x) => new mongoose.Types.ObjectId(String(x))) },
    status: { $ne: 'deleted' },
  }).sort({ createdAt: -1 })
    .select('assignmentItemId status progress sitting1CompletedAt overallBand steps.listening.band steps.reading.band steps.writing.band steps.speaking.band createdAt')
    .lean().catch(() => []);
  for (const run of runs) {
    const k = `mock_test:item:${run.assignmentItemId}`;
    const done = !!run.sitting1CompletedAt && run.status !== 'disqualified';
    if (run.status === 'abandoned' && !done) continue;
    const prev = out.get(k);
    // newest-first: a finished run beats an unfinished one; otherwise the newest wins
    if (prev && (prev.completed || !done)) continue;
    const band = (s) => (run.steps && run.steps[s] && run.steps[s].band > 0 ? run.steps[s].band : null);
    out.set(k, {
      completed: done,
      completedAt: done ? run.sitting1CompletedAt : run.createdAt,
      attemptId: String(run._id),
      mock: {
        runId: String(run._id), status: run.status, progress: run.progress,
        overallBand: run.overallBand > 0 ? run.overallBand : null,
        bands: { listening: band('listening'), reading: band('reading'), writing: band('writing'), speaking: band('speaking') },
      },
    });
  }
}

// Writing prompts (WritingTask1/2) were sometimes entered twice — same chart
// or essay question, two docs. A student who opens the prompt from the
// Writing list instead of the homework link can land on the other copy, and
// an id-only match then never ticks the homework (prod 2026-10-01: 4 of a
// class's Task 1 submissions went to the twin of the assigned prompt). Two
// prompts are treated as the same exercise when their text matches once
// case/punctuation/spacing are ignored, or when one is marked `duplicateOf`
// the other (for twins worded differently). Both collections are small
// (~150 docs), so the whole set is grouped in memory and cached briefly.
const EQUIV_TTL_MS = 60 * 1000;
const _equivCache = new Map(); // modelName -> { at, groupOf: Map<id, groupKey>, members: Map<groupKey, id[]> }

function normalizePrompt(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// Pure: docs [{ _id, prompt, duplicateOf }] -> { groupOf, members }.
function groupEquivalentDocs(docs) {
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const byText = new Map();
  for (const d of docs) parent.set(String(d._id), String(d._id));
  for (const d of docs) {
    const id = String(d._id);
    const norm = normalizePrompt(d.prompt);
    if (norm) {
      if (byText.has(norm)) union(id, byText.get(norm)); else byText.set(norm, id);
    }
    if (d.duplicateOf && parent.has(String(d.duplicateOf))) union(id, String(d.duplicateOf));
  }
  const groupOf = new Map();
  const members = new Map();
  for (const id of parent.keys()) {
    const g = find(id);
    groupOf.set(id, g);
    if (!members.has(g)) members.set(g, []);
    members.get(g).push(id);
  }
  // byText: normalized prompt -> one id with that text (task2 topic -> essay)
  return { groupOf, members, byText };
}

async function loadEquivalence(model, needIds = [], needTexts = []) {
  const hit = _equivCache.get(model.modelName);
  // A prompt added since the last load isn't in the cache — reload then too.
  if (hit && Date.now() - hit.at < EQUIV_TTL_MS && needIds.every((id) => hit.groupOf.has(id))
    && needTexts.every((t) => hit.byText.has(t))) return hit;
  const docs = await model.find({}).select('_id prompt duplicateOf').lean();
  const val = { at: Date.now(), ...groupEquivalentDocs(docs) };
  _equivCache.set(model.modelName, val);
  return val;
}

// assigned ids -> Map<anyEquivalentId, assignedId[]> (every id maps to itself).
async function expandEquivalentIds(model, assignedIds) {
  const out = new Map();
  const add = (k, v) => { if (!out.has(k)) out.set(k, []); if (!out.get(k).includes(v)) out.get(k).push(v); };
  let eq = null;
  try { eq = await loadEquivalence(model, assignedIds); } catch (_) { /* fall back to exact ids */ }
  for (const id of assignedIds) {
    add(id, id);
    const g = eq && eq.groupOf.get(id);
    for (const other of (g && eq.members.get(g)) || []) add(other, id);
  }
  return out;
}

// task2 topic ids -> Map<topicId, latest essay submission that meets
// MIN_WORDS.task2>. A topic's essay is its linked WritingTask2
// (Task2Topic.writingTask2Id) or any WritingTask2 with the same prompt —
// seedTask2Exercises.js's replaceOne wipes writingTask2Id, and the link is
// only rebuilt the next time the week is opened (ensureTopicEssayLinks).
async function task2EssayCompletions(studentId, topicIds, since) {
  const res = new Map();
  const topics = await memoDocs('Task2Topic', topicIds,
    (need) => Task2Topic.find({ _id: { $in: need } }).select('_id prompt writingTask2Id').lean());
  if (!topics.length) return res;
  // The lesson's own hand-in ("Nộp bài chấm AI" stamps submittedAt, then
  // opens writing.html) counts as submitted — a student who then leaves
  // writing.html without pressing submit again has still handed the essay in.
  const lq = { userId: studentId, topicId: { $in: topics.map((t) => t._id) }, submittedAt: { $ne: null } };
  if (since) lq.submittedAt = { $gte: since };
  const works = await Task2LessonWork.find(lq).select('_id topicId submittedAt sections').lean().catch(() => []);
  for (const w of works) {
    const words = Object.values(w.sections || {}).join(' ').split(/\s+/).filter(Boolean).length;
    if (words >= MIN_WORDS.task2) res.set(String(w.topicId), { completedAt: w.submittedAt, attemptId: String(w._id) });
  }
  let eq = null;
  try {
    eq = await loadEquivalence(WritingTask2,
      topics.filter((t) => t.writingTask2Id).map((t) => String(t.writingTask2Id)),
      topics.map((t) => normalizePrompt(t.prompt)).filter(Boolean));
  } catch (_) { /* linked id only */ }
  const topicsOfEssay = new Map(); // WritingTask2 id -> topic ids
  const link = (essayId, topicId) => {
    const g = eq && eq.groupOf.get(essayId);
    for (const id of (g && eq.members.get(g)) || [essayId]) {
      if (!topicsOfEssay.has(id)) topicsOfEssay.set(id, new Set());
      topicsOfEssay.get(id).add(topicId);
    }
  };
  for (const t of topics) {
    if (t.writingTask2Id) link(String(t.writingTask2Id), String(t._id));
    const byPrompt = eq && eq.byText.get(normalizePrompt(t.prompt));
    if (byPrompt) link(byPrompt, String(t._id));
  }
  if (!topicsOfEssay.size) return res;
  const q = {
    userId: studentId, ...COUNTABLE_ATTEMPT,
    task2Id: { $in: [...topicsOfEssay.keys()].map((x) => new mongoose.Types.ObjectId(x)) },
    wordCount2: { $gte: MIN_WORDS.task2 },
  };
  if (since) q.createdAt = { $gte: since };
  const rows = await WritingAttempt.find(q).sort({ createdAt: -1 }).select('_id createdAt task2Id').lean().catch(() => []);
  for (const r of rows) { // newest first — keep the first per topic
    for (const topicId of topicsOfEssay.get(String(r.task2Id)) || []) {
      const prev = res.get(topicId);
      if (!prev || prev.completedAt < r.createdAt) res.set(topicId, { completedAt: r.createdAt, attemptId: String(r._id) });
    }
  }
  return res;
}

/**
 * Batch completion check.
 * @param {ObjectId} studentId
 * @param {{resourceType, resourceId}[]} internalItems
 * @param {Date} [since] only count completions at/after this time
 * @returns {Promise<Map<string, {completed, completedAt, attemptId}>>} keyed by
 *   resourceKey(); `completedAt` is the student's LATEST attempt at that
 *   resource — so a caller comparing it against an assignment's createdAt
 *   correctly detects a completion done after the assignment even when the
 *   student had also done the same resource earlier.
 */
async function checkCompleted(studentId, internalItems, since = null) {
  const out = new Map();
  if (!internalItems || !internalItems.length) return out;

  // fixed-bundle mock homework items are matched by item id (see checkFixedMocks)
  const fixedMockIds = internalItems.filter((it) => it.mockItemId).map((it) => it.mockItemId);
  if (fixedMockIds.length) await checkFixedMocks(studentId, fixedMockIds, out);

  // group ids by type
  const byType = new Map();
  // part- / mode-assignable items: type -> id -> Map<suffix, { parts, mode }>
  const scopesByType = new Map();
  for (const it of internalItems) {
    if (it.mockItemId) continue;
    if (!isValidType(it.resourceType)) continue;
    if (!byType.has(it.resourceType)) byType.set(it.resourceType, new Set());
    if (it.resourceId) byType.get(it.resourceType).add(String(it.resourceId));
    else byType.get(it.resourceType).add('*'); // mock_test
    if ((PART_COUNTS[it.resourceType] || MODE_TYPES.has(it.resourceType)) && it.resourceId) {
      if (!scopesByType.has(it.resourceType)) scopesByType.set(it.resourceType, new Map());
      const byId = scopesByType.get(it.resourceType);
      const id = String(it.resourceId);
      if (!byId.has(id)) byId.set(id, new Map());
      const parts = it.parts && it.parts.length ? it.parts : null;
      const mode = EXAM_MODES.includes(it.examMode) ? it.examMode : null;
      byId.get(id).set(partsSuffix(parts) + modeSuffix(mode), { parts, mode });
    }
  }

  await Promise.all([...byType.entries()].map(async ([type, idSet]) => {
    const entry = REGISTRY[type];
    const A = entry.attempt;

    if (A.check) {
      const ids = [...idSet].filter((x) => x !== '*' && mongoose.isValidObjectId(x)).map((x) => new mongoose.Types.ObjectId(x));
      if (!ids.length) return;
      const res = await A.check(studentId, ids, since).catch(() => new Map());
      for (const [id, v] of res) out.set(resourceKey(type, id), v);
      return;
    }

    if (A.custom) {
      // task1_lesson: resourceId is WT1Lesson._id, but WT1Progress (the
      // completion record) is keyed by lessonCode, not an ObjectId ref — the
      // WT1 course intentionally never refs content by _id (re-seeding
      // safety, see WT1Lesson.js). Resolve _id -> code first, then query.
      // Same validity filter as the `check` branch above — one malformed id
      // used to throw here and fail the whole homework list.
      const ids = [...idSet].filter((x) => x !== '*' && mongoose.isValidObjectId(x)).map((x) => new mongoose.Types.ObjectId(x));
      if (!ids.length) return;
      const lessons = await memoDocs('WT1Lesson', ids,
        (need) => WT1Lesson.find({ _id: { $in: need } }).select('_id code practiceLinks exerciseCount exam.kind').lean());
      // Mindset midterm / final: handing the test in IS the homework — no
      // pass mark (the score is the test result, not a practice bar).
      const examCodes = new Set(lessons.filter((l) => l.exam).map((l) => l.code));
      const codeToId = new Map(lessons.map((l) => [l.code, String(l._id)]));
      const codes = [...codeToId.keys()];
      if (!codes.length) return;
      // No `since` here on purpose: WT1Progress.completedAt is stamped ONCE,
      // when the lesson's last exercise is first done — redoing it later never
      // moves it. A student who finished the lesson before the teacher
      // assigned it could otherwise never satisfy the homework.
      const filter = { userId: studentId, lessonCode: { $in: codes }, completedAt: { $ne: null } };
      // Every exercise done is not enough on its own (owner, 2026-11-11): the
      // lesson's quiz-style exercises must also average >= PASS_PERCENT
      // (WT1Progress.objectiveScorePercent — best score per exercise, so a
      // retry raises it). A lesson with only AI-graded writing/speaking
      // exercises has no % and passes once everything is handed in.
      const { OBJECTIVE_TYPES } = require('./wt1GradingService'); // lazy — pulls in the AI graders
      const [rows, objective] = await Promise.all([
        A.model.find(filter).select('lessonCode completedAt objectiveScorePercent exerciseBest').lean().catch(() => []),
        memo(memoKey('WT1Exercise.objective', codes),
          () => WT1Exercise.find({ lessonCode: { $in: codes }, published: true, type: { $in: [...OBJECTIVE_TYPES] } })
            .distinct('lessonCode')).catch(() => []),
      ]);
      const hasObjective = new Set(objective);
      // Mindset lessons also hold Reading / Listening tests (practiceLinks,
      // done on reading.html / listening.html). Owner 2026-11-13: a Mindset
      // lesson given as homework ticks only when each of them is ≥ 70% too —
      // best attempt counts, made before or after the assignment alike.
      const rlRefs = new Map();
      let rlBest = new Map();
      // Writing books: the lesson's full essays must be handed in (same shape).
      if (type === 'mindset_course_lesson' || type === 'writing_course_lesson') {
        const coursePractice = require('./coursePracticeService');
        for (const l of lessons) rlRefs.set(l.code, coursePractice.practiceRefs(l.practiceLinks));
        rlBest = await coursePractice.bestScores(studentId, [...rlRefs.values()].flat());
        for (const [c, refs] of rlRefs) rlRefs.set(c, coursePractice.onePerGroup(refs));
        // a lesson of essays only has no exercise, so no WT1Progress row either
        for (const l of lessons) {
          const refs = rlRefs.get(l.code);
          if (type !== 'writing_course_lesson' || l.exerciseCount || !refs.length) continue;
          const got = refs.map((x) => rlBest.get(x.id)).filter((x) => x && x.percent >= PASS_PERCENT);
          if (got.length) {
            out.set(resourceKey(type, String(l._id)), {
              completed: got.length === refs.length, completedAt: new Date(Math.max(...got.map((x) => +new Date(x.at)))),
              practicePassed: got.length, practiceTotal: refs.length,
            });
          }
        }
      }
      // A lesson whose every exercise is done but which misses the bar says
      // WHY on the student's homework card (student 2026-12-19: "đúng hết
      // rồi mà chưa tick" — the course page showed ✓, the 67% stayed hidden).
      const failing = [];
      for (const r of rows) {
        const lid = codeToId.get(r.lessonCode);
        if (!lid) continue;
        const pct = Number(r.objectiveScorePercent) || 0;
        const scored = hasObjective.has(r.lessonCode);
        const rlRows = (rlRefs.get(r.lessonCode) || []).map((x) => ({ ref: x, percent: (rlBest.get(x.id) || { percent: 0 }).percent }));
        const rl = rlRows.map((x) => x.percent);
        const rlOk = rl.every((p) => p >= PASS_PERCENT);
        const parts = [...(scored ? [pct] : []), ...rl];
        const completed = examCodes.has(r.lessonCode) || ((!scored || pct >= PASS_PERCENT) && rlOk);
        if (!completed) failing.push({ r, lid, pct, scored, rlRows });
        out.set(resourceKey(type, lid), {
          completed, completedAt: r.completedAt,
          // the pre-2026-11-11 rule (every exercise done) — still the bar for
          // homework given before the score rule existed, see hitPasses
          legacyCompleted: true,
          ...(parts.length ? { scorePercent: Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) } : {}),
          ...(rl.length ? { practicePassed: rl.filter((p) => p >= PASS_PERCENT).length, practiceTotal: rl.length } : {}),
        });
      }
      if (failing.length) {
        // titles of the quiz exercises still under the bar (best score)
        const lowCodes = [];
        for (const f of failing) {
          if (!f.scored || f.pct >= PASS_PERCENT) continue;
          for (const [c, s] of Object.entries(f.r.exerciseBest || {})) if ((Number(s) || 0) < PASS_PERCENT) lowCodes.push(c);
        }
        const exRows = lowCodes.length
          ? await WT1Exercise.find({ code: { $in: lowCodes }, published: true, type: { $in: [...OBJECTIVE_TYPES] } })
            .select('code lessonCode title order').sort({ order: 1, code: 1 }).lean().catch(() => [])
          : [];
        for (const f of failing) {
          const best = f.r.exerciseBest || {};
          out.get(resourceKey(type, f.lid)).shortfall = {
            need: PASS_PERCENT,
            ...(f.scored ? { quizPercent: f.pct } : {}),
            lowExercises: exRows.filter((e) => e.lessonCode === f.r.lessonCode)
              .map((e) => ({ title: e.title || e.code, percent: Math.round(Number(best[e.code]) || 0) })),
            lowPractice: f.rlRows.filter((x) => x.percent < PASS_PERCENT)
              .map((x) => ({ kind: x.ref.kind, title: x.ref.title, percent: x.percent, done: rlBest.has(x.ref.id) })),
          };
        }
      }
      return;
    }

    const base = { [A.userField]: studentId, ...A.filter };
    if (since) base.createdAt = { $gte: since };

    if (!A.idField) {
      if (entry.bandGate) {
        // speaking_full_mock — the newest run that passes the gate, else the
        // newest one (completed: false), same as the boolGate branch below.
        const rows = await A.model.find(base).sort({ createdAt: -1 }).limit(20)
          .select(`_id createdAt ${entry.bandGate.fields}`).lean().catch(() => []);
        const doc = rows.find((r) => entry.bandGate.ok(r)) || rows[0];
        if (doc) out.set(resourceKey(type, null), { completed: entry.bandGate.ok(doc), completedAt: doc.createdAt, attemptId: String(doc._id) });
        return;
      }
      // mock_test — the most recent completed run
      const doc = await A.model.findOne(base).sort({ createdAt: -1 }).select('_id createdAt').lean().catch(() => null);
      if (doc) out.set(resourceKey(type, null), { completed: true, completedAt: doc.createdAt, attemptId: String(doc._id) });
      return;
    }

    const assignedIds = [...idSet].filter((x) => x !== '*');
    if (!assignedIds.length) return;
    // attemptId -> the assigned id(s) it counts for (just itself, unless the
    // type has equivalent twin prompts — see expandEquivalentIds).
    const idMap = entry.equivalence
      ? await expandEquivalentIds(entry.equivalence.model, assignedIds)
      : new Map(assignedIds.map((x) => [x, [x]]));
    const ids = [...idMap.keys()].map((x) => new mongoose.Types.ObjectId(x));
    const gate = entry.scoreGate;
    const wcGate = entry.wordCountGate;
    const bandGate = entry.bandGate;
    const boolGate = wcGate || bandGate; // same "ok(r) -> pass/fail" shape as wordCountGate
    const cov = entry.coverage;
    const extraFields = gate ? gate.fields : (boolGate ? boolGate.fields : '');
    const scopes = scopesByType.get(type) || null;
    const select = `_id createdAt ${A.idField}`
      + (extraFields ? ` ${extraFields}` : '')
      + (cov && !(extraFields || '').includes(cov.field) ? ` ${cov.field}` : '')
      + (scopes ? ' parts mode' : '');
    // Result keys one attempt row counts for — for part/mode-assignable
    // items, every assigned scope of that resource the attempt satisfies
    // (attemptCoversParts + attemptMatchesMode); otherwise just its own key.
    const keysFor = (r) => {
      const id = String(r[A.idField]);
      if (!scopes) return [resourceKey(type, id)];
      return [...(scopes.get(id) || new Map())]
        .filter(([, s]) => attemptCoversParts(r.parts, s.parts) && attemptMatchesMode(r.mode, s.mode))
        .map(([suffix]) => resourceKey(type, id) + suffix);
    };
    const rows = await A.model.find({ ...base, [A.idField]: { $in: ids } })
      .sort({ createdAt: -1 })
      .select(select)
      .lean()
      .catch(() => []);

    if (boolGate) {
      // Writing tasks (wordCountGate) / speaking (bandGate): "hoàn thành"
      // means at least one submission since `since` actually cleared the
      // real bar — not just any submission. rows is newest-first, so absent
      // a passing one, the most recent still-failing attempt is kept
      // (completed: false) purely for completedAt/attemptId display.
      // Mode-assignable types (writing_exam) key each row by the assigned
      // scopes it satisfies — a practice run never ticks a Thi thật item.
      const scopedKeys = (target, r) => (!scopes ? [resourceKey(type, target)]
        : [...(scopes.get(String(target)) || new Map())]
          .filter(([, s]) => attemptCoversParts(r.parts, s.parts) && attemptMatchesMode(r.mode, s.mode))
          .map(([suffix]) => resourceKey(type, target) + suffix));
      const bestByKey = new Map();
      for (const r of rows) {
        const passes = boolGate.ok(r);
        for (const target of idMap.get(String(r[A.idField])) || []) {
          for (const k of scopedKeys(target, r)) {
            const prev = bestByKey.get(k);
            if (!prev || (passes && !prev.passes)) bestByKey.set(k, { passes, r });
          }
        }
      }
      for (const [k, { passes, r }] of bestByKey) {
        out.set(k, { completed: passes, completedAt: r.createdAt, attemptId: String(r._id) });
      }
      return;
    }

    if (!gate) {
      // No score threshold for this type (AI/band-graded — see PASS_PERCENT's
      // comment) — newest first + keep the first seen per resource id →
      // latest attempt wins, any submission counts as done.
      for (const r of rows) {
        const k = resourceKey(type, r[A.idField]);
        if (!out.has(k)) out.set(k, { completed: true, completedAt: r.createdAt, attemptId: String(r._id) });
      }
      return;
    }

    // Coverage gate (task2): a passing attempt must also
    // have spanned most of the resource's question bank in one sitting, so a
    // cherry-picked 2-of-8 subset at 100% doesn't read as "hoàn thành".
    // covNeed maps resourceId -> minimum questions required.
    let covNeed = null;
    if (cov) {
      const covDocs = await memoDocs('coverage.' + cov.model.modelName, ids,
        (need) => cov.model.find({ _id: { $in: need } }).select(cov.arrayField).lean()).catch(() => []);
      covNeed = new Map(covDocs.map((d) => {
        const total = Array.isArray(d[cov.arrayField]) ? d[cov.arrayField].length : 0;
        return [String(d._id), total > 0 ? Math.max(1, Math.ceil(total * cov.minRatio)) : 0];
      }));
    }
    const coverageOk = (r) => {
      if (!covNeed) return true;
      const need = covNeed.get(String(r[A.idField]));
      if (!need) return true; // resource has no question bank / unknown — don't block
      return (Number(r[cov.field]) || 0) >= need;
    };

    // Score-gated: "hoàn thành" means the student cleared PASS_PERCENT on AT
    // LEAST ONE try since `since` — so a strong early attempt still counts
    // even if a later, unrelated retry scored lower (`completed`/
    // `scorePercent` below track the single best-scoring attempt per
    // resource id for that reason). `completedAt` is tracked SEPARATELY as
    // the latest passing attempt (rows is newest-first, so that's just the
    // first passing row seen per key) rather than the best-scoring one's
    // date — assignmentService.getStudentAssignments batches this call
    // across every one of a student's assignments with one shared `since`,
    // then re-checks the SAME map entry against each assignment's own
    // createdAt; if completedAt pointed at an early high-scoring attempt,
    // a later assignment (created after that attempt but before a second,
    // lower-but-still-passing retry) would wrongly read as incomplete even
    // though the student passed again after being assigned it.
    const bestByKey = new Map();
    const latestPassAtByKey = new Map();
    for (const r of rows) {
      const pct = gate.percent(r);
      // gate.pass (gap-fill's absolute count) > gate.passPercent (bài lẻ 50%) > PASS_PERCENT
      const cleared = gate.pass ? gate.pass(r) : pct >= (gate.passPercent ?? PASS_PERCENT);
      const passes = !entry.essayOnly && cleared && coverageOk(r);
      for (const k of keysFor(r)) {
        const prev = bestByKey.get(k);
        // A qualifying attempt always beats a non-qualifying one; between two of
        // the same kind, the higher score wins (keeps the old best-scoring pick).
        if (!prev || (passes && !prev.passes) || (passes === prev.passes && pct > prev.pct)) {
          bestByKey.set(k, { pct, r, passes });
        }
        if (passes && !latestPassAtByKey.has(k)) latestPassAtByKey.set(k, r.createdAt);
      }
    }
    for (const [k, { pct, r, passes }] of bestByKey) {
      out.set(k, {
        completed: passes,
        completedAt: passes ? latestPassAtByKey.get(k) : r.createdAt,
        attemptId: String(r._id),
        scorePercent: Math.round(pct),
      });
    }

    if (entry.essay) {
      // task2: a submitted essay completes the topic too. completedAt is the
      // later of the two passing dates (same "latest pass" rule as above).
      const essays = await task2EssayCompletions(studentId, assignedIds, since);
      for (const [topicId, e] of essays) {
        const k = resourceKey(type, topicId);
        const prev = out.get(k);
        if (prev && prev.completed && new Date(prev.completedAt) >= new Date(e.completedAt)) continue;
        out.set(k, { ...(prev || {}), completed: true, completedAt: e.completedAt, attemptId: e.attemptId });
      }
    }
  }));

  return out;
}

module.exports = {
  REGISTRY, TYPES, VIEW_TYPES, isValidType, countsPriorCompletion, hitPasses, COURSE_SCORE_RULE_FROM, SHADOWING_SCORE_RULE_FROM, PASS_PERCENT, PRACTICE_PASS_PERCENT,
  GAPFILL_MIN_CORRECT, MIN_SPEAKING_WORDS,
  groupEquivalentDocs, normalizePrompt,
  listCatalog, resourceExists, labelFor, deepLinkKeyFor, refreshResourceSnapshots, missingResourceItemIds, resourceKey, checkCompleted,
  isFixedMock, completionItem, completionKey, assignedParts, attemptCoversParts, PART_COUNTS,
  assignedMode, attemptMatchesMode, MODE_TYPES, EXAM_MODES,
};
