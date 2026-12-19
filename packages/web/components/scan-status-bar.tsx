"use client";

import { usePathname } from "next/navigation";
import { useScanStatus } from "@/components/scan-status-provider";
import { ScanProgressBanner } from "@/components/scan-progress";
import { isNavActive } from "@/lib/nav-utils";

export function ScanStatusBar() {
  const pathname = usePathname();
  const { activeScan } = useScanStatus();
  const onWatch = pathname.startsWith("/watch");
  const onSettings = isNavActive(pathname, "/settings");
  const onHome = pathname === "/";
  const showScan = Boolean(activeScan) && !onHome && !onSettings && !onWatch;

  if (!showScan) return null;

  return (
    <div className="bg-background/95 px-4 py-2 sm:px-6">
      <div className="mx-auto max-w-7xl">
        {activeScan ? <ScanProgressBanner scan={activeScan} /> : null}
      </div>
    </div>
  );
}
