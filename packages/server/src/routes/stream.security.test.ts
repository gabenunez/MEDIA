import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { AuthService } from "../services/auth.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import type { SubtitleService } from "../services/subtitles.js";
import type { ThumbnailBackfill } from "../services/thumbnail-backfill.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import { libraries, mediaItems, tvEpisodes, tvSeasons } from "../db/schema.js";
import { thumbnailCacheDir } from "../utils/thumbnails.js";
import { streamRoutes, subtitleRoutes } from "./stream.js";

describe("stream input validation", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-stream-security-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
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
    const auth = {
      verifyCastToken: () => false,
    } as unknown as AuthService;
    app = Fastify();
    await streamRoutes(
      app,
      db,
      config,
      {} as ThumbnailBackfill,
      {} as FanartArtworkService,
      auth,
    );
    await subtitleRoutes(app, db, {} as SubtitleService, auth);
  });

  afterEach(async () => {
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects malformed file ids and media types before building cache paths", async () => {
    for (const url of [
      "/api/stream/10foo/info?type=movie",
      "/api/stream/10/info?type=../../outside",
      "/api/stream/10/thumbnails/thumbs.vtt?type=episode%2F..%2Foutside",
      "/api/stream/10?type=anything",
      "/api/stream/10/hls/master.m3u8?type=anything",
      "/api/stream/10/hls/segment_0.ts?type=anything",
      "/api/subtitles/10foo",
    ]) {
      expect((await app.inject({ url })).statusCode, url).toBe(400);
    }
  });

  it("does not accept an unverified cast token as segment authorization", async () => {
    const response = await app.inject({
      url: "/api/stream/10/hls/segment_0.ts?type=movie&castToken=not-valid",
    });
    expect(response.statusCode).toBe(404);
  });

  it("serves the cached sprite through the format-neutral artwork URL", async () => {
    const videoPath = path.join(dir, "episode.mkv");
    fs.writeFileSync(videoPath, "video fixture");
    db.insert(libraries).values({
      id: 1,
      name: "TV",
      type: "tv",
      path: path.join(dir, "tv"),
    }).run();
    db.insert(mediaItems).values({
      id: 1,
      libraryId: 1,
      type: "tv",
      title: "Example Show",
    }).run();
    db.insert(tvSeasons).values({
      id: 1,
      mediaItemId: 1,
      seasonNumber: 1,
    }).run();
    db.insert(tvEpisodes).values({
      id: 21,
      seasonId: 1,
      episodeNumber: 1,
      filePath: videoPath,
      durationMs: 42 * 60_000,
    }).run();

    const cacheDir = thumbnailCacheDir(
      path.join(dir, "cache"),
      "episode",
      21,
    );
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(path.join(cacheDir, "thumbs.vtt"), "WEBVTT\n");
    fs.writeFileSync(path.join(cacheDir, "sprite.webp"), Buffer.from("RIFF----WEBP"));

    const response = await app.inject({
      url: "/api/stream/21/thumbnails/sprite?type=episode",
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("image/webp");
    expect(response.rawPayload).toEqual(Buffer.from("RIFF----WEBP"));
  });
});
