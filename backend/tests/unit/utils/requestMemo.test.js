'use strict';

const { withRequestMemo, memo, memoDocs, memoKey } = require('../../../utils/requestMemo');

describe('requestMemo', () => {
  test('outside a request scope nothing is cached', async () => {
    const load = jest.fn(async () => 1);
    await memo('k', load);
    await memo('k', load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  test('inside a scope one key loads once, even for concurrent callers', async () => {
    const load = jest.fn(async () => ({ v: 1 }));
    await withRequestMemo(async () => {
      const [a, b] = await Promise.all([memo('k', load), memo('k', load)]);
      expect(a).toBe(b);
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('a failed load is forgotten and retried', async () => {
    let n = 0;
    const load = jest.fn(async () => { n += 1; if (n === 1) throw new Error('boom'); return 'ok'; });
    await withRequestMemo(async () => {
      await expect(memo('k', load)).rejects.toThrow('boom');
      await expect(memo('k', load)).resolves.toBe('ok');
    });
  });

  test('memoDocs loads only ids not asked for yet, drops missing ones', async () => {
    const db = { a: { _id: 'a' }, b: { _id: 'b' }, c: { _id: 'c' } };
    const load = jest.fn(async (ids) => ids.map((id) => db[id]).filter(Boolean));
    await withRequestMemo(async () => {
      const [x, y] = await Promise.all([memoDocs('M', ['a', 'b'], load), memoDocs('M', ['b', 'c', 'zz'], load)]);
      expect(x.map((d) => d._id)).toEqual(['a', 'b']);
      expect(y.map((d) => d._id)).toEqual(['b', 'c']);
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0]).toEqual(['c', 'zz']);
  });

  test('memoKey ignores id order', () => {
    expect(memoKey('M', ['b', 'a'])).toBe(memoKey('M', ['a', 'b']));
  });
});
