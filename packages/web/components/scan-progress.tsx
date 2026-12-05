"use client";

import { Loader2 } from "lucide-react";
import type { ActiveLibraryScan } from "@media-app/shared";

export function ScanProgressBanner({
  scan,
  className = "",
  showLibraryName = true,
}: {
  scan: ActiveLibraryScan;
  className?: string;
  showLibraryName?: boolean;
}) {
  const progress = Math.min(100, Math.max(0, scan.progress));
  const message = scan.message ?? "Working…";

  return (
    <div
      className={`overflow-hidden rounded-md border border-primary/35 bg-primary/10 ${className}`}
      role="status"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <Loader2 className="h-5 w-5 shrink-0 text-primary motion-safe:animate-spin" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {showLibraryName && <p className="truncate font-medium">Scanning {scan.libraryName}</p>}
          <p className="text-sm">{message} ({progress}%)</p>
          {scan.detail && <p className="mt-1 text-xs text-muted-foreground">{scan.detail}</p>}
        </div>
      </div>
      <div className="h-1 bg-primary/15" aria-hidden="true">
        <div
          className="h-full bg-primary motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}
