const mongoose = require('mongoose');
const { Schema } = mongoose;

// WT1 course lesson ("Buổi 2 … Buổi 11", "TEST"). The unit a student
// opens; holds 5–8 WT1Exercise blocks (referenced the other way, by
// WT1Exercise.lessonCode). Refs its module by `moduleCode`.
// `gate` = the condition to unlock the next lesson.
const WT1LessonSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, index: true },
    moduleCode: { type: String, required: true, index: true },
    order: Number,
    title: String,
    titleEn: String,
    durationMinutes: Number,
    // Where the lesson is printed in the Student's Book (Writing + Speaking
    // books; scripts/writingBooks|speakingBooks/build.js) — also on theory
    // cards, bookModels and practiceLinks.
    page: Number,
    pageEnd: Number,
    objectives: [String],
    keyLanguage: [String],
    // Theory cards shown above the exercises, one per grammar structure
    // (e.g. Task 2 Module 3's 12 band-raising structures). Text may use
    // **bold** to highlight the target structure.
    theory: [{
      _id: false,
      title: String,
      titleEn: String,
      formula: [String],
      // "📖 Nghĩa & cách dùng" — one row per connector / pattern of the
      // structure (Task 2 Buổi 5–10): w = word, vi = meaning, use = how to
      // use it, ex / exVi = example + translation.
      words: [{ _id: false, w: String, vi: String, use: String, ex: String, exVi: String }],
      usage: [String],
      examples: [{ _id: false, en: String, vi: String }],
      notes: [String],
      // Cards copied from the printed book (scripts/bookTheory/buildBookTheory.js)
      // keep the book's order as blocks instead of formula/usage/examples/notes:
      // h (sub-heading) · p (lines) · box (tone + title + lines) · table (rows)
      // · img (url + caption). src:'book' marks them for re-runs.
      src: String,
      page: Number,
      pageEnd: Number,
      blocks: [{
        _id: false,
        k: { type: String, enum: ['h', 'p', 'box', 'table', 'img'] },
        t: String,
        tone: String,
        lines: [String],
        rows: [[String]],
        url: String,
        caption: String,
      }],
    }],
    // Speaking courses: the Student's Book's MODEL ANSWER, UPGRADE
    // (Band 5 → 6 → 7) and SAMPLE boxes for this lesson, word for word —
    // written by scripts/speakingBooks/build.js. `lines` keep the book's **bold**.
    bookModels: [{
      _id: false,
      kind: { type: String, enum: ['model', 'upgrade', 'sample'] },
      title: String,
      question: String,
      page: Number,
      pageEnd: Number,
      lines: [String],
    }],
    // Mindset courses: the lesson's vocabulary, which the student saves into
    // one of their 5 fixed books ("Sổ 1".."Sổ 5", VocabBook.defaultSlot) —
    // one click on the lesson page, or the copy-paste list for "Nhập hàng loạt".
    vocabSave: {
      _id: false,
      slot: { type: Number, min: 1, max: 5 },
      title: String,
      words: [{ _id: false, word: String, meaning: String, example: String }],
    },
    // Buttons out to the site's own practice pages — a Reading passage /
    // Listening section seeded for this course (opened in the normal
    // reading.html / listening.html UI) or an Essential Grammar lesson.
    // seedCourse.js resolves `ref` (Passage/ListeningSection.courseRef) to `url`.
    // kind 'writing' (Writing books): a FULL ESSAY of the lesson, written on the
    // site's own Đề lẻ screen (/app/writing?taskType=&taskId=), never in the course.
    practiceLinks: [{
      _id: false,
      kind: { type: String, enum: ['reading', 'listening', 'grammar', 'link', 'writing'] },
      taskType: Number, // 1 | 2
      question: String, // the prompt, shown on the card
      questionVi: String, // its translation, as printed in the book
      page: Number,
      pageEnd: Number,
      plan: [String], // the book's plan / timing for this essay (**bold**)
      minutes: Number,
      stage: String, // part of the lesson: P in class · H homework · T test
      group: String, // "choose ONE question": links of a group count as one
      title: String,
      note: String,
      url: String,
      // Reading/Listening links: how many of the lesson's exercises come
      // before this one in the book (the lesson page interleaves them).
      step: Number,
    }],
    // Mindset: images cut from the book (pictures the lesson talks about).
    images: [{ _id: false, url: String, caption: String }],
    isTest: { type: Boolean, default: false },
    // Mindset midterm / final test (scripts/mindset/buildMindset.js buildExam):
    // { kind: 'midterm'|'final', units: [from, to], minutes, parts: [{ key,
    // title, icon, minutes, intro }], audio: [{ key, title, url, maxPlays,
    // transcript }] } — taken in one timed sitting on /app/mindset-exam
    // (courseExamService). Transcripts are only sent after submitting.
    exam: { type: Schema.Types.Mixed, default: undefined },
    totalPoints: Number,
    exerciseCount: Number,
    // Điều kiện mở buổi kế tiếp
    gate: {
      requireObjectiveCompletion: { type: Boolean, default: true },
      minObjectiveScorePercent: { type: Number, default: 70 },
      minWritingSubmissions: { type: Number, default: 1 },
    },
    published: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('WT1Lesson', WT1LessonSchema);
