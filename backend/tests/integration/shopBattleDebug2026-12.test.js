const request = require('supertest');
const app = require('../../app');
const VocabBattle = require('../../models/VocabBattle');
const BattleWord = require('../../models/BattleWord');
const ShopPurchase = require('../../models/ShopPurchase');
const bank = require('../../services/vocabBattleBank');
const { createStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');

// 2026-12-06 debug pass ④ — Cửa hàng lửa + Đấu trường (student + admin).
const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const HOUR = 3600 * 1000;

function player(u, extra = {}) {
  return { userId: u._id, name: u.username, state: 'joined', score: 0, correct: 0, answers: [], lives: 2, ...extra };
}

describe('admin ⚔️ Đấu trường: room list', () => {
  test('a quiz row counts its questions (the list left them out → "2/0 câu"); Nối chữ counts real words only', async () => {
    const admin = await createAdmin();
    const [a, b] = [await createStudent(), await createStudent()];
    const q = { type: 'meaning', prompt: 'x', options: ['a', 'b', 'c', 'd'], answer: 0, limit: 15 };
    await VocabBattle.create({
      hostId: a._id, kind: 'quiz', stake: 0, memberIds: [a._id, b._id], expiresAt: new Date(Date.now() + HOUR),
      config: { types: ['meaning'], count: 5, source: 'all' },
      questions: [q, q, q, q, q],
      players: [player(a, { answers: [{ frac: 1 }, { frac: 0 }] }), player(b)],
    });
    await VocabBattle.create({
      hostId: a._id, kind: 'chain', stake: 0, status: 'done', memberIds: [a._id, b._id], expiresAt: new Date(Date.now() + HOUR),
      config: { count: 10, turnSeconds: 15, lives: 2 },
      chain: { words: [
        { w: 'apple', start: true }, { w: 'egg', by: a._id }, { w: '', by: b._id, timeout: true }, { w: 'goat', by: a._id },
      ] },
      players: [player(a), player(b)],
    });

    const res = await request(app).get('/api/admin/vocab-battle/battles?status=all&solo=').set(auth(admin));
    expect(res.status).toBe(200);
    const quiz = res.body.battles.find((x) => x.kind === 'quiz');
    const chain = res.body.battles.find((x) => x.kind === 'chain');
    expect(quiz.total).toBe(5);
    expect(quiz.players[0].answered).toBe(2);
    expect(res.body.battles[0]).not.toHaveProperty('questions');
    expect(chain.total).toBe(2); // egg + goat — not the start word, not the timed-out turn
  });

  test('deleting a word is for admins (the page hid 🗑 from teachers, the API did not)', async () => {
    const w = await BattleWord.create({ kind: 'dict', word: 'brave', meaning: 'dũng cảm', set: 'adj', setTitle: 'Tính từ', origin: 'wiktionary' });
    const teacher = await createTeacher();
    expect((await request(app).delete(`/api/admin/vocab-battle/words/${w._id}`).set(auth(teacher))).status).toBe(403);
    expect(await BattleWord.exists({ _id: w._id })).toBeTruthy();
    const admin = await createAdmin();
    expect((await request(app).delete(`/api/admin/vocab-battle/words/${w._id}`).set(auth(admin))).status).toBe(200);
    expect(await BattleWord.exists({ _id: w._id })).toBeFalsy();
    bank.resetCache();
  });
});

describe('admin 🔥 Cửa hàng lửa overview', () => {
  test('"Đã tiêu (30 ngày)" adds up every purchase, not only the 300 newest rows in the log', async () => {
    const admin = await createAdmin();
    const s = await createStudent();
    const rows = Array.from({ length: 320 }, (_, i) => ({
      userId: s._id, name: 'An', kind: 'item', key: 'cake', itemName: 'Bánh kem', price: 2,
      createdAt: new Date(Date.now() - i * 60000),
    }));
    await ShopPurchase.insertMany(rows);
    // a leftover won-duel pot row (duels removed 2026-12-13, rows age out by TTL) is not spending
    await ShopPurchase.collection.insertOne({ userId: s._id, name: 'An', kind: 'duel', key: 'x', itemName: 'Bình', price: 50, createdAt: new Date() });
    const res = await request(app).get('/api/admin/shop/overview').set(auth(admin));
    expect(res.status).toBe(200);
    expect(res.body.stats.purchases30d).toBe(320);
    expect(res.body.stats.spent30d).toBe(640);
    expect(res.body.purchases.length).toBeLessThanOrEqual(300); // the log itself stays capped
  });
});

describe('⚔️ Nối từ answer', () => {
  test('one pick per row is kept — a 5,000-long array no longer lands in the review text', () => {
    const q = { type: 'match', left: ['cat', 'dog'], right: ['con chó', 'con mèo'], answer: [1, 0], pairs: [] };
    const g = bank.grade(q, [1, 0, ...Array(5000).fill(1)]);
    expect(g.frac).toBe(1);
    expect(g.given).toBe('cat = con mèo · dog = con chó');
  });
});
