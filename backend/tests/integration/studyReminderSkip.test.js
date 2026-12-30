// "Bỏ qua" the study-reminder banner with 🔥 — services/studyReminderService.js
const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const { skipPrice } = require('../../services/studyReminderService');
const { createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const student = (extra) => createStudent({ extra: { flameWalletGranted: true, ...extra } });
const pay = (u, price) => request(app).post('/api/shop/reminder-skip').set(auth(u)).send({ price });
const me = async (u) => (await request(app).get('/api/auth/me').set(auth(u))).body.user;

test('price: 10, then ×1.5 each time', () => {
  expect([0, 1, 2, 3, 4].map(skipPrice)).toEqual([10, 15, 23, 34, 51]);
  expect(skipPrice(undefined)).toBe(10);
});

test('pays, hides the banner, and a new reminder brings it back at 15', async () => {
  const s = await student({ flameWallet: 30, studyReminderCount: 3 });
  const t = await createTeacher();
  expect(await me(s)).toMatchObject({ studyReminderSkipped: false, studyReminderSkipPrice: 10 });
  const state = await request(app).get('/api/shop/reminder-skip').set(auth(s));
  expect(state.body).toMatchObject({ success: true, price: 10, wallet: 30 });

  expect((await pay(s, 10)).body).toMatchObject({ success: true, wallet: 20, nextPrice: 15 });
  expect(await me(s)).toMatchObject({ studyReminderCount: 3, studyReminderSkipped: true });
  expect((await pay(s, 15)).body.code).toBe('no_reminder');

  await request(app).post(`/api/admin/users/${s._id}/remind`).set(auth(t)).send({}).expect(200);
  expect(await me(s)).toMatchObject({ studyReminderCount: 4, studyReminderSkipped: false, studyReminderSkipPrice: 15 });
  expect((await pay(s, 10)).body.code).toBe('price_changed');
  expect((await pay(s, 15)).body).toMatchObject({ success: true, wallet: 5 });
});

test('refused: too little 🔥, or no banner showing', async () => {
  const poor = await student({ flameWallet: 9, studyReminderCount: 3 });
  const res = await pay(poor, 10);
  expect(res.status).toBe(400);
  expect(res.body).toMatchObject({ code: 'not_enough', wallet: 9, price: 10 });
  const calm = await student({ flameWallet: 50, studyReminderCount: 2 });
  expect((await pay(calm, 10)).body.code).toBe('no_reminder');
  expect((await User.findById(calm._id).lean()).flameWallet).toBe(50);
});

test('double click pays once', async () => {
  const s = await student({ flameWallet: 100, studyReminderCount: 5 });
  const r = await Promise.all([pay(s, 10), pay(s, 10), pay(s, 10)]);
  expect(r.filter((x) => x.body.success)).toHaveLength(1);
  expect(await User.findById(s._id).lean()).toMatchObject({ flameWallet: 90, studyReminderSkips: 1 });
});

test('admin reset clears the skip mark, so 3 fresh reminders show again', async () => {
  const s = await student({ flameWallet: 100, studyReminderCount: 5 });
  const t = await createTeacher();
  await pay(s, 10);
  await request(app).post(`/api/admin/users/${s._id}/reset-reminders`).set(auth(t)).expect(200);
  await User.updateOne({ _id: s._id }, { $set: { studyReminderCount: 3 } });
  expect(await me(s)).toMatchObject({ studyReminderSkipped: false, studyReminderSkipPrice: 15 });
});
