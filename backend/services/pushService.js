'use strict';

// 🔔 Web Push — notifications on the student's phone / computer even when
// the site is closed (user request 2026-12-15: reminders used to show only
// as popups once the student had already opened the site).
//
//   subscribe / unsubscribe   one PushSubscription per browser (sw.js shows it)
//   sendToUsers               the one sender: prefs, quiet hours, dedupe,
//                             dead subscriptions removed
//   notifyMessage(s)          every new Hộp thư message (Message model hooks)
//   cron/pushReminders.js     phiên từ vựng mở + lộ trình buổi tối
//
// Off (every call a no-op) until VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are
// set — see config.push.
const webpush = require('web-push');
const config = require('../config');
const PushSubscription = require('../models/PushSubscription');
const PushLog = require('../models/PushLog');
const User = require('../models/User');
const logger = require('../utils/logger');

const VN_OFFSET = 7 * 3600 * 1000;
const MAX_FAILS = 5;
const CONCURRENCY = 5;
// Nothing but a reminder the student asked for goes out at night: a message
// arriving 22:30–06:30 (VN) stays in Hộp thư only.
const QUIET_FROM = 22 * 60 + 30;
const QUIET_TO = 6 * 60 + 30;

let configured = null; // the keys webpush was set up with
function enabled() {
  const { publicKey, privateKey, subject } = config.push || {};
  if (!publicKey || !privateKey) return false;
  if (configured !== publicKey) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      configured = publicKey;
    } catch (e) {
      logger.error('push', 'bad VAPID keys — push stays off', { errorMessage: e.message });
      return false;
    }
  }
  return true;
}

function publicKey() {
  return enabled() ? config.push.publicKey : null;
}

const vnMinutes = (t = Date.now()) => {
  const d = new Date(t + VN_OFFSET);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
function isQuietHours(t = Date.now()) {
  const m = vnMinutes(t);
  return m >= QUIET_FROM || m < QUIET_TO;
}

function prefsOf(user) {
  const p = (user && user.pushPrefs) || {};
  return { reminders: p.reminders !== false, messages: p.messages !== false };
}

// ── Subscriptions ───────────────────────────────────────────────────────

function badInput(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

function cleanSubscription(sub) {
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!/^https:\/\/[^\s]{8,}$/.test(endpoint) || endpoint.length > 1000) throw badInput('Đăng ký thông báo không hợp lệ');
  if (!/^[\w-]{20,200}$/.test(p256dh) || !/^[\w-]{8,100}$/.test(auth)) throw badInput('Đăng ký thông báo không hợp lệ');
  return { endpoint, keys: { p256dh, auth } };
}

async function subscribe(user, sub, ua = '') {
  if (!enabled()) throw Object.assign(new Error('Thông báo đẩy chưa được bật trên máy chủ'), { statusCode: 503 });
  const clean = cleanSubscription(sub);
  const agent = String(ua || '').slice(0, 300);
  await PushSubscription.updateOne(
    { endpoint: clean.endpoint },
    {
      $set: {
        userId: user._id, keys: clean.keys, ua: agent,
        device: /Mobi|Android|iPhone|iPad/i.test(agent) ? 'mobile' : 'desktop', failCount: 0,
      },
    },
    { upsert: true },
  );
  return status(user);
}

async function unsubscribe(user, endpoint) {
  if (endpoint) await PushSubscription.deleteOne({ userId: user._id, endpoint: String(endpoint) });
  return status(user);
}

async function status(user) {
  const [devices, fresh] = await Promise.all([
    PushSubscription.find({ userId: user._id }).select('device createdAt lastOkAt').sort({ createdAt: -1 }).lean(),
    User.findById(user._id).select('pushPrefs').lean(),
  ]);
  return {
    enabled: enabled(),
    publicKey: publicKey(),
    devices: devices.map((d) => ({ device: d.device, since: d.createdAt, lastOkAt: d.lastOkAt })),
    prefs: prefsOf(fresh || user),
  };
}

async function setPrefs(user, body = {}) {
  const $set = {};
  for (const k of ['reminders', 'messages']) {
    if (body[k] !== undefined) $set[`pushPrefs.${k}`] = !!body[k];
  }
  if (Object.keys($set).length) await User.updateOne({ _id: user._id }, { $set });
  return status(user);
}

// ── Sending ─────────────────────────────────────────────────────────────

// payload: { title, body, url, tag }. One send per device; a dead device is
// dropped. Returns how many devices it reached.
async function sendToSubscriptions(subs, payload) {
  const data = JSON.stringify({
    title: String(payload.title || 'EnglishWithDan').slice(0, 120),
    body: String(payload.body || '').slice(0, 300),
    url: String(payload.url || '/app/dashboard'),
    tag: payload.tag ? String(payload.tag).slice(0, 60) : undefined,
  });
  let ok = 0;
  let next = 0;
  async function worker() {
    while (next < subs.length) {
      const s = subs[next++];
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, data, { TTL: 6 * 3600, urgency: 'normal' });
        ok += 1;
        await PushSubscription.updateOne({ _id: s._id }, { $set: { lastOkAt: new Date(), failCount: 0 } }).catch(() => {});
      } catch (err) {
        const code = err && err.statusCode;
        if (code === 404 || code === 410 || (s.failCount || 0) + 1 >= MAX_FAILS) {
          await PushSubscription.deleteOne({ _id: s._id }).catch(() => {});
        } else {
          await PushSubscription.updateOne({ _id: s._id }, { $inc: { failCount: 1 } }).catch(() => {});
        }
        if (code !== 404 && code !== 410) logger.error('push', 'send failed', { statusCode: code, errorMessage: err && err.message });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, subs.length) }, worker));
  return ok;
}

// The one sender. kind: 'messages' | 'reminders' (the user's switch for it);
// dedupeKey: sent at most once per user (PushLog); quiet: obey night hours.
async function sendToUsers(userIds, payload, { kind = 'messages', dedupeKey = null, quiet = true, now = Date.now() } = {}) {
  if (!enabled() || !userIds?.length) return { sent: 0, users: 0 };
  if (quiet && isQuietHours(now)) return { sent: 0, users: 0, quiet: true };
  const ids = [...new Set(userIds.map(String))];
  const subs = await PushSubscription.find({ userId: { $in: ids } }).lean();
  if (!subs.length) return { sent: 0, users: 0 };
  const users = await User.find({ _id: { $in: [...new Set(subs.map((s) => String(s.userId)))] } }).select('pushPrefs isBanned').lean();
  const wants = new Set(users.filter((u) => !u.isBanned && prefsOf(u)[kind]).map((u) => String(u._id)));
  let sent = 0;
  let reached = 0;
  for (const uid of wants) {
    if (dedupeKey) {
      try {
        await PushLog.create({ userId: uid, key: dedupeKey });
      } catch (err) {
        if (err && err.code === 11000) continue; // already sent
        throw err;
      }
    }
    const n = await sendToSubscriptions(subs.filter((s) => String(s.userId) === uid), payload);
    if (dedupeKey) await PushLog.updateOne({ userId: uid, key: dedupeKey }, { $set: { sent: n } }).catch(() => {});
    sent += n;
    if (n) reached += 1;
  }
  return { sent, users: reached };
}

// ── Hộp thư → push (models/Message.js hooks) ────────────────────────────

const plain = (s) => String(s || '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/[*_`#>]+/g, '')
  .replace(/\s+/g, ' ')
  .trim();

function messagePayload(m) {
  const body = plain(m.body);
  if (m.isPeer) return { title: `💬 ${m.fromName}`, body: body.slice(0, 160), url: '/app/inbox', tag: `peer-${m.fromId}` };
  const subject = plain(m.subject);
  return {
    title: subject ? `📩 ${subject}` : `📩 Tin nhắn từ ${m.fromName}`,
    body: (subject ? `${m.fromName}: ${body}` : body).slice(0, 160),
    url: '/app/inbox',
    tag: 'inbox',
  };
}

// New messages — called after save/insertMany, never throws. A broadcast
// goes to every student with notifications on.
async function notifyMessages(docs) {
  if (!enabled()) return;
  try {
    for (const m of docs || []) {
      if (!m || !m.body) continue;
      let to = [];
      if (m.toId) to = [m.toId];
      else if (m.isBroadcast) to = await PushSubscription.distinct('userId');
      to = to.filter((id) => String(id) !== String(m.fromId));
      if (to.length) await sendToUsers(to, messagePayload(m), { kind: 'messages' });
    }
  } catch (err) {
    logger.error('push', 'message notify failed', { errorMessage: err.message });
  }
}

// Push to every subscriber of these users right now (test button)
async function sendTest(user) {
  if (!enabled()) throw Object.assign(new Error('Thông báo đẩy chưa được bật trên máy chủ'), { statusCode: 503 });
  const subs = await PushSubscription.find({ userId: user._id }).lean();
  if (!subs.length) throw badInput('Thiết bị này chưa bật thông báo');
  const sent = await sendToSubscriptions(subs, {
    title: '🔔 Thông báo đã bật!', body: 'Dan sẽ nhắc bạn giờ học từ vựng, lịch lộ trình và tin nhắn mới ở đây.',
    url: '/app/profile?tab=notify', tag: 'test',
  });
  return { sent };
}

// Admin overview: who has it on
async function stats() {
  const [devices, users] = await Promise.all([
    PushSubscription.countDocuments(),
    PushSubscription.distinct('userId'),
  ]);
  return { enabled: enabled(), devices, users: users.length };
}

module.exports = {
  enabled, publicKey, isQuietHours, subscribe, unsubscribe, status, setPrefs,
  sendToUsers, sendToSubscriptions, notifyMessages, messagePayload, sendTest, stats,
};
