'use strict';

// Class homework "vocab_goal" items — "học N từ trong sổ từ vựng". The
// teacher either targets one default book (resource.bookSlot = "Sổ N",
// utils/defaultVocabBooks.js) or lets the student use any book they have
// (bookSlot null: Sổ 1–5, their own books, "Từ của lớp" — since 2026-11-26;
// was Sổ 1–5 only). Best book wins — never summed across books.
//
// "vocab_list" items ("Bộ từ của lớp", evaluateList below) are the teacher's
// own word list instead of a quota: every listed word must be practised.
//
// Evidence is graded vocab-book practice only (SavedWord
// .lastPracticedAt / .lastPracticeCorrect, written solely by
// vocabBookService.recordPracticeResult) since the assignment was created.
//
// Pass rule for one book:
//   - book has >= N words: practised >= N distinct words AND >= 70% of N
//     answered correctly (a word's LATEST answer counts, so re-practising a
//     missed word and getting it right fixes it).
//   - size < N: not eligible yet (`too_small`) — the student has to save
//     words until the book holds N, however close it is (owner's rule
//     2026-10-01: 97/100 words all practised is still NOT done; the old
//     "50+ words, practise the whole book = pass" shortcut is gone). The
//     dashboard tells the student how many words to save.

const mongoose = require('mongoose');
const VocabBook = require('../models/VocabBook');
const { PASS_PERCENT } = require('./resourceCompletionService');
const { canonicalName, assignDefaultSlots } = require('../utils/defaultVocabBooks');

const MIN_WORD_COUNT = 5;
const MAX_WORD_COUNT = 300; // = a VocabBook's own word cap (addWord / mergeBooks)
// "Bộ từ của lớp" list size
const LIST_MIN_WORDS = 3;
const LIST_MAX_WORDS = 100;

// When the quota was reached: walk the counted words in answer order and
// stop at the first moment both bars are met. Both counts only grow as words
// are added, so that moment is well defined. Used as the homework item's
// completedAt — the old "now" stamped the moment someone next opened the
// homework list, which could read as after the deadline.
function reachedAtOf(words, sinceMs, wordCount, needCorrect) {
  const done = words
    .filter((w) => w.lastPracticedAt && new Date(w.lastPracticedAt).getTime() >= sinceMs)
    .sort((a, b) => new Date(a.lastPracticedAt) - new Date(b.lastPracticedAt));
  let practiced = 0, correct = 0;
  for (const w of done) {
    practiced += 1;
    if (w.lastPracticeCorrect === true) correct += 1;
    if (practiced >= wordCount && correct >= needCorrect) return new Date(w.lastPracticedAt);
  }
  return null;
}

// `size` = the book's word count when `words` holds only part of it (level
// books arrive with just their practised words — loadBooksForGoal).
function evaluateBook(words, since, wordCount, size = words.length) {
  const sinceMs = since ? new Date(since).getTime() : 0;
  let practiced = 0, correct = 0;
  for (const w of words) {
    if (!w.lastPracticedAt || new Date(w.lastPracticedAt).getTime() < sinceMs) continue;
    practiced += 1;
    if (w.lastPracticeCorrect === true) correct += 1;
  }
  if (size >= wordCount) {
    const needCorrect = Math.ceil((wordCount * PASS_PERCENT) / 100);
    const completed = practiced >= wordCount && correct >= needCorrect;
    return {
      mode: 'quota', completed,
      practiced, correct, target: wordCount, needCorrect, bookSize: size,
      reachedAt: completed ? reachedAtOf(words, sinceMs, wordCount, needCorrect) : null,
    };
  }
  // Not eligible yet: minSize = words the book must hold before the quota applies.
  return { mode: 'too_small', completed: false, practiced, correct, target: wordCount, needCorrect: 0, bookSize: size, minSize: wordCount };
}

// Higher = closer to done. Completed first, then eligible over too-small,
// then share of the target practised, then correct answers, then (for an
// untouched start) the book closest to holding the full quota.
function rankOf(r, wordCount) {
  return [
    r.completed ? 1 : 0,
    r.mode === 'too_small' ? 0 : 1,
    r.target ? Math.min(r.practiced, r.target) / r.target : 0,
    r.needCorrect ? Math.min(r.correct, r.needCorrect) / r.needCorrect : 0,
    Math.min(r.bookSize, wordCount),
  ];
}
function better(a, b, wordCount) {
  const ra = rankOf(a, wordCount), rb = rankOf(b, wordCount);
  for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] > rb[i];
  return false;
}

// Pure: best book's result across `books` ([{ _id, name, emoji, slot, words }]).
function evaluateBooks(books, since, wordCount) {
  let best = null;
  for (const b of books || []) {
    const r = {
      ...evaluateBook(b.words || [], since, wordCount, b.size ?? (b.words || []).length),
      bookId: b._id, bookName: b.name || '', bookEmoji: b.emoji || '', bookSlot: b.slot ?? null,
    };
    if (!best || better(r, best, wordCount)) best = r;
  }
  if (!best) {
    return { mode: 'no_book', completed: false, practiced: 0, correct: 0, target: wordCount, needCorrect: 0, bookSize: 0, bookId: null, bookName: '', bookEmoji: '', bookSlot: null, wordCount };
  }
  return { ...best, wordCount };
}

const wordKey = (w) => String(w || '').toLowerCase().trim().replace(/\s+/g, ' ');

// Pure: a "Bộ từ của lớp" list against ALL of the student's books. A listed
// word counts once, wherever it lives (the same word in Sổ 2 and in "Từ của
// lớp" is one word): its most recent graded answer since `since` decides.
// Done = every listed word practised AND >= PASS_PERCENT of them right.
// `present` = listed words the student has in some book (the rest still
// have to be added — the homework "Bắt đầu" button does that).
// Newest graded answer since `since` of every word in `books`, by wordKey:
// key -> { at, correct }. `present` = every word key found in some book.
function latestAnswers(books, since) {
  const sinceMs = since ? new Date(since).getTime() : 0;
  const latest = new Map();
  const present = new Set();
  let classBook = null;
  for (const b of books || []) {
    if (b.classBook && !classBook) classBook = b;
    for (const w of b.words || []) {
      const k = wordKey(w.word);
      if (!k) continue;
      present.add(k);
      if (!w.lastPracticedAt) continue;
      const at = new Date(w.lastPracticedAt).getTime();
      if (at < sinceMs) continue;
      const prev = latest.get(k);
      if (!prev || at > prev.at) latest.set(k, { at, correct: w.lastPracticeCorrect === true });
    }
  }
  return { latest, present, classBook };
}

function evaluateList(listWords, books, since) {
  const keys = [...new Set((listWords || []).map((w) => wordKey(w.word || w)).filter(Boolean))];
  const target = keys.length;
  const { latest, present, classBook } = latestAnswers(books, since);
  const evidence = keys.map((k) => latest.get(k)).filter(Boolean).sort((a, b) => a.at - b.at);
  const needCorrect = Math.ceil((target * PASS_PERCENT) / 100);
  let practiced = 0, correct = 0, reachedAt = null;
  for (const e of evidence) {
    practiced += 1;
    if (e.correct) correct += 1;
  }
  const completed = target > 0 && practiced >= target && correct >= needCorrect;
  if (completed) {
    // first moment both bars were met, walking answers in time order
    let p = 0, c = 0;
    for (const e of evidence) {
      p += 1; if (e.correct) c += 1;
      if (p >= target && c >= needCorrect) { reachedAt = new Date(e.at); break; }
    }
  }
  return {
    mode: 'list', completed, practiced, correct, target, needCorrect, wordCount: target,
    present: keys.filter((k) => present.has(k)).length,
    bookId: classBook ? classBook._id : null, bookName: classBook ? classBook.name : '', bookEmoji: classBook ? classBook.emoji : '',
    bookSize: null, bookSlot: null, reachedAt,
  };
}

// The student's books with only the fields evaluateBook/evaluateList read.
// Default books get their slot (and canonical name), resolved in memory with
// the same assignDefaultSlots ensureDefaultBooks uses, so a legacy default
// that hasn't been tagged yet (student hasn't opened the vocab page since
// the deploy) still maps to the right slot — without a write on this read
// path. Every other book (own books, "Từ của lớp") has slot null.
// `bookSlot` given = just that default book.
//
// IELTS level books hold ~2000 words each: only their words practised since
// `since` (the earliest open goal's start) or named by a "Bộ từ của lớp"
// list (`listWords`) leave the database, plus their size — shipping the
// whole books on every homework check used up the free Atlas tier's weekly
// transfer and slowed the whole site (2026-12-05).
async function loadBooksForGoal(studentId, bookSlot = null, { since = null, listWords = [] } = {}) {
  const sinceDate = since ? new Date(since) : new Date(0);
  const keys = [...new Set((listWords || []).map((w) => wordKey(w.word || w)).filter(Boolean))];
  const all = { $ifNull: ['$words', []] };
  const slim = (input) => ({ $map: { input, as: 'w', in: {
    _id: '$$w._id', word: '$$w.word', lastPracticedAt: '$$w.lastPracticedAt', lastPracticeCorrect: '$$w.lastPracticeCorrect',
  } } });
  const docs = await VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(studentId)) } },
    { $sort: { _id: 1 } },
    { $project: {
      name: 1, emoji: 1, isDefault: 1, defaultSlot: 1, classBook: 1, levelBook: 1,
      size: { $size: all },
      words: { $cond: [
        { $eq: [{ $type: '$levelBook' }, 'string'] },
        slim({ $filter: { input: all, as: 'w', cond: { $or: [
          { $gte: ['$$w.lastPracticedAt', sinceDate] },
          { $in: [{ $toLower: { $trim: { input: { $ifNull: ['$$w.word', ''] } } } }, keys] },
        ] } } }),
        slim(all),
      ] },
    } },
  ]);
  const { bySlot } = assignDefaultSlots(docs.filter((d) => d.isDefault));
  const slotOf = new Map();
  for (const [slot, b] of bySlot) slotOf.set(String(b._id), slot);
  const out = [];
  for (const b of docs) {
    const slot = slotOf.get(String(b._id)) ?? null;
    if (bookSlot && slot !== bookSlot) continue;
    out.push({ ...b, slot, name: slot ? canonicalName(slot) : b.name });
  }
  // Sổ 1..5 first (in slot order), then the rest in creation order
  return out.sort((x, y) => (x.slot ?? 99) - (y.slot ?? 99));
}

module.exports = {
  evaluateBook, evaluateBooks, evaluateList, latestAnswers, loadBooksForGoal, wordKey,
  MIN_WORD_COUNT, MAX_WORD_COUNT, LIST_MIN_WORDS, LIST_MAX_WORDS,
};
