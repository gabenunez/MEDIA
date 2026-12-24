import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClientCapabilities } from "@media-app/shared";
import { api } from "./api";

/** Read the `start` query param from a streamUrl result. */
function startParam(url: string): string | null {
  const query = url.split("?")[1] ?? "";
  return new URLSearchParams(query).get("start");
}

describe("api.streamUrl start offset", () => {
  const prevPrefix = process.env.MEDIA_PUBLIC_PREFIX;
  const prevBasePath = process.env.NEXT_PUBLIC_BASE_PATH;
  const prevApi = process.env.NEXT_PUBLIC_API_URL;

  beforeEach(() => {
    delete process.env.MEDIA_PUBLIC_PREFIX;
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    delete process.env.NEXT_PUBLIC_API_URL;
  });

  afterEach(() => {
    if (prevPrefix === undefined) delete process.env.MEDIA_PUBLIC_PREFIX;
    else process.env.MEDIA_PUBLIC_PREFIX = prevPrefix;
    if (prevBasePath === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
    else process.env.NEXT_PUBLIC_BASE_PATH = prevBasePath;
    if (prevApi === undefined) delete process.env.NEXT_PUBLIC_API_URL;
    else process.env.NEXT_PUBLIC_API_URL = prevApi;
  });

  it("preserves sub-second precision instead of flooring (no backward drift on resume)", () => {
    const url = api.streamUrl(42, "episode", "1080p", 123.456);
    expect(startParam(url)).toBe("123.456");
  });

  it("rounds to milliseconds", () => {
    const url = api.streamUrl(42, "episode", "1080p", 123.4567);
    expect(startParam(url)).toBe("123.457");
  });

  it("keeps whole-second values clean", () => {
    const url = api.streamUrl(42, "episode", "1080p", 90);
    expect(startParam(url)).toBe("90");
  });

  it("clamps negative/undefined starts to 0", () => {
    expect(startParam(api.streamUrl(42, "movie", "720p", -5))).toBe("0");
    expect(startParam(api.streamUrl(42, "movie", "720p"))).toBe("0");
  });

  it("includes start on the HLS path and omits it for original direct play", () => {
    const hls = api.streamUrl(7, "movie", "1080p", 61.25);
    expect(hls).toContain("/api/stream/7/hls/master.m3u8");
    expect(startParam(hls)).toBe("61.25");

    const direct = api.streamUrl(7, "movie", "original");
    expect(direct).toBe("/api/stream/7?type=movie");
  });

  it("carries start through the remux quality too", () => {
    const url = api.streamUrl(7, "episode", "original", 61.25, undefined, "remux");
    expect(url).toContain("quality=remux");
    expect(startParam(url)).toBe("61.25");
  });

  it("includes the signed media token for AirPlay direct and HLS fetches", () => {
    const direct = api.streamUrl(7, "movie", "original", undefined, undefined, undefined, undefined, undefined, "signed-token");
    expect(new URLSearchParams(direct.split("?")[1]).get("castToken")).toBe("signed-token");

    const hls = api.streamUrl(7, "movie", "original", 61.25, undefined, "remux", 0, undefined, "signed-token");
    expect(hls).toContain("/api/stream/7/hls/master.m3u8");
    expect(new URLSearchParams(hls.split("?")[1]).get("castToken")).toBe("signed-token");
  });

  it("carries the selected audio track through HLS streams", () => {
    const url = api.streamUrl(7, "episode", "original", 61.25, undefined, "remux", 2);
    expect(new URLSearchParams(url.split("?")[1]).get("audio")).toBe("2");
  });
});

describe("api.streamUrl audio and bitmap subtitle parameters", () => {
  it("carries both an alternate audio track and a burned bitmap track", () => {
    const url = api.streamUrl(7, "movie", "original", 61.25, undefined, "1080p", 2, 17);
    const params = new URLSearchParams(url.split("?")[1]);
    expect(params.get("audio")).toBe("2");
    expect(params.get("burn")).toBe("17");
  });
});


describe("api.getStreamInfo capability probe", () => {
  it("serializes detected capabilities into the stream info request", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 7 }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const caps = createClientCapabilities({
      videoCodecs: ["h264", "hevc"],
      audioCodecs: ["aac", "eac3"],
      containers: ["mp4"],
    });
    await api.getStreamInfo(7, "movie", caps);
    const url = String(fetchMock.mock.calls[0]?.[0] ?? "");
    const params = new URLSearchParams(url.split("?")[1]);
    expect(JSON.parse(params.get("caps") ?? "{}")).toMatchObject({
      version: 1,
      videoCodecs: ["h264", "hevc"],
      audioCodecs: ["aac", "eac3"],
    });
    vi.unstubAllGlobals();
  });
});


describe("api.stopStream validation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not send a request when the hydrated file id is invalid", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.stopStream(Number.NaN, "movie")).resolves.toEqual({ success: true });
    await expect(api.stopStream(0, "episode")).resolves.toEqual({ success: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses a keepalive request when closing the page", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      api.stopStream(12, "movie", { keepalive: true }),
    ).resolves.toEqual({ success: true });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/stream/12/stop",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ type: "movie" }),
        keepalive: true,
        credentials: "include",
      }),
    );
  });
});
