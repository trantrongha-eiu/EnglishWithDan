const { createStudent } = require('../../factories/userFactory');
const User = require('../../../models/User');
const Message = require('../../../models/Message');
const shopService = require('../../../services/shopService');
const userService = require('../../../services/userService');
const { applyStreakActivity } = require('../../../utils/streak');
const { petLevel, petPower, PET_LEVEL_XP, TREAT_XP, PETS } = require('../../../constants/shop');

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}
const xpOf = async (id, pet) => {
  const u = await User.findById(id).select('petXp').lean();
  return (u.petXp && u.petXp[pet]) || 0;
};

describe('petLevel / petPower', () => {
  test('levels follow PET_LEVEL_XP and cap at the last one', () => {
    expect(petLevel(0).level).toBe(1);
    expect(petLevel(PET_LEVEL_XP[1] - 1).level).toBe(1);
    expect(petLevel(PET_LEVEL_XP[1]).level).toBe(2);
    expect(petLevel(99999)).toMatchObject({ level: PET_LEVEL_XP.length, next: null });
  });

  test('every 3 levels the gift grows by 1 🔥 at both ends', () => {
    expect(petPower('meo', 1).gift).toEqual([2, 4]);
    expect(petPower('meo', 3).gift).toEqual([2, 4]);
    expect(petPower('meo', 4).gift).toEqual([3, 5]);
    expect(petPower('meo', 10).gift).toEqual([5, 7]);
    expect(petPower('meo', 10).drop).toBeGreaterThan(petPower('meo', 1).drop);
  });

  test('the new pets have skills generated from their powers', () => {
    for (const id of ['capy', 'axo', 'panda', 'duck', 'kimquy', 'giong', 'phuong', 'kylan']) {
      const pet = PETS.find(p => p.id === id);
      expect(pet).toBeTruthy();
      expect(pet.skill.text.length).toBeGreaterThan(10);
    }
    expect(PETS.find(p => p.id === 'capy').skill.text).toMatch(/lên cấp nhanh/i);
    expect(PETS.find(p => p.id === 'phuong').skill.text).toMatch(/Khiên Băng/);
  });
});

describe('Linh thú lên cấp — XP from studying', () => {
  test('the walking pet earns 1 XP per base 🔥 (not doubled by the Búa Hi Vọng)', async () => {
    const u = await createStudent({ extra: { learningStreak: 3, lastActivityDate: daysAgo(1), pets: ['meo'], activePet: 'meo' } });
    await applyStreakActivity(User, u._id, 2);
    expect(await xpOf(u._id, 'meo')).toBe(2);
  });

  test('no pet out walking → no XP; a same-day no-op adds nothing', async () => {
    const a = await createStudent({ extra: { learningStreak: 3, lastActivityDate: daysAgo(1), pets: ['meo'], activePet: '' } });
    await applyStreakActivity(User, a._id, 2);
    expect(await xpOf(a._id, 'meo')).toBe(0);
    const b = await createStudent({ extra: { learningStreak: 3, lastActivityDate: new Date(), pets: ['meo'], activePet: 'meo' } });
    await applyStreakActivity(User, b._id, 1);
    expect(await xpOf(b._id, 'meo')).toBe(0);
  });

  test('Capybara earns ×1.5 XP', async () => {
    const u = await createStudent({ extra: { learningStreak: 3, lastActivityDate: daysAgo(1), pets: ['capy'], activePet: 'capy' } });
    await applyStreakActivity(User, u._id, 2);
    expect(await xpOf(u._id, 'capy')).toBe(3);
  });

  test('a level-up drops a note in the Hộp thư', async () => {
    const u = await createStudent({ extra: { learningStreak: 3, lastActivityDate: daysAgo(1), pets: ['meo'], activePet: 'meo', petXp: { meo: PET_LEVEL_XP[1] - 1 } } });
    await applyStreakActivity(User, u._id, 1);
    const m = await Message.findOne({ toId: u._id }).lean();
    expect(m.subject).toMatch(/lên cấp 2/);
  });

  test('a higher level makes the daily gift bigger', async () => {
    const u = await createStudent({ extra: { learningStreak: 3, lastActivityDate: new Date(), pets: ['meo'], activePet: 'meo', petXp: { meo: 99999 } } });
    const VocabActivity = require('../../../models/VocabActivity');
    const { todayVNDate } = require('../../../services/streakBonusService');
    await VocabActivity.create({ userId: u._id, date: todayVNDate(), streakBonusEarned: 2 });
    const r = await shopService.claimPetGift(u._id);
    expect(r.status).toBe('ok');
    expect(r.flames).toBeGreaterThanOrEqual(5);
    expect(r.flames).toBeLessThanOrEqual(7);
  });
});

describe('🍪 Bánh Thưởng', () => {
  test('feeds the walking pet +TREAT_XP, spends one', async () => {
    const u = await createStudent({ extra: { pets: ['shiba'], activePet: 'shiba', shopItems: { petTreat: 2 } } });
    const r = await shopService.useItem(u._id, 'petTreat');
    expect(r).toMatchObject({ status: 'ok', owned: 1, xpGain: TREAT_XP });
    expect(await xpOf(u._id, 'shiba')).toBe(TREAT_XP);
  });

  test('needs a pet out walking and keeps the treat otherwise', async () => {
    const u = await createStudent({ extra: { pets: ['shiba'], activePet: '', shopItems: { petTreat: 1 } } });
    expect((await shopService.useItem(u._id, 'petTreat')).status).toBe('no_pet');
    expect((await User.findById(u._id).lean()).shopItems.petTreat).toBe(1);
  });

  test('🌿 Nhân Sâm Trăm Năm gives twice a Bánh Thưởng\'s XP', async () => {
    const u = await createStudent({ extra: { pets: ['shiba'], activePet: 'shiba', shopItems: { petGinseng: 1, petTreat: 3 } } });
    const r = await shopService.useItem(u._id, 'petGinseng');
    expect(r).toMatchObject({ status: 'ok', key: 'petGinseng', owned: 0, xpGain: TREAT_XP * 2 });
    expect(await xpOf(u._id, 'shiba')).toBe(TREAT_XP * 2);
    const after = (await User.findById(u._id).lean()).shopItems;
    expect(after).toMatchObject({ petGinseng: 0, petTreat: 3 });
    expect((await shopService.useItem(u._id, 'petGinseng')).status).toBe('none_left');
  });
});

describe('🎨 Đồ trang trí', () => {
  test('buying spends the wallet once, equips into an empty slot, no double buy', async () => {
    const u = await createStudent({ extra: { flameWallet: 100, flameWalletGranted: true } });
    const r = await shopService.buyCosmetic(u._id, 'fr_fire');
    expect(r.status).toBe('ok');
    expect(r.wallet).toBe(30);
    expect(r.equipped.frame).toBe('fr_fire');
    expect((await shopService.buyCosmetic(u._id, 'fr_fire')).status).toBe('already_owned_cosmetic');
    expect((await shopService.buyCosmetic(u._id, 'fr_galaxy')).status).toBe('not_enough');
  });

  test('a second frame does not replace the equipped one; equip switches; "" takes it off', async () => {
    const u = await createStudent({ extra: { flameWallet: 500, flameWalletGranted: true } });
    await shopService.buyCosmetic(u._id, 'fr_leaf');
    const r = await shopService.buyCosmetic(u._id, 'fr_ice');
    expect(r.equipped.frame).toBe('fr_leaf');
    expect((await shopService.equipCosmetic(u._id, 'frame', 'fr_ice')).equipped.frame).toBe('fr_ice');
    expect((await shopService.equipCosmetic(u._id, 'frame', '')).equipped.frame).toBe('');
  });

  test('cannot equip what you do not own, or into the wrong slot', async () => {
    const u = await createStudent({ extra: { flameWallet: 500, flameWalletGranted: true } });
    expect((await shopService.equipCosmetic(u._id, 'frame', 'fr_gold')).status).toBe('not_owned_cosmetic');
    await shopService.buyCosmetic(u._id, 'tt_bee');
    expect((await shopService.equipCosmetic(u._id, 'frame', 'tt_bee')).status).toBe('not_found');
  });

  test('the BXH row carries the equipped look and the pet level', async () => {
    const u = await createStudent({
      extra: {
        learningStreak: 5, lastActivityDate: new Date(), pets: ['meo'], activePet: 'meo', petXp: { meo: PET_LEVEL_XP[4] },
        cosmetics: ['fr_fire', 'nm_neon', 'tt_bee', 'ac_grad'],
        equipped: { frame: 'fr_fire', nameFx: 'nm_neon', title: 'tt_bee', petAcc: 'ac_grad' },
      },
    });
    const rows = await userService.getStreakLeaderboard(50, u._id);
    const row = rows.find(r => String(r._id) === String(u._id));
    expect(row).toMatchObject({ frame: 'fr_fire', nameFx: 'nm_neon', title: '🐝 Chăm Như Ong', petAcc: 'ac_grad', petLv: 5 });
  });

  test('an equipped key no longer owned is not shown', async () => {
    const u = await createStudent({ extra: { cosmetics: [], equipped: { frame: 'fr_gold' } } });
    expect(shopService.boardDecor(await User.findById(u._id).lean()).frame).toBe('');
  });
});
