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

describe('createContentCache (stale-while-revalidate)', () => {
  const OLD_ENV = process.env.NODE_ENV;
  let createContentCache;
  const flush = () => new Promise((r) => setImmediate(r));

  beforeEach(() => {
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    ({ createContentCache } = require('../../../utils/ttlCache'));
  });
  afterEach(() => { process.env.NODE_ENV = OLD_ENV; });

  test('first get waits for the load; one load for a burst', async () => {
    const cache = createContentCache({ ttlMs: 1000 });
    const load = jest.fn(async () => ['a']);
    const [x, y] = await Promise.all([cache.get('k', load), cache.get('k', load)]);
    expect(x).toEqual(['a']);
    expect(y).toBe(x);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('after the ttl: old value at once, unchanged signature → no reload', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const signature = jest.fn(async () => 'v1');
    const cache = createContentCache({ ttlMs: 1000, signature });
    const load = jest.fn(async () => 'list');
    await cache.get('k', load);
    now = 5000;
    expect(await cache.get('k', load)).toBe('list');
    await flush();
    expect(signature).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
    Date.now.mockRestore();
  });

  test('changed signature → reloads in the background, next get has it', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    let sig = 'v1';
    let n = 0;
    const cache = createContentCache({ ttlMs: 1000, signature: async () => sig });
    const load = async () => ++n;
    expect(await cache.get('k', load)).toBe(1);
    sig = 'v2';
    now = 5000;
    expect(await cache.get('k', load)).toBe(1); // stale, never waits
    await flush(); await flush();
    expect(await cache.get('k', load)).toBe(2);
    Date.now.mockRestore();
  });

  test('past maxAge it reloads even with the same signature', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    let n = 0;
    const cache = createContentCache({ ttlMs: 1000, maxAgeMs: 10000, signature: async () => 'same' });
    const load = async () => ++n;
    await cache.get('k', load);
    now = 20000;
    await cache.get('k', load);
    await flush(); await flush();
    expect(await cache.get('k', load)).toBe(2);
    Date.now.mockRestore();
  });

  test('a failed refresh keeps the old value; a failed first load is not cached', async () => {
    let now = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const cache = createContentCache({ ttlMs: 1000 });
    await cache.get('k', async () => 'old');
    now = 5000;
    expect(await cache.get('k', async () => { throw new Error('db down'); })).toBe('old');
    await flush(); await flush();
    expect(await cache.get('k', async () => 'new')).toBe('old');
    await expect(cache.get('x', async () => { throw new Error('db down'); })).rejects.toThrow('db down');
    expect(await cache.get('x', async () => 'ok')).toBe('ok');
    Date.now.mockRestore();
  });
});
