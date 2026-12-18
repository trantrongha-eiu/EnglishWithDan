'use strict';

// "Nghĩa của bạn" sync: the dictionary popup keeps a word → meaning map in
// localStorage and mirrors every change here, so the student's own meanings
// follow them to any device. See models/DictMyMeaning.js.

const DictMyMeaning = require('../models/DictMyMeaning');

const MAX_WORD = 60;
const MAX_MEANING = 120;
const MAX_PER_USER = 2000;
const MAX_PER_REQUEST = 500;

function normWord(w) {
  return String(w == null ? '' : w).replace(/\s+/g, ' ').trim().toLowerCase();
}
function normMeaning(m) {
  return String(m == null ? '' : m).replace(/\s+/g, ' ').trim();
}

async function list(userId) {
  const rows = await DictMyMeaning.find({ userId })
    .select('word meaning -_id').sort({ updatedAt: 1 }).limit(MAX_PER_USER).lean();
  const meanings = {};
  for (const r of rows) meanings[r.word] = r.meaning;
  return meanings;
}

/**
 * Applies { word: meaning } changes. An empty meaning deletes the word.
 * onlyIfMissing: only add words the student has no meaning for yet (used
 * once per device to upload meanings typed before sync existed, without
 * overwriting newer ones from another device).
 * Returns { saved, removed, skippedLimit }.
 */
async function apply(userId, changes, { onlyIfMissing = false } = {}) {
  const entries = [];
  const seen = new Set();
  for (const [rawWord, rawMeaning] of Object.entries(changes || {})) {
    const word = normWord(rawWord);
    if (!word || word.length > MAX_WORD || seen.has(word)) continue;
    seen.add(word);
    entries.push([word, normMeaning(rawMeaning).slice(0, MAX_MEANING)]);
  }

  const toRemove = onlyIfMissing ? [] : entries.filter(([, m]) => !m).map(([w]) => w);
  let toSet = entries.filter(([, m]) => m);

  let removed = 0;
  if (toRemove.length) {
    const r = await DictMyMeaning.deleteMany({ userId, word: { $in: toRemove } });
    removed = r.deletedCount || 0;
  }

  let skippedLimit = 0;
  if (toSet.length) {
    // New words only fit under the per-student cap; edits to existing
    // words always go through.
    const existing = new Set((await DictMyMeaning.find({ userId, word: { $in: toSet.map(([w]) => w) } })
      .select('word -_id').lean()).map((r) => r.word));
    if (onlyIfMissing) toSet = toSet.filter(([w]) => !existing.has(w));
    const fresh = toSet.filter(([w]) => !existing.has(w));
    if (fresh.length) {
      const room = Math.max(0, MAX_PER_USER - await DictMyMeaning.countDocuments({ userId }));
      if (fresh.length > room) {
        const drop = new Set(fresh.slice(room).map(([w]) => w));
        skippedLimit = drop.size;
        toSet = toSet.filter(([w]) => !drop.has(w));
      }
    }
  }

  if (toSet.length) {
    await DictMyMeaning.bulkWrite(toSet.map(([word, meaning]) => ({
      updateOne: {
        filter: { userId, word },
        update: { $set: { meaning } },
        upsert: true,
      },
    })), { ordered: false });
  }
  return { saved: toSet.length, removed, skippedLimit };
}

module.exports = { list, apply, normWord, MAX_PER_REQUEST, MAX_PER_USER, MAX_WORD, MAX_MEANING };
