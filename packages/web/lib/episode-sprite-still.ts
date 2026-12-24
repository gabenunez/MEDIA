import type { SeekThumbnailCue } from "./use-seek-thumbnails";

const SPRITE_FRAME_WIDTH = 160;
const SPRITE_FRAME_HEIGHT = 90;
const SPRITE_COLUMNS = 10;
const SPRITE_INTERVAL_SECONDS = 15;
const SPRITE_MAX_FRAMES = 240;

export interface EpisodeSpriteStyle {
  backgroundImage: string;
  backgroundPosition: string;
  backgroundSize: string;
}

export interface EpisodeSpriteFrame {
  src: string;
  columns: number;
  rows: number;
  column: number;
  row: number;
}

function hashEpisodeId(episodeId: number): number {
  let hash = (episodeId ^ 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}

function selectFrameIndex(frameCount: number, episodeId: number): number {
  const useInteriorFrames = frameCount >= 8;
  const firstIndex = useInteriorFrames ? Math.floor(frameCount * 0.12) : 0;
  const endIndex = useInteriorFrames ? Math.ceil(frameCount * 0.88) : frameCount;
  const count = Math.max(1, endIndex - firstIndex);
  return firstIndex + (hashEpisodeId(episodeId) % count);
}

function frameCountForDuration(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const durationSec = durationMs / 1000;
  const naiveCount = Math.ceil(durationSec / SPRITE_INTERVAL_SECONDS);
  const intervalSec = naiveCount <= SPRITE_MAX_FRAMES
    ? SPRITE_INTERVAL_SECONDS
    : Math.ceil(durationSec / SPRITE_MAX_FRAMES);
  return Math.max(1, Math.ceil(durationSec / intervalSec));
}

/**
 * Build the exact sprite cell from episode duration alone. Thumbnail generation
 * uses the same fixed grid contract, so the media page can start loading the
 * final frame before the VTT cue file has been fetched.
 */
export function buildEpisodeSpriteFrameForDuration(
  spriteUrl: string,
  durationMs: number | null | undefined,
  episodeId: number,
): EpisodeSpriteFrame | null {
  if (!spriteUrl || durationMs == null) return null;
  const frameCount = frameCountForDuration(durationMs);
  if (!frameCount) return null;
  const columns = Math.min(frameCount, SPRITE_COLUMNS);
  const rows = Math.ceil(frameCount / columns);
  const frameIndex = selectFrameIndex(frameCount, episodeId);
  return {
    src: spriteUrl,
    columns,
    rows,
    column: frameIndex % columns,
    row: Math.floor(frameIndex / columns),
  };
}

export function buildEpisodeSpriteFrame(
  spriteUrl: string,
  cues: readonly SeekThumbnailCue[],
  episodeId: number,
): EpisodeSpriteFrame | null {
  if (!cues.length || !spriteUrl) return null;
  const cue = cues[selectFrameIndex(cues.length, episodeId)] ?? cues[0];

  let spriteWidth = cue.width;
  let spriteHeight = cue.height;
  for (const item of cues) {
    spriteWidth = Math.max(spriteWidth, item.x + item.width);
    spriteHeight = Math.max(spriteHeight, item.y + item.height);
  }
  if (!cue.width || !cue.height || !spriteWidth || !spriteHeight) return null;

  return {
    src: spriteUrl,
    columns: Math.max(1, Math.round(spriteWidth / cue.width)),
    rows: Math.max(1, Math.round(spriteHeight / cue.height)),
    column: Math.max(0, Math.round(cue.x / cue.width)),
    row: Math.max(0, Math.round(cue.y / cue.height)),
  };
}

/**
 * Pick one stable frame from an episode's timeline sprite for use as fallback
 * artwork. The middle 76% avoids relying on dark opening frames or credits,
 * and the episode ID chooses a repeatable, varied cell without extra storage.
 */
export function buildEpisodeSpriteStyle(
  spriteUrl: string,
  cues: readonly SeekThumbnailCue[],
  episodeId: number,
): EpisodeSpriteStyle | null {
  const frame = buildEpisodeSpriteFrame(spriteUrl, cues, episodeId);
  if (!frame) return null;
  const xRange = (frame.columns - 1) * SPRITE_FRAME_WIDTH;
  const yRange = (frame.rows - 1) * SPRITE_FRAME_HEIGHT;
  // CSS background-position percentages are multiplied by the travel range
  // (container minus image), so positive percentages shift the oversized
  // sprite left/up to the selected cell.
  const positionX = xRange > 0 ? (frame.column / (frame.columns - 1)) * 100 : 0;
  const positionY = yRange > 0 ? (frame.row / (frame.rows - 1)) * 100 : 0;

  return {
    backgroundImage: `url("${spriteUrl}")`,
    backgroundPosition: `${positionX.toFixed(4)}% ${positionY.toFixed(4)}%`,
    backgroundSize: `${(frame.columns * 100).toFixed(4)}% ${(frame.rows * 100).toFixed(4)}%`,
  };
}
