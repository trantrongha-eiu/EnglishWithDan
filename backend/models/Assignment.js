const mongoose = require('mongoose');

// One resource line inside an assignment. Its own `_id` is the stable key
// that AssignmentProgress.items reference — so editing an assignment's
// resource list never loses a student's completion of the untouched ones.
//
//  - internal: references EXISTING site content by (resourceType, resourceId)
//    — never a copy. Completion is derived from the student's real attempt
//    history (services/resourceCompletionService.js). `label` is a name
//    snapshot for display only.
//  - external: a link the student opens; they tick it done manually.
//  - image: teacher-uploaded image(s) (Cloudinary); ticked done manually.
//  - vocab_goal: "học `wordCount` từ trong 1 sổ từ vựng cá nhân" — a quota,
//    not a specific resource (every student's books differ). Auto-tracked
//    from graded vocab-book practice (services/vocabGoalService.js); sticky
//    once reached (persisted as an auto item on AssignmentProgress).
//  - vocab_list: "Bộ từ của lớp" — the teacher's own word list (words[],
//    title = list name). The student's "Bắt đầu" copies the words they don't
//    have yet into their "📚 Từ của lớp" book; done = every word practised
//    since the assignment was given (in any of their books), >= 70% right.
//    Same sticky auto item as vocab_goal (services/vocabGoalService.js).
const vocabListWordSchema = new mongoose.Schema({
  word:     { type: String, required: true, trim: true },
  meaning:  { type: String, default: '' },
  example:  { type: String, default: '' },
  phonetic: { type: String, default: '' },
}, { _id: false });

const assignmentResourceSchema = new mongoose.Schema({
  kind: { type: String, enum: ['internal', 'external', 'image', 'vocab_goal', 'vocab_list'], required: true },

  // vocab_goal
  wordCount: { type: Number, min: 1, max: 300 },
  // 1..5 = must be done in that default book ("Sổ N"); null = any book the
  // student has (Sổ 1–5, own books, "Từ của lớp") — best book wins.
  bookSlot:  { type: Number, min: 1, max: 5, default: null },

  // vocab_list (name in `title`)
  words:     { type: [vocabListWordSchema], default: undefined },

  // internal
  resourceType: {
    type: String,
    enum: [
      'reading_test', 'listening_test', 'reading_practice', 'listening_practice',
      'listening_gapfill', 'dictation', 'dictation_drill', 'writing_exam', 'task2', 'speaking',
      'grammar', 'vocabulary_lesson', 'mock_test', 'task1_lesson',
      'task1_practice', 'task2_practice',
      // WT1-stack sibling courses — see
      // services/resourceCompletionService.js REGISTRY.
      'task2_course_lesson', 'writing_course_lesson', 'speaking_course_lesson', 'mindset_course_lesson',
      'speaking_full_mock',
      // "opened = done" (models/ContentView.js) + Task 2 Templates /
      // writing practice (score-based, custom check).
      'shadowing', 'listening_tip', 'reading_tip', 'writing_tip', 'speaking_tip',
      'vocab_unit', 'task2_template', 'writing_practice', 'task1_skill',
      'task1_grammar', 'task1_grammar_set2',
      // Speaking Part 2 · 7 câu chuyện gốc (services/speakingPart2Service.js).
      'speaking_part2',
      // A whole Part 1 topic / Part 2 card + its Part 3, done in one run.
      'speaking_topic',
      // 🎤 the separate Speaking part of a Mindset midterm / final test —
      // resourceId = the exam's WT1Lesson, resourceCode = its lesson code.
      'mindset_exam_speaking',
    ],
  },
  resourceId: { type: mongoose.Schema.Types.ObjectId }, // null only for mock_test / speaking_full_mock
  label:      { type: String, default: '' },            // name snapshot at assign time
  // Deep-link key snapshot for types whose student-facing URL isn't keyed by
  // resourceId — task1_lesson links by WT1Lesson.code (re-seeding-safe id),
  // not the Mongo _id stored above. '' for every other type (see
  // resourceCompletionService.deepLinkKeyFor).
  resourceCode: { type: String, default: '' },
  // reading_test / listening_test only: the passages (1–3) or sections (1–4)
  // the teacher assigned, e.g. [1, 2, 4]. Absent = the whole test. The
  // student link opens the test with exactly these parts (?parts=1,2,4) and
  // only an attempt covering all of them counts (resourceCompletionService).
  parts: { type: [Number], default: undefined },
  // reading_test / listening_test / reading_practice / listening_practice
  // only: the mode the teacher requires — 'practice' (Luyện tập) or
  // 'simulation' (Test Simulation / thi thật). Absent = the student picks.
  // The student link opens straight in that mode (?exam=<mode>&lock=1) and
  // only an attempt made in that mode counts (resourceCompletionService).
  examMode: { type: String, enum: ['practice', 'simulation'], default: undefined },

  // mock_test only — the ONE bundle the whole class takes, fixed when the
  // teacher assigns it (a "random" skill is drawn once, server-side, at that
  // moment — never per student). Starting the mock from this homework item
  // creates a MockTestAttempt with exactly these tests (see
  // mockTestService.startMockTest's `assigned` option). Legacy mock_test
  // items saved before this existed have no bundle: each student still gets
  // a random one and any completed run counts.
  mockBundle: {
    type: new mongoose.Schema({
      listeningTestId:    { type: mongoose.Schema.Types.ObjectId, ref: 'ListeningTest', required: true },
      readingTestId:      { type: mongoose.Schema.Types.ObjectId, ref: 'ReadingTest', required: true },
      writingExamId:      { type: mongoose.Schema.Types.ObjectId, ref: 'WritingExam', required: true },
      speakingQuestionId: { type: mongoose.Schema.Types.ObjectId, ref: 'SpeakingQuestion', required: true },
      listeningTestName:  { type: String, default: '' }, // snapshots, teacher display only
      readingTestName:    { type: String, default: '' },
      writingExamName:    { type: String, default: '' },
      speakingTopic:      { type: String, default: '' },
      speakingCueCard:    { type: String, default: '' },
      // Only these Listening sections / Reading passages (absent = whole test).
      listeningParts:     { type: [Number], default: undefined },
      readingParts:       { type: [Number], default: undefined },
    }, { _id: false }),
    default: undefined,
  },

  // mock_test only — "Điểm yêu cầu" (overall band, 0–9 in .5 steps) the
  // teacher sets for the class mock: a run below it means "chép phạt". Shown
  // to students before they start + flagged in the teacher's progress table.
  // Display/flag only — it never changes whether the item counts as done.
  requiredBand: { type: Number, min: 0, max: 9, default: undefined },

  // external
  url:         { type: String, default: '' },
  title:       { type: String, default: '' },
  description: { type: String, default: '' },

  // image
  images:      [{ url: String, publicId: String, width: Number, height: Number }],
  instruction: { type: String, default: '' },
});

const AssignmentSchema = new mongoose.Schema({
  classId:     { type: mongoose.Schema.Types.ObjectId, ref: 'ClassGroup', required: true },
  teacherId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

  title:       { type: String, required: true, trim: true, maxlength: 200 },
  instruction: { type: String, default: '', trim: true, maxlength: 4000 },
  deadline:    { type: Date, default: null }, // null = no deadline
  // "🧪 Bài thi" — exams are never homework-locked (assignmentService
  // .isExamAssignment). null = automatic (has a Writing exam / mock item).
  isExam:      { type: Boolean, default: null },

  resources:   { type: [assignmentResourceSchema], default: [] },

  // Assignment-level lifecycle — NEVER auto-deleted. An overdue assignment
  // stays visible; only a teacher archiving it hides it from students.
  status:      { type: String, enum: ['active', 'archived'], default: 'active' },

  // "Bắt làm": students who joined the class AFTER this was given (normally
  // not theirs to do — assignmentService.assignedBeforeEnrollment) but whom
  // the teacher made owe it anyway, from the admin progress table.
  requiredStudentIds: { type: [mongoose.Schema.Types.ObjectId], default: undefined },

  // The deadline value the deadline-passed sweep last snapshotted (cron
  // assignmentSweep.runDeadlineSnapshot) — lets it flag every student still
  // incomplete right after the deadline, before anyone can make it up unseen.
  missSnapshotFor: { type: Date, default: null },

  // One id per opening of the admin "Tạo bài tập" form: a create retried
  // after a slow / lost response (or a double click) returns the assignment
  // already made instead of giving the class — and every student's inbox —
  // a second copy.
  clientKey:   { type: String, default: undefined },
}, { timestamps: true });

AssignmentSchema.index({ classId: 1, status: 1, createdAt: -1 });
AssignmentSchema.index(
  { classId: 1, clientKey: 1 },
  { unique: true, partialFilterExpression: { clientKey: { $type: 'string' } } },
);
AssignmentSchema.index({ teacherId: 1 });

// Permanent per-class record, no automated backup on this Atlas tier.
AssignmentSchema.plugin(require('../utils/guardAgainstMassDelete'));

module.exports = mongoose.model('Assignment', AssignmentSchema);
