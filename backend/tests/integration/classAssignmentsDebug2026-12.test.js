// 2026-12-06 debug pass — admin Lớp học → Giao bài tập
// (routes/classAssignments.js → controllers/assignment.controller.js).
const request = require('supertest');
const app = require('../../app');
const { createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');
const Assignment = require('../../models/Assignment');
const Message = require('../../models/Message');
const mediaStore = require('../../services/mediaStore');
const r2Service = require('../../services/r2Service');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const LINK = { kind: 'external', url: 'https://example.com/hw', title: 'Bài đọc thêm' };

async function setup(nStudents = 2) {
  const teacher = await createTeacher();
  const cls = await createClassGroup({ teacher });
  const students = [];
  for (let i = 0; i < nStudents; i += 1) {
    const s = await createStudent();
    await enrollStudent(cls, s);
    students.push(s);
  }
  const base = `/api/classes/${cls._id}/assignments`;
  return { teacher, cls, students, base };
}

afterEach(() => jest.restoreAllMocks());

describe('Tạo bài tập — sent twice', () => {
  test('the same form sent again (lost response / double click) gives ONE assignment and one inbox notice each', async () => {
    const { teacher, cls, students, base } = await setup(2);
    const body = { title: 'Assignment 06/12', resources: [LINK], clientKey: 'form-open-abc12345' };
    const [a, b] = await Promise.all([
      request(app).post(base).set(auth(teacher)).send(body),
      request(app).post(base).set(auth(teacher)).send(body),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(String(a.body.assignment._id)).toBe(String(b.body.assignment._id));
    const again = await request(app).post(base).set(auth(teacher)).send(body);
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);

    expect(await Assignment.countDocuments({ classId: cls._id })).toBe(1);
    for (const s of students) expect(await Message.countDocuments({ toId: s._id })).toBe(1);

    // another opening of the form = another assignment
    const other = await request(app).post(base).set(auth(teacher)).send({ ...body, clientKey: 'form-open-def67890' });
    expect(other.status).toBe(201);
    expect(await Assignment.countDocuments({ classId: cls._id })).toBe(2);
  });

  test('the inbox notice failing does not answer "error" for an assignment that was given', async () => {
    const { teacher, cls, base } = await setup(1);
    jest.spyOn(Message, 'insertMany').mockRejectedValueOnce(new Error('mongo down'));
    const res = await request(app).post(base).set(auth(teacher)).send({ title: 'Bài 1', resources: [LINK] });
    expect(res.status).toBe(201);
    expect(await Assignment.countDocuments({ classId: cls._id })).toBe(1);
  });
});

describe('Tạo / sửa bài tập — bad input', () => {
  test('a garbled deadline is refused, not saved as "no deadline"', async () => {
    const { teacher, cls, base } = await setup(0);
    for (const deadline of ['ngày mai', { $gt: '' }, '0202-12-06T10:00']) {
      const res = await request(app).post(base).set(auth(teacher)).send({ title: 'X', resources: [LINK], deadline });
      expect([JSON.stringify(deadline), res.status]).toEqual([JSON.stringify(deadline), 400]);
    }
    expect(await Assignment.countDocuments({ classId: cls._id })).toBe(0);

    const ok = await request(app).post(base).set(auth(teacher)).send({ title: 'X', resources: [LINK], deadline: '2026-12-20T21:00' });
    expect(ok.status).toBe(201);
    const id = ok.body.assignment._id;
    const before = (await Assignment.findById(id).lean()).deadline;
    expect(before.toISOString()).toBe('2026-12-20T14:00:00.000Z');

    const bad = await request(app).put(`${base}/${id}`).set(auth(teacher)).send({ deadline: 'abc', title: 'Đổi tên' });
    expect(bad.status).toBe(400);
    const after = await Assignment.findById(id).lean();
    expect(after.deadline.toISOString()).toBe(before.toISOString());
    expect(after.title).toBe('X'); // nothing of the bad request was applied

    // emptying the box still removes the deadline on purpose
    const cleared = await request(app).put(`${base}/${id}`).set(auth(teacher)).send({ deadline: '' });
    expect(cleared.status).toBe(200);
    expect((await Assignment.findById(id).lean()).deadline).toBeNull();
  });

  test('title: emptied on edit → Vietnamese 400; a very long one is cut to 200, not a raw validation error', async () => {
    const { teacher, base } = await setup(0);
    const long = 'Bài tập rất dài '.repeat(30);
    const res = await request(app).post(base).set(auth(teacher)).send({ title: long, instruction: 'x'.repeat(5000), resources: [LINK] });
    expect(res.status).toBe(201);
    const a = await Assignment.findById(res.body.assignment._id).lean();
    expect(a.title.length).toBeLessThanOrEqual(200);
    expect(a.instruction.length).toBe(4000);

    const empty = await request(app).put(`${base}/${a._id}`).set(auth(teacher)).send({ title: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.body.message).toBe('Tên bài tập là bắt buộc');
    expect((await request(app).post(base).set(auth(teacher)).send({ title: { a: 1 }, resources: [LINK] })).status).toBe(400);
  });

  test('a null / non-object resource is a clear 400', async () => {
    const { teacher, base } = await setup(0);
    for (const resources of [[null], ['abc'], [[1]]]) {
      const res = await request(app).post(base).set(auth(teacher)).send({ title: 'X', resources });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Tài nguyên không hợp lệ');
    }
  });

  test('catalog: ?topic given twice is no 500', async () => {
    const { teacher } = await setup(0);
    const res = await request(app).get('/api/classes/resources/catalog?type=speaking&part=1&topic=a&topic=b&search=x&search=y').set(auth(teacher));
    expect(res.status).toBe(200);
  });
});

describe('Xoá bài tập — uploaded images', () => {
  // R2 is off in tests: pretend "https://cdn.test/<key>" are our R2 URLs.
  function fakeR2() {
    jest.spyOn(r2Service, 'keyOf').mockImplementation((u) => (typeof u === 'string' && u.startsWith('https://cdn.test/') ? u.slice('https://cdn.test/'.length) : null));
  }
  const img = (url, publicId = '') => ({ kind: 'image', title: 'Ảnh', images: [{ url, publicId }] });

  test('only this feature\'s own uploads go, never another file the item pointed at', async () => {
    fakeR2();
    const destroy = jest.spyOn(mediaStore, 'destroy').mockResolvedValue(0);
    const { teacher, base } = await setup(0);
    const res = await request(app).post(base).set(auth(teacher)).send({
      title: 'Ảnh', resources: [
        img('https://cdn.test/assignments/own1.jpg'),
        img('https://cdn.test/listening/audio/cam18-t1.mp3'), // someone else's file
        img('https://res.cloudinary.com/x/image/upload/v1/foo.jpg', 'reading/covers/foo'), // not ours either
        img('https://res.cloudinary.com/x/image/upload/v1/a.jpg', 'assignments/old-cld'),
      ],
    });
    expect(res.status).toBe(201);
    const del = await request(app).delete(`${base}/${res.body.assignment._id}`).set(auth(teacher));
    expect(del.status).toBe(200);
    const sent = destroy.mock.calls.flatMap(([items]) => items);
    expect(sent).toEqual(expect.arrayContaining([
      expect.objectContaining({ url: 'https://cdn.test/assignments/own1.jpg' }),
      expect.objectContaining({ publicId: 'assignments/old-cld' }),
    ]));
    expect(sent).toHaveLength(2);
  });

  test('a photo another assignment still shows is kept', async () => {
    fakeR2();
    const destroy = jest.spyOn(mediaStore, 'destroy').mockResolvedValue(0);
    const { teacher, base } = await setup(0);
    const shared = img('https://cdn.test/assignments/shared.jpg');
    const a1 = await request(app).post(base).set(auth(teacher)).send({ title: 'Lớp A', resources: [shared] });
    await request(app).post(base).set(auth(teacher)).send({ title: 'Lớp A lần 2', resources: [shared] });
    await request(app).delete(`${base}/${a1.body.assignment._id}`).set(auth(teacher));
    expect(destroy.mock.calls.flatMap(([items]) => items)).toHaveLength(0);
  });

  test('an upload batch failing part-way removes the files it already stored', async () => {
    const { teacher, base } = await setup(0);
    jest.spyOn(mediaStore, 'uploadImage')
      .mockResolvedValueOnce({ url: 'https://cdn.test/assignments/1.png', publicId: 'assignments/1.png' })
      .mockRejectedValueOnce(new Error('R2 down'));
    const destroy = jest.spyOn(mediaStore, 'destroy').mockResolvedValue(1);
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const res = await request(app).post(`${base}/images`).set(auth(teacher))
      .attach('images', png, { filename: 'a.png', contentType: 'image/png' })
      .attach('images', png, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(500);
    expect(destroy).toHaveBeenCalledWith([expect.objectContaining({ publicId: 'assignments/1.png' })]);
  });
});
