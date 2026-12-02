// ⚔️ Đấu trường từ vựng in the admin bài-làm feeds: Dashboard widget,
// Lịch sử làm bài, a student's Lịch sử tab (/admin/recent-attempts
// skill 'vocab-battle') and "Xem bài" (/admin/attempt-detail/vocab-battle/<battle>.<user>).
const request = require('supertest');
const app = require('../../app');
const VocabBattle = require('../../models/VocabBattle');
const { createStudent, createTeacher, signTokenFor } = require('../factories/userFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const BOT = require('../../constants/vocabBattle').BOT.id;
const day = new Date('2026-11-30T10:00:00Z');

const Q = [
  { type: 'meaning', prompt: 'môi trường', options: ['environment', 'habitat', 'drought', 'emission'], answer: 0, limit: 15, word: 'environment', meaning: 'môi trường' },
  { type: 'spell', prompt: '🔊', answer: 'pollution', limit: 25, word: 'pollution', meaning: 'sự ô nhiễm' },
];

async function seed() {
  const an = await createStudent({ extra: { firstName: 'An', lastName: 'Trần' } });
  const binh = await createStudent({ extra: { firstName: 'Bình', lastName: 'Lê' } });
  const lurker = await createStudent({ extra: { firstName: 'Cường' } });
  const quiz = await VocabBattle.create({
    hostId: an._id, kind: 'quiz', stake: 10, status: 'done', expiresAt: day, endedAt: day,
    config: { types: ['meaning', 'spell'], count: 2 },
    questions: Q, memberIds: [an._id, binh._id, lurker._id], winnerIds: [an._id], pot: 20,
    players: [
      { userId: an._id, name: 'An Trần', state: 'joined', finishedAt: day, score: 250, correct: 2, rank: 1, reward: 20,
        answers: [{ frac: 1, pts: 130, ms: 4000, given: 'environment', items: ['bFifty'] }, { frac: 1, pts: 120, ms: 6000, given: 'pollution' }] },
      { userId: binh._id, name: 'Bình Lê', state: 'joined', finishedAt: day, score: 0, correct: 0, rank: 2,
        answers: [{ frac: 0, pts: 0, ms: 9000, given: 'habitat' }, { frac: 0, pts: 0, ms: 25000, given: '', timeout: true }] },
      { userId: lurker._id, name: 'Cường', state: 'declined' },
    ],
  });
  const chain = await VocabBattle.create({
    hostId: an._id, kind: 'chain', solo: true, status: 'done', expiresAt: day, startedAt: day, endedAt: new Date(day.getTime() - 3600000),
    memberIds: [an._id], winnerIds: [an._id],
    players: [
      { userId: an._id, name: 'An Trần', state: 'joined', score: 40 },
      { userId: BOT, name: 'Lulu 🤖', bot: true, state: 'joined', score: 10 },
    ],
    chain: { words: [
      { w: 'tea', by: an._id, pts: 30, bank: true }, { w: 'apple', by: BOT, pts: 10, bot: true }, { w: '', by: an._id, pts: 0, timeout: true },
    ] },
  });
  // invited, never played: not a row
  await VocabBattle.create({ hostId: binh._id, kind: 'quiz', status: 'open', expiresAt: day, questions: Q, memberIds: [binh._id, an._id],
    players: [{ userId: binh._id, name: 'Bình Lê', state: 'joined' }, { userId: an._id, name: 'An Trần', state: 'invited' }] });
  return { an, binh, lurker, quiz, chain };
}

describe('⚔️ Đấu trường in Lịch sử làm bài', () => {
  test('one row per student who played; bots, decliners and unplayed rooms are left out', async () => {
    const { an, binh, quiz } = await seed();
    const t = await createTeacher();
    const res = await request(app).get('/api/admin/recent-attempts?skill=vocab-battle').set(auth(t));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    const rows = res.body.attempts;
    expect(rows.map((r) => r._id)).toEqual([`${quiz._id}.${an._id}`, `${quiz._id}.${binh._id}`, expect.stringMatching(/\./)]);
    expect(rows[0]).toMatchObject({
      skill: 'vocab-battle', correctCount: 2, totalQuestions: 2, duration: 10,
      testName: '🧠 Tổng hợp · vs Bình Lê', userId: { displayName: 'An Trần' },
    });
    expect(rows[0].testMeta).toContain('🏆 Thắng +20 🔥');
    expect(rows[0].testMeta).toContain('cược 10 🔥');
    expect(rows[1].testMeta).toMatch(/^Hạng 2/);
    expect(rows[2]).toMatchObject({ testName: '🔗 Nối chữ · vs Lulu 🤖', correctCount: null });
    expect(rows[2].testMeta).toContain('nối 1 từ');

    // the whole-site feed (Dashboard) and one student's tab include them too
    const all = await request(app).get('/api/admin/recent-attempts?limit=8&noTotal=1').set(auth(t));
    expect(all.body.attempts.filter((r) => r.skill === 'vocab-battle')).toHaveLength(3);
    const mine = await request(app).get(`/api/admin/recent-attempts?userId=${binh._id}&skill=vocab-battle`).set(auth(t));
    expect(mine.body.attempts).toHaveLength(1);
    expect(mine.body.total).toBe(1);
  });

  test('Xem bài: every question with the answer given, the key, points and items used; Nối chữ lists the words', async () => {
    const { an, binh, quiz, chain } = await seed();
    const t = await createTeacher();
    let res = await request(app).get(`/api/admin/attempt-detail/vocab-battle/${quiz._id}.${binh._id}`).set(auth(t));
    expect(res.status).toBe(200);
    const d = res.body.detail;
    expect(d.title).toContain('Bình Lê');
    expect(d.summary).toContain('0/2 câu đúng');
    expect(d.items[0]).toMatchObject({ answer: 'habitat', correct: false, correctAnswer: 'environment', options: Q[0].options });
    expect(d.items[1].note).toContain('Hết giờ');

    res = await request(app).get(`/api/admin/attempt-detail/vocab-battle/${quiz._id}.${an._id}`).set(auth(t));
    expect(res.body.detail.items[0]).toMatchObject({ correct: true });
    expect(res.body.detail.items[0].note).toContain('dùng 🪄');

    res = await request(app).get(`/api/admin/attempt-detail/vocab-battle/${chain._id}.${an._id}`).set(auth(t));
    expect(res.body.detail.items.map((i) => i.answer)).toEqual(['tea', 'apple', '']);
    expect(res.body.detail.items[0]).toMatchObject({ correct: true });

    expect((await request(app).get(`/api/admin/attempt-detail/vocab-battle/${quiz._id}`).set(auth(t))).status).toBe(400);
    expect((await request(app).get(`/api/admin/attempt-detail/vocab-battle/${quiz._id}.${t._id}`).set(auth(t))).status).toBe(404);
    expect((await request(app).get(`/api/admin/attempt-detail/vocab-battle/${quiz._id}.${an._id}`).set(auth(an))).status).toBe(403);
  });
});
