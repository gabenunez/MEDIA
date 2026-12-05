"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type ServerStatus } from "@/lib/api";
import { scanPollDelayMs } from "@/lib/scan-poll";
import { isTvClient } from "@/lib/tv-mode-detect";

type ScanStatusContextValue = {
  status: ServerStatus | null;
  activeScan: NonNullable<ServerStatus["activeScan"]> | null;
  isScanning: boolean;
  refresh: () => Promise<ServerStatus | null>;
};

const ScanStatusContext = createContext<ScanStatusContextValue | null>(null);

export function ScanStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const latestRefresh = useRef(0);
  const activeScan =
    status?.activeScan?.status === "running" ? status.activeScan : null;
  const isScanning = Boolean(activeScan);

  const refresh = useCallback(async (): Promise<ServerStatus | null> => {
    const request = ++latestRefresh.current;
    try {
      const next = await api.getStatus();
      if (request === latestRefresh.current) setStatus(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (timeout) clearTimeout(timeout);
      const delayMs = scanPollDelayMs({
        scanning: isScanning,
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
  }, [isScanning, refresh]);

  return (
    <ScanStatusContext.Provider
      value={{
        status,
        activeScan,
        isScanning,
        refresh,
      }}
    >
      {children}
    </ScanStatusContext.Provider>
  );
}

export function useScanStatus() {
  const context = useContext(ScanStatusContext);
  if (!context) {
    throw new Error("useScanStatus must be used within ScanStatusProvider");
  }
  return context;
}
