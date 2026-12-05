/**
 * Chiến lược luyện đề (/app/reading-listening-strategy,
 * student-src/src/utils/examTimetable.js). Its 7-week plan must stay the old
 * page's word for word, and its checklist keys the same: students' saved
 * progress is stored under those keys. fixtures/strategy-golden.json holds
 * what the retired page (js/reading-listening-strategy.js, removed
 * 2026-12-04) had.
 */
'use strict';

const { loadEsm } = require('./helpers/esm');
const GOLD = require('./fixtures/strategy-golden.json');

let now;
beforeAll(() => {
  now = loadEsm('student-src/src/utils/examTimetable.js');
});

test('both roadmaps and overview tables are the old page’s, word for word', () => {
  expect(now.OVERVIEW_ROWS_BY_BAND).toEqual(GOLD.OVERVIEW_ROWS_BY_BAND);
  expect(now.TIMETABLE_WEEKS_BY_BAND).toEqual(GOLD.TIMETABLE_WEEKS_BY_BAND);
  expect(now.BANDS).toEqual(Object.keys(GOLD.TIMETABLE_WEEKS_BY_BAND));
});

test('checklist keys are unchanged (6.0 unprefixed, 7.0 with b7-) and match the server rule', () => {
  const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/; // backend/services/examTimetableService.js
  for (const band of now.BANDS) {
    const keys = GOLD.keys[band].map(([n, k, want]) => {
      const key = now.keyFor(band, n, k);
      expect(key).toBe(want);
      expect(key).toMatch(KEY_RE);
      return key;
    });
    expect(new Set(keys).size).toBe(42);
  }
  expect(now.keyFor('6.0', 1, 'class1')).toBe('w1-class1');
  expect(now.keyFor('7.0', 7, 'home3')).toBe('b7-w7-home3');
});

test('progress counts only the open band, as before', () => {
  for (const band of now.BANDS) {
    const n = now.bandStats(band, GOLD.checklist);
    const o = GOLD.stats[band];
    expect({ totalItems: n.totalItems, totalChecked: n.totalChecked }).toEqual(o);
    expect(n.pct).toBe(Math.round((o.totalChecked / o.totalItems) * 100));
  }
  expect(now.bandStats('6.0', GOLD.checklist)).toEqual({ totalItems: 42, totalChecked: 3, pct: 7 });
  const w1 = now.TIMETABLE_WEEKS_BY_BAND['6.0'][0];
  expect(now.weekDoneCount('6.0', GOLD.checklist, w1)).toBe(2);
});

test('the band choice keeps the old localStorage key, and a blocked storage falls back to 6.0', () => {
  localStorage.removeItem('tt_band');
  expect(now.loadBand()).toBe('6.0');
  now.saveBand('7.0');
  expect(localStorage.getItem('tt_band')).toBe('7.0');
  expect(now.loadBand()).toBe('7.0');
  const get = Storage.prototype.getItem;
  Storage.prototype.getItem = () => { throw new Error('blocked'); };
  try { expect(now.loadBand()).toBe('6.0'); } finally { Storage.prototype.getItem = get; }
});
