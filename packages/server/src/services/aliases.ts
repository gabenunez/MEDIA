import fs from "node:fs";
import path from "node:path";
import {
  SKIP_SCAN_DIR_NAMES,
  isVideoFile,
  parseEpisodeFilename,
  parseMovieFilename,
} from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import type { ScannerService } from "./scanner.js";
import { isPathUnderRoot, validateLibraryPath } from "../utils/paths.js";
import {
  isCompletedDownloadAsync,
  isJunkDownloadName,
  isUnderIncompleteDir,
} from "./download-files.js";

export {
  DOWNLOAD_STABLE_MS,
  isCompletedDownload,
  isJunkDownloadName,
  isUnderIncompleteDir,
} from "./download-files.js";

export interface AliasLibrary {
  id: number;
  name: string;
  type: "movies" | "tv";
  path: string;
}

export interface AliasCandidate {
  sourcePath: string;
  fileName: string;
  size: number;
  kind: "movie" | "episode";
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  libraryId: number;
  libraryName: string;
  aliasPath: string;
}

export interface AliasScanResult {
  downloadPath: string;
  scanned: number;
  alreadyAliased: number;
  skipped: number;
  /** Files ignored because they are still downloading (incomplete/unsettled). */
  incomplete: number;
  candidates: AliasCandidate[];
}

export interface AliasCreateResult {
  created: number;
  failed: Array<{ sourcePath: string; error: string }>;
  scannedLibraries: number[];
}

export interface AutomaticAliasImportResult extends AliasCreateResult {
  alreadyAliased: number;
  incomplete: number;
}

export function sanitizeFolderName(name: string): string {
  const cleaned = name.replace(/[\\/\0]/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "Unknown";
}

export function padSeason(season: number): string {
  return String(season).padStart(2, "0");
}

export function suggestedAliasPath(
  sourcePath: string,
  libraries: AliasLibrary[],
): Omit<AliasCandidate, "sourcePath" | "fileName" | "size"> | null {
  const fileName = path.basename(sourcePath);
  const episode = parseEpisodeFilename(fileName);
  if (episode) {
    const library = libraries.find((lib) => lib.type === "tv");
    if (!library) return null;
    const show = sanitizeFolderName(episode.showName);
    const aliasPath = path.join(
      library.path,
      show,
      `Season ${padSeason(episode.season)}`,
      fileName,
    );
    return {
      kind: "episode",
      title: show,
      season: episode.season,
      episode: episode.episode,
      libraryId: library.id,
      libraryName: library.name,
      aliasPath,
    };
  }

  const library = libraries.find((lib) => lib.type === "movies");
  if (!library) return null;
  const movie = parseMovieFilename(fileName);
  const folder = sanitizeFolderName(
    movie.year ? `${movie.title} (${movie.year})` : movie.title,
  );
  return {
    kind: "movie",
    title: movie.title,
    year: movie.year,
    libraryId: library.id,
    libraryName: library.name,
    aliasPath: path.join(library.path, folder, fileName),
  };
}

function fileIdKey(stat: fs.Stats): string {
  return `${stat.dev}:${stat.ino}`;
}

async function walkVideoFiles(root: string, options?: { followSymlinks?: boolean }): Promise<string[]> {
  const results: string[] = [];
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
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink() && !options?.followSymlinks) {
        continue;
      }
      if (entry.isDirectory()) {
        if (SKIP_SCAN_DIR_NAMES.has(entry.name)) continue;
        if (/^sample$/i.test(entry.name)) continue;
        stack.push(full);
        continue;
      }
      if (!entry.isFile() && !(options?.followSymlinks && entry.isSymbolicLink())) {
        continue;
      }
      if (!isVideoFile(entry.name) || isJunkDownloadName(entry.name)) continue;
      results.push(full);
    }
  }

  return results;
}

async function collectLibraryLinks(libraries: AliasLibrary[]): Promise<{
  inodes: Set<string>;
  realPaths: Set<string>;
}> {
  const inodes = new Set<string>();
  const realPaths = new Set<string>();

  for (const library of libraries) {
    const stack = [library.path];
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
        if (entry.name.startsWith(".")) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          if (SKIP_SCAN_DIR_NAMES.has(entry.name)) continue;
          stack.push(full);
          continue;
        }
        if (!isVideoFile(entry.name)) continue;
        try {
          const linkStat = await fs.promises.lstat(full);
          const targetStat = await fs.promises.stat(full);
          inodes.add(fileIdKey(targetStat));
          realPaths.add(await fs.promises.realpath(full));
          if (linkStat.isSymbolicLink()) {
            const raw = await fs.promises.readlink(full);
            const resolved = path.resolve(path.dirname(full), raw);
            realPaths.add(resolved);
          }
        } catch {
          // unreadable / dangling
        }
      }
    }
  }

  return { inodes, realPaths };
}

export class AliasService {
  constructor(
    private configManager: ConfigManager,
    private scanner: ScannerService,
    private listLibraries: () => Promise<AliasLibrary[]>,
  ) {}

  async scan(downloadPath?: string): Promise<AliasScanResult> {
    const resolved = this.resolveDownloadPath(downloadPath);
    this.configManager.setDownloadsDir(resolved);

    const libraries = await this.listLibraries();
    if (libraries.length === 0) {
      throw new Error("Add a movie or TV library before creating aliases.");
    }

    const downloads = await walkVideoFiles(resolved);
    const links = await collectLibraryLinks(libraries);
    const candidates: AliasCandidate[] = [];
    let alreadyAliased = 0;
    let skipped = 0;
    let incomplete = 0;

    for (const sourcePath of downloads) {
      if (libraries.some((lib) => isPathUnderRoot(lib.path, sourcePath))) {
        skipped += 1;
        continue;
      }

      if (isUnderIncompleteDir(sourcePath, resolved)) {
        incomplete += 1;
        continue;
      }

      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(sourcePath);
      } catch {
        skipped += 1;
        continue;
      }

      // Skip anything still downloading so we never alias a file the client is
      // about to rename or move — that is what creates duplicate episodes.
      if (!await isCompletedDownloadAsync(sourcePath, stat)) {
        incomplete += 1;
        continue;
      }

      let realPath: string;
      try {
        realPath = await fs.promises.realpath(sourcePath);
      } catch {
        skipped += 1;
        continue;
      }
      if (links.inodes.has(fileIdKey(stat)) || links.realPaths.has(realPath)) {
        alreadyAliased += 1;
        continue;
      }

      const suggestion = suggestedAliasPath(sourcePath, libraries);
      if (!suggestion) {
        skipped += 1;
        continue;
      }

      candidates.push({
        sourcePath,
        fileName: path.basename(sourcePath),
        size: stat.size,
        ...suggestion,
      });
    }

    candidates.sort((a, b) => a.fileName.localeCompare(b.fileName, undefined, { sensitivity: "base" }));

    return {
      downloadPath: resolved,
      scanned: downloads.length,
      alreadyAliased,
      skipped,
      incomplete,
      candidates,
    };
  }

  async create(sourcePaths: string[]): Promise<AliasCreateResult> {
    const downloadPath = this.resolveDownloadPath();
    const libraries = await this.listLibraries();
    const failed: Array<{ sourcePath: string; error: string }> = [];
    const scannedLibraries = new Set<number>();
    const createdByLibrary = new Map<number, string[]>();
    let created = 0;

    const uniqueSources = [...new Set(sourcePaths.map((p) => path.resolve(p)))];

    for (const sourcePath of uniqueSources) {
      try {
        if (!isPathUnderRoot(downloadPath, sourcePath)) {
          throw new Error("File is outside the download folder");
        }
        const stat = await fs.promises.lstat(sourcePath);
        if (!stat.isFile() || stat.isSymbolicLink()) {
          throw new Error("Not a regular media file");
        }
        if (!isVideoFile(sourcePath) || isJunkDownloadName(path.basename(sourcePath))) {
          throw new Error("Not a media file");
        }
        if (isUnderIncompleteDir(sourcePath, downloadPath)) {
          throw new Error("File is still downloading");
        }
        if (!await isCompletedDownloadAsync(sourcePath, stat)) {
          throw new Error("Download has not finished yet");
        }

        const suggestion = suggestedAliasPath(sourcePath, libraries);
        if (!suggestion) {
          throw new Error("No matching movie or TV library");
        }

        const library = libraries.find((lib) => lib.id === suggestion.libraryId);
        if (!library || !isPathUnderRoot(library.path, suggestion.aliasPath)) {
          throw new Error("Alias path is outside the library");
        }

        await fs.promises.mkdir(path.dirname(suggestion.aliasPath), { recursive: true });
        let destinationExists = true;
        try {
          await fs.promises.lstat(suggestion.aliasPath);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") destinationExists = false;
          else throw err;
        }
        if (destinationExists) {
          const existingReal = await fs.promises.realpath(suggestion.aliasPath);
          if (existingReal === await fs.promises.realpath(sourcePath)) {
            scannedLibraries.add(suggestion.libraryId);
            continue;
          }
          throw new Error("A different file already exists at the alias path");
        }

        const destDir = path.dirname(suggestion.aliasPath);
        const target = path.relative(destDir, sourcePath) || sourcePath;
        await fs.promises.symlink(target, suggestion.aliasPath);
        scannedLibraries.add(suggestion.libraryId);
        const paths = createdByLibrary.get(suggestion.libraryId) ?? [];
        paths.push(suggestion.aliasPath);
        createdByLibrary.set(suggestion.libraryId, paths);
        created += 1;
      } catch (err) {
        failed.push({
          sourcePath,
          error: err instanceof Error ? err.message : "Failed to create alias",
        });
      }
    }

    for (const [libraryId, paths] of createdByLibrary) {
      this.scanner.scheduleFileImports(libraryId, paths);
    }

    return {
      created,
      failed,
      scannedLibraries: [...scannedLibraries],
    };
  }

  /**
   * Link finished downloads without waiting for someone to open Settings.
   * The same stability and incomplete-marker checks as the manual flow apply,
   * so partial files are never exposed to the scanner. Once a file is linked
   * the normal library watcher and scheduled scan import it into the catalog.
   */
  async importCompletedDownloads(now: number = Date.now()): Promise<AutomaticAliasImportResult> {
    const empty: AutomaticAliasImportResult = {
      created: 0,
      failed: [],
      scannedLibraries: [],
      alreadyAliased: 0,
      incomplete: 0,
    };
    const raw = this.configManager.get().downloads_dir?.trim();
    if (!raw) return empty;

    let resolved: string;
    try {
      resolved = this.resolveDownloadPath(raw);
    } catch {
      return empty;
    }
    const libraries = await this.listLibraries();
    if (libraries.length === 0) return empty;

    const downloads = await walkVideoFiles(resolved);
    if (downloads.length === 0) return empty;

    const scannedLibraries = new Set<number>();
    const createdByLibrary = new Map<number, string[]>();
    const failed: Array<{ sourcePath: string; error: string }> = [];
    let links: Awaited<ReturnType<typeof collectLibraryLinks>> | null = null;
    let created = 0;
    let alreadyAliased = 0;
    let incomplete = 0;

    for (const sourcePath of downloads) {
      if (libraries.some((lib) => isPathUnderRoot(lib.path, sourcePath))) continue;
      if (isUnderIncompleteDir(sourcePath, resolved)) {
        incomplete += 1;
        continue;
      }

      const suggestion = suggestedAliasPath(sourcePath, libraries);
      if (!suggestion) continue;

      // The automatic path is deterministic. Check its already-created link
      // before touching the source file so a steady-state sweep over thousands
      // of downloads only performs one lightweight lstat per file.
      let destination: fs.Stats | null = null;
      try {
        destination = await fs.promises.lstat(suggestion.aliasPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") continue;
      }
      if (destination) {
        if (destination.isSymbolicLink()) {
          try {
            const linked = path.resolve(
              path.dirname(suggestion.aliasPath),
              await fs.promises.readlink(suggestion.aliasPath),
            );
            if (linked === path.resolve(sourcePath)) alreadyAliased += 1;
          } catch {
            // A dangling or unreadable link is left alone instead of overwritten.
          }
        }
        continue;
      }

      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(sourcePath);
      } catch {
        continue;
      }
      if (!await isCompletedDownloadAsync(sourcePath, stat, now)) {
        incomplete += 1;
        continue;
      }

      if (!links) links = await collectLibraryLinks(libraries);
      let realPath: string;
      try {
        realPath = await fs.promises.realpath(sourcePath);
      } catch {
        continue;
      }
      if (links.inodes.has(fileIdKey(stat)) || links.realPaths.has(realPath)) {
        alreadyAliased += 1;
        continue;
      }

      const library = libraries.find((lib) => lib.id === suggestion.libraryId);
      if (!library || !isPathUnderRoot(library.path, suggestion.aliasPath)) continue;

      try {
        await fs.promises.mkdir(path.dirname(suggestion.aliasPath), { recursive: true });
        const target = path.relative(path.dirname(suggestion.aliasPath), sourcePath) || sourcePath;
        await fs.promises.symlink(target, suggestion.aliasPath);
        scannedLibraries.add(suggestion.libraryId);
        const paths = createdByLibrary.get(suggestion.libraryId) ?? [];
        paths.push(suggestion.aliasPath);
        createdByLibrary.set(suggestion.libraryId, paths);
        created += 1;
      } catch (err) {
        // A concurrent manual create can win the race. Treat EEXIST as done
        // when it points at the same file instead of reporting a failure.
        if ((err as NodeJS.ErrnoException).code === "EEXIST") {
          try {
            if (fileIdKey(await fs.promises.stat(suggestion.aliasPath)) === fileIdKey(stat)) {
              alreadyAliased += 1;
              continue;
            }
          } catch {
            // Fall through and report the original failure.
          }
        }
        failed.push({
          sourcePath,
          error: err instanceof Error ? err.message : "Failed to create alias",
        });
      }
    }

    for (const [libraryId, paths] of createdByLibrary) {
      this.scanner.scheduleFileImports(libraryId, paths);
    }

    return {
      created,
      failed,
      scannedLibraries: [...scannedLibraries],
      alreadyAliased,
      incomplete,
    };
  }

  private resolveDownloadPath(input?: string): string {
    const raw = input?.trim() || this.configManager.get().downloads_dir || "";
    if (!raw) {
      throw new Error("Choose a download folder first");
    }
    const validation = validateLibraryPath(raw);
    if (!validation.valid || !validation.resolvedPath) {
      throw new Error(validation.error ?? "Download folder is not readable");
    }
    return validation.resolvedPath;
  }
}
