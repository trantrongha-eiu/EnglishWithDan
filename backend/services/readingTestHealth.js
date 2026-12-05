/**
 * backend/services/readingTestHealth.js
 * A fixed Reading test (passageIds: 3 pinned passages) can't be started once
 * one of its passages is hidden (isActive:false — e.g. an incomplete passage
 * kept off per the "đề thiếu câu thì ẩn" rule) or deleted:
 * readingService.startTest answers `fixed_passage_missing`. Such a test must
 * not be listed for students nor end up in a Full Mock Test bundle — a class
 * mock that pointed at one (Vol 4 - Test 9, 2026-12-05) left every student
 * stuck on a blank Reading page right after Listening, the proctor counting
 * each attempt to get out until the run was voided.
 */
const Passage = require('../models/Passage');
const ReadingTest = require('../models/ReadingTest');

// Ids (strings) of fixed tests that pin a hidden or deleted passage.
async function brokenFixedTestIds() {
  const tests = await ReadingTest.find({ 'passageIds.0': { $exists: true } }).select('passageIds').lean();
  const all = tests.flatMap(t => t.passageIds || []);
  if (!all.length) return [];
  const live = new Set((await Passage.find({ _id: { $in: all }, isActive: true }).select('_id').lean()).map(p => String(p._id)));
  return tests.filter(t => (t.passageIds || []).some(id => !live.has(String(id)))).map(t => String(t._id));
}

// One test: true when it can be started (random-sample tests always can).
async function isStartable(testOrId) {
  const t = testOrId && testOrId.passageIds
    ? testOrId
    : await ReadingTest.findById(testOrId).select('passageIds').lean();
  if (!t) return false;
  const ids = t.passageIds || [];
  if (!ids.length) return true;
  const n = await Passage.countDocuments({ _id: { $in: ids }, isActive: true });
  return n === new Set(ids.map(String)).size;
}

module.exports = { brokenFixedTestIds, isStartable };
