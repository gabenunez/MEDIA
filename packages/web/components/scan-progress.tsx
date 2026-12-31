"use client";

import { ActivityStatusNotice } from "@/components/activity-status-notice";
import { scanStatusLabel } from "@/lib/scan-activity";
import { cn } from "@/lib/utils";
import type { ActiveLibraryScan } from "@media-app/shared";

export function ScanProgressBanner({
  scan,
  className = "",
  showLibraryName = true,
  variant = "web",
}: {
  scan: ActiveLibraryScan;
  className?: string;
  showLibraryName?: boolean;
  variant?: "web" | "tv" | "inline";
}) {
  const progress = Math.min(100, Math.max(0, scan.progress));
  const message = scan.message ?? "Working…";
  const title = showLibraryName ? scan.libraryName : message;
  const suffix = showLibraryName
    ? scan.message
      ? ` · ${message}`
      : scan.detail
        ? ` · ${scan.detail}`
        : undefined
    : scan.detail
      ? ` · ${scan.detail}`
      : undefined;
  const noticeClass = variant === "tv"
    ? "tv-scan-status"
    : variant === "inline"
      ? "tv-scan-status-inline"
      : undefined;

  return (
    <ActivityStatusNotice
      variant={variant}
      className={cn(noticeClass, className)}
      statusLabel={scanStatusLabel(scan)}
      title={title}
      titleSuffix={suffix}
      progress={progress}
    />
  );
}
