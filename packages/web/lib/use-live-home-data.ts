"use client";

import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { api } from "@/lib/api";
import { peekApiCache, seedApiCache } from "@/lib/api-cache";
import { PROFILE_SWITCHED_EVENT } from "@/lib/profile-events";
import {
  applyPendingHomeProgress,
  hasPendingHomeProgress,
} from "@/lib/home-progress";
import { useScanStatus } from "@/components/scan-status-provider";
import {
  HOME_CLIENT_CACHE_TTL_MS,
  invalidateClientCatalogCache,
  libraryCountsSignature,
} from "@/lib/catalog-cache";
import type { HomeData } from "@/lib/server-api";

function sameJsonValue(left: unknown, right: unknown): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/** Avoid repainting Home when a background refresh returns the same catalog. */
function sameHomeData(previous: HomeData | null, next: HomeData): boolean {
  if (!previous) return false;
  return (
    previous.profileId === next.profileId &&
    previous.tmdbConfigured === next.tmdbConfigured &&
    previous.tvShelfPriority === next.tvShelfPriority &&
    previous.spotlightLogoPath === next.spotlightLogoPath &&
    previous.spotlightLogoDataUrl === next.spotlightLogoDataUrl &&
    previous.spotlightLogoSize?.width === next.spotlightLogoSize?.width &&
    previous.spotlightLogoSize?.height === next.spotlightLogoSize?.height &&
    previous.nextEpisodeLogoPath === next.nextEpisodeLogoPath &&
    previous.nextEpisodeLogoDataUrl === next.nextEpisodeLogoDataUrl &&
    previous.nextEpisodeLogoSize?.width === next.nextEpisodeLogoSize?.width &&
    previous.nextEpisodeLogoSize?.height === next.nextEpisodeLogoSize?.height &&
    sameJsonValue(previous.recentPlay, next.recentPlay) &&
    sameJsonValue(previous.continueWatching, next.continueWatching) &&
    sameJsonValue(previous.recentlyAdded, next.recentlyAdded) &&
    sameJsonValue(previous.favorites, next.favorites) &&
    sameJsonValue(previous.libraries, next.libraries) &&
    sameJsonValue(previous.decks, next.decks)
  );
}

/** Never paint a server seed produced for a different profile. */
export function usableHomeSeed(
  seed: HomeData | null,
  currentProfileId?: number | null,
): HomeData | null {
  if (!seed) return null;
  if (currentProfileId == null) return seed;
  return seed.profileId === currentProfileId ? seed : null;
}

/** First paint uses fresh cache or the server seed so returning Home stays steady. */
export function initialHomeData(seed: HomeData | null): HomeData | null {
  const fresh = peekApiCache<HomeData>("home");
  const stale = fresh ?? peekApiCache<HomeData>("home", { allowStale: true });
  return applyPendingHomeProgress(fresh ?? seed ?? stale ?? null);
}

function isEmptyHomeSeed(data: HomeData | null): boolean {
  if (!data) return true;
  return (
    data.continueWatching.length === 0 &&
    data.recentlyAdded.length === 0 &&
    data.favorites.length === 0 &&
    data.libraries.every((library) => (library.itemCount ?? 0) === 0) &&
    data.decks.length === 0
  );
}

export function useLiveHomeData(initialData: HomeData | null) {
  const {
    status,
    activeScan,
    isScanning,
    catalogRevision = 0,
    refresh: refreshStatus,
  } = useScanStatus();
  const initial = useRef<HomeData | null>(initialHomeData(initialData));
  const [data, setData] = useState<HomeData | null>(() => initial.current);
  const [loaded, setLoaded] = useState(() => initial.current != null);
  const [settled, setSettled] = useState(() => !isEmptyHomeSeed(initial.current));
  const checkedInitialCatalog = useRef(false);
  const seenCatalogRevision = useRef(catalogRevision);
  const latestRefresh = useRef(0);

  const refresh = useCallback(async (options?: { force?: boolean }) => {
    const request = ++latestRefresh.current;
    try {
      const next = await api.getHome(options);
      if (request === latestRefresh.current) {
        startTransition(() => {
          setData((previous) => sameHomeData(previous, next) ? previous : next);
          setSettled(true);
        });
      }
    } catch (err) {
      if (request === latestRefresh.current) console.warn("Failed to load home data", err);
    } finally {
      if (request === latestRefresh.current) setLoaded(true);
    }
  }, []);

  useLayoutEffect(() => {
    // Keep the server payload as a seed. Live data starts refreshing before
    // the first browser paint when the client cache is already stale.
    if (initial.current) {
      seedApiCache(
        "home",
        initial.current,
        hasPendingHomeProgress() ? 0 : HOME_CLIENT_CACHE_TTL_MS,
      );
    }
    void refresh(initial.current && isEmptyHomeSeed(initial.current) ? { force: true } : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [refresh]);

  useEffect(() => {
    const onProfileSwitched = () => {
      latestRefresh.current += 1;
      checkedInitialCatalog.current = false;
      setData(null);
      setLoaded(false);
      setSettled(false);
      void refresh();
    };
    window.addEventListener(PROFILE_SWITCHED_EVENT, onProfileSwitched);
    return () => window.removeEventListener(PROFILE_SWITCHED_EVENT, onProfileSwitched);
  }, [refresh]);

  useEffect(() => {
    if (seenCatalogRevision.current === catalogRevision) return;
    seenCatalogRevision.current = catalogRevision;
    checkedInitialCatalog.current = true;
    // ScanStatusProvider invalidated the shared catalog caches before bumping
    // the revision. Refresh Home once instead of invalidating it again here.
    void refresh();
  }, [catalogRevision, refresh]);

  useEffect(() => {
    if (!status || isScanning || checkedInitialCatalog.current) return;
    checkedInitialCatalog.current = true;
    // The first status poll can disagree with a cached server render, including
    // when the last library was removed from another page.
    if (
      data != null &&
      libraryCountsSignature(data.libraries) !== libraryCountsSignature(status.libraries)
    ) {
      invalidateClientCatalogCache();
      void refresh();
    }
  }, [data, isScanning, refresh, status]);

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

  return { data, loaded, settled, status, activeScan, isScanning, refreshAfterLibraryChange };
}
