// 2026-12-06 debug pass ③ — Trang chủ + Hồ sơ + Lịch sử Review.
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../app');
const User = require('../../models/User');
const AttemptReview = require('../../models/AttemptReview');
const mediaStore = require('../../services/mediaStore');
const r2Service = require('../../services/r2Service');
const { createStudent, signTokenFor } = require('../factories/userFactory');

const put = (user, body) => request(app).put('/api/user/profile')
  .set('Authorization', `Bearer ${signTokenFor(user)}`).send(body);

describe('PUT /api/user/profile — Hồ sơ → Chỉnh sửa', () => {
  test('an exam date that has since passed does not block saving the name / bio', async () => {
    // saved back when it was still ahead; the form sends it again on every save
    const student = await createStudent({ extra: { targetExamDate: new Date('2025-03-10') } });
    const res = await put(student, { firstName: 'Lan', bio: 'Hello', targetExamDate: '2025-03-10' });
    expect(res.status).toBe(200);
    const fromDb = await User.findById(student._id).lean();
    expect(fromDb.bio).toBe('Hello');
    expect(fromDb.targetExamDate.toISOString().slice(0, 10)).toBe('2025-03-10');
  });

  test('choosing a NEW past date is still refused, in Vietnamese', async () => {
    const student = await createStudent({ extra: { targetExamDate: new Date('2025-03-10') } });
    const res = await put(student, { targetExamDate: '2025-04-01' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Ngày thi dự kiến đã qua/);
  });

  test('validation messages are Vietnamese (shown to the student as is)', async () => {
    const student = await createStudent();
    expect((await put(student, { targetBand: 15 })).body.message).toMatch(/Band mục tiêu phải từ 4 đến 9/);
    expect((await put(student, { targetExamDate: 'abc' })).body.message).toMatch(/Ngày thi dự kiến không hợp lệ/);
    expect((await put(student, { bio: { x: 1 } })).body.message).toMatch(/Giới thiệu không hợp lệ/);
    const obj = await put(student, { targetExamDate: { $gt: '' } });
    expect(obj.status).toBe(400);
  });
});

describe('POST /api/user/avatar — the replaced picture is removed', () => {
  afterEach(() => jest.restoreAllMocks());

  test('old R2 avatar deleted, other files and shared ones kept', async () => {
    const BASE = 'https://cdn.test';
    jest.spyOn(r2Service, 'keyOf').mockImplementation((u) => (typeof u === 'string' && u.startsWith(`${BASE}/`) ? u.slice(BASE.length + 1) : null));
    const destroy = jest.spyOn(mediaStore, 'destroy').mockResolvedValue(1);
    let n = 0;
    jest.spyOn(mediaStore, 'uploadAvatar').mockImplementation(async () => {
      n += 1;
      return { url: `${BASE}/avatars/new${n}.webp`, publicId: `avatars/new${n}.webp` };
    });
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const upload = (u) => request(app).post('/api/user/avatar')
      .set('Authorization', `Bearer ${signTokenFor(u)}`).send({ imageBase64: png });
    const wait = () => new Promise((r) => setTimeout(r, 50));

    const a = await createStudent({ extra: { avatar: `${BASE}/avatars/old.webp` } });
    expect((await upload(a)).status).toBe(200);
    await wait();
    expect(destroy).toHaveBeenCalledWith([`${BASE}/avatars/old.webp`]);

    // not one of ours (a Listening file / Cloudinary picture) → left alone
    destroy.mockClear();
    const b = await createStudent({ extra: { avatar: `${BASE}/listening/audio.mp3` } });
    await upload(b);
    const c = await createStudent({ extra: { avatar: 'https://res.cloudinary.com/x/avatars/y.jpg' } });
    await upload(c);
    // another account still shows the same file → kept
    const shared = `${BASE}/avatars/shared.webp`;
    const d = await createStudent({ extra: { avatar: shared } });
    await createStudent({ extra: { avatar: shared } });
    await upload(d);
    await wait();
    expect(destroy).not.toHaveBeenCalled();
    expect((await User.findById(d._id).lean()).avatar).toMatch(/avatars\/new\d\.webp$/);
  });
});

describe('GET /api/review/history — My Mistakes filters', () => {
  async function review(userId, completedAt, attemptType = 'reading') {
    return AttemptReview.create({
      userId, attemptType, attemptId: new mongoose.Types.ObjectId(), status: 'completed', completedAt,
      mistakes: [{ questionNumber: 1 }],
    });
  }
  const get = (u, qs) => request(app).get(`/api/review/history?${qs}`).set('Authorization', `Bearer ${signTokenFor(u)}`);

  test('"Từ ngày" = "Đến ngày" = one day lists that whole day (Vietnam time)', async () => {
    const s = await createStudent();
    await review(s._id, new Date('2026-11-20T00:30:00+07:00')); // early morning VN
    await review(s._id, new Date('2026-11-20T21:00:00+07:00')); // evening VN
    await review(s._id, new Date('2026-11-21T00:10:00+07:00')); // next day
    await review(s._id, new Date('2026-11-19T23:50:00+07:00')); // day before
    const res = await get(s, 'from=2026-11-20&to=2026-11-20');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
  });

  test('junk page / limit / attemptType / dates do not 500 or return everything', async () => {
    const s = await createStudent();
    for (let i = 0; i < 3; i++) await review(s._id, new Date(Date.now() - i * 60000), i ? 'listening' : 'reading');
    let res = await get(s, 'page=abc&limit=abc');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, total: 3 });
    res = await get(s, 'limit=100000');
    expect(res.body.limit).toBe(50);
    res = await get(s, 'limit=0');
    expect(res.body.limit).toBeGreaterThan(0);
    res = await get(s, 'attemptType[$ne]=reading');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    res = await get(s, 'attemptType=reading&from=not-a-date&to=2026-13-45');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
  });
});
