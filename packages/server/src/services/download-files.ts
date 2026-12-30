import fs from "node:fs";
import path from "node:path";

const SAMPLE_NAME = /(^|[._\-\s])sample([._\-\s]|$)/i;

export const INCOMPLETE_EXT = new Set([
  ".part",
  ".!qb",
  ".tmp",
  ".aria2",
  ".crdownload",
]);

/** Folder names download clients use for in-progress transfers. */
export const INCOMPLETE_DIR_NAMES = new Set([
  "incomplete",
  ".incomplete",
  "_unpack_",
  "_unpack",
  ".unpack",
  "_failed_",
  ".failed",
  "temp",
  ".temp",
  "tmp",
  ".tmp",
]);

export const UNPACK_DIR_NAMES = new Set(["_unpack_", "_unpack", ".unpack"]);
export const FAILED_DIR_NAMES = new Set(["_failed_", ".failed"]);

/**
 * A finished download must sit untouched for at least this long before we trust
 * it. This is the guard against scanning before a transfer has completed: a
 * file still being written has a recent mtime and stays excluded until it
 * settles.
 */
export const DOWNLOAD_STABLE_MS = 10_000;

export function isIncompleteExtension(filename: string): boolean {
  return INCOMPLETE_EXT.has(path.extname(filename).toLowerCase());
}

/** Remove one or more trailing client marker extensions from a filename or path. */
export function stripIncompleteExtensions(filePath: string): string {
  let current = filePath;
  while (isIncompleteExtension(current)) {
    current = current.slice(0, -path.extname(current).length);
  }
  return current;
}

export function isJunkDownloadName(filename: string): boolean {
  if (isIncompleteExtension(filename)) return true;
  return SAMPLE_NAME.test(filename.replace(/\.[^.]+$/, ""));
}

export function isSampleDownloadName(filename: string): boolean {
  return SAMPLE_NAME.test(stripIncompleteExtensions(filename));
}

export function isIncompleteDirName(name: string): boolean {
  return INCOMPLETE_DIR_NAMES.has(name.toLowerCase());
}

function pathSegmentsFromRoot(sourcePath: string, root: string): string[] {
  const relative = path.relative(root, sourcePath);
  const segments = relative.split(/[/\\]/).filter(Boolean);
  // A path outside the root is not inside the download tree.
  if (segments[0] === "..") return [];
  return segments;
}

function isUnderDirNames(
  sourcePath: string,
  downloadRoot: string,
  names: Set<string>,
): boolean {
  for (const segment of pathSegmentsFromRoot(sourcePath, downloadRoot)) {
    if (names.has(segment.toLowerCase())) return true;
  }
  return false;
}

/** True when any path segment is a known in-progress download folder. */
export function isUnderIncompleteDir(sourcePath: string, downloadRoot: string): boolean {
  return isUnderDirNames(sourcePath, downloadRoot, INCOMPLETE_DIR_NAMES);
}

export function isUnderUnpackDir(sourcePath: string, downloadRoot: string): boolean {
  return isUnderDirNames(sourcePath, downloadRoot, UNPACK_DIR_NAMES);
}

/** Async counterpart used by background sweeps so large download trees do not block the event loop. */
export async function isCompletedDownloadAsync(
  sourcePath: string,
  stat: fs.Stats,
  now: number = Date.now(),
): Promise<boolean> {
  if (!stat.isFile() || stat.size === 0) return false;

  const markers = await Promise.all(
    [...INCOMPLETE_EXT].map(async (marker) => {
      try {
        await fs.promises.access(`${sourcePath}${marker}`);
        return true;
      } catch {
        return false;
      }
    }),
  );
  if (markers.some(Boolean)) return false;

  const lastTouched = Math.max(stat.mtimeMs, stat.ctimeMs);
  return now - lastTouched >= DOWNLOAD_STABLE_MS;
}

/**
 * A download is only ready to alias once it is a real, complete file:
 *  - a regular file (not a dangling/symlinked placeholder),
 *  - with no sibling incomplete marker (e.g. `name.mkv` + `name.mkv.part`),
 *  - that has not been written to within DOWNLOAD_STABLE_MS.
 *
 * `now` is injectable for tests.
 */
export function isCompletedDownload(
  sourcePath: string,
  stat: fs.Stats,
  now: number = Date.now(),
): boolean {
  if (!stat.isFile()) return false;
  if (stat.size === 0) return false;

  for (const marker of INCOMPLETE_EXT) {
    if (fs.existsSync(`${sourcePath}${marker}`)) return false;
  }

  const lastTouched = Math.max(stat.mtimeMs, stat.ctimeMs);
  if (now - lastTouched < DOWNLOAD_STABLE_MS) return false;

  return true;
}
