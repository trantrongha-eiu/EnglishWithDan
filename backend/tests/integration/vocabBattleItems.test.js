// 🎒 Vật phẩm đấu trường: ⏳ Đồng Hồ Cát, 🪄 Bùa 50/50, ❤️ Tim Dự Phòng
// (services/vocabBattleService.js useItem; rules constants/vocabBattle.js).
const request = require('supertest');
const app = require('../../app');
const User = require('../../models/User');
const VocabBattle = require('../../models/VocabBattle');
const VocabularyLesson = require('../../models/VocabularyLesson');
const bank = require('../../services/vocabBattleBank');
const { createStudent, createTeacher, createAdmin, signTokenFor } = require('../factories/userFactory');

const auth = (u) => ({ Authorization: `Bearer ${signTokenFor(u)}` });
const owned = async (u, key) => ((await User.findById(u._id).lean()).shopItems || {})[key] || 0;

const WORDS = [
  ['environment', 'môi trường'], ['pollution', 'sự ô nhiễm'], ['recycle', 'tái chế'], ['habitat', 'môi trường sống'],
  ['deforestation', 'nạn phá rừng'], ['drought', 'hạn hán'], ['emission', 'khí thải'], ['sustainable', 'bền vững'],
  ['conservation', 'sự bảo tồn'], ['endangered', 'bị đe dọa tuyệt chủng'],
];

beforeEach(async () => {
  const t = await createTeacher();
  await VocabularyLesson.create({
    title: 'Environment', published: true, createdBy: t._id,
    words: WORDS.map(([word, meaning]) => ({ word, meaning, example: `The ${word} matters a lot today.` })),
  });
  bank.resetCache();
});

async function quizRoom(a, b, extra = {}) {
  const res = await request(app).post('/api/vocab-battle').set(auth(a))
    .send({ kind: 'quiz', opponents: [String(b._id)], stake: 0, count: 5, source: 'all', types: ['meaning'], ...extra });
  expect(res.status).toBe(200);
  return res.body.battle.id;
}

describe('🎒 vật phẩm đấu trường', () => {
  test('⏳ +10 s: the boost saves a late answer, is spent once per question, shows in Xem lại', async () => {
    const a = await createStudent({ extra: { shopItems: { bTime: 3 } } });
    const b = await createStudent();
    const id = await quizRoom(a, b);
    const n = await request(app).post(`/api/vocab-battle/${id}/next`).set(auth(a));
    expect(n.body.items).toMatchObject({ on: true, bTime: { owned: 3, used: 0, max: 2 } });

    const use = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bTime', idx: 0 });
    expect(use.status).toBe(200);
    expect(use.body.remainingMs).toBeGreaterThan(20000);
    expect(await owned(a, 'bTime')).toBe(2);
    // twice on the same question: refused and given back
    const again = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bTime', idx: 0 });
    expect(again.body.code).toBe('item_twice');
    expect(await owned(a, 'bTime')).toBe(2);

    // 19 s in (past the 15 s limit, inside the boost) still counts
    await VocabBattle.updateOne({ _id: id }, { $set: { 'players.0.qAt': new Date(Date.now() - 19000) } });
    const q = (await VocabBattle.findById(id).lean()).questions[0];
    const ans = await request(app).post(`/api/vocab-battle/${id}/answer`).set(auth(a)).send({ answer: q.answer, idx: 0 });
    expect(ans.body.frac).toBe(1);
    expect(ans.body.late).toBe(false);
    const stored = (await VocabBattle.findById(id).lean()).players[0].answers[0];
    expect(stored.items).toEqual(['bTime']);
  });

  test('🪄 50/50 hides two wrong options and never the right one; a reload keeps them hidden', async () => {
    const a = await createStudent({ extra: { shopItems: { bFifty: 1 } } });
    const b = await createStudent();
    const id = await quizRoom(a, b);
    await request(app).post(`/api/vocab-battle/${id}/next`).set(auth(a));
    const use = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bFifty', idx: 0 });
    expect(use.status).toBe(200);
    const q = (await VocabBattle.findById(id).lean()).questions[0];
    expect(use.body.hide).toHaveLength(2);
    expect(use.body.hide).not.toContain(q.answer);
    const n = await request(app).post(`/api/vocab-battle/${id}/next`).set(auth(a));
    expect(n.body.hide).toEqual(use.body.hide);
    expect(await owned(a, 'bFifty')).toBe(0);
    const none = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bFifty', idx: 0 });
    expect(none.body.code).toBe('no_item');
  });

  test('a room made with "Đấu tay không" refuses items and keeps them in the Kho đồ', async () => {
    const a = await createStudent({ extra: { shopItems: { bTime: 1 } } });
    const b = await createStudent();
    const id = await quizRoom(a, b, { items: false });
    const n = await request(app).post(`/api/vocab-battle/${id}/next`).set(auth(a));
    expect(n.body.items).toEqual({ on: false });
    const use = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bTime', idx: 0 });
    expect(use.body.code).toBe('items_off');
    expect(await owned(a, 'bTime')).toBe(1);
  });

  test('the per-room limit applies', async () => {
    const a = await createStudent({ extra: { shopItems: { bTime: 5 } } });
    const b = await createStudent();
    const id = await quizRoom(a, b);
    for (let i = 0; i < 3; i++) {
      await request(app).post(`/api/vocab-battle/${id}/next`).set(auth(a));
      const r = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bTime', idx: i });
      if (i < 2) expect(r.status).toBe(200);
      else expect(r.body.code).toBe('item_limit');
      const q = (await VocabBattle.findById(id).lean()).questions[i];
      await request(app).post(`/api/vocab-battle/${id}/answer`).set(auth(a)).send({ answer: q.answer, idx: i });
    }
    expect(await owned(a, 'bTime')).toBe(3);
  });

  test('❤️ Tim Dự Phòng adds a life in a running Nối chữ game, once', async () => {
    const a = await createStudent({ extra: { shopItems: { bLife: 2 } } });
    const b = await createStudent();
    const id = (await request(app).post('/api/vocab-battle').set(auth(a))
      .send({ kind: 'chain', opponents: [String(b._id)], stake: 0, count: 10, lives: 1, turnSeconds: 15 })).body.battle.id;
    // not before the game starts
    expect((await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bLife' })).body.code).toBe('not_playing');
    await request(app).post(`/api/vocab-battle/${id}/accept`).set(auth(b));
    await request(app).post(`/api/vocab-battle/${id}/start`).set(auth(a));
    const items = await request(app).get(`/api/vocab-battle/${id}/items`).set(auth(a));
    expect(items.body.items.bLife).toMatchObject({ owned: 2, used: 0, max: 1 });
    const use = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bLife' });
    expect(use.status).toBe(200);
    expect(use.body.battle.players.find((p) => p.me).lives).toBe(2);
    expect((await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bLife' })).body.code).toBe('item_limit');
    expect(await owned(a, 'bLife')).toBe(1);
  });

  test('items are bought in the Cửa hàng lửa like any other', async () => {
    const shop = require('../../services/shopService');
    const a = await createStudent({ extra: { flameWallet: 100, flameWalletGranted: true } });
    expect((await shop.buyItem(a._id, 'bFifty', 2)).status).toBe('ok');
    expect(await owned(a, 'bFifty')).toBe(2);
  });

  describe('admin ⚔️ Đấu trường → Cài đặt → 🎒 Vật phẩm trong trận', () => {
    const settings = require('../../services/vocabBattleSettings');
    const { ITEMS } = require('../../constants/shop');
    afterEach(() => settings._apply(null));

    test('seconds and per-room limits follow the settings; 0 takes the item out of rooms; shop text follows', async () => {
      const admin = await createAdmin();
      let res = await request(app).put('/api/admin/vocab-battle/settings').set(auth(admin)).send({ itemMaxTime: 9 });
      expect(res.status).toBe(400);
      res = await request(app).put('/api/admin/vocab-battle/settings').set(auth(admin))
        .send({ itemBoostSec: 20, itemMaxTime: 1, itemMaxFifty: 0 });
      expect(res.status).toBe(200);
      expect(res.body.settings).toMatchObject({ itemBoostSec: 20, itemMaxTime: 1, itemMaxFifty: 0, itemMaxLife: 1 });
      expect(ITEMS.find((i) => i.key === 'bTime').description).toContain('thêm 20 giây');
      expect(ITEMS.find((i) => i.key === 'bFifty').description).toContain('tạm khoá');

      const a = await createStudent({ extra: { shopItems: { bTime: 3, bFifty: 3 } } });
      const b = await createStudent();
      const id = await quizRoom(a, b);
      const n = await request(app).post(`/api/vocab-battle/${id}/next`).set(auth(a));
      expect(n.body.items).toMatchObject({ on: true, boostSec: 20, bTime: { max: 1 } });
      expect(n.body.items.bFifty).toBeUndefined();
      const use = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bTime', idx: 0 });
      expect(use.body.remainingMs).toBeGreaterThan(30000);
      const fifty = await request(app).post(`/api/vocab-battle/${id}/item`).set(auth(a)).send({ key: 'bFifty', idx: 0 });
      expect(fifty.body.code).toBe('item_limit');
      expect(await owned(a, 'bFifty')).toBe(3);

      res = await request(app).post('/api/admin/vocab-battle/settings/reset').set(auth(admin));
      expect(res.body.settings).toMatchObject({ itemBoostSec: 10, itemMaxTime: 2, itemMaxFifty: 2 });
      expect(ITEMS.find((i) => i.key === 'bTime').description).toContain('thêm 10 giây');
    });
  });
});
