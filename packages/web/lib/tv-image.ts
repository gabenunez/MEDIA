import { api } from "@/lib/api";
import { getSourceResolutionTier } from "@media-app/shared";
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

/**
 * Resolve artwork for TV.
 * List posters default to standard (non-HD) to keep browse snappy; pass `{ hd: true }`
 * for media heroes / watch posters.
 */
export function tvImageUrl(
  path?: string | null,
  options?: { hd?: boolean },
): string | null {
  if (!path) return null;
  const hd = Boolean(options?.hd) && isTvClient();
  return api.imageUrl(path, { hd });
}
