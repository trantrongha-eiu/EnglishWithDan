const mongoose = require('mongoose');
const { Schema } = mongoose;

// WT1 course exercise — the block a student clicks to do, with its own
// score + progress. `type` selects a frontend component + a grading path;
// `autoGrade:true` grades in JS on the server, `autoGrade:false` calls the
// AI (geminiService) using `rubric`. `code`-keyed for idempotent re-seed.
// See docs/EXERCISE_SYSTEMS.md and README_SEED.md for the full contract.
const EXERCISE_TYPES = [
  'mcq',
  'gap_fill',
  'error_correction',
  'sentence_transform',
  'word_form',
  'categorize',
  'matching',
  'ordering',
  'sentence_writing',
  'paragraph_writing',
  'full_task1',
  // Speaking course (courseCode IELTS-SPEAKING): student records a spoken
  // answer, the transcript is graded by speakingService.gradeSpeaking
  // (fluency / vocabulary / grammar / pronunciation bands) — NOT an
  // objective type, NOT one of the writing AI types. See
  // wt1.controller.submitSpeaking + routes/wt1.js '/submit-speaking'.
  'speaking_response',
];

// Item = câu hỏi con (chỉ dùng cho các dạng chấm tự động). Dùng chung cho
// mọi type — các trường không liên quan để trống. strict:false để không
// phải sửa schema khi thêm type mới.
const ItemSchema = new Schema(
  {
    id: String,
    prompt: String,

    // mcq
    options: [{ id: String, text: String }],
    answer: Schema.Types.Mixed, // string | string[] (ordering)

    // gap_fill: mỗi phần tử ứng với một marker "____" trong prompt
    blanks: [{ accept: [String] }],

    // error_correction / word_form
    errorSpan: String,
    accept: [String],

    // sentence_transform
    cue: String,
    starter: String,
    sampleAnswers: [String],

    // categorize
    text: String,
    category: String,

    // matching
    left: String,
    right: String,

    // ordering
    tokens: [String],

    explanation: String,

    // speaking_response: this question's own model answer (paragraphs split
    // by blank lines, **bold** allowed), a Vietnamese "why it works" note,
    // and where it came from — 'book' (Student's Book, verbatim),
    // 'book-adapted' or 'new'.
    sampleAnswer: String,
    sampleNote: String,
    sampleSource: String,
  },
  { _id: false, strict: false }
);

const RubricSchema = new Schema(
  {
    minWords: Number,
    maxWords: Number,
    targetStructures: [String],
    targetVocab: [String],
    mustUse: Number,
    bandFocus: [String],
    scoring: [{ criterion: String, points: Number }],
    checklist: [String],
    sampleAnswer: String,
    commonErrors: [String],
  },
  { _id: false }
);

const WT1ExerciseSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    lessonCode: { type: String, required: true, index: true },
    order: { type: Number, default: 0 },
    // printed page(s) in the Student's Book (Writing books)
    page: Number,
    pageEnd: Number,

    type: { type: String, enum: EXERCISE_TYPES, required: true },
    title: String,
    titleEn: String,
    instruction: String,

    source: { type: String, enum: ['original', 'added'], default: 'original' },
    skillTags: [String],
    difficulty: { type: Number, min: 1, max: 3, default: 1 },
    estimatedMinutes: Number,
    points: { type: Number, default: 0 },
    autoGrade: { type: Boolean, default: true },
    // sentence_transform only: the student types each sentence freely into a
    // textarea (no word-by-word copy drill; the model answer is never sent
    // before checking). Items with `free: true` are the student's OWN
    // sentence ("Make a sentence with so that"), graded by AI on use of
    // `cue`, grammar and sense, never against the sample. Needs
    // autoGrade:false. Item `useAny` = phrases one of which must appear,
    // the offline check when AI grading is unavailable.
    freeWrite: { type: Boolean, default: false },
    timerMinutes: Number,

    // Mindset midterm / final tests (lesson.exam): which part of the timed
    // test this exercise belongs to (listening | reading | language |
    // writing) and, for listening, which recording (lesson.exam.audio[].key).
    // Exam exercises are graded only through the exam page's submit
    // (courseExamService), never by /wt1/check — that would leak the key.
    examPart: String,
    examAudio: String,
    // gap_fill / word_form: compare exactly (case, spacing and punctuation
    // aside) instead of fuzzyEqual's 1-typo tolerance — tests where "move"
    // for "moved" or a misspelt name must be wrong.
    exactMatch: { type: Boolean, default: undefined },

    // speaking_response only — which IELTS Speaking part this drills (1/2/3,
    // passed to speakingService.gradeSpeaking) and how many seconds of prep
    // the UI gives before recording (Part 2 cue cards = 60).
    speakingPart: { type: Number, enum: [1, 2, 3] },
    speakingPrepSeconds: Number,

    // true = còn thiếu ảnh biểu đồ, chưa nên publish
    needsAsset: { type: Boolean, default: false },

    stimulus: {
      // 'passage' (Mindset): a reading text — `text`, paragraphs split by a
      // blank line, **bold** allowed; `imageUrl` optional above it.
      kind: { type: String, enum: ['table', 'image', 'text', 'passage', null], default: null },
      text: String,
      caption: String,
      headers: [String],
      rows: [[String]],
      imageUrl: String,
      note: String,
      // 'passage' with several texts (an exercise about two articles):
      // the others, shown as tabs next to `text` on the course page.
      more: { type: [{ _id: false, text: String, caption: String }], default: undefined },
    },

    wordBank: [String],
    categories: [{ id: String, label: String }],
    responseSlots: Number, // số ô textarea cho bài viết nhiều câu

    items: [ItemSchema],
    rubric: RubricSchema,

    published: { type: Boolean, default: true },
  },
  { timestamps: true }
);

WT1ExerciseSchema.index({ lessonCode: 1, order: 1 });

module.exports = mongoose.model('WT1Exercise', WT1ExerciseSchema);
module.exports.EXERCISE_TYPES = EXERCISE_TYPES;
