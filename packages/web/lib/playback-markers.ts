import type { PlaybackMarker } from "@media-app/shared";

export function activePlaybackMarker(
  markers: readonly PlaybackMarker[],
  absoluteSeconds: number,
): PlaybackMarker | null {
  const positionMs = absoluteSeconds * 1000;
  for (const marker of markers) {
    if (positionMs >= marker.startMs && positionMs < marker.endMs) return marker;
  }
  return null;
}

export const SKIP_INTRO_FADE_PROGRESS = 0.25;

/** Fade late intro prompts once 25% of the title has played. */
export function shouldFadeSkipIntroPrompt(
  marker: PlaybackMarker | null | undefined,
  positionSeconds: number,
  durationSeconds: number,
): boolean {
  return marker?.kind === "intro" &&
    durationSeconds > 0 &&
    positionSeconds >= durationSeconds * SKIP_INTRO_FADE_PROGRESS;
}

export function playbackMarkerSkipTargetSeconds(
  marker: PlaybackMarker,
  durationSeconds: number,
): number {
  const target = marker.skipToMs / 1000;
  if (!(durationSeconds > 0)) return Math.max(0, target);
  if (marker.skipToMs >= marker.endMs && marker.skipToMs >= durationSeconds * 1000 - 500) {
    return Math.max(0, durationSeconds - 0.15);
  }
  return Math.max(0, Math.min(durationSeconds, target));
}

export function playbackMarkerSpanPercent(
  marker: PlaybackMarker,
  durationMs: number,
): { left: number; width: number } | null {
  if (!(durationMs > 0)) return null;
  const start = Math.max(0, Math.min(durationMs, marker.startMs));
  const end = Math.max(start, Math.min(durationMs, marker.endMs));
  if (end <= start) return null;
  return {
    left: (start / durationMs) * 100,
    width: ((end - start) / durationMs) * 100,
  };
}

export function creditsCountdownStartSeconds(
  marker: PlaybackMarker | null | undefined,
  durationMs: number | null | undefined,
): number | null {
  if (!marker || marker.kind !== "credits" || !(durationMs && durationMs > 0)) return null;
  // A post-credits scene should stay protected. The normal final countdown
  // still handles the end of that scene.
  if (marker.skipToMs < durationMs - 5_000) return null;
  return marker.startMs / 1000;
}
