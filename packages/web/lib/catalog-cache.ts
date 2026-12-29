import { invalidateApiCache } from "./api-cache";

/** Client Home cache. A stale entry reconciles before the next paint. */
export const HOME_CLIENT_CACHE_TTL_MS = 15_000;

/** Shared catalog pages. A library scan busts these immediately. */
export const catalogCacheLife = {
  stale: 30,
  revalidate: 30,
  expire: 300,
} as const;

/** Title detail and related rows. */
export const mediaCacheLife = {
  stale: 300,
  revalidate: 300,
  expire: 3600,
} as const;

/**
 * `next build` without the prerender API cannot fill catalog caches.
 * Skip those reads so a refused connection is not baked into the page.
 */
export function skipCatalogPrerender(): boolean {
  return (
    process.env.NEXT_PHASE === "phase-production-build" &&
    process.env.MEDIA_PRERENDER_BUILD !== "1"
  );
}

export function libraryCountsSignature(
  libraries: ReadonlyArray<{ id: number; itemCount?: number }>,
): string {
  return libraries.map((lib) => `${lib.id}:${lib.itemCount ?? 0}`).sort().join(",");
}

export interface CatalogStatusSnapshot {
  counts: string;
  isScanning: boolean;
}

/** A scan finishing (or changing counts between polls) makes open lists stale. */
export function catalogNeedsRefresh(
  previous: CatalogStatusSnapshot | null,
  next: CatalogStatusSnapshot,
): boolean {
  if (!previous || next.isScanning) return false;
  return previous.isScanning || previous.counts !== next.counts;
}

export function invalidateClientCatalogCache() {
  invalidateApiCache("home");
  invalidateApiCache("recent:");
  invalidateApiCache("libraries");
  invalidateApiCache("library:");
  invalidateApiCache("deck");
  invalidateApiCache("favorites");
  invalidateApiCache("continue");
}
