import type { PendingDownload, PendingDownloadState } from "@media-app/shared";
import type { MediaItem } from "./api";

export const PENDING_DOWNLOAD_STATE_LABELS: Record<PendingDownloadState, string> = {
  downloading: "Downloading",
  unpacking: "Unpacking",
  finishing: "Finishing",
};

export interface PendingDownloadGroup {
  key: string;
  kind: PendingDownload["kind"];
  title: string;
  items: PendingDownload[];
  label: string;
  stateLabel: string;
  sizeLabel: string;
}

export interface PendingDownloadsSummary {
  count: number;
  statusLabel: string;
  primaryLabel: string;
  extraCount: number;
  totalSizeLabel: string;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(1)} TB`;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function episodeCode(item: PendingDownload): string {
  const season = String(item.season ?? 1).padStart(2, "0");
  const episode = String(item.episode ?? 0).padStart(2, "0");
  return `S${season}E${episode}`;
}

export function pendingDownloadLabel(item: PendingDownload): string {
  if (item.kind === "episode") return `${item.title} · ${episodeCode(item)}`;
  return item.year ? `${item.title} (${item.year})` : item.title;
}

/** Secondary card text shown while a download is still in progress. */
export function pendingDownloadDetail(item: PendingDownload): string {
  const state = PENDING_DOWNLOAD_STATE_LABELS[item.state];
  if (item.kind === "episode" && item.season != null && item.episode != null) {
    const code = `S${String(item.season).padStart(2, "0")}E${String(item.episode).padStart(2, "0")}`;
    return `${code} · ${state}`;
  }
  return [item.year, state].filter(Boolean).join(" · ");
}

function pendingTileId(id: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return -((hash >>> 0) + 1);
}

/**
 * Temporary catalog tile for a download in progress. Negative ids keep these
 * visually distinct from persisted media rows and never resolve to a detail
 * route; the tile is rendered without a link until the real media row exists.
 */
export function pendingDownloadTile(
  item: PendingDownload,
  group?: PendingDownloadGroup,
): MediaItem {
  const representative = group?.items.find((entry) => entry.posterPath || entry.backdropPath) ?? item;
  const grouped = group && group.items.length > 1 ? group : null;
  return {
    id: pendingTileId(group?.key ?? representative.id),
    libraryId: representative.libraryId ?? 0,
    title: group?.title ?? representative.title,
    year: representative.year ?? null,
    posterPath: representative.posterPath ?? null,
    backdropPath: representative.backdropPath ?? null,
    type: representative.kind === "episode" ? "tv" : "movie",
    contentRating: null,
    pendingDownload: representative,
    ...(grouped
      ? {
          pendingDownloadDisplay: {
            id: grouped.key,
            stateLabel: grouped.stateLabel,
            detail: `${grouped.items.length} episodes · ${grouped.stateLabel}`,
          },
        }
      : {}),
  };
}

/** One temporary catalog tile per movie or TV series, never per episode. */
export function pendingDownloadTiles(items: PendingDownload[]): MediaItem[] {
  return groupPendingDownloads(items).map((group) => pendingDownloadTile(group.items[0], group));
}

function stateLabelFor(items: PendingDownload[]): string {
  const states = new Set(items.map((item) => item.state));
  if (states.size !== 1) return "In progress";
  const state = [...states][0];
  return PENDING_DOWNLOAD_STATE_LABELS[state];
}

export function groupPendingDownloads(items: PendingDownload[]): PendingDownloadGroup[] {
  const groups = new Map<string, PendingDownload[]>();

  for (const item of items) {
    const key = item.kind === "episode"
      ? `episode:${item.title.toLowerCase()}`
      : `movie:${item.id}`;
    const existing = groups.get(key);
    if (existing) existing.push(item);
    else groups.set(key, [item]);
  }

  return [...groups.entries()].map(([key, groupItems]) => {
    const first = groupItems.find((item) => item.posterPath || item.backdropPath) ?? groupItems[0];
    const label = first.kind === "episode"
      ? groupItems.length === 1
        ? pendingDownloadLabel(first)
        : `${first.title} · ${groupItems.length} episodes`
      : pendingDownloadLabel(first);

    return {
      key,
      kind: first.kind,
      title: first.title,
      items: groupItems,
      label,
      stateLabel: stateLabelFor(groupItems),
      sizeLabel: formatBytes(groupItems.reduce((total, item) => total + item.size, 0)),
    };
  });
}

export function summarizePendingDownloads(items: PendingDownload[]): PendingDownloadsSummary {
  const groups = groupPendingDownloads(items);
  const visibleGroups = groups.slice(0, 2);
  return {
    count: items.length,
    statusLabel: stateLabelFor(items),
    primaryLabel: visibleGroups.map((group) => group.label).join(" · ") || "Download queued",
    extraCount: Math.max(0, groups.length - visibleGroups.length),
    totalSizeLabel: formatBytes(items.reduce((total, item) => total + item.size, 0)),
  };
}


/**
 * TV status placement follows the active route. Next can keep earlier page
 * trees mounted, so DOM-based page detection would pick up stale siblings.
 */
export function tvDownloadStatusPlacement(
  pathname: string,
): "ribbon" | "inline" | "hidden" {
  if (pathname.startsWith("/watch") || pathname.startsWith("/profiles")) return "hidden";
  if (/^\/(?:browse|library|deck|favorites|search|continue|recent|settings)(?:\/|$)/.test(pathname)) {
    return "inline";
  }
  return "ribbon";
}
