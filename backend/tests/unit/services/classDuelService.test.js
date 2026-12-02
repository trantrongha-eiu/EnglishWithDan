const { createStudent, createTeacher } = require('../../factories/userFactory');
const User = require('../../../models/User');
const Message = require('../../../models/Message');
const ClassGroup = require('../../../models/ClassGroup');
const ClassEnrollment = require('../../../models/ClassEnrollment');
const ClassDuel = require('../../../models/ClassDuel');
const VocabActivity = require('../../../models/VocabActivity');
const svc = require('../../../services/classDuelService');
const { todayVNDate } = require('../../../services/streakBonusService');

const DAY = 86400000;
const ymd = (d) => d.toISOString().slice(0, 10);

async function klass(name, flamesPerStudent) {
  const t = await createTeacher();
  const c = await ClassGroup.create({ name, teacherId: t._id });
  const students = [];
  for (const f of flamesPerStudent) {
    const s = await createStudent({ extra: { flameWallet: 0, flameWalletGranted: true } });
    await ClassEnrollment.create({ classId: c._id, studentId: s._id });
    students.push({ s, f });
  }
  return { c, students };
}
async function earn(students, day) {
  for (const { s, f } of students) if (f) await VocabActivity.create({ userId: s._id, date: day, streakBonusEarned: f });
}
const wallet = async (s) => (await User.findById(s._id).lean()).flameWallet;

describe('🏫 Đấu lớp', () => {
  test('score is 🔥 per member; the winning class is paid once when the last day is over', async () => {
    const A = await klass('Lớp A', [10, 10, 10, 10]);   // avg 10
    const B = await klass('Lớp B', [12, 6]);            // avg 9
    const today = todayVNDate();
    const r = await svc.create({ classA: A.c._id, classB: B.c._id, startDay: ymd(today), endDay: ymd(today), reward: 20 });
    expect(r.status).toBe('ok');
    expect(await Message.countDocuments({ subject: /đấu với/ })).toBe(6);
    await earn(A.students, today);
    await earn(B.students, today);

    // live standings
    const live = (await svc.mine(A.students[0].s._id))[0];
    expect(live).toMatchObject({ phase: 'live', mySide: 'a', a: { avg: 10, members: 4 }, b: { avg: 9, members: 2 } });

    // the day ends
    await ClassDuel.updateMany({}, { $set: { startDay: new Date(today - DAY), endDay: new Date(today - DAY) } });
    await VocabActivity.updateMany({}, { $set: { date: new Date(today - DAY) } });
    expect(await svc.settleDue()).toBe(1);
    expect(await svc.settleDue()).toBe(0);
    expect(await wallet(A.students[0].s)).toBe(20);
    expect(await wallet(B.students[0].s)).toBe(0);
    const done = (await svc.list())[0];
    expect(done).toMatchObject({ phase: 'done', winner: 'a', a: { avg: 10 }, b: { avg: 9 } });
  });

  test('a tie pays half the reward to everyone', async () => {
    const A = await klass('A', [5]);
    const B = await klass('B', [5]);
    const y = new Date(todayVNDate() - DAY);
    const d = await ClassDuel.create({ a: { classId: A.c._id, name: 'A' }, b: { classId: B.c._id, name: 'B' }, startDay: y, endDay: y, reward: 9 });
    await earn(A.students, y);
    await earn(B.students, y);
    expect(await svc.settleOne(d.toObject())).toBe('tie');
    expect(await wallet(A.students[0].s)).toBe(4);
    expect(await wallet(B.students[0].s)).toBe(4);
  });

  test('validation: same class, dates in the past, too long, overlapping, empty class', async () => {
    const A = await klass('A', [1]);
    const B = await klass('B', [1]);
    const C = await klass('C', [1]);
    const t = todayVNDate();
    const base = { classA: A.c._id, classB: B.c._id, startDay: ymd(t), endDay: ymd(new Date(t.getTime() + 3 * DAY)) };
    expect((await svc.create({ ...base, classB: A.c._id })).status).toBe('invalid');
    expect((await svc.create({ ...base, startDay: ymd(new Date(t - 9 * DAY)), endDay: ymd(new Date(t - 2 * DAY)) })).status).toBe('invalid');
    expect((await svc.create({ ...base, endDay: ymd(new Date(t.getTime() + 40 * DAY)) })).status).toBe('invalid');
    expect((await svc.create(base)).status).toBe('ok');
    expect((await svc.create({ ...base, classB: C.c._id })).message).toMatch(/trùng thời gian/);
    const empty = await ClassGroup.create({ name: 'Rỗng', teacherId: (await createTeacher())._id });
    expect((await svc.create({ ...base, classA: C.c._id, classB: empty._id })).message).toMatch(/ít nhất 1 học viên/);
  });

  test('a cancelled duel is never settled', async () => {
    const A = await klass('A', [3]);
    const B = await klass('B', [1]);
    const t = todayVNDate();
    const r = await svc.create({ classA: A.c._id, classB: B.c._id, startDay: ymd(t), endDay: ymd(t), reward: 10 });
    expect((await svc.cancel(r.duel._id)).status).toBe('ok');
    await ClassDuel.updateMany({}, { $set: { endDay: new Date(t - DAY) } });
    expect(await svc.settleDue()).toBe(0);
    expect(await wallet(A.students[0].s)).toBe(0);
  });
});
