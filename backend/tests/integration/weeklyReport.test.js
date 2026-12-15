'use strict';

// 📊 Báo cáo tuần (2026-12-15): Sunday 19:00 the student gets the week in
// Hộp thư, linked parents on the parent page (+ email); once per week. Admin
// previews any week at /admin/users/:id/weekly-report.

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../app');
const { createPremiumStudent, createTeacher, createUser, signTokenFor } = require('../factories/userFactory');
const { createClassGroup, enrollStudent } = require('../factories/classFactory');
const Message = require('../../models/Message');
const ParentLink = require('../../models/ParentLink');
const ParentNotification = require('../../models/ParentNotification');
const OnlineSession = require('../../models/OnlineSession');
const TestAttempt = require('../../models/TestAttempt');
const emailService = require('../../services/emailService');
const weekly = require('../../services/weeklyReportService');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const VN = 7 * 3600e3;
const today = () => new Date(Date.now() + VN).toISOString().slice(0, 10);

beforeEach(() => { jest.spyOn(emailService, 'sendEmail').mockResolvedValue(true); });
afterEach(() => jest.restoreAllMocks());

async function setup() {
  await createUser({ role: 'admin' });
  const teacher = await createTeacher();
  const cls = await createClassGroup({ teacherId: teacher._id, name: 'Lớp tối' });
  const student = await createPremiumStudent({ firstName: 'Minh', lastName: 'Trần' });
  const idle = await createPremiumStudent({ firstName: 'An' });
  await enrollStudent(cls, student);
  await enrollStudent(cls, idle);
  const parent = await createUser({ role: 'parent' });
  await ParentLink.create({ parentId: parent._id, studentId: student._id, relation: 'mother' });
  const now = new Date();
  await OnlineSession.create({ userId: student._id, sid: 's1', day: today(), startedAt: now, endedAt: now, activeSeconds: 75 * 60 });
  await TestAttempt.collection.insertOne({
    userId: new mongoose.Types.ObjectId(String(student._id)), status: 'completed', bandScore: 6.5, endTime: now,
  });
  return { teacher, student, idle, parent };
}

test('runWeek: the student gets the week in Hộp thư, the parent a "con" version; a second run sends nothing', async () => {
  const { student, idle, parent } = await setup();
  const out = await weekly.runWeek();
  expect(out).toMatchObject({ students: 2, parents: 1, total: 2 });

  const subject = weekly.subjectFor(weekly.currentWeekStart());
  const msg = await Message.findOne({ toId: student._id, subject }).lean();
  expect(msg.type).toBe('reminder');
  expect(msg.body).toContain('Chào Minh');
  expect(msg.body).toContain('1 giờ 15 phút');
  expect(msg.body).toContain('Reading 6.5');
  expect(msg.body).toContain('1/7 ngày');

  const idleMsg = await Message.findOne({ toId: idle._id, subject }).lean();
  expect(idleMsg.body).toContain('chưa luyện tập');

  const pn = await ParentNotification.findOne({ parentId: parent._id }).lean();
  expect(pn.kind).toBe('weekly_report');
  expect(pn.title).toContain('Minh Trần');
  expect(pn.body).toContain('Con mới luyện tập 1/7 ngày');
  expect(emailService.sendEmail).toHaveBeenCalledTimes(1);

  expect(await weekly.runWeek()).toMatchObject({ students: 0, parents: 0 });
  expect(await Message.countDocuments({ subject })).toBe(2);
});

test('admin preview: this week by default, an earlier week on ?week=, never a future one; staff only', async () => {
  const { teacher, student } = await setup();
  const res = await request(app).get(`/api/admin/users/${student._id}/weekly-report`).set(H(teacher));
  expect(res.status).toBe(200);
  expect(res.body.report.weekStart).toBe(weekly.currentWeekStart());
  expect(res.body.currentWeek).toBe(weekly.currentWeekStart());
  expect(res.body.text).toContain('Reading 6.5');
  expect(res.body.parentText).toContain('Con');

  const prev = new Date(new Date(`${res.body.currentWeek}T00:00:00Z`).getTime() - 7 * 864e5).toISOString().slice(0, 10);
  const old = await request(app).get(`/api/admin/users/${student._id}/weekly-report?week=${prev}`).set(H(teacher));
  expect(old.body.report.weekStart).toBe(prev);
  expect(old.body.text).toContain('chưa có bài nào');

  const next = new Date(new Date(`${res.body.currentWeek}T00:00:00Z`).getTime() + 7 * 864e5).toISOString().slice(0, 10);
  expect((await request(app).get(`/api/admin/users/${student._id}/weekly-report?week=${next}`).set(H(teacher))).status).toBe(400);
  expect((await request(app).get(`/api/admin/users/${student._id}/weekly-report`).set(H(student))).status).toBe(403);
});
