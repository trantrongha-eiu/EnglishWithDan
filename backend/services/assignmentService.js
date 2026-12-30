'use strict';

// Assignment status derivation + the student "my homework" aggregate.
// Internal-resource completion comes from resourceCompletionService (real
// attempt history); external/image items are the student's manual ticks
// stored on AssignmentProgress. Progress is keyed by studentId so a
// student removed then re-added to a class keeps it.

const mongoose = require('mongoose');
const Assignment = require('../models/Assignment');
const AssignmentProgress = require('../models/AssignmentProgress');
const ClassGroup = require('../models/ClassGroup');
const ClassEnrollment = require('../models/ClassEnrollment');
const User = require('../models/User');
const ListeningTest = require('../models/ListeningTest');
const ListeningSection = require('../models/ListeningSection');
const rcs = require('./resourceCompletionService');
const vgs = require('./vocabGoalService');
// From utils/, not classAttendanceService — that service now depends on THIS
// module (to fold homework misses into the auto status), so this can't
// depend back on it without a require cycle.
const { withPolicyDefaults } = require('../utils/classPolicy');

const DEADLINE_SOON_MS = 24 * 60 * 60 * 1000;

// vocab_goal ("học N từ trong sổ") + vocab_list ("Bộ từ của lớp") — both
// judged from the student's vocab-book practice (resolveVocabGoals).
function isVocabItem(r) {
  return r.kind === 'vocab_goal' || r.kind === 'vocab_list';
}

// Auto-tracked = completion comes from the system, never a student tick.
function itemIsAutoTracked(r) {
  return r.kind === 'internal' || isVocabItem(r);
}

function vocabGoalKey(assignmentId, itemId) {
  return `${assignmentId}:${itemId}`;
}

// Record a reached vocab_goal as an `auto` progress item. Sticky on purpose:
// the live evaluation reads each word's LATEST practice result, so without
// this a student who passed and later misses a few words on an unrelated
// review (or deletes words from the book) would silently flip back to
// "not done". Two targeted updates instead of load+save so it can't clobber
// a concurrent manual tick on the same AssignmentProgress doc.
async function persistVocabGoalDone(studentId, assignment, resource, result, now) {
  return persistAutoDone(studentId, assignment, resource, result.reachedAt || now, result.bookId ? `vocabbook:${result.bookId}` : '');
}

// Same sticky `auto` item for an internal resource: once the live check has
// passed it for this assignment, it stays ticked even if a pass rule later
// gets stricter or the attempt ages out of the 90-day history (owner,
// 2026-11-11: "bài nào đã tick rồi thì cứ cho là đã tick").
async function persistAutoDone(studentId, assignment, resource, completedAt, attemptRef = '') {
  try {
    await AssignmentProgress.updateOne(
      { assignmentId: assignment._id, studentId },
      { $setOnInsert: { assignmentId: assignment._id, studentId, classId: assignment.classId, totalCount: assignment.resources.length } },
      { upsert: true },
    );
  } catch (err) {
    if (err.code !== 11000) throw err; // lost an upsert race — the doc exists now
  }
  await AssignmentProgress.updateOne(
    { assignmentId: assignment._id, studentId, 'items.resourceItemId': { $ne: resource._id } },
    { $push: { items: {
      resourceItemId: resource._id, status: 'completed', source: 'auto', completedAt: completedAt || new Date(),
      attemptRef: attemptRef || '',
    } } },
  );
}

// resourceItemId -> stored sticky auto item (completed) of one progress doc
function stickyAutoItems(prog) {
  const m = new Map();
  for (const it of (prog && prog.items) || []) {
    if (it.source === 'auto' && it.status === 'completed') m.set(String(it.resourceItemId), it);
  }
  return m;
}

// vocab_goal completion for a set of assignments of ONE student. Returns a
// Map vocabGoalKey(assignmentId, itemId) -> { completed, completedAt, ...
// vocabGoalService.evaluateBooks fields }. Already-reached goals come from
// the stored sticky item (no book load); the student's books are loaded
// once, only if some goal is still open.
async function resolveVocabGoals(studentId, assignments, storedByAssignment, now = new Date()) {
  const out = new Map();
  const pending = [];
  for (const a of assignments) {
    for (const r of a.resources) {
      if (!isVocabItem(r)) continue;
      const done = (storedByAssignment.get(String(a._id))?.items || []).find((it) =>
        String(it.resourceItemId) === String(r._id) && it.source === 'auto' && it.status === 'completed');
      const wordCount = r.kind === 'vocab_list' ? (r.words || []).length : r.wordCount;
      if (done) out.set(vocabGoalKey(a._id, r._id), { completed: true, completedAt: done.completedAt, wordCount, mode: 'reached', requiredSlot: r.bookSlot || null });
      else pending.push({ a, r });
    }
  }
  if (!pending.length) return out;

  // every book (narrowed per goal below); level books only bring the words
  // that can count: practised since the earliest open goal, or listed
  const since = pending.reduce((min, { a }) => (!min || a.createdAt < min ? a.createdAt : min), null);
  const listWords = pending.flatMap(({ r }) => (r.kind === 'vocab_list' ? r.words || [] : []));
  const books = await vgs.loadBooksForGoal(studentId, null, { since, listWords });
  const newlyDone = [];
  for (const { a, r } of pending) {
    let res;
    if (r.kind === 'vocab_list') {
      res = { ...vgs.evaluateList(r.words || [], books, a.createdAt), requiredSlot: null };
    } else {
      const candidates = r.bookSlot ? books.filter((b) => b.slot === r.bookSlot) : books;
      res = { ...vgs.evaluateBooks(candidates, a.createdAt, r.wordCount), requiredSlot: r.bookSlot || null };
    }
    out.set(vocabGoalKey(a._id, r._id), { ...res, completedAt: res.completed ? (res.reachedAt || now) : null });
    if (res.completed) newlyDone.push({ a, r, res });
  }
  await Promise.all(newlyDone.map(({ a, r, res }) =>
    persistVocabGoalDone(studentId, a, r, res, now).catch(() => {})));
  return out;
}

// Student/teacher-facing snapshot of one vocab_goal's progress.
function shapeVocabGoal(v) {
  if (!v) return null;
  return {
    wordCount: v.wordCount, mode: v.mode, completed: !!v.completed,
    practiced: v.practiced ?? null, correct: v.correct ?? null,
    target: v.target ?? v.wordCount, needCorrect: v.needCorrect ?? 0,
    bookId: v.bookId || null, bookName: v.bookName || '', bookEmoji: v.bookEmoji || '', bookSize: v.bookSize ?? null,
    bookSlot: v.bookSlot ?? null, requiredSlot: v.requiredSlot ?? null, minSize: v.minSize ?? null,
    present: v.present ?? null, // vocab_list: listed words already in a book
  };
}

// derive one assignment's status for a student from its resources + progress items.
// `partial`: a not-yet-completed item already has real progress (a vocab_goal
// with words practised) — reads as in_progress even while 0 items are done.
// gone: item ids whose resource was deleted (rcs.missingResourceItemIds) —
// left out unless already done, since nobody can complete them any more. An
// assignment whose every item was deleted counts as completed, never missed.
function deriveAssignmentStatus(assignment, completedItemIds, now = new Date(), { partial = false, gone = null } = {}) {
  const live = gone && gone.size
    ? assignment.resources.filter((r) => !gone.has(String(r._id)) || completedItemIds.has(String(r._id)))
    : assignment.resources;
  const total = live.length;
  const done = live.filter((r) => completedItemIds.has(String(r._id))).length;
  const overdue = assignment.deadline && new Date(assignment.deadline).getTime() < now.getTime();
  let status;
  if (total === 0 && assignment.resources.length > 0) status = 'completed';
  else if (total > 0 && done >= total) status = 'completed';
  else if (overdue) status = 'overdue';
  else if (done > 0 || partial) status = 'in_progress';
  else status = 'not_started';
  return { status, done, total };
}

// An ARCHIVED assignment left incomplete counts as a miss (toward the
// warn/fail thresholds): archiving must never be a way to wipe a student's
// misses. But nothing is a miss before its deadline (owner's rule,
// 2026-12-30) — archived early, it starts counting once the deadline passes.
// No deadline = closed the moment it is archived.
function archivedIsMissed(assignment, status, now = new Date()) {
  if (status === 'completed') return false;
  return !assignment.deadline || new Date(assignment.deadline).getTime() < now.getTime();
}

// Is this progress row's "missed" flag (missedAt) still in force for the
// assignment as it stands now? A flag set before the current deadline never
// does (deadline extended since, or flagged when archived early — see
// archivedIsMissed). Otherwise archived = closed, so it stands; an active one
// only while the current deadline is no later than the one that was missed.
function missFlagApplies(assignment, progress) {
  if (!progress || !progress.missedAt) return false;
  if (assignment.deadline && new Date(progress.missedAt).getTime() < new Date(assignment.deadline).getTime()) return false;
  if (assignment.status === 'archived') return true;
  if (!assignment.deadline || !progress.missedDeadline) return false;
  return new Date(assignment.deadline).getTime() <= new Date(progress.missedDeadline).getTime();
}

// Every 2 assignments made up after the deadline count as 1 miss (owner's rule).
const LATE_PER_MISS = 2;
function effectiveMissCount(overdue, late) {
  return overdue + Math.floor(late / LATE_PER_MISS);
}

// An assignment given before this student joined the class was never theirs
// to do (teacher's rule: a newly added student only owes homework assigned
// from their join date on) — it is hidden from them and never counted as a
// miss, even if its deadline is still open. Measured against the CURRENT
// enrollment, so a removed-then-re-added student starts fresh too.
// A teacher can still make it theirs ("Bắt làm", Assignment.requiredStudentIds).
function teacherRequired(assignment, enrollment) {
  const ids = assignment.requiredStudentIds;
  if (!ids || !ids.length || !enrollment || !enrollment.studentId) return false;
  const sid = String(enrollment.studentId);
  return ids.some((id) => String(id) === sid);
}
function joinedAfterGiven(assignment, enrollment) {
  const joined = enrollment && (enrollment.enrolledAt || enrollment.createdAt);
  if (!joined || !assignment.createdAt) return false;
  return new Date(assignment.createdAt).getTime() < new Date(joined).getTime();
}
function assignedBeforeEnrollment(assignment, enrollment) {
  return joinedAfterGiven(assignment, enrollment) && !teacherRequired(assignment, enrollment);
}

// The mirror case: the student had already left the class (soft-removed)
// before this assignment was given, so it was never theirs to do.
function leftBeforeAssigned(assignment, enrollment) {
  if (!enrollment || !enrollment.removedAt || !assignment.createdAt) return false;
  return new Date(enrollment.removedAt).getTime() <= new Date(assignment.createdAt).getTime();
}

// ── Homework lock ──────────────────────────────────────────────────────
// Owner's rule: a student who still has MORE than `homeworkLockThreshold`
// (default 2) older OVERDUE assignments in a class (archived misses
// included) can't start any newer assignment in that class until they make
// the old ones up. Homework still within its deadline never blocks anything
// (owner, 2026-12-30). Walks each class oldest → newest, so the student can
// always work on the oldest overdue ones; every newer open one is locked. Completed assignments are never locked (work already done stays
// done). Stateless: recomputed on every read, so finishing an old one
// unlocks the next straight away. Mutates `rows`.
// Exams are never locked: they run on a fixed date, so a student behind on
// homework must still be able to sit them on time. A missed exam still
// counts as old work owed. The teacher sets it per assignment ("🧪 Bài thi",
// Assignment.isExam); left unset (null) it's automatic — any Writing exam /
// class mock / Speaking full mock item makes it one.
const EXAM_TYPES = new Set(['writing_exam', 'mock_test', 'speaking_full_mock', 'mindset_exam_speaking']);
// A Mindset midterm / final test given as a mindset_course_lesson item
// (lesson code M<book>-MID-L1 / M<book>-FIN-L1) is an exam too.
const isMindsetTest = (r) => r.resourceType === 'mindset_course_lesson' && /^M\d+-(MID|FIN)-/.test(r.resourceCode || '');
function isExamAssignment(a) {
  if (a.isExam === true || a.isExam === false) return a.isExam;
  return (a.resources || []).some((r) => r.kind === 'internal' && (EXAM_TYPES.has(r.resourceType) || isMindsetTest(r)));
}
function applyHomeworkLocks(rows, classMap) {
  const byClass = new Map();
  for (const r of rows) {
    const k = String(r.classId);
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k).push(r);
  }
  const lockedRows = [];
  const mustFinish = new Map(); // _id -> row (unlocked, incomplete, blocking something)
  for (const [cid, list] of byClass) {
    const thr = withPolicyDefaults(classMap.get(cid)?.policy).homeworkLockThreshold;
    list.sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt));
    const olderOpen = [];
    for (const r of list) {
      r.locked = false;
      if (r.status === 'completed') continue;
      if (olderOpen.length > thr && !r.isExam) {
        const blockers = olderOpen.filter((o) => !o.locked);
        r.locked = true;
        r.lockThreshold = thr;
        // how many more old ones must be finished before THIS one opens
        r.unlockNeed = olderOpen.length - thr;
        r.lockedBy = blockers.map((o) => ({ _id: o._id, title: o.title, deadline: o.deadline, status: o.status }));
        for (const o of blockers) mustFinish.set(String(o._id), o);
        lockedRows.push(r);
      }
      if (r.status === 'overdue') olderOpen.push(r);
    }
  }
  if (!lockedRows.length) return null;
  return {
    lockedCount: lockedRows.length,
    pendingOld: [...mustFinish.values()].map((o) => ({
      _id: o._id, title: o.title, className: o.className, deadline: o.deadline, status: o.status, done: o.done, total: o.total,
    })),
  };
}

// The lock state of one assignment for one student (null = not visible to
// them). Used to refuse manual ticks / the class mock on a locked one.
async function getLockState(studentId, assignmentId, now = new Date()) {
  const { assignments } = await getStudentAssignments(studentId, now);
  return assignments.find((a) => String(a._id) === String(assignmentId)) || null;
}

function lockedMessage(row) {
  const n = row.unlockNeed || 1;
  return `Bài tập này đang bị khoá: bạn còn ${row.lockedBy?.length || n} bài tập cũ đã quá hạn. Hãy làm bù ít nhất ${n} bài cũ để mở khoá bài này.`;
}

// ── Student: all my homework across my active classes ──────────────────
// `persist` (only from GET /api/assignments/mine, not the nav.js summary or
// the cron) writes an accurate completedCount/allCompletedAt back onto each
// AssignmentProgress — a redundant-write guard means a steady-state load
// does zero writes. This is what keeps the teacher's "X/Y hoàn thành"
// rollup honest for assignments made only of internal resources, where the
// student never ticks anything.
// `readOnly` (the parent view) skips every write, including the "nộp trễ"
// miss flags — the cron and the student's/teacher's own reads still set those.
// Items whose completion is already settled by what's stored — the sticky
// `auto` ticks (internal + vocab_goal) and the student's manual ticks. A
// subset of what the loop below counts as done, so "all of them settled" is
// safe to act on without the live check.
function settledItemIds(prog) {
  const ids = new Set();
  for (const it of (prog && prog.items) || []) {
    if (it.status === 'completed' && (it.source === 'auto' || it.source === 'manual')) ids.add(String(it.resourceItemId));
  }
  return ids;
}

// An archived assignment the student fully finished on time is dropped from
// the list by the loop below (archived + completed + not late). When the
// stored ticks alone already prove that, skip it before any of the expensive
// work (snapshot refresh, attempt-history scan, vocab book load) — over a
// long course these pile up and used to be re-checked on every page load.
function archivedAndSettled(a, prog) {
  if (a.status !== 'archived' || !a.resources.length) return false;
  if (missFlagApplies(a, prog)) return false; // completed late — still listed
  const settled = settledItemIds(prog);
  return a.resources.every((r) => settled.has(String(r._id)));
}

// "🎯 Thi thật · ⏱ 60 phút" on the student's homework: how long the
// Simulation the teacher required actually runs, same rules as the test
// pages — Reading 20 min per passage (readingService / examSimulationService),
// Listening = the real audio + the 2-minute check at the end (listening engine.js
// SIMULATION_REVIEW_SECONDS). Some sections of a Listening test play each
// section's own stand-alone audio (listeningService.findPartAudios — same
// title + partNumber rule), so those lengths are summed; a part without one
// falls back to an even share of the whole test (approx: true).
const READING_SIM_SEC_PER_PASSAGE = 20 * 60;
const WRITING_EXAM_SEC = 60 * 60; // full Task 1 + Task 2 exam (WritingExam.duration)
const LISTENING_SIM_REVIEW_SEC = 2 * 60;
const READING_TEST_PASSAGES = 3;
const LISTENING_TEST_SECTIONS = 4;
async function simulationTimes(resources) {
  const sim = resources.filter((r) => r.kind === 'internal' && rcs.assignedMode(r) === 'simulation' && r.resourceId);
  const ids = (type) => [...new Set(sim.filter((r) => r.resourceType === type).map((r) => String(r.resourceId)))];
  const testIds = ids('listening_test'), secIds = ids('listening_practice');
  const [tests, secs] = await Promise.all([
    testIds.length ? ListeningTest.find({ _id: { $in: testIds } }).select('audioDuration sections.partNumber sections.title').lean() : [],
    secIds.length ? ListeningSection.find({ _id: { $in: secIds } }).select('audioDuration').lean() : [],
  ]);
  const testMap = new Map(tests.map((t) => [String(t._id), t]));
  const secMap = new Map(secs.map((x) => [String(x._id), x]));
  // stand-alone audio of the sections picked from a full test
  const pickedKeys = [];
  for (const r of sim) {
    const parts = r.resourceType === 'listening_test' && rcs.assignedParts(r);
    const t = parts && testMap.get(String(r.resourceId));
    if (t) (t.sections || []).filter((x) => parts.includes(x.partNumber)).forEach((x) => pickedKeys.push({ title: x.title, partNumber: x.partNumber }));
  }
  const partAudio = new Map();
  if (pickedKeys.length) {
    const lone = await ListeningSection.find({ $or: pickedKeys, audioUrl: { $nin: ['', null] } }).select('title partNumber audioDuration isActive').lean();
    lone.sort((a, b) => (a.isActive ? 1 : 0) - (b.isActive ? 1 : 0)) // active one wins (set last)
      .forEach((l) => { if (l.audioDuration) partAudio.set(l.partNumber + '|' + l.title, l.audioDuration); });
  }
  const out = new Map();
  for (const r of sim) {
    const parts = rcs.assignedParts(r);
    let seconds = 0, approx = false;
    if (r.resourceType === 'reading_test') seconds = READING_SIM_SEC_PER_PASSAGE * (parts ? parts.length : READING_TEST_PASSAGES);
    else if (r.resourceType === 'reading_practice') seconds = READING_SIM_SEC_PER_PASSAGE;
    else if (r.resourceType === 'listening_test') {
      const t = testMap.get(String(r.resourceId));
      const audio = t && t.audioDuration ? t.audioDuration : 0;
      const n = (t && t.sections && t.sections.length) || LISTENING_TEST_SECTIONS;
      const some = !!t && !!parts && parts.length < n;
      if (some) {
        let sum = 0;
        t.sections.filter((x) => parts.includes(x.partNumber)).forEach((x) => {
          const own = partAudio.get(x.partNumber + '|' + x.title);
          if (own) sum += own;
          else if (audio) { sum += audio / n; approx = true; }
        });
        if (sum) seconds = Math.round(sum) + LISTENING_SIM_REVIEW_SEC;
      } else if (audio) seconds = audio + LISTENING_SIM_REVIEW_SEC;
    } else if (r.resourceType === 'listening_practice') {
      const x = secMap.get(String(r.resourceId));
      if (x && x.audioDuration) seconds = x.audioDuration + LISTENING_SIM_REVIEW_SEC;
    } else if (r.resourceType === 'writing_exam') seconds = WRITING_EXAM_SEC;
    if (seconds) out.set(String(r._id), { seconds, approx });
  }
  return out;
}

// `includeArchivedClasses`: classes the teacher archived ("Lưu trữ") are left
// out by default (2026-12-21) — their homework no longer shows, locks or
// warns; the student sees it again only on "Xem lại lớp đã lưu trữ"
// (/classes/my/classroom?archived=1). The enrollment status math
// (getOverdueCountForClass) keeps them, so archiving changes no record.
async function getStudentAssignments(studentId, now = new Date(), { persist = false, readOnly = false, includeArchivedClasses = false } = {}) {
  let enrollments = await ClassEnrollment.find({ studentId, removedAt: null }).lean();
  if (enrollments.length && !includeArchivedClasses) {
    const archived = new Set((await ClassGroup.find({ _id: { $in: enrollments.map((e) => e.classId) }, status: 'archived' })
      .select('_id').lean()).map((c) => String(c._id)));
    if (archived.size) enrollments = enrollments.filter((e) => !archived.has(String(e.classId)));
  }
  if (!enrollments.length) return { assignments: [], homeworkWarning: null, homeworkDueSoon: [], homeworkLock: null, hasClasses: false };

  const enrollByClass = new Map(enrollments.map((e) => [String(e.classId), e]));
  const classIds = enrollments.map((e) => e.classId);
  const [classes, allAssignments] = await Promise.all([
    ClassGroup.find({ _id: { $in: classIds } }).select('name policy teacherId').lean(),
    // archived too — see archivedIsMissed; the non-missed ones are dropped below
    Assignment.find({ classId: { $in: classIds }, status: { $in: ['active', 'archived'] } }).sort({ createdAt: -1 }).lean(),
  ]);
  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  const [teachers, stored] = await Promise.all([
    User.find({ _id: { $in: classes.map((c) => c.teacherId) } }).select('username firstName lastName').lean(),
    AssignmentProgress.find({ studentId, assignmentId: { $in: allAssignments.map((a) => a._id) } }).lean(),
  ]);
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t]));
  const storedMap = new Map(stored.map((p) => [String(p.assignmentId), p]));

  // `since` for the batched check stays the EARLIEST createdAt of every
  // assignment (skipped ones included) so the attempt window — which matters
  // for priorCounts types — is exactly what it was before the skip below.
  const earliest = allAssignments.reduce((min, a) => (a.createdAt < min ? a.createdAt : min), now);
  const assignments = allAssignments.filter((a) => !archivedAndSettled(a, storedMap.get(String(a._id))));

  // one batched completion check across every internal item of every
  // assignment — minus items already stickily ticked for their assignment
  // (the loop below never reads their live hit). Fixed-bundle mocks always
  // go in: their hit also carries the run's bands for display.
  const allInternal = [];
  for (const a of assignments) {
    const sticky = stickyAutoItems(storedMap.get(String(a._id)));
    for (const r of a.resources) {
      if (r.kind !== 'internal') continue;
      if (sticky.has(String(r._id)) && !rcs.isFixedMock(r)) continue;
      allInternal.push(rcs.completionItem(r));
    }
  }
  // group completion by (assignment.createdAt as `since`) — simplest correct
  // approach is per-assignment, but batching by type still helps: we pass the
  // EARLIEST assignment createdAt as `since`, then filter per assignment below.
  // Independent reads — run together (snapshot refresh only rewrites
  // label/resourceCode, which neither of the other two reads).
  const [, completionMap, vocabMap, gone, simTimes] = await Promise.all([
    rcs.refreshResourceSnapshots(assignments.flatMap((a) => a.resources)),
    rcs.checkCompleted(studentId, allInternal, earliest),
    resolveVocabGoals(studentId, assignments, storedMap, now),
    rcs.missingResourceItemIds(assignments.flatMap((a) => a.resources)),
    simulationTimes(assignments.flatMap((a) => a.resources)),
  ]);

  const rows = [];
  const missFlagWrites = [];
  const stickyWrites = [];

  for (const a of assignments) {
    const cls = classMap.get(String(a.classId));
    const enr = enrollByClass.get(String(a.classId));
    if (!cls || !enr) continue;
    if (assignedBeforeEnrollment(a, enr)) continue;

    const manualCompleted = new Set(
      (storedMap.get(String(a._id))?.items || []).filter((it) => it.source === 'manual' && it.status === 'completed').map((it) => String(it.resourceItemId))
    );
    const completedItemIds = new Set(manualCompleted);
    const sticky = stickyAutoItems(storedMap.get(String(a._id)));
    const resourcesShaped = a.resources.map((r) => {
      let completed = false, completedAt = null, vocabGoal = null, mock = null, shortfall = null;
      const autoTracked = itemIsAutoTracked(r);
      if (isVocabItem(r)) {
        const v = vocabMap.get(vocabGoalKey(a._id, r._id));
        vocabGoal = shapeVocabGoal(v);
        if (v && v.completed) { completed = true; completedAt = v.completedAt; }
      } else if (autoTracked) {
        const hit = completionMap.get(rcs.completionKey(r));
        if (hit && hit.mock) mock = hit.mock;
        const kept = sticky.get(String(r._id));
        // only count if completed at/after THIS assignment's createdAt —
        // except course lessons, whose one-time completion can't be redone
        // (see resourceCompletionService.hitPasses)
        if (kept) {
          completed = true; completedAt = kept.completedAt;
        } else if (rcs.hitPasses(hit, r.resourceType, a.createdAt)) {
          completed = true; completedAt = hit.completedAt;
          if (!readOnly) stickyWrites.push({ a, r, completedAt: hit.completedAt, attemptRef: hit.attemptId || '' });
        } else if (hit && hit.shortfall) {
          // course lesson done but under the bar — the card says why
          shortfall = hit.shortfall;
        }
      } else {
        completed = manualCompleted.has(String(r._id));
      }
      if (completed) completedItemIds.add(String(r._id));
      return {
        itemId: r._id, kind: r.kind, autoTracked, completed, completedAt,
        // resource deleted from the admin — shown greyed out, not counted
        removed: !completed && gone.has(String(r._id)),
        resourceType: r.resourceType || null, resourceId: r.resourceId || null, resourceCode: r.resourceCode || '',
        // "any book" goals saved before 2026-11-26 say "1 sổ mặc định (Sổ 1–5)" — own books count now
        label: (r.kind === 'vocab_goal' && !r.bookSlot ? `Học ${r.wordCount} từ trong 1 sổ bất kỳ` : '') || r.label || r.title || '',
        url: r.url || '', description: r.description || '',
        images: r.images || [], title: r.title || '', instruction: r.instruction || '',
        wordCount: r.kind === 'vocab_list' ? (r.words || []).length : (r.wordCount || null), bookSlot: r.bookSlot || null, vocabGoal,
        // fixed class bundle — the test names stay teacher-side only
        fixedMock: rcs.isFixedMock(r), mock,
        // { need, quizPercent?, lowExercises[], lowPractice[] } — see checkCompleted
        shortfall,
        // class mock "Điểm yêu cầu" (overall band) — below it = chép phạt
        requiredBand: rcs.isFixedMock(r) && r.requiredBand ? r.requiredBand : null,
        // assigned passages/sections of a full test ([1, 3]) — null = whole test
        parts: rcs.assignedParts(r),
        // 'practice' | 'simulation' the teacher requires — null = student picks
        examMode: rcs.assignedMode(r),
        // { seconds, approx } — real length of the required Simulation, else null
        simTime: simTimes.get(String(r._id)) || null,
        mockParts: rcs.isFixedMock(r) && (r.mockBundle.listeningParts?.length || r.mockBundle.readingParts?.length)
          ? { listening: r.mockBundle.listeningParts?.length ? [...r.mockBundle.listeningParts] : null,
            reading: r.mockBundle.readingParts?.length ? [...r.mockBundle.readingParts] : null }
          : null,
      };
    });

    const partial = resourcesShaped.some((r) => !r.completed && r.vocabGoal && r.vocabGoal.practiced > 0);
    const derived = deriveAssignmentStatus(a, completedItemIds, now, { partial, gone });
    const { done, total } = derived;
    let { status } = derived;
    const archived = a.status === 'archived';
    if (archived && archivedIsMissed(a, status, now)) status = 'overdue';

    // "Nộp trễ": flag the miss the first time it is seen, so a later make-up
    // still reads as late. Completed + flagged = completed late.
    const prog = storedMap.get(String(a._id));
    let late = false;
    if (status === 'overdue') {
      if (!missFlagApplies(a, prog)) missFlagWrites.push({ assignmentId: a._id, classId: a.classId, deadline: a.deadline || null });
    } else if (status === 'completed') {
      late = missFlagApplies(a, prog);
    }

    // An archived assignment stays on the student's list while incomplete (a
    // miss, or one until its deadline passes) or made up late, so they can
    // see what counts against them; finished on time = hidden.
    if (archived && status === 'completed' && !late) continue;

    rows.push({
      _id: a._id, title: a.title, instruction: a.instruction,
      className: cls.name, classId: a.classId,
      teacherName: displayNameOf(teacherMap.get(String(cls.teacherId))),
      deadline: a.deadline, createdAt: a.createdAt, archived, isExam: isExamAssignment(a),
      status, late, done, total, resources: resourcesShaped,
    });
  }

  if (stickyWrites.length) {
    await Promise.all(stickyWrites.map((w) =>
      persistAutoDone(studentId, w.a, w.r, w.completedAt, w.attemptRef).catch(() => {})));
  }

  if (missFlagWrites.length && !readOnly) {
    await Promise.all(missFlagWrites.map((w) => AssignmentProgress.updateOne(
      { assignmentId: w.assignmentId, studentId },
      { $set: { missedAt: now, missedDeadline: w.deadline }, $setOnInsert: { assignmentId: w.assignmentId, studentId, classId: w.classId } },
      { upsert: true },
    ).catch(() => {})));
  }

  const homeworkLock = applyHomeworkLocks(rows, classMap);

  // priority sort: (1) not-done + nearest deadline, (2) in progress,
  // (3) overdue, (4) locked (until the old ones are made up), (5) completed
  const rank = { in_progress: 1, not_started: 1, overdue: 3, completed: 5 };
  const rankOf = (r) => (r.locked ? 4 : rank[r.status]);
  rows.sort((x, y) => {
    const rx = rankOf(x);
    const ry = rankOf(y);
    if (rx !== ry) return rx - ry;
    const dx = x.deadline ? new Date(x.deadline).getTime() : Infinity;
    const dy = y.deadline ? new Date(y.deadline).getTime() : Infinity;
    if (dx !== dy) return dx - dy;
    return new Date(y.createdAt) - new Date(x.createdAt);
  });

  // Write back an accurate cache (scalars only — never touch items[]).
  if (persist && rows.length) {
    const bySavedId = storedMap;
    await Promise.all(rows.map((r) => {
      const prev = bySavedId.get(String(r._id));
      const wantAllDone = r.status === 'completed';
      const sameCount = prev && prev.completedCount === r.done && prev.totalCount === r.total;
      const sameAllDone = prev && (!!prev.allCompletedAt) === wantAllDone;
      if (prev && sameCount && sameAllDone) return null; // nothing changed
      const set = {
        classId: r.classId,
        completedCount: r.done,
        totalCount: r.total,
        lastRecomputedAt: now,
      };
      if (!wantAllDone) set.allCompletedAt = null;
      else if (!prev || !prev.allCompletedAt) set.allCompletedAt = now;
      return AssignmentProgress.updateOne(
        { assignmentId: r._id, studentId },
        { $set: set, $setOnInsert: { assignmentId: r._id, studentId } },
        { upsert: true },
      ).catch(() => {});
    }));
  }

  // homework warning — threshold is per-class; use the strictest class the
  // student is over the line in (report against that class's policy).
  let homeworkWarning = null;
  const missedByClass = new Map();
  for (const r of rows) {
    if (r.status !== 'overdue' && !r.late) continue;
    const k = String(r.classId);
    const c = missedByClass.get(k) || { overdue: 0, late: 0 };
    if (r.late) c.late += 1; else c.overdue += 1;
    missedByClass.set(k, c);
  }
  for (const [cid, c] of missedByClass) {
    const n = effectiveMissCount(c.overdue, c.late);
    const cls = classMap.get(cid);
    const thr = withPolicyDefaults(cls?.policy).homeworkMissThreshold;
    if (n >= thr) {
      if (!homeworkWarning || n > homeworkWarning.missedCount) {
        homeworkWarning = { classId: cid, missedCount: n, overdueCount: c.overdue, lateCount: c.late, threshold: thr, className: cls?.name || '' };
      }
    }
  }

  const homeworkDueSoon = dueSoonByClass(rows, missedByClass, classMap, now);

  // The thresholds the dashboard's "Cách tính bài tập" panel quotes — per
  // class (teacher-editable), so it used to hard-code the defaults (2 / 4 / 8)
  // and could tell a student the wrong numbers. Several classes → strictest.
  const pols = classes.map((c) => withPolicyDefaults(c.policy));
  const homeworkPolicy = pols.length ? {
    lockThreshold: Math.min(...pols.map((p) => p.homeworkLockThreshold)),
    warnThreshold: Math.min(...pols.map((p) => p.homeworkWarnThreshold)),
    failThreshold: Math.min(...pols.map((p) => p.homeworkFailThreshold)),
  } : null;

  return { assignments: rows, homeworkWarning, homeworkDueSoon, homeworkLock, homeworkPolicy, hasClasses: true };
}

// Homework is only nagged about shortly before its deadline (owner's rule,
// 2026-12-30): per class, the unfinished assignments due within DUE_SOON_MS,
// with how many misses the student already has against the fail threshold.
const DUE_SOON_MS = 24 * 60 * 60 * 1000;
function dueSoonByClass(rows, missedByClass, classMap, now) {
  const out = new Map();
  for (const r of rows) {
    if (r.status === 'completed' || r.status === 'overdue' || !r.deadline) continue;
    const left = new Date(r.deadline).getTime() - now.getTime();
    if (left < 0 || left > DUE_SOON_MS) continue;
    const k = String(r.classId);
    if (!out.has(k)) {
      const m = missedByClass.get(k) || { overdue: 0, late: 0 };
      out.set(k, {
        classId: k, className: r.className, items: [],
        missedCount: effectiveMissCount(m.overdue, m.late),
        failThreshold: withPolicyDefaults(classMap.get(k)?.policy).homeworkFailThreshold,
      });
    }
    out.get(k).items.push({ _id: r._id, title: r.title, deadline: r.deadline });
  }
  for (const c of out.values()) c.items.sort((x, y) => new Date(x.deadline) - new Date(y.deadline));
  return [...out.values()];
}

// ── One computation per student at a time ──────────────────────────────
// A dashboard load asks for the same aggregate three times at once:
// GET /api/nav/summary (homeworkSummary), GET /api/assignments/mine and
// GET /api/classes/my/overview (missed-homework badge). Each used to run the
// whole thing — every query, every attempt-history scan — in parallel with
// the others. Calls that arrive while one is IN FLIGHT now share its result;
// nothing is kept once it settles, so a request made after the student's
// latest change always computes fresh (no time-based staleness). Always
// `persist`: its writes are guarded no-ops in steady state and keep the
// teacher's "X/Y hoàn thành" rollup honest whichever caller got there first.
const _inFlight = new Map(); // studentId -> Promise
function getStudentAssignmentsShared(studentId) {
  const k = String(studentId);
  const running = _inFlight.get(k);
  if (running) return running;
  const p = getStudentAssignments(studentId, new Date(), { persist: true })
    .finally(() => { if (_inFlight.get(k) === p) _inFlight.delete(k); });
  _inFlight.set(k, p);
  return p;
}

// ── Live "how many assignments is this student currently behind on, in this
//    one class" — sourced from getStudentAssignments's per-assignment rows.
//    Used by classAttendanceService (refreshClass/refreshEnrollment) to fold
//    homework misses into the enrollment's warning/failed status, alongside
//    attendance. Recomputed fresh every call, same as the rest of that
//    status machinery — a teacher extending a deadline lowers this number on
//    the next refresh. Making the work up late turns a miss into a "late"
//    one: 2 late = 1 miss. Archiving does NOT clear anything: an archived
//    assignment left incomplete keeps counting (archivedIsMissed).
//    Returns { count, overdue, late } — count is what the thresholds see.
async function getOverdueCountForClass(studentId, classId, now = new Date()) {
  const { assignments } = await getStudentAssignments(studentId, now, { includeArchivedClasses: true });
  let overdue = 0, late = 0;
  for (const a of assignments) {
    if (String(a.classId) !== String(classId)) continue;
    if (a.status === 'overdue') overdue += 1;
    else if (a.late) late += 1;
  }
  return { count: effectiveMissCount(overdue, late), overdue, late };
}

// Every missed (overdue + incomplete, archived included) and late-made-up
// assignment per class, for the student's own "Lớp học của tôi" card /
// warning popup. Map classId -> { count, missed: [...], late: [...] } where
// each entry is { _id, title, deadline, archived, done, total }.
// No `now` = a live student request: shares an in-flight computation.
// `opts` (e.g. { includeArchivedClasses, readOnly }) → a fresh computation.
async function getMissedAssignmentsByClass(studentId, now, opts = null) {
  const { assignments } = opts ? await getStudentAssignments(studentId, now || new Date(), opts)
    : now ? await getStudentAssignments(studentId, now) : await getStudentAssignmentsShared(studentId);
  const out = new Map();
  for (const a of assignments) {
    if (a.status !== 'overdue' && !a.late) continue;
    const k = String(a.classId);
    if (!out.has(k)) out.set(k, { count: 0, missed: [], late: [] });
    const entry = { _id: a._id, title: a.title, deadline: a.deadline, archived: !!a.archived, done: a.done, total: a.total };
    (a.late ? out.get(k).late : out.get(k).missed).push(entry);
  }
  for (const v of out.values()) v.count = effectiveMissCount(v.missed.length, v.late.length);
  return out;
}

function displayNameOf(u) {
  if (!u) return '';
  const full = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
  return full || u.username || '';
}

// lightweight version for nav.js
// No `now` = a live student request: shares an in-flight computation.
async function getStudentHomeworkSummary(studentId, now) {
  const { assignments, homeworkWarning, homeworkDueSoon, homeworkLock, hasClasses } = now
    ? await getStudentAssignments(studentId, now) : await getStudentAssignmentsShared(studentId);
  now = now || new Date();
  const incomplete = assignments.filter((a) => a.status !== 'completed');
  const overdue = assignments.filter((a) => a.status === 'overdue');
  const next = incomplete
    .filter((a) => a.deadline && new Date(a.deadline) >= now)
    .sort((x, y) => new Date(x.deadline) - new Date(y.deadline))[0] || null;
  return {
    hasClasses,
    incompleteCount: incomplete.length,
    overdueCount: overdue.length,
    nearestDeadline: next ? next.deadline : null,
    nearestTitle: next ? next.title : null,
    warn: !!homeworkWarning,
    warning: homeworkWarning,
    dueSoon: homeworkDueSoon,
    lock: homeworkLock,
  };
}

// ── Student: mark an external/image item done (or undo) ────────────────
async function markManualItem(studentId, assignmentId, itemId, done) {
  const assignment = await Assignment.findById(assignmentId).lean();
  if (!assignment) return { error: 404, message: 'Không tìm thấy bài tập' };
  const enrollment = await ClassEnrollment.findOne({ classId: assignment.classId, studentId, removedAt: null });
  if (!enrollment) return { error: 403, message: 'Bạn không thuộc lớp của bài tập này' };

  const resource = assignment.resources.find((r) => String(r._id) === String(itemId));
  if (!resource) return { error: 404, message: 'Không tìm thấy mục này trong bài tập' };
  if (itemIsAutoTracked(resource)) {
    return { error: 400, message: 'Mục này được hệ thống tự động ghi nhận, không thể tự đánh dấu.' };
  }
  if (done) {
    const row = await getLockState(studentId, assignmentId);
    if (row && row.locked) return { error: 423, code: 'HOMEWORK_LOCKED', message: lockedMessage(row) };
  }

  // Resolve (and, if just reached, persist) vocab goals BEFORE loading the
  // doc below — its save() rewrites items[], so a sticky auto item pushed
  // after the load would be clobbered.
  const vocabGoals = assignment.resources.some(isVocabItem)
    ? await resolveVocabGoals(studentId, [assignment],
      new Map([[String(assignment._id), await AssignmentProgress.findOne({ assignmentId, studentId }).lean()]]))
    : new Map();

  let doc = await AssignmentProgress.findOne({ assignmentId, studentId });
  if (!doc) {
    doc = new AssignmentProgress({ assignmentId, classId: assignment.classId, studentId, enrollmentId: enrollment._id, totalCount: assignment.resources.length });
  }
  const idx = doc.items.findIndex((it) => String(it.resourceItemId) === String(itemId));
  if (done) {
    const entry = { resourceItemId: resource._id, status: 'completed', source: 'manual', completedAt: new Date() };
    if (idx >= 0) doc.items[idx] = entry; else doc.items.push(entry);
  } else if (idx >= 0) {
    doc.items.splice(idx, 1);
  }

  // Recount against BOTH the manual ticks and the live internal completion —
  // otherwise a fully-done assignment that mixes an internal resource with an
  // external link would cache completedCount/allCompletedAt as if only the
  // external part counted.
  const completedIds = new Set(doc.items.filter((it) => it.status === 'completed').map((it) => String(it.resourceItemId)));
  const internalItems = assignment.resources.filter((r) => r.kind === 'internal').map(rcs.completionItem);
  if (internalItems.length) {
    const completion = await rcs.checkCompleted(studentId, internalItems, assignment.createdAt);
    for (const r of assignment.resources) {
      if (r.kind !== 'internal') continue;
      const hit = completion.get(rcs.completionKey(r));
      if (rcs.hitPasses(hit, r.resourceType, assignment.createdAt)) completedIds.add(String(r._id));
    }
  }
  for (const r of assignment.resources) {
    if (isVocabItem(r) && vocabGoals.get(vocabGoalKey(assignment._id, r._id))?.completed) completedIds.add(String(r._id));
  }
  doc.completedCount = assignment.resources.filter((r) => completedIds.has(String(r._id))).length;
  doc.totalCount = assignment.resources.length;
  if (doc.completedCount > 0 && !doc.firstCompletedAt) doc.firstCompletedAt = new Date();
  doc.allCompletedAt = doc.totalCount > 0 && doc.completedCount >= doc.totalCount ? (doc.allCompletedAt || new Date()) : null;
  await doc.save();
  return { ok: true, completedCount: doc.completedCount, totalCount: doc.totalCount };
}

// ── Student: start the class's fixed-bundle mock test ──────────────────
// Resolves + authorises a homework mock_test item for this student and
// returns what mockTestService.startMockTest's `assigned` option needs.
// Same visibility rules as getStudentAssignments: active enrollment, not
// assigned before they joined; an archived assignment can still be made up.
async function getAssignedMock(studentId, assignmentId, itemId) {
  if (!mongoose.isValidObjectId(assignmentId) || !mongoose.isValidObjectId(itemId)) {
    return { error: 404, message: 'Không tìm thấy bài thi thử được giao' };
  }
  const assignment = await Assignment.findById(assignmentId).lean();
  if (!assignment || !['active', 'archived'].includes(assignment.status)) {
    return { error: 404, message: 'Không tìm thấy bài thi thử được giao' };
  }
  const enrollment = await ClassEnrollment.findOne({ classId: assignment.classId, studentId, removedAt: null }).lean();
  if (!enrollment || assignedBeforeEnrollment(assignment, enrollment)) {
    return { error: 403, message: 'Bạn không thuộc lớp của bài tập này' };
  }
  const item = assignment.resources.find((r) => String(r._id) === String(itemId));
  if (!item || !rcs.isFixedMock(item)) return { error: 404, message: 'Không tìm thấy bài thi thử được giao' };
  const row = await getLockState(studentId, assignment._id);
  if (row && row.locked) return { error: 423, code: 'HOMEWORK_LOCKED', message: lockedMessage(row) };
  return { assignmentId: assignment._id, itemId: item._id, bundle: item.mockBundle };
}

// ── Teacher: per-student progress table for one assignment ─────────────
async function getAssignmentProgressTable(assignment, now = new Date()) {
  // Unlike the roster tab (which intentionally lists every enrollment ever,
  // removed ones included, as an audit trail), a removed-then-re-added
  // student must collapse to ONE row here: AssignmentProgress/completion are
  // keyed by studentId (not enrollmentId, deliberately — see this file's
  // header comment), so the old removed enrollment and the new active one
  // would otherwise render as two rows with byte-identical completion data.
  // Prefer the active enrollment; among two with the same active/removed
  // status (e.g. removed twice, never currently active), keep the most
  // recently created one.
  const allEnrollments = await ClassEnrollment.find({ classId: assignment.classId }).sort({ createdAt: 1 }).lean();
  const byStudent = new Map();
  for (const e of allEnrollments) {
    const prev = byStudent.get(String(e.studentId));
    if (!prev || !e.removedAt || prev.removedAt) byStudent.set(String(e.studentId), e);
  }
  // A student who had already left when this was given was never asked to do
  // it — no row at all, so they never read as "thiếu" on newer homework.
  const enrollments = [...byStudent.values()].filter((e) => !leftBeforeAssigned(assignment, e));
  const students = await User.find({ _id: { $in: enrollments.map((e) => e.studentId) } })
    .select('username firstName lastName').lean();
  const sMap = new Map(students.map((s) => [String(s._id), s]));

  const internalItems = assignment.resources.filter((r) => r.kind === 'internal').map(rcs.completionItem);
  const gone = await rcs.missingResourceItemIds(assignment.resources);
  const stored = await AssignmentProgress.find({ assignmentId: assignment._id }).lean();
  const storedMap = new Map(stored.map((p) => [String(p.studentId), p]));

  const rows = await Promise.all(enrollments.map(async (e) => {
    const completion = await rcs.checkCompleted(e.studentId, internalItems, assignment.createdAt);
    const manualCompleted = new Set(
      (storedMap.get(String(e.studentId))?.items || []).filter((it) => it.source === 'manual' && it.status === 'completed').map((it) => String(it.resourceItemId))
    );
    const completedIds = new Set(manualCompleted);
    const mockByItem = new Map();
    const sticky = stickyAutoItems(storedMap.get(String(e.studentId)));
    const stickyWrites = [];
    for (const r of assignment.resources) {
      if (r.kind !== 'internal') continue;
      const hit = completion.get(rcs.completionKey(r));
      if (sticky.has(String(r._id))) completedIds.add(String(r._id));
      else if (rcs.hitPasses(hit, r.resourceType, assignment.createdAt)) {
        completedIds.add(String(r._id));
        stickyWrites.push(persistAutoDone(e.studentId, assignment, r, hit.completedAt, hit.attemptId || '').catch(() => {}));
      }
      if (hit && hit.mock) mockByItem.set(String(r._id), hit.mock);
    }
    await Promise.all(stickyWrites);
    const vocabGoals = await resolveVocabGoals(e.studentId, [assignment],
      new Map([[String(assignment._id), storedMap.get(String(e.studentId))]]), now);
    for (const r of assignment.resources) {
      if (isVocabItem(r) && vocabGoals.get(vocabGoalKey(assignment._id, r._id))?.completed) completedIds.add(String(r._id));
    }
    const partial = [...vocabGoals.values()].some((v) => !v.completed && v.practiced > 0);
    const derived = deriveAssignmentStatus(assignment, completedIds, now, { partial, gone });
    const { done, total } = derived;
    // Joined after this assignment was given — not theirs to do
    // (getStudentAssignments skips it the same way).
    const status = derived.status !== 'completed' && assignedBeforeEnrollment(assignment, e) ? 'not_applicable' : derived.status;
    return {
      enrollmentId: e._id, studentId: e.studentId, removed: !!e.removedAt,
      student: { name: displayNameOf(sMap.get(String(e.studentId))), username: sMap.get(String(e.studentId))?.username || '' },
      completed: done, total, missing: total - done, status,
      // joined after it was given, but the teacher made them do it ("Bắt làm")
      forced: joinedAfterGiven(assignment, e) && teacherRequired(assignment, e),
      late: status === 'completed' && missFlagApplies(assignment, storedMap.get(String(e.studentId))),
      allCompletedAt: storedMap.get(String(e.studentId))?.allCompletedAt || null,
      items: assignment.resources.map((r) => ({
        itemId: r._id, kind: r.kind, label: r.label || r.title || '', bookSlot: r.bookSlot || null,
        completed: completedIds.has(String(r._id)),
        removed: !completedIds.has(String(r._id)) && gone.has(String(r._id)),
        vocabGoal: isVocabItem(r) ? shapeVocabGoal(vocabGoals.get(vocabGoalKey(assignment._id, r._id))) : undefined,
        fixedMock: rcs.isFixedMock(r) || undefined,
        mock: mockByItem.get(String(r._id)) || undefined,
      })),
    };
  }));
  rows.sort((a, b) => a.completed / (a.total || 1) - b.completed / (b.total || 1));
  return rows;
}

// Teacher list "Hoàn thành X/Y" for EVERY assignment of one class in one go.
// Same counts as running getAssignmentProgressTable per assignment (only
// active students; joined-after-and-not-done = not_applicable, out of Y), but
// that cost students × assignments completion checks — 22 s for a 12-student
// class with 30 assignments (2026-12-18), past the admin's 30 s timeout under
// load. Here class data is read once and each student gets ONE batched
// completion check across all their assignments, with the earliest createdAt
// as `since` and each assignment's own createdAt re-checked by hitPasses —
// exactly how the student's own homework page (getStudentAssignments) decides
// ticks, so both sides agree. Items already settled by stored ticks (sticky
// auto / manual) are never re-checked.
// Returns Map<assignmentId, { completedStudents, assignedStudents }>.
async function getClassAssignmentCounts(assignments, now = new Date()) {
  const out = new Map(assignments.map((a) => [String(a._id), { completedStudents: 0, assignedStudents: 0 }]));
  if (!assignments.length) return out;
  const classId = assignments[0].classId;
  // One active enrollment per student (a re-added student's removed rows
  // only ever made "removed" rows, which neither count includes).
  const active = await ClassEnrollment.find({ classId, removedAt: null }).sort({ createdAt: 1 }).lean();
  const enrollmentOf = new Map();
  for (const e of active) enrollmentOf.set(String(e.studentId), e);
  if (!enrollmentOf.size) return out;

  const allResources = assignments.flatMap((a) => a.resources);
  const [stored, gone] = await Promise.all([
    AssignmentProgress.find({ assignmentId: { $in: assignments.map((a) => a._id) }, studentId: { $in: [...enrollmentOf.keys()] } }).lean(),
    rcs.missingResourceItemIds(allResources),
  ]);
  const storedOf = new Map(); // studentId -> Map<assignmentId, progress>
  for (const p of stored) {
    const k = String(p.studentId);
    if (!storedOf.has(k)) storedOf.set(k, new Map());
    storedOf.get(k).set(String(p.assignmentId), p);
  }

  const hasVocab = assignments.some((a) => a.resources.some(isVocabItem));

  // Content lookups inside checkCompleted (lessons, topics…) are shared
  // between students per document id — see utils/requestMemo memoDocs.
  const perStudent = await Promise.all([...enrollmentOf.entries()].map(async ([sid, e]) => {
    const storedMap = storedOf.get(sid) || new Map();
    const settled = new Map(assignments.map((a) => [String(a._id), settledItemIds(storedMap.get(String(a._id)))]));
    const pending = []; // [assignment, resource] still needing the live check
    for (const a of assignments) {
      const done = settled.get(String(a._id));
      for (const r of a.resources) {
        if (r.kind === 'internal' && !done.has(String(r._id))) pending.push([a, r]);
      }
    }
    const since = pending.reduce((min, [a]) => (!min || a.createdAt < min ? a.createdAt : min), null);
    const [completion, vocabGoals] = await Promise.all([
      pending.length ? rcs.checkCompleted(e.studentId, pending.map(([, r]) => rcs.completionItem(r)), since) : new Map(),
      hasVocab ? resolveVocabGoals(e.studentId, assignments, storedMap, now) : new Map(),
    ]);

    const stickyWrites = [];
    const result = [];
    for (const a of assignments) {
      const completedIds = new Set(settled.get(String(a._id)));
      for (const r of a.resources) {
        if (r.kind !== 'internal' || completedIds.has(String(r._id))) continue;
        const hit = completion.get(rcs.completionKey(r));
        if (rcs.hitPasses(hit, r.resourceType, a.createdAt)) {
          completedIds.add(String(r._id));
          stickyWrites.push(persistAutoDone(e.studentId, a, r, hit.completedAt, hit.attemptId || '').catch(() => {}));
        }
      }
      let partial = false;
      for (const r of a.resources) {
        if (!isVocabItem(r)) continue;
        const v = vocabGoals.get(vocabGoalKey(a._id, r._id));
        if (v?.completed) completedIds.add(String(r._id));
        else if (v && v.practiced > 0) partial = true;
      }
      const derived = deriveAssignmentStatus(a, completedIds, now, { partial, gone });
      const status = derived.status !== 'completed' && assignedBeforeEnrollment(a, e) ? 'not_applicable' : derived.status;
      result.push([String(a._id), status]);
    }
    await Promise.all(stickyWrites);
    return result;
  }));

  for (const rows of perStudent) {
    for (const [aid, status] of rows) {
      const c = out.get(aid);
      if (status === 'completed') c.completedStudents += 1;
      if (status !== 'not_applicable') c.assignedStudents += 1;
    }
  }
  return out;
}

module.exports = {
  deriveAssignmentStatus,
  isExamAssignment,
  getStudentAssignments,
  getStudentAssignmentsShared,
  getStudentHomeworkSummary,
  getOverdueCountForClass,
  effectiveMissCount,
  missFlagApplies,
  getMissedAssignmentsByClass,
  archivedIsMissed,
  assignedBeforeEnrollment,
  markManualItem,
  getAssignedMock,
  applyHomeworkLocks,
  getAssignmentProgressTable,
  getClassAssignmentCounts,
  displayNameOf,
  DEADLINE_SOON_MS,
};
