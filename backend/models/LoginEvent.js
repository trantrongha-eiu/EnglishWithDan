const mongoose = require('mongoose');

// One student login (utils/deviceSession.js claimSlot). Feeds the admin
// "Nghi chia sẻ tài khoản" report: an account used by several people shows up
// as many different devices / networks, and as logins that keep kicking the
// other device out of its slot (two people taking turns on one account —
// the 1 PC + 1 mobile limit stops them using it at the SAME time, not that).
const LoginEventSchema = new mongoose.Schema({
  userId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  at:       { type: Date, required: true },
  dt:       { type: String, enum: ['desktop', 'mobile'], required: true },
  ip:       { type: String, default: '' },
  // Browser id from the login page's localStorage, or '' (old clients).
  deviceId: { type: String, default: '' },
  os:       { type: String, default: 'other' },
  browser:  { type: String, default: 'other' },
  // This login took the slot from a DIFFERENT device that was signed in.
  kicked:   { type: Boolean, default: false },
  kickedIp: { type: String, default: '' },
}, { versionKey: false });

LoginEventSchema.index({ userId: 1, at: -1 });
// Same 3-month retention as every other activity-history collection (also
// serves the report's "last N days" range scan).
LoginEventSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model('LoginEvent', LoginEventSchema);
