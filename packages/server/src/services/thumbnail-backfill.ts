import fs from "node:fs";
import { desc, eq, sql } from "drizzle-orm";
import type {
  BackgroundJobStatus,
  BackgroundJobWaitReason,
  TimelinePreviewsBackgroundProgress,
} from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import { mediaItems, movieFiles, tvEpisodes, tvSeasons } from "../db/schema.js";
import { probeFile } from "../utils/ffmpeg.js";
import {
  ensureThumbnailSprite,
  getCachedThumbnailPaths,
  hasCachedThumbnail,
  thumbnailCacheDir,
} from "../utils/thumbnails.js";

type FileType = "movie" | "episode";
type Source = {
  id: number;
  filePath: string;
  fileMtimeMs?: number | null;
  durationMs?: number | null;
};
type Candidate = Source & { type: FileType };
type SweepCursor = Pick<Candidate, "type" | "id"> & { addedAt: number };

const TICK_MS = 3_000;
const PLAYBACK_LEASE_MS = 90_000;
// Native and older clients can play from several minutes of buffered media.
const RECENT_STREAM_MS = 3 * 60_000;
const RETRY_MS = 5 * 60_000;
const PAGE_SIZE = 64;
const MAX_REQUESTED = 64;
const PREVIEW_CACHE_MS = 30_000;
const PROGRESS_STAT_CONCURRENCY = 32;

function candidateKey({ type, id }: Candidate): string {
  return `${type}:${id}`;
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

export class ThumbnailBackfill {
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private current: {
    file: Candidate;
    controller: AbortController;
    label?: string;
    stage?: string | null;
    framesCompleted?: number;
    framesTotal?: number;
  } | null = null;
  private interrupted: Candidate | null = null;
  private readonly requested = new Map<string, Candidate>();
  private readonly retryAfter = new Map<string, number>();
  private readonly previewCache = new Map<string, { cached: boolean; checkedAt: number }>();
  private readonly leases = new Map<string, number>();
  private openStreams = 0;
  private streamActiveUntil = 0;
  private nextSweepAt = 0;
  private sweepCursor: SweepCursor | null = null;
  private sweepPage: Candidate[] = [];

  constructor(
    private readonly db: DatabaseInstance,
    private readonly cacheRoot: string,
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
    this.openStreams++;
    this.current?.controller.abort();
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      this.openStreams--;
      this.streamActiveUntil = Date.now() + RECENT_STREAM_MS;
    };
  }

  request(file: Candidate): void {
    const key = candidateKey(file);
    if (this.current && candidateKey(this.current.file) === key) return;
    if ((this.retryAfter.get(key) ?? 0) > Date.now()) return;
    this.requested.set(key, file);
    if (this.requested.size > MAX_REQUESTED) {
      const oldest = this.requested.keys().next().value;
      if (oldest !== undefined) this.requested.delete(oldest);
    }
  }

  refreshLibraryQueue(): void {
    this.sweepPage = [];
    this.sweepCursor = null;
    this.nextSweepAt = 0;
    this.previewCache.clear();
  }

  isBusy(): boolean {
    return this.current !== null || this.openStreams > 0 || this.leases.size > 0;
  }

  isGenerating(type: FileType, id: number): boolean {
    return this.current?.file.id === id &&
      this.current.file.type === type &&
      !this.current.controller.signal.aborted;
  }

  async getProgress(): Promise<TimelinePreviewsBackgroundProgress> {
    const now = Date.now();
    const movies = this.db.select({
      type: sql<FileType>`'movie'`,
      id: movieFiles.id,
      fileMtimeMs: movieFiles.fileMtimeMs,
    }).from(movieFiles).all();
    const episodes = this.db.select({
      type: sql<FileType>`'episode'`,
      id: tvEpisodes.id,
      fileMtimeMs: tvEpisodes.fileMtimeMs,
    }).from(tvEpisodes).all();
    const files = [...movies, ...episodes];
    const nextCache = new Map<string, { cached: boolean; checkedAt: number }>();
    const pending: Array<{ file: (typeof files)[number]; key: string }> = [];
    for (const file of files) {
      const key = this.previewCacheKey(file);
      const cached = this.previewCache.get(key);
      if (cached && now - cached.checkedAt < PREVIEW_CACHE_MS) nextCache.set(key, cached);
      else pending.push({ file, key });
    }
    if (pending.length > 0) {
      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(PROGRESS_STAT_CONCURRENCY, pending.length) },
        async () => {
          while (cursor < pending.length) {
            const { file, key } = pending[cursor++]!;
            const cached = await hasCachedThumbnail(
              thumbnailCacheDir(this.cacheRoot, file.type, file.id),
              file.fileMtimeMs,
            );
            nextCache.set(key, { cached, checkedAt: now });
          }
        },
      );
      await Promise.all(workers);
    }
    this.previewCache.clear();
    for (const [key, entry] of nextCache) this.previewCache.set(key, entry);

    const total = files.length;
    let completed = 0;
    for (const entry of nextCache.values()) {
      if (entry.cached) completed += 1;
    }
    const remaining = Math.max(0, total - completed);
    let status: BackgroundJobStatus;
    let waitingFor: BackgroundJobWaitReason | null = null;
    if (this.current) {
      status = "running";
    } else if (remaining > 0) {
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

    const current = this.current ? {
      label: this.current.label ?? "Media file",
      stage: this.current.stage ?? null,
      ...(this.current.framesTotal != null
        ? {
            framesCompleted: this.current.framesCompleted ?? 0,
            framesTotal: this.current.framesTotal,
          }
        : {}),
    } : null;

    return { status, waitingFor, completed, total, current };
  }

  private previewCacheKey(file: { type: FileType; id: number; fileMtimeMs?: number | null }): string {
    return `${file.type}:${file.id}:${Math.trunc(file.fileMtimeMs ?? 0)}`;
  }

  private describeFile(file: Candidate): string {
    if (file.type === "movie") {
      const row = this.db.select({ title: mediaItems.title, year: mediaItems.year })
        .from(movieFiles)
        .innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id))
        .where(eq(movieFiles.id, file.id))
        .get();
      return row ? formatMovieLabel(row.title, row.year) : "Movie";
    }
    const row = this.db.select({
      showTitle: mediaItems.title,
      seasonNumber: tvSeasons.seasonNumber,
      episodeNumber: tvEpisodes.episodeNumber,
      episodeTitle: tvEpisodes.title,
    }).from(tvEpisodes)
      .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
      .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id))
      .where(eq(tvEpisodes.id, file.id))
      .get();
    return row
      ? formatEpisodeLabel(row.showTitle, row.seasonNumber, row.episodeNumber, row.episodeTitle)
      : "Episode";
  }

  private playbackHoldActive(now: number): boolean {
    for (const [id, expiresAt] of this.leases) {
      if (expiresAt <= now) this.leases.delete(id);
    }
    return this.leases.size > 0 || this.openStreams > 0 || now < this.streamActiveUntil;
  }

  private isIdle(now: number): boolean {
    return !this.playbackHoldActive(now);
  }

  private paths(file: Candidate) {
    return thumbnailCacheDir(this.cacheRoot, file.type, file.id);
  }

  private needsPreview(file: Candidate, now: number): boolean {
    return (this.retryAfter.get(candidateKey(file)) ?? 0) <= now &&
      !getCachedThumbnailPaths(this.paths(file), file.fileMtimeMs);
  }

  private readSweepPage() {
    const movies = this.db.select({
      type: sql<FileType>`'movie'`.as("type"),
      id: movieFiles.id,
      filePath: movieFiles.filePath,
      fileMtimeMs: movieFiles.fileMtimeMs,
      durationMs: movieFiles.durationMs,
      // Match Recently Added, including upgrades that keep the original file ID.
      addedAt: sql<number>`coalesce(${mediaItems.recentlyAddedAt}, ${mediaItems.createdAt} * 1000)`.as("added_at"),
    }).from(movieFiles).innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id));

    const episodes = this.db.select({
      type: sql<FileType>`'episode'`.as("type"),
      id: tvEpisodes.id,
      filePath: tvEpisodes.filePath,
      fileMtimeMs: tvEpisodes.fileMtimeMs,
      durationMs: tvEpisodes.durationMs,
      // New episodes of older shows should get previews before the backlog too.
      addedAt: sql<number>`${tvEpisodes.createdAt} * 1000`.as("added_at"),
    }).from(tvEpisodes);

    const files = movies.unionAll(episodes).as("preview_sources");
    const cursor = this.sweepCursor;
    return this.db.select().from(files)
      .where(cursor ? sql`(${files.addedAt}, ${files.type}, ${files.id}) < (${cursor.addedAt}, ${cursor.type}, ${cursor.id})` : undefined)
      .orderBy(desc(files.addedAt), desc(files.type), desc(files.id))
      .limit(PAGE_SIZE).all();
  }

  private nextCandidate(now: number): Candidate | null {
    if (this.interrupted) {
      const file = this.interrupted;
      this.interrupted = null;
      if (this.needsPreview(file, now)) return file;
    }

    for (const [key, file] of this.requested) {
      this.requested.delete(key);
      if (this.needsPreview(file, now)) return file;
    }

    if (now < this.nextSweepAt) return null;
    if (this.sweepPage.length === 0) {
      const rows = this.readSweepPage();
      this.sweepCursor = rows.at(-1) ?? null;
      if (this.sweepCursor === null) {
        this.nextSweepAt = now + RETRY_MS;
        return null;
      }
      this.sweepPage = rows.reverse();
    }
    while (this.sweepPage.length > 0) {
      const file = this.sweepPage.pop()!;
      if (this.needsPreview(file, now)) return file;
    }
    return null;
  }

  async runOnce(): Promise<void> {
    const now = Date.now();
    if (this.stopped || !this.isIdle(now) || this.current) return;
    if (this.options.isOtherBackgroundWorkBusy?.()) return;
    for (const [key, until] of this.retryAfter) {
      if (until <= now) this.retryAfter.delete(key);
    }
    const file = this.nextCandidate(now);
    if (!file) return;

    const controller = new AbortController();
    const { signal } = controller;
    this.current = { file, controller, label: this.describeFile(file), stage: "Preparing previews" };
    try {
      if (!fs.existsSync(file.filePath)) return;
      const durationMs = file.durationMs && file.durationMs > 0 ? file.durationMs :
        (await probeFile(file.filePath, { signal }))?.durationMs;
      if (signal.aborted) return;
      if (!durationMs || !await ensureThumbnailSprite(
        file.filePath,
        this.paths(file),
        durationMs,
        signal,
        file.fileMtimeMs,
        (progress) => {
          if (!this.current || this.current.file !== file) return;
          if (progress.phase === "extracting") {
            this.current.stage = "Extracting preview frames";
            this.current.framesCompleted = progress.completed;
            this.current.framesTotal = progress.total;
          } else {
            this.current.stage = "Building preview sprite";
          }
        },
      )) {
        if (!signal.aborted) this.retryAfter.set(candidateKey(file), Date.now() + RETRY_MS);
      }
    } finally {
      if (signal.aborted && !this.stopped) this.interrupted = file;
      this.previewCache.delete(this.previewCacheKey(file));
      this.current = null;
    }
  }
}
