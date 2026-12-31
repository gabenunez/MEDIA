import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginHlsPlaylistRequest,
  buildHlsTranscodeArgs,
  buildSubtitleExtractArgs,
  endHlsPlaylistRequest,
  generateHlsPlaylist,
  hasInFlightHlsPlaylistRequest,
  isTranscodeComplete,
  normalizeAudioTracks,
  normalizeEmbeddedChapters,
  parseFfmpegPlaylist,
  FFPROBE_TIMEOUT_MS,
  prepareHlsResume,
  probeProcessOptions,
  pruneOldHlsSegments,
  pruneStaleTranscodeCache,
  shouldCompletePlaybackCloseStop,
  shouldStopTranscodeSession,
  waitForFirstSegment,
  startHlsTranscode,
  startHlsTranscodeWithFallback,
  type HlsSession,
} from "./ffmpeg.js";

describe("ffprobe scan bounds", () => {
  it("always applies a hard timeout and kill signal, even without an AbortSignal", () => {
    expect(probeProcessOptions()).toEqual({
      timeout: FFPROBE_TIMEOUT_MS,
      killSignal: "SIGKILL",
      maxBuffer: 8 * 1024 * 1024,
    });
  });

  it("keeps an optional caller signal alongside the timeout", () => {
    const controller = new AbortController();
    expect(probeProcessOptions(controller.signal)).toMatchObject({
      timeout: FFPROBE_TIMEOUT_MS,
      killSignal: "SIGKILL",
      signal: controller.signal,
    });
  });
});

describe("active transcode stop policy", () => {
  const now = 1_800_000_000_000;

  it("keeps recently accessed sessions alive for automatic cleanup", () => {
    expect(shouldStopTranscodeSession(now - 60_000, now)).toBe(false);
  });

  it("reaps sessions after the active-serving window", () => {
    expect(shouldStopTranscodeSession(now - 5 * 60_000 - 1, now)).toBe(true);
  });

});

describe("playback close stop grace", () => {
  const scheduledAt = 1_800_000_000_000;
  const session = { lastPlaylistAccess: scheduledAt - 1_000 } as unknown as HlsSession;

  it("stops the original session when nothing reclaims it", () => {
    expect(shouldCompletePlaybackCloseStop(session, session, scheduledAt)).toBe(true);
  });

  it("keeps a session that a returning player touched after close", () => {
    const resumed = { lastPlaylistAccess: scheduledAt + 500 } as unknown as HlsSession;
    expect(shouldCompletePlaybackCloseStop(resumed, session, scheduledAt)).toBe(false);
  });

  it("does not kill a replacement session with the same id", () => {
    const replacement = { lastPlaylistAccess: scheduledAt - 1_000 } as unknown as HlsSession;
    expect(shouldCompletePlaybackCloseStop(replacement, session, scheduledAt)).toBe(false);
  });

  it("defers close-stop while a master playlist request is still starting", () => {
    beginHlsPlaylistRequest("session-starting");
    expect(hasInFlightHlsPlaylistRequest("session-starting")).toBe(true);
    endHlsPlaylistRequest("session-starting");
    expect(hasInFlightHlsPlaylistRequest("session-starting")).toBe(false);
  });
});

describe("HLS transcode command arguments", () => {
  const base = {
    filePath: "/media/movie.mkv",
    outputDir: "/tmp/transcode-session",
    playlistPath: "/tmp/transcode-session/master.m3u8",
    segmentDuration: 6,
    quality: "720p" as const,
    sourceHeight: 1080,
  };

  it("keeps CPU encoding as the default path", () => {
    const args = buildHlsTranscodeArgs(base);
    expect(args).toEqual(expect.arrayContaining([
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "23",
      "-maxrate", "3500k",
      "-force_key_frames", "expr:gte(t,n_forced*6)",
    ]));
    expect(args.join(" ")).not.toContain("nvenc");
  });

  it("refuses to build a CPU 4K transcode", () => {
    expect(() => buildHlsTranscodeArgs({ ...base, quality: "2160p" }))
      .toThrow("4K transcoding requires a 4K-capable hardware encoder");
  });

  it("injects a hardware encoder plan without retaining CPU encoder flags", () => {
    const args = buildHlsTranscodeArgs({
      ...base,
      hardwarePlan: {
        backend: "nvenc",
        codec: "h264",
        encoder: "h264_nvenc",
        inputArgs: [],
        filter: "scale=-2:720,format=yuv420p",
        codecArgs: [
          "-c:v", "h264_nvenc",
          "-rc", "vbr",
          "-b:v", "2500k",
          "-force_key_frames", "expr:gte(t,n_forced*6)",
        ],
      },
    });
    expect(args).toEqual(expect.arrayContaining([
      "-vf", "scale=-2:720,format=yuv420p",
      "-c:v", "h264_nvenc",
      "-rc", "vbr",
      "-b:v", "2500k",
    ]));
    expect(args).not.toContain("libx264");
    expect(args).not.toContain("-crf");
  });
});

describe("subtitle extraction and burn-in arguments", () => {
  it("uses the output extension to preserve ASS styling or convert text to SRT", () => {
    expect(buildSubtitleExtractArgs("/movies/a.mkv", 4, "/tmp/a.ass")).toEqual(
      expect.arrayContaining(["-map", "0:4", "-f", "ass", "/tmp/a.ass"]),
    );
    expect(buildSubtitleExtractArgs("/movies/a.mkv", 2, "/tmp/a.srt")).toEqual(
      expect.arrayContaining(["-map", "0:2", "-f", "srt", "/tmp/a.srt"]),
    );
    expect(buildSubtitleExtractArgs("/movies/a.mkv", 3, "/tmp/a.vtt")).toEqual(
      expect.arrayContaining(["-map", "0:3", "-f", "webvtt", "/tmp/a.vtt"]),
    );
  });

  it("burns an embedded bitmap subtitle after scaling through the selected video filter", () => {
    const args = buildHlsTranscodeArgs({
      filePath: "/movies/a.mkv",
      outputDir: "/tmp/session",
      playlistPath: "/tmp/session/master.m3u8",
      segmentDuration: 6,
      quality: "720p",
      sourceHeight: 1080,
      burnSubtitle: { streamIndex: 4 },
    });
    expect(args).toEqual(expect.arrayContaining([
      "-map", "[vout]",
      "-filter_complex",
      "[0:v:0][0:4]overlay=eof_action=pass:shortest=0,scale=-2:720[vout]",
      "-sn",
    ]));
    expect(args).not.toContain("-vf");
  });

  it("keeps the hardware encoder filter after the subtitle overlay", () => {
    const args = buildHlsTranscodeArgs({
      filePath: "/movies/a.mkv",
      outputDir: "/tmp/session",
      playlistPath: "/tmp/session/master.m3u8",
      segmentDuration: 6,
      quality: "1080p",
      sourceHeight: 1080,
      burnSubtitle: { streamIndex: 3 },
      hardwarePlan: {
        backend: "vaapi",
        codec: "h264",
        encoder: "h264_vaapi",
        inputArgs: ["-init_hw_device", "vaapi=va:/dev/dri/renderD128", "-filter_hw_device", "va"],
        filter: "scale=-2:1080,format=nv12,hwupload",
        codecArgs: ["-c:v", "h264_vaapi", "-b:v", "5500k"],
      },
    });
    expect(args).toContain(
      "[0:v:0][0:3]overlay=eof_action=pass:shortest=0,scale=-2:1080,format=nv12,hwupload[vout]",
    );
    expect(args).toEqual(expect.arrayContaining(["-c:v", "h264_vaapi"]));
  });

  it("adds an external bitmap subtitle input and aligns its seek with the video", () => {
    const args = buildHlsTranscodeArgs({
      filePath: "/movies/a.mkv",
      outputDir: "/tmp/session",
      playlistPath: "/tmp/session/master.m3u8",
      segmentDuration: 6,
      quality: "1080p",
      sourceHeight: 1080,
      startSeconds: 123,
      burnSubtitle: { filePath: "/movies/a.idx" },
    });
    const firstInput = args.indexOf("-i");
    const secondInput = args.indexOf("-i", firstInput + 1);
    expect(args.slice(firstInput, secondInput)).toEqual(expect.arrayContaining([
      "-i", "/movies/a.mkv",
    ]));
    expect(args.slice(secondInput, secondInput + 4)).toEqual([
      "-i", "/movies/a.idx", "-map", "[vout]",
    ]);
    expect(args.filter((value) => value === "-ss")).toHaveLength(2);
    expect(args).toContain("[0:v:0][1:s:0]overlay=eof_action=pass:shortest=0,scale=-2:1080[vout]");
  });
});

describe("hardware transcode startup fallback", () => {
  it("refuses a 4K transcode when no hardware encoder is available", async () => {
    const dir = createTempHlsDir();
    const startTranscode = vi.fn();
    const result = await startHlsTranscodeWithFallback({
      sessionId: "session-4k",
      filePath: "/media/movie.mkv",
      outputDir: dir,
      segmentDuration: 6,
      quality: "2160p",
      sourceHeight: 2160,
      transcoding: { hardware_acceleration: "auto" },
    }, {
      resolveHardwarePlan: vi.fn(async () => null),
      startTranscode,
    });

    expect(startTranscode).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      session: null,
      ready: false,
      hardwareBackend: null,
      fallbackReason: "4K transcoding requires a 4K-capable hardware encoder",
    });
  });

  it("never falls back to CPU when a 4K hardware encoder fails", async () => {
    const dir = createTempHlsDir();
    const plan = {
      backend: "nvenc" as const,
      codec: "h264" as const,
      encoder: "h264_nvenc",
      inputArgs: [],
      filter: "scale=-2:2160,format=yuv420p",
      codecArgs: ["-c:v", "h264_nvenc"],
    };
    const session = {
      id: "session-4k",
      process: { exitCode: 1 },
      outputDir: dir,
      playlistPath: path.join(dir, "master.m3u8"),
      lastAccess: Date.now(),
      lastServedSegmentIndex: -1,
    } as unknown as HlsSession;
    const startTranscode = vi.fn(
      (..._args: Parameters<typeof startHlsTranscode>) => session,
    );
    const markFailed = vi.fn();
    const stopSession = vi.fn();

    const result = await startHlsTranscodeWithFallback({
      sessionId: "session-4k",
      filePath: "/media/movie.mkv",
      outputDir: dir,
      segmentDuration: 6,
      quality: "2160p",
      sourceHeight: 2160,
      transcoding: { hardware_acceleration: "nvenc" },
    }, {
      resolveHardwarePlan: vi.fn(async () => plan),
      startTranscode,
      waitForReady: vi.fn(async () => false),
      stopSession,
      markFailed,
    });

    expect(startTranscode).toHaveBeenCalledOnce();
    expect(startTranscode.mock.calls[0]?.[10]).toEqual(plan);
    expect(startTranscode.mock.calls.some((call) => call[10] == null)).toBe(false);
    expect(markFailed).toHaveBeenCalledWith("nvenc", expect.stringContaining("exited with code 1"));
    expect(stopSession).toHaveBeenCalledWith("session-4k");
    expect(result).toMatchObject({
      ready: false,
      hardwareBackend: "nvenc",
      fallbackReason: expect.stringContaining("exited with code 1"),
    });
  });

  it("retries CPU immediately when a hardware encoder fails before producing segments", async () => {
    const dir = createTempHlsDir();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plan = {
      backend: "nvenc" as const,
      codec: "h264" as const,
      encoder: "h264_nvenc",
      inputArgs: [],
      filter: "scale=-2:720,format=yuv420p",
      codecArgs: ["-c:v", "h264_nvenc"],
    };
    const session = {
      id: "session",
      process: { exitCode: 1 },
      outputDir: dir,
      playlistPath: path.join(dir, "master.m3u8"),
      lastAccess: Date.now(),
      lastServedSegmentIndex: -1,
    } as unknown as HlsSession;
    const startTranscode = vi.fn(
      (..._args: Parameters<typeof startHlsTranscode>) => session,
    );
    const waitForReady = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const markFailed = vi.fn();
    const stopSession = vi.fn();

    const result = await startHlsTranscodeWithFallback({
      sessionId: "session",
      filePath: "/media/movie.mkv",
      outputDir: dir,
      segmentDuration: 6,
      quality: "720p",
      sourceHeight: 1080,
      transcoding: { hardware_acceleration: "nvenc" },
      burnSubtitle: { streamIndex: 4 },
    }, {
      resolveHardwarePlan: vi.fn(async () => plan),
      startTranscode,
      waitForReady,
      stopSession,
      markFailed,
    });

    expect(startTranscode).toHaveBeenCalledTimes(2);
    expect(startTranscode.mock.calls[0]?.[10]).toEqual(plan);
    expect(startTranscode.mock.calls[1]?.[10]).toBeNull();
    expect(startTranscode.mock.calls[0]?.[11]).toEqual({ streamIndex: 4 });
    expect(startTranscode.mock.calls[1]?.[11]).toEqual({ streamIndex: 4 });
    expect(waitForReady).toHaveBeenCalledTimes(2);
    expect(stopSession).toHaveBeenCalledWith("session");
    expect(markFailed).toHaveBeenCalledWith("nvenc", expect.stringContaining("exited with code 1"));
    expect(result).toMatchObject({
      ready: true,
      hardwareBackend: null,
      fallbackReason: expect.stringContaining("exited with code 1"),
    });
    warn.mockRestore();
  });

  it("does not mark hardware failed when the accelerated encoder starts cleanly", async () => {
    const dir = createTempHlsDir();
    const plan = {
      backend: "videotoolbox" as const,
      codec: "h264" as const,
      encoder: "h264_videotoolbox",
      inputArgs: [],
      filter: "scale=-2:720,format=nv12",
      codecArgs: ["-c:v", "h264_videotoolbox"],
    };
    const session = {
      id: "session",
      process: null,
      outputDir: dir,
      playlistPath: path.join(dir, "master.m3u8"),
      lastAccess: Date.now(),
      lastPlaylistAccess: Date.now(),
      lastServedSegmentIndex: -1,
    } satisfies HlsSession;
    const startTranscode = vi.fn(
      (..._args: Parameters<typeof startHlsTranscode>) => session,
    );
    const markFailed = vi.fn();

    const result = await startHlsTranscodeWithFallback({
      sessionId: "session",
      filePath: "/media/movie.mkv",
      outputDir: dir,
      segmentDuration: 6,
      quality: "720p",
      transcoding: { hardware_acceleration: "videotoolbox" },
    }, {
      resolveHardwarePlan: vi.fn(async () => plan),
      startTranscode,
      waitForReady: vi.fn(async () => true),
      stopSession: vi.fn(),
      markFailed,
    });

    expect(startTranscode).toHaveBeenCalledOnce();
    expect(markFailed).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ready: true,
      hardwareBackend: "videotoolbox",
      fallbackReason: null,
    });
  });
});

describe("embedded chapters", () => {
  it("sorts and names chapter starts while rejecting duplicates and unusable times", () => {
    expect(normalizeEmbeddedChapters([
      { start_time: "10.725", tags: { TITLE: "  The heist  " } },
      { start_time: "0" },
      { start_time: "3.5" },
      { start_time: "10.725000" },
      { start_time: "30" },
      { start_time: "-1" },
      { start_time: "N/A" },
      { start_time: "" },
      {},
    ], 30_000)).toEqual([
      { startMs: 0, title: "Chapter 1" },
      { startMs: 3500, title: "Chapter 2" },
      { startMs: 10725, title: "The heist" },
    ]);
    expect(normalizeEmbeddedChapters(undefined, 30_000)).toEqual([]);
  });
});

describe("audio track probing", () => {
  it("keeps every audio stream in file order with selectable metadata", () => {
    expect(normalizeAudioTracks([
      { index: 0, codec_type: "video", codec_name: "h264" },
      {
        index: 2,
        codec_type: "audio",
        codec_name: "eac3",
        channels: 6,
        channel_layout: "5.1(side)",
        disposition: { default: 1, original: 1 },
        tags: { language: "eng", title: "English 5.1" },
      },
      {
        index: 4,
        codec_type: "audio",
        codec_name: "aac",
        channels: 2,
        channel_layout: "stereo",
        tags: { language: "spa", title: "Comentario" },
      },
      { index: 5, codec_type: "subtitle" },
    ])).toEqual([
      {
        index: 0,
        streamIndex: 2,
        language: "eng",
        title: "English 5.1",
        codec: "eac3",
        channels: 6,
        channelLayout: "5.1(side)",
        isDefault: true,
        isOriginal: true,
      },
      {
        index: 1,
        streamIndex: 4,
        language: "spa",
        title: "Comentario",
        codec: "aac",
        channels: 2,
        channelLayout: "stereo",
        isDefault: false,
        isOriginal: false,
      },
    ]);
    expect(normalizeAudioTracks(undefined)).toEqual([]);
  });
});

const tempDirs: string[] = [];

function createTempHlsDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-hls-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function writeSegments(dir: string, count: number): void {
  for (let i = 0; i < count; i++) {
    fs.writeFileSync(
      path.join(dir, `segment_${String(i).padStart(3, "0")}.ts`),
      "segment",
    );
  }
}

it("preserves completed preview sprites when pruning stale transcodes", () => {
  const root = createTempHlsDir();
  const thumbnails = path.join(root, "thumbnails");
  const transcode = path.join(root, "movie-1-720p-0");
  for (const dir of [thumbnails, transcode]) {
    fs.mkdirSync(dir);
    fs.utimesSync(dir, new Date(0), new Date(0));
  }
  expect(pruneStaleTranscodeCache(root)).toBe(1);
  expect(fs.existsSync(thumbnails)).toBe(true);
  expect(fs.existsSync(transcode)).toBe(false);
});

/**
 * Write an ffmpeg-style master.m3u8 alongside the segment files, mirroring
 * what real ffmpeg emits (accurate EXTINF, INDEPENDENT-SEGMENTS, EVENT type,
 * optional trailing ENDLIST).
 */
function writeFfmpegPlaylist(
  dir: string,
  count: number,
  options: {
    segmentDuration?: number;
    complete?: boolean;
    exitCode?: number | null;
    leadingDiscontinuity?: boolean;
  } = {},
): void {
  const dur = options.segmentDuration ?? 6;
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:6",
    // ffmpeg rounds the target duration up to a whole number of seconds.
    `#EXT-X-TARGETDURATION:${Math.ceil(dur)}`,
    "#EXT-X-MEDIA-SEQUENCE:0",
    "#EXT-X-PLAYLIST-TYPE:EVENT",
    "#EXT-X-INDEPENDENT-SEGMENTS",
  ];
  for (let i = 0; i < count; i++) {
    if (i === 0 && options.leadingDiscontinuity) {
      lines.push("#EXT-X-DISCONTINUITY");
    }
    lines.push(`#EXTINF:${dur.toFixed(6)},`);
    lines.push(`segment_${String(i).padStart(3, "0")}.ts`);
  }
  if (options.complete) {
    lines.push("#EXT-X-ENDLIST");
  }
  lines.push("");
  fs.writeFileSync(path.join(dir, "master.m3u8"), lines.join("\n"));

  if (options.exitCode !== undefined) {
    fs.writeFileSync(path.join(dir, ".exit-code"), String(options.exitCode ?? -1));
  }
}

describe("prepareHlsResume", () => {
  it("keeps finished segments and continues at the next index", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 3);
    writeFfmpegPlaylist(dir, 3, { segmentDuration: 6, complete: true, exitCode: 1 });
    fs.writeFileSync(path.join(dir, "segment_003.ts"), "");

    const resume = prepareHlsResume(dir);

    expect(resume).toEqual({ offsetSeconds: 18, startNumber: 3 });
    expect(fs.existsSync(path.join(dir, "segment_000.ts"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "segment_002.ts"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "segment_003.ts"))).toBe(false);
    expect(fs.existsSync(path.join(dir, ".exit-code"))).toBe(false);
    const playlist = fs.readFileSync(path.join(dir, "master.m3u8"), "utf-8");
    expect(playlist).toContain("segment_002.ts");
    expect(playlist).not.toContain("#EXT-X-ENDLIST");
    expect(playlist).not.toContain("segment_003.ts");
  });

  it("stops at the first missing segment so the sequence does not skip", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 2);
    writeFfmpegPlaylist(dir, 4, { segmentDuration: 4 });
    fs.writeFileSync(path.join(dir, "segment_003.ts"), "later");

    const resume = prepareHlsResume(dir);

    expect(resume).toEqual({ offsetSeconds: 8, startNumber: 2 });
    expect(fs.existsSync(path.join(dir, "segment_003.ts"))).toBe(false);
    const playlist = fs.readFileSync(path.join(dir, "master.m3u8"), "utf-8");
    expect(playlist).toContain("segment_001.ts");
    expect(playlist).not.toContain("segment_002.ts");
  });

  it("returns null when the directory has no playable segments", () => {
    const dir = createTempHlsDir();
    writeFfmpegPlaylist(dir, 1, { segmentDuration: 6 });
    expect(prepareHlsResume(dir)).toBeNull();
  });
});

describe("pruneOldHlsSegments", () => {
  it("keeps everything the client hasn't consumed yet, even far past the window size", () => {
    // FFmpeg has no realtime throttle and can encode well ahead of playback.
    // A client that just opened the stream (minSegmentIndex <= 0) must never
    // have segments pruned out from under it.
    const dir = createTempHlsDir();
    writeSegments(dir, 200);

    pruneOldHlsSegments(dir, 0);

    expect(fs.existsSync(path.join(dir, "segment_000.ts"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "segment_199.ts"))).toBe(true);
  });

  it("only deletes segments strictly older than the consumption floor", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 200);

    pruneOldHlsSegments(dir, 30);

    expect(fs.existsSync(path.join(dir, "segment_029.ts"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "segment_030.ts"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "segment_199.ts"))).toBe(true);
  });
});

describe("parseFfmpegPlaylist", () => {
  it("parses header, accurate per-segment durations, and endlist", () => {
    const parsed = parseFfmpegPlaylist(
      [
        "#EXTM3U",
        "#EXT-X-VERSION:6",
        "#EXT-X-TARGETDURATION:11",
        "#EXT-X-MEDIA-SEQUENCE:0",
        "#EXT-X-PLAYLIST-TYPE:EVENT",
        "#EXT-X-INDEPENDENT-SEGMENTS",
        "#EXT-X-DISCONTINUITY",
        "#EXTINF:10.416667,",
        "segment_000.ts",
        "#EXTINF:7.916667,",
        "segment_001.ts",
        "#EXT-X-ENDLIST",
        "",
      ].join("\n"),
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.hasEndList).toBe(true);
    expect(parsed!.header).toContain("#EXT-X-TARGETDURATION:11");
    expect(parsed!.header).toContain("#EXT-X-INDEPENDENT-SEGMENTS");
    expect(parsed!.segments).toHaveLength(2);
    expect(parsed!.segments[0].tags).toContain("#EXTINF:10.416667,");
    expect(parsed!.segments[0].tags).toContain("#EXT-X-DISCONTINUITY");
    expect(parsed!.segments[1].tags).toContain("#EXTINF:7.916667,");
  });

  it("returns null for a partial file caught mid-flush", () => {
    expect(parseFfmpegPlaylist("#EXT-X-VERSION:6\n")).toBeNull();
  });
});

describe("generateHlsPlaylist", () => {
  it("preserves ffmpeg's accurate per-segment durations instead of assuming 6.0s", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 3);
    // Real ffmpeg segments are 10.4s here, NOT the requested -hls_time of 6.
    writeFfmpegPlaylist(dir, 3, { segmentDuration: 10.416667 });

    const playlist = generateHlsPlaylist(dir, 6, true, -1);

    expect(playlist).toContain("#EXTINF:10.416667,");
    // Must NOT emit the old hardcoded 6.0 duration.
    expect(playlist).not.toContain("#EXTINF:6.0,");
    // Target duration comes from ffmpeg, not segmentDuration+1.
    expect(playlist).toContain("#EXT-X-TARGETDURATION:11");
    expect(playlist).toContain("#EXT-X-INDEPENDENT-SEGMENTS");
  });

  it("does not hide or prune segments ahead of a fresh client, even when encoding has raced far ahead", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 200);
    writeFfmpegPlaylist(dir, 200);

    // A fresh session: nothing served yet (lastServedSegmentIndex = -1).
    const playlist = generateHlsPlaylist(dir, 6, true, -1);

    expect(playlist).toContain("#EXT-X-MEDIA-SEQUENCE:0");
    expect(playlist).toContain("#EXT-X-PLAYLIST-TYPE:EVENT");
    expect(playlist).toContain("segment_000.ts");
    expect(fs.existsSync(path.join(dir, "segment_000.ts"))).toBe(true);
  });

  it("windows the playlist and prunes disk relative to what the client has actually requested", () => {
    const dir = createTempHlsDir();
    // Window is HLS_PLAYLIST_WINDOW_SEGMENTS (300). With 400 segments on disk
    // and client having consumed through 330, window trails consumption (30..).
    writeSegments(dir, 400);
    writeFfmpegPlaylist(dir, 400);

    const playlist = generateHlsPlaylist(dir, 6, true, 330);

    expect(playlist).toContain("#EXT-X-MEDIA-SEQUENCE:30");
    expect(playlist).not.toContain("segment_029.ts");
    expect(playlist).toContain("segment_030.ts");
    expect(playlist).toContain("segment_399.ts");
    expect(fs.existsSync(path.join(dir, "segment_029.ts"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "segment_030.ts"))).toBe(true);
  });

  it("drops a leading discontinuity on the first windowed segment", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 400);
    writeFfmpegPlaylist(dir, 400, { leadingDiscontinuity: true });

    const playlist = generateHlsPlaylist(dir, 6, true, 330);

    // The original leading discontinuity was on segment_000, which is now
    // pruned; the new first segment (030) must not carry a stray one.
    const firstSegIdx = playlist!.indexOf("segment_030.ts");
    const beforeFirstSeg = playlist!.slice(0, firstSegIdx);
    const lastDiscontinuity = beforeFirstSeg.lastIndexOf("#EXT-X-DISCONTINUITY");
    const lastExtinf = beforeFirstSeg.lastIndexOf("#EXTINF");
    // No discontinuity should appear between the header and the first segment's EXTINF.
    expect(lastDiscontinuity).toBeLessThan(lastExtinf);
  });

  it("only marks the playlist complete when ffmpeg wrote ENDLIST AND exited cleanly", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 5);
    // ffmpeg finished: ENDLIST present, exit code 0.
    writeFfmpegPlaylist(dir, 5, { complete: true, exitCode: 0 });

    const playlist = generateHlsPlaylist(dir, 6, false, 4);

    expect(playlist).toContain("#EXT-X-ENDLIST");
    expect(playlist).toContain("#EXT-X-PLAYLIST-TYPE:VOD");
  });

  it("never emits ENDLIST while the session is still in progress", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 5);
    // Even if ffmpeg's file happens to contain ENDLIST, an in-progress render
    // must stay an EVENT playlist so the client keeps reloading.
    writeFfmpegPlaylist(dir, 5, { complete: true, exitCode: 0 });

    const playlist = generateHlsPlaylist(dir, 6, true, 4);

    expect(playlist).not.toContain("#EXT-X-ENDLIST");
    expect(playlist).toContain("#EXT-X-PLAYLIST-TYPE:EVENT");
  });

  it("does NOT emit ENDLIST for a SIGTERM'd partial transcode (ffmpeg wrote ENDLIST but exited 255)", () => {
    const dir = createTempHlsDir();
    // ffmpeg was killed after 4 six-second segments (24s) of a 2-hour movie.
    // It flushed #EXT-X-ENDLIST on the way out and exit code is 255 (killed).
    writeSegments(dir, 4);
    writeFfmpegPlaylist(dir, 4, { complete: true, exitCode: 255, segmentDuration: 6 });

    const playlist = generateHlsPlaylist(dir, 6, false, 3, /* sourceDuration */ 7200);

    // Must NOT look finished — the client would otherwise stop at 24s forever.
    expect(playlist).not.toContain("#EXT-X-ENDLIST");
  });

  it("does NOT emit ENDLIST when the playlist doesn't cover the source, even on a clean exit", () => {
    const dir = createTempHlsDir();
    // Clean exit but only 24s produced of a 7200s movie (e.g. source read error).
    writeSegments(dir, 4);
    writeFfmpegPlaylist(dir, 4, { complete: true, exitCode: 0, segmentDuration: 6 });

    const playlist = generateHlsPlaylist(dir, 6, false, 3, 7200);

    expect(playlist).not.toContain("#EXT-X-ENDLIST");
  });

  it("emits ENDLIST when a clean transcode actually covers the source duration", () => {
    const dir = createTempHlsDir();
    // 5 x 6s = 30s produced for a 28s source → covers it.
    writeSegments(dir, 5);
    writeFfmpegPlaylist(dir, 5, { complete: true, exitCode: 0, segmentDuration: 6 });

    const playlist = generateHlsPlaylist(dir, 6, false, 4, 28);

    expect(playlist).toContain("#EXT-X-ENDLIST");
  });

  it("accounts for the session start offset when checking source coverage", () => {
    const dir = createTempHlsDir();
    // Session started at -ss 7000 of a 7200s movie → only 200s remain.
    fs.writeFileSync(path.join(dir, ".start-offset"), JSON.stringify(7000));
    // ~204s produced (34 x 6s) covers the remaining 200s.
    writeSegments(dir, 34);
    writeFfmpegPlaylist(dir, 34, { complete: true, exitCode: 0, segmentDuration: 6 });

    const playlist = generateHlsPlaylist(dir, 6, false, 33, 7200);

    expect(playlist).toContain("#EXT-X-ENDLIST");
  });
});

describe("isTranscodeComplete", () => {
  it("is false for a SIGTERM'd partial transcode", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 4);
    writeFfmpegPlaylist(dir, 4, { complete: true, exitCode: 255, segmentDuration: 6 });
    expect(isTranscodeComplete(dir, 7200)).toBe(false);
  });

  it("is false when produced duration is short of the source", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 4);
    writeFfmpegPlaylist(dir, 4, { complete: true, exitCode: 0, segmentDuration: 6 });
    expect(isTranscodeComplete(dir, 7200)).toBe(false);
  });

  it("is true for a clean transcode that covers the source", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 5);
    writeFfmpegPlaylist(dir, 5, { complete: true, exitCode: 0, segmentDuration: 6 });
    expect(isTranscodeComplete(dir, 28)).toBe(true);
  });

  it("is true when source duration is unknown but ffmpeg exited cleanly", () => {
    const dir = createTempHlsDir();
    writeSegments(dir, 5);
    writeFfmpegPlaylist(dir, 5, { complete: true, exitCode: 0, segmentDuration: 6 });
    expect(isTranscodeComplete(dir, 0)).toBe(true);
  });
});

describe("waitForFirstSegment", () => {
  it("accepts a completed one-segment HLS playlist", async () => {
    const dir = createTempHlsDir();
    fs.writeFileSync(path.join(dir, "segment_000.ts"), "segment");
    fs.writeFileSync(
      path.join(dir, "master.m3u8"),
      [
        "#EXTM3U",
        "#EXT-X-TARGETDURATION:6",
        "#EXTINF:3.0,",
        "segment_000.ts",
        "#EXT-X-ENDLIST",
        "",
      ].join("\n"),
    );

    await expect(waitForFirstSegment(dir, 1, 2)).resolves.toBe(true);
  });

  it("fails immediately when the encoder exits without producing segments", async () => {
    const dir = createTempHlsDir();
    const startedAt = Date.now();
    await expect(waitForFirstSegment(dir, 5_000, 2, () => false)).resolves.toBe(false);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });
});
