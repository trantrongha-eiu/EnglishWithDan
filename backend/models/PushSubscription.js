const mongoose = require('mongoose');

// 🔔 One browser/phone that agreed to Web Push notifications
// (services/pushService.js). The endpoint is the push service's address for
// that browser — unique: a browser shared by two accounts belongs to the last
// one that switched notifications on there. Removed when the push service
// answers 404/410 (uninstalled, permission withdrawn) or after repeated
// failures.
const PushSubscriptionSchema = new mongoose.Schema({
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  endpoint:  { type: String, required: true, unique: true },
  keys: {
    p256dh: { type: String, required: true },
    auth:   { type: String, required: true },
  },
  ua:        { type: String, default: '' },
  device:    { type: String, default: '' }, // 'mobile' | 'desktop'
  lastOkAt:  { type: Date, default: null },
  failCount: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('PushSubscription', PushSubscriptionSchema);
