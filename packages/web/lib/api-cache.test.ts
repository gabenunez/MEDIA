import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cachedFetch,
  invalidateApiCache,
  markApiCacheStale,
  peekApiCache,
  seedApiCache,
  updateApiCache,
} from "./api-cache";
import { api } from "./api";

describe("cachedFetch", () => {
  afterEach(() => {
    invalidateApiCache();
    vi.useRealTimers();
  });

  it("lets Home display the fresh response while sharing one expired-cache request", async () => {
    vi.useFakeTimers();
    seedApiCache("home", "cached", 30_000);
    vi.advanceTimersByTime(30_000);
    const fetcher = vi.fn(async () => "fresh");

    const requests = [
      cachedFetch("home", fetcher, 30_000, { waitForFresh: true }),
      cachedFetch("home", fetcher, 30_000, { waitForFresh: true }),
    ];

    expect(peekApiCache("home", { allowStale: true })).toBe("cached");
    await expect(Promise.all(requests)).resolves.toEqual(["fresh", "fresh"]);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("does not reuse or cache a pre-scan response after invalidation", async () => {
    let finishOld!: (value: string) => void;
    const old = cachedFetch("home", () => new Promise<string>((resolve) => {
      finishOld = resolve;
    }));

    invalidateApiCache("home");
    await expect(cachedFetch("home", async () => "after scan")).resolves.toBe("after scan");
    finishOld("before scan");
    await old;
    expect(peekApiCache("home")).toBe("after scan");
  });

  it("forces a fresh read without discarding cached data for first paint", async () => {
    seedApiCache("home", "cached", 30_000);
    const fetcher = vi.fn(async () => "fresh");

    await expect(cachedFetch("home", fetcher, 30_000, { force: true })).resolves.toBe("fresh");
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

describe("cache mutations", () => {
  afterEach(() => {
    invalidateApiCache();
  });

  it("updates a cached value in place", () => {
    seedApiCache("home", { count: 1 }, 30_000);
    expect(updateApiCache<{ count: number }>("home", (current) => ({ count: current.count + 1 })))
      .toEqual({ count: 2 });
    expect(peekApiCache("home")).toEqual({ count: 2 });
  });

  it("marks data stale while keeping it available for first paint", async () => {
    seedApiCache("home", "optimistic", 30_000);
    markApiCacheStale("home");

    expect(peekApiCache("home")).toBeUndefined();
    expect(peekApiCache("home", { allowStale: true })).toBe("optimistic");
  });
});

describe("peekApiCache", () => {
  afterEach(() => {
    invalidateApiCache();
  });

  it("returns fresh cached values", async () => {
    await cachedFetch("media:7", async () => ({ id: 7, title: "Test" }), 60_000);
    expect(peekApiCache<{ id: number; title: string }>("media:7")).toEqual({
      id: 7,
      title: "Test",
    });
  });

  it("returns undefined for missing keys", () => {
    expect(peekApiCache("media:999")).toBeUndefined();
  });

  it("can return expired media so Back still paints immediately", async () => {
    await cachedFetch("media:8", async () => ({ id: 8, title: "Stale" }), 1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(peekApiCache("media:8")).toBeUndefined();
    expect(peekApiCache<{ id: number; title: string }>("media:8", { allowStale: true })).toEqual({
      id: 8,
      title: "Stale",
    });
  });
});

describe("seedApiCache", () => {
  afterEach(() => {
    invalidateApiCache();
  });

  it("fills an empty key so the next cachedFetch is a hit", async () => {
    expect(seedApiCache("home", { recentlyAdded: [] }, 60_000)).toBe(true);
    const fetcher = vi.fn(async () => ({ recentlyAdded: ["network"] }));
    await expect(cachedFetch("home", fetcher, 60_000)).resolves.toEqual({
      recentlyAdded: [],
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not overwrite an existing cache entry", async () => {
    await cachedFetch("home", async () => ({ recentlyAdded: ["live"] }), 60_000);
    expect(seedApiCache("home", { recentlyAdded: ["ssr"] }, 60_000)).toBe(false);
    expect(peekApiCache("home")).toEqual({ recentlyAdded: ["live"] });
  });

  it("refuses to seed after invalidate until a live fetch lands", async () => {
    await cachedFetch("home", async () => ({ recentlyAdded: ["old"] }), 60_000);
    invalidateApiCache("home");
    expect(peekApiCache("home")).toBeUndefined();
    expect(seedApiCache("home", { recentlyAdded: ["stale-ssr"] }, 60_000)).toBe(
      false,
    );

    const fetcher = vi.fn(async () => ({ recentlyAdded: ["fresh"] }));
    await expect(cachedFetch("home", fetcher, 60_000)).resolves.toEqual({
      recentlyAdded: ["fresh"],
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(seedApiCache("home", { recentlyAdded: ["ssr"] }, 60_000)).toBe(false);
  });
});

describe("saveProgress", () => {
  afterEach(() => {
    invalidateApiCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("invalidates the title cache before returning from a completed save", async () => {
    seedApiCache("media:7", { id: 7, watchProgress: { positionMs: 10 } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await api.saveProgress(
      {
        itemType: "movie",
        itemId: 11,
        positionMs: 7_200_000,
        durationMs: 7_200_000,
      },
      { mediaId: 7 },
    );

    expect(peekApiCache("media:7", { allowStale: true })).toBeUndefined();
  });

  it("publishes optimistic Home progress immediately and keeps it available while stale", async () => {
    const home = {
      continueWatching: [] as Array<Record<string, unknown>>,
      recentlyAdded: [],
      favorites: [],
      libraries: [],
      decks: [],
      tmdbConfigured: true,
      recentPlay: null,
    };
    seedApiCache("home", home, 30_000);
    let finish!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => {
      finish = resolve;
    })));

    const save = api.saveProgress(
      {
        itemType: "movie",
        itemId: 11,
        positionMs: 300_000,
        durationMs: 600_000,
      },
      {
        mediaId: 7,
        homeProgress: {
          type: "movie",
          fileId: 11,
          mediaId: 7,
          positionMs: 300_000,
          durationMs: 600_000,
          media: {
            id: 7,
            title: "Movie Night",
            type: "movie",
            posterPath: "/movie.jpg",
            backdropPath: "/movie-backdrop.jpg",
          },
        },
      },
    );

    expect(peekApiCache("home")).toBeUndefined();
    expect(peekApiCache<{ continueWatching: Array<Record<string, unknown>> }>(
      "home",
      { allowStale: true },
    )?.continueWatching[0]).toMatchObject({
      mediaId: 7,
      title: "Movie Night",
      positionMs: 300_000,
      percent: 50,
    });

    finish(new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    await save;
    expect(peekApiCache<{ continueWatching: unknown[] }>("home", { allowStale: true })?.continueWatching)
      .toHaveLength(1);
  });

  it("waits for the progress write before refreshing Home from the server", async () => {
    let finishSave!: () => void;
    const serverHome = {
      continueWatching: [{
        id: 12,
        itemType: "movie",
        itemId: 11,
        mediaId: 7,
        title: "Movie Night",
        positionMs: 300_000,
        durationMs: 600_000,
        percent: 50,
      }],
      recentlyAdded: [],
      favorites: [],
      libraries: [],
      decks: [],
      tmdbConfigured: true,
      recentPlay: { type: "movie", fileId: 11, mediaId: 7 },
    };
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/watch-progress")) {
        return new Promise<Response>((resolve) => {
          finishSave = () => resolve(new Response(JSON.stringify({ success: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }));
        });
      }
      if (url.endsWith("/api/home")) {
        return Promise.resolve(new Response(JSON.stringify(serverHome), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }));
      }
      return Promise.reject(new Error(`unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    const save = api.saveProgress(
      { itemType: "movie", itemId: 11, positionMs: 300_000, durationMs: 600_000 },
      {
        mediaId: 7,
        homeProgress: {
          type: "movie",
          fileId: 11,
          mediaId: 7,
          positionMs: 300_000,
          durationMs: 600_000,
          media: { id: 7, title: "Movie Night", type: "movie" },
        },
      },
    );
    const home = api.getHome({ force: true });
    await Promise.resolve();
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith("/api/home"))).toBe(false);

    finishSave();
    await save;
    await expect(home).resolves.toMatchObject({
      continueWatching: [{ mediaId: 7, title: "Movie Night" }],
    });
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith("/api/home"))).toHaveLength(1);
  });
});
