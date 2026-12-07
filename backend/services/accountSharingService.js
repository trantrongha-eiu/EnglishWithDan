'use strict';

// "Nghi chia sẻ tài khoản" — spots student accounts that look used by more
// than one person, from the LoginEvent log written at every student login.
//
// The 1 PC + 1 mobile limit (utils/deviceSession.js) already stops two people
// using one account at the same moment; what it can't stop is people taking
// turns, each login kicking the other device out. That shows up here as:
//   • kicks    — logins that took the slot from a different signed-in device
//   • devices  — distinct browsers/devices (deviceId, else IP + OS + browser)
//   • networks — distinct IP networks (first 3 octets / first 4 IPv6 groups),
//                so a phone hopping between mobile-data IPs counts once-ish
// A student with a home PC, a phone and a school PC is normal (≈3 devices,
// 2–4 networks); several kicks a week across many devices is not.

const mongoose = require('mongoose');
const LoginEvent = require('../models/LoginEvent');
const User = require('../models/User');
const deviceSession = require('../utils/deviceSession');
const SearchMatch = require('../utils/searchMatch');

const USER_FIELDS = 'firstName lastName username email avatar className plan isBanned';

function browserFamily(ua) {
  const s = String(ua || '');
  if (/Zalo/i.test(s)) return 'zalo';
  if (/FBAN|FBAV|FB_IAB/i.test(s)) return 'facebook';
  if (/CocCoc|coc_coc/i.test(s)) return 'coccoc';
  if (/Edg\//i.test(s)) return 'edge';
  if (/OPR\/|Opera/i.test(s)) return 'opera';
  if (/SamsungBrowser/i.test(s)) return 'samsung';
  if (/Firefox|FxiOS/i.test(s)) return 'firefox';
  if (/Chrome|CriOS/i.test(s)) return 'chrome';
  if (/Safari/i.test(s)) return 'safari';
  return 'other';
}

function networkOf(ip) {
  const s = String(ip || '').replace(/^::ffff:/, '');
  if (!s) return '';
  if (s.includes('.')) return s.split('.').slice(0, 3).join('.');
  return s.split(':').slice(0, 4).join(':');
}

// Called by deviceSession.claimSlot for every student login. Never throws:
// a logging failure must not block a login.
async function recordLogin({ userId, dt, ctx, kicked, kickedIp }) {
  try {
    await LoginEvent.create({
      userId,
      at: new Date(),
      dt,
      ip: String(ctx.ip || '').slice(0, 64),
      deviceId: String(ctx.deviceId || '').slice(0, 64),
      os: deviceSession.osFamily(ctx.ua),
      browser: browserFamily(ctx.ua),
      kicked: !!kicked,
      kickedIp: kicked ? String(kickedIp || '').slice(0, 64) : '',
    });
  } catch (e) { /* not essential */ }
}

function deviceKey(e) {
  return e.deviceId ? `d:${e.deviceId}` : `u:${e.ip}|${e.os}|${e.browser}`;
}

// 0 = normal … higher = more likely shared. Weights: a kick is the strongest
// signal (someone else was signed in), then devices beyond 3, networks beyond 4.
function scoreOf({ kicks, devices, networks }) {
  return kicks * 3 + Math.max(0, devices - 3) * 2 + Math.max(0, networks - 4);
}

function levelOf(score) {
  if (score >= 12) return 'high';
  if (score >= 5) return 'medium';
  if (score > 0) return 'low';
  return 'none';
}

function clampDays(days) {
  const n = parseInt(days, 10);
  return Number.isFinite(n) ? Math.min(90, Math.max(1, n)) : 30;
}

// GET /admin/account-sharing — suspicious accounts, most suspicious first.
async function listSuspicious({ days, search, minLevel = 'low', page = 1, limit = 50 } = {}) {
  days = clampDays(days);
  const since = new Date(Date.now() - days * 864e5);
  const rows = await LoginEvent.aggregate([
    { $match: { at: { $gte: since } } },
    { $group: {
      _id: '$userId',
      logins: { $sum: 1 },
      kicks: { $sum: { $cond: ['$kicked', 1, 0] } },
      deviceIds: { $addToSet: '$deviceId' },
      // Fallback identity for logins without a deviceId.
      anonDevices: { $addToSet: { $cond: [{ $eq: ['$deviceId', ''] }, { $concat: ['$ip', '|', '$os', '|', '$browser'] }, null] } },
      ips: { $addToSet: '$ip' },
      lastAt: { $max: '$at' },
    } },
  ]).allowDiskUse(true);

  const order = ['none', 'low', 'medium', 'high'];
  const minIdx = Math.max(0, order.indexOf(minLevel));
  let list = rows.map((r) => {
    const devices = r.deviceIds.filter(Boolean).length + r.anonDevices.filter(Boolean).length;
    const networks = new Set(r.ips.map(networkOf).filter(Boolean)).size;
    const stats = { logins: r.logins, kicks: r.kicks, devices, networks };
    const score = scoreOf(stats);
    return { userId: String(r._id), ...stats, ips: r.ips.filter(Boolean).length, lastAt: r.lastAt, score, level: levelOf(score) };
  }).filter((r) => order.indexOf(r.level) >= minIdx && r.level !== 'none');

  const users = await User.find({ _id: { $in: list.map((r) => r.userId) } }).select(USER_FIELDS).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  list = list.filter((r) => byId.has(r.userId)).map((r) => ({ ...r, user: byId.get(r.userId) }));
  if (search && SearchMatch.norm(search)) {
    list = list.filter(({ user: u }) => SearchMatch.matches([u.firstName, u.lastName, u.username, u.email, u.className], search));
  }
  list.sort((a, b) => b.score - a.score || b.kicks - a.kicks || new Date(b.lastAt) - new Date(a.lastAt));

  const counts = { high: 0, medium: 0, low: 0 };
  for (const r of list) counts[r.level]++;
  limit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
  page = Math.max(1, parseInt(page, 10) || 1);
  return { days, total: list.length, counts, students: list.slice((page - 1) * limit, page * limit) };
}

// GET /admin/account-sharing/:userId — the login log + a device summary.
async function userDetail(userId, { days } = {}) {
  if (!mongoose.isValidObjectId(userId)) return null;
  days = clampDays(days);
  const user = await User.findById(userId).select(USER_FIELDS).lean();
  if (!user) return null;
  const since = new Date(Date.now() - days * 864e5);
  const events = await LoginEvent.find({ userId, at: { $gte: since } })
    .sort({ at: -1 }).limit(500).select('-userId -_id').lean();

  const devMap = new Map();
  for (const e of events) {
    const k = deviceKey(e);
    const d = devMap.get(k) || { key: k, dt: e.dt, os: e.os, browser: e.browser, logins: 0, kicks: 0, ips: new Set(), firstAt: e.at, lastAt: e.at };
    d.logins++;
    if (e.kicked) d.kicks++;
    if (e.ip) d.ips.add(e.ip);
    if (e.at < d.firstAt) d.firstAt = e.at;
    if (e.at > d.lastAt) d.lastAt = e.at;
    devMap.set(k, d);
  }
  const devices = [...devMap.values()]
    .map((d) => ({ ...d, ips: [...d.ips] }))
    .sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  const stats = {
    logins: events.length,
    kicks: events.filter((e) => e.kicked).length,
    devices: devices.length,
    networks: new Set(events.map((e) => networkOf(e.ip)).filter(Boolean)).size,
  };
  const score = scoreOf(stats);
  return { days, user, ...stats, score, level: levelOf(score), devices, events };
}

module.exports = { recordLogin, listSuspicious, userDetail, browserFamily, networkOf, scoreOf, levelOf };
