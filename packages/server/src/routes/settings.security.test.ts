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
import { profiles } from "../db/schema.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { settingsRoutes } from "./settings.js";

describe("settings filesystem route authorization", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-settings-security-"));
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
      movieRatingLimit: "PG",
      tvRatingLimit: "TV-PG",
    }).run();
    db.insert(profiles).values({
      id: 3,
      name: "Adult",
      avatarColor: "cyan",
      isChild: false,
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
    const manager = {
      get: () => config,
      setIncludeBetaReleases: vi.fn(),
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
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("keeps filesystem browsing and container paths adult-only", async () => {
    const child = { cookie: "media_profile=2" };
    expect((await app.inject({ url: `/api/browse?path=${encodeURIComponent(dir)}`, headers: child })).statusCode).toBe(403);
    expect((await app.inject({
      method: "POST",
      url: "/api/browse/validate",
      headers: child,
      payload: { path: dir },
    })).statusCode).toBe(403);
    expect((await app.inject({ url: "/api/library-environment", headers: child })).statusCode).toBe(403);

    const owner = { cookie: "media_profile=1" };
    expect((await app.inject({ url: `/api/browse?path=${encodeURIComponent(dir)}`, headers: owner })).statusCode).toBe(200);
    expect((await app.inject({ url: "/api/library-environment", headers: owner })).statusCode).toBe(200);
  });

  it("limits server update preferences to the owner profile", async () => {
    for (const profileId of [2, 3]) {
      const response = await app.inject({
        method: "PUT",
        url: "/api/settings/updates",
        headers: { cookie: `media_profile=${profileId}` },
        payload: { include_beta_releases: true },
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: "Only the server owner can manage server updates",
      });
    }

    const owner = await app.inject({
      method: "PUT",
      url: "/api/settings/updates",
      headers: { cookie: "media_profile=1" },
      payload: { include_beta_releases: true },
    });
    expect(owner.statusCode).toBe(200);
    expect(owner.json()).toEqual({ success: true, includeBetaReleases: true });
  });
});
