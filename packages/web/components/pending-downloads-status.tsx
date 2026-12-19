"use client";

import { ActivityStatusNotice } from "@/components/activity-status-notice";
import { cn } from "@/lib/utils";
import {
  summarizePendingDownloads,
} from "@/lib/pending-downloads";
import type { PendingDownload } from "@media-app/shared";

export function PendingDownloadsStatus({
  items,
  variant = "web",
  className,
}: {
  items: PendingDownload[];
  variant?: "web" | "tv" | "inline";
  className?: string;
}) {
  if (items.length === 0) return null;
  const summary = summarizePendingDownloads(items);
  const overflow = summary.extraCount > 0
    ? ` +${summary.extraCount} more`
    : undefined;
  const noticeClass = variant === "tv"
    ? "tv-pending-downloads"
    : variant === "inline"
      ? "tv-pending-downloads-inline"
      : undefined;

  return (
    <ActivityStatusNotice
      variant={variant}
      className={cn(noticeClass, className)}
      statusLabel={`${summary.statusLabel} · ${summary.totalSizeLabel}`}
      title={summary.primaryLabel}
      titleSuffix={overflow}
    />
  );
}
