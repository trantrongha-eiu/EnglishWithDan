'use strict';

// Extracted from routes/vocabBook.js, verbatim logic.
const mongoose = require('mongoose');
const VocabBook = require('../models/VocabBook');
const VocabUnit = require('../models/VocabUnit');
const VocabActivity = require('../models/VocabActivity');
const { todayVNDate, vocabBonusForAccuracy, reserveDailyStreakBonus, reachedDailyWordThreshold, bumpDailyWords } = require('./streakBonusService');
const VocabPracticeSession = require('../models/VocabPracticeSession');
const { escapeRegex } = require('../utils/strings');
const badgeService = require('./badgeService');
const User = require('../models/User');
const { applyStreakActivity, effectiveStreak } = require('../utils/streak');
const { isFlameRole } = require('../constants/shop');
const { DEFAULT_BOOKS, canonicalName, slotFromName, defaultEmoji, assignDefaultSlots } = require('../utils/defaultVocabBooks');
const { LEVEL_BOOKS, levelWords, levelBookDef, isLevelBookName, wordKey: levelWordKey } = require('../utils/levelVocabBooks');

// A dashboard.js practice session reports in batches of 5 answers (see
// _reportSessionStreak()) so the 35-word/day engagement threshold stays
// accurate even for a long session that never reaches a results screen.
// That batching used to ALSO re-run the streak-bonus tier on each batch's
// own 5-word accuracy — once the day's word threshold was crossed mid-
// session, every following batch reserved another bonus on top, letting a
// single long session claim the whole shared +5/day cap by itself
// (reported by students as "học xong ngay lập tức được 5 lửa"). Fixed by
// scoping the bonus tier to the SESSION's own running accuracy (tracked in
// VocabPracticeSession, keyed by the sessionId the frontend generates once
// per startPractice() call and sends with every batch) — a session's total
// contribution is capped at vocabBonusForAccuracy's max (3), same as one
// Reading/Listening submission, no matter how many batches it's reported
// in. Distinct sessions (or callers that don't pass a sessionId at all —
// dashboard-lesson.js's finishLessonQuiz() reports a whole quiz in one
// call, and reading/listening submit once per test) still each get their
// own independent shot at the shared daily cap, exactly as before.
async function reserveStreakBonusForSession(userId, sessionId, wordsAnswered, correctAnswered, batchAccuracy) {
  if (!sessionId) {
    // No session to scope against — same behavior as before this fix.
    return reserveDailyStreakBonus(userId, vocabBonusForAccuracy(batchAccuracy));
  }
  const session = await VocabPracticeSession.findOneAndUpdate(
    { userId, sessionId },
    { $inc: { wordsAnswered, wordsCorrect: correctAnswered }, $setOnInsert: { userId, sessionId } },
    { upsert: true, returnDocument: 'after' }
  );
  const sessionAccuracy = session.wordsAnswered > 0 ? session.wordsCorrect / session.wordsAnswered : 0;
  const targetBonus = vocabBonusForAccuracy(sessionAccuracy);
  const rawBonus = Math.max(0, targetBonus - session.bonusGranted);
  if (rawBonus <= 0) return 0;

  const appliedBonus = await reserveDailyStreakBonus(userId, rawBonus);
  if (appliedBonus > 0) {
    await VocabPracticeSession.updateOne({ userId, sessionId }, { $inc: { bonusGranted: appliedBonus } });
  }
  return appliedBonus;
}

// Búa Daniel eligibility: dashboard.js reports a Paraphrase Unit practice
// run in 5-answer batches (_reportSessionStreak()), each carrying the same
// unitId/sessionId — accumulates those batches' word counts on the shared
// VocabPracticeSession doc so completePractice() can tell "answered a batch
// of 5" apart from "answered every word in the unit". Runs unconditionally
// (unlike reserveStreakBonusForSession, gated behind the daily 35-word
// threshold) so a unit's opening batches are never dropped from the total.
async function trackUnitProgress(userId, sessionId, wordsAnswered, correctAnswered) {
  const session = await VocabPracticeSession.findOneAndUpdate(
    { userId, sessionId },
    { $inc: { unitWordsAnswered: wordsAnswered, unitWordsCorrect: correctAnswered }, $setOnInsert: { userId, sessionId } },
    { upsert: true, returnDocument: 'after' }
  );
  return { wordsAnswered: session.unitWordsAnswered, wordsCorrect: session.unitWordsCorrect };
}

// Fire-and-forget, không chặn response — cộng dồn activity vào bản ghi ngày hôm nay
// (Vietnam local day — same convention as User.getVNDay/effectiveStreak; using
// the server's raw UTC day here would misfile anything done 00:00–07:00 VN
// time under the previous calendar day).
// Per-book word cap (was 300 until 2026-09-30). Mirrored in dashboard.js's
// VOCAB_BOOK_MAX_WORDS for the "N / 1000 từ" counters.
const MAX_WORDS_PER_BOOK = 1000;

function logActivity(userId, inc) {
  VocabActivity.findOneAndUpdate(
    { userId, date: todayVNDate() },
    { $inc: inc },
    { upsert: true, returnDocument: 'before' }
  ).catch(() => {});
}

// Guarantees the student has exactly the 5 default books "Sổ 1".."Sổ 5"
// (utils/defaultVocabBooks.js), each tagged with its defaultSlot and its
// canonical name — class homework targets them by slot. Runs on every
// listBooks; the steady state is one small aggregate and zero writes.
//   - legacy defaults (pre-defaultSlot) get their slot assigned
//   - a renamed default gets its canonical name back
//   - an ordinary book named "Sổ N" (isDefault lost in the Aug-2026 restore,
//     or recreated by hand) is promoted into slot N, words kept — and
//     replaces an EMPTY default already sitting in that slot (deleted)
//   - a slot with no book at all is recreated EMPTY
//   - >5 legacy defaults: extras become ordinary books (words kept)
// Restored books don't count against createBook's 15-book cap check here.
async function ensureDefaultBooks(userId) {
  const books = await VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)) } },
    { $project: { name: 1, emoji: 1, isDefault: 1, defaultSlot: 1, wordCount: { $size: { $ifNull: ['$words', []] } } } },
    { $sort: { _id: 1 } },
  ]);
  const { bySlot, extra, discard, missing } = assignDefaultSlots(books);

  // Free the slot first (unique {userId, defaultSlot}). Re-checked empty at
  // write time — if a word landed in it meanwhile, keep it and skip the swap.
  const blocked = new Set();
  for (const b of discard) {
    const r = await VocabBook.deleteOne({ _id: b._id, userId, isDefault: true, 'words.0': { $exists: false } });
    if (!r.deletedCount) blocked.add(b.defaultSlot);
  }

  // E11000 = a concurrent call already moved a book into that slot.
  const ignoreDup = (err) => { if (err.code !== 11000) throw err; };
  const ops = [];
  for (const [slot, b] of bySlot) {
    if (blocked.has(slot)) continue;
    const name = canonicalName(slot);
    // "Sổ 1".."Sổ 5" → "Sổ Reading".."Sổ Tổng hợp" (2026-12-03): renamed
    // here, old default emoji swapped for the skill's
    const emoji = defaultEmoji(slot, b.emoji);
    if (!b.isDefault || b.defaultSlot !== slot || b.name !== name || b.emoji !== emoji) {
      ops.push(VocabBook.updateOne({ _id: b._id, userId }, { $set: { isDefault: true, defaultSlot: slot, name, emoji } }).catch(ignoreDup));
    }
  }
  for (const b of extra) {
    ops.push(VocabBook.updateOne({ _id: b._id, userId }, { $set: { isDefault: false, defaultSlot: null } }));
  }
  if (ops.length) await Promise.all(ops);

  if (missing.length) {
    const docs = DEFAULT_BOOKS.filter(d => missing.includes(d.slot)).map(d => ({
      userId, name: d.name, emoji: d.emoji, color: d.color, isDefault: true, defaultSlot: d.slot, words: [],
    }));
    // ordered:false — a concurrent call that already restored one slot trips
    // the (userId, defaultSlot) unique index for THAT doc only (E11000).
    await VocabBook.insertMany(docs, { ordered: false }).catch((err) => {
      if (err.code !== 11000 && !(err.writeErrors || []).every(e => e.code === 11000)) throw err;
    });
  }
}

// Level-book words as stored: only the fields that carry content (+ status),
// written with the raw driver so the ~2000 words don't each store a dozen
// default nulls/zeros — Mongoose fills the schema defaults in on read.
function levelWordDocs(list) {
  const now = new Date();
  return list.map((w) => {
    const d = { _id: new mongoose.Types.ObjectId(), word: w.word, meaning: w.meaning || '', status: 'chua-thuoc', source: 'level', savedAt: now };
    if (w.example) d.example = w.example;
    if (w.phonetic) d.phonetic = w.phonetic;
    if (w.partOfSpeech) d.partOfSpeech = w.partOfSpeech;
    return d;
  });
}

// Guarantees the student has the 3 level books (utils/levelVocabBooks.js)
// — created on the first list for new and old accounts alike; a book on an
// older list version is re-laid by relayLevelWords (progress on its words
// kept). Steady state: one small indexed find, zero writes.
async function ensureLevelBooks(userId) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const have = await VocabBook.find({ userId: uid, levelBook: { $in: LEVEL_BOOKS.map((d) => d.key) } })
    .select('levelBook levelVersion').lean();
  for (const def of LEVEL_BOOKS) {
    const b = have.find((x) => x.levelBook === def.key);
    if (!b) {
      const now = new Date();
      try {
        await VocabBook.collection.insertOne({
          userId: uid, name: def.name, emoji: def.emoji, color: def.color, isDefault: false, defaultSlot: null,
          classBook: false, levelBook: def.key, levelVersion: def.version, sortOrder: def.sortOrder,
          words: levelWordDocs(levelWords(def.key)), createdAt: now, updatedAt: now, __v: 0,
        });
      } catch (err) {
        if (err.code !== 11000) throw err; // a concurrent list already created it
      }
    } else if ((b.levelVersion || 0) < def.version) {
      const doc = await VocabBook.collection.findOne({ _id: b._id }, { projection: { words: 1 } });
      // filter on the old version: a concurrent call re-lays once
      await VocabBook.collection.updateOne(
        { _id: b._id, levelVersion: b.levelVersion },
        { $set: {
          words: relayLevelWords(doc?.words || [], levelWords(def.key)), levelVersion: def.version,
          name: def.name, emoji: def.emoji, color: def.color, sortOrder: def.sortOrder, updatedAt: new Date(),
        } },
      );
    }
  }
}

// New word list of a level book whose list changed, in the list's order:
// each listed word keeps the student's subdocument (progress kept, content
// refreshed from the list), unlisted words are dropped unless already
// practised (those stay, at the end — no progress is lost), missing ones
// are added as new.
function relayLevelWords(current, list) {
  const byKey = new Map();
  for (const w of current) {
    const k = levelWordKey(w.word);
    if (!byKey.has(k)) byKey.set(k, w);
  }
  const fresh = levelWordDocs(list);
  const used = new Set();
  const out = list.map((item, i) => {
    const k = levelWordKey(item.word);
    const have = byKey.get(k);
    if (!have || used.has(k)) return fresh[i];
    used.add(k);
    const merged = { ...have, word: item.word, meaning: item.meaning || have.meaning || '' };
    for (const f of ['example', 'phonetic', 'partOfSpeech']) if (item[f]) merged[f] = item[f];
    return merged;
  });
  for (const [k, w] of byKey) if (!used.has(k) && w.lastPracticedAt) out.push(w);
  return out;
}

async function listBooks(user) {
  await ensureDefaultBooks(user._id);
  await ensureLevelBooks(user._id);
  if (user.role === 'student') logActivity(user._id, { viewCount: 1 });

  // Counts computed in the database: the 2 level books hold ~2000 words
  // each, too much to ship into JS just to count them.
  const countStatus = (s) => ({ $size: { $filter: { input: { $ifNull: ['$words', []] }, as: 'w', cond: { $eq: ['$$w.status', s] } } } });
  const countWords = (cond) => ({ $size: { $filter: { input: { $ifNull: ['$words', []] }, as: 'w', cond } } });
  const now = new Date();
  // start of today, Vietnam time (UTC+7) — the daily reminder's "today"
  const dayStart = new Date(Math.floor((now.getTime() + 7 * 3600e3) / 864e5) * 864e5 - 7 * 3600e3);
  const books = await VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(user._id)) } },
    { $project: {
      name: 1, color: 1, emoji: 1, isDefault: 1, defaultSlot: 1, classBook: 1, levelBook: 1, createdAt: 1, sortOrder: 1,
      totalWords: { $size: { $ifNull: ['$words', []] } },
      daThucCount: countStatus('da-thuoc'),
      nhoSoSoCount: countStatus('nho-so-so'),
      // started = practised at least once (level books: the rest are "new")
      startedCount: countWords({ $gt: ['$$w.lastPracticedAt', null] }),
      // level books: started words due again (golden time) / practised today
      levelDue: { $cond: [{ $eq: [{ $type: '$levelBook' }, 'string'] }, countWords({ $and: [
        { $gt: ['$$w.lastPracticedAt', null] },
        { $lte: ['$$w.nextReviewAt', now] },
      ] }), 0] },
      levelToday: { $cond: [{ $eq: [{ $type: '$levelBook' }, 'string'] }, countWords({ $gte: ['$$w.lastPracticedAt', dayStart] }), 0] },
    } },
    { $sort: { sortOrder: 1, createdAt: 1 } },
  ]);

  // level books first (0–4.0, 4–6+, 6–7+), then the student's own order
  const levelRank = (b) => (b.levelBook ? LEVEL_BOOKS.findIndex((d) => d.key === b.levelBook) : LEVEL_BOOKS.length);
  books.sort((a, b) => levelRank(a) - levelRank(b));

  return books.map(b => ({
    _id: b._id, name: b.name, color: b.color, emoji: b.emoji, isDefault: !!b.isDefault, defaultSlot: b.defaultSlot ?? null,
    classBook: !!b.classBook,
    levelBook: b.levelBook || null,
    levelBadge: b.levelBook ? levelBookDef(b.levelBook)?.badge || null : null,
    totalWords: b.totalWords,
    daThucCount: b.daThucCount,
    nhoSoSoCount: b.nhoSoSoCount,
    chuaThuocCount: b.totalWords - b.daThucCount - b.nhoSoSoCount,
    startedCount: b.startedCount,
    ...(b.levelBook && { dueCount: b.levelDue, practicedToday: b.levelToday }),
  }));
}

async function reorderBooks(userId, order) {
  await Promise.all(order.map(({ _id, sortOrder }) =>
    VocabBook.updateOne({ _id, userId }, { $set: { sortOrder } })
  ));
}

async function completePractice(user, { wordsAnswered, correctAnswered = 0, unitId = null, unitType = null, sessionId = null, dayDone = false }) {
  if (!isFlameRole(user.role)) return { status: 'not_student' };
  // A practice SESSION needs >= 5 answers; dashboard.js reports it in
  // 5-answer batches and, at the end, the 1–4 answers left over. Those
  // leftovers used to be refused here (and never even sent) — so a 23-word
  // Paraphrase Unit answered perfectly only ever reported 20 and could
  // never earn its Búa Daniel (cumulative >= unit size). With a sessionId a
  // smaller closing batch is accepted; without one the old rule stands.
  if (wordsAnswered < (sessionId ? 1 : 5)) return { status: 'too_few' };

  // Stamped on every real batch, independent of the streak-threshold gating
  // below — powers nav.js's "haven't studied vocab in N days" nudge, which
  // needs to know about vocab practice specifically even on a day that
  // didn't reach the 35-word streak bar or that had other streak activity
  // (Reading/Listening) masking a real vocab gap in lastActivityDate.
  user.lastVocabStudyDate = new Date();

  // Only counts toward the streak once today's cumulative word-engagement
  // (this call plus any earlier add/update/practice activity today) reaches
  // VOCAB_STREAK_WORD_THRESHOLD — see reachedDailyWordThreshold().
  const words = await bumpDailyWords(user._id, { wordsStudied: wordsAnswered });
  // dayDone: a finished counted 📅 daily session IS the day's vocab study —
  // it has 30 new words by default, under the 35-word bar, so session 1
  // used to earn no 🔥 at all however well it went (2026-12-12).
  const qualifiesToday = words.reached || !!dayDone;

  const accuracy = Math.max(0, Math.min(1, correctAnswered / wordsAnswered));

  // Always called once qualified (even with bonus 0) so lastActivityDate
  // still advances today — a sub-80% session keeps the day-chain alive
  // without growing it. Below the word threshold, skip entirely: today
  // shouldn't count as "studied" yet.
  let appliedBonus = 0;
  // Not credited (yet) → what the student really has now: a chain broken by
  // missed days reads 0, not the stale stored number.
  let updatedStreak = effectiveStreak(user.learningStreak, user.lastActivityDate, user.shopItems?.iceShield);
  if (qualifiesToday) {
    appliedBonus = await reserveStreakBonusForSession(user._id, sessionId, wordsAnswered, correctAnswered, accuracy);
    // Atomic (see applyStreakActivity's comment) — a plain updateStreak()+
    // save() here used to race a concurrent activity's own save and lose
    // lastActivityDate's advance, causing a spurious "missed a day" reset
    // days later even though the student studied every day. Not mutating
    // `user` in-memory also means the .save() below (for lastVocabStudyDate/
    // hammerAwardedUnits/streakHammers) can no longer clobber it either —
    // Mongoose only persists paths actually set on the document.
    const streakDoc = await applyStreakActivity(User, user._id, appliedBonus, { allowSameDayStack: true }).catch(() => null);
    if (streakDoc) updatedStreak = streakDoc.learningStreak;
  }

  // Búa Daniel: earns 1 hammer only once EVERY word in the Paraphrase
  // Unit's list has been answered across the whole session (accumulated via
  // trackUnitProgress, since dashboard.js reports in 5-answer batches — a
  // single batch's own accuracy used to be enough to award the hammer after
  // as few as 5-6 of a 100-word unit, see the incident this fixed) at a
  // cumulative accuracy of >=90%, and only the first time that unit is
  // ever cleared at that bar.
  let hammerEarned = false;
  if (unitType === 'paraphrase' && unitId && sessionId &&
      !user.hammerAwardedUnits.some(id => id.equals(unitId))) {
    const [cumulative, unit] = await Promise.all([
      trackUnitProgress(user._id, sessionId, wordsAnswered, correctAnswered),
      VocabUnit.findById(unitId).select('words').lean(),
    ]);
    const totalUnitWords = unit ? unit.words.filter(w => w.word && w.meaning).length : Infinity;
    const cumulativeAccuracy = cumulative.wordsAnswered > 0
      ? cumulative.wordsCorrect / cumulative.wordsAnswered : 0;
    if (cumulative.wordsAnswered >= totalUnitWords && cumulativeAccuracy >= 0.9) {
      user.hammerAwardedUnits.push(unitId);
      user.streakHammers += 1;
      hammerEarned = true;
    }
  }

  await user.save();
  // A session completion is exactly "a practice session just finished" —
  // where maxStreak (streak badges) can newly cross a threshold.
  const { newlyUnlocked } = await badgeService.checkAndAwardNewBadges(user._id);
  return {
    status: 'ok',
    streak: updatedStreak,
    bonusApplied: appliedBonus,
    // today's studied words vs the 🔥 threshold (end screens explain a 0)
    wordsToday: words.studied,
    wordTarget: words.target,
    hammerEarned,
    streakHammers: user.streakHammers,
    newlyUnlocked,
  };
}

// Spaced repetition (Leitner box). 6 boxes (0-5), interval in days per box —
// index = box, so SRS_INTERVAL_DAYS[srsBox] is always the interval that was
// just earned. 'da-thuoc' promotes a box (further out), 'nho-so-so' demotes
// by one but never below box 1 (a "kinda remembered" miss isn't as costly as
// a full miss), 'chua-thuoc' resets to box 0 (due again immediately).
const SRS_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];

function computeSrs(prevBox, status) {
  let srsBox = prevBox || 0;
  if (status === 'da-thuoc') srsBox = Math.min(srsBox + 1, SRS_INTERVAL_DAYS.length - 1);
  else if (status === 'nho-so-so') srsBox = Math.max(srsBox - 1, 1);
  else if (status === 'chua-thuoc') srsBox = 0;

  const now = new Date();
  const nextReviewAt = new Date(now.getTime() + SRS_INTERVAL_DAYS[srsBox] * 24 * 60 * 60 * 1000);
  return { srsBox, nextReviewAt, lastReviewedAt: now };
}

// Derives the student-facing status label from SRS box alone — the single
// source of truth recordPracticeResult() uses so "mastered" always means
// "survived several spaced reviews without a miss", never "got it right
// once". Box 3+ = interval >= 7 days (SRS_INTERVAL_DAYS), i.e. promoted
// through box 0->1->2->3 without a reset in between. Deliberately NOT used
// by updateWord()'s manual status dropdown — a student's own explicit
// self-report stays exactly what they picked; this only governs the
// automatic evidence path from graded practice.
function statusFromBox(box) {
  if (box >= 3) return 'da-thuoc';
  if (box >= 1) return 'nho-so-so';
  return 'chua-thuoc';
}

const MASTERED_BOX = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// Box a word really sits in. Before 2026-09-30 a MANUAL "Mastered" only
// promoted one box (0 → 1), so the next correct practice answer re-derived
// "So-so" from the box and the word kept coming back daily — the students'
// "đã để Mastered mà vẫn phải học lại" complaint. Words stored that way
// (status da-thuoc, box < 3) are read as box 3; no data migration needed.
function effectiveBox(wordDoc) {
  const box = wordDoc.srsBox || 0;
  return wordDoc.status === 'da-thuoc' ? Math.max(box, MASTERED_BOX) : box;
}

// SRS schedule for a student's own status pick in the word table: the box
// is moved INTO the band that status means (mastered = box 3+, so-so = 1–2,
// not yet = 0), so graded practice afterwards agrees with what they chose.
function srsForManualStatus(prevBox, status) {
  let srsBox = prevBox || 0;
  if (status === 'da-thuoc') srsBox = Math.max(srsBox, MASTERED_BOX);
  else if (status === 'nho-so-so') srsBox = Math.min(Math.max(srsBox - 1, 1), MASTERED_BOX - 1);
  else if (status === 'chua-thuoc') srsBox = 0;
  const now = new Date();
  return { srsBox, nextReviewAt: new Date(now.getTime() + SRS_INTERVAL_DAYS[srsBox] * DAY_MS), lastReviewedAt: now };
}

// "Due for review" as a $match on unwound `words` — nextReviewAt passed or
// never set, minus the legacy manual-Mastered words above (short
// nextReviewAt) within 7 days of being marked, and minus every level-book
// word: those are reviewed in the daily session (vocabDailyService), where
// answers are graded on the server.
function dueWordMatch(now) {
  return {
    $or: [{ 'words.nextReviewAt': { $lte: now } }, { 'words.nextReviewAt': null }],
    $nor: [
      { 'words.status': 'da-thuoc', 'words.lastReviewedAt': { $gt: new Date(now.getTime() - SRS_INTERVAL_DAYS[MASTERED_BOX] * DAY_MS) } },
      // level books have their own "giờ vàng" review in the daily session
      { levelBook: { $type: 'string' } },
    ],
  };
}

// Records ONE piece of learning evidence from a graded practice answer
// (Flashcard/Quiz/Listen/Translate/Mixed/Review-due — see dashboard.js's
// _syncPracticeEvidence(), the single call site every practice mode
// ultimately funnels through). Reuses computeSrs()'s existing Leitner
// movement rules instead of a second SRS implementation:
//   - correct: same box-promotion computeSrs() already does for a manual
//     'da-thuoc' — promotes ONE level, does not jump straight to mastered.
//   - wrong: same reset-to-0 computeSrs() already does for 'chua-thuoc'.
// status is then re-derived from the resulting box via statusFromBox() —
// "repeated correct answers" is what earns mastery, never a single answer.
// SRS move for one graded answer from box `prevBox`. One wrong answer on a
// mastered word drops it to "So-so" (box 1, back tomorrow) rather than all
// the way to "Not yet" — a slip on a word the student knew shouldn't erase
// it; a second miss then resets it to 0.
function srsForAnswer(prevBox, correct) {
  return !correct && prevBox >= MASTERED_BOX
    ? { srsBox: 1, nextReviewAt: new Date(Date.now() + SRS_INTERVAL_DAYS[1] * DAY_MS), lastReviewedAt: new Date() }
    : computeSrs(prevBox, correct ? 'da-thuoc' : 'chua-thuoc');
}

// Applies one graded answer to a word subdocument (no save). Returns false
// when it changes nothing.
//
// `sid` = the practice session the answer belongs to. The client sends
// answers as they happen, so within ONE session a word can arrive more than
// once (its re-queue / 2nd rep). The session's rule stays the old
// end-of-session one — one SRS move per word per session, and a miss at any
// point wins over a right answer:
//   - first answer of the session: normal move, practicePrevBox remembers
//     the box it started from
//   - right again / wrong again: nothing to do
//   - wrong after a right one: the right answer is undone and the miss is
//     applied from practicePrevBox, as if the session had sent "wrong" once.
// No sid (legacy single-answer endpoint): every call is its own move.
function applyPracticeAnswer(wordDoc, correct, sid) {
  correct = !!correct;
  const sameSession = !!sid && wordDoc.practiceSid === sid && wordDoc.lastPracticeCorrect !== null;
  if (sameSession) {
    if (correct || wordDoc.lastPracticeCorrect === false) return false;
    // right → wrong inside one session
    wordDoc.correctCount = Math.max(0, (wordDoc.correctCount || 0) - 1);
    wordDoc.wrongCount = (wordDoc.wrongCount || 0) + 1;
    const from = wordDoc.practicePrevBox ?? effectiveBox(wordDoc);
    const srs = srsForAnswer(from, false);
    wordDoc.srsBox = srs.srsBox;
    wordDoc.nextReviewAt = srs.nextReviewAt;
    wordDoc.lastReviewedAt = srs.lastReviewedAt;
    wordDoc.status = statusFromBox(wordDoc.srsBox);
    wordDoc.lastPracticedAt = srs.lastReviewedAt;
    wordDoc.lastPracticeCorrect = false;
    return true;
  }

  if (correct) wordDoc.correctCount = (wordDoc.correctCount || 0) + 1;
  else wordDoc.wrongCount = (wordDoc.wrongCount || 0) + 1;
  const prevBox = effectiveBox(wordDoc);
  const srs = srsForAnswer(prevBox, correct);
  wordDoc.srsBox = srs.srsBox;
  wordDoc.nextReviewAt = srs.nextReviewAt;
  wordDoc.lastReviewedAt = srs.lastReviewedAt;
  wordDoc.status = statusFromBox(wordDoc.srsBox);
  // Homework vocab_goal evidence — set here and nowhere else (see VocabBook.js).
  wordDoc.lastPracticedAt = srs.lastReviewedAt;
  wordDoc.lastPracticeCorrect = correct;
  wordDoc.practiceSid = sid || null;
  wordDoc.practicePrevBox = sid ? prevBox : null;
  return true;
}

// ── 5 memory levels (the 3 level books only) ──
// Mochi-style "giờ vàng": each word of a level book climbs 5 levels, every
// level a longer wait before its next review. srsBox holds the level (1–5);
// a word never practised (lastPracticedAt null) is "new" = level 0.
//   L1 New / Learning → 10 min   L2 Familiar → 1 day   L3 Remembered → 3 days
//   L4 Well known → 7 days       L5 Mastered → 14 days, then 30 days
// Correct: +1 level — but only when the word is DUE (or close to it): an
// early right answer keeps its level, so 5 quick repetitions in a row can
// never make a word "Mastered"; each step up needs a spaced review.
// Wrong: L1–2 → L1, L3 → L2, L4 → L2, L5 → L3, due again in 10 minutes.
// Answers only arrive through the daily session, graded on the server
// (services/vocabDailyService.js) — opening a card moves nothing.
const MIN_MS = 60 * 1000;
const LEVEL_INTERVAL_MS = [0, 10 * MIN_MS, 1 * DAY_MS, 3 * DAY_MS, 7 * DAY_MS, 14 * DAY_MS];
const LEVEL5_REPEAT_MS = 30 * DAY_MS;
// a review this close to its due time counts as on time (a session in the
// evening reviews words due the next morning)
const LEVEL_DUE_SLACK_MS = 12 * 60 * MIN_MS;
const LEVEL_NAMES = ['Từ mới', 'Mới học', 'Đang làm quen', 'Đã nhớ', 'Nhớ tốt', 'Thuộc kỹ'];

function memLevel(wordDoc) {
  if (!wordDoc || !wordDoc.lastPracticedAt) return 0;
  return Math.min(5, Math.max(1, wordDoc.srsBox || 1));
}

function statusFromLevel(level) {
  if (level >= 4) return 'da-thuoc';
  if (level >= 2) return 'nho-so-so';
  return 'chua-thuoc';
}

function levelAfterWrong(level) {
  if (level <= 2) return 1;
  if (level === 3) return 2;
  return level - 2;
}

// The level move one graded answer makes, from level `from` (0 = new).
function levelMove(wordDoc, from, correct, now) {
  if (!correct) return { level: levelAfterWrong(from), nextAt: new Date(now + LEVEL_INTERVAL_MS[1]) };
  const dueAt = wordDoc.nextReviewAt ? new Date(wordDoc.nextReviewAt).getTime() : 0;
  const onTime = from <= 1 || dueAt <= now + LEVEL_DUE_SLACK_MS;
  if (!onTime) return { level: from, nextAt: wordDoc.nextReviewAt, early: true };
  const level = from === 0 ? 2 : Math.min(5, from + 1);
  const wait = level === 5 && from === 5 ? LEVEL5_REPEAT_MS : LEVEL_INTERVAL_MS[level];
  return { level, nextAt: new Date(now + wait) };
}

// Applies one server-graded answer to a level-book word (no save). Same
// one-move-per-session rule as applyPracticeAnswer: within session `sid` a
// word moves once, and a miss after a right answer replaces that move.
// Returns { changed, from, to }.
function applyLevelAnswer(wordDoc, correct, sid, now = Date.now()) {
  correct = !!correct;
  const sameSession = !!sid && wordDoc.practiceSid === sid && wordDoc.lastPracticeCorrect !== null;
  const cur = memLevel(wordDoc);
  if (sameSession) {
    if (correct || wordDoc.lastPracticeCorrect === false) return { changed: false, from: cur, to: cur };
    const from = wordDoc.practicePrevBox ?? cur;
    const mv = levelMove(wordDoc, from, false, now);
    wordDoc.correctCount = Math.max(0, (wordDoc.correctCount || 0) - 1);
    wordDoc.wrongCount = (wordDoc.wrongCount || 0) + 1;
    wordDoc.srsBox = mv.level;
    wordDoc.nextReviewAt = mv.nextAt;
    wordDoc.lastReviewedAt = new Date(now);
    wordDoc.lastPracticedAt = new Date(now);
    wordDoc.lastPracticeCorrect = false;
    wordDoc.status = statusFromLevel(mv.level);
    return { changed: true, from, to: mv.level };
  }
  const mv = levelMove(wordDoc, cur, correct, now);
  if (correct) wordDoc.correctCount = (wordDoc.correctCount || 0) + 1;
  else wordDoc.wrongCount = (wordDoc.wrongCount || 0) + 1;
  wordDoc.srsBox = mv.level;
  wordDoc.nextReviewAt = mv.nextAt;
  wordDoc.lastReviewedAt = new Date(now);
  wordDoc.lastPracticedAt = new Date(now);
  wordDoc.lastPracticeCorrect = correct;
  wordDoc.status = statusFromLevel(mv.level);
  wordDoc.practiceSid = sid || null;
  wordDoc.practicePrevBox = sid ? cur : null;
  return { changed: true, from: cur, to: mv.level };
}

async function recordPracticeResult(bookId, wordId, userId, correct, sid = null) {
  const book = await VocabBook.findOne({ _id: bookId, userId });
  if (!book) return { status2: 'book_not_found' };

  const wordDoc = book.words.id(wordId);
  if (!wordDoc) return { status2: 'word_not_found' };
  // level-book words move only through the server-graded daily session
  if (book.levelBook) return { status2: 'ok', word: wordDoc, newlyUnlocked: [] };

  const wasMastered = wordDoc.status === 'da-thuoc';
  if (applyPracticeAnswer(wordDoc, correct, sid)) await book.save();

  // Only worth a badge check when this specific call is what pushed the
  // word INTO mastery — recordPracticeResult fires once per answer, so an
  // unconditional full recompute on every call (most of which can't have
  // moved vocabMastered at all) would be wasteful.
  let newlyUnlocked = [];
  if (!wasMastered && wordDoc.status === 'da-thuoc') {
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(userId)).newlyUnlocked;
  }
  return { status2: 'ok', word: wordDoc, newlyUnlocked };
}

// Batch form the practice screen uses: answers are sent a few at a time as
// the student goes (and on leaving the page), so a session left half-way
// still counts for homework. results = [{ bookId, wordId, correct, sid? }],
// `sid` default for items without their own. One load + one save per book.
// Unknown books/words are skipped (deleted mid-session), never an error.
const MAX_PRACTICE_BATCH = 200;
// What applyPracticeAnswer changes, and the schema defaults of those fields
// (raw documents leave a never-set field out).
const PRACTICE_FIELDS = ['status', 'srsBox', 'nextReviewAt', 'lastReviewedAt', 'lastPracticedAt', 'lastPracticeCorrect',
  'practiceSid', 'practicePrevBox', 'correctCount', 'wrongCount'];
const PRACTICE_DEFAULTS = {
  status: 'chua-thuoc', srsBox: 0, nextReviewAt: null, lastReviewedAt: null, lastPracticedAt: null,
  lastPracticeCorrect: null, practiceSid: null, practicePrevBox: null, correctCount: 0, wrongCount: 0,
};
async function recordPracticeResults(userId, results, sid = null) {
  const list = (Array.isArray(results) ? results : []).slice(0, MAX_PRACTICE_BATCH);
  const byBook = new Map();
  for (const r of list) {
    if (!r || !mongoose.isValidObjectId(r.bookId) || !mongoose.isValidObjectId(r.wordId)) continue;
    const k = String(r.bookId);
    if (!byBook.has(k)) byBook.set(k, []);
    byBook.get(k).push(r);
  }
  const words = [];
  let skipped = list.length - [...byBook.values()].reduce((n, a) => n + a.length, 0);
  let becameMastered = false;
  for (const [bookId, items] of byBook) {
    // Only the words in this batch, read and written in the database — not
    // the whole book. Loading a 1000-word default book as Mongoose
    // subdocuments and saving it back took 0.5–1.4 s of server CPU per
    // batch (2026-12-13, "chọn đáp án load lâu"), blocking every request.
    const wanted = [...new Set(items.map((r) => String(r.wordId)))].map((id) => new mongoose.Types.ObjectId(id));
    const [book] = await VocabBook.collection.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(bookId), userId: new mongoose.Types.ObjectId(String(userId)) } },
      { $project: { levelBook: 1, words: { $filter: { input: { $ifNull: ['$words', []] }, as: 'w', cond: { $in: ['$$w._id', wanted] } } } } },
    ]).toArray();
    // level-book words move only through the server-graded daily session
    // (vocabDailyService) — a client-reported "correct" never counts there
    if (!book || book.levelBook) { skipped += items.length; continue; }
    const byId = new Map(book.words.map((w) => [String(w._id), { ...PRACTICE_DEFAULTS, ...w }]));
    const changed = new Set();
    for (const r of items) {
      const wordDoc = byId.get(String(r.wordId));
      if (!wordDoc) { skipped++; continue; }
      const wasMastered = wordDoc.status === 'da-thuoc';
      const itemSid = typeof r.sid === 'string' && r.sid ? r.sid.slice(0, 64) : sid;
      if (applyPracticeAnswer(wordDoc, r.correct, itemSid)) changed.add(String(wordDoc._id));
      if (!wasMastered && wordDoc.status === 'da-thuoc') becameMastered = true;
      words.push({ bookId, word: wordDoc });
    }
    if (changed.size) {
      const now = new Date();
      await VocabBook.collection.bulkWrite([...changed].map((id) => {
        const w = byId.get(id);
        const set = { updatedAt: now };
        for (const f of PRACTICE_FIELDS) set[`words.$.${f}`] = w[f] ?? null;
        return { updateOne: { filter: { _id: book._id, 'words._id': w._id }, update: { $set: set } } };
      }), { ordered: false });
    }
  }
  const newlyUnlocked = becameMastered
    ? (await badgeService.checkAndAwardNewBadges(userId)).newlyUnlocked
    : [];
  return { recorded: words.length, skipped, words, newlyUnlocked };
}

// Read-only view of one book: lean (the level books hold ~2000 words —
// hydrating them as Mongoose subdocuments and serialising every schema
// default cost ~15× the CPU and twice the bytes), without the practice
// session bookkeeping only the server reads.
async function getBook(id, userId) {
  const head = await VocabBook.findOne({ _id: id, userId }).select('levelBook').lean();
  if (!head) return null;
  if (head.levelBook) return getLevelBookView(head._id, head.levelBook);
  return VocabBook.findOne({ _id: id, userId })
    .select('-words.practiceSid -words.practicePrevBox')
    .lean();
}

// An IELTS level book (~2000 words, ~500 KB) as the book page shows it. The
// word content (meaning, example, phonetic, part of speech) is the same for
// every student and lives in data/levelBooks — only the student's progress
// comes out of the database (the free Atlas tier caps weekly transfer and
// slows every query once it's over, 2026-12-05). A word no longer on the
// list (kept because it was practised) brings its own content.
const LEVEL_CONTENT = ['meaning', 'example', 'phonetic', 'partOfSpeech'];
async function getLevelBookView(bookId, key) {
  const [book] = await VocabBook.aggregate([
    { $match: { _id: bookId } },
    { $set: { words: { $map: { input: { $ifNull: ['$words', []] }, as: 'w', in: {
      _id: '$$w._id', word: '$$w.word',
      status: { $cond: [{ $eq: ['$$w.status', 'chua-thuoc'] }, '$$REMOVE', '$$w.status'] },
      srsBox: '$$w.srsBox', lastPracticedAt: '$$w.lastPracticedAt', nextReviewAt: '$$w.nextReviewAt',
      lastPracticeCorrect: '$$w.lastPracticeCorrect', wrongCount: '$$w.wrongCount', note: '$$w.note',
    } } } } },
  ]);
  if (!book) return null;
  const content = new Map(levelWords(key).map((w) => [levelWordKey(w.word), w]));
  const missing = [];
  for (const w of book.words) {
    if (!w.status) w.status = 'chua-thuoc';
    const c = content.get(levelWordKey(w.word));
    if (!c) { missing.push(w._id); continue; }
    for (const f of LEVEL_CONTENT) if (c[f]) w[f] = c[f];
  }
  if (missing.length) {
    const [extra] = await VocabBook.aggregate([
      { $match: { _id: bookId } },
      { $project: { words: { $filter: { input: '$words', as: 'w', cond: { $in: ['$$w._id', missing] } } } } },
    ]);
    const byId = new Map((extra?.words || []).map((w) => [String(w._id), w]));
    for (const w of book.words) {
      const d = byId.get(String(w._id));
      if (d) for (const f of LEVEL_CONTENT) if (d[f]) w[f] = d[f];
    }
  }
  return book;
}

// ("📚 Từ của lớp" — classBook — is not counted.)
// Students may add their own books again since 2026-11-25 (closed
// 2026-09-30 → reopened): at most MAX_BOOKS_PER_USER books in total,
// the 5 default "Sổ 1".."Sổ 5" included. Older accounts that already hold
// more (made under the old 15 cap) keep them, they just can't add another.
// The defaults are ensured first so a brand-new account can't fill all 10
// with its own books and then get 5 more restored on top.
const MAX_BOOKS_PER_USER = 10;
const MAX_BOOK_NAME_LEN = 40;
async function createBook(userId, { name, emoji = '📘', color = '#3d8bff' }) {
  const clean = String(name || '').trim().slice(0, MAX_BOOK_NAME_LEN);
  if (!clean) return { status: 'empty_name' };
  // "Sổ 1".."Sổ 5" are the fixed default books — an ordinary book with that
  // name would be promoted into the slot by ensureDefaultBooks.
  if (slotFromName(clean) || isLevelBookName(clean)) return { status: 'reserved_name' };
  await ensureDefaultBooks(userId);
  const books = await VocabBook.find({ userId }).select('sortOrder classBook levelBook').lean();
  if (books.filter((b) => !b.classBook && !b.levelBook).length >= MAX_BOOKS_PER_USER) return { status: 'limit_reached', max: MAX_BOOKS_PER_USER };

  const sortOrder = books.reduce((m, b) => Math.max(m, Number(b.sortOrder) || 0), 0) + 1;
  const book = new VocabBook({
    userId, name: clean,
    emoji: String(emoji || '📘').slice(0, 8),
    color: /^#[0-9a-f]{3,8}$/i.test(String(color)) ? color : '#3d8bff',
    sortOrder,
  });
  await book.save();
  return { status: 'ok', book };
}

// ── "📚 Từ của lớp" + homework word lists (Assignment vocab_list) ──────
const CLASS_BOOK_NAME = 'Từ của lớp';
async function ensureClassBook(userId) {
  const found = await VocabBook.findOne({ userId, classBook: true });
  if (found) return found;
  try {
    return await VocabBook.create({ userId, name: CLASS_BOOK_NAME, emoji: '📚', color: '#7c3aed', classBook: true, words: [] });
  } catch (err) {
    if (err.code !== 11000) throw err; // a concurrent call created it
    return VocabBook.findOne({ userId, classBook: true });
  }
}

// "Bắt đầu" on a vocab_list homework item: every listed word the student
// doesn't have in ANY book yet goes into "Từ của lớp" (a word already in
// Sổ 2 is practised there — one word, one SRS history). Returns the list's
// words as practice items [{ bookId, bookName, word }] in list order (the
// due/weak shape), plus how many were added / didn't fit the book cap.
async function startClassList(userId, listWords) {
  const wordKey = (w) => String(w || '').toLowerCase().trim().replace(/\s+/g, ' ');
  const list = [];
  const seen = new Set();
  for (const w of listWords || []) {
    const k = wordKey(w.word);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    list.push(w);
  }
  // IELTS level books are skipped: their words move only through the daily
  // session (recordPracticeResults ignores answers there), so a listed word
  // practised in a level book never counted for the homework (2026-12-07:
  // "đã luyện 54/60" after practising all 60). It gets a "Từ của lớp" copy.
  const findCopies = async () => {
    const books = await VocabBook.find({ userId, levelBook: { $not: { $type: 'string' } } })
      .select('name classBook isDefault defaultSlot words').lean();
    // class book last: a word the student saved themselves is preferred
    books.sort((a, b) => Number(!!a.classBook) - Number(!!b.classBook));
    const byKey = new Map();
    for (const b of books) {
      for (const w of b.words || []) {
        const k = wordKey(w.word);
        if (k && !byKey.has(k)) byKey.set(k, { bookId: b._id, bookName: b.name, word: w });
      }
    }
    return byKey;
  };

  let byKey = await findCopies();
  const missing = list.filter((w) => !byKey.has(wordKey(w.word)));
  let added = 0, skippedLimit = 0;
  if (missing.length) {
    const book = await ensureClassBook(userId);
    const inBook = new Set(book.words.map((w) => wordKey(w.word)));
    const room = Math.max(0, MAX_WORDS_PER_BOOK - book.words.length);
    const toAdd = missing.filter((w) => !inBook.has(wordKey(w.word)));
    const fit = toAdd.slice(0, room);
    skippedLimit = toAdd.length - fit.length;
    if (fit.length) {
      await VocabBook.updateOne({ _id: book._id, userId }, { $push: { words: { $each: fit.map((w) => ({
        word: String(w.word).trim(), meaning: w.meaning || '', example: w.example || '', phonetic: w.phonetic || '',
        source: 'class',
      })) } } });
      added = fit.length;
      logActivity(userId, { wordsAdded: added });
    }
    byKey = await findCopies();
  }
  const items = [];
  const fills = [];
  for (const lw of list) {
    const it = byKey.get(wordKey(lw.word));
    if (!it) continue;
    // A copy the student saved without a meaning never shows up in practice
    // (no meaning = skipped), so the list could never be finished: give it
    // the teacher's meaning, in the book too.
    const meaning = String(lw.meaning || '').trim();
    if (meaning && !String(it.word.meaning || '').trim()) {
      it.word = { ...it.word, meaning };
      fills.push(VocabBook.updateOne(
        { _id: it.bookId, userId, words: { $elemMatch: { _id: it.word._id, meaning: { $in: [null, ''] } } } },
        { $set: { 'words.$.meaning': meaning } },
      ).catch(() => {}));
    }
    items.push(it);
  }
  await Promise.all(fills);
  return { items, added, skippedLimit };
}

async function updateBook(id, userId, { name, emoji, color }) {
  if (name || emoji || color) {
    // Default books keep their fixed name — teachers assign homework by it.
    // Emoji/colour stay editable, except on the level books (fixed look).
    const current = await VocabBook.findOne({ _id: id, userId }).select('isDefault classBook levelBook name').lean();
    if (!current) return null;
    if (current.levelBook) return { status: 'level_book' };
    if (name && (current.isDefault || current.classBook) && name.trim() !== current.name) return { status: 'default_rename' };
    if (name && !current.isDefault && (slotFromName(name) || isLevelBookName(name))) return { status: 'reserved_name' };
  }
  const update = {};
  if (name) update.name = name.trim();
  if (emoji) update.emoji = emoji;
  if (color) update.color = color;
  return VocabBook.findOneAndUpdate({ _id: id, userId }, update, { returnDocument: 'after' });
}

async function mergeBooks(destId, userId, sourceIds) {
  const dest = await VocabBook.findOne({ _id: destId, userId });
  if (!dest) return { status: 'dest_not_found' };
  if (dest.levelBook) return { status: 'level_book' };

  // The frontend's own merge picker already excludes the destination book
  // from the source checklist, but that's client-side UX only — without
  // this, a request that included destId in sourceIds (a future frontend
  // regression, or a direct/replayed API call) would merge the book into
  // itself (a no-op, since its own words are already in existingWords
  // below) and then get caught by the unconditional deleteMany() at the
  // end, deleting the very book it was just merged into.
  const destIdStr = destId.toString();
  const filteredSourceIds = sourceIds.filter(id => id.toString() !== destIdStr);
  const sources = await VocabBook.find({ _id: { $in: filteredSourceIds }, userId, isDefault: false, classBook: { $ne: true }, levelBook: null }).lean();
  if (!sources.length) return { status: 'no_valid_sources' };
  // in the order the student picked them (matters once the destination fills up)
  const order = filteredSourceIds.map(String);
  sources.sort((a, b) => order.indexOf(String(a._id)) - order.indexOf(String(b._id)));

  const existingWords = new Set(dest.words.map(w => w.word.toLowerCase().trim()));

  // A source book is deleted only once every one of its words lives in the
  // destination. Words that don't fit under MAX_WORDS_PER_BOOK used to be
  // dropped and their book deleted anyway — they were lost. Now that book
  // stays, holding just the words that didn't fit (same rule as moveAllWords).
  let addedCount = 0;
  let skippedLimit = 0;
  const leftover = new Map(); // source _id → ids of the words that stay in it
  for (const src of sources) {
    for (const w of src.words) {
      const key = w.word.toLowerCase().trim();
      if (!existingWords.has(key) && dest.words.length >= MAX_WORDS_PER_BOOK) {
        skippedLimit++;
        if (!leftover.has(String(src._id))) leftover.set(String(src._id), []);
        leftover.get(String(src._id)).push(w._id);
        continue;
      }
      if (!existingWords.has(key)) {
        dest.words.push({
          word: w.word, meaning: w.meaning, example: w.example, phonetic: w.phonetic,
          partOfSpeech: w.partOfSpeech, status: w.status, note: w.note, source: w.source,
          wrongCount: w.wrongCount, correctCount: w.correctCount, savedAt: w.savedAt, collocations: w.collocations || [],
          srsBox: w.srsBox, nextReviewAt: w.nextReviewAt, lastReviewedAt: w.lastReviewedAt,
          lastPracticedAt: w.lastPracticedAt, lastPracticeCorrect: w.lastPracticeCorrect,
        });
        existingWords.add(key);
        addedCount++;
      }
    }
  }

  await dest.save();

  // Destination first, then the sources: a failure in between duplicates
  // words, never loses them.
  const emptied = sources.filter(s => !leftover.has(String(s._id)));
  if (emptied.length) {
    await VocabBook.deleteMany({ _id: { $in: emptied.map(s => s._id) }, userId, isDefault: false, classBook: { $ne: true }, levelBook: null });
  }
  for (const [srcId, keepIds] of leftover) {
    await VocabBook.updateOne({ _id: srcId, userId }, { $pull: { words: { _id: { $nin: keepIds } } } });
  }

  return {
    status: 'ok', addedCount, mergedCount: emptied.length, book: dest,
    skippedLimit, keptBooks: leftover.size,
  };
}

// Moves every word of one book into another of the same student's books
// (any pair, default or not). The source book itself is kept (a default
// book can't be deleted, and nobody can create a new one any more), just
// emptied of what moved:
//   - a word already in the destination (same text, case-insensitive) is
//     not added twice — the destination keeps its own entry (and its SRS
//     history), blank meaning/example/note/phonetic filled from the moved
//     copy — and it leaves the source, since it now lives in the destination
//   - words that don't fit under MAX_WORDS_PER_BOOK stay in the source
// Destination is written first, then the moved ids are $pull-ed from the
// source by _id — a failure in between duplicates words, never loses them.
async function moveAllWords(sourceId, destId, userId) {
  if (String(sourceId) === String(destId)) return { status: 'same_book' };
  const [source, dest] = await Promise.all([
    VocabBook.findOne({ _id: sourceId, userId }),
    VocabBook.findOne({ _id: destId, userId }),
  ]);
  if (!source) return { status: 'source_not_found' };
  if (!dest) return { status: 'dest_not_found' };
  if (source.levelBook || dest.levelBook) return { status: 'level_book' };
  if (!source.words.length) return { status: 'empty' };

  const destByKey = new Map(dest.words.map(w => [w.word.toLowerCase().trim(), w]));
  const leavingIds = [];
  let movedCount = 0, duplicateCount = 0, skippedLimit = 0;

  for (const w of source.words) {
    const key = w.word.toLowerCase().trim();
    const existing = destByKey.get(key);
    if (existing) {
      for (const f of ['meaning', 'example', 'note', 'phonetic', 'partOfSpeech']) {
        if (!existing[f] && w[f]) existing[f] = w[f];
      }
      leavingIds.push(w._id);
      duplicateCount++;
      continue;
    }
    if (dest.words.length >= MAX_WORDS_PER_BOOK) { skippedLimit++; continue; }
    const copy = w.toObject();
    dest.words.push(copy); // same _id — the word keeps its identity/history
    destByKey.set(key, copy);
    leavingIds.push(w._id);
    movedCount++;
  }

  if (!leavingIds.length) return { status: 'dest_full', skippedLimit };

  await dest.save();
  await VocabBook.updateOne({ _id: source._id, userId }, { $pull: { words: { _id: { $in: leavingIds } } } });

  return { status: 'ok', movedCount, duplicateCount, skippedLimit, sourceName: source.name, destName: dest.name };
}

async function deleteBook(id, userId) {
  const book = await VocabBook.findOne({ _id: id, userId });
  if (!book) return { status: 'not_found' };
  if (book.isDefault || book.classBook || book.levelBook) return { status: 'is_default' };
  await book.deleteOne();
  return { status: 'ok' };
}

// Client-supplied collocation list (dictionary popup / VocabularyLesson
// carry-over) — cap both item count and per-item length so a malformed or
// abusive payload can't bloat a word subdocument.
const MAX_COLLOCATIONS_PER_WORD = 10;
function sanitizeCollocations(raw) {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .map(c => String(c || '').trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, MAX_COLLOCATIONS_PER_WORD);
}

async function addWord(bookId, user, { word, meaning, example, phonetic, partOfSpeech, source, note, collocations }) {
  const trimmed = word.trim();

  // Ownership + soft cap check first (a small residual race on the word
  // cap specifically is unchanged from before and out of scope here — the
  // fix below targets the duplicate race, which is what actually happened
  // in production, see incident: "tolerant" saved twice 165ms apart).
  const book = await VocabBook.findOne({ _id: bookId, userId: user._id }).select('name words levelBook');
  if (!book) return { status: 'not_found' };
  if (book.levelBook) return { status: 'level_book' };
  if (book.words.length >= MAX_WORDS_PER_BOOK) return { status: 'limit_reached', bookName: book.name };

  // Atomic check-and-insert: the "no case-insensitive match already exists"
  // condition lives in the FILTER of this single findOneAndUpdate, so MongoDB
  // evaluates it against the document's latest state at write time — not a
  // snapshot from an earlier .find() read. Two requests racing to save the
  // same word can no longer both pass a stale duplicate check before either
  // commits; the second one's filter simply fails to match once the first
  // has landed, and it falls through to the 'duplicate' branch below.
  const dupPattern = new RegExp(`^${escapeRegex(trimmed)}$`, 'i');
  const newWord = { word: trimmed, meaning, example, phonetic, partOfSpeech, source, note, collocations: sanitizeCollocations(collocations) || [] };
  const updated = await VocabBook.findOneAndUpdate(
    { _id: bookId, userId: user._id, levelBook: null, words: { $not: { $elemMatch: { word: dupPattern } } } },
    { $push: { words: newWord } },
    { returnDocument: 'after' }
  ).select('name words');

  if (!updated) return { status: 'duplicate' };

  // The word is already durably saved by this point (findOneAndUpdate above
  // committed) — everything below is secondary, best-effort streak
  // bookkeeping, not a precondition for the save having succeeded. Without
  // this try/catch, a failure here (e.g. a transient DB blip on the
  // trailing user.save()) propagated uncaught, and the controller's
  // generic catch-all turned an already-successful save into a 500 — the
  // student was told the save failed while the word sat in their book the
  // whole time (audit finding BUG-007, confirmed live: a follow-up request
  // showed the word had, in fact, been saved). Scoped to only this
  // secondary step, not a blanket wrap of addWord() — the primary
  // insert's own errors (ownership, cap, duplicate) are still handled
  // exactly as before, unaffected by this.
  if (user.role === 'student') {
    try {
      // Record the add on today's VocabActivity (admin analytics + profile
      // heatmap). Saving words is NOT studying them, so it no longer counts
      // toward the daily goal or the streak — reachedDailyWordThreshold only
      // gates on `wordsStudied` now (see its comment). We still call it here
      // purely for the $inc; the return value can't be true from an add
      // alone, and a streak earned by real study today already fired in
      // completePractice / submitAttempt.
      await reachedDailyWordThreshold(user._id, { wordsAdded: 1 });
    } catch (err) {
      console.error('[VocabBook] addWord: activity bookkeeping failed after a successful save:', err.message);
    }
  }

  return { status: 'ok', bookName: updated.name, word: updated.words[updated.words.length - 1] };
}

async function updateWord(bookId, wordId, userId, user, { status, note, word, meaning, example, phonetic, partOfSpeech, wrongCount, collocations }) {
  const book = await VocabBook.findOne({ _id: bookId, userId });
  if (!book) return { status2: 'book_not_found' };

  const wordDoc = book.words.id(wordId);
  if (!wordDoc) return { status2: 'word_not_found' };
  // Level books: the word and its status belong to the site — only the
  // student's own note can change (status moves with graded practice only)
  if (book.levelBook && [status, word, meaning, example, phonetic, partOfSpeech, wrongCount, collocations].some((v) => v !== undefined)) {
    return { status2: 'level_book' };
  }

  const hadStatusChange = status !== undefined && status !== wordDoc.status;
  if (status !== undefined) {
    wordDoc.status = status;
    // Server computes the SRS schedule — never trust a client-supplied
    // srsBox/nextReviewAt (see updateWord's caller list: PATCH accepts an
    // arbitrary body today, and this is the one part of it that must stay
    // server-authoritative).
    const srs = srsForManualStatus(wordDoc.srsBox, status);
    wordDoc.srsBox = srs.srsBox;
    wordDoc.nextReviewAt = srs.nextReviewAt;
    wordDoc.lastReviewedAt = srs.lastReviewedAt;
  }
  if (note !== undefined) wordDoc.note = note;
  if (word !== undefined) {
    // addWord() rejects a case-insensitive duplicate on create, but editing
    // an EXISTING word's text to match another word already in the same
    // book was never checked — the edit-word modal (dashboard.js's
    // saveEditWord()) does expose the word-text field, so this was a real,
    // reachable way to end up with two entries for the same word.
    const trimmed = word.trim();
    const wordIdStr = wordId.toString();
    const dup = book.words.find(w => w._id.toString() !== wordIdStr && w.word.toLowerCase() === trimmed.toLowerCase());
    if (dup) return { status2: 'duplicate' };
    wordDoc.word = trimmed;
  }
  if (meaning !== undefined) wordDoc.meaning = meaning;
  if (example !== undefined) wordDoc.example = example;
  if (phonetic !== undefined) wordDoc.phonetic = phonetic;
  if (partOfSpeech !== undefined) wordDoc.partOfSpeech = partOfSpeech;
  if (wrongCount !== undefined) wordDoc.wrongCount = Math.max(0, Number(wrongCount) || 0);
  if (collocations !== undefined) wordDoc.collocations = sanitizeCollocations(collocations) || [];

  await book.save();

  if (hadStatusChange && isFlameRole(user.role)) {
    if (await reachedDailyWordThreshold(user._id, { wordsStudied: 1 })) {
      // Atomic (see applyStreakActivity's comment) — avoids the same
      // read-modify-write race a plain updateStreak()+save() had here.
      // Keeps the day alive but earns no 🔥 itself: 🔥 come from practice
      // sessions, inside the daily cap.
      await applyStreakActivity(User, user._id, 0, { allowSameDayStack: true }).catch(() => {});
    }
  }

  // Only worth a badge check when this manual status edit is what pushed
  // the word INTO mastery (mirrors recordPracticeResult's same guard).
  let newlyUnlocked = [];
  if (hadStatusChange && wordDoc.status === 'da-thuoc') {
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(userId)).newlyUnlocked;
  }
  return { status2: 'ok', word: wordDoc, newlyUnlocked };
}

// The word table's "change status" for every ticked word at once — one load
// and one save instead of a PATCH per word. Same SRS move as updateWord's
// manual dropdown, but deliberately NOT counted toward the daily goal /
// streak: ticking 300 words into "Mastered" isn't 300 words studied.
async function bulkUpdateStatus(bookId, userId, wordIds, status) {
  const book = await VocabBook.findOne({ _id: bookId, userId });
  if (!book) return { status: 'not_found' };
  if (book.levelBook) return { status: 'level_book' };

  const ids = new Set(wordIds);
  let updated = 0;
  for (const wordDoc of book.words) {
    if (!ids.has(wordDoc._id.toString()) || wordDoc.status === status) continue;
    const srs = srsForManualStatus(wordDoc.srsBox, status);
    wordDoc.status = status;
    wordDoc.srsBox = srs.srsBox;
    wordDoc.nextReviewAt = srs.nextReviewAt;
    wordDoc.lastReviewedAt = srs.lastReviewedAt;
    updated++;
  }
  if (!updated) return { status: 'ok', updated, newlyUnlocked: [] };
  await book.save();

  let newlyUnlocked = [];
  if (status === 'da-thuoc') {
    newlyUnlocked = (await badgeService.checkAndAwardNewBadges(userId)).newlyUnlocked;
  }
  return { status: 'ok', updated, newlyUnlocked };
}

async function deleteWord(bookId, wordId, userId) {
  const book = await VocabBook.findOne({ _id: bookId, userId });
  if (!book) return { status: 'not_found' };
  if (book.levelBook) return { status: 'level_book' };
  book.words = book.words.filter(w => w._id.toString() !== wordId);
  await book.save();
  return { status: 'ok' };
}

async function bulkAddWords(bookId, user, words) {
  const book = await VocabBook.findOne({ _id: bookId, userId: user._id });
  if (!book) return { status: 'not_found' };
  if (book.levelBook) return { status: 'level_book' };

  const existingWords = new Set(book.words.map(w => w.word.toLowerCase().trim()));
  let addedCount = 0;
  let skippedDup = 0;
  let skippedLimit = 0;

  for (const item of words) {
    const wordTrimmed = (item.word || '').trim();
    if (!wordTrimmed) continue;

    if (book.words.length >= MAX_WORDS_PER_BOOK) { skippedLimit++; continue; }

    const key = wordTrimmed.toLowerCase();
    if (existingWords.has(key)) { skippedDup++; continue; }

    book.words.push({
      word: wordTrimmed,
      meaning: (item.meaning || '').trim(),
      example: (item.example || '').trim(),
      phonetic: (item.phonetic || '').trim(),
      partOfSpeech: (item.partOfSpeech || '').trim(),
      source: 'bulk-import',
      note: '',
      collocations: sanitizeCollocations(item.collocations) || [],
    });
    existingWords.add(key);
    addedCount++;
  }

  if (addedCount > 0) {
    await book.save();
    if (user.role === 'student') {
      // Records the bulk add on today's VocabActivity for analytics/heatmap
      // only — saving words never advances the daily goal or the streak
      // (reachedDailyWordThreshold gates on wordsStudied, not wordsAdded).
      await reachedDailyWordThreshold(user._id, { wordsAdded: addedCount });
    }
  }

  return { status: 'ok', addedCount, skippedDup, skippedLimit };
}

async function deleteWords(bookId, userId, wordIds) {
  const book = await VocabBook.findOne({ _id: bookId, userId });
  if (!book) return { status: 'not_found' };
  if (book.levelBook) return { status: 'level_book' };
  book.words = book.words.filter(w => !wordIds.includes(w._id.toString()));
  await book.save();
  return { status: 'ok' };
}

// Words due for review "today": nextReviewAt in the past, OR never reviewed
// at all (a freshly-saved word should show up in the queue right away).
// $unwind across a user's books' embedded word arrays — capped at 1000
// words/book x 15 books/user max, comfortably small for this per-request
// aggregation (see docs/PRODUCT_FEATURE_AUDIT.md's SRS phase for why no
// dedicated index was added: revisit only if that cap assumption changes).
async function getDueWords(userId, limit = 30) {
  const now = new Date();
  return VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $unwind: '$words' },
    { $match: dueWordMatch(now) },
    { $sort: { 'words.nextReviewAt': 1 } },
    { $limit: limit },
    { $project: { _id: 0, bookId: '$_id', bookName: '$name', word: '$words' } },
  ]);
}

// Just the COUNT of words due for review right now — same predicate as
// getDueWords() but no unwind→sort→limit→project payload, so it's cheap
// enough to call on every page load (the daily-goal nudge in nav.js).
async function countDueWords(userId) {
  const now = new Date();
  const [r] = await VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $unwind: '$words' },
    { $match: dueWordMatch(now) },
    { $count: 'n' },
  ]);
  return r ? r.n : 0;
}

// A word gotten wrong this many times or more counts as "weak" — matches
// the existing ">= 3" convention dashboard.js's "Ôn lại từ hay sai" button
// already uses (frontend/js/dashboard.js's renderBookContent/hardBtn and
// retryWrongWords), so this stat and that button always agree on the same
// number. Distinct from (and not required to match) the separate
// DifficultWord feature, which tracks a different, cross-source wrong-word
// list with its own semantics.
const WEAK_WRONG_COUNT_THRESHOLD = 3;

// "My Vocabulary" dashboard totals — summed across ALL of a user's books in
// one aggregation pass (unlike listBooks(), which returns PER-BOOK counts
// and fetches every book's full words[] into JS to compute them). Used by
// the vocab home screen's stat tiles (Saved/To review/Weak/Mastered).
async function getVocabStats(userId) {
  const now = new Date();
  const [result] = await VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    { $unwind: '$words' },
    // level-book words count once the student has practised them
    { $match: { $nor: [{ levelBook: { $type: 'string' }, 'words.lastPracticedAt': null }] } },
    { $group: {
        _id: null,
        totalWords: { $sum: 1 },
        mastered:   { $sum: { $cond: [{ $eq: ['$words.status', 'da-thuoc'] }, 1, 0] } },
        reviewing:  { $sum: { $cond: [{ $eq: ['$words.status', 'nho-so-so'] }, 1, 0] } },
        notYet:     { $sum: { $cond: [{ $eq: ['$words.status', 'chua-thuoc'] }, 1, 0] } },
        // same predicate as getWeakWords() (level books excluded)
        weak:       { $sum: { $cond: [{ $and: [
          { $gte: ['$words.wrongCount', WEAK_WRONG_COUNT_THRESHOLD] },
          { $ne: [{ $type: '$levelBook' }, 'string'] },
        ] }, 1, 0] } },
        // same predicate as dueWordMatch(), in expression form
        dueToday:   { $sum: { $cond: [{ $and: [
          { $or: [{ $lte: ['$words.nextReviewAt', now] }, { $eq: ['$words.nextReviewAt', null] }] },
          { $not: [{ $and: [{ $eq: ['$words.status', 'da-thuoc'] }, { $gt: ['$words.lastReviewedAt', new Date(now.getTime() - SRS_INTERVAL_DAYS[MASTERED_BOX] * DAY_MS)] }] }] },
        ] }, 1, 0] } },
      } },
    { $project: { _id: 0, totalWords: 1, mastered: 1, reviewing: 1, notYet: 1, weak: 1, dueToday: 1 } },
  ]);
  return result || { totalWords: 0, mastered: 0, reviewing: 0, notYet: 0, weak: 0, dueToday: 0 };
}

// Cross-book weak-word list for the dashboard's Weakness card / "Từ yếu"
// tile — same wrongCount>=3 threshold getVocabStats() already counts by,
// now returning the actual words (not just a count) so the frontend can
// launch a practice session without fetching all of a user's books/words
// just to filter client-side. $sort+$limit BEFORE $project keeps this a
// single small aggregation regardless of how many books/words a user has.
async function getWeakWords(userId, limit = 20) {
  return VocabBook.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    // level-book words are studied only in the daily session (server-graded,
    // mixed question types) — never in the "Ôn từ yếu" practice
    { $match: { levelBook: { $not: { $type: 'string' } } } },
    { $unwind: '$words' },
    { $match: { 'words.wrongCount': { $gte: WEAK_WRONG_COUNT_THRESHOLD } } },
    { $sort: { 'words.wrongCount': -1 } },
    { $limit: limit },
    { $project: {
        _id: 0,
        bookId: '$_id',
        bookName: '$name',
        word: {
          _id: '$words._id', word: '$words.word', meaning: '$words.meaning',
          wrongCount: '$words.wrongCount', status: '$words.status', srsBox: '$words.srsBox',
        },
      } },
  ]);
}

module.exports = {
  listBooks, reorderBooks, completePractice, getBook, createBook, updateBook, ensureClassBook, startClassList,
  mergeBooks, moveAllWords, deleteBook, addWord, updateWord, bulkUpdateStatus, deleteWord, bulkAddWords, deleteWords,
  getDueWords, countDueWords, getVocabStats, getWeakWords, recordPracticeResult, recordPracticeResults, applyPracticeAnswer, statusFromBox,
  ensureLevelBooks, relayLevelWords, applyLevelAnswer, memLevel, statusFromLevel, LEVEL_INTERVAL_MS, LEVEL_NAMES,
  // Exported so the paraphrase-SRS layer (services/paraphraseSrsService.js)
  // reuses the exact same Leitner box maths instead of a second copy.
  computeSrs, SRS_INTERVAL_DAYS, MAX_WORDS_PER_BOOK, MAX_BOOKS_PER_USER,
};
