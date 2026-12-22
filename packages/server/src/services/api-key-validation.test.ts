import { afterEach, describe, expect, it, vi } from "vitest";
import {
  shouldValidateApiKey,
  validateFanartApiKey,
  validateOpenSubtitlesApiKey,
  validateTmdbApiKey,
  validateWyzieApiKey,
} from "./api-key-validation.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API key validation", () => {
  it("skips verification for empty values and placeholders", () => {
    expect(shouldValidateApiKey("")).toBe(false);
    expect(shouldValidateApiKey("  ")).toBe(false);
    expect(shouldValidateApiKey("YOUR_KEY_HERE")).toBe(false);
    expect(shouldValidateApiKey("abc123")).toBe(true);
  });

  it("probes TMDB with the entered key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await validateTmdbApiKey("tmdb-key");
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://api.themoviedb.org/3/configuration");
    expect(url.searchParams.get("api_key")).toBe("tmdb-key");
  });

  it("probes fanart.tv with the entered key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await validateFanartApiKey("fanart-key");
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://webservice.fanart.tv/v3/movies/550");
    expect(url.searchParams.get("api_key")).toBe("fanart-key");
  });

  it("probes OpenSubtitles with the entered Api-Key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await validateOpenSubtitlesApiKey("os-key");
    const [rawUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(rawUrl);
    expect(url.origin + url.pathname).toBe("https://api.opensubtitles.com/api/v1/subtitles");
    expect(url.searchParams.get("query")).toBe("test");
    expect(new Headers(init.headers).get("Api-Key")).toBe("os-key");
  });

  it("probes Wyzie and rejects an error payload returned with HTTP 200", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("[]", { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Invalid key" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await validateWyzieApiKey("wyzie-key");
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://sub.wyzie.io/search");
    expect(url.searchParams.get("key")).toBe("wyzie-key");
    expect(url.searchParams.get("id")).toBe("tt0133093");
    await expect(validateWyzieApiKey("bad-key")).rejects.toThrow(/Wyzie rejected this API key/);
  });

  it("rejects provider 401 responses without saving", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    await expect(validateTmdbApiKey("bad")).rejects.toThrow(/TMDB rejected this API key/);
    await expect(validateFanartApiKey("bad")).rejects.toThrow(/fanart\.tv rejected this API key/);
    await expect(validateOpenSubtitlesApiKey("bad")).rejects.toThrow(/OpenSubtitles rejected this API key/);
    await expect(validateWyzieApiKey("bad")).rejects.toThrow(/Wyzie rejected this API key/);
  });

  it("reports unreachable providers instead of accepting an unverified key", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    await expect(validateTmdbApiKey("key")).rejects.toThrow(/Could not reach TMDB/);
  });
});
