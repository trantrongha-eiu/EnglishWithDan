const mongoose = require('mongoose');

// 🎁 Đổi quà thật — one row per reward a student bought with 🔥
// (shopService.redeemReward). The 🔥 leave the wallet at once; an admin /
// teacher then marks it done (delivered) or rejected (🔥 refunded) in
// Admin → Cửa hàng lửa → Đổi quà. Kept (no TTL): it is a record of what the
// centre owes or gave.
const RewardRedemptionSchema = new mongoose.Schema({
  userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name:       { type: String, required: true },          // student's name at the time
  rewardKey:  { type: String, required: true },
  rewardName: { type: String, required: true },
  emoji:      { type: String, default: '🎁' },
  price:      { type: Number, required: true },
  note:       { type: String, default: '', maxlength: 500 },   // from the student
  status:     { type: String, enum: ['pending', 'done', 'rejected'], default: 'pending' },
  adminNote:  { type: String, default: '', maxlength: 500 },
  resolvedAt: { type: Date, default: null },
  resolvedBy: { type: String, default: '' },
}, { timestamps: true });

RewardRedemptionSchema.index({ status: 1, createdAt: -1 });
RewardRedemptionSchema.index({ userId: 1, rewardKey: 1, createdAt: -1 });

module.exports = mongoose.model('RewardRedemption', RewardRedemptionSchema);
