import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));

import { fetchHome, fetchMediaDetail } from "./server-api";

const emptyHome = {
  profileId: 1,
  continueWatching: [],
  recentlyAdded: [],
  favorites: [],
  libraries: [],
  decks: [],
  tmdbConfigured: true,
  recentPlay: null,
};

function requestCookie(call: unknown[]): string | null {
  const init = call[1] as RequestInit | undefined;
  return new Headers(init?.headers).get("cookie");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("profile-scoped server API reads", () => {
  it("forwards the profile cookie instead of falling back to the kids profile", async () => {
    const fetchMock = vi.fn(async () => Response.json(emptyHome));
    vi.stubGlobal("fetch", fetchMock);

    await fetchHome("1.signed-owner");
    await fetchHome("2.signed-kids");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestCookie(fetchMock.mock.calls[0] as unknown[])).toBe("media_profile=1.signed-owner");
    expect(requestCookie(fetchMock.mock.calls[1] as unknown[])).toBe("media_profile=2.signed-kids");
  });

  it("forwards the profile cookie for media detail reads too", async () => {
    const fetchMock = vi.fn(async () => Response.json({ id: 7, profileId: 2 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchMediaDetail(7, "2.signed-kids");

    expect(result.media).toMatchObject({ id: 7, profileId: 2 });
    expect(requestCookie(fetchMock.mock.calls[0] as unknown[])).toBe("media_profile=2.signed-kids");
  });
});
