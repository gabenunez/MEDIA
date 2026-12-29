import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WATCH_SKIP_BACK_SECONDS,
  WATCH_SKIP_FORWARD_SECONDS,
  clampAbsoluteSeekSeconds,
  isWatchBackKey,
  isWatchConfirmKey,
  nudgeScrubPreviewPercent,
  resolveNativePlaybackEpochState,
  resolveScrubCommitDecision,
  resolveTvSeekPlan,
  resolveWatchBackAction,
  moveWatchTransportFocus,
  spatialNavShouldHandleWatchArrow,
  watchChromeVerticalArrowIntent,
  watchMediaKeyIntent,
  watchScrubKeyIntent,
  watchScrubNudgeStepPercent,
  watchSkipDeltaSeconds,
  accumulateWatchSkipFeedback,
  isWatchRemoteSkipArrowKey,
  WATCH_NATIVE_HLS_PAUSE_RESTART_MS,
} from "./tv-watch-player";

const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

describe("native playback epoch guard", () => {
  it("rejects late snapshots from the outgoing player while awaiting a replacement", () => {
    expect(resolveNativePlaybackEpochState({
      incomingEpoch: 4,
      currentEpoch: 4,
      awaitingFreshEpoch: true,
    })).toEqual({ accept: false, currentEpoch: 4, awaitingFreshEpoch: true });
  });

  it("accepts the replacement epoch and then rejects older out-of-order snapshots", () => {
    expect(resolveNativePlaybackEpochState({
      incomingEpoch: 5,
      currentEpoch: 4,
      awaitingFreshEpoch: true,
    })).toEqual({ accept: true, currentEpoch: 5, awaitingFreshEpoch: false });
    expect(resolveNativePlaybackEpochState({
      incomingEpoch: 4,
      currentEpoch: 5,
      awaitingFreshEpoch: false,
    })).toEqual({ accept: false, currentEpoch: 5, awaitingFreshEpoch: false });
  });

  it("keeps accepting older APK states that do not report an epoch", () => {
    expect(resolveNativePlaybackEpochState({
      incomingEpoch: undefined,
      currentEpoch: 5,
      awaitingFreshEpoch: true,
    })).toEqual({ accept: true, currentEpoch: 5, awaitingFreshEpoch: false });
  });
});

describe("watch skip amounts", () => {
  it("skips 10s back and 30s forward", () => {
    expect(watchSkipDeltaSeconds("skip-back")).toBe(-WATCH_SKIP_BACK_SECONDS);
    expect(watchSkipDeltaSeconds("skip-forward")).toBe(WATCH_SKIP_FORWARD_SECONDS);
    expect(WATCH_SKIP_BACK_SECONDS).toBe(10);
    expect(WATCH_SKIP_FORWARD_SECONDS).toBe(30);
  });

  it("shows feedback only for D-pad left/right", () => {
    expect(isWatchRemoteSkipArrowKey("ArrowLeft")).toBe(true);
    expect(isWatchRemoteSkipArrowKey("ArrowRight")).toBe(true);
    expect(isWatchRemoteSkipArrowKey("MediaRewind")).toBe(false);
    expect(isWatchRemoteSkipArrowKey("MediaFastForward")).toBe(false);
  });

  it("accumulates repeated skips in the same direction", () => {
    const first = accumulateWatchSkipFeedback(null, -10);
    expect(first).toEqual({ direction: "back", seconds: 10 });
    expect(accumulateWatchSkipFeedback(first, -5)).toEqual({
      direction: "back",
      seconds: 15,
    });
    expect(accumulateWatchSkipFeedback(first, 30)).toEqual({
      direction: "forward",
      seconds: 30,
    });
  });
});

describe("native HLS pause recovery", () => {
  it("does not rebuild the stream during a normal several-minute pause", () => {
    expect(WATCH_NATIVE_HLS_PAUSE_RESTART_MS).toBe(8 * 60 * 1000);
    expect(WATCH_NATIVE_HLS_PAUSE_RESTART_MS).toBeGreaterThan(45_000);
  });
});

describe("watch key classifiers", () => {
  it("treats remote Back variants as back keys", () => {
    expect(isWatchBackKey("Escape")).toBe(true);
    expect(isWatchBackKey("Backspace")).toBe(true);
    expect(isWatchBackKey("GoBack")).toBe(true);
    expect(isWatchBackKey("ArrowLeft")).toBe(false);
  });

  it("treats Enter and Select as confirm", () => {
    expect(isWatchConfirmKey("Enter")).toBe(true);
    expect(isWatchConfirmKey("NumpadEnter")).toBe(true);
    expect(isWatchConfirmKey("Select")).toBe(true);
    expect(isWatchConfirmKey("ArrowDown")).toBe(false);
  });

  it("maps media transport keys", () => {
    expect(watchMediaKeyIntent("MediaPlay")).toBe("play");
    expect(watchMediaKeyIntent("MediaPause")).toBe("pause");
    expect(watchMediaKeyIntent("MediaPlayPause")).toBe("toggle");
    expect(watchMediaKeyIntent("Enter")).toBeNull();
  });
});

describe("resolveWatchBackAction", () => {
  const idle = {
    countdown: false,
    subtitleSearchOpen: false,
    subtitleAppearanceOpen: false,
    panelOpen: false,
    controlsVisible: false,
  };

  it("peels one layer per Back press", () => {
    expect(resolveWatchBackAction({ ...idle, countdown: true })).toBe(
      "cancel-countdown",
    );
    expect(resolveWatchBackAction({ ...idle, subtitleSearchOpen: true })).toBe(
      "search-to-menu",
    );
    expect(resolveWatchBackAction({ ...idle, subtitleAppearanceOpen: true })).toBe(
      "close-panel",
    );
    expect(resolveWatchBackAction({ ...idle, panelOpen: true })).toBe("close-panel");
    expect(resolveWatchBackAction({ ...idle, controlsVisible: true })).toBe(
      "hide-chrome",
    );
    expect(resolveWatchBackAction(idle)).toBe("exit-watch");
  });

  it("prefers countdown over open menus", () => {
    expect(
      resolveWatchBackAction({
        countdown: true,
        subtitleSearchOpen: true,
        subtitleAppearanceOpen: true,
        panelOpen: true,
        controlsVisible: true,
      }),
    ).toBe("cancel-countdown");
  });
});

describe("watchScrubKeyIntent", () => {
  it("commits on OK and nudges on horizontal keys", () => {
    expect(watchScrubKeyIntent("Enter")).toBe("commit");
    expect(watchScrubKeyIntent("Select")).toBe("commit");
    expect(watchScrubKeyIntent("ArrowLeft")).toBe("nudge-back");
    expect(watchScrubKeyIntent("MediaRewind")).toBe("nudge-back");
    expect(watchScrubKeyIntent("ArrowRight")).toBe("nudge-forward");
    expect(watchScrubKeyIntent("MediaFastForward")).toBe("nudge-forward");
    expect(watchScrubKeyIntent("ArrowUp")).toBeNull();
    expect(watchScrubKeyIntent("Escape")).toBeNull();
    expect(watchScrubKeyIntent("Backspace")).toBeNull();
    expect(watchScrubKeyIntent("GoBack")).toBeNull();
  });

  it("nudges 10 seconds as a percent of a long title", () => {
    expect(watchScrubNudgeStepPercent(7200)).toBeCloseTo((10 / 7200) * 100);
    expect(watchScrubNudgeStepPercent(0)).toBe(2);
    expect(
      nudgeScrubPreviewPercent({
        currentPreview: 50,
        displayedProgress: 50,
        direction: "forward",
        totalDurationSeconds: 7200,
      }),
    ).toBeCloseTo(50 + (10 / 7200) * 100);
    expect(
      nudgeScrubPreviewPercent({
        currentPreview: null,
        displayedProgress: 0.05,
        direction: "back",
        totalDurationSeconds: 7200,
      }),
    ).toBe(0);
  });
});

describe("resolveScrubCommitDecision", () => {
  it("commits a 10s D-pad nudge on a long title", () => {
    const totalDurationSeconds = 7200;
    const livePercent = 50;
    const step = watchScrubNudgeStepPercent(totalDurationSeconds);
    expect(
      resolveScrubCommitDecision({
        previewPercent: livePercent + step,
        livePercent,
        totalDurationSeconds,
      }),
    ).toBe("commit");
  });

  it("discards OK when the preview never left the live playhead", () => {
    expect(
      resolveScrubCommitDecision({
        previewPercent: 40,
        livePercent: 40,
        totalDurationSeconds: 7200,
      }),
    ).toBe("discard");
  });

  it("is a no-op without a preview or duration", () => {
    expect(
      resolveScrubCommitDecision({
        previewPercent: null,
        livePercent: 40,
        totalDurationSeconds: 7200,
      }),
    ).toBe("noop");
    expect(
      resolveScrubCommitDecision({
        previewPercent: 50,
        livePercent: 40,
        totalDurationSeconds: 0,
      }),
    ).toBe("noop");
  });
});

describe("watchChromeVerticalArrowIntent", () => {
  it("moves Down from the scrubber to Play", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowDown",
        controlsVisible: true,
        focusOnScrub: true,
        focusOnTransport: false,
      }),
    ).toBe("focus-play");
  });

  it("moves Up from the transport row to the scrubber", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowUp",
        controlsVisible: true,
        focusOnScrub: false,
        focusOnTransport: true,
      }),
    ).toBe("focus-scrub");
  });

  it("consumes Up on the scrubber instead of leaking to catalog focus", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowUp",
        controlsVisible: true,
        focusOnScrub: true,
        focusOnTransport: false,
      }),
    ).toBe("consume");
  });

  it("moves Up from the scrubber to a visible skip action", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowUp",
        controlsVisible: true,
        focusOnScrub: true,
        focusOnTransport: false,
        skipPromptVisible: true,
      }),
    ).toBe("focus-skip");
  });

  it("moves Down from a skip action back to the scrubber", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowDown",
        controlsVisible: true,
        focusOnScrub: false,
        focusOnTransport: false,
        focusOnSkip: true,
        skipPromptVisible: true,
      }),
    ).toBe("focus-scrub");
  });

  it("reveals and focuses Play on Down when chrome is hidden", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowDown",
        controlsVisible: false,
        focusOnScrub: false,
        focusOnTransport: false,
      }),
    ).toBe("reveal-and-focus-play");
  });

  it("reveals and focuses Play on Up when chrome is hidden", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowUp",
        controlsVisible: false,
        focusOnScrub: false,
        focusOnTransport: false,
      }),
    ).toBe("reveal-and-focus-play");
  });

  it("reveals on Up when chrome is visible but focus is outside the bar", () => {
    expect(
      watchChromeVerticalArrowIntent({
        key: "ArrowUp",
        controlsVisible: true,
        focusOnScrub: false,
        focusOnTransport: false,
      }),
    ).toBe("reveal-and-focus-play");
  });
});

describe("spatialNavShouldHandleWatchArrow", () => {
  it("does not use catalog geometry for the transport bar", () => {
    expect(
      spatialNavShouldHandleWatchArrow({
        watchPlayerActive: true,
        focusOnScrub: false,
        inWatchMenu: false,
        inWatchControls: true,
        key: "ArrowRight",
      }),
    ).toBe(false);
  });

  it("defers scrub and chrome arrows to watch-view", () => {
    expect(
      spatialNavShouldHandleWatchArrow({
        watchPlayerActive: true,
        focusOnScrub: true,
        inWatchMenu: false,
        inWatchControls: true,
        key: "ArrowLeft",
      }),
    ).toBe(false);
    expect(
      spatialNavShouldHandleWatchArrow({
        watchPlayerActive: true,
        focusOnScrub: false,
        inWatchMenu: false,
        inWatchControls: true,
        key: "ArrowUp",
      }),
    ).toBe(false);
  });

  it("lets menus use normal spatial nav", () => {
    expect(
      spatialNavShouldHandleWatchArrow({
        watchPlayerActive: true,
        focusOnScrub: false,
        inWatchMenu: true,
        inWatchControls: false,
        key: "ArrowDown",
      }),
    ).toBe(true);
  });
});

describe("moveWatchTransportFocus", () => {
  function items(ids: string[]): HTMLElement[] {
    return ids.map((id) => {
      const el = document.createElement("button");
      el.id = id;
      return el;
    });
  }

  it("moves left and right between transport buttons and stops at the ends", () => {
    const row = items(["a", "b", "c"]);
    expect(moveWatchTransportFocus(row, row[1]!, "right")).toBe(row[2]);
    expect(moveWatchTransportFocus(row, row[2]!, "right")).toBe(row[2]);
    expect(moveWatchTransportFocus(row, row[0]!, "left")).toBe(row[0]);
    expect(moveWatchTransportFocus(row, null, "right")).toBe(row[0]);
    expect(moveWatchTransportFocus(row, null, "left")).toBe(row[2]);
  });
});

describe("resolveTvSeekPlan", () => {
  it("no-ops when duration is unknown", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 120,
        totalDurationSeconds: 0,
        usesNativePlayer: true,
        usingHls: false,
        hlsStartOffset: 0,
      }),
    ).toEqual({ kind: "noop-no-duration" });
  });

  it("clamps native direct play to the title length", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 9999,
        totalDurationSeconds: 3600,
        usesNativePlayer: true,
        usingHls: false,
        hlsStartOffset: 0,
      }),
    ).toEqual({ kind: "native-direct", absoluteSeconds: 3600 });
    expect(clampAbsoluteSeekSeconds(-10, 3600)).toBe(0);
  });

  it("seeks native HLS in-session after the session offset", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 1500,
        totalDurationSeconds: 7200,
        usesNativePlayer: true,
        usingHls: true,
        hlsStartOffset: 1200,
      }),
    ).toEqual({
      kind: "native-hls-relative",
      absoluteSeconds: 1500,
      relativeSeconds: 300,
    });
  });

  it("restarts native HLS when the scrub is far past the buffer", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 5532,
        totalDurationSeconds: 5777,
        usesNativePlayer: true,
        usingHls: true,
        hlsStartOffset: 0,
        bufferedEndRelative: 114,
      }),
    ).toEqual({ kind: "native-hls-restart", absoluteSeconds: 5532 });
  });

  it("restarts native HLS when rewinding before the session offset", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 0,
        totalDurationSeconds: 7200,
        usesNativePlayer: true,
        usingHls: true,
        hlsStartOffset: 1200,
      }),
    ).toEqual({ kind: "native-hls-restart", absoluteSeconds: 0 });
  });

  it("restarts web HLS when the video is not ready yet", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 1220,
        totalDurationSeconds: 7200,
        usesNativePlayer: false,
        usingHls: true,
        hlsStartOffset: 1200,
        seekableEndRelative: 40,
        videoReadyState: 0,
        hasWebVideo: true,
      }),
    ).toEqual({ kind: "web-hls-restart", absoluteSeconds: 1220 });
  });

  it("seeks web HLS in-session once MSE is ready", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 1220,
        totalDurationSeconds: 7200,
        usesNativePlayer: false,
        usingHls: true,
        hlsStartOffset: 1200,
        seekableEndRelative: 40,
        videoReadyState: 2,
        hasWebVideo: true,
      }),
    ).toEqual({
      kind: "web-hls-relative",
      absoluteSeconds: 1220,
      relativeSeconds: 20,
    });
  });

  it("assigns web direct play when the video element is present", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 90,
        totalDurationSeconds: 3600,
        usesNativePlayer: false,
        usingHls: false,
        hlsStartOffset: 0,
        hasWebVideo: true,
      }),
    ).toEqual({ kind: "web-direct", absoluteSeconds: 90 });
  });

  it("does not assign a web currentTime write when the video is missing", () => {
    expect(
      resolveTvSeekPlan({
        targetAbsoluteSeconds: 90,
        totalDurationSeconds: 3600,
        usesNativePlayer: false,
        usingHls: false,
        hlsStartOffset: 0,
        hasWebVideo: false,
      }),
    ).toEqual({ kind: "web-missing-video", absoluteSeconds: 90 });
  });
});

describe("TV watch player — wiring (do not revert)", () => {
  const watchView = readFileSync(
    path.join(webRoot, "components/tv/views/watch-view.tsx"),
    "utf8",
  );
  const spatialNav = readFileSync(
    path.join(webRoot, "components/tv/tv-spatial-nav.tsx"),
    "utf8",
  );

  it("watch view uses extracted back, seek, and scrub policy", () => {
    expect(watchView).toContain("resolveWatchBackAction");
    expect(watchView).toContain("resolveTvSeekPlan");
    expect(watchView).toContain("resolveScrubCommitDecision");
    expect(watchView).toContain("discardScrubPreview");
    expect(watchView).toContain("watchScrubKeyIntent");
    expect(watchView).toContain("watchChromeVerticalArrowIntent");
    expect(watchView).toContain("watchSkipDeltaSeconds");
    expect(watchView).toContain("TV_WATCH_REMOTE_KEY_EVENT");
    expect(watchView).toContain("isWatchRemoteSkipArrowKey");
    expect(watchView).toContain("WatchSkipFeedbackBadge");
    expect(watchView).toContain("revealControls: false");
    expect(watchView).toContain("moveWatchTransportFocus");
    expect(watchView).toContain("getWatchTransportFocusItems");
    expect(watchView).toContain("getWatchPlayerFocusedItem");
    expect(watchView).toContain("isWatchTextInputKeyTarget");
    expect(watchView).toContain("e.defaultPrevented");
  });

  it("spatial nav uses the extracted watch-arrow guard", () => {
    expect(spatialNav).toContain("spatialNavShouldHandleWatchArrow");
    expect(spatialNav).toContain("resolveWatchMenuDpadTarget");
    const moveVertical = spatialNav.slice(spatialNav.indexOf("function moveVertical"));
    const nestedRowMove = moveVertical.indexOf("if (watchMenu && moveInVerticalRow");
    const immediateVertical = moveVertical.indexOf(
      'activeRow.hasAttribute("data-tv-vertical")',
    );
    expect(nestedRowMove).toBeGreaterThan(-1);
    expect(nestedRowMove).toBeLessThan(immediateVertical);
  });

  it("never auto-downgrades native UHD or switches original playback to HLS", () => {
    const failurePath = watchView.slice(
      watchView.indexOf("const failThroughNativePlayback"),
      watchView.indexOf("const failThroughNativePlaybackRef"),
    );
    expect(failurePath).not.toContain("changeQuality");
    expect(failurePath).not.toContain("setQuality");
    expect(failurePath).not.toContain("1080p");
    expect(failurePath).not.toContain("setForceRemux");
    expect(failurePath).not.toContain("nativeRemuxFallbackRef");
    expect(failurePath).not.toContain("requestStreamRestartAt");
    expect(failurePath).toContain("Playback stopped on the original stream");
  });
});

describe("TV native player unbind on exit", () => {
  const nativePlayer = readFileSync(
    path.join(
      webRoot,
      "../android-tv/app/src/main/java/com/media/app/NativePlayerManager.kt",
    ),
    "utf8",
  );
  const mainActivity = readFileSync(
    path.join(webRoot, "../android-tv/app/src/main/java/com/media/app/MainActivity.kt"),
    "utf8",
  );
  const tvShell = readFileSync(
    path.join(webRoot, "components/tv/tv-shell.tsx"),
    "utf8",
  );
  const watchView = readFileSync(
    path.join(webRoot, "components/tv/views/watch-view.tsx"),
    "utf8",
  );

  it("keeps the previous episode hidden until the next item renders a frame", () => {
    const play = nativePlayer.slice(
      nativePlayer.indexOf("private fun playImmediate"),
      nativePlayer.indexOf("private fun beginQualityHandoff"),
    );
    const release = nativePlayer.slice(nativePlayer.indexOf("private fun releasePlayer()"));
    expect(play).not.toContain("playerView.alpha = 0f");
    expect(play.indexOf("playerView.alpha = 1f")).toBeLessThan(
      play.indexOf("playerView.visibility = View.VISIBLE"),
    );
    expect(play).toContain("onRenderedFirstFrame");
    expect(play).not.toContain("blankVideoSurface()");
    expect(play).not.toContain("lockCanvas()");
    expect(release).not.toContain("lockCanvas()");
    expect(release).toContain("videoSurfaceView?.visibility = View.GONE");
    expect(watchView).toContain("streamInfo.id !== fileId");
    expect(watchView).toContain("posterPathForWatchItem");
    expect(watchView).toContain("stopNativePlayback()");
    expect(watchView).not.toContain("!playbackHasBegun || activeVideoSlot");
    const spatialNav = readFileSync(
      path.join(webRoot, "components/tv/tv-spatial-nav.tsx"),
      "utf8",
    );
    const watchActive = spatialNav.slice(
      spatialNav.indexOf("function isWatchPlayerActive"),
      spatialNav.indexOf("export function TvSpatialNav"),
    );
    expect(watchActive).not.toContain("data-native-video");
    expect(watchActive).toContain("data-tv-watch-active");
  });

  it("clears the current title from ExoPlayer instead of leaving it on PlayerView", () => {
    const release = nativePlayer.slice(nativePlayer.indexOf("private fun releasePlayer()"));
    expect(release).toContain("clearVideoSurface()");
    expect(release).toContain("clearMediaItems()");
    expect(release).toContain("setKeepContentOnPlayerReset(false)");
    expect(release).toContain("playerView.player = null");
  });

  it("stops native playback before WebView goBack so the last title is not still bound", () => {
    const back = mainActivity.slice(
      mainActivity.indexOf("private fun performDefaultBackNavigation()"),
      mainActivity.indexOf("private fun setNativeVideoOverlayActive"),
    );
    expect(back.indexOf("stopNativeVideoPlayback()")).toBeGreaterThan(-1);
    expect(back.indexOf("stopNativeVideoPlayback()")).toBeLessThan(back.indexOf("webView.goBack()"));
  });

  it("unbinds native playback as soon as watch is left, not on the next frame", () => {
    expect(tvShell).toContain("stopNativePlayback()");
    expect(tvShell).not.toContain(
      "requestAnimationFrame(() => stopNativePlayback())",
    );
    expect(watchView).toContain('video.removeAttribute("src")');
  });

  it("starts catalog Back in JS during evaluateJavascript", () => {
    expect(mainActivity).toContain("__mediaHandleBack");
    expect(tvShell).toContain("installTvRemoteBackBridge");
    expect(tvShell).toContain("router.prefetch(routes.home())");
    expect(tvShell).not.toContain("if (homeActive || onWatch) return");
  });

  it("prefetches the post-watch page so Back is not an empty layout", () => {
    expect(watchView).toContain("prefetchWatchExitTarget(router, backHref, mediaId)");
    const desktopWatch = readFileSync(
      path.join(webRoot, "app/watch/client.tsx"),
      "utf8",
    );
    expect(desktopWatch).toContain("prefetchWatchExitTarget(router, backHref, mediaId)");
    const exit = watchView.slice(watchView.indexOf("const exitWatch"));
    expect(exit.indexOf("router.replace(backHref)")).toBeGreaterThan(-1);
    expect(exit.indexOf("router.replace(backHref)")).toBeLessThan(
      exit.indexOf("api.stopStream"),
    );
    expect(existsSync(path.join(webRoot, "app/media/[id]/loading.tsx"))).toBe(true);
    expect(existsSync(path.join(webRoot, "app/loading.tsx"))).toBe(true);
    const routeLoading = readFileSync(path.join(webRoot, "lib/route-loading.tsx"), "utf8");
    expect(routeLoading).toContain("export function MediaLoadingSkeleton");
    expect(routeLoading).toContain('className="min-h-[80vh] bg-background"');
    const mediaSkeleton = routeLoading.slice(routeLoading.indexOf("export function MediaLoadingSkeleton"));
    expect(routeLoading).toContain("export function TvMediaPageSkeleton");
    expect(routeLoading).toContain("function MovieMediaLoadingVisual");
    expect(routeLoading).toContain("function SeriesMediaLoadingVisual");
    expect(routeLoading).toContain("tv-media-cinema");
    expect(routeLoading).toContain("tv-media-split");
    expect(routeLoading).toContain("tv-episode-still");
    expect(mediaSkeleton).toContain("TvMediaPageSkeleton");
    expect(mediaSkeleton).not.toContain("Loader2");
    expect(mediaSkeleton).toContain("data-tv-only");
    const mediaView = readFileSync(
      path.join(webRoot, "components/tv/views/media-view.tsx"),
      "utf8",
    );
    expect(mediaView).toContain("<TvMediaPageSkeleton");
    expect(mediaView).not.toContain("animate-spin");
    expect(mediaSkeleton).toContain("data-web-only");
    expect(mediaSkeleton).toContain("markTvBootContentReady()");
    // TV soft-nav (watch → media/home) must not flash a bordered Loading chip.
    expect(routeLoading).not.toMatch(/>\s*Loading\.\.\.\s*</);
    expect(routeLoading).not.toContain("rounded-2xl border border-white/10 bg-card");
  });

  it("keeps the current quality playing until the next quality can take over", () => {
    expect(watchView).toContain("handoff: qualityHandoff");
    expect(watchView).toContain("if (qualityHandoffRef.current) return");
    expect(watchView).toContain("attachQualityHandoffPoller");
    expect(nativePlayer).toContain("beginQualityHandoff");
    expect(nativePlayer).toContain('put("playbackEpoch", playbackEpoch)');
    expect(nativePlayer).toContain("setKeepContentOnPlayerReset(true)");
  });

  it("sizes ExoPlayer buffers from device memory headroom for all videos", () => {
    expect(nativePlayer).toContain("DeviceBufferBudget.resolve");
    expect(nativePlayer).toContain("resolveDeviceBufferProfile");
    expect(nativePlayer).toContain("activeTransferStallAheadMs");
    expect(nativePlayer).toContain("createLoadControl");
    expect(watchView).toContain("sourceHeight:");
    expect(nativePlayer).not.toContain("PROGRESSIVE_MIN_BUFFER_MS =");
    expect(nativePlayer).not.toContain("UHD_PROGRESSIVE_MIN_BUFFER_MS =");
    const manifest = readFileSync(
      path.join(webRoot, "../android-tv/app/src/main/AndroidManifest.xml"),
      "utf8",
    );
    expect(manifest).toContain('android:largeHeap="true"');
  });

  it("shows the poster backdrop while native TV playback is still loading", () => {
    expect(watchView).toContain("PlaybackPosterBackdrop");
    expect(watchView).toContain(
      "const showPosterBackdrop = !playbackHasBegun && !error;",
    );
    expect(watchView).not.toContain(
      "!playbackHasBegun && !error && !usesNativePlayer",
    );
    expect(watchView).toContain("transparentBackground={usesNativePlayer}");
  });
});
