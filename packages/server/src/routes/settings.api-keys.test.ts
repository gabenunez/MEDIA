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
import { settingsRoutes } from "./settings.js";

describe("API key settings routes", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;
  let config: AppConfig;
  let metadata: { setApiKey: ReturnType<typeof vi.fn>; isConfigured: () => boolean };
  let scanner: { refreshMetadata: ReturnType<typeof vi.fn> };
  let configManager: {
    get: () => AppConfig;
    setFanartApiKey: ReturnType<typeof vi.fn>;
    setOpenSubtitlesApiKey: ReturnType<typeof vi.fn>;
    setWyzieApiKey: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-api-key-routes-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    config = {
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
    let tmdbConfigured = false;
    metadata = {
      setApiKey: vi.fn((key: string) => {
        tmdbConfigured = Boolean(key.trim() && key.trim() !== "YOUR_KEY_HERE");
      }),
      isConfigured: () => tmdbConfigured,
    };
    scanner = {
      refreshMetadata: vi.fn().mockResolvedValue({ updated: 0, skipped: 0 }),
    };
    configManager = {
      get: () => config,
      setFanartApiKey: vi.fn((key: string) => {
        config.metadata.fanart_api_key = key.trim();
      }),
      setOpenSubtitlesApiKey: vi.fn((key: string) => {
        config.subtitles = { ...(config.subtitles ?? {}), opensubtitles_api_key: key.trim() };
      }),
      setWyzieApiKey: vi.fn((key: string) => {
        config.subtitles = { ...(config.subtitles ?? {}), wyzie_api_key: key.trim() };
      }),
    };
    const themes = {
      syncThemesForLibrary: vi.fn().mockResolvedValue(undefined),
    };
    app = Fastify();
    await settingsRoutes(
      app,
      db,
      configManager as unknown as ConfigManager,
      scanner as unknown as ScannerService,
      metadata as unknown as MetadataService,
      themes as unknown as ThemeService,
    );
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("verifies a TMDB key before writing it to config", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    const rejected = await app.inject({
      method: "PUT",
      url: "/api/settings/metadata",
      payload: { tmdb_api_key: "bad-key" },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json().error).toContain("TMDB rejected this API key");
    expect(metadata.setApiKey).not.toHaveBeenCalled();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    const accepted = await app.inject({
      method: "PUT",
      url: "/api/settings/metadata",
      payload: { tmdb_api_key: "good-key" },
    });
    expect(accepted.statusCode).toBe(200);
    expect(metadata.setApiKey).toHaveBeenCalledWith("good-key");
    expect(scanner.refreshMetadata).toHaveBeenCalledTimes(1);
    expect(accepted.json()).toMatchObject({ success: true, tmdbConfigured: true });
  });

  it("verifies fanart.tv and subtitle keys before saving any of them", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    const rejectedFanart = await app.inject({
      method: "PUT",
      url: "/api/settings/fanart",
      payload: { fanart_api_key: "bad-fanart" },
    });
    expect(rejectedFanart.statusCode).toBe(400);
    expect(configManager.setFanartApiKey).not.toHaveBeenCalled();

    const rejectedSubtitles = await app.inject({
      method: "PUT",
      url: "/api/settings/subtitles",
      payload: { opensubtitles_api_key: "bad-os", wyzie_api_key: "good-wyzie" },
    });
    expect(rejectedSubtitles.statusCode).toBe(400);
    expect(configManager.setOpenSubtitlesApiKey).not.toHaveBeenCalled();
    expect(configManager.setWyzieApiKey).not.toHaveBeenCalled();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    const acceptedFanart = await app.inject({
      method: "PUT",
      url: "/api/settings/fanart",
      payload: { fanart_api_key: "good-fanart" },
    });
    expect(acceptedFanart.statusCode).toBe(200);
    expect(configManager.setFanartApiKey).toHaveBeenCalledWith("good-fanart");

    const acceptedSubtitles = await app.inject({
      method: "PUT",
      url: "/api/settings/subtitles",
      payload: { opensubtitles_api_key: "good-os", wyzie_api_key: "good-wyzie" },
    });
    expect(acceptedSubtitles.statusCode).toBe(200);
    expect(configManager.setOpenSubtitlesApiKey).toHaveBeenCalledWith("good-os");
    expect(configManager.setWyzieApiKey).toHaveBeenCalledWith("good-wyzie");
  });

  it("still allows clearing keys without calling a provider", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const cleared = await app.inject({
      method: "PUT",
      url: "/api/settings/metadata",
      payload: { tmdb_api_key: "" },
    });
    expect(cleared.statusCode).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(metadata.setApiKey).toHaveBeenCalledWith("");
  });
});
