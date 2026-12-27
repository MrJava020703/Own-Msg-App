interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Lightweight in-memory TTL cache for hot backend lookups
 * (session validity, user settings, GIF responses).
 * Never caches private messages or locked conversation contents.
 */
class TtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private maxEntries = 5000;

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    if (this.store.size >= this.maxEntries) {
      const now = Date.now();
      for (const [k, v] of this.store) {
        if (now > v.expiresAt) this.store.delete(k);
      }
      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey) this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  deletePrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }
}

export const cache = new TtlCache();

export const CacheKeys = {
  session: (sessionId: string) => `sess:${sessionId}`,
  userAuth: (userId: string) => `uauth:${userId}`,
  userSettings: (userId: string) => `uset:${userId}`,
  userMe: (userId: string) => `ume:${userId}`,
  gif: (provider: string, kind: string, q: string) => `gif:${provider}:${kind}:${q.toLowerCase()}`,
};

export function invalidateUserCache(userId: string) {
  cache.delete(CacheKeys.userAuth(userId));
  cache.delete(CacheKeys.userSettings(userId));
  cache.delete(CacheKeys.userMe(userId));
}

export function invalidateSessionCache(sessionId?: string) {
  if (sessionId) cache.delete(CacheKeys.session(sessionId));
}
