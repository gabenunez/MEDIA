import type { HlsQuality } from "@media-app/shared";

export function createStreamSessionId(
  type: "movie" | "episode",
  fileId: number,
  quality: HlsQuality,
  startSeconds = 0,
  audioTrackIndex: number | null = null,
): string {
  const start = Math.max(0, Math.floor(startSeconds));
  const audio = audioTrackIndex != null && Number.isFinite(audioTrackIndex)
    ? `-audio${Math.max(0, Math.floor(audioTrackIndex))}`
    : "";
  return `${type}-${fileId}-${quality}-${start}${audio}`;
}

export function createStreamSessionPrefix(
  type: "movie" | "episode",
  fileId: number,
  quality: HlsQuality,
): string {
  return `${type}-${fileId}-${quality}-`;
}

export function createStreamFilePrefix(
  type: "movie" | "episode",
  fileId: number,
): string {
  return `${type}-${fileId}-`;
}
