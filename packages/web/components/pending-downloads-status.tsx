"use client";

import { LoaderCircle } from "lucide-react";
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
    : "";

  if (variant === "inline") {
    return (
      <div
        className={cn("tv-pending-downloads-inline", className)}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <LoaderCircle
          className="tv-pending-downloads-icon motion-safe:animate-spin"
          aria-hidden="true"
        />
        <span>{summary.statusLabel} · {summary.totalSizeLabel}</span>
        <span className="tv-pending-downloads-inline-title">
          {summary.primaryLabel}{overflow}
        </span>
      </div>
    );
  }

  if (variant === "tv") {
    return (
      <div
        className={cn("tv-pending-downloads", className)}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <LoaderCircle
          className="tv-pending-downloads-icon motion-safe:animate-spin"
          aria-hidden="true"
        />
        <div className="tv-pending-downloads-copy">
          <p className="tv-pending-downloads-status">
            {summary.statusLabel} · {summary.totalSizeLabel}
          </p>
          <p className="tv-pending-downloads-title">
            {summary.primaryLabel}
            {overflow ? <span>{overflow}</span> : null}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-3 rounded-xl bg-card/70 px-3 py-2.5",
        className,
      )}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
        <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {summary.primaryLabel}
          {overflow ? (
            <span className="font-normal text-muted-foreground">{overflow}</span>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {summary.statusLabel} · {summary.totalSizeLabel}
        </p>
      </div>
    </div>
  );
}
