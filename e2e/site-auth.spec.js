// @ts-check
/**
 * The auth pages, now React (student-src/src/site/pages/Login.jsx, Register.jsx,
 * VerifyEmail.jsx, AuthCallback.jsx): what each action does. How they look next
 * to the old static pages is site-prerender.spec.js. The API is mocked; the
 * pages a sign-in leads to (dashboard, app, admin) are stubbed.
 *
 * Run: npx playwright test e2e/site-auth.spec.js --workers=2
 */
const { test, expect } = require('@playwright/test');
const path = require('path');
const { startStatic } = require('./helpers/parity');
const { openSite } = require('./helpers/site');

const FRONTEND = path.join(__dirname, '..', 'frontend');
const IDX = Number(process.env.TEST_PARALLEL_INDEX || 0);
const PORT = 3160 + 100 * IDX;
const BASE = `http://localhost:${PORT}`;
const STUDENT = { _id: 'u1', name: 'Học Viên', email: 'hv@example.com', role: 'student', emailVerified: true };

let server;
test.beforeAll(async () => { server = await startStatic(FRONTEND, PORT); });
test.afterAll(async () => { await new Promise((r) => server.close(r)); });

// Where a sign-in sends people: a stub that says where it landed
async function stubLanding(page) {
  const landing = /^\/(parent\.html|app\/(?!assets\/)|admin\/(?!assets\/))/;
  await page.route((u) => u.host === `localhost:${PORT}` && landing.test(u.pathname), (r) => r.fulfill({ contentType: 'text/html', body: '<p id="landed">landed</p>' }));
}
const open = async (page, url, opts = {}) => {
  await stubLanding(page);
  const r = await openSite(page, PORT, url, opts);
  if (!opts.noWait) await page.locator('html[data-hydrated="1"]').waitFor();
  return r;
};
const toastText = (page) => page.locator('.toast-container');

test.describe('login', () => {
  test('signs in and goes to the dashboard', async ({ page }) => {
    const { log, errors } = await open(page, '/login.html', { mock: { '/auth/login': { success: true, token: 'tok-1', user: STUDENT } } });
    await page.fill('#email', ' hv@example.com ');
    await page.fill('#password', 'secret123');
    await page.locator('.btn-login').click();
    await page.waitForURL(/\/app\/dashboard/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('tok-1');
    const sent = JSON.parse(log.find((l) => l.startsWith('POST /auth/login')).replace('POST /auth/login ', ''));
    expect(sent).toMatchObject({ email: 'hv@example.com', password: 'secret123' });
    expect(typeof sent.deviceId).toBe('string');
    expect(errors).toEqual([]);
  });

  test('next= is honoured after signing in', async ({ page }) => {
    await open(page, '/login.html?next=%2Fapp%2Fwriting', { mock: { '/auth/login': { success: true, token: 'tok-1', user: STUDENT } } });
    await page.fill('#email', 'hv');
    await page.fill('#password', 'secret123');
    await page.locator('.btn-login').click();
    await page.waitForURL(/\/app\/writing/);
  });

  test('a wrong password says so, and the button comes back', async ({ page }) => {
    await open(page, '/login.html', { mock: { '/auth/login': [401, { success: false, message: 'Sai email hoặc mật khẩu' }] } });
    await page.fill('#email', 'hv');
    await page.fill('#password', 'nope1234');
    await page.locator('.btn-login').click();
    await expect(toastText(page)).toContainText('Đăng nhập thất bại');
    await expect(toastText(page)).toContainText('Sai email hoặc mật khẩu');
    await expect(page.locator('.btn-login')).toHaveText('Đăng Nhập');
    await expect(page.locator('.btn-login')).toBeEnabled();
    await expect(page).toHaveURL(/login\.html/);
  });

  test('a banned account gets the locked message', async ({ page }) => {
    await open(page, '/login.html', { mock: { '/auth/login': [403, { success: false, message: 'Tài khoản đã bị cấm' }] } });
    await page.fill('#email', 'hv');
    await page.fill('#password', 'secret123');
    await page.locator('.btn-login').click();
    await expect(toastText(page)).toContainText('Tài khoản bị khóa');
  });

  test('an unverified account goes to the verify page', async ({ page }) => {
    await open(page, '/login.html', { mock: { '/auth/login': { success: true, token: 'tok-2', user: { ...STUDENT, emailVerified: false } } } });
    await page.fill('#email', 'hv');
    await page.fill('#password', 'secret123');
    await page.locator('.btn-login').click();
    await page.waitForURL(/verify-email\.html\?email=hv%40example\.com/);
  });

  test('show / hide the password', async ({ page }) => {
    await open(page, '/login.html');
    await expect(page.locator('#password')).toHaveAttribute('type', 'password');
    await page.locator('.toggle-password').click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    await expect(page.locator('.eye-icon')).toHaveClass(/fa-eye-slash/);
    await page.locator('.toggle-password').click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'password');
    await expect(page.locator('.eye-icon')).toHaveClass(/fa-eye(?!-)/);
  });

  test('just signed up: the email is filled in, the password has the cursor', async ({ page }) => {
    await open(page, '/login.html?registered=1&email=moi%40example.com');
    await expect(page.locator('#email')).toHaveValue('moi@example.com');
    await expect(page.locator('#password')).toBeFocused();
    await expect(toastText(page)).toContainText('Đăng ký thành công');
  });

  test('just signed up with Google: the Google button is pointed out', async ({ page }) => {
    await open(page, '/login.html?registered=google');
    await expect(page.locator('.btn-social.google')).toHaveClass(/just-registered/);
    await expect(page.locator('.btn-social.google')).toBeFocused();
  });

  test('why the visitor was signed out / why Google failed', async ({ page }) => {
    await open(page, '/login.html?reason=inactive');
    await expect(toastText(page)).toContainText('Phiên đăng nhập hết hạn');
    await page.goto(`${BASE}/login.html?error=oauth_state_mismatch`);
    await expect(toastText(page)).toContainText('Phiên đăng nhập Google đã hết hạn');
  });

  test('the Google button starts the sign-in, with next=', async ({ page }) => {
    await open(page, '/login.html?next=%2Fapp%2Freading');
    await page.locator('.btn-social.google').click();
    await page.waitForURL((u) => u.pathname === '/api/auth/google');
    expect(new URL(page.url()).searchParams.get('next')).toBe('/app/reading');
  });

  test('already signed in: straight to the dashboard', async ({ page }) => {
    await open(page, '/login.html', { user: STUDENT, noWait: true });
    await page.waitForURL(/\/app\/dashboard/);
  });

  test('forgot password: email → code → new password', async ({ page }) => {
    const { log } = await open(page, '/login.html', {
      mock: {
        '/auth/forgot-password': { success: true },
        '/auth/verify-otp': (req) => (JSON.parse(req.postData()).otp === '123456' ? { success: true, resetToken: 'rt-9' } : [400, { success: false, message: 'Mã OTP không đúng' }]),
        '/auth/reset-password': { success: true },
      },
    });
    await page.locator('.forgot-password').click();
    await expect(page.locator('#forgotModal')).toBeVisible();
    await expect(page.locator('#fmEmail')).toBeFocused();
    await page.locator('#fmSendBtn').click();
    await expect(page.locator('#fmMsg')).toHaveText('Vui lòng nhập email');
    await page.fill('#fmEmail', 'hv@example.com');
    await page.locator('#fmSendBtn').click();
    await expect(page.locator('#fmStep2')).toBeVisible();
    await expect(page.locator('#fmTitle')).toHaveText('Nhập mã OTP');
    await expect(page.locator('#fmEmailDisplay')).toHaveText('hv@example.com');
    await expect(page.locator('#fmMsg')).toBeHidden();
    // typing moves along the six boxes; Backspace on an empty one goes back and clears it (as before)
    await expect(page.locator('.otp-input').first()).toBeFocused();
    await page.keyboard.type('12345');
    await expect(page.locator('.otp-input').nth(5)).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(page.locator('.otp-input').nth(4)).toBeFocused();
    await expect(page.locator('.otp-input').nth(4)).toHaveValue('');
    await page.keyboard.type('56');
    await expect(page.locator('.otp-input').nth(4)).toHaveValue('5');
    await page.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(page.locator('#fmStep3')).toBeVisible();
    await page.fill('#fmNewPass', 'short');
    await page.getByRole('button', { name: 'Đặt lại mật khẩu' }).click();
    await expect(page.locator('#fmMsg')).toHaveText('Mật khẩu phải có ít nhất 8 ký tự');
    await page.fill('#fmNewPass', 'newpass123');
    await page.fill('#fmConfirmPass', 'newpass124');
    await page.getByRole('button', { name: 'Đặt lại mật khẩu' }).click();
    await expect(page.locator('#fmMsg')).toHaveText('Mật khẩu xác nhận không khớp');
    await page.fill('#fmConfirmPass', 'newpass123');
    await page.getByRole('button', { name: 'Đặt lại mật khẩu' }).click();
    await expect(page.locator('#fmMsg')).toHaveText('Đặt lại mật khẩu thành công! Mời bạn đăng nhập bằng mật khẩu mới.');
    await expect(page.locator('#forgotModal')).toBeHidden({ timeout: 4000 });
    // back on the login form: the address filled in, the cursor in Mật khẩu
    await expect(page.locator('#email')).toHaveValue('hv@example.com');
    await expect(page.locator('#password')).toBeFocused();
    expect(log.filter((l) => l.startsWith('POST /auth/'))).toEqual([
      'POST /auth/forgot-password {"email":"hv@example.com"}',
      'POST /auth/verify-otp {"email":"hv@example.com","otp":"123456"}',
      'POST /auth/reset-password {"resetToken":"rt-9","newPassword":"newpass123"}',
    ]);
    // opened again: back at step 1, the email kept; Esc and a click outside close it
    await page.locator('.forgot-password').click();
    await expect(page.locator('#fmStep1')).toBeVisible();
    await expect(page.locator('#fmTitle')).toHaveText('Quên mật khẩu?');
    await expect(page.locator('#fmEmail')).toHaveValue('hv@example.com');
    await page.keyboard.press('Escape');
    await expect(page.locator('#forgotModal')).toBeHidden();
    await expect(page.locator('.forgot-password')).toBeFocused();
    await page.locator('.forgot-password').click();
    await page.locator('#forgotModal').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#forgotModal')).toBeHidden();
  });

  test('the code pasted from the email fills all six boxes and is checked at once', async ({ page }) => {
    const { log } = await open(page, '/login.html', {
      mock: {
        '/auth/forgot-password': { success: true },
        '/auth/verify-otp': (req) => (JSON.parse(req.postData()).otp === '654321' ? { success: true, resetToken: 'rt-1' } : [400, { success: false, message: 'Mã OTP không đúng' }]),
      },
    });
    await page.locator('.forgot-password').click();
    await page.fill('#fmEmail', 'hv@example.com');
    await page.locator('#fmEmail').press('Enter'); // Enter sends, like the button
    await expect(page.locator('#fmStep2')).toBeVisible();
    await page.locator('.otp-input').first().evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', ' 654 321 ');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect(page.locator('#fmStep3')).toBeVisible();
    expect(await page.locator('.otp-input').evaluateAll((els) => els.map((e) => e.value))).toEqual(['6', '5', '4', '3', '2', '1']);
    expect(log.filter((l) => l.startsWith('POST /auth/verify-otp'))).toEqual(['POST /auth/verify-otp {"email":"hv@example.com","otp":"654321"}']);
  });

  test('a wrong code is refused, "Gửi lại" sends a new one', async ({ page }) => {
    const { log } = await open(page, '/login.html', {
      mock: { '/auth/forgot-password': { success: true }, '/auth/verify-otp': [400, { success: false, message: 'Mã OTP không đúng' }] },
    });
    await page.locator('.forgot-password').click();
    await page.fill('#fmEmail', 'hv@example.com');
    await page.locator('#fmSendBtn').click();
    await page.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(page.locator('#fmMsg')).toHaveText('Vui lòng nhập đủ 6 số');
    await page.locator('.otp-input').first().click();
    await page.keyboard.type('999999');
    await page.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(page.locator('#fmMsg')).toHaveText('Mã OTP không đúng');
    await page.getByRole('button', { name: 'Gửi lại' }).click();
    await expect(page.locator('#fmMsg')).toHaveText('Đã gửi lại mã OTP!');
    await expect(page.locator('.otp-input').first()).toHaveValue('');
    expect(log.filter((l) => l.startsWith('POST /auth/forgot-password'))).toHaveLength(2);
  });

  test('English: the saved choice translates the page, the button switches back', async ({ page }) => {
    const { errors } = await open(page, '/login.html', { lang: 'en' });
    await page.waitForFunction(() => window.EWSI18n && window.EWSI18n.lang === 'en');
    await expect(page.locator('.welcome-text')).not.toHaveText('Chào mừng trở lại! 👋');
    await expect(page.locator('#globalLangBtn')).toHaveText('VI');
    // a React update after the translation is translated too (the busy button)
    await page.locator('#globalLangBtn').click();
    await expect(page.locator('.welcome-text')).toHaveText('Chào mừng trở lại! 👋');
    await expect(page.locator('#globalLangBtn')).toHaveText('EN');
    await page.locator('.toggle-password').click(); // React still owns the page
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    expect(errors).toEqual([]);
  });
});

test('register: the Google button signs up, keeping next=', async ({ page }) => {
  const { errors } = await open(page, '/register.html?next=%2Fapp%2Fvocab');
  await page.locator('.btn-social.google').click();
  await page.waitForURL((u) => u.pathname === '/api/auth/google');
  const qs = new URL(page.url()).searchParams;
  expect(qs.get('mode')).toBe('register');
  expect(qs.get('next')).toBe('/app/vocab');
  expect(errors).toEqual([]);
});

test('register: already signed in → the dashboard', async ({ page }) => {
  await open(page, '/register.html', { user: STUDENT, noWait: true });
  await page.waitForURL(/\/app\/dashboard/);
});

test.describe('verify email', () => {
  test('a good link signs in and goes to the dashboard', async ({ page }) => {
    const { log } = await open(page, '/verify-email.html?token=vt-1', { mock: { '/auth/verify-email': { success: true, token: 'tok-v', user: STUDENT } } });
    await expect(page.locator('#ve-title')).toHaveText('Xác minh thành công!');
    await expect(page.locator('#ve-icon i')).toHaveClass(/fa-circle-check ve-ok/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('tok-v');
    expect(log.find((l) => l.startsWith('POST /auth/verify-email'))).toContain('"token":"vt-1"');
    await page.waitForURL(/\/app\/dashboard/);
  });

  test('a bad link explains, and the link can be sent again', async ({ page }) => {
    const { log } = await open(page, '/verify-email.html?token=old&email=hv%40example.com', {
      mock: { '/auth/verify-email': [400, { success: false, message: 'Liên kết đã hết hạn.' }], '/auth/resend-verification': { success: true } },
    });
    await expect(page.locator('#ve-title')).toHaveText('Liên kết không hợp lệ');
    await expect(page.locator('#ve-msg')).toHaveText('Liên kết đã hết hạn.');
    await expect(page.locator('#ve-form')).toBeVisible();
    await expect(page.locator('#ve-email')).toHaveValue('hv@example.com');
    await page.locator('#ve-submit').click();
    await expect(page.locator('#ve-msg')).toHaveText('Đã gửi. Hãy kiểm tra hộp thư (và mục spam) của bạn.');
    expect(log).toContain('POST /auth/resend-verification {"email":"hv@example.com"}');
    await expect(page.locator('#ve-submit')).toHaveText('Gửi lại liên kết xác minh');
  });

  test('no link: "check your inbox"; signed in: a way through', async ({ page }) => {
    await open(page, '/verify-email.html', { user: { ...STUDENT, emailVerified: false } });
    await expect(page.locator('#ve-title')).toHaveText('Kiểm tra hộp thư của bạn');
    await expect(page.locator('#ve-email')).toHaveValue('hv@example.com');
    await expect(page.locator('#ve-continue')).toBeVisible();
    await expect(page.locator('#ve-back')).toBeHidden();
  });
});

test.describe('Google sign-in callback', () => {
  test('saves the session, clears the token from the URL, goes on', async ({ page }) => {
    const user = encodeURIComponent(JSON.stringify(STUDENT));
    await open(page, `/auth-callback.html?token=tok-g&user=${user}&next=%2Fapp%2Fspeaking`, { noWait: true });
    await page.waitForURL(/\/app\/speaking/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('tok-g');
    await page.goBack();
    expect(page.url()).not.toContain('tok-g');
  });

  test('just signed up with Google: straight into the app, even with "%" in the name', async ({ page }) => {
    const user = encodeURIComponent(JSON.stringify({ ...STUDENT, firstName: '100% Lan' }));
    await open(page, `/auth-callback.html?token=tok-new&user=${user}`, { noWait: true });
    await page.waitForURL(/\/app\/dashboard/);
    expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('tok-new');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('user')).firstName)).toBe('100% Lan');
  });

  test('a failure says why', async ({ page }) => {
    await open(page, '/auth-callback.html?error=not_configured');
    await expect(page.locator('#card')).toHaveClass(/error-state/);
    await expect(page.locator('#card p')).toHaveText('Google OAuth chưa được cấu hình.');
    await expect(page.locator('#card a')).toHaveAttribute('href', '/login.html');
  });

  test('a garbled reply', async ({ page }) => {
    await open(page, '/auth-callback.html?token=tok&user=%7Bnot-json');
    await expect(page.locator('#card h2')).toHaveText('Lỗi xử lý phản hồi');
  });
});
