import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type HomeData } from "./api";
import { invalidateApiCache } from "./api-cache";
import { resetHomeProgressForTests } from "./home-progress";

const home: HomeData = {
  continueWatching: [],
  recentlyAdded: [],
  favorites: [],
  libraries: [],
  decks: [],
  tmdbConfigured: true,
  recentPlay: null,
};

describe("Home client cache", () => {
  afterEach(() => {
    invalidateApiCache();
    resetHomeProgressForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("starts a fresh Home request as soon as the 15-second cache expires", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => Response.json(home));
    vi.stubGlobal("fetch", fetchMock);

    await api.getHome();
    vi.advanceTimersByTime(14_999);
    await api.getHome();
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(2);
    await api.getHome();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
