const mongoose = require('mongoose');

const MessageSchema = new mongoose.Schema({
  fromId:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  fromName:    { type: String, required: true },
  toId:        { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  subject:     { type: String, default: '' },
  body:        { type: String, required: true },
  isBroadcast: { type: Boolean, default: false },
  // Notification-center category, for the nav.js bell dropdown (see
  // userMessageService.getRecentNotifications). Every NEW write sets this
  // explicitly at its call site (grep `Message.create`/`Message.insertMany`)
  // — the 'personal' default only exists so older documents written before
  // this field existed still render as something sensible, not as a
  // migration requirement.
  type: { type: String, enum: ['broadcast', 'personal', 'reminder', 'gift'], default: 'personal' },
  // Student-to-student chat message (see services/peerService.js) — kept in
  // the same collection/shape as admin/teacher messages (fromId/toId/body
  // already generic), but flagged so the teacher-inbox queries in
  // userMessageService.js can exclude peer chat and peer-chat queries can
  // exclude admin/broadcast messages. Peer messages never set isBroadcast.
  isPeer:      { type: Boolean, default: false },
  isRead:      { type: Boolean, default: false }, // cho tin nhắn cá nhân
  // Personal message the student must open: nav.js shows a "Bạn có tin nhắn
  // mới" popup on every page load until isRead (opening it in inbox.html).
  // Set by the class page's "Nhắn tin" (classMessageService); automated
  // messages (tuition reminders etc.) leave it false.
  mustRead:    { type: Boolean, default: false },
  readBy:      [{ type: mongoose.Schema.Types.ObjectId }], // theo dõi ai đã đọc broadcast
  deletedBy:   [{ type: mongoose.Schema.Types.ObjectId }], // soft-delete theo từng user
  parentId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null }, // tin nhắn gốc nếu đây là phản hồi
  // Admin compensation gift attached to this message (búa Daniel / lửa streak).
  // claimedBy mirrors readBy — an array (not a bool) so the same field works
  // for both a personal message (at most 1 entry) and a broadcast gift sent
  // to everyone (each recipient claims independently).
  giftHammers:    { type: Number, default: 0 },
  giftStreakDays: { type: Number, default: 0 },
  // Kho đồ → 🎁 Tặng (shopService.giftItem / giftPet): the item or linh thú
  // is taken from the giver at once but only lands in the recipient's Kho
  // đồ when they press "Nhận quà" on this message (userMessageService.claimGift).
  giftItemKey:    { type: String, default: '' },
  giftItemQty:    { type: Number, default: 0 },
  giftPetId:      { type: String, default: '' },
  claimedBy:      [{ type: mongoose.Schema.Types.ObjectId }],
}, { timestamps: true });

// Serves GET /api/user/messages/unread-count and GET /api/user/messages (polled
// on effectively every page load for the nav badge) — previously an unindexed
// full collection scan.
MessageSchema.index({ toId: 1, isBroadcast: 1, isRead: 1 });
MessageSchema.index({ isBroadcast: 1, createdAt: -1 });
// Admin "sent messages" view filters by fromId — previously unindexed.
MessageSchema.index({ fromId: 1, createdAt: -1 });
// Peer chat: a 2-person thread's messages flow in both directions, and the
// conversation list needs "all my peer messages" regardless of direction —
// covers both without needing an $or across two separate indexes.
MessageSchema.index({ isPeer: 1, fromId: 1, toId: 1, createdAt: 1 });
MessageSchema.index({ isPeer: 1, toId: 1, fromId: 1, createdAt: 1 });
// Retention: auto-delete peer (student-to-student) chat messages 3 months
// after they were sent — a partial TTL index so it only ever matches
// isPeer:true rows. Teacher/admin messages, broadcasts, and gift messages
// (giftHammers/giftStreakDays/giftItemKey/giftPetId, which a student may
// not have claimed yet)
// are untouched regardless of age.
MessageSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 90 * 24 * 60 * 60, partialFilterExpression: { isPeer: true } }
);

// 🔔 Every NEW message also goes out as a Web Push notification to the
// recipient's devices (services/pushService.notifyMessages) — after the
// write, off the request path, never failing it. Updates (isRead, readBy…)
// don't notify.
function pushLater(docs) {
  if (!docs || !docs.length) return;
  setImmediate(() => {
    require('../services/pushService').notifyMessages(docs).catch(() => {});
  });
}
MessageSchema.pre('save', function markNew() {
  this.$locals.wasNew = this.isNew;
});
MessageSchema.post('save', function pushNew(doc) {
  if (doc.$locals && doc.$locals.wasNew) pushLater([doc]);
});
MessageSchema.post('insertMany', function pushMany(docs) {
  pushLater(docs);
});

module.exports = mongoose.model('Message', MessageSchema);
