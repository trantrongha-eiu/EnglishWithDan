// Integration tests for the homework/assignments feature
// (routes/classAssignments.js + routes/assignment.js). Focus: per-teacher
// authorization, student scoping (can't reach another class's homework),
// internal-resource auto-completion from real attempt history, manual ticks
// for external/image items, deadline/overdue, and the homework warning.
const request = require('supertest');
const app = require('../../app');
const { createStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const { createReadingTest, createListeningSection, createListeningTest, createWritingTask1, createWritingTask2, createWritingExam, createSpeakingQuestion, createSpeakingAttempt } = require('../factories/contentFactory');
const { createClassGroup, enrollStudent, createAssignment, seedInternalCompletion } = require('../factories/classFactory');
const Assignment = require('../../models/Assignment');
const rcs = require('../../services/resourceCompletionService');
const AssignmentProgress = require('../../models/AssignmentProgress');
const ClassEnrollment = require('../../models/ClassEnrollment');
const WT1Lesson = require('../../models/WT1Lesson');
const WT1Module = require('../../models/WT1Module');
const WT1Progress = require('../../models/WT1Progress');
const WT1Exercise = require('../../models/WT1Exercise');
const Task2Topic = require('../../models/Task2Topic');
const Task2Attempt = require('../../models/Task2Attempt');
const Task2LessonWork = require('../../models/Task2LessonWork');
const WritingAttempt = require('../../models/WritingAttempt');
const TestAttempt = require('../../models/TestAttempt');
const GapFillAttempt = require('../../models/GapFillAttempt');
const classAttendanceService = require('../../services/classAttendanceService');
const assignmentService = require('../../services/assignmentService');
const speakingPart2Service = require('../../services/speakingPart2Service');
const VocabularyLesson = require('../../models/VocabularyLesson');

// Backdate a document's createdAt. Mongoose's timestamps plugin marks
// createdAt immutable, so every Mongoose-level write (findByIdAndUpdate,
// updateOne, even with { timestamps: false }) silently strips it from the
// update before it reaches Mongo — confirmed empirically (updateOne comes
// back { acknowledged: false }, i.e. a no-op). Only the native driver
// (Model.collection, bypassing Mongoose casting entirely) actually writes it.
async function setCreatedAt(Model, id, date) {
  await Model.collection.updateOne({ _id: id }, { $set: { createdAt: date } });
}

async function createWT1Lesson(overrides = {}) {
  const code = overrides.code || `L${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  const moduleCode = overrides.moduleCode || 'M1';
  // task1_lesson's catalog is scoped to the IELTS-W-T1 course, resolved via
  // WT1Module.courseCode (WT1Lesson has none of its own) — so a bare lesson
  // with no parent module is now invisible to the picker. Ensure one exists.
  await WT1Module.updateOne(
    { code: moduleCode },
    { $setOnInsert: { code: moduleCode, courseCode: overrides.courseCode || 'IELTS-W-T1', order: 1, title: 'Test module' } },
    { upsert: true },
  );
  return WT1Lesson.create({
    code, moduleCode, order: 1,
    title: overrides.title || 'Buổi 1 — Giới thiệu', published: true, ...overrides, code,
  });
}

const authH = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const past = (d) => new Date(Date.now() - d * 864e5).toISOString();

async function makeClassWith(teacher, students = []) {
  const cls = await createClassGroup({ teacher });
  const enrs = [];
  for (const s of students) enrs.push(await enrollStudent(cls, s));
  return { cls, enrs };
}

describe('auth gate', () => {
  test('401 no token / 403 student on teacher routes', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    expect((await request(app).get(`/api/classes/${cls._id}/assignments`)).status).toBe(401);
    const s = await createStudent();
    expect((await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(s))).status).toBe(403);
  });
});

describe('per-teacher scoping', () => {
  test("teacher A cannot list/create/read assignments in teacher B's class", async () => {
    const a = await createTeacher();
    const b = await createTeacher();
    const { cls: clsB } = await makeClassWith(b);
    const asg = await createAssignment(clsB);

    expect((await request(app).get(`/api/classes/${clsB._id}/assignments`).set(authH(a))).status).toBe(403);
    expect((await request(app).post(`/api/classes/${clsB._id}/assignments`).set(authH(a)).send({ title: 'x', resources: [{ kind: 'external', url: 'https://x.com' }] })).status).toBe(403);
    expect((await request(app).get(`/api/classes/${clsB._id}/assignments/${asg._id}`).set(authH(a))).status).toBe(403);
  });

  test('admin can read any class assignments', async () => {
    const b = await createTeacher();
    const admin = await createAdmin();
    const { cls } = await makeClassWith(b);
    await createAssignment(cls);
    expect((await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(admin))).status).toBe(200);
  });
});

describe('create assignment', () => {
  test('mixed internal + external + image resources; bogus internal id → 400', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const rt = await createReadingTest();

    const ok = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Homework Week 1',
      instruction: 'Làm hết trước Chủ nhật',
      deadline: new Date(Date.now() + 5 * 864e5).toISOString(),
      resources: [
        { kind: 'internal', resourceType: 'reading_test', resourceId: String(rt._id) },
        { kind: 'external', url: 'https://bbc.co.uk/learningenglish', title: 'BBC' },
        { kind: 'image', images: [{ url: 'https://res.cloudinary.com/x/img.jpg', publicId: 'x' }], title: 'Task 2 prompt' },
      ],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.assignment.resources).toHaveLength(3);
    expect(ok.body.assignment.resources[0].label).toBe(rt.name);

    const bad = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Bad', resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: '5f'.padEnd(24, '0') }],
    });
    expect(bad.status).toBe(400);
  });

  test('creating an assignment messages every enrolled student', async () => {
    const t = await createTeacher();
    const s1 = await createStudent();
    const s2 = await createStudent();
    const { cls } = await makeClassWith(t, [s1, s2]);
    await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'HW', resources: [{ kind: 'external', url: 'https://x.com', title: 'x' }],
    });
    const inbox = await request(app).get('/api/user/messages').set(authH(s1));
    expect(inbox.body.messages.some((m) => m.subject.includes('Bài tập mới'))).toBe(true);
  });
});

describe('listening items bring their gap-fill along', () => {
  const gf = (extra = {}) => ({ gapFillPublished: true, gapFillTemplate: 'x [[1]]', gapFillAnswers: ['y'], ...extra });
  const types = (a) => a.resources.map((r) => `${r.resourceType}:${r.resourceId}`);
  const post = (t, cls, resources) => request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({ title: 'HW', resources });
  const part = (partNumber, title, transcript = '') => ({
    partNumber, title, transcript, questionRange: { start: partNumber, end: partNumber },
    questionGroups: [{ groupType: 'plain', questions: [{ questionNumber: partNumber, type: 'fill-blank', questionText: 'q', correctAnswer: 'a' }] }],
  });

  test('a single section with a published gap-fill gets it right after; no gap-fill / unpublished → nothing added', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const withGf = await createListeningSection({ extra: gf() });
    const draft = await createListeningSection({ extra: gf({ gapFillPublished: false }) });
    const res = await post(t, cls, [
      { kind: 'internal', resourceType: 'listening_practice', resourceId: String(withGf._id) },
      { kind: 'internal', resourceType: 'listening_practice', resourceId: String(draft._id) },
    ]);
    expect(res.status).toBe(201);
    expect(types(res.body.assignment)).toEqual([
      `listening_practice:${withGf._id}`, `listening_gapfill:${withGf._id}`, `listening_practice:${draft._id}`,
    ]);
  });

  test('a full test gets one gap-fill per matched part, in part order (title match, else transcript match)', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const tx = 'Good morning, welcome to the city museum tour. Today we will look at the old harbour.';
    const p1 = await createListeningSection({ partNumber: 1, title: 'Hotel Booking – Form', extra: gf() });
    const p2 = await createListeningSection({ partNumber: 2, title: 'Totally different title', extra: gf({ transcript: tx }) });
    await createListeningSection({ partNumber: 3, title: 'Unpublished part', extra: gf({ gapFillPublished: false }) });
    const test = await createListeningTest({ sections: [
      part(2, 'Museum Tour', tx), part(1, 'Hotel booking - form'), part(3, 'Unpublished part'), part(4, 'No match anywhere'),
    ] });
    const res = await post(t, cls, [{ kind: 'internal', resourceType: 'listening_test', resourceId: String(test._id) }]);
    expect(res.status).toBe(201);
    expect(types(res.body.assignment)).toEqual([
      `listening_test:${test._id}`, `listening_gapfill:${p1._id}`, `listening_gapfill:${p2._id}`,
    ]);
  });

  test('a gap-fill the teacher already picked is not duplicated', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const sec = await createListeningSection({ extra: gf() });
    const res = await post(t, cls, [
      { kind: 'internal', resourceType: 'listening_gapfill', resourceId: String(sec._id) },
      { kind: 'internal', resourceType: 'listening_practice', resourceId: String(sec._id) },
    ]);
    expect(types(res.body.assignment)).toEqual([`listening_gapfill:${sec._id}`, `listening_practice:${sec._id}`]);
  });

  test('on an edit, a gap-fill the teacher removed is not re-added; a newly added section still brings its own', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const a = await createListeningSection({ extra: gf() });
    const b = await createListeningSection({ extra: gf() });
    const created = await post(t, cls, [{ kind: 'internal', resourceType: 'listening_practice', resourceId: String(a._id) }]);
    expect(created.body.assignment.resources).toHaveLength(2);
    const res = await request(app).put(`/api/classes/${cls._id}/assignments/${created.body.assignment._id}`).set(authH(t)).send({ resources: [
      { kind: 'internal', resourceType: 'listening_practice', resourceId: String(a._id) },
      { kind: 'internal', resourceType: 'listening_practice', resourceId: String(b._id) },
    ] });
    expect(res.status).toBe(200);
    expect(types(res.body.assignment)).toEqual([
      `listening_practice:${a._id}`, `listening_practice:${b._id}`, `listening_gapfill:${b._id}`,
    ]);
    expect(String(res.body.assignment.resources[0]._id)).toBe(String(created.body.assignment.resources[0]._id));
  });

  test('gapfill-companions lists each picked item\'s gap-fills (honouring test parts), so the editor can show them on pick', async () => {
    const t = await createTeacher();
    const withGf = await createListeningSection({ title: 'Linwood', extra: gf() });
    const none = await createListeningSection({});
    const p1 = await createListeningSection({ partNumber: 1, title: 'Hotel Booking', extra: gf() });
    const p2 = await createListeningSection({ partNumber: 2, title: 'Museum Tour', extra: gf() });
    const test = await createListeningTest({ sections: [part(1, 'Hotel Booking'), part(2, 'Museum Tour')] });
    const res = await request(app).post('/api/classes/resources/gapfill-companions').set(authH(t)).send({ items: [
      { resourceType: 'listening_practice', resourceId: String(withGf._id) },
      { resourceType: 'listening_practice', resourceId: String(none._id) },
      { resourceType: 'listening_test', resourceId: String(test._id) },
      { resourceType: 'listening_test', resourceId: String(test._id), parts: [2] },
      { resourceType: 'reading_practice', resourceId: String(withGf._id) },
    ] });
    expect(res.status).toBe(200);
    const g = (doc, label) => ({ _id: String(doc._id), label, resourceType: 'listening_gapfill' });
    expect(res.body.results).toEqual([
      [g(withGf, 'Linwood')],
      [],
      [g(p1, 'Hotel Booking'), g(p2, 'Museum Tour')],
      [g(p2, 'Museum Tour')],
      [],
    ]);
  });

  test('gapFillHandled: the editor already chose the gap-fills — a removed one is not re-added on save', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const sec = await createListeningSection({ extra: gf() });
    const res = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'HW', gapFillHandled: true,
      resources: [{ kind: 'internal', resourceType: 'listening_practice', resourceId: String(sec._id) }],
    });
    expect(res.status).toBe(201);
    expect(types(res.body.assignment)).toEqual([`listening_practice:${sec._id}`]);
  });
});

describe('a Part 2 story brings its vocab lesson along', () => {
  const types = (a) => a.resources.map((r) => `${r.resourceType}:${r.resourceId}`);
  const story = (code) => speakingPart2Service.STORY_ROWS.find((r) => r.code === code);
  const lesson = (code, t, extra = {}) => VocabularyLesson.create({
    title: speakingPart2Service.STORY_VOCAB_LESSON[code], published: true, createdBy: t._id,
    words: [{ word: 'approachable', meaning: 'dễ gần' }], ...extra,
  });

  test('Mrs Hoa (people) → Describing People, right after it; no published lesson → nothing added', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const people = await lesson('people', t);
    await lesson('places', t, { published: false });
    const res = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({ title: 'HW', resources: [
      { kind: 'internal', resourceType: 'speaking_part2', resourceId: String(story('people')._id) },
      { kind: 'internal', resourceType: 'speaking_part2', resourceId: String(story('places')._id) },
    ] });
    expect(res.status).toBe(201);
    expect(types(res.body.assignment)).toEqual([
      `speaking_part2:${story('people')._id}`, `vocabulary_lesson:${people._id}`, `speaking_part2:${story('places')._id}`,
    ]);
    expect(res.body.assignment.resources[1].label).toBe('IELTS Speaking – Describing People');
  });

  test('a vocab lesson already picked is not duplicated', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const places = await lesson('places', t);
    const res = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({ title: 'HW', resources: [
      { kind: 'internal', resourceType: 'vocabulary_lesson', resourceId: String(places._id) },
      { kind: 'internal', resourceType: 'speaking_part2', resourceId: String(story('places')._id) },
    ] });
    expect(types(res.body.assignment)).toEqual([`vocabulary_lesson:${places._id}`, `speaking_part2:${story('places')._id}`]);
  });

  test('gapfill-companions returns the vocab lesson of each story so the editor shows it on pick', async () => {
    const t = await createTeacher();
    const media = await lesson('media', t);
    const res = await request(app).post('/api/classes/resources/gapfill-companions').set(authH(t)).send({ items: [
      { resourceType: 'speaking_part2', resourceId: String(story('media')._id) },
      { resourceType: 'speaking_part2', resourceId: String(story('nature')._id) },
    ] });
    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      [{ _id: String(media._id), label: 'IELTS Speaking – Culture, Media & Stories', resourceType: 'vocabulary_lesson' }],
      [],
    ]);
  });
});

describe('cross-assignment completion (shared resource, different createdAt cutoffs)', () => {
  test('a later, lower-but-still-passing attempt completes a newer assignment even when an earlier attempt scored higher', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const res = [{ kind: 'internal', resourceType: 'reading_test', resourceId: String(rt._id) }];

    // Two assignments re-use the SAME resource — getStudentAssignments
    // batches the completion check for a student's assignments behind one
    // shared `checkCompleted` call (using the earliest assignment's
    // createdAt as `since`), then re-derives each assignment's own
    // completed/overdue status by comparing against ITS OWN createdAt.
    const a1 = await createAssignment(cls, { resources: res });
    await setCreatedAt(Assignment, a1._id, new Date(Date.now() - 10 * 864e5));
    const a2 = await createAssignment(cls, { resources: res });
    await setCreatedAt(Assignment, a2._id, new Date(Date.now() - 5 * 864e5));

    // Attempt 1: high score (95%) but BEFORE a2 existed.
    const attempt1 = await TestAttempt.create({ userId: s._id, testId: rt._id, status: 'completed', endTime: new Date(), correctCount: 19, totalQuestions: 20 });
    await setCreatedAt(TestAttempt, attempt1._id, new Date(Date.now() - 8 * 864e5));
    // Attempt 2: lower score (70%, still a pass) but AFTER a2 was created.
    const attempt2 = await TestAttempt.create({ userId: s._id, testId: rt._id, status: 'completed', endTime: new Date(), correctCount: 14, totalQuestions: 20 });
    await setCreatedAt(TestAttempt, attempt2._id, new Date(Date.now() - 1 * 864e5));

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    const row2 = mine.body.assignments.find((a) => a._id === String(a2._id));
    // Bug (fixed): the shared completion map used to collapse to the single
    // BEST-SCORING attempt (attempt1, 95%) regardless of when it happened,
    // so a2 (created after attempt1 but before attempt2) read attempt1's
    // date, failed the "completed since a2.createdAt" check, and showed as
    // incomplete/overdue despite attempt2 genuinely passing afterwards.
    expect(row2.status).toBe('completed');
    expect(row2.done).toBe(1);
  });
});

describe('assignment progress table de-dupes removed-then-re-added enrollments', () => {
  test('a student with an old removed enrollment + a new active one appears once, as the active enrollment', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t);
    // AssignmentProgress/completion are keyed by studentId, not enrollmentId
    // (so progress survives a remove + re-add) — getAssignmentProgressTable
    // used to list every ClassEnrollment for the class with no removedAt
    // filter, so this student rendered as two rows with identical data.
    await enrollStudent(cls, s, { removedAt: new Date(Date.now() - 5 * 864e5) });
    const activeEnr = await enrollStudent(cls, s);
    const asg = await createAssignment(cls);

    const res = await request(app).get(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(t));
    expect(res.status).toBe(200);
    const rowsForStudent = res.body.rows.filter((r) => String(r.studentId) === String(s._id));
    expect(rowsForStudent).toHaveLength(1);
    expect(String(rowsForStudent[0].enrollmentId)).toBe(String(activeEnr._id));
    expect(rowsForStudent[0].removed).toBe(false);
  });
});

describe('student scoping', () => {
  test('student sees only their own classes\' assignments; cannot read another class\'s by id', async () => {
    const t = await createTeacher();
    const inClass = await createStudent();
    const outsider = await createStudent();
    const { cls } = await makeClassWith(t, [inClass]);
    const asg = await createAssignment(cls);

    const mine = await request(app).get('/api/assignments/mine').set(authH(inClass));
    expect(mine.body.assignments.map((a) => a._id)).toContain(String(asg._id));

    const notMine = await request(app).get('/api/assignments/mine').set(authH(outsider));
    expect(notMine.body.assignments).toHaveLength(0);
    expect(notMine.body.hasClasses).toBe(false);

    expect((await request(app).get(`/api/assignments/${asg._id}`).set(authH(outsider))).status).toBe(403);
  });

  test('no enrollment → empty; class with no assignment → empty list', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    await makeClassWith(t, [s]); // enrolled, but no assignments
    const res = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(res.body.assignments).toHaveLength(0);
    expect(res.body.hasClasses).toBe(true);
  });
});

describe('completion tracking', () => {
  test('internal resource auto-completes from real attempt history', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const sec = await createListeningSection();
    const asg = await createAssignment(cls, {
      resources: [
        { kind: 'internal', resourceType: 'reading_test', resourceId: rt._id },
        { kind: 'internal', resourceType: 'listening_practice', resourceId: sec._id },
      ],
    });

    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0);
    expect(row.status).toBe('not_started');

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(1);
    expect(row.status).toBe('in_progress');
    expect(row.resources.find((r) => r.resourceType === 'reading_test').completed).toBe(true);

    await seedInternalCompletion('listening_practice', { studentId: s._id, resourceId: sec._id });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.status).toBe('completed');
  });

  test('a completion done BEFORE the assignment was created does not count; a later one does', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();

    // student did this test a week ago
    const old = await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    await old.constructor.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 7 * 864e5) } });

    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });

    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0); // the old attempt predates the assignment

    // now they do it again, after the assignment
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(1);
    expect(row.status).toBe('completed');
  });

  test('teacher list shows completedStudents for an internal-only assignment nobody ticked', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });

    let list = await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(t));
    expect(list.body.assignments.find((a) => a._id === String(asg._id)).completedStudents).toBe(0);

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    list = await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(t));
    expect(list.body.assignments.find((a) => a._id === String(asg._id)).completedStudents).toBe(1);
  });

  // 2026-12-18: the page loads ?counts=0 first, then .../counts — same numbers
  test('?counts=0 lists without counts; /assignments/counts gives X/Y per assignment', async () => {
    const t = await createTeacher();
    const s1 = await createStudent();
    const s2 = await createStudent();
    const { cls } = await makeClassWith(t, [s1, s2]);
    const rt = await createReadingTest();
    const a1 = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });
    const a2 = await createAssignment(cls, { resources: [{ kind: 'external', url: 'https://x.com', title: 'x' }] });
    await seedInternalCompletion('reading_test', { studentId: s1._id, resourceId: rt._id });

    const bare = await request(app).get(`/api/classes/${cls._id}/assignments?counts=0`).set(authH(t));
    expect(bare.status).toBe(200);
    expect(bare.body.assignments).toHaveLength(2);
    expect(bare.body.assignments.every((a) => a.completedStudents === undefined)).toBe(true);

    const res = await request(app).get(`/api/classes/${cls._id}/assignments/counts`).set(authH(t));
    expect(res.status).toBe(200);
    expect(res.body.counts[String(a1._id)]).toEqual({ completedStudents: 1, assignedStudents: 2 });
    expect(res.body.counts[String(a2._id)]).toEqual({ completedStudents: 0, assignedStudents: 2 });

    const other = await createTeacher();
    expect((await request(app).get(`/api/classes/${cls._id}/assignments/counts`).set(authH(other))).status).toBe(403);
  });

  test('a quiz-style internal resource only counts once the student clears 70% — a low score stays not-done', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id, correctCount: 2, totalQuestions: 10 }); // 20%
    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0);
    expect(row.resources[0].completed).toBe(false);

    // A later, stronger retry clears the 70% bar.
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id, correctCount: 8, totalQuestions: 10 }); // 80%
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(1);
    expect(row.resources[0].completed).toBe(true);
  });

  test('full Reading test: 50% is enough (Reading/Listening bar), 49% is not', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });
    const row = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id, correctCount: 49, totalQuestions: 100 });
    expect((await row()).resources[0].completed).toBe(false);
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id, correctCount: 20, totalQuestions: 40 });
    expect((await row()).resources[0].completed).toBe(true);
  });

  test('bài đọc/nghe lẻ: 50% is enough', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const sec = await createListeningSection();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'listening_practice', resourceId: sec._id }] });

    await seedInternalCompletion('listening_practice', { studentId: s._id, resourceId: sec._id, correctCount: 49, totalQuestions: 100 });
    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources[0].completed).toBe(false);

    await seedInternalCompletion('listening_practice', { studentId: s._id, resourceId: sec._id, correctCount: 5, totalQuestions: 10 });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources[0].completed).toBe(true);
  });

  test('listening_gapfill: only published gap-fills are pickable; done at >=18 correct blanks (all of them if fewer)', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const answers30 = Array.from({ length: 30 }, (_, i) => `w${i}`);
    const sec = await createListeningSection({ title: 'GF Published', extra: { gapFillPublished: true, gapFillTemplate: 'x', gapFillAnswers: answers30 } });
    const small = await createListeningSection({ title: 'GF Small', extra: { gapFillPublished: true, gapFillTemplate: 'x', gapFillAnswers: answers30.slice(0, 10) } });
    const draft = await createListeningSection({ title: 'GF Draft', extra: { gapFillPublished: false, gapFillAnswers: answers30 } });

    const cat = await request(app).get('/api/classes/resources/catalog?type=listening_gapfill').set(authH(t));
    expect(cat.status).toBe(200);
    const ids = cat.body.items.map((i) => String(i._id));
    expect(ids).toContain(String(sec._id));
    expect(ids).not.toContain(String(draft._id));
    expect(cat.body.items.find((i) => String(i._id) === String(sec._id)).meta).toContain('30 chỗ trống');

    const asg = await createAssignment(cls, { resources: [
      { kind: 'internal', resourceType: 'listening_gapfill', resourceId: sec._id },
      { kind: 'internal', resourceType: 'listening_gapfill', resourceId: small._id },
    ] });
    const res = (row, id) => row.resources.find((r) => String(r.resourceId) === String(id));

    await GapFillAttempt.create({ userId: s._id, sectionId: sec._id, totalBlanks: 30, correctCount: 17 });
    await GapFillAttempt.create({ userId: s._id, sectionId: small._id, totalBlanks: 10, correctCount: 9 });
    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(res(row, sec._id).completed).toBe(false);
    expect(res(row, small._id).completed).toBe(false);

    await GapFillAttempt.create({ userId: s._id, sectionId: sec._id, totalBlanks: 30, correctCount: 18 });
    await GapFillAttempt.create({ userId: s._id, sectionId: small._id, totalBlanks: 10, correctCount: 10 });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(res(row, sec._id).completed).toBe(true);
    expect(res(row, small._id).completed).toBe(true);
    expect(row.status).toBe('completed');
  });

  test('the BEST of several attempts counts, even if the most recent retry scored lower', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id, correctCount: 9, totalQuestions: 10 }); // 90% — passes
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id, correctCount: 1, totalQuestions: 10 }); // 10% — a later, weaker retry
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    const row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources[0].completed).toBe(true);
  });

  test('task1_lesson: shows up in the resource catalog, tracks completion via WT1Progress (not resourceId), and snapshots a working deep link', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const lesson = await createWT1Lesson({ code: 'BUOI-DL-1', title: 'Buổi 1 — Giới thiệu Task 1' });

    // Shows up in the teacher's resource picker.
    const catalog = await request(app).get('/api/classes/resources/catalog?type=task1_lesson').set(authH(t));
    expect(catalog.body.items.some((i) => i._id === String(lesson._id) && i.label === lesson.title)).toBe(true);

    // Created through the real endpoint (not the createAssignment factory,
    // which writes straight to Mongo) so buildResources's deepLinkKeyFor
    // snapshot actually runs, same as a teacher assigning it for real.
    const created = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Task 1 homework', resources: [{ kind: 'internal', resourceType: 'task1_lesson', resourceId: String(lesson._id) }],
    });
    const asgId = created.body.assignment._id;
    const fresh = await Assignment.findById(asgId).lean();
    // resourceCode was snapshotted from WT1Lesson.code at assign time — the
    // student deep link needs the code, not the Mongo _id (see
    // resourceCompletionService.deepLinkKeyFor).
    expect(fresh.resources[0].resourceCode).toBe('BUOI-DL-1');

    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asgId));
    expect(row.done).toBe(0);
    expect(row.resources[0].resourceCode).toBe('BUOI-DL-1');

    // WT1Progress is keyed by lessonCode, never resourceId/lessonId — this is
    // what proves the _id -> code resolution in checkCompleted actually works.
    await WT1Progress.create({ userId: s._id, courseCode: 'IELTS-W-T1', lessonCode: 'BUOI-DL-1', completedAt: new Date() });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asgId));
    expect(row.done).toBe(1);
    expect(row.status).toBe('completed');
  });

  test('course lesson finished BEFORE it was assigned still counts (WT1Progress.completedAt is stamped once and never moves)', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const lesson = await createWT1Lesson({ code: 'BUOI-EARLY', title: 'Buổi làm trước' });
    await WT1Progress.create({ userId: s._id, courseCode: 'IELTS-W-T1', lessonCode: 'BUOI-EARLY', completedAt: past(5) });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task1_lesson', resourceId: lesson._id }] });
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.find((a) => a._id === String(asg._id)).status).toBe('completed');
  });

  test('course lesson with quiz exercises: every exercise done is not enough — they must average ≥70%', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const lesson = await createWT1Lesson({ code: 'BUOI-70', title: 'Buổi có quiz' });
    await WT1Exercise.create({ code: 'BUOI-70-E1', lessonCode: 'BUOI-70', type: 'mcq', title: 'Quiz', published: true });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task1_lesson', resourceId: lesson._id }] });
    const status = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id)).status;

    await WT1Progress.create({ userId: s._id, courseCode: 'IELTS-W-T1', lessonCode: 'BUOI-70', completedAt: new Date(), objectiveScorePercent: 69 });
    expect(await status()).not.toBe('completed');
    await WT1Progress.updateOne({ userId: s._id, lessonCode: 'BUOI-70' }, { $set: { objectiveScorePercent: 70 } });
    expect(await status()).toBe('completed');
  });

  test('course lesson given BEFORE the ≥70% rule went live keeps the old rule (every exercise done)', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls, enrs } = await makeClassWith(t, [s]);
    // the student joined before the old homework was given — the factory's
    // "30 days ago" stops being earlier than the fixed rule date after 2026-12-10
    await ClassEnrollment.updateOne({ _id: enrs[0]._id }, { $set: { enrolledAt: new Date(rcs.COURSE_SCORE_RULE_FROM.getTime() - 7 * 864e5) } });
    const lesson = await createWT1Lesson({ code: 'BUOI-OLD', title: 'Buổi giao trước' });
    await WT1Exercise.create({ code: 'BUOI-OLD-E1', lessonCode: 'BUOI-OLD', type: 'mcq', title: 'Quiz', published: true });
    const oldAsg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task1_lesson', resourceId: lesson._id }] });
    await setCreatedAt(Assignment, oldAsg._id, new Date(rcs.COURSE_SCORE_RULE_FROM.getTime() - 864e5));
    const newAsg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task1_lesson', resourceId: lesson._id }] });
    await WT1Progress.create({ userId: s._id, courseCode: 'IELTS-W-T1', lessonCode: 'BUOI-OLD', completedAt: new Date(), objectiveScorePercent: 40 });

    const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments;
    expect(mine.find((a) => a._id === String(oldAsg._id)).status).toBe('completed');
    expect(mine.find((a) => a._id === String(newAsg._id)).status).not.toBe('completed');
    // the teacher's table applies the same old-rule grace
    const table = await request(app).get(`/api/classes/${cls._id}/assignments/${oldAsg._id}`).set(authH(t));
    expect(table.body.rows[0].completed).toBe(1);
  });

  test('a ticked internal item stays ticked once seen — even if the attempt that earned it is gone', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    let row = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources[0].completed).toBe(true);

    await TestAttempt.deleteMany({ userId: s._id }); // e.g. aged out / a stricter rule
    row = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources[0].completed).toBe(true);
    expect(row.status).toBe('completed');
  });

  test('WT1-stack sibling courses: task2_course_lesson / speaking_course_lesson are course-scoped and never leak into task1_lesson', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);

    const t1 = await createWT1Lesson({ code: 'T1-A', title: 'T1 Buổi 1', moduleCode: 'MOD-T1', courseCode: 'IELTS-W-T1' });
    const t2 = await createWT1Lesson({ code: 'T2-A', title: 'T2 Buổi 1', moduleCode: 'MOD-T2', courseCode: 'IELTS-W-T2' });
    const spk = await createWT1Lesson({ code: 'SPK-A', title: 'SPK Buổi 1', moduleCode: 'MOD-SPK', courseCode: 'SPEAKING-1' });

    const ids = (r) => r.body.items.map((i) => i._id);
    const cat1 = await request(app).get('/api/classes/resources/catalog?type=task1_lesson').set(authH(t));
    const cat2 = await request(app).get('/api/classes/resources/catalog?type=task2_course_lesson').set(authH(t));
    const catS = await request(app).get('/api/classes/resources/catalog?type=speaking_course_lesson').set(authH(t));
    // The reported bug: a Speaking "Buổi" showing up under Writing Task 1.
    expect(ids(cat1)).toContain(String(t1._id));
    expect(ids(cat1)).not.toContain(String(t2._id));
    expect(ids(cat1)).not.toContain(String(spk._id));
    expect(ids(cat2)).toEqual([String(t2._id)]);
    expect(ids(catS)).toEqual([String(spk._id)]);

    // Completion for a sibling course still flows through WT1Progress (by
    // lessonCode) exactly like task1_lesson.
    const created = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Speaking course hw', resources: [{ kind: 'internal', resourceType: 'speaking_course_lesson', resourceId: String(spk._id) }],
    });
    const asgId = created.body.assignment._id;
    expect((await Assignment.findById(asgId).lean()).resources[0].resourceCode).toBe('SPK-A');
    await WT1Progress.create({ userId: s._id, courseCode: 'SPEAKING-1', lessonCode: 'SPK-A', completedAt: new Date() });
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.find((a) => a._id === String(asgId)).status).toBe('completed');
  });

  test('task2 (weekly topic): week snapshotted into resourceCode so the homework link can jump straight to the topic', async () => {
    const t = await createTeacher();
    const topic = await Task2Topic.create({
      week: 4, block: 'agree_disagree', topicName: 'Remote Work as the Future',
      essayType: 'agree_disagree', prompt: 'Working from home will become the norm. Do you agree?',
      isActive: true, questions: [],
    });

    const { cls } = await makeClassWith(t);
    const created = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Task 2 quiz hw', resources: [{ kind: 'internal', resourceType: 'task2', resourceId: String(topic._id) }],
    });
    expect(created.status).toBe(201);
    // task2-practice.html needs BOTH ?week & ?topicId — without the week it
    // just dumps the student on the week picker (reported bug).
    expect((await Assignment.findById(created.body.assignment._id).lean()).resources[0].resourceCode).toBe('4');
  });

  test('topic moved to another week / renamed after assigning: student + teacher see the CURRENT week and name', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const topic = await Task2Topic.create({
      week: 3, block: 'agree_disagree', topicName: 'Old Name', essayType: 'agree_disagree',
      prompt: 'Prompt.', isActive: true, questions: [],
    });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task2', resourceId: topic._id, label: 'Old Name', resourceCode: '3' }] });
    await Task2Topic.updateOne({ _id: topic._id }, { week: 9, topicName: 'New Name' });

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    const item = mine.body.assignments.find((a) => a._id === String(asg._id)).resources[0];
    expect(item.resourceCode).toBe('9');
    expect(item.label).toBe('New Name');

    const detail = await request(app).get(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(t));
    expect(detail.body.assignment.resources[0].resourceCode).toBe('9');
    expect(detail.body.assignment.resources[0].label).toBe('New Name');
  });

  test('task2 (weekly topic): passing the sentence quiz alone never ticks it — only the handed-in essay (>= 250 words) does', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const prompt = 'Working from home will become the norm. Do you agree or disagree?';
    const wt2 = await createWritingTask2({ prompt });
    const topic = await Task2Topic.create({
      week: 4, block: 'agree_disagree', topicName: 'Remote Work', essayType: 'agree_disagree',
      prompt, isActive: true, writingTask2Id: wt2._id,
      questions: Array.from({ length: 10 }, (_, i) => ({
        level: 'beginner', type: 'fill_blank', questionText: `Q${i}`, correctAnswer: `a${i}`,
      })),
    });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task2', resourceId: topic._id }] });
    const itemOf = async () => (await request(app).get('/api/assignments/mine').set(authH(s)))
      .body.assignments.find((a) => a._id === String(asg._id));

    // A full quiz run at 100% — clears both the score and coverage bars, but
    // the essay hasn't been written yet.
    await Task2Attempt.create({ userId: s._id, sessionType: 'practice', week: 4, topicId: topic._id, correctCount: 10, totalQuestions: 10, scorePercentage: 100 });
    let a = await itemOf();
    expect(a.done).toBe(0);
    expect(a.status).not.toBe('completed');

    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task2Id: wt2._id, task2Answer: 'y', wordCount2: 260 });
    a = await itemOf();
    expect(a.status).toBe('completed');
  });

  test('task2 (weekly topic): submitting the topic essay (>= 250 words) completes it, even with the topic link wiped', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const prompt = 'Some people believe it is better to be unemployed than to have a job they do not enjoy.';
    const wt2 = await createWritingTask2({ prompt });
    const topic = await Task2Topic.create({
      week: 12, block: 'agree_disagree', topicName: 'Unenjoyable Employment', essayType: 'agree_disagree',
      prompt, isActive: true, writingTask2Id: wt2._id,
      questions: Array.from({ length: 24 }, (_, i) => ({
        level: 'beginner', type: 'translation', questionText: `Q${i}`, correctAnswer: `a${i}`,
      })),
    });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task2', resourceId: topic._id }] });
    const statusOf = async () => (await request(app).get('/api/assignments/mine').set(authH(s)))
      .body.assignments.find((a) => a._id === String(asg._id)).status;

    // The lesson's "Dịch câu" step: 15 of 24 at 100% — under the coverage bar.
    await Task2Attempt.create({ userId: s._id, sessionType: 'practice', week: 12, topicId: topic._id, correctCount: 15, totalQuestions: 15, scorePercentage: 100 });
    // Too-short essay on the topic's prompt doesn't count either.
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task2Id: wt2._id, task2Answer: 'y', wordCount2: 200 });
    expect(await statusOf()).not.toBe('completed');

    // seedTask2Exercises' replaceOne wipes the link — the essay is still
    // matched to the topic by its prompt.
    await Task2Topic.updateOne({ _id: topic._id }, { $set: { writingTask2Id: null } });
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task2Id: wt2._id, task2Answer: 'y', wordCount2: 271 });
    expect(await statusOf()).toBe('completed');
  });

  test('task2 (weekly topic): the lesson hand-in ("Nộp bài chấm AI") counts even if writing.html was never submitted', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const topic = await Task2Topic.create({
      week: 2, block: 'agree_disagree', topicName: 'Social Media', essayType: 'agree_disagree',
      prompt: 'Social media does more harm than good.', isActive: true,
      questions: [{ level: 'beginner', type: 'translation', questionText: 'Q', correctAnswer: 'a' }],
    });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'task2', resourceId: topic._id }] });
    const statusOf = async () => (await request(app).get('/api/assignments/mine').set(authH(s)))
      .body.assignments.find((a) => a._id === String(asg._id)).status;
    const words = (n) => Array.from({ length: n }, () => 'word').join(' ');

    // Saved but not handed in, then handed in short — neither counts.
    await Task2LessonWork.create({ userId: s._id, topicId: topic._id, sections: { intro: words(60), body1: words(60), body2: words(60), conclusion: words(60) } });
    expect(await statusOf()).not.toBe('completed');
    await Task2LessonWork.updateOne({ userId: s._id, topicId: topic._id }, { $set: { submittedAt: new Date() } });
    expect(await statusOf()).not.toBe('completed');

    await Task2LessonWork.updateOne({ userId: s._id, topicId: topic._id }, { $set: { 'sections.conclusion': words(70) } });
    expect(await statusOf()).toBe('completed');
  });

  test('task1_practice / task2_practice: standalone "Chọn đề" prompts show up, and searching by prompt text works', async () => {
    const t = await createTeacher();
    const wt1 = await createWritingTask1({ prompt: 'The chart below shows electricity generation by fuel source.' });
    const wt2 = await createWritingTask2({ prompt: 'Some people think governments should ban advertising to children.' });

    // Search matches the `prompt` text — WritingTask1/2 have no name/title field.
    const search1 = await request(app).get('/api/classes/resources/catalog?type=task1_practice&search=electricity').set(authH(t));
    expect(search1.body.items.some((i) => i._id === String(wt1._id))).toBe(true);
    const search2 = await request(app).get('/api/classes/resources/catalog?type=task2_practice&search=advertising').set(authH(t));
    expect(search2.body.items.some((i) => i._id === String(wt2._id))).toBe(true);
  });

  test('writing_exam / task1_practice / task2_practice: no score gate (AI band), but a submission only counts once it meets the real minimum word count', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const wt1 = await createWritingTask1();
    const wt2 = await createWritingTask2();

    const asg = await createAssignment(cls, {
      resources: [
        { kind: 'internal', resourceType: 'task1_practice', resourceId: wt1._id },
        { kind: 'internal', resourceType: 'task2_practice', resourceId: wt2._id },
      ],
    });

    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0);

    // Submitted, but under the 150/250-word minimum — a low-scoring quiz
    // attempt would still count for a band-graded skill, but a too-short
    // essay must not, or "must meet the real minimum" would be a no-op.
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task1Id: wt1._id, task1Answer: 'x'.repeat(50), wordCount1: 80 });
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task2Id: wt2._id, task2Answer: 'y'.repeat(50), wordCount2: 200 });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0);
    expect(row.resources.find((r) => r.resourceType === 'task1_practice').completed).toBe(false);
    expect(row.resources.find((r) => r.resourceType === 'task2_practice').completed).toBe(false);

    // A later attempt that actually clears 150/250 words counts, even though
    // an earlier (still on record) attempt didn't.
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task1Id: wt1._id, task1Answer: 'x'.repeat(160), wordCount1: 160 });
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task2Id: wt2._id, task2Answer: 'y'.repeat(260), wordCount2: 260 });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.status).toBe('completed');
  });

  test('task1_practice / task2_practice: a submission on a twin copy of the assigned prompt counts', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    // Same chart entered twice under different wording, linked by duplicateOf.
    const assigned1 = await createWritingTask1({ prompt: 'The chart shows the time spent by students on different types of websites' });
    const twin1 = await createWritingTask1({ prompt: 'The charts below illustrate the percentage of time that male and female students spend on websites.', duplicateOf: assigned1._id, isActive: false });
    // Same essay question entered twice, differing only in spacing/punctuation.
    const assigned2 = await createWritingTask2({ prompt: 'Many adults living in major cities struggle to get enough exercise. Why?' });
    const twin2 = await createWritingTask2({ prompt: 'Many adults living in major cities struggle to get enough  exercise - why ?' });
    const unrelated = await createWritingTask1({ prompt: 'The diagram shows how milk is produced.' });

    const asg = await createAssignment(cls, {
      resources: [
        { kind: 'internal', resourceType: 'task1_practice', resourceId: assigned1._id },
        { kind: 'internal', resourceType: 'task2_practice', resourceId: assigned2._id },
      ],
    });

    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task1Id: unrelated._id, task1Answer: 'x', wordCount1: 170 });
    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0);

    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task1Id: twin1._id, task1Answer: 'x', wordCount1: 170 });
    await WritingAttempt.create({ userId: s._id, submissionType: 'practice', task2Id: twin2._id, task2Answer: 'y', wordCount2: 260 });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.status).toBe('completed');
  });

  test('writing_exam requires BOTH task word counts to meet their minimum, not just one', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const exam = await createWritingExam();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'writing_exam', resourceId: exam._id }] });

    // Task 1 clears 150, but Task 2 falls short of 250 — must not count yet.
    await WritingAttempt.create({ userId: s._id, examId: exam._id, examName: exam.name, wordCount1: 160, wordCount2: 100 });
    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    let row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.done).toBe(0);

    await WritingAttempt.create({ userId: s._id, examId: exam._id, examName: exam.name, wordCount1: 160, wordCount2: 260 });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.status).toBe('completed');
  });

  test('speaking counts a real spoken answer whatever the band; empty / band-0 / still-pending attempts do not', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const q = await createSpeakingQuestion({ part: 1, topic: 'Hobbies', question: 'Do you have a hobby?' });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'speaking', resourceId: q._id }] });
    const answer = 'I really enjoy reading books in my free time because it helps me relax and learn new things every day';
    const done = async () => {
      const mine = await request(app).get('/api/assignments/mine').set(authH(s));
      return mine.body.assignments.find((a) => a._id === String(asg._id)).done;
    };

    // Grader scored 0 (silence / no usable speech) — not a real answer.
    await createSpeakingAttempt({ userId: s._id, status: 'analyzed', extra: { questionId: q._id, transcript: answer, aiFeedback: { overallBand: 0 } } });
    expect(await done()).toBe(0);

    // Almost nothing said — doesn't count even with a band on record.
    await createSpeakingAttempt({ userId: s._id, status: 'analyzed', extra: { questionId: q._id, transcript: 'yes I do', aiFeedback: { overallBand: 4 } } });
    expect(await done()).toBe(0);

    // Still grading — not yet.
    await createSpeakingAttempt({ userId: s._id, status: 'pending', extra: { questionId: q._id, transcript: answer, aiFeedback: { overallBand: 9 } } });
    expect(await done()).toBe(0);

    // A real answer at band 4 counts (submission-based, not a band pass mark).
    await createSpeakingAttempt({ userId: s._id, status: 'analyzed', extra: { questionId: q._id, transcript: answer, aiFeedback: { overallBand: 4 } } });
    expect(await done()).toBe(1);
  });

  test('speaking: a real answer whose AI grading failed (status error) still counts — the outage is not the student\'s fault', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const q = await createSpeakingQuestion({ part: 1, topic: 'Hobbies', question: 'Do you have a hobby?' });
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'speaking', resourceId: q._id }] });
    await createSpeakingAttempt({ userId: s._id, status: 'error', extra: { questionId: q._id, transcript: 'hmm' } });
    let mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.find((a) => a._id === String(asg._id)).done).toBe(0);

    await createSpeakingAttempt({ userId: s._id, status: 'error', extra: { questionId: q._id, transcript: 'I live in a quiet green area near the river so I often go for a walk with my dog in the evening' } });
    mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.find((a) => a._id === String(asg._id)).status).toBe('completed');
  });

  test('speaking_full_mock: assignable with no id; only a real "Full Mock Test" run counts', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const created = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t))
      .send({ title: 'Speaking full', resources: [{ kind: 'internal', resourceType: 'speaking_full_mock', resourceId: null }] });
    expect(created.status).toBe(201);
    const item = created.body.assignment.resources[0];
    expect(item.resourceType).toBe('speaking_full_mock');
    expect(item.label).toBe('Speaking thi thử full (Part 1+2+3)');
    const asgId = created.body.assignment._id;
    const answer = 'Q1 (Part 1): Do you work or study?\nA1: I am a student at a university in the city and I study economics because I like numbers';
    const done = async () => {
      const mine = await request(app).get('/api/assignments/mine').set(authH(s));
      return mine.body.assignments.find((a) => a._id === String(asgId)).done;
    };

    // A single-topic practice session is not the full test.
    await createSpeakingAttempt({ userId: s._id, status: 'analyzed', extra: { topic: 'Hobbies', transcript: answer, aiFeedback: { overallBand: 6 } } });
    expect(await done()).toBe(0);
    // A full run the grader scored 0 (nothing usable said) doesn't count.
    await createSpeakingAttempt({ userId: s._id, status: 'analyzed', extra: { topic: 'Full Mock Test', transcript: answer, aiFeedback: { overallBand: 0 } } });
    expect(await done()).toBe(0);
    await createSpeakingAttempt({ userId: s._id, status: 'analyzed', extra: { topic: 'Full Mock Test', transcript: answer, aiFeedback: { overallBand: 5 } } });
    expect(await done()).toBe(1);
  });

  test('student can tick external/image items, cannot tick internal', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, {
      resources: [
        { kind: 'internal', resourceType: 'reading_test', resourceId: rt._id },
        { kind: 'external', url: 'https://x.com', title: 'x' },
      ],
    });
    const fresh = await Assignment.findById(asg._id).lean();
    const internalItem = fresh.resources.find((r) => r.kind === 'internal')._id;
    const externalItem = fresh.resources.find((r) => r.kind === 'external')._id;

    const denied = await request(app).post(`/api/assignments/${asg._id}/items/${internalItem}/complete`).set(authH(s)).send({ done: true });
    expect(denied.status).toBe(400);

    const okTick = await request(app).post(`/api/assignments/${asg._id}/items/${externalItem}/complete`).set(authH(s)).send({ done: true });
    expect(okTick.status).toBe(200);
    expect(okTick.body.completedCount).toBe(1);

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    const row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources.find((r) => r.kind === 'external').completed).toBe(true);
  });
});

describe('edit an assignment after it has already been assigned', () => {
  test('PUT updates title/deadline/resources', async () => {
    const t = await createTeacher();
    const { cls } = await makeClassWith(t);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { title: 'Old title', resources: [{ kind: 'external', url: 'https://old.com', title: 'old' }] });

    const res = await request(app).put(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(t)).send({
      title: 'New title',
      deadline: new Date(Date.now() + 5 * 864e5).toISOString(),
      resources: [
        { kind: 'external', url: 'https://old.com', title: 'old' },
        { kind: 'internal', resourceType: 'reading_test', resourceId: String(rt._id) },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.assignment.title).toBe('New title');
    expect(res.body.assignment.resources).toHaveLength(2);
  });

  test("editing (even just adding a resource) does NOT un-tick a student's existing manual completion on an unchanged external/image item", async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'external', url: 'https://keep.com', title: 'keep me' }] });
    const before = await Assignment.findById(asg._id).lean();
    const externalItemId = String(before.resources[0]._id);

    await request(app).post(`/api/assignments/${asg._id}/items/${externalItemId}/complete`).set(authH(s)).send({ done: true });

    // Teacher adds a second resource — the whole resources[] is resent, as
    // the admin editor form always does (it's not a diff/patch).
    await request(app).put(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(t)).send({
      resources: [
        { kind: 'external', url: 'https://keep.com', title: 'keep me' },
        { kind: 'internal', resourceType: 'reading_test', resourceId: String(rt._id) },
      ],
    });

    const after = await Assignment.findById(asg._id).lean();
    const stillSameItemId = String(after.resources.find((r) => r.kind === 'external')._id);
    // The unchanged resource's _id must be preserved across the edit...
    expect(stillSameItemId).toBe(externalItemId);

    // ...so the student's earlier tick (matched by that _id) still reads as
    // completed instead of silently reverting to un-ticked.
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    const row = mine.body.assignments.find((a) => a._id === String(asg._id));
    expect(row.resources.find((r) => r.kind === 'external').completed).toBe(true);
  });
});

describe('deadline / overdue / warning', () => {
  test('past deadline + incomplete → overdue; ≥ threshold overdue → homeworkWarning', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkMissThreshold: 2 } });
    await enrollStudent(cls, s);
    for (let i = 0; i < 2; i++) {
      await createAssignment(cls, { deadline: new Date(past(2 + i)), resources: [{ kind: 'external', url: 'https://x.com', title: 'x' }] });
    }
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.every((a) => a.status === 'overdue')).toBe(true);
    expect(mine.body.homeworkWarning).toBeTruthy();
    expect(mine.body.homeworkWarning.missedCount).toBe(2);

    const summary = await request(app).get('/api/assignments/mine/summary').set(authH(s));
    expect(summary.body.warn).toBe(true);
    expect(summary.body.overdueCount).toBe(2);
  });
});

describe('homework lock (too many old assignments unfinished)', () => {
  const ext = [{ kind: 'external', url: 'https://x.com', title: 'x' }];
  async function setup(policy = {}) {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy });
    await enrollStudent(cls, s);
    const asgs = [];
    // 3 old (all overdue) + 2 new, oldest first
    for (let i = 0; i < 5; i++) {
      asgs.push(await createAssignment(cls, {
        title: `HW ${i + 1}`, resources: ext,
        deadline: i < 3 ? new Date(past(1)) : undefined,
        createdAt: new Date(Date.now() - (10 - i) * 864e5),
      }));
    }
    return { s, cls, asgs };
  }
  const rowOf = (body, a) => body.assignments.find((r) => r._id === String(a._id));
  const itemOf = (a) => a.resources[0]._id;

  test('more than 2 older incomplete → newer ones are locked; finishing an old one unlocks the next', async () => {
    const { s, asgs } = await setup();
    let mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body;
    expect(asgs.slice(0, 3).map((a) => rowOf(mine, a).locked)).toEqual([false, false, false]);
    expect(asgs.slice(3).map((a) => rowOf(mine, a).locked)).toEqual([true, true]);
    expect(rowOf(mine, asgs[3]).lockedBy.map((o) => o.title)).toEqual(['HW 1', 'HW 2', 'HW 3']);
    expect(mine.homeworkLock.lockedCount).toBe(2);
    expect(mine.homeworkLock.pendingOld).toHaveLength(3);

    // can't tick a locked one
    const denied = await request(app).post(`/api/assignments/${asgs[3]._id}/items/${itemOf(asgs[3])}/complete`).set(authH(s)).send({ done: true });
    expect(denied.status).toBe(423);
    expect(denied.body.code).toBe('HOMEWORK_LOCKED');

    // finish one overdue → 2 left, within the threshold: HW 4 opens, and HW 5
    // too (HW 4 is still within its deadline, so it blocks nothing)
    const ok = await request(app).post(`/api/assignments/${asgs[0]._id}/items/${itemOf(asgs[0])}/complete`).set(authH(s)).send({ done: true });
    expect(ok.status).toBe(200);
    mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body;
    expect(rowOf(mine, asgs[3]).locked).toBe(false);
    expect(rowOf(mine, asgs[4]).locked).toBe(false);

    const summary = (await request(app).get('/api/assignments/mine/summary').set(authH(s))).body;
    expect(summary.lock).toBeNull();
  });

  test('old homework still within its deadline (or without one) never locks anything', async () => {
    const { s, asgs } = await setup();
    await Assignment.updateOne({ _id: asgs[1]._id }, { deadline: new Date(Date.now() + 864e5) });
    await Assignment.updateOne({ _id: asgs[2]._id }, { deadline: null });
    const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body;
    expect(mine.assignments.some((a) => a.locked)).toBe(false);
    expect(mine.homeworkLock).toBeNull();
  });

  test('an exam (writing_exam) is never locked, even with many old assignments unfinished', async () => {
    const { s, cls, asgs } = await setup();
    const exam = await createWritingExam();
    const examAsg = await createAssignment(cls, {
      title: 'Bài Thi Writing',
      resources: [{ kind: 'internal', resourceType: 'writing_exam', resourceId: exam._id }],
    });
    const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body;
    expect(rowOf(mine, examAsg).locked).toBe(false);
    // ordinary homework is still locked as before
    expect(asgs.slice(3).map((a) => rowOf(mine, a).locked)).toEqual([true, true]);
  });

  test('teacher "🧪 Bài thi" flag: on unlocks any assignment, off re-locks an exam', async () => {
    const { s, cls, asgs } = await setup();
    const t = await createAdmin();
    const exam = await createWritingExam();
    const examAsg = await createAssignment(cls, {
      title: 'Bài Thi Writing',
      resources: [{ kind: 'internal', resourceType: 'writing_exam', resourceId: exam._id }],
    });
    // mark an ordinary homework as an exam
    let res = await request(app).put(`/api/classes/${cls._id}/assignments/${asgs[4]._id}`).set(authH(t)).send({ isExam: true });
    expect(res.status).toBe(200);
    // and turn the writing exam off
    res = await request(app).put(`/api/classes/${cls._id}/assignments/${examAsg._id}`).set(authH(t)).send({ isExam: false });
    expect(res.status).toBe(200);
    const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body;
    expect(rowOf(mine, asgs[4]).locked).toBe(false);
    expect(rowOf(mine, asgs[3]).locked).toBe(true);
    expect(rowOf(mine, examAsg).locked).toBe(true);

    const list = (await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(t))).body.assignments;
    expect(list.find((a) => a._id === String(asgs[4]._id)).examEffective).toBe(true);
    expect(list.find((a) => a._id === String(examAsg._id)).examEffective).toBe(false);
  });

  test('archived misses count as old incomplete; threshold is per class policy', async () => {
    const { s, asgs } = await setup({ homeworkLockThreshold: 0 });
    await Assignment.updateOne({ _id: asgs[0]._id }, { status: 'archived' });
    const mine = (await request(app).get('/api/assignments/mine').set(authH(s))).body;
    expect(rowOf(mine, asgs[0]).locked).toBe(false);
    expect(asgs.slice(1).every((a) => rowOf(mine, a).locked)).toBe(true);
  });
});

describe('joined the class after an assignment was given', () => {
  test('an assignment given before the student enrolled is not theirs — overdue or still open', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    const enr = await enrollStudent(cls, s, { enrolledAt: past(1) });
    // given 3 days ago, already overdue — before this student joined
    await createAssignment(cls, { createdAt: past(3), deadline: new Date(past(2)), resources: [{ kind: 'external', url: 'https://x.com', title: 'x' }] });
    // given 2 days ago, deadline still open — also before they joined
    const openOld = await createAssignment(cls, { createdAt: past(2), deadline: new Date(Date.now() + 3 * 864e5) });
    // given after they joined, due 1 hour ago: a real miss
    const counted = await createAssignment(cls, { deadline: new Date(Date.now() - 3600e3), resources: [{ kind: 'external', url: 'https://y.com', title: 'y' }] });

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.map((a) => a._id)).toEqual([String(counted._id)]);
    expect((await assignmentService.getOverdueCountForClass(s._id, cls._id)).count).toBe(1);
    const refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.stats.homeworkMissedCount).toBe(1);

    // teacher side: shown as not_applicable and left out of the X/Y denominator
    const detail = await request(app).get(`/api/classes/${cls._id}/assignments/${openOld._id}`).set(authH(t));
    expect(detail.body.rows.find((r) => r.studentId === String(s._id)).status).toBe('not_applicable');
    const list = await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(t));
    expect(list.body.assignments.find((a) => a._id === String(openOld._id)).assignedStudents).toBe(0);
    expect(list.body.assignments.find((a) => a._id === String(counted._id)).assignedStudents).toBe(1);
  });

  test('teacher "Bắt làm" makes an older assignment theirs, and can undo it', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    await enrollStudent(cls, s, { enrolledAt: past(1) });
    const old = await createAssignment(cls, { createdAt: past(2), deadline: new Date(Date.now() + 3 * 864e5) });
    const url = `/api/classes/${cls._id}/assignments/${old._id}/require`;

    expect((await request(app).post(url).set(authH(t)).send({ studentIds: [] })).status).toBe(400);
    expect((await request(app).post(url).set(authH(s)).send({ studentIds: [String(s._id)], required: true })).status).toBe(403);

    const on = await request(app).post(url).set(authH(t)).send({ studentIds: [String(s._id)], required: true });
    expect(on.status).toBe(200);
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.map((a) => a._id)).toContain(String(old._id));
    const row = (await request(app).get(`/api/classes/${cls._id}/assignments/${old._id}`).set(authH(t)))
      .body.rows.find((r) => r.studentId === String(s._id));
    expect(row.status).toBe('not_started');
    expect(row.forced).toBe(true);
    const list = await request(app).get(`/api/classes/${cls._id}/assignments`).set(authH(t));
    expect(list.body.assignments.find((a) => a._id === String(old._id)).assignedStudents).toBe(1);

    const off = await request(app).post(url).set(authH(t)).send({ studentIds: [String(s._id)], required: false });
    expect(off.status).toBe(200);
    const after = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(after.body.assignments.map((a) => a._id)).not.toContain(String(old._id));
  });
});

describe('removed from class', () => {
  test('assignment drops off /mine but AssignmentProgress is kept', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const { cls, enrs } = await makeClassWith(t, [s]);
    const rt = await createReadingTest();
    const asg = await createAssignment(cls, { resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }, { kind: 'external', url: 'https://x.com', title: 'x' }] });
    const fresh = await Assignment.findById(asg._id).lean();
    const ext = fresh.resources.find((r) => r.kind === 'external')._id;
    await request(app).post(`/api/assignments/${asg._id}/items/${ext}/complete`).set(authH(s)).send({ done: true });
    expect(await AssignmentProgress.countDocuments({ assignmentId: asg._id })).toBe(1);

    await request(app).delete(`/api/classes/${cls._id}/students/${enrs[0]._id}`).set(authH(t));

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments).toHaveLength(0);
    expect(await AssignmentProgress.countDocuments({ assignmentId: asg._id })).toBe(1); // history kept
  });

  test('a student who left is not listed on assignments given after they left, but stays on older ones', async () => {
    const t = await createTeacher();
    const stays = await createStudent();
    const leaver = await createStudent();
    const { cls, enrs } = await makeClassWith(t, [stays, leaver]);
    const before = await createAssignment(cls, { deadline: past(1) });
    await request(app).delete(`/api/classes/${cls._id}/students/${enrs[1]._id}`).set(authH(t));
    const after = await createAssignment(cls, { deadline: past(1) });

    const oldRes = await request(app).get(`/api/classes/${cls._id}/assignments/${before._id}`).set(authH(t));
    const oldRow = oldRes.body.rows.find((r) => String(r.studentId) === String(leaver._id));
    expect(oldRow).toBeTruthy();
    expect(oldRow.removed).toBe(true);

    const newRes = await request(app).get(`/api/classes/${cls._id}/assignments/${after._id}`).set(authH(t));
    expect(newRes.body.rows.map((r) => String(r.studentId))).toEqual([String(stays._id)]);
  });
});

describe('resource catalog', () => {
  test('GET /api/classes/resources/catalog lists reading tests, rejects bad type', async () => {
    const t = await createTeacher();
    await createReadingTest({ name: 'Orange Test 42', testNumber: 42 });
    const res = await request(app).get('/api/classes/resources/catalog?type=reading_test&search=Orange').set(authH(t));
    expect(res.status).toBe(200);
    expect(res.body.items.some((i) => i.label === 'Orange Test 42')).toBe(true);

    expect((await request(app).get('/api/classes/resources/catalog?type=nonsense').set(authH(t))).status).toBe(400);
  });

  test('speaking catalog supports part+topic filtering — bulk-picking a whole topic group', async () => {
    const t = await createTeacher();
    await createSpeakingQuestion({ part: 1, topic: 'Watching TV', question: 'Do you like watching TV?' });
    await createSpeakingQuestion({ part: 1, topic: 'Watching TV', question: 'What TV shows do you watch?' });
    await createSpeakingQuestion({ part: 1, topic: 'Cooking', question: 'Do you like cooking?' });
    await createSpeakingQuestion({ part: 2, topic: 'Watching TV', question: 'Describe a TV show you enjoy.' });

    const res = await request(app).get('/api/classes/resources/catalog?type=speaking&part=1&topic=Watching TV').set(authH(t));
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items.every((i) => i.meta === 'Watching TV')).toBe(true);

    // part alone (no topic) — every Part 1 question regardless of topic.
    const partOnly = await request(app).get('/api/classes/resources/catalog?type=speaking&part=1').set(authH(t));
    expect(partOnly.body.items.length).toBeGreaterThanOrEqual(3);

    // A non-speaking type must ignore part/topic rather than erroring.
    const ignored = await request(app).get('/api/classes/resources/catalog?type=reading_test&part=1&topic=x').set(authH(t));
    expect(ignored.status).toBe(200);
  });

  test('listening-section search: words in any order, question-sheet heading, or the full test name', async () => {
    const t = await createTeacher();
    const gf = { gapFillPublished: true, gapFillTemplate: 'x [[1]]', gapFillAnswers: ['y'] };
    const fossil = await createListeningSection({ partNumber: 4, title: 'Green Mountain Fossil Park', extra: { ...gf,
      questionGroups: [{ groupType: 'note-form', noteConfig: { title: 'Study of Fossil Park', lines: [] },
        questions: [{ questionNumber: 31, type: 'fill-blank', questionText: 'q', correctAnswer: 'a' }] }] } });
    const ocean = await createListeningSection({ partNumber: 2, title: 'Oceanic Island Travelling', extra: gf });
    const other = await createListeningSection({ partNumber: 2, title: 'Fossil Fuel Debate', extra: gf });
    const q = (type, search) => request(app).get(`/api/classes/resources/catalog?type=${type}&search=${encodeURIComponent(search)}`).set(authH(t))
      .then((r) => r.body.items.map((i) => String(i._id)));

    expect(await q('listening_gapfill', 'fossil park')).toEqual([String(fossil._id)]);
    expect(await q('listening_gapfill', 'Park Mountain')).toEqual([String(fossil._id)]);
    expect(await q('listening_gapfill', 'Study of Fossil Park')).toEqual([String(fossil._id)]);

    const part = (partNumber, title) => ({ partNumber, title, questionRange: { start: partNumber, end: partNumber },
      questionGroups: [{ groupType: 'plain', questions: [{ questionNumber: partNumber, type: 'fill-blank', questionText: 'q', correctAnswer: 'a' }] }] });
    await createListeningTest({ name: 'Vol 2 - Test 1', sections: [part(2, 'Oceanic Island Travelling'), part(4, 'Green Mountain Fossil Park')] });
    await createListeningTest({ name: 'Vol 2 - Test 10', sections: [part(2, 'Fossil Fuel Debate')] });
    const byTest = await q('listening_gapfill', 'vol 2 test 1');
    expect(byTest.sort()).toEqual([String(fossil._id), String(ocean._id)].sort());
    expect(byTest).not.toContain(String(other._id));
    expect((await q('listening_practice', 'Vol2-Test1')).sort()).toEqual([String(fossil._id), String(ocean._id)].sort());
  });
});

describe('homework-driven enrollment status', () => {
  test('enough overdue, incomplete assignments push the enrollment to warning, then failed', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 2, homeworkFailThreshold: 3 } });
    const enr = await enrollStudent(cls, s);
    const makeOverdue = () => createAssignment(cls, { deadline: past(1) }); // default resource is an untouched external link — stays incomplete

    await makeOverdue();
    let refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.stats.homeworkMissedCount).toBe(1);
    expect(refreshed.status).toBe('active'); // below warnThreshold 2

    await makeOverdue();
    refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.stats.homeworkMissedCount).toBe(2);
    expect(refreshed.status).toBe('warning');

    await makeOverdue();
    refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.stats.homeworkMissedCount).toBe(3);
    expect(refreshed.status).toBe('failed');
    expect(refreshed.statusReason).toMatch(/bài tập quá hạn/);
  });

  test('archiving an overdue, incomplete assignment does NOT lower the miss count — the enrollment stays failed', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 5, homeworkFailThreshold: 1 } });
    const enr = await enrollStudent(cls, s);
    const asg = await createAssignment(cls, { deadline: past(1) });

    let refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.status).toBe('failed');

    // via the real teacher route — it also refreshes the class right away
    const res = await request(app).post(`/api/classes/${cls._id}/assignments/${asg._id}/status`).set(authH(t)).send({ status: 'archived' });
    expect(res.status).toBe(200);
    refreshed = await ClassEnrollment.findById(enr._id).lean();
    expect(refreshed.stats.homeworkMissedCount).toBe(1);
    expect(refreshed.status).toBe('failed');

    // still on the student's list, flagged, so they can see what counts
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments).toHaveLength(1);
    expect(mine.body.assignments[0]).toMatchObject({ archived: true, status: 'overdue' });
  });

  test('DELETING an overdue assignment removes it everywhere and lifts the miss it caused', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 5, homeworkFailThreshold: 1 } });
    const enr = await enrollStudent(cls, s);
    const asg = await createAssignment(cls, { deadline: past(1) });
    const keep = await createAssignment(cls);
    await AssignmentProgress.create([
      { assignmentId: asg._id, classId: cls._id, studentId: s._id },
      { assignmentId: keep._id, classId: cls._id, studentId: s._id },
    ]);
    expect((await classAttendanceService.refreshEnrollment(enr._id)).status).toBe('failed');

    // another teacher can't delete it
    const other = await createTeacher();
    expect((await request(app).delete(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(other))).status).toBe(403);

    const res = await request(app).delete(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(t));
    expect(res.status).toBe(200);
    expect(res.body.deletedProgress).toBe(1);
    expect(await Assignment.exists({ _id: asg._id })).toBeNull();
    // only THIS assignment's progress went — the other one's row is untouched
    expect(await AssignmentProgress.countDocuments({ assignmentId: asg._id })).toBe(0);
    expect(await AssignmentProgress.countDocuments({ assignmentId: keep._id })).toBe(1);

    const refreshed = await ClassEnrollment.findById(enr._id).lean();
    expect(refreshed.stats.homeworkMissedCount).toBe(0);
    expect(refreshed.status).toBe('active');

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments.map((a) => String(a._id))).toEqual([String(keep._id)]);

    expect((await request(app).delete(`/api/classes/${cls._id}/assignments/${asg._id}`).set(authH(t))).status).toBe(404);
  });

  test('archived + incomplete counts as missed only once its deadline passed (or with no deadline); archived + completed does not', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 5, homeworkFailThreshold: 10 } });
    const enr = await enrollStudent(cls, s);
    await createAssignment(cls, { deadline: null, status: 'archived' });             // missed
    const early = await createAssignment(cls, { status: 'archived' });                // default future deadline — not missed yet
    const rt = await createReadingTest();
    await createAssignment(cls, { deadline: past(1), status: 'archived', resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id }); // passed — not missed

    const refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.stats.homeworkMissedCount).toBe(1);
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments).toHaveLength(2);
    expect(mine.body.assignments.find((a) => a._id === String(early._id)).status).toBe('not_started');

    // the deadline passes → the cron picks the archived one up as a miss
    await Assignment.updateOne({ _id: early._id }, { deadline: new Date(Date.now() - 60e3) });
    await require('../../cron/assignmentSweep').runDeadlineSnapshot();
    expect((await ClassEnrollment.findById(enr._id).lean()).stats.homeworkMissedCount).toBe(2);
  });

  test('a miss flagged before the deadline (archived early, old rule) is not "late" when finished on time', async () => {
    const { missFlagApplies } = require('../../services/assignmentService');
    const deadline = new Date(Date.now() + 864e5);
    const flag = { missedAt: new Date(), missedDeadline: deadline };
    expect(missFlagApplies({ status: 'archived', deadline }, flag)).toBe(false);
    expect(missFlagApplies({ status: 'archived', deadline: past(1) }, { missedAt: new Date(), missedDeadline: past(1) })).toBe(true);
    expect(missFlagApplies({ status: 'archived', deadline: null }, { missedAt: new Date(), missedDeadline: null })).toBe(true);
  });

  test('summary.dueSoon: only unfinished homework due within 24 h, with misses against the fail threshold', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkFailThreshold: 8 } });
    await enrollStudent(cls, s);
    await createAssignment(cls, { title: 'quá hạn', deadline: past(1) });
    await createAssignment(cls, { title: 'còn lâu', deadline: new Date(Date.now() + 3 * 864e5) });
    await createAssignment(cls, { title: 'không hạn', deadline: null });
    let sum = (await request(app).get('/api/assignments/mine/summary').set(authH(s))).body;
    expect(sum.dueSoon).toEqual([]);
    expect(sum.warn).toBe(false);

    await createAssignment(cls, { title: 'sắp hết hạn', deadline: new Date(Date.now() + 5 * 3600e3) });
    sum = (await request(app).get('/api/assignments/mine/summary').set(authH(s))).body;
    expect(sum.dueSoon).toHaveLength(1);
    expect(sum.dueSoon[0]).toMatchObject({ classId: String(cls._id), missedCount: 1, failThreshold: 8 });
    expect(sum.dueSoon[0].items.map((i) => i.title)).toEqual(['sắp hết hạn']);
  });

  test('making up an archived miss (completing it late) clears it', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 5, homeworkFailThreshold: 1 } });
    const enr = await enrollStudent(cls, s);
    const rt = await createReadingTest();
    await createAssignment(cls, { deadline: past(2), status: 'archived', resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });
    expect((await classAttendanceService.refreshEnrollment(enr._id)).status).toBe('failed');

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    expect((await classAttendanceService.refreshEnrollment(enr._id)).status).toBe('active');
  });

  test('GET /api/classes/my/overview reports live misses (archived included), allowance numbers, and resyncs a stale status', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { maxAbsencesAllowed: 4, homeworkWarnThreshold: 1, homeworkFailThreshold: 3 } });
    const enr = await enrollStudent(cls, s);
    await createAssignment(cls, { deadline: past(1), title: 'Buổi 1' });
    await createAssignment(cls, { deadline: past(1), title: 'Buổi 2', status: 'archived' });

    // no refresh yet — cached stats say 0 misses / active
    const res = await request(app).get('/api/classes/my/overview').set(authH(s));
    expect(res.status).toBe(200);
    const c = res.body.classes[0];
    expect(c).toMatchObject({
      homeworkMissedCount: 2, homeworkFailThreshold: 3, homeworkRemaining: 0,
      maxAbsencesAllowed: 4, remainingAbsences: 4, absentExcused: 0, absentUnexcused: 0,
      status: 'warning',
    });
    expect(c.missedAssignments.map((m) => m.title).sort()).toEqual(['Buổi 1', 'Buổi 2']);
    expect(c.missedAssignments.find((m) => m.title === 'Buổi 2').archived).toBe(true);
    expect((await ClassEnrollment.findById(enr._id).lean()).status).toBe('warning'); // persisted
  });

  test('a real pass (>=70%) does not count toward the miss tally even past the deadline', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 1, homeworkFailThreshold: 2 } });
    const enr = await enrollStudent(cls, s);
    const rt = await createReadingTest();
    await createAssignment(cls, { deadline: past(1), resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }] });
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id }); // default 80% — passes

    const refreshed = await classAttendanceService.refreshEnrollment(enr._id);
    expect(refreshed.stats.homeworkMissedCount).toBe(0);
    expect(refreshed.status).toBe('active');
  });
});

describe('guardAgainstMassDelete', () => {
  test('Assignment / AssignmentProgress refuse an unscoped deleteMany', async () => {
    await expect(Assignment.deleteMany({})).rejects.toThrow(/unscoped filter/i);
    await expect(AssignmentProgress.deleteMany({})).rejects.toThrow(/unscoped filter/i);
  });
});

describe('late make-ups ("nộp trễ")', () => {
  const rtAssignment = async (cls, rt, extra = {}) => createAssignment(cls, {
    deadline: past(1), resources: [{ kind: 'internal', resourceType: 'reading_test', resourceId: rt._id }], ...extra,
  });

  test('a miss made up after the deadline is completed + late; every 2 late = 1 miss', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t, policy: { homeworkWarnThreshold: 1, homeworkFailThreshold: 10 } });
    const enr = await enrollStudent(cls, s);
    const rts = [await createReadingTest(), await createReadingTest(), await createReadingTest()];
    const asgs = [];
    for (const rt of rts) asgs.push(await rtAssignment(cls, rt));

    let st = (await classAttendanceService.refreshEnrollment(enr._id)).stats;
    expect(st).toMatchObject({ homeworkMissedCount: 3, homeworkOverdueCount: 3, homeworkLateCount: 0 });

    // make up one: 2 overdue + 1 late → 2 + floor(1/2) = 2
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rts[0]._id });
    st = (await classAttendanceService.refreshEnrollment(enr._id)).stats;
    expect(st).toMatchObject({ homeworkMissedCount: 2, homeworkOverdueCount: 2, homeworkLateCount: 1 });

    // make up another: 1 overdue + 2 late → 1 + 1 = 2
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rts[1]._id });
    st = (await classAttendanceService.refreshEnrollment(enr._id)).stats;
    expect(st).toMatchObject({ homeworkMissedCount: 2, homeworkOverdueCount: 1, homeworkLateCount: 2 });

    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    const byId = new Map(mine.body.assignments.map((a) => [String(a._id), a]));
    expect(byId.get(String(asgs[0]._id))).toMatchObject({ status: 'completed', late: true });
    expect(byId.get(String(asgs[2]._id))).toMatchObject({ status: 'overdue', late: false });

    const ov = (await request(app).get('/api/classes/my/overview').set(authH(s))).body.classes[0];
    expect(ov).toMatchObject({ homeworkMissedCount: 2, homeworkOverdueCount: 1, homeworkLateCount: 2 });
    expect(ov.lateAssignments).toHaveLength(2);
    expect(ov.missedAssignments).toHaveLength(1);
  });

  test('done before the deadline is never late, even when read only after the deadline', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    const enr = await enrollStudent(cls, s);
    const rt = await createReadingTest();
    const asg = await rtAssignment(cls, rt, { deadline: new Date(Date.now() + 864e5).toISOString() });
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    await classAttendanceService.refreshEnrollment(enr._id);
    await Assignment.updateOne({ _id: asg._id }, { $set: { deadline: past(1) } });
    const st = (await classAttendanceService.refreshEnrollment(enr._id)).stats;
    expect(st).toMatchObject({ homeworkMissedCount: 0, homeworkLateCount: 0 });
  });

  test('extending the deadline voids an earlier miss flag', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    const enr = await enrollStudent(cls, s);
    const rt = await createReadingTest();
    const asg = await rtAssignment(cls, rt);
    expect((await classAttendanceService.refreshEnrollment(enr._id)).stats.homeworkMissedCount).toBe(1);
    await Assignment.updateOne({ _id: asg._id }, { $set: { deadline: new Date(Date.now() + 864e5) } });
    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    const mine = await request(app).get('/api/assignments/mine').set(authH(s));
    expect(mine.body.assignments[0]).toMatchObject({ status: 'completed', late: false });
  });

  test('the deadline snapshot cron flags students still incomplete when the deadline passes', async () => {
    const { runDeadlineSnapshot } = require('../../cron/assignmentSweep');
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    const enr = await enrollStudent(cls, s);
    const rt = await createReadingTest();
    const asg = await rtAssignment(cls, rt);

    await runDeadlineSnapshot();
    const prog = await AssignmentProgress.findOne({ assignmentId: asg._id, studentId: s._id }).lean();
    expect(prog.missedAt).toBeTruthy();
    expect(new Date((await Assignment.findById(asg._id).lean()).missSnapshotFor).getTime()).toBe(new Date(asg.deadline).getTime());

    await seedInternalCompletion('reading_test', { studentId: s._id, resourceId: rt._id });
    const st = (await classAttendanceService.refreshEnrollment(enr._id)).stats;
    expect(st).toMatchObject({ homeworkMissedCount: 0, homeworkOverdueCount: 0, homeworkLateCount: 1 });
  });
});

// Dictation homework: section dictation lists only sections that have
// dictation sentences; the spelling / numbers drills are their own type,
// linked by slug and ticked from a DictationAttempt with drillId.
describe('dictation homework catalog', () => {
  const ListeningSection = require('../../models/ListeningSection');
  const DictationDrill = require('../../models/DictationDrill');
  const DictationAttempt = require('../../models/DictationAttempt');
  const rcs = require('../../services/resourceCompletionService');

  test('dictation lists sections with dictation only; dictation_drill lists drills by slug', async () => {
    await ListeningSection.create([
      { partNumber: 2, title: 'Has dictation', isActive: true, questionRange: { start: 11, end: 20 }, dictationSentences: [{ text: 'Write this down please.', start: 1, end: 3 }] },
      { partNumber: 2, title: 'No dictation', isActive: true, questionRange: { start: 11, end: 20 } },
    ]);
    const secs = await rcs.listCatalog('dictation', '');
    expect(secs.map((r) => r.label)).toEqual(['Has dictation']);
    expect(secs[0].meta).toBe('Part 2 · 1 câu');

    await DictationDrill.create({ slug: 'spelling-1', title: 'Spelling names · Set 1', category: 'spelling', items: [{ text: 'It is S-M-I-T-H.', answer: 'SMITH', audioUrl: 'x', start: 0, end: 1 }] });
    const drills = await rcs.listCatalog('dictation_drill', '');
    expect(drills).toEqual([expect.objectContaining({ label: 'Spelling names · Set 1', resourceCode: 'spelling-1' })]);
  });

  test('a drill attempt ≥50% ticks dictation_drill homework', async () => {
    const drill = await DictationDrill.create({ slug: 'numbers-1', title: 'Numbers · Set 1', category: 'numbers', items: [{ text: 'It is 0412.', answer: '0412', audioUrl: 'x', start: 0, end: 1 }] });
    const userId = new (require('mongoose').Types.ObjectId)();
    const since = new Date(Date.now() - 1000);
    await DictationAttempt.create({ userId, drillId: drill._id, sectionTitle: drill.title, totalSentences: 2, correctCount: 1, answers: [] });
    const item = { resourceType: 'dictation_drill', resourceId: drill._id };
    const done = await rcs.checkCompleted(userId, [item], since);
    expect([...done.values()][0]).toEqual(expect.objectContaining({ completed: true }));

    await DictationAttempt.updateMany({}, { correctCount: 0 });
    const notDone = await rcs.checkCompleted(userId, [item], since);
    expect([...notDone.values()][0]?.completed).toBeFalsy();
  });
});
