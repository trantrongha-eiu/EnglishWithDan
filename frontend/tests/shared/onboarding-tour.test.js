'use strict';

// "Show me around" (js/shared/onboarding-tour.js): offered on a student's
// first 3 logins, once per login; "Không hiện lại" stops it; staff never.
const { loadScript } = require('../helpers/loadScript');

let user = null;

beforeAll(() => {
  window.AuthService = { getUser: () => user, isLoggedIn: () => !!user, hasPremiumAccess: () => true };
  loadScript('onboarding-tour.js');
});

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
  jest.useRealTimers();
});

function offer() {
  window.EWSTour.offerLoginTour();
  jest.advanceTimersByTime(1000);
  return document.getElementById('ews-tour-tip');
}

test('offered on login 1, 2 and 3 — once per login', () => {
  user = { id: 'u1', role: 'student', plan: 'free', loginCount: 1 };
  expect(offer().textContent).toContain('Show me around');
  document.getElementById('ews-tour-later-btn').click();
  expect(document.getElementById('ews-tour-tip')).toBeNull();
  expect(offer()).toBeNull(); // same login: not again

  user = { ...user, loginCount: 3 };
  expect(offer()).not.toBeNull();
});

test('not offered from the 4th login, nor to staff', () => {
  user = { id: 'u2', role: 'student', loginCount: 4 };
  expect(offer()).toBeNull();
  user = { id: 'u3', role: 'teacher', loginCount: 1 };
  expect(offer()).toBeNull();
});

test('"Không hiện lại" stops it for the remaining logins', () => {
  user = { id: 'u4', role: 'student', loginCount: 1 };
  offer();
  document.getElementById('ews-tour-never-btn').click();
  user = { ...user, loginCount: 2 };
  expect(offer()).toBeNull();
});

test('"Bắt đầu" runs the site tour: centred welcome step, no gaps in numbering', () => {
  user = { id: 'u5', role: 'student', plan: 'free', loginCount: 1 };
  offer();
  document.getElementById('ews-tour-go-btn').click();
  jest.advanceTimersByTime(7000); // whenReady gives up waiting for the page after 6 s
  const tip = document.getElementById('ews-tour-tip');
  expect(tip.textContent).toContain('Chào mừng');
  // No nav/sidebar in this DOM: only the centred steps remain
  // (welcome, plan, dictionary tip, "Tiếp theo: Reading").
  expect(tip.querySelector('.ews-tour-step').textContent).toMatch(/1 \/ 4$/);
  document.getElementById('ews-tour-next-btn').click();
  expect(document.getElementById('ews-tour-tip').textContent).toContain('3 ngày dùng thử');
});
