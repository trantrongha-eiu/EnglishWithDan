// Unit tests for utils/plan.js — computePlanExpiry(currentExpiresAt, months),
// and isWithinTrial/hasFullAccess (the free-plan trial-window gate).
// computePlanExpiry: locks in the "stacking" behavior: an active
// (still-in-the-future) plan's remaining time is preserved and the new
// months are added on top of it, while an expired/absent plan starts
// counting fresh from now.
const { computePlanExpiry, isWithinTrial, hasFullAccess, TRIAL_DURATION_MS } = require('../../../utils/plan');

const DAY_MS = 24 * 60 * 60 * 1000;
const TOLERANCE_MS = 5000; // allow a few seconds of test-execution drift

describe('computePlanExpiry', () => {
  test('null currentExpiresAt computes from now + months*30 days', () => {
    const before = Date.now();
    const result = computePlanExpiry(null, 1);
    const after = Date.now();

    const expectedMin = before + 1 * 30 * DAY_MS;
    const expectedMax = after + 1 * 30 * DAY_MS + TOLERANCE_MS;
    expect(result.getTime()).toBeGreaterThanOrEqual(expectedMin);
    expect(result.getTime()).toBeLessThanOrEqual(expectedMax);
  });

  test('a currentExpiresAt in the past computes from now, not from the past date', () => {
    const past = new Date(Date.now() - 10 * DAY_MS);
    const before = Date.now();
    const result = computePlanExpiry(past, 2);
    const after = Date.now();

    const expectedMin = before + 2 * 30 * DAY_MS;
    const expectedMax = after + 2 * 30 * DAY_MS + TOLERANCE_MS;
    expect(result.getTime()).toBeGreaterThanOrEqual(expectedMin);
    expect(result.getTime()).toBeLessThanOrEqual(expectedMax);
  });

  test('a currentExpiresAt in the future STACKS the new months on top of it', () => {
    const future = new Date(Date.now() + 15 * DAY_MS);
    const result = computePlanExpiry(future, 1);

    const expected = new Date(future.getTime() + 1 * 30 * DAY_MS);
    expect(result.getTime()).toBe(expected.getTime());
  });

  test('stacking works with a different months value (3 months)', () => {
    const future = new Date(Date.now() + 45 * DAY_MS);
    const result = computePlanExpiry(future, 3);

    const expected = new Date(future.getTime() + 3 * 30 * DAY_MS);
    expect(result.getTime()).toBe(expected.getTime());
  });

  test('stacking works with a large months value (12 months)', () => {
    const future = new Date(Date.now() + 1 * DAY_MS);
    const result = computePlanExpiry(future, 12);

    const expected = new Date(future.getTime() + 12 * 30 * DAY_MS);
    expect(result.getTime()).toBe(expected.getTime());
  });

  test('undefined currentExpiresAt behaves the same as null (computes from now)', () => {
    const before = Date.now();
    const result = computePlanExpiry(undefined, 6);
    const after = Date.now();

    const expectedMin = before + 6 * 30 * DAY_MS;
    const expectedMax = after + 6 * 30 * DAY_MS + TOLERANCE_MS;
    expect(result.getTime()).toBeGreaterThanOrEqual(expectedMin);
    expect(result.getTime()).toBeLessThanOrEqual(expectedMax);
  });
});

describe('isWithinTrial', () => {
  test('true for an account created just now', () => {
    expect(isWithinTrial({ createdAt: new Date() })).toBe(true);
  });

  test('the trial lasts 3 days', () => {
    expect(TRIAL_DURATION_MS).toBe(3 * DAY_MS);
  });

  test('true for an account created 2 days 23 hours ago (just inside the window)', () => {
    expect(isWithinTrial({ createdAt: new Date(Date.now() - 71 * 60 * 60 * 1000) })).toBe(true);
  });

  test('false for an account created 3 days 1 hour ago (just outside the window)', () => {
    expect(isWithinTrial({ createdAt: new Date(Date.now() - 73 * 60 * 60 * 1000) })).toBe(false);
  });

  test('false when createdAt is missing', () => {
    expect(isWithinTrial({})).toBe(false);
  });

  test('false when user itself is null/undefined', () => {
    expect(isWithinTrial(null)).toBe(false);
    expect(isWithinTrial(undefined)).toBe(false);
  });

  // ── Email-verification gate (anti trial-farming) ──
  test('false for an unverified account even if created just now', () => {
    expect(isWithinTrial({ createdAt: new Date(), emailVerified: false })).toBe(false);
  });

  test('true for a verified account created just now (explicit emailVerified:true)', () => {
    expect(isWithinTrial({ createdAt: new Date(), emailVerified: true })).toBe(true);
  });

  test('emailVerified absent (pre-feature / social account) is treated as verified — unchanged behavior', () => {
    expect(isWithinTrial({ createdAt: new Date() })).toBe(true);
  });

  test('trialStartedAt is the anchor when present — trial runs from verification time, not createdAt', () => {
    // Account created 5 days ago but only verified 1h ago → still in trial.
    expect(isWithinTrial({
      createdAt: new Date(Date.now() - 5 * DAY_MS),
      emailVerified: true,
      trialStartedAt: new Date(Date.now() - 60 * 60 * 1000),
    })).toBe(true);
  });

  test('trialStartedAt anchor also expires after 3 days', () => {
    expect(isWithinTrial({
      createdAt: new Date(),
      emailVerified: true,
      trialStartedAt: new Date(Date.now() - 73 * 60 * 60 * 1000),
    })).toBe(false);
  });
});

describe('hasFullAccess', () => {
  test('true for a premium user regardless of createdAt', () => {
    expect(hasFullAccess({ plan: 'premium', role: 'student', createdAt: new Date(Date.now() - 30 * DAY_MS) })).toBe(true);
  });

  test('true for admin/teacher regardless of plan or createdAt', () => {
    expect(hasFullAccess({ plan: 'free', role: 'admin', createdAt: new Date(Date.now() - 30 * DAY_MS) })).toBe(true);
    expect(hasFullAccess({ plan: 'free', role: 'teacher', createdAt: new Date(Date.now() - 30 * DAY_MS) })).toBe(true);
  });

  test('true for a free student still inside the 24h trial', () => {
    expect(hasFullAccess({ plan: 'free', role: 'student', createdAt: new Date() })).toBe(true);
  });

  test('false for a free student whose trial has expired', () => {
    expect(hasFullAccess({ plan: 'free', role: 'student', createdAt: new Date(Date.now() - 4 * DAY_MS) })).toBe(false);
  });

  test('false for no user at all', () => {
    expect(hasFullAccess(null)).toBe(false);
  });
});
