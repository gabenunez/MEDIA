import { describe, expect, it } from "vitest";
import { buildEpisodeSpriteStyle } from "./episode-sprite-still";
import type { SeekThumbnailCue } from "./use-seek-thumbnails";

function gridCues(count: number, columns = 10, width = 160, height = 90): SeekThumbnailCue[] {
  return Array.from({ length: count }, (_, index) => ({
    startMs: index * 15_000,
    endMs: (index + 1) * 15_000,
    x: (index % columns) * width,
    y: Math.floor(index / columns) * height,
    width,
    height,
  }));
}

describe("buildEpisodeSpriteStyle", () => {
  it("crops a complete middle frame from a multi-row timeline sprite", () => {
    const style = buildEpisodeSpriteStyle(
      "/media-app/api/stream/4588/thumbnails/sprite.webp?type=episode",
      gridCues(170),
      4588,
    );
    expect(style).not.toBeNull();
    expect(style?.backgroundImage).toContain("/api/stream/4588/thumbnails/sprite.webp");
    // 10 columns x 17 rows of 160x90 cells in a 1600x1530 sprite.
    expect(style?.backgroundSize).toBe("1000.0000% 1700.0000%");
    const position = style?.backgroundPosition.match(/^(-?[\d.]+)% (-?[\d.]+)%$/);
    expect(position).not.toBeNull();
    const [x, y] = [Number(position?.[1]), Number(position?.[2])];
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(100);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(100);
    // Positive percentages map to the exact selected sprite cell.
    expect(((x / 100) * (1600 - 160)) / 160).toBeCloseTo(
      Math.round(((x / 100) * (1600 - 160)) / 160),
      5,
    );
    expect(((y / 100) * (1530 - 90)) / 90).toBeCloseTo(
      Math.round(((y / 100) * (1530 - 90)) / 90),
      5,
    );
    // Interior frame: never the opening or final 12% of the timeline.
    expect(y).not.toBeCloseTo(100, 1);
  });

  it("is stable for one episode and varied between episodes", () => {
    const cues = gridCues(170);
    const first = buildEpisodeSpriteStyle("/sprite.webp", cues, 4588);
    expect(buildEpisodeSpriteStyle("/sprite.webp", cues, 4588)).toEqual(first);
    const positions = new Set(
      Array.from({ length: 10 }, (_, index) =>
        buildEpisodeSpriteStyle("/sprite.webp", cues, 4588 + index)?.backgroundPosition,
      ),
    );
    expect(positions.size).toBeGreaterThan(5);
  });

  it("handles a single-row sprite with a single available frame", () => {
    expect(
      buildEpisodeSpriteStyle("/sprite.webp", gridCues(1, 1), 1),
    ).toEqual({
      backgroundImage: 'url("/sprite.webp")',
      backgroundPosition: "0.0000% 0.0000%",
      backgroundSize: "100.0000% 100.0000%",
    });
  });

  it("returns null until sprite cues exist", () => {
    expect(buildEpisodeSpriteStyle("/sprite.webp", [], 4588)).toBeNull();
  });
});
