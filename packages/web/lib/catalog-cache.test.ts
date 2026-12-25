import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  catalogCacheLife,
  catalogNeedsRefresh,
  invalidateClientCatalogCache,
  libraryCountsSignature,
  mediaCacheLife,
} from "./catalog-cache";
import { cachedFetch, invalidateApiCache, peekApiCache } from "./api-cache";

describe("catalog cache", () => {
  it("tags cached catalog reads so a library scan can bust them", () => {
    const source = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "server-api.ts"),
      "utf8",
    );
    expect(catalogCacheLife).toEqual({ stale: 60, revalidate: 60, expire: 300 });
    expect(mediaCacheLife).toEqual({ stale: 300, revalidate: 300, expire: 3600 });
    expect(source).toContain('"use cache"');
    expect(source).toContain("cacheTag(HOME_CATALOG_CACHE_TAG)");
    expect(source).toContain("cacheLife(catalogCacheLife)");
    expect(source).toContain("cacheLife(mediaCacheLife)");
    expect(source).toContain("HOME_CATALOG_CACHE_TAG");
  });
});

describe("libraryCountsSignature", () => {
  it("ignores library ordering across status polls", () => {
    const movies = { id: 1, itemCount: 10 };
    const tv = { id: 2, itemCount: 4 };
    expect(libraryCountsSignature([movies, tv])).toBe(libraryCountsSignature([tv, movies]));
  });

  it("changes when a library gains a title", () => {
    expect(
      libraryCountsSignature([
        { id: 1, itemCount: 10 },
        { id: 2, itemCount: 4 },
      ]),
    ).not.toBe(
      libraryCountsSignature([
        { id: 1, itemCount: 11 },
        { id: 2, itemCount: 4 },
      ]),
    );
  });
});

describe("catalogNeedsRefresh", () => {
  it("refreshes once when a running scan ends, even if title counts did not change", () => {
    expect(catalogNeedsRefresh(null, { counts: "1:5", isScanning: false })).toBe(false);
    expect(catalogNeedsRefresh({ counts: "1:5", isScanning: false }, { counts: "1:5", isScanning: true })).toBe(false);
    expect(catalogNeedsRefresh({ counts: "1:5", isScanning: true }, { counts: "1:5", isScanning: false })).toBe(true);
    expect(catalogNeedsRefresh({ counts: "1:5", isScanning: false }, { counts: "1:5", isScanning: false })).toBe(false);
  });

  it("refreshes when a completed scan is reflected only in changed counts", () => {
    expect(catalogNeedsRefresh({ counts: "1:5", isScanning: false }, { counts: "1:6", isScanning: false })).toBe(true);
  });
});

describe("invalidateClientCatalogCache", () => {
  afterEach(() => {
    invalidateApiCache();
  });

  it("drops the cached home payload so the next fetch is live", async () => {
    await cachedFetch("home", async () => ({ recentlyAdded: [] }), 60_000);
    expect(peekApiCache("home")).toEqual({ recentlyAdded: [] });
    invalidateClientCatalogCache();
    expect(peekApiCache("home")).toBeUndefined();
  });
});
