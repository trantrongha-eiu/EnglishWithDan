'use strict';

// 📅 Học từ vựng bắt buộc — "Bỏ qua phiên này" (user 2026-12-13): once per
// VN day a locked class student may skip the owed session; the gated pages
// open for 3 h, then lock again while the session is still owed.

const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const VocabDailySettings = require('../../models/VocabDailySettings');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const svc = require('../../services/vocabDailyService');
const { bookKeyForBand } = require('../../utils/levelVocabBooks');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const MIN = 60e3;
const DAY = 864e5;
const VN = 7 * 3600e3;
const realNow = Date.now.bind(Date);
const vnTodayAt = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Math.floor((realNow() + VN) / DAY) * DAY - VN + (h * 60 + m) * MIN;
};
let clockOffset = 0;
const setClock = (hhmm, plusDays = 0) => { clockOffset = vnTodayAt(hhmm) + plusDays * DAY - realNow(); };

async function classStudent() {
  const teacher = await createTeacher();
  const student = await createPremiumStudent({});
  const cls = await ClassGroup.create({ name: `Lớp ${realNow()}`, teacherId: teacher._id, vocabLevelKey: bookKeyForBand(undefined) });
  await ClassEnrollment.create({ classId: cls._id, studentId: student._id });
  return { student, teacher, cls };
}
const readingStart = (u) => request(app).post('/api/reading/start').set(H(u)).send({});

beforeEach(() => {
  VocabDailySettings.clearCache();
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffset);
  setClock('05:00'); // session 1 owed
});
afterAll(() => jest.restoreAllMocks());

describe('Bỏ qua phiên này', () => {
  test('opens the gated pages for 3 h, once a day; the lock comes back after', async () => {
    const { student } = await classStudent();
    const g0 = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(g0.body).toMatchObject({ locked: true, canSkip: true, skipUsedToday: false, skipHours: 3 });
    expect((await readingStart(student)).body.code).toBe('VOCAB_DAILY_REQUIRED');
    expect((await readingStart(student)).body.gate.canSkip).toBe(true);

    const sk = await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({});
    expect(sk.status).toBe(200);
    expect(Math.abs(new Date(sk.body.until).getTime() - (vnTodayAt('05:00') + 3 * 3600e3))).toBeLessThan(60e3);

    const g1 = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(g1.body).toMatchObject({ locked: false, canSkip: false, skipUsedToday: true });
    expect(g1.body.skippedUntil).toBeTruthy();
    expect((await readingStart(student)).body.code).not.toBe('VOCAB_DAILY_REQUIRED');
    // the session itself is still owed and can be done
    const st = await request(app).get('/api/vocabbook/daily/status').set(H(student));
    expect(st.body.today).toMatchObject({ completed: 0, available: true, locked: false, canSkip: false });
    // a second click while skipping is harmless
    expect((await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({})).status).toBe(200);

    // 3 h later: locked again, no second skip today
    setClock('08:01');
    const g2 = await request(app).get('/api/vocabbook/daily/gate').set(H(student));
    expect(g2.body).toMatchObject({ locked: true, canSkip: false, skipUsedToday: true, skippedUntil: null });
    expect((await readingStart(student)).body.code).toBe('VOCAB_DAILY_REQUIRED');
    const again = await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({});
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('skip_used');

    // next VN day: a new skip
    setClock('05:00', 1);
    expect((await request(app).get('/api/vocabbook/daily/gate').set(H(student))).body).toMatchObject({ locked: true, canSkip: true });
  });

  test('a skip covers session 2 coming due inside the 3 h', async () => {
    setClock('11:00');
    const { student } = await classStudent();
    expect((await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({})).status).toBe(200);
    setClock('13:00');
    expect((await svc.gateFor(student)).locked).toBe(false);
    setClock('14:01');
    expect((await svc.gateFor(student)).locked).toBe(true);
  });

  test('nothing to skip when not locked (before 04:00, no class)', async () => {
    setClock('03:00');
    const { student } = await classStudent();
    const r = await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({});
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('not_locked');
    setClock('05:00');
    const free = await createPremiumStudent({});
    expect((await request(app).post('/api/vocabbook/daily/skip').set(H(free)).send({})).body.code).toBe('not_locked');
    // the early refusal did not use up the day's skip
    expect((await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({})).status).toBe(200);
  });

  test('teacher sees who skipped', async () => {
    const { student, teacher, cls } = await classStudent();
    await request(app).post('/api/vocabbook/daily/skip').set(H(student)).send({});
    const r = await request(app).get(`/api/admin/vocab-daily/students?classId=${cls._id}`).set(H(teacher));
    expect(r.body.students[0].today).toMatchObject({ locked: false, skipUsedToday: true });
    expect(r.body.students[0].today.skippedUntil).toBeTruthy();
  });
});
