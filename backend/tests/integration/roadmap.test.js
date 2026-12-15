// 🗺️ Lộ trình của tôi — GET/PUT/PATCH/DELETE /api/roadmap, /suggest, /today
// + the pure timetable builder and the practice-based "done" detection.
const request = require('supertest');
const app = require('../../app');
const { createStudent, signTokenFor } = require('../factories/userFactory');
const roadmapService = require('../../services/roadmapService');
const StudyRoadmap = require('../../models/StudyRoadmap');
const EssentialGrammarAttemptLog = require('../../models/EssentialGrammarAttemptLog');
const DictationAttempt = require('../../models/DictationAttempt');
const mongoose = require('mongoose');
require('../../models/Task2LessonWork');

const authed = (r, user) => r.set('Authorization', `Bearer ${signTokenFor(user)}`);
const VN = 7 * 3600 * 1000;
const vnToday = () => new Date(Date.now() + VN).toISOString().slice(0, 10);

describe('roadmapService.buildBlocks', () => {
  const weights = { reading: 50, listening: 50, writing: 80, speaking: 30, vocabulary: 20, grammar: 40 };

  test('fills each study day up to the session length, never past it', () => {
    const blocks = roadmapService.buildBlocks({ studyDays: ['mon', 'wed', 'fri'], sessionMinutes: 60, weeklyMinutes: 180, weights });
    const perDay = {};
    for (const b of blocks) perDay[b.day] = (perDay[b.day] || 0) + b.minutes;
    expect(Object.keys(perDay).sort()).toEqual(['fri', 'mon', 'wed']);
    for (const m of Object.values(perDay)) expect(m).toBeLessThanOrEqual(60);
    expect(blocks.reduce((t, b) => t + b.minutes, 0)).toBeGreaterThanOrEqual(150);
  });

  test('a weight of 0 leaves that category out; the highest weight gets the most time', () => {
    const blocks = roadmapService.buildBlocks({
      studyDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], sessionMinutes: 60, weeklyMinutes: 360,
      weights: { ...weights, speaking: 0 },
    });
    const mins = {};
    for (const b of blocks) mins[b.category] = (mins[b.category] || 0) + b.minutes;
    expect(mins.speaking).toBeUndefined();
    expect(Math.max(...Object.values(mins))).toBe(mins.writing);
  });

  test('one day does not repeat a category while another still has time', () => {
    const blocks = roadmapService.buildBlocks({ studyDays: ['mon'], sessionMinutes: 90, weeklyMinutes: 90, weights });
    const cats = blocks.map((b) => b.category);
    expect(new Set(cats).size).toBe(cats.length);
  });

  test('no study days chosen → Mon–Sat', () => {
    const blocks = roadmapService.buildBlocks({ studyDays: [], sessionMinutes: 30, weeklyMinutes: null, weights });
    expect(new Set(blocks.map((b) => b.day))).toEqual(new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']));
  });
});

describe('roadmapService.weekStartOf', () => {
  test('is the Monday of that week (Sunday belongs to the week before)', () => {
    expect(roadmapService.weekStartOf('2026-12-08')).toBe('2026-12-07'); // Tue
    expect(roadmapService.weekStartOf('2026-12-07')).toBe('2026-12-07'); // Mon
    expect(roadmapService.weekStartOf('2026-12-13')).toBe('2026-12-07'); // Sun
  });
});

describe('/api/roadmap', () => {
  test('requires authentication', async () => {
    expect((await request(app).get('/api/roadmap')).status).toBe(401);
    expect((await request(app).get('/api/roadmap/today')).status).toBe(401);
  });

  test('a fresh student: not set up, six categories with automatic priorities, an empty week', async () => {
    const s = await createStudent();
    const res = await authed(request(app).get('/api/roadmap'), s);
    expect(res.status).toBe(200);
    expect(res.body.roadmap.setupDone).toBe(false);
    expect(res.body.options.categories.map((c) => c.key))
      .toEqual(['reading', 'listening', 'writing', 'speaking', 'vocabulary', 'grammar']);
    expect(res.body.auto.grammar.dataStatus).toBe('insufficient_data');
    expect(res.body.week.days).toHaveLength(7);
    expect(res.body.week.summary.blocks).toBe(0);
  });

  test('suggest builds blocks from the goal without saving them', async () => {
    const s = await createStudent();
    await authed(request(app).put('/api/goals'), s).send({ targetBand: 6.5, weeklyStudyMinutes: 240, studyDays: ['mon', 'thu'], preferredSessionMinutes: 120 });
    const res = await authed(request(app).post('/api/roadmap/suggest'), s).send({ weights: { grammar: 0 } });
    expect(res.status).toBe(200);
    expect(res.body.blocks.length).toBeGreaterThan(2);
    expect(new Set(res.body.blocks.map((b) => b.day))).toEqual(new Set(['mon', 'thu']));
    expect(res.body.blocks.some((b) => b.category === 'grammar')).toBe(false);
    expect(await StudyRoadmap.countDocuments({ userId: s._id })).toBe(0);
  });

  test('PUT saves the edited timetable; bad input is a 400 with a message', async () => {
    const s = await createStudent();
    const blocks = [
      { id: 'blk-read1', day: 'mon', category: 'reading', minutes: 30, track: 'mindset-1' },
      { day: 'tue', category: 'grammar', minutes: 20, note: '  thì quá khứ  ' },
    ];
    const res = await authed(request(app).put('/api/roadmap'), s).send({ blocks, weights: { writing: 90 }, tracks: { writing: 'task2-course' } });
    expect(res.status).toBe(200);
    expect(res.body.roadmap.setupDone).toBe(true);
    expect(res.body.roadmap.weights.writing).toBe(90);
    expect(res.body.roadmap.weights.reading).toBeNull();
    expect(res.body.roadmap.tracks.writing).toBe('task2-course');
    const saved = res.body.roadmap.blocks;
    expect(saved[0]).toMatchObject({ id: 'blk-read1', track: 'mindset-1' });
    expect(saved[1].note).toBe('thì quá khứ');
    expect(saved[1].id).toMatch(/^[a-z0-9]{4,}$/);
    const mon = res.body.week.days.find((d) => d.day === 'mon');
    expect(mon.blocks[0]).toMatchObject({ category: 'reading', href: '/app/mindset-1', trackLabel: 'Mindset Level 1' });
    // made today: an earlier day this week had no plan yet — not "missed", not counted
    expect(mon.blocks[0].status).toBe('todo');
    expect(res.body.week.summary.missed).toBe(0);

    for (const bad of [
      { blocks: [{ day: 'xyz', category: 'reading', minutes: 30 }] },
      { blocks: [{ day: 'mon', category: 'reading', minutes: 2 }] },
      { blocks: [{ day: 'mon', category: 'reading', minutes: 30, track: 'task2-course' }] },
      { blocks: Array.from({ length: 3 }, () => ({ day: 'mon', category: 'reading', minutes: 240 })) },
      { weights: { reading: 120 } },
      { tracks: { speaking: 'nope' } },
    ]) {
      const r = await authed(request(app).put('/api/roadmap'), s).send(bad);
      expect(r.status).toBe(400);
      expect(r.body.message).toBeTruthy();
    }
  });

  test("practice that day ticks the block by itself; a manual tick and this week's move are kept per week", async () => {
    const s = await createStudent();
    const today = vnToday();
    const weekStart = roadmapService.weekStartOf(today);
    const dayKey = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'][(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];
    await authed(request(app).put('/api/roadmap'), s).send({ blocks: [
      { id: 'g-today', day: dayKey, category: 'grammar', minutes: 20 },
      { id: 'l-today', day: dayKey, category: 'listening', minutes: 20 },
      { id: 'l-today2', day: dayKey, category: 'listening', minutes: 20 },
    ] });

    let res = await authed(request(app).get('/api/roadmap/today'), s);
    expect(res.body.blocks.map((b) => b.status)).toEqual(['todo', 'todo', 'todo']);

    await EssentialGrammarAttemptLog.create({ userId: s._id, lessonId: s._id, score: 80, correct: 8, wrong: 2, total: 10 });
    await DictationAttempt.collection.insertOne({ userId: s._id, submittedAt: new Date(), createdAt: new Date() });
    res = await authed(request(app).get('/api/roadmap/today'), s);
    const st = Object.fromEntries(res.body.blocks.map((b) => [b.id, b.status]));
    // one Dictation run ticks ONE of the two Listening blocks
    expect(st).toEqual({ 'g-today': 'done', 'l-today': 'done', 'l-today2': 'todo' });

    res = await authed(request(app).patch('/api/roadmap/week'), s).send({ weekStart, blockId: 'l-today2', done: true });
    expect(res.status).toBe(200);
    const todayView = res.body.week.days.find((d) => d.isToday);
    expect(todayView.blocks.find((b) => b.id === 'l-today2').status).toBe('done');

    const other = dayKey === 'sun' ? 'sat' : 'sun';
    res = await authed(request(app).patch('/api/roadmap/week'), s).send({ weekStart, blockId: 'g-today', moveTo: other });
    const moved = res.body.week.days.find((d) => d.day === other).blocks.find((b) => b.id === 'g-today');
    expect(moved.movedFrom).toBe(dayKey);
    // the timetable itself is unchanged; next week the block is back on its day
    expect(res.body.roadmap.blocks.find((b) => b.id === 'g-today').day).toBe(dayKey);
    const next = await authed(request(app).get('/api/roadmap').query({ week: roadmapService.weekStartOf(new Date(Date.now() + VN + 7 * 864e5).toISOString().slice(0, 10)) }), s);
    expect(next.body.week.days.find((d) => d.day === dayKey).blocks.map((b) => b.id)).toContain('g-today');

    expect((await authed(request(app).patch('/api/roadmap/week'), s).send({ weekStart: '2026-12-08', blockId: 'g-today', removed: true })).status).toBe(400);
    expect((await authed(request(app).patch('/api/roadmap/week'), s).send({ weekStart, blockId: 'nope', removed: true })).status).toBe(400);
  });

  test('grammar priority reads Essential Grammar accuracy', async () => {
    const s = await createStudent();
    await EssentialGrammarAttemptLog.create({ userId: s._id, lessonId: s._id, score: 30, correct: 3, wrong: 7, total: 10 });
    const p = await roadmapService.grammarPriority(s._id, {});
    expect(p).toEqual({ score: 70, dataStatus: 'estimated' });
  });

  test("a roadmap is the signed-in student's own; DELETE starts over", async () => {
    const a = await createStudent();
    const b = await createStudent();
    await authed(request(app).put('/api/roadmap'), a).send({ blocks: [{ day: 'mon', category: 'reading', minutes: 30 }] });
    const other = await authed(request(app).get('/api/roadmap').query({ userId: String(a._id) }), b);
    expect(other.body.roadmap.blocks).toEqual([]);
    const del = await authed(request(app).delete('/api/roadmap'), a);
    expect(del.body.roadmap.setupDone).toBe(false);
  });

  test('status (practice-page lock): a student must save a week with at least one block', async () => {
    const s = await createStudent();
    expect((await request(app).get('/api/roadmap/status')).status).toBe(401);
    let st = await authed(request(app).get('/api/roadmap/status'), s);
    expect(st.body).toMatchObject({ success: true, required: true, setupDone: false });

    // an empty week is refused, and saving priorities alone does not count
    const empty = await authed(request(app).put('/api/roadmap'), s).send({ blocks: [] });
    expect(empty.status).toBe(400);
    expect(empty.body.message).toMatch(/ít nhất 1 buổi/);
    const prio = await authed(request(app).put('/api/roadmap'), s).send({ weights: { reading: 80 } });
    expect(prio.status).toBe(200);
    expect(prio.body.roadmap.setupDone).toBe(false);
    st = await authed(request(app).get('/api/roadmap/status'), s);
    expect(st.body.setupDone).toBe(false);

    await authed(request(app).put('/api/roadmap'), s).send({ blocks: [{ day: 'mon', category: 'reading', minutes: 30 }] });
    st = await authed(request(app).get('/api/roadmap/status'), s);
    expect(st.body.setupDone).toBe(true);
    const doc = await StudyRoadmap.findOne({ userId: s._id }).lean();
    expect(doc.weights.reading).toBe(80);
  });

  test('today lists this week\'s missed blocks to make up (học bù), newest first, at most 3', async () => {
    const s = await createStudent();
    const today = vnToday();
    const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Mon
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    await authed(request(app).put('/api/roadmap'), s).send({
      blocks: days.map((d) => ({ id: `b-${d}`, day: d, category: 'writing', minutes: 30 })),
    });
    // made last week: the earlier days of this week were planned
    await StudyRoadmap.collection.updateOne({ userId: s._id }, { $set: { createdAt: new Date(Date.now() - 8 * 864e5) } });
    const res = await authed(request(app).get('/api/roadmap/today'), s);
    expect(res.status).toBe(200);
    expect(res.body.blocks.map((b) => b.id)).toEqual([`b-${days[dow]}`]);
    const expected = days.slice(0, dow).reverse().slice(0, 3).map((d) => `b-${d}`);
    expect(res.body.makeUp.map((b) => b.id)).toEqual(expected);
    expect(res.body.makeUp.every((b) => b.status === 'missed')).toBe(true);
    expect(res.body.week).toMatchObject({ blocks: 7, done: 0, missed: dow });
  });
});

describe('roadmap done-detection: Task 2 Luyện đề tuần work', () => {
  test('editing a Task 2 lesson (Task2LessonWork) ticks a Writing block the same day', async () => {
    const s = await createStudent();
    const today = vnToday();
    const dayKey = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'][(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];
    await authed(request(app).put('/api/roadmap'), s).send({ blocks: [{ id: 'w-today', day: dayKey, category: 'writing', minutes: 30 }] });
    let res = await authed(request(app).get('/api/roadmap/today'), s);
    expect(res.body.blocks[0].status).toBe('todo');
    await mongoose.model('Task2LessonWork').collection.insertOne({
      userId: s._id, topicId: new mongoose.Types.ObjectId(), sections: { intro: 'In recent years…' },
      createdAt: new Date(), updatedAt: new Date(),
    });
    res = await authed(request(app).get('/api/roadmap/today'), s);
    expect(res.body.blocks[0].status).toBe('done');
  });
});

describe('📊 Tổng kết tuần (summarizeWeek / GET /api/roadmap/review)', () => {
  const day = (d, date, blocks, practiced = {}) => ({ day: d, date, blocks, practiced, fixed: [] });
  const blk = (category, status, minutes = 30) => ({ category, status, minutes });
  const doneWeek = {
    weekStart: '2026-11-30', weekEnd: '2026-12-06', today: '2026-12-08',
    days: [
      day('mon', '2026-11-30', [blk('reading', 'done'), blk('writing', 'done')], { reading: 2, writing: 1 }),
      day('tue', '2026-12-01', [blk('reading', 'done'), blk('writing', 'missed')], { reading: 1, speaking: 1 }),
      day('wed', '2026-12-02', [blk('listening', 'missed'), blk('writing', 'missed')]),
    ],
    summary: { blocks: 6, done: 3, dueSoFar: 6, doneSoFar: 3, missed: 3, plannedMinutes: 180, doneMinutes: 90 },
  };

  test('per-category figures, a rate, and plain lines (behind, extra practice, a whole day missed)', () => {
    const prev = { summary: { blocks: 6, done: 6 } };
    const r = roadmapService.summarizeWeek(doneWeek, prev, { online: 75 });
    expect(r.finished).toBe(true);
    expect(r.rate).toBe(50);
    expect(r.prevRate).toBe(100);
    expect(r.mood).toBe('ok');
    const writing = r.byCategory.find((c) => c.key === 'writing');
    expect(writing).toMatchObject({ plannedBlocks: 3, doneBlocks: 1, doneMinutes: 30, practiced: 1 });
    expect(r.byCategory.find((c) => c.key === 'speaking')).toMatchObject({ plannedBlocks: 0, practiced: 1 });
    expect(r.activeDays).toBe(2);
    expect(r.onlineMinutes).toBe(75);
    const text = r.lines.join('\n');
    expect(text).toMatch(/3\/6 buổi \(50%\)\./);
    expect(text).toMatch(/Giảm 50 điểm %/);
    expect(text).toMatch(/Hoàn thành trọn: Reading/);
    expect(text).toMatch(/Writing lỡ nhiều nhất: 1\/3/);
    expect(text).toMatch(/tự luyện thêm Speaking/);
    expect(text).toMatch(/Thứ 4 bị lỡ trọn/);
  });

  test('a week still running is judged on the blocks due so far', () => {
    const running = { ...doneWeek, today: '2026-12-01', summary: { ...doneWeek.summary, dueSoFar: 4, doneSoFar: 3 } };
    const r = roadmapService.summarizeWeek(running, null);
    expect(r.finished).toBe(false);
    expect(r.rate).toBe(75);
    expect(r.lines[0]).toMatch(/tính tới hôm nay/);
  });

  test('default review week: the week that ended, or this week on Sunday', () => {
    expect(roadmapService.defaultReviewWeek('2026-12-08')).toBe('2026-11-30'); // Tue
    expect(roadmapService.defaultReviewWeek('2026-12-13')).toBe('2026-12-07'); // Sun
  });

  test('GET /review: null before setup, a review after; a future week is a 400', async () => {
    const s = await createStudent();
    let res = await authed(request(app).get('/api/roadmap/review'), s);
    expect(res.status).toBe(200);
    expect(res.body.review).toBeNull();
    const today = vnToday();
    const dayKey = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'][(new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7];
    await authed(request(app).put('/api/roadmap'), s).send({ blocks: [{ day: dayKey, category: 'reading', minutes: 30 }] });
    res = await authed(request(app).get('/api/roadmap/review').query({ week: today }), s);
    expect(res.body.review.summary).toMatchObject({ blocks: 1, dueSoFar: 1, done: 0 });
    expect(res.body.review.finished).toBe(false);
    expect(res.body.review.byCategory).toHaveLength(6);
    // the roadmap was made today: the week before has nothing to count
    const before = await authed(request(app).get('/api/roadmap/review').query({ week: roadmapService.weekStartOf(today) === today ? new Date(Date.now() + VN - 7 * 864e5).toISOString().slice(0, 10) : roadmapService.weekStartOf(new Date(Date.now() + VN - 7 * 864e5).toISOString().slice(0, 10)) }), s);
    expect(before.body.review.summary.blocks).toBe(0);
    const future = roadmapService.weekStartOf(new Date(Date.now() + VN + 14 * 864e5).toISOString().slice(0, 10));
    expect((await authed(request(app).get('/api/roadmap/review').query({ week: future }), s)).status).toBe(400);
  });
});

describe('🗺️ Lộ trình mẫu của lớp + teacher views', () => {
  const { createTeacher, createAdmin } = require('../factories/userFactory');
  const { createClassGroup, enrollStudent } = require('../factories/classFactory');
  const tpl = [
    { day: 'mon', category: 'writing', minutes: 45, track: 'task2-course' },
    { day: 'wed', category: 'vocabulary', minutes: 20, note: 'ôn sổ lớp' },
  ];

  test('teacher saves a template for their class; another teacher and students cannot', async () => {
    const t = await createTeacher();
    const other = await createTeacher();
    const s = await createStudent();
    const cls = await createClassGroup({ teacher: t });
    const url = `/api/roadmap/class/${cls._id}/template`;

    let res = await authed(request(app).put(url), t).send({ blocks: tpl, message: 'Cả lớp theo lịch này nhé' });
    expect(res.status).toBe(200);
    expect(res.body.template.blocks).toHaveLength(2);
    expect(res.body.template.message).toBe('Cả lớp theo lịch này nhé');
    expect(res.body.template.updatedAt).toBeTruthy();

    expect((await authed(request(app).put(url), other).send({ blocks: tpl })).status).toBe(403);
    expect((await authed(request(app).get(url), s)).status).toBe(403);
    expect((await authed(request(app).put(url), t).send({ blocks: [{ day: 'mon', category: 'reading', minutes: 1 }] })).status).toBe(400);
    expect((await authed(request(app).get(url), t)).body.template.blocks[0]).toMatchObject({ category: 'writing', track: 'task2-course' });
  });

  test('students of the class see it; saving from it records fromTemplate; the class roster shows progress', async () => {
    const t = await createTeacher();
    const s = await createStudent();
    const outsider = await createStudent();
    const cls = await createClassGroup({ teacher: t, name: 'IELTS 6.5 tối' });
    await enrollStudent(cls, s);
    await authed(request(app).put(`/api/roadmap/class/${cls._id}/template`), t).send({ blocks: tpl });

    let res = await authed(request(app).get('/api/roadmap'), s);
    expect(res.body.classTemplates).toHaveLength(1);
    expect(res.body.classTemplates[0]).toMatchObject({ className: 'IELTS 6.5 tối', totalMinutes: 65 });
    expect((await authed(request(app).get('/api/roadmap'), outsider)).body.classTemplates).toEqual([]);

    res = await authed(request(app).put('/api/roadmap'), s).send({ blocks: res.body.classTemplates[0].blocks, fromClassId: String(cls._id) });
    expect(res.body.roadmap.fromTemplate.classId).toBe(String(cls._id));
    // a class the student is not in is ignored
    res = await authed(request(app).put('/api/roadmap'), outsider).send({ blocks: tpl, fromClassId: String(cls._id) });
    expect(res.body.roadmap.fromTemplate).toBeNull();

    res = await authed(request(app).get(`/api/roadmap/class/${cls._id}/progress`), t);
    expect(res.status).toBe(200);
    expect(res.body.students).toHaveLength(1);
    expect(res.body.students[0]).toMatchObject({ setupDone: true, fromTemplate: true, weeklyMinutes: 65 });
    // counted from the day the roadmap was made (today): Mon–today's blocks only
    const passedDays = (new Date(`${vnToday()}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Mon
    expect(res.body.students[0].summary.blocks).toBe((passedDays <= 0 ? 1 : 0) + (passedDays <= 2 ? 1 : 0));
  });

  test('admin/teacher read a student roadmap + review; a student cannot', async () => {
    const admin = await createAdmin();
    const s = await createStudent();
    const dayKey = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'][(new Date(`${vnToday()}T00:00:00Z`).getUTCDay() + 6) % 7];
    await authed(request(app).put('/api/roadmap'), s).send({ blocks: [{ day: dayKey, category: 'grammar', minutes: 25 }] });
    const res = await authed(request(app).get(`/api/admin/users/${s._id}/roadmap`), admin);
    expect(res.status).toBe(200);
    expect(res.body.roadmap.blocks).toHaveLength(1);
    expect(res.body.week.days).toHaveLength(7);
    expect(res.body.review.summary.blocks).toBe(1);
    expect((await authed(request(app).get(`/api/admin/users/${s._id}/roadmap`), s)).status).toBe(403);
    expect((await authed(request(app).get('/api/admin/users/000000000000000000000000/roadmap'), admin)).status).toBe(404);
  });
});

describe('📊 review: a roadmap made mid-week', () => {
  test('days before the roadmap existed are not counted, nor is the week before', () => {
    const blk = (category, status) => ({ category, status, minutes: 30 });
    const day = (d, date, blocks) => ({ day: d, date, blocks, practiced: {}, fixed: [] });
    const mk = (weekStart, statuses) => ({
      weekStart, weekEnd: roadmapService.weekStartOf(weekStart) === weekStart ? new Date(new Date(`${weekStart}T00:00:00Z`).getTime() + 6 * 864e5).toISOString().slice(0, 10) : weekStart,
      today: '2026-12-08',
      days: [day('mon', weekStart, [blk('reading', statuses[0])]), day('thu', new Date(new Date(`${weekStart}T00:00:00Z`).getTime() + 3 * 864e5).toISOString().slice(0, 10), [blk('writing', statuses[1])])],
      summary: { blocks: 99, done: 0 },
    });
    // made on Thursday 2026-12-03: Monday's missed block is not the student's fault
    const r = roadmapService.summarizeWeek(mk('2026-11-30', ['missed', 'done']), mk('2026-11-23', ['missed', 'missed']), { since: '2026-12-03' });
    expect(r.summary).toMatchObject({ blocks: 1, done: 1, missed: 0 });
    expect(r.rate).toBe(100);
    expect(r.prevRate).toBeNull();
    expect(r.lines.join('\n')).not.toMatch(/so với tuần trước/);
  });
});
