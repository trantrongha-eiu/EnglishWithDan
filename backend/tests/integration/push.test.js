'use strict';

// 🔔 Web Push (user request 2026-12-15): subscribe / prefs / test, every new
// Hộp thư message pushed to the recipient, quiet hours, dead devices
// removed, and the reminder cron (phiên từ vựng mở + lộ trình tối) sending
// once per slot. The push service itself is mocked (webpush.sendNotification).

const request = require('supertest');
const webpush = require('web-push');
const app = require('../../app');
const config = require('../../config');
const { createPremiumStudent, createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');
const PushSubscription = require('../../models/PushSubscription');
const Message = require('../../models/Message');
const VocabDailySettings = require('../../models/VocabDailySettings');
const ClassGroup = require('../../models/ClassGroup');
const ClassEnrollment = require('../../models/ClassEnrollment');
const { bookKeyForBand } = require('../../utils/levelVocabBooks');
const { runReminders } = require('../../cron/pushReminders');

const H = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const DAY = 864e5;
const VN = 7 * 3600e3;
const realNow = Date.now.bind(Date);
const vnTodayAt = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Math.floor((realNow() + VN) / DAY) * DAY - VN + (h * 60 + m) * 60e3;
};
let clockOffset = 0;
const setClock = (hhmm) => { clockOffset = vnTodayAt(hhmm) - realNow(); };
const flush = () => new Promise((r) => setTimeout(r, 50));
let n = 0;
const fakeSub = () => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/test-${++n}-abcdefgh`,
  keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
});

const savedKeys = { ...config.push };
beforeAll(() => {
  const keys = webpush.generateVAPIDKeys();
  config.push.publicKey = keys.publicKey;
  config.push.privateKey = keys.privateKey;
});
afterAll(() => { Object.assign(config.push, savedKeys); });

let sent;
beforeEach(() => {
  sent = [];
  jest.spyOn(webpush, 'sendNotification').mockImplementation(async (sub, data) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(data) }); return { statusCode: 201 }; });
  jest.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffset);
  setClock('10:00');
  VocabDailySettings.clearCache();
});
afterEach(() => { jest.restoreAllMocks(); clockOffset = 0; });

async function subscribed(user = null) {
  const u = user || await createPremiumStudent();
  const sub = fakeSub();
  const res = await request(app).post('/api/push/subscribe').set(H(u)).set('User-Agent', 'Mozilla/5.0 (iPhone) Mobile').send({ subscription: sub });
  expect(res.status).toBe(200);
  return { u, sub };
}

describe('/api/push', () => {
  test('subscribe → status lists the device; junk is refused; unsubscribe removes it', async () => {
    const { u, sub } = await subscribed();
    let st = await request(app).get('/api/push/status').set(H(u));
    expect(st.body).toMatchObject({ enabled: true, publicKey: config.push.publicKey, prefs: { reminders: true, messages: true } });
    expect(st.body.devices).toEqual([expect.objectContaining({ device: 'mobile' })]);

    expect((await request(app).post('/api/push/subscribe').set(H(u)).send({ subscription: { endpoint: 'http://x', keys: {} } })).status).toBe(400);
    expect((await request(app).post('/api/push/subscribe').set(H(u)).send({})).status).toBe(400);

    // the same browser later signed in as someone else: it is theirs now
    const other = await createStudent();
    await request(app).post('/api/push/subscribe').set(H(other)).send({ subscription: sub });
    expect(await PushSubscription.countDocuments({ userId: u._id })).toBe(0);

    await request(app).post('/api/push/unsubscribe').set(H(other)).send({ endpoint: sub.endpoint });
    st = await request(app).get('/api/push/status').set(H(other));
    expect(st.body.devices).toHaveLength(0);
  });

  test('prefs switch kinds off; the test button pushes to my devices', async () => {
    const { u } = await subscribed();
    const res = await request(app).put('/api/push/prefs').set(H(u)).send({ messages: false });
    expect(res.body.prefs).toEqual({ reminders: true, messages: false });
    const t = await request(app).post('/api/push/test').set(H(u));
    expect(t.body.sent).toBe(1);
    expect(sent[0]).toMatchObject({ title: '🔔 Thông báo đã bật!' });
  });

  test('without VAPID keys everything says "off" and nothing is stored', async () => {
    const key = config.push.publicKey;
    config.push.publicKey = '';
    try {
      const u = await createStudent();
      expect((await request(app).get('/api/push/status').set(H(u))).body).toMatchObject({ enabled: false, publicKey: null });
      expect((await request(app).post('/api/push/subscribe').set(H(u)).send({ subscription: fakeSub() })).status).toBe(503);
    } finally {
      config.push.publicKey = key;
    }
  });
});

describe('Hộp thư → push', () => {
  test('a new personal message is pushed to the recipient; marking it read is not', async () => {
    const teacher = await createTeacher();
    const { u } = await subscribed();
    const msg = await Message.create({ fromId: teacher._id, fromName: 'Thầy Dan', toId: u._id, subject: 'Bài Writing đã chấm', body: '<b>Band 6.5</b> — xem nhận xét nhé', type: 'personal' });
    await flush();
    expect(sent).toEqual([expect.objectContaining({ title: '📩 Bài Writing đã chấm', body: 'Thầy Dan: Band 6.5 — xem nhận xét nhé', url: '/app/inbox' })]);
    msg.isRead = true;
    await msg.save();
    await flush();
    expect(sent).toHaveLength(1);
  });

  test('insertMany (class messages) reach each subscribed student; the "messages" switch is obeyed', async () => {
    const teacher = await createTeacher();
    const a = await subscribed();
    const b = await subscribed();
    await request(app).put('/api/push/prefs').set(H(b.u)).send({ messages: false });
    await Message.insertMany([a.u, b.u].map((s) => ({ fromId: teacher._id, fromName: 'Cô Lan', toId: s._id, body: 'Mai nghỉ học', type: 'personal' })));
    await flush();
    expect(sent.map((s) => s.endpoint)).toEqual([a.sub.endpoint]);
  });

  test('quiet hours (22:30–06:30 VN): the message stays in Hộp thư only', async () => {
    const teacher = await createTeacher();
    const { u } = await subscribed();
    setClock('23:10');
    await Message.create({ fromId: teacher._id, fromName: 'Thầy Dan', toId: u._id, body: 'Khuya rồi', type: 'personal' });
    await flush();
    expect(sent).toHaveLength(0);
  });

  test('a device the push service says is gone (410) is removed', async () => {
    const teacher = await createTeacher();
    const { u } = await subscribed();
    webpush.sendNotification.mockRejectedValueOnce(Object.assign(new Error('Gone'), { statusCode: 410 }));
    await Message.create({ fromId: teacher._id, fromName: 'Thầy Dan', toId: u._id, body: 'Hi', type: 'personal' });
    await flush();
    expect(await PushSubscription.countDocuments({ userId: u._id })).toBe(0);
  });
});

describe('cron/pushReminders', () => {
  async function classStudent() {
    const teacher = await createTeacher();
    const { u } = await subscribed();
    const cls = await ClassGroup.create({ name: `Lớp ${realNow()}`, teacherId: teacher._id, vocabLevelKey: bookKeyForBand(undefined) });
    await ClassEnrollment.create({ classId: cls._id, studentId: u._id });
    return u;
  }

  test('📚 session 1 (04:00) is announced at 07:00, once; session 2 at 12:30', async () => {
    await classStudent();
    setClock('05:00');
    expect((await runReminders(Date.now())).vocab).toBe(0); // too early to wake anyone
    setClock('07:05');
    expect((await runReminders(Date.now())).vocab).toBe(1);
    expect(sent[0]).toMatchObject({ title: '📚 Phiên từ vựng 1 hôm nay đã mở', url: '/app/vocab-daily?go=1' });
    setClock('07:20');
    expect((await runReminders(Date.now())).vocab).toBe(0); // already sent
    setClock('12:35');
    // session 1 still owed: the 12:30 slot is session 2's — not owed yet
    expect((await runReminders(Date.now())).vocab).toBe(0);
  });

  test('🗺️ 19:30: today\'s roadmap blocks not done yet', async () => {
    const { u } = await subscribed();
    setClock('19:40');
    const dayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(Date.now() + VN).getUTCDay()];
    await request(app).put('/api/roadmap').set(H(u)).send({ blocks: [
      { id: 'r1', day: dayKey, category: 'reading', minutes: 30 },
      { id: 'w1', day: dayKey, category: 'writing', minutes: 20 },
    ] });
    const r = await runReminders(Date.now());
    expect(r.evening).toBe(1);
    expect(sent[0]).toMatchObject({ title: '🗺️ Hôm nay còn 2 buổi theo lộ trình', url: '/app/lo-trinh' });
    expect(sent[0].body).toContain('Reading 30′ · Writing 20′');
    expect((await runReminders(Date.now())).evening).toBe(0);
  });

  test('the "reminders" switch off: nothing', async () => {
    const u = await classStudent();
    await request(app).put('/api/push/prefs').set(H(u)).send({ reminders: false });
    setClock('07:05');
    expect((await runReminders(Date.now())).vocab).toBe(0);
  });
});
