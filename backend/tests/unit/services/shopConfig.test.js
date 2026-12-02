const { createStudent } = require('../../factories/userFactory');
const User = require('../../../models/User');
const RewardRedemption = require('../../../models/RewardRedemption');
const shopService = require('../../../services/shopService');
const shopConfig = require('../../../services/shopConfig');
const { REWARDS } = require('../../../constants/shop');

const H = 3600000;
const running = (extra = {}) => ({ name: 'Sale', startAt: new Date(Date.now() - H), endAt: new Date(Date.now() + H), discountPct: 20, scope: 'all', featured: [], ...extra });
const rich = () => createStudent({ extra: { flameWallet: 1000, flameWalletGranted: true } });
const rewardsOn = (over = {}) => REWARDS.map(r => ({ ...r, enabled: r.key === 'writing_review', ...(r.key === 'writing_review' ? over : {}) }));

beforeEach(() => shopConfig.reset());

describe('shopConfig — prices and switches', () => {
  test('an admin price override is what a purchase costs', async () => {
    expect((await shopConfig.save({ prices: { 'item:cake': 3 } })).status).toBe('ok');
    const u = await rich();
    const r = await shopService.buyItem(u._id, 'cake', 2);
    expect(r).toMatchObject({ status: 'ok', wallet: 994 });
    const state = await shopService.getState(u._id);
    expect(state.items.find(i => i.key === 'cake')).toMatchObject({ price: 3, listed: true, sellPrice: 1 });
  });

  test('a switched-off item cannot be bought but is still shown as not listed', async () => {
    await shopConfig.save({ disabled: ['pet:meo', 'cosmetic:fr_leaf'] });
    const u = await rich();
    expect((await shopService.buyPet(u._id, 'meo')).status).toBe('not_for_sale');
    expect((await shopService.buyCosmetic(u._id, 'fr_leaf')).status).toBe('not_for_sale');
    expect((await shopService.getState(u._id)).pets.find(p => p.id === 'meo').listed).toBe(false);
  });

  test('validation: unknown key, bad discount, bad dates', () => {
    expect(shopConfig.validate({ prices: { 'item:nope': 5 } }).error).toBeTruthy();
    expect(shopConfig.validate({ events: [running({ discountPct: 60 })] }).error).toMatch(/50%/);
    expect(shopConfig.validate({ events: [running({ endAt: new Date(Date.now() - 2 * H) })] }).error).toBeTruthy();
    expect(shopConfig.validate({ events: [running({ featured: ['fr_fire'] })] }).error).toBeTruthy();
  });
});

describe('🎉 events', () => {
  test('a running event discounts its scope and shows the base price', async () => {
    await shopConfig.save({ events: [running({ discountPct: 50, scope: 'pets' })] });
    const u = await rich();
    const st = await shopService.getState(u._id);
    expect(st.pets.find(p => p.id === 'meo')).toMatchObject({ price: 15, basePrice: 30 });
    expect(st.items.find(i => i.key === 'cake').basePrice).toBeUndefined();
    expect(st.events[0]).toMatchObject({ name: 'Sale', discountPct: 50 });
    expect((await shopService.buyPet(u._id, 'meo')).wallet).toBe(985);
  });

  test('a finished or disabled event does nothing', async () => {
    await shopConfig.save({ events: [running({ startAt: new Date(Date.now() - 3 * H), endAt: new Date(Date.now() - H) }), running({ enabled: false })] });
    expect(shopConfig.discountFor('item')).toBe(0);
  });

  test('event-only cosmetics are for sale only while an event features them', async () => {
    const u = await rich();
    expect((await shopService.buyCosmetic(u._id, 'ac_santa')).status).toBe('not_for_sale');
    await shopConfig.save({ events: [running({ discountPct: 0, featured: ['ac_santa'] })] });
    expect((await shopService.buyCosmetic(u._id, 'ac_santa')).status).toBe('ok');
  });

  test('selling back during a sale gives half the sale price (no profit loop)', async () => {
    await shopConfig.save({ events: [running({ discountPct: 50, scope: 'items' })] });
    const u = await rich();
    await shopService.buyItem(u._id, 'crown'); // 60 → 30
    const r = await shopService.sellItem(u._id, 'crown');
    expect(r.refund).toBe(15);
  });
});

describe('🎁 Đổi quà thật', () => {
  test('off by default', async () => {
    const u = await rich();
    expect((await shopService.redeemReward(u._id, 'writing_review')).status).toBe('reward_off');
  });

  test('redeeming takes the 🔥 and queues it; the monthly limit applies', async () => {
    await shopConfig.save({ rewards: rewardsOn() });
    const u = await rich();
    const r = await shopService.redeemReward(u._id, 'writing_review', 'Task 2 đề 15/11');
    expect(r).toMatchObject({ status: 'ok', wallet: 700 });
    expect(await RewardRedemption.countDocuments({ userId: u._id, status: 'pending', note: 'Task 2 đề 15/11' })).toBe(1);
    expect((await shopService.redeemReward(u._id, 'writing_review')).status).toBe('reward_limit');
  });

  test('not enough 🔥 → nothing queued', async () => {
    await shopConfig.save({ rewards: rewardsOn() });
    const u = await createStudent({ extra: { flameWallet: 10, flameWalletGranted: true } });
    expect((await shopService.redeemReward(u._id, 'writing_review')).status).toBe('not_enough');
    expect(await RewardRedemption.countDocuments({ userId: u._id })).toBe(0);
  });

  test('rejecting refunds once; a rejected one frees the monthly slot', async () => {
    await shopConfig.save({ rewards: rewardsOn() });
    const u = await rich();
    const r = await shopService.redeemReward(u._id, 'writing_review');
    expect((await shopService.resolveRedemption(r.redemption._id, 'rejected', 'trùng')).status).toBe('ok');
    expect((await shopService.resolveRedemption(r.redemption._id, 'rejected')).status).toBe('already_resolved');
    expect((await User.findById(u._id).lean()).flameWallet).toBe(1000);
    expect((await shopService.redeemReward(u._id, 'writing_review')).status).toBe('ok');
  });

  test('stock runs out across students', async () => {
    await shopConfig.save({ rewards: rewardsOn({ stock: 1, perMonth: 0 }) });
    const a = await rich();
    const b = await rich();
    expect((await shopService.redeemReward(a._id, 'writing_review')).status).toBe('ok');
    expect((await shopService.redeemReward(b._id, 'writing_review')).status).toBe('reward_sold_out');
  });
});
