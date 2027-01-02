import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { HomeData } from "@/lib/api";
import type { PendingDownload } from "@media-app/shared";
import { selectTvHomeSpotlight } from "@/lib/tv-home-spotlight";
import { TvHomeSpotlight } from "@/components/tv/tv-home-spotlight";
import { HomeView, shouldShowProfileSetup, shouldShowWelcome } from "./home-view";

const mode = vi.hoisted(() => ({ tv: true }));
const live = vi.hoisted(() => ({ isScanning: false, settled: true }));
const profileState = vi.hoisted(() => ({ profiles: [] as Array<Record<string, unknown>> }));
const scanState = vi.hoisted(() => ({ pendingDownloads: [] as PendingDownload[] }));
vi.mock("@/lib/tv-mode", () => ({ useTvMode: () => mode.tv }));
vi.mock("@/components/profile-provider", () => ({
  useOptionalProfiles: () => ({
    profiles: profileState.profiles,
    currentProfile: profileState.profiles[0] ?? null,
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
vi.mock("@/components/auth-gate", () => ({
  useAuth: () => ({ loading: false, required: false, authenticated: true }),
}));
vi.mock("@/lib/use-live-home-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/use-live-home-data")>();
  return {
    ...actual,
    useLiveHomeData: (data: HomeData) => ({
      data,
      loaded: true,
      settled: live.settled,
      isScanning: live.isScanning,
    }),
  };
});
vi.mock("@/components/navbar", () => ({ LibraryIcon: () => null }));
vi.mock("@/components/scan-status-provider", () => ({
  useOptionalScanStatus: () => scanState,
  useScanStatus: () => scanState,
}));

const home = {
  continueWatching: [
    { id: 1, itemId: 11, itemType: "movie", mediaId: 101, title: "In the spotlight", positionMs: 180_000, durationMs: 600_000, percent: 30 },
    { id: 2, itemId: 12, itemType: "episode", mediaId: 102, title: "Still watching", subtitle: "S2E5 · The Crossing", positionMs: 240_000, durationMs: 600_000, percent: 40 },
  ],
  recentlyAdded: [{ id: 103, libraryId: 1, type: "movie", title: "New arrival" }],
  favorites: [{ id: 104, libraryId: 1, type: "movie", title: "Favorite" }],
  libraries: [],
  decks: [],
  tmdbConfigured: false,
  recentPlay: null,
} satisfies HomeData;

function renderHome(data: HomeData) {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(createElement(HomeView, { initialData: data }));
  return {
    shelves: Array.from(container.querySelectorAll("[data-tv-home-shelf] h2"), (title) => title.textContent),
    featured: container.querySelector("h1")?.textContent,
    featuredLogo: container.querySelector("h1 img")?.getAttribute("src"),
    backdrop: container.querySelector(".tv-home-spotlight-image img")?.getAttribute("src"),
    largeBackdrop: container.querySelector(".tv-home-spotlight-image source")?.getAttribute("srcset"),
    titles: Array.from(container.querySelectorAll("[data-tv-home-shelf] .tv-poster-title"), (title) => title.textContent),
    firstCaption: container.querySelector(".tv-home-preview-shelf .tv-poster-subtitle")?.textContent,
    cardLayouts: Array.from(container.querySelectorAll("[data-tv-home-shelf] [data-tv-poster-layout]"), (card) => card.getAttribute("data-tv-poster-layout")),
  };
}

describe("TV Home shelf order", () => {
  it("keeps Continue Watching first even after a new import, without repeating the featured title", () => {
    const afterPlayback = renderHome({ ...home, tvShelfPriority: "continueWatching" });
    const afterImport = renderHome({ ...home, tvShelfPriority: "recentlyAdded" });

    expect(afterPlayback.shelves).toEqual(["Continue Watching", "Fresh from your library", "Favorites"]);
    expect(afterImport.shelves).toEqual(afterPlayback.shelves);
    expect(afterPlayback.featured).toBe("In the spotlight");
    expect(afterPlayback.titles).not.toContain("In the spotlight");
  });

  it("starts with Continue Watching for older responses and skips the shelf when the hero is the only watch", () => {
    expect(renderHome(home).shelves[0]).toBe("Continue Watching");
    expect(renderHome({ ...home, tvShelfPriority: "continueWatching", continueWatching: home.continueWatching.slice(0, 1) }).shelves)
      .toEqual(["Fresh from your library", "Favorites"]);
  });

  it("shows the episode and time remaining on the wide Continue Watching cards", () => {
    const { cardLayouts, firstCaption } = renderHome(home);
    expect(cardLayouts).toEqual(["landscape", "landscape", "row", "poster", "row", "poster"]);
    expect(firstCaption).toBe("S2E5 · 6 min left");
  });

  it("condenses multiple pending episodes into one series card", () => {
    scanState.pendingDownloads = [1, 2].map((episode): PendingDownload => ({
      id: `office-${episode}`,
      kind: "episode",
      title: "The Office",
      season: 2,
      episode,
      libraryId: 2,
      posterPath: "/api/images/w500_office.jpg",
      fileName: `The.Office.S02E0${episode}.mkv`,
      size: 1024 ** 3,
      state: "downloading",
      lastActivityAt: "2026-01-01T00:00:00.000Z",
    }));
    try {
      const container = document.createElement("div");
      container.innerHTML = renderToStaticMarkup(createElement(HomeView, { initialData: home }));
      const cards = container.querySelectorAll(
        ".tv-home-downloading-shelf [data-tv-pending-download]",
      );
      expect(cards).toHaveLength(1);
      expect(cards[0].getAttribute("data-tv-pending-download")).toBe("episode:the office");
      expect(cards[0].textContent).toContain("The Office");
      expect(cards[0].textContent).toContain("2 episodes · Downloading");
    } finally {
      scanState.pendingDownloads = [];
    }
  });

  it("keeps the title readable on TV when the Home response has no inline logo", () => {
    const episode = home.continueWatching[1];
    const nextEpisodeLogoPath = "/api/media/102/logo";
    expect(renderHome({
      ...home,
      continueWatching: [{ ...episode, positionMs: 0, percent: 0 }],
      nextEpisodeLogoPath,
    })).toMatchObject({ featured: episode.title, featuredLogo: undefined });
    expect(renderHome({
      ...home,
      continueWatching: [episode],
      nextEpisodeLogoPath,
    }).featuredLogo).toBeUndefined();
  });

  it("includes the inline logo and a separate large-screen backdrop source on TV Home", () => {
    const hero = renderHome({
      ...home,
      continueWatching: [{
        ...home.continueWatching[1], positionMs: 0, percent: 0,
        backdropPath: "/api/images/episode-still.jpg", seriesBackdropPath: "/api/images/w1280_hero.jpg",
      }],
      nextEpisodeLogoPath: "/api/media/102/logo",
      nextEpisodeLogoDataUrl: "data:image/webp;base64,UklGRg==",
    });
    expect(hero).toMatchObject({
      featuredLogo: "data:image/webp;base64,UklGRg==",
      backdrop: "/api/images/w1280_hero.jpg?hd=1",
      largeBackdrop: "/api/images/w1280_hero.jpg?hd=original",
    });
  });

  it("requests the original backdrop on a UHD TV even when Android uses a 1080p app surface", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("MediaAndroid", { hasUhdDisplay: () => true });
    const container = document.createElement("div");
    const root = createRoot(container);
    const featured = selectTvHomeSpotlight(undefined, {
      ...home.recentlyAdded[0], backdropPath: "/api/images/w1280_hero.jpg",
    }, undefined)!;
    try {
      await act(async () => root.render(createElement(TvHomeSpotlight, { tv: true, featured })));
      const source = container.querySelector("picture source");
      expect(source?.getAttribute("srcset")).toBe("/api/images/w1280_hero.jpg?hd=original");
      expect(source?.hasAttribute("media")).toBe(false);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});

describe("first-run profile onboarding", () => {
  const base = {
    isTv: false,
    unlocked: true,
    hasData: true,
    hasContent: false,
    isScanning: false,
    libraryCount: 0,
    profileCount: 0,
    profileSetupSkipped: false,
  };

  it("opens profile setup for a fresh install with no configured profile", () => {
    expect(shouldShowProfileSetup(base)).toBe(true);
  });

  it("shows the welcome immediately until the fresh setup has been acknowledged", () => {
    expect(shouldShowWelcome({ showProfileSetup: true, welcomeSeen: false })).toBe(true);
    expect(shouldShowWelcome({ showProfileSetup: true, welcomeSeen: true })).toBe(false);
    expect(shouldShowWelcome({ showProfileSetup: false, welcomeSeen: false })).toBe(false);
  });

  it.each([
    ["already configured", { profileCount: 1 }],
    ["skipped", { profileSetupSkipped: true }],
    ["has a library", { libraryCount: 1 }],
    ["has content", { hasContent: true }],
    ["while scanning", { isScanning: true }],
    ["on TV", { isTv: true }],
    ["while locked", { unlocked: false }],
  ])("stays out of the way when %s", (_label, override) => {
    expect(shouldShowProfileSetup({ ...base, ...override })).toBe(false);
  });
});

it("renders the prepared clear logo immediately on web for a resumable episode", () => {
  mode.tv = false;
  try {
    const episode = home.continueWatching[1];
    const data = {
      ...home,
      continueWatching: [episode],
      spotlightLogoPath: "/api/media/102/logo",
      spotlightLogoDataUrl: "data:image/webp;base64,UklGRg==",
      spotlightLogoSize: { width: 640, height: 200 },
    } satisfies HomeData;
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(createElement(HomeView, { initialData: data }));
    const heroTitle = container.querySelector("h1")!;
    expect(heroTitle.querySelector("img")?.getAttribute("src")).toBe(data.spotlightLogoDataUrl);
    expect(heroTitle.querySelector("[data-logo-state]")?.getAttribute("data-logo-state")).toBe("logo");
    expect(container.querySelector(".tv-home-spotlight-subtitle")?.textContent).toBe(episode.subtitle);
  } finally {
    mode.tv = true;
  }
});

it("uses the same spotlight on web and exposes shelf and setup links without scrolling", () => {
  mode.tv = false;
  try {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(createElement(HomeView, { initialData: home }));
    expect(container.querySelector("h1")?.textContent).toBe("In the spotlight");
    expect(container.querySelector(".tv-home-primary-action")).toBeTruthy();
    expect(container.querySelector(".tv-home-spotlight-wordmark")).toBeNull();
    expect(container.querySelector(".tv-home-spotlight-progress")).toBeNull();
    expect(
      [...container.querySelectorAll("[data-tv-home-shelf] [data-tv-poster-layout]")]
        .map((card) => card.getAttribute("data-tv-poster-layout")),
    ).toEqual(["landscape", "row", "row"]);
    expect(container.querySelector('a[aria-label="View all: Continue Watching"]')?.getAttribute("href")).toMatch(/^\/continue\/?$/);
    expect(container.querySelector("[data-home-tmdb-notice]")).toBeNull();
    expect(container.querySelector('[aria-label="Dismiss TMDB key notice"]')).toBeNull();
    expect(container.querySelector("[data-pwa-install-banner]")).toBeNull();
    expect(container.textContent).not.toContain("Install MEDIA!");
    expect([...container.querySelectorAll("a")].some((link) => /^\/browse\/?$/.test(link.getAttribute("href") ?? ""))).toBe(true);
    const browseHeading = [...container.querySelectorAll("[data-tv-home-shelf] h2")]
      .find((heading) => heading.textContent?.trim() === "Browse");
    expect(browseHeading).toBeTruthy();
    expect(browseHeading?.querySelector(".tv-section-heading-icon")).toBeNull();
  } finally {
    mode.tv = true;
  }
});

it("uses singular count copy on web Home shortcuts", () => {
  mode.tv = false;
  try {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(createElement(HomeView, {
      initialData: {
        ...home,
        libraries: [{
          id: 1,
          name: "TV Shows",
          type: "tv",
          path: "/tv",
          itemCount: 1,
        }],
      },
    }));

    expect(container.textContent).toContain("1 new title");
    expect(container.textContent).toContain("1 title");
    expect(container.textContent).not.toContain("1 titles");
    expect(container.textContent).not.toContain("1 new titles");
  } finally {
    mode.tv = true;
  }
});

it("does not render the library scan loader in web home chrome", () => {
  mode.tv = false;
  live.isScanning = true;
  try {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(
      createElement(HomeView, { initialData: { ...home, tmdbConfigured: true } }),
    );

    expect(container.textContent).not.toContain("Scan in progress");
    expect(container.textContent).not.toContain("Scanning");
    expect(container.querySelector(".catalog-home-notices")).toBeNull();
  } finally {
    live.isScanning = false;
    mode.tv = true;
  }
});

it("shows the first-run welcome without flashing the Home loading skeleton", async () => {
  mode.tv = false;
  live.isScanning = false;
  profileState.profiles = [];
  sessionStorage.clear();
  const empty = {
    profileId: 1,
    continueWatching: [],
    recentlyAdded: [],
    favorites: [],
    libraries: [],
    decks: [],
    tmdbConfigured: false,
    recentPlay: null,
  } satisfies HomeData;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(HomeView, { initialData: empty })));
    expect(container.querySelector(".tv-home-page, [data-tv-home-shelf], .animate-pulse")).toBeNull();
    await vi.waitFor(() => expect(container.textContent).toContain("Welcome to MEDIA!"));
    expect(container.querySelector(".tv-home-page, [data-tv-home-shelf], .animate-pulse")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    profileState.profiles = [];
    mode.tv = true;
  }
});

it("waits for the live catalog before showing the empty-library state", () => {
  mode.tv = false;
  live.isScanning = false;
  live.settled = false;
  profileState.profiles = [{ id: 1, name: "Gabe" }];
  sessionStorage.clear();
  const empty = {
    profileId: 1,
    continueWatching: [],
    recentlyAdded: [],
    favorites: [],
    libraries: [{ id: 1, name: "Movies", type: "movies", path: "/media/movies", itemCount: 0 }],
    decks: [],
    tmdbConfigured: false,
    recentPlay: null,
  } satisfies HomeData;
  try {
    const pending = renderToStaticMarkup(createElement(HomeView, { initialData: empty }));
    expect(pending).not.toContain("No media yet");
    expect(pending).toContain("animate-pulse");

    live.settled = true;
    const confirmed = renderToStaticMarkup(createElement(HomeView, { initialData: empty }));
    expect(confirmed).toContain("No media yet");
  } finally {
    live.settled = true;
    profileState.profiles = [];
    mode.tv = true;
  }
});

it("does not show library onboarding before an empty catalog is confirmed", () => {
  mode.tv = false;
  live.isScanning = false;
  live.settled = false;
  profileState.profiles = [{ id: 1, name: "Gabe" }];
  sessionStorage.clear();
  const empty = {
    profileId: 1,
    continueWatching: [],
    recentlyAdded: [],
    favorites: [],
    libraries: [],
    decks: [],
    tmdbConfigured: false,
    recentPlay: null,
  } satisfies HomeData;
  try {
    const pending = renderToStaticMarkup(createElement(HomeView, { initialData: empty }));
    expect(pending).not.toContain("Add your folders");
    expect(pending).toContain("animate-pulse");

    live.settled = true;
    const confirmed = renderToStaticMarkup(createElement(HomeView, { initialData: empty }));
    expect(confirmed).toContain("Add your folders");
  } finally {
    live.settled = true;
    profileState.profiles = [];
    mode.tv = true;
  }
});

it("imports the welcome screen eagerly so slow chunk loads cannot suspend into the Home skeleton", () => {
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "home-view.tsx"), "utf8");
  expect(source).toContain('import { FirstViewing } from "@/components/catalog/first-viewing";');
  expect(source).not.toContain('from "next/dynamic"');
});
