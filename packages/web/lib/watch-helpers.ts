import type { StreamQuality } from "@/lib/api";
import {
  isOnlineSubtitleSource,
  pickTranscodeQualityForPlayback,
  qualityLabel as sharedQualityLabel,
} from "@media-app/shared";

export { isOnlineSubtitleSource };

export interface SubtitleTrack {
  id: number;
  language: string;
  label?: string | null;
  source?: "external" | "embedded" | "opensubtitles" | "wyzie";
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

const SUBTITLE_LANGUAGE_CODES: Record<string, string> = {
  arabic: "AR", bengali: "BN", chinese: "ZH", czech: "CS", danish: "DA",
  dutch: "NL", english: "EN", finnish: "FI", french: "FR", german: "DE",
  greek: "EL", hebrew: "HE", hindi: "HI", hungarian: "HU", indonesian: "ID",
  italian: "IT", japanese: "JA", korean: "KO", malay: "MS", norwegian: "NO",
  polish: "PL", portuguese: "PT", russian: "RU", spanish: "ES", swedish: "SV",
  tamil: "TA", telugu: "TE", thai: "TH", turkish: "TR", ukrainian: "UK",
  vietnamese: "VI",
};

export function subtitleTrackCode(sub: SubtitleTrack): string {
  const normalized = sub.language.trim().toLowerCase();
  return SUBTITLE_LANGUAGE_CODES[normalized] ??
    (normalized.replace(/[^a-z0-9]/g, "").slice(0, 2).toUpperCase() || "CC");
}

export function subtitleTrackTitle(sub: SubtitleTrack): string {
  return sub.language.trim() || "Subtitle";
}

export function subtitleTrackDetail(sub: SubtitleTrack): string {
  if (sub.label?.trim()) return sub.label.trim().slice(0, 48);
  if (isOnlineSubtitleSource(sub.source)) return "Online";
  return sub.source === "embedded" ? "Embedded" : "File";
}

export function qualityLabel(
  quality: StreamQuality,
  sourceHeight?: number | null,
  sourceWidth?: number | null,
): string {
  return sharedQualityLabel(quality, sourceHeight, sourceWidth);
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
