// "Nghi chia sẻ tài khoản": every student login is logged (LoginEvent), logins
// that kick another device out are flagged, and the admin report ranks
// accounts by kicks / devices / networks.
const request = require('supertest');
const app = require('../../app');
const LoginEvent = require('../../models/LoginEvent');
const { createUser, createAdmin, createTeacher, signTokenFor, unique } = require('../factories/userFactory');
const { scoreOf, levelOf, networkOf, browserFamily } = require('../../services/accountSharingService');

const PC_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const PASS = 'CorrectPass1!';

async function makeStudent() {
  return createUser({ email: `${unique('share')}@test.local`, rawPassword: PASS });
}
async function login(user, ua, { ip, deviceId } = {}) {
  let req = request(app).post('/api/auth/login').set('User-Agent', ua);
  if (ip) req = req.set('X-Forwarded-For', ip);
  const res = await req.send({ email: user.email, password: PASS, ...(deviceId ? { deviceId } : {}) });
  expect(res.status).toBe(200);
  return res.body.token;
}
// recordLogin is fire-and-forget — wait until the expected rows are there.
async function eventsFor(userId, n) {
  for (let i = 0; i < 50; i++) {
    const rows = await LoginEvent.find({ userId }).sort({ at: 1 }).lean();
    if (rows.length >= n) return rows;
    await new Promise((r) => setTimeout(r, 20));
  }
  return LoginEvent.find({ userId }).sort({ at: 1 }).lean();
}

describe('scoring helpers', () => {
  test('a normal student (PC + phone + school PC) is not flagged', () => {
    expect(levelOf(scoreOf({ kicks: 0, devices: 3, networks: 4 }))).toBe('none');
  });
  test('repeated kicks across many devices are high', () => {
    expect(levelOf(scoreOf({ kicks: 4, devices: 5, networks: 6 }))).toBe('high');
  });
  test('networkOf groups an IPv4 /24 and strips the IPv6-mapped prefix', () => {
    expect(networkOf('::ffff:113.22.5.9')).toBe('113.22.5');
    expect(networkOf('113.22.5.200')).toBe('113.22.5');
  });
  test('browserFamily spots Cốc Cốc and Zalo in-app before Chrome', () => {
    expect(browserFamily(`${PC_UA} coc_coc_browser/130.0`)).toBe('coccoc');
    expect(browserFamily(`${PHONE_UA} Zalo iOS`)).toBe('zalo');
    expect(browserFamily(PC_UA)).toBe('chrome');
  });
});

describe('login log', () => {
  test('logins are logged; one that takes the slot from another device is a kick', async () => {
    const user = await makeStudent();
    await login(user, PC_UA, { ip: '10.0.1.1', deviceId: 'pcAAAA11111' });
    await login(user, PHONE_UA, { ip: '10.0.2.1', deviceId: 'phAAAA22222' });          // other slot: no kick
    await login(user, PC_UA, { ip: '10.0.1.1', deviceId: 'pcAAAA11111' });             // same device: no kick
    await login(user, PC_UA, { ip: '10.0.3.1', deviceId: 'pcBBBB33333' });             // another PC: kick
    const rows = await eventsFor(user._id, 4);
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.kicked)).toEqual([false, false, false, true]);
    expect(rows[3].kickedIp).toBe('10.0.1.1');
    expect(rows[1]).toMatchObject({ dt: 'mobile', os: 'ios', browser: 'safari', deviceId: 'phAAAA22222' });
  });

  test('staff logins are not logged', async () => {
    const admin = await createAdmin({ rawPassword: PASS });
    await login(admin, PC_UA);
    await new Promise((r) => setTimeout(r, 60));
    expect(await LoginEvent.countDocuments({ userId: admin._id })).toBe(0);
  });
});

describe('GET /api/admin/account-sharing', () => {
  test('ranks a turn-taking account and shows its detail; students are refused', async () => {
    const shared = await makeStudent();
    const normal = await makeStudent();
    // Two people taking turns on one PC slot: each login kicks the other.
    for (let i = 0; i < 4; i++) {
      await login(shared, PC_UA, { ip: `20.0.${i % 2}.5`, deviceId: i % 2 ? 'personBBB222' : 'personAAA111' });
    }
    await login(normal, PC_UA, { ip: '30.0.0.5', deviceId: 'normalPC1111' });
    await login(normal, PHONE_UA, { ip: '30.0.9.5', deviceId: 'normalPH2222' });
    await eventsFor(shared._id, 4);
    await eventsFor(normal._id, 2);

    const teacher = await createTeacher();
    const tok = signTokenFor(teacher);
    const res = await request(app).get('/api/admin/account-sharing?days=30&level=low').set('Authorization', `Bearer ${tok}`);
    expect(res.status).toBe(200);
    const row = res.body.students.find((r) => r.userId === String(shared._id));
    expect(row).toBeTruthy();
    expect(row.kicks).toBe(3);
    expect(row.devices).toBe(2);
    expect(res.body.students.some((r) => r.userId === String(normal._id))).toBe(false);

    const detail = await request(app).get(`/api/admin/account-sharing/${shared._id}`).set('Authorization', `Bearer ${tok}`);
    expect(detail.status).toBe(200);
    expect(detail.body.devices).toHaveLength(2);
    expect(detail.body.events).toHaveLength(4);

    const asStudent = await request(app).get('/api/admin/account-sharing').set('Authorization', `Bearer ${signTokenFor(await makeStudent())}`);
    expect(asStudent.status).toBe(403);
  });

  test('logout-all signs the student out everywhere', async () => {
    const user = await makeStudent();
    const pc = await login(user, PC_UA, { ip: '40.0.0.1', deviceId: 'pcLOGOUT1111' });
    const admin = await createAdmin();
    // tokenValidAfter compares whole seconds — step past the login's second.
    await new Promise((r) => setTimeout(r, 1100));
    const res = await request(app).post(`/api/admin/account-sharing/${user._id}/logout-all`).set('Authorization', `Bearer ${signTokenFor(admin)}`);
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${pc}`)).status).toBe(401);
  });
});
