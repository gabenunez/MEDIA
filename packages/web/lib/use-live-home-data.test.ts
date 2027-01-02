import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { invalidateApiCache, markApiCacheStale, seedApiCache } from "./api-cache";
import { PROFILE_SWITCHED_EVENT } from "./profile-events";
import {
  recordOptimisticHomeProgress,
  resetHomeProgressForTests,
} from "./home-progress";
import type { HomeData } from "./server-api";
import { initialHomeData, usableHomeSeed, useLiveHomeData } from "./use-live-home-data";

const { useScanStatus, refreshRoute } = vi.hoisted(() => ({
  useScanStatus: vi.fn(),
  refreshRoute: vi.fn(),
}));
vi.mock("@/components/scan-status-provider", () => ({ useScanStatus }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshRoute }) }));

const cached = {
  continueWatching: [],
  recentlyAdded: [],
  favorites: [],
  libraries: [],
  decks: [],
  tmdbConfigured: true,
  recentPlay: null,
} satisfies HomeData;

afterEach(() => {
  invalidateApiCache();
  resetHomeProgressForTests();
  vi.useRealTimers();
});

describe("initialHomeData", () => {
  it("paints a cached homepage before the network round trip", () => {
    seedApiCache("home", cached, 30_000);
    expect(initialHomeData(null)).toEqual(cached);
  });

  it("prefers cached live data over an older server seed", () => {
    const seed = { ...cached, tmdbConfigured: false };
    const cachedLive = { ...cached, tmdbConfigured: true };
    seedApiCache("home", cachedLive, 30_000);
    expect(initialHomeData(seed)).toBe(cachedLive);
  });

  it("prefers a fresh server seed over expired client cache", () => {
    vi.useFakeTimers();
    seedApiCache("home", { ...cached, tmdbConfigured: true }, 1_000);
    vi.advanceTimersByTime(2_000);
    const seed = { ...cached, tmdbConfigured: false };
    expect(initialHomeData(seed)).toBe(seed);
  });

  it("stays empty when nothing has been fetched yet", () => {
    expect(initialHomeData(null)).toBeNull();
  });

  it("only accepts a server seed produced for the active profile", () => {
    const kidsSeed = { ...cached, profileId: 2 };
    expect(usableHomeSeed(kidsSeed, 1)).toBeNull();
    expect(usableHomeSeed({ ...cached, profileId: 1 }, 1)).toMatchObject({ profileId: 1 });
    expect(usableHomeSeed(cached, 1)).toBeNull();
    expect(usableHomeSeed(kidsSeed, null)).toBe(kidsSeed);
  });
});

describe("live Home", () => {
  it("paints optimistic playback progress over a stale seed before reconciling", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const stale = { ...cached, continueWatching: [] };
    seedApiCache("home", stale, 30_000);
    recordOptimisticHomeProgress({
      type: "movie",
      fileId: 11,
      mediaId: 7,
      positionMs: 300_000,
      durationMs: 600_000,
      media: { id: 7, title: "Movie Night", type: "movie" },
    });

    let resolveHome!: (response: Response) => void;
    const fetchHome = vi.fn(() => new Promise<Response>((resolve) => {
      resolveHome = resolve;
    }));
    vi.stubGlobal("fetch", fetchHome);
    useScanStatus.mockReturnValue({ status: null, activeScan: null, isScanning: false });

    const container = document.createElement("div");
    const root = createRoot(container);
    function HomeProbe() {
      const { data } = useLiveHomeData(stale);
      return createElement("span", null, data?.continueWatching[0]?.title ?? "None");
    }

    try {
      await act(async () => root.render(createElement(HomeProbe)));
      expect(container.textContent).toBe("Movie Night");
      expect(fetchHome).toHaveBeenCalledOnce();

      await act(async () => {
        resolveHome(Response.json({
          ...stale,
          continueWatching: [{
            id: 12,
            itemType: "movie",
            itemId: 11,
            mediaId: 7,
            title: "Server Movie Night",
            positionMs: 300_000,
            durationMs: 600_000,
            percent: 50,
          }],
        }));
      });
      expect(container.textContent).toBe("Server Movie Night");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("stays unsettled until the first live Home response confirms the catalog", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    let resolveHome!: (response: Response) => void;
    const fetchHome = vi.fn(() => new Promise<Response>((resolve) => {
      resolveHome = resolve;
    }));
    vi.stubGlobal("fetch", fetchHome);
    useScanStatus.mockReturnValue({ status: null, activeScan: null, isScanning: false });

    const container = document.createElement("div");
    const root = createRoot(container);
    function HomeProbe() {
      const { data, settled } = useLiveHomeData(cached);
      return createElement("span", null, `${data ? "seeded" : "empty"}:${settled ? "settled" : "pending"}`);
    }

    try {
      await act(async () => root.render(createElement(HomeProbe)));
      expect(container.textContent).toBe("seeded:pending");
      await act(async () => resolveHome(Response.json(cached)));
      expect(container.textContent).toBe("seeded:settled");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });


  it("drops the previous account's Home rows when the profile changes", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const adult = {
      ...cached,
      recentlyAdded: [{ id: 9, title: "Adult Movie", type: "movie" }],
    } as unknown as HomeData;
    const kid = {
      ...cached,
      recentlyAdded: [{ id: 4, title: "Kid Movie", type: "movie" }],
    } as unknown as HomeData;
    let resolveKid!: (response: Response) => void;
    const fetchHome = vi.fn()
      .mockResolvedValueOnce(Response.json(adult))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {
        resolveKid = resolve;
      }));
    vi.stubGlobal("fetch", fetchHome);
    useScanStatus.mockReturnValue({ status: null, activeScan: null, isScanning: false });

    const container = document.createElement("div");
    const root = createRoot(container);
    function HomeProbe() {
      const { data, loaded } = useLiveHomeData(null);
      return createElement("span", null,
        loaded ? data?.recentlyAdded[0]?.title ?? "none" : "loading");
    }

    try {
      await act(async () => root.render(createElement(HomeProbe)));
      expect(container.textContent).toBe("Adult Movie");

      await act(async () => {
        invalidateApiCache();
        window.dispatchEvent(new CustomEvent(PROFILE_SWITCHED_EVENT, { detail: { profileId: 3 } }));
      });
      expect(container.textContent).toBe("loading");

      await act(async () => {
        resolveKid(Response.json(kid));
      });
      expect(container.textContent).toBe("Kid Movie");
      expect(fetchHome).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("replaces a cached catalog when the first live poll says its library was removed", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const initialData: HomeData = {
      ...cached,
      libraries: [{ id: 1, name: "Movies", type: "movies", path: "/media/movies", itemCount: 1 }],
    };
    const fetchHome = vi.fn(async () => Response.json(cached));
    vi.stubGlobal("fetch", fetchHome);
    useScanStatus.mockReturnValue({ status: null, activeScan: null, isScanning: false });

    const container = document.createElement("div");
    const root = createRoot(container);
    function HomeProbe() {
      const { data } = useLiveHomeData(initialData);
      return createElement("span", null, data?.libraries[0]?.name ?? "No libraries");
    }

    try {
      await act(async () => root.render(createElement(HomeProbe)));
      expect(container.textContent).toBe("Movies");
      useScanStatus.mockReturnValue({ status: { libraries: [] }, activeScan: null, isScanning: false, catalogRevision: 0 });
      await act(async () => root.render(createElement(HomeProbe)));
      expect(container.textContent).toBe("No libraries");
      expect(fetchHome).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("updates in place with one API request when a scan ends and counts change together", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const initialData = {
      ...cached,
      tmdbConfigured: false,
      libraries: [{ id: 1, name: "Movies", type: "movies", path: "/media/movies", itemCount: 1 }],
    } satisfies HomeData;
    let resolve!: (response: Response) => void;
    const promise = new Promise<Response>((finish) => {
      resolve = finish;
    });
    const fetchHome = vi.fn(() => promise);
    vi.stubGlobal("fetch", fetchHome);

    const container = document.createElement("div");
    const root = createRoot(container);
    function HomeProbe() {
      const { data } = useLiveHomeData(initialData);
      return createElement("span", null, data?.tmdbConfigured ? "updated" : "original");
    }
    const renderPoll = async (isScanning: boolean, itemCount: number, catalogRevision: number) => {
      useScanStatus.mockReturnValue({
        status: { libraries: [{ id: 1, itemCount }] },
        activeScan: null,
        isScanning,
        catalogRevision,
      });
      await act(async () => root.render(createElement(HomeProbe)));
    };

    try {
      await renderPoll(true, 1, 0);
      expect(fetchHome).not.toHaveBeenCalled();
      invalidateApiCache("home");
      await renderPoll(false, 2, 1);

      expect(container.textContent).toBe("original");
      expect(fetchHome).toHaveBeenCalledOnce();
      expect(refreshRoute).not.toHaveBeenCalled();

      await act(async () => {
        resolve(Response.json(cached));
      });
      expect(container.textContent).toBe("updated");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("does not repaint when a background refresh returns identical Home data", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const initialData = {
      ...cached,
      tmdbConfigured: false,
      libraries: [{ id: 1, name: "Movies", type: "movies", path: "/media/movies", itemCount: 1 }],
    } satisfies HomeData;
    seedApiCache("home", initialData, 30_000);
    markApiCacheStale("home");
    const fetchHome = vi.fn(async () => Response.json({ ...initialData }));
    vi.stubGlobal("fetch", fetchHome);
    useScanStatus.mockReturnValue({
      status: null,
      activeScan: null,
      isScanning: false,
      catalogRevision: 0,
    });

    let renders = 0;
    const container = document.createElement("div");
    const root = createRoot(container);
    function HomeProbe() {
      renders += 1;
      const { data } = useLiveHomeData(initialData);
      return createElement("span", null, data?.tmdbConfigured ? "updated" : "original");
    }

    try {
      await act(async () => root.render(createElement(HomeProbe)));
      await vi.waitFor(() => expect(fetchHome).toHaveBeenCalledOnce());
      await act(async () => Promise.resolve());
      expect(container.textContent).toBe("original");
      expect(renders).toBe(1);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
