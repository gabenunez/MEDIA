"use client";

import { Suspense, useEffect } from "react";
import { WatchClient } from "./client";
import { reloadForFreshAssets } from "@/lib/stale-chunk-recovery";
import { WatchLoadingSkeleton } from "@/lib/route-loading";

const WATCH_LOAD_TIMEOUT_MS = 12_000;

function WatchRouteLoading() {
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      reloadForFreshAssets("watch-route-load-timeout");
    }, WATCH_LOAD_TIMEOUT_MS);

    return () => window.clearTimeout(timeout);
  }, []);

  return <WatchLoadingSkeleton />;
}

export function WatchPageClient() {
  return (
    <Suspense fallback={<WatchRouteLoading />}>
      <WatchClient />
    </Suspense>
  );
}
