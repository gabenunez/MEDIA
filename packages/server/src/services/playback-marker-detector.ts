import fs from "node:fs";
import { and, desc, eq, ne } from "drizzle-orm";
import type { PlaybackMarker } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import {
  movieFiles,
  playbackMarkers,
  tvEpisodes,
  tvSeasons,
} from "../db/schema.js";
import { probeFile } from "../utils/ffmpeg.js";
import {
  PLAYBACK_MARKER_ANALYZER_VERSION,
  detectCreditsMarker,
  detectSeasonIntroMarkers,
  extractAudioFeatures,
  extractVisualFeatures,
  markersFromChapters,
} from "./playback-marker-analysis.js";

type FileType = "movie" | "episode";
type MovieRow = typeof movieFiles.$inferSelect;
type EpisodeRow = typeof tvEpisodes.$inferSelect;
type Job =
  | { type: "movie"; id: number }
  | { type: "season"; id: number };

const TICK_MS = 3_000;
const PLAYBACK_LEASE_MS = 90_000;
const RECENT_STREAM_MS = 3 * 60_000;
const RETRY_MS = 5 * 60_000;
const SWEEP_RETRY_MS = 60_000;
const MIN_CREDITS_MEDIA_MS = 4 * 60_000;
const INTRO_SCAN_MAX_SECONDS = 18 * 60;
const MOVIE_CREDITS_WINDOW_SECONDS = 12 * 60;
const EPISODE_CREDITS_WINDOW_SECONDS = 6 * 60;
const CREDITS_WINDOW_MIN_SECONDS = 90;

function fileMtime(row: { fileMtimeMs?: number | null }): number {
  return Math.trunc(row.fileMtimeMs ?? 0);
}

export function playbackMarkersAnalyzed(row: {
  fileMtimeMs?: number | null;
  markersAnalyzedMtimeMs?: number | null;
  markersAnalyzerVersion?: number | null;
}): boolean {
  return row.markersAnalyzerVersion === PLAYBACK_MARKER_ANALYZER_VERSION &&
    row.markersAnalyzedMtimeMs === fileMtime(row);
}

function normalizeMarkers(markers: PlaybackMarker[]): PlaybackMarker[] {
  const priority: Record<PlaybackMarker["source"], number> = {
    manual: 3,
    chapters: 2,
    hybrid: 1,
  };
  const byKind = new Map<PlaybackMarker["kind"], PlaybackMarker>();
  for (const marker of markers) {
    if (marker.endMs <= marker.startMs || marker.skipToMs <= marker.startMs) continue;
    const existing = byKind.get(marker.kind);
    if (!existing || priority[marker.source] > priority[existing.source]) {
      byKind.set(marker.kind, marker);
    }
  }
  return [...byKind.values()];
}

export class PlaybackMarkerDetector {
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private current: { job: Job; controller: AbortController } | null = null;
  private interrupted: Job | null = null;
  private nextSweepAt = 0;
  private readonly requested = new Map<string, Job>();
  private readonly retryAfter = new Map<string, number>();
  private readonly leases = new Map<string, number>();
  private openStreams = 0;
  private streamActiveUntil = 0;

  constructor(
    private readonly db: DatabaseInstance,
    private readonly options: {
      onError: (error: unknown) => void;
      isOtherBackgroundWorkBusy?: () => boolean;
    },
  ) {}

  start(): void {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => {
      void this.runOnce().catch(this.options.onError);
    }, TICK_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.stopped = true;
    this.current?.controller.abort();
  }

  setPlaybackActive(sessionId: string, active: boolean): void {
    if (active) {
      this.leases.set(sessionId, Date.now() + PLAYBACK_LEASE_MS);
      this.current?.controller.abort();
    } else {
      this.leases.delete(sessionId);
    }
  }

  beginStream(): () => void {
    this.openStreams += 1;
    this.current?.controller.abort();
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      this.openStreams -= 1;
      this.streamActiveUntil = Date.now() + RECENT_STREAM_MS;
    };
  }

  request(fileType: FileType, fileId: number): void {
    const job = fileType === "movie"
      ? { type: "movie" as const, id: fileId }
      : this.jobForEpisode(fileId);
    if (!job) return;
    const key = `${job.type}:${job.id}`;
    if (this.current && this.current.job.type === job.type && this.current.job.id === job.id) return;
    if ((this.retryAfter.get(key) ?? 0) > Date.now()) return;
    this.requested.set(key, job);
  }

  private isIdle(now: number): boolean {
    for (const [id, expiresAt] of this.leases) {
      if (expiresAt <= now) this.leases.delete(id);
    }
    if (this.options.isOtherBackgroundWorkBusy?.()) return false;
    return this.leases.size === 0 && this.openStreams === 0 && now >= this.streamActiveUntil;
  }

  private jobForEpisode(episodeId: number): Job | null {
    const episode = this.db
      .select({ seasonId: tvEpisodes.seasonId })
      .from(tvEpisodes)
      .where(eq(tvEpisodes.id, episodeId))
      .get();
    return episode ? { type: "season", id: episode.seasonId } : null;
  }

  private nextJob(now: number): Job | null {
    if (this.interrupted) {
      const job = this.interrupted;
      this.interrupted = null;
      return job;
    }
    for (const [key, job] of this.requested) {
      this.requested.delete(key);
      if ((this.retryAfter.get(key) ?? 0) <= now) return job;
    }
    if (now < this.nextSweepAt) return null;

    const movies = this.db.select().from(movieFiles).orderBy(desc(movieFiles.id)).all();
    for (const movie of movies) {
      if (!playbackMarkersAnalyzed(movie)) return { type: "movie", id: movie.id };
    }
    const episodes = this.db.select().from(tvEpisodes).orderBy(desc(tvEpisodes.id)).all();
    for (const episode of episodes) {
      if (!playbackMarkersAnalyzed(episode)) {
        return { type: "season", id: episode.seasonId };
      }
    }
    this.nextSweepAt = now + SWEEP_RETRY_MS;
    return null;
  }

  private readMarkers(fileType: FileType, fileId: number) {
    return this.db.select().from(playbackMarkers)
      .where(and(eq(playbackMarkers.fileType, fileType), eq(playbackMarkers.fileId, fileId)))
      .all();
  }

  private writeMarkers(fileType: FileType, fileId: number, markers: PlaybackMarker[], mtimeMs: number): void {
    const existing = this.readMarkers(fileType, fileId);
    const manualKinds = new Set(existing.filter((row) => row.source === "manual").map((row) => row.kind));
    this.db.delete(playbackMarkers)
      .where(and(
        eq(playbackMarkers.fileType, fileType),
        eq(playbackMarkers.fileId, fileId),
        ne(playbackMarkers.source, "manual"),
      ))
      .run();
    for (const marker of normalizeMarkers(markers)) {
      if (manualKinds.has(marker.kind)) continue;
      this.db.insert(playbackMarkers).values({
        fileType,
        fileId,
        kind: marker.kind,
        startMs: Math.round(marker.startMs),
        endMs: Math.round(marker.endMs),
        skipToMs: Math.round(marker.skipToMs),
        confidence: marker.confidence,
        source: marker.source,
        algorithmVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
        updatedAt: new Date(),
      }).run();
    }
    if (fileType === "movie") {
      this.db.update(movieFiles).set({
        markersAnalyzedMtimeMs: mtimeMs,
        markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
      }).where(eq(movieFiles.id, fileId)).run();
    } else {
      this.db.update(tvEpisodes).set({
        markersAnalyzedMtimeMs: mtimeMs,
        markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
      }).where(eq(tvEpisodes.id, fileId)).run();
    }
  }

  private async creditsForFile(
    filePath: string,
    durationMs: number,
    type: FileType,
    signal: AbortSignal,
    streams: { hasAudio: boolean; hasVideo: boolean },
  ): Promise<PlaybackMarker | null> {
    if (durationMs < MIN_CREDITS_MEDIA_MS || !streams.hasVideo) return null;
    const durationSeconds = durationMs / 1000;
    const maxWindow = type === "movie"
      ? MOVIE_CREDITS_WINDOW_SECONDS
      : EPISODE_CREDITS_WINDOW_SECONDS;
    const windowSeconds = Math.min(
      maxWindow,
      Math.max(CREDITS_WINDOW_MIN_SECONDS, durationSeconds * 0.2),
    );
    const startSeconds = Math.max(0, durationSeconds - windowSeconds);
    const actualDuration = Math.min(windowSeconds, durationSeconds - startSeconds);
    const audio = streams.hasAudio
      ? await extractAudioFeatures(filePath, {
          startSeconds,
          durationSeconds: actualDuration,
          signal,
        })
      : new Float32Array();
    signal.throwIfAborted();
    const visual = await extractVisualFeatures(filePath, {
      startSeconds,
      durationSeconds: actualDuration,
      signal,
    });
    signal.throwIfAborted();
    return detectCreditsMarker({
      audio,
      visual,
      durationMs,
      windowStartMs: Math.round(startSeconds * 1000),
    });
  }

  private async analyzeMovie(movie: MovieRow, signal: AbortSignal): Promise<void> {
    if (!fs.existsSync(movie.filePath)) {
      this.writeMarkers("movie", movie.id, [], fileMtime(movie));
      return;
    }
    try {
      const probe = await probeFile(movie.filePath, { includeChapters: true, signal });
      signal.throwIfAborted();
      const durationMs = probe?.durationMs || movie.durationMs || 0;
      const markers = markersFromChapters(probe?.chapters, durationMs);
      if (!markers.some((marker) => marker.kind === "credits")) {
        const credits = await this.creditsForFile(movie.filePath, durationMs, "movie", signal, {
          hasAudio: (probe?.audioTracks.length ?? 1) > 0,
          hasVideo: probe ? Boolean(probe.videoCodec) : true,
        });
        if (credits) markers.push(credits);
      }
      signal.throwIfAborted();
      this.writeMarkers("movie", movie.id, markers, fileMtime(movie));
    } catch (error) {
      if (signal.aborted) throw error;
      this.options.onError(error);
      this.writeMarkers("movie", movie.id, [], fileMtime(movie));
    }
  }

  private async analyzeSeason(seasonId: number, signal: AbortSignal): Promise<void> {
    const season = await this.db.query.tvSeasons.findFirst({ where: eq(tvSeasons.id, seasonId) });
    if (!season) return;
    const episodes = this.db.select().from(tvEpisodes)
      .where(eq(tvEpisodes.seasonId, seasonId))
      .orderBy(tvEpisodes.episodeNumber, tvEpisodes.id)
      .all();
    if (!episodes.length) return;

    const perEpisode = new Map<number, PlaybackMarker[]>();
    const audioCandidates: Array<{ episodeId: number; durationMs: number; features: Float32Array }> = [];

    for (const episode of episodes) {
      signal.throwIfAborted();
      if (!fs.existsSync(episode.filePath)) {
        perEpisode.set(episode.id, []);
        continue;
      }
      try {
        const probe = await probeFile(episode.filePath, { includeChapters: true, signal });
        signal.throwIfAborted();
        const durationMs = probe?.durationMs || episode.durationMs || 0;
        const markers = markersFromChapters(probe?.chapters, durationMs);
        if (!markers.some((marker) => marker.kind === "credits")) {
          const credits = await this.creditsForFile(episode.filePath, durationMs, "episode", signal, {
            hasAudio: (probe?.audioTracks.length ?? 1) > 0,
            hasVideo: probe ? Boolean(probe.videoCodec) : true,
          });
          if (credits) markers.push(credits);
        }
        perEpisode.set(episode.id, markers);

        if (!markers.some((marker) => marker.kind === "intro") && durationMs >= 4 * 60_000) {
          const scanSeconds = Math.min(
            INTRO_SCAN_MAX_SECONDS,
            Math.max(90, (durationMs / 1000) * 0.28),
          );
          const features = await extractAudioFeatures(episode.filePath, {
            startSeconds: 0,
            durationSeconds: scanSeconds,
            signal,
          });
          signal.throwIfAborted();
          if (features.length > 0) {
            audioCandidates.push({ episodeId: episode.id, durationMs, features });
          }
        }
      } catch (error) {
        if (signal.aborted) throw error;
        this.options.onError(error);
        perEpisode.set(episode.id, []);
      }
    }

    for (const match of detectSeasonIntroMarkers(audioCandidates)) {
      const markers = perEpisode.get(match.episodeId);
      if (markers && !markers.some((marker) => marker.kind === "intro")) {
        markers.push(match.marker);
      }
    }

    for (const episode of episodes) {
      signal.throwIfAborted();
      const markers = perEpisode.get(episode.id) ?? [];
      this.writeMarkers("episode", episode.id, markers, fileMtime(episode));
    }
  }

  async runOnce(): Promise<void> {
    const now = Date.now();
    if (this.stopped || this.current || !this.isIdle(now)) return;
    for (const [key, until] of this.retryAfter) {
      if (until <= now) this.retryAfter.delete(key);
    }
    const job = this.nextJob(now);
    if (!job) return;

    const controller = new AbortController();
    this.current = { job, controller };
    const key = `${job.type}:${job.id}`;
    try {
      if (job.type === "movie") {
        const movie = await this.db.query.movieFiles.findFirst({ where: eq(movieFiles.id, job.id) });
        if (!movie || playbackMarkersAnalyzed(movie)) return;
        await this.analyzeMovie(movie, controller.signal);
      } else {
        const stale = this.db.select().from(tvEpisodes)
          .where(eq(tvEpisodes.seasonId, job.id)).all()
          .some((episode) => !playbackMarkersAnalyzed(episode));
        if (!stale) return;
        await this.analyzeSeason(job.id, controller.signal);
      }
    } catch (error) {
      if (controller.signal.aborted && !this.stopped) {
        this.interrupted = job;
      } else if (!this.stopped) {
        this.retryAfter.set(key, Date.now() + RETRY_MS);
        throw error;
      }
    } finally {
      this.current = null;
    }
  }
}
