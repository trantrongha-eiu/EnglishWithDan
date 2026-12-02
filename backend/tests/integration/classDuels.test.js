// 🏫 Đấu lớp over HTTP: admin creates / cancels (routes/admin/shop.js),
// teachers only watch, students see their own classes' duels
// (GET /api/shop/class-duels). Scoring + settling: unit/services/classDuelService.test.js
const request = require('supertest');
const app = require('../../app');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const ClassDuel = require('../../models/ClassDuel');
const Message = require('../../models/Message');
const { createStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const vnDay = (plus = 0) => new Date(Date.now() + 7 * 3600000 + plus * 86400000).toISOString().slice(0, 10);

async function klass(name, n) {
  const t = await createTeacher();
  const c = await ClassGroup.create({ name, teacherId: t._id });
  const students = [];
  for (let i = 0; i < n; i++) {
    const s = await createStudent();
    await ClassEnrollment.create({ classId: c._id, studentId: s._id });
    students.push(s);
  }
  return { c, students, teacher: t };
}

describe('🏫 Đấu lớp routes', () => {
  test('admin creates; both classes are told; students see only their duel; admin cancels', async () => {
    const admin = await createAdmin();
    const A = await klass('IELTS K1', 2);
    const B = await klass('IELTS K2', 1);
    const C = await klass('IELTS K3', 1);
    const body = { classA: String(A.c._id), classB: String(B.c._id), startDay: vnDay(0), endDay: vnDay(6), reward: 20, note: 'Cố lên!' };

    // a teacher can watch but not create
    expect((await request(app).post('/api/admin/shop/class-duels').set(auth(A.teacher)).send(body)).status).toBe(403);

    const res = await request(app).post('/api/admin/shop/class-duels').set(auth(admin)).send(body);
    expect(res.status).toBe(200);
    expect(res.body.duel).toMatchObject({ phase: 'live', reward: 20, a: { name: 'IELTS K1', members: 2 }, b: { name: 'IELTS K2', members: 1 } });
    expect(await Message.countDocuments({ fromName: '🏫 Đấu lớp' })).toBe(3);

    // the same class again in the same days is refused
    const clash = await request(app).post('/api/admin/shop/class-duels').set(auth(admin))
      .send({ ...body, classB: String(C.c._id) });
    expect(clash.status).toBe(400);
    expect(clash.body.message).toMatch(/trùng thời gian/);

    const list = await request(app).get('/api/admin/shop/class-duels').set(auth(A.teacher));
    expect(list.status).toBe(200);
    expect(list.body.duels).toHaveLength(1);

    const mine = await request(app).get('/api/shop/class-duels').set(auth(B.students[0]));
    expect(mine.body.duels).toHaveLength(1);
    expect(mine.body.duels[0]).toMatchObject({ mySide: 'b', phase: 'live' });
    expect((await request(app).get('/api/shop/class-duels').set(auth(C.students[0]))).body.duels).toEqual([]);

    const id = res.body.duel._id;
    expect((await request(app).post(`/api/admin/shop/class-duels/${id}/cancel`).set(auth(A.teacher))).status).toBe(403);
    expect((await request(app).post(`/api/admin/shop/class-duels/${id}/cancel`).set(auth(admin))).status).toBe(200);
    expect((await ClassDuel.findById(id).lean()).status).toBe('cancelled');
    expect((await request(app).post(`/api/admin/shop/class-duels/${id}/cancel`).set(auth(admin))).status).toBe(404);
    expect((await request(app).get('/api/shop/class-duels').set(auth(A.students[0]))).body.duels).toEqual([]);
  });

  test('bad input is a 400 with a Vietnamese reason', async () => {
    const admin = await createAdmin();
    const A = await klass('Lớp A', 1);
    const res = await request(app).post('/api/admin/shop/class-duels').set(auth(admin))
      .send({ classA: String(A.c._id), classB: String(A.c._id), startDay: vnDay(0), endDay: vnDay(2) });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Chọn hai lớp khác nhau.');
  });
});
