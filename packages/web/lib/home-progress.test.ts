import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContinueWatchingItem, HomeData } from "./api";
import {
  applyHomeProgress,
  clearPendingHomeProgress,
  hasPendingHomeProgress,
  reconcileServerHomeProgress,
  recordOptimisticHomeProgress,
  resetHomeProgressForTests,
  settleHomeProgressSaves,
  trackHomeProgressSave,
  type HomeProgressContext,
  type HomeProgressMedia,
} from "./home-progress";
import { invalidateApiCache, peekApiCache, seedApiCache } from "./api-cache";

const otherShow: ContinueWatchingItem = {
  id: 1,
  itemType: "episode",
  itemId: 1,
  mediaId: 10,
  title: "Other Show",
  subtitle: "S1E1 · One",
  positionMs: 60_000,
  durationMs: 600_000,
  percent: 10,
};

const showMedia: HomeProgressMedia = {
  id: 30,
  title: "Family Show",
  type: "tv",
  year: 2024,
  posterPath: "/show-poster.jpg",
  backdropPath: "/show-backdrop.jpg",
  logoPath: "/api/media/30/logo",
  logoDataUrl: "data:image/webp;base64,new",
  logoSize: { width: 320, height: 100 },
  seasons: [
    {
      seasonNumber: 1,
      episodes: [
        { id: 11, episodeNumber: 1, title: "Pilot", stillPath: "/ep1.jpg", durationMs: 600_000 },
        { id: 12, episodeNumber: 2, title: "Second", stillPath: "/ep2.jpg", durationMs: 600_000 },
        { id: 13, episodeNumber: 3, title: "Third", stillPath: "/ep3.jpg", durationMs: 600_000 },
      ],
    },
  ],
};

const baseHome: HomeData = {
  continueWatching: [otherShow],
  recentlyAdded: [{ id: 50, libraryId: 1, type: "tv", title: "Newest Show" }],
  favorites: [],
  libraries: [],
  decks: [],
  tmdbConfigured: true,
  recentPlay: { type: "episode", fileId: 1, mediaId: 10 },
  spotlightLogoPath: "/api/media/10/logo",
  spotlightLogoDataUrl: "data:old",
  spotlightLogoSize: { width: 100, height: 40 },
  tvShelfPriority: "continueWatching",
};

function episodeContext(
  overrides: Partial<HomeProgressContext> = {},
): HomeProgressContext {
  return {
    type: "episode",
    fileId: 12,
    mediaId: 30,
    positionMs: 180_000,
    durationMs: 600_000,
    media: showMedia,
    ...overrides,
  };
}

afterEach(() => {
  invalidateApiCache();
  clearPendingHomeProgress();
  resetHomeProgressForTests();
  vi.unstubAllGlobals();
});

describe("applyHomeProgress", () => {
  it("moves an in-progress movie into the spotlight immediately", () => {
    const movie: HomeProgressMedia = {
      id: 40,
      title: "Movie Night",
      type: "movie",
      year: 2020,
      posterPath: "/movie.jpg",
      backdropPath: "/movie-backdrop.jpg",
      logoPath: "/api/media/40/logo",
      logoDataUrl: "data:movie-logo",
      logoSize: { width: 300, height: 90 },
    };
    const next = applyHomeProgress({ ...baseHome, continueWatching: [] }, {
      type: "movie",
      fileId: 5,
      mediaId: 40,
      positionMs: 300_000,
      durationMs: 600_000,
      media: movie,
    });

    expect(next.continueWatching[0]).toMatchObject({
      itemType: "movie",
      itemId: 5,
      mediaId: 40,
      title: "Movie Night",
      backdropPath: "/movie-backdrop.jpg",
      positionMs: 300_000,
      percent: 50,
    });
    expect(next.recentPlay).toEqual({ type: "movie", fileId: 5, mediaId: 40 });
    expect(next.spotlightLogoDataUrl).toBe("data:movie-logo");
    expect(next.spotlightLogoSize).toEqual({ width: 300, height: 90 });
  });

  it("updates the active episode and moves its series to the front", () => {
    const existing: ContinueWatchingItem = {
      id: 9,
      itemType: "episode",
      itemId: 11,
      mediaId: 30,
      title: "Family Show",
      subtitle: "S1E1 · Pilot",
      positionMs: 10_000,
      durationMs: 600_000,
      percent: 1.7,
    };
    const next = applyHomeProgress(
      { ...baseHome, continueWatching: [otherShow, existing] },
      episodeContext(),
    );

    expect(next.continueWatching.map((item) => item.mediaId)).toEqual([30, 10]);
    expect(next.continueWatching[0]).toMatchObject({
      id: 9,
      itemId: 12,
      subtitle: "S1E2 · Second",
      positionMs: 180_000,
      percent: 30,
    });
    expect(next.recentPlay).toEqual({ type: "episode", fileId: 12, mediaId: 30 });
  });

  it("advances a finished episode to the next episode before the server responds", () => {
    const existing: ContinueWatchingItem = {
      id: 9,
      itemType: "episode",
      itemId: 11,
      mediaId: 30,
      title: "Family Show",
      subtitle: "S1E1 · Pilot",
      positionMs: 500_000,
      durationMs: 600_000,
      percent: 83,
    };
    const next = applyHomeProgress(
      {
        ...baseHome,
        continueWatching: [existing, otherShow],
        spotlightLogoDataUrl: "data:series-logo",
      },
      episodeContext({ fileId: 11, positionMs: 600_000, completed: true }),
    );

    expect(next.continueWatching[0]).toMatchObject({
      id: 9,
      mediaId: 30,
      itemId: 12,
      subtitle: "S1E2 · Second",
      positionMs: 0,
      percent: 0,
      posterPath: "/ep2.jpg",
      backdropPath: "/ep2.jpg",
    });
    expect(next.recentPlay).toEqual({ type: "episode", fileId: 12, mediaId: 30 });
    expect(next.spotlightLogoDataUrl).toBe("data:series-logo");
  });

  it("skips duplicate rows for the same episode number on optimistic advancement", () => {
    const media: HomeProgressMedia = {
      ...showMedia,
      seasons: [{
        seasonNumber: 1,
        episodes: [
          { id: 11, episodeNumber: 1, title: "Pilot", durationMs: 600_000 },
          { id: 12, episodeNumber: 2, title: "Second", stillPath: "/ep2.jpg", durationMs: 600_000 },
          { id: 14, episodeNumber: 2, title: "Second duplicate", stillPath: "/ep2b.jpg", durationMs: 600_000 },
          { id: 13, episodeNumber: 3, title: "Third", stillPath: "/ep3.jpg", durationMs: 600_000 },
        ],
      }],
    };
    const next = applyHomeProgress(baseHome, episodeContext({
      fileId: 12,
      positionMs: 600_000,
      completed: true,
      media,
    }));

    expect(next.continueWatching[0]).toMatchObject({
      itemId: 13,
      subtitle: "S1E3 · Third",
      posterPath: "/ep3.jpg",
    });
  });

  it("keeps previously saved progress on the next episode", () => {
    const media: HomeProgressMedia = {
      ...showMedia,
      seasons: [{
        seasonNumber: 1,
        episodes: [
          { id: 11, episodeNumber: 1, title: "Pilot", durationMs: 600_000 },
          {
            id: 12,
            episodeNumber: 2,
            title: "Second",
            durationMs: 600_000,
            watchProgress: { positionMs: 120_000, durationMs: 600_000 },
          },
        ],
      }],
    };
    const next = applyHomeProgress(baseHome, episodeContext({
      fileId: 11,
      positionMs: 600_000,
      completed: true,
      media,
    }));

    expect(next.continueWatching[0]).toMatchObject({
      itemId: 12,
      positionMs: 120_000,
      percent: 20,
    });
  });

  it("removes a completed movie and clears the old spotlight logo", () => {
    const movieEntry: ContinueWatchingItem = {
      id: 4,
      itemType: "movie",
      itemId: 5,
      mediaId: 40,
      title: "Movie Night",
      positionMs: 500_000,
      durationMs: 600_000,
      percent: 83,
    };
    const next = applyHomeProgress(
      { ...baseHome, continueWatching: [movieEntry] },
      {
        type: "movie",
        fileId: 5,
        mediaId: 40,
        positionMs: 600_000,
        completed: true,
        media: { id: 40, title: "Movie Night", type: "movie" },
      },
    );

    expect(next.continueWatching).toEqual([]);
    expect(next.recentPlay).toBeNull();
    expect(next.spotlightLogoDataUrl).toBeNull();
    expect(next.nextEpisodeLogoDataUrl).toBeNull();
  });
});

describe("optimistic Home cache", () => {
  it("publishes progress into the cached Home payload and marks it stale", () => {
    seedApiCache("home", baseHome, 30_000);
    recordOptimisticHomeProgress(episodeContext());

    expect(hasPendingHomeProgress()).toBe(true);
    expect(peekApiCache("home")).toBeUndefined();
    expect(peekApiCache<HomeData>("home", { allowStale: true })?.continueWatching[0])
      .toMatchObject({ mediaId: 30, itemId: 12 });
  });

  it("waits for pending progress writes before reconciling Home", async () => {
    let finishSave!: (value: string) => void;
    const tracked = trackHomeProgressSave(new Promise<string>((resolve) => {
      finishSave = resolve;
    }));
    let settled = false;
    const waiting = settleHomeProgressSaves().then((revision) => {
      settled = true;
      return revision;
    });

    await Promise.resolve();
    expect(settled).toBe(false);
    finishSave("saved");
    await tracked;
    await waiting;
    expect(settled).toBe(true);
  });

  it("clears pending state after a matching server refresh and reapplies newer progress", () => {
    recordOptimisticHomeProgress(episodeContext());
    const revision = 1;
    expect(hasPendingHomeProgress()).toBe(true);
    const reconciled = reconcileServerHomeProgress(baseHome, revision);
    expect(reconciled).toEqual(baseHome);
    expect(hasPendingHomeProgress()).toBe(false);

    const newer = applyHomeProgress(baseHome, episodeContext({ fileId: 13 }));
    recordOptimisticHomeProgress(episodeContext({ fileId: 13 }));
    const withPending = reconcileServerHomeProgress(baseHome, revision);
    expect(withPending.continueWatching[0]).toMatchObject({ itemId: 13 });
    expect(newer.continueWatching[0]).toMatchObject({ itemId: 13 });
  });
});
