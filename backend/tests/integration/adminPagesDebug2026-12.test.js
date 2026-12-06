// 2026-12-06 debug pass ⑥: admin Người dùng / Chi tiết học sinh, Lịch sử làm
// bài, Review bypass codes. Every test here failed on the code before it.
const request = require('supertest');
const app = require('../../app');
const { createStudent, createAdmin, createTeacher, signTokenFor } = require('../factories/userFactory');
const User = require('../../models/User');
const SpeakingAttempt = require('../../models/SpeakingAttempt');
const ReviewBypassCode = require('../../models/ReviewBypassCode');

const as = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

describe('admin Người dùng', () => {
  test('a malformed user id is a 404 "not found", not a 500 cast error', async () => {
    const admin = await createAdmin();
    for (const path of ['/api/admin/users/abc', '/api/admin/users/abc/badges']) {
      const res = await request(app).get(path).set(as(admin));
      expect(res.status).toBe(404);
      expect(res.body.message).not.toMatch(/Cast/);
    }
    const put = await request(app).put('/api/admin/users/abc').set(as(admin)).send({ firstName: 'X' });
    expect(put.status).toBe(404);
  });

  test('creating an account with an unknown role is a 400, not a 500', async () => {
    const admin = await createAdmin();
    const res = await request(app).post('/api/admin/users').set(as(admin))
      .send({ username: 'hv_role', email: 'hv_role@x.vn', password: 'matkhau123', role: 'superuser' });
    expect(res.status).toBe(400);
    expect(await User.exists({ username: 'hv_role' })).toBeNull();
  });

  test('a non-string username / email is refused (was a 500)', async () => {
    const admin = await createAdmin();
    const res = await request(app).post('/api/admin/users').set(as(admin))
      .send({ username: { $gt: '' }, email: 'obj@x.vn', password: 'matkhau123' });
    expect(res.status).toBe(400);
  });

  test('a student cannot be edited into a parent here (no ParentLink → broken account)', async () => {
    const admin = await createAdmin();
    const s = await createStudent();
    const res = await request(app).put(`/api/admin/users/${s._id}`).set(as(admin)).send({ role: 'parent' });
    expect(res.status).toBe(400);
    expect((await User.findById(s._id).lean()).role).toBe('student');
  });

  test('editing a parent account keeps its role (the form sends it back unchanged)', async () => {
    const admin = await createAdmin();
    const p = await User.create({ username: '0912345678', email: 'p@parent.invalid', password: 'x', role: 'parent' });
    const res = await request(app).put(`/api/admin/users/${p._id}`).set(as(admin)).send({ role: 'parent', firstName: 'Lan' });
    expect(res.status).toBe(200);
    expect(res.body.user.firstName).toBe('Lan');
  });
});

describe('admin Lịch sử làm bài', () => {
  test('a Speaking run the AI found nothing to grade in is flagged, not left as "Chờ chấm"', async () => {
    const teacher = await createTeacher();
    const s = await createStudent();
    await SpeakingAttempt.create({ userId: s._id, topic: 'Hometown', part: 1, status: 'analyzed', aiFeedback: { overallBand: 0, noGenuineAnswer: true } });
    await SpeakingAttempt.create({ userId: s._id, topic: 'Work', part: 1, status: 'pending' });
    const res = await request(app).get(`/api/admin/recent-attempts?userId=${s._id}&skill=speaking`).set(as(teacher));
    expect(res.status).toBe(200);
    const byTopic = Object.fromEntries(res.body.attempts.map((a) => [a.testName, a]));
    expect(byTopic.Hometown.noAnswer).toBe(true);
    expect(byTopic.Hometown.bandScore).toBeNull();
    expect(byTopic.Work.noAnswer).toBe(false);
  });
});

describe('admin Review bypass codes', () => {
  test('"Hết hạn 10/12" means the end of 10/12 in Vietnam, not 07:00 that morning', async () => {
    const teacher = await createTeacher();
    const res = await request(app).post('/api/admin/review-bypass-codes').set(as(teacher))
      .send({ code: 'HETNGAY1', expiresAt: '2026-12-10' });
    expect(res.status).toBe(201);
    const doc = await ReviewBypassCode.findOne({ code: 'HETNGAY1' }).lean();
    expect(doc.expiresAt.toISOString()).toBe('2026-12-10T16:59:59.999Z');
  });

  test('the same holds when the date is changed later', async () => {
    const teacher = await createTeacher();
    const made = await request(app).post('/api/admin/review-bypass-codes').set(as(teacher)).send({ code: 'HETNGAY2' });
    const res = await request(app).patch(`/api/admin/review-bypass-codes/${made.body.code._id}`).set(as(teacher))
      .send({ expiresAt: '2026-12-31' });
    expect(res.status).toBe(200);
    expect(res.body.code.expiresAt).toBe('2026-12-31T16:59:59.999Z');
  });

  test('a garbled date is a clear 400, and a malformed id a 404', async () => {
    const admin = await createAdmin();
    const bad = await request(app).post('/api/admin/review-bypass-codes').set(as(admin)).send({ code: 'HETNGAY3', expiresAt: 'ngày mai' });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toBe('Ngày hết hạn không hợp lệ.');
    const patch = await request(app).patch('/api/admin/review-bypass-codes/abc').set(as(admin)).send({ active: false });
    expect(patch.status).toBe(404);
    const del = await request(app).delete('/api/admin/review-bypass-codes/abc').set(as(admin));
    expect(del.status).toBe(404);
  });
});
