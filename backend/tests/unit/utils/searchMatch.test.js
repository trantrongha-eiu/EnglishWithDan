'use strict';

const fs = require('fs');
const path = require('path');
const S = require('../../../utils/searchMatch');
const User = require('../../../models/User');
const { createStudent } = require('../../factories/userFactory');

describe('searchMatch', () => {
  // stale copy → run `node scripts/sync-search-match.js` from the repo root
  describe('copies are in sync with backend/utils/searchMatch.js', () => {
    const read = p => fs.readFileSync(path.join(__dirname, '../../../..', p), 'utf8').replace(/\r\n/g, '\n');
    const src = read('backend/utils/searchMatch.js');
    it('frontend/js/shared/search-match.js', () => {
      expect(read('frontend/js/shared/search-match.js')).toBe(src);
    });
    it('admin-src/src/utils/searchMatch.js', () => {
      const { adminModule } = require('../../../../scripts/sync-search-match.js');
      expect(read('admin-src/src/utils/searchMatch.js')).toBe(adminModule(src));
    });
    it('student-src/src/utils/searchMatch.js', () => {
      const { adminModule } = require('../../../../scripts/sync-search-match.js');
      expect(read('student-src/src/utils/searchMatch.js')).toBe(adminModule(src));
    });
  });

  describe('matches', () => {
    it.each([
      ['Cam 18 - Test 4', 'cam 18 test 4'],
      ['Cam 18 - Test 4', 'cam18t4'],
      ['Cam 18 - Test 4', 'test 4 cam 18'],
      ['Cam 18 - Test 4', 'Cambridge 18'],
      ['Cam 15 - Test 3 – Part 1', 'cam 15 test 3 section 1'],
      ['Actual Mocktest 71', 'mock test 71'],
      ['BEECHEN FESTIVAL', 'fest'],
      ['MockTest  Đề Random', 'de random'],
      ['Theatre Booking', 'đề theatre'],
      [['Nguyễn Văn', 'An'], 'nguyen van an'],
      ['Từ vựng chủ đề Môi trường', 'tu vung moi truong'],
    ])('%j ← %j', (text, q) => {
      expect(S.matches(text, q)).toBe(true);
    });

    it.each([
      ['Vol 10 - Test 4', 'vol 1'],
      ['Swimming Lessons', 'xyz'],
      ['Cam 18 - Test 3', 'cam 18 test 4'],
    ])('%j ✗ %j', (text, q) => {
      expect(S.matches(text, q)).toBe(false);
    });

    it('an empty query matches everything', () => {
      expect(S.matches('anything', '  ')).toBe(true);
      expect(S.filter(['b', 'a'], '')).toEqual(['b', 'a']);
    });
  });

  it('filter ranks exact > starts-with > anywhere; a number must follow its word', () => {
    const list = ['Vol 10 - Test 1', 'Vol 1 - Test 10', 'Vol 1 - Test 1 (old)', 'Old Vol 1 - Test 1', 'Vol 1 - Test 1'];
    expect(S.filter(list, 'vol 1 test 1')).toEqual(['Vol 1 - Test 1', 'Vol 1 - Test 1 (old)', 'Old Vol 1 - Test 1']);
    expect(S.filter(list, 'test 1 vol 1')).toHaveLength(3);
    expect(S.matches('Cam 18 - Test 4', 'c18t4')).toBe(true);
    expect(S.filter([{ t: 'Booking' }, { t: 'x' }], 'book', o => o.t)).toEqual([{ t: 'Booking' }]);
  });

  describe('typos, near matches, title first (2026-12-07)', () => {
    const cards = [
      { t: 'Environmental practices of big businesses', src: 'Quýt 15 - Test 4', lbl: 'passage 3' },
      { t: 'Alfred Wegener: continental drift', src: 'Quýt 18 - Test 4', lbl: 'passage 3' },
      { t: 'Green roofs', src: 'Quýt 18 - Test 4', lbl: 'passage 1' },
      { t: 'Honey Bees in Trouble', src: '', lbl: 'passage 2' },
      { t: 'Vol 6 history', src: 'Vol 7 - Test 2', lbl: 'passage 1' },
      { t: 'Water Filter', src: 'Vol 6 - Test 2', lbl: 'passage 1' },
    ];
    const text = c => [c.t, c.src, c.lbl];
    const titles = r => r.items.map(c => c.t);

    it('exact matches win and say so', () => {
      const r = S.search(cards, 'quyt18t4p3', text);
      expect(r.mode).toBe('exact');
      expect(titles(r)).toEqual(['Alfred Wegener: continental drift']);
    });

    it('a typo still finds the passage (exact first, never mixed in)', () => {
      expect(S.search(cards, 'enviroment', text)).toMatchObject({ mode: 'typo' });
      expect(titles(S.search(cards, 'enviroment', text))).toEqual(['Environmental practices of big businesses']);
      expect(titles(S.search(cards, 'wegner', text))).toEqual(['Alfred Wegener: continental drift']);
      expect(S.filter(cards, 'cambrige 18 test 4', text)).toHaveLength(2); // typo of an alias: cambridge → quýt
      expect(S.matches('Environmental', 'enviroment')).toBe(false);       // matches() stays strict
    });

    it('typos are not allowed in numbers or short words', () => {
      expect(S.search(cards, 'vol 8', text).mode).toBe('none');
      expect(S.search(['Bee'], 'bxe').items).toEqual([]); // 3 letters: no typo allowed
      expect(S.editDistance('teh', 'the', 1)).toBe(1);
    });

    it('near matches: most words, numbers always', () => {
      const r = S.search(cards, 'honey bees pollen', text);
      expect(r.mode).toBe('partial');
      expect(titles(r)).toEqual(['Honey Bees in Trouble']);
      expect(S.search(cards, 'quyt 18 test 9', text).mode).toBe('none');
      expect(S.filter(cards, 'honey bees pollen', text)).toEqual([]); // filter(): no near matches
      expect(S.search(cards, 'honey bees pollen', text, { loose: false }).mode).toBe('none');
    });

    it('a title match ranks above a match in the other fields', () => {
      expect(titles(S.search(cards, 'vol 6', text))).toEqual(['Vol 6 history', 'Water Filter']);
    });
  });

  describe('mongoFilter (server-side)', () => {
    it('returns null for an empty query', () => {
      expect(S.mongoFilter('  ', ['a'])).toBeNull();
    });

    it('finds a full name split across fields, with or without accents', async () => {
      const u = await createStudent({ extra: { firstName: 'Nguyễn Văn', lastName: 'An', username: 'an_nv' } });
      await createStudent({ extra: { firstName: 'Trần', lastName: 'Bình' } });
      const fields = ['username', 'email', 'firstName', 'lastName'];
      for (const q of ['Nguyễn Văn An', 'nguyen van an', 'an nguyen', 'NGUYEN', 'an_nv']) {
        const found = await User.find(S.mongoFilter(q, fields)).select('_id').lean();
        expect(found.map(x => String(x._id))).toEqual([String(u._id)]);
      }
    });

    it('treats regex characters literally', async () => {
      const re = new RegExp(S.wordRegexSource('c++'), 'i');
      expect(re.test('C++ basics')).toBe(true);
      expect(re.test('cc')).toBe(false);
    });
  });
});
