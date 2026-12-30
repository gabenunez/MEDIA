import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import {
  libraries,
  mediaItems,
  movieFiles,
  profiles,
  tvEpisodes,
  tvSeasons,
  watchProgress,
} from "../db/schema.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { transcodeSessionTracker } from "../utils/transcode-session-tracker.js";
import {
  PLAYBACK_PRESENCE_TTL_MS,
  playbackPresenceTracker,
} from "../services/playback-presence.js";
import { settingsRoutes } from "./settings.js";

function configurePlaybackProfiles(db: DatabaseInstance) {
  db.update(profiles)
    .set({ isConfigured: true, name: "Gabe" })
    .where(eq(profiles.id, 1))
    .run();
  db.insert(profiles).values([
    { id: 2, name: "Sam", avatarColor: "amber", isChild: false },
    { id: 3, name: "Maya", avatarColor: "violet", isChild: true },
  ]).run();
}

describe("playback activity settings route", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;

  beforeEach(async () => {
    transcodeSessionTracker.clear();
    playbackPresenceTracker.clear();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-playback-activity-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;

    const config: AppConfig = {
      server: { port: 8096, host: "0.0.0.0" },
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
    };
    const manager = { get: () => config } as unknown as ConfigManager;

    db.insert(libraries).values({ id: 1, name: "Movies", path: dir, type: "movies" }).run();
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "Owner Movie" },
      { id: 2, libraryId: 1, type: "movie", title: "Adult Movie" },
      { id: 3, libraryId: 1, type: "movie", title: "Kids Movie" },
    ]).run();
    db.insert(movieFiles).values([
      { id: 10, mediaItemId: 1, filePath: path.join(dir, "owner.mkv"), durationMs: 60_000 },
      { id: 20, mediaItemId: 2, filePath: path.join(dir, "adult.mkv"), durationMs: 60_000 },
      { id: 30, mediaItemId: 3, filePath: path.join(dir, "kids.mkv"), durationMs: 60_000 },
    ]).run();

    app = Fastify();
    await settingsRoutes(
      app,
      db,
      manager,
      {} as ScannerService,
      {} as MetadataService,
      {} as ThemeService,
    );
  });

  afterEach(async () => {
    transcodeSessionTracker.clear();
    playbackPresenceTracker.clear();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("hides profile labels when profiles have not been configured", async () => {
    const updatedAt = new Date(Math.floor((Date.now() - 5_000) / 1_000) * 1_000);
    db.insert(watchProgress).values({
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      positionMs: 30_000,
      durationMs: 60_000,
      updatedAt,
    }).run();

    const response = await app.inject({ url: "/api/settings/playback-activity", headers: { cookie: "media_profile=1" } });

    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.json()).toMatchObject({
      watchStatus: {
        profilesIncluded: false,
        items: [
          expect.objectContaining({
            title: "Owner Movie",
            percent: 50,
            updatedAt: updatedAt.toISOString(),
          }),
        ],
      },
    });
  });

  it("includes open playing and paused devices even without fresh saved progress", async () => {
    configurePlaybackProfiles(db);
    db.insert(mediaItems).values([
      { id: 4, libraryId: 1, type: "movie", title: "Old Movie" },
      { id: 5, libraryId: 1, type: "movie", title: "Fresh Pause" },
    ]).run();
    db.insert(movieFiles).values([
      {
        id: 40,
        mediaItemId: 4,
        filePath: path.join(dir, "old.mkv"),
        durationMs: 60_000,
      },
      {
        id: 50,
        mediaItemId: 5,
        filePath: path.join(dir, "fresh-pause.mkv"),
        durationMs: 90_000,
      },
    ]).run();
    const now = Date.now();
    db.insert(watchProgress).values({
      profileId: 1,
      itemType: "movie",
      itemId: 40,
      positionMs: 15_000,
      durationMs: 60_000,
      updatedAt: new Date(now - 2 * 60 * 60_000),
    }).run();

    playbackPresenceTracker.heartbeat({
      sessionId: "paused-old-progress",
      profileId: 1,
      itemType: "movie",
      itemId: 40,
      state: "paused",
      nowMs: now,
    });
    playbackPresenceTracker.heartbeat({
      sessionId: "paused-without-progress",
      profileId: 1,
      itemType: "movie",
      itemId: 50,
      state: "paused",
      nowMs: now - 1_000,
    });
    playbackPresenceTracker.heartbeat({
      sessionId: "playing-without-progress",
      profileId: 2,
      itemType: "movie",
      itemId: 20,
      state: "playing",
      nowMs: now - 500,
    });
    playbackPresenceTracker.heartbeat({
      sessionId: "expired-paused",
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      state: "paused",
      nowMs: now - PLAYBACK_PRESENCE_TTL_MS - 1_000,
    });

    const response = await app.inject({ url: "/api/settings/playback-activity", headers: { cookie: "media_profile=1" } });

    expect(response.statusCode).toBe(200);
    expect(response.json().watchStatus.items).toEqual([
      expect.objectContaining({
        title: "Old Movie",
        playbackState: "paused",
        presenceUpdatedAt: new Date(now).toISOString(),
        positionMs: 15_000,
      }),
      expect.objectContaining({
        title: "Adult Movie",
        playbackState: "playing",
        presenceUpdatedAt: new Date(now - 500).toISOString(),
        positionMs: 0,
      }),
      expect.objectContaining({
        title: "Fresh Pause",
        playbackState: "paused",
        presenceUpdatedAt: new Date(now - 1_000).toISOString(),
        positionMs: 0,
        percent: 0,
      }),
    ]);
  });

  it("resolves a paused episode even before it has a watch progress row", async () => {
    configurePlaybackProfiles(db);
    db.insert(mediaItems).values({
      id: 6,
      libraryId: 1,
      type: "tv",
      title: "Paused Series",
      backdropPath: "/api/images/series-backdrop.jpg",
    }).run();
    db.insert(tvSeasons).values({
      id: 7,
      mediaItemId: 6,
      seasonNumber: 2,
    }).run();
    db.insert(tvEpisodes).values({
      id: 70,
      seasonId: 7,
      episodeNumber: 4,
      title: "Open on the TV",
      filePath: path.join(dir, "paused-episode.mkv"),
      durationMs: 120_000,
      stillPath: "/api/images/episode-still.jpg",
    }).run();
    playbackPresenceTracker.heartbeat({
      sessionId: "paused-episode-session",
      profileId: 1,
      itemType: "episode",
      itemId: 70,
      state: "paused",
    });

    const response = await app.inject({ url: "/api/settings/playback-activity", headers: { cookie: "media_profile=1" } });

    expect(response.statusCode).toBe(200);
    expect(response.json().watchStatus.items).toEqual([
      expect.objectContaining({
        itemType: "episode",
        itemId: 70,
        title: "Paused Series",
        subtitle: "S2E4 · Open on the TV",
        posterPath: "/api/images/episode-still.jpg",
        durationMs: 120_000,
        positionMs: 0,
        percent: 0,
        playbackState: "paused",
      }),
    ]);
  });

  it("omits an open session as soon as its device closes it", async () => {
    configurePlaybackProfiles(db);
    playbackPresenceTracker.heartbeat({
      sessionId: "closed-session",
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      state: "paused",
    });

    const open = await app.inject({ url: "/api/settings/playback-activity", headers: { cookie: "media_profile=1" } });
    expect(open.json().watchStatus.items).toEqual([
      expect.objectContaining({ title: "Owner Movie", playbackState: "paused" }),
    ]);

    playbackPresenceTracker.close("closed-session", 1);
    const closed = await app.inject({ url: "/api/settings/playback-activity", headers: { cookie: "media_profile=1" } });
    expect(closed.json().watchStatus.items).toEqual([]);
  });

  it("lists every profile for owners and adults but rejects kids profiles", async () => {
    db.update(profiles)
      .set({ isConfigured: true, name: "Gabe" })
      .where(eq(profiles.id, 1))
      .run();
    db.insert(profiles).values([
      { id: 2, name: "Sam", avatarColor: "amber", isChild: false },
      { id: 3, name: "Maya", avatarColor: "violet", isChild: true },
    ]).run();
    db.insert(mediaItems).values({
      id: 4,
      libraryId: 1,
      type: "movie",
      title: "Old Movie",
    }).run();
    db.insert(movieFiles).values({
      id: 40,
      mediaItemId: 4,
      filePath: path.join(dir, "old.mkv"),
      durationMs: 60_000,
    }).run();
    const now = Date.now();
    db.insert(watchProgress).values([
      {
        profileId: 1,
        itemType: "movie",
        itemId: 10,
        positionMs: 30_000,
        durationMs: 60_000,
        updatedAt: new Date(now - 15_000),
      },
      {
        profileId: 2,
        itemType: "movie",
        itemId: 20,
        positionMs: 15_000,
        durationMs: 60_000,
        updatedAt: new Date(now - 5_000),
      },
      {
        profileId: 3,
        itemType: "movie",
        itemId: 30,
        positionMs: 45_000,
        durationMs: 60_000,
        updatedAt: new Date(now - 10_000),
      },
      {
        profileId: 1,
        itemType: "movie",
        itemId: 40,
        positionMs: 30_000,
        durationMs: 60_000,
        updatedAt: new Date(now - 2 * 60 * 60_000),
      },
    ]).run();

    transcodeSessionTracker.start("movie-10-720p-0", {
      kind: "transcode",
      quality: "720p",
      encoder: "libx264",
      mediaType: "movie",
      fileId: 10,
      title: "Owner Movie",
    });
    transcodeSessionTracker.markActive("movie-10-720p-0");

    const owner = await app.inject({ url: "/api/settings/playback-activity", headers: { cookie: "media_profile=1" } });
    expect(owner.statusCode).toBe(200);
    const ownerBody = owner.json();
    expect(ownerBody.watchStatus.profilesIncluded).toBe(true);
    expect(ownerBody.watchStatus.items.map((item: { profile: { name: string } }) => item.profile.name))
      .toEqual(["Sam", "Maya", "Gabe"]);
    expect(ownerBody.watchStatus.items.map((item: { title: string }) => item.title))
      .not.toContain("Old Movie");
    expect(ownerBody.watchStatus.activityWindowMs).toBe(30_000);
    expect(ownerBody.transcodeSessions.sessions[0]).toMatchObject({
      id: "movie-10-720p-0",
      kind: "transcode",
      mediaType: "movie",
      fileId: 10,
    });

    const adult = await app.inject({
      method: "GET",
      url: "/api/settings/playback-activity",
      headers: { cookie: "media_profile=2" },
    });
    expect(adult.statusCode).toBe(200);

    const child = await app.inject({
      method: "GET",
      url: "/api/settings/playback-activity",
      headers: { cookie: "media_profile=3" },
    });
    expect(child.statusCode).toBe(403);
    expect(child.json()).toEqual({ error: "Adult profile required" });
  });
});
