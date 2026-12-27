import { describe, expect, it } from 'vitest';
import { cache, CacheKeys, invalidateSessionCache, invalidateUserCache } from '../utils/cache.js';

describe('TTL Cache', () => {
  it('stores and retrieves values before expiry', () => {
    cache.set('k1', { ok: true }, 5000);
    expect(cache.get('k1')).toEqual({ ok: true });
    cache.delete('k1');
    expect(cache.get('k1')).toBeUndefined();
  });

  it('expires entries after TTL elapses', async () => {
    cache.set('k-expire', 'temp', 25);
    expect(cache.get('k-expire')).toBe('temp');
    await new Promise((r) => setTimeout(r, 40));
    expect(cache.get('k-expire')).toBeUndefined();
  });

  it('invalidates user and session keys properly', () => {
    cache.set(CacheKeys.userAuth('u1'), { id: 'u1' }, 5000);
    cache.set(CacheKeys.userMe('u1'), { id: 'u1' }, 5000);
    cache.set(CacheKeys.userSettings('u1'), true, 5000);
    cache.set(CacheKeys.session('s1'), { id: 's1' }, 5000);

    invalidateUserCache('u1');
    invalidateSessionCache('s1');

    expect(cache.get(CacheKeys.userAuth('u1'))).toBeUndefined();
    expect(cache.get(CacheKeys.userMe('u1'))).toBeUndefined();
    expect(cache.get(CacheKeys.userSettings('u1'))).toBeUndefined();
    expect(cache.get(CacheKeys.session('s1'))).toBeUndefined();
  });
});
