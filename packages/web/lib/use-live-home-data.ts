"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { peekApiCache, seedApiCache } from "@/lib/api-cache";
import { PROFILE_SWITCHED_EVENT } from "@/lib/profile-events";
import {
  applyPendingHomeProgress,
  hasPendingHomeProgress,
} from "@/lib/home-progress";
import { useScanStatus } from "@/components/scan-status-provider";
import {
  invalidateClientCatalogCache,
  libraryCountsSignature,
} from "@/lib/catalog-cache";
import type { HomeData } from "@/lib/server-api";

const HOME_CLIENT_TTL_MS = 30_000;

/** First paint uses the client cache so returning home does not flash skeletons. */
export function initialHomeData(seed: HomeData | null): HomeData | null {
  return applyPendingHomeProgress(
    peekApiCache<HomeData>("home", { allowStale: true }) ?? seed ?? null,
  );
}

export function useLiveHomeData(initialData: HomeData | null) {
  const { status, activeScan, isScanning, refresh: refreshStatus } = useScanStatus();
  const initial = useRef<HomeData | null>(initialHomeData(initialData));
  const [data, setData] = useState<HomeData | null>(() => initial.current);
  const [loaded, setLoaded] = useState(() => initial.current != null);
  const previousCatalog = useRef<{ counts: string; isScanning: boolean } | null>(null);
  const latestRefresh = useRef(0);

  const refresh = useCallback(async (options?: { force?: boolean }) => {
    const request = ++latestRefresh.current;
    try {
      const next = await api.getHome(options);
      if (request === latestRefresh.current) setData(next);
    } catch (err) {
      if (request === latestRefresh.current) console.warn("Failed to load home data", err);
    } finally {
      if (request === latestRefresh.current) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    // Keep the first server payload as a seed. Live data is refreshed in place
    // through the API, including when a write has blocked seeding.
    if (initial.current) {
      seedApiCache(
        "home",
        initial.current,
        hasPendingHomeProgress() ? 0 : HOME_CLIENT_TTL_MS,
      );
    }
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [refresh]);

  useEffect(() => {
    const onProfileSwitched = () => {
      latestRefresh.current += 1;
      setData(null);
      setLoaded(false);
      void refresh();
    };
    window.addEventListener(PROFILE_SWITCHED_EVENT, onProfileSwitched);
    return () => window.removeEventListener(PROFILE_SWITCHED_EVENT, onProfileSwitched);
  }, [refresh]);

  useEffect(() => {
    if (!status) return;
    const counts = libraryCountsSignature(status.libraries);
    const previous = previousCatalog.current;
    previousCatalog.current = { counts, isScanning };
    // The first poll can disagree with a cached server render, including when
    // the last library was removed from another page.
    const catalogChanged = previous
      ? previous.isScanning || previous.counts !== counts
      : data != null && libraryCountsSignature(data.libraries) !== counts;
    // A scan can finish and change the counts in the same poll. Refresh once,
    // including after scans that added episodes without adding a new title.
    if (!isScanning && catalogChanged) {
      invalidateClientCatalogCache();
      void refresh();
    }
  }, [status, isScanning, data, refresh]);

  useEffect(() => {
    const onVisible = () => {
      // Only refetch on tab focus if the home entry is actually stale; a fresh
      // cache entry means we painted it moments ago and a network hit is wasted.
      if (document.visibilityState !== "visible") return;
      if (peekApiCache<HomeData>("home")) return;
      void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const refreshAfterLibraryChange = useCallback(async () => {
    invalidateClientCatalogCache();
    await Promise.all([refresh(), refreshStatus()]);
  }, [refresh, refreshStatus]);

  return { data, loaded, status, activeScan, isScanning, refreshAfterLibraryChange };
}
