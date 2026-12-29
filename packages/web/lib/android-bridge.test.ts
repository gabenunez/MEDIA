import { afterEach, describe, expect, it, vi } from "vitest";

describe("toAbsoluteMediaUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    // @ts-expect-error happy-dom window cleanup
    delete globalThis.window;
  });

  it("absolutizes already-prefixed api paths without doubling the base path", async () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/media-app");
    vi.resetModules();

    globalThis.window = {
      location: { origin: "https://media.example" },
    } as Window & typeof globalThis;

    const { toAbsoluteMediaUrl } = await import("./android-bridge");
    expect(toAbsoluteMediaUrl("/media-app/api/stream/42?type=movie")).toBe(
      "https://media.example/media-app/api/stream/42?type=movie",
    );
    expect(toAbsoluteMediaUrl("/api/stream/42?type=movie")).toBe(
      "https://media.example/media-app/api/stream/42?type=movie",
    );
  });
});

describe("applyNativeSubtitleTrack", () => {
  afterEach(() => {
    vi.resetModules();
    // @ts-expect-error happy-dom window cleanup
    delete globalThis.window;
  });

  it("prefers VTT overlay and never requires a playback rebuild", async () => {
    const setSubtitleVtt = vi.fn(() => true);
    const setSubtitles = vi.fn(() => true);
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setSubtitleVtt,
        setSubtitles,
      },
    } as unknown as Window & typeof globalThis;

    const { applyNativeSubtitleTrack } = await import("./android-bridge");
    expect(
      applyNativeSubtitleTrack({
        vtt: "WEBVTT\n",
        subtitleUrl: "https://media.example/api/subtitles/1",
      }),
    ).toBe(true);
    expect(setSubtitleVtt).toHaveBeenCalledWith("WEBVTT\n");
    expect(setSubtitles).not.toHaveBeenCalled();
  });

  it("loads oversized tracks by URL so later cues are not truncated", async () => {
    const setSubtitleVtt = vi.fn(() => true);
    const setSubtitles = vi.fn(() => true);
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setSubtitleVtt,
        setSubtitles,
      },
    } as unknown as Window & typeof globalThis;

    const { applyNativeSubtitleTrack } = await import("./android-bridge");
    const { JS_BRIDGE_VTT_MAX_CHARS } = await import("./native-subtitle-hot-swap");
    expect(
      applyNativeSubtitleTrack({
        vtt: "x".repeat(JS_BRIDGE_VTT_MAX_CHARS + 1),
        subtitleUrl: "https://media.example/api/subtitles/9",
      }),
    ).toBe(true);
    expect(setSubtitleVtt).not.toHaveBeenCalled();
    expect(setSubtitles).toHaveBeenCalledWith("https://media.example/api/subtitles/9");
  });
});

describe("setNativeWebOverlayAlpha", () => {
  afterEach(() => {
    vi.resetModules();
    // @ts-expect-error happy-dom window cleanup
    delete globalThis.window;
  });

  it("skips duplicate alpha updates unless force is set", async () => {
    const setWebOverlayAlpha = vi.fn();
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setWebOverlayAlpha,
      },
    } as unknown as Window & typeof globalThis;

    const { setNativeWebOverlayAlpha } = await import("./android-bridge");
    setNativeWebOverlayAlpha(1);
    setNativeWebOverlayAlpha(1);
    expect(setWebOverlayAlpha).toHaveBeenCalledTimes(1);
    setNativeWebOverlayAlpha(1, true);
    expect(setWebOverlayAlpha).toHaveBeenCalledTimes(2);
    expect(setWebOverlayAlpha).toHaveBeenLastCalledWith(1);
  });

  it("raiseNativeWebOverlay uses the dedicated bridge when the APK has it", async () => {
    const raiseWebOverlay = vi.fn();
    const setWebOverlayAlpha = vi.fn();
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setWebOverlayAlpha,
        raiseWebOverlay,
      },
    } as unknown as Window & typeof globalThis;

    const { raiseNativeWebOverlay } = await import("./android-bridge");
    raiseNativeWebOverlay();
    expect(raiseWebOverlay).toHaveBeenCalledTimes(1);
    expect(setWebOverlayAlpha).not.toHaveBeenCalled();
  });

  it("raiseNativeWebOverlay pulses 0 then 1 on older APKs when last alpha is already 1", async () => {
    const setWebOverlayAlpha = vi.fn();
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setWebOverlayAlpha,
      },
    } as unknown as Window & typeof globalThis;

    const { setNativeWebOverlayAlpha, raiseNativeWebOverlay } = await import(
      "./android-bridge"
    );
    setNativeWebOverlayAlpha(1);
    setWebOverlayAlpha.mockClear();
    raiseNativeWebOverlay();
    expect(setWebOverlayAlpha.mock.calls.map((call) => call[0])).toEqual([0, 1]);
  });
});

describe("selectNativeAudioTrack", () => {
  afterEach(() => {
    vi.resetModules();
    // @ts-expect-error happy-dom window cleanup
    delete globalThis.window;
  });

  it("uses the native direct-play track selector when the APK provides it", async () => {
    const setAudioTrack = vi.fn((index: number) => index === 1);
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setAudioTrack,
      },
    } as unknown as Window & typeof globalThis;

    const { selectNativeAudioTrack } = await import("./android-bridge");
    expect(selectNativeAudioTrack(1)).toBe(true);
    expect(selectNativeAudioTrack(2)).toBe(false);
    expect(selectNativeAudioTrack(-1)).toBe(false);
    expect(setAudioTrack).toHaveBeenCalledTimes(2);
  });
});

describe("native embedded bitmap subtitles", () => {
  afterEach(() => {
    vi.resetModules();
    // @ts-expect-error happy-dom window cleanup
    delete globalThis.window;
  });

  it("uses direct Media3 selection when the APK supports it", async () => {
    const setEmbeddedSubtitle = vi.fn((index: number) => index === 2 || index === -1);
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
        setEmbeddedSubtitle,
      },
    } as unknown as Window & typeof globalThis;

    const {
      supportsNativeEmbeddedBitmapSubtitles,
      selectNativeEmbeddedSubtitle,
    } = await import("./android-bridge");
    expect(supportsNativeEmbeddedBitmapSubtitles()).toBe(true);
    expect(selectNativeEmbeddedSubtitle(2)).toBe(true);
    expect(selectNativeEmbeddedSubtitle(-1)).toBe(true);
    expect(selectNativeEmbeddedSubtitle(4)).toBe(false);
  });

  it("keeps older APKs on the burn-in fallback", async () => {
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play: () => {},
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
      },
    } as unknown as Window & typeof globalThis;

    const {
      supportsNativeEmbeddedBitmapSubtitles,
      selectNativeEmbeddedSubtitle,
    } = await import("./android-bridge");
    expect(supportsNativeEmbeddedBitmapSubtitles()).toBe(false);
    expect(selectNativeEmbeddedSubtitle(0)).toBe(false);
  });
});

describe("startNativePlayback", () => {
  afterEach(() => {
    vi.resetModules();
    // @ts-expect-error happy-dom window cleanup
    delete globalThis.window;
  });

  it("serializes the active profile for native media requests", async () => {
    const play = vi.fn();
    globalThis.window = {
      location: { origin: "https://media.example" },
      MediaAndroid: {
        logout: () => {},
        play,
        pause: () => {},
        resume: () => {},
        seekTo: () => {},
        stop: () => {},
      },
    } as unknown as Window & typeof globalThis;

    const { startNativePlayback } = await import("./android-bridge");
    startNativePlayback({
      url: "https://media.example/api/stream/1?type=movie",
      title: "Movie",
      fileId: 1,
      profileId: 3,
      itemType: "movie",
      startSeconds: 0,
      durationMs: 10_000,
      isHls: false,
    });
    expect(JSON.parse(String(play.mock.calls[0]?.[0]))).toMatchObject({ profileId: 3 });
  });
});
