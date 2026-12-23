import type { SeekThumbnailCue } from "./use-seek-thumbnails";

export interface EpisodeSpriteStyle {
  backgroundImage: string;
  backgroundPosition: string;
  backgroundSize: string;
}

function hashEpisodeId(episodeId: number): number {
  let hash = (episodeId ^ 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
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
  if (!cues.length || !spriteUrl) return null;

  const useInteriorFrames = cues.length >= 8;
  const firstIndex = useInteriorFrames ? Math.floor(cues.length * 0.12) : 0;
  const endIndex = useInteriorFrames ? Math.ceil(cues.length * 0.88) : cues.length;
  const count = Math.max(1, endIndex - firstIndex);
  const cue = cues[firstIndex + (hashEpisodeId(episodeId) % count)] ?? cues[0];

  let spriteWidth = cue.width;
  let spriteHeight = cue.height;
  for (const item of cues) {
    spriteWidth = Math.max(spriteWidth, item.x + item.width);
    spriteHeight = Math.max(spriteHeight, item.y + item.height);
  }
  if (!cue.width || !cue.height || !spriteWidth || !spriteHeight) return null;

  const xRange = spriteWidth - cue.width;
  const yRange = spriteHeight - cue.height;
  // CSS background-position percentages are multiplied by the travel range
  // (container minus image), so positive percentages shift the oversized
  // sprite left/up to the selected cell.
  const positionX = xRange > 0 ? (cue.x / xRange) * 100 : 0;
  const positionY = yRange > 0 ? (cue.y / yRange) * 100 : 0;

  return {
    backgroundImage: `url("${spriteUrl}")`,
    backgroundPosition: `${positionX.toFixed(4)}% ${positionY.toFixed(4)}%`,
    backgroundSize: `${((spriteWidth / cue.width) * 100).toFixed(4)}% ${((spriteHeight / cue.height) * 100).toFixed(4)}%`,
  };
}
