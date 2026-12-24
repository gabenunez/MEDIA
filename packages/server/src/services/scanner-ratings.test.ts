import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import {
  libraries,
  mediaItems,
  playbackMarkers,
  profiles,
  tvEpisodes,
  tvSeasons,
} from "../db/schema.js";
import type { FanartArtworkService } from "./fanart-artwork.js";
import type { MetadataService } from "./metadata.js";
import { ProfileService } from "./profiles.js";
import { ScannerService } from "./scanner.js";
import type { SubtitleService } from "./subtitles.js";
import type { ThemeService } from "./themes.js";

vi.mock("./page-revalidate.js", () => ({
  revalidateCatalog: vi.fn(),
  revalidateMediaPage: vi.fn(),
}));

const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));

describe("Scanner maturity rating backfill", () => {
  let dir: string;
  let db: DatabaseInstance;
  let closeDb: () => void;
  let scanner: ScannerService;
  let getMovieDetails: ReturnType<typeof vi.fn>;
  let getTvDetails: ReturnType<typeof vi.fn>;
  let searchMovie: ReturnType<typeof vi.fn>;
  let searchTv: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-rating-backfill-"));
    const fixture = runMigrations(":memory:", migrations);
    db = fixture.db;
    closeDb = () => fixture.sqlite.close();

    db.insert(libraries).values([
      { id: 1, name: "Movies", type: "movies", path: dir },
      { id: 2, name: "TV", type: "tv", path: path.join(dir, "TV") },
    ]).run();

    getMovieDetails = vi.fn();
    getTvDetails = vi.fn();
    searchMovie = vi.fn();
    searchTv = vi.fn();
    const metadata = {
      isConfigured: () => true,
      getMovieDetails,
      getTvDetails,
      searchMovie,
      searchTv,
    } as unknown as MetadataService;

    scanner = new ScannerService(
      db,
      {} as ConfigManager,
      metadata,
      {} as SubtitleService,
      {} as ThemeService,
      {} as FanartArtworkService,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("backfills existing matched movies and shows, then skips checked titles", async () => {
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "Family Movie", tmdbId: 101, needsMatch: false },
      { id: 2, libraryId: 1, type: "movie", title: "Unrated Movie", tmdbId: 102, needsMatch: false },
      { id: 3, libraryId: 2, type: "tv", title: "Family Show", tmdbId: 201, needsMatch: false },
      {
        id: 4,
        libraryId: 1,
        type: "movie",
        title: "Already Rated",
        tmdbId: 103,
        imdbId: "tt0000103",
        imdbIdCheckedAt: new Date(),
        needsMatch: false,
        contentRating: "G",
      },
    ]).run();
    db.insert(profiles).values({
      id: 2,
      name: "Kid",
      isChild: true,
      movieRatingLimit: "PG",
      tvRatingLimit: "TV-PG",
      hideUnrated: true,
    }).run();

    getMovieDetails.mockImplementation(async (tmdbId: number) => {
      if (tmdbId === 101) {
        return {
          release_dates: {
            results: [{
              iso_3166_1: "US",
              release_dates: [{ certification: "PG", type: 3 }],
            }],
          },
        };
      }
      if (tmdbId === 102) return {};
      return null;
    });
    getTvDetails.mockResolvedValue({
      content_ratings: {
        results: [{ iso_3166_1: "US", rating: "TV-PG" }],
      },
    });

    expect(await scanner.refreshMetadata()).toEqual({ updated: 3, skipped: 0 });
    expect(getMovieDetails).toHaveBeenCalledTimes(2);
    expect(getMovieDetails).not.toHaveBeenCalledWith(103);
    expect(getTvDetails).toHaveBeenCalledWith(201);
    expect(searchMovie).not.toHaveBeenCalled();
    expect(searchTv).not.toHaveBeenCalled();

    const familyMovie = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 1) });
    const unratedMovie = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 2) });
    const familyShow = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 3) });
    expect(familyMovie).toMatchObject({ contentRating: "PG" });
    expect(familyMovie?.contentRatingCheckedAt).toBeInstanceOf(Date);
    expect(unratedMovie).toMatchObject({ contentRating: null });
    expect(unratedMovie?.contentRatingCheckedAt).toBeInstanceOf(Date);
    expect(familyShow).toMatchObject({ contentRating: "TV-PG" });
    expect(familyShow?.contentRatingCheckedAt).toBeInstanceOf(Date);

    const profileService = new ProfileService(db);
    const child = await profileService.get(2);
    expect(child).not.toBeNull();
    expect(await profileService.stats(child!)).toMatchObject({
      totalTitles: 4,
      visibleTitles: 3,
      hiddenByRating: 1,
    });

    expect(await scanner.refreshMetadata()).toEqual({ updated: 0, skipped: 0 });
    expect(getMovieDetails).toHaveBeenCalledTimes(2);
    expect(getTvDetails).toHaveBeenCalledTimes(1);
  });

  it("retries a failed rating lookup and fills the rating once TMDB responds", async () => {
    db.insert(mediaItems).values({
      id: 1,
      libraryId: 1,
      type: "movie",
      title: "Family Movie",
      tmdbId: 101,
      needsMatch: false,
    }).run();
    getMovieDetails
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        release_dates: {
          results: [{
            iso_3166_1: "US",
            release_dates: [{ certification: "PG", type: 3 }],
          }],
        },
      });

    expect(await scanner.refreshMetadata()).toEqual({ updated: 0, skipped: 1 });
    expect(await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 1) })).toMatchObject({
      contentRating: null,
      contentRatingCheckedAt: null,
    });

    expect(await scanner.refreshMetadata()).toEqual({ updated: 1, skipped: 0 });
    const updated = await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 1) });
    expect(updated).toMatchObject({ contentRating: "PG" });
    expect(updated?.contentRatingCheckedAt).toBeInstanceOf(Date);
  });

  it("backfills a missing TV IMDb id and resets only the IntroDB pass", async () => {
    const mtime = 123_456;
    db.insert(mediaItems).values({
      id: 1,
      libraryId: 2,
      type: "tv",
      title: "House",
      tmdbId: 1408,
      needsMatch: false,
    }).run();
    db.insert(tvSeasons).values({
      id: 1,
      mediaItemId: 1,
      seasonNumber: 1,
    }).run();
    db.insert(tvEpisodes).values({
      id: 1,
      seasonId: 1,
      episodeNumber: 1,
      filePath: path.join(dir, "House.S01E01.mkv"),
      fileMtimeMs: mtime,
      markersAnalyzedMtimeMs: mtime,
      markersAnalyzerVersion: 3,
      markersIntroAnalyzedMtimeMs: mtime,
      markersIntroAnalyzerVersion: 4,
      markersIntroDbAnalyzedMtimeMs: mtime,
      markersIntroDbAnalyzerVersion: 1,
    }).run();
    db.insert(playbackMarkers).values({
      fileType: "episode",
      fileId: 1,
      kind: "intro",
      startMs: 10_000,
      endMs: 20_000,
      skipToMs: 20_000,
      confidence: 0.8,
      source: "introdb",
      algorithmVersion: 4,
    }).run();
    getTvDetails.mockResolvedValue({
      external_ids: { imdb_id: "tt0412142" },
      content_ratings: { results: [{ iso_3166_1: "US", rating: "TV-14" }] },
    });

    expect(await scanner.refreshMetadata(2)).toEqual({ updated: 1, skipped: 0 });

    expect(await db.query.mediaItems.findFirst({ where: eq(mediaItems.id, 1) })).toMatchObject({
      imdbId: "tt0412142",
    });
    expect(await db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, 1) })).toMatchObject({
      markersAnalyzerVersion: 3,
      markersIntroAnalyzerVersion: 4,
      markersIntroDbAnalyzerVersion: null,
      markersIntroDbAnalyzedMtimeMs: null,
    });
    expect(await db.query.playbackMarkers.findMany()).toEqual([]);
  });
});
