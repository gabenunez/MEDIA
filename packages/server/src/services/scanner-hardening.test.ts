import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, scanJobs } from "../db/schema.js";
import type { FanartArtworkService } from "./fanart-artwork.js";
import type { MetadataService } from "./metadata.js";
import { pruneScanJobs, ScannerService } from "./scanner.js";
import type { SubtitleService } from "./subtitles.js";
import type { ThemeService } from "./themes.js";

const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));

describe("Scanner crash hardening", () => {
  let dir: string;
  let db: DatabaseInstance;
  let closeDb: () => void;
  let scanner: ScannerService;
  let getMovieDetails: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-scanner-hardening-"));
    const fixture = runMigrations(":memory:", migrations);
    db = fixture.db;
    closeDb = () => fixture.sqlite.close();
    db.insert(libraries).values({
      id: 1,
      name: "Movies",
      type: "movies",
      path: dir,
    }).run();

    getMovieDetails = vi.fn(async () => ({}));
    const metadata = {
      isConfigured: () => true,
      getMovieDetails,
      getTvDetails: vi.fn(),
      searchMovie: vi.fn(),
      searchTv: vi.fn(),
    } as unknown as MetadataService;
    scanner = new ScannerService(
      db,
      { get: () => ({ metadata: { tmdb_api_key: "fixture" } }) } as unknown as ConfigManager,
      metadata,
      {} as SubtitleService,
      {} as ThemeService,
      {} as FanartArtworkService,
    );
  });

  afterEach(() => {
    scanner.pauseBackgroundWork();
    vi.restoreAllMocks();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("prunes old scan history while preserving the newest jobs and active work", async () => {
    const startedAt = new Date();
    db.insert(scanJobs).values([
      {
        id: 1,
        libraryId: 1,
        status: "running",
        progress: 10,
        message: "Active after a failover",
        startedAt,
      },
      ...Array.from({ length: 305 }, (_, index) => ({
        id: index + 2,
        libraryId: 1,
        status: "completed" as const,
        progress: 100,
        message: `Scan ${index + 2}`,
        startedAt,
        completedAt: startedAt,
      })),
    ]).run();

    await expect(pruneScanJobs(db, 300, 2)).resolves.toBe(5);
    const rows = await db.query.scanJobs.findMany();
    expect(rows).toHaveLength(301);
    expect(rows.some((row) => row.id === 1 && row.status === "running")).toBe(true);
    expect(rows.some((row) => row.id === 306)).toBe(true);
    expect(rows.some((row) => row.id === 2)).toBe(false);
  });

  it("continues metadata refresh when one title lookup throws", async () => {
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "Broken Lookup", tmdbId: 101 },
      { id: 2, libraryId: 1, type: "movie", title: "Healthy Lookup", tmdbId: 102 },
    ]).run();
    getMovieDetails
      .mockRejectedValueOnce(new Error("TMDB timed out"))
      .mockResolvedValueOnce({});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(scanner.refreshMetadata()).resolves.toEqual({ updated: 1, skipped: 1 });
    expect(getMovieDetails).toHaveBeenCalledTimes(2);
    expect(await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 1) }))
      .toMatchObject({ contentRatingCheckedAt: null });
    expect((await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 2) }))?.contentRatingCheckedAt)
      .toBeInstanceOf(Date);
  });

  it("stops a long metadata pass when the slot becomes inactive", async () => {
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "First", tmdbId: 101 },
      { id: 2, libraryId: 1, type: "movie", title: "Second", tmdbId: 102 },
    ]).run();
    getMovieDetails.mockImplementationOnce(async () => {
      scanner.pauseBackgroundWork();
      return {};
    });

    await expect(scanner.refreshMetadata()).rejects.toThrow("slot is no longer active");
    expect(getMovieDetails).toHaveBeenCalledTimes(1);
  });
});
