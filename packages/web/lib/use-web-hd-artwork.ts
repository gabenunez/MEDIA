"use client";

import { useSyncExternalStore } from "react";
import { shouldUseTvUhdArtwork, shouldUseWebHdArtwork } from "@/lib/tv-image";

function subscribe(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

/** Hydration-safe detection for 4K and high-density web displays. */
export function useWebHdArtwork(): boolean {
  return useSyncExternalStore(subscribe, shouldUseWebHdArtwork, () => false);
}

/** Reactive 4K selection shared by web displays and native TV surfaces. */
export function useHighResolutionArtwork(): boolean {
  const webHd = useWebHdArtwork();
  return webHd || shouldUseTvUhdArtwork();
}
