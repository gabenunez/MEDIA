import fs from "node:fs";
import path from "node:path";

/**
 * Walk a library tree without following a directory twice.
 * Seedbox series folders are often symlinked, and a link back to a parent
 * used to recurse until the process crashed.
 *
 * Uses asynchronous filesystem calls throughout so large libraries cannot
 * monopolize the event loop that serves playback, health checks, and updates.
 */
export async function walkMediaTree(
  root: string,
  visitFile: (fullPath: string, entryName: string) => void | Promise<void>,
  shouldSkipEntry: (name: string, isDirectory: boolean) => boolean,
): Promise<void> {
  const seen = new Set<string>();
  const stack = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;

    let realDir: string;
    try {
      realDir = await fs.promises.realpath(current);
    } catch {
      continue;
    }
    if (seen.has(realDir)) continue;
    seen.add(realDir);

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (shouldSkipEntry(entry.name, entry.isDirectory())) continue;

      const fullPath = path.join(current, entry.name);

      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }

      if (entry.isSymbolicLink()) {
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.isDirectory()) {
            stack.push(fullPath);
            continue;
          }
          if (!stat.isFile()) continue;
        } catch {
          continue;
        }
      } else if (!entry.isFile()) {
        continue;
      }

      await visitFile(fullPath, entry.name);
    }
  }
}
