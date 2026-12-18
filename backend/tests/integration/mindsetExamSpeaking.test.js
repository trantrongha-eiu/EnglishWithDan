// 🎤 Speaking part of the Mindset midterm / final tests
// (courseExamSpeakingService): a separate ~6–8′ test, NO access code —
//   GET /api/wt1/exam/:code/speaking → the questions in the Speaking engine's
//   queue shape (Part 1 → cue card → Part 3), default set or a teacher's copy;
//   POST /api/speaking/analyze { answers, courseExam } → the attempt is
//   tagged with the test and AI-graded like any session;
//   /api/wt1/exam/:code (info) → speaking card + the student's tries;
//   admin /api/admin/course-exams/:code/speaking (view / edit / on-off /
//   reset) + /speaking-attempts (list, class "chưa thi").
jest.mock('../../services/geminiService');

const request = require('supertest');
const app = require('../../app');
const geminiService = require('../../services/geminiService');
const { createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');
const WT1Course = require('../../models/WT1Course');
const WT1Lesson = require('../../models/WT1Lesson');
const WT1Module = require('../../models/WT1Module');
const SpeakingAttempt = require('../../models/SpeakingAttempt');
const CourseExamSpeaking = require('../../models/CourseExamSpeaking');
const DEFAULTS = require('../../data/mindsetExamSpeaking');
const svc = require('../../services/courseExamSpeakingService');

const CODE = 'M0-MID-L1';
const authH = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

async function seed(code = CODE) {
  await WT1Course.updateOne({ code: 'MINDSET-0' }, { $setOnInsert: { title: 'Mindset 0' } }, { upsert: true });
  const mod = code.replace(/-L1$/, '');
  await WT1Module.create({ code: mod, courseCode: 'MINDSET-0', title: 'Midterm', order: 5.5, published: true });
  return WT1Lesson.create({
    code, moduleCode: mod, title: 'Midterm Test (Unit 1–5)', order: 1, published: true,
    exam: { kind: 'midterm', units: [1, 5], minutes: 80, parts: [{ key: 'listening', title: 'Listening', minutes: 20 }] },
  });
}

function feedback() {
  return {
    fluency: 5.5, vocabulary: 5, grammar: 5, pronunciation: 6, overallFeedback: 'Ổn',
    strengths: ['Trả lời đúng ý'], mistakes: [], vocabUpgrades: [], improvements: [],
    answers: [{ n: 1, bands: { fluency: 5, lexical: 5, grammar: 5, pronunciation: 6 }, comment: 'Ok', edits: [] }],
  };
}

async function waitGraded(id, ms = 4000) {
  const until = Date.now() + ms;
  for (;;) {
    const a = await SpeakingAttempt.findById(id).lean();
    if (!a || ['analyzed', 'error'].includes(a.status) || Date.now() > until) return a;
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  geminiService.checkSpeaking.mockReset();
  geminiService.checkSpeaking.mockResolvedValue(feedback());
});

describe('Mindset exam Speaking — default sets', () => {
  test('all 6 tests have a 6–8 minute set: Part 1 (2 topics) → 1 cue card → Part 3', () => {
    expect(Object.keys(DEFAULTS).sort()).toEqual(['M0-FIN-L1', 'M0-MID-L1', 'M1-FIN-L1', 'M1-MID-L1', 'M2-FIN-L1', 'M2-MID-L1']);
    for (const [code, set] of Object.entries(DEFAULTS)) {
      const q = svc.queueOf(set);
      expect(q.map((x) => x.part)).toEqual([...q.filter((x) => x.part === 1).map(() => 1), 2, ...q.filter((x) => x.part === 3).map(() => 3)]);
      expect(set.part1).toHaveLength(2);
      expect(q.filter((x) => x.part === 1).length).toBeGreaterThanOrEqual(4);
      expect(q.filter((x) => x.part === 3).length).toBeGreaterThanOrEqual(3);
      const cue = q.find((x) => x.part === 2);
      expect(cue.question).toMatch(/^Describe /);
      expect(cue.cueCard).toMatch(/^You should say:\n- /);
      expect(cue.cueCard).toMatch(/\nand explain .+\.$/);
      const m = svc.minutesOf(set);
      expect(m.min).toBeGreaterThanOrEqual(5);
      expect(m.max).toBeLessThanOrEqual(8);
      expect(code).toMatch(/^M\d-(MID|FIN)-L1$/);
    }
  });
});

describe('Mindset exam Speaking — student', () => {
  test('questions without any access code; analyze tags the attempt; info lists the try', async () => {
    const s = await createStudent();
    await seed();

    const r = await request(app).get(`/api/wt1/exam/${CODE}/speaking`).set(authH(s));
    expect(r.status).toBe(200);
    expect(r.body.lesson.code).toBe(CODE);
    expect(r.body.questions[0]).toMatchObject({ part: 1, topic: 'Daily life', question: DEFAULTS[CODE].part1[0].questions[0] });
    expect(r.body.questions.filter((q) => q.part === 2)).toHaveLength(1);
    expect(r.body.minutes.min).toBeGreaterThan(0);

    const a = await request(app).post('/api/speaking/analyze').set(authH(s)).send({
      question: 'Midterm — Speaking', topic: 'Mindset Midterm Test', part: 1, duration: 300, courseExam: CODE,
      answers: [{ index: 0, part: 1, question: r.body.questions[0].question, transcript: 'I usually get up at six because I start work early.' }],
    });
    expect(a.status).toBe(202);
    const graded = await waitGraded(a.body.attemptId);
    expect(graded.courseExam).toBe(CODE);
    expect(graded.status).toBe('analyzed');

    const info = await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(s));
    expect(info.status).toBe(200);
    expect(info.body.speaking.enabled).toBe(true);
    expect(info.body.speaking.attempts).toHaveLength(1);
    expect(info.body.speaking.attempts[0]).toMatchObject({ id: String(a.body.attemptId), status: 'analyzed' });
    expect(info.body.speaking.attempts[0].band).toBeGreaterThan(0);
  });

  test('an unknown / made-up courseExam is not stored; a switched-off part is refused', async () => {
    const s = await createStudent();
    await seed();
    const a = await request(app).post('/api/speaking/analyze').set(authH(s)).send({
      question: 'x', part: 1, courseExam: 'M9-MID-L1',
      answers: [{ index: 0, part: 1, question: 'Q', transcript: 'I like reading books in the evening.' }],
    });
    expect(a.status).toBe(202);
    const row = await waitGraded(a.body.attemptId);
    expect(row.courseExam).toBeUndefined();

    await CourseExamSpeaking.create({ lessonCode: CODE, enabled: false });
    const r = await request(app).get(`/api/wt1/exam/${CODE}/speaking`).set(authH(s));
    expect(r.status).toBe(403);
    const info = await request(app).get(`/api/wt1/exam/${CODE}`).set(authH(s));
    expect(info.body.speaking).toBeNull();
  });
});

describe('Mindset exam Speaking — admin', () => {
  test('edit questions → students get them; reset → default; on / off', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    await seed();
    const base = `/api/admin/course-exams/${CODE}/speaking`;

    const v = await request(app).get(base).set(authH(t));
    expect(v.status).toBe(200);
    expect(v.body.speaking.custom).toBe(false);
    expect(v.body.speaking.part2.question).toBe(DEFAULTS[CODE].part2.question);

    const bad = await request(app).put(base).set(authH(t)).send({ part3: { topic: 'x', questions: '' } });
    expect(bad.status).toBe(400);

    const put = await request(app).put(base).set(authH(t)).send({
      part1: [{ topic: 'Weather', questions: 'Do you like rainy days?\n\n  What is the weather like today?  ' }],
      part2: { topic: 'A gift', question: 'Describe a gift you gave.', bullets: ['what it was', 'who it was for'], explain: 'and explain why you chose it.' },
    });
    expect(put.status).toBe(200);
    expect(put.body.speaking.custom).toBe(true);
    expect(put.body.speaking.part1).toEqual([{ topic: 'Weather', questions: ['Do you like rainy days?', 'What is the weather like today?'] }]);
    expect(put.body.speaking.part2.explain).toBe('why you chose it');
    // Part 3 not sent → keeps the default
    expect(put.body.speaking.part3.questions).toEqual(DEFAULTS[CODE].part3.questions);

    const q = await request(app).get(`/api/wt1/exam/${CODE}/speaking`).set(authH(s));
    expect(q.body.questions.map((x) => x.part)).toEqual([1, 1, 2, 3, 3, 3]);
    expect(q.body.questions[2].cueCard).toBe('You should say:\n- what it was\n- who it was for\nand explain why you chose it.');

    const off = await request(app).put(base).set(authH(t)).send({ enabled: false });
    expect(off.body.speaking.enabled).toBe(false);
    expect(off.body.speaking.custom).toBe(true);

    const reset = await request(app).post(base + '/reset').set(authH(t));
    expect(reset.status).toBe(200);
    expect(reset.body.speaking.custom).toBe(false);
    expect(reset.body.speaking.enabled).toBe(false); // the switch is kept
    expect(reset.body.speaking.part1).toEqual(DEFAULTS[CODE].part1);

    const st = await request(app).put(base).set(authH(s)).send({ enabled: true });
    expect(st.status).toBe(403);
  });

  test('tries list by class (+ who has not taken it) and the test card stats', async () => {
    const t = await createTeacher();
    const s1 = await createStudent({ firstName: 'An' });
    const s2 = await createStudent({ firstName: 'Bình' });
    await seed();
    const cls = await createClassGroup({ teacherId: t._id });
    await enrollStudent(cls, s1);
    await enrollStudent(cls, s2);
    await SpeakingAttempt.create({
      userId: s1._id, courseExam: CODE, part: 1, question: 'q', status: 'analyzed', duration: 380,
      aiFeedback: { overallBand: 5.5, fluency: 5.5, vocabulary: 5, grammar: 5.5, pronunciation: 6 },
      audioClips: [{ index: 0, url: 'https://media.test/a.webm' }],
    });
    await SpeakingAttempt.create({ userId: s2._id, part: 1, question: 'ordinary practice', status: 'analyzed' });

    const r = await request(app).get(`/api/admin/course-exams/speaking-attempts?lesson=${CODE}&classId=${cls._id}`).set(authH(t));
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(1);
    expect(r.body.attempts[0]).toMatchObject({ band: 5.5, clips: 1, duration: 380, userId: String(s1._id) });
    expect(r.body.attempts[0].scores).toMatchObject({ fluency: 5.5, pronunciation: 6 });
    expect(r.body.notTaken.map((x) => x.userId)).toEqual([String(s2._id)]);

    const list = await request(app).get('/api/admin/course-exams').set(authH(t));
    const card = list.body.exams.find((e) => e.code === CODE);
    expect(card.speaking).toEqual({ enabled: true, attempts: 1, students: 1, avgBand: 5.5 });
  });
});

describe('Mindset exam Speaking — homework (Lớp học)', () => {
  test('picker lists each test once; link item is an exam; ticks once every question is answered (no band)', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    await enrollStudent(cls, s);
    const lesson = await seed();

    const cat = await request(app).get('/api/classes/resources/catalog?type=mindset_exam_speaking').set(authH(t));
    expect(cat.status).toBe(200);
    const row = cat.body.items.find((r) => r.resourceCode === CODE);
    expect(row.label).toBe('Mindset 0 · Midterm Test (Unit 1–5) · 🎤 Speaking');
    expect(row.meta).toBe('Mindset 0 · Bài thi');

    const made = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
      title: 'Speaking giữa kỳ', resources: [{ kind: 'internal', resourceType: 'mindset_exam_speaking', resourceId: String(lesson._id) }],
    });
    expect(made.status).toBe(201);
    const asgId = String(made.body.assignment._id);
    expect(made.body.assignment.resources[0].resourceCode).toBe(CODE);
    const mine = async () => (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments.find((x) => x._id === asgId);
    const first = await mine();
    expect(first.status).not.toBe('completed');
    expect(first.locked).toBeFalsy();

    const q = (await request(app).get(`/api/wt1/exam/${CODE}/speaking`).set(authH(s))).body.questions;
    const send = (answers) => request(app).post('/api/speaking/analyze').set(authH(s)).send({
      question: 'Midterm — Speaking', part: 1, duration: 300, courseExam: CODE, answers });
    const said = 'I really enjoy it because it helps me relax.';

    // one question left silent → not done yet
    const part = await send(q.map((x, i) => ({ index: i, part: x.part, question: x.question, transcript: i === 2 ? 'um' : said })));
    expect(part.status).toBe(202);
    await waitGraded(part.body.attemptId);
    expect((await mine()).status).not.toBe('completed');

    // every question answered → done, whatever the AI band (grading fails here)
    geminiService.checkSpeaking.mockRejectedValue(new Error('AI down'));
    const all = await send(q.map((x, i) => ({ index: i, part: x.part, question: x.question, transcript: said })));
    expect(all.status).toBe(202);
    expect((await mine()).status).toBe('completed');

    const list = await request(app).get('/api/admin/course-exams').set(authH(t));
    const card = list.body.exams.find((e) => e.code === CODE);
    expect(card.speakingAssignedClasses.map((c) => c.id)).toEqual([String(cls._id)]);
    expect(card.assignedClasses).toEqual([]); // the 80′ test itself was not given
  });
});
