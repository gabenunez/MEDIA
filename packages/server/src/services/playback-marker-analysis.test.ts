import { describe, expect, it } from "vitest";
import {
  AUDIO_FEATURE_STRIDE,
  VISUAL_FEATURE_STRIDE,
  detectCreditsMarker,
  detectSeasonIntroMarkers,
  markersFromChapters,
  mergePlaybackMarkers,
} from "./playback-marker-analysis.js";

function audioTheme(signature: number, seconds: number, startSec: number): number[] {
  const values: number[] = [];
  for (let second = 0; second < seconds; second += 1) {
    const phase = (second + startSec) % 4;
    values.push(0.18);
    for (let band = 0; band < 6; band += 1) {
      values.push(1.5 + signature * 0.4 + phase * 0.6 + band * 0.25 + Math.sin((second + band) * 0.7) * 0.2);
    }
  }
  return values;
}

function episodeAudio(
  theme: number[],
  startSec: number,
  durationSec: number,
  noiseSeed = 1,
): Float32Array {
  const values = new Array<number>(durationSec * AUDIO_FEATURE_STRIDE).fill(0);
  let state = (noiseSeed * 1103515245 + 12345) >>> 0;
  for (let second = 0; second < durationSec; second += 1) {
    const target = second * AUDIO_FEATURE_STRIDE;
    values[target] = 0.05 + ((state >>> 8) % 11) * 0.003;
    for (let band = 1; band < AUDIO_FEATURE_STRIDE; band += 1) {
      state = (state * 1664525 + 1013904223 + band * 97) >>> 0;
      values[target + band] = 1.8 + ((state >>> 12) % 100) * 0.022;
    }
  }
  values.splice(startSec * AUDIO_FEATURE_STRIDE, theme.length, ...theme);
  return Float32Array.from(values);
}

describe("season-scoped intro detection", () => {
  it("learns a separate intro for each season, including changed theme music", () => {
    const themeA = audioTheme(1, 18, 0);
    const themeB = audioTheme(8, 24, 17);
    const seasonOne = detectSeasonIntroMarkers([
      { episodeId: 101, durationMs: 22 * 60_000, features: episodeAudio(themeA, 32, 300, 1) },
      { episodeId: 102, durationMs: 22 * 60_000, features: episodeAudio(themeA, 55, 310, 2) },
      { episodeId: 103, durationMs: 22 * 60_000, features: episodeAudio(themeA, 28, 305, 3) },
    ]);
    const seasonTwo = detectSeasonIntroMarkers([
      { episodeId: 201, durationMs: 23 * 60_000, features: episodeAudio(themeB, 68, 320, 4) },
      { episodeId: 202, durationMs: 23 * 60_000, features: episodeAudio(themeB, 40, 315, 5) },
      { episodeId: 203, durationMs: 23 * 60_000, features: episodeAudio(themeB, 52, 318, 6) },
    ]);

    expect(seasonOne).toHaveLength(3);
    expect(seasonTwo).toHaveLength(3);
    expect(seasonOne.find((entry) => entry.episodeId === 102)?.marker).toMatchObject({
      kind: "intro",
      startMs: 55_000,
      endMs: 73_000,
      skipToMs: 73_000,
      source: "hybrid",
    });
    expect(seasonTwo.find((entry) => entry.episodeId === 202)?.marker).toMatchObject({
      kind: "intro",
      startMs: 40_000,
      endMs: 64_000,
      skipToMs: 64_000,
    });
    expect(seasonOne[0]!.marker.endMs - seasonOne[0]!.marker.startMs).toBe(18_000);
    expect(seasonTwo[0]!.marker.endMs - seasonTwo[0]!.marker.startMs).toBe(24_000);
  });

  it("ignores silent or unrelated audio", () => {
    const silent = new Float32Array(300 * AUDIO_FEATURE_STRIDE);
    expect(detectSeasonIntroMarkers([
      { episodeId: 1, durationMs: 20 * 60_000, features: silent },
      { episodeId: 2, durationMs: 20 * 60_000, features: silent },
    ])).toEqual([]);
  });
});

function visualFrame(brightness: number, contrast: number, edge: number, motion: number): number[] {
  return [brightness, contrast, edge, motion];
}

describe("credits detection", () => {
  it("finds a sustained credits transition and skips to the end", () => {
    const samples = 150;
    const visual: number[] = [];
    const audio: number[] = [];
    for (let sample = 0; sample < samples; sample += 1) {
      if (sample < 50) {
        visual.push(...visualFrame(0.34, 0.16, 0.11, 0.14));
        audio.push(0.16, 2.1, 2.3, 2.0, 2.2, 1.9, 2.0, 0.16, 2.1, 2.3, 2.0, 2.2, 1.9, 2.0);
      } else {
        visual.push(...visualFrame(0.07, 0.24, 0.19, 0.008));
        audio.push(0.045, 1.4, 1.5, 1.6, 1.2, 1.1, 1.0, 0.045, 1.4, 1.5, 1.6, 1.2, 1.1, 1.0);
      }
    }
    const marker = detectCreditsMarker({
      visual: Float32Array.from(visual),
      audio: Float32Array.from(audio),
      durationMs: 600_000,
      windowStartMs: 300_000,
    });
    expect(marker).toMatchObject({
      kind: "credits",
      startMs: 400_000,
      endMs: 600_000,
      skipToMs: 600_000,
      source: "hybrid",
    });
    expect(marker?.confidence).toBeGreaterThan(0.75);
  });

  it("ignores a short quiet scene followed by more story", () => {
    const samples = 450;
    const visual: number[] = [];
    const audio: number[] = [];
    for (let sample = 0; sample < samples; sample += 1) {
      if (sample >= 50 && sample < 80) {
        visual.push(...visualFrame(0.07, 0.24, 0.19, 0.008));
        audio.push(0.045, 1.4, 1.5, 1.6, 1.2, 1.1, 1.0, 0.045, 1.4, 1.5, 1.6, 1.2, 1.1, 1.0);
      } else {
        visual.push(...visualFrame(0.34, 0.16, 0.11, 0.14));
        audio.push(0.16, 2.1, 2.3, 2.0, 2.2, 1.9, 2.0, 0.16, 2.1, 2.3, 2.0, 2.2, 1.9, 2.0);
      }
    }
    expect(detectCreditsMarker({
      visual: Float32Array.from(visual),
      audio: Float32Array.from(audio),
      durationMs: 900_000,
      windowStartMs: 0,
    })).toBeNull();
  });

  it("targets a detected post-credits scene", () => {
    const samples = 150;
    const visual: number[] = [];
    const audio: number[] = [];
    for (let sample = 0; sample < samples; sample += 1) {
      if (sample < 50) {
        visual.push(...visualFrame(0.34, 0.16, 0.11, 0.14));
        audio.push(0.16, 2.1, 2.3, 2.0, 2.2, 1.9, 2.0, 0.16, 2.1, 2.3, 2.0, 2.2, 1.9, 2.0);
      } else if (sample < 80) {
        visual.push(...visualFrame(0.07, 0.24, 0.19, 0.008));
        audio.push(0.045, 1.4, 1.5, 1.6, 1.2, 1.1, 1.0, 0.045, 1.4, 1.5, 1.6, 1.2, 1.1, 1.0);
      } else {
        visual.push(...visualFrame(0.3, 0.18, 0.12, 0.16));
        audio.push(0.15, 2.0, 2.2, 2.1, 2.0, 1.9, 1.8, 0.15, 2.0, 2.2, 2.1, 2.0, 1.9, 1.8);
      }
    }
    const marker = detectCreditsMarker({
      visual: Float32Array.from(visual),
      audio: Float32Array.from(audio),
      durationMs: 600_000,
      windowStartMs: 300_000,
    });
    expect(marker?.startMs).toBe(400_000);
    expect(marker?.skipToMs).toBe(460_000);
    expect(marker?.endMs).toBe(460_000);
  });
});

describe("playback marker priority", () => {
  it("keeps manual overrides, then chapters, then hybrid markers", () => {
    const hybrid = {
      kind: "credits" as const,
      startMs: 400_000,
      endMs: 600_000,
      skipToMs: 600_000,
      confidence: 0.8,
      source: "hybrid" as const,
    };
    const chapter = { ...hybrid, startMs: 410_000, confidence: 1, source: "chapters" as const };
    const manual = { ...hybrid, startMs: 420_000, confidence: 1, source: "manual" as const };

    expect(mergePlaybackMarkers([hybrid], [chapter])).toEqual([chapter]);
    expect(mergePlaybackMarkers([manual], [chapter])).toEqual([manual]);
  });
});

describe("embedded chapter markers", () => {
  it("uses labeled intro and credits chapters", () => {
    const markers = markersFromChapters([
      { startMs: 0, title: "Previously on" },
      { startMs: 65_000, title: "Opening Credits" },
      { startMs: 125_000, title: "Act One" },
      { startMs: 2_520_000, title: "End Credits" },
    ], 2_760_000);
    expect(markers).toEqual([
      {
        kind: "intro",
        startMs: 65_000,
        endMs: 125_000,
        skipToMs: 125_000,
        confidence: 1,
        source: "chapters",
      },
      {
        kind: "credits",
        startMs: 2_520_000,
        endMs: 2_760_000,
        skipToMs: 2_760_000,
        confidence: 1,
        source: "chapters",
      },
    ]);
  });
});
