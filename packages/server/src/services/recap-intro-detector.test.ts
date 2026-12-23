import { describe, expect, it } from "vitest";
import {
  buildRecapIntroMarker,
  findRecapCandidateRuns,
  parseRecapCueText,
} from "./recap-intro-detector.js";

describe("recap cue recognition", () => {
  it("matches clean and noisy OCR text for Previously On and Coming Up", () => {
    expect(parseRecapCueText("PREVIOUSLY ON")).toBe("previously-on");
    expect(parseRecapCueText("- PREVIOUSLY ON.”")).toBe("previously-on");
    expect(parseRecapCueText("DREVIOUSLY LOND")).toBe("previously-on");
    expect(parseRecapCueText("PREVIGUSLY ONZ")).toBe("previously-on");
    expect(parseRecapCueText("COMING UP...")).toBe("coming-up");
    expect(parseRecapCueText("COMING.UP")).toBe("coming-up");
    expect(parseRecapCueText("DANCE MOMS")).toBeNull();
    expect(parseRecapCueText("ALDC LA")).toBeNull();
  });
});

describe("recap candidate runs", () => {
  it("groups nearby high-contrast frames and ignores isolated spikes", () => {
    const frames = Array.from({ length: 60 }, (_, timeSec) => ({
      timeSec,
      score: timeSec >= 2 && timeSec <= 34 ? 0.12 : timeSec === 45 ? 0.1 : 0.01,
    }));
    expect(findRecapCandidateRuns(frames)).toEqual([{ startSec: 2, endSec: 35 }]);
  });

  it("joins runs separated by a short title transition", () => {
    const frames = Array.from({ length: 70 }, (_, timeSec) => ({
      timeSec,
      score:
        (timeSec >= 0 && timeSec <= 20) || (timeSec >= 23 && timeSec <= 38)
          ? 0.11
          : 0.01,
    }));
    expect(findRecapCandidateRuns(frames)).toEqual([{ startSec: 0, endSec: 39 }]);
  });
});

describe("recap intro markers", () => {
  it("marks the opening previous/coming-up block from zero through the final cue", () => {
    const marker = buildRecapIntroMarker(
      [
        { startSec: 0, endSec: 33, cue: "previously-on" },
        { startSec: 35, endSec: 61, cue: "coming-up" },
      ],
      2_400_000,
    );
    expect(marker).toEqual({
      kind: "intro",
      startMs: 0,
      endMs: 61_000,
      skipToMs: 61_000,
      confidence: 0.9,
      source: "hybrid",
    });
  });

  it("ignores a cue that only appears later in the episode", () => {
    expect(
      buildRecapIntroMarker(
        [{ startSec: 70, endSec: 90, cue: "coming-up" }],
        2_400_000,
      ),
    ).toBeNull();
  });

  it("ignores a too-short cue blip", () => {
    expect(
      buildRecapIntroMarker(
        [{ startSec: 0, endSec: 1, cue: "previously-on" }],
        2_400_000,
      ),
    ).toBeNull();
  });
});
