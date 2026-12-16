'use strict';

// Linh thú lên cấp — XP for the pet out walking (constants/shop.js
// PET_LEVEL_XP). Called right after applyStreakActivity() credits 🔥 from
// studying (utils/streak.js) and by the 🍪 Bánh Thưởng (shopService.useItem).
// A level-up drops a note in the owner's Hộp thư. Best-effort everywhere:
// XP must never fail the save that earned it.
const { PETS, petPower, petLevel, PET_MAX_LEVEL } = require('../constants/shop');

const PET_NAME = Object.fromEntries(PETS.map(p => [p.id, p.name]));

// Lv 3/5/7/10 change how the pet looks (pets.js LV_TIERS).
const LEVEL_NOTES = {
  3: 'Người bé giờ **phát sáng hồng lấp lánh** rồi đó 💖',
  5: 'Bé đã **tiến hóa** — trông rực rỡ hơn hẳn rồi đó ✨',
  7: 'Bé đã **mọc một đôi cánh** nhỏ trên lưng 🪽',
  [PET_MAX_LEVEL]: 'Bé đã **thức tỉnh** ở cấp tối đa — hào quang vàng chói lóa 🌟',
};

async function notifyLevelUp(userId, petId, level) {
  try {
    const Message = require('../models/Message');
    const { levelGiftBonus } = require('../constants/shop');
    const name = PET_NAME[petId] || 'Linh thú';
    const extra = LEVEL_NOTES[level] ? ` ${LEVEL_NOTES[level].replace(/\*\*/g, '')}` : '';
    const gift = levelGiftBonus(level);
    await Message.create({
      fromId: userId,
      fromName: `🐾 ${name}`,
      toId: userId,
      subject: `🎉 ${name} đã lên cấp ${level}!`,
      body: `${name} vừa lên cấp ${level} nhờ bạn chăm học.${extra}`
        + (gift ? ` Quà mỗi ngày của bé giờ được cộng thêm ${gift} 🔥.` : '')
        + ' Xem bé trong Kho đồ (trang cá nhân) nhé!',
      type: 'personal',
    });
  } catch (err) {
    console.error('[pet-xp] notifyLevelUp failed:', err.message);
  }
}

// Adds XP to `petId` if it is still the user's walking pet (the leader;
// `companion: true` also accepts one of its walkPets — the 🍪 Bánh Thưởng).
// `base` is already in XP units except for the pet's xpBoost (Capybara),
// applied here when `boost` is true. Returns { gain, xp, level, leveledUp } or null.
async function creditPetXp(User, userId, petId, base, { boost = true, companion = false } = {}) {
  const power = petPower(petId);
  if (!power || !(base > 0)) return null;
  const gain = Math.max(1, Math.round(base * (boost && power.xpBoost ? power.xpBoost : 1)));
  const walking = companion ? { $or: [{ activePet: petId }, { walkPets: petId }] } : { activePet: petId };
  const u = await User.findOneAndUpdate(
    { _id: userId, pets: petId, ...walking },
    { $inc: { [`petXp.${petId}`]: gain } },
    { returnDocument: 'after' }
  ).select('petXp').lean();
  if (!u) return null;
  const xp = (u.petXp && u.petXp[petId]) || 0;
  const before = petLevel(xp - gain).level;
  const after = petLevel(xp).level;
  if (after > before) await notifyLevelUp(userId, petId, after);
  return { gain, xp, level: after, leveledUp: after > before };
}

// After applyStreakActivity(): the doc it returned carries lastFlameGain.
async function creditStudyXp(User, doc) {
  try {
    if (!doc || !(doc.lastFlameGain > 0) || !doc.activePet) return null;
    return await creditPetXp(User, doc._id, doc.activePet, doc.lastFlameGain);
  } catch (err) {
    console.error('[pet-xp] creditStudyXp failed:', err.message);
    return null;
  }
}

// XP of one pet from a (lean) user doc — petXp is a Map on hydrated docs.
function xpOf(u, petId) {
  const m = u && u.petXp;
  if (!m || !petId) return 0;
  return (typeof m.get === 'function' ? m.get(petId) : m[petId]) || 0;
}

function levelOf(u, petId) { return petLevel(xpOf(u, petId)).level; }

module.exports = { creditPetXp, creditStudyXp, xpOf, levelOf };
