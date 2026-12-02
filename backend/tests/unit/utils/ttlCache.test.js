'use strict';

describe('createTtlCache', () => {
  const OLD_ENV = process.env.NODE_ENV;
  let createTtlCache;

  beforeEach(() => {
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    ({ createTtlCache } = require('../../../utils/ttlCache'));
  });
  afterEach(() => {
    process.env.NODE_ENV = OLD_ENV;
    jest.useRealTimers();
  });

  test('loads once while fresh, shares one in-flight load', async () => {
    const cache = createTtlCache(1000);
    const load = jest.fn(async () => ['a']);
    const [x, y] = await Promise.all([cache.get('k', load), cache.get('k', load)]);
    expect(x).toEqual(['a']);
    expect(y).toBe(x);
    await cache.get('k', load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('reloads after the ttl', async () => {
    jest.useFakeTimers({ now: 0 });
    const cache = createTtlCache(1000);
    let n = 0;
    const load = async () => ++n;
    expect(await cache.get('k', load)).toBe(1);
    jest.setSystemTime(999);
    expect(await cache.get('k', load)).toBe(1);
    jest.setSystemTime(1001);
    expect(await cache.get('k', load)).toBe(2);
  });

  test('keys are separate', async () => {
    const cache = createTtlCache(1000);
    expect(await cache.get('a', async () => 1)).toBe(1);
    expect(await cache.get('b', async () => 2)).toBe(2);
  });

  test('a failed load is not cached', async () => {
    const cache = createTtlCache(1000);
    await expect(cache.get('k', async () => { throw new Error('db down'); })).rejects.toThrow('db down');
    expect(await cache.get('k', async () => 'ok')).toBe('ok');
  });

  test('off under NODE_ENV=test', async () => {
    jest.resetModules();
    process.env.NODE_ENV = 'test';
    const { createTtlCache: make } = require('../../../utils/ttlCache');
    const cache = make(1000);
    let n = 0;
    await cache.get('k', async () => ++n);
    expect(await cache.get('k', async () => ++n)).toBe(2);
  });
});
