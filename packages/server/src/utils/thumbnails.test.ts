import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildVtt, computeThumbInterval, hasCachedThumbnail } from "./thumbnails.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const THUMB_WIDTH = 160;
const THUMB_HEIGHT = 90;
const THUMB_COLS = 10;

describe("computeThumbInterval", () => {
  it("uses the base 15s interval for short/medium files", () => {
    expect(computeThumbInterval(600)).toBe(15); // 40 thumbs
    expect(computeThumbInterval(3600)).toBe(15); // 240 thumbs (at the cap)
  });

  it("widens the interval so long files stay under the thumbnail cap", () => {
    // A 3-hour film would be 720 thumbs at 15s; must stretch past 15s.
    const interval = computeThumbInterval(3 * 3600);
    expect(interval).toBeGreaterThan(15);
    expect(Math.ceil((3 * 3600) / interval)).toBeLessThanOrEqual(240);
  });
});

describe("buildVtt", () => {
  it("emits one cue per interval", () => {
    const vtt = buildVtt("sprite.jpg", 600, 15);
    expect((vtt.match(/-->/g) ?? []).length).toBe(40);
    expect(vtt.startsWith("WEBVTT")).toBe(true);
  });

  it("maps cue index to the expected grid cell (alignment contract)", () => {
    const vtt = buildVtt("sprite.jpg", 600, 15);
    const cells = [...vtt.matchAll(/sprite\.jpg#xywh=(\d+),(\d+),(\d+),(\d+)/g)];
    expect(cells.length).toBe(40);

    cells.forEach((cell, index) => {
      const [, x, y, w, h] = cell.map(Number);
      const col = index % THUMB_COLS;
      const row = Math.floor(index / THUMB_COLS);
      expect(x).toBe(col * THUMB_WIDTH);
      expect(y).toBe(row * THUMB_HEIGHT);
      expect(w).toBe(THUMB_WIDTH);
      expect(h).toBe(THUMB_HEIGHT);
    });
  });

  it("clamps the final cue to the real duration", () => {
    const vtt = buildVtt("sprite.jpg", 20, 15);
    // 20s / 15s => 2 cues; last cue ends at 20.000, not 30.000.
    expect(vtt).toContain("00:00:15.000 --> 00:00:20.000");
  });
});

describe("hasCachedThumbnail", () => {
  it("requires a sprite and rejects previews older than the media file", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-thumb-cache-"));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, "thumbs.vtt"), "WEBVTT");
    expect(await hasCachedThumbnail(dir)).toBe(false);

    fs.writeFileSync(path.join(dir, "sprite.webp"), "sprite");
    const cachedAt = fs.statSync(path.join(dir, "thumbs.vtt")).mtimeMs;
    expect(await hasCachedThumbnail(dir)).toBe(true);
    expect(await hasCachedThumbnail(dir, cachedAt + 1_000)).toBe(false);

    const refreshedAt = new Date(cachedAt + 2_000);
    fs.utimesSync(path.join(dir, "thumbs.vtt"), refreshedAt, refreshedAt);
    expect(await hasCachedThumbnail(dir, cachedAt + 1_000)).toBe(true);
  });
});
