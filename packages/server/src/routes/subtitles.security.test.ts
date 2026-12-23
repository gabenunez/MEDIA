import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles, profiles, subtitles } from "../db/schema.js";
import { SubtitleService } from "../services/subtitles.js";
import { subtitleRoutes } from "./stream.js";
import { subtitleSearchRoutes } from "./subtitles-search.js";

describe("subtitle authorization", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;
  let restrictedSubtitleId: number;
  let allowedSubtitleId: number;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-subtitle-security-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    db.update(profiles).set({ isConfigured: true, name: "Owner" })
      .where(eq(profiles.id, 1)).run();
    db.insert(profiles).values({
      id: 2,
      name: "Child",
      avatarColor: "amber",
      isChild: true,
      movieRatingLimit: "G",
      tvRatingLimit: "TV-Y",
    }).run();
    db.insert(libraries).values({ id: 1, name: "Movies", path: dir, type: "movies" }).run();
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "Allowed Movie", contentRating: "G" },
      { id: 2, libraryId: 1, type: "movie", title: "Restricted Movie", contentRating: "R" },
    ]).run();
    db.insert(movieFiles).values([
      { id: 10, mediaItemId: 1, filePath: path.join(dir, "allowed.mkv"), durationMs: 60_000 },
      { id: 20, mediaItemId: 2, filePath: path.join(dir, "restricted.mkv"), durationMs: 60_000 },
    ]).run();
    fs.writeFileSync(path.join(dir, "allowed.mkv"), "video");
    fs.writeFileSync(path.join(dir, "restricted.mkv"), "video");
    const allowedPath = path.join(dir, "allowed.vtt");
    const restrictedPath = path.join(dir, "restricted.vtt");
    const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n";
    fs.writeFileSync(allowedPath, vtt);
    fs.writeFileSync(restrictedPath, vtt);
    allowedSubtitleId = db.insert(subtitles).values({
      movieFileId: 10,
      language: "English",
      label: "Allowed",
      source: "external",
      pathOrIndex: allowedPath,
    }).returning().get().id;
    restrictedSubtitleId = db.insert(subtitles).values({
      movieFileId: 20,
      language: "English",
      label: "Restricted",
      source: "external",
      pathOrIndex: restrictedPath,
    }).returning().get().id;

    const config = {
      server: { port: 8096, host: "127.0.0.1" },
      libraries: [],
      metadata: { tmdb_api_key: "", language: "en-US" },
      transcoding: {
        enabled: true,
        hls_segment_duration: 6,
        cache_dir: path.join(dir, "transcode"),
        hardware_acceleration: "auto",
      },
      data_dir: dir,
      subtitles: {},
      updates: { include_beta: false },
    } as AppConfig;
    const manager = { get: () => config } as ConfigManager;
    const service = new SubtitleService(db, config);
    app = Fastify();
    await subtitleRoutes(app, db, service);
    await subtitleSearchRoutes(app, db, manager, service);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("blocks a child profile from listing, searching, downloading, reading, or deleting restricted subtitles", async () => {
    const headers = { cookie: "media_profile=2" };
    expect((await app.inject({ url: "/api/subtitles/list?fileId=20&type=movie", headers })).statusCode).toBe(404);
    expect((await app.inject({ url: "/api/subtitles/search?fileId=20&type=movie", headers })).statusCode).toBe(404);
    expect((await app.inject({
      method: "POST",
      url: "/api/subtitles/download",
      headers,
      payload: { fileId: 20, type: "movie", downloadToken: "A".repeat(32) },
    })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/subtitles/${restrictedSubtitleId}`, headers })).statusCode).toBe(404);
    expect((await app.inject({
      method: "DELETE",
      url: `/api/subtitles/${restrictedSubtitleId}`,
      headers,
    })).statusCode).toBe(404);
    expect(await db.query.subtitles.findFirst({
      where: eq(subtitles.id, restrictedSubtitleId),
    })).toBeTruthy();
  });

  it("keeps subtitles available for media the active profile may access", async () => {
    const headers = { cookie: "media_profile=2" };
    const list = await app.inject({ url: "/api/subtitles/list?fileId=10&type=movie", headers });
    expect(list.statusCode).toBe(200);
    expect(list.json().tracks).toEqual([
      expect.objectContaining({ id: allowedSubtitleId, label: "Allowed" }),
    ]);

    const content = await app.inject({
      url: `/api/subtitles/${allowedSubtitleId}`,
      headers,
    });
    expect(content.statusCode).toBe(200);
    expect(content.body).toContain("Hello");
  });

  it("ignores client-supplied provider URLs and requires a server-issued search token", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const response = await app.inject({
      method: "POST",
      url: "/api/subtitles/download",
      headers: { cookie: "media_profile=2" },
      payload: {
        fileId: 10,
        type: "movie",
        provider: "wyzie",
        wyzieUrl: "https://attacker.example/subtitle.srt",
        wyzieId: "attacker",
        language: "en",
        release: "attacker",
      },
    });
    expect(response.statusCode).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects malformed ids and types", async () => {
    expect((await app.inject({ url: "/api/subtitles/list?fileId=10foo&type=movie" })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/subtitles/list?fileId=10&type=other" })).statusCode).toBe(400);
  });
});
