// 2026-12-06 debug pass — rest of the Listening/Reading menus: Luyện
// Dictation (+ 🚩 Báo lỗi admin), Chiến lược luyện đề (7-week timetable).
const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const { createListeningSection } = require('../factories/contentFactory');
const DictationAttempt = require('../../models/DictationAttempt');
const ListeningSection = require('../../models/ListeningSection');
const ExamTimetableProgress = require('../../models/ExamTimetableProgress');
const rcs = require('../../services/resourceCompletionService');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const sentences = (n) => Array.from({ length: n }, (_, i) => ({ text: `Sentence number ${i + 1}.`, start: i * 2, end: i * 2 + 2 }));
const row = (i, isCorrect = true) => ({ sentenceIndex: i, isCorrect, matchedWords: 3, totalWords: 3 });
const save = (user, body) => request(app).post('/api/listening/dictation/save-attempt').set(auth(user)).send(body);

describe('Luyện Dictation — saving', () => {
  test('one sentence typed right, then the tab hidden: 1/10 of the lesson, NOT 1/1 = 100% homework done', async () => {
    const s = await createListeningSection({ extra: { dictationSentences: sentences(10) } });
    const user = await createPremiumStudent();
    const since = new Date(Date.now() - 1000);
    const res = await save(user, { sectionId: String(s._id), answers: [row(0)] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ correctCount: 1, totalSentences: 10, answered: 1 });

    const done = await rcs.checkCompleted(user._id, [{ resourceType: 'dictation', resourceId: s._id }], since);
    expect([...done.values()][0]?.completed).toBeFalsy();
  });

  test('a repeated / out-of-range sentence index counts once / not at all', async () => {
    const s = await createListeningSection({ extra: { dictationSentences: sentences(4) } });
    const user = await createPremiumStudent();
    const res = await save(user, {
      sectionId: String(s._id),
      answers: [row(0), row(0), row(0), row(0, false), row(-1), row(4), row(99), { sentenceIndex: 1.5, isCorrect: true }],
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ correctCount: 1, totalSentences: 4, answered: 1 });
  });

  test('saves of one session (sessionId) update ONE attempt', async () => {
    const s = await createListeningSection({ extra: { dictationSentences: sentences(5) } });
    const user = await createPremiumStudent();
    const sessionId = 'abc123session';
    await save(user, { sectionId: String(s._id), sessionId, answers: [row(0)] });
    await save(user, { sectionId: String(s._id), sessionId, answers: [row(0), row(1), row(2, false)] });
    const rows = await DictationAttempt.find({ userId: user._id }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ correctCount: 2, totalSentences: 5, sessionId });
    // another visit = another attempt
    await save(user, { sectionId: String(s._id), sessionId: 'another-visit', answers: [row(3)] });
    expect(await DictationAttempt.countDocuments({ userId: user._id })).toBe(2);
  });

  test('title / part come from the lesson: an object title from the client is no 500', async () => {
    const s = await createListeningSection({ title: 'Museum tour', partNumber: 2, extra: { dictationSentences: sentences(2) } });
    const user = await createPremiumStudent();
    const res = await save(user, { sectionId: String(s._id), sectionTitle: { $gt: '' }, partNumber: 'abc', answers: [row(0)] });
    expect(res.status).toBe(200);
    const a = await DictationAttempt.findOne({ userId: user._id }).lean();
    expect(a).toMatchObject({ sectionTitle: 'Museum tour', partNumber: 2 });
  });

  test('a section without dictation sentences / an object drillSlug → 404, nothing saved', async () => {
    const s = await createListeningSection();
    const user = await createPremiumStudent();
    expect((await save(user, { sectionId: String(s._id), answers: [row(0)] })).status).toBe(404);
    expect((await save(user, { drillSlug: { $ne: null }, answers: [row(0)] })).status).toBe(404);
    expect(await DictationAttempt.countDocuments()).toBe(0);
  });
});

describe('Báo lỗi Dictation (admin) — fixing a sentence', () => {
  test('an emptied time box is refused, not saved as 0 s', async () => {
    const teacher = await createTeacher();
    const s = await createListeningSection({ extra: { dictationSentences: sentences(3) } });
    const url = `/api/admin/dictation-reports/sentence/section/${s._id}/1`;
    for (const start of ['', null, '   ']) {
      const res = await request(app).put(url).set(auth(teacher)).send({ text: 'Sentence number 2.', start, end: 4 });
      expect([String(start), res.status]).toEqual([String(start), 400]);
    }
    const fresh = await ListeningSection.findById(s._id).lean();
    expect(fresh.dictationSentences[1].start).toBe(2);

    const ok = await request(app).put(url).set(auth(teacher)).send({ text: 'Sentence number 2.', start: '2.25', end: 4 });
    expect(ok.status).toBe(200);
    expect(ok.body.sentence.start).toBe(2.25);
  });
});

describe('Chiến lược luyện đề — 7-week timetable', () => {
  test('the first GET and a first tick at the same time: no 500, one document', async () => {
    const user = await createStudent();
    const [a, b, c] = await Promise.all([
      request(app).get('/api/exam-timetable').set(auth(user)),
      request(app).put('/api/exam-timetable/checklist/b6-w1-class1').set(auth(user)).send({ checked: true }),
      request(app).get('/api/exam-timetable').set(auth(user)),
    ]);
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(await ExamTimetableProgress.countDocuments({ userId: user._id })).toBe(1);
  });

  test('"false" as a string is not a tick; a malformed log id is a 404', async () => {
    const user = await createStudent();
    const res = await request(app).put('/api/exam-timetable/checklist/b6-w1-class1').set(auth(user)).send({ checked: 'false' });
    expect(res.status).toBe(200);
    expect(res.body.checklist['b6-w1-class1']).toBe(false);
    for (const method of ['patch', 'delete']) {
      const r = await request(app)[method]('/api/exam-timetable/logs/not-an-id').set(auth(user)).send({ reviewed: true });
      expect([method, r.status]).toEqual([method, 404]);
    }
  });

  test('the log and the checklist are capped', async () => {
    const user = await createStudent();
    await ExamTimetableProgress.create({
      userId: user._id,
      testLogs: Array.from({ length: 500 }, () => ({ skill: 'reading', label: 'x' })),
      checklist: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, true])),
    });
    const log = await request(app).post('/api/exam-timetable/logs').set(auth(user)).send({ skill: 'reading', label: 'one more' });
    expect(log.status).toBe(400);
    const tick = await request(app).put('/api/exam-timetable/checklist/brand-new-key').set(auth(user)).send({ checked: true });
    expect(tick.status).toBe(400);
    // an existing key can still be changed
    const again = await request(app).put('/api/exam-timetable/checklist/k1').set(auth(user)).send({ checked: false });
    expect(again.status).toBe(200);
  });
});
