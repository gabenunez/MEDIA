import { api } from "@/lib/api";
import { getSourceResolutionTier } from "@media-app/shared";
import { hasAndroidUhdDisplay } from "@/lib/android-bridge";
import { isTv4KClient, isTvClient } from "@/lib/tv-mode-detect";

/** List/grid poster quality — keep on Next's default allowlist for preload cache hits. */
export const TV_LIST_IMAGE_QUALITY = 75;
/** Hero / detail imagery — must stay on Next's `images.qualities` allowlist. */
export const TV_HERO_IMAGE_QUALITY = 80;

/** At roughly 2560 device pixels wide, use the original for large hero artwork. */
export const TV_UHD_HERO_MEDIA = [
  "(min-width: 2560px)",
  "(min-width: 1700px) and (min-resolution: 1.5dppx)",
  "(min-width: 1280px) and (min-resolution: 2dppx)",
  "(min-width: 850px) and (min-resolution: 3dppx)",
].join(", ");

/** True when SD source is upscaled on a 4K TV WebView (not native ExoPlayer). */
export function needsTvSdUpscaleSoftening(
  sourceHeight?: number | null,
  sourceWidth?: number | null,
): boolean {
  if (!isTvClient() || !isTv4KClient()) return false;
  return getSourceResolutionTier(sourceHeight, sourceWidth) === 480;
}

/** Physical long edge where web artwork switches to the HD cache tier. */
export const WEB_HD_ARTWORK_MIN_EDGE = 3200;

/** Detect 4K and high-density web displays that need the larger cache tier. */
export function shouldUseWebHdArtworkForDisplay(
  screenMax: number,
  viewportMax: number,
  dpr: number,
): boolean {
  const density = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.max(screenMax, viewportMax) * density >= WEB_HD_ARTWORK_MIN_EDGE;
}

export function shouldUseWebHdArtwork(): boolean {
  if (typeof window === "undefined" || isTvClient()) return false;
  const dpr = window.devicePixelRatio || 1;
  const screenMax = Math.max(window.screen?.width ?? 0, window.screen?.height ?? 0);
  const viewportMax = Math.max(window.innerWidth || 0, window.innerHeight || 0);
  return shouldUseWebHdArtworkForDisplay(screenMax, viewportMax, dpr);
}

/** Native Android TV surfaces can expose a 1080p WebView on a 4K panel. */
export function shouldUseTvUhdArtwork(): boolean {
  return hasAndroidUhdDisplay() || isTv4KClient();
}

/** Poster cards should use the larger cache tier on every 4K surface. */
export function shouldUseHighResolutionArtwork(): boolean {
  return shouldUseTvUhdArtwork() || shouldUseWebHdArtwork();
}

/**
 * Resolve artwork for web and TV.
 * Callers opt into HD with `{ hd: true }`; `"original"` requests the source file.
 */
export function tvImageUrl(
  path?: string | null,
  options?: { hd?: boolean | "original" },
): string | null {
  if (!path) return null;
  const hd = options?.hd === "original" ? "original" : Boolean(options?.hd);
  return api.imageUrl(path, { hd });
}
