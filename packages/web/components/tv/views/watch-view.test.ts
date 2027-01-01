import { act, createElement } from "react";
import type { MediaAudioTrack, MediaChapter, PlaybackMarker } from "@media-app/shared";
import { useRouter } from "next/navigation";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api, type StreamInfo } from "@/lib/api";
import { writeStoredItemPlaybackQuality } from "@/lib/quality-selection-storage";
import {
  getServerConnectionSnapshot,
  reportServerReachable,
  reportServerUnreachable,
  resetServerConnectionState,
  shouldShowServerOutage,
} from "@/lib/server-connection";
import { WATCH_SKIP_COALESCE_MS, WATCH_SKIP_FEEDBACK_MS } from "@/lib/tv-watch-player";
import { WATCH_HOLD_SCRUB_DELAY_MS } from "@/lib/use-watch-hold-scrub";
import { TvSpatialNav } from "../tv-spatial-nav";
import { TvWatchView } from "./watch-view";

vi.mock("next/navigation", () => {
  const router = { replace: vi.fn(), prefetch: vi.fn() };
  return {
    useRouter: () => router,
    usePathname: () => window.location.pathname,
    useSearchParams: () => new URLSearchParams(window.location.search),
  };
});

const profileState = vi.hoisted(() => ({
  currentProfileId: null as number | null,
  defaultLanguage: null as string | null,
}));

vi.mock("@/components/profile-provider", () => ({
  useOptionalProfiles: () => profileState.currentProfileId == null
    ? null
    : {
        currentProfile: {
          id: profileState.currentProfileId,
          defaultLanguage: profileState.defaultLanguage,
        },
      },
}));

vi.mock("@/lib/use-seek-thumbnails", () => ({
  useSeekThumbnails: () => ({
    thumbnails: { spriteUrl: "/seek-sprite.jpg" },
    lookupCue: (timeMs: number) => ({
      x: Math.floor(timeMs / 10_000) * 160, y: 0, width: 160, height: 90,
    }),
  }),
}));

function nativeWatchHarness(
  chapters?: MediaChapter[],
  overrides?: {
    audioTracks?: MediaAudioTrack[];
    subtitles?: Array<{
      id: number;
      language: string;
      label?: string;
      source?: "external" | "embedded" | "opensubtitles" | "wyzie";
      codec?: string | null;
      kind?: "text" | "bitmap";
      streamIndex?: number | null;
    }>;
    opensubtitlesConfigured?: boolean;
    wyzieConfigured?: boolean;
    transcodingEnabled?: boolean;
    type?: "movie" | "episode";
    durationMs?: number;
    markers?: PlaybackMarker[];
    markersAnalyzed?: boolean;
    forceNativeHls?: boolean;
    subtitleContent?: string;
    videoCodec?: string;
    audioCodec?: string;
    height?: number;
    width?: number;
    availableQualities?: StreamInfo["availableQualities"];
    transcode4KSupported?: boolean;
  },
) {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const seekTo = vi.fn();
  const setAudioTrack = vi.fn((index: number) => index >= 0);
  const setWebOverlayAlpha = vi.fn();
  const raiseWebOverlay = vi.fn();
  const setSubtitleVtt = vi.fn((_vtt: string) => true);
  const setSubtitles = vi.fn((_url: string) => true);
  const setEmbeddedSubtitle = vi.fn((_index: number) => true);
  const play = vi.fn<(payload: string) => void>();
  vi.stubGlobal("MediaAndroid", {
    play,
    seekTo,
    setAudioTrack,
    setWebOverlayAlpha,
    raiseWebOverlay,
    setSubtitleVtt,
    setSubtitles,
    setEmbeddedSubtitle,
  });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (overrides?.subtitleContent && url.includes("/api/subtitles/")) {
      return new Response(overrides.subtitleContent, {
        status: 200,
        headers: { "content-type": "text/vtt" },
      });
    }
    return new Response(null, { status: 404 });
  }));
  vi.spyOn(api, "getStreamInfo").mockResolvedValue({
    id: 42,
    type: overrides?.type ?? "movie",
    mimeType: "video/mp4",
    fileSize: 1,
    fileName: "movie.mp4",
    isSymlink: false,
    durationMs: overrides?.durationMs ?? 600_000,
    height: overrides?.height,
    width: overrides?.width,
    videoCodec: overrides?.videoCodec ?? "h264",
    audioCodec: overrides?.audioCodec ?? (overrides?.forceNativeHls ? "dts" : "aac"),
    availableQualities: overrides?.availableQualities ?? ["original", "1080p"],
    transcodingEnabled: overrides?.forceNativeHls || overrides?.transcodingEnabled || false,
    transcode4KSupported: overrides?.transcode4KSupported,
    directPlayAudioSupported: true,
    originalPlaybackMode: "direct",
    nativeTvPlaybackMode: "direct",
    chapters,
    markers: overrides?.markers ?? [],
    markersAnalyzed: overrides?.markersAnalyzed ?? true,
    audioTracks: overrides?.audioTracks ?? [],
    audioStreamIndex: overrides?.audioTracks?.[0]?.streamIndex ?? null,
  });
  vi.spyOn(api, "listSubtitles").mockResolvedValue({
    tracks: overrides?.subtitles ?? [],
    opensubtitlesConfigured: overrides?.opensubtitlesConfigured ?? false,
    wyzieConfigured: overrides?.wyzieConfigured ?? false,
  });
  vi.mocked(useRouter().replace).mockReset();
  const startingUrl = window.location.href;
  window.history.replaceState(null, "", "/watch/movie/42/");
  document.documentElement.setAttribute("data-tv-watch-active", "");
  const container = document.createElement("main");
  document.body.append(container);
  const root = createRoot(container);

  const press = (key: string) => act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  const remoteKey = (type: "keydown" | "keyup", key: string, flags = { repeat: false, canceled: false }) =>
    act(async () => {
      const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, repeat: flags.repeat });
      window.dispatchEvent(Object.assign(event, {
        mediaRemoteTracksRelease: true,
        mediaRemoteCanceled: flags.canceled,
      }));
    });
  const report = (
    currentTime: number,
    isBuffering = false,
    buffered = 600,
    extra: { playbackEpoch?: number } = {},
  ) => act(async () => {
    window.__mediaNativePlayer?.onState?.({
      currentTime, duration: overrides?.durationMs ? overrides.durationMs / 1000 : 600, buffered,
      isPlaying: !isBuffering, isBuffering, ready: true,
      ...extra,
    });
  });
  const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
  const chrome = () => container.querySelector("[data-tv-watch-player]")?.getAttribute("data-tv-watch-chrome");
  const badge = () => container.querySelector("[data-tv-watch-skip-feedback]");
  const hold = () => container.querySelector<HTMLElement>("[data-tv-watch-hold-scrub]");
  const mount = () => act(async () =>
    root.render(createElement(TvSpatialNav, { children: createElement(TvWatchView) })),
  );
  const dispose = async () => {
    await act(async () => root.unmount());
    container.remove();
    document.documentElement.removeAttribute("data-tv-watch-active");
    window.history.replaceState(null, "", startingUrl);
    resetServerConnectionState();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
  return { container, press, remoteKey, report, advance, chrome, badge, hold, play, seekTo, setAudioTrack, setEmbeddedSubtitle, setWebOverlayAlpha, raiseWebOverlay, setSubtitleVtt, setSubtitles, mount, dispose };
}

it("sends the active profile with native playback so kid restrictions apply", async () => {
  profileState.currentProfileId = 3;
  const { mount, dispose, report, advance, play } = nativeWatchHarness();
  try {
    await mount();
    await report(5);
    await advance(60);
    const payload = JSON.parse(String(play.mock.lastCall?.[0] ?? "{}"));
    expect(payload.profileId).toBe(3);
  } finally {
    profileState.currentProfileId = null;
    profileState.defaultLanguage = null;
    await dispose();
  }
});

it("keeps native playback mounted until its buffer drains during an outage", async () => {
  const { mount, dispose, report, advance } = nativeWatchHarness();
  try {
    await mount();
    await report(100, false, 130);
    await advance(60);
    expect(getServerConnectionSnapshot().playbackBuffered).toBe(true);

    await act(async () => reportServerUnreachable("api"));
    await advance(60);
    expect(getServerConnectionSnapshot().status).toBe("unreachable");
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(false);

    await act(async () => reportServerReachable());
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(false);
    await report(101, false, 130);
    expect(getServerConnectionSnapshot().playbackBuffered).toBe(true);

    await act(async () => reportServerUnreachable("api"));
    await report(130, true, 130);
    await advance(60);
    expect(getServerConnectionSnapshot().playbackBuffered).toBe(false);
    await act(async () => reportServerUnreachable("api"));
    expect(shouldShowServerOutage(getServerConnectionSnapshot())).toBe(true);
  } finally {
    await dispose();
  }
});

it("ignores late native snapshots while the visible scrubber tracks the replacement player", async () => {
  const { mount, dispose, container, report, advance } = nativeWatchHarness(undefined, {
    durationMs: 600_000,
  });
  try {
    await mount();
    await report(100, false, 600, { playbackEpoch: 3 });
    await advance(300);
    const timeText = () => container.querySelector(".watch-scrub-time")?.textContent ?? "";
    expect(timeText()).toContain("1:40");

    // A replacement ExoPlayer advances, then the outgoing epoch arrives late.
    await report(121, false, 600, { playbackEpoch: 4 });
    await report(101, false, 600, { playbackEpoch: 3 });
    await advance(300);
    expect(timeText()).toContain("2:01");
  } finally {
    await dispose();
  }
});

it("auto-focuses the theme with chrome hidden and keeps controls closed after skipping", async () => {
  const { mount, dispose, container, chrome, press, report, advance, seekTo, setWebOverlayAlpha, raiseWebOverlay } =
    nativeWatchHarness(undefined, { type: "episode", markers: [{
      kind: "intro", startMs: 60_000, endMs: 90_000, skipToMs: 90_000,
      confidence: 0.95, source: "hybrid",
    }] });
  window.history.replaceState(null, "", "/watch/episode/42/");
  try {
    await mount();
    await report(59.9);
    await advance(10_000);
    expect(chrome()).toBe("hidden");
    await advance(150);
    expect(setWebOverlayAlpha).toHaveBeenLastCalledWith(0);
    expect(container.querySelector("[data-tv-skip-marker]")).toBeNull();
    raiseWebOverlay.mockClear();

    await report(60);
    await advance(60);
    const skip = container.querySelector('[data-tv-skip-marker="intro"]');
    expect(skip?.textContent).toContain("Skip theme");
    expect(raiseWebOverlay).toHaveBeenCalled();
    expect(skip?.hasAttribute("data-tv-focused")).toBe(true);
    expect(chrome()).toBe("hidden");

    await press("Enter");
    expect(seekTo).toHaveBeenLastCalledWith(90_000);
    expect(chrome()).toBe("hidden");
    await report(90);
    await advance(300);
    expect(container.querySelector("[data-tv-skip-marker]")).toBeNull();
    expect(setWebOverlayAlpha).toHaveBeenLastCalledWith(0);
  } finally {
    await dispose();
  }
});

it("shows the focused Skip theme state when Android WebView refuses DOM focus", async () => {
  const focus = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(() => {});
  const { mount, dispose, container, report, advance, seekTo } = nativeWatchHarness(undefined, {
    type: "episode",
    markers: [{
      kind: "intro", startMs: 60_000, endMs: 90_000, skipToMs: 90_000,
      confidence: 0.95, source: "hybrid",
    }],
  });
  window.history.replaceState(null, "", "/watch/episode/42/");
  try {
    await mount();
    await report(59.9);
    await advance(10_000);
    await report(60);
    await advance(60);

    const skip = container.querySelector<HTMLButtonElement>('[data-tv-skip-marker="intro"]');
    expect(document.activeElement).not.toBe(skip);
    expect(skip?.hasAttribute("data-tv-focused")).toBe(true);

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(seekTo).toHaveBeenLastCalledWith(90_000);
  } finally {
    focus.mockRestore();
    await dispose();
  }
});

it("auto-focuses TV skip actions when chrome is hidden and keeps them reachable from the scrubber", async () => {
  const markers: PlaybackMarker[] = [{
    kind: "intro",
    startMs: 60_000,
    endMs: 90_000,
    skipToMs: 90_000,
    confidence: 0.95,
    source: "hybrid",
  }];
  const { mount, dispose, container, chrome, press, report, advance, seekTo } = nativeWatchHarness(undefined, {
    type: "episode",
    markers,
  });
  window.history.replaceState(null, "", "/watch/episode/42/?media=37");
  try {
    await mount();
    await report(61);
    await advance(60);
    const skip = () => container.querySelector<HTMLButtonElement>('[data-tv-skip-marker="intro"]');
    const focused = () => container.querySelector<HTMLElement>("[data-tv-focused]");
    expect(skip()).not.toBeNull();
    // Chrome is visible, so the skip prompt must not steal focus from Play.
    expect(skip()?.hasAttribute("data-tv-focused")).toBe(false);

    await press("Escape");
    await advance(60);
    expect(skip()?.hasAttribute("data-tv-focused")).toBe(true);

    await press("ArrowUp");
    await advance(60);
    expect(focused()?.closest("[data-tv-watch-transport-row]")).not.toBeNull();
    expect(skip()?.hasAttribute("data-tv-focused")).toBe(false);

    await press("ArrowUp");
    expect(focused()?.getAttribute("aria-label")).toBe("Progress");
    await press("ArrowUp");
    expect(skip()?.hasAttribute("data-tv-focused")).toBe(true);

    await press("Enter");
    expect(seekTo).toHaveBeenLastCalledWith(90_000);
    expect(chrome()).toBe("visible");
  } finally {
    await dispose();
  }
});

it("opens the animated next episode card at the credits without a remote keypress", async () => {
  const markers: PlaybackMarker[] = [{
    kind: "credits",
    startMs: 480_000,
    endMs: 600_000,
    skipToMs: 600_000,
    confidence: 0.92,
    source: "hybrid",
  }];
  const { mount, dispose, container, press, report, advance, chrome, raiseWebOverlay } = nativeWatchHarness(undefined, {
    type: "episode",
    markers,
  });
  vi.spyOn(api, "getMedia").mockResolvedValue({
    id: 37,
    title: "Test show",
    seasons: [{ seasonNumber: 5, episodes: [
      { id: 42, episodeNumber: 1, title: "Opening" },
      { id: 43, episodeNumber: 2, title: "Next" },
    ] }],
  });
  window.history.replaceState(null, "", "/watch/episode/42/?media=37");
  try {
    await mount();
    await report(479);
    await advance(10_000);
    expect(chrome()).toBe("hidden");
    expect(container.querySelector("[data-tv-watch-next-episode]")).toBeNull();
    raiseWebOverlay.mockClear();

    await report(480);
    await advance(60);
    const card = () => container.querySelector("[data-tv-watch-next-episode]");
    const focused = () => container.querySelector<HTMLElement>("[data-tv-focused]");
    expect(card()?.classList.contains("animate-tv-next-episode-in")).toBe(true);
    expect(card()?.textContent).toContain("Next episode playing in 15 seconds");
    expect(container.querySelector("[data-tv-skip-marker]")).toBeNull();
    expect(raiseWebOverlay).toHaveBeenCalled();
    expect(focused()?.hasAttribute("data-tv-next-play")).toBe(true);

    await report(470); // Seek before the credits, then let playback reach them again.
    expect(card()).toBeNull();
    await report(480);
    await advance(60);
    expect(focused()?.hasAttribute("data-tv-next-play")).toBe(true);
    await press("ArrowRight");
    expect(focused()?.hasAttribute("data-tv-next-cancel")).toBe(true);
    await press("Escape");
    expect(card()).toBeNull();
    await report(510);
    expect(card()).toBeNull();
    expect(useRouter().replace).not.toHaveBeenCalled();
  } finally {
    await dispose();
  }
});

it("preserves seek bar markers and shows a full countdown when resuming inside credits", async () => {
  const markers: PlaybackMarker[] = [
    {
      kind: "intro",
      startMs: 60_000,
      endMs: 90_000,
      skipToMs: 90_000,
      confidence: 0.95,
      source: "hybrid",
    },
    {
      kind: "credits",
      startMs: 480_000,
      endMs: 600_000,
      skipToMs: 600_000,
      confidence: 0.92,
      source: "hybrid",
    },
  ];
  const { mount, dispose, container, report, seekTo, advance } = nativeWatchHarness(undefined, {
    type: "episode",
    markers,
  });
  vi.spyOn(api, "getMedia").mockResolvedValue({
    id: 37,
    title: "Test show",
    seasons: [{ seasonNumber: 5, episodes: [
      { id: 42, episodeNumber: 1, title: "Opening" },
      { id: 43, episodeNumber: 2, title: "Next" },
    ] }],
  });
  window.history.replaceState(null, "", "/watch/episode/42/?media=37");
  try {
    await mount();
    await report(61);
    expect(container.querySelector('[data-playback-marker-span="intro"]')).not.toBeNull();
    expect(container.querySelector('[data-playback-marker-span="credits"]')).not.toBeNull();
    const skipIntro = container.querySelector<HTMLButtonElement>('[data-tv-skip-marker="intro"]');
    expect(skipIntro?.textContent).toContain("Skip theme");
    expect(skipIntro?.closest(".watch-skip-prompt")?.classList.contains("watch-skip-prompt--tv"))
      .toBe(true);
    await act(async () => { skipIntro?.click(); });
    expect(seekTo).toHaveBeenLastCalledWith(90_000);
    await report(90);

    await report(500.007); // A fractional native clock tick must still start at 15.
    expect(container.querySelector('[data-tv-skip-marker="credits"]')).toBeNull();
    const nextEpisode = container.querySelector('[data-tv-watch-next-episode]');
    expect(nextEpisode?.textContent).toContain("Next episode playing in 15 seconds");
    expect(nextEpisode?.textContent).toContain("S5E2");

    await advance(2_000);
    await report(505.007);
    expect(container.querySelector('[data-tv-watch-next-episode]')?.textContent)
      .toContain("Next episode playing in 10 seconds");
    await report(515.007);
    expect(useRouter().replace).toHaveBeenCalledWith("/watch/episode/43/?media=37&start=0");
  } finally {
    await dispose();
  }
});

it.each([
  ["autoplay", "direct"],
  ["autoplay", "HLS"],
  ["Play now", "direct"],
  ["Play now", "HLS"],
] as const)(
  "starts the next episode at zero and saves outgoing progress during %s (%s)",
  async (transition, nextPlaybackMode) => {
    const { mount, dispose, report, advance, container, play } = nativeWatchHarness();
    const replace = vi.mocked(useRouter().replace);
    const getStreamInfo = vi.mocked(api.getStreamInfo);
    const streamInfo = await getStreamInfo(42, "movie");
    getStreamInfo.mockImplementation(async (id, type) => {
      const durationMs = id === 42 ? 600_000 : 900_000;
      const usingHls = id === 42 || nextPlaybackMode === "HLS";
      return {
        ...streamInfo,
        id,
        type,
        durationMs,
        audioCodec: usingHls ? "opus" : "aac",
        transcodingEnabled: usingHls,
        watchProgress: { positionMs: id === 42 ? 120_000 : 240_000, durationMs },
      };
    });
    const pendingNextMedia: Array<(value: Record<string, unknown>) => void> = [];
    let deferMediaLookup = false;
    const showMedia = {
      id: 37,
      title: "Test show",
      seasons: [{ seasonNumber: 1, episodes: [
        { id: 42, episodeNumber: 1, title: "Opening" },
        { id: 43, episodeNumber: 2, title: "The Next One" },
      ] }],
    };
    vi.spyOn(api, "getMedia").mockImplementation(() => (
      deferMediaLookup
        ? new Promise((resolve) => { pendingNextMedia.push(resolve); })
        : Promise.resolve(showMedia)
    ));
    const saveProgress = vi.spyOn(api, "saveProgress").mockResolvedValue({ success: true });
    vi.spyOn(api, "stopStream").mockResolvedValue({ success: true });
    // Change only the route; the watch component stays mounted.
    replace.mockImplementation((href) => window.history.replaceState(null, "", href));
    try {
      window.history.replaceState(null, "", "/watch/episode/42/?media=37");
      await mount();
      const outgoing = JSON.parse(play.mock.lastCall?.[0] ?? "{}");
      expect(new URL(outgoing.url).searchParams.get("start")).toBe("120");
      await report(473); // 120s HLS offset + 473s into the stream.
      deferMediaLookup = true;
      await act(async () => {
        if (transition === "autoplay") {
          window.__mediaNativePlayer?.onEnded?.();
        } else {
          const playNow = container.querySelector<HTMLButtonElement>("[data-tv-next-play]");
          expect(playNow).not.toBeNull();
          playNow?.click();
        }
      });

      await act(async () => { await Promise.resolve(); });
      expect(document.title).toContain("The Next One");

      const incoming = JSON.parse(play.mock.lastCall?.[0] ?? "{}");
      expect(incoming).toMatchObject({
        fileId: 43,
        itemType: "episode",
        startSeconds: 0,
        isHls: nextPlaybackMode === "HLS",
      });
      expect(new URL(incoming.url).searchParams.get("start")).toBe(
        nextPlaybackMode === "HLS" ? "0" : null,
      );
      expect(replace).toHaveBeenCalledWith("/watch/episode/43/?media=37&start=0");
      expect(saveProgress).toHaveBeenLastCalledWith(
        {
          itemType: "episode", itemId: 42, durationMs: 600_000,
          positionMs: transition === "autoplay" ? 600_000 : 593_000,
        },
        expect.objectContaining({
          mediaId: 37,
          homeProgress: expect.objectContaining({
            mediaId: 37,
            fileId: 42,
            completed: transition === "autoplay",
          }),
        }),
      );
      expect(saveProgress.mock.calls.every(([progress]) => progress.itemId === 42)).toBe(true);

      await advance(10_000);
      expect(saveProgress.mock.calls.every(([progress]) => progress.itemId === 42)).toBe(true);

      await report(30);
      await advance(10_000);
      expect(saveProgress).toHaveBeenLastCalledWith(
        { itemType: "episode", itemId: 43, durationMs: 900_000, positionMs: 30_000 },
        expect.objectContaining({
          mediaId: 37,
          homeProgress: expect.objectContaining({
            mediaId: 37,
            fileId: 43,
            completed: false,
          }),
        }),
      );
    } finally {
      for (const resolve of pendingNextMedia) resolve(showMedia);
      replace.mockReset();
      await dispose();
    }
  },
);

it("ignores a late ended event from the outgoing native player after advancing", async () => {
  const { mount, dispose, report, advance } = nativeWatchHarness(undefined, {
    type: "episode",
    durationMs: 600_000,
  });
  const replace = vi.mocked(useRouter().replace);
  const getStreamInfo = vi.mocked(api.getStreamInfo);
  const streamInfo = await getStreamInfo(42, "movie");
  getStreamInfo.mockImplementation(async (id, type) => ({
    ...streamInfo,
    id,
    type,
    durationMs: 600_000,
    audioCodec: "aac",
    transcodingEnabled: false,
    watchProgress: null,
  }));
  const showMedia = {
    id: 37,
    title: "Test show",
    seasons: [{
      seasonNumber: 1,
      episodes: [
        { id: 42, episodeNumber: 1, title: "One" },
        { id: 43, episodeNumber: 2, title: "Two" },
        { id: 44, episodeNumber: 3, title: "Three" },
      ],
    }],
  };
  vi.spyOn(api, "getMedia").mockResolvedValue(showMedia);
  vi.spyOn(api, "saveProgress").mockResolvedValue({ success: true });
  vi.spyOn(api, "stopStream").mockResolvedValue({ success: true });
  replace.mockImplementation((href) => window.history.replaceState(null, "", href));
  window.history.replaceState(null, "", "/watch/episode/42/?media=37");
  try {
    await mount();
    await report(100, false, 600, { playbackEpoch: 1 });
    await act(async () => {
      window.__mediaNativePlayer?.onEnded?.({ playbackEpoch: 1 });
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(replace).toHaveBeenCalledWith("/watch/episode/43/?media=37&start=0");

    await report(10, false, 600, { playbackEpoch: 2 });
    await act(async () => {
      window.__mediaNativePlayer?.onEnded?.({ playbackEpoch: 1 });
    });
    await act(async () => { await Promise.resolve(); });
    await advance(500);
    expect(replace).not.toHaveBeenCalledWith("/watch/episode/44/?media=37&start=0");
    expect(replace).toHaveBeenCalledTimes(1);
  } finally {
    replace.mockReset();
    await dispose();
  }
});

it("stacks remote skips and clears stale buffer data when committing a scrub", async () => {
  const { container, press, report, advance, chrome, badge, seekTo, setWebOverlayAlpha, raiseWebOverlay, mount, dispose } =
    nativeWatchHarness();
  try {
    await mount();
    await report(125);
    expect(chrome(), container.textContent ?? "").toBe("visible");
    await press("Escape");
    await advance(120);
    expect(setWebOverlayAlpha).toHaveBeenLastCalledWith(0);
    raiseWebOverlay.mockClear();

    await press("ArrowRight");
    expect(chrome()).toBe("hidden");
    expect(badge()?.textContent).toContain("+30s");
    expect(raiseWebOverlay).toHaveBeenCalled();
    expect(seekTo.mock.calls).toEqual([[155_000]]);
    await advance(WATCH_SKIP_COALESCE_MS / 2);
    // More taps arrive before the native player reports its new position.
    await report(125, true);
    await press("ArrowRight");
    expect(badge()?.textContent).toContain("+60s");
    await press("ArrowRight");
    expect(chrome()).toBe("hidden");
    expect(badge()?.textContent).toContain("+90s");
    await advance(WATCH_SKIP_COALESCE_MS / 2);
    expect(seekTo.mock.calls).toEqual([[155_000]]);
    await advance(WATCH_SKIP_COALESCE_MS / 2);
    expect(seekTo.mock.calls).toEqual([[155_000], [215_000]]);
    await report(215);
    await advance(WATCH_SKIP_FEEDBACK_MS);
    expect(badge()).toBeNull();

    // Each press clamps at the edge; reversing immediately starts from zero.
    await report(5);
    await press("ArrowLeft");
    expect(badge()?.textContent).toContain("−5s");
    expect(seekTo).toHaveBeenLastCalledWith(0);
    await press("ArrowLeft");
    expect(badge()?.textContent).toContain("−5s");
    await press("ArrowRight");
    expect(badge()?.textContent).toContain("+30s");
    await advance(WATCH_SKIP_COALESCE_MS);
    expect(seekTo).toHaveBeenLastCalledWith(30_000);

    await report(30);
    await advance(WATCH_SKIP_FEEDBACK_MS);
    await report(595);
    await press("ArrowRight");
    expect(badge()?.textContent).toContain("+5s");
    expect(seekTo).toHaveBeenLastCalledWith(600_000);
    await advance(WATCH_SKIP_COALESCE_MS);
    expect(seekTo).toHaveBeenCalledTimes(5);

    await press("ArrowUp");
    expect(chrome()).toBe("visible");
    expect(badge()).toBeNull();
    await advance(50);
    await press("ArrowRight");
    expect(container.querySelector("[data-tv-focused]")?.getAttribute("aria-label"))
      .toBe("Forward 30 seconds");
    await advance(WATCH_SKIP_COALESCE_MS);
    expect(seekTo).toHaveBeenCalledTimes(5);

    // An OK press on the scrubber clears the old range before ExoPlayer responds.
    await report(600);
    await report(120, false, 145);
    const bufferBar = () => container.querySelector<HTMLElement>(".watch-scrub-buffer");
    expect(bufferBar()?.style.left).toBe("20%");
    await press("ArrowUp");
    for (let i = 0; i < 4; i++) await press("ArrowRight");
    expect(bufferBar()?.style.left).toBe("20%");
    await press("Enter");
    expect(seekTo.mock.lastCall?.[0]).toBeCloseTo(160_000);
    expect(bufferBar()).toBeNull();
    await report(120, false, 145);
    expect(bufferBar()).toBeNull();
    await report(160, true, 170);
    expect(bufferBar()).toBeNull();
    await report(160, false, 190);
    expect(parseFloat(bufferBar()?.style.left ?? "")).toBeCloseTo(160 / 600 * 100);
  } finally {
    await dispose();
  }
});

it("opens TV chapters at the current chapter and selects with the D-pad", async () => {
  const { mount, dispose, container, press, advance, report, seekTo } = nativeWatchHarness([
    { title: "Opening", startMs: 0 },
    { title: "Crossing the river", startMs: 120_000 },
    { title: "The return", startMs: 333_500 },
  ]);
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
  try {
    await mount();
    await report(125);
    await advance(60);
    const focused = () => container.querySelector("[data-tv-focused]");
    expect(container.querySelectorAll(".watch-chapter-marker")).toHaveLength(2);
    await press("ArrowRight");
    await press("ArrowRight");
    expect(focused()?.textContent).toContain("Chapters");
    await press("Enter");
    const panel = () => container.querySelector("[data-watch-chapters]");
    expect(panel()?.querySelector('[aria-current="step"]')?.textContent).toContain("Crossing the river");
    expect(focused()?.textContent).toContain("Crossing the river");
    await press("ArrowDown");
    expect(focused()?.textContent).toContain("The return");
    await press("Enter");
    expect(seekTo.mock.calls).toEqual([[333_500]]);
    expect(panel()).toBeNull();
    await advance(60);
    expect(focused()?.textContent).toContain("Chapters");
    await press("Enter");
    expect(focused()?.textContent).toContain("The return");
    await act(async () => { expect(window.__mediaWatchHandleBack?.()).toBe(true); });
    await advance(60);
    expect(panel()).toBeNull();
    expect(focused()?.textContent).toContain("Chapters");
  } finally {
    await dispose();
  }
});

it("distinguishes a tap from a hold, accelerates the thumbnail, and seeks once on release", async () => {
  const { mount, dispose, press, remoteKey, advance, report, seekTo, hold, chrome, badge, raiseWebOverlay } =
    nativeWatchHarness();
  try {
    await mount();
    await report(125);
    await press("Escape");
    await advance(120);

    await remoteKey("keydown", "ArrowRight");
    await advance(80);
    expect(hold()).toBeNull();
    expect(seekTo).not.toHaveBeenCalled();
    await remoteKey("keyup", "ArrowRight");
    expect(seekTo.mock.calls).toEqual([[155_000]]);
    expect(badge()?.textContent).toContain("+30s");
    await report(155);
    await advance(WATCH_SKIP_FEEDBACK_MS);
    raiseWebOverlay.mockClear();

    await remoteKey("keydown", "ArrowRight");
    await advance(WATCH_HOLD_SCRUB_DELAY_MS - 1);
    expect(hold()).toBeNull();
    await remoteKey("keydown", "ArrowRight", { repeat: true, canceled: false });
    await advance(1);
    expect(hold()?.textContent).toContain("Fast forward");
    expect(hold()?.textContent).toContain("2:45");
    expect(hold()?.querySelector('[style*="seek-sprite.jpg"]')).not.toBeNull();
    expect(raiseWebOverlay).toHaveBeenCalled();
    const thumbnail = () => hold()?.querySelector<HTMLElement>('[style*="seek-sprite.jpg"]')?.style.backgroundPosition;
    const firstThumbnail = thumbnail();
    await advance(1000);
    expect(hold()?.textContent).toContain("3:15");
    expect(thumbnail()).not.toBe(firstThumbnail);
    await advance(1500);
    expect(hold()?.textContent).toContain("5:30");
    expect(chrome()).toBe("hidden");
    expect(seekTo.mock.calls).toEqual([[155_000]]);

    await remoteKey("keyup", "ArrowRight");
    expect(hold()).toBeNull();
    expect(seekTo.mock.calls).toEqual([[155_000], [330_000]]);
    await remoteKey("keyup", "ArrowRight");
    expect(seekTo).toHaveBeenCalledTimes(2);
  } finally {
    await dispose();
  }
});

it("lets Back and canceled releases discard a hold and clamps a rewind at zero", async () => {
  const { mount, dispose, press, remoteKey, advance, report, seekTo, hold } = nativeWatchHarness();
  try {
    await mount();
    await report(5);
    await press("Escape");
    await remoteKey("keydown", "ArrowLeft");
    await advance(WATCH_HOLD_SCRUB_DELAY_MS);
    expect(hold()?.textContent).toContain("Rewind");
    expect(hold()?.textContent).toContain("0:00");

    // Android Back goes through the watch handler rather than a DOM keydown.
    await act(async () => { expect(window.__mediaWatchHandleBack?.()).toBe(true); });
    expect(hold()).toBeNull();
    await remoteKey("keyup", "ArrowLeft");
    expect(seekTo).not.toHaveBeenCalled();

    await remoteKey("keydown", "ArrowLeft");
    await advance(WATCH_HOLD_SCRUB_DELAY_MS);
    await remoteKey("keyup", "ArrowLeft", { repeat: false, canceled: true });
    expect(hold()).toBeNull();
    expect(seekTo).not.toHaveBeenCalled();

    await remoteKey("keydown", "ArrowLeft");
    await advance(WATCH_HOLD_SCRUB_DELAY_MS);
    await remoteKey("keyup", "ArrowLeft");
    expect(seekTo.mock.calls).toEqual([[0]]);
    expect(hold()).toBeNull();
    await report(0);
    await remoteKey("keydown", "ArrowLeft");
    await advance(WATCH_HOLD_SCRUB_DELAY_MS);
    await remoteKey("keyup", "ArrowLeft");
    expect(seekTo.mock.calls).toEqual([[0]]);
  } finally {
    await dispose();
  }
});

it("hides the audio control when the stream only exposes one track", async () => {
  const { mount, dispose, container, report, advance } = nativeWatchHarness(undefined, {
    audioTracks: [{
      index: 0, streamIndex: 1, language: "eng", title: "English", codec: "aac",
      channels: 2, channelLayout: "stereo", isDefault: true, isOriginal: true,
    }],
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    expect(container.querySelector('[aria-label^="Audio:"]')).toBeNull();
    expect(container.querySelector('[aria-label^="Subtitles:"]')).not.toBeNull();
  } finally {
    await dispose();
  }
});

it("reapplies HLS-relative subtitle timestamps after a native stream restart", async () => {
  const rawVtt = `WEBVTT

00:00:10.000 --> 00:00:12.000
Ten seconds

00:10:00.000 --> 00:10:02.000
Ten minutes`;
  window.sessionStorage.setItem("media:active-subtitle:movie:42", "1");
  window.localStorage.setItem("media:playback-quality:choice:movie:42", "1080p");
  const stopStream = vi.spyOn(api, "stopStream").mockResolvedValue({ success: true });
  const { mount, dispose, play, report, advance, setSubtitleVtt } = nativeWatchHarness(undefined, {
    forceNativeHls: true,
    durationMs: 1_200_000,
    subtitles: [{ id: 1, language: "English", label: "English", source: "external" }],
    subtitleContent: rawVtt,
  });
  try {
    await mount();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await report(0, false, 600, { playbackEpoch: 2 });
    await advance(100);
    const vttCalls = () => setSubtitleVtt.mock.calls.map(([value]) => String(value));
    expect(vttCalls().at(-1)).toContain("0:10:00.000");

    await report(3, false, 1200, { playbackEpoch: 2 });
    await act(async () => { window.__mediaNativePlayer?.onEnded?.(); });
    await advance(100);
    const restarted = JSON.parse(play.mock.lastCall?.[0] ?? "{}");
    expect(new URL(restarted.url).searchParams.get("start")).toBe("3");
    expect(stopStream).toHaveBeenCalledWith(42, "movie");

    await report(0, false, 600, { playbackEpoch: 3 });
    await advance(100);
    const shiftedVtt = vttCalls().at(-1) ?? "";
    expect(shiftedVtt).toContain("0:07.000 --> 0:09.000");
    expect(shiftedVtt).not.toContain("0:00:10.000");
  } finally {
    window.sessionStorage.removeItem("media:active-subtitle:movie:42");
    window.localStorage.removeItem("media:playback-quality:choice:movie:42");
    await dispose();
  }
});

it("uses the Option B drawer for subtitles and quality", async () => {
  const { mount, dispose, container, press, report, advance } = nativeWatchHarness(undefined, {
    subtitles: [
      { id: 1, language: "English", label: "English SDH", source: "external" },
      { id: 2, language: "French", label: "Français", source: "opensubtitles" },
    ],
    opensubtitlesConfigured: true,
    transcodingEnabled: true,
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Subtitles:"]')?.click();
    });
    await advance(60);
    const subtitleDrawer = () => container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Subtitles"]');
    expect(subtitleDrawer()).not.toBeNull();
    expect(container.querySelector("[data-tv-watch-popover]")).toBeNull();
    expect(subtitleDrawer()?.textContent).toContain("Search subtitles online");
    expect(subtitleDrawer()?.textContent).toContain("English SDH");
    expect(subtitleDrawer()?.textContent).toContain("FR");

    await press("Escape");
    await advance(60);
    expect(subtitleDrawer()).toBeNull();

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Quality:"]')?.click();
    });
    await advance(60);
    expect(container.querySelector('[data-tv-watch-menu][aria-label="Quality"]')).not.toBeNull();
    expect(container.querySelector("[data-tv-watch-popover]")).toBeNull();
  } finally {
    await dispose();
  }
});

it("renders an embedded PGS subtitle natively without starting a 4K burn transcode", async () => {
  const { mount, dispose, container, report, advance, play, setEmbeddedSubtitle } = nativeWatchHarness(undefined, {
    subtitles: [
      { id: 10, language: "English", label: "English SDH", source: "embedded", codec: "hdmv_pgs_subtitle", kind: "bitmap", streamIndex: 4 },
      { id: 11, language: "English", label: "Commentary", source: "embedded", codec: "hdmv_pgs_subtitle", kind: "bitmap", streamIndex: 19 },
    ],
    transcodingEnabled: true,
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    const initialPlayCalls = play.mock.calls.length;
    expect(JSON.parse(String(play.mock.lastCall?.[0] ?? "{}")).isHls).toBe(false);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Subtitles:"]')?.click();
    });
    await advance(60);
    const drawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Subtitles"]');
    const commentary = [...(drawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("Commentary"));
    await act(async () => { commentary?.click(); });
    await advance(120);

    expect(setEmbeddedSubtitle).toHaveBeenCalledWith(1);
    expect(play).toHaveBeenCalledTimes(initialPlayCalls);
    expect(play.mock.calls.every(([payload]) => !String(payload).includes("burn="))).toBe(true);
  } finally {
    await dispose();
  }
});

it("keeps embedded PGS subtitles selectable when transcoding is disabled", async () => {
  const { mount, dispose, container, report, advance, play, setEmbeddedSubtitle } = nativeWatchHarness(undefined, {
    subtitles: [
      { id: 10, language: "English", label: "English SDH", source: "embedded", codec: "hdmv_pgs_subtitle", kind: "bitmap", streamIndex: 4 },
      { id: 11, language: "English", label: "Commentary", source: "embedded", codec: "hdmv_pgs_subtitle", kind: "bitmap", streamIndex: 19 },
    ],
    transcodingEnabled: false,
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    const initialPlayCalls = play.mock.calls.length;

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Subtitles:"]')?.click();
    });
    await advance(60);
    const drawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Subtitles"]');
    const commentary = [...(drawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("Commentary"));
    await act(async () => { commentary?.click(); });
    await advance(120);

    expect(setEmbeddedSubtitle).toHaveBeenCalledWith(1);
    expect(play).toHaveBeenCalledTimes(initialPlayCalls);
    expect(container.querySelector("[data-tv-watch-error]")).toBeNull();
  } finally {
    await dispose();
  }
});

it("requires transcoding for external bitmap subtitles without native decoding", async () => {
  const { mount, dispose, container, report, advance, play, setEmbeddedSubtitle } = nativeWatchHarness(undefined, {
    subtitles: [
      { id: 12, language: "English", label: "External bitmap", source: "external", codec: "sup", kind: "bitmap" },
    ],
    transcodingEnabled: false,
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    const initialPlayCalls = play.mock.calls.length;

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Subtitles:"]')?.click();
    });
    await advance(60);
    const drawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Subtitles"]');
    const external = [...(drawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("External bitmap"));
    await act(async () => { external?.click(); });
    await advance(120);

    expect(setEmbeddedSubtitle).not.toHaveBeenCalled();
    expect(play).toHaveBeenCalledTimes(initialPlayCalls);
    expect(container.querySelector("[data-tv-watch-error]")?.textContent)
      .toContain("Enable transcoding to display bitmap subtitles.");
  } finally {
    await dispose();
  }
});

it("plays a selected 4K quality directly instead of requesting an HLS transcode", async () => {
  writeStoredItemPlaybackQuality("movie", 42, "2160p");
  const { mount, dispose, play, advance } = nativeWatchHarness(undefined, {
    videoCodec: "hevc",
    audioCodec: "eac3",
    height: 1632,
    width: 3835,
    availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
    transcode4KSupported: true,
    transcodingEnabled: true,
  });
  try {
    await mount();
    await advance(60);
    const payload = JSON.parse(String(play.mock.lastCall?.[0] ?? "{}"));
    expect(payload.isHls).toBe(false);
    expect(payload.url).toContain("/api/stream/42?type=movie");
    expect(payload.url).not.toContain("/hls/");
  } finally {
    window.localStorage.removeItem("media:playback-quality:choice:movie:42");
    await dispose();
  }
});

it("retries original 4K directly with the selected audio after a decoder error", async () => {
  const { mount, dispose, container, report, advance, play, setAudioTrack } = nativeWatchHarness(undefined, {
    videoCodec: "hevc",
    audioCodec: "eac3",
    height: 1632,
    width: 3835,
    availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
    transcode4KSupported: true,
    transcodingEnabled: true,
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "por", title: "Portuguese", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: true, isOriginal: false,
      },
      {
        index: 1, streamIndex: 2, language: "eng", title: "English", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: false, isOriginal: false,
      },
    ],
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Audio:"]')?.click();
    });
    await advance(60);
    const drawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Audio"]');
    const english = [...(drawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("English"));
    await act(async () => { english?.click(); });
    await advance(60);
    expect(setAudioTrack).toHaveBeenCalledWith(1);

    await act(async () => { window.__mediaNativePlayer?.onError?.(); });
    await advance(60);
    const retry = [...container.querySelectorAll<HTMLButtonElement>('[data-tv-watch-error] button')]
      .find((button) => button.textContent?.includes("Try 4K"));
    expect(retry).toBeDefined();
    await act(async () => { retry?.click(); });
    await advance(60);

    const rebuilt = JSON.parse(String(play.mock.lastCall?.[0] ?? "{}"));
    expect(rebuilt.isHls).toBe(false);
    expect(rebuilt.url).toContain("/api/stream/42?type=movie");
    expect(rebuilt.url).not.toContain("/hls/");
    expect(rebuilt.audioTrackIndex).toBe(1);
  } finally {
    await dispose();
  }
});

it("removes the 4K transcode tier when the server lacks hardware 4K support", async () => {
  const { mount, dispose, container, report, advance } = nativeWatchHarness(undefined, {
    videoCodec: "hevc",
    audioCodec: "eac3",
    height: 1632,
    width: 3835,
    availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
    transcode4KSupported: false,
    transcodingEnabled: true,
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Quality:"]')?.click();
    });
    await advance(60);
    const options = [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[data-tv-watch-menu][aria-label="Quality"] .tv-watch-option',
      ),
    ].map((button) => button.textContent ?? "");
    expect(options).toHaveLength(4);
    expect(options.some((text) => text.includes("Transcode") && text.includes("4K"))).toBe(false);
  } finally {
    await dispose();
  }
});

it("uses the profile default language for the initial Android TV audio track", async () => {
  profileState.currentProfileId = 2;
  profileState.defaultLanguage = "eng";
  const { mount, dispose, play, advance } = nativeWatchHarness(undefined, {
    transcodingEnabled: true,
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "por", title: "Portuguese", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: true, isOriginal: false,
      },
      {
        index: 1, streamIndex: 2, language: "eng", title: "English", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: false, isOriginal: false,
      },
    ],
  });
  try {
    await mount();
    await advance(60);
    const payload = JSON.parse(String(play.mock.lastCall?.[0] ?? "{}"));
    expect(payload.isHls).toBe(false);
    expect(payload.audioTrackIndex).toBe(1);
  } finally {
    profileState.currentProfileId = null;
    profileState.defaultLanguage = null;
    await dispose();
  }
});

it("selects compatible AC3 before starting original direct play on Android TV", async () => {
  const { mount, dispose, play, advance } = nativeWatchHarness(undefined, {
    transcodingEnabled: true,
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "eng", codec: "truehd", channels: 8,
        channelLayout: "7.1", isDefault: true, isOriginal: false,
      },
      {
        index: 1, streamIndex: 2, language: "eng", codec: "ac3", channels: 6,
        channelLayout: "5.1(side)", isDefault: true, isOriginal: false,
      },
      {
        index: 2, streamIndex: 3, language: "eng", title: "Commentary", codec: "ac3",
        channels: 2, channelLayout: "stereo", isDefault: false, isOriginal: false,
      },
    ],
  });
  try {
    await mount();
    await advance(60);
    const payload = JSON.parse(String(play.mock.lastCall?.[0] ?? "{}"));
    expect(payload.isHls).toBe(false);
    expect(payload.url).toContain("/api/stream/42?");
    expect(payload.url).not.toContain("/hls/");
    expect(payload.audioTrackIndex).toBe(1);
  } finally {
    await dispose();
  }
});

it("never switches native original playback to HLS after a decoder error", async () => {
  const { mount, dispose, container, play, advance } = nativeWatchHarness(undefined, {
    transcodingEnabled: true,
    audioTracks: [{
      index: 0, streamIndex: 1, language: "eng", codec: "truehd", channels: 8,
      channelLayout: "7.1", isDefault: true, isOriginal: false,
    }],
  });
  try {
    await mount();
    await advance(60);
    const initialCalls = play.mock.calls.length;
    expect(initialCalls).toBe(1);
    expect(JSON.parse(String(play.mock.lastCall?.[0])).isHls).toBe(false);

    await act(async () => { window.__mediaNativePlayer?.onError?.(); });
    await advance(60);
    expect(play).toHaveBeenCalledTimes(initialCalls);
    expect(container.textContent).toContain("Playback stopped on the original stream");
    expect(play.mock.calls.every(([payload]) => !String(payload).includes("/hls/"))).toBe(true);
  } finally {
    await dispose();
  }
});

it("shows alternate audio in the drawer and switches direct native playback", async () => {
  const { mount, dispose, container, report, advance, setAudioTrack } = nativeWatchHarness(undefined, {
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "eng", title: "English", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: true, isOriginal: true,
      },
      {
        index: 1, streamIndex: 3, language: "spa", title: "Comentario", codec: "aac",
        channels: 2, channelLayout: "stereo", isDefault: false, isOriginal: false,
      },
    ],
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Audio:"]')?.click();
    });
    await advance(60);
    const audioDrawer = () => container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Audio"]');
    expect(audioDrawer()).not.toBeNull();
    expect(audioDrawer()?.textContent).toContain("Dolby Digital Plus 5.1");
    expect(audioDrawer()?.textContent).toContain("Commentary");

    const spanish = [...audioDrawer()!.querySelectorAll<HTMLButtonElement>("[data-tv-item]")]
      .find((button) => button.textContent?.includes("Spanish"));
    await act(async () => { spanish?.click(); });
    await advance(60);
    expect(setAudioTrack).toHaveBeenCalledWith(1);
    expect(audioDrawer()).toBeNull();

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Audio:"]')?.click();
    });
    await advance(60);
    expect(audioDrawer()?.querySelector("[data-tv-selected]")?.textContent).toContain("Spanish");
  } finally {
    await dispose();
  }
});

it("keeps the selected native audio track when playback rebuilds for a subtitle burn-in", async () => {
  const { mount, dispose, container, report, advance, play, setAudioTrack } = nativeWatchHarness(undefined, {
    transcodingEnabled: true,
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "por", title: "Portuguese", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: true, isOriginal: false,
      },
      {
        index: 1, streamIndex: 2, language: "eng", title: "English", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: false, isOriginal: false,
      },
    ],
    subtitles: [
      { id: 12, language: "English", label: "External bitmap", source: "external", codec: "sup", kind: "bitmap" },
    ],
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Audio:"]')?.click();
    });
    await advance(60);
    const audioDrawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Audio"]');
    const english = [...(audioDrawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("English"));
    await act(async () => { english?.click(); });
    await advance(60);
    expect(setAudioTrack).toHaveBeenCalledWith(1);

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Subtitles:"]')?.click();
    });
    await advance(60);
    const subtitleDrawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Subtitles"]');
    const bitmap = [...(subtitleDrawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("External bitmap"));
    await act(async () => { bitmap?.click(); });
    await advance(120);

    const rebuilt = JSON.parse(String(play.mock.lastCall?.[0] ?? "{}"));
    expect(rebuilt.isHls).toBe(true);
    expect(new URL(rebuilt.url).searchParams.get("audio")).toBe("1");
    expect(new URL(rebuilt.url).searchParams.get("burn")).toBe("12");
    expect(rebuilt.audioTrackIndex).toBe(1);
  } finally {
    await dispose();
  }
});

it("keeps the current native audio and never switches to HLS when a track is rejected", async () => {
  const { mount, dispose, container, report, advance, setAudioTrack, play } = nativeWatchHarness(undefined, {
    transcodingEnabled: true,
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "eng", title: "English", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: true, isOriginal: true,
      },
      {
        index: 1, streamIndex: 3, language: "spa", title: "Español", codec: "eac3",
        channels: 6, channelLayout: "5.1(side)", isDefault: false, isOriginal: false,
      },
    ],
  });
  setAudioTrack.mockReturnValue(false);
  try {
    await mount();
    await report(60);
    await advance(60);
    const playCalls = play.mock.calls.length;
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Audio:"]')?.click();
    });
    await advance(60);
    const drawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Audio"]');
    const spanish = [...(drawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])]
      .find((button) => button.textContent?.includes("Spanish"));
    await act(async () => { spanish?.click(); });
    await advance(120);

    expect(setAudioTrack).toHaveBeenCalledWith(1);
    expect(play).toHaveBeenCalledTimes(playCalls);
    expect(play.mock.calls.every(([payload]) => !String(payload).includes("/hls/"))).toBe(true);
    expect(drawer?.querySelector('[role="alert"]')?.textContent).toContain("current audio is still playing");
  } finally {
    await dispose();
  }
});

it("omits unsupported TrueHD from the native direct audio menu while allowing AC3 commentary", async () => {
  const { mount, dispose, container, report, advance, setAudioTrack } = nativeWatchHarness(undefined, {
    transcodingEnabled: true,
    audioTracks: [
      {
        index: 0, streamIndex: 1, language: "eng", codec: "truehd", channels: 8,
        channelLayout: "7.1", isDefault: true, isOriginal: false,
      },
      {
        index: 1, streamIndex: 2, language: "eng", codec: "ac3", channels: 6,
        channelLayout: "5.1(side)", isDefault: true, isOriginal: false,
      },
      {
        index: 2, streamIndex: 3, language: "eng", title: "Commentary", codec: "ac3",
        channels: 2, channelLayout: "stereo", isDefault: false, isOriginal: false,
      },
    ],
  });
  try {
    await mount();
    await report(60);
    await advance(60);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label^="Audio:"]')?.click();
    });
    await advance(60);
    const drawer = container.querySelector<HTMLElement>('[data-tv-watch-menu][aria-label="Audio"]');
    const options = [...(drawer?.querySelectorAll<HTMLButtonElement>(".tv-watch-option") ?? [])];
    expect(options).toHaveLength(2);
    expect(drawer?.textContent).not.toContain("Dolby TrueHD");
    expect(drawer?.textContent).toContain("Dolby Digital 5.1");

    const commentary = options.find((button) => button.textContent?.includes("Commentary"));
    await act(async () => { commentary?.click(); });
    await advance(60);
    expect(setAudioTrack).toHaveBeenCalledWith(2);
  } finally {
    await dispose();
  }
});

it("fades a late intro at 25% and shows no prompt in the final episode credits", async () => {
  const markers: PlaybackMarker[] = [
    {
      kind: "intro",
      startMs: 60_000,
      endMs: 300_000,
      skipToMs: 300_000,
      confidence: 0.95,
      source: "hybrid",
    },
    {
      kind: "credits",
      startMs: 480_000,
      endMs: 600_000,
      skipToMs: 600_000,
      confidence: 0.92,
      source: "hybrid",
    },
  ];
  const { mount, dispose, container, report } = nativeWatchHarness(undefined, {
    type: "episode",
    durationMs: 600_000,
    markers,
  });
  vi.spyOn(api, "getMedia").mockResolvedValue({
    id: 37,
    title: "Late intro",
    seasons: [{ seasonNumber: 1, episodes: [{ id: 42, episodeNumber: 1, title: "Pilot" }] }],
  });
  window.history.replaceState(null, "", "/watch/episode/42/?media=37");
  try {
    await mount();
    await report(149.5);
    const introPrompt = container.querySelector(".watch-skip-prompt");
    const introButton = container.querySelector<HTMLButtonElement>('[data-tv-skip-marker="intro"]');
    expect(introPrompt?.getAttribute("data-faded")).toBeNull();
    expect(introButton?.hasAttribute("data-tv-item")).toBe(true);

    await report(150);
    expect(introPrompt?.getAttribute("data-faded")).toBe("true");
    expect(introPrompt?.hasAttribute("inert")).toBe(true);
    expect(introButton?.tabIndex).toBe(-1);
    expect(introButton?.hasAttribute("data-tv-item")).toBe(false);

    await report(481);
    expect(container.querySelector("[data-tv-skip-marker]")).toBeNull();
    expect(container.querySelector("[data-tv-watch-next-episode]")).toBeNull();
  } finally {
    await dispose();
  }
});


it("shows a manual next-episode card during credits that lead into another scene", async () => {
  const { mount, dispose, container, report } = nativeWatchHarness(undefined, {
    type: "episode", markers: [{
      kind: "credits", startMs: 480_000, endMs: 520_000, skipToMs: 520_000,
      confidence: 0.95, source: "introdb",
    }],
  });
  vi.spyOn(api, "getMedia").mockResolvedValue({
    id: 37,
    title: "Test show",
    seasons: [{ seasonNumber: 1, episodes: [
      { id: 42, episodeNumber: 1 },
      { id: 43, episodeNumber: 2 },
    ] }],
  });
  window.history.replaceState(null, "", "/watch/episode/42/?media=37");
  const card = () => container.querySelector("[data-tv-watch-next-episode]");
  try {
    await mount();
    await report(480);
    expect(card()?.querySelector("[data-tv-next-play]")).not.toBeNull();
    expect(card()?.textContent).not.toContain("playing in");
    await report(510);
    expect(card()).not.toBeNull();
    expect(useRouter().replace).not.toHaveBeenCalled();
    await report(520);
    expect(card()).toBeNull();
    await report(585);
    expect(card()?.textContent).toContain("Next episode playing in 15 seconds");
  } finally {
    await dispose();
  }
});
