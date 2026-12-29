import type { StreamQuality } from "@/lib/api";
import {
  isOnlineSubtitleSource,
  pickTranscodeQualityForPlayback,
} from "@media-app/shared";
import { languageCodeFor } from "@/lib/language-codes";

export { isOnlineSubtitleSource };
export { qualityLabel } from "@media-app/shared";

export interface SubtitleTrack {
  id: number;
  language: string;
  label?: string | null;
  source?: "external" | "embedded" | "opensubtitles" | "wyzie";
  codec?: string | null;
  kind?: "text" | "bitmap";
  styled?: boolean;
  streamIndex?: number | null;
}

export const QUALITY_FALLBACK_ORDER: StreamQuality[] = [
  "original",
  "2160p",
  "1080p",
  "720p",
  "480p",
];

export function formatSubtitleLabel(sub: SubtitleTrack): string {
  const sourceLabel = isOnlineSubtitleSource(sub.source)
    ? "Online"
    : sub.source === "embedded"
      ? "Embedded"
      : "File";
  const detail = sub.label ? sub.label.slice(0, 48) : sourceLabel;
  return `${sub.language} · ${detail}`;
}

export function subtitleTrackCode(sub: SubtitleTrack): string {
  const normalized = sub.language.trim().toLowerCase();
  return languageCodeFor(normalized) ??
    (normalized.replace(/[^a-z0-9]/g, "").slice(0, 2).toUpperCase() || "CC");
}

export function subtitleTrackTitle(sub: SubtitleTrack): string {
  return sub.language.trim() || "Subtitle";
}

export function subtitleTrackDetail(sub: SubtitleTrack): string {
  const base = sub.label?.trim()
    ? sub.label.trim().slice(0, 48)
    : isOnlineSubtitleSource(sub.source)
      ? "Online"
      : sub.source === "embedded"
        ? "Embedded"
        : "File";
  const format = sub.kind === "bitmap"
    ? "Bitmap"
    : sub.styled
      ? "Styled"
      : null;
  return format ? `${base} · ${format}` : base;
}

/** Ordinal of an embedded bitmap subtitle among the native text tracks. */
export function embeddedBitmapSubtitleOrdinal(
  trackId: number | null | undefined,
  subtitles: SubtitleTrack[],
): number | null {
  if (trackId == null) return null;
  const selected = subtitles.find((track) => track.id === trackId);
  if (
    selected?.source !== "embedded" ||
    selected.kind !== "bitmap" ||
    !Number.isInteger(selected.streamIndex)
  ) {
    return null;
  }
  const embeddedBitmaps = subtitles
    .filter(
      (track) =>
        track.source === "embedded" &&
        track.kind === "bitmap" &&
        Number.isInteger(track.streamIndex),
    )
    .sort((left, right) => Number(left.streamIndex) - Number(right.streamIndex));
  const ordinal = embeddedBitmaps.findIndex((track) => track.id === trackId);
  return ordinal >= 0 ? ordinal : null;
}

/** Choose native bitmap decoding for supported embedded tracks, otherwise burn-in. */
export function resolveBitmapSubtitleRoute(
  trackId: number | null | undefined,
  subtitles: SubtitleTrack[],
  nativeEmbeddedSupported: boolean,
): { embeddedOrdinal: number | null; burnSubtitleId: number | null } {
  const selected = trackId == null
    ? null
    : subtitles.find((track) => track.id === trackId) ?? null;
  if (selected?.kind !== "bitmap") {
    return { embeddedOrdinal: null, burnSubtitleId: null };
  }
  const embeddedOrdinal = nativeEmbeddedSupported
    ? embeddedBitmapSubtitleOrdinal(trackId, subtitles)
    : null;
  return embeddedOrdinal != null
    ? { embeddedOrdinal, burnSubtitleId: null }
    : { embeddedOrdinal: null, burnSubtitleId: selected.id };
}

export function nextFallbackQuality(
  current: StreamQuality,
  available: StreamQuality[],
): StreamQuality | null {
  const start = QUALITY_FALLBACK_ORDER.indexOf(current);
  if (start === -1) return null;

  for (let i = start + 1; i < QUALITY_FALLBACK_ORDER.length; i++) {
    const candidate = QUALITY_FALLBACK_ORDER[i];
    if (available.includes(candidate)) return candidate;
  }

  return null;
}

/** Pick the next quality tier after a playback failure. */
export function resolveFallbackQuality(
  current: StreamQuality,
  available: StreamQuality[],
  activeHlsQuality?: StreamQuality | "remux" | null,
  sourceHeight?: number | null,
  sourceWidth?: number | null,
): StreamQuality | null {
  // Remux failed on Original — step to a source-matched transcode tier, not menu order.
  if (current === "original" && activeHlsQuality === "remux") {
    const transcode = pickTranscodeQualityForPlayback(
      available,
      sourceHeight,
      sourceWidth,
    );
    if (available.includes(transcode)) return transcode;
  }

  let next = nextFallbackQuality(current, available);
  if (
    current === "original" &&
    next === "2160p" &&
    activeHlsQuality === "2160p"
  ) {
    next = nextFallbackQuality("2160p", available);
  }
  return next;
}

/** Watch chrome fades after this much idle time while playing. Desktop and TV. */
export const WATCH_CONTROLS_IDLE_MS = 3_000;

export function watchMenuOpen(state: {
  audioMenuOpen?: boolean;
  subtitleMenuOpen?: boolean;
  qualityMenuOpen?: boolean;
  volumeMenuOpen?: boolean;
  detailsOpen?: boolean;
  subtitleAppearanceOpen?: boolean;
  subtitleSearchOpen?: boolean;
}): boolean {
  return Boolean(
    state.audioMenuOpen ||
      state.subtitleMenuOpen ||
      state.qualityMenuOpen ||
      state.volumeMenuOpen ||
      state.detailsOpen ||
      state.subtitleAppearanceOpen ||
      state.subtitleSearchOpen,
  );
}

/** Schedule a timed hide only while playing with no submenu open. */
export function shouldScheduleWatchChromeHide(state: {
  autoHideRequested: boolean;
  playing: boolean;
  panelOpen: boolean;
}): boolean {
  return state.autoHideRequested && state.playing && !state.panelOpen;
}
