import type { PendingDownload, PendingDownloadState } from "@media-app/shared";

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
    const first = groupItems[0];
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
  const visibleCount = visibleGroups.reduce((total, group) => total + group.items.length, 0);
  return {
    count: items.length,
    statusLabel: stateLabelFor(items),
    primaryLabel: visibleGroups.map((group) => group.label).join(" · ") || "Download queued",
    extraCount: Math.max(0, items.length - visibleCount),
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
