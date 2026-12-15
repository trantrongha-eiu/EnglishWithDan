const crypto = require('crypto');
const authService = require('../services/authService');
const shopService = require('../services/shopService');
const { requestContext } = require('../utils/deviceSession');

// ── OAuth login-CSRF protection ──────────────────────────────
// passport.authenticate('google', {session:false, ...}) can't use
// passport's built-in session-backed state verification (no session
// middleware is mounted — this app is JWT-only). Without some binding
// between the browser that started the flow and the one that completes
// it, an attacker can start their own Google login, capture the
// not-yet-consumed callback URL (valid authorization code), and get a
// victim to open it — the server would exchange the attacker's code and
// hand the resulting JWT to the victim's browser (login/session-swap
// CSRF). A short-lived, single-purpose, httpOnly nonce cookie (scoped to
// this route only, never used for auth) closes that gap without adding
// a session store or a new dependency.
const OAUTH_NONCE_COOKIE = 'g_oauth_nonce';
const OAUTH_NONCE_LEN = 32; // hex chars (16 bytes)

// State layout: <nonce>[~r][:<encoded next>]. The "~r" flag marks a
// sign-up started from register.html: the account is created but no
// session is issued — the student is sent to login.html to sign in.
const REGISTER_FLAG = '~r';
function packOAuthState(nonce, next, register) {
  const base = register ? nonce + REGISTER_FLAG : nonce;
  return next ? `${base}:${encodeURIComponent(next)}` : base;
}
function unpackOAuthState(state) {
  const nonce = (state || '').slice(0, OAUTH_NONCE_LEN);
  let rest = (state || '').slice(OAUTH_NONCE_LEN);
  const register = rest.startsWith(REGISTER_FLAG);
  if (register) rest = rest.slice(REGISTER_FLAG.length);
  let next = '';
  if (rest.startsWith(':')) {
    // decodeURIComponent throws on malformed %-sequences — a crafted
    // ?state= must degrade to "no next redirect", not a 500 (security audit finding).
    try { next = decodeURIComponent(rest.slice(1)); } catch { next = ''; }
  }
  return { nonce, next, register };
}
function parseCookie(req, name) {
  const header = req.headers.cookie || '';
  const match = header.split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : null;
}
function setOAuthNonceCookie(res, nonce) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${OAUTH_NONCE_COOKIE}=${nonce}; HttpOnly; SameSite=Lax; Max-Age=600; Path=/api/auth/google${secure}`);
}
function clearOAuthNonceCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${OAUTH_NONCE_COOKIE}=; HttpOnly; SameSite=Lax; Max-Age=0; Path=/api/auth/google${secure}`);
}

// Middleware — must run BEFORE passport.authenticate('google', ...) on the
// callback route, since that middleware performs the authorization-code
// exchange itself; rejecting after it runs would be too late.
exports.verifyOAuthState = (req, res, next) => {
  const { nonce } = unpackOAuthState(typeof req.query.state === 'string' ? req.query.state : '');
  const cookieNonce = parseCookie(req, OAUTH_NONCE_COOKIE);
  clearOAuthNonceCookie(res); // single-use regardless of outcome
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  if (!nonce || !cookieNonce || nonce !== cookieNonce) {
    return res.redirect(`${frontendUrl}/login.html?error=oauth_state_mismatch`);
  }
  next();
};

// ── POST /api/auth/register ─────────────────────────────────
// The email is checked for real/fake synchronously (utils/emailCheck — no
// SMTP send in the request path, which is what used to make sign-up hang),
// the account is created active, and the client goes straight to login.
const BAD_EMAIL_MESSAGES = {
  invalid:       'Email không hợp lệ.',
  gmail_invalid: 'Địa chỉ Gmail này không tồn tại (tên Gmail phải dài 6–30 ký tự, chỉ gồm chữ, số và dấu chấm).',
  disposable:    'Vui lòng dùng địa chỉ email thật — email tạm thời không được chấp nhận.',
  typo:          'Tên miền email có vẻ bị gõ sai.',
  no_mx:         'Tên miền email này không nhận được thư. Vui lòng kiểm tra lại địa chỉ email.',
};

exports.register = async (req, res) => {
  try {
    const { firstName, lastName, username, email, password } = req.body;
    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string'
        || !username.trim() || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin' });
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(username.trim())) {
      return res.status(400).json({ success: false, message: 'Username dài 3–30 ký tự, chỉ gồm chữ cái, số và dấu gạch dưới' });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: 'Mật khẩu phải có ít nhất 8 ký tự' });
    }

    const result = await authService.registerUser({
      firstName: typeof firstName === 'string' ? firstName.trim().slice(0, 50) : '',
      lastName: typeof lastName === 'string' ? lastName.trim().slice(0, 50) : '',
      username: username.trim(),
      email,
      password,
      // Affiliate link code (?ref=) kept by visit-tracker.js — optional
      ref: typeof req.body.ref === 'string' ? req.body.ref : '',
    });
    if (result.status === 'bad_email') {
      const message = result.suggestion
        ? `${BAD_EMAIL_MESSAGES.typo} Có phải bạn muốn nhập ${result.suggestion}?`
        : BAD_EMAIL_MESSAGES[result.reason] || BAD_EMAIL_MESSAGES.invalid;
      return res.status(400).json({ success: false, code: 'BAD_EMAIL', reason: result.reason, suggestion: result.suggestion, message });
    }
    if (result.status === 'duplicate') {
      return res.status(400).json({ success: false, message: 'Email hoặc Username đã tồn tại' });
    }

    res.status(201).json({ success: true, email: result.email, message: 'Đăng ký thành công! Mời bạn đăng nhập.' });
  } catch (err) {
    console.error('[Auth] register error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── POST /api/auth/verify-email ─────────────────────────────
// Body: { token }. Consumes the emailed link, marks the account verified,
// starts the 3-day trial, and returns a session.
exports.verifyEmail = async (req, res) => {
  try {
    const { token } = req.body;
    const result = await authService.verifyEmailToken(token, requestContext(req));
    if (result.status === 'invalid') {
      return res.status(400).json({ success: false, message: 'Liên kết xác minh không hợp lệ hoặc đã hết hạn.' });
    }
    res.json({ success: true, token: result.token, user: result.user });
  } catch (err) {
    console.error('[Auth] verifyEmail error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── POST /api/auth/resend-verification ─────────────────────
// Body: { email }. Deliberately returns the same response whether or not
// the address exists / is already verified (no user enumeration).
exports.resendVerification = async (req, res) => {
  try {
    await authService.resendVerification(req.body.email);
  } catch (err) {
    console.error('[Auth] resendVerification error:', err);
  }
  res.json({ success: true, message: 'Nếu email chưa được xác minh, chúng tôi đã gửi lại liên kết xác minh.' });
};

// ── POST /api/auth/login ────────────────────────────────────
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await authService.loginUser({ email, password }, requestContext(req));

    // not_found and wrong_password deliberately return the identical
    // status+message (user-enumeration fix, security audit) — an attacker
    // must not be able to tell "no such account" from "wrong password" by
    // response shape alone.
    if (result.status === 'not_found' || result.status === 'wrong_password') {
      return res.status(401).json({ success: false, message: 'Sai email/username hoặc mật khẩu' });
    }
    // Sign-up is Google-only, so most accounts have no password: say how in
    if (result.status === 'social_only') return res.status(400).json({ success: false, message: 'Tài khoản này đăng nhập bằng Google — bấm "Đăng nhập bằng Google" bên dưới, hoặc "Quên mật khẩu?" để tạo mật khẩu.' });
    if (result.status === 'banned') {
      return res.status(403).json({ success: false, message: 'Tài khoản của bạn đã bị cấm. Vui lòng liên hệ giáo viên để mở khóa.' });
    }

    // Owner of a legendary linh thú → site-wide "chủ nhân vừa đăng nhập".
    // Awaited so the row exists before the first feed poll; never throws.
    await shopService.announceLogin(result.user.id);
    res.json({ success: true, token: result.token, user: result.user });
  } catch (err) {
    console.error('[Auth] login error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── POST /api/auth/forgot-password ──────────────────────────
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const result = await authService.requestPasswordReset(email);

    // Don't reveal if email exists
    if (result.status === 'no_such_user') {
      return res.json({ success: true, message: 'Nếu email tồn tại, chúng tôi sẽ gửi mã xác nhận.' });
    }
    if (result.status === 'email_not_configured' || result.status === 'email_failed') {
      return res.status(500).json({ success: false, message: 'Không thể gửi email lúc này. Vui lòng thử lại sau.' });
    }

    res.json({ success: true, message: 'Mã xác nhận đã được gửi đến email của bạn.' });
  } catch (err) {
    console.error('[Auth] forgotPassword error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── POST /api/auth/verify-otp ───────────────────────────────
exports.verifyOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const result = await authService.verifyOTP(email, otp);

    if (result.status === 'invalid') {
      return res.status(400).json({ success: false, message: 'Mã không hợp lệ hoặc đã hết hạn' });
    }

    res.json({ success: true, resetToken: result.resetToken });
  } catch (err) {
    console.error('[Auth] verifyOTP error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── POST /api/auth/reset-password ──────────────────────────
exports.resetPassword = async (req, res) => {
  try {
    const { resetToken, newPassword } = req.body;
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Mật khẩu phải có ít nhất 8 ký tự' });
    }

    const result = await authService.resetPassword(resetToken, newPassword);
    if (result.status === 'bad_token') return res.status(400).json({ success: false, message: 'Token không hợp lệ hoặc đã hết hạn' });
    if (result.status === 'bad_purpose') return res.status(400).json({ success: false, message: 'Token không hợp lệ' });
    if (result.status === 'not_found') return res.status(404).json({ success: false, message: 'Tài khoản không tồn tại' });

    res.json({ success: true, message: 'Mật khẩu đã được đặt lại thành công' });
  } catch (err) {
    console.error('[Auth] resetPassword error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── GET /api/auth/me ─────────────────────────────────────────
// Returns fresh user payload (plan auto-expired by the auth middleware)
exports.me = (req, res) => {
  res.json({ success: true, user: authService.userPayload(req.user) });
};

// ── POST /api/auth/logout ────────────────────────────────────
// BUG-023: previously logout was purely client-side (clear localStorage),
// so a token stayed valid against the API for its full remaining 7-day
// life regardless of "logout". This invalidates every token issued for
// this user up to now, on every device — see authService.logoutAllSessions.
// A student's device-slot token only signs out that one device
// (authService.logoutSession / utils/deviceSession.js).
exports.logout = async (req, res) => {
  try {
    await authService.logoutSession(req.user._id, req.authSession);
    // 🔔 this browser stops getting the account's notifications (the
    // client remembers its push endpoint — js/shared/auth-service.js)
    const ep = req.body && req.body.pushEndpoint;
    if (ep) await require('../services/pushService').unsubscribe(req.user, String(ep).slice(0, 1000)).catch(() => {});
    res.json({ success: true });
  } catch (err) {
    console.error('[Auth] logout error:', err);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
};

// ── GET /api/auth/google (called by the client, kicks off OAuth) ────
exports.startGoogleAuth = (req, res, next) => {
  const passport = require('passport');
  // Thread the post-login destination through Google's OAuth `state`
  // param (the standard way to preserve app state across the OAuth
  // round trip) so users deep-linking into a protected page can be
  // sent back to it after signing in with Google, not just JWT login.
  // Only accept safe, same-site relative paths — never a full URL —
  // to avoid turning this into an open redirect.
  const rawNext = typeof req.query.next === 'string' ? req.query.next : '';
  const safeNext = /^\/[^/\\]|^[a-zA-Z0-9][\w-]*\.html/.test(rawNext) && !rawNext.includes('://')
    ? rawNext
    : '';
  const register = req.query.mode === 'register';
  const nonce = crypto.randomBytes(OAUTH_NONCE_LEN / 2).toString('hex');
  setOAuthNonceCookie(res, nonce);
  passport.authenticate('google', {
    scope: ['profile', 'email'],
    session: false,
    state: packOAuthState(nonce, safeNext, register)
  })(req, res, next);
};

// ── GET /api/auth/google/callback (called by passport) ──────
exports.googleCallback = async (req, res) => {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  try {
    if (req.user.isBanned) {
      return res.redirect(`${frontendUrl}/login.html?error=banned`);
    }
    // 'state' carries the CSRF nonce + pre-login destination through the
    // OAuth round trip (packed in startGoogleAuth, already verified by
    // verifyOAuthState before this handler runs) — echo the destination
    // back to auth-callback.html as `next` so it can send the user back to
    // the page they originally deep-linked into, same as the JWT login flow.
    // Sign-up from register.html (mode=register) ends the same way: passport's
    // verify callback has just created the account, and the new student is
    // signed straight in (2026-12-12; it used to stop at login.html and make
    // them go through Google a second time).
    const { next: state } = unpackOAuthState(typeof req.query.state === 'string' ? req.query.state : '');
    const nextParam = state ? `&next=${encodeURIComponent(state)}` : '';
    const { token, user } = await authService.completeGoogleLogin(req.user, requestContext(req));
    shopService.announceLogin(req.user._id).catch(() => {});
    const payload = encodeURIComponent(JSON.stringify(user));
    res.redirect(`${frontendUrl}/auth-callback.html?token=${token}&user=${payload}${nextParam}`);
  } catch (err) {
    res.redirect(`${frontendUrl}/login.html?error=social_auth_failed`);
  }
};
