import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WATCH_CONTROLS_IDLE_MS,
  shouldScheduleWatchChromeHide,
  watchMenuOpen,
  nextFallbackQuality,
  resolveFallbackQuality,
  subtitleTrackCode,
  subtitleTrackDetail,
  embeddedBitmapSubtitleOrdinal,
  resolveBitmapSubtitleRoute,
  subtitleTrackTitle,
} from "./watch-helpers.js";

const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

describe("nextFallbackQuality", () => {
  it("steps down through the fallback order", () => {
    const available = ["original", "1080p", "720p", "480p"] as const;
    expect(nextFallbackQuality("original", [...available])).toBe("1080p");
    expect(nextFallbackQuality("1080p", [...available])).toBe("720p");
    expect(nextFallbackQuality("480p", [...available])).toBeNull();
  });

  it("skips tiers that are not available", () => {
    expect(
      nextFallbackQuality("original", ["original", "720p", "480p"]),
    ).toBe("720p");
  });
});

describe("resolveFallbackQuality", () => {
  const widescreen1080 = ["original", "480p", "720p", "1080p"] as const;

  it("steps from remux failure to source-matched transcode tier", () => {
    expect(
      resolveFallbackQuality(
        "original",
        [...widescreen1080],
        "remux",
        800,
        1920,
      ),
    ).toBe("1080p");
  });

  it("does not jump to 2160p after remux failure on 1080p sources", () => {
    const with4k = ["original", "480p", "720p", "1080p", "2160p"] as const;
    expect(
      resolveFallbackQuality(
        "original",
        [...with4k],
        "remux",
        800,
        1920,
      ),
    ).toBe("1080p");
  });

  it("skips duplicate 2160p when already transcoding at 2160p", () => {
    const with4k = ["original", "1080p", "720p", "480p", "2160p"] as const;
    expect(
      resolveFallbackQuality("original", [...with4k], "2160p", 2160, 3840),
    ).toBe("1080p");
  });
});

describe("watch chrome idle", () => {
  it("fades after 3 seconds of no movement", () => {
    expect(WATCH_CONTROLS_IDLE_MS).toBe(3_000);
  });

  it("treats subtitle and quality menus as open panels", () => {
    expect(watchMenuOpen({ audioMenuOpen: true })).toBe(true);
    expect(watchMenuOpen({ subtitleMenuOpen: true })).toBe(true);
    expect(watchMenuOpen({ qualityMenuOpen: true })).toBe(true);
    expect(watchMenuOpen({ volumeMenuOpen: true })).toBe(true);
    expect(watchMenuOpen({ detailsOpen: true })).toBe(true);
    expect(watchMenuOpen({ subtitleAppearanceOpen: true })).toBe(true);
    expect(watchMenuOpen({ subtitleSearchOpen: true })).toBe(true);
    expect(watchMenuOpen({})).toBe(false);
  });

  it("does not schedule a hide while a submenu is open or paused", () => {
    expect(
      shouldScheduleWatchChromeHide({
        autoHideRequested: true,
        playing: true,
        panelOpen: true,
      }),
    ).toBe(false);
    expect(
      shouldScheduleWatchChromeHide({
        autoHideRequested: true,
        playing: false,
        panelOpen: false,
      }),
    ).toBe(false);
    expect(
      shouldScheduleWatchChromeHide({
        autoHideRequested: true,
        playing: true,
        panelOpen: false,
      }),
    ).toBe(true);
  });

  it("desktop player uses the idle policy and does not close menus on hide", () => {
    const desktopWatch = readFileSync(
      path.join(webRoot, "app/watch/client.tsx"),
      "utf8",
    );
    expect(desktopWatch).toContain("WATCH_CONTROLS_IDLE_MS");
    expect(desktopWatch).toContain("watchMenuOpen");
    expect(desktopWatch).toContain("shouldScheduleWatchChromeHide");
    const reveal = desktopWatch.slice(
      desktopWatch.indexOf("const revealControls"),
      desktopWatch.indexOf("const setVolumeLevel"),
    );
    expect(reveal).not.toContain("setSubtitleMenuOpen(false)");
    expect(reveal).not.toContain("setQualityMenuOpen(false)");
    expect(reveal).not.toContain("}, 3000)");
  });

  it("TV player uses the same idle policy and does not close menus on hide", () => {
    const watchView = readFileSync(
      path.join(webRoot, "components/tv/views/watch-view.tsx"),
      "utf8",
    );
    expect(watchView).toContain("WATCH_CONTROLS_IDLE_MS");
    expect(watchView).toContain("shouldScheduleWatchChromeHide");
    expect(watchView).toContain("scheduleWatchChromeHide");
    expect(watchView).toContain("hideWatchChrome");
    const reveal = watchView.slice(
      watchView.indexOf("const revealControls"),
      watchView.indexOf("const applyNativePlaybackOverlayAlpha"),
    );
    expect(reveal).not.toContain("setSubtitleMenuOpen(false)");
    expect(reveal).not.toContain("setQualityMenuOpen(false)");
  });
});

describe("subtitle row labels", () => {
  it("gives the drawer a compact code, title, and detail", () => {
    const sub = { id: 1, language: "French", label: "Français", source: "opensubtitles" as const };
    expect(subtitleTrackCode(sub)).toBe("FR");
    expect(subtitleTrackTitle(sub)).toBe("French");
    expect(subtitleTrackDetail(sub)).toBe("Français");
  });

  it("uses a readable fallback for untagged embedded subtitles", () => {
    const sub = { id: 2, language: "", source: "embedded" as const };
    expect(subtitleTrackCode(sub)).toBe("CC");
    expect(subtitleTrackTitle(sub)).toBe("Subtitle");
    expect(subtitleTrackDetail(sub)).toBe("Embedded");
  });
});

describe("embeddedBitmapSubtitleOrdinal", () => {
  const tracks = [
    { id: 1, language: "English", source: "embedded" as const, kind: "bitmap" as const, streamIndex: 4 },
    { id: 2, language: "English", source: "embedded" as const, kind: "text" as const },
    { id: 3, language: "French", source: "embedded" as const, kind: "bitmap" as const, streamIndex: 6 },
    { id: 4, language: "Commentary", source: "embedded" as const, kind: "bitmap" as const, streamIndex: 19 },
    { id: 5, language: "English", source: "external" as const, kind: "bitmap" as const, streamIndex: 22 },
  ];

  it("maps embedded bitmap tracks to their native track ordinal in stream order", () => {
    expect(embeddedBitmapSubtitleOrdinal(1, tracks)).toBe(0);
    expect(embeddedBitmapSubtitleOrdinal(3, tracks)).toBe(1);
    expect(embeddedBitmapSubtitleOrdinal(4, tracks)).toBe(2);
  });

  it("uses burn-in only for external bitmaps, text, or no selection", () => {
    expect(embeddedBitmapSubtitleOrdinal(2, tracks)).toBeNull();
    expect(embeddedBitmapSubtitleOrdinal(5, tracks)).toBeNull();
    expect(embeddedBitmapSubtitleOrdinal(null, tracks)).toBeNull();
  });
});

describe("resolveBitmapSubtitleRoute", () => {
  const tracks = [
    { id: 10, language: "English", source: "embedded" as const, kind: "bitmap" as const, streamIndex: 4 },
    { id: 11, language: "English", source: "embedded" as const, kind: "bitmap" as const, streamIndex: 19 },
    { id: 12, language: "English", source: "external" as const, kind: "bitmap" as const },
    { id: 13, language: "English", source: "embedded" as const, kind: "text" as const, streamIndex: 3 },
  ];

  it("keeps supported embedded bitmap subtitles on native Direct Play", () => {
    expect(resolveBitmapSubtitleRoute(11, tracks, true)).toEqual({
      embeddedOrdinal: 1,
      burnSubtitleId: null,
    });
  });

  it("uses burn-in for external bitmaps and older TV builds", () => {
    expect(resolveBitmapSubtitleRoute(12, tracks, true)).toEqual({
      embeddedOrdinal: null,
      burnSubtitleId: 12,
    });
    expect(resolveBitmapSubtitleRoute(11, tracks, false)).toEqual({
      embeddedOrdinal: null,
      burnSubtitleId: 11,
    });
    expect(resolveBitmapSubtitleRoute(13, tracks, true)).toEqual({
      embeddedOrdinal: null,
      burnSubtitleId: null,
    });
  });
});
