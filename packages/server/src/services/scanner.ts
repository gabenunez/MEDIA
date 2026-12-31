import fs from "node:fs";
import path from "node:path";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, ne, notExists, or, sql } from "drizzle-orm";
import chokidar, { type FSWatcher } from "chokidar";
import PQueue from "p-queue";
import {
  parseMovieFilename,
  parseEpisodeFilename,
  parseEpisodeFromPath,
  isVideoFile,
  isUnknownVideoCandidate,
  isSubtitleFile,
  isExcludedFromVideoProbe,
  SKIP_SCAN_DIR_NAMES,
  type ActiveLibraryScan,
  type ScanPhase,
} from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { isPathUnderRoot } from "../utils/paths.js";
import type { DatabaseInstance } from "../db/index.js";
import {
  libraries,
  mediaItems,
  movieFiles,
  playbackMarkers,
  tvSeasons,
  tvEpisodes,
  scanJobs,
  watchProgress,
} from "../db/schema.js";
import { dedupeDuplicateSeasons } from "./dedupe-seasons.js";
import { dedupeDuplicateEpisodes } from "./dedupe-episodes.js";
import {
  MetadataService,
  extractMovieContentRating,
  extractTvContentRating,
} from "./metadata.js";
import { SubtitleService } from "./subtitles.js";
import { ThemeService } from "./themes.js";
import type { FanartArtworkService } from "./fanart-artwork.js";
import { walkMediaTree } from "./library-walk.js";
import { revalidateCatalog, revalidateMediaPage } from "./page-revalidate.js";
import { probeFile } from "../utils/ffmpeg.js";
import {
  chooseTmdbEpisodeMetadata,
  episodeTitlesAgree,
  episodeTitleFromFilePath,
  reconcileStoredTvEpisodeMetadata,
} from "./episode-metadata.js";

/** One or two files at a time. A full series must not spawn an ffprobe per episode. */
const LIBRARY_INGEST_CONCURRENCY = 2;
const ARTWORK_SYNC_BATCH_SIZE = 16;
const CATALOG_REVALIDATE_DELAY_MS = 1500;
// A new quality version can arrive just after the old filename is removed.
const WATCH_REMOVAL_DELAY_MS = 10_000;
export const SCAN_JOB_HISTORY_LIMIT = 300;

class ScanInterruptedException extends Error {
  constructor() {
    super("Scan stopped because this MEDIA! slot is no longer active.");
    this.name = "ScanInterruptedException";
  }
}

type LibraryRoot = { path: string; device: number; inode: number };
type ScanOptions = { reconcileEmpty?: boolean };
type ScanStage = { phase: ScanPhase; progress: number; message: string; detail?: string };
type MetadataProgress = { total: number; updated: number; skipped: number };

const scanPhaseDescriptions: Record<ScanPhase, string> = {
  discovery: "looking for video files",
  import: "checking video files",
  reconcile: "reconciling the library",
  metadata: "checking TMDB matches",
  fanart: "checking Fanart artwork",
  catalog: "refreshing the catalog",
};

// Phase ranges give an overall indicator; item counts show exact progress within a phase.
function stageProgress(start: number, end: number, checked: number, total: number) {
  return start + (total ? Math.floor((end - start) * checked / total) : 0);
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Keep recent scan history without blocking the event loop on a large cleanup. */
export async function pruneScanJobs(
  db: DatabaseInstance,
  keep: number = SCAN_JOB_HISTORY_LIMIT,
  batchSize = 500,
): Promise<number> {
  const limit = Math.max(1, Math.trunc(keep));
  const batch = Math.max(1, Math.trunc(batchSize));
  let removed = 0;
  for (;;) {
    const cutoff = db
      .select({ id: scanJobs.id })
      .from(scanJobs)
      .orderBy(desc(scanJobs.id))
      .limit(1)
      .offset(limit - 1)
      .get();
    if (!cutoff) return removed;
    const ids = db
      .select({ id: scanJobs.id })
      .from(scanJobs)
      .where(and(ne(scanJobs.status, "running"), lt(scanJobs.id, cutoff.id)))
      .orderBy(asc(scanJobs.id))
      .limit(batch)
      .all()
      .map((row) => row.id);
    if (ids.length === 0) return removed;
    removed += db.delete(scanJobs).where(inArray(scanJobs.id, ids)).run().changes;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

function readLibraryRoot(libraryPath: string): LibraryRoot | null {
  try {
    const stat = fs.statSync(libraryPath);
    if (!stat.isDirectory()) return null;
    fs.accessSync(libraryPath, fs.constants.R_OK | fs.constants.X_OK);
    return { path: libraryPath, device: stat.dev, inode: stat.ino };
  } catch {
    return null;
  }
}

function isSameLibraryRoot(root: LibraryRoot): boolean {
  const current = readLibraryRoot(root.path);
  return current?.device === root.device && current.inode === root.inode;
}

async function isMissingFile(filePath: string): Promise<boolean> {
  try {
    await fs.promises.stat(filePath);
    return false;
  } catch (err) {
    // Only ENOENT confirms a deletion. Permission and network errors do not.
    return (err as NodeJS.ErrnoException).code === "ENOENT";
  }
}

type VideoFileStats = { fileSize: number; fileMtimeMs: number };
type VideoProbe = Awaited<ReturnType<typeof probeFile>>;
type MediaType = typeof mediaItems.$inferSelect["type"];

function parseMoviePath(filePath: string) {
  const parsed = parseMovieFilename(path.basename(filePath));
  if (parsed.year != null) return parsed;
  const folder = parseMovieFilename(`${path.basename(path.dirname(filePath))}.mkv`);
  return folder.title.toLowerCase() === parsed.title.toLowerCase()
    ? { ...parsed, year: folder.year }
    : parsed;
}

function videoMetadata(probe: VideoProbe) {
  return {
    durationMs: probe?.durationMs ?? null,
    videoCodec: probe?.videoCodec ?? null,
    audioCodec: probe?.audioCodec ?? null,
    width: probe?.width ?? null,
    height: probe?.height ?? null,
  };
}

function existingVideoUpdate(
  existing: typeof movieFiles.$inferSelect | typeof tvEpisodes.$inferSelect,
  stats: VideoFileStats,
  probe: VideoProbe,
) {
  // Files imported before mtime tracking get a baseline without moving in
  // Recently Added unless we can see that the stored size already changed.
  const replaced =
    (existing.fileSize != null && existing.fileSize !== stats.fileSize) ||
    (existing.fileMtimeMs != null && existing.fileMtimeMs !== stats.fileMtimeMs);
  const metadata = videoMetadata(probe);
  const fields = replaced
    ? metadata
    : {
        durationMs: existing.durationMs ?? metadata.durationMs,
        videoCodec: existing.videoCodec ?? metadata.videoCodec,
        audioCodec: existing.audioCodec ?? metadata.audioCodec,
        width: existing.width ?? metadata.width,
        height: existing.height ?? metadata.height,
      };
  const changed =
    replaced || existing.fileSize == null || existing.fileMtimeMs == null ||
    (Object.keys(fields) as Array<keyof typeof fields>).some(
      (field) => fields[field] !== existing[field],
    );
  return { replaced, values: changed ? { ...stats, ...fields } : null };
}

export class ScannerService {
  private watchers = new Map<number, FSWatcher>();
  private pendingRemovals = new Map<number, { paths: Set<string>; timer: ReturnType<typeof setTimeout> }>();
  private scanningLibraries = new Set<number>();
  private activeScans = new Map<number, ActiveLibraryScan & ScanStage>();
  private seasonCreateChain = new Map<string, Promise<void>>();
  private mediaCreateChain = new Map<string, Promise<void>>();
  private ingestQueue = new PQueue({ concurrency: LIBRARY_INGEST_CONCURRENCY });
  private ingestingPaths = new Map<string, Promise<void>>();
  private scanQueue = new PQueue({ concurrency: 1 });
  private revalidationQueue = new PQueue({ concurrency: 4 });
  private queuedScans = new Set<number>();
  private pendingRemovalTasks = new Set<Promise<void>>();
  private pendingMediaIds = new Set<number>();
  private revalidateTimer: ReturnType<typeof setTimeout> | null = null;
  private loggedIngestBacklog = false;
  private backgroundPaused = false;

  constructor(
    private db: DatabaseInstance,
    private configManager: ConfigManager,
    private metadata: MetadataService,
    private subtitles: SubtitleService,
    private themes: ThemeService,
    private fanart: FanartArtworkService,
    private readonly onVideoSourceChanged?: () => void,
  ) {}

  private get config() {
    return this.configManager.get();
  }

  async initializeLibraries(): Promise<void> {
    this.backgroundPaused = false;
    // A killed process cannot run its scan finally blocks. Mark those jobs as
    // interrupted before scheduling a fresh pass so the UI does not accumulate
    // permanently "running" rows after each restart.
    await this.db
      .update(scanJobs)
      .set({
        status: "failed",
        message: "Scan interrupted by server restart.",
        completedAt: new Date(),
      })
      .where(eq(scanJobs.status, "running"));
    const prunedJobs = await pruneScanJobs(this.db);
    if (prunedJobs > 0) console.log(`Pruned ${countLabel(prunedJobs, "old scan job")}`);
    // Merge duplicate show rows first so season/episode dedupe can then
    // consolidate across what used to be separate show entries.
    const removedShows = await this.dedupeTvShows();
    if (removedShows > 0) {
      console.log(`Merged ${removedShows} duplicate TV show(s)`);
    }

    const removedSeasons = await dedupeDuplicateSeasons(this.db);
    if (removedSeasons > 0) {
      console.log(`Merged ${removedSeasons} duplicate TV season(s)`);
    }

    // Repair shifted metadata while every stored row is still available as a
    // title/artwork donor, before duplicate-episode cleanup can remove rows.
    const repairedEpisodes = reconcileStoredTvEpisodeMetadata(this.db);
    if (repairedEpisodes > 0) {
      console.log(`Aligned metadata for ${repairedEpisodes} TV episode(s)`);
    }

    const removedEpisodes = await dedupeDuplicateEpisodes(this.db);
    if (removedEpisodes > 0) {
      console.log(`Removed ${removedEpisodes} duplicate TV episode(s)`);
    }

    const removedSubtitles = await this.subtitles.pruneOrphanedSubtitles();
    if (removedSubtitles > 0) {
      console.log(`Removed ${removedSubtitles} orphaned subtitle(s)`);
    }

    for (const libConfig of this.config.libraries) {
      const existing = await this.db.query.libraries.findFirst({
        where: eq(libraries.path, libConfig.path),
      });

      if (!existing) {
        await this.db.insert(libraries).values({
          name: libConfig.name,
          type: libConfig.type,
          path: libConfig.path,
        });
      } else if (
        existing.name !== libConfig.name ||
        existing.type !== libConfig.type
      ) {
        await this.db
          .update(libraries)
          .set({ name: libConfig.name, type: libConfig.type })
          .where(eq(libraries.id, existing.id));
      }
    }

    const allLibraries = await this.db.query.libraries.findMany();
    for (const lib of allLibraries) {
      const stillConfigured = this.config.libraries.some((c) => c.path === lib.path);
      if (!stillConfigured) continue;

      this.startWatcher(lib.id, lib.path);
      this.scheduleScan(lib.id);
    }
  }

  /** Run a library scan in the background without blocking the caller. */
  scheduleScan(libraryId: number, options?: ScanOptions): void {
    if (this.backgroundPaused || this.scanningLibraries.has(libraryId) || this.queuedScans.has(libraryId)) return;
    this.queuedScans.add(libraryId);
    void this.scanQueue.add(async () => {
      this.queuedScans.delete(libraryId);
      try {
        await this.scanLibrary(libraryId, options);
      } catch (err) {
        if (err instanceof ScanInterruptedException) {
          console.log(err.message);
        } else {
          console.error(
            `Background scan failed for library ${libraryId}:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    });
  }

  /**
   * Import only newly linked files without walking and probing the entire
   * library. Used by download auto-import after it creates a small batch.
   */
  scheduleFileImports(libraryId: number, filePaths: Iterable<string>): void {
    if (this.backgroundPaused) return;
    for (const filePath of new Set(filePaths)) {
      void this.importWatchedFile(libraryId, filePath);
    }
  }

  /**
   * Import files through a small queue. Watcher events for a full series
   * arrive together; running them all at once exhausts memory and can exit
   * the process on the first failed insert.
   */
  private enqueueIngest(filePath: string, work: () => Promise<void>): Promise<void> {
    const existing = this.ingestingPaths.get(filePath);
    if (existing) return existing;

    const backlog = this.ingestQueue.size + this.ingestQueue.pending;
    if (backlog >= 20 && !this.loggedIngestBacklog) {
      this.loggedIngestBacklog = true;
      console.warn(
        `Library ingest backlog is ${backlog} files; importing a few at a time so the server stays up`,
      );
    }

    const task = this.ingestQueue
      .add(async () => {
        if (this.backgroundPaused) return;
        try {
          await work();
        } catch (err) {
          console.error(
            `Failed to import ${filePath}:`,
            err instanceof Error ? err.message : err,
          );
        }
      })
      .then(() => undefined)
      .finally(() => {
        if (this.ingestingPaths.get(filePath) === task) {
          this.ingestingPaths.delete(filePath);
        }
        if (this.ingestQueue.size + this.ingestQueue.pending === 0) {
          this.loggedIngestBacklog = false;
        }
      });

    this.ingestingPaths.set(filePath, task);
    return task;
  }

  private async importWatchedFile(libraryId: number, filePath: string): Promise<void> {
    try {
      await this.enqueueIngest(filePath, async () => {
        if (!(await this.isMediaVideoFile(filePath))) return;
        const lib = await this.db.query.libraries.findFirst({
          where: eq(libraries.id, libraryId),
        });
        if (!lib) return;
        const mediaId = await this.processFile(lib, filePath);
        if (mediaId == null || !this.fanart.configured) return;
        const item = await this.db.query.mediaItems.findFirst({
          columns: { id: true, type: true, tmdbId: true },
          where: eq(mediaItems.id, mediaId),
        });
        if (item && (await this.fanart.syncArtwork(item)).changed) this.scheduleCatalogRevalidate(item.id);
      });
    } catch (err) {
      console.error(
        `Failed to import ${filePath}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  private queueWatchedRemoval(libraryId: number, filePaths: Iterable<string>, canReconcile: () => boolean): void {
    const pending = this.pendingRemovals.get(libraryId);
    if (pending) clearTimeout(pending.timer);
    const paths = pending?.paths ?? new Set<string>();
    for (const filePath of filePaths) paths.add(filePath);
    const timer = setTimeout(() => {
      this.pendingRemovals.delete(libraryId);
      if (!canReconcile()) return;
      if (this.scanningLibraries.has(libraryId)) {
        this.queueWatchedRemoval(libraryId, paths, canReconcile);
        return;
      }
      const task = this.reconcileRemovals(libraryId, paths, canReconcile).catch((err) => {
        console.error(`Failed to reconcile deleted files in library ${libraryId}:`, err);
      });
      this.pendingRemovalTasks.add(task);
      void task.finally(() => this.pendingRemovalTasks.delete(task));
    }, WATCH_REMOVAL_DELAY_MS);
    timer.unref?.();
    this.pendingRemovals.set(libraryId, { paths, timer });
  }

  private armCatalogRevalidate(): void {
    if (this.revalidateTimer) clearTimeout(this.revalidateTimer);
    this.revalidateTimer = setTimeout(() => {
      this.revalidateTimer = null;
      void this.flushCatalogRevalidate();
    }, CATALOG_REVALIDATE_DELAY_MS);
    this.revalidateTimer.unref?.();
  }

  /** Coalesce bursts, and wait until an active scan finishes before rebuilding pages. */
  private scheduleCatalogRevalidate(mediaItemId: number): void {
    if (mediaItemId > 0) this.pendingMediaIds.add(mediaItemId);
    if (this.scanningLibraries.size > 0 || this.backgroundPaused) return;
    this.armCatalogRevalidate();
  }

  private async flushCatalogRevalidate(revalidateEvenIfEmpty = false, refreshArtworkPages = false): Promise<void> {
    if (this.revalidateTimer) {
      clearTimeout(this.revalidateTimer);
      this.revalidateTimer = null;
    }
    const ids = [...this.pendingMediaIds];
    this.pendingMediaIds.clear();
    for (const id of ids) {
      void this.revalidationQueue.add(() => revalidateMediaPage(id, { alsoHome: false }));
    }
    if (ids.length > 0 || revalidateEvenIfEmpty) await revalidateCatalog({ refreshArtworkPages });
  }

  private shouldSkipScanEntry(name: string, isDirectory: boolean): boolean {
    if (name.startsWith(".")) return true;
    if (isDirectory && SKIP_SCAN_DIR_NAMES.has(name)) return true;
    return false;
  }

  private pathHasSkippedSegment(watchPath: string): boolean {
    for (const segment of watchPath.split(/[/\\]/)) {
      if (!segment) continue;
      if (segment.startsWith(".")) return true;
      if (SKIP_SCAN_DIR_NAMES.has(segment)) return true;
    }
    return false;
  }

  private shouldWatchPath(
    watchPath: string,
    stats?: { isDirectory: () => boolean; isFile: () => boolean },
  ): boolean {
    if (this.pathHasSkippedSegment(watchPath)) return true;

    const name = path.basename(watchPath);
    if (this.shouldSkipScanEntry(name, stats?.isDirectory() ?? false)) {
      return true;
    }
    if (stats?.isFile()) {
      if (isVideoFile(name) || isSubtitleFile(name)) return false;
      if (isExcludedFromVideoProbe(name)) return true;
      const ext = path.extname(name).toLowerCase();
      if (ext && ext !== "") return true;
    }
    return false;
  }

  startWatcher(libraryId: number, libraryPath: string): void {
    if (this.backgroundPaused) return;
    if (this.watchers.has(libraryId)) return;

    const root = readLibraryRoot(libraryPath);
    if (!root) {
      console.warn(`Library path is unavailable: ${libraryPath}`);
      return;
    }

    const watcher = chokidar.watch(libraryPath, {
      ignored: (watchPath, stats) => this.shouldWatchPath(watchPath, stats),
      persistent: true,
      ignoreInitial: true,
      depth: 8,
      followSymlinks: true,
      ignorePermissionErrors: true,
      awaitWriteFinish: {
        stabilityThreshold: 2000,
        pollInterval: 500,
      },
    });

    watcher.on("error", (err) => {
      console.warn(
        `File watcher error for library ${libraryId}:`,
        err instanceof Error ? err.message : err,
      );
    });

    const importFile = (filePath: string) => { void this.importWatchedFile(libraryId, filePath); };
    watcher.on("add", importFile);
    watcher.on("change", importFile);

    const canReconcile = () => this.watchers.get(libraryId) === watcher && isSameLibraryRoot(root);
    watcher.on("unlink", (filePath) => {
      this.queueWatchedRemoval(libraryId, [filePath], canReconcile);
    });

    this.watchers.set(libraryId, watcher);
  }

  /** Wait for asynchronous removal/reconciliation work started by watcher events. */
  async waitForPendingWork(): Promise<void> {
    while (this.pendingRemovalTasks.size > 0) {
      await Promise.allSettled([...this.pendingRemovalTasks]);
    }
    await this.ingestQueue.onIdle();
  }

  /** Stop background scanners/watchers while this slot is draining requests. */
  pauseBackgroundWork(): void {
    this.backgroundPaused = true;
    for (const watcher of this.watchers.values()) {
      void watcher.close().catch(() => undefined);
    }
    this.watchers.clear();
    for (const pending of this.pendingRemovals.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingRemovals.clear();
    if (this.revalidateTimer) {
      clearTimeout(this.revalidateTimer);
      this.revalidateTimer = null;
    }
    this.pendingMediaIds.clear();
    this.ingestQueue.clear();
    this.queuedScans.clear();
    this.scanQueue.clear();
    this.revalidationQueue.clear();
  }

  async scanLibrary(libraryId: number, options: ScanOptions = {}): Promise<void> {
    if (this.backgroundPaused || this.scanningLibraries.has(libraryId)) return;
    this.scanningLibraries.add(libraryId);
    try {
      await this.runLibraryScan(libraryId, options);
    } finally {
      this.scanningLibraries.delete(libraryId);
      if (!this.backgroundPaused && this.scanningLibraries.size === 0 &&
          this.pendingMediaIds.size > 0) {
        this.armCatalogRevalidate();
      }
    }
  }

  private assertBackgroundActive(): void {
    if (this.backgroundPaused) throw new ScanInterruptedException();
  }

  private async runOptionalStep(
    label: string,
    work: () => void | Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (err) {
      console.warn(
        `Skipping ${label}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  private async runLibraryScan(libraryId: number, options: ScanOptions): Promise<void> {
    const lib = await this.db.query.libraries.findFirst({
      where: eq(libraries.id, libraryId),
    });
    if (!lib) throw new Error(`Library ${libraryId} not found`);
    let stage: ScanStage = { phase: "discovery", progress: 0, message: "Looking for video files…" };
    let finished = false;
    const report = (next: ScanStage) => {
      if (finished) return;
      stage = next;
      this.activeScans.set(libraryId, {
        libraryId, libraryName: lib.name, status: "running", ...stage,
      });
    };
    const [job] = await this.db
      .insert(scanJobs)
      .values({
        libraryId,
        status: "running",
        progress: stage.progress,
        message: stage.message,
        startedAt: new Date(),
      })
      .returning();

    report(stage);

    const root = readLibraryRoot(lib.path);
    try {
      this.assertBackgroundActive();
      if (!root) throw new Error(`Library path is unavailable: ${lib.path}`);
      const discoveredFiles = await this.collectVideoFiles(lib.path);
      const files = lib.type === "movies"
        ? await this.removeMisclassifiedEpisodeAliases(discoveredFiles)
        : discoveredFiles;
      const removedAliases = discoveredFiles.length !== files.length;
      if (removedAliases) {
        console.log(
          `Removed ${countLabel(
            discoveredFiles.length - files.length,
            "misclassified episode alias",
            "misclassified episode aliases",
          )} from ${lib.name}`,
        );
      }
      const pathsSeen = new Set(files);
      report({ phase: "reconcile", progress: 5, message: "Comparing files with the library…" });
      let checkDatesAfterImport = false;
      if (pathsSeen.size > 0 && isSameLibraryRoot(root)) {
        await this.runOptionalStep(`dated-title repair for ${lib.name}`, async () => {
          checkDatesAfterImport = await this.reconcileDatedTitles(lib, pathsSeen);
        });
      }

      let processed = 0;
      let failedFiles = 0;
      const reportFiles = () => report({
        phase: "import",
        progress: stageProgress(5, 70, processed, files.length),
        message: `Checking video files · ${processed} of ${files.length}`,
      });
      if (files.length) reportFiles();
      for (const filePath of files) {
        this.assertBackgroundActive();
        await this.enqueueIngest(filePath, async () => {
          try {
            await this.processFile(lib, filePath);
          } catch (err) {
            failedFiles++;
            throw err;
          }
        });
        processed++;
        reportFiles();
      }
      this.assertBackgroundActive();

      report({ phase: "reconcile", progress: 70, message: "Reconciling files and cleaning up the library…" });
      // Import can rediscover an episode dropped by an older dedupe and give
      // us the second source year needed to identify a previously merged row.
      if (checkDatesAfterImport && isSameLibraryRoot(root)) {
        await this.runOptionalStep(`dated-title second pass for ${lib.name}`, async () => {
          await this.reconcileDatedTitles(lib, pathsSeen);
        });
      }

      if (lib.type === "tv") {
        await this.runOptionalStep(`TV show dedupe for ${lib.name}`, async () => {
          const merged = await this.dedupeTvShows(libraryId);
          if (merged > 0) {
            console.log(`Merged ${merged} duplicate TV show(s) in ${lib.name}`);
          }
        });
        await this.runOptionalStep(`TV season dedupe for ${lib.name}`, async () => {
          const removedSeasons = await dedupeDuplicateSeasons(this.db, libraryId);
          if (removedSeasons > 0) {
            console.log(`Merged ${removedSeasons} duplicate TV season(s) in ${lib.name}`);
          }
        });
        await this.runOptionalStep(`TV episode metadata alignment for ${lib.name}`, () => {
          const repairedEpisodes = reconcileStoredTvEpisodeMetadata(this.db, libraryId);
          if (repairedEpisodes > 0) {
            console.log(
              `Aligned metadata for ${repairedEpisodes} TV episode(s) in ${lib.name}`,
            );
          }
        });
        await this.runOptionalStep(`TV episode dedupe for ${lib.name}`, async () => {
          const removedEpisodes = await dedupeDuplicateEpisodes(this.db, libraryId);
          if (removedEpisodes > 0) {
            console.log(
              `Removed ${removedEpisodes} duplicate TV episode(s) in ${lib.name}`,
            );
          }
        });
      }

      // An unmounted volume can expose an empty directory during a startup
      // scan. A manual scan or a watcher on the original directory can clear it.
      if ((files.length > 0 || removedAliases || options.reconcileEmpty) && isSameLibraryRoot(root)) {
        await this.reconcileRemovals(libraryId, this.unseenFiles(libraryId, pathsSeen),
          () => isSameLibraryRoot(root), true);
      }

      await this.runOptionalStep(`subtitle cleanup for ${lib.name}`, async () => {
        const removedSubtitles = await this.subtitles.pruneOrphanedSubtitles();
        if (removedSubtitles > 0) {
          console.log(
            `Removed ${removedSubtitles} orphaned subtitle(s) after scanning ${lib.name}`,
          );
        }
      });

      this.assertBackgroundActive();
      if (this.metadata.isConfigured()) {
        report({ phase: "metadata", progress: 75, message: "Checking TMDB matches…" });
        await this.refreshMetadata(libraryId, ({ total, updated, skipped }) => report({
          phase: "metadata",
          progress: stageProgress(75, 85, updated + skipped, total),
          message: `Checking TMDB matches · ${updated + skipped} of ${total} titles`,
          detail: `${updated} updated · ${skipped} without a match`,
        }));
      }

      this.assertBackgroundActive();
      let artworkChanged = false;
      let artworkSummary = "Fanart skipped: no API key configured.";
      if (this.fanart.configured) {
        report({ phase: "fanart", progress: 85, message: "Checking Fanart artwork…" });
        const artwork = await this.syncLibraryArtwork(libraryId, report);
        artworkChanged = artwork.changed;
        artworkSummary = artwork.summary;
      }

      report({ phase: "catalog", progress: 98, message: "Refreshing the catalog…", detail: artworkSummary });
      await this.db.update(libraries)
        .set({ lastScannedAt: new Date() })
        .where(eq(libraries.id, libraryId));
      await this.flushCatalogRevalidate(true, artworkChanged);

      const skippedSummary = failedFiles > 0
        ? ` ${countLabel(failedFiles, "file")} skipped.`
        : "";
      await this.db
        .update(scanJobs)
        .set({
          status: "completed",
          progress: 100,
          message: `Scan complete: ${countLabel(files.length, "file")} checked.${skippedSummary} ${artworkSummary}`,
          completedAt: new Date(),
        })
        .where(eq(scanJobs.id, job.id));
      await pruneScanJobs(this.db);
    } catch (err) {
      finished = true;
      const interrupted = err instanceof ScanInterruptedException;
      try {
        await this.db
          .update(scanJobs)
          .set({
            status: "failed",
            progress: stage.progress,
            message: interrupted
              ? err.message
              : root
                ? `Scan failed while ${scanPhaseDescriptions[stage.phase]}.`
                : "Scan failed: the library folder is unavailable.",
            completedAt: new Date(),
          })
          .where(eq(scanJobs.id, job.id));
        await pruneScanJobs(this.db);
      } catch (markErr) {
        console.error(
          `Could not record scan failure for library ${lib.name}:`,
          markErr instanceof Error ? markErr.message : markErr,
        );
      }
      throw err;
    } finally {
      finished = true;
      this.activeScans.delete(libraryId);
    }
    await this.runOptionalStep(`theme refresh for ${lib.name}`, async () => {
      await this.themes.syncThemesForLibrary(libraryId);
    });
  }

  getActiveScans(): ActiveLibraryScan[] {
    return [...this.activeScans.values()];
  }

  private async syncLibraryArtwork(libraryId: number, report: (stage: ScanStage) => void) {
    // Include matched titles already in the library, even when no files changed.
    const items = await this.db.selectDistinct({ type: mediaItems.type, tmdbId: mediaItems.tmdbId })
      .from(mediaItems)
      .where(and(eq(mediaItems.libraryId, libraryId), isNotNull(mediaItems.tmdbId)));
    if (!items.length) return { changed: false, summary: "Fanart skipped: no matched titles." };

    let changed = false;
    let checked = 0;
    let searches = 0;
    let logos = 0;
    let backgrounds = 0;
    const outcomes = { cached: 0, unavailable: 0, unreadable: 0, deferred: 0, failed: 0 };
    const summary = () => [
      countLabel(searches, "search", "searches"),
      logos ? `${countLabel(logos, "logo")} saved` : null,
      backgrounds ? `${countLabel(backgrounds, "background")} saved` : null,
      outcomes.cached ? `${countLabel(outcomes.cached, "image")} already cached` : null,
      outcomes.unavailable ? `${countLabel(outcomes.unavailable, "image")} unavailable` : null,
      outcomes.unreadable ? `${countLabel(outcomes.unreadable, "logo")} skipped for readability` : null,
      outcomes.deferred ? `${countLabel(outcomes.deferred, "image retry", "image retries")} deferred` : null,
      outcomes.failed ? `${countLabel(outcomes.failed, "image check")} failed` : null,
    ].filter(Boolean).join(" · ");
    const reportArtwork = () => report({
      phase: "fanart",
      progress: stageProgress(85, 97, checked, items.length),
      message: `Checking Fanart artwork · ${checked} of ${items.length} titles`,
      detail: checked > 0 ? summary() : undefined,
    });
    reportArtwork();
    for (let start = 0; start < items.length; start += ARTWORK_SYNC_BATCH_SIZE) {
      this.assertBackgroundActive();
      await Promise.all(items.slice(start, start + ARTWORK_SYNC_BATCH_SIZE).map(async (item) => {
        let result;
        try {
          result = await this.fanart.syncArtwork(item);
        } catch (err) {
          console.warn(
            `Artwork refresh failed for ${item.type} ${item.tmdbId}:`,
            err instanceof Error ? err.message : err,
          );
          outcomes.failed++;
          checked++;
          reportArtwork();
          return;
        }
        changed ||= result.changed;
        if (result.searched) searches++;
        if (result.logo === "saved") logos++;
        if (result.backdrop === "saved") backgrounds++;
        if (result.logo !== "saved") outcomes[result.logo]++;
        if (result.backdrop !== "saved") outcomes[result.backdrop]++;
        checked++;
        reportArtwork();
      }));
    }
    return { changed, summary: `Fanart: ${countLabel(checked, "title")} checked · ${summary()}.` };
  }

  async refreshMetadata(
    libraryId?: number,
    onProgress?: (progress: MetadataProgress) => void,
  ): Promise<{ updated: number; skipped: number }> {
    if (!this.metadata.isConfigured()) {
      return { updated: 0, skipped: 0 };
    }

    const conditions = [
      or(
        isNull(mediaItems.tmdbId),
        eq(mediaItems.needsMatch, true),
        and(
          isNull(mediaItems.contentRating),
          isNull(mediaItems.contentRatingCheckedAt),
        ),
        and(
          isNotNull(mediaItems.tmdbId),
          isNull(mediaItems.imdbIdCheckedAt),
          or(isNull(mediaItems.imdbId), eq(mediaItems.imdbId, "")),
        ),
      ),
    ];
    if (libraryId !== undefined) {
      conditions.push(eq(mediaItems.libraryId, libraryId));
    }

    const items = await this.db.query.mediaItems.findMany({
      where: and(...conditions),
    });

    let updated = 0;
    let skipped = 0;
    onProgress?.({ total: items.length, updated, skipped });

    for (const item of items) {
      this.assertBackgroundActive();
      let success = false;
      try {
        success =
          item.type === "movie"
            ? await this.refreshMovieItem(item)
            : await this.refreshTvItem(item);
      } catch (err) {
        console.warn(
          `Metadata refresh failed for ${item.type} ${item.id}:`,
          err instanceof Error ? err.message : err,
        );
      }
      if (success) updated++;
      else skipped++;
      onProgress?.({ total: items.length, updated, skipped });
    }

    if (updated > 0) this.scheduleCatalogRevalidate(0);
    return { updated, skipped };
  }

  /**
   * Apply a user-chosen TMDB match (from the Fix match UI). Confidence is
   * forced to 1.0 and needsMatch cleared — the user explicitly confirmed it.
   */
  async applyManualMatch(
    mediaId: number,
    tmdbId: number,
  ): Promise<typeof mediaItems.$inferSelect | null> {
    const item = await this.db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, mediaId),
    });
    if (!item) return null;

    if (item.type === "movie") {
      const match = await this.metadata.getMovieDetails(tmdbId);
      if (!match) return null;

      const posterPath = await this.metadata.cachePoster(match.poster_path);
      const backdropPath = await this.metadata.cacheBackdrop(match.backdrop_path);
      const imdbId =
        match.external_ids?.imdb_id ?? match.imdb_id ?? null;

      const [updated] = await this.db
        .update(mediaItems)
        .set({
          tmdbId: match.id,
          imdbId: imdbId ? imdbId.toLowerCase() : null,
          imdbIdCheckedAt: new Date(),
          title: match.title,
          originalTitle: match.original_title ?? null,
          overview: match.overview ?? null,
          year: match.release_date
            ? parseInt(match.release_date.slice(0, 4), 10)
            : item.year ?? null,
          posterPath,
          backdropPath,
          genres: match.genres?.map((g) => g.name).join(", ") ?? null,
          rating: match.vote_average ?? null,
          contentRating: extractMovieContentRating(match),
          contentRatingCheckedAt: new Date(),
          matchConfidence: 1,
          needsMatch: false,
          updatedAt: new Date(),
        })
        .where(eq(mediaItems.id, item.id))
        .returning();

      if (imdbId && imdbId.toLowerCase() !== item.imdbId) {
        this.resetIntroDbPassForMedia(item.id, "movie");
      }
      await this.fanart.syncArtwork(updated);
      await revalidateMediaPage(item.id);
      void this.themes.syncForMediaItem(updated);
      return updated;
    }

    const match = await this.metadata.getTvDetails(tmdbId);
    if (!match) return null;

    const posterPath = await this.metadata.cachePoster(match.poster_path);
    const backdropPath = await this.metadata.cacheBackdrop(match.backdrop_path);
    const imdbId = match.external_ids?.imdb_id ?? null;

    const [updated] = await this.db
      .update(mediaItems)
      .set({
        tmdbId: match.id,
        imdbId: imdbId ? imdbId.toLowerCase() : null,
        imdbIdCheckedAt: new Date(),
        title: match.name,
        originalTitle: match.original_name ?? null,
        overview: match.overview ?? null,
        year: match.first_air_date
          ? parseInt(match.first_air_date.slice(0, 4), 10)
          : item.year ?? null,
        posterPath,
        backdropPath,
        genres: match.genres?.map((g) => g.name).join(", ") ?? null,
        rating: match.vote_average ?? null,
        contentRating: extractTvContentRating(match),
        contentRatingCheckedAt: new Date(),
        matchConfidence: 1,
        needsMatch: false,
        updatedAt: new Date(),
      })
      .where(eq(mediaItems.id, item.id))
      .returning();

    if (imdbId && imdbId.toLowerCase() !== item.imdbId) {
      this.resetIntroDbPassForMedia(item.id, "tv");
    }
    await this.refreshTvEpisodes(item.id, match.id);
    await this.fanart.syncArtwork(updated);
    await revalidateMediaPage(item.id);
    void this.themes.syncForMediaItem(updated);
    return updated;
  }

  private resetIntroDbPassForMedia(mediaItemId: number, type: "movie" | "tv"): void {
    if (type === "movie") {
      const fileIds = this.db.select({ id: movieFiles.id }).from(movieFiles)
        .where(eq(movieFiles.mediaItemId, mediaItemId)).all().map((file) => file.id);
      if (!fileIds.length) return;
      this.db.delete(playbackMarkers).where(and(
        eq(playbackMarkers.fileType, "movie"),
        eq(playbackMarkers.source, "introdb"),
        inArray(playbackMarkers.fileId, fileIds),
      )).run();
      this.db.update(movieFiles).set({
        markersIntroDbAnalyzedMtimeMs: null,
        markersIntroDbAnalyzerVersion: null,
      }).where(inArray(movieFiles.id, fileIds)).run();
      return;
    }

    const seasonIds = this.db.select({ id: tvSeasons.id }).from(tvSeasons)
      .where(eq(tvSeasons.mediaItemId, mediaItemId)).all().map((season) => season.id);
    if (!seasonIds.length) return;
    const fileIds = this.db.select({ id: tvEpisodes.id }).from(tvEpisodes)
      .where(inArray(tvEpisodes.seasonId, seasonIds)).all().map((episode) => episode.id);
    if (!fileIds.length) return;
    this.db.delete(playbackMarkers).where(and(
      eq(playbackMarkers.fileType, "episode"),
      eq(playbackMarkers.source, "introdb"),
      inArray(playbackMarkers.fileId, fileIds),
    )).run();
    this.db.update(tvEpisodes).set({
      markersIntroDbAnalyzedMtimeMs: null,
      markersIntroDbAnalyzerVersion: null,
    }).where(inArray(tvEpisodes.id, fileIds)).run();
  }

  private async refreshMovieItem(
    item: typeof mediaItems.$inferSelect,
  ): Promise<boolean> {
    if (item.tmdbId != null && !item.needsMatch) {
      const details = await this.metadata.getMovieDetails(item.tmdbId);
      if (!details) return false;
      const imdbId = (details.external_ids?.imdb_id ?? details.imdb_id)
        ?.trim().toLowerCase() || null;
      const imdbChanged = Boolean(imdbId && imdbId !== item.imdbId);

      await this.db
        .update(mediaItems)
        .set({
          contentRating: extractMovieContentRating(details),
          contentRatingCheckedAt: new Date(),
          imdbIdCheckedAt: new Date(),
          ...(imdbId ? { imdbId } : {}),
        })
        .where(eq(mediaItems.id, item.id));
      if (imdbChanged) this.resetIntroDbPassForMedia(item.id, "movie");
      return true;
    }

    const file = await this.db.query.movieFiles.findFirst({
      where: eq(movieFiles.mediaItemId, item.id),
    });

    const parsed = file
      ? parseMoviePath(file.filePath)
      : { title: item.title, year: item.year ?? undefined, rawFilename: "" };

    const { match, confidence } = await this.metadata.searchMovie(
      parsed.title,
      parsed.year ?? item.year ?? undefined,
    );

    if (!match) return false;

    const posterPath = await this.metadata.cachePoster(match.poster_path);
    const backdropPath = await this.metadata.cacheBackdrop(match.backdrop_path);
    const imdbId = (match.external_ids?.imdb_id ?? match.imdb_id)
      ?.trim().toLowerCase() || null;

    await this.db
      .update(mediaItems)
      .set({
        tmdbId: match.id,
        imdbId,
        imdbIdCheckedAt: new Date(),
        title: match.title,
        originalTitle: match.original_title ?? null,
        overview: match.overview ?? null,
        year: parsed.year ?? (match.release_date
          ? parseInt(match.release_date.slice(0, 4), 10)
          : item.year ?? null),
        posterPath,
        backdropPath,
        genres: match.genres?.map((g) => g.name).join(", ") ?? null,
        rating: match.vote_average ?? null,
        contentRating: extractMovieContentRating(match),
        contentRatingCheckedAt: new Date(),
        matchConfidence: confidence,
        needsMatch: confidence < 0.6,
        updatedAt: new Date(),
      })
      .where(eq(mediaItems.id, item.id));

    if (imdbId && imdbId !== item.imdbId) this.resetIntroDbPassForMedia(item.id, "movie");

    return true;
  }

  private async refreshTvItem(
    item: typeof mediaItems.$inferSelect,
  ): Promise<boolean> {
    if (item.tmdbId != null && !item.needsMatch) {
      const details = await this.metadata.getTvDetails(item.tmdbId);
      if (!details) return false;
      const imdbId = details.external_ids?.imdb_id?.trim().toLowerCase() || null;
      const imdbChanged = Boolean(imdbId && imdbId !== item.imdbId);

      await this.db
        .update(mediaItems)
        .set({
          contentRating: extractTvContentRating(details),
          contentRatingCheckedAt: new Date(),
          imdbIdCheckedAt: new Date(),
          ...(imdbId ? { imdbId } : {}),
        })
        .where(eq(mediaItems.id, item.id));
      if (imdbChanged) this.resetIntroDbPassForMedia(item.id, "tv");
      return true;
    }

    let showName = item.title;
    let showYear = item.year ?? undefined;
    const lib = await this.db.query.libraries.findFirst({
      where: eq(libraries.id, item.libraryId),
    });

    if (lib) {
      const seasons = await this.db.query.tvSeasons.findMany({
        where: eq(tvSeasons.mediaItemId, item.id),
      });
      const seasonIds = seasons.map((season) => season.id);
      const episodes = seasonIds.length
        ? await this.db.query.tvEpisodes.findMany({
            where: inArray(tvEpisodes.seasonId, seasonIds),
          })
        : [];
      for (const episode of episodes) {
        const parsed = parseEpisodeFromPath(episode.filePath, lib.path);
        if (parsed?.showName) {
          showName = parsed.showName;
          showYear = parsed.showYear ?? showYear;
          break;
        }
      }
    }

    const { match, confidence } = await this.metadata.searchTv(showName, showYear);
    if (!match) return false;

    const posterPath = await this.metadata.cachePoster(match.poster_path);
    const backdropPath = await this.metadata.cacheBackdrop(match.backdrop_path);
    const imdbId = match.external_ids?.imdb_id?.trim().toLowerCase() || null;

    await this.db
      .update(mediaItems)
      .set({
        tmdbId: match.id,
        imdbId,
        imdbIdCheckedAt: new Date(),
        title: match.name,
        originalTitle: match.original_name ?? null,
        overview: match.overview ?? null,
        year: showYear ?? (match.first_air_date
          ? parseInt(match.first_air_date.slice(0, 4), 10)
          : null),
        posterPath,
        backdropPath,
        genres: match.genres?.map((g) => g.name).join(", ") ?? null,
        rating: match.vote_average ?? null,
        contentRating: extractTvContentRating(match),
        contentRatingCheckedAt: new Date(),
        matchConfidence: confidence,
        needsMatch: confidence < 0.6,
        updatedAt: new Date(),
      })
      .where(eq(mediaItems.id, item.id));

    if (imdbId && imdbId !== item.imdbId) this.resetIntroDbPassForMedia(item.id, "tv");

    await this.refreshTvEpisodes(item.id, match.id);
    return true;
  }

  private async refreshTvEpisodes(
    mediaItemId: number,
    tmdbId: number,
  ): Promise<void> {
    const seasons = await this.db.query.tvSeasons.findMany({
      where: eq(tvSeasons.mediaItemId, mediaItemId),
    });
    const seasonIds = seasons.map((season) => season.id);
    const allEpisodes = seasonIds.length
      ? await this.db.query.tvEpisodes.findMany({
          where: inArray(tvEpisodes.seasonId, seasonIds),
        })
      : [];
    const episodesBySeasonId = new Map<number, typeof allEpisodes>();
    for (const episode of allEpisodes) {
      const list = episodesBySeasonId.get(episode.seasonId) ?? [];
      list.push(episode);
      episodesBySeasonId.set(episode.seasonId, list);
    }

    for (const season of seasons) {
      const seasonMeta = await this.metadata.getTvSeason(
        tmdbId,
        season.seasonNumber,
      );

      if (seasonMeta) {
        const seasonPoster = await this.metadata.cachePoster(
          seasonMeta.poster_path,
        );
        await this.db
          .update(tvSeasons)
          .set({
            name: seasonMeta.name ?? season.name,
            overview: seasonMeta.overview ?? season.overview,
            posterPath: seasonPoster ?? season.posterPath,
            airDate: seasonMeta.air_date ?? season.airDate,
          })
          .where(eq(tvSeasons.id, season.id));
      }

      const episodes = episodesBySeasonId.get(season.id) ?? [];

      for (const ep of episodes) {
        if (!seasonMeta) continue;
        const filenameTitle = episodeTitleFromFilePath(ep.filePath);
        const epMeta = chooseTmdbEpisodeMetadata(
          seasonMeta.episodes ?? [],
          ep.episodeNumber,
          filenameTitle,
        );
        if (!epMeta) {
          // A numbered TMDB entry that contradicts the release title is not
          // safe to keep. Fall back to the actual filename title and clear the
          // mismatched artwork instead of showing the wrong episode.
          if (
            filenameTitle &&
            !episodeTitlesAgree(ep.title, filenameTitle)
          ) {
            await this.db
              .update(tvEpisodes)
              .set({ title: filenameTitle, overview: null, stillPath: null })
              .where(eq(tvEpisodes.id, ep.id));
          }
          continue;
        }

        const title = epMeta.name?.trim() || filenameTitle || ep.title;
        const existingAligned =
          episodeTitlesAgree(ep.title, title) ||
          (Boolean(filenameTitle) && episodeTitlesAgree(ep.title, filenameTitle));
        const cachedStill = epMeta.still_path
          ? await this.metadata.cachePoster(epMeta.still_path)
          : null;
        const stillPath = cachedStill ?? (existingAligned ? ep.stillPath : null);

        await this.db
          .update(tvEpisodes)
          .set({
            title,
            overview: epMeta.overview ?? (existingAligned ? ep.overview : null),
            stillPath,
            airDate: epMeta.air_date ?? (existingAligned ? ep.airDate : null),
          })
          .where(eq(tvEpisodes.id, ep.id));
      }
    }
  }

  stopWatcher(libraryId: number): void {
    const pending = this.pendingRemovals.get(libraryId);
    if (pending) clearTimeout(pending.timer);
    this.pendingRemovals.delete(libraryId);
    const watcher = this.watchers.get(libraryId);
    if (watcher) {
      watcher.close();
      this.watchers.delete(libraryId);
    }
  }

  async syncConfigLibraries(): Promise<void> {
    const dbLibraries = await this.db.query.libraries.findMany();
    this.configManager.setLibraries(
      dbLibraries.map((lib) => ({
        name: lib.name,
        type: lib.type,
        path: lib.path,
      })),
    );
  }

  async createLibrary(input: {
    name: string;
    type: "movies" | "tv";
    path: string;
  }): Promise<typeof libraries.$inferSelect> {
    const existing = await this.db.query.libraries.findFirst({
      where: eq(libraries.path, input.path),
    });
    if (existing) {
      throw new Error("A library with this path already exists");
    }

    const [lib] = await this.db
      .insert(libraries)
      .values({
        name: input.name.trim(),
        type: input.type,
        path: input.path,
      })
      .returning();

    await this.syncConfigLibraries();
    this.startWatcher(lib.id, lib.path);
    this.scheduleScan(lib.id);
    return lib;
  }

  async updateLibrary(
    libraryId: number,
    input: { name?: string; type?: "movies" | "tv"; path?: string },
  ): Promise<typeof libraries.$inferSelect> {
    const lib = await this.db.query.libraries.findFirst({
      where: eq(libraries.id, libraryId),
    });
    if (!lib) throw new Error("Library not found");

    if (input.path && input.path !== lib.path) {
      const duplicate = await this.db.query.libraries.findFirst({
        where: eq(libraries.path, input.path),
      });
      if (duplicate && duplicate.id !== libraryId) {
        throw new Error("A library with this path already exists");
      }
    }

    const [updated] = await this.db
      .update(libraries)
      .set({
        name: input.name?.trim() ?? lib.name,
        type: input.type ?? lib.type,
        path: input.path ?? lib.path,
      })
      .where(eq(libraries.id, libraryId))
      .returning();

    const pathChanged = updated.path !== lib.path;
    if (pathChanged) {
      this.stopWatcher(libraryId);
      this.startWatcher(updated.id, updated.path);
    }

    await this.syncConfigLibraries();

    if (pathChanged) {
      this.scheduleScan(updated.id);
    }

    return updated;
  }

  async deleteLibrary(libraryId: number): Promise<void> {
    const lib = await this.db.query.libraries.findFirst({
      where: eq(libraries.id, libraryId),
    });
    if (!lib) throw new Error("Library not found");

    this.stopWatcher(libraryId);
    await this.db.delete(libraries).where(eq(libraries.id, libraryId));
    await this.syncConfigLibraries();
  }

  private async isMediaVideoFile(filePath: string): Promise<boolean> {
    const name = path.basename(filePath);
    if (isVideoFile(name)) return true;

    try {
      const stats = await fs.promises.stat(filePath);
      if (!stats.isFile() || !isUnknownVideoCandidate(name, stats.size)) {
        return false;
      }
      const probe = await probeFile(filePath);
      return Boolean(probe?.videoCodec);
    } catch {
      return false;
    }
  }

  /**
   * Older aliases treated paired filenames such as S01E04E05 as movies. Remove
   * only links that this app created under a movie library and pointed into the
   * configured download folder; regular files and unrelated symlinks are kept.
   * The matching catalog rows are removed by normal reconciliation below.
   */
  private async removeMisclassifiedEpisodeAliases(files: string[]): Promise<string[]> {
    const downloadRoot = this.config.downloads_dir?.trim();
    if (!downloadRoot) return files;

    const kept: string[] = [];
    for (const filePath of files) {
      if (!parseEpisodeFilename(path.basename(filePath))) {
        kept.push(filePath);
        continue;
      }

      try {
        const stat = await fs.promises.lstat(filePath);
        if (!stat.isSymbolicLink()) {
          kept.push(filePath);
          continue;
        }
        const rawTarget = await fs.promises.readlink(filePath);
        const target = path.resolve(path.dirname(filePath), rawTarget);
        if (!isPathUnderRoot(downloadRoot, target)) {
          kept.push(filePath);
          continue;
        }
        await fs.promises.unlink(filePath);
      } catch {
        kept.push(filePath);
      }
    }
    return kept;
  }

  private async collectVideoFiles(dir: string): Promise<string[]> {
    const results: string[] = [];
    const probeCandidates: Array<{ path: string; size: number }> = [];

    await walkMediaTree(
      dir,
      async (fullPath, entryName) => {
        if (isVideoFile(entryName)) {
          results.push(fullPath);
          return;
        }
        if (isExcludedFromVideoProbe(entryName)) return;
        try {
          const size = (await fs.promises.stat(fullPath)).size;
          if (isUnknownVideoCandidate(entryName, size)) {
            probeCandidates.push({ path: fullPath, size });
          }
        } catch {
          // skip unreadable files
        }
      },
      (name, isDirectory) => this.shouldSkipScanEntry(name, isDirectory),
    );

    for (const candidate of probeCandidates) {
      const probe = await probeFile(candidate.path);
      if (probe?.videoCodec) {
        results.push(candidate.path);
      }
    }

    return results;
  }

  /**
   * Return the owning media id when this exact file version is already stored
   * with complete probe metadata. Repeated scans and duplicate watcher events
   * can then skip an expensive ffprobe per unchanged episode.
   */
  private async unchangedMediaId(
    lib: typeof libraries.$inferSelect,
    filePath: string,
    stats: fs.Stats,
  ): Promise<number | null> {
    const fileSize = stats.size;
    const fileMtimeMs = Math.trunc(stats.mtimeMs);
    if (lib.type === "movies") {
      const existing = await this.db.query.movieFiles.findFirst({
        columns: { mediaItemId: true, fileSize: true, fileMtimeMs: true, durationMs: true, videoCodec: true },
        where: eq(movieFiles.filePath, filePath),
      });
      return existing?.fileSize === fileSize &&
        existing.fileMtimeMs === fileMtimeMs &&
        existing.durationMs != null &&
        existing.videoCodec != null
        ? existing.mediaItemId
        : null;
    }

    const existing = await this.db
      .select({
        mediaItemId: tvSeasons.mediaItemId,
        fileSize: tvEpisodes.fileSize,
        fileMtimeMs: tvEpisodes.fileMtimeMs,
        durationMs: tvEpisodes.durationMs,
        videoCodec: tvEpisodes.videoCodec,
      })
      .from(tvEpisodes)
      .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
      .where(eq(tvEpisodes.filePath, filePath))
      .limit(1)
      .then((rows) => rows[0]);
    return existing?.fileSize === fileSize &&
      existing.fileMtimeMs === fileMtimeMs &&
      existing.durationMs != null &&
      existing.videoCodec != null
      ? existing.mediaItemId
      : null;
  }

  private async processFile(
    lib: typeof libraries.$inferSelect,
    filePath: string,
  ): Promise<number | undefined> {
    const stats = await fs.promises.stat(filePath);
    const unchangedMediaId = await this.unchangedMediaId(lib, filePath, stats);
    if (unchangedMediaId != null) return unchangedMediaId;
    const probe = await probeFile(filePath);
    const fileStats = { fileSize: stats.size, fileMtimeMs: Math.trunc(stats.mtimeMs) };

    return lib.type === "movies"
      ? this.processMovieFile(lib, filePath, fileStats, probe)
      : this.processTvFile(lib, filePath, fileStats, probe);
  }

  private async markMovieRecentlyAdded(mediaItemId: number): Promise<void> {
    await this.db.update(mediaItems)
      .set({ recentlyAddedAt: new Date() })
      .where(eq(mediaItems.id, mediaItemId));
    this.onVideoSourceChanged?.();
  }

  private async processMovieFile(
    lib: typeof libraries.$inferSelect,
    filePath: string,
    stats: VideoFileStats,
    probe: VideoProbe,
  ): Promise<number | undefined> {
    const existing = await this.db.query.movieFiles.findFirst({
      where: eq(movieFiles.filePath, filePath),
    });
    if (existing) {
      const { replaced, values } = existingVideoUpdate(existing, stats, probe);
      if (values) {
        await this.db.update(movieFiles).set(values).where(eq(movieFiles.id, existing.id));
      }
      if (replaced) {
        await this.markMovieRecentlyAdded(existing.mediaItemId);
        this.scheduleCatalogRevalidate(existing.mediaItemId);
        await this.subtitles.discoverForMovieFile(existing.id, filePath, probe);
      }
      return;
    }

    const parsed = parseMoviePath(filePath);
    const mediaItemId = await this.ensureMovieMediaItem(lib.id, parsed);

    const files = await this.db.query.movieFiles.findMany({
      where: eq(movieFiles.mediaItemId, mediaItemId),
      columns: { id: true, filePath: true },
    });
    // A scan can discover the new filename before an unlink was observed (for
    // example after an offline upgrade). Replace the missing entry instead of
    // leaving the title's Play button pointed at the former path.
    const missing: typeof files = [];
    for (const file of files) {
      if (await isMissingFile(file.filePath)) missing.push(file);
    }
    const values = { filePath, ...stats, ...videoMetadata(probe) };
    const [file] = missing.length === 1
      ? await this.db.update(movieFiles).set(values)
        .where(and(eq(movieFiles.id, missing[0].id), eq(movieFiles.filePath, missing[0].filePath)))
        .returning({ id: movieFiles.id })
      : [];
    const fileId = file?.id ?? (await this.db.insert(movieFiles)
      .values({ mediaItemId, ...values }).returning({ id: movieFiles.id }))[0].id;

    await this.markMovieRecentlyAdded(mediaItemId);
    this.scheduleCatalogRevalidate(mediaItemId);
    await this.subtitles.discoverForMovieFile(fileId, filePath, probe);
    return mediaItemId;
  }

  private async ensureMovieMediaItem(
    libraryId: number,
    parsed: Pick<ReturnType<typeof parseMovieFilename>, "title" | "year">,
  ): Promise<number> {
    return this.withChainLock(this.mediaCreateChain, `${libraryId}:movie:${parsed.title.toLowerCase()}`, async () => {
      const existing = await this.findMediaItemByTitle(libraryId, "movie", parsed.title, parsed.year);
      if (existing) return existing.id;

      const { match, confidence } = await this.metadata.searchMovie(
        parsed.title,
        parsed.year,
      );
      if (match) {
        const byTmdb = await this.findMediaItemByTmdb(libraryId, "movie", match.id, parsed.year);
        if (byTmdb) return byTmdb.id;
      }

      const posterPath = match
        ? await this.metadata.cachePoster(match.poster_path)
        : null;
      const backdropPath = match
        ? await this.metadata.cacheBackdrop(match.backdrop_path)
        : null;

      const [item] = await this.db
        .insert(mediaItems)
        .values({
          libraryId,
          tmdbId: match?.id ?? null,
          imdbId: (match?.external_ids?.imdb_id ?? match?.imdb_id)?.toLowerCase() ?? null,
          imdbIdCheckedAt: match ? new Date() : null,
          title: match?.title ?? parsed.title,
          originalTitle: match?.original_title ?? null,
          overview: match?.overview ?? null,
          year: parsed.year ?? (match?.release_date
            ? parseInt(match.release_date.slice(0, 4), 10)
            : null),
          posterPath,
          backdropPath,
          type: "movie",
          genres: match?.genres?.map((g) => g.name).join(", ") ?? null,
          rating: match?.vote_average ?? null,
          contentRating: match ? extractMovieContentRating(match) : null,
          contentRatingCheckedAt: match ? new Date() : null,
          matchConfidence: confidence,
          needsMatch: !match || confidence < 0.6,
        })
        .returning();

      return item.id;
    });
  }

  private async findMediaItemByTitle(
    libraryId: number,
    type: MediaType,
    title: string,
    year?: number,
  ) {
    const candidates = await this.db.query.mediaItems.findMany({
      where: and(
        eq(mediaItems.libraryId, libraryId),
        eq(mediaItems.type, type),
        sql`lower(${mediaItems.title}) = lower(${title})`,
        year == null ? undefined : eq(mediaItems.year, year),
      ),
    });
    if (year != null || candidates.length === 1) return candidates[0];
    return candidates.find((item) => item.year == null);
  }

  private async findMediaItemByTmdb(libraryId: number, type: MediaType, tmdbId: number, year?: number) {
    return this.db.query.mediaItems.findFirst({
      where: and(
        eq(mediaItems.libraryId, libraryId),
        eq(mediaItems.type, type),
        eq(mediaItems.tmdbId, tmdbId),
        year == null ? undefined : eq(mediaItems.year, year),
      ),
    });
  }

  /**
   * Find-or-create the show row for an episode, serialized per show so that a
   * batch of episodes for a brand-new show (ingested concurrently) share one
   * row instead of racing into duplicates. Mirrors {@link ensureTvSeason}.
   */
  private async ensureTvMediaItem(
    libraryId: number,
    showName: string,
    year?: number,
  ): Promise<typeof mediaItems.$inferSelect> {
    return this.withChainLock(
      this.mediaCreateChain,
      `${libraryId}:${showName.toLowerCase()}`,
      async () => {
        const byFolderName = await this.findMediaItemByTitle(libraryId, "tv", showName, year);
        if (byFolderName) return byFolderName;

        const { match, confidence } = await this.metadata.searchTv(showName, year);

        if (match) {
          const byTmdb = await this.findMediaItemByTmdb(libraryId, "tv", match.id, year);
          if (byTmdb) return byTmdb;
        }

        const posterPath = match
          ? await this.metadata.cachePoster(match.poster_path)
          : null;
        const backdropPath = match
          ? await this.metadata.cacheBackdrop(match.backdrop_path)
          : null;

        const [item] = await this.db
          .insert(mediaItems)
          .values({
            libraryId,
            tmdbId: match?.id ?? null,
            imdbId: match?.external_ids?.imdb_id?.toLowerCase() ?? null,
            imdbIdCheckedAt: match ? new Date() : null,
            title: match?.name ?? showName,
            originalTitle: match?.original_name ?? null,
            overview: match?.overview ?? null,
            year: year ?? (match?.first_air_date
              ? parseInt(match.first_air_date.slice(0, 4), 10)
              : null),
            posterPath,
            backdropPath,
            type: "tv",
            genres: match?.genres?.map((g) => g.name).join(", ") ?? null,
            rating: match?.vote_average ?? null,
            contentRating: match ? extractTvContentRating(match) : null,
            contentRatingCheckedAt: match ? new Date() : null,
            matchConfidence: confidence,
            needsMatch: !match || confidence < 0.6,
          })
          .returning();

        return item;
      },
    );
  }

  /** Merge duplicate TV show rows created when folder name != TMDB title. */
  async dedupeTvShows(libraryId?: number): Promise<number> {
    const conditions = [eq(mediaItems.type, "tv")];
    if (libraryId !== undefined) {
      conditions.push(eq(mediaItems.libraryId, libraryId));
    }

    const items = await this.db.query.mediaItems.findMany({
      where: and(...conditions),
    });

    const groups = new Map<string, (typeof items)[number][]>();
    for (const item of items) {
      const identity = item.tmdbId ? `tmdb:${item.tmdbId}` : `title:${item.title.toLowerCase()}`;
      const key = `${item.libraryId}:${identity}:${item.year ?? ""}`;
      const group = groups.get(key) ?? [];
      group.push(item);
      groups.set(key, group);
    }

    let merged = 0;

    for (const group of groups.values()) {
      if (group.length <= 1) continue;

      group.sort((a, b) => a.id - b.id);
      const [canonical, ...dupes] = group;

      for (const dupe of dupes) {
        const dupeSeasons = await this.db.query.tvSeasons.findMany({
          where: eq(tvSeasons.mediaItemId, dupe.id),
        });

        for (const season of dupeSeasons) {
          const canonicalSeason = await this.db.query.tvSeasons.findFirst({
            where: and(
              eq(tvSeasons.mediaItemId, canonical.id),
              eq(tvSeasons.seasonNumber, season.seasonNumber),
            ),
          });

          if (canonicalSeason) {
            await this.db
              .update(tvEpisodes)
              .set({ seasonId: canonicalSeason.id })
              .where(eq(tvEpisodes.seasonId, season.id));
            await this.db.delete(tvSeasons).where(eq(tvSeasons.id, season.id));
          } else {
            await this.db
              .update(tvSeasons)
              .set({ mediaItemId: canonical.id })
              .where(eq(tvSeasons.id, season.id));
          }
        }

        await this.db.delete(mediaItems).where(eq(mediaItems.id, dupe.id));
        merged++;
      }
    }

    return merged;
  }

  /** Serialize work on a per-key promise chain so concurrent ingests of the
   * same show/season don't race find-or-create into duplicate rows. */
  private async withChainLock<T>(
    chain: Map<string, Promise<void>>,
    key: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previous = chain.get(key) ?? Promise.resolve();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    chain.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (chain.get(key) === tail) {
        chain.delete(key);
      }
    }
  }

  /** Serialize season creation so a batch of new episodes shares one season row. */
  private async withSeasonLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    return this.withChainLock(this.seasonCreateChain, key, fn);
  }

  private async ensureTvSeason(
    mediaItemId: number,
    seasonNumber: number,
    tmdbId: number | null,
  ): Promise<typeof tvSeasons.$inferSelect> {
    return this.withSeasonLock(`${mediaItemId}:${seasonNumber}`, async () => {
      const existing = await this.db.query.tvSeasons.findFirst({
        where: and(
          eq(tvSeasons.mediaItemId, mediaItemId),
          eq(tvSeasons.seasonNumber, seasonNumber),
        ),
      });
      if (existing) return existing;

      let seasonMeta = null;
      if (tmdbId) {
        seasonMeta = await this.metadata.getTvSeason(tmdbId, seasonNumber);
      }

      const seasonPoster = seasonMeta
        ? await this.metadata.cachePoster(seasonMeta.poster_path)
        : null;

      const [created] = await this.db
        .insert(tvSeasons)
        .values({
          mediaItemId,
          seasonNumber,
          name: seasonMeta?.name ?? `Season ${seasonNumber}`,
          overview: seasonMeta?.overview ?? null,
          posterPath: seasonPoster,
          airDate: seasonMeta?.air_date ?? null,
        })
        .onConflictDoNothing({
          target: [tvSeasons.mediaItemId, tvSeasons.seasonNumber],
        })
        .returning();

      if (created) return created;

      const raced = await this.db.query.tvSeasons.findFirst({
        where: and(
          eq(tvSeasons.mediaItemId, mediaItemId),
          eq(tvSeasons.seasonNumber, seasonNumber),
        ),
      });
      if (!raced) {
        throw new Error(
          `Failed to create season ${seasonNumber} for media ${mediaItemId}`,
        );
      }
      return raced;
    });
  }

  private async processTvFile(
    lib: typeof libraries.$inferSelect,
    filePath: string,
    stats: VideoFileStats,
    probe: VideoProbe,
  ): Promise<number | undefined> {
    const existing = await this.db.query.tvEpisodes.findFirst({
      where: eq(tvEpisodes.filePath, filePath),
    });
    if (existing) {
      const { replaced, values } = existingVideoUpdate(existing, stats, probe);
      if (values) {
        await this.db.update(tvEpisodes).set(values).where(eq(tvEpisodes.id, existing.id));
      }
      if (replaced) {
        this.onVideoSourceChanged?.();
        const season = await this.db.query.tvSeasons.findFirst({
          where: eq(tvSeasons.id, existing.seasonId),
          columns: { mediaItemId: true },
        });
        if (season) this.scheduleCatalogRevalidate(season.mediaItemId);
        await this.subtitles.discoverForEpisode(existing.id, filePath, probe);
      }
      return;
    }

    const parsed = parseEpisodeFromPath(filePath, lib.path);
    if (!parsed) {
      console.warn(`Could not parse TV episode: ${filePath}`);
      return;
    }

    const mediaItem = await this.ensureTvMediaItem(lib.id, parsed.showName, parsed.showYear);

    const season = await this.ensureTvSeason(
      mediaItem.id,
      parsed.season,
      mediaItem.tmdbId,
    );

    const [episode] = await this.db
      .insert(tvEpisodes)
      .values({
        seasonId: season.id,
        episodeNumber: parsed.episode,
        filePath,
        ...stats,
        ...videoMetadata(probe),
        ...await this.getEpisodeMetadata(mediaItem.tmdbId, parsed.season, parsed.episode, filePath),
      })
      .returning();

    this.onVideoSourceChanged?.();
    // Recently Added ranks the show by its original import, not by episode scans.
    this.scheduleCatalogRevalidate(mediaItem.id);
    await this.subtitles.discoverForEpisode(episode.id, filePath, probe);
    return mediaItem.id;
  }

  private async getEpisodeMetadata(
    tmdbId: number | null,
    season: number,
    episode: number,
    filePath: string,
  ) {
    const filenameTitle = episodeTitleFromFilePath(filePath);
    const seasonMeta = tmdbId
      ? await this.metadata.getTvSeason(tmdbId, season)
      : null;
    const metadata = chooseTmdbEpisodeMetadata(
      seasonMeta?.episodes ?? [],
      episode,
      filenameTitle,
    );
    return {
      title: metadata?.name?.trim() || filenameTitle || `Episode ${episode}`,
      overview: metadata?.overview ?? null,
      stillPath: metadata?.still_path ? await this.metadata.cachePoster(metadata.still_path) : null,
      airDate: metadata?.air_date ?? null,
    };
  }

  /** Repair older scans that grouped clearly dated releases under one title. */
  private async reconcileDatedTitles(lib: typeof libraries.$inferSelect, pathsSeen: Set<string>): Promise<boolean> {
    type CatalogFile = {
      id: number;
      filePath: string;
      mediaId: number;
      year: number | null;
      tmdbId: number | null;
    } & ({ seasonId?: undefined } | { seasonId: number; season: number; episode: number });
    const owner = { mediaId: mediaItems.id, year: mediaItems.year, tmdbId: mediaItems.tmdbId };
    const files: CatalogFile[] = lib.type === "movies"
      ? this.db.select({ ...owner, id: movieFiles.id, filePath: movieFiles.filePath }).from(movieFiles)
        .innerJoin(mediaItems, eq(mediaItems.id, movieFiles.mediaItemId))
        .where(eq(mediaItems.libraryId, lib.id)).orderBy(movieFiles.id).all()
      : this.db.select({
          ...owner, id: tvEpisodes.id, filePath: tvEpisodes.filePath,
          seasonId: tvSeasons.id, season: tvSeasons.seasonNumber, episode: tvEpisodes.episodeNumber,
        }).from(tvEpisodes)
        .innerJoin(tvSeasons, eq(tvSeasons.id, tvEpisodes.seasonId))
        .innerJoin(mediaItems, eq(mediaItems.id, tvSeasons.mediaItemId))
        .where(eq(mediaItems.libraryId, lib.id)).orderBy(tvEpisodes.id).all();

    type DatedSource = { file: CatalogFile; title: string; year: number };
    const sourcesByOwner = new Map<number, DatedSource[]>();
    for (const file of files) {
      if (!pathsSeen.has(file.filePath)) continue;
      const parsed = file.seasonId != null ? parseEpisodeFromPath(file.filePath, lib.path) : parseMoviePath(file.filePath);
      if (!parsed) continue;
      const { title, year } = "showName" in parsed ? { title: parsed.showName, year: parsed.showYear } : parsed;
      if (year == null) continue;
      const sources = sourcesByOwner.get(file.mediaId) ?? [];
      sources.push({ file, title, year });
      sourcesByOwner.set(file.mediaId, sources);
    }

    let checkDatesAfterImport = false;
    for (const [mediaId, sources] of sourcesByOwner) {
      const [first] = sources;
      const keeperYear = first.file.year ?? (first.file.tmdbId == null ? first.year : null);
      // Keep the original entry and its state when a source confirms its year.
      // A single contradictory year could be a deliberate manual match.
      if (sources.some(({ title }) => title.toLowerCase() !== first.title.toLowerCase())) continue;
      if (!sources.some(({ year }) => year === keeperYear)) {
        checkDatesAfterImport = true;
        continue;
      }

      if (first.file.year == null) {
        this.db.update(mediaItems).set({ year: keeperYear })
          .where(and(eq(mediaItems.id, mediaId), isNull(mediaItems.year), isNull(mediaItems.tmdbId))).run();
        this.scheduleCatalogRevalidate(mediaId);
      }

      for (const { file, title, year } of sources) {
        if (year === keeperYear) continue;
        let destinationId: number;
        if (file.seasonId != null) {
          const show = await this.ensureTvMediaItem(lib.id, title, year);
          const season = await this.ensureTvSeason(show.id, file.season, show.tmdbId);
          this.db.update(tvEpisodes).set({
            seasonId: season.id,
            ...await this.getEpisodeMetadata(show.tmdbId, file.season, file.episode, file.filePath),
          }).where(and(eq(tvEpisodes.id, file.id), eq(tvEpisodes.seasonId, file.seasonId))).run();
          destinationId = show.id;
        } else {
          destinationId = await this.ensureMovieMediaItem(lib.id, { title, year });
          this.db.update(movieFiles).set({ mediaItemId: destinationId })
            .where(and(eq(movieFiles.id, file.id), eq(movieFiles.mediaItemId, mediaId))).run();
        }
        this.scheduleCatalogRevalidate(mediaId);
        this.scheduleCatalogRevalidate(destinationId);
      }
    }
    return checkDatesAfterImport;
  }

  private unseenFiles(libraryId: number, pathsSeen: Set<string>): string[] {
    const movies = this.db.select({ filePath: movieFiles.filePath }).from(movieFiles)
      .innerJoin(mediaItems, eq(mediaItems.id, movieFiles.mediaItemId))
      .where(eq(mediaItems.libraryId, libraryId)).all();
    const episodes = this.db.select({ filePath: tvEpisodes.filePath }).from(tvEpisodes)
      .innerJoin(tvSeasons, eq(tvSeasons.id, tvEpisodes.seasonId))
      .innerJoin(mediaItems, eq(mediaItems.id, tvSeasons.mediaItemId))
      .where(eq(mediaItems.libraryId, libraryId)).all();
    return [...movies, ...episodes].map(({ filePath }) => filePath).filter((filePath) => !pathsSeen.has(filePath));
  }

  private async reconcileRemovals(
    libraryId: number,
    paths: Iterable<string>,
    canReconcile: () => boolean,
    sweepEmpty = false,
  ): Promise<void> {
    await this.ingestQueue.onIdle();
    if (!canReconcile()) return;

    let removedFile = false;
    for (const filePath of paths) {
      this.assertBackgroundActive();
      const missing = async () =>
        !this.ingestingPaths.has(filePath) && canReconcile() && await isMissingFile(filePath);
      if (!(await missing())) continue;
      try {
        const mediaItemId = await this.removeFile(libraryId, filePath, missing);
        if (mediaItemId == null) continue;
        removedFile = true;
        this.scheduleCatalogRevalidate(mediaItemId);
      } catch (err) {
        console.warn(
          `Could not reconcile removed file ${filePath}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    if (!removedFile && !sweepEmpty) return;
    // Ingest may create a title before its file is attached. Only prune after
    // the queue settles, and recheck ownership atomically in the DELETEs.
    await this.ingestQueue.onIdle();
    if (canReconcile()) {
      await this.runOptionalStep(`empty-title cleanup for library ${libraryId}`, () => {
        this.removeEmptyTitles(libraryId);
      });
    }
  }

  private removeEmptyTitles(libraryId: number): void {
    const libraryTitles = this.db.select({ id: mediaItems.id }).from(mediaItems)
      .where(eq(mediaItems.libraryId, libraryId));
    const emptySeason = notExists(this.db.select({ id: tvEpisodes.id }).from(tvEpisodes)
      .where(eq(tvEpisodes.seasonId, tvSeasons.id)));
    const noMovieFiles = notExists(this.db.select({ id: movieFiles.id }).from(movieFiles)
      .where(eq(movieFiles.mediaItemId, mediaItems.id)));
    const noSeasons = notExists(this.db.select({ id: tvSeasons.id }).from(tvSeasons)
      .where(eq(tvSeasons.mediaItemId, mediaItems.id)));

    const removed = this.db.transaction((tx) => {
      tx.delete(tvSeasons).where(and(inArray(tvSeasons.mediaItemId, libraryTitles), emptySeason)).run();
      return tx.delete(mediaItems).where(and(eq(mediaItems.libraryId, libraryId), noMovieFiles, noSeasons))
        .returning({ id: mediaItems.id }).all();
    });
    for (const { id } of removed) this.scheduleCatalogRevalidate(id);
  }

  private async removeFile(
    libraryId: number,
    filePath: string,
    stillMissing: () => boolean | Promise<boolean>,
  ): Promise<number | null> {
    const movieFile = this.db.select({ id: movieFiles.id, mediaItemId: movieFiles.mediaItemId })
      .from(movieFiles).innerJoin(mediaItems, eq(mediaItems.id, movieFiles.mediaItemId))
      .where(and(eq(movieFiles.filePath, filePath), eq(mediaItems.libraryId, libraryId))).get();
    if (movieFile) {
      // Clean up subtitle rows + cached files before the FK cascade drops the
      // rows and orphans their .vtt files on disk.
      await this.subtitles.removeForOwner({ movieFileId: movieFile.id });
      if (!(await stillMissing())) return null;
      const result = this.db.delete(movieFiles)
        .where(and(eq(movieFiles.id, movieFile.id), eq(movieFiles.filePath, filePath))).run();
      if (result.changes === 0) return null;
      this.db.delete(watchProgress)
        .where(and(eq(watchProgress.itemType, "movie"), eq(watchProgress.itemId, movieFile.id))).run();
      return movieFile.mediaItemId;
    }

    const episode = this.db.select({ id: tvEpisodes.id, mediaItemId: tvSeasons.mediaItemId })
      .from(tvEpisodes).innerJoin(tvSeasons, eq(tvSeasons.id, tvEpisodes.seasonId))
      .innerJoin(mediaItems, eq(mediaItems.id, tvSeasons.mediaItemId))
      .where(and(eq(tvEpisodes.filePath, filePath), eq(mediaItems.libraryId, libraryId))).get();
    if (!episode) return null;
    await this.subtitles.removeForOwner({ episodeId: episode.id });
    if (!(await stillMissing())) return null;
    const result = this.db.delete(tvEpisodes)
      .where(and(eq(tvEpisodes.id, episode.id), eq(tvEpisodes.filePath, filePath))).run();
    if (result.changes === 0) return null;
    this.db.delete(watchProgress)
      .where(and(eq(watchProgress.itemType, "episode"), eq(watchProgress.itemId, episode.id))).run();
    return episode.mediaItemId;
  }
}
