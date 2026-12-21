import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import Database from "better-sqlite3";
import { and, eq, isNotNull } from "drizzle-orm";
import type { DatabaseInstance } from "../db/index.js";
import { mediaItems, movieFiles, tvEpisodes, watchProgress } from "../db/schema.js";

const PLEX_DB_FILENAME = "com.plexapp.plugins.library.db";
const execFileAsync = promisify(execFile);
let plexSystemScan: { at: number; paths: string[] } | null = null;
let plexSystemScanPromise: Promise<string[]> | null = null;
const PLEX_SCAN_MAX_MS = 1500;
const PLEX_SCAN_MAX_DIRECTORIES = 6000;
const PLEX_SCAN_MAX_DEPTH = 7;

/** Plex metadata_type values we care about for playback state. */
const PLEX_METADATA_MOVIE = 1;
const PLEX_METADATA_EPISODE = 4;

export interface PlexWatchEntry {
  metadataType: number;
  title: string;
  filePath: string;
  viewOffsetMs: number;
  viewCount: number;
  durationMs: number | null;
  lastViewedAt: Date | null;
  guid: string;
}

export interface PlexDetectionResult {
  detected: boolean;
  dbPath: string | null;
  candidates: string[];
  warning?: string;
}

export interface PlexImportPreview {
  detected: boolean;
  dbPath: string | null;
  candidates: string[];
  plexEntries: number;
  resumeEntries: number;
  watchedEntries: number;
  matchableEntries: number;
  reelMovieFiles: number;
  reelEpisodes: number;
  warning?: string;
}

export interface PlexImportResult {
  success: boolean;
  dbPath: string;
  imported: number;
  updated: number;
  skipped: number;
  unmatched: number;
  samples: {
    unmatchedTitles: string[];
  };
}

interface ReelMediaTarget {
  itemType: "movie" | "episode";
  itemId: number;
  durationMs: number | null;
}

interface ReelMediaIndex {
  byPath: Map<string, ReelMediaTarget>;
  byBasename: Map<string, ReelMediaTarget[]>;
  movieByTmdb: Map<number, ReelMediaTarget>;
  movieFileCount: number;
  episodeCount: number;
}

export function getPlexDatabaseCandidates(): string[] {
  const home = os.homedir();
  const dirs: string[] = [];
  const plexDbPath =
    process.env.PLEX_DB_PATH ??
    process.env.PLEX_LIBRARY_DB ??
    process.env.PLEX_DATABASE_PATH;
  const plexRoot = process.env.PLEX_HOME ?? process.env.PLEX_CONFIG_DIR;

  if (plexDbPath?.trim()) {
    dirs.push(plexDbPath.trim());
  }
  if (plexRoot?.trim()) {
    dirs.push(
      path.join(
        plexRoot.trim(),
        "Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      ),
    );
  }

  if (process.platform === "darwin") {
    dirs.push(
      path.join(
        home,
        "Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      ),
      "/Library/Application Support/Plex Media Server/Plug-in Support/Databases",
    );
  } else if (process.platform === "linux") {
    dirs.push(
      "/var/lib/plexmediaserver/Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      "/var/snap/plexmediaserver/common/Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      "/config/Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      "/plex/config/Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      path.join(
        home,
        "Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      ),
      path.join(
        process.env.PLEX_HOME ?? home,
        "Library/Application Support/Plex Media Server/Plug-in Support/Databases",
      ),
    );
  } else if (process.platform === "win32") {
    const localAppData =
      process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    dirs.push(
      path.join(localAppData, "Plex Media Server/Plug-in Support/Databases"),
    );
  }

  const unique = [...new Set(dirs.map((dir) => path.resolve(dir)))];
  return unique.map((candidate) =>
    path.basename(candidate) === PLEX_DB_FILENAME
      ? candidate
      : path.join(candidate, PLEX_DB_FILENAME),
  );
}

/**
 * Bounded fallback search for installations in custom folders or containers.
 * This intentionally searches likely data roots only, never the whole disk.
 */
function quickFindPlexDatabases(): string[] {
  const home = os.homedir();
  const roots = process.platform === "win32"
    ? [home, process.env.LOCALAPPDATA, process.env.PROGRAMDATA]
    : process.platform === "darwin"
      ? [home, "/Volumes", "/Library/Application Support"]
      : [home, "/var/lib", "/var/snap", "/config", "/plex", "/mnt", "/media", "/opt", "/srv"];
  const found: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [];
  const visited = new Set<string>();
  const deadline = Date.now() + PLEX_SCAN_MAX_MS;

  for (const root of roots) {
    if (root?.trim()) queue.push({ dir: root, depth: 0 });
  }

  while (
    queue.length > 0 &&
    found.length < 8 &&
    visited.size < PLEX_SCAN_MAX_DIRECTORIES &&
    Date.now() < deadline
  ) {
    const current = queue.pop();
    if (!current || current.depth > PLEX_SCAN_MAX_DEPTH) continue;

    let realDir: string;
    try {
      realDir = fs.realpathSync(current.dir);
    } catch {
      continue;
    }
    if (visited.has(realDir)) continue;
    visited.add(realDir);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(realDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.name === PLEX_DB_FILENAME) {
        const candidate = path.join(realDir, entry.name);
        try {
          if (fs.statSync(candidate).isFile() && fs.accessSync(candidate, fs.constants.R_OK) === undefined) {
            found.push(candidate);
          }
        } catch {
          // Ignore files that disappear or are not readable.
        }
        continue;
      }

      if (
        !entry.isDirectory() ||
        current.depth >= PLEX_SCAN_MAX_DEPTH ||
        entry.name === "node_modules" ||
        entry.name === ".git" ||
        entry.name === "proc" ||
        entry.name === "sys" ||
        entry.name === "dev"
      ) {
        continue;
      }
      queue.push({ dir: path.join(realDir, entry.name), depth: current.depth + 1 });
    }
  }

  return found;
}

async function scanEntireSystemForPlexDatabases(): Promise<string[]> {
  if (plexSystemScan && Date.now() - plexSystemScan.at < 5 * 60 * 1000) {
    return plexSystemScan.paths;
  }
  if (plexSystemScanPromise) return plexSystemScanPromise;

  plexSystemScanPromise = scanEntireSystemForPlexDatabasesUncached();
  try {
    const paths = await plexSystemScanPromise;
    plexSystemScan = { at: Date.now(), paths };
    return paths;
  } finally {
    plexSystemScanPromise = null;
  }
}

async function scanEntireSystemForPlexDatabasesUncached(): Promise<string[]> {
  if (process.platform === "win32") return quickFindPlexDatabases();

  try {
    const { stdout } = await execFileAsync(
      "find",
      [
        "/",
        "-xdev",
        "-type",
        "f",
        "-name",
        PLEX_DB_FILENAME,
        "-print",
      ],
      {
        timeout: 120_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      },
    );
    return stdout.split("\n").map((candidate) => candidate.trim()).filter(Boolean);
  } catch (err) {
    // Keep partial stdout if find encountered permission errors or timed out.
    const partial = (err as { stdout?: string }).stdout ?? "";
    const found = partial.split("\n").map((candidate) => candidate.trim()).filter(Boolean);
    return found.length > 0 ? found : quickFindPlexDatabases();
  }
}

export async function detectPlexLibraryDatabase(
  customPath?: string,
): Promise<PlexDetectionResult> {
  const knownCandidates = customPath
    ? [path.resolve(customPath)]
    : getPlexDatabaseCandidates();
  const systemCandidates = customPath ? [] : await scanEntireSystemForPlexDatabases();
  const candidates = customPath
    ? knownCandidates
    : [...new Set([...knownCandidates, ...systemCandidates.map((item) => path.resolve(item))])];

  const existing = candidates.filter((candidate) => {
    try {
      return fs.statSync(candidate).isFile() && (fs.accessSync(candidate, fs.constants.R_OK), true);
    } catch {
      return false;
    }
  });

  if (existing.length === 0) {
    return {
      detected: false,
      dbPath: null,
      candidates,
      warning:
        "No readable Plex library database found. If Plex runs in Docker or on another machine, enter the host-mounted path to com.plexapp.plugins.library.db. MEDIA! cannot read a database that only exists on a remote Plex server.",
    };
  }

  return {
    detected: true,
    dbPath: existing[0],
    candidates: existing,
  };
}

function normalizeMediaPath(filePath: string): string {
  const resolved = path.resolve(filePath.trim());
  return process.platform === "win32"
    ? resolved.replace(/\\/g, "/").toLowerCase()
    : resolved.replace(/\\/g, "/");
}

function basenameKey(filePath: string): string {
  return path.basename(filePath).toLowerCase();
}

function parsePlexDate(value: unknown): Date | null {
  if (value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value > 1_000_000_000_000 ? value : value * 1000;
    return new Date(ms);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed);
  }
  return null;
}

function extractTmdbMovieId(guid: string): number | null {
  const match = guid.match(/themoviedb:\/\/movie(?:%3A|:)(\d+)/i);
  if (!match) return null;
  const id = parseInt(match[1], 10);
  return Number.isNaN(id) ? null : id;
}

function resolvePositionMs(entry: PlexWatchEntry): number | null {
  const duration = entry.durationMs ?? null;

  if (entry.viewOffsetMs > 0) {
    if (duration && duration > 0) {
      return Math.min(entry.viewOffsetMs, Math.floor(duration * 0.995));
    }
    return entry.viewOffsetMs;
  }

  if (entry.viewCount > 0) {
    if (duration && duration > 0) {
      return Math.floor(duration * 0.99);
    }
  }

  return null;
}

function readPlexWatchEntries(dbPath: string): PlexWatchEntry[] {
  const db = new Database(dbPath, {
    readonly: true,
    fileMustExist: true,
  });

  try {
    const tableExists = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'metadata_item_settings'",
      )
      .get() as { name?: string } | undefined;

    if (!tableExists?.name) {
      throw new Error("This file does not look like a Plex library database.");
    }

    const rows = db
      .prepare(
        `
        SELECT
          mi.metadata_type AS metadataType,
          mi.title AS title,
          mi.guid AS guid,
          mi.duration AS duration,
          mp.file AS filePath,
          MAX(COALESCE(mis.view_offset, 0)) AS viewOffset,
          MAX(COALESCE(mis.view_count, 0)) AS viewCount,
          MAX(mis.last_viewed_at) AS lastViewedAt
        FROM metadata_item_settings mis
        INNER JOIN metadata_items mi ON mi.guid = mis.guid
        INNER JOIN media_items med ON med.metadata_item_id = mi.id
        INNER JOIN media_parts mp ON mp.media_item_id = med.id
        WHERE mi.metadata_type IN (${PLEX_METADATA_MOVIE}, ${PLEX_METADATA_EPISODE})
          AND (COALESCE(mis.view_offset, 0) > 0 OR COALESCE(mis.view_count, 0) > 0)
        GROUP BY mi.id, mp.file
        `,
      )
      .all() as Array<{
      metadataType: number;
      title: string;
      guid: string;
      duration: number | null;
      filePath: string;
      viewOffset: number | null;
      viewCount: number | null;
      lastViewedAt: unknown;
    }>;

    return rows
      .filter((row) => row.filePath)
      .map((row) => ({
        metadataType: row.metadataType,
        title: row.title,
        guid: row.guid,
        filePath: row.filePath,
        viewOffsetMs: Math.max(0, row.viewOffset ?? 0),
        viewCount: Math.max(0, row.viewCount ?? 0),
        durationMs: row.duration ?? null,
        lastViewedAt: parsePlexDate(row.lastViewedAt),
      }));
  } finally {
    db.close();
  }
}

async function buildReelMediaIndex(db: DatabaseInstance): Promise<ReelMediaIndex> {
  const byPath = new Map<string, ReelMediaTarget>();
  const byBasename = new Map<string, ReelMediaTarget[]>();
  const movieByTmdb = new Map<number, ReelMediaTarget>();

  const movies = await db
    .select({
      id: movieFiles.id,
      filePath: movieFiles.filePath,
      durationMs: movieFiles.durationMs,
    })
    .from(movieFiles);
  for (const file of movies) {
    const target: ReelMediaTarget = {
      itemType: "movie",
      itemId: file.id,
      durationMs: file.durationMs ?? null,
    };
    byPath.set(normalizeMediaPath(file.filePath), target);

    const base = basenameKey(file.filePath);
    const bucket = byBasename.get(base) ?? [];
    bucket.push(target);
    byBasename.set(base, bucket);
  }

  const episodes = await db
    .select({
      id: tvEpisodes.id,
      filePath: tvEpisodes.filePath,
      durationMs: tvEpisodes.durationMs,
    })
    .from(tvEpisodes);
  for (const episode of episodes) {
    const target: ReelMediaTarget = {
      itemType: "episode",
      itemId: episode.id,
      durationMs: episode.durationMs ?? null,
    };
    byPath.set(normalizeMediaPath(episode.filePath), target);

    const base = basenameKey(episode.filePath);
    const bucket = byBasename.get(base) ?? [];
    bucket.push(target);
    byBasename.set(base, bucket);
  }

  const tmdbMovies = await db
    .select({
      tmdbId: mediaItems.tmdbId,
      fileId: movieFiles.id,
      durationMs: movieFiles.durationMs,
    })
    .from(movieFiles)
    .innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id))
    .where(and(eq(mediaItems.type, "movie"), isNotNull(mediaItems.tmdbId)));

  for (const row of tmdbMovies) {
    if (!row.tmdbId || movieByTmdb.has(row.tmdbId)) continue;
    movieByTmdb.set(row.tmdbId, {
      itemType: "movie",
      itemId: row.fileId,
      durationMs: row.durationMs ?? null,
    });
  }

  return {
    byPath,
    byBasename,
    movieByTmdb,
    movieFileCount: movies.length,
    episodeCount: episodes.length,
  };
}

function matchPlexEntry(
  entry: PlexWatchEntry,
  index: ReelMediaIndex,
): ReelMediaTarget | null {
  const normalized = normalizeMediaPath(entry.filePath);
  const direct = index.byPath.get(normalized);
  if (direct) return direct;

  const basenameMatches = index.byBasename.get(basenameKey(entry.filePath));
  if (basenameMatches?.length === 1) {
    return basenameMatches[0];
  }

  if (entry.metadataType === PLEX_METADATA_MOVIE) {
    const tmdbId = extractTmdbMovieId(entry.guid);
    if (tmdbId != null) {
      return index.movieByTmdb.get(tmdbId) ?? null;
    }
  }

  return null;
}

function countMatchable(entries: PlexWatchEntry[], index: ReelMediaIndex): number {
  let count = 0;
  for (const entry of entries) {
    if (matchPlexEntry(entry, index)) count += 1;
  }
  return count;
}

export async function previewPlexImport(
  db: DatabaseInstance,
  customPath?: string,
): Promise<PlexImportPreview> {
  const detection = await detectPlexLibraryDatabase(customPath);
  if (!detection.detected || !detection.dbPath) {
    return {
      detected: false,
      dbPath: null,
      candidates: detection.candidates,
      plexEntries: 0,
      resumeEntries: 0,
      watchedEntries: 0,
      matchableEntries: 0,
      reelMovieFiles: 0,
      reelEpisodes: 0,
      warning: detection.warning,
    };
  }

  const entries = readPlexWatchEntries(detection.dbPath);
  const index = await buildReelMediaIndex(db);

  return {
    detected: true,
    dbPath: detection.dbPath,
    candidates: detection.candidates,
    plexEntries: entries.length,
    resumeEntries: entries.filter((entry) => entry.viewOffsetMs > 0).length,
    watchedEntries: entries.filter(
      (entry) => entry.viewCount > 0 && entry.viewOffsetMs <= 0,
    ).length,
    matchableEntries: countMatchable(entries, index),
    reelMovieFiles: index.movieFileCount,
    reelEpisodes: index.episodeCount,
    warning:
      "Stop Plex Media Server before importing for the most consistent read. MEDIA! only updates progress for files already in your libraries.",
  };
}

export async function importPlexWatchProgress(
  db: DatabaseInstance,
  options: { plexDbPath?: string; overwrite?: boolean } = {},
): Promise<PlexImportResult> {
  const detection = await detectPlexLibraryDatabase(options.plexDbPath);
  if (!detection.detected || !detection.dbPath) {
    throw new Error(detection.warning ?? "Plex library database not found.");
  }

  const entries = readPlexWatchEntries(detection.dbPath);
  const index = await buildReelMediaIndex(db);

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let unmatched = 0;
  const unmatchedTitles: string[] = [];
  const existingRows = await db
    .select({
      id: watchProgress.id,
      itemType: watchProgress.itemType,
      itemId: watchProgress.itemId,
      positionMs: watchProgress.positionMs,
      durationMs: watchProgress.durationMs,
      updatedAt: watchProgress.updatedAt,
    })
    .from(watchProgress)
    .where(eq(watchProgress.profileId, 1));
  const progressByItem = new Map(
    existingRows.map((row) => [`${row.itemType}:${row.itemId}`, row]),
  );

  for (const entry of entries) {
    const positionMs = resolvePositionMs(entry);
    if (positionMs == null || positionMs <= 0) {
      skipped += 1;
      continue;
    }

    const target = matchPlexEntry(entry, index);
    if (!target) {
      unmatched += 1;
      if (unmatchedTitles.length < 8) unmatchedTitles.push(entry.title);
      continue;
    }

    const durationMs = target.durationMs ?? entry.durationMs ?? null;
    if (durationMs && durationMs > 0) {
      const percent = positionMs / durationMs;
      if (percent < 0.01) {
        skipped += 1;
        continue;
      }
    }

    const key = `${target.itemType}:${target.itemId}`;
    const existing = progressByItem.get(key);
    const plexUpdatedAt = entry.lastViewedAt ?? new Date();

    if (existing) {
      const keepExisting =
        !options.overwrite &&
        (existing.updatedAt.getTime() > plexUpdatedAt.getTime() ||
          existing.positionMs >= positionMs);
      if (keepExisting) {
        skipped += 1;
        continue;
      }

      await db
        .update(watchProgress)
        .set({
          positionMs,
          durationMs,
          updatedAt: plexUpdatedAt,
        })
        .where(eq(watchProgress.id, existing.id));
      existing.positionMs = positionMs;
      existing.durationMs = durationMs;
      existing.updatedAt = plexUpdatedAt;
      updated += 1;
      continue;
    }

    const [created] = await db
      .insert(watchProgress)
      .values({
        profileId: 1,
        itemType: target.itemType,
        itemId: target.itemId,
        positionMs,
        durationMs,
        updatedAt: plexUpdatedAt,
      })
      .returning();
    if (created) progressByItem.set(key, created);
    imported += 1;
  }

  return {
    success: true,
    dbPath: detection.dbPath,
    imported,
    updated,
    skipped,
    unmatched,
    samples: { unmatchedTitles },
  };
}
