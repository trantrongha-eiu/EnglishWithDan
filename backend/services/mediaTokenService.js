'use strict';

// Sealed, expiring media tokens.
//
// Premium media (right now: Listening audio) is stored on Cloudinary as a
// permanent, unauthenticated `secure_url`. We must not hand that URL to
// the client, or a copied link works forever for anyone. Instead the API
// hands out `<backend>/api/media/listening?token=<sealed>` where the token
// is an AES-256-GCM sealed blob holding the real origin URL + an expiry +
// the user it was issued to.
//
//   - The sealing key is derived from a server-only secret
//     (config.media.tokenSecret) — it is NEVER sent to the frontend, and
//     the client cannot forge or read the token (GCM = confidential +
//     tamper-evident).
//   - Tokens expire (config.media.urlTtlSeconds) so a leaked/shared link
//     stops working shortly after.
//   - The media route (controllers/media.controller.js) opens the token,
//     re-checks the expiry and that the URL is one of ours, then streams
//     the bytes — the Cloudinary URL never reaches the browser.
//
// This is a delivery-layer protection, NOT authorization: the endpoints
// that ISSUE tokens stay behind their existing auth / requirePremium /
// own-content checks. The short TTL is what bounds link sharing.
const crypto = require('crypto');
const config = require('../config');

const ALG = 'aes-256-gcm';
const IV_LEN = 12;
const TAG_LEN = 16;

// Only these hosts may be proxied — a hard stop against the sealed-URL
// mechanism ever being pointed at an internal address (SSRF), even though
// the URL is always one we put in the token ourselves.
// Plus the R2 bucket's custom domain (Listening audio, services/r2Service).
const ALLOWED_MEDIA_HOSTS = new Set(['res.cloudinary.com']);
try { if (config.r2 && config.r2.publicUrl) ALLOWED_MEDIA_HOSTS.add(new URL(config.r2.publicUrl).hostname); } catch { /* malformed R2_PUBLIC_URL — R2 audio just won't be proxied */ }

function key() {
  const secret = config.media.tokenSecret;
  if (!secret) throw new Error('media.tokenSecret is not configured');
  return crypto.createHash('sha256').update(String(secret)).digest(); // 32 bytes
}

function b64urlEncode(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

// True if a stored URL is one we can/should protect (a Cloudinary or R2 asset).
// Non-Cloudinary values (legacy local paths like "img/course-x.jpg", empty
// strings) are left untouched by the rewrite pass.
function isProtectableUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_MEDIA_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Seal an origin media URL into an opaque, expiring token.
 * @param {string} originUrl  the Cloudinary secure_url
 * @param {string|object} userId  who this token is issued to (for logging / limiter keying)
 * @param {number} [ttlSeconds]
 * @returns {string} url-safe token
 */
function sealMediaUrl(originUrl, userId, ttlSeconds = config.media.urlTtlSeconds, opts = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    u: userId ? String(userId) : null,
    url: originUrl,
    e: now + Math.max(60, ttlSeconds),
    // When the FIRST token of this chain was issued — a refresh
    // (refreshMediaToken) carries it over, so refreshing can never stretch
    // one legit issue past REFRESH_WINDOW_SECONDS.
    o: Number.isFinite(opts.origin) ? opts.origin : now,
  });
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALG, key(), iv);
  const ct = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return b64urlEncode(Buffer.concat([iv, tag, ct]));
}

/**
 * Open a sealed token.
 * @returns {{ ok: true, url: string, userId: string|null } | { ok: false, reason: 'malformed'|'expired' }}
 */
function openMediaToken(token, opts = {}) {
  let raw;
  try {
    raw = b64urlDecode(token);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!raw || raw.length < IV_LEN + TAG_LEN + 2) return { ok: false, reason: 'malformed' };

  const iv = raw.subarray(0, IV_LEN);
  const tag = raw.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ct = raw.subarray(IV_LEN + TAG_LEN);

  let payload;
  try {
    const decipher = crypto.createDecipheriv(ALG, key(), iv);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    payload = JSON.parse(pt.toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' }; // wrong key, tampered, or not JSON
  }

  if (!payload || typeof payload.url !== 'string' || typeof payload.e !== 'number') {
    return { ok: false, reason: 'malformed' };
  }
  if (!isProtectableUrl(payload.url)) return { ok: false, reason: 'malformed' };
  const now = Math.floor(Date.now() / 1000);
  const origin = typeof payload.o === 'number' ? payload.o : payload.e - config.media.urlTtlSeconds;
  if (now >= payload.e && !opts.allowExpired) return { ok: false, reason: 'expired' };

  return { ok: true, url: payload.url, userId: payload.u || null, origin, expired: now >= payload.e };
}

// A listening test can outlive its 1h token (a paused Practice run, a
// "Tiếp tục" resume from localStorage): the browser's next Range request
// then gets 403 and the audio just stops mid-test (reported 2026-12-10,
// "audio đang nghe thì bị đứng im"). The player asks for a fresh token for
// the SAME origin URL — only the user it was issued to, and only within
// REFRESH_WINDOW_SECONDS of the chain's first issue, so a lapsed user can't
// keep re-minting forever.
const REFRESH_WINDOW_SECONDS = 6 * 3600;

/**
 * @returns {{ ok: true, token: string } | { ok: false, reason: 'malformed'|'not_owner'|'too_old' }}
 */
function refreshMediaToken(token, userId) {
  const opened = openMediaToken(token, { allowExpired: true });
  if (!opened.ok) return opened;
  if (!opened.userId || String(opened.userId) !== String(userId)) return { ok: false, reason: 'not_owner' };
  const now = Math.floor(Date.now() / 1000);
  if (now - opened.origin > REFRESH_WINDOW_SECONDS) return { ok: false, reason: 'too_old' };
  return { ok: true, token: sealMediaUrl(opened.url, opened.userId, undefined, { origin: opened.origin }) };
}

module.exports = {
  sealMediaUrl,
  openMediaToken,
  refreshMediaToken,
  REFRESH_WINDOW_SECONDS,
  isProtectableUrl,
  ALLOWED_MEDIA_HOSTS,
};
