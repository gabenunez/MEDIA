import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamInfo } from "./api.js";
import {
  writeStoredItemPlaybackQuality,
  writeStoredPlaybackQuality,
} from "./quality-selection-storage.js";
import {
  getPlaybackRestartSeconds,
  getContiguousBufferedAhead,
  getScrubberBufferedRanges,
  scrubberBufferDisplayWidthPercent,
  readAbsoluteScrubberBufferedRanges,
  resolveAbsoluteScrubberBufferedRanges,
  resolveScrubberDurationMs,
  qualityHandoffSeekSeconds,
  canSwapQualityHandoff,
  GROWING_EDGE_PLAYBACK_RATE,
  isSpuriousHlsEnded,
  nextStableAbsoluteSeconds,
  playlistM3u8HasEndList,
  REBUFFER_ESCALATION_WINDOW_MS,
  RECOVERY_FORGIVE_PROGRESS_SECONDS,
  recordMidPlaybackRebuffer,
  resolveGrowingEdgePlaybackRate,
  updateNativeMidBufferWatchdog,
  shouldFailThroughContinuousMidBuffer,
  resolveSeekStallWatchdogAction,
  NATIVE_SEEK_STALL_SUPPRESS_MS,
  resolveRecoveryBudget,
  resolveSpuriousRecovery,
  resolveStallWatchdogAction,
  type SpuriousRecoveryState,
  resolveInitialStreamQuality,
  resolveWatchSessionQuality,
  resolvePlaybackStartSeconds,
  resolvePlaybackStream,
  preferredNativeTvDirectAudioTrack,
  isNativeTvDirectAudioTrack,
  resolveSavedProgressPositionMs,
  nextEpisodeArtworkPaths,
  previewPathForWatchItem,
  posterPathForWatchItem,
  isAbsoluteTimeInBufferedRanges,
  resolveHlsSeekAction,
  resolveNativeHlsSeekAction,
  registerStreamRestartTarget,
  consumeStreamRestartTarget,
  resolveSkipTargetAbsoluteSeconds,
  shouldClearOptimisticSeek,
  shouldCommitScrubPreview,
  getPlaybackAbsoluteSeconds,
  nextEpisodePromptRemaining,
} from "./playback-utils.js";

vi.mock("./android-bridge.js", () => ({
  nativeTvPlayerAvailable: () => false,
  hasJudderyHevcDecoder: () => false,
}));

vi.mock("./tv-mode-detect.js", () => ({
  isTvClient: () => false,
}));

describe("next episode prompt timing", () => {
  it("starts the fifteen-second timer when high-confidence credits begin", () => {
    expect(nextEpisodePromptRemaining({
      absoluteSeconds: 2_400,
      durationSeconds: 2_700,
      creditsStartSeconds: 2_400,
    })).toEqual({ remaining: 15, autoAdvance: false });
    expect(nextEpisodePromptRemaining({
      absoluteSeconds: 2_410,
      durationSeconds: 2_700,
      creditsStartSeconds: 2_400,
    })).toEqual({ remaining: 5, autoAdvance: false });
    expect(nextEpisodePromptRemaining({
      absoluteSeconds: 2_415,
      durationSeconds: 2_700,
      creditsStartSeconds: 2_400,
    })).toEqual({ remaining: 0, autoAdvance: true });
  });

  it("keeps the normal final-fifteen-seconds window without credits markers", () => {
    expect(nextEpisodePromptRemaining({
      absoluteSeconds: 2_680,
      durationSeconds: 2_700,
    })).toEqual({ remaining: null, autoAdvance: false });
    expect(nextEpisodePromptRemaining({
      absoluteSeconds: 2_690,
      durationSeconds: 2_700,
    })).toEqual({ remaining: 10, autoAdvance: false });
  });
});

describe("saved playback progress", () => {
  it("writes the exact duration as soon as playback finishes", () => {
    expect(
      resolveSavedProgressPositionMs({
        completed: true,
        durationMs: 7_200_000,
        liveSeconds: 7_191,
        stableSeconds: 7_190,
      }),
    ).toBe(7_200_000);
  });

  it("keeps the furthest trustworthy position before completion", () => {
    expect(
      resolveSavedProgressPositionMs({
        completed: false,
        durationMs: 7_200_000,
        liveSeconds: 120,
        stableSeconds: 125.25,
      }),
    ).toBe(125_250);
  });
});

function makeStreamInfo(overrides: Partial<StreamInfo> = {}): StreamInfo {
  return {
    id: 1,
    type: "movie",
    mimeType: "video/x-matroska",
    fileSize: 5_000_000_000,
    fileName: "movie.mkv",
    filePath: "/media/movie.mkv",
    isSymlink: false,
    height: 800,
    width: 1920,
    durationMs: 7_200_000,
    videoCodec: "hevc",
    audioCodec: "ac3",
    availableQualities: ["original", "480p", "720p", "1080p"],
    transcodingEnabled: true,
    directPlayAudioSupported: false,
    ...overrides,
  };
}

describe("resolveInitialStreamQuality", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("always starts at original when transcoding is enabled", () => {
    expect(resolveInitialStreamQuality(makeStreamInfo())).toEqual({
      quality: "original",
      error: null,
    });
  });

  it("honors a stored preferred quality when available", () => {
    expect(
      resolveInitialStreamQuality(makeStreamInfo(), {
        preferredQuality: "1080p",
      }),
    ).toEqual({
      quality: "1080p",
      error: null,
    });
  });

  it("falls back to original when preferred quality is unavailable", () => {
    expect(
      resolveInitialStreamQuality(makeStreamInfo(), {
        preferredQuality: "2160p",
      }),
    ).toEqual({
      quality: "original",
      error: null,
    });
  });

  it("falls back to original when transcoding is disabled", () => {
    expect(
      resolveInitialStreamQuality(makeStreamInfo({ transcodingEnabled: false }), {
        preferredQuality: "1080p",
      }),
    ).toEqual({
      quality: "original",
      error: expect.stringMatching(/transcoding/i),
    });
  });

  it("keeps original but surfaces an error when transcoding is disabled", () => {
    const result = resolveInitialStreamQuality(
      makeStreamInfo({ transcodingEnabled: false }),
    );
    expect(result.quality).toBe("original");
    expect(result.error).toMatch(/transcoding/i);
  });

  it("does not auto-downgrade browser-incompatible codecs", () => {
    const result = resolveInitialStreamQuality(
      makeStreamInfo({
        videoCodec: "hevc",
        audioCodec: "ac3",
        transcodingEnabled: true,
      }),
    );
    expect(result).toEqual({ quality: "original", error: null });
  });

  it("keeps high-fps titles on original until the user picks a quality", () => {
    localStorage.clear();
    const highFps = makeStreamInfo({
      fileName: "sports.mp4",
      mimeType: "video/mp4",
      videoCodec: "h264",
      audioCodec: "aac",
      height: 1080,
      width: 1920,
      fps: 59.94,
      transcodingEnabled: true,
    });
    const item = { itemType: "movie", itemId: 42 };

    expect(
      resolveWatchSessionQuality(highFps, item),
    ).toEqual({
      quality: "original",
      error: null,
    });
    writeStoredItemPlaybackQuality(item.itemType, item.itemId, "720p");
    expect(
      resolveWatchSessionQuality(highFps, item),
    ).toEqual({
      quality: "720p",
      error: null,
    });
  });

  it("starts each file on original unless that file has its own quality", () => {
    localStorage.clear();
    writeStoredPlaybackQuality("1080p");
    localStorage.setItem("media:playback-quality:item:movie:7", "720p");
    writeStoredItemPlaybackQuality("movie", 8, "720p");
    const info = makeStreamInfo();

    expect(
      resolveWatchSessionQuality(info, { itemType: "movie", itemId: 7 }),
    ).toEqual({
      quality: "original",
      error: null,
    });
    expect(
      resolveWatchSessionQuality(info, { itemType: "movie", itemId: 8 }),
    ).toEqual({
      quality: "720p",
      error: null,
    });
  });
});

describe("resolvePlaybackStream", () => {
  it("uses HLS remux for browser-safe codecs in MKV containers", () => {
    expect(
      resolvePlaybackStream(
        "original",
        makeStreamInfo({
          fileName: "movie.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "h264",
          audioCodec: "aac",
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: true,
      hlsQuality: "remux",
      audioCompatNotice: null,
    });
  });

  it("surfaces a container compatibility message when remuxing is disabled", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        fileName: "movie.mkv",
        mimeType: "video/x-matroska",
        videoCodec: "h264",
        audioCodec: "aac",
        transcodingEnabled: false,
      }),
    );

    expect(result.usingHls).toBe(false);
    expect(result.audioCompatNotice).toMatch(/container/i);
  });

  it("uses full-resolution 2160p HLS when browser cannot remux HEVC original", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        fileName: "Ready Player One (2018) 2160p.mkv",
        mimeType: "video/x-matroska",
        videoCodec: "hevc",
        audioCodec: "truehd",
        height: 1604,
        width: 3840,
        availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
        transcodingEnabled: true,
        dynamicRange: {
          dolbyVision: false,
          dolbyVisionProfile: null,
          hdr10: true,
          hlg: false,
        },
      }),
    );

    // No HEVC in jsdom → remux rejected → source-matched 2160p transcode.
    expect(result).toEqual({
      usingHls: true,
      hlsQuality: "2160p",
      audioCompatNotice: null,
    });
  });
});

describe("resolvePlaybackStream with browser HEVC", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => false,
      hasJudderyHevcDecoder: () => false,
    }));
    vi.doMock("./tv-mode-detect.js", () => ({
      isTvClient: () => false,
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("remuxes HEVC original (full quality) when the browser can decode HEVC", async () => {
    const canPlayType = vi.fn((type: string) =>
      type.includes("hvc1") || type.includes("hev1") ? "probably" : "",
    );
    vi.stubGlobal("document", {
      createElement: () => ({ canPlayType }),
    });

    const { resolvePlaybackStream: resolveWithHevc } = await import(
      "./playback-utils.js"
    );
    const result = resolveWithHevc(
      "original",
      makeStreamInfo({
        fileName: "Ready Player One (2018) 2160p.mkv",
        mimeType: "video/x-matroska",
        videoCodec: "hevc",
        audioCodec: "truehd",
        height: 1604,
        width: 3840,
        availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
        transcodingEnabled: true,
        dynamicRange: {
          dolbyVision: false,
          dolbyVisionProfile: null,
          hdr10: true,
          hlg: false,
        },
      }),
    );

    expect(result).toEqual({
      usingHls: true,
      hlsQuality: "remux",
      audioCompatNotice: null,
    });
  });
});

describe("preferredNativeTvDirectAudioTrack", () => {
  const tracks = [
    {
      index: 0, streamIndex: 1, language: "eng", codec: "truehd", channels: 8,
      channelLayout: "7.1", isDefault: true,
    },
    {
      index: 1, streamIndex: 2, language: "eng", codec: "ac3", channels: 6,
      channelLayout: "5.1(side)", isDefault: true,
    },
    {
      index: 2, streamIndex: 3, language: "eng", title: "Commentary", codec: "ac3",
      channels: 2, channelLayout: "stereo", isDefault: false,
    },
  ] as const;

  it("selects the compatible 5.1 AC3 track for a TrueHD primary track", () => {
    expect(preferredNativeTvDirectAudioTrack(tracks, 1)?.index).toBe(1);
  });

  it("keeps a primary track that Android TV can decode directly", () => {
    expect(preferredNativeTvDirectAudioTrack([tracks[1], tracks[2]], 2)?.index).toBe(1);
  });

  it("identifies only codecs the native direct-play menu can switch safely", () => {
    expect(isNativeTvDirectAudioTrack(tracks[1])).toBe(true);
    expect(isNativeTvDirectAudioTrack(tracks[2])).toBe(true);
    expect(isNativeTvDirectAudioTrack(tracks[0])).toBe(false);
    expect(isNativeTvDirectAudioTrack({ ...tracks[1], codec: "dts" })).toBe(false);
  });

  it("keeps the primary track when no compatible embedded track exists", () => {
    expect(preferredNativeTvDirectAudioTrack([tracks[0]], 1)?.index).toBe(0);
  });

  it("uses the profile language when a direct-compatible track is available", () => {
    const tracksWithLanguages = [
      {
        index: 0, streamIndex: 1, language: "por", codec: "eac3", channels: 6,
        channelLayout: "5.1(side)", isDefault: true,
      },
      {
        index: 1, streamIndex: 2, language: "eng", codec: "eac3", channels: 6,
        channelLayout: "5.1(side)", isDefault: false,
      },
    ];
    expect(preferredNativeTvDirectAudioTrack(tracksWithLanguages, 1, "en")?.index).toBe(1);
    expect(preferredNativeTvDirectAudioTrack(tracksWithLanguages, 1, "fr")?.index).toBe(0);
  });

  it("does not choose an unsupported profile-language track on Android TV", () => {
    const tracksWithLanguages = [
      tracks[1],
      { ...tracks[0], index: 1, streamIndex: 2, language: "spa", codec: "truehd" },
    ];
    expect(preferredNativeTvDirectAudioTrack(tracksWithLanguages, 2, "es")?.index).toBe(1);
  });

  it("avoids commentary and keeps the primary language when choosing a fallback", () => {
    const tracksWithLanguages = [
      tracks[0],
      { ...tracks[2], index: 1, streamIndex: 2, title: "Director commentary", isDefault: false },
      { ...tracks[2], index: 2, streamIndex: 3, title: "Spanish", language: "spa", isDefault: true },
    ];
    const english = preferredNativeTvDirectAudioTrack(tracksWithLanguages, 1);
    expect(english?.index).toBe(2);
    expect(english?.language).toBe("spa");
    expect(english?.title).toBe("Spanish");
  });
});

describe("resolvePlaybackStream with native TV player", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("prefers direct play for SD/HD MKV on native ExoPlayer", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => false,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    // Do not default these to HLS remux — that caused mid-play underruns on TV.
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "The Ant Bully (2006) 720p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "h264",
          audioCodec: "ac3",
          height: 720,
          width: 1280,
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("keeps original as direct play on native TV even for high frame-rate sources", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => false,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "sports.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "h264",
          audioCodec: "ac3",
          height: 1080,
          width: 1920,
          fps: 59.94,
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("remuxes SD/HD MKV on native ExoPlayer only when forceRemux is set", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => false,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "The Ant Bully (2006) 720p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "h264",
          audioCodec: "ac3",
          height: 720,
          width: 1280,
          transcodingEnabled: true,
        }),
        { forceRemux: true },
      ),
    ).toEqual({
      usingHls: true,
      hlsQuality: "remux",
      audioCompatNotice: null,
    });
  });

  it("keeps 4K MKV on direct play for native ExoPlayer", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => false,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "movie.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec: "ac3",
          height: 2160,
          width: 3840,
          availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("keeps Dolby Vision MKV on direct play even when SD/HD", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => false,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "movie.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec: "eac3",
          height: 1080,
          width: 1920,
          dynamicRange: {
            dolbyVision: true,
            dolbyVisionProfile: 5,
            hdr10: false,
            hlg: false,
          },
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it.each([
    { audioCodec: "ac3", forceRemux: false },
    { audioCodec: "opus", forceRemux: false },
    { audioCodec: "flac", forceRemux: false },
    { audioCodec: null, forceRemux: false },
    { audioCodec: "aac", forceRemux: true },
  ])("transcodes HD HEVC on affected TVs (audio=$audioCodec, recovery=$forceRemux)", async ({ audioCodec, forceRemux }) => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => true,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    // The House case on the Hisense/MStar panel: direct & remux HEVC judder
    // (~62ms/418ms flip gaps); only H.264 transcode paces cleanly (~41ms).
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "House.S01E01.1080p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec,
          height: 1080,
          width: 1920,
          availableQualities: ["original", "480p", "720p", "1080p"],
          transcodingEnabled: true,
        }),
        { forceRemux },
      ).hlsQuality,
    ).toBe("1080p");
  });

  it("keeps HEVC on direct play when the HEVC decoder is reliable", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => false,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "House.S01E01.1080p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec: "ac3",
          height: 1080,
          width: 1920,
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("keeps H.264 on direct play even on a juddery-HEVC device", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => true,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    // The quirk is HEVC-specific; H.264 decodes fine, so keep zero-CPU direct play.
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "movie.1080p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "h264",
          audioCodec: "ac3",
          height: 1080,
          width: 1920,
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("keeps HEVC direct on a juddery device when transcoding is disabled", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => true,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    // Can't transcode without the pipeline — direct play is the only option.
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "House.S01E01.1080p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec: "ac3",
          height: 1080,
          width: 1920,
          transcodingEnabled: false,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("keeps 4K HEVC on direct play even on a juddery device (no 2160p transcode)", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => true,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    // A full 4K re-encode is far too costly and would downscale — 4K HEVC must
    // keep direct play at source resolution regardless of the decoder quirk.
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "movie.2160p.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec: "ac3",
          height: 2160,
          width: 3840,
          availableQualities: ["original", "480p", "720p", "1080p", "2160p"],
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });

  it("keeps Dolby Vision HEVC direct even on a juddery device", async () => {
    vi.doMock("./android-bridge.js", () => ({
      nativeTvPlayerAvailable: () => true,
      hasJudderyHevcDecoder: () => true,
    }));
    const { resolvePlaybackStream: resolveNative } = await import("./playback-utils.js");
    // Transcoding would strip the DV layer — never do it.
    expect(
      resolveNative(
        "original",
        makeStreamInfo({
          fileName: "movie.mkv",
          mimeType: "video/x-matroska",
          videoCodec: "hevc",
          audioCodec: "eac3",
          height: 1080,
          width: 1920,
          dynamicRange: {
            dolbyVision: true,
            dolbyVisionProfile: 5,
            hdr10: false,
            hlg: false,
          },
          transcodingEnabled: true,
        }),
      ),
    ).toEqual({
      usingHls: false,
      audioCompatNotice: null,
    });
  });
});

describe("isSpuriousHlsEnded", () => {
  it("detects premature ended events during ongoing transcodes", () => {
    expect(
      isSpuriousHlsEnded({
        usingHls: true,
        relativeSeconds: 24,
        hlsStartOffset: 1200,
        sourceDurationSeconds: 7200,
      }),
    ).toBe(true);
  });

  it("allows ended near the real file end", () => {
    expect(
      isSpuriousHlsEnded({
        usingHls: true,
        relativeSeconds: 5998,
        hlsStartOffset: 1200,
        sourceDurationSeconds: 7200,
      }),
    ).toBe(false);
  });

  it("uses playlist duration when source duration is missing", () => {
    expect(
      isSpuriousHlsEnded({
        usingHls: true,
        relativeSeconds: 24,
        hlsStartOffset: 0,
        sourceDurationSeconds: 0,
        playlistRelativeSeconds: 30,
      }),
    ).toBe(true);
  });
});

describe("getScrubberBufferedRanges", () => {
  it("returns one contiguous bar from the playhead and hides disconnected islands", () => {
    expect(
      getScrubberBufferedRanges(
        [
          { start: 0, end: 24 },
          { start: 48, end: 54 },
          { start: 72, end: 78 },
        ],
        20,
      ),
    ).toEqual([{ start: 20, end: 24 }]);
  });

  it("merges small gaps ahead of the playhead", () => {
    expect(
      getScrubberBufferedRanges(
        [
          { start: 0, end: 30 },
          { start: 33, end: 60 },
        ],
        25,
      ),
    ).toEqual([{ start: 25, end: 60 }]);
  });

  it("reports a growing buffer consistently while the playhead is fixed (paused)", () => {
    // Simulates polling video.buffered while paused at 20s as hls.js keeps
    // appending ahead — the reported bar end must track the growing buffer.
    const playhead = 20;
    const ends = [24, 30, 42, 60];
    const reported = ends.map(
      (end) => getScrubberBufferedRanges([{ start: 0, end }], playhead)[0].end,
    );
    expect(reported).toEqual([24, 30, 42, 60]);
    // Monotonically non-decreasing — never regresses.
    for (let i = 1; i < reported.length; i++) {
      expect(reported[i]).toBeGreaterThanOrEqual(reported[i - 1]);
    }
  });

  it("returns an empty bar when nothing is buffered ahead", () => {
    expect(getScrubberBufferedRanges([], 20)).toEqual([]);
    expect(getScrubberBufferedRanges([{ start: 0, end: 20 }], 20)).toEqual([]);
  });

  it("merges a 6s HLS segment gap with the default max gap", () => {
    expect(
      getScrubberBufferedRanges(
        [
          { start: 0, end: 24 },
          { start: 30, end: 54 },
        ],
        20,
      ),
    ).toEqual([{ start: 20, end: 54 }]);
  });
});

describe("scrubberBufferDisplayWidthPercent", () => {
  it("boosts short UHD ahead so it stays visible on long titles", () => {
    // 20s ahead on a 2h movie is ~0.28% raw — boost toward a readable bar.
    const width = scrubberBufferDisplayWidthPercent({
      startSeconds: 3600,
      endSeconds: 3620,
      durationSeconds: 7200,
    });
    expect(width).toBeGreaterThan(1);
    expect(width).toBeLessThanOrEqual(8);
  });

  it("prefers true duration percent once the buffer is deep", () => {
    const width = scrubberBufferDisplayWidthPercent({
      startSeconds: 0,
      endSeconds: 3600,
      durationSeconds: 7200,
    });
    expect(width).toBeCloseTo(50, 5);
  });

  it("returns 0 when nothing is ahead", () => {
    expect(
      scrubberBufferDisplayWidthPercent({
        startSeconds: 20,
        endSeconds: 20,
        durationSeconds: 7200,
      }),
    ).toBe(0);
  });

  it("keeps a freshly buffered stream visible past the playhead thumb", () => {
    const width = scrubberBufferDisplayWidthPercent({
      startSeconds: 150,
      endSeconds: 156,
      durationSeconds: 1245,
    });
    expect(width).toBeGreaterThanOrEqual(2.5);
  });
});

describe("readAbsoluteScrubberBufferedRanges after a seek", () => {
  it("waits for the browser to finish seeking and for media at the new playhead", () => {
    const timeRanges = (...ranges: Array<[number, number]>): TimeRanges => ({
      length: ranges.length,
      start: (index) => ranges[index][0],
      end: (index) => ranges[index][1],
    });
    const video = {
      currentTime: 12,
      duration: 90,
      readyState: HTMLMediaElement.HAVE_FUTURE_DATA,
      seeking: false,
      buffered: timeRanges([0, 18]),
      seekable: timeRanges([0, 90]),
    };
    const read = () => readAbsoluteScrubberBufferedRanges(video as HTMLVideoElement, {
      hlsStartOffset: 1412, usingHls: true, seekTargetSeconds: 1462,
    });

    expect(read()).toEqual([]);
    video.currentTime = 50;
    video.seeking = true;
    video.buffered = timeRanges([0, 18], [49, 56]);
    expect(read()).toEqual([]);
    video.seeking = false;
    video.buffered = timeRanges([0, 18]);
    expect(read()).toEqual([]);
    video.buffered = timeRanges([0, 18], [49, 56]);
    expect(read()).toEqual([{ start: 1462, end: 1468 }]);
  });
});

describe("resolveAbsoluteScrubberBufferedRanges", () => {
  it("adds the HLS start offset to relative element ranges", () => {
    expect(
      resolveAbsoluteScrubberBufferedRanges({
        ranges: [{ start: 0, end: 36 }],
        elementCurrentTime: 12,
        hlsStartOffset: 1412,
        usingHls: true,
      }),
    ).toEqual([{ start: 1424, end: 1448 }]);
  });

  it("aligns PTS-absolute buffered ranges with a relative playhead", () => {
    expect(
      resolveAbsoluteScrubberBufferedRanges({
        ranges: [{ start: 1412, end: 1448 }],
        elementCurrentTime: 12,
        hlsStartOffset: 1412,
        usingHls: true,
      }),
    ).toEqual([{ start: 1424, end: 1448 }]);
  });

  it("stops the HLS bar at actually buffered media, not the growing playlist edge", () => {
    expect(
      resolveAbsoluteScrubberBufferedRanges({
        ranges: [{ start: 0, end: 18 }],
        elementCurrentTime: 12,
        hlsStartOffset: 1412,
        usingHls: true,
      }),
    ).toEqual([{ start: 1424, end: 1430 }]);
  });

  it("does not treat direct-play duration as extra buffer", () => {
    expect(
      resolveAbsoluteScrubberBufferedRanges({
        ranges: [{ start: 1400, end: 1460 }],
        elementCurrentTime: 1412,
        hlsStartOffset: 0,
        usingHls: false,
      }),
    ).toEqual([{ start: 1412, end: 1460 }]);
  });

  it("ignores the HLS seekable edge when reading buffered media", () => {
    const timeRanges = (...ranges: Array<[number, number]>): TimeRanges => ({
      length: ranges.length,
      start: (index) => ranges[index][0],
      end: (index) => ranges[index][1],
    });
    const video = {
      currentTime: 12,
      duration: 900,
      readyState: HTMLMediaElement.HAVE_FUTURE_DATA,
      seeking: false,
      buffered: timeRanges([0, 18]),
      seekable: timeRanges([0, 900]),
    };

    expect(
      readAbsoluteScrubberBufferedRanges(video as HTMLVideoElement, {
        hlsStartOffset: 1412,
        usingHls: true,
      }),
    ).toEqual([{ start: 1424, end: 1430 }]);
  });
});

describe("resolveScrubberDurationMs", () => {
  it("prefers the source duration", () => {
    expect(
      resolveScrubberDurationMs({
        sourceDurationMs: 7_200_000,
        elementDurationSeconds: 40,
        hlsStartOffset: 1412,
        usingHls: true,
      }),
    ).toBe(7_200_000);
  });

  it("falls back to offset plus the HLS window when source duration is missing", () => {
    expect(
      resolveScrubberDurationMs({
        sourceDurationMs: 0,
        elementDurationSeconds: 40,
        hlsStartOffset: 1412,
        usingHls: true,
      }),
    ).toBe(1_452_000);
  });
});

describe("quality handoff", () => {
  it("seeks an incoming HLS session by elapsed outgoing time", () => {
    expect(
      qualityHandoffSeekSeconds({
        incomingIsHls: true,
        outgoingCurrentTime: 28,
        outgoingTimeAtRequest: 20,
        incomingStartAt: 1412,
      }),
    ).toBe(8);
  });

  it("seeks incoming progressive to the live file position", () => {
    expect(
      qualityHandoffSeekSeconds({
        incomingIsHls: false,
        outgoingCurrentTime: 28,
        outgoingTimeAtRequest: 20,
        incomingStartAt: 1412,
      }),
    ).toBe(1420);
  });

  it("swaps only once the incoming buffer covers the live playhead", () => {
    expect(
      canSwapQualityHandoff({
        incomingReady: true,
        incomingBufferedEnd: 8.2,
        seekToSeconds: 8,
      }),
    ).toBe(false);
    expect(
      canSwapQualityHandoff({
        incomingReady: true,
        incomingBufferedEnd: 10,
        seekToSeconds: 8,
      }),
    ).toBe(true);
    expect(
      canSwapQualityHandoff({
        incomingReady: false,
        incomingBufferedEnd: 30,
        seekToSeconds: 8,
      }),
    ).toBe(false);
  });
});

describe("resolvePlaybackStartSeconds", () => {
  it("uses saved resume on the first open", () => {
    expect(
      resolvePlaybackStartSeconds({
        streamStartSeconds: null,
        initialResumeSeconds: 1200,
        streamGeneration: 0,
        usingHls: true,
        hlsStartOffset: 0,
        relativeSeconds: 0,
        stableAbsoluteSeconds: 0,
      }),
    ).toBe(1200);
  });

  it("uses the live playhead on stream restarts instead of stale resume", () => {
    expect(
      resolvePlaybackStartSeconds({
        streamStartSeconds: null,
        initialResumeSeconds: 1200,
        streamGeneration: 2,
        usingHls: true,
        hlsStartOffset: 1200,
        relativeSeconds: 180,
        stableAbsoluteSeconds: 1380,
      }),
    ).toBe(1380);
  });

  it("prefers an explicit restart position when provided", () => {
    expect(
      resolvePlaybackStartSeconds({
        streamStartSeconds: 420,
        initialResumeSeconds: 1200,
        streamGeneration: 3,
        usingHls: true,
        hlsStartOffset: 1200,
        relativeSeconds: 180,
        stableAbsoluteSeconds: 1380,
      }),
    ).toBe(420);
  });

  it("uses an explicit restart position on the first quality change", () => {
    expect(
      resolvePlaybackStartSeconds({
        streamStartSeconds: 2100,
        initialResumeSeconds: 1200,
        streamGeneration: 0,
        usingHls: true,
        hlsStartOffset: 0,
        relativeSeconds: 2100,
        stableAbsoluteSeconds: 2100,
      }),
    ).toBe(2100);
  });
});

describe("getPlaybackRestartSeconds", () => {
  it("rejects buffer-edge jumps ahead of the stable playhead", () => {
    expect(
      getPlaybackRestartSeconds({
        usingHls: true,
        hlsStartOffset: 1200,
        relativeSeconds: 420,
        stableAbsoluteSeconds: 1260,
      }),
    ).toBe(1260);
  });

  it("follows the live clock when it is behind the stable playhead", () => {
    expect(
      getPlaybackRestartSeconds({
        usingHls: true,
        hlsStartOffset: 1200,
        relativeSeconds: 60,
        stableAbsoluteSeconds: 1400,
      }),
    ).toBe(1260);
  });
});

describe("isAbsoluteTimeInBufferedRanges", () => {
  const fullBuffer = [{ start: 1200, end: 1350 }];

  it("accepts positions inside the full buffered window", () => {
    expect(isAbsoluteTimeInBufferedRanges(1250, fullBuffer)).toBe(true);
  });

  it("accepts backward seeks behind the scrubber-forward playhead", () => {
    // Scrubber UI may only show 1300–1350 ahead of the playhead, but the
    // player still holds 1200–1350 — backward skip must use that full range.
    expect(isAbsoluteTimeInBufferedRanges(1210, fullBuffer)).toBe(true);
  });

  it("rejects positions outside buffered media", () => {
    expect(isAbsoluteTimeInBufferedRanges(1400, fullBuffer)).toBe(false);
  });
});

describe("resolveHlsSeekAction", () => {
  const fullBuffer = [{ start: 1200, end: 1350 }];

  it("seeks relatively inside the native buffered window", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1210,
        hlsStartOffset: 1200,
        bufferedRangesAbsolute: fullBuffer,
        useBufferedRanges: true,
      }),
    ).toEqual({ kind: "relative", relativeSeconds: 10 });
  });

  it("restarts when the native target is outside buffered media", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1500,
        hlsStartOffset: 1200,
        bufferedRangesAbsolute: fullBuffer,
        useBufferedRanges: true,
      }),
    ).toEqual({ kind: "restart", absoluteSeconds: 1500 });
  });

  it("seeks in-session when native buffer telemetry is not ready yet", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1250,
        hlsStartOffset: 1200,
        bufferedRangesAbsolute: [],
        useBufferedRanges: true,
      }),
    ).toEqual({ kind: "relative", relativeSeconds: 50 });
  });

  it("restarts when seeking before the current HLS session offset", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1100,
        hlsStartOffset: 1200,
        bufferedRangesAbsolute: fullBuffer,
        useBufferedRanges: true,
      }),
    ).toEqual({ kind: "restart", absoluteSeconds: 1100 });
  });

  it("uses MSE seekable length on web HLS", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1220,
        hlsStartOffset: 1200,
        seekableEndRelative: 30,
        videoReadyState: 2,
      }),
    ).toEqual({ kind: "relative", relativeSeconds: 20 });
  });

  it("restarts web HLS when the target is past seekable data", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1300,
        hlsStartOffset: 1200,
        seekableEndRelative: 30,
        videoReadyState: 2,
      }),
    ).toEqual({ kind: "restart", absoluteSeconds: 1300 });
  });

  it("restarts web HLS when the video is not ready even if seekable", () => {
    expect(
      resolveHlsSeekAction({
        targetAbsoluteSeconds: 1220,
        hlsStartOffset: 1200,
        seekableEndRelative: 40,
        videoReadyState: 0,
      }),
    ).toEqual({ kind: "restart", absoluteSeconds: 1220 });
  });
});

describe("resolveNativeHlsSeekAction", () => {
  it("seeks inside the current native HLS session", () => {
    expect(
      resolveNativeHlsSeekAction({
        targetAbsoluteSeconds: 1500,
        hlsStartOffset: 1200,
      }),
    ).toEqual({ kind: "relative", relativeSeconds: 300 });
  });

  it("restarts only when seeking before the session offset", () => {
    expect(
      resolveNativeHlsSeekAction({
        targetAbsoluteSeconds: 1100,
        hlsStartOffset: 1200,
      }),
    ).toEqual({ kind: "restart", absoluteSeconds: 1100 });
  });

  it("keeps a short skip in session when it is near the buffer", () => {
    expect(
      resolveNativeHlsSeekAction({
        targetAbsoluteSeconds: 1240,
        hlsStartOffset: 1200,
        bufferedEndRelative: 30,
      }),
    ).toEqual({ kind: "relative", relativeSeconds: 40 });
  });

  it("restarts a scrub that is far past the encoded buffer", () => {
    expect(
      resolveNativeHlsSeekAction({
        targetAbsoluteSeconds: 5532,
        hlsStartOffset: 0,
        bufferedEndRelative: 114,
      }),
    ).toEqual({ kind: "restart", absoluteSeconds: 5532 });
  });
});

describe("shouldClearOptimisticSeek", () => {
  it("clears once the live playhead is within tolerance of the optimistic target", () => {
    expect(shouldClearOptimisticSeek(500, 501)).toBe(true);
    expect(shouldClearOptimisticSeek(500, 510)).toBe(false);
  });
});

describe("shouldCommitScrubPreview", () => {
  it("commits a 10s D-pad nudge on a long title instead of using a percent threshold", () => {
    const totalDurationSeconds = 7200;
    const livePercent = 50;
    const stepPercent = (10 / totalDurationSeconds) * 100;
    expect(
      shouldCommitScrubPreview({
        previewPercent: livePercent + stepPercent,
        livePercent,
        totalDurationSeconds,
      }),
    ).toBe(true);
    expect(Math.abs(stepPercent) > 0.5).toBe(false);
  });

  it("does not commit when the preview is still on the live playhead", () => {
    expect(
      shouldCommitScrubPreview({
        previewPercent: 25,
        livePercent: 25,
        totalDurationSeconds: 7200,
      }),
    ).toBe(false);
    expect(
      shouldCommitScrubPreview({
        previewPercent: null,
        livePercent: 25,
        totalDurationSeconds: 7200,
      }),
    ).toBe(false);
    expect(
      shouldCommitScrubPreview({
        previewPercent: 40,
        livePercent: 10,
        totalDurationSeconds: 0,
      }),
    ).toBe(false);
  });
});

describe("getPlaybackAbsoluteSeconds", () => {
  it("adds the HLS session offset on remux/transcode", () => {
    expect(
      getPlaybackAbsoluteSeconds({
        usingHls: true,
        hlsStartOffset: 1200,
        relativeSeconds: 45,
      }),
    ).toBe(1245);
  });

  it("uses the relative playhead for direct play", () => {
    expect(
      getPlaybackAbsoluteSeconds({
        usingHls: false,
        hlsStartOffset: 1200,
        relativeSeconds: 45,
      }),
    ).toBe(45);
  });
});

describe("resolveSkipTargetAbsoluteSeconds", () => {
  it("uses the live native playhead from refs, not stale React state", () => {
    expect(
      resolveSkipTargetAbsoluteSeconds({
        optimisticAbsoluteSeconds: null,
        usingHls: true,
        hlsStartOffset: 1200,
        liveRelativeSeconds: 180,
        deltaSeconds: 30,
      }),
    ).toBe(1410);
  });

  it("chains rapid skips from the optimistic target", () => {
    expect(
      resolveSkipTargetAbsoluteSeconds({
        optimisticAbsoluteSeconds: 1410,
        usingHls: true,
        hlsStartOffset: 1200,
        liveRelativeSeconds: 90,
        deltaSeconds: 30,
      }),
    ).toBe(1440);
  });

  it("skips on the absolute timeline for direct play", () => {
    expect(
      resolveSkipTargetAbsoluteSeconds({
        optimisticAbsoluteSeconds: null,
        usingHls: false,
        hlsStartOffset: 0,
        liveRelativeSeconds: 200,
        deltaSeconds: -10,
      }),
    ).toBe(190);
  });
});

describe("stream restart targets by generation", () => {
  it("keeps one restart target per stream generation", () => {
    const targets = new Map<number, number>();
    registerStreamRestartTarget(targets, 2, 500);
    registerStreamRestartTarget(targets, 3, 600);

    expect(consumeStreamRestartTarget(targets, 2)).toBe(500);
    expect(consumeStreamRestartTarget(targets, 3)).toBe(600);
    expect(consumeStreamRestartTarget(targets, 3)).toBeNull();
  });

  it("does not let an older generation consume a newer seek target", () => {
    const targets = new Map<number, number>();
    registerStreamRestartTarget(targets, 4, 900);

    expect(consumeStreamRestartTarget(targets, 3)).toBeNull();
    expect(consumeStreamRestartTarget(targets, 4)).toBe(900);
  });
});

describe("nextStableAbsoluteSeconds", () => {
  it("tracks normal small forward progress exactly", () => {
    expect(nextStableAbsoluteSeconds(100, 100.25)).toBe(100.25);
  });

  it("tolerates a small backward correction", () => {
    expect(nextStableAbsoluteSeconds(100, 99.2)).toBe(99.2);
  });

  it("ignores a small backward blip below the tolerance", () => {
    expect(nextStableAbsoluteSeconds(100, 98)).toBe(100);
  });

  it("clamps a sudden large forward spike instead of adopting it outright", () => {
    // A one-tick jump of +20s looks like an HLS buffer-hole nudge or a
    // segment renumbering artifact, not real playback progress.
    expect(nextStableAbsoluteSeconds(100, 120)).toBe(103);
  });

  it("catches up to a sustained real jump within a few samples", () => {
    let stable = 100;
    for (let i = 0; i < 7; i++) {
      stable = nextStableAbsoluteSeconds(stable, 120);
    }
    expect(stable).toBe(120);
  });
});

describe("playlistM3u8HasEndList", () => {
  it("detects ENDLIST in a media playlist", () => {
    expect(
      playlistM3u8HasEndList(
        "#EXTM3U\n#EXTINF:6.0,\nsegment_000.ts\n#EXT-X-ENDLIST\n",
      ),
    ).toBe(true);
  });

  it("returns false for a growing playlist without ENDLIST", () => {
    expect(
      playlistM3u8HasEndList("#EXTM3U\n#EXTINF:6.0,\nsegment_000.ts\n"),
    ).toBe(false);
  });
});

describe("getContiguousBufferedAhead", () => {
  it("ignores disconnected prefetch islands ahead of the playhead", () => {
    const video = {
      currentTime: 20,
      buffered: {
        length: 2,
        start: (i: number) => (i === 0 ? 0 : 48),
        end: (i: number) => (i === 0 ? 24 : 54),
      },
    } as HTMLVideoElement;

    expect(getContiguousBufferedAhead(video)).toBeCloseTo(4, 1);
  });
});

describe("playhead stability (no auto skip/rewind)", () => {
  it("getPlaybackRestartSeconds never jumps ahead of stable by more than 3s", () => {
    expect(
      getPlaybackRestartSeconds({
        usingHls: true,
        hlsStartOffset: 100,
        relativeSeconds: 50, // would be absolute 150
        stableAbsoluteSeconds: 120,
      }),
    ).toBe(120);
  });

  it("getPlaybackRestartSeconds follows a normal live playhead", () => {
    expect(
      getPlaybackRestartSeconds({
        usingHls: true,
        hlsStartOffset: 100,
        relativeSeconds: 22,
        stableAbsoluteSeconds: 120,
      }),
    ).toBe(122);
  });
});

describe("recordMidPlaybackRebuffer", () => {
  it("escalates after a cluster of mid-play rebuffers", () => {
    let timestamps: number[] = [];
    const t0 = 1_000_000;

    for (let i = 0; i < 2; i++) {
      const result = recordMidPlaybackRebuffer(timestamps, t0 + i * 10_000);
      timestamps = result.timestampsMs;
      expect(result.shouldEscalate).toBe(false);
    }

    const third = recordMidPlaybackRebuffer(timestamps, t0 + 20_000);
    expect(third.shouldEscalate).toBe(true);
    expect(third.timestampsMs).toHaveLength(3);
  });

  it("forgets rebuffers outside the escalation window", () => {
    const first = recordMidPlaybackRebuffer([], 0);
    const second = recordMidPlaybackRebuffer(first.timestampsMs, 10_000);
    const later = recordMidPlaybackRebuffer(
      second.timestampsMs,
      REBUFFER_ESCALATION_WINDOW_MS + 11_000,
    );
    expect(later.shouldEscalate).toBe(false);
    expect(later.timestampsMs).toEqual([REBUFFER_ESCALATION_WINDOW_MS + 11_000]);
  });
});

describe("shouldFailThroughContinuousMidBuffer", () => {
  it("leaves a long original 4K refill alone until playable samples stop arriving", () => {
    let anchor: number | null = null;
    for (const nowMs of [1_000, 9_000, 17_000, 25_000, 33_000]) {
      anchor = updateNativeMidBufferWatchdog(anchor, { buffering: true, progressing: true, nowMs });
      expect(shouldFailThroughContinuousMidBuffer({
        bufferingMidPlayback: true, bufferingStartedAtMs: anchor, nowMs,
      })).toBe(false);
    }
    anchor = updateNativeMidBufferWatchdog(anchor, { buffering: true, nowMs: 54_000 });
    expect(shouldFailThroughContinuousMidBuffer({
      bufferingMidPlayback: true, bufferingStartedAtMs: anchor, nowMs: 54_000,
    })).toBe(true);
    expect(updateNativeMidBufferWatchdog(anchor, { buffering: false, nowMs: 55_000 })).toBeNull();
  });

  it("escalates only after continuous mid-buffering past the timeout", () => {
    expect(
      shouldFailThroughContinuousMidBuffer({
        bufferingMidPlayback: true,
        bufferingStartedAtMs: 1000,
        nowMs: 10_000,
        timeoutMs: 20_000,
      }),
    ).toBe(false);
    expect(
      shouldFailThroughContinuousMidBuffer({
        bufferingMidPlayback: true,
        bufferingStartedAtMs: 1000,
        nowMs: 22_000,
        timeoutMs: 20_000,
      }),
    ).toBe(true);
  });

  it("does not escalate when buffering has cleared", () => {
    expect(
      shouldFailThroughContinuousMidBuffer({
        bufferingMidPlayback: false,
        bufferingStartedAtMs: 1000,
        nowMs: 50_000,
      }),
    ).toBe(false);
  });

  it("does not escalate while a recent user seek is still refilling", () => {
    expect(
      shouldFailThroughContinuousMidBuffer({
        bufferingMidPlayback: true,
        bufferingStartedAtMs: 1000,
        lastUserSeekAtMs: 15_000,
        nowMs: 25_000,
        timeoutMs: 20_000,
      }),
    ).toBe(false);
  });
});

describe("resolveSeekStallWatchdogAction", () => {
  it("suppresses soft recovery while a recent scrub/skip is refilling", () => {
    // Regression: post-seek lag on Android TV — soft seek+prepare at ~8s was
    // canceling the new progressive Range / HLS segment fetch after skip.
    expect(
      resolveSeekStallWatchdogAction({
        msSinceUserSeek: 5_000,
        msSinceProgress: 5_000,
        hasReachedReady: true,
      }),
    ).toBe("suppress");

    expect(
      resolveSeekStallWatchdogAction({
        msSinceUserSeek: NATIVE_SEEK_STALL_SUPPRESS_MS - 1,
        msSinceProgress: 15_000,
        hasReachedReady: true,
      }),
    ).toBe("suppress");
  });

  it("allows soft recovery only after the seek suppress window", () => {
    expect(
      resolveSeekStallWatchdogAction({
        msSinceUserSeek: NATIVE_SEEK_STALL_SUPPRESS_MS,
        msSinceProgress: 9_000,
        hasReachedReady: true,
      }),
    ).toBe("allow-soft-recovery");
  });

  it("allows fail-through for a true mid-play hang with no recent seek", () => {
    expect(
      resolveSeekStallWatchdogAction({
        msSinceUserSeek: null,
        msSinceProgress: 16_000,
        hasReachedReady: true,
      }),
    ).toBe("allow-fail-through");
  });

  it("does not soft-recover during cold start before first READY", () => {
    expect(
      resolveSeekStallWatchdogAction({
        msSinceUserSeek: null,
        msSinceProgress: 9_000,
        hasReachedReady: false,
        failThroughMs: 35_000,
      }),
    ).toBe("suppress");
  });
});

describe("resolveGrowingEdgePlaybackRate", () => {
  it("slows near a growing encode edge and restores after refill", () => {
    expect(
      resolveGrowingEdgePlaybackRate({
        playlistHasEndList: false,
        bufferAheadSeconds: 2,
        currentRate: 1,
      }),
    ).toBe(GROWING_EDGE_PLAYBACK_RATE);

    expect(
      resolveGrowingEdgePlaybackRate({
        playlistHasEndList: false,
        bufferAheadSeconds: 25,
        currentRate: GROWING_EDGE_PLAYBACK_RATE,
      }),
    ).toBe(1);
  });

  it("keeps hysteresis between low and resume thresholds", () => {
    expect(
      resolveGrowingEdgePlaybackRate({
        playlistHasEndList: false,
        bufferAheadSeconds: 10,
        currentRate: GROWING_EDGE_PLAYBACK_RATE,
      }),
    ).toBe(GROWING_EDGE_PLAYBACK_RATE);
  });

  it("never slows a finished (ENDLIST) playlist", () => {
    expect(
      resolveGrowingEdgePlaybackRate({
        playlistHasEndList: true,
        bufferAheadSeconds: 0,
        currentRate: 1,
      }),
    ).toBe(1);
  });
});

describe("resolveStallWatchdogAction", () => {
  const base = {
    msSinceAdvance: 5000,
    bufferAheadSeconds: 0,
    stuckWithData: false,
    playlistHasEndList: false,
    consecutiveStallNudges: 0,
    waitGrowTicks: 0,
    didAttemptPipelineReset: false,
  };

  it("treats encode-edge rebuffer as wait-grow (no pipeline reset)", () => {
    expect(resolveStallWatchdogAction(base)).toEqual({
      action: "wait-grow",
      nextStallNudges: 0,
      nextWaitGrowTicks: 1,
    });
  });

  it("does not escalate wait-grow into pipeline-reset across many ticks", () => {
    let waitGrowTicks = 0;
    let consecutiveStallNudges = 0;
    for (let i = 0; i < 10; i++) {
      const decision = resolveStallWatchdogAction({
        ...base,
        waitGrowTicks,
        consecutiveStallNudges,
      });
      expect(decision.action).toBe("wait-grow");
      waitGrowTicks = decision.nextWaitGrowTicks;
      consecutiveStallNudges = decision.nextStallNudges;
    }
    expect(consecutiveStallNudges).toBe(0);
  });

  it("nudges when the decoder is stuck with buffered data", () => {
    expect(
      resolveStallWatchdogAction({
        ...base,
        bufferAheadSeconds: 8,
        stuckWithData: true,
      }),
    ).toEqual({
      action: "nudge",
      nextStallNudges: 1,
      nextWaitGrowTicks: 0,
    });
  });

  it("pipeline-resets after repeated stuck-with-data nudges", () => {
    expect(
      resolveStallWatchdogAction({
        ...base,
        bufferAheadSeconds: 8,
        stuckWithData: true,
        consecutiveStallNudges: 2,
      }),
    ).toEqual({
      action: "pipeline-reset",
      nextStallNudges: 3,
      nextWaitGrowTicks: 0,
    });
  });

  it("fatals only after prolonged wait-grow (dead encoder)", () => {
    expect(
      resolveStallWatchdogAction({
        ...base,
        waitGrowTicks: 29,
      }),
    ).toEqual({
      action: "fatal",
      nextStallNudges: 0,
      nextWaitGrowTicks: 0,
    });
  });

  it("returns none while playback is advancing", () => {
    expect(
      resolveStallWatchdogAction({
        ...base,
        msSinceAdvance: 500,
        bufferAheadSeconds: 0,
      }),
    ).toEqual({
      action: "none",
      nextStallNudges: 0,
      nextWaitGrowTicks: 0,
    });
  });
});

describe("resolveRecoveryBudget", () => {
  const base = {
    spentBudget: 0,
    maxBudget: 4,
    currentPositionSeconds: 0,
    positionAtLastRecoverySeconds: 0,
  };

  it("allows the first recovery and counts it", () => {
    expect(resolveRecoveryBudget(base)).toEqual({
      allowed: true,
      nextSpentBudget: 1,
    });
  });

  it("blocks recovery once the budget is exhausted without healthy playback", () => {
    expect(
      resolveRecoveryBudget({
        ...base,
        spentBudget: 4,
        currentPositionSeconds: 120,
        positionAtLastRecoverySeconds: 119,
      }),
    ).toEqual({ allowed: false, nextSpentBudget: 4 });
  });

  it("forgives the budget after sustained playback and re-allows recovery", () => {
    const progressed =
      100 + RECOVERY_FORGIVE_PROGRESS_SECONDS;
    expect(
      resolveRecoveryBudget({
        ...base,
        spentBudget: 4,
        currentPositionSeconds: progressed,
        positionAtLastRecoverySeconds: 100,
      }),
    ).toEqual({ allowed: true, nextSpentBudget: 1 });
  });

  it("does not forgive when progress is below the threshold", () => {
    expect(
      resolveRecoveryBudget({
        ...base,
        spentBudget: 3,
        currentPositionSeconds: 100 + RECOVERY_FORGIVE_PROGRESS_SECONDS - 1,
        positionAtLastRecoverySeconds: 100,
      }),
    ).toEqual({ allowed: true, nextSpentBudget: 4 });
  });

  it("treats a backward jump (seek/reset) as not healed", () => {
    expect(
      resolveRecoveryBudget({
        ...base,
        spentBudget: 4,
        currentPositionSeconds: 10,
        positionAtLastRecoverySeconds: 500,
      }),
    ).toEqual({ allowed: false, nextSpentBudget: 4 });
  });
});

describe("resolveSpuriousRecovery", () => {
  const fresh: SpuriousRecoveryState = {
    attempts: 0,
    lastEndedAtMs: 0,
    anchorSeconds: 0,
  };

  it("recovers in place on the first spurious ended", () => {
    const result = resolveSpuriousRecovery({
      state: fresh,
      nowMs: 1_000,
      relativeSeconds: 6,
    });
    expect(result.action).toBe("recover");
    expect(result.next.attempts).toBe(1);
    expect(result.next.anchorSeconds).toBe(6);
  });

  it("coalesces rapid repeats without spending the budget", () => {
    // Five rapid repeats (250ms apart) at the same wall stay at 1 attempt.
    let state: SpuriousRecoveryState = fresh;
    let now = 1_000;
    for (let i = 0; i < 5; i++) {
      const result = resolveSpuriousRecovery({
        state,
        nowMs: now,
        relativeSeconds: 6,
      });
      expect(result.action).toBe("recover");
      state = result.next;
      now += 250;
    }
    expect(state.attempts).toBe(1);
  });

  it("restarts only after repeated recoveries with no forward progress", () => {
    let state: SpuriousRecoveryState = fresh;
    let now = 1_000;
    let action = "recover";
    // Space attempts > coalesce window apart, no progress (same position).
    for (let i = 0; i < 10 && action === "recover"; i++) {
      const result = resolveSpuriousRecovery({
        state,
        nowMs: now,
        relativeSeconds: 6,
      });
      action = result.action;
      state = result.next;
      now += 6_000;
    }
    expect(action).toBe("restart");
  });

  it("resets the budget after sustained forward progress (rate limiter)", () => {
    let state: SpuriousRecoveryState = {
      attempts: 4,
      lastEndedAtMs: 1_000,
      anchorSeconds: 6,
    };
    // Next spurious ended happens 20s later at a much later position.
    const result = resolveSpuriousRecovery({
      state,
      nowMs: 30_000,
      relativeSeconds: 6 + RECOVERY_FORGIVE_PROGRESS_SECONDS + 100,
    });
    expect(result.action).toBe("recover");
    // Progress cleared the accumulated attempts before counting this one.
    expect(result.next.attempts).toBe(1);
  });
});

describe("nextEpisodeArtworkPaths", () => {
  const episode = {
    id: 12,
    episodeNumber: 4,
    title: "Dinner Party",
    stillPath: "/stills/dinner.jpg",
  };

  it("lists still, backdrop, and poster without duplicates", () => {
    expect(
      nextEpisodeArtworkPaths(
        { episode, seasonNumber: 2 },
        { title: "The Office", posterPath: "/poster.jpg", backdropPath: "/back.jpg" },
      ),
    ).toEqual(["/stills/dinner.jpg", "/back.jpg", "/poster.jpg"]);
    expect(
      nextEpisodeArtworkPaths(
        { episode: { ...episode, stillPath: "/poster.jpg" }, seasonNumber: 2 },
        { title: "The Office", posterPath: "/poster.jpg", backdropPath: "/poster.jpg" },
      ),
    ).toEqual(["/poster.jpg"]);
  });
});

describe("playback preview artwork", () => {
  const movie = {
    title: "Signal Ridge",
    fanartBackdropPath: "/fanart.jpg",
    backdropPath: "/tmdb.jpg",
    posterPath: "/poster.jpg",
  };

  it("uses a landscape background for movies and keeps poster fallback separate", () => {
    expect(previewPathForWatchItem(movie, "movie", 1)).toBe("/fanart.jpg");
    expect(previewPathForWatchItem({ ...movie, fanartBackdropPath: null }, "movie", 1)).toBe("/tmdb.jpg");
    expect(previewPathForWatchItem({ title: movie.title, posterPath: movie.posterPath }, "movie", 1)).toBeNull();
  });

  it("shows an episode still ahead of series artwork when one exists", () => {
    const episodes = [
      { id: 4, episodeNumber: 1, stillPath: "/still.jpg" },
      { id: 5, episodeNumber: 2 },
    ];
    const show = { ...movie, seasons: [{ seasonNumber: 1, episodes }] };
    expect(previewPathForWatchItem(show, "episode", 4)).toBe("/still.jpg");
    expect(previewPathForWatchItem(show, "episode", 5)).toBe("/fanart.jpg");
    expect(previewPathForWatchItem(show, "episode", 6)).toBeNull();
  });
});

describe("posterPathForWatchItem", () => {
  const series = {
    posterPath: "/show.jpg",
    seasons: [
      {
        episodes: [
          { id: 1, stillPath: "/ep1.jpg" },
          { id: 2, stillPath: null },
        ],
      },
    ],
  } as Parameters<typeof posterPathForWatchItem>[0];

  it("uses the episode now on screen", () => {
    expect(posterPathForWatchItem(series, "episode", 1)).toBe("/ep1.jpg");
    expect(posterPathForWatchItem(series, "episode", 2)).toBe("/show.jpg");
  });

  it("does not keep a previous title when the episode is unknown", () => {
    expect(posterPathForWatchItem(series, "episode", 9)).toBeNull();
    expect(posterPathForWatchItem(series, "movie", 1)).toBeNull();
    expect(posterPathForWatchItem(null, "episode", 1)).toBeNull();
  });
});

describe("playback stream audio and bitmap subtitle requirements", () => {
  it("forces a source-matched transcode when a bitmap subtitle is burned in", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        videoCodec: "h264",
        audioCodec: "aac",
        fileName: "movie.mp4",
        height: 1080,
        width: 1920,
        availableQualities: ["original", "480p", "720p", "1080p"],
      }),
      { burnSubtitleId: 17 },
    );
    expect(result).toEqual({
      usingHls: true,
      hlsQuality: "1080p",
      audioCompatNotice: null,
    });
  });

  it("blocks bitmap burn-in when transcoding is disabled", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({ transcodingEnabled: false }),
      { burnSubtitleId: 17 },
    );
    expect(result.usingHls).toBe(false);
    expect(result.audioCompatNotice).toMatch(/bitmap subtitles/i);
  });

  it("switches an alternate audio track through remux when the video can be copied", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        videoCodec: "h264",
        audioCodec: "aac",
        fileName: "movie.mp4",
        originalPlaybackMode: "direct",
      }),
      { audioTrackIndex: 1, defaultAudioTrackIndex: 0 },
    );
    expect(result).toEqual({
      usingHls: true,
      hlsQuality: "remux",
      audioCompatNotice: null,
    });
  });

  it("transcodes audio switching when the source video cannot be copied", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        videoCodec: "mpeg4",
        audioCodec: "aac",
        fileName: "movie.avi",
        availableQualities: ["original", "480p", "720p"],
        height: 720,
        width: 1280,
      }),
      { audioTrackIndex: 1, defaultAudioTrackIndex: 0 },
    );
    expect(result).toMatchObject({ usingHls: true, hlsQuality: "720p" });
  });

  it("does not remux HEVC for an audio switch when the capability probe rejected it", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        videoCodec: "hevc",
        audioCodec: "eac3",
        fileName: "movie.mp4",
        originalPlaybackMode: "transcode",
        directPlayVideoSupported: false,
        capabilitiesApplied: true,
        availableQualities: ["original", "480p", "720p", "1080p"],
        height: 1080,
        width: 1920,
      }),
      { audioTrackIndex: 1, defaultAudioTrackIndex: 0 },
    );
    expect(result).toMatchObject({ usingHls: true, hlsQuality: "1080p" });
  });

  it("trusts a dynamic server capability result over the static allowlist", () => {
    const result = resolvePlaybackStream(
      "original",
      makeStreamInfo({
        videoCodec: "hevc",
        audioCodec: "eac3",
        fileName: "movie.mp4",
        originalPlaybackMode: "direct",
        capabilitiesApplied: true,
      }),
    );
    expect(result.usingHls).toBe(false);
  });
});
