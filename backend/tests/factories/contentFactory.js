// Test-data builders for content/domain models (Passage, ReadingTest,
// TestAttempt, ListeningSection, ListeningTest, WritingTask1/2, VocabUnit,
// VocabBook, Course, TuitionFee, UpgradeRequest, SpeakingQuestion) — mirrors
// tests/factories/userFactory.js's style so unit tests for the grading/CRUD
// services can build real, saved Mongoose documents instead of hand-rolling
// schema-shaped objects inline. Async, return real saved documents unless
// noted otherwise.
const mongoose = require('mongoose');
const Passage = require('../../models/Passage');
const ReadingTest = require('../../models/ReadingTest');
const TestAttempt = require('../../models/TestAttempt');
const ListeningSection = require('../../models/ListeningSection');
const ListeningTest = require('../../models/ListeningTest');
const WritingTask1 = require('../../models/WritingTask1');
const WritingTask2 = require('../../models/WritingTask2');
const WritingExam = require('../../models/WritingExam');
const WritingAttempt = require('../../models/WritingAttempt');
const ListeningAttempt = require('../../models/ListeningAttempt');
const ReadingPracticeAttempt = require('../../models/ReadingPracticeAttempt');
const SpeakingAttempt = require('../../models/SpeakingAttempt');
const VocabUnit = require('../../models/VocabUnit');
const VocabBook = require('../../models/VocabBook');
const Course = require('../../models/Course');
const TuitionFee = require('../../models/TuitionFee');
const UpgradeRequest = require('../../models/UpgradeRequest');
const SpeakingQuestion = require('../../models/SpeakingQuestion');
const EssentialGrammarLesson = require('../../models/EssentialGrammarLesson');
const Task1Exercise = require('../../models/Task1Exercise');
const Task2Topic = require('../../models/Task2Topic');
const WritingSample = require('../../models/WritingSample');
const WPTopic = require('../../models/WPTopic');
const WPExercise = require('../../models/WPExercise');
const WritingPracticeAttempt = require('../../models/WritingPracticeAttempt');

let counter = 0;
function unique(prefix) {
  counter += 1;
  return `${prefix}${Date.now()}${counter}`;
}

// ── Reading ────────────────────────────────────────────────────────────────
function defaultQuestion(overrides = {}) {
  return {
    questionNumber: 1,
    type: 'sentence-completion',
    questionText: 'The sky is __1__.',
    correctAnswer: 'blue',
    explanation: '',
    ...overrides,
  };
}

async function createPassage(overrides = {}) {
  const passage = await Passage.create({
    title: overrides.title || unique('Passage'),
    category: overrides.category || 'passage1',
    content: overrides.content || 'Some passage content.',
    questionGroups: overrides.questionGroups,
    questions: overrides.questions,
    questionRange: overrides.questionRange || { start: 1, end: 1 },
    isActive: overrides.isActive ?? true,
    isActualTest: overrides.isActualTest ?? false,
    ...overrides.extra,
  });
  return passage;
}

async function createReadingTest(overrides = {}) {
  return ReadingTest.create({
    name: overrides.name || unique('ReadingTest'),
    seriesName: overrides.seriesName || '',
    testNumber: overrides.testNumber ?? 1,
    isActive: overrides.isActive ?? true,
    passageIds: overrides.passageIds || [],
  });
}

async function createTestAttempt(overrides = {}) {
  return TestAttempt.create({
    userId: overrides.userId,
    testId: overrides.testId,
    passagesUsed: overrides.passagesUsed || [],
    status: overrides.status || 'in-progress',
    startTime: overrides.startTime || new Date(),
    ...overrides.extra,
  });
}

// ── Listening ──────────────────────────────────────────────────────────────
function defaultListeningQuestion(overrides = {}) {
  return {
    questionNumber: 1,
    type: 'fill-blank',
    questionText: 'The answer is __1__.',
    correctAnswer: 'sunny',
    ...overrides,
  };
}

async function createListeningSection(overrides = {}) {
  return ListeningSection.create({
    partNumber: overrides.partNumber ?? 1,
    title: overrides.title || unique('Section'),
    description: overrides.description || '',
    questionRange: overrides.questionRange || { start: 1, end: 1 },
    questionGroups: overrides.questionGroups || [
      { groupType: 'plain', questions: [defaultListeningQuestion()] },
    ],
    isActive: overrides.isActive ?? true,
    ...overrides.extra,
  });
}

async function createListeningTest(overrides = {}) {
  return ListeningTest.create({
    name: overrides.name || unique('ListeningTest'),
    testNumber: overrides.testNumber ?? 1,
    seriesName: overrides.seriesName || '',
    audioUrl: overrides.audioUrl || '',
    sections: overrides.sections || [
      {
        partNumber: 1,
        title: 'Part 1',
        questionRange: { start: 1, end: 1 },
        questionGroups: [{ groupType: 'plain', questions: [defaultListeningQuestion()] }],
      },
    ],
    isActive: overrides.isActive ?? true,
  });
}

// ── Writing ────────────────────────────────────────────────────────────────
async function createWritingTask1(overrides = {}) {
  return WritingTask1.create({
    imageUrl: overrides.imageUrl || '',
    instructions: overrides.instructions,
    prompt: overrides.prompt || unique('Task1 prompt'),
    isActive: overrides.isActive ?? true,
    duplicateOf: overrides.duplicateOf ?? null,
    chartType: overrides.chartType ?? '',
  });
}

async function createWritingTask2(overrides = {}) {
  return WritingTask2.create({
    instructions: overrides.instructions,
    prompt: overrides.prompt || unique('Task2 prompt'),
    isActive: overrides.isActive ?? true,
    duplicateOf: overrides.duplicateOf ?? null,
    thumbnailUrl: overrides.thumbnailUrl ?? '',
    vocabularyList: overrides.vocabularyList ?? [],
  });
}

async function createWritingExam(overrides = {}) {
  return WritingExam.create({
    name: overrides.name || unique('WritingExam'),
    duration: overrides.duration ?? 60,
    isActive: overrides.isActive ?? true,
  });
}

// ── Vocab ──────────────────────────────────────────────────────────────────
async function createVocabUnit(overrides = {}) {
  return VocabUnit.create({
    unitNumber: overrides.unitNumber ?? Math.floor(Math.random() * 1_000_000) + 1,
    title: overrides.title || unique('Unit'),
    description: overrides.description || '',
    level: overrides.level || 'B1',
    isActive: overrides.isActive ?? true,
    words: overrides.words || [],
  });
}

async function createVocabBook(overrides = {}) {
  return VocabBook.create({
    userId: overrides.userId,
    name: overrides.name || unique('Book'),
    color: overrides.color || '#3d8bff',
    emoji: overrides.emoji || '📘',
    words: overrides.words || [],
    isDefault: overrides.isDefault ?? false,
    sortOrder: overrides.sortOrder ?? 0,
  });
}

// ── Completed attempts (for ownership/IDOR/history tests) ──────────────────
// Unlike createTestAttempt() above (used by unit tests to build the
// in-progress attempt a submit-flow operates on), these build already-
// completed attempt documents directly — for integration/security tests
// that only need a real, owned row to query for scoping, not to drive the
// grading flow itself.
async function createCompletedTestAttempt(overrides = {}) {
  return TestAttempt.create({
    userId: overrides.userId,
    testId: overrides.testId || new mongoose.Types.ObjectId(),
    passagesUsed: overrides.passagesUsed || [],
    status: overrides.status || 'completed',
    correctCount: overrides.correctCount ?? 10,
    wrongCount: overrides.wrongCount ?? 5,
    skippedCount: overrides.skippedCount ?? 0,
    totalQuestions: overrides.totalQuestions ?? 15,
    bandScore: overrides.bandScore ?? 6.5,
    startTime: overrides.startTime || new Date(),
    endTime: overrides.endTime || new Date(),
    duration: overrides.duration ?? 1000,
    ...overrides.extra,
  });
}

async function createReadingPracticeAttempt(overrides = {}) {
  return ReadingPracticeAttempt.create({
    userId: overrides.userId,
    passageId: overrides.passageId || new mongoose.Types.ObjectId(),
    passageTitle: overrides.passageTitle || 'Sample passage',
    category: overrides.category || 'passage1',
    answers: overrides.answers || [],
    totalQuestions: overrides.totalQuestions ?? 10,
    correctCount: overrides.correctCount ?? 5,
    wrongCount: overrides.wrongCount ?? 5,
    skippedCount: overrides.skippedCount ?? 0,
    submittedAt: overrides.submittedAt || new Date(),
    ...overrides.extra,
  });
}

async function createListeningAttempt(overrides = {}) {
  return ListeningAttempt.create({
    userId: overrides.userId,
    testId: overrides.testId || new mongoose.Types.ObjectId(),
    testName: overrides.testName || 'Listening Test 1',
    answers: overrides.answers || [],
    correctCount: overrides.correctCount ?? 20,
    wrongCount: overrides.wrongCount ?? 10,
    skippedCount: overrides.skippedCount ?? 10,
    totalQuestions: overrides.totalQuestions ?? 40,
    bandScore: overrides.bandScore ?? 6.5,
    submittedAt: overrides.submittedAt || new Date(),
    status: overrides.status || 'completed',
    ...overrides.extra,
  });
}

async function createWritingAttempt(overrides = {}) {
  return WritingAttempt.create({
    userId: overrides.userId,
    submissionType: overrides.submissionType || 'exam',
    examId: overrides.examId,
    examName: overrides.examName || 'Writing Practice',
    status: overrides.status || 'completed',
    submittedAt: overrides.submittedAt || new Date(),
    ...overrides.extra,
  });
}

async function createSpeakingAttempt(overrides = {}) {
  return SpeakingAttempt.create({
    userId: overrides.userId,
    topic: overrides.topic || 'Hobbies',
    part: overrides.part ?? 1,
    question: overrides.question || 'Do you have a hobby?',
    transcript: overrides.transcript || 'Yes, I enjoy reading books.',
    status: overrides.status || 'analyzed',
    ...overrides.extra,
  });
}

// ── Misc ───────────────────────────────────────────────────────────────────
async function createCourse(overrides = {}) {
  return Course.create({
    title: overrides.title || unique('Course'),
    isActive: overrides.isActive ?? true,
    order: overrides.order ?? 0,
    ...overrides.extra,
  });
}

async function createTuitionFee(overrides = {}) {
  return TuitionFee.create({
    studentId: overrides.studentId,
    feeType: overrides.feeType || 'monthly',
    month: overrides.month,
    year: overrides.year,
    courseName: overrides.courseName || '',
    amount: overrides.amount ?? 500000,
    isPaid: overrides.isPaid ?? false,
    studentNotified: overrides.studentNotified ?? false,
    note: overrides.note || '',
    createdBy: overrides.createdBy,
    ...overrides.extra,
  });
}

async function createUpgradeRequest(overrides = {}) {
  return UpgradeRequest.create({
    userId: overrides.userId,
    months: overrides.months ?? 1,
    amount: overrides.amount ?? 90000,
    status: overrides.status || 'pending',
    note: overrides.note || '',
    ...overrides.extra,
  });
}

async function createSpeakingQuestion(overrides = {}) {
  return SpeakingQuestion.create({
    topic: overrides.topic || unique('Topic'),
    part: overrides.part ?? 1,
    group: overrides.group ?? null,
    question: overrides.question || 'Describe your hometown.',
    cueCard: overrides.cueCard || '',
    isActive: overrides.isActive ?? true,
    sampleAnswer: overrides.sampleAnswer ?? '',
    hints: overrides.hints ?? { vocab: [] },
  });
}

// A Part 2 cue card + Part 3 questions on its topic — what a full 3-part
// mock Speaking step needs (mockTestService refuses a hand-picked card
// without Part 3).
async function createCueCardWithPart3(overrides = {}, part3Count = 2) {
  const cue = await createSpeakingQuestion({ ...overrides, part: 2 });
  for (let i = 1; i <= part3Count; i++) {
    await createSpeakingQuestion({ part: 3, topic: cue.topic, question: `${cue.topic} discussion ${i}?` });
  }
  return cue;
}

async function createEssentialGrammarLesson(overrides = {}) {
  return EssentialGrammarLesson.create({
    category:   overrides.category || 'Tenses',
    lessonKey:  overrides.lessonKey || unique('lesson-'),
    title:      overrides.title || unique('Lesson '),
    icon:       overrides.icon || '📘',
    summary:    overrides.summary || '',
    orderIndex: overrides.orderIndex ?? 0,
    isActive:   overrides.isActive ?? true,
    blocks: overrides.blocks || [
      {
        type: 'quiz',
        data: {
          questions: [
            { question: 'She ___ to school every day.', options: ['go', 'goes', 'going', 'went'], answerIndex: 1, explanation: 'Present simple, 3rd person singular.' },
            { question: 'I ___ coffee every morning.', options: ['drink', 'drinks', 'drank', 'drinking'], answerIndex: 0, explanation: 'Present simple.' },
          ],
        },
      },
    ],
  });
}

// ── Task1/Task2/WritingSample/WP (admin content-management routes) ────────
async function createTask1Exercise(overrides = {}) {
  return Task1Exercise.create({
    skillType: overrides.skillType || 'overview',
    module: overrides.module ?? 1,
    level: overrides.level || 'beginner',
    type: overrides.type || 'fill_blank',
    instruction: overrides.instruction || unique('Instruction'),
    questionVi: overrides.questionVi,
    questionEn: overrides.questionEn,
    sentenceWithBlanks: overrides.sentenceWithBlanks,
    orderIndex: overrides.orderIndex ?? 0,
    isActive: overrides.isActive ?? true,
    ...overrides.extra,
  });
}

function defaultTask2Question(overrides = {}) {
  return {
    level: 'beginner',
    type: 'fill_blank',
    questionText: 'Fill in the ___.',
    correctAnswer: 'blank',
    ...overrides,
  };
}

async function createTask2Topic(overrides = {}) {
  return Task2Topic.create({
    week: overrides.week ?? 1,
    block: overrides.block || 'A',
    topicName: overrides.topicName || unique('Topic'),
    essayType: overrides.essayType || 'agree_disagree',
    prompt: overrides.prompt || unique('Prompt'),
    questions: overrides.questions || [],
    orderIndex: overrides.orderIndex ?? 0,
    isActive: overrides.isActive ?? true,
    ...overrides.extra,
  });
}

async function createWritingSample(overrides = {}) {
  return WritingSample.create({
    title: overrides.title || unique('Sample'),
    quarter: overrides.quarter || 'Q1 2025',
    topic: overrides.topic || 'Environment',
    taskType: overrides.taskType || 'task2',
    pdfUrl: overrides.pdfUrl || 'https://res.cloudinary.com/test/sample.pdf',
    isActive: overrides.isActive ?? true,
    ...overrides.extra,
  });
}

async function createWPTopic(overrides = {}) {
  return WPTopic.create({
    key: overrides.key || unique('topic-key-'),
    title: overrides.title || unique('WP Topic'),
    titleVi: overrides.titleVi,
    category: overrides.category || 'general',
    levels: overrides.levels || ['beginner'],
    orderIndex: overrides.orderIndex ?? 0,
    isActive: overrides.isActive ?? true,
    ...overrides.extra,
  });
}

async function createWPExercise(overrides = {}) {
  return WPExercise.create({
    topicKey: overrides.topicKey || 'general',
    level: overrides.level || 'beginner',
    type: overrides.type || 'translation',
    question: overrides.question || unique('Question'),
    sampleAnswer: overrides.sampleAnswer || 'Sample answer.',
    orderIndex: overrides.orderIndex ?? 0,
    isActive: overrides.isActive ?? true,
    ...overrides.extra,
  });
}

async function createWritingPracticeAttempt(overrides = {}) {
  return WritingPracticeAttempt.create({
    studentId: overrides.studentId,
    level: overrides.level || 'beginner',
    topic: overrides.topic || 'general',
    types: overrides.types || ['translation'],
    totalItems: overrides.totalItems ?? 5,
    correctItems: overrides.correctItems ?? 3,
    xpEarned: overrides.xpEarned ?? 10,
    ...overrides.extra,
  });
}

module.exports = {
  unique,
  defaultQuestion, defaultListeningQuestion, defaultTask2Question,
  createPassage, createReadingTest, createTestAttempt,
  createListeningSection, createListeningTest,
  createWritingTask1, createWritingTask2, createWritingExam,
  createVocabUnit, createVocabBook,
  createCourse, createTuitionFee, createUpgradeRequest, createSpeakingQuestion, createCueCardWithPart3,
  createCompletedTestAttempt, createReadingPracticeAttempt,
  createListeningAttempt, createWritingAttempt, createSpeakingAttempt,
  createEssentialGrammarLesson,
  createTask1Exercise, createTask2Topic, createWritingSample,
  createWPTopic, createWPExercise, createWritingPracticeAttempt,
};
