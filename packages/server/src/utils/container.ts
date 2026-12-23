import fs from "node:fs";
import path from "node:path";

const CONTAINER_MARKERS = ["/.dockerenv", "/run/.containerenv"];
const DEFAULT_MEDIA_ROOTS = ["/media", "/mnt"];
const INTERNAL_MOUNT_PREFIXES = [
  "/proc",
  "/sys",
  "/dev",
  "/etc",
  "/run",
  "/tmp",
  "/var",
  "/config",
  "/data",
];

export type ContainerMediaKind = "movies" | "tv" | "other";

export interface ContainerMediaFolder {
  label: string;
  path: string;
  kind: ContainerMediaKind;
}

/** Detect the official image as well as unmodified Docker/Podman containers. */
export function isContainerInstall(): boolean {
  const explicit = process.env.MEDIA_CONTAINER?.trim().toLowerCase();
  if (explicit === "1" || explicit === "true") return true;
  if (explicit === "0" || explicit === "false") return false;
  return CONTAINER_MARKERS.some((marker) => fs.existsSync(marker));
}

function folderKind(name: string): ContainerMediaKind {
  const normalized = name.toLowerCase().replace(/[_-]+/g, " ");
  if (/\b(movies?|films?)\b/.test(normalized)) return "movies";
  if (/\b(tv|shows?|series|television)\b/.test(normalized)) return "tv";
  return "other";
}

function folderLabel(name: string, kind: ContainerMediaKind): string {
  if (kind === "movies") return "Movies";
  if (kind === "tv") return "TV Shows";
  return name
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function decodeMountPath(value: string): string {
  return value
    .replace(/\\040/g, " ")
    .replace(/\\011/g, "\t")
    .replace(/\\012/g, "\n")
    .replace(/\\134/g, "\\");
}

function shouldOfferMount(mountPath: string, internalPrefixes: readonly string[]): boolean {
  if (!mountPath.startsWith("/")) return false;
  if (mountPath === "/" || DEFAULT_MEDIA_ROOTS.includes(mountPath)) return false;
  if (mountPath.startsWith("/media/") || mountPath.startsWith("/mnt/")) return true;
  return !internalPrefixes.some(
    (prefix) => mountPath === prefix || mountPath.startsWith(`${prefix}/`),
  );
}

function readContainerMountPoints(mountInfoPath: string, internalPrefixes: readonly string[]): string[] {
  let content: string;
  try {
    content = fs.readFileSync(mountInfoPath, "utf8");
  } catch {
    return [];
  }

  return content
    .split("\n")
    .map((line) => decodeMountPath(line.split(" ")[4] ?? ""))
    .filter((mountPath) => shouldOfferMount(mountPath, internalPrefixes));
}

/**
 * Find readable directories already shared with a container. Standard media
 * roots are scanned one level deep, while custom bind mount targets from
 * procfs are offered directly. All returned paths are container paths.
 */
export function getContainerMediaFolders(
  roots: readonly string[] = DEFAULT_MEDIA_ROOTS,
  mountInfoPath = "/proc/self/mountinfo",
  internalPrefixes: readonly string[] = INTERNAL_MOUNT_PREFIXES,
): ContainerMediaFolder[] {
  const folders = new Map<string, ContainerMediaFolder>();

  const addFolder = (folderPath: string, labelSource: string) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(folderPath);
      fs.accessSync(folderPath, fs.constants.R_OK);
    } catch {
      return;
    }
    if (!stat.isDirectory()) return;
    const kind = folderKind(labelSource);
    folders.set(folderPath, {
      label: folderLabel(labelSource, kind),
      path: folderPath,
      kind,
    });
  };

  for (const mountPoint of readContainerMountPoints(mountInfoPath, internalPrefixes)) {
    addFolder(mountPoint, path.basename(mountPoint));
  }

  for (const root of roots) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      addFolder(path.join(root, entry.name), entry.name);
    }
  }

  const order: Record<ContainerMediaKind, number> = { movies: 0, tv: 1, other: 2 };
  return [...folders.values()].sort((left, right) =>
    order[left.kind] - order[right.kind] ||
    left.label.localeCompare(right.label) ||
    left.path.localeCompare(right.path),
  );
}
