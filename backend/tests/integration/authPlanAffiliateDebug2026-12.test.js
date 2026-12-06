// 2026-12-06 debug pass ⑤ — đăng nhập / Quên mật khẩu, Yêu cầu nâng cấp
// Premium (student + admin), Affiliate. Each test failed on the code before
// the pass.
process.env.EMAIL_USER = '';
process.env.EMAIL_PASS = '';

const request = require('supertest');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');
const app = require('../../app');
const config = require('../../config');
const User = require('../../models/User');
const Message = require('../../models/Message');
const UpgradeRequest = require('../../models/UpgradeRequest');
const { createStudent, createAdmin, signTokenFor, unique } = require('../factories/userFactory');
const { createUpgradeRequest } = require('../factories/contentFactory');

const bearer = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });

describe('Quên mật khẩu', () => {
  afterEach(() => { config.email.user = ''; config.email.pass = ''; });

  test('an address typed with capitals / spaces still gets the code, and a numeric OTP verifies', async () => {
    const email = `${unique('lan')}@gmail.com`; // stored lowercased, like every sign-up
    const user = await createStudent({ email });
    config.email.user = 'bot@test.local'; config.email.pass = 'x';

    const typed = `  ${email.replace(/^l/, 'L').replace('@gmail', '@Gmail')} `;
    const res = await request(app).post('/api/auth/forgot-password').send({ email: typed });
    expect(res.status).toBe(200);
    const withOtp = await User.findById(user._id);
    expect(withOtp.resetOTP).toMatch(/^\d{6}$/); // was: nobody found, no code made

    const v = await request(app).post('/api/auth/verify-otp').send({ email: typed, otp: Number(withOtp.resetOTP) });
    expect(v.status).toBe(200);
    expect(v.body.resetToken).toBeTruthy();
  });

  test('a failed email send is reported, not "Mã xác nhận đã được gửi"', async () => {
    const user = await createStudent();
    config.email.user = 'bot@test.local'; config.email.pass = 'x';
    nodemailer.createTransport.mockImplementationOnce(() => ({ sendMail: jest.fn().mockRejectedValue(new Error('SMTP down')) }));
    const res = await request(app).post('/api/auth/forgot-password').send({ email: user.email });
    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  test('a wrongly-shaped OTP does not use up one of the 5 tries', async () => {
    const user = await createStudent();
    await User.updateOne({ _id: user._id }, { resetOTP: '123456', resetOTPExpires: new Date(Date.now() + 600000), resetOTPAttempts: 0 });
    const res = await request(app).post('/api/auth/verify-otp').send({ email: user.email, otp: { $ne: 'x' } });
    expect(res.status).toBe(400);
    expect((await User.findById(user._id)).resetOTPAttempts).toBe(0);
  });
});

describe('Yêu cầu nâng cấp Premium', () => {
  test('approve tells the student in Hộp thư', async () => {
    const admin = await createAdmin();
    const student = await createStudent();
    const r = await createUpgradeRequest({ userId: student._id, months: 3 });
    const res = await request(app).put(`/api/admin/upgrade-requests/${r._id}/approve`).set(bearer(admin)).send({});
    expect(res.status).toBe(200);
    const msg = await Message.findOne({ toId: student._id });
    expect(msg).toBeTruthy();
    expect(msg.subject).toMatch(/Premium/);
    expect(msg.body).toMatch(/3 tháng/);
  });

  test('reject sends the reason to the student (the form said "hiện cho học viên")', async () => {
    const admin = await createAdmin();
    const student = await createStudent();
    const r = await createUpgradeRequest({ userId: student._id, months: 1 });
    const res = await request(app).put(`/api/admin/upgrade-requests/${r._id}/reject`).set(bearer(admin)).send({ adminNote: 'Chưa nhận được chuyển khoản' });
    expect(res.status).toBe(200);
    expect((await UpgradeRequest.findById(r._id)).status).toBe('rejected');
    const msg = await Message.findOne({ toId: student._id });
    expect(msg?.body).toMatch(/Chưa nhận được chuyển khoản/);
    // and it cannot be rejected again
    const again = await request(app).put(`/api/admin/upgrade-requests/${r._id}/reject`).set(bearer(admin)).send({});
    expect(again.status).toBe(400);
  });

  test('malformed ids are 404, not 500', async () => {
    const admin = await createAdmin();
    for (const kind of ['approve', 'reject']) {
      const res = await request(app).put(`/api/admin/upgrade-requests/not-an-id/${kind}`).set(bearer(admin)).send({});
      expect(res.status).toBe(404);
    }
  });

  test('list: junk page/limit/status do not 500', async () => {
    const admin = await createAdmin();
    const student = await createStudent();
    await createUpgradeRequest({ userId: student._id });
    const res = await request(app).get('/api/admin/upgrade-requests?page=0&limit=-5&status=bogus').set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.requests.length).toBeGreaterThan(0);
  });

  test('admin plan grant refuses junk months instead of an Invalid Date 500', async () => {
    const admin = await createAdmin();
    const student = await createStudent();
    const res = await request(app).put(`/api/admin/users/${student._id}/plan`).set(bearer(admin)).send({ plan: 'premium', months: 'abc' });
    expect(res.status).toBe(400);
    expect((await User.findById(student._id)).plan).toBe('free');
  });

  test('a student request with a non-text note is saved, not a 500', async () => {
    const student = await createStudent();
    const res = await request(app).post('/api/upgrade/request').set(bearer(student)).send({ months: 1, note: { x: 1 } });
    expect(res.status).toBe(201);
    expect(res.body.request.note).toBe('');
  });
});

describe('Affiliate', () => {
  test('"Đăng ký qua link" counts everyone, not just the 200 rows listed', async () => {
    const referrer = await createStudent();
    const now = new Date();
    await User.collection.insertMany(Array.from({ length: 205 }, (_, i) => ({
      _id: new mongoose.Types.ObjectId(), username: unique(`ref${i}x`), email: `${unique(`ref${i}x`)}@test.local`,
      role: 'student', referredBy: referrer._id, referredAt: now, createdAt: now, updatedAt: now,
    })));
    const res = await request(app).get('/api/affiliate/me').set(bearer(referrer));
    expect(res.status).toBe(200);
    expect(res.body.referrals).toHaveLength(200);
    expect(res.body.stats.signups).toBe(205);
  });
});
