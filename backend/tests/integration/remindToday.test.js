'use strict';

// 🔔 Cần nhắc hôm nay (admin /remind-today, 2026-12-15): which students of
// the teacher's classes need a nudge, why, and the one-click Hộp thư reminder.

const request = require('supertest');
const app = require('../../app');
const { createPremiumStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent, createAssignment } = require('../factories/classFactory');
const Message = require('../../models/Message');
const User = require('../../models/User');
const VocabDailySettings = require('../../models/VocabDailySettings');
const ClassGroup = require('../../models/ClassGroup');
const { bookKeyForBand } = require('../../utils/levelVocabBooks');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const DAY = 864e5;
const VN = 7 * 3600e3;
const realNow = Date.now.bind(Date);
// 10:00 VN today — session 1 (04:00) owed, session 2 (12:30) not yet
const tenAm = () => Math.floor((realNow() + VN) / DAY) * DAY - VN + 10 * 3600e3;

beforeEach(() => {
  VocabDailySettings.clearCache();
  const offset = tenAm() - realNow();
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
});
afterEach(() => jest.restoreAllMocks());

async function setup() {
  const teacher = await createTeacher({ firstName: 'Lan', lastName: 'Cô' });
  const cls = await createClassGroup({ teacherId: teacher._id, name: 'IELTS 6.5 tối 2-4-6' });
  await ClassGroup.updateOne({ _id: cls._id }, { $set: { vocabLevelKey: bookKeyForBand(undefined) } });
  const lazy = await createPremiumStudent({ firstName: 'Minh' });
  const good = await createPremiumStudent({ firstName: 'An' });
  await User.updateMany({ _id: { $in: [lazy._id, good._id] } }, { $set: { lastSeen: new Date(Date.now() - 5 * DAY) } });
  await User.updateOne({ _id: good._id }, { $set: { lastSeen: new Date() } });
  await enrollStudent(cls, lazy);
  await enrollStudent(cls, good);
  await createAssignment(cls, { title: 'Reading Cam 18 Test 1', deadline: new Date(Date.now() - DAY) });
  return { teacher, cls, lazy, good };
}

test('lists each student with their reasons; a teacher only sees their own classes', async () => {
  const { teacher, cls, lazy } = await setup();
  const res = await request(app).get('/api/admin/remind-today').set(H(teacher));
  expect(res.status).toBe(200);
  expect(res.body.classes).toEqual([{ id: String(cls._id), name: 'IELTS 6.5 tối 2-4-6' }]);
  const minh = res.body.students.find((s) => s.id === String(lazy._id));
  const keys = minh.reasons.map((r) => r.key).sort();
  expect(keys).toEqual(['hw_overdue', 'inactive', 'roadmap_none', 'vocab']);
  expect(minh.reasons.find((r) => r.key === 'hw_overdue').detail).toContain('Reading Cam 18 Test 1');
  expect(minh.reasons.find((r) => r.key === 'inactive').days).toBe(5);
  expect(res.body.counts).toMatchObject({ vocab: 2, hw_overdue: 2, inactive: 1 });

  const other = await createTeacher();
  const mine = await request(app).get('/api/admin/remind-today').set(H(other));
  expect(mine.body.students).toEqual([]);
  expect((await request(app).get(`/api/admin/remind-today?classId=${cls._id}`).set(H(other))).status).toBe(403);
  expect((await request(app).get('/api/admin/remind-today?classId=junk').set(H(other))).status).toBe(400);
  const admin = await createAdmin();
  expect((await request(app).get('/api/admin/remind-today').set(H(admin))).body.students.length).toBe(2);
  expect((await request(app).get('/api/admin/remind-today').set(H(lazy))).status).toBe(403);
});

test('"Gửi nhắc" sends each student their own reasons + the note; the list then shows "đã nhắc"', async () => {
  const { teacher, lazy } = await setup();
  const res = await request(app).post('/api/admin/remind-today/send').set(H(teacher))
    .send({ studentIds: [String(lazy._id)], note: 'Tối nay cô kiểm tra nhé.' });
  expect(res.body).toMatchObject({ success: true, sent: 1, skipped: 0 });
  const msg = await Message.findOne({ toId: lazy._id }).lean();
  expect(msg).toMatchObject({ subject: '⏰ Nhắc học hôm nay', type: 'reminder', fromName: 'Lan Cô' });
  expect(msg.body).toContain('Chào Minh');
  expect(msg.body).toContain('/app/vocab-daily');
  expect(msg.body).toContain('Reading Cam 18 Test 1');
  expect(msg.body).toContain('Tối nay cô kiểm tra nhé.');

  const list = await request(app).get('/api/admin/remind-today').set(H(teacher));
  expect(list.body.students.find((s) => s.id === String(lazy._id)).reminded).toMatchObject({ by: 'Lan Cô' });
});

test('send refuses students outside the teacher\'s classes, empty picks and long notes', async () => {
  const { lazy } = await setup();
  const other = await createTeacher();
  expect((await request(app).post('/api/admin/remind-today/send').set(H(other)).send({ studentIds: [String(lazy._id)] })).status).toBe(403);
  expect((await request(app).post('/api/admin/remind-today/send').set(H(other)).send({ studentIds: [] })).status).toBe(400);
  expect((await request(app).post('/api/admin/remind-today/send').set(H(other)).send({ studentIds: [String(lazy._id)], note: 'x'.repeat(501) })).status).toBe(400);
  expect(await Message.countDocuments({ toId: lazy._id })).toBe(0);
});
