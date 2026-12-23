import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { transcodeSessionTracker } from "../utils/transcode-session-tracker.js";
import { settingsRoutes } from "./settings.js";

describe("transcode session settings routes", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;
  let includeBetaReleases: boolean;

  beforeEach(async () => {
    transcodeSessionTracker.clear();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-session-routes-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    includeBetaReleases = false;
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
    const manager = {
      get: () => config,
      setIncludeBetaReleases: (enabled: boolean) => {
        includeBetaReleases = enabled;
        config.updates = { include_beta: enabled };
      },
    } as unknown as ConfigManager;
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
    vi.unstubAllEnvs();
    transcodeSessionTracker.clear();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("reports container library guidance and already-shared media folders", async () => {
    vi.stubEnv("MEDIA_CONTAINER", "1");
    const response = await app.inject("/api/library-environment");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ container: true });
    expect(Array.isArray(response.json().mediaFolders)).toBe(true);
  });

  it("saves the beta release preference and validates input", async () => {
    const enabled = await app.inject({
      method: "PUT",
      url: "/api/settings/updates",
      payload: { include_beta_releases: true },
    });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json()).toEqual({ success: true, includeBetaReleases: true });
    expect(includeBetaReleases).toBe(true);

    const disabled = await app.inject({
      method: "PUT",
      url: "/api/settings/updates",
      payload: { include_beta_releases: false },
    });
    expect(disabled.statusCode).toBe(200);
    expect(includeBetaReleases).toBe(false);

    const invalid = await app.inject({
      method: "PUT",
      url: "/api/settings/updates",
      payload: { include_beta_releases: "yes" },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: "include_beta_releases must be a boolean" });
  });

  it("returns active and recent playback session telemetry", async () => {
    transcodeSessionTracker.start("episode-7-1080p-42", {
      kind: "transcode",
      quality: "1080p",
      encoder: "h264_videotoolbox",
      hardwareAccelerated: true,
      hardwareBackend: "videotoolbox",
      mediaType: "episode",
      fileId: 7,
      title: "Severance",
      episodeLabel: "S01E02 · Half Loop",
      audioTrackIndex: 1,
      audioTrackLabel: "French · E-AC-3",
      startSeconds: 42,
      sourceDurationSeconds: 300,
    });
    transcodeSessionTracker.markActive("episode-7-1080p-42");

    const response = await app.inject("/api/settings/transcode-sessions");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      activeCount: 1,
      hardwareActiveCount: 1,
      limit: 4,
      sessions: [
        {
          id: "episode-7-1080p-42",
          phase: "active",
          encoder: "h264_videotoolbox",
          title: "Severance",
          episodeLabel: "S01E02 · Half Loop",
        },
      ],
    });
  });

  it("validates session ids and reserves stop for live encoder processes", async () => {
    expect(
      (await app.inject({
        method: "DELETE",
        url: "/api/settings/transcode-sessions/not%20valid",
      })).statusCode,
    ).toBe(400);
    const missing = await app.inject({
      method: "DELETE",
      url: "/api/settings/transcode-sessions/movie-1-720p-0",
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "Transcode session is not active" });
    expect(
      (await app.inject({
        method: "POST",
        url: "/api/settings/transcode-sessions/stop-all",
      })).statusCode,
    ).toBe(200);
  });
});
