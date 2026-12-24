import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Resolve the MEDIA! config directory, discovering an existing state directory. */
export function resolveConfigDir(): string {
  const configRoot = path.join(os.homedir(), ".config");
  const mediaAppDir = path.join(configRoot, "media-app");
  if (fs.existsSync(mediaAppDir)) return mediaAppDir;

  try {
    const existing = fs.readdirSync(configRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== "media-app")
      .map((entry) => path.join(configRoot, entry.name))
      .find((dir) =>
        fs.existsSync(path.join(dir, "update-progress.json")) ||
        fs.existsSync(path.join(dir, "updating.lock")) ||
        fs.existsSync(path.join(dir, "restart.log")),
      );
    if (existing) return existing;
  } catch {
    // Fall through to the current directory when ~/.config is unavailable.
  }

  return mediaAppDir;
}

export interface BrowseEntry {
  name: string;
  path: string;
}

export interface BrowseResult {
  current: string;
  parent: string | null;
  entries: BrowseEntry[];
  exists: boolean;
  isDirectory: boolean;
}

function resolveBrowsePath(input?: string): string {
  if (!input || input.trim() === "") {
    return os.homedir();
  }
  return path.resolve(input.trim());
}

export function browseDirectory(requestedPath?: string): BrowseResult {
  const current = resolveBrowsePath(requestedPath);

  let exists = false;
  let isDirectory = false;

  try {
    const stat = fs.statSync(current);
    exists = true;
    isDirectory = stat.isDirectory();
  } catch {
    exists = false;
  }

  if (!exists || !isDirectory) {
    const parent = path.dirname(current);
    return {
      current,
      parent: parent !== current ? parent : null,
      entries: [],
      exists,
      isDirectory: false,
    };
  }

  const parent = path.dirname(current);
  let entries: BrowseEntry[] = [];

  try {
    entries = fs
      .readdirSync(current, { withFileTypes: true })
      .filter((entry) => {
        if (!entry.isDirectory()) return false;
        if (entry.name.startsWith(".")) return false;
        return true;
      })
      .map((entry) => ({
        name: entry.name,
        path: path.join(current, entry.name),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  } catch {
    entries = [];
  }

  return {
    current,
    parent: parent !== current ? parent : null,
    entries,
    exists: true,
    isDirectory: true,
  };
}

export function validateLibraryPath(folderPath: string): {
  valid: boolean;
  error?: string;
  resolvedPath?: string;
} {
  const resolved = path.resolve(folderPath.trim());

  try {
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return { valid: false, error: "Path must be a folder" };
    }
    fs.accessSync(resolved, fs.constants.R_OK);
    return { valid: true, resolvedPath: resolved };
  } catch {
    return { valid: false, error: "Folder does not exist or is not readable" };
  }
}

export function isPathUnderRoot(rootPath: string, targetPath: string): boolean {
  const root = path.resolve(rootPath);
  const target = path.resolve(targetPath);
  if (target === root) return true;
  return target.startsWith(root + path.sep);
}

export function validateDeckPath(
  folderPath: string,
  _libraryRoots?: string[],
): { valid: boolean; error?: string; resolvedPath?: string } {
  return validateLibraryPath(folderPath);
}
