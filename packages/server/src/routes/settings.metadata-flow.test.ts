import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles } from "../db/schema.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import { MetadataService } from "../services/metadata.js";
import { ScannerService } from "../services/scanner.js";
import type { SubtitleService } from "../services/subtitles.js";
import type { ThemeService } from "../services/themes.js";
import { settingsRoutes } from "./settings.js";

vi.mock("../services/page-revalidate.js", () => ({
  revalidateCatalog: vi.fn(),
  revalidateMediaPage: vi.fn(),
  revalidateWatchProgress: vi.fn(),
}));

describe("TMDB key metadata flow", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;
  let config: AppConfig;
  let scanner: ScannerService;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-key-metadata-"));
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
    const configManager = {
      get: () => config,
      setTmdbApiKey: vi.fn((key: string) => {
        config.metadata.tmdb_api_key = key.trim();
      }),
      setFanartApiKey: vi.fn(),
      setOpenSubtitlesApiKey: vi.fn(),
      setWyzieApiKey: vi.fn(),
    } as unknown as ConfigManager;
    const metadata = new MetadataService(configManager);
    scanner = new ScannerService(
      db,
      configManager,
      metadata,
      {} as SubtitleService,
      {} as ThemeService,
      {} as FanartArtworkService,
    );

    db.insert(libraries).values({
      id: 1,
      name: "Movies",
      type: "movies",
      path: dir,
    }).run();
    db.insert(mediaItems).values({
      id: 1,
      libraryId: 1,
      type: "movie",
      title: "Aurora Drift",
      year: 2026,
      tmdbId: null,
      needsMatch: true,
      matchConfidence: 0,
    }).run();
    db.insert(movieFiles).values({
      id: 1,
      mediaItemId: 1,
      filePath: path.join(dir, "Aurora Drift (2026).mkv"),
    }).run();

    app = Fastify();
    await settingsRoutes(
      app,
      db,
      configManager,
      scanner,
      metadata,
      {} as ThemeService,
    );
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("leaves the library usable without a key, then searches and enriches it after a key is added", async () => {
    const requests: URL[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      requests.push(url);
      if (url.hostname === "api.themoviedb.org") {
        expect(url.searchParams.get("api_key")).toBe("fixture-key");
        if (url.pathname === "/3/configuration") {
          return new Response("{}", { status: 200 });
        }
        if (url.pathname === "/3/search/movie") {
          expect(url.searchParams.get("query")).toBe("Aurora Drift");
          expect(url.searchParams.get("year")).toBe("2026");
          return Response.json({
            results: [{
              id: 9001,
              title: "Aurora Drift",
              release_date: "2026-01-15",
              overview: "A sky full of wonder.",
              poster_path: "/aurora-poster.jpg",
              backdrop_path: "/aurora-backdrop.jpg",
              vote_average: 7.8,
            }],
          });
        }
        if (url.pathname === "/3/movie/9001") {
          return Response.json({
            id: 9001,
            title: "Aurora Drift",
            original_title: "Aurora Drift",
            release_date: "2026-01-15",
            overview: "A sky full of wonder.",
            poster_path: "/aurora-poster.jpg",
            backdrop_path: "/aurora-backdrop.jpg",
            genres: [{ id: 878, name: "Science Fiction" }],
            vote_average: 7.8,
            imdb_id: "tt1234567",
            release_dates: {
              results: [{
                iso_3166_1: "US",
                release_dates: [{ certification: "PG-13", type: 3 }],
              }],
            },
          });
        }
      }
      if (url.hostname === "image.tmdb.org") {
        return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }));

    expect(await scanner.refreshMetadata()).toEqual({ updated: 0, skipped: 0 });
    expect(requests).toHaveLength(0);
    expect(await db.query.mediaItems.findFirst()).toMatchObject({
      title: "Aurora Drift",
      tmdbId: null,
      overview: null,
      posterPath: null,
      needsMatch: true,
    });

    const saved = await app.inject({
      method: "PUT",
      url: "/api/settings/metadata",
      payload: { tmdb_api_key: "fixture-key" },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({
      success: true,
      tmdbConfigured: true,
      metadataRefresh: { updated: 1, skipped: 0 },
    });
    expect(config.metadata.tmdb_api_key).toBe("fixture-key");

    const searchRequest = requests.find((url) => url.pathname === "/3/search/movie");
    expect(searchRequest?.searchParams.get("api_key")).toBe("fixture-key");
    expect(requests.some((url) => url.pathname === "/3/movie/9001" && url.searchParams.get("api_key") === "fixture-key")).toBe(true);

    const enriched = await db.query.mediaItems.findFirst();
    expect(enriched).toMatchObject({
      tmdbId: 9001,
      imdbId: "tt1234567",
      title: "Aurora Drift",
      overview: "A sky full of wonder.",
      year: 2026,
      genres: "Science Fiction",
      rating: 7.8,
      contentRating: "PG-13",
      needsMatch: false,
    });
    expect(enriched?.matchConfidence).toBeGreaterThan(0.9);
    expect(enriched?.posterPath).toMatch(/^\/api\/images\/.*aurora-poster\.jpg$/);
    expect(enriched?.backdropPath).toMatch(/^\/api\/images\/.*aurora-backdrop\.jpg$/);
  });
});
