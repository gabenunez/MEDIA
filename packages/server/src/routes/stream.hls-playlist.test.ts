import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { AuthService } from "../services/auth.js";
import type { ThumbnailBackfill } from "../services/thumbnail-backfill.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles } from "../db/schema.js";

const playlistBody = "#EXTM3U\n#EXT-X-VERSION:6\n#EXTINF:6.0,\nsegment_000.ts\n";

vi.mock("../utils/ffmpeg.js", () => ({
  annotateHlsSession: vi.fn(),
  cancelScheduledHlsSessionStop: vi.fn(),
  markHlsSessionActive: vi.fn(),
  startHlsTranscodeWithFallback: vi.fn(),
  startHlsRemux: vi.fn(),
  resolveHlsSession: vi.fn(() => ({
    id: "session",
    process: { exitCode: null },
    outputDir: "/tmp/hls",
    playlistPath: "/tmp/hls/master.m3u8",
    lastAccess: Date.now(),
    lastPlaylistAccess: Date.now(),
    lastServedSegmentIndex: -1,
  })),
  generateHlsPlaylist: vi.fn(() => playlistBody),
  parseHlsSegmentIndex: vi.fn(() => 0),
  isTranscodeInProgress: vi.fn(() => true),
  isTranscodeComplete: vi.fn(() => false),
  waitForFirstSegment: vi.fn(async () => true),
  waitForHlsSegment: vi.fn(async () => true),
  prepareHlsResume: vi.fn(() => null),
  getHlsSession: vi.fn(() => undefined),
  scheduleStopTranscodeSessionsForFile: vi.fn(),
  stopTranscodeSessionsForFile: vi.fn(),
  touchHlsSessionPlaylist: vi.fn(),
  probeFile: vi.fn(async () => ({
    durationMs: 60_000,
    height: 1080,
    width: 1920,
    videoCodec: "h264",
    audioCodec: "aac",
    audioStreamIndex: 1,
    audioTracks: [],
    dynamicRange: null,
  })),
  stopHlsSession: vi.fn(),
  isHlsSessionOwnedByOtherProcess: vi.fn(() => false),
  recordHlsServedSegment: vi.fn(),
}));

vi.mock("../services/profiles.js", () => ({
  ProfileService: class {
    async current() {
      return { id: 1, isChild: false };
    }
    canAccessFile() {
      return true;
    }
  },
}));

import { streamRoutes } from "./stream.js";
import {
  cancelScheduledHlsSessionStop,
  scheduleStopTranscodeSessionsForFile,
  stopTranscodeSessionsForFile,
  touchHlsSessionPlaylist,
} from "../utils/ffmpeg.js";

describe("HLS master playlist response", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-hls-playlist-"));
    const filePath = path.join(dir, "movie.mkv");
    fs.writeFileSync(filePath, "video");
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    db.insert(libraries).values({ id: 1, name: "Movies", type: "movies", path: dir }).run();
    db.insert(mediaItems).values({ id: 1, libraryId: 1, title: "Movie", type: "movie" }).run();
    db.insert(movieFiles).values({
      id: 10,
      mediaItemId: 1,
      filePath,
      durationMs: 60_000,
      height: 1080,
      width: 1920,
      videoCodec: "h264",
      audioCodec: "aac",
    }).run();

    const config = {
      server: { port: 8096, host: "127.0.0.1" },
      libraries: [],
      metadata: { tmdb_api_key: "", language: "en-US" },
      transcoding: {
        enabled: true,
        hls_segment_duration: 6,
        cache_dir: path.join(dir, "cache"),
        hardware_acceleration: "auto",
      },
      data_dir: dir,
      subtitles: {},
      updates: { include_beta: false },
    } as AppConfig;
    app = Fastify();
    await streamRoutes(
      app,
      db,
      config,
      { beginStream: () => () => {} } as unknown as ThumbnailBackfill,
      {} as FanartArtworkService,
      { verifyCastToken: () => false } as unknown as AuthService,
    );
  });

  afterEach(async () => {
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("sends the generated playlist body and rewrites segment URIs", async () => {
    vi.mocked(cancelScheduledHlsSessionStop).mockClear();
    vi.mocked(touchHlsSessionPlaylist).mockClear();
    const response = await app.inject({
      url: "/api/stream/10/hls/master.m3u8?type=movie&quality=remux&start=0",
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/vnd.apple.mpegurl");
    expect(response.body).toContain("#EXTM3U");
    expect(response.body).toContain("segment_000.ts?type=movie&quality=remux&start=0");
    expect(cancelScheduledHlsSessionStop).toHaveBeenCalledWith("movie-10-remux-0");
    expect(touchHlsSessionPlaylist).toHaveBeenCalledWith("movie-10-remux-0");
  });

  it("gracefully schedules active remux sessions to stop when the viewer closes playback", async () => {
    vi.mocked(scheduleStopTranscodeSessionsForFile).mockClear();
    const response = await app.inject({
      method: "POST",
      url: "/api/stream/10/stop",
      payload: { type: "movie" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true });
    expect(scheduleStopTranscodeSessionsForFile).toHaveBeenCalledWith(
      path.join(dir, "cache"),
      "movie",
      10,
    );
  });
});
