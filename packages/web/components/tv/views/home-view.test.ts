import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { HomeData } from "@/lib/api";
import { TvHomeView } from "./home-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));
vi.mock("@/components/auth-gate", () => ({
  useAuth: () => ({ loading: false, required: false, authenticated: true }),
}));
vi.mock("@/lib/use-live-home-data", () => ({
  useLiveHomeData: (data: HomeData) => ({ data, loaded: true }),
}));
vi.mock("@/components/navbar", () => ({ LibraryIcon: () => null }));

const home = {
  continueWatching: [
    { id: 1, itemId: 11, itemType: "movie", mediaId: 101, title: "In the spotlight", positionMs: 180_000, durationMs: 600_000, percent: 30 },
    { id: 2, itemId: 12, itemType: "episode", mediaId: 102, title: "Still watching", positionMs: 240_000, durationMs: 600_000, percent: 40 },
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
  container.innerHTML = renderToStaticMarkup(createElement(TvHomeView, { initialData: data }));
  return {
    shelves: Array.from(container.querySelectorAll("[data-tv-home-shelf] h2"), (title) => title.textContent),
    featured: container.querySelector("h1")?.textContent,
    titles: Array.from(container.querySelectorAll("[data-tv-home-shelf] .tv-poster-title"), (title) => title.textContent),
  };
}

describe("TV Home shelf order", () => {
  it("moves the shelf for the latest activity to the top without moving Favorites or the spotlight", () => {
    const afterPlayback = renderHome({ ...home, tvShelfPriority: "continueWatching" });
    const afterImport = renderHome({ ...home, tvShelfPriority: "recentlyAdded" });

    expect(afterPlayback.shelves).toEqual(["Continue Watching", "Fresh from your library", "Favorites"]);
    expect(afterImport.shelves).toEqual(["Fresh from your library", "Continue Watching", "Favorites"]);
    expect(afterPlayback.featured).toBe("In the spotlight");
    expect(afterPlayback.titles).not.toContain("In the spotlight");
  });

  it("falls back to the existing order for older responses and skips empty shelves", () => {
    expect(renderHome(home).shelves[0]).toBe("Fresh from your library");
    expect(renderHome({ ...home, tvShelfPriority: "continueWatching", continueWatching: home.continueWatching.slice(0, 1) }).shelves)
      .toEqual(["Fresh from your library", "Favorites"]);
  });
});
