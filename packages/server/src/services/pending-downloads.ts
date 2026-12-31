import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  SKIP_SCAN_DIR_NAMES,
  isVideoFile,
  parseEpisodeFilename,
  parseEpisodeFromPath,
  parseMovieFilename,
  type PendingDownload,
  type PendingDownloadState,
} from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import type { MetadataService } from "./metadata.js";
import {
  DOWNLOAD_STABLE_MS,
  FAILED_DIR_NAMES,
  INCOMPLETE_DIR_NAMES,
  isIncompleteDirName,
  isSampleDownloadName,
  isUnderIncompleteDir,
  isUnderUnpackDir,
  stripIncompleteExtensions,
} from "./download-files.js";

const DEFAULT_CACHE_TTL_MS = 5_000;
const STATE_ORDER: Record<PendingDownloadState, number> = {
  downloading: 0,
  unpacking: 1,
  finishing: 2,
};

interface DownloadFile {
  actualPath: string;
  logicalPath: string;
  marker: boolean;
  stat: fs.Stats;
  underIncompleteDir: boolean;
  underUnpackDir: boolean;
}

interface DownloadDescription {
  kind: PendingDownload["kind"];
  title: string;
  year?: number;
  season?: number;
  episode?: number;
}

/** Attach each pending file to the first library that its alias will enter. */
export function assignPendingDownloadLibraries(
  items: PendingDownload[],
  libraries: ReadonlyArray<{ id: number; type: "movies" | "tv" }>,
): PendingDownload[] {
  const movies = libraries.find((library) => library.type === "movies");
  const tv = libraries.find((library) => library.type === "tv");
  return items.map((item) => ({
    ...item,
    libraryId: (item.kind === "episode" ? tv : movies)?.id ?? null,
  }));
}

async function walkDownloadFiles(root: string): Promise<DownloadFile[]> {
  const results: DownloadFile[] = [];
  const stack = [root];

  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) continue;

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const lower = entry.name.toLowerCase();

      if (entry.isDirectory()) {
        if (SKIP_SCAN_DIR_NAMES.has(entry.name) || SKIP_SCAN_DIR_NAMES.has(lower)) continue;
        if (/^sample$/i.test(entry.name) || FAILED_DIR_NAMES.has(lower)) continue;
        // Hidden folders are not library inputs. Only known download-client
        // folders such as .incomplete and .unpack are worth inspecting.
        if (entry.name.startsWith(".") && !INCOMPLETE_DIR_NAMES.has(lower)) continue;
        stack.push(full);
        continue;
      }

      if (!entry.isFile()) continue;

      const logicalPath = stripIncompleteExtensions(full);
      const marker = logicalPath !== full;
      const logicalName = path.basename(logicalPath);
      if (!isVideoFile(logicalName)) continue;
      if (isSampleDownloadName(logicalName)) continue;
      // Before stripping, this guarantees an ordinary file is a video too.
      if (!marker && !isVideoFile(entry.name)) continue;

      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(full);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;

      results.push({
        actualPath: full,
        logicalPath,
        marker,
        stat,
        underIncompleteDir: isUnderIncompleteDir(full, root),
        underUnpackDir: isUnderUnpackDir(full, root),
      });
    }
  }

  return results;
}

function contentSegments(root: string, logicalPath: string): string[] {
  return path
    .relative(root, logicalPath)
    .split(/[/\\]/)
    .filter(Boolean)
    .filter((segment) => !isIncompleteDirName(segment));
}

function looksGeneratedTitle(filename: string): boolean {
  const stem = filename.replace(/\.[^.]+$/, "");
  return (
    /^[a-f0-9]{16,}$/i.test(stem) ||
    /^[a-z0-9]{24,}$/i.test(stem) ||
    /^(video|movie|download|file|temp|tmp|\d+)$/i.test(stem)
  );
}

function describeDownload(root: string, logicalPath: string): DownloadDescription {
  const fileName = path.basename(logicalPath);

  const fromFilename = parseEpisodeFilename(fileName);
  if (fromFilename) {
    return {
      kind: "episode",
      title: fromFilename.showName,
      season: fromFilename.season,
      episode: fromFilename.episode,
    };
  }

  const segments = contentSegments(root, logicalPath);
  const filesystemRoot = path.parse(root).root || path.sep;
  const mediaPath = path.join(filesystemRoot, ...segments);
  const fromPath = parseEpisodeFromPath(mediaPath, filesystemRoot);
  if (fromPath) {
    return {
      kind: "episode",
      title: fromPath.showName,
      year: fromPath.showYear,
      season: fromPath.season,
      episode: fromPath.episode,
    };
  }

  const movie = parseMovieFilename(fileName);
  if (looksGeneratedTitle(fileName) && segments.length > 1) {
    const parent = segments[segments.length - 2];
    if (parent && !/^season[\s._-]*\d+$/i.test(parent)) {
      const parentMovie = parseMovieFilename(parent);
      return {
        kind: "movie",
        title: parentMovie.title || "Video download",
        year: parentMovie.year,
      };
    }
  }

  return {
    kind: "movie",
    title: looksGeneratedTitle(fileName) ? "Video download" : movie.title,
    year: movie.year,
  };
}

function pendingId(root: string, logicalPath: string): string {
  return createHash("sha1")
    .update(path.relative(root, logicalPath))
    .digest("hex")
    .slice(0, 16);
}

interface PendingDownloadMatch {
  title: string;
  year?: number;
  posterPath: string | null;
  backdropPath: string | null;
}

interface PendingMatchState {
  value: PendingDownloadMatch | null;
  promise: Promise<void> | null;
  retryAt: number;
}

interface PendingEntry {
  item: PendingDownload;
  matchKey: string;
}

type PendingDownloadMetadata = Pick<
  MetadataService,
  "isConfigured" | "searchMovie" | "searchTv" | "cachePoster" | "cacheBackdrop"
>;

const MATCH_CONFIDENCE_THRESHOLD = 0.6;
const MATCH_WAIT_MS = 3_000;
const MATCH_TIMEOUT_MS = 15_000;
const MATCH_RETRY_MS = 60_000;

function yearFromDate(value?: string | null): number | undefined {
  if (!value || value.length < 4) return undefined;
  const year = parseInt(value.slice(0, 4), 10);
  return Number.isFinite(year) ? year : undefined;
}

async function settleWithin(
  promises: ReadonlyArray<Promise<void>>,
  timeoutMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all(promises),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function applyDownloadMatch(
  item: PendingDownload,
  match: PendingDownloadMatch,
): PendingDownload {
  return {
    ...item,
    title: match.title || item.title,
    year: match.year ?? item.year,
    posterPath: match.posterPath,
    backdropPath: match.backdropPath,
  };
}

interface PendingDownloadsServiceOptions {
  cacheTtlMs?: number;
  metadata?: PendingDownloadMetadata;
  matchWaitMs?: number;
  matchTimeoutMs?: number;
}

/**
 * Continuously classifies entries in the configured download folder without
 * changing what the scanner can import. Results are cached briefly because the
 * client status endpoint polls this while a transfer is active.
 */
export class PendingDownloadsService {
  private readonly cacheTtlMs: number;
  private readonly metadata?: PendingDownloadMetadata;
  private readonly matchWaitMs: number;
  private readonly matchTimeoutMs: number;
  private cache: {
    root: string | null;
    checkedAt: number;
    items: PendingDownload[];
  } | null = null;
  private observed = new Map<string, { size: number; mtimeMs: number; seenAt: number }>();
  private matches = new Map<string, PendingMatchState>();
  private lookups = new Map<string, Promise<PendingDownloadMatch | null>>();
  private inFlightList: Promise<PendingDownload[]> | null = null;

  constructor(
    private readonly configManager: ConfigManager,
    options: PendingDownloadsServiceOptions = {},
  ) {
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.metadata = options.metadata;
    this.matchWaitMs = options.matchWaitMs ?? MATCH_WAIT_MS;
    this.matchTimeoutMs = options.matchTimeoutMs ?? MATCH_TIMEOUT_MS;
  }

  async list(now: number = Date.now()): Promise<PendingDownload[]> {
    const rawRoot = this.configManager.get().downloads_dir?.trim() || null;
    const root = rawRoot ? path.resolve(rawRoot) : null;

    if (
      this.cache &&
      this.cache.root === root &&
      now - this.cache.checkedAt < this.cacheTtlMs
    ) {
      return this.cache.items;
    }
    if (this.inFlightList) return this.inFlightList;

    const task = this.refresh(root, now).finally(() => {
      if (this.inFlightList === task) this.inFlightList = null;
    });
    this.inFlightList = task;
    return task;
  }

  private async refresh(root: string | null, now: number): Promise<PendingDownload[]> {
    let items: PendingDownload[] = [];
    if (root) {
      try {
        if ((await fs.promises.stat(root)).isDirectory()) {
          items = await this.scan(root, now);
        }
      } catch {
        items = [];
      }
    }
    this.cache = { root, checkedAt: now, items };
    return items;
  }

  private async scan(root: string, now: number): Promise<PendingDownload[]> {
    const files = await walkDownloadFiles(root);
    const grouped = new Map<string, DownloadFile[]>();

    for (const file of files) {
      const key = file.logicalPath.toLowerCase();
      const group = grouped.get(key);
      if (group) group.push(file);
      else grouped.set(key, [file]);
    }

    const entries: PendingEntry[] = [];
    const activeMatches = new Set<string>();
    const nextObserved = new Map<string, { size: number; mtimeMs: number; seenAt: number }>();
    for (const group of grouped.values()) {
      const logicalPath = group[0].logicalPath;
      const finalFile = group.find((file) => !file.marker);
      const hasMarker = group.some((file) => file.marker);
      const underIncompleteDir = group.some((file) => file.underIncompleteDir);
      const underUnpackDir = group.some((file) => file.underUnpackDir);

      const lastActivity = Math.max(
        ...group.map((file) => Math.max(file.stat.mtimeMs, file.stat.ctimeMs)),
      );
      const settled = Boolean(
        finalFile &&
        finalFile.stat.size > 0 &&
        now - lastActivity >= DOWNLOAD_STABLE_MS,
      );
      if (finalFile && !hasMarker && !underIncompleteDir && !underUnpackDir && settled) {
        continue;
      }

      const size = Math.max(...group.map((file) => file.stat.size));
      let state: PendingDownloadState;
      if (underUnpackDir) {
        state = "unpacking";
      } else if (underIncompleteDir || hasMarker || !finalFile) {
        state = "downloading";
      } else {
        const key = logicalPath.toLowerCase();
        const previous = this.observed.get(key);
        const changed = Boolean(
          !previous ||
          size !== previous.size ||
          finalFile.stat.mtimeMs > previous.mtimeMs,
        );
        state = changed || now - (previous?.seenAt ?? now) < 2_500
          ? "downloading"
          : "finishing";
        nextObserved.set(key, {
          size,
          mtimeMs: finalFile.stat.mtimeMs,
          seenAt: changed ? now : (previous?.seenAt ?? now),
        });
      }
      const description = describeDownload(root, logicalPath);
      const item: PendingDownload = {
        id: pendingId(root, logicalPath),
        ...description,
        fileName: path.basename(logicalPath),
        size,
        state,
        lastActivityAt: new Date(lastActivity).toISOString(),
      };

      const matchKey = `${root}\0${item.id}`;
      activeMatches.add(matchKey);
      entries.push({ item, matchKey });
      this.prepareMatch(matchKey, item, now);
    }

    const waiting = entries.flatMap((entry) => {
      const pendingMatch = this.matches.get(entry.matchKey)?.promise;
      return pendingMatch ? [pendingMatch] : [];
    });
    if (waiting.length > 0) await settleWithin(waiting, this.matchWaitMs);

    const pending: PendingDownload[] = [];
    for (const entry of entries) {
      const match = this.matches.get(entry.matchKey);
      if (match?.promise) continue;
      pending.push(match?.value ? applyDownloadMatch(entry.item, match.value) : entry.item);
    }

    for (const [key, match] of this.matches) {
      if (!activeMatches.has(key) && !match.promise) this.matches.delete(key);
    }

    this.observed = nextObserved;
    pending.sort((a, b) => {
      const stateDiff = STATE_ORDER[a.state] - STATE_ORDER[b.state];
      if (stateDiff !== 0) return stateDiff;
      const activityDiff = Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt);
      if (activityDiff !== 0) return activityDiff;
      const titleDiff = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      if (titleDiff !== 0) return titleDiff;
      return a.fileName.localeCompare(b.fileName, undefined, { sensitivity: "base" });
    });

    return pending;
  }

  private prepareMatch(
    key: string,
    item: PendingDownload,
    now: number,
  ): void {
    if (!this.metadata?.isConfigured()) return;

    const existing = this.matches.get(key);
    if (existing) {
      if (existing.promise || existing.value || now < existing.retryAt) return;
      // Keep the already-visible fallback card on screen while a failed match
      // retries in the background.
      existing.retryAt = 0;
      this.startMatch(item, existing);
      return;
    }

    const state: PendingMatchState = { value: null, promise: null, retryAt: 0 };
    this.matches.set(key, state);
    this.startMatch(item, state);
  }

  private startMatch(
    item: PendingDownload,
    state: PendingMatchState,
  ): Promise<void> {
    const lookupKey = item.kind === "movie"
      ? `movie\0${item.title.toLowerCase()}\0${item.year ?? ""}`
      : `tv\0${item.title.toLowerCase()}\0${item.year ?? ""}`;
    let lookup = this.lookups.get(lookupKey);
    if (!lookup) {
      const pendingLookup = this.matchWithTimeout(item).catch(() => null);
      lookup = pendingLookup.finally(() => {
        if (this.lookups.get(lookupKey) === lookup) this.lookups.delete(lookupKey);
      });
      this.lookups.set(lookupKey, lookup);
    }

    const task = lookup.then((value) => {
      state.value = value;
      state.promise = null;
      state.retryAt = value ? 0 : Date.now() + MATCH_RETRY_MS;
      // Let the next status poll return the enriched card immediately.
      this.cache = null;
    });
    state.promise = task;
    return task;
  }

  private async matchWithTimeout(
    item: PendingDownload,
  ): Promise<PendingDownloadMatch | null> {
    const metadata = this.metadata;
    if (!metadata?.isConfigured()) return null;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.matchItem(metadata, item),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), this.matchTimeoutMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async matchItem(
    metadata: PendingDownloadMetadata,
    item: PendingDownload,
  ): Promise<PendingDownloadMatch | null> {
    if (item.kind === "movie") {
      const { match, confidence } = await metadata.searchMovie(item.title, item.year);
      if (!match || confidence < MATCH_CONFIDENCE_THRESHOLD) return null;
      const [posterPath, backdropPath] = await Promise.all([
        metadata.cachePoster(match.poster_path),
        metadata.cacheBackdrop(match.backdrop_path),
      ]);
      return {
        title: match.title || item.title,
        year: yearFromDate(match.release_date) ?? item.year,
        posterPath,
        backdropPath,
      };
    }

    const { match, confidence } = await metadata.searchTv(item.title, item.year);
    if (!match || confidence < MATCH_CONFIDENCE_THRESHOLD) return null;
    const [posterPath, backdropPath] = await Promise.all([
      metadata.cachePoster(match.poster_path),
      metadata.cacheBackdrop(match.backdrop_path),
    ]);
    return {
      title: match.name || item.title,
      year: yearFromDate(match.first_air_date) ?? item.year,
      posterPath,
      backdropPath,
    };
  }
}
