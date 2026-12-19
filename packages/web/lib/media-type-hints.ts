import { peekApiCache } from "@/lib/api-cache";

export type MediaLoadingType = "movie" | "tv";

const mediaTypeHints = new Map<number, MediaLoadingType>();

function asMediaType(value: unknown): MediaLoadingType | undefined {
  return value === "movie" || value === "tv" ? value : undefined;
}

/** Remember a title's type before its route starts loading. */
export function rememberMediaType(mediaId: number, type: unknown): void {
  const mediaType = asMediaType(type);
  if (!Number.isFinite(mediaId) || mediaId <= 0 || !mediaType) return;
  mediaTypeHints.set(mediaId, mediaType);
}

export function peekMediaType(mediaId: number | null | undefined): MediaLoadingType | undefined {
  if (mediaId == null || !Number.isFinite(mediaId) || mediaId <= 0) return undefined;
  const hinted = mediaTypeHints.get(mediaId);
  if (hinted) return hinted;
  const cached = peekApiCache<Record<string, unknown>>(`media:${mediaId}`, { allowStale: true });
  return asMediaType(cached?.type);
}
