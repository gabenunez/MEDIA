import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import {
  libraries,
  mediaItems,
  movieFiles,
  playbackMarkers,
  tvEpisodes,
  tvSeasons,
} from "../db/schema.js";
import {
  PlaybackMarkerDetector,
  playbackCreditsAnalyzed,
  playbackMarkersAnalyzed,
} from "./playback-marker-detector.js";

const mocks = vi.hoisted(() => ({
  probeFile: vi.fn(),
  extractAudioFeatures: vi.fn(),
  extractVisualFeatures: vi.fn(),
  detectCreditsMarker: vi.fn(),
}));

vi.mock("../utils/ffmpeg.js", () => ({
  probeFile: mocks.probeFile,
}));

vi.mock("./playback-marker-analysis.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./playback-marker-analysis.js")>();
  return {
    ...actual,
    extractAudioFeatures: mocks.extractAudioFeatures,
    extractVisualFeatures: mocks.extractVisualFeatures,
    detectCreditsMarker: mocks.detectCreditsMarker,
  };
});

const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));

describe("PlaybackMarkerDetector persistence", () => {
  let tempDir: string;
  let db: DatabaseInstance;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "media-markers-"));
    db = runMigrations(":memory:", MIGRATIONS).db;
    mocks.probeFile.mockReset().mockResolvedValue({
      durationMs: 1_200_000,
      videoCodec: "h264",
      chapters: [],
      audioTracks: [],
      subtitleStreams: [],
      dynamicRange: {},
    });
    mocks.extractAudioFeatures.mockReset().mockResolvedValue(new Float32Array(16));
    mocks.extractVisualFeatures.mockReset().mockResolvedValue(new Float32Array(16));
    mocks.detectCreditsMarker.mockReset().mockReturnValue({
      kind: "credits",
      startMs: 980_000,
      endMs: 1_200_000,
      skipToMs: 1_200_000,
      confidence: 0.93,
      source: "hybrid",
    });
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function seedMovie(): { fileId: number; filePath: string; mtimeMs: number } {
    const filePath = path.join(tempDir, "movie.mkv");
    fs.writeFileSync(filePath, "fixture");
    const mtimeMs = Math.trunc(fs.statSync(filePath).mtimeMs);

    db.insert(libraries).values({
      name: "Movies",
      type: "movies",
      path: tempDir,
    }).run();
    db.insert(mediaItems).values({
      libraryId: 1,
      title: "Test Movie",
      type: "movie",
    }).run();
    const inserted = db.insert(movieFiles).values({
      mediaItemId: 1,
      filePath,
      durationMs: 1_200_000,
      fileMtimeMs: mtimeMs,
    }).returning({ id: movieFiles.id }).get();
    return { fileId: inserted.id, filePath, mtimeMs };
  }

  it("stores inferred credits, marks the file analyzed, and skips unchanged files", async () => {
    const { fileId, mtimeMs } = seedMovie();
    const detector = new PlaybackMarkerDetector(db, { onError: vi.fn() });

    await detector.runOnce();

    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, fileId)).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      fileType: "movie",
      kind: "credits",
      startMs: 980_000,
      endMs: 1_200_000,
      skipToMs: 1_200_000,
      source: "hybrid",
    });
    const row = db.select().from(movieFiles).where(eq(movieFiles.id, fileId)).get();
    expect(row && playbackMarkersAnalyzed(row)).toBe(true);
    expect(row?.markersAnalyzedMtimeMs).toBe(mtimeMs);

    await detector.runOnce();
    expect(mocks.detectCreditsMarker).toHaveBeenCalledTimes(1);
    expect(mocks.extractAudioFeatures).not.toHaveBeenCalled();
    expect(mocks.extractVisualFeatures).toHaveBeenCalledTimes(1);
  });

  function seedEpisode(): { episodeId: number; mtimeMs: number } {
    const filePath = path.join(tempDir, "episode.mkv");
    fs.writeFileSync(filePath, "fixture");
    const mtimeMs = Math.trunc(fs.statSync(filePath).mtimeMs);
    db.insert(libraries).values({ name: "TV", type: "tv", path: tempDir }).run();
    db.insert(mediaItems).values({ libraryId: 1, title: "Dance Moms", type: "tv" }).run();
    const season = db.insert(tvSeasons).values({ mediaItemId: 1, seasonNumber: 1 })
      .returning({ id: tvSeasons.id }).get();
    const episode = db.insert(tvEpisodes).values({
      seasonId: season.id,
      episodeNumber: 1,
      title: "Pilot",
      filePath,
      durationMs: 2_687_402,
      fileMtimeMs: mtimeMs,
    }).returning({ id: tvEpisodes.id }).get();
    return { episodeId: episode.id, mtimeMs };
  }

  it("uses embedded chapters for episode credits and never runs movie credits inference", async () => {
    const { episodeId } = seedEpisode();
    mocks.probeFile.mockResolvedValue({
      durationMs: 2_687_402,
      videoCodec: "h264",
      chapters: [{ startMs: 2_659_323, title: "Credits" }],
      audioTracks: [],
      subtitleStreams: [],
      dynamicRange: {},
    });
    const detector = new PlaybackMarkerDetector(db, { onError: vi.fn() });

    detector.request("episode", episodeId);
    await detector.runOnce();

    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, episodeId)).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      fileType: "episode",
      kind: "credits",
      startMs: 2_659_323,
      endMs: 2_687_402,
      source: "chapters",
    });
    const episode = db.select().from(tvEpisodes).where(eq(tvEpisodes.id, episodeId)).get()!;
    expect(playbackCreditsAnalyzed(episode)).toBe(true);
    expect(playbackMarkersAnalyzed(episode)).toBe(false);
    expect(mocks.extractVisualFeatures).not.toHaveBeenCalled();
    expect(mocks.detectCreditsMarker).not.toHaveBeenCalled();

    await detector.runOnce();
    const refreshed = db.select().from(tvEpisodes).where(eq(tvEpisodes.id, episodeId)).get()!;
    expect(playbackMarkersAnalyzed(refreshed)).toBe(true);
    expect(db.select().from(playbackMarkers).where(eq(playbackMarkers.fileId, episodeId)).all())
      .toHaveLength(1);
  });

  it("keeps a manual marker when hybrid analysis refreshes the file", async () => {
    const { fileId } = seedMovie();
    db.insert(playbackMarkers).values({
      fileType: "movie",
      fileId,
      kind: "credits",
      startMs: 900_000,
      endMs: 1_200_000,
      skipToMs: 1_200_000,
      confidence: 1,
      source: "manual",
      algorithmVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    }).run();
    const detector = new PlaybackMarkerDetector(db, { onError: vi.fn() });

    await detector.runOnce();

    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, fileId)).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      startMs: 900_000,
      source: "manual",
    });
  });

  it("reports movie credits progress and the movie currently being analyzed", async () => {
    seedMovie();
    let releaseVisual!: (value: Float32Array) => void;
    mocks.extractVisualFeatures.mockImplementationOnce(() => new Promise((resolve) => {
      releaseVisual = resolve;
    }));
    const detector = new PlaybackMarkerDetector(db, { onError: vi.fn() });
    detector.start();
    try {
      const before = await detector.getProgress();
      expect(before).toMatchObject({
        status: "waiting",
        current: null,
        movieCredits: { completed: 0, total: 1 },
        episodeCredits: { completed: 0, total: 0 },
        seasonIntros: { completed: 0, total: 0 },
      });

      const job = detector.runOnce();
      await vi.waitFor(() => expect(mocks.extractVisualFeatures).toHaveBeenCalled());
      const during = await detector.getProgress();
      expect(during).toMatchObject({
        status: "running",
        movieCredits: { completed: 0, total: 1 },
        current: {
          job: "movie-credits",
          label: "Test Movie",
          stage: "Analyzing picture",
        },
      });

      releaseVisual(new Float32Array(16));
      await job;

      const after = await detector.getProgress();
      expect(after).toMatchObject({
        status: "complete",
        current: null,
        movieCredits: { completed: 1, total: 1 },
      });
    } finally {
      detector.stop();
    }
  });

  it("tracks episode credits and season intro progress separately", async () => {
    seedEpisode();
    const detector = new PlaybackMarkerDetector(db, { onError: vi.fn() });
    detector.start();
    try {
      const before = await detector.getProgress();
      expect(before.episodeCredits).toEqual({ completed: 0, total: 1 });
      expect(before.seasonIntros).toEqual({ completed: 0, total: 1 });

      await detector.runOnce();
      const afterCredits = await detector.getProgress();
      expect(afterCredits.episodeCredits).toEqual({ completed: 1, total: 1 });
      expect(afterCredits.seasonIntros).toEqual({ completed: 0, total: 1 });
      expect(afterCredits.status).toBe("waiting");

      await detector.runOnce();
      const afterIntros = await detector.getProgress();
      expect(afterIntros.episodeCredits).toEqual({ completed: 1, total: 1 });
      expect(afterIntros.seasonIntros).toEqual({ completed: 1, total: 1 });
      expect(afterIntros.status).toBe("complete");
    } finally {
      detector.stop();
    }
  });
});
