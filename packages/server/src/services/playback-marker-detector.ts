import fs from "node:fs";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type {
  BackgroundJobStatus,
  BackgroundJobWaitReason,
  PlaybackMarker,
  PlaybackMarkerJobType,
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
  playbackMarkersFromIntroDb,
  type IntroDbLookup,
  type IntroDbQuery,
} from "./introdb.js";
import { findRecapIntroMarker } from "./recap-intro-detector.js";
import {
  INTRO_AUDIO_HOP_SECONDS,
  PLAYBACK_INTRODB_ANALYZER_VERSION,
  PLAYBACK_INTRO_ANALYZER_VERSION,
  PLAYBACK_MARKER_ANALYZER_VERSION,
  detectCreditsMarker,
  detectSeasonIntroMarkers,
  extractAudioFeatures,
  extractIntroAudioFeatures,
  extractVisualFeatures,
  markersFromChapters,
  mergePlaybackMarkers,
  type SeasonAudioFeatures,
  type SeasonIntroMatch,
} from "./playback-marker-analysis.js";

type FileType = "movie" | "episode";
type MovieRow = typeof movieFiles.$inferSelect;
type EpisodeRow = typeof tvEpisodes.$inferSelect;
type Job =
  | { type: "movie-introdb"; id: number }
  | { type: "episode-introdb"; id: number }
  | { type: "movie"; id: number }
  | { type: "episode"; id: number }
  | { type: "season"; id: number };

const TICK_MS = 3_000;
const INTRODB_CONCURRENCY = 5;
const PLAYBACK_LEASE_MS = 90_000;
const RECENT_STREAM_MS = 3 * 60_000;
const RETRY_MS = 5 * 60_000;
const SWEEP_RETRY_MS = 60_000;
const MIN_CREDITS_MEDIA_MS = 4 * 60_000;
const MOVIE_CREDITS_WINDOW_FRACTION = 0.1;
const MOVIE_CREDITS_WINDOW_MAX_SECONDS = 15 * 60;
const INTRO_PRIMARY_SCAN_FRACTION = 0.15;
const INTRO_PRIMARY_SCAN_MAX_SECONDS = 8 * 60;
const INTRO_EXPANDED_SCAN_FRACTION = 0.3;
const INTRO_EXPANDED_SCAN_MAX_SECONDS = 15 * 60;

type AnalyzedFile = {
  fileMtimeMs?: number | null;
  markersIntroDbAnalyzedMtimeMs?: number | null;
  markersIntroDbAnalyzerVersion?: number | null;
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

function isIntroDbJob(job: Job): boolean {
  return job.type === "movie-introdb" || job.type === "episode-introdb";
}

function playbackMarkerJobType(job: Job): PlaybackMarkerJobType {
  switch (job.type) {
    case "movie-introdb":
      return "movie-introdb";
    case "episode-introdb":
      return "episode-introdb";
    case "movie":
      return "movie-credits";
    case "episode":
      return "episode-credits";
    case "season":
      return "season-intros";
  }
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

export function playbackIntroDbAnalyzed(row: AnalyzedFile): boolean {
  return row.markersIntroDbAnalyzerVersion === PLAYBACK_INTRODB_ANALYZER_VERSION &&
    row.markersIntroDbAnalyzedMtimeMs === fileMtime(row);
}

export function playbackIntroAnalyzed(row: AnalyzedFile): boolean {
  return row.markersIntroAnalyzerVersion === PLAYBACK_INTRO_ANALYZER_VERSION &&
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
    jobs: Job[];
    controller: AbortController;
    label: string;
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
      introDb?: IntroDbLookup;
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
    const introDbVersion = PLAYBACK_INTRODB_ANALYZER_VERSION;
    const version = PLAYBACK_MARKER_ANALYZER_VERSION;
    const introVersion = PLAYBACK_INTRO_ANALYZER_VERSION;
    const movies = this.db.select({
      total: sql<number>`count(*)`,
      introDbCompleted: sql<number>`coalesce(sum(case when ${movieFiles.markersIntroDbAnalyzerVersion} = ${introDbVersion} and ${movieFiles.markersIntroDbAnalyzedMtimeMs} = coalesce(${movieFiles.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
      completed: sql<number>`coalesce(sum(case when ${movieFiles.markersAnalyzerVersion} = ${version} and ${movieFiles.markersAnalyzedMtimeMs} = coalesce(${movieFiles.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
    }).from(movieFiles).get() ?? { total: 0, introDbCompleted: 0, completed: 0 };
    const episodes = this.db.select({
      total: sql<number>`count(*)`,
      introDbCompleted: sql<number>`coalesce(sum(case when ${tvEpisodes.markersIntroDbAnalyzerVersion} = ${introDbVersion} and ${tvEpisodes.markersIntroDbAnalyzedMtimeMs} = coalesce(${tvEpisodes.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
      creditsCompleted: sql<number>`coalesce(sum(case when ${tvEpisodes.markersAnalyzerVersion} = ${version} and ${tvEpisodes.markersAnalyzedMtimeMs} = coalesce(${tvEpisodes.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
      introsCompleted: sql<number>`coalesce(sum(case when ${tvEpisodes.markersIntroAnalyzerVersion} = ${introVersion} and ${tvEpisodes.markersIntroAnalyzedMtimeMs} = coalesce(${tvEpisodes.fileMtimeMs}, 0) then 1 else 0 end), 0)`,
    }).from(tvEpisodes).get() ?? {
      total: 0,
      introDbCompleted: 0,
      creditsCompleted: 0,
      introsCompleted: 0,
    };

    const introDbTotal = movies.total + episodes.total;
    const introDbCompleted = movies.introDbCompleted + episodes.introDbCompleted;
    const total = introDbTotal + movies.total + episodes.total * 2;
    const completed =
      introDbCompleted + movies.completed + episodes.creditsCompleted + episodes.introsCompleted;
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

    const job = this.current?.jobs[0];
    const current = job ? {
      job: playbackMarkerJobType(job),
      label: this.current?.label ?? (
        job.type === "movie" || job.type === "movie-introdb"
          ? "Movie"
          : job.type === "episode" || job.type === "episode-introdb"
            ? "Episode"
            : "Season"
      ),
      stage: this.current?.stage ?? null,
    } : null;

    return {
      status,
      waitingFor,
      current,
      introDbLookups: { completed: introDbCompleted, total: introDbTotal },
      movieCredits: { completed: movies.completed, total: movies.total },
      episodeCredits: { completed: episodes.creditsCompleted, total: episodes.total },
      seasonIntros: { completed: episodes.introsCompleted, total: episodes.total },
    };
  }

  private setStage(stage: string | null): void {
    if (this.current) this.current.stage = stage;
  }

  private describeJob(job: Job): string {
    if (job.type === "movie" || job.type === "movie-introdb") {
      const row = this.db.select({ title: mediaItems.title, year: mediaItems.year })
        .from(movieFiles)
        .innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id))
        .where(eq(movieFiles.id, job.id))
        .get();
      return row ? formatMovieLabel(row.title, row.year) : "Movie";
    }
    if (job.type === "episode" || job.type === "episode-introdb") {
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
    if (this.current?.jobs.some((active) => jobKey(active) === key)) return;
    if ((this.retryAfter.get(key) ?? 0) > Date.now()) return;
    this.requested.set(key, job);
  }

  request(fileType: FileType, fileId: number): void {
    if (fileType === "movie") {
      const movie = this.db.select().from(movieFiles).where(eq(movieFiles.id, fileId)).get();
      if (!movie) return;
      if (!playbackIntroDbAnalyzed(movie)) {
        this.enqueue({ type: "movie-introdb", id: movie.id });
      } else if (!playbackCreditsAnalyzed(movie)) {
        this.enqueue({ type: "movie", id: movie.id });
      }
      return;
    }
    const episode = this.db.select().from(tvEpisodes).where(eq(tvEpisodes.id, fileId)).get();
    if (!episode) return;
    if (!playbackIntroDbAnalyzed(episode)) {
      this.enqueue({ type: "episode-introdb", id: episode.id });
    } else if (!playbackCreditsAnalyzed(episode)) {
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

  private takeRequestedJob(
    now: number,
    predicate: (job: Job) => boolean,
  ): Job | null {
    for (const [key, job] of this.requested) {
      if (!predicate(job)) continue;
      this.requested.delete(key);
      if ((this.retryAfter.get(key) ?? 0) <= now) return job;
    }
    return null;
  }

  private nextIntroDbSweepJob(now: number, excluded?: ReadonlySet<string>): Job | null {
    const movies = this.db.select().from(movieFiles).orderBy(desc(movieFiles.id)).all();
    for (const movie of movies) {
      if (playbackIntroDbAnalyzed(movie)) continue;
      const job: Job = { type: "movie-introdb", id: movie.id };
      if (excluded?.has(jobKey(job))) continue;
      if ((this.retryAfter.get(jobKey(job)) ?? 0) <= now) return job;
    }
    const episodes = this.db.select().from(tvEpisodes).orderBy(desc(tvEpisodes.id)).all();
    for (const episode of episodes) {
      if (playbackIntroDbAnalyzed(episode)) continue;
      const job: Job = { type: "episode-introdb", id: episode.id };
      if (excluded?.has(jobKey(job))) continue;
      if ((this.retryAfter.get(jobKey(job)) ?? 0) <= now) return job;
    }
    return null;
  }

  private nextLocalSweepJob(now: number): Job | null {
    const movies = this.db.select().from(movieFiles).orderBy(desc(movieFiles.id)).all();
    for (const movie of movies) {
      if (playbackCreditsAnalyzed(movie)) continue;
      const job: Job = { type: "movie", id: movie.id };
      if ((this.retryAfter.get(jobKey(job)) ?? 0) <= now) return job;
    }
    const episodes = this.db.select().from(tvEpisodes).orderBy(desc(tvEpisodes.id)).all();
    for (const episode of episodes) {
      if (playbackCreditsAnalyzed(episode)) continue;
      const job: Job = { type: "episode", id: episode.id };
      if ((this.retryAfter.get(jobKey(job)) ?? 0) <= now) return job;
    }
    for (const episode of episodes) {
      if (playbackIntroAnalyzed(episode)) continue;
      const job: Job = { type: "season", id: episode.seasonId };
      if ((this.retryAfter.get(jobKey(job)) ?? 0) <= now) return job;
    }
    return null;
  }

  private nextIntroDbJob(now: number, excluded?: ReadonlySet<string>): Job | null {
    return this.takeRequestedJob(now, isIntroDbJob) ?? this.nextIntroDbSweepJob(now, excluded);
  }

  private nextLocalJob(now: number): Job | null {
    const requested = this.takeRequestedJob(now, (job) => !isIntroDbJob(job));
    if (requested) return requested;
    if (now < this.nextSweepAt) return null;
    const sweepLocal = this.nextLocalSweepJob(now);
    if (sweepLocal) return sweepLocal;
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
        algorithmVersion: marker.kind === "intro"
          ? PLAYBACK_INTRO_ANALYZER_VERSION
          : PLAYBACK_MARKER_ANALYZER_VERSION,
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

  private markMovieIntroDbAnalyzed(fileId: number, mtimeMs: number): void {
    this.db.update(movieFiles).set({
      markersIntroDbAnalyzedMtimeMs: mtimeMs,
      markersIntroDbAnalyzerVersion: PLAYBACK_INTRODB_ANALYZER_VERSION,
    }).where(eq(movieFiles.id, fileId)).run();
  }

  private markEpisodeCreditsAnalyzed(fileId: number, mtimeMs: number, introResolved: boolean): void {
    const update = {
      markersAnalyzedMtimeMs: mtimeMs,
      markersAnalyzerVersion: PLAYBACK_MARKER_ANALYZER_VERSION,
      ...(introResolved
        ? {
            markersIntroAnalyzedMtimeMs: mtimeMs,
            markersIntroAnalyzerVersion: PLAYBACK_INTRO_ANALYZER_VERSION,
          }
        : {}),
    };
    this.db.update(tvEpisodes).set(update).where(eq(tvEpisodes.id, fileId)).run();
  }

  private markEpisodeIntroAnalyzed(fileId: number, mtimeMs: number): void {
    this.db.update(tvEpisodes).set({
      markersIntroAnalyzedMtimeMs: mtimeMs,
      markersIntroAnalyzerVersion: PLAYBACK_INTRO_ANALYZER_VERSION,
    }).where(eq(tvEpisodes.id, fileId)).run();
  }

  private markEpisodeIntroDbAnalyzed(fileId: number, mtimeMs: number): void {
    this.db.update(tvEpisodes).set({
      markersIntroDbAnalyzedMtimeMs: mtimeMs,
      markersIntroDbAnalyzerVersion: PLAYBACK_INTRODB_ANALYZER_VERSION,
    }).where(eq(tvEpisodes.id, fileId)).run();
  }

  private async lookupIntroDb(
    query: IntroDbQuery,
    durationMs: number | null | undefined,
    signal: AbortSignal,
  ): Promise<PlaybackMarker[]> {
    if (!this.options.introDb) return [];
    this.setStage("Checking IntroDB");
    try {
      const segments = await this.options.introDb.getSegments(query, signal);
      signal.throwIfAborted();
      return playbackMarkersFromIntroDb(segments, durationMs);
    } catch (error) {
      if (signal.aborted) throw error;
      this.options.onError(error);
      return [];
    }
  }

  private movieIntroDbMarkers(movie: MovieRow, signal: AbortSignal): Promise<PlaybackMarker[]> {
    const item = this.db.select({ imdbId: mediaItems.imdbId })
      .from(mediaItems)
      .where(eq(mediaItems.id, movie.mediaItemId))
      .get();
    if (!item?.imdbId) return Promise.resolve([]);
    return this.lookupIntroDb(
      { imdbId: item.imdbId, isMovie: true },
      movie.durationMs,
      signal,
    );
  }

  private episodeIntroDbMarkers(
    episode: EpisodeRow,
    signal: AbortSignal,
  ): Promise<PlaybackMarker[]> {
    const row = this.db.select({
      imdbId: mediaItems.imdbId,
      seasonNumber: tvSeasons.seasonNumber,
    }).from(tvEpisodes)
      .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
      .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id))
      .where(eq(tvEpisodes.id, episode.id))
      .get();
    if (!row?.imdbId) return Promise.resolve([]);
    return this.lookupIntroDb(
      {
        imdbId: row.imdbId,
        isMovie: false,
        season: row.seasonNumber,
        episode: episode.episodeNumber,
      },
      episode.durationMs,
      signal,
    );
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
      durationSeconds * MOVIE_CREDITS_WINDOW_FRACTION,
      MOVIE_CREDITS_WINDOW_MAX_SECONDS,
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

  private async analyzeMovieIntroDb(movie: MovieRow, signal: AbortSignal): Promise<void> {
    const mtimeMs = fileMtime(movie);
    if (!fs.existsSync(movie.filePath)) {
      this.replaceMarkerKinds("movie", movie.id, ["intro", "credits"], []);
      this.markMovieIntroDbAnalyzed(movie.id, mtimeMs);
      this.markMovieCreditsAnalyzed(movie.id, mtimeMs);
      return;
    }

    const markers = await this.movieIntroDbMarkers(movie, signal);
    const introDbCredits = markers.find((marker) => marker.kind === "credits");
    const hasManualCredits = this.readMarkers("movie", movie.id)
      .some((marker) => marker.kind === "credits" && marker.source === "manual");
    if (introDbCredits) {
      this.replaceMarkerKinds("movie", movie.id, ["intro", "credits"], [introDbCredits]);
    }
    this.markMovieIntroDbAnalyzed(movie.id, mtimeMs);
    if (introDbCredits || hasManualCredits || playbackCreditsAnalyzed(movie)) {
      this.markMovieCreditsAnalyzed(movie.id, mtimeMs);
      return;
    }
    this.enqueue({ type: "movie", id: movie.id });
  }

  private async analyzeMovie(movie: MovieRow, signal: AbortSignal): Promise<void> {
    const mtimeMs = fileMtime(movie);
    if (!fs.existsSync(movie.filePath)) {
      this.replaceMarkerKinds("movie", movie.id, ["intro", "credits"], []);
      this.markMovieCreditsAnalyzed(movie.id, mtimeMs);
      return;
    }

    this.setStage("Checking chapters");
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

  private async analyzeEpisodeIntroDb(episode: EpisodeRow, signal: AbortSignal): Promise<void> {
    const mtimeMs = fileMtime(episode);
    if (!fs.existsSync(episode.filePath)) {
      this.replaceMarkerKinds("episode", episode.id, ["credits", "intro"], []);
      this.markEpisodeIntroDbAnalyzed(episode.id, mtimeMs);
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, true);
      return;
    }

    const markers = await this.episodeIntroDbMarkers(episode, signal);
    const introDbIntro = markers.find((marker) => marker.kind === "intro");
    const introDbCredits = markers.find((marker) => marker.kind === "credits");
    const existing = this.readMarkers("episode", episode.id);
    const manualIntro = existing.some((marker) => marker.kind === "intro" && marker.source === "manual");
    const manualCredits = existing.some((marker) => marker.kind === "credits" && marker.source === "manual");
    if (introDbIntro) {
      this.replaceMarkerKinds("episode", episode.id, ["intro"], [introDbIntro]);
    }
    if (introDbCredits) {
      this.replaceMarkerKinds("episode", episode.id, ["credits"], [introDbCredits]);
    }
    this.markEpisodeIntroDbAnalyzed(episode.id, mtimeMs);

    const introResolved = Boolean(introDbIntro || manualIntro);
    const creditsResolved = Boolean(introDbCredits || manualCredits);
    if (creditsResolved) {
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, introResolved);
    } else if (introResolved) {
      this.markEpisodeIntroAnalyzed(episode.id, mtimeMs);
    }
    const creditsReady = creditsResolved || playbackCreditsAnalyzed(episode);
    const introReady = introResolved || playbackIntroAnalyzed(episode);
    if (!creditsReady) {
      this.enqueue({ type: "episode", id: episode.id });
    } else if (!introReady) {
      this.enqueue({ type: "season", id: episode.seasonId });
    }
  }

  private async analyzeEpisodeChapters(episode: EpisodeRow, signal: AbortSignal): Promise<void> {
    const mtimeMs = fileMtime(episode);
    if (!fs.existsSync(episode.filePath)) {
      this.replaceMarkerKinds("episode", episode.id, ["credits", "intro"], []);
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, true);
      return;
    }

    let introResolved = playbackIntroAnalyzed(episode);

    this.setStage("Checking embedded chapters");
    try {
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
      if (!introResolved) {
        const introMarkers = chapterMarkers.filter((marker) => marker.kind === "intro");
        if (introMarkers.length > 0) {
          this.replaceMarkerKinds("episode", episode.id, ["intro"], introMarkers);
          introResolved = true;
        }
      }
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, introResolved);
    } catch (error) {
      if (signal.aborted) throw error;
      this.options.onError(error);
      this.replaceMarkerKinds("episode", episode.id, ["credits"], []);
      this.markEpisodeCreditsAnalyzed(episode.id, mtimeMs, introResolved);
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

    const eligible: Array<{ episode: EpisodeRow; durationMs: number }> = [];
    for (const [index, episode] of episodes.entries()) {
      signal.throwIfAborted();
      if (playbackIntroAnalyzed(episode)) continue;
      const existingIntro = this.readMarkers("episode", episode.id)
        .find((marker) => marker.kind === "intro");
      if (existingIntro?.source === "chapters" || existingIntro?.source === "introdb") {
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
        continue;
      }
      if (!fs.existsSync(episode.filePath)) {
        this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
        continue;
      }
      try {
        this.setStage(`Checking episode ${index + 1} of ${episodes.length}`);
        const probe = await probeFile(episode.filePath, { includeChapters: true, signal });
        signal.throwIfAborted();
        const durationMs = probe?.durationMs || episode.durationMs || 0;
        const chapterIntro = markersFromChapters(probe?.chapters, durationMs)
          .find((marker) => marker.kind === "intro");
        if (chapterIntro) {
          this.replaceMarkerKinds("episode", episode.id, ["intro"], [chapterIntro]);
          this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
          continue;
        }
        const hasAudio = (probe?.audioTracks.length ?? 1) > 0;
        if (!hasAudio || durationMs < 4 * 60_000) {
          this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
          this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
          continue;
        }
        eligible.push({ episode, durationMs });
      } catch (error) {
        if (signal.aborted) throw error;
        this.options.onError(error);
        this.replaceMarkerKinds("episode", episode.id, ["intro"], []);
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
      }
    }

    let primaryCandidates: SeasonAudioFeatures[] = [];
    let primaryAudioMatches: SeasonIntroMatch[] = [];
    if (eligible.length >= 2) {
      const collect = async (
        items: typeof eligible,
        fraction: number,
        maxSeconds: number,
        stageLabel: string,
      ): Promise<SeasonAudioFeatures[]> => {
        const candidates: SeasonAudioFeatures[] = [];
        for (const [index, item] of items.entries()) {
          signal.throwIfAborted();
          const scanSeconds = Math.min((item.durationMs / 1000) * fraction, maxSeconds);
          this.setStage(`${stageLabel} episode ${index + 1} of ${items.length}`);
          try {
            const features = await extractIntroAudioFeatures(item.episode.filePath, {
              startSeconds: 0,
              durationSeconds: scanSeconds,
              signal,
            });
            signal.throwIfAborted();
            if (features.length > 0) {
              candidates.push({
                episodeId: item.episode.id,
                durationMs: item.durationMs,
                features,
                stepSeconds: INTRO_AUDIO_HOP_SECONDS,
              });
            }
          } catch (error) {
            if (signal.aborted) throw error;
            this.options.onError(error);
          }
        }
        return candidates;
      };

      const collectExpanded = async (items: typeof eligible) => collect(
        items,
        INTRO_EXPANDED_SCAN_FRACTION,
        INTRO_EXPANDED_SCAN_MAX_SECONDS,
        "Scanning wider",
      );

      primaryCandidates = await collect(
        eligible,
        INTRO_PRIMARY_SCAN_FRACTION,
        INTRO_PRIMARY_SCAN_MAX_SECONDS,
        "Sampling",
      );
      primaryAudioMatches = detectSeasonIntroMarkers(primaryCandidates);
      const matchedIds = new Set(primaryAudioMatches.map((match) => match.episodeId));
      const half = Math.ceil(eligible.length * 0.5);

      // Shows like Dance Moms do not repeat one intro recording across
      // episodes; their pre-roll is a fresh "Previously on" montage each week.
      // If audio matching found little or nothing, read the on-screen recap
      // wording for the remaining episodes. Recognized recap markers count
      // toward coverage so we can skip the wider audio scan when they succeed.
      const recapMarkers = new Map<number, PlaybackMarker>();
      if (eligible.length > 0 && matchedIds.size < half) {
        for (const [index, item] of eligible.entries()) {
          if (matchedIds.has(item.episode.id)) continue;
          signal.throwIfAborted();
          this.setStage(`Checking recap titles episode ${index + 1} of ${eligible.length}`);
          try {
            const recapMarker = await findRecapIntroMarker(item.episode.filePath, {
              durationMs: item.durationMs,
              signal,
            });
            if (recapMarker) {
              recapMarkers.set(item.episode.id, recapMarker);
              matchedIds.add(item.episode.id);
            }
          } catch (error) {
            if (signal.aborted) throw error;
            this.options.onError(error);
          }
        }
      }

      const audioMarkers = new Map<number, PlaybackMarker>(
        primaryAudioMatches.map((match) => [match.episodeId, match.marker]),
      );
      const unmatched = eligible.filter((item) => !matchedIds.has(item.episode.id));
      // Retry episodes that did not get a marker in the narrower audio pass.
      // When audio matching found nothing and the recap pass already covered
      // most of the season, leave the remaining episodes without an intro
      // marker instead of rescanning the whole season a second time.
      const shouldExpandAudio =
        matchedIds.size < half ||
        (primaryAudioMatches.length > 0 && unmatched.length > 0);
      if (shouldExpandAudio && unmatched.length > 0) {
        this.setStage("Widening intro search");
        const expanded = await collectExpanded(unmatched);
        const merged = new Map<number, SeasonAudioFeatures>();
        for (const candidate of primaryCandidates) merged.set(candidate.episodeId, candidate);
        for (const candidate of expanded) merged.set(candidate.episodeId, candidate);
        for (const match of detectSeasonIntroMarkers([...merged.values()])) {
          const existing = audioMarkers.get(match.episodeId);
          if (!existing || match.marker.endMs - match.marker.startMs > existing.endMs - existing.startMs) {
            audioMarkers.set(match.episodeId, match.marker);
          }
        }
      }

      const finalMatches: SeasonIntroMatch[] = [];
      for (const item of eligible) {
        const marker = audioMarkers.get(item.episode.id) ?? recapMarkers.get(item.episode.id);
        if (marker) finalMatches.push({ episodeId: item.episode.id, marker });
      }
      this.setStage("Saving intro markers");
      const byEpisode = new Map(finalMatches.map((match) => [match.episodeId, match.marker]));
      for (const { episode } of eligible) {
        signal.throwIfAborted();
        const marker = byEpisode.get(episode.id);
        this.replaceMarkerKinds("episode", episode.id, ["intro"], marker ? [marker] : []);
        this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
      }
      return;
    }

    // Season with fewer than two eligible episodes: there is no recurring
    // audio intro to compare, but an individual episode can still open with
    // a recap lower-third.
    const finalMatches: SeasonIntroMatch[] = [];
    for (const [index, item] of eligible.entries()) {
      signal.throwIfAborted();
      this.setStage(`Checking recap titles episode ${index + 1} of ${eligible.length}`);
      try {
        const recapMarker = await findRecapIntroMarker(item.episode.filePath, {
          durationMs: item.durationMs,
          signal,
        });
        if (recapMarker) finalMatches.push({ episodeId: item.episode.id, marker: recapMarker });
      } catch (error) {
        if (signal.aborted) throw error;
        this.options.onError(error);
      }
    }
    this.setStage("Saving intro markers");
    const byEpisode = new Map(finalMatches.map((match) => [match.episodeId, match.marker]));
    for (const { episode } of eligible) {
      signal.throwIfAborted();
      const marker = byEpisode.get(episode.id);
      this.replaceMarkerKinds("episode", episode.id, ["intro"], marker ? [marker] : []);
      this.markEpisodeIntroAnalyzed(episode.id, fileMtime(episode));
    }
  }

  private async runJob(job: Job, signal: AbortSignal): Promise<void> {
    if (job.type === "movie-introdb") {
      const movie = await this.db.query.movieFiles.findFirst({ where: eq(movieFiles.id, job.id) });
      if (!movie || playbackIntroDbAnalyzed(movie)) return;
      await this.analyzeMovieIntroDb(movie, signal);
    } else if (job.type === "episode-introdb") {
      const episode = await this.db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, job.id) });
      if (!episode || playbackIntroDbAnalyzed(episode)) return;
      await this.analyzeEpisodeIntroDb(episode, signal);
    } else if (job.type === "movie") {
      const movie = await this.db.query.movieFiles.findFirst({ where: eq(movieFiles.id, job.id) });
      if (!movie || playbackCreditsAnalyzed(movie)) return;
      await this.analyzeMovie(movie, signal);
    } else if (job.type === "episode") {
      const episode = await this.db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, job.id) });
      if (!episode || playbackCreditsAnalyzed(episode)) return;
      await this.analyzeEpisodeChapters(episode, signal);
    } else {
      const stale = this.db.select().from(tvEpisodes)
        .where(eq(tvEpisodes.seasonId, job.id)).all()
        .some((episode) => !playbackIntroAnalyzed(episode));
      if (!stale) return;
      await this.analyzeSeasonIntros(job.id, signal);
    }
  }

  async runOnce(): Promise<void> {
    const now = Date.now();
    if (this.stopped || this.current || !this.isIdle(now)) return;
    for (const [key, until] of this.retryAfter) {
      if (until <= now) this.retryAfter.delete(key);
    }

    const claimed = new Set<string>();
    const first = this.nextIntroDbJob(now, claimed);
    let jobs: Job[];
    if (first) {
      jobs = [first];
      claimed.add(jobKey(first));
      while (jobs.length < INTRODB_CONCURRENCY) {
        const next = this.nextIntroDbJob(now, claimed);
        if (!next) break;
        jobs.push(next);
        claimed.add(jobKey(next));
      }
    } else {
      const local = this.nextLocalJob(now);
      if (!local) return;
      jobs = [local];
    }

    const controller = new AbortController();
    this.current = {
      jobs,
      controller,
      label: this.describeJob(jobs[0]!),
      stage: null,
    };
    const requeue: Job[] = [];
    let firstError: unknown = null;
    try {
      await Promise.all(jobs.map(async (job) => {
        try {
          await this.runJob(job, controller.signal);
        } catch (error) {
          if (controller.signal.aborted && !this.stopped) {
            requeue.push(job);
          } else if (!this.stopped) {
            this.retryAfter.set(jobKey(job), Date.now() + RETRY_MS);
            firstError ??= error;
          }
        }
      }));
    } finally {
      this.current = null;
    }
    for (const job of requeue) this.enqueue(job);
    if (firstError && !this.stopped) throw firstError;
  }
}
