'use strict';

// Extracted from routes/task2Practice.js, verbatim logic. The
// correctAnswer-stripping + baseWords + sentenceStructure block was
// byte-identical between /questions/topic/:topicId and /exam — verified
// by direct comparison — so unified into sanitizeQuestionForClient()
// below. autoGrade/keywordMatch/deriveSentenceStructure are untouched.
const mongoose = require('mongoose');
const Task2Topic = require('../models/Task2Topic');
const Task2Attempt = require('../models/Task2Attempt');
const { keepStreakAlive } = require('../utils/streak');
const { awardPracticeFlames, drillBonusForAccuracy } = require('./streakBonusService');
const Task2Template = require('../models/Task2Template');
const Task2TypeGuide = require('../models/Task2TypeGuide');
const Task2Draft = require('../models/Task2Draft');
const Task2LessonWork = require('../models/Task2LessonWork');
const Task2VocabProgress = require('../models/Task2VocabProgress');
const WritingTask2 = require('../models/WritingTask2');
const { gradeT2Question, translateTask2Prompts } = require('./geminiService');
const PROMPT_VI = require('../data/task2PromptVi');
const { levenshtein, buildAnswerHint } = require('../utils/textMatch');

const AI_GRADED_TYPES = new Set(['translation', 'error_correction', 'short_writing', 'paraphrase']);
// If Gemini hasn't graded a sentence within this long, stop waiting and use
// the keyword fallback instead — a student shouldn't sit staring at a
// spinner because the AI is slow/overloaded. The Gemini call itself isn't
// aborted (no signal is threaded through gradeT2Question); its late result
// is just ignored.
const AI_GRADE_TIMEOUT_MS = 5000;
// A whole conclusion paragraph with a longer rubric takes the model longer.
const AI_GRADE_TIMEOUT_CONCL_MS = 9000;
const AUTO_DERIVE_TYPES = new Set(['translation', 'rearrange', 'error_correction', 'paraphrase']);
// Practice-mode types that show a "word count + first-letter" hint under the
// question text. Scoped to short free-text sentence answers, not the
// paragraph-length short_writing/paraphrase types (a letter-blanked hint
// pattern for a whole paragraph would be unreadable, not helpful).
const HINT_TYPES = new Set(['translation', 'error_correction']);
// Practice-mode types that run the word-by-word "Dịch câu" typing drill —
// each ships its model sentence as `translationAnswer` so the client can
// validate every keystroke. translation + paraphrase + the conclusion /
// short-writing prompts.
const WBW_TYPES = new Set(['translation', 'paraphrase', 'short_writing']);

function deriveSentenceStructure(q) {
  if (q.sentenceStructure) return q.sentenceStructure;
  if (!AUTO_DERIVE_TYPES.has(q.type)) return null;
  const ans = (q.correctAnswer || q.modelAnswer || '').trim();
  if (!ans) return null;

  if (/^although\b/i.test(ans))    return 'Although + S + V (điều kiện), + S + V (kết quả)';
  if (/^even though\b/i.test(ans)) return 'Even though + S + V (điều kiện), + S + V (kết quả)';
  if (/^despite\b/i.test(ans))     return 'Despite + V-ing / noun phrase, + S + V';
  if (/^in spite of\b/i.test(ans)) return 'In spite of + V-ing / noun phrase, + S + V';
  if (/^while\b/i.test(ans) && /,/.test(ans)) return 'While + S + V (đối lập), + S + V';
  if (/^whereas\b/i.test(ans))     return 'Whereas + S + V (đối lập), + S + V';
  if (/^since\b/i.test(ans) && /,/.test(ans)) return 'Since + S + V (mốc thời gian), + S + has/have + V3';
  if (/^not only\b/i.test(ans))    return 'Not only + auxiliary + S + V, but also + S + V';
  if (/^if\b/i.test(ans))          return 'If + S + V (điều kiện), + S + will/would + V (kết quả)';
  if (/^unless\b/i.test(ans))      return 'Unless + S + V, + S + V';
  if (/^there (is|are|was|were)\b/i.test(ans)) return 'There + is/are + noun + (that/which + V)';
  if (/^it (is|was|seems)\b/i.test(ans) && /\b(that|to)\b/.test(ans)) return 'It + is + adj + that + S + V  /  It + is + adj + to + V';

  if (/\bnot only\b.{1,50}\bbut also\b/i.test(ans)) return 'S + not only + V, but also + V';
  if (/\b(which|who|whom|whose)\b/i.test(ans) && /,/.test(ans)) return 'S + V + O, + which/who + V (mệnh đề quan hệ)';
  if (/\b(should|must|ought to|have to|need to)\b/i.test(ans)) return 'S + should/must + V + O (lời khuyên / bắt buộc)';
  if (/\b(has been|have been|had been)\b/i.test(ans)) return 'S + has/have been + V3 (hoàn thành / bị động hoàn thành)';
  if (/\b(is|are|was|were|can be|could be|should be|will be|may be)\b.{1,40}\bby\b/i.test(ans)) return 'S + is/are + V3 + by + tác nhân (câu bị động)';
  if (/\bbecause\b(?! of)/i.test(ans)) return 'S + V + O, + because + S + V (nguyên nhân)';
  if (/\b(in order to|so as to)\b/i.test(ans)) return 'S + V + in order to + V (mục đích)';

  return 'S + V + O (+ bổ ngữ / trạng ngữ)';
}

function normalize(str) {
  return (str || '').toLowerCase().trim()
    .replace(/[.,!?;:'"]/g, '').replace(/\s+/g, ' ');
}

function keywordMatch(userAnswer, fallbackKeywords, modelAnswer) {
  const lower = normalize(userAnswer);
  const keywords = fallbackKeywords && fallbackKeywords.length
    ? fallbackKeywords
    : modelAnswer ? normalize(modelAnswer).split(' ').filter(w => w.length > 4) : [];

  if (!keywords.length) return { isCorrect: false, score: 0, feedbackVi: '❌ Câu trả lời chưa đạt yêu cầu. Xem đáp án mẫu để tham khảo.' };

  const matched = keywords.filter(kw => lower.includes(kw.toLowerCase()));
  const ratio = matched.length / keywords.length;
  const score = Math.round(ratio * 100);
  if (ratio >= 0.7) return { isCorrect: true, score, feedbackVi: `✅ Tốt lắm! Câu trả lời có các từ khóa quan trọng.` };
  if (ratio >= 0.4) return { isCorrect: false, score, feedbackVi: `📝 Gần đúng. Thiếu một số từ khóa: ${keywords.filter(k => !lower.includes(k.toLowerCase())).slice(0, 3).join(', ')}.` };
  return { isCorrect: false, score: 0, feedbackVi: `❌ Chưa đạt. Từ khóa cần có: ${keywords.slice(0, 4).join(', ')}.` };
}

function autoGrade(q, userAnswer) {
  const norm = normalize(userAnswer);
  const correct = normalize(q.correctAnswer || '');

  if (['essay_type_recognition', 'topic_sentence'].includes(q.type)) {
    if (q.options && q.options.length) {
      const idx = parseInt(userAnswer, 10);
      const byIndex = !isNaN(idx) && q.options[idx] && normalize(q.options[idx]) === correct;
      const byText = norm === correct;
      const isCorrect = byIndex || byText;
      return {
        isCorrect,
        score: isCorrect ? 100 : 0,
        feedbackVi: isCorrect ? `✅ Chính xác! ${q.explanationVi || ''}` : `❌ Chưa đúng. ${q.explanationVi || ''}`
      };
    }
    const isCorrect = norm === correct;
    return { isCorrect, score: isCorrect ? 100 : 0, feedbackVi: isCorrect ? `✅ Chính xác!` : `❌ Chưa đúng.` };
  }

  if (q.type === 'fill_blank') {
    const isExact = norm === correct;
    const dist = levenshtein(norm, correct);
    const isClose = !isExact && correct.length > 2 && dist <= 1;
    const isCorrect = isExact || isClose;
    return {
      isCorrect, score: isCorrect ? (isExact ? 100 : 90) : 0,
      feedbackVi: isCorrect
        ? `✅ Chính xác! ${q.explanationVi || ''}`
        : `❌ Chưa đúng. Đáp án: "${q.correctAnswer}". ${q.explanationVi || ''}`
    };
  }

  if (q.type === 'rearrange') {
    const isCorrect = norm === correct;
    return {
      isCorrect, score: isCorrect ? 100 : 0,
      feedbackVi: isCorrect ? `✅ Đúng rồi!` : `❌ Thứ tự chưa đúng. Đáp án: "${q.correctAnswer}".`
    };
  }

  return keywordMatch(userAnswer, q.fallbackKeywords, q.modelAnswer);
}

// ── "Tự viết kết bài" (short_writing) ──────────────────────────────────
// Does the essay prompt want the writer's own view in the conclusion?
// Same rule as frontend/js/task2-practice.js _conclAsksOpinion.
const OPINION_ESSAY_TYPES = new Set(['agree_disagree', 'discuss_both_views', 'positive_or_negative_development']);
function conclusionAsksOpinion(topic) {
  if (!topic) return false;
  if (OPINION_ESSAY_TYPES.has(topic.essayType)) return true;
  return /\b(your (own )?opinion|do you (agree|think|believe)|to what extent|outweigh|positive or negative|which .{0,40}(better|more important))\b/i.test(topic.prompt || '');
}
const CONCL_START_RE = /^\s*(in conclusion|to conclude|to sum up|in summary|to summari[sz]e|overall|in short|all things considered|on balance)\b/i;
const CONCL_OPINION_RE = /\b(I\s+(strongly\s+|firmly\s+)?(believe|think|feel|maintain|would argue|am convinced|agree|disagree)|in my (view|opinion)|personally|from my (perspective|point of view))\b/i;
// Used only when the AI grader is unavailable / rate-limited. The keyword
// ratio check can't judge a free paragraph (it wanted "in conclusion",
// "to sum up", "overall" AND "therefore" all at once), so check the shape.
function gradeConclusionLocally(topic, text) {
  const v = String(text || '').trim();
  const words = v ? v.split(/\s+/).length : 0;
  const sentences = (v.match(/[.!?](\s|$)/g) || []).length;
  const missing = [];
  if (!CONCL_START_RE.test(v)) missing.push('mở bằng "In conclusion," / "To sum up,"');
  if (words < 25 || sentences < 2) missing.push('viết đủ 2–3 câu');
  if (conclusionAsksOpinion(topic) && !CONCL_OPINION_RE.test(v)) missing.push('nêu rõ ý kiến của bạn (I believe / In my view …)');
  if (!missing.length) {
    return { isCorrect: true, score: 80, feedbackVi: '✅ Đoạn kết đủ ý và đúng khung. Đọc lại để chắc rằng bạn chỉ tóm tắt ý ở thân bài, không thêm ý mới.' };
  }
  return { isCorrect: false, score: Math.max(0, 70 - missing.length * 20), feedbackVi: `📝 Đoạn kết cần: ${missing.join('; ')}.` };
}

function sanitizeQuestionForClient(q, opts = {}) {
  const { includeHints = true } = opts;
  // modelAnswer was previously left in `rest` unstripped — for
  // translation/error_correction/rearrange/paraphrase/short_writing it's set
  // to the exact same text as correctAnswer, so it leaked the answer key to
  // the client before the student ever submitted (checkAnswer()/submitExam()
  // both re-read the question straight from the DB, never from client-sent
  // data, so the client never legitimately needed it pre-submission).
  const { correctAnswer, modelAnswer, ...rest } = q;
  if (q.type === 'rearrange' && (!rest.baseWords || !rest.baseWords.length) && correctAnswer) {
    rest.baseWords = correctAnswer.replace(/[.,!?;:]/g, '').split(/\s+/).filter(Boolean);
  }
  rest.sentenceStructure = deriveSentenceStructure(q) || undefined;
  // Keyword hints (fallbackKeywords/hints) and the "Sắp xếp từ" Vietnamese
  // gloss (promptVi) are practice-mode aids the client renders inline. Thi
  // thử / exam mode (includeHints:false) must stay hint-free, so drop them.
  if (!includeHints) { delete rest.fallbackKeywords; delete rest.hints; delete rest.promptVi; }
  if (includeHints && HINT_TYPES.has(q.type)) {
    const answerText = correctAnswer || modelAnswer || '';
    if (answerText) {
      const hint = buildAnswerHint(answerText);
      rest.answerWordCount  = hint.wordCount;
      rest.answerLetterHint = hint.pattern;
    }
  }
  // Word-by-word "Dịch câu" typing drill (topic-practice flow only, i.e.
  // includeHints) needs the exact answer client-side to validate each typed
  // character in real time — the letter-mask above only reveals first letters.
  // Applies to translation, paraphrase and the conclusion/short-writing
  // prompts: all three ship a model sentence the student reproduces with the
  // same drill. This is an intentional, exercise-specific reveal (the whole
  // point is to reproduce the model verbatim, and every keystroke is still
  // graded fresh server-side on submit). Thi thử / exam mode passes
  // includeHints:false, so it stays fully hint-free and answer-free.
  // short_writing is excluded: the student writes their OWN conclusion from
  // the Band 7 template (AI-graded), so the model stays server-side until
  // checkAnswer returns it as a reference.
  if (includeHints && WBW_TYPES.has(q.type) && q.type !== 'short_writing') {
    const answerText = correctAnswer || modelAnswer || '';
    if (answerText) rest.translationAnswer = answerText;
  }
  return rest;
}

async function listTemplates(level) {
  // Default band7 — existing clients/URLs with no ?level= param keep getting
  // exactly what they always got.
  const lvl = level === 'band6' ? 'band6' : 'band7';
  return Task2Template.find({ isActive: true, level: lvl }).sort({ orderIndex: 1 }).lean();
}

// Per-type reference guides (recognise / outline / 6+→7+ upgrade table /
// useful language / model essay / mistakes) for the Templates page.
async function listTypeGuides() {
  return Task2TypeGuide.find({ isActive: true }).sort({ orderIndex: 1 }).select('-__v -createdAt -updatedAt').lean();
}

async function listWeeks() {
  const agg = await Task2Topic.aggregate([
    { $match: { isActive: true } },
    { $group: { _id: '$week', topicCount: { $sum: 1 }, block: { $first: '$block' } } },
    { $sort: { _id: 1 } }
  ]);
  return agg.map(w => ({ week: w._id, topicCount: w.topicCount, block: w.block }));
}

// The weekly-practice "Viết bài ngay" button only shows when a topic is
// linked to a full-essay task (Task2Topic.writingTask2Id). That link was
// only ever created by a one-off script (scripts/seedTask2TopicEssays.js),
// so any topic added since then had no button. This makes it self-healing:
// on first load of a week, each unlinked topic is matched to an existing
// WritingTask2 by prompt (or one is created) and the link is saved. Runs
// once per topic — after that writingTask2Id is set and this is a no-op.
// Fully best-effort: any failure just leaves that topic without the button.
const T2_ESSAY_INSTRUCTIONS = 'You should spend about 40 minutes on this task. Write at least 250 words.';

function normEssayPrompt(s) {
  return (s || '').toLowerCase().replace(/\s+/g, ' ').replace(/[."'’,\s]+$/g, '').trim();
}

// Task2Topic.essayType → WritingTask2.essayType (the 7 groups on the Task 2
// list of writing.html), so a weekly prompt added to the bank lands in the
// right filter button instead of being guessed from its wording.
const TOPIC_TYPE_TO_GROUP = {
  advantages_disadvantages: 'type01',
  discuss_both_views: 'type02',
  cause_solution: 'type03',
  effect_solution: 'type04',
  cause_effect: 'type05',
  agree_disagree: 'type06',
  positive_or_negative_development: 'type07',
};

async function ensureTopicEssayLinks(topics) {
  const unlinked = topics.filter(t => !t.writingTask2Id && (t.prompt || '').trim());
  if (!unlinked.length) return;
  try {
    const existing = await WritingTask2.find({}).select('_id prompt').lean();
    const byPrompt = new Map();
    for (const w of existing) {
      const k = normEssayPrompt(w.prompt);
      if (k && !byPrompt.has(k)) byPrompt.set(k, w._id);
    }
    for (const t of unlinked) {
      try {
        const key = normEssayPrompt(t.prompt);
        let wtId = byPrompt.get(key);
        if (!wtId) {
          const created = await WritingTask2.create({
            prompt: t.prompt, instructions: T2_ESSAY_INSTRUCTIONS, isActive: true,
            essayType: TOPIC_TYPE_TO_GROUP[t.essayType] || null,
          });
          wtId = created._id;
          byPrompt.set(key, wtId);
        }
        await Task2Topic.updateOne({ _id: t._id }, { $set: { writingTask2Id: wtId } });
        t.writingTask2Id = wtId; // reflect in the response we're about to send
      } catch (e) {
        console.error('[task2Practice] ensureTopicEssayLinks (one topic):', e.message);
      }
    }
  } catch (e) {
    console.error('[task2Practice] ensureTopicEssayLinks:', e.message);
  }
}

// Every weekly prompt belongs in the Task 2 practice bank (writing.html's
// "Luyện đề lẻ" list) right away — not only once a student opens its week.
// Called after the startup seed and after an admin creates/edits a topic.
async function linkAllTopicEssays() {
  const topics = await Task2Topic.find({ isActive: true, writingTask2Id: null })
    .select('_id prompt essayType writingTask2Id').lean();
  await ensureTopicEssayLinks(topics);
  return topics.filter(t => t.writingTask2Id).length;
}

// 🇻🇳 Vietnamese line under each weekly essay prompt (Task2Topic.promptVi).
// Self-healing like ensureTopicEssayLinks: a topic without one takes the
// hand translation in data/task2PromptVi.js (matched loosely on the English
// prompt) and keeps it; a prompt not in that file (new / edited topic) gets
// one AI translation in the background and shows from the next load.
const normPromptKey = (s) => String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
const PROMPT_VI_BY_KEY = new Map(Object.entries(PROMPT_VI).map(([en, vi]) => [normPromptKey(en), vi]));
const promptViPending = new Set();
let promptViRetryAt = 0;

async function ensurePromptVi(topics) {
  // Best-effort: a translation problem must never break loading the topics
  try {
    const missing = (topics || []).filter(t => t && !(t.promptVi || '').trim() && (t.prompt || '').trim());
    if (!missing.length) return;
    const ops = [];
    const needAI = [];
    for (const t of missing) {
      const vi = PROMPT_VI_BY_KEY.get(normPromptKey(t.prompt));
      if (vi) { t.promptVi = vi; ops.push({ updateOne: { filter: { _id: t._id, prompt: t.prompt }, update: { $set: { promptVi: vi } } } }); }
      else if (!promptViPending.has(String(t._id))) needAI.push(t);
    }
    if (ops.length) await Task2Topic.bulkWrite(ops, { ordered: false });
    if (!needAI.length || Date.now() < promptViRetryAt) return;
    const batch = needAI.slice(0, 10);
    batch.forEach(t => promptViPending.add(String(t._id)));
    Promise.resolve()
      .then(() => translateTask2Prompts(batch.map(t => t.prompt)))
      .then((vis) => {
        const aiOps = batch.map((t, i) => (Array.isArray(vis) && vis[i]) && {
          updateOne: { filter: { _id: t._id, prompt: t.prompt }, update: { $set: { promptVi: vis[i] } } },
        }).filter(Boolean);
        return aiOps.length ? Task2Topic.bulkWrite(aiOps, { ordered: false }) : null;
      })
      .catch((err) => { promptViRetryAt = Date.now() + 10 * 60 * 1000; console.error('[task2] promptVi AI:', err && err.message); })
      .finally(() => batch.forEach(t => promptViPending.delete(String(t._id))));
  } catch (err) {
    console.error('[task2] promptVi:', err && err.message);
  }
}

async function listTopicsForWeek(week) {
  // /topics/week/abc reached Mongo as week:NaN → CastError → 500.
  if (!Number.isInteger(week)) return [];
  const topics = await Task2Topic.find({ week, isActive: true })
    .select('-questions -vocabularyList')
    .sort({ orderIndex: 1 })
    .lean();
  await ensureTopicEssayLinks(topics);
  await ensurePromptVi(topics);
  return topics;
}

async function getTopicQuestions(topicId, level) {
  // A malformed id (old bookmark, typo) threw a CastError → 500; now 404.
  if (!mongoose.isValidObjectId(topicId)) return null;
  const topic = await Task2Topic.findById(topicId).lean();
  if (!topic) return null;

  // Retired questions (isActive:false — trimTask2Redundant.js /
  // seedTask2SampleSentences.js) stay in the doc for history but are never served.
  let questions = (topic.questions || []).filter(q => q.isActive !== false);
  if (level !== 'all') questions = questions.filter(q => q.level === level);
  questions = questions.sort((a, b) => a.orderIndex - b.orderIndex);

  // Explicit arrow, not a bare `.map(sanitizeQuestionForClient)` reference —
  // Array.map passes (element, index, array), and index would otherwise be
  // mistaken for the `opts` param.
  const safe = questions.map(q => sanitizeQuestionForClient(q));
  await ensurePromptVi([topic]);
  return { questions: safe, topicName: topic.topicName, topicEmoji: topic.topicEmoji, prompt: topic.prompt, promptVi: topic.promptVi || '', essayType: topic.essayType };
}

// "Bài mẫu từ Daniel" on the weekly essay writer (Compose), like Task 2
// Luyện tập: the model answer of the topic's linked WritingTask2 (else the
// bank task with the same prompt). null when the prompt has no sample yet.
async function getTopicSample(topicId) {
  if (!mongoose.isValidObjectId(topicId)) return { status: 'not_found' };
  const topic = await Task2Topic.findById(topicId).select('prompt writingTask2Id').lean();
  if (!topic) return { status: 'not_found' };
  const fields = 'sampleSections bandExplanation';
  const has = (w) => w && Array.isArray(w.sampleSections) && w.sampleSections.some(x => x && (x.content || '').trim());
  let task = topic.writingTask2Id ? await WritingTask2.findById(topic.writingTask2Id).select(fields).lean() : null;
  if (!has(task) && (topic.prompt || '').trim()) {
    // Prompts only (Atlas transfer cap) — then load the one match
    const key = normEssayPrompt(topic.prompt);
    const all = await WritingTask2.find({ 'sampleSections.0': { $exists: true } }).select('_id prompt').lean();
    const hit = all.find(w => normEssayPrompt(w.prompt) === key);
    if (hit) task = await WritingTask2.findById(hit._id).select(fields).lean();
  }
  if (!has(task)) return { status: 'ok', sample: null };
  return {
    status: 'ok',
    sample: {
      sections: task.sampleSections.filter(x => x && (x.content || '').trim()),
      bandExplanation: (task.bandExplanation || []).filter(x => x && (x.content || '').trim()),
    },
  };
}

async function getVocabulary(topicId) {
  if (!mongoose.isValidObjectId(topicId)) return null;
  const topic = await Task2Topic.findById(topicId).select('vocabularyList topicName').lean();
  if (!topic) return null;
  return { vocabularyList: topic.vocabularyList || [], topicName: topic.topicName };
}

// Longest answer graded / stored: a conclusion paragraph is ~80 words; this
// leaves plenty of room while keeping a pasted essay out of the AI prompt.
const ANSWER_MAX = 3000;

async function checkAnswer(topicId, questionId, userAnswer, opts = {}) {
  if (!mongoose.isValidObjectId(topicId)) return { status: 'topic_not_found' };
  const topic = await Task2Topic.findById(topicId).lean();
  if (!topic) return { status: 'topic_not_found' };

  questionId = String(questionId);
  const q = (topic.questions || []).find(q => q._id.toString() === questionId || q.questionId === questionId);
  if (!q) return { status: 'question_not_found' };

  const trimmed = String(userAnswer ?? '').slice(0, ANSWER_MAX).trim();
  let result;
  let aiGraded = false;

  // opts.skipAI: set by the /check route's rate limiter once a student hits
  // it — go straight to the keyword fallback below instead of calling
  // Gemini at all, same fallback used when Gemini itself errors out.
  if (!opts.skipAI && AI_GRADED_TYPES.has(q.type) && trimmed.length >= 3) {
    let timer;
    try {
      result = await Promise.race([
        gradeT2Question({
          type: q.type,
          questionText: q.questionText,
          modelAnswer: q.modelAnswer || q.correctAnswer || '',
          userAnswer: trimmed,
          ...(q.type === 'short_writing' ? {
            essayPrompt: topic.prompt,
            asksOpinion: conclusionAsksOpinion(topic)
          } : {})
        }),
        new Promise((_, reject) => {
          const ms = q.type === 'short_writing' ? AI_GRADE_TIMEOUT_CONCL_MS : AI_GRADE_TIMEOUT_MS;
          timer = setTimeout(() => reject(new Error(`AI grading timed out (>${ms}ms)`)), ms);
        })
      ]);
      aiGraded = true;
    } catch (aiErr) {
      console.warn('[Task2/check] AI grading unavailable, keyword fallback:', aiErr.message);
      result = q.type === 'short_writing' ? gradeConclusionLocally(topic, trimmed) : autoGrade(q, trimmed);
    } finally {
      clearTimeout(timer);
    }
  } else {
    result = q.type === 'short_writing' ? gradeConclusionLocally(topic, trimmed) : autoGrade(q, trimmed);
  }

  return {
    status: 'ok',
    isCorrect: result.isCorrect,
    score: result.score,
    feedbackVi: result.feedbackVi,
    modelAnswer: q.modelAnswer || q.correctAnswer || '',
    explanationVi: q.explanationVi || '',
    explanationEn: q.explanationEn || '',
    aiGraded
  };
}

const EXAM_MAX = 50;
const ATTEMPT_MAX = 200; // a topic holds ~40 questions; one session never comes near

async function getExam({ week = 'all', level = 'all', count = 10 }) {
  const topicFilter = { isActive: true };
  if (week !== 'all') {
    const w = parseInt(week, 10);
    if (!Number.isInteger(w)) return { questions: [], total: 0 };
    topicFilter.week = w;
  }

  const topics = await Task2Topic.find(topicFilter).lean();

  let allQ = [];
  topics.forEach(t => {
    let qs = (t.questions || []).filter(q => q.isActive !== false);
    if (level !== 'all') qs = qs.filter(q => q.level === level);
    qs.forEach(q => allQ.push({ ...q, topicId: t._id, topicName: t.topicName, prompt: t.prompt, essayPromptVi: t.promptVi || PROMPT_VI_BY_KEY.get(normPromptKey(t.prompt)) || '', essayType: t.essayType }));
  });

  for (let i = allQ.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allQ[i], allQ[j]] = [allQ[j], allQ[i]];
  }
  // ?count=abc gave slice(0, NaN) = an empty exam; cap like submitExam.
  const n = Math.min(Math.max(parseInt(count, 10) || 10, 1), EXAM_MAX);
  const selected = allQ.slice(0, n);
  // No word-count/letter hints in Thi thử (exam) mode — the mode is meant to
  // simulate the real, hint-free test, matching the intro copy ("Không có
  // gợi ý — giống thi thật").
  const safe = selected.map(q => sanitizeQuestionForClient(q, { includeHints: false }));
  return { questions: safe, total: safe.length };
}

async function submitExam(answers) {
  const results = [];
  let correct = 0;

  // One malformed topicId threw a CastError and lost the whole exam (500); a
  // non-string answer crashed .trim(). Capped at the exam size.
  const list = answers.filter(a => a && typeof a === 'object').slice(0, EXAM_MAX);
  const topicIds = [...new Set(list.map(a => String(a.topicId)).filter(id => mongoose.isValidObjectId(id)))];
  const topics = topicIds.length ? await Task2Topic.find({ _id: { $in: topicIds } }).lean() : [];
  const topicMap = Object.fromEntries(topics.map(t => [t._id.toString(), t]));

  for (const a of list) {
    const questionId = String(a.questionId ?? '');
    const userAnswer = String(a.userAnswer ?? '').slice(0, ANSWER_MAX);
    const topic = topicMap[String(a.topicId)];
    if (!topic) { results.push({ questionId, error: 'topic not found' }); continue; }
    const q = (topic.questions || []).find(q => q._id.toString() === questionId || q.questionId === questionId);
    if (!q) { results.push({ questionId, error: 'question not found' }); continue; }

    // "Tự viết kết bài" is the student's own paragraph — the keyword ratio
    // against Daniel's conclusion can't judge it (same as /check's fallback).
    const check = q.type === 'short_writing'
      ? gradeConclusionLocally(topic, userAnswer.trim())
      : autoGrade(q, userAnswer.trim());
    if (check.isCorrect) correct++;

    results.push({
      questionId,
      questionId2: q.questionId,
      topicName: topic.topicName,
      type: q.type,
      level: q.level,
      questionText: q.questionText,
      userAnswer: userAnswer || '',
      modelAnswer: q.modelAnswer || q.correctAnswer || '',
      isCorrect: check.isCorrect,
      score: check.score,
      explanationVi: q.explanationVi || '',
      feedbackVi: check.feedbackVi
    });
  }

  const total = results.filter(r => !r.error).length;
  return { results, correct, total, score: total > 0 ? Math.round((correct / total) * 100) : 0 };
}

async function saveAttempt(userId, body) {
  const { sessionType, week, topicId, topicName, level, questionsAttempted, totalQuestions, correctCount } = body;

  // Re-grade server-side against the real topic questions instead of
  // trusting client-supplied isCorrect/score/correctCount/totalQuestions —
  // these feed teacher-facing attempt history and progress stats
  // (security audit finding). Deterministic question types are re-checked
  // via autoGrade(), same as submitExam(); AI-graded types (translation/
  // error_correction/short_writing/paraphrase) are not re-run through
  // Gemini here (cost/non-determinism), so their isCorrect/score are
  // coerced to safe types but not independently re-verified — every
  // question is still confirmed to be a real question on the given topic,
  // closing the "claim an inflated correctCount/totalQuestions" vector.
  const topic = topicId && mongoose.isValidObjectId(topicId) ? await Task2Topic.findById(topicId).lean() : null;
  // Index by BOTH keys — the frontend sends q.questionId when present
  // (task2-practice.html's `q.questionId || q._id`), but every seeded
  // question also has a Mongo _id, so a single either/or key silently
  // dropped every submitted answer here (saveAttempt always saw q._id
  // win the ternary, never matching the questionId the client actually
  // sent) — every session's correctCount/totalQuestions saved as 0/0.
  const qMap = {};
  if (topic) {
    for (const q of (topic.questions || [])) {
      if (q._id) qMap[q._id.toString()] = q;
      if (q.questionId) qMap[q.questionId] = q;
    }
  }

  const verified = (Array.isArray(questionsAttempted) ? questionsAttempted : []).slice(0, ATTEMPT_MAX).map(qa => {
    if (!qa || typeof qa !== 'object') return null;
    const q = qMap[String(qa.questionId)];
    if (!q) return null; // not a real question on this topic — drop it
    let isCorrect, score;
    if (AI_GRADED_TYPES.has(q.type)) {
      isCorrect = qa.isCorrect === true;
      score = Number.isFinite(qa.score) ? Math.max(0, Math.min(100, qa.score)) : (isCorrect ? 100 : 0);
    } else {
      const check = autoGrade(q, String(qa.userAnswer ?? '').trim());
      isCorrect = check.isCorrect;
      score = check.score;
    }
    return {
      questionId: String(qa.questionId),
      userAnswer: String(qa.userAnswer ?? '').slice(0, ANSWER_MAX),
      isCorrect,
      score,
      timeSpentSeconds: Number.isFinite(qa.timeSpentSeconds) ? qa.timeSpentSeconds : undefined
    };
  }).filter(Boolean);

  const verifiedTotal = topic ? verified.length : (Number.isFinite(totalQuestions) ? totalQuestions : 0);
  const verifiedCorrect = topic ? verified.filter(v => v.isCorrect).length : (Number.isFinite(correctCount) ? correctCount : 0);
  const score = verifiedTotal > 0 ? Math.round((verifiedCorrect / verifiedTotal) * 100) : 0;

  // No topic = nothing to verify against: keep the session for the streak /
  // history count, but never store unchecked client answers. (An unknown
  // sessionType or a malformed topicId failed validation → 500 before.)
  const attempt = new Task2Attempt({
    userId,
    sessionType: sessionType === 'exam' ? 'exam' : 'practice',
    week: Number.isFinite(Number(week)) ? Number(week) : undefined,
    topicId: topic ? topic._id : undefined,
    topicName: typeof topicName === 'string' ? topicName.slice(0, 200) : (topic ? topic.topicName : undefined),
    level: typeof level === 'string' ? level.slice(0, 30) : undefined,
    questionsAttempted: topic ? verified : [],
    totalQuestions: verifiedTotal, correctCount: verifiedCorrect, scorePercentage: score
  });
  await attempt.save();
  // 🔥 only for a server-graded topic (>=70% +1, >=90% +2).
  if (topic && verifiedTotal > 0) {
    await awardPracticeFlames(userId, `task2:${sessionType}:${topicId}`, drillBonusForAccuracy(verifiedCorrect / verifiedTotal));
  } else {
    await keepStreakAlive(userId);
  }
  return attempt;
}

async function getHistory(userId, limit) {
  return Task2Attempt.find({ userId })
    .sort({ completedAt: -1 })
    .limit(limit)
    .select('topicName week level correctCount totalQuestions scorePercentage completedAt sessionType')
    .lean();
}

// One saved attempt, expanded for the student-facing review: every question
// they answered joined back to the topic's question bank so we can show the
// prompt text, question type, model answer and Vietnamese explanation.
// Task2Attempt.questionsAttempted only stores {questionId, userAnswer,
// isCorrect, score, timeSpentSeconds} — never the question itself — so
// without this join a review could only ever say "3/5 đúng".
// Scoped to {_id, userId} so one student can't read another's attempt.
async function getAttemptDetail(userId, attemptId) {
  if (!mongoose.isValidObjectId(attemptId)) return null;
  const attempt = await Task2Attempt.findOne({ _id: attemptId, userId }).lean();
  if (!attempt) return null;

  const qMap = {};
  if (attempt.topicId) {
    const topic = await Task2Topic.findById(attempt.topicId).lean();
    for (const q of (topic?.questions || [])) {
      if (q._id) qMap[q._id.toString()] = q;
      if (q.questionId) qMap[q.questionId] = q;
    }
  }

  const questions = (attempt.questionsAttempted || []).map((qa, i) => {
    const q = qMap[qa.questionId] || {};
    return {
      index:            i + 1,
      questionId:       qa.questionId,
      type:             q.type || '',
      questionText:     q.questionText || '',
      options:          q.options || [],
      userAnswer:       qa.userAnswer || '',
      isCorrect:        qa.isCorrect === true,
      score:            Number.isFinite(qa.score) ? qa.score : null,
      timeSpentSeconds: Number.isFinite(qa.timeSpentSeconds) ? qa.timeSpentSeconds : null,
      modelAnswer:      q.correctAnswer || q.modelAnswer || '',
      explanationVi:    q.explanationVi || '',
      sentenceStructure: deriveSentenceStructure(q) || ''
    };
  });

  return {
    _id:             attempt._id,
    topicName:       attempt.topicName || '',
    week:            attempt.week || null,
    level:           attempt.level || '',
    sessionType:     attempt.sessionType || 'practice',
    correctCount:    attempt.correctCount || 0,
    totalQuestions:  attempt.totalQuestions || 0,
    scorePercentage: attempt.scorePercentage || 0,
    completedAt:     attempt.completedAt || attempt.createdAt,
    questions
  };
}

async function getProgress(userId) {
  return Task2Attempt.aggregate([
    { $match: { userId } },
    { $group: {
      _id: '$week',
      attempts: { $sum: 1 },
      avgScore: { $avg: '$scorePercentage' },
      lastAttempt: { $max: '$createdAt' }
    } },
    { $sort: { _id: 1 } }
  ]);
}

// This user's practice record for ONE topic — backs the "Viết bài ngay"
// gate on task2-practice.html (needs practised + best score >= 70%). Only
// 'practice' sessions with real questions count; 'exam' (Thi thử) doesn't.
async function getTopicPracticeStats(userId, topicId) {
  if (!mongoose.isValidObjectId(topicId)) {
    return { practiced: false, attempts: 0, bestScore: 0, lastScore: 0, cumulativeScore: 0 };
  }
  // Secondary sort by _id: completedAt defaults to Date.now(), so two
  // attempts created within the same millisecond (routine under fast/CI
  // test timing) tie on completedAt and Mongo's tiebreak order is
  // undefined. _id is monotonically increasing even within a millisecond,
  // so it reliably preserves creation order for "which one was last".
  const rows = await Task2Attempt.find({
    userId, topicId, sessionType: 'practice', totalQuestions: { $gt: 0 }
  }).select('scorePercentage correctCount totalQuestions completedAt').sort({ completedAt: 1, _id: 1 }).lean();

  if (!rows.length) {
    return { practiced: false, attempts: 0, bestScore: 0, lastScore: 0, cumulativeScore: 0 };
  }
  const bestScore = Math.max(...rows.map(r => r.scorePercentage || 0));
  const totCorrect = rows.reduce((s, r) => s + (r.correctCount || 0), 0);
  const totAnswered = rows.reduce((s, r) => s + (r.totalQuestions || 0), 0);
  return {
    practiced: true,
    attempts: rows.length,
    bestScore,
    lastScore: rows[rows.length - 1].scorePercentage || 0,
    cumulativeScore: totAnswered > 0 ? Math.round((totCorrect / totAnswered) * 100) : 0,
  };
}

async function getWrongQuestions(userId, topicId) {
  if (!mongoose.isValidObjectId(topicId)) return [];
  const attempts = await Task2Attempt.find({ userId, topicId }).sort({ createdAt: 1 }).lean();
  if (!attempts.length) return [];

  const latestResult = {};
  for (const attempt of attempts) {
    for (const qa of (attempt.questionsAttempted || [])) {
      if (qa.questionId) latestResult[qa.questionId] = qa.isCorrect;
    }
  }
  return Object.entries(latestResult).filter(([, ok]) => !ok).map(([id]) => id);
}

// How many in-progress topics a student may keep a resumable draft for.
// Was effectively 1 (each save wiped every other topic's draft), which
// silently destroyed progress when a student had >1 Task 2 assignment and
// opened the second. High enough to cover a term's worth of parallel
// homework; old drafts still age out via the 30-day TTL.
const MAX_DRAFTS_PER_USER = 12;

async function saveDraft(userId, body) {
  const { topicId, topicName, week, level, mode, currentIdx, sessionDone, sessionCorrect } = body;
  // A draft is one session (≤ a topic's questions); cap what a client can
  // park in Mongo.
  const questionIds = Array.isArray(body.questionIds) ? body.questionIds.slice(0, ATTEMPT_MAX) : body.questionIds;
  const questionStatus = Array.isArray(body.questionStatus) ? body.questionStatus.slice(0, ATTEMPT_MAX) : body.questionStatus;
  const sessionAttempts = Array.isArray(body.sessionAttempts)
    ? body.sessionAttempts.slice(-ATTEMPT_MAX).map(a => (a && typeof a === 'object' && typeof a.userAnswer === 'string'
      ? { ...a, userAnswer: a.userAnswer.slice(0, ANSWER_MAX) } : a))
    : body.sessionAttempts;
  const prevDraft = await Task2Draft.findOneAndUpdate(
    { userId, topicId },
    { topicId, topicName, week, level, mode, questionIds, currentIdx, sessionAttempts, questionStatus, sessionDone, sessionCorrect, savedAt: new Date() },
    { upsert: true, returnDocument: 'before', projection: { sessionAttempts: 1 } }
  ).lean();
  // Trim to the most-recently-saved N (the one just upserted has the newest
  // savedAt, so it's always kept).
  const stale = await Task2Draft.find({ userId })
    .sort({ savedAt: -1 })
    .skip(MAX_DRAFTS_PER_USER)
    .select('_id')
    .lean();
  if (stale.length) await Task2Draft.deleteMany({ _id: { $in: stale.map(d => d._id) } });
  // The draft being replaced goes first, so answers it held that the new
  // session doesn't (a draft saved before this copy existed) are kept too.
  const prevAttempts = (prevDraft && prevDraft.sessionAttempts) || [];
  await _keepLessonSentences(userId, topicId, [...prevAttempts, ...(sessionAttempts || [])]);
}

// Copies the sentence-building answers of a draft save into the lesson work,
// so they outlive the draft (see Task2LessonWork.sentences). Same rule as
// _lessonSentences: a correct answer is never replaced by a later wrong one.
async function _keepLessonSentences(userId, topicId, sessionAttempts) {
  if (!mongoose.isValidObjectId(topicId) || !Array.isArray(sessionAttempts)) return;
  const incoming = {};
  for (const a of sessionAttempts) {
    if (!a || !WBW_TYPES.has(a.type) || typeof a.questionId !== 'string' || typeof a.userAnswer !== 'string') continue;
    const qid = a.questionId.trim();
    const en = a.userAnswer.trim().slice(0, LESSON_TEXT_MAX);
    if (!qid || !en || qid.length > 64 || /[.$]/.test(qid)) continue;
    const prev = incoming[qid];
    if (prev && prev.isCorrect && !a.isCorrect) continue;
    incoming[qid] = { en, isCorrect: !!a.isCorrect };
  }
  const ids = Object.keys(incoming);
  if (!ids.length) return;
  const saved = await Task2LessonWork.findOne({ userId, topicId }).select('sentences').lean();
  const kept = (saved && saved.sentences) || {};
  const set = {};
  for (const qid of ids) {
    const prev = kept[qid];
    const next = incoming[qid];
    if (prev && prev.isCorrect && !next.isCorrect) continue;
    if (prev && prev.en === next.en && prev.isCorrect === next.isCorrect) continue;
    set[`sentences.${qid}`] = next;
  }
  if (!Object.keys(set).length) return;
  // updatedAt is left alone: the writer compares it with its unsynced local
  // copy of the essay, which a translation must not make look stale.
  const now = new Date();
  await Task2LessonWork.updateOne(
    { userId, topicId },
    { $set: set, $setOnInsert: { createdAt: now, updatedAt: now } },
    { upsert: true, timestamps: false }
  );
}

async function getDraft(userId, topicId) {
  return Task2Draft.findOne({ userId, topicId }).lean();
}

async function deleteDraft(userId, topicId) {
  await Task2Draft.deleteOne({ userId, topicId });
}

async function listDrafts(userId) {
  return Task2Draft.find({ userId })
    .select('topicId topicName week currentIdx questionIds savedAt')
    .lean();
}

// ══════════════════════════════════════════════════════════════════════
//  LESSONS — every topic is one class session ("Buổi"), numbered in
//  (week, orderIndex) order across the whole course.
// ══════════════════════════════════════════════════════════════════════
async function listSessions() {
  return Task2Topic.find({ isActive: true })
    .select('_id week orderIndex topicName topicEmoji essayType')
    .sort({ week: 1, orderIndex: 1 })
    .lean();
}

const LESSON_SECTION_KEYS = ['intro', 'body1', 'body2', 'conclusion'];
const LESSON_TEXT_MAX = 6000;
const LESSON_BRAINSTORM_MAX = 6;

// The student's own English for each sentence-building question of the
// topic (translation / paraphrase / short_writing — the WBW_TYPES drill), so
// the split-screen writer can show "câu bạn đã dịch" beside the essay. Taken
// from saved attempts, then the answers kept from earlier drafts, then the
// unfinished-session draft (newest), keeping a correct answer over a later
// wrong one.
const LEGACY_MIN_RETIRED = 8;
const LEGACY_PASS_PCT = 70; // = T2_TRANSLATE_PASS in frontend/js/task2-practice.js
async function _lessonSentences(userId, topic, kept) {
  const [attempts, draft] = await Promise.all([
    Task2Attempt.find({ userId, topicId: topic._id }).select('questionsAttempted').sort({ completedAt: 1, _id: 1 }).lean(),
    Task2Draft.findOne({ userId, topicId: String(topic._id) }).select('sessionAttempts').lean()
  ]);
  const best = {};
  const take = (qa) => {
    if (!qa || !qa.questionId || typeof qa.userAnswer !== 'string' || !qa.userAnswer.trim()) return;
    const prev = best[qa.questionId];
    if (prev && prev.isCorrect && !qa.isCorrect) return;
    best[qa.questionId] = { en: qa.userAnswer.trim(), isCorrect: !!qa.isCorrect };
  };
  for (const a of attempts) (a.questionsAttempted || []).forEach(take);
  for (const [questionId, s] of Object.entries(kept || {})) take({ questionId, userAnswer: s.en, isCorrect: s.isCorrect });
  if (draft) (draft.sessionAttempts || []).forEach(take);

  const out = [];
  const byModel = new Map();
  const wbw = (topic.questions || []).filter(q => WBW_TYPES.has(q.type));
  // The "Dịch câu KẾT BÀI" translation repeats the short_writing model.
  // Since 2026-11-16 the conclusion is written by the student (Band 7
  // template, AI-graded) and those translations are deactivated
  // (scripts/trimTask2Redundant.js). The conclusion row is always the
  // short_writing one; an answer given earlier on the translation copy —
  // active or not — still counts for it, so nobody's gate flips.
  const conclKeys = new Set(wbw.filter(q => q.type === 'short_writing' && q.isActive !== false)
    .map(q => normSentence(q.correctAnswer || q.modelAnswer || '')).filter(Boolean));
  const rowOf = (q) => {
    const id = q.questionId || String(q._id);
    const mine = best[id] || best[String(q._id)] || null;
    return {
      questionId: id,
      type: q.type,
      questionText: q.questionText,
      model: q.correctAnswer || q.modelAnswer || '',
      en: mine ? mine.en : '',
      isCorrect: mine ? mine.isCorrect : null
    };
  };
  const merge = (into, row) => {
    if (row.en && (!into.en || (row.isCorrect && !into.isCorrect))) { into.en = row.en; into.isCorrect = row.isCorrect; }
  };
  const ordered = wbw.slice().sort((a, b) => (a.type === 'short_writing') - (b.type === 'short_writing') || (a.orderIndex || 0) - (b.orderIndex || 0));
  // Conclusion rows first (so a translation copy can merge into them), then
  // everything else in orderIndex order; the output keeps orderIndex order.
  ordered.filter(q => q.type === 'short_writing' && q.isActive !== false).forEach(q => {
    const row = rowOf(q);
    const key = normSentence(row.model);
    if (key && byModel.has(key)) return merge(byModel.get(key), row);
    if (key) byModel.set(key, row);
    row._order = q.orderIndex || 0;
    out.push(row);
  });
  ordered.filter(q => q.type !== 'short_writing').forEach(q => {
    const row = rowOf(q);
    const key = normSentence(row.model);
    const first = key ? byModel.get(key) : null;
    if (first) return merge(first, row);
    if (q.isActive === false || (key && conclKeys.has(key))) return;
    if (key) byModel.set(key, row);
    row._order = q.orderIndex || 0;
    out.push(row);
  });
  out.sort((a, b) => a._order - b._order || (a.type === 'short_writing') - (b.type === 'short_writing'));
  out.forEach(r => { delete r._order; });

  // A topic whose sentence set was replaced (scripts/seedTask2SampleSentences.js
  // retires the old translations) must not re-lock the writing steps for a
  // student who had already passed it: ≥ LEGACY_PASS_PCT of the retired set
  // correct → legacyPassed. A handful of retired near-duplicates
  // (trimTask2Redundant.js) is not a replaced set, hence the minimum size.
  const retired = wbw.filter(q => q.isActive === false && q.type !== 'short_writing'
    && !conclKeys.has(normSentence(q.correctAnswer || q.modelAnswer || '')));
  const retiredOk = retired.filter(q => { const b = best[q.questionId || String(q._id)] || best[String(q._id)]; return b && b.isCorrect; }).length;
  const legacyPassed = retired.length >= LEGACY_MIN_RETIRED && retiredOk >= Math.ceil(retired.length * LEGACY_PASS_PCT / 100);
  return { sentences: out, legacyPassed };
}

function normSentence(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
}

async function getLessonWork(userId, topicId) {
  if (!mongoose.isValidObjectId(topicId)) return null;
  const topic = await Task2Topic.findById(topicId).select('questions').lean();
  if (!topic) return null;
  const work = await Task2LessonWork.findOne({ userId, topicId }).select('brainstorm sections submittedAt updatedAt sentences').lean();
  const { sentences, legacyPassed } = await _lessonSentences(userId, topic, work && work.sentences);
  if (!work) return { work: null, sentences, legacyPassed };
  const { sentences: _kept, ...rest } = work;
  return { work: rest, sentences, legacyPassed };
}

async function saveLessonWork(userId, topicId, body = {}) {
  if (!mongoose.isValidObjectId(topicId)) return null;
  const exists = await Task2Topic.exists({ _id: topicId });
  if (!exists) return null;
  const set = {};
  if (Array.isArray(body.brainstorm)) {
    set.brainstorm = body.brainstorm.slice(0, LESSON_BRAINSTORM_MAX).map(s => String(s ?? '').slice(0, LESSON_TEXT_MAX));
  }
  if (body.sections && typeof body.sections === 'object') {
    for (const k of LESSON_SECTION_KEYS) {
      if (typeof body.sections[k] === 'string') set[`sections.${k}`] = body.sections[k].slice(0, LESSON_TEXT_MAX);
    }
  }
  if (body.submitted === true) set.submittedAt = new Date();
  const work = await Task2LessonWork.findOneAndUpdate(
    { userId, topicId },
    { $set: set },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ).select('brainstorm sections submittedAt updatedAt').lean();
  return work;
}

// topicIds this user has started / submitted — the lesson list's badges.
async function listLessonProgress(userId) {
  const rows = await Task2LessonWork.find({ userId }).select('topicId sections submittedAt').lean();
  return rows.map(r => {
    const s = r.sections || {};
    return {
      topicId: String(r.topicId),
      written: LESSON_SECTION_KEYS.filter(k => (s[k] || '').trim()).length,
      submitted: !!r.submittedAt
    };
  });
}

// ── Step ① progress (saved vocab terms + best vocab-quiz score) ──────────
// The page sends whatever it knows (one topic after a save/quiz, or every
// topic in this browser's old localStorage on load) and gets back the merged
// record for ALL topics. Merging only ever adds terms / raises the score, so
// two devices can sync in any order without undoing each other.
const VOCAB_SYNC_MAX_ITEMS = 300;
const VOCAB_SYNC_MAX_TERMS = 200;
const VOCAB_TERM_MAX = 200;

async function syncVocabProgress(userId, items) {
  const clean = new Map();
  for (const it of (Array.isArray(items) ? items : []).slice(0, VOCAB_SYNC_MAX_ITEMS)) {
    if (!it || !mongoose.isValidObjectId(it.topicId)) continue;
    const id = String(it.topicId);
    const terms = Array.isArray(it.savedTerms)
      ? it.savedTerms.filter(t => typeof t === 'string' && t.trim()).slice(0, VOCAB_SYNC_MAX_TERMS).map(t => t.slice(0, VOCAB_TERM_MAX))
      : [];
    const quizBest = typeof it.quizBest === 'number' && Number.isFinite(it.quizBest)
      ? Math.max(0, Math.min(100, Math.round(it.quizBest)))
      : null;
    if (!terms.length && quizBest == null) continue;
    const prev = clean.get(id) || { terms: new Set(), quizBest: null };
    terms.forEach(t => prev.terms.add(t));
    if (quizBest != null && (prev.quizBest == null || quizBest > prev.quizBest)) prev.quizBest = quizBest;
    clean.set(id, prev);
  }

  if (clean.size) {
    const real = await Task2Topic.find({ _id: { $in: [...clean.keys()] } }).select('_id').lean();
    const ops = real.map(t => {
      const c = clean.get(String(t._id));
      const update = {};
      if (c.terms.size) update.$addToSet = { savedTerms: { $each: [...c.terms] } };
      if (c.quizBest != null) update.$max = { quizBest: c.quizBest };
      return { updateOne: { filter: { userId, topicId: t._id }, update, upsert: true } };
    });
    if (ops.length) {
      try {
        await Task2VocabProgress.bulkWrite(ops, { ordered: false });
      } catch (err) {
        // Two first-time upserts for the same topic racing on the unique
        // index — the loser just needs to run again as a plain update.
        if (err && err.code === 11000) await Task2VocabProgress.bulkWrite(ops, { ordered: false });
        else throw err;
      }
    }
  }

  const rows = await Task2VocabProgress.find({ userId }).select('topicId savedTerms quizBest').lean();
  // vocabTotal = distinct terms in the topic's list, same count the page
  // caches after opening a topic — lets the topic list show step ① as done
  // on a device that has never opened that topic.
  const topics = rows.length
    ? await Task2Topic.find({ _id: { $in: rows.map(r => r.topicId) } }).select('vocabularyList.term').lean()
    : [];
  const totals = new Map(topics.map(t => [String(t._id), new Set((t.vocabularyList || []).map(v => v.term)).size]));
  return rows.map(r => ({
    topicId: String(r.topicId),
    savedTerms: r.savedTerms || [],
    quizBest: r.quizBest ?? null,
    vocabTotal: totals.has(String(r.topicId)) ? totals.get(String(r.topicId)) : null
  }));
}

module.exports = {
  listTemplates, listTypeGuides, listWeeks, listTopicsForWeek, getTopicQuestions, getVocabulary, getTopicSample,
  ensureTopicEssayLinks, linkAllTopicEssays,
  checkAnswer, getExam, submitExam, saveAttempt, getHistory, getAttemptDetail, getProgress, getWrongQuestions,
  getTopicPracticeStats, saveDraft, getDraft, deleteDraft, listDrafts,
  listSessions, getLessonWork, saveLessonWork, listLessonProgress, syncVocabProgress,
  conclusionAsksOpinion, gradeConclusionLocally,
};
