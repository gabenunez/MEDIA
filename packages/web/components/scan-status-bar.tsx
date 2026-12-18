"use client";

import { usePathname } from "next/navigation";
import { useScanStatus } from "@/components/scan-status-provider";
import { ScanProgressBanner } from "@/components/scan-progress";
import { PendingDownloadsStatus } from "@/components/pending-downloads-status";
import { isNavActive } from "@/lib/nav-utils";

export function ScanStatusBar() {
  const pathname = usePathname();
  const { activeScan, pendingDownloads } = useScanStatus();
  const onWatch = pathname.startsWith("/watch");
  const onSettings = isNavActive(pathname, "/settings");
  const onHome = pathname === "/";
  const showScan = Boolean(activeScan) && !onHome && !onSettings && !onWatch;
  const showDownloads = pendingDownloads.length > 0 && !onSettings && !onWatch;

  if (!showScan && !showDownloads) return null;

  return (
    <div className="bg-background/95 px-4 py-2 sm:px-6">
      <div className="mx-auto max-w-7xl space-y-2">
        {showScan && activeScan ? <ScanProgressBanner scan={activeScan} /> : null}
        {showDownloads ? <PendingDownloadsStatus items={pendingDownloads} /> : null}
      </div>
    </div>
  );
}
