// Writing books (WRITING-1|2|3): lessons as class homework and on the course
// page. Full essays are practiceLinks opened on the normal "Đề lẻ" writing
// screen; a lesson counts only when each one was handed in (words >= 70% of
// the 150 / 250 minimum) — one essay is enough for a "choose one question" pair.
const request = require('supertest');
const app = require('../../app');
const { createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');
const WT1Course = require('../../models/WT1Course');
const WT1Lesson = require('../../models/WT1Lesson');
const WT1Module = require('../../models/WT1Module');
const WT1Progress = require('../../models/WT1Progress');
const WT1Exercise = require('../../models/WT1Exercise');
const WritingTask1 = require('../../models/WritingTask1');
const WritingTask2 = require('../../models/WritingTask2');
const WritingAttempt = require('../../models/WritingAttempt');

const authH = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const link = (t, task, extra = {}) => ({
  kind: 'writing', taskType: t, title: `Essay ${t}`, question: task.prompt, stage: 'P', step: 0,
  url: `/app/writing?taskType=${t}&taskId=${task._id}`, ...extra,
});

async function setup() {
  await WT1Course.create({ code: 'WRITING-2', title: 'Writing Quyển 2', skill: 'writing' });
  await WT1Module.create({ code: 'WR2-M1', courseCode: 'WRITING-2', order: 1, title: 'Phần 1' });
  await WT1Module.create({ code: 'WR2-M5', courseCode: 'WRITING-2', order: 5, title: 'Phụ lục' });
  const t1 = await WritingTask1.create({ prompt: 'The chart shows X.' });
  const [a, b, c] = await WritingTask2.create([{ prompt: 'Question A?' }, { prompt: 'Question B?' }, { prompt: 'Question C?' }]);
  const test1 = await WT1Lesson.create({ code: 'WR2-TEST', moduleCode: 'WR2-M1', order: 1, title: 'Final test', exerciseCount: 1, published: true,
    practiceLinks: [link(1, t1, { step: 1 }), link(2, a, { group: 'G1' }), link(2, b, { group: 'G1' })] });
  await WT1Exercise.create({ code: 'WR2-TEST-T1', lessonCode: 'WR2-TEST', type: 'mcq', title: 'Exercise 1', published: true });
  const essays = await WT1Lesson.create({ code: 'WR2-PB', moduleCode: 'WR2-M5', order: 1, title: 'Appendix B', page: 122, pageEnd: 125, exerciseCount: 0, published: true, practiceLinks: [link(2, c)] });
  await WT1Lesson.create({ code: 'WR2-PE', moduleCode: 'WR2-M5', order: 2, title: 'Cheat sheet', exerciseCount: 0, published: true });
  return { t1, a, b, c, test1, essays };
}
const write = (s, t, task, words) => WritingAttempt.create({
  userId: s._id, submissionType: 'practice', [`task${t}Id`]: task._id, [`wordCount${t}`]: words, submittedAt: new Date(),
});

describe('writing_course_lesson', () => {
  test('picker: named by book, the cheat sheet (nothing to hand in) is left out', async () => {
    const t = await createTeacher();
    await setup();
    const res = await request(app).get('/api/classes/resources/catalog?type=writing_course_lesson').set(authH(t));
    expect(res.status).toBe(200);
    expect(res.body.items.map((r) => r.resourceCode).sort()).toEqual(['WR2-PB', 'WR2-TEST']);
    expect(res.body.items.find((r) => r.resourceCode === 'WR2-PB')).toMatchObject({ label: 'Writing Quyển 2 · Appendix B', meta: 'Writing Quyển 2 · Phụ lục', pages: '122–125' });
  });

  test('ticks when the exercises and the full essays are done; too-short essays and the unchosen question are handled', async () => {
    const t = await createTeacher();
    const s = await createStudent({ plan: 'premium' });
    const cls = await createClassGroup({ teacher: t });
    await enrollStudent(cls, s);
    const d = await setup();
    const give = async (l) => {
      const made = await request(app).post(`/api/classes/${cls._id}/assignments`).set(authH(t)).send({
        title: l.title, resources: [{ kind: 'internal', resourceType: 'writing_course_lesson', resourceId: String(l._id) }] });
      expect(made.status).toBe(201);
      return String(made.body.assignment._id);
    };
    const [hwTest, hwEssay] = [await give(d.test1), await give(d.essays)];
    const items = async () => {
      const list = (await request(app).get('/api/assignments/mine').set(authH(s))).body.assignments;
      return [hwTest, hwEssay].map((id) => list.find((x) => x._id === id));
    };
    const row = async (code) => {
      const ov = await request(app).get('/api/wt1/overview?course=WRITING-2').set(authH(s));
      return ov.body.modules.flatMap((m) => m.lessons).find((l) => l.code === code);
    };

    await WT1Progress.create({ userId: s._id, courseCode: 'WRITING-2', lessonCode: 'WR2-TEST', completedAt: new Date(), objectiveScorePercent: 90 });
    await write(s, 1, d.t1, 40); // far too short
    let [test1, essay] = await items();
    expect(test1.status).not.toBe('completed');
    expect(essay.status).not.toBe('completed');
    expect(test1.resources[0].shortfall.lowPractice).toEqual([
      { kind: 'writing', title: 'Essay 1', percent: 27, done: true },
      { kind: 'writing', title: 'Essay 2', percent: 0, done: false }, // the pair counts once
    ]);
    expect(await row('WR2-TEST')).toMatchObject({ practiceKind: 'writing', practiceCount: 2 });
    expect(await row('WR2-PB')).toMatchObject({ done: false });

    await write(s, 1, d.t1, 160);
    await write(s, 2, d.b, 260); // question B of the pair
    await write(s, 2, d.c, 255);
    [test1, essay] = await items();
    expect(test1.status).toBe('completed');
    expect(essay.status).toBe('completed');
    expect(await row('WR2-PB')).toMatchObject({ done: true, page: 122, pageEnd: 125 });

    const lesson = await request(app).get('/api/wt1/lesson/WR2-TEST').set(authH(s));
    expect(lesson.body.lesson.practiceLinks.map((p) => [p.result.correct, !!p.result.viaGroup])).toEqual([[160, false], [260, true], [260, false]]);
  });
});
