"use client";

import { useSyncExternalStore } from "react";
import { isMobileClient, supportsOfflineDownloads } from "@/lib/pwa";

function subscribe() {
  return () => {};
}

/** Client-only mobile phone/tablet check; false during SSR. */
export function useMobileClient(): boolean {
  return useSyncExternalStore(subscribe, () => isMobileClient(), () => false);
}

/** Client-only check for the in-app offline library. iPhone uses direct downloads. */
export function useOfflineDownloadsSupported(): boolean {
  return useSyncExternalStore(subscribe, () => supportsOfflineDownloads(), () => false);
}
