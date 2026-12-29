"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type ServerStatus } from "@/lib/api";
import type { PendingDownload } from "@media-app/shared";
import {
  catalogNeedsRefresh,
  invalidateClientCatalogCache,
  libraryCountsSignature,
  type CatalogStatusSnapshot,
} from "@/lib/catalog-cache";
import { PROFILE_SWITCHED_EVENT } from "@/lib/profile-events";
import { scanPollDelayMs } from "@/lib/scan-poll";
import { isTvClient } from "@/lib/tv-mode-detect";

type ScanStatusContextValue = {
  status: ServerStatus | null;
  activeScan: NonNullable<ServerStatus["activeScan"]> | null;
  pendingDownloads: PendingDownload[];
  isScanning: boolean;
  /** Increments whenever a scan finishes or library counts change. */
  catalogRevision: number;
  refresh: () => Promise<ServerStatus | null>;
};

const EMPTY_PENDING_DOWNLOADS: PendingDownload[] = [];
const ScanStatusContext = createContext<ScanStatusContextValue | null>(null);

function sameServerStatus(previous: ServerStatus | null, next: ServerStatus): boolean {
  return previous === next || JSON.stringify(previous) === JSON.stringify(next);
}

export function ScanStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const latestRefresh = useRef(0);
  const previousCatalog = useRef<CatalogStatusSnapshot | null>(null);
  const activeScan =
    status?.activeScan?.status === "running" ? status.activeScan : null;
  const pendingDownloads = status?.pendingDownloads ?? EMPTY_PENDING_DOWNLOADS;
  const isScanning = Boolean(activeScan);
  const hasPendingDownloads = pendingDownloads.length > 0;

  const refresh = useCallback(async (): Promise<ServerStatus | null> => {
    const request = ++latestRefresh.current;
    try {
      const next = await api.getStatus();
      if (request === latestRefresh.current) {
        setStatus((previous) => sameServerStatus(previous, next) ? previous : next);
      }
      return next;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const onProfileSwitched = () => {
      latestRefresh.current += 1;
      previousCatalog.current = null;
      setStatus(null);
      void refresh();
    };
    window.addEventListener(PROFILE_SWITCHED_EVENT, onProfileSwitched);
    return () => window.removeEventListener(PROFILE_SWITCHED_EVENT, onProfileSwitched);
  }, [refresh]);

  useEffect(() => {
    if (!status) return;
    const next = {
      counts: libraryCountsSignature(status.libraries ?? []),
      isScanning,
    };
    if (catalogNeedsRefresh(previousCatalog.current, next)) {
      invalidateClientCatalogCache();
      setCatalogRevision((revision) => revision + 1);
    }
    previousCatalog.current = next;
  }, [isScanning, status]);

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (timeout) clearTimeout(timeout);
      const delayMs = scanPollDelayMs({
        scanning: isScanning,
        downloading: hasPendingDownloads,
        tv: isTvClient(),
        hidden: document.visibilityState === "hidden",
      });
      if (delayMs == null) return;
      timeout = setTimeout(() => {
        void poll();
      }, delayMs);
    };

    const poll = async () => {
      await refresh();
      if (!cancelled) schedule();
    };

    const onVisibility = () => {
      if (timeout) clearTimeout(timeout);
      if (document.visibilityState === "visible") {
        void poll();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [hasPendingDownloads, isScanning, refresh]);

  const value = useMemo<ScanStatusContextValue>(() => ({
    status,
    activeScan,
    pendingDownloads,
    isScanning,
    catalogRevision,
    refresh,
  }), [activeScan, catalogRevision, isScanning, pendingDownloads, refresh, status]);

  return (
    <ScanStatusContext.Provider value={value}>
      {children}
    </ScanStatusContext.Provider>
  );
}

export function useOptionalScanStatus() {
  return useContext(ScanStatusContext);
}

export function useScanStatus() {
  const context = useOptionalScanStatus();
  if (!context) {
    throw new Error("useScanStatus must be used within ScanStatusProvider");
  }
  return context;
}
