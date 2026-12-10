// Mindset midterm / final tests (courseExamService, /api/wt1/exam/*): one
// timed sitting on the server clock, answers autosaved, every exercise graded
// on submit into normal WT1Submissions (Writing held for the teacher), key +
// transcripts only after submitting, /wt1/check refuses exam questions.
// Seeds the REAL built midterm (scripts/data/mindset0/*-exam-mid.json), so
// this also proves every item is gradable with its own key.
const request = require('supertest');
const app = require('../../app');
const { createStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');
const WT1Course = require('../../models/WT1Course');
const WT1Lesson = require('../../models/WT1Lesson');
const WT1Module = require('../../models/WT1Module');
const WT1Exercise = require('../../models/WT1Exercise');
const WT1Submission = require('../../models/WT1Submission');
const CourseExamSession = require('../../models/CourseExamSession');
const CourseExamAccess = require('../../models/CourseExamAccess');

jest.mock('../../services/wt1GradingService', () => {
  const real = jest.requireActual('../../services/wt1GradingService');
  return { ...real, gradeWritingAI: jest.fn().mockRejectedValue(Object.assign(new Error('busy'), { isOverloaded: true })) };
});

const DATA = '../../scripts/data/mindset0/';
const { modules, lessons } = require(DATA + 'lessons-exam-mid.json');
const { exercises } = require(DATA + 'exercises-exam-mid.json');
const CODE = lessons[0].code;
const KEY = 'TEST42';

const authH = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

async function seed() {
  await WT1Course.create({ code: 'MINDSET-0', title: 'Mindset 0' });
  await WT1Module.create({ ...modules[0], courseCode: 'MINDSET-0' });
  const json = (v) => JSON.parse(JSON.stringify(v).replace(/media:([\w.-]+\.mp3)/g, 'https://cdn.test/$1'));
  const lesson = await WT1Lesson.create(json(lessons[0]));
  await WT1Exercise.insertMany(exercises.map((e) => ({ ...e, published: true })));
  await CourseExamAccess.create({ lessonCode: CODE, code: KEY });
  return lesson;
}

// The key of every objective item, in the answer shapes the page sends.
function keyAnswers() {
  const out = {};
  for (const ex of exercises) {
    if (ex.type === 'mcq') out[ex.code] = Object.fromEntries(ex.items.map((it) => [it.id, it.answer]));
    else if (ex.type === 'gap_fill') out[ex.code] = Object.fromEntries(ex.items.map((it) => [it.id, it.blanks.map((b) => b.accept[0])]));
    else out[ex.code] = 'Hi Sam,\n\nLast summer I went to Hoi An with my family. First we visited the old town and took lots of photos. Then we tried cao lau, a traditional noodle dish. It was delicious and a bit spicy. I want to go again because the people were friendly.\n\nWrite soon,\nAn';
  }
  return out;
}

describe('Mindset midterm exam', () => {
  test('built midterm: 70 auto-graded questions in 3 parts + 1 writing, audio for listening', () => {
    expect(CODE).toBe('M0-MID-L1');
    expect(modules[0].order).toBe(5.5);
    const n = (p) => exercises.filter((e) => e.examPart === p).reduce((s, e) => s + (e.items || []).length, 0);
    expect([n('listening'), n('reading'), n('language')]).toEqual([20, 20, 30]);
    expect(exercises.filter((e) => e.examPart === 'writing')).toHaveLength(1);
    expect(lessons[0].exam.minutes).toBe(80);
    expect(lessons[0].exam.audio.map((a) => a.url)).toEqual(['media:M0_MID_S1.mp3', 'media:M0_MID_S2.mp3']);
  });

  test('start → no key / transcript; save; submit all correct → 100%, writing held; result has key + transcripts', async () => {
    const s = await createStudent();
    await seed();

    const st = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s)).send({ accessCode: KEY });
    expect(st.status).toBe(200);
    const raw = JSON.stringify(st.body);
    expect(raw).not.toMatch(/"answer"|"blanks"|"accept"|transcript|sampleAnswer/);
    expect(st.body.exercises).toHaveLength(exercises.length);
    expect(st.body.exercises[0].examPart).toBe('listening');
    const sid = st.body.session.id;
    const ends = new Date(st.body.session.endsAt) - new Date(st.body.session.startedAt);
    expect(ends).toBe(80 * 60000);

    // resume = same sitting, no access code needed
    const again = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s));
    expect(again.body.session.id).toBe(sid);

    const ans = keyAnswers();
    const sv = await request(app).put(`/api/wt1/exam/${CODE}/answers`).set(authH(s))
      .send({ sessionId: sid, answers: { [exercises[0].code]: ans[exercises[0].code] }, plays: { S1: 1, S9: 4 } });
    expect(sv.body.saved).toBe(true);
    const draft = await CourseExamSession.findById(sid).lean();
    expect(draft.plays).toEqual({ S1: 1 });
    expect(Object.keys(draft.answers)).toEqual([exercises[0].code]);

    // /wt1/check must not grade (and leak) exam questions
    const chk = await request(app).post('/api/wt1/check').set(authH(s)).send({ exerciseCode: exercises[1].code, answers: {} });
    expect(chk.status).toBe(400);
    expect(chk.body.code).toBe('EXAM_EXERCISE');

    const sub = await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(s)).send({ sessionId: sid, answers: ans });
    expect(sub.status).toBe(200);
    expect(sub.body.session.result).toMatchObject({ correct: 70, total: 70, percent: 100 });
    expect(sub.body.session.result.parts).toEqual({
      listening: { correct: 20, total: 20 }, reading: { correct: 20, total: 20 }, language: { correct: 30, total: 30 },
    });
    expect(sub.body.exam.audio[0].transcript).toMatch(/Dawson/);
    const w = sub.body.exercises.find((e) => e.examPart === 'writing');
    expect(w.writing.status).toBe('pending');
    expect(w.sampleAnswer).toMatch(/Hi Sam/);
    const item = sub.body.exercises[0].items[0];
    expect(item).toMatchObject({ correct: true, correctAnswer: 'Dawson' });
    expect(item.explanation).toBeTruthy();

    // normal course submissions: one per exercise, writing awaiting the teacher
    const subs = await WT1Submission.find({ userId: s._id }).lean();
    expect(subs).toHaveLength(exercises.length);
    const ws = subs.find((x) => x.exerciseCode === w.code);
    expect(ws.awaitingTeacher).toBe(true);
    expect(ws.localFeedback.aiUnavailable).toBe(true);

    // submitting twice returns the same result; the next start is attempt 2
    const twice = await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(s)).send({ sessionId: sid, answers: {} });
    expect(twice.body.session.result.percent).toBe(100);
    expect(await WT1Submission.countDocuments({ userId: s._id })).toBe(exercises.length);
    const info = await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(s));
    expect(info.body.sessions[0]).toMatchObject({ attempt: 1, status: 'submitted' });
    expect(info.body.exam.questionCounts).toMatchObject({ listening: 20, reading: 20, language: 30, writing: 1 });
  });

  test('exactMatch: "move" for "moved" and a misspelt surname are wrong', async () => {
    const s = await createStudent();
    await seed();
    const st = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s)).send({ accessCode: KEY });
    const form = exercises[0];
    const verbs = exercises.find((e) => e.examPart === 'language' && e.type === 'gap_fill');
    const moved = verbs.items.findIndex((it) => it.blanks[0].accept[0] === 'moved');
    const res = await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(s)).send({
      sessionId: st.body.session.id,
      answers: { [form.code]: { g1: ['Dowson'] }, [verbs.code]: { [verbs.items[moved].id]: ['move'] } },
    });
    const byCode = Object.fromEntries(res.body.exercises.map((e) => [e.code, e]));
    expect(byCode[form.code].items[0].correct).toBe(false);
    expect(byCode[verbs.code].items[moved].correct).toBe(false);
    expect(res.body.session.result.correct).toBe(0);
    expect(res.body.exercises.find((e) => e.examPart === 'writing').writing.status).toBe('blank');
  });

  test('a sitting past its time is handed in with the autosaved draft on the next start', async () => {
    const s = await createStudent();
    await seed();
    const st = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s)).send({ accessCode: KEY });
    const sid = st.body.session.id;
    const mcq = exercises.find((e) => e.examPart === 'reading' && e.type === 'mcq');
    await request(app).put(`/api/wt1/exam/${CODE}/answers`).set(authH(s))
      .send({ sessionId: sid, answers: { [mcq.code]: { q1: mcq.items[0].answer } } });
    await CourseExamSession.updateOne({ _id: sid }, { $set: { endsAt: new Date(Date.now() - 10 * 60000) } });

    // a late save is refused, a late submit only counts the draft
    const late = await request(app).put(`/api/wt1/exam/${CODE}/answers`).set(authH(s)).send({ sessionId: sid, answers: keyAnswers() });
    expect(late.body).toMatchObject({ saved: false, expired: true });
    const next = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s)).send({ accessCode: KEY });
    expect(next.body).toMatchObject({ expired: true, sessionId: sid });
    const r = await request(app).get(`/api/wt1/exam/${CODE}/result/${sid}`).set(authH(s));
    expect(r.body.session).toMatchObject({ status: 'submitted', autoSubmitted: true });
    expect(r.body.session.result.correct).toBe(1);
  });

  test('result of an unsubmitted sitting / another student is refused', async () => {
    const a = await createStudent();
    const b = await createStudent();
    await seed();
    const st = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(a)).send({ accessCode: KEY });
    const sid = st.body.session.id;
    expect((await request(app).get(`/api/wt1/exam/${CODE}/result/${sid}`).set(authH(a))).status).toBe(403);
    expect((await request(app).get(`/api/wt1/exam/${CODE}/result/${sid}`).set(authH(b))).status).toBe(404);
  });

  test('homework: picker label "Mindset 0 · 📝 Midterm Test…", auto exam, ticks once handed in (any score)', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    await enrollStudent(cls, s);
    const lesson = await seed();

    const cat = await request(app).get('/api/classes/resources/catalog?type=mindset_course_lesson').set(authH(t));
    const row = cat.body.items.find((r) => r.resourceCode === CODE);
    expect(row.label).toBe('Mindset 0 · 📝 Midterm Test (Unit 1–5)');
    expect(row.meta).toBe('Mindset 0 · Bài thi');

    const made = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Midterm', resources: [{ kind: 'internal', resourceType: 'mindset_course_lesson', resourceId: String(lesson._id), resourceCode: CODE }],
    });
    expect(made.status).toBe(201);
    const asgId = String(made.body.assignment._id);
    const mine = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((x) => x._id === asgId);
    expect((await mine()).status).not.toBe('completed');

    const st = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s)).send({ accessCode: KEY });
    await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(s)).send({ sessionId: st.body.session.id, answers: {} });
    expect((await mine()).status).toBe('completed');
  });

  test('admin: tests + counts, sittings by class (+ not taken), detail, extend, hand in, delete (admin only)', async () => {
    const t = await createTeacher();
    const admin = await createAdmin();
    const a = await createStudent({ firstName: 'An' });
    const b = await createStudent({ firstName: 'Bình' });
    const c = await createStudent({ firstName: 'Chi' });
    const cls = await createClassGroup({ teacher: t });
    for (const s of [a, b, c]) await enrollStudent(cls, s);
    await seed();

    // a hands in everything right, b is still on it, c never started
    const sa = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(a)).send({ accessCode: KEY });
    await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(a)).send({ sessionId: sa.body.session.id, answers: keyAnswers() });
    const sb = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(b)).send({ accessCode: KEY });
    const bid = sb.body.session.id;
    await request(app).put(`/api/wt1/exam/${CODE}/answers`).set(authH(b)).send({ sessionId: bid, answers: { [exercises[1].code]: { q1: 'B' } } });

    const list = await request(app).get('/api/admin/course-exams').set(authH(t));
    expect(list.status).toBe(200);
    expect(list.body.exams[0]).toMatchObject({ code: CODE, sittings: 2, submitted: 1, running: 1, avgPercent: 100, writingPending: 1 });
    expect(list.body.classes.map((x) => x.id)).toContain(String(cls._id));

    const ss = await request(app).get(`/api/admin/course-exams/sessions?lesson=${CODE}&classId=${cls._id}`).set(authH(t));
    expect(ss.body.sessions).toHaveLength(2);
    const rowA = ss.body.sessions.find((r) => r.userId === String(a._id));
    expect(rowA.result.percent).toBe(100);
    expect(rowA.writing).toMatchObject({ status: 'pending' });
    expect(ss.body.notTaken.map((x) => x.userId).sort()).toEqual([String(b._id), String(c._id)].sort());
    expect(ss.body.notTaken.find((x) => x.userId === String(b._id)).running).toBe(true);

    const dA = await request(app).get(`/api/admin/course-exams/sessions/${rowA.id}`).set(authH(t));
    expect(dA.body.exercises[0].items[0]).toMatchObject({ correct: true, correctAnswer: 'Dawson' });
    const dB = await request(app).get(`/api/admin/course-exams/sessions/${bid}`).set(authH(t));
    expect(dB.body.progress.listening).toEqual({ answered: 1, total: 20 });

    const pv = await request(app).get(`/api/admin/course-exams/preview/${CODE}`).set(authH(t));
    expect(pv.body.exam.audio[1].transcript).toMatch(/Lakeside/);
    expect(pv.body.exercises[0].items[0].correctAnswer).toBe('Dawson');

    const ext = await request(app).post(`/api/admin/course-exams/sessions/${bid}/extend`).set(authH(t)).send({ minutes: 10 });
    expect(new Date(ext.body.endsAt) - new Date(sb.body.session.endsAt)).toBe(10 * 60000);
    const fs = await request(app).post(`/api/admin/course-exams/sessions/${bid}/submit`).set(authH(t));
    expect(fs.body.session).toMatchObject({ status: 'submitted', autoSubmitted: true });
    expect(fs.body.session.result.correct).toBe(1);

    expect((await request(app).delete(`/api/admin/course-exams/sessions/${bid}`).set(authH(t))).status).toBe(403);
    expect((await request(app).delete(`/api/admin/course-exams/sessions/${bid}`).set(authH(admin))).status).toBe(200);
    expect(await CourseExamSession.countDocuments({ lessonCode: CODE })).toBe(1);
    expect((await request(app).get('/api/admin/course-exams').set(authH(a))).status).toBe(403);
  });

  test('admin list: hands in sittings left past their time, skips removed students in "chưa nộp", shows classes given the test', async () => {
    const Assignment = require('../../models/Assignment');
    const ClassEnrollment = require('../../models/ClassEnrollment');
    const t = await createTeacher();
    const [gone, left, stay] = [await createStudent({ firstName: 'Gone' }), await createStudent({ firstName: 'Left' }), await createStudent({ firstName: 'Stay' })];
    const cls = await createClassGroup({ teacher: t, name: 'Lớp 7A' });
    for (const s of [gone, left, stay]) await enrollStudent(cls, s);
    const lesson = await seed();

    // gone: started, closed the tab, never came back — its time ran out
    const sg = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(gone)).send({ accessCode: KEY });
    await request(app).put(`/api/wt1/exam/${CODE}/answers`).set(authH(gone)).send({ sessionId: sg.body.session.id, answers: { [exercises[1].code]: { q1: exercises[1].items[0].answer } } });
    await CourseExamSession.updateOne({ _id: sg.body.session.id }, { $set: { endsAt: new Date(Date.now() - 10 * 60000) } });
    // left: removed from the class
    await ClassEnrollment.updateOne({ classId: cls._id, studentId: left._id }, { $set: { removedAt: new Date() } });
    await Assignment.create({ classId: cls._id, teacherId: t._id, title: 'Thi giữa kỳ',
      resources: [{ kind: 'internal', resourceType: 'mindset_course_lesson', resourceId: lesson._id, resourceCode: CODE }] });

    const list = await request(app).get('/api/admin/course-exams').set(authH(t));
    expect(list.body.exams[0]).toMatchObject({ submitted: 1, running: 0, assignedClasses: [{ id: String(cls._id), name: 'Lớp 7A' }] });
    const s = await CourseExamSession.findById(sg.body.session.id).lean();
    expect(s).toMatchObject({ status: 'submitted', autoSubmitted: true });
    expect(s.result.correct).toBe(1);

    const ss = await request(app).get(`/api/admin/course-exams/sessions?lesson=${CODE}&classId=${cls._id}`).set(authH(t));
    expect(ss.body.notTaken.map((x) => x.studentName)).toEqual([expect.stringContaining('Stay')]);
    // an archived homework no longer counts
    await Assignment.updateMany({}, { $set: { status: 'archived' } });
    expect((await request(app).get('/api/admin/course-exams').set(authH(t))).body.exams[0].assignedClasses).toEqual([]);
  });
});

describe('Mindset exam access code', () => {
  test('locked without a code; wrong code refused; right code (any case / spaces) starts; info never leaks it', async () => {
    const s = await createStudent();
    await seed();
    await CourseExamAccess.deleteMany({});
    const start = (code) => request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(s)).send(code == null ? {} : { accessCode: code });

    let info = await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(s));
    expect(info.body.access).toEqual({ needCode: true, open: false });
    let r = await start('ANY1');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('EXAM_LOCKED');

    await CourseExamAccess.create({ lessonCode: CODE, code: 'AB12CD' });
    info = await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(s));
    expect(info.body.access).toEqual({ needCode: true, open: true });
    expect(JSON.stringify(info.body)).not.toContain('AB12CD');
    r = await start('WRONG1');
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('EXAM_CODE_WRONG');
    r = await start();
    expect(r.status).toBe(403);
    expect(await CourseExamSession.countDocuments({})).toBe(0);

    r = await start(' ab12 cd ');
    expect(r.status).toBe(200);
    const sid = r.body.session.id;
    // teacher locks it mid-test: the running sitting goes on, a retake needs a code again
    await CourseExamAccess.updateOne({ lessonCode: CODE }, { $set: { code: '' } });
    expect((await start()).body.session.id).toBe(sid);
    await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(s)).send({ sessionId: sid, answers: {} });
    expect((await start('AB12CD')).body.code).toBe('EXAM_LOCKED');
  });

  test('given through Lớp học: the class starts without a code; other classes, archived or pre-join homework still need one', async () => {
    const Assignment = require('../../models/Assignment');
    const ClassEnrollment = require('../../models/ClassEnrollment');
    const t = await createTeacher();
    const [inClass, other, late] = [await createStudent(), await createStudent(), await createStudent()];
    const lesson = await seed();
    await CourseExamAccess.deleteMany({}); // no code at all: only the assignment opens it
    const cls = await createClassGroup({ teacher: t });
    const otherCls = await createClassGroup({ teacher: t });
    await enrollStudent(cls, inClass);
    await enrollStudent(otherCls, other);
    const asg = await Assignment.create({
      classId: cls._id, teacherId: t._id, title: 'Thi giữa kỳ',
      resources: [{ kind: 'internal', resourceType: 'mindset_course_lesson', resourceId: lesson._id, resourceCode: CODE }],
    });
    // joined AFTER the test was given → not theirs (same rule as the homework list)
    await enrollStudent(cls, late, { enrolledAt: new Date(Date.now() + 60000) });
    const info = (u) => request(app).get(`/api/wt1/exam/${CODE}`).set(authH(u));
    const start = (u, body = {}) => request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(u)).send(body);

    expect((await info(inClass)).body.access).toEqual({ needCode: false, open: true, assigned: true });
    const ok = await start(inClass);
    expect(ok.status).toBe(200);
    expect(ok.body.session.attempt).toBe(1);

    expect((await info(other)).body.access).toEqual({ needCode: true, open: false });
    expect((await start(other)).body.code).toBe('EXAM_LOCKED');
    expect((await info(late)).body.access).toEqual({ needCode: true, open: false });
    expect((await start(late)).body.code).toBe('EXAM_LOCKED');

    // removed from the class → the assignment no longer opens it
    await request(app).post(`/api/wt1/exam/${CODE}/submit`).set(authH(inClass)).send({ sessionId: ok.body.session.id, answers: {} });
    await ClassEnrollment.updateOne({ classId: cls._id, studentId: inClass._id }, { $set: { removedAt: new Date() } });
    expect((await start(inClass)).body.code).toBe('EXAM_LOCKED');
    await ClassEnrollment.updateOne({ classId: cls._id, studentId: inClass._id }, { $set: { removedAt: null } });
    // archived by the teacher → closed again, a code still works
    await Assignment.updateOne({ _id: asg._id }, { $set: { status: 'archived' } });
    expect((await start(inClass)).body.code).toBe('EXAM_LOCKED');
    await CourseExamAccess.create({ lessonCode: CODE, code: 'OPEN22' });
    expect((await start(inClass, { accessCode: 'open22' })).status).toBe(200);
  });

  test('staff start without a code; teachers set / randomise / clear it on the admin API', async () => {
    const t = await createTeacher();
    const st = await createStudent();
    await seed();
    await CourseExamAccess.deleteMany({});
    // staff see whether students are locked out, and the code once there is one
    const tinfo = (await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(t))).body.access;
    expect(tinfo).toEqual({ needCode: false, open: true, staff: true, code: '', studentsOpen: false });
    const tr = await request(app).post(`/api/wt1/exam/${CODE}/start`).set(authH(t)).send({});
    expect(tr.status).toBe(200);

    const put = (body, who = t) => request(app).put(`/api/admin/course-exams/${CODE}/access`).set(authH(who)).send(body);
    expect((await put({ code: 'mid 2026' })).body.accessCode).toBe('MID2026');
    expect((await request(app).get('/api/admin/course-exams').set(authH(t))).body.exams[0].accessCode).toBe('MID2026');
    expect((await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(t))).body.access).toMatchObject({ code: 'MID2026', studentsOpen: true });
    const rnd = (await put({ random: true })).body.accessCode;
    expect(rnd).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect((await put({ code: 'ab' })).status).toBe(400);
    expect((await put({ code: 'MÃ-SỐ-1' })).status).toBe(400);
    expect((await put({ code: '' })).body.accessCode).toBe('');
    expect((await put({ code: 'X1234' }, st)).status).toBe(403);
    expect((await request(app).put('/api/admin/course-exams/NOPE-L1/access').set(authH(t)).send({ code: 'ABCD' })).status).toBe(404);
  });
});

// The final (Unit 6–10) uses the same exam page + service; check the built
// file has the same shape and every item grades 100% with its own key.
describe('Mindset 0 final exam (built data)', () => {
  const fin = require(DATA + 'lessons-exam-fin.json');
  const finEx = require(DATA + 'exercises-exam-fin.json').exercises;
  const { gradeObjective } = jest.requireActual('../../services/wt1GradingService');

  test('M0-FIN-L1 after Unit 10: 20 / 20 / 30 + 1 writing, 80′, own audio', () => {
    expect(fin.lessons[0].code).toBe('M0-FIN-L1');
    expect(fin.modules[0].order).toBe(10.5);
    expect(fin.lessons[0].exam.kind).toBe('final');
    expect(fin.lessons[0].exam.minutes).toBe(80);
    const n = (p) => finEx.filter((e) => e.examPart === p).reduce((s, e) => s + (e.items || []).length, 0);
    expect([n('listening'), n('reading'), n('language')]).toEqual([20, 20, 30]);
    expect(finEx.filter((e) => e.examPart === 'writing')).toHaveLength(1);
    expect(fin.lessons[0].exam.audio.map((a) => a.url)).toEqual(['media:M0_FIN_S1.mp3', 'media:M0_FIN_S2.mp3']);
    for (const e of finEx.filter((x) => x.examPart === 'listening')) expect(['S1', 'S2']).toContain(e.examAudio);
  });

  test('every objective item is gradable with its own key', () => {
    for (const ex of finEx.filter((e) => e.autoGrade)) {
      const ans = ex.type === 'mcq'
        ? Object.fromEntries(ex.items.map((it) => [it.id, it.answer]))
        : Object.fromEntries(ex.items.map((it) => [it.id, it.blanks.map((b) => b.accept[0])]));
      const r = gradeObjective(ex, ans);
      expect([ex.code, r.percent ?? r.score]).toEqual([ex.code, 100]);
    }
  });
});

// Mindset 1 is a Reading & Listening book: its midterm (Unit 1–4) has NO
// Writing part — the whole test is graded on submit, nothing waits for the
// teacher. Seeds the real built file, start → submit all correct → 100%.
describe('Mindset 1 midterm (no Writing part)', () => {
  const D1 = '../../scripts/data/mindset1/';
  const m1 = require(D1 + 'lessons-exam-mid.json');
  const m1Ex = require(D1 + 'exercises-exam-mid.json').exercises;
  const C1 = m1.lessons[0].code;

  test('M1-MID-L1 after Unit 4: 20 / 20 / 30, 3 parts, graded fully on submit', async () => {
    expect(C1).toBe('M1-MID-L1');
    expect(m1.modules[0].order).toBe(4.5);
    expect(m1.lessons[0].exam.parts.map((p) => p.key)).toEqual(['listening', 'reading', 'language']);
    // the key isn't all one letter (options were placed on purpose)
    const letters = new Set(m1Ex.filter((e) => e.type === 'mcq' && e.examPart === 'language').flatMap((e) => e.items.map((it) => it.answer)));
    expect(letters.size).toBe(3);

    const s = await createStudent();
    await WT1Course.create({ code: 'MINDSET-1', title: 'Mindset 1' });
    await WT1Module.create({ ...m1.modules[0], courseCode: 'MINDSET-1' });
    await WT1Lesson.create(JSON.parse(JSON.stringify(m1.lessons[0]).replace(/media:([\w.-]+\.mp3)/g, 'https://cdn.test/$1')));
    await WT1Exercise.insertMany(m1Ex.map((e) => ({ ...e, published: true })));
    await CourseExamAccess.create({ lessonCode: C1, code: 'M1MID' });

    const info = await request(app).get(`/api/wt1/exam/${C1}`).set(authH(s));
    expect(info.body.exam.questionCounts).toEqual({ listening: 20, reading: 20, language: 30 });
    const st = await request(app).post(`/api/wt1/exam/${C1}/start`).set(authH(s)).send({ accessCode: 'm1mid' });
    expect(st.status).toBe(200);
    const ans = {};
    for (const ex of m1Ex) {
      ans[ex.code] = ex.type === 'mcq'
        ? Object.fromEntries(ex.items.map((it) => [it.id, it.answer]))
        : Object.fromEntries(ex.items.map((it) => [it.id, it.blanks.map((b) => b.accept[0])]));
    }
    const sub = await request(app).post(`/api/wt1/exam/${C1}/submit`).set(authH(s)).send({ sessionId: st.body.session.id, answers: ans });
    expect(sub.status).toBe(200);
    expect(sub.body.session.result).toMatchObject({ correct: 70, total: 70, percent: 100 });
    expect(sub.body.exercises.some((e) => e.examPart === 'writing')).toBe(false);
    expect(sub.body.exam.audio[0].transcript).toMatch(/Wainwright/);
    const subs = await WT1Submission.find({ userId: s._id }).lean();
    expect(subs).toHaveLength(m1Ex.length);
    expect(subs.some((x) => x.awaitingTeacher)).toBe(false);
  });
});

// Mindset 1 final (Unit 5–8) and Mindset 2 midterm (Unit 1–4) / final
// (Unit 5–8): R&L books → same shape as the M1 midterm, no Writing.
// Every item grades right with each accepted answer and wrong with every
// other option / an empty or near-miss answer.
describe.each([
  ['mindset1', 'fin', 'M1-FIN-L1', 'final', [5, 8], 8.5, 'M1_FIN'],
  ['mindset2', 'mid', 'M2-MID-L1', 'midterm', [1, 4], 4.5, 'M2_MID'],
  ['mindset2', 'fin', 'M2-FIN-L1', 'final', [5, 8], 8.5, 'M2_FIN'],
])('%s exam-%s (built data)', (dir, key, code, kind, units, order, media) => {
  const D = '../../scripts/data/' + dir + '/';
  const built = require(D + 'lessons-exam-' + key + '.json');
  const exs = require(D + 'exercises-exam-' + key + '.json').exercises;
  const { gradeObjective } = jest.requireActual('../../services/wt1GradingService');

  test(code + ': 20 / 20 / 30, 3 parts, own audio, key spread over A/B/C', () => {
    expect(built.lessons[0].code).toBe(code);
    expect(built.modules[0].order).toBe(order);
    expect(built.lessons[0].exam).toMatchObject({ kind, minutes: 80, units });
    expect(built.lessons[0].exam.parts.map((p) => p.key)).toEqual(['listening', 'reading', 'language']);
    const n = (p) => exs.filter((e) => e.examPart === p).reduce((s, e) => s + (e.items || []).length, 0);
    expect([n('listening'), n('reading'), n('language')]).toEqual([20, 20, 30]);
    expect(built.lessons[0].exam.audio.map((a) => a.url)).toEqual(['media:' + media + '_S1.mp3', 'media:' + media + '_S2.mp3']);
    for (const e of exs.filter((x) => x.examPart === 'listening')) expect(['S1', 'S2']).toContain(e.examAudio);
    const letters = new Set(exs.filter((e) => e.type === 'mcq' && e.examPart === 'language').flatMap((e) => e.items.map((it) => it.answer)));
    expect(letters.size).toBe(3);
  });

  test('every accepted answer scores, every other option does not', () => {
    for (const ex of exs) {
      expect(ex.autoGrade).toBe(true);
      for (const it of ex.items) {
        const one = (v) => gradeObjective({ ...ex, items: [it] }, { [it.id]: v });
        const pct = (r) => r.percent ?? r.score;
        if (ex.type === 'mcq') {
          expect([ex.code, it.id, pct(one(it.answer))]).toEqual([ex.code, it.id, 100]);
          for (let k = 0; k < it.options.length; k++) {
            const L = String.fromCharCode(65 + k);
            if (L !== it.answer) expect([ex.code, it.id, L, pct(one(L))]).toEqual([ex.code, it.id, L, 0]);
          }
        } else {
          for (const a of it.blanks[0].accept) expect([ex.code, it.id, a, pct(one([a]))]).toEqual([ex.code, it.id, a, 100]);
          expect(pct(one(['']))).toBe(0);
          expect(pct(one([it.blanks[0].accept[0] + 'x']))).toBe(0);
        }
      }
    }
  });
});
