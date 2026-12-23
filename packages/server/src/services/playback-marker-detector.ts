import fs from "node:fs";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type {
  BackgroundJobStatus,
  BackgroundJobWaitReason,
  PlaybackMarker,
  PlaybackMarkerKind,
  PlaybackMarkersBackgroundProgress,
} from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import {
  mediaItems,
  movieFiles,
  playbackMarkers,
  tvEpisodes,
  tvSeasons,
  type PlaybackMarkerRow,
} from "../db/schema.js";
import { probeFile } from "../utils/ffmpeg.js";
import {
  PLAYBACK_MARKER_ANALYZER_VERSION,
  detectCreditsMarker,
  detectSeasonIntroMarkers,
  extractAudioFeatures,
  extractVisualFeatures,
  markersFromChapters,
  mergePlaybackMarkers,
} from "./playback-marker-analysis.js";

type FileType = "movie" | "episode";
type MovieRow = typeof movieFiles.$inferSelect;
type EpisodeRow = typeof tvEpisodes.$inferSelect;
type Job =
  | { type: "movie"; id: number }
  | { type: "episode"; id: number }
  | { type: "season"; id: number };

const TICK_MS = 3_000;
const PLAYBACK_LEASE_MS = 90_000;
const RECENT_STREAM_MS = 3 * 60_000;
const RETRY_MS = 5 * 60_000;
const SWEEP_RETRY_MS = 60_000;
const MIN_CREDITS_MEDIA_MS = 4 * 60_000;
const INTRO_SCAN_MAX_SECONDS = 18 * 60;
const MOVIE_CREDITS_WINDOW_SECONDS = 12 * 60;
const CREDITS_WINDOW_MIN_SECONDS = 90;

type AnalyzedFile = {
  fileMtimeMs?: number | null;
  markersAnalyzedMtimeMs?: number | null;
  markersAnalyzerVersion?: number | null;
  markersIntroAnalyzedMtimeMs?: number | null;
  markersIntroAnalyzerVersion?: number | null;
};

function fileMtime(row: { fileMtimeMs?: number | null }): number {
  return Math.trunc(row.fileMtimeMs ?? 0);
}

function jobKey(job: Job): string {
  return `${job.type}:${job.id}`;
}

function formatMovieLabel(title: string, year?: number | null): string {
  return year ? `${title} (${year})` : title;
}

function formatEpisodeLabel(
  showTitle: string,
  seasonNumber: number,
  episodeNumber: number,
  episodeTitle?: string | null,
): string {
  const code = `S${String(seasonNumber).padStart(2, "0")}E${String(episodeNumber).padStart(2, "0")}`;
  return `${showTitle}: ${code}${episodeTitle ? ` · ${episodeTitle}` : ""}`;
}

export function playbackCreditsAnalyzed(row: AnalyzedFile): boolean {
  return row.markersAnalyzerVersion === PLAYBACK_MARKER_ANALYZER_VERSION &&
    row.markersAnalyzedMtimeMs === fileMtime(row);
}

export function playbackIntroAnalyzed(row: AnalyzedFile): boolean {
  return row.markersIntroAnalyzerVersion === PLAYBACK_MARKER_ANALYZER_VERSION &&
    row.markersIntroAnalyzedMtimeMs === fileMtime(row);
}

export function playbackMarkersAnalyzed(row: AnalyzedFile): boolean {
  if (!playbackCreditsAnalyzed(row)) return false;
  // Movies have no separate intro stage. Episode rows carry this optional field.
  if (row.markersIntroAnalyzerVersion === undefined) return true;
  return playbackIntroAnalyzed(row);
}

export class PlaybackMarkerDetector {
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private current: {
    job: Job;
    controller: AbortController;
    label?: string;
    stage?: string | null;
  } | null = null;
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

  isBusy(): boolean {
    return this.current !== null || this.requested.size > 0;
  }

  async getProgress(): Promise<PlaybackMarkersBackgroundProgress> {
    const now = Date.now();
    const version = PLAYBACK_MARKER_ANALYZER_VERSION;
    const movies = this.db.select({
      total: sql<number>`count(*)`,
      completed: sql<number>`coalesce(sum(case when ${movieFiles.markersAnalyzerVersion} = ${version} and ${movieFiles.markersAnalyzedMtimeMs} = coalesce(${movieFiles.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
    }).from(movieFiles).get() ?? { total: 0, completed: 0 };
    const episodes = this.db.select({
      total: sql<number>`count(*)`,
      creditsCompleted: sql<number>`coalesce(sum(case when ${tvEpisodes.markersAnalyzerVersion} = ${version} and ${tvEpisodes.markersAnalyzedMtimeMs} = coalesce(${tvEpisodes.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
      introsCompleted: sql<number>`coalesce(sum(case when ${tvEpisodes.markersIntroAnalyzerVersion} = ${version} and ${tvEpisodes.markersIntroAnalyzedMtimeMs} = coalesce(${tvEpisodes.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
    }).from(tvEpisodes).get() ?? { total: 0, creditsCompleted: 0, introsCompleted: 0 };

    const total = movies.total + episodes.total * 2;
    const completed = movies.completed + episodes.creditsCompleted + episodes.introsCompleted;
    const remaining = Math.max(0, total - completed);
    let status: BackgroundJobStatus;
    let waitingFor: BackgroundJobWaitReason | null = null;
    if (this.current) {
      status = "running";
    } else if (remaining > 0 || this.requested.size > 0) {
      if (!this.timer) {
        status = "paused";
      } else {
        status = "waiting";
        if (this.playbackHoldActive(now)) waitingFor = "playback";
        else if (this.options.isOtherBackgroundWorkBusy?.()) waitingFor = "other-job";
      }
    } else {
      status = total === 0 ? "empty" : "complete";
    }

    const job = this.current?.job;
    const current = job ? {
      job: job.type === "movie"
        ? "movie-credits" as const
        : job.type === "episode"
          ? "episode-credits" as const
          : "season-intros" as const,
      label: this.current?.label ?? (job.type === "movie" ? "Movie" : job.type === "episode" ? "Episode" : "Season"),
      stage: this.current?.stage ?? null,
    } : null;

    return {
      status,
      waitingFor,
      current,
      movieCredits: { completed: movies.completed, total: movies.total },
      episodeCredits: { completed: episodes.creditsCompleted, total: episodes.total },
      seasonIntros: { completed: episodes.introsCompleted, total: episodes.total },
    };
  }

  private setStage(stage: string | null): void {
    if (this.current) this.current.stage = stage;
  }

  private describeJob(job: Job): string {
    if (job.type === "movie") {
      const row = this.db.select({ title: mediaItems.title, year: mediaItems.year })
        .from(movieFiles)
        .innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id))
        .where(eq(movieFiles.id, job.id))
        .get();
      return row ? formatMovieLabel(row.title, row.year) : "Movie";
    }
    if (job.type === "episode") {
      const row = this.db.select({
        showTitle: mediaItems.title,
        seasonNumber: tvSeasons.seasonNumber,
        episodeNumber: tvEpisodes.episodeNumber,
        episodeTitle: tvEpisodes.title,
      }).from(tvEpisodes)
        .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
        .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id))
        .where(eq(tvEpisodes.id, job.id))
        .get();
      return row
        ? formatEpisodeLabel(row.showTitle, row.seasonNumber, row.episodeNumber, row.episodeTitle)
        : "Episode";
    }
    const row = this.db.select({
      showTitle: mediaItems.title,
      seasonNumber: tvSeasons.seasonNumber,
    }).from(tvSeasons)
      .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id))
      .where(eq(tvSeasons.id, job.id))
      .get();
    return row ? `${row.showTitle}: Season ${row.seasonNumber}` : "Season";
  }

  private enqueue(job: Job): void {
    const key = jobKey(job);
    if (this.current && jobKey(this.current.job) === key) return;
    if ((this.retryAfter.get(key) ?? 0) > Date.now()) return;
    this.requested.set(key, job);
  }

  request(fileType: FileType, fileId: number): void {
    if (fileType === "movie") {
      this.enqueue({ type: "movie", id: fileId });
      return;
    }
    const episode = this.db.select().from(tvEpisodes).where(eq(tvEpisodes.id, fileId)).get();
    if (!episode) return;
    if (!playbackCreditsAnalyzed(episode)) {
      this.enqueue({ type: "episode", id: episode.id });
    } else if (!playbackIntroAnalyzed(episode)) {
      this.enqueue({ type: "season", id: episode.seasonId });
    }
  }

  private playbackHoldActive(now: number): boolean {
    for (const [id, expiresAt] of this.leases) {
      if (expiresAt <= now) this.leases.delete(id);
    }
    return this.leases.size > 0 || this.openStreams > 0 || now < this.streamActiveUntil;
  }

  private isIdle(now: number): boolean {
    if (this.options.isOtherBackgroundWorkBusy?.()) return false;
    return !this.playbackHoldActive(now);
  }

  private nextJob(now: number): Job | null {
    for (const [key, job] of this.requested) {
      this.requested.delete(key);
      if ((this.retryAfter.get(key) ?? 0) <= now) return job;
    }
    if (now < this.nextSweepAt) return null;

    const movies = this.db.select().from(movieFiles).orderBy(desc(movieFiles.id)).all();
    for (const movie of movies) {
      if (!playbackCreditsAnalyzed(movie)) return { type: "movie", id: movie.id };
    }
    const episodes = this.db.select().from(tvEpisodes).orderBy(desc(tvEpisodes.id)).all();
    for (const episode of episodes) {
      if (!playbackCreditsAnalyzed(episode)) return { type: "episode", id: episode.id };
    }
    for (const episode of episodes) {
      if (!playbackIntroAnalyzed(episode)) return { type: "season", id: episode.seasonId };
    }
    this.nextSweepAt = now + SWEEP_RETRY_MS;
    return null;
  }

  private readMarkers(fileType: FileType, fileId: number): PlaybackMarkerRow[] {
    return this.db.select().from(playbackMarkers)
      .where(and(eq(playbackMarkers.fileType, fileType), eq(playbackMarkers.fileId, fileId)))
      .all();
  }

  private replaceMarkerKinds(
    fileType: FileType,
    fileId: number,
    kinds: readonly PlaybackMarkerKind[],
    markers: readonly PlaybackMarker[],
  ): void {
    if (kinds.length === 0) return;
    const existing = this.readMarkers(fileType, fileId);
    const manualKinds = new Set(
      existing
        .filter((row) => row.source === "manual" && kinds.includes(row.kind))
        .map((row) => row.kind),
    );
    this.db.delete(playbackMarkers)
      .where(and(
        eq(playbackMarkers.fileType, fileType),
        eq(playbackMarkers.fileId, fileId),
        inArray(playbackMarkers.kind, [...kinds]),
        ne(playbackMarkers.source, "manual"),
      ))
      .run();
    for (const marker of mergePlaybackMarkers(markers)) {
      if (!kinds.includes(marker.kind) || manualKinds.has(marker.kind)) continue;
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
  }

  private markMovieCreditsAnalyzed(fileId: number, mtimeMs: number): void {
    this.db.update(movieFiles).set({
      markersAnalyzedMtimeMs: mtimeMs,
      markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
    }).where(eq(movieFiles.id, fileId)).run();
  }

  private markEpisodeCreditsAnalyzed(fileId: number, mtimeMs: number, introChapterFound: boolean): void {
    const update = {
      markersAnalyzedMtimeMs: mtimeMs,
      markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
      ...(introChapterFound
        ? {
            markersIntroAnalyzedMtimeMs: mtimeMs,
            markersIntroAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
          }
        : {}),
    };
    this.db.update(tvEpisodes).set(update).where(eq(tvEpisodes.id, fileId)).run();
  }

  private markEpisodeIntroAnalyzed(fileId: number, mtimeMs: number): void {
    this.db.update(tvEpisodes).set({
      markersIntroAnalyzedMtimeMs: mtimeMs,
      markersIntroAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
    }).where(eq(tvEpisodes.id, fileId)).run();
  }

  /** Movie-only hybrid credits inference. Episodes use embedded chapters only. */
  private async creditsForMovie(
    filePath: string,
    durationMs: number,
    signal: AbortSignal,
    streams: { hasAudio: boolean; hasVideo: boolean },
  ): Promise<PlaybackMarker | null> {
    if (durationMs < MIN_CREDITS_MEDIA_MS || !streams.hasVideo) return null;
    const durationSeconds = durationMs / 1000;
    const windowSeconds = Math.min(
      MOVIE_CREDITS_WINDOW_SECONDS,
      Math.max(CREDITS_WINDOW_MIN_SECONDS, durationSeconds * 0.2),
    );
    const startSeconds = Math.max(0, durationSeconds - windowSeconds);
    const actualDuration = Math.min(windowSeconds, durationSeconds - startSeconds);
    if (streams.hasAudio) this.setStage("Analyzing audio");
    const audio = streams.hasAudio
      ? await extractAudioFeatures(filePath, {
          startSeconds,
          durationSeconds: actualDuration,
          signal,
        })
      : new Float32Array();
    signal.throwIfAborted();
    this.setStage("Analyzing picture");
    const visual = await extractVisualFeatures(filePath, {
      startSeconds,
      durationSeconds: actualDuration,
      signal,
    });
    signal.throwIfAborted();
    this.setStage("Identifying credits");
    return detectCreditsMarker({
      audio,
      visual,
      durationMs,
      windowStartMs: Math.round(startSeconds * 1000),
    });
  }

  private async analyzeMovie(movie: MovieRow, signal: AbortSignal): Promise<void> {
    this.setStage("Checking chapters");
    const mtimeMs = fileMtime(movie);
    if (!fs.existsSync(movie.filePath)) {
      this.replaceMarkerKinds("movie", movie.id, ["intro", "credits"], []);
      this.markMovieCreditsAnalyzed(movie.id, mtimeMs);
      return;
    }
    try {
      const probe = await probeFile(movie.filePath, { includeChapters: true, signal });
      signal.throwIfAborted();
      const durationMs = probe?.durationMs || movie.durationMs || 0;
      const markers = markersFromChapters(probe?.chapters, durationMs);
      if (!markers.some((marker) => marker.kind === "credits")) {
        const credits = await this.creditsForMovie(movie.filePath, durationMs, signal, {
          hasAudio: (probe?.audioTracks.length ?? 1) > 0,
          hasVideo: probe ? Boolean(probe.videoCodec) : true,
        });
        if (credits) markers.push(credits);
      }
      signal.throwIfAborted();
      this.replaceMarkerKinds("movie", movie.id, ["intro", "credits"], markers);
      this.markMovieCreditsAnalyzed(movie.id, mtimeMs);
    } catch (error) {
      if (signal.aborted) throw error;
      this.options.onError(error);
      this.replaceMarkerKinds("movie", movie.id, ["intro", "credits"], []);
      this.markMovieCreditsAnalyzed(movie.id, mtimeMs);
    }
  }

  private async analyzeEpisodeChapters(episode: EpisodeRow, signal: AbortSignal): Promise<void> {
    this.setStage("Checking embedded chapters");
    const mtimeMs = fileMtime(episode);
    let introChapterFound = false;
    try {
      if (!fs.existsSync(episode.filePath)) {
        this.replaceMarkerKinds("episode", episode.id, ["credits", "intro"], []);
        this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, true);
        return;
      }
      const probe = await probeFile(episode.filePath, { includeChapters: true, signal });
      signal.throwIfAborted();
      const durationMs = probe?.durationMs || episode.durationMs || 0;
      const chapterMarkers = markersFromChapters(probe?.chapters, durationMs);
      this.replaceMarkerKinds(
        "episode",
        episode.id,
        ["credits"],
        chapterMarkers.filter((marker) => marker.kind === "credits"),
      );
      const introMarkers = chapterMarkers.filter((marker) => marker.kind === "intro");
      if (introMarkers.length > 0) {
        introChapterFound = true;
        this.replaceMarkerKinds("episode", episode.id, ["intro"], introMarkers);
      }
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, introChapterFound);
    } catch (error) {
      if (signal.aborted) throw error;
      this.options.onError(error);
      this.replaceMarkerKinds("episode", episode.id, ["credits"], []);
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, false);
    }
  }

  private async analyzeSeasonIntros(seasonId: number, signal: AbortSignal): Promise<void> {
    const season = await this.db.query.tvSeasons.findFirst({ where: eq(tvSeasons.id, seasonId) });
    if (!season) return;
    const episodes = this.db.select().from(tvEpisodes)
      .where(eq(tvEpisodes.seasonId, seasonId))
      .orderBy(tvEpisodes.episodeNumber, tvEpisodes.id)
      .all();
    if (!episodes.length) return;

    const audioCandidates: Array<{ episodeId: number; durationMs: number; features: Float32Array }> = [];

    for (const [index, episode] of episodes.entries()) {
      signal.throwIfAborted();
      if (playbackIntroAnalyzed(episode)) continue;
      const existingIntro = this.readMarkers("episode", episode.id)
        .find((marker) => marker.kind === "intro");
      if (existingIntro?.source === "chapters") {
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
        continue;
      }
      if (!fs.existsSync(episode.filePath)) {
        this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
        continue;
      }
      try {
        const probe = await probeFile(episode.filePath, { includeChapters: true, signal });
        signal.throwIfAborted();
        const durationMs = probe?.durationMs || episode.durationMs || 0;
        const hasAudio = (probe?.audioTracks.length ?? 1) > 0;
        if (!hasAudio || durationMs < 4 * 60_000) {
          this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
          this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
          continue;
        }
        const scanSeconds = Math.min(
          INTRO_SCAN_MAX_SECONDS,
          Math.max(90, (durationMs / 1000) * 0.28),
        );
        this.setStage(`Sampling episode ${index + 1} of ${episodes.length}`);
        const features = await extractAudioFeatures(episode.filePath, {
          startSeconds: 0,
          durationSeconds: scanSeconds,
          signal,
        });
        signal.throwIfAborted();
        if (features.length > 0) {
          audioCandidates.push({ episodeId: episode.id, durationMs, features });
        } else {
          this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
          this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
        }
      } catch (error) {
        if (signal.aborted) throw error;
        this.options.onError(error);
        this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
      }
    }

    this.setStage("Matching intro music");
    const introByEpisode = new Map(
      detectSeasonIntroMarkers(audioCandidates).map((match) => [match.episodeId, match.marker]),
    );
    for (const episode of episodes) {
      signal.throwIfAborted();
      if (playbackIntroAnalyzed(episode)) continue;
      const existingIntro = this.readMarkers("episode", episode.id)
        .find((marker) => marker.kind === "intro");
      if (existingIntro?.source === "chapters") {
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
        continue;
      }
      const match = introByEpisode.get(episode.id);
      this.replaceMarkerKinds("episode", episode.id, ["intro"], match ? [match] : []);
      this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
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
    this.current = { job, controller, label: this.describeJob(job), stage: null };
    const key = jobKey(job);
    try {
      if (job.type === "movie") {
        const movie = await this.db.query.movieFiles.findFirst({ where: eq(movieFiles.id, job.id) });
        if (!movie || playbackCreditsAnalyzed(movie)) return;
        await this.analyzeMovie(movie, controller.signal);
      } else if (job.type === "episode") {
        const episode = await this.db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, job.id) });
        if (!episode || playbackCreditsAnalyzed(episode)) return;
        await this.analyzeEpisodeChapters(episode, controller.signal);
      } else {
        const stale = this.db.select().from(tvEpisodes)
          .where(eq(tvEpisodes.seasonId, job.id)).all()
          .some((episode) => !playbackIntroAnalyzed(episode));
        if (!stale) return;
        await this.analyzeSeasonIntros(job.id, controller.signal);
      }
    } catch (error) {
      if (controller.signal.aborted && !this.stopped) {
        this.enqueue(job);
      } else if (!this.stopped) {
        this.retryAfter.set(key, Date.now() + RETRY_MS);
        throw error;
      }
    } finally {
      this.current = null;
    }
  }
}
