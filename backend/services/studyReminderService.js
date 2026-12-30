// "Bỏ qua" for the red study-reminder banner (nav.js), paid from the ví lửa.
// Paying hides the banner until a teacher reminds the student again; the
// teacher's own count (User.studyReminderCount) is left as it is.
const User = require('../models/User');

const WARN_AT = 3;          // reminders before the banner shows (same as nav.js)
const BASE_PRICE = 10;
const PRICE_GROWTH = 1.5;

// 10, 15, 23, 34, 51, … — always from the base, so rounding never piles up.
function skipPrice(skips) {
  return Math.round(BASE_PRICE * PRICE_GROWTH ** (skips || 0));
}

function isSkipped(u) {
  const at = u.studyReminderSkippedAt || 0;
  return at > 0 && (u.studyReminderCount || 0) <= at;
}

const hasWarning = (u) => (u.studyReminderCount || 0) >= WARN_AT && !isSkipped(u);

const FIELDS = 'studyReminderCount studyReminderSkippedAt studyReminderSkips flameWallet';

async function load(userId) {
  // Required here: shopService pulls in half the app, and authService needs
  // only the two pure helpers above.
  await require('./shopService').seedWallet(userId);
  return User.findById(userId).select(FIELDS).lean();
}

async function getSkipState(userId) {
  const u = await load(userId);
  if (!u) return { status: 'target_not_found' };
  if (!hasWarning(u)) return { status: 'no_reminder' };
  return { status: 'ok', price: skipPrice(u.studyReminderSkips), wallet: u.flameWallet || 0 };
}

async function skip(userId, agreedPrice) {
  const u = await load(userId);
  if (!u) return { status: 'target_not_found' };
  if (!hasWarning(u)) return { status: 'no_reminder' };
  const skips = u.studyReminderSkips || 0;
  const price = skipPrice(skips);
  if (Number(agreedPrice) !== price) return { status: 'price_changed', price };
  if ((u.flameWallet || 0) < price) return { status: 'not_enough', wallet: u.flameWallet || 0, price };
  // Guarded on everything read above, so a double click pays once.
  const paid = await User.findOneAndUpdate(
    {
      _id: userId,
      flameWallet: { $gte: price },
      studyReminderCount: u.studyReminderCount,
      studyReminderSkips: skips || { $in: [0, null] },
    },
    { $inc: { flameWallet: -price, studyReminderSkips: 1 }, $set: { studyReminderSkippedAt: u.studyReminderCount } },
    { returnDocument: 'after' }
  ).select(FIELDS).lean();
  if (!paid) return { status: 'price_changed' };
  return { status: 'ok', wallet: paid.flameWallet, price, nextPrice: skipPrice(paid.studyReminderSkips) };
}

module.exports = { skipPrice, isSkipped, getSkipState, skip };
