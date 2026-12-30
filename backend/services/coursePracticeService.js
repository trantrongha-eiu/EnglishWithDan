// Reading / Listening practice inside a course lesson (Mindset):
// WT1Lesson.practiceLinks point at a Passage / ListeningSection opened in the
// normal reading.html / listening.html. The student's results live in
// ReadingPracticeAttempt / ListeningPracticeAttempt (90-day TTL, like every
// other practice log). This module reads the best result per link — the
// lesson page shows it, and a Mindset lesson given as homework only ticks
// when every one of them reaches the pass bar (resourceCompletionService).
'use strict';

const mongoose = require('mongoose');
const ReadingPracticeAttempt = require('../models/ReadingPracticeAttempt');
const ListeningPracticeAttempt = require('../models/ListeningPracticeAttempt');
const WritingAttempt = require('../models/WritingAttempt');
const { COUNTABLE_ATTEMPT } = require('./attemptVisibility');

// The Writing books (WRITING-1|2|3) link their full essays the same way
// (kind 'writing', /app/writing?taskType=&taskId=). Their "score" is the
// length: words written / the exam minimum (150 or 250), so the same 70% bar
// only turns away an essay that is far too short — quality is the teacher's call.

// practiceLinks[] → [{ kind: 'reading'|'listening'|'writing', id }] (grammar / other links skipped).
// Seeded links are /app/reading?… now; rows seeded before 2026-12-05 still say /reading.html?…
function practiceRefs(links) {
  const out = [];
  for (const p of links || []) {
    const url = String((p && p.url) || '');
    let m = /^\/(?:app\/reading|reading\.html)\?(?:.*&)?passageId=([a-f0-9]{24})/i.exec(url);
    const title = String((p && (p.title || p.label)) || '');
    if (m) { out.push({ kind: 'reading', id: m[1], title }); continue; }
    m = /^\/(?:app\/listening|listening\.html)\?(?:.*&)?sectionId=([a-f0-9]{24})/i.exec(url);
    if (m) { out.push({ kind: 'listening', id: m[1], title }); continue; }
    m = /^\/app\/writing\?taskType=([12])&taskId=([a-f0-9]{24})/i.exec(url);
    if (m) out.push({ kind: 'writing', id: m[2], title, taskType: Number(m[1]), ...(p.group ? { group: p.group } : {}) });
  }
  return out;
}

// The course-lesson homework bar (resourceCompletionService PASS_PERCENT):
// quiz average and every Reading/Listening test of the lesson.
const PASS_PERCENT = 70;

const pct = (a) => (a.totalQuestions ? Math.min(100, Math.round((a.correctCount / a.totalQuestions) * 100)) : 0);

// "Choose one question" counts as one test: keep the first link of each group
// (bestScores already copied the result of the one that was written).
function onePerGroup(links) {
  const seen = new Set();
  return links.filter((x) => !x.group || (!seen.has(x.group) && seen.add(x.group)));
}

// Best attempt per practice id → Map(id → { correct, total, percent, at, attempts })
async function bestScores(userId, refs) {
  const out = new Map();
  if (!userId || !refs.length) return out;
  const uid = new mongoose.Types.ObjectId(String(userId));
  const ids = (kind) => refs.filter((r) => r.kind === kind).map((r) => new mongoose.Types.ObjectId(r.id));
  const essayIds = (t) => refs.filter((r) => r.kind === 'writing' && r.taskType === t).map((r) => new mongoose.Types.ObjectId(r.id));
  const essays = [1, 2].filter((t) => essayIds(t).length).map((t) => ({ [`task${t}Id`]: { $in: essayIds(t) } }));
  const [reading, listening, writing] = await Promise.all([
    ids('reading').length
      ? ReadingPracticeAttempt.find({ userId: uid, passageId: { $in: ids('reading') }, ...COUNTABLE_ATTEMPT })
        .select('passageId correctCount totalQuestions createdAt').lean().catch(() => [])
      : [],
    ids('listening').length
      ? ListeningPracticeAttempt.find({ userId: uid, sectionId: { $in: ids('listening') }, ...COUNTABLE_ATTEMPT })
        .select('sectionId correctCount totalQuestions createdAt').lean().catch(() => [])
      : [],
    essays.length
      ? WritingAttempt.find({ userId: uid, submissionType: 'practice', $or: essays, ...COUNTABLE_ATTEMPT })
        .select('task1Id task2Id wordCount1 wordCount2 submittedAt createdAt').lean().catch(() => [])
      : [],
  ]);
  const take = (id, a) => {
    const key = String(id);
    const cur = out.get(key);
    const p = pct(a);
    const attempts = (cur ? cur.attempts : 0) + 1;
    if (!cur || p > cur.percent || (p === cur.percent && a.createdAt > cur.at)) {
      out.set(key, { correct: a.correctCount || 0, total: a.totalQuestions || 0, percent: p, at: a.createdAt, attempts });
    } else cur.attempts = attempts;
  };
  for (const a of reading) take(a.passageId, a);
  for (const a of listening) take(a.sectionId, a);
  for (const a of writing) {
    const [words, min] = a.task1Id ? [a.wordCount1 || 0, 150] : [a.wordCount2 || 0, 250];
    take(a.task1Id || a.task2Id, { correctCount: words, totalQuestions: min, createdAt: a.submittedAt || a.createdAt });
  }
  // "Choose one question": the essay handed in counts for the whole group
  for (const r of refs) {
    if (!r.group || out.has(r.id)) continue;
    const twin = refs.find((x) => x.group === r.group && out.has(x.id) && !out.get(x.id).viaGroup);
    if (twin) out.set(r.id, { ...out.get(twin.id), viaGroup: true });
  }
  return out;
}

// Lesson payload helper: practiceLinks with `result` (best score) attached.
async function withResults(userId, links) {
  const refs = practiceRefs(links);
  const best = await bestScores(userId, refs);
  return (links || []).map((p) => {
    const r = practiceRefs([p])[0];
    return r ? { ...p, result: best.get(r.id) || null } : p;
  });
}

module.exports = { practiceRefs, onePerGroup, bestScores, withResults, PASS_PERCENT };
