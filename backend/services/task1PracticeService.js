'use strict';

// Extracted from routes/task1Practice.js, verbatim logic.
const mongoose = require('mongoose');
const Task1Exercise = require('../models/Task1Exercise');
const Task1Attempt = require('../models/Task1Attempt');
const { keepStreakAlive } = require('../utils/streak');
const { awardPracticeFlames, drillBonusForAccuracy } = require('./streakBonusService');
const { levenshtein, NUM_WORDS, buildAnswerHint } = require('../utils/textMatch');

// Practice-mode types that show a visible "word count + first-letter" hint
// under the question text — free-text sentence answers only. Not fill_blank
// (single word/short phrase, shown inline in the sentence — a letter-hint
// there would give away a 2-3 letter preposition almost entirely), not
// rearrange (word bank already shown), not multiple_choice/paraphrase_choose
// (options already shown).
const HINT_TYPES = new Set(['translation', 'error_correction', 'data_transform']);

// fill_blank doesn't get the visible letter-hint, but showFillBlankView()
// (task1-practice.html) still needs the answer's word count client-side to
// decide how many hint chips to reveal (2 for a short answer, 3 for a
// longer one) — previously read straight off ex.primaryAnswer, which broke
// the moment primaryAnswer got stripped below. answerWordCount alone is
// safe to expose (unlike the full text or the letter pattern) since a bare
// number reveals nothing about the actual word.
const WORD_COUNT_TYPES = new Set([...HINT_TYPES, 'fill_blank']);

function normalize(str) {
  return (str || '')
    .toLowerCase().trim()
    .replace(/\bi'm\b/g, 'i am').replace(/\bdon't\b/g, 'do not')
    .replace(/\bdoesn't\b/g, 'does not').replace(/\bcan't\b/g, 'cannot')
    .replace(/\bwon't\b/g, 'will not').replace(/\bit's\b/g, 'it is')
    .replace(/[.,!?;:'"]/g, '')
    .replace(/\b(\d+)\b/g, n => NUM_WORDS[n] || n)
    .replace(/\s+/g, ' ');
}

// Word-order exercises: a time phrase ("in 2020", "between 2000 and 2020",
// "from 2000 to 2010") may stand at the end or, with a comma, at the start —
// "In 2020, X …" is as right as "X … in 2020". Works on normalize()d text.
// Not for sentences with another year in them (moving one year away from its
// verb changes the meaning) nor for Introductions / Overviews, which open
// with the chart or "Overall".
const TIME_PHRASE = '(?:(?:in|by) \\d{4}|(?:between|from) \\d{4} (?:and|to) \\d{4})';
const TIME_AT_END = new RegExp(`^(.+) (${TIME_PHRASE})$`);
const TIME_AT_START = new RegExp(`^(${TIME_PHRASE}) (.+)$`);
const FIXED_OPENING = /^(the (line graph|bar chart|chart|charts|table|graph|diagram|map|pie charts?)|overall)\b/;
function timeOrderVariants(norm) {
  const out = [norm];
  let m = norm.match(TIME_AT_END);
  if (m && !/\b\d{4}\b/.test(m[1]) && !FIXED_OPENING.test(m[1])) out.push(`${m[2]} ${m[1]}`);
  m = norm.match(TIME_AT_START);
  if (m && !/\b\d{4}\b/.test(m[2])) out.push(`${m[2]} ${m[1]}`);
  return out;
}

function localCheck(exercise, userAnswer) {
  const normUser = normalize(userAnswer);

  if (exercise.type === 'multiple_choice' || exercise.type === 'paraphrase_choose') {
    const idx = parseInt(userAnswer, 10);
    const isCorrect = idx === exercise.correctOptionIndex;
    return {
      isCorrect, score: isCorrect ? 100 : 0,
      feedbackVi: isCorrect ? '✅ Chính xác!' : '❌ Chưa đúng — xem đáp án mẫu bên dưới.'
    };
  }

  if (exercise.type === 'fill_blank') {
    const candidates = [...(exercise.sampleAnswers || [])];
    if (exercise.primaryAnswer) candidates.push(exercise.primaryAnswer);

    if (exercise.blanksCount > 1) {
      // Multi-blank sentences ask the student to type each missing word in
      // order, comma-separated (see showFillBlankView's placeholder in
      // task1-practice.html). Compare position-by-position instead of
      // normalizing the whole string first — normalize() strips commas
      // without adding a separator, so "from,to,of" silently became
      // "fromtoof" and could never match either a comma-list or a
      // full-sentence answer key.
      const userParts = userAnswer.split(',').map(s => normalize(s)).filter(Boolean);
      const isCorrect = candidates.some(c => {
        const parts = c.includes(',')
          ? c.split(',').map(s => normalize(s)).filter(Boolean)
          : [normalize(c)];
        if (parts.length > 1) return parts.length === userParts.length && parts.every((p, i) => p === userParts[i]);
        // Also accept the whole reconstructed sentence typed out directly.
        return parts[0] === normUser;
      });
      return {
        isCorrect, score: isCorrect ? 100 : 0,
        feedbackVi: isCorrect ? '✅ Chính xác!' : '❌ Chưa đúng — xem đáp án mẫu bên dưới.'
      };
    }

    const accepted = [...new Set(candidates)].map(normalize);
    const isCorrect = accepted.some(a => {
      if (a === normUser) return true;
      const dist = levenshtein(a, normUser);
      return dist <= 1 && dist / Math.max(a.length, normUser.length, 1) < 0.2;
    });
    return {
      isCorrect, score: isCorrect ? 100 : 0,
      feedbackVi: isCorrect ? '✅ Chính xác!' : '❌ Chưa đúng — xem đáp án mẫu bên dưới.'
    };
  }

  if (exercise.type === 'rearrange') {
    // primaryAnswer too: an exercise saved with only primaryAnswer had no
    // sampleAnswers and crashed here (TypeError → 500).
    const accepted = [...(exercise.sampleAnswers || []), ...(exercise.primaryAnswer ? [exercise.primaryAnswer] : [])]
      .map(normalize).flatMap(timeOrderVariants);
    const isCorrect = accepted.some(a => a === normUser);
    return {
      isCorrect, score: isCorrect ? 100 : 0,
      feedbackVi: isCorrect ? '✅ Chính xác!' : '❌ Thứ tự chưa đúng — xem đáp án mẫu bên dưới.'
    };
  }

  const allAnswers = exercise.sampleAnswers || [];
  const isExact = allAnswers.some(a => normalize(a) === normUser);
  if (isExact) return { isCorrect: true, score: 100, feedbackVi: '✅ Chính xác!' };

  const bestMatch = allAnswers.some(a => {
    const words = normalize(a).split(' ').filter(w => w.length > 3);
    const matchCount = words.filter(w => normUser.includes(w)).length;
    return matchCount / (words.length || 1) >= 0.75;
  });

  if (bestMatch) {
    return { isCorrect: true, score: 80, feedbackVi: '✅ Gần đúng! Kiểm tra lại chính tả nhé.' };
  }

  return { isCorrect: false, score: 0, feedbackVi: '❌ Chưa đúng — xem đáp án mẫu bên dưới.' };
}

// primaryAnswer was previously left on the client payload unstripped — for
// translation/error_correction/data_transform it's the exact correct
// sentence, and for fill_blank it's the exact correct word, so it leaked
// the answer key before the student ever submitted (checkAnswer()/
// checkTest()/saveBatch() all re-read the exercise straight from the DB,
// never from client-sent data, so the client never legitimately needed it
// pre-submission). Mirrors task2PracticeService's identical fix.
function sanitizeExerciseForClient(ex, opts = {}) {
  const { includeHints = true } = opts;
  const { primaryAnswer, ...rest } = ex;
  if (includeHints && primaryAnswer && WORD_COUNT_TYPES.has(ex.type)) {
    const hint = buildAnswerHint(primaryAnswer);
    rest.answerWordCount = hint.wordCount;
    // Only the sentence-answer types also get the letter-blanked pattern —
    // for fill_blank's single word/short phrase that would give away
    // almost the entire answer (e.g. "of" -> "o_").
    if (HINT_TYPES.has(ex.type)) rest.answerLetterHint = hint.pattern;
    // Word-by-word "Dịch câu" typing drill (task1-practice.html) needs the
    // exact target sentence in the browser to validate each keystroke —
    // same deliberate practice-only relaxation as task2PracticeService's
    // translationAnswer. Only for `translation` (a strict, single canonical
    // sentence); error_correction/data_transform keep the plain textarea.
    // Never sent in test mode (includeHints:false) and grading still
    // re-reads the exercise from the DB on submit, so integrity is unchanged.
    if (ex.type === 'translation') rest.translationAnswer = primaryAnswer;
  }
  return rest;
}

// Task 1 Grammar exercise sets ("Bộ bài"): Bộ 1 = scripts/rebuildTask1GrammarSet1.js,
// Bộ 2 = scripts/addTask1GrammarSet2.js.
const T1_SET_TAGS = ['set1', 'set2'];

async function getMeta() {
  const agg = await Task1Exercise.aggregate([
    { $match: { isActive: true } },
    { $group: { _id: { level: '$level', skillType: '$skillType' }, count: { $sum: 1 } } }
  ]);

  const levels = ['beginner', 'elementary', 'intermediate'];
  const skills = ['noun_phrase', 'data_description', 'comparison', 'trend_language', 'paraphrase', 'overview', 'introduction'];

  const counts = {};
  levels.forEach(l => {
    counts[l] = { _total: 0 };
    skills.forEach(s => { counts[l][s] = 0; });
  });

  agg.forEach(({ _id, count }) => {
    if (counts[_id.level]) {
      counts[_id.level][_id.skillType] = (counts[_id.level][_id.skillType] || 0) + count;
      counts[_id.level]._total += count;
    }
  });

  counts.all = { _total: 0 };
  skills.forEach(s => {
    counts.all[s] = levels.reduce((sum, l) => sum + (counts[l][s] || 0), 0);
  });
  counts.all._total = levels.reduce((sum, l) => sum + counts[l]._total, 0);

  // Per-skill counts of Bộ 1 / Bộ 2 (tags 'set1' / 'set2') for the page's
  // "Bộ bài" switch.
  const setAgg = await Task1Exercise.aggregate([
    { $match: { isActive: true, tags: { $in: T1_SET_TAGS } } },
    { $unwind: '$tags' },
    { $match: { tags: { $in: T1_SET_TAGS } } },
    { $group: { _id: { set: '$tags', skillType: '$skillType' }, count: { $sum: 1 } } }
  ]);
  const setCounts = {};
  T1_SET_TAGS.forEach(t => {
    setCounts[t] = { _total: 0 };
    skills.forEach(s => { setCounts[t][s] = 0; });
  });
  setAgg.forEach(({ _id, count }) => {
    const row = setCounts[_id.set];
    if (row && _id.skillType in row) { row[_id.skillType] += count; row._total += count; }
  });

  return { counts, setCounts, totalExercises: counts.all._total };
}

async function listExercises({ level = 'all', skillType = 'all', module: mod = 'all', tag = '' }) {
  const query = { isActive: true };
  // tag = an exercise set, e.g. 'set2' (Task 1 Grammar Bộ 2 — homework
  // links task1-practice.html?set=set2). Plain string only.
  if (typeof tag === 'string' && /^[a-z0-9:_-]{1,30}$/.test(tag)) query.tags = tag;
  // Plain strings only (?level[$ne]=x arrived as an object), and
  // ?module=abc reached Mongo as module: NaN → CastError → 500.
  if (typeof level === 'string' && level !== 'all') query.level = level;
  if (typeof skillType === 'string' && skillType !== 'all') query.skillType = skillType;
  if (mod !== 'all') {
    const m = parseInt(mod, 10);
    if (!Number.isInteger(m)) return { exercises: [], total: 0 };
    query.module = m;
  }

  const exercises = await Task1Exercise.find(query)
    .select('-sampleAnswers -correctOptionIndex')
    .sort({ orderIndex: 1 })
    .lean();
  const safe = exercises.map(ex => sanitizeExerciseForClient(ex));
  return { exercises: safe, total: safe.length };
}

// "The figure ___ Japan was higher than ___ for Korea." + "for, that" →
// the whole sentence, shown under the answer of a fill-in exercise.
function filledSentence(exercise) {
  const text = exercise.sentenceWithBlanks || '';
  const blanks = (text.match(/___/g) || []).length;
  if (!blanks || !exercise.primaryAnswer) return '';
  const parts = blanks > 1 ? exercise.primaryAnswer.split(',').map(p => p.trim()) : [exercise.primaryAnswer.trim()];
  if (parts.length !== blanks) return '';
  let i = 0;
  return text.replace(/___/g, () => parts[i++]).replace(/^ORIGINAL:.*?→\s*PARAPHRASE:\s*/i, '').replace(/\*\*/g, '').trim().replace(/^"(.*)"$/, '$1');
}

const xpFor = (exercise, isCorrect) => (isCorrect
  ? (exercise.xpReward || 5)
  : Math.max(1, Math.floor((exercise.xpReward || 5) * 0.1)));

// Flames of a practice session, counted over every answer it saved so far:
// >=70% +1 🔥, >=90% +2 🔥 once it has 5 graded answers (awardPracticeFlames
// tops a key up, never twice); before that the day still counts.
async function awardSession(userId, sessionId) {
  const rows = await Task1Attempt.find({ userId, sessionId }).select('isCorrect').lean();
  if (rows.length >= 5) {
    const right = rows.filter(r => r.isCorrect).length;
    await awardPracticeFlames(userId, `task1:${sessionId}`, drillBonusForAccuracy(right / rows.length));
  } else {
    await keepStreakAlive(userId);
  }
}

// opts.userId + opts.save: the graded answer is stored right away (practice
// progress survives a closed tab, homework ticks at once).
async function checkAnswer(exerciseId, userAnswer, opts = {}) {
  if (!mongoose.isValidObjectId(exerciseId)) return null;
  const exercise = await Task1Exercise.findById(exerciseId).lean();
  if (!exercise) return null;

  const result = localCheck(exercise, userAnswer);

  const xpEarned = xpFor(exercise, result.isCorrect);

  let saved = false;
  if (opts.save && opts.userId) {
    const sessionId = typeof opts.sessionId === 'string' && opts.sessionId ? opts.sessionId.slice(0, 64) : null;
    await Task1Attempt.create({
      userId: opts.userId, exerciseId: exercise._id, userAnswer: userAnswer.slice(0, 2000) || '-',
      isCorrect: result.isCorrect, score: result.score, xpEarned,
      skillType: exercise.skillType, module: exercise.module, sessionId,
    });
    saved = true;
    if (sessionId) await awardSession(opts.userId, sessionId);
    else await keepStreakAlive(opts.userId);
  }

  const mcTypes = ['multiple_choice', 'paraphrase_choose'];
  const sampleAnswer = exercise.primaryAnswer ||
    (mcTypes.includes(exercise.type) ? (exercise.options?.[exercise.correctOptionIndex] || '') : '');

  if (!result.feedbackVi && result.isCorrect === false) {
    result.feedbackVi = `❌ Chưa đúng. Đáp án mẫu: "${sampleAnswer}"`;
  }

  return {
    isCorrect: result.isCorrect,
    score: result.score,
    xpEarned,
    feedbackVi: result.feedbackVi,
    sampleAnswer,
    correctOptionIndex: mcTypes.includes(exercise.type) ? exercise.correctOptionIndex : undefined,
    grammarPoint: exercise.grammarPoint,
    explanation: exercise.explanation,
    hints: exercise.hints || [],
    filledSentence: exercise.type === 'fill_blank' ? filledSentence(exercise) : undefined,
    saved
  };
}

const TEST_MAX = 50;
const T1_LEVELS = ['beginner', 'elementary', 'intermediate'];

async function getTestQuestions({ level = 'all', count = 10 }) {
  const query = { isActive: true };
  if (T1_LEVELS.includes(level)) query.level = level;
  // $sample needs a positive integer: ?count=abc reached it as NaN
  // (aggregate error → 500), and a huge count shipped the whole bank.
  const size = Math.min(Math.max(parseInt(count, 10) || 10, 1), TEST_MAX);

  const exercises = await Task1Exercise.aggregate([
    { $match: query },
    { $sample: { size } }
  ]);

  // No word-count/letter hints in Thi thử (exam) mode — the mode is meant to
  // simulate the real, hint-free test, matching the intro copy ("Không có
  // gợi ý — giống thi thật").
  return exercises
    .map(({ sampleAnswers, correctOptionIndex, ...rest }) => rest) // eslint-disable-line no-unused-vars
    .map(ex => sanitizeExerciseForClient(ex, { includeHints: false }));
}

async function checkTest(answers) {
  const results = [];
  let correct = 0;

  // One malformed id threw a CastError and failed the whole test (500); a
  // non-string answer crashed .trim(). Capped like the test size.
  const list = answers.filter(a => a && typeof a === 'object').slice(0, TEST_MAX);
  const ids = list.map(a => a.exerciseId).filter(id => mongoose.isValidObjectId(id));
  const exerciseList = ids.length ? await Task1Exercise.find({ _id: { $in: ids } }).lean() : [];
  const exMap = Object.fromEntries(exerciseList.map(e => [e._id.toString(), e]));

  for (const a of list) {
    const { exerciseId } = a;
    const userAnswer = typeof a.userAnswer === 'string' ? a.userAnswer.slice(0, 2000)
      : (typeof a.userAnswer === 'number' ? String(a.userAnswer) : '');
    const exercise = mongoose.isValidObjectId(exerciseId) ? exMap[String(exerciseId)] : null;
    if (!exercise) { results.push({ exerciseId, error: 'not found' }); continue; }

    const check = localCheck(exercise, userAnswer.trim());
    if (check.isCorrect) correct++;

    results.push({
      exerciseId,
      type: exercise.type,
      skillType: exercise.skillType,
      instruction: exercise.instruction,
      questionVi: exercise.questionVi,
      questionEn: exercise.questionEn,
      sentenceWithBlanks: exercise.sentenceWithBlanks,
      userAnswer: userAnswer || '',
      sampleAnswer: exercise.primaryAnswer,
      isCorrect: check.isCorrect,
      score: check.score,
      grammarPoint: exercise.grammarPoint,
      explanation: exercise.explanation,
      feedbackVi: check.feedbackVi
    });
  }

  const countable = results.filter(r => !r.error).length;
  return {
    results, correct, total: countable,
    score: countable > 0 ? Math.round((correct / countable) * 100) : 0
  };
}

async function saveBatch(userId, attempts, sessionId) {
  // Re-grade server-side against the real answer key instead of trusting
  // client-supplied isCorrect/score/xpEarned — these numbers feed the
  // teacher-facing progress/attempt-history views and per-user XP totals,
  // so a fabricated batch would misrepresent a student's actual work
  // (security audit finding; mirrors checkAnswer()'s own xpEarned formula).
  // Only rows for real exercises are kept, at most MAX_BATCH of them: one
  // malformed exerciseId used to throw a CastError and lose the whole batch
  // (the valid answers too), and rows for unknown ids were stored as junk.
  const MAX_BATCH = 200;
  const list = (Array.isArray(attempts) ? attempts : [])
    .filter(a => a && mongoose.isValidObjectId(a.exerciseId)).slice(0, MAX_BATCH);
  const ids = list.map(a => a.exerciseId);
  const exerciseList = ids.length ? await Task1Exercise.find({ _id: { $in: ids } }).lean() : [];
  const exMap = Object.fromEntries(exerciseList.map(e => [e._id.toString(), e]));
  sessionId = typeof sessionId === 'string' ? sessionId.slice(0, 64) : null;

  const docs = list.filter(a => exMap[String(a.exerciseId)]).map(a => {
    const exercise = exMap[String(a.exerciseId)];
    // A word-by-word drill given up after 3 wrong tries may have no word yet ('-').
    const userAnswer = String(a.userAnswer == null ? '' : a.userAnswer).slice(0, 2000) || '-';
    let isCorrect = false, score = 0, xpEarned = 0;
    if (exercise) {
      const check = localCheck(exercise, userAnswer);
      isCorrect = check.isCorrect;
      score = check.score;
      xpEarned = xpFor(exercise, isCorrect);
    }
    return {
      userId,
      exerciseId: a.exerciseId,
      userAnswer,
      isCorrect,
      score,
      xpEarned,
      skillType: exercise ? exercise.skillType : a.skillType,
      module: exercise ? exercise.module : a.module,
      sessionId: sessionId || null
    };
  });
  if (!docs.length) return 0;
  await Task1Attempt.insertMany(docs);
  if (sessionId) {
    // The session's answers saved one by one (/check) count too.
    await awardSession(userId, sessionId);
  } else if (docs.length >= 5) {
    // >=70% +1 🔥, >=90% +2 🔥 for a batch of at least 5 graded exercises.
    const right = docs.filter(d => d.isCorrect).length;
    await awardPracticeFlames(userId, `task1:${docs[0].exerciseId}`, drillBonusForAccuracy(right / docs.length));
  } else {
    await keepStreakAlive(userId);
  }
  return docs.length;
}

async function getProgress(userId) {
  const [stats, totalXP] = await Promise.all([
    Task1Attempt.aggregate([
      { $match: { userId } },
      { $group: {
        _id: '$skillType',
        total: { $sum: 1 },
        correct: { $sum: { $cond: ['$isCorrect', 1, 0] } },
        totalXP: { $sum: '$xpEarned' }
      } }
    ]),
    Task1Attempt.aggregate([
      { $match: { userId } },
      { $group: { _id: null, xp: { $sum: '$xpEarned' } } }
    ])
  ]);
  return { stats, totalXP: totalXP[0]?.xp || 0 };
}

// "Đã làm" per exercise and per skill/set for the practice page: which
// exercises this student has answered (within the 3-month attempt history)
// and whether the LAST answer was right. Only active exercises count.
const PROGRESS_SKILLS = ['noun_phrase', 'data_description', 'comparison', 'trend_language', 'paraphrase', 'overview', 'introduction'];
async function getMyProgress(userId) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const rows = await Task1Attempt.aggregate([
    { $match: { userId: uid } },
    { $sort: { createdAt: 1 } },
    { $group: { _id: '$exerciseId', n: { $sum: 1 }, ok: { $last: '$isCorrect' } } }
  ]);
  const ids = rows.map(r => r._id);
  const exercises = ids.length
    ? await Task1Exercise.find({ _id: { $in: ids }, isActive: true }).select('skillType tags').lean()
    : [];
  const meta = new Map(exercises.map(e => [String(e._id), e]));
  const blank = () => Object.fromEntries([...PROGRESS_SKILLS, '_total'].map(k => [k, 0]));
  const done = { all: blank(), set1: blank(), set2: blank() };
  const right = { all: blank(), set1: blank(), set2: blank() };
  const answered = {};
  rows.forEach(r => {
    const e = meta.get(String(r._id));
    if (!e || !PROGRESS_SKILLS.includes(e.skillType)) return;
    answered[String(r._id)] = { ok: !!r.ok, n: r.n };
    ['all', ...T1_SET_TAGS.filter(t => (e.tags || []).includes(t))].forEach(set => {
      done[set][e.skillType]++; done[set]._total++;
      if (r.ok) { right[set][e.skillType]++; right[set]._total++; }
    });
  });
  return { answered, done, right };
}

async function getHistory(userId, limit) {
  return Task1Attempt.find({ userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('isCorrect score skillType module sessionId createdAt xpEarned')
    .lean();
}

module.exports = {
  getMeta, listExercises, checkAnswer, getTestQuestions, checkTest,
  saveBatch, getProgress, getMyProgress, getHistory,
  filledSentence, localCheck,
};
