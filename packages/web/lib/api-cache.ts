export const HOME_CACHE_INVALIDATED_EVENT = "media:home-cache-invalidated";

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
/** Prefix → block seeding until this timestamp (after intentional invalidation). */
const seedBlockedUntil = new Map<string, number>();

/** Keep SSR seeds from refilling a key that progress/favorite writes just cleared. */
const SEED_BLOCK_MS = 120_000;

export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs = 30_000,
  options?: { waitForFresh?: boolean; force?: boolean },
): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key) as CacheEntry<T> | undefined;

  if (!options?.force && hit && hit.expiresAt > now) {
    return hit.data;
  }

  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) {
    return pending;
  }

  if (!options?.force && hit && !options?.waitForFresh) {
    void revalidate(key, fetcher, ttlMs).catch(() => {});
    return hit.data;
  }

  return revalidate(key, fetcher, ttlMs);
}

async function revalidate<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs: number,
): Promise<T> {
  const promise: Promise<T> = fetcher()
    .then((data) => {
      if (inflight.get(key) === promise) {
        cache.set(key, { data, expiresAt: Date.now() + ttlMs });
        clearSeedBlock(key);
      }
      return data;
    })
    .finally(() => {
      if (inflight.get(key) === promise) inflight.delete(key);
    });

  inflight.set(key, promise);
  return promise;
}

function isSeedBlocked(key: string, now = Date.now()): boolean {
  for (const [prefix, until] of seedBlockedUntil) {
    if (until <= now) {
      seedBlockedUntil.delete(prefix);
      continue;
    }
    if (key === prefix || key.startsWith(prefix)) return true;
  }
  return false;
}

function clearSeedBlock(key: string) {
  for (const prefix of seedBlockedUntil.keys()) {
    if (key === prefix || key.startsWith(prefix)) {
      seedBlockedUntil.delete(prefix);
    }
  }
}

/**
 * Fill the client cache from an SSR payload without overwriting a live entry
 * or undoing a recent invalidate (e.g. after saveProgress).
 */
export function seedApiCache<T>(key: string, data: T, ttlMs = 30_000): boolean {
  if (cache.has(key)) return false;
  if (isSeedBlocked(key)) return false;
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
  return true;
}

export function invalidateApiCache(prefix?: string) {
  const invalidatesHome = !prefix || prefix === "home" || prefix.startsWith("home:");
  if (!prefix) {
    cache.clear();
    inflight.clear();
    seedBlockedUntil.clear();
  } else {

    for (const key of cache.keys()) {
      if (key.startsWith(prefix)) {
        cache.delete(key);
      }
    }
    for (const key of inflight.keys()) {
      if (key.startsWith(prefix)) inflight.delete(key);
    }
    seedBlockedUntil.set(prefix, Date.now() + SEED_BLOCK_MS);
  }
  if (invalidatesHome && typeof window !== "undefined") {
    window.dispatchEvent(new Event(HOME_CACHE_INVALIDATED_EVENT));
  }
}

/** Mark cached entries stale while keeping their data available for first paint. */
export function markApiCacheStale(prefix?: string) {
  for (const [key, entry] of cache) {
    if (!prefix || key === prefix || key.startsWith(prefix)) {
      entry.expiresAt = 0;
    }
  }
  for (const key of inflight.keys()) {
    if (!prefix || key === prefix || key.startsWith(prefix)) {
      inflight.delete(key);
    }
  }
}

/** Update an existing cached value in place without changing its lifetime. */
export function updateApiCache<T>(key: string, updater: (current: T) => T): T | undefined {
  const hit = cache.get(key) as CacheEntry<T> | undefined;
  if (!hit) return undefined;
  const next = updater(hit.data);
  cache.set(key, { data: next, expiresAt: hit.expiresAt });
  return next;
}

export function peekApiCache<T>(
  key: string,
  options?: { allowStale?: boolean },
): T | undefined {
  const hit = cache.get(key) as CacheEntry<T> | undefined;
  if (!hit) return undefined;
  if (!options?.allowStale && hit.expiresAt <= Date.now()) return undefined;
  return hit.data;
}
