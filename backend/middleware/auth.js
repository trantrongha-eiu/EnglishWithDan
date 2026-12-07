const jwt  = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../utils/logger');
const deviceSession = require('../utils/deviceSession');

// What a guest token may call: the Entrance Test itself, its proctor
// screenshots, and the session basics every page boots with (the nav
// summary only hands a guest its /auth/me part — routes/nav.js).
const GUEST_ALLOWED = [/^\/api\/entrance-test(\/|$)/, /^\/api\/proctor(\/|$)/, /^\/api\/auth\/(me|logout)$/, /^\/api\/nav\/summary$/];
function isGuestAllowedPath(url) {
  const path = String(url || '').split('?')[0];
  return GUEST_ALLOWED.some((re) => re.test(path));
}

// What a parent token may call: their own read-only parent API, plus the
// session basics parent.html needs (who am I, log out, change the temporary
// password). Everything else — the practice content students pay for, the
// student "my/*" endpoints — is closed to them.
const PARENT_ALLOWED = [/^\/api\/parent(\/|$)/, /^\/api\/auth\/(me|logout)$/, /^\/api\/user\/change-password$/];
function isParentAllowedPath(url) {
  const path = String(url || '').split('?')[0];
  return PARENT_ALLOWED.some((re) => re.test(path));
}

const LAST_SEEN_THROTTLE_MS = 60 * 1000;

module.exports = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Không có token xác thực' });
    }

    const token   = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // A single-purpose token (the 15-min password-reset one — authService
    // signs it with the same secret) is not a login: without this it opened
    // every API, and having no session id it also slipped past the 1 PC +
    // 1 mobile device limit.
    if (decoded.purpose) {
      return res.status(401).json({ success: false, message: 'Token không hợp lệ hoặc đã hết hạn' });
    }
    // savedVocab is a legacy word list (unbounded, never read via req.user —
    // vocab lives in VocabBook now); skipping it keeps this per-request
    // lookup small. Still a full document: services mutate and .save() req.user.
    const user    = await User.findById(decoded.id).select('-password -savedVocab');

    if (!user) {
      return res.status(401).json({ success: false, message: 'Tài khoản không tồn tại' });
    }

    // ── BUG-023: reject a token issued before the user's last revocation
    // event (logout / password change / password reset) ──
    // Compared in whole seconds, matching JWT `iat`'s native precision
    // (seconds since epoch) — user.tokenValidAfter has millisecond
    // precision, so truncating it down avoids rejecting a token minted in
    // the same second a revocation was recorded (e.g. change-password
    // immediately reissues a fresh token for the current session; without
    // this truncation a same-second fresh token could be born already
    // "revoked").
    if (user.tokenValidAfter && decoded.iat < Math.floor(user.tokenValidAfter.getTime() / 1000)) {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' });
    }

    // ── 1 PC + 1 mobile per student: this token's device slot was taken
    // over by a newer login on another device (utils/deviceSession.js) ──
    const sessionState = deviceSession.checkSession(user, decoded);
    if (sessionState === 'revoked') {
      return res.status(401).json({ success: false, message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' });
    }
    if (sessionState === 'replaced') {
      const where = decoded.dt ? ` (${deviceSession.deviceLabel(decoded.dt)})` : '';
      return res.status(401).json({
        success: false, code: 'SESSION_REPLACED',
        message: `Tài khoản của bạn vừa được đăng nhập trên một thiết bị khác${where}. Mỗi tài khoản chỉ dùng được trên 1 máy tính và 1 điện thoại cùng lúc.`,
      });
    }

    // ── Chặn token cũ nếu tài khoản đã bị cấm sau khi login ──
    if (user.isBanned) {
      // Worth a security-audit log line: a still-valid token was rejected
      // because the account was banned after issuance. Routine 401s
      // (expired/invalid tokens, extremely high-volume) are deliberately
      // NOT logged here to avoid drowning this signal in noise.
      logger.auth('Rejected request from banned user', { userId: String(user._id) });
      return res.status(403).json({
        success: false,
        message: 'Tài khoản của bạn đã bị cấm. Vui lòng liên hệ giáo viên để mở khóa.'
      });
    }

    // Auto-expire plan nếu đã hết hạn. planExpiresAt/planStartedAt are
    // deliberately left in place (not cleared) — they're the only signal
    // the frontend has to tell "this account WAS premium and it just
    // expired" (show renew-Premium copy) apart from "this is a free
    // account whose 3-day trial ran out" (show trial-expired copy); see
    // frontend/js/nav.js's _showTrialExpiredModalOnce().
    if (user.plan === 'premium' && user.planExpiresAt && user.planExpiresAt < new Date()) {
      user.plan = 'free';
      // Awaited (unlike lastSeen below) — callers read the DB right after
      // a gated request completes to confirm the downgrade stuck; a
      // fire-and-forget write here raced that read intermittently in CI.
      await User.updateOne({ _id: user._id }, { plan: 'free' }).catch(() => {});
    }

    // A guest (no-login Entrance Test taker — services/entranceGuestService.js)
    // gets a real token so the whole proctored test flow works unchanged,
    // but that token opens nothing else on the site.
    if (user.role === 'guest' && !isGuestAllowedPath(req.originalUrl)) {
      return res.status(403).json({
        success: false, code: 'GUEST_ENTRANCE_ONLY',
        message: 'Tài khoản khách chỉ dùng để làm Test đầu vào. Vui lòng đăng nhập để dùng các tính năng khác.',
      });
    }
    if (user.role === 'parent' && !isParentAllowedPath(req.originalUrl)) {
      return res.status(403).json({
        success: false, code: 'PARENT_READ_ONLY',
        message: 'Tài khoản phụ huynh chỉ dùng để theo dõi việc học của con.',
      });
    }

    req.user = user;
    req.authSession = decoded.sid ? { sid: decoded.sid, dt: decoded.dt || null } : null;
    // Cập nhật lastSeen — fire-and-forget, không chặn request. Throttled to
    // once a minute: a page load fires ~15 authed calls, and every reader
    // ("online" = lastSeen within 5 min — admin online-users, peer chat)
    // only needs minute precision.
    const now = new Date();
    if (!user.lastSeen || now - user.lastSeen >= LAST_SEEN_THROTTLE_MS) {
      User.updateOne({ _id: user._id }, { lastSeen: now }).catch(() => {});
    }
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Token không hợp lệ hoặc đã hết hạn' });
  }
};