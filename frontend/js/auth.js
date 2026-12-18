/* global showToast -- js/shared/toast.js */
/**
 * frontend/js/auth.js
 * Chạy trên browser – KHÔNG dùng require()
 *
 * Phase 5: this is now a thin bootstrap over js/shared/auth-service.js
 * (the actual AuthService — must load before this file). It wires
 * AuthService's pure functions into THIS page's lifecycle: the page-load
 * guards, the inactivity check, and the banned-account interceptor. It
 * also keeps window.getToken/getUser/saveToken/saveUser/logout as aliases
 * to the AuthService equivalents so none of the ~40 existing call sites
 * across the app need to change.
 */

(function () {
  const AS = window.AuthService;

  // ── Backward-compatible globals (delegate to AuthService) ───
  window.getToken  = AS.getToken;
  window.getUser   = AS.getUser;
  window.saveToken = AS.setToken;
  window.saveUser  = AS.setUser;
  window.logout    = AS.logout;

  // ── Xác định trang hiện tại ───────────────────────────────
  // Render also serves "/login" as login.html (and "/reading/" before
  // theme.js drops the slash) — normalize to the file name so "/register"
  // isn't treated as a private page (visitors got bounced to login) and
  // "/reading/" isn't treated as the public "" home page.
  // Every route of the React app is one private page, whatever its last segment
  // (but /app/entrance-test is Test đầu vào, open to visitors).
  const currentPage = /^\/app\/entrance-test(\.html)?\/?$/.test(window.location.pathname) ? 'entrance-test.html'
    : /^\/app\/parent(\.html)?\/?$/.test(window.location.pathname) ? 'parent.html'
    : /^\/app(\/|$)/.test(window.location.pathname) ? 'app.html'
    : (window.location.pathname.replace(/\/+$/, '').split('/').pop() || 'index.html').replace(/^[^.]+$/, '$&.html');

  const PUBLIC_PAGES = ['login.html', 'register.html', 'verify-email.html', 'index.html', ''];
  const isPublic     = PUBLIC_PAGES.some(p => currentPage === p);
  // Test đầu vào is open to visitors (name + phone → guest session, see
  // entrance-test.js) and to logged-in students alike: no login redirect,
  // and no "already logged in → dashboard" bounce either.
  const OPEN_PAGES   = ['entrance-test.html', 'test-dau-vao.html'];
  const isOpen       = OPEN_PAGES.includes(currentPage);

  AS.installBannedInterceptor(isPublic);

  // ── Kiểm tra inactive 10 ngày (chỉ khi đã login) ─────────
  // Audit finding (Phase 5 review): checkInactiveLogout() queues a
  // navigation via location.href, but that doesn't stop this script from
  // continuing — Guard 1 below used to re-check isLoggedIn() fresh, see it
  // as false (session already cleared above), and fire its OWN redirect
  // with no reason= param, silently overwriting the inactive-logout one
  // and losing the "your session expired" toast. Skipping the guards
  // below when checkInactiveLogout() already redirected fixes this.
  const justLoggedOutForInactivity = AS.isLoggedIn() && AS.checkInactiveLogout();
  if (justLoggedOutForInactivity) return;

  // ── Guest session (no-login Entrance Test): only the test page itself
  // and its embedded Reading/Listening frames (?embed=entrance) — the API
  // refuses a guest token everywhere else anyway (middleware/auth.js). ──
  const user = AS.isLoggedIn() ? AS.getUser() : null;
  if (user && user.role === 'guest' && !isOpen && !isPublic
      && !/[?&]embed=entrance(&|$)/.test(window.location.search)) {
    window.location.replace('/test-dau-vao');
    return;
  }
  if (isOpen) return;

  // ── Parent (phụ huynh): parent.html is their whole site — the API refuses
  // a parent token everywhere else (middleware/auth.js PARENT_ALLOWED). ──
  if (user && user.role === 'parent' && !isPublic && currentPage !== 'parent.html') {
    window.location.replace('/app/parent.html');
    return;
  }

  // ── Guard 1: chưa đăng nhập → về login, nhớ trang đang muốn vào ──
  if (!AS.requirePageAuth(isPublic)) return;

  // ── Guard 2: đã đăng nhập mà vào login/register/trang chủ → redirect ─
  if (isPublic && AS.redirectIfAuthenticated()) return;

  // ── Hiển thị thông báo từ URL reason (login.html) ────────
  if (currentPage === 'login.html') {
    const params = new URLSearchParams(window.location.search);
    const reason = params.get('reason');
    if (reason === 'inactive') {
      // Đợi DOM load xong rồi mới show toast
      window.addEventListener('DOMContentLoaded', () => {
        if (typeof showToast === 'function') {
          showToast(
            'error',
            'Phiên đăng nhập hết hạn',
            'Bạn đã không đăng nhập trong 10 ngày. Vui lòng đăng nhập lại.'
          );
        }
      });
    }
  }
})();