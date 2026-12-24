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
  playbackIntroDbAnalyzed,
  playbackIntroAnalyzed,
  playbackMarkersAnalyzed,
} from "./playback-marker-detector.js";
import {
  AUDIO_FEATURE_STRIDE,
  PLAYBACK_INTRODB_ANALYZER_VERSION,
  PLAYBACK_INTRO_ANALYZER_VERSION,
  PLAYBACK_MARKER_ANALYZER_VERSION,
} from "./playback-marker-analysis.js";
import type { IntroDbLookup, IntroDbSegments } from "./introdb.js";

const mocks = vi.hoisted(() => ({
  probeFile: vi.fn(),
  extractAudioFeatures: vi.fn(),
  extractIntroAudioFeatures: vi.fn(),
  extractVisualFeatures: vi.fn(),
  detectCreditsMarker: vi.fn(),
}));

const recapMocks = vi.hoisted(() => ({
  findRecapIntroMarker: vi.fn(),
}));

const introDbMocks = vi.hoisted(() => ({
  getSegments: vi.fn(),
}));

vi.mock("../utils/ffmpeg.js", () => ({
  probeFile: mocks.probeFile,
}));

vi.mock("./playback-marker-analysis.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./playback-marker-analysis.js")>();
  return {
    ...actual,
    extractAudioFeatures: mocks.extractAudioFeatures,
    extractIntroAudioFeatures: mocks.extractIntroAudioFeatures,
    extractVisualFeatures: mocks.extractVisualFeatures,
    detectCreditsMarker: mocks.detectCreditsMarker,
  };
});

vi.mock("./recap-intro-detector.js", () => ({
  findRecapIntroMarker: recapMocks.findRecapIntroMarker,
}));

const MIGRATIONS = fileURLToPath(new URL("../../drizzle", import.meta.url));

const INTRO_STEP_SECONDS = 0.25;

function introFeatureFrames(options: {
  durationSeconds: number;
  themeStartSec: number | null;
  themeLengthSec: number;
  signature: number;
  noiseSeed: number;
}): Float32Array {
  const { durationSeconds, themeStartSec, themeLengthSec, signature, noiseSeed } = options;
  const frameCount = Math.floor(durationSeconds / INTRO_STEP_SECONDS);
  const values = new Float32Array(frameCount * AUDIO_FEATURE_STRIDE);
  let state = (noiseSeed * 1103515245 + 12345) >>> 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const time = frame * INTRO_STEP_SECONDS;
    const offset = frame * AUDIO_FEATURE_STRIDE;
    if (
      themeStartSec !== null &&
      time >= themeStartSec &&
      time < themeStartSec + themeLengthSec
    ) {
      const localSecond = Math.floor(time - themeStartSec);
      const phase = localSecond % 4;
      values[offset] = 0.18;
      for (let band = 0; band < 6; band += 1) {
        values[offset + 1 + band] =
          1.5 + signature * 0.4 + phase * 0.6 + band * 0.25 +
          Math.sin((localSecond + band) * 0.7) * 0.2;
      }
    } else {
      values[offset] = 0.05 + ((state >>> 8) % 11) * 0.003;
      for (let band = 1; band < AUDIO_FEATURE_STRIDE; band += 1) {
        state = (state * 1664525 + 1013904223 + band * 97) >>> 0;
        values[offset + band] = 1.8 + ((state >>> 12) % 100) * 0.022;
      }
    }
  }
  return values;
}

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
    mocks.extractIntroAudioFeatures.mockReset().mockResolvedValue(new Float32Array(0));
    recapMocks.findRecapIntroMarker.mockReset().mockResolvedValue(null);
    introDbMocks.getSegments.mockReset().mockResolvedValue(null);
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

  function createDetector(): PlaybackMarkerDetector {
    return new PlaybackMarkerDetector(db, {
      onError: vi.fn(),
      introDb: { getSegments: introDbMocks.getSegments } as IntroDbLookup,
    });
  }

  async function drainDetector(detector: PlaybackMarkerDetector, maxJobs = 30): Promise<void> {
    for (let index = 0; index < maxJobs; index += 1) {
      const progress = await detector.getProgress();
      const pending = [
        progress.introDbLookups,
        progress.movieCredits,
        progress.episodeCredits,
        progress.seasonIntros,
      ].some((count) => count.completed < count.total);
      if (!pending) return;
      await detector.runOnce();
    }
    throw new Error(`Playback marker queue did not drain within ${maxJobs} jobs`);
  }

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
      imdbId: "tt1234567",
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
    const detector = createDetector();

    await drainDetector(detector);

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
    expect(introDbMocks.getSegments).toHaveBeenCalledWith(
      { imdbId: "tt1234567", isMovie: true },
      expect.any(AbortSignal),
    );
    const rowAfterApi = db.select().from(movieFiles).where(eq(movieFiles.id, fileId)).get()!;
    expect(playbackIntroDbAnalyzed(rowAfterApi)).toBe(true);

    const restarted = createDetector();
    await restarted.runOnce();
    expect(mocks.detectCreditsMarker).toHaveBeenCalledTimes(1);
    expect(mocks.extractAudioFeatures).not.toHaveBeenCalled();
    expect(mocks.extractVisualFeatures).toHaveBeenCalledTimes(1);
    expect(introDbMocks.getSegments).toHaveBeenCalledTimes(1);
  });

  it("uses IntroDB movie credits before probing or analyzing the file", async () => {
    const { fileId } = seedMovie();
    introDbMocks.getSegments.mockResolvedValue({
      isMovie: true,
      intro: null,
      recap: null,
      outro: { startMs: 820_000, endMs: 1_020_000, confidence: 0.96 },
      postCredits: { startMs: 1_020_000, endMs: 1_080_000, confidence: 0.9 },
    } satisfies IntroDbSegments);
    const detector = createDetector();

    await detector.runOnce();

    expect(mocks.probeFile).not.toHaveBeenCalled();
    expect(mocks.extractAudioFeatures).not.toHaveBeenCalled();
    expect(mocks.extractVisualFeatures).not.toHaveBeenCalled();
    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, fileId)).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      kind: "credits",
      startMs: 820_000,
      endMs: 1_020_000,
      skipToMs: 1_020_000,
      source: "introdb",
    });
    const restarted = createDetector();
    await restarted.runOnce();
    expect(introDbMocks.getSegments).toHaveBeenCalledTimes(1);
    expect(mocks.probeFile).not.toHaveBeenCalled();
  });

  function seedEpisode(): { episodeId: number; mtimeMs: number } {
    const filePath = path.join(tempDir, "episode.mkv");
    fs.writeFileSync(filePath, "fixture");
    const mtimeMs = Math.trunc(fs.statSync(filePath).mtimeMs);
    db.insert(libraries).values({ name: "TV", type: "tv", path: tempDir }).run();
    db.insert(mediaItems).values({
      libraryId: 1,
      title: "Dance Moms",
      type: "tv",
      imdbId: "tt1234567",
    }).run();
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
    const detector = createDetector();

    detector.request("episode", episodeId);
    await detector.runOnce();
    expect(introDbMocks.getSegments).toHaveBeenCalledTimes(1);
    expect(mocks.probeFile).not.toHaveBeenCalled();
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

  it("uses IntroDB intro and outro timestamps before probing an episode", async () => {
    const { episodeId } = seedEpisode();
    introDbMocks.getSegments.mockResolvedValue({
      isMovie: false,
      intro: { startMs: 12_000, endMs: 58_000, confidence: 0.93 },
      recap: null,
      outro: { startMs: 2_480_000, endMs: 2_650_000, confidence: 0.95 },
      postCredits: null,
    } satisfies IntroDbSegments);
    const detector = createDetector();

    detector.request("episode", episodeId);
    await detector.runOnce();

    expect(mocks.probeFile).not.toHaveBeenCalled();
    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, episodeId)).all();
    expect(stored).toHaveLength(2);
    expect(stored.find((marker) => marker.kind === "intro")).toMatchObject({
      startMs: 12_000,
      endMs: 58_000,
      source: "introdb",
    });
    expect(stored.find((marker) => marker.kind === "credits")).toMatchObject({
      startMs: 2_480_000,
      endMs: 2_650_000,
      source: "introdb",
    });
    const episode = db.select().from(tvEpisodes).where(eq(tvEpisodes.id, episodeId)).get()!;
    expect(playbackMarkersAnalyzed(episode)).toBe(true);
    expect(introDbMocks.getSegments).toHaveBeenCalledWith(
      { imdbId: "tt1234567", isMovie: false, season: 1, episode: 1 },
      expect.any(AbortSignal),
    );

    const restarted = createDetector();
    await restarted.runOnce();
    expect(introDbMocks.getSegments).toHaveBeenCalledTimes(1);
  });

  it("falls back to embedded chapters for whichever IntroDB segment is missing", async () => {
    const { episodeId } = seedEpisode();
    introDbMocks.getSegments.mockResolvedValue({
      isMovie: false,
      intro: { startMs: 20_000, endMs: 65_000, confidence: 0.9 },
      recap: null,
      outro: null,
      postCredits: null,
    } satisfies IntroDbSegments);
    mocks.probeFile.mockResolvedValue({
      durationMs: 2_687_402,
      videoCodec: "h264",
      chapters: [{ startMs: 2_659_323, title: "Credits" }],
      audioTracks: [],
      subtitleStreams: [],
      dynamicRange: {},
    });
    const detector = createDetector();

    detector.request("episode", episodeId);
    await detector.runOnce();
    await detector.runOnce();

    expect(mocks.probeFile).toHaveBeenCalledTimes(1);
    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, episodeId)).all();
    expect(stored.find((marker) => marker.kind === "intro")?.source).toBe("introdb");
    expect(stored.find((marker) => marker.kind === "credits")).toMatchObject({
      startMs: 2_659_323,
      source: "chapters",
    });
  });

  it("limits movie credits inference to the final 10 percent of the file", async () => {
    const { filePath } = seedMovie();
    mocks.probeFile.mockResolvedValue({
      durationMs: 1_200_000,
      videoCodec: "h264",
      chapters: [],
      audioTracks: [{ index: 0 }],
      subtitleStreams: [],
      dynamicRange: {},
    });
    const detector = createDetector();

    await drainDetector(detector);

    expect(mocks.extractAudioFeatures).toHaveBeenCalledWith(
      filePath,
      expect.objectContaining({ startSeconds: 1080, durationSeconds: 120 }),
    );
    expect(mocks.extractVisualFeatures).toHaveBeenCalledWith(
      filePath,
      expect.objectContaining({ startSeconds: 1080, durationSeconds: 120 }),
    );
  });

  it("finishes the IntroDB pass before queueing local marker analysis", async () => {
    const { filePath: firstPath } = seedMovie();
    const secondPath = path.join(tempDir, "second-movie.mkv");
    fs.writeFileSync(secondPath, "fixture");
    db.insert(movieFiles).values({
      mediaItemId: 1,
      filePath: secondPath,
      durationMs: 1_200_000,
      fileMtimeMs: Math.trunc(fs.statSync(secondPath).mtimeMs),
    }).run();
    const order: string[] = [];
    introDbMocks.getSegments.mockImplementation(async () => {
      order.push("introdb");
      return null;
    });
    mocks.probeFile.mockImplementation(async (filePath: string) => {
      order.push(`local:${path.basename(filePath)}`);
      return {
        durationMs: 1_200_000,
        videoCodec: "h264",
        chapters: [],
        audioTracks: [],
        subtitleStreams: [],
        dynamicRange: {},
      };
    });
    const detector = createDetector();

    await drainDetector(detector);

    expect(order.slice(0, 2)).toEqual(["introdb", "introdb"]);
    expect(order.slice(2)).toEqual([
      `local:${path.basename(secondPath)}`,
      `local:${path.basename(firstPath)}`,
    ]);
  });

  it("runs up to five IntroDB lookups concurrently", async () => {
    seedMovie();
    for (let index = 2; index <= 6; index += 1) {
      const filePath = path.join(tempDir, `movie-${index}.mkv`);
      fs.writeFileSync(filePath, "fixture");
      db.insert(movieFiles).values({
        mediaItemId: 1,
        filePath,
        durationMs: 1_200_000,
        fileMtimeMs: Math.trunc(fs.statSync(filePath).mtimeMs),
      }).run();
    }
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];
    introDbMocks.getSegments.mockImplementation(() => new Promise((resolve) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      releases.push(() => {
        active -= 1;
        resolve(null);
      });
    }));
    const detector = createDetector();

    const batch = detector.runOnce();
    await vi.waitFor(() => expect(releases).toHaveLength(5));
    await Promise.resolve();

    expect(maxActive).toBe(5);
    expect(releases).toHaveLength(5);
    expect(mocks.probeFile).not.toHaveBeenCalled();
    for (const release of releases.splice(0)) release();
    await batch;
    expect(await detector.getProgress()).toMatchObject({
      introDbLookups: { completed: 5, total: 6 },
    });
    expect(mocks.probeFile).not.toHaveBeenCalled();
  });

  it("keeps a manual marker when hybrid analysis refreshes the file", async () => {
    const { fileId, mtimeMs } = seedMovie();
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
    db.update(movieFiles).set({
      markersIntroDbAnalyzedMtimeMs: mtimeMs,
      markersIntroDbAnalyzerVersion: PLAYBACK_INTRODB_ANALYZER_VERSION,
    }).where(eq(movieFiles.id, fileId)).run();
    const detector = createDetector();

    await drainDetector(detector);

    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, fileId)).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      startMs: 900_000,
      source: "manual",
    });
  });

  it("keeps a manual marker when IntroDB returns timestamps", async () => {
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
    introDbMocks.getSegments.mockResolvedValue({
      isMovie: true,
      intro: null,
      recap: null,
      outro: { startMs: 820_000, endMs: 1_050_000, confidence: 0.96 },
      postCredits: null,
    } satisfies IntroDbSegments);
    const detector = createDetector();

    await detector.runOnce();

    const stored = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.fileId, fileId)).all();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ startMs: 900_000, source: "manual" });
  });

  it("reports movie credits progress and the movie currently being analyzed", async () => {
    seedMovie();
    let releaseIntroDb!: (value: IntroDbSegments | null) => void;
    introDbMocks.getSegments.mockImplementationOnce(() => new Promise((resolve) => {
      releaseIntroDb = resolve;
    }));
    let releaseVisual!: (value: Float32Array) => void;
    mocks.extractVisualFeatures.mockImplementationOnce(() => new Promise((resolve) => {
      releaseVisual = resolve;
    }));
    const detector = createDetector();
    detector.start();
    try {
      const before = await detector.getProgress();
      expect(before).toMatchObject({
        status: "waiting",
        current: null,
        introDbLookups: { completed: 0, total: 1 },
        movieCredits: { completed: 0, total: 1 },
        episodeCredits: { completed: 0, total: 0 },
        seasonIntros: { completed: 0, total: 0 },
      });

      const apiJob = detector.runOnce();
      await vi.waitFor(() => expect(introDbMocks.getSegments).toHaveBeenCalled());
      const duringApi = await detector.getProgress();
      expect(duringApi).toMatchObject({
        status: "running",
        introDbLookups: { completed: 0, total: 1 },
        current: {
          job: "movie-introdb",
          label: "Test Movie",
          stage: "Checking IntroDB",
        },
      });

      releaseIntroDb(null);
      await apiJob;
      const afterApi = await detector.getProgress();
      expect(afterApi).toMatchObject({
        status: "waiting",
        introDbLookups: { completed: 1, total: 1 },
        movieCredits: { completed: 0, total: 1 },
      });

      const localJob = detector.runOnce();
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
      await localJob;

      const after = await detector.getProgress();
      expect(after).toMatchObject({
        status: "complete",
        current: null,
        introDbLookups: { completed: 1, total: 1 },
        movieCredits: { completed: 1, total: 1 },
      });
    } finally {
      detector.stop();
    }
  });

  it("tracks episode credits and season intro progress separately", async () => {
    seedEpisode();
    const detector = createDetector();
    detector.start();
    try {
      const before = await detector.getProgress();
      expect(before.introDbLookups).toEqual({ completed: 0, total: 1 });
      expect(before.episodeCredits).toEqual({ completed: 0, total: 1 });
      expect(before.seasonIntros).toEqual({ completed: 0, total: 1 });

      await detector.runOnce();
      const afterApi = await detector.getProgress();
      expect(afterApi.introDbLookups).toEqual({ completed: 1, total: 1 });
      expect(afterApi.episodeCredits).toEqual({ completed: 0, total: 1 });
      expect(afterApi.seasonIntros).toEqual({ completed: 0, total: 1 });
      expect(afterApi.status).toBe("waiting");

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

  it("retries with a wider intro scan when the first pass finds no intro", async () => {
    db.insert(libraries).values({ name: "TV", type: "tv", path: tempDir }).run();
    db.insert(mediaItems).values({ libraryId: 1, title: "Long Cold Opens", type: "tv" }).run();
    const season = db.insert(tvSeasons).values({ mediaItemId: 1, seasonNumber: 1 })
      .returning({ id: tvSeasons.id }).get();
    const paths = [path.join(tempDir, "one.mkv"), path.join(tempDir, "two.mkv")];
    for (const [index, filePath] of paths.entries()) {
      fs.writeFileSync(filePath, "fixture");
      const mtimeMs = Math.trunc(fs.statSync(filePath).mtimeMs);
      db.insert(tvEpisodes).values({
        seasonId: season.id,
        episodeNumber: index + 1,
        title: `Episode ${index + 1}`,
        filePath,
        durationMs: 600_000,
        fileMtimeMs: mtimeMs,
        markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
        markersAnalyzedMtimeMs: mtimeMs,
      }).run();
    }
    mocks.probeFile.mockResolvedValue({
      durationMs: 600_000,
      videoCodec: "h264",
      chapters: [],
      audioTracks: [{ index: 0 }],
      subtitleStreams: [],
      dynamicRange: {},
    });
    mocks.extractIntroAudioFeatures.mockImplementation(
      async (filePath: string, options: { durationSeconds: number }) => {
        const episodeIndex = paths.indexOf(filePath);
        const isPrimary = options.durationSeconds <= 100;
        return introFeatureFrames({
          durationSeconds: options.durationSeconds,
          themeStartSec: isPrimary ? null : episodeIndex === 0 ? 22 : 54,
          themeLengthSec: 18,
          signature: 4,
          noiseSeed: episodeIndex + 1,
        });
      },
    );

    const detector = createDetector();
    await drainDetector(detector);

    const durations = mocks.extractIntroAudioFeatures.mock.calls.map(
      (call) => (call[1] as { durationSeconds: number }).durationSeconds,
    );
    expect(durations).toEqual([90, 90, 180, 180]);
    const markers = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.kind, "intro")).all();
    expect(markers).toHaveLength(2);
    expect(markers.every((marker) => marker.source === "hybrid")).toBe(true);
    expect(markers.every((marker) => marker.algorithmVersion === PLAYBACK_INTRO_ANALYZER_VERSION))
      .toBe(true);
    const episodes = db.select().from(tvEpisodes).all();
    expect(episodes.every((episode) => playbackIntroAnalyzed(episode))).toBe(true);
  });

  it("does not run a wider intro scan when the first pass finds the intro", async () => {
    db.insert(libraries).values({ name: "TV", type: "tv", path: tempDir }).run();
    db.insert(mediaItems).values({ libraryId: 1, title: "Quick Intro", type: "tv" }).run();
    const season = db.insert(tvSeasons).values({ mediaItemId: 1, seasonNumber: 1 })
      .returning({ id: tvSeasons.id }).get();
    const paths = [path.join(tempDir, "quick-one.mkv"), path.join(tempDir, "quick-two.mkv")];
    for (const [index, filePath] of paths.entries()) {
      fs.writeFileSync(filePath, "fixture");
      const mtimeMs = Math.trunc(fs.statSync(filePath).mtimeMs);
      db.insert(tvEpisodes).values({
        seasonId: season.id,
        episodeNumber: index + 1,
        title: `Episode ${index + 1}`,
        filePath,
        durationMs: 600_000,
        fileMtimeMs: mtimeMs,
        markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
        markersAnalyzedMtimeMs: mtimeMs,
      }).run();
    }
    mocks.probeFile.mockResolvedValue({
      durationMs: 600_000,
      videoCodec: "h264",
      chapters: [],
      audioTracks: [{ index: 0 }],
      subtitleStreams: [],
      dynamicRange: {},
    });
    mocks.extractIntroAudioFeatures.mockImplementation(
      async (filePath: string, options: { durationSeconds: number }) => {
        const episodeIndex = paths.indexOf(filePath);
        return introFeatureFrames({
          durationSeconds: options.durationSeconds,
          themeStartSec: episodeIndex === 0 ? 18 : 42,
          themeLengthSec: 18,
          signature: 6,
          noiseSeed: episodeIndex + 1,
        });
      },
    );

    const detector = createDetector();
    await drainDetector(detector);

    const durations = mocks.extractIntroAudioFeatures.mock.calls.map(
      (call) => (call[1] as { durationSeconds: number }).durationSeconds,
    );
    expect(durations).toEqual([90, 90]);
    expect(
      db.select().from(playbackMarkers).where(eq(playbackMarkers.kind, "intro")).all(),
    ).toHaveLength(2);
  });

  it("falls back to OCR recap markers when audio matching finds no intro", async () => {
    db.insert(libraries).values({ name: "TV", type: "tv", path: tempDir }).run();
    db.insert(mediaItems).values({ libraryId: 1, title: "Recap Show", type: "tv" }).run();
    const season = db.insert(tvSeasons).values({ mediaItemId: 1, seasonNumber: 1 })
      .returning({ id: tvSeasons.id }).get();
    const paths = [path.join(tempDir, "recap-one.mkv"), path.join(tempDir, "recap-two.mkv")];
    for (const [index, filePath] of paths.entries()) {
      fs.writeFileSync(filePath, "fixture");
      const mtimeMs = Math.trunc(fs.statSync(filePath).mtimeMs);
      db.insert(tvEpisodes).values({
        seasonId: season.id,
        episodeNumber: index + 1,
        title: `Episode ${index + 1}`,
        filePath,
        durationMs: 600_000,
        fileMtimeMs: mtimeMs,
        markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
        markersAnalyzedMtimeMs: mtimeMs,
      }).run();
    }
    mocks.probeFile.mockResolvedValue({
      durationMs: 600_000,
      videoCodec: "h264",
      chapters: [],
      audioTracks: [{ index: 0 }],
      subtitleStreams: [],
      dynamicRange: {},
    });
    mocks.extractIntroAudioFeatures.mockImplementation(
      async (filePath: string, options: { durationSeconds: number }) =>
        introFeatureFrames({
          durationSeconds: options.durationSeconds,
          themeStartSec: null,
          themeLengthSec: 0,
          signature: 2,
          noiseSeed: paths.indexOf(filePath) + 1,
        }),
    );
    recapMocks.findRecapIntroMarker.mockImplementation(async (filePath: string) =>
      filePath === paths[0]
        ? {
            kind: "intro",
            startMs: 0,
            endMs: 37_000,
            skipToMs: 37_000,
            confidence: 0.9,
            source: "hybrid",
          }
        : null,
    );

    const detector = createDetector();
    await drainDetector(detector);

    expect(recapMocks.findRecapIntroMarker).toHaveBeenCalledTimes(2);
    const markers = db.select().from(playbackMarkers)
      .where(eq(playbackMarkers.kind, "intro")).all();
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      fileType: "episode",
      startMs: 0,
      endMs: 37_000,
      source: "hybrid",
    });
    const episodes = db.select().from(tvEpisodes).all();
    expect(episodes.every((episode) => playbackIntroAnalyzed(episode))).toBe(true);
  });
});
