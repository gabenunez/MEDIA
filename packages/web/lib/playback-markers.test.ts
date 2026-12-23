import { describe, expect, it } from "vitest";
import type { PlaybackMarker } from "@media-app/shared";
import {
  activePlaybackMarker,
  creditsCountdownStartSeconds,
  playbackMarkerSkipTargetSeconds,
  playbackMarkerSpanPercent,
  shouldFadeSkipIntroPrompt,
} from "./playback-markers";

const intro: PlaybackMarker = {
  kind: "intro",
  startMs: 60_000,
  endMs: 90_000,
  skipToMs: 90_000,
  confidence: 0.95,
  source: "hybrid",
};

const credits: PlaybackMarker = {
  kind: "credits",
  startMs: 2_400_000,
  endMs: 2_700_000,
  skipToMs: 2_700_000,
  confidence: 0.9,
  source: "hybrid",
};

describe("playback markers", () => {
  it("activates only while the playhead is inside a marker span", () => {
    expect(activePlaybackMarker([intro, credits], 59)).toBeNull();
    expect(activePlaybackMarker([intro, credits], 75)).toBe(intro);
    expect(activePlaybackMarker([intro, credits], 90)).toBeNull();
  });

  it("fades only the intro prompt once 25% of the title has played", () => {
    expect(shouldFadeSkipIntroPrompt(intro, 149.9, 600)).toBe(false);
    expect(shouldFadeSkipIntroPrompt(intro, 150, 600)).toBe(true);
    expect(shouldFadeSkipIntroPrompt(credits, 540, 600)).toBe(false);
    expect(shouldFadeSkipIntroPrompt(intro, 150, 0)).toBe(false);
  });

  it("marks the skippable span for the seek bar", () => {
    expect(playbackMarkerSpanPercent(intro, 2_700_000)).toEqual({
      left: (60_000 / 2_700_000) * 100,
      width: (30_000 / 2_700_000) * 100,
    });
  });

  it("keeps a small tail when skipping credits to file end", () => {
    expect(playbackMarkerSkipTargetSeconds(credits, 2_700)).toBe(2_699.85);
  });

  it("starts the next-episode prompt at credits only when no post-credits scene is protected", () => {
    expect(creditsCountdownStartSeconds(credits, 2_700_000)).toBe(2_400);
    expect(creditsCountdownStartSeconds({ ...credits, skipToMs: 2_520_000 }, 2_700_000)).toBeNull();
    expect(creditsCountdownStartSeconds(intro, 2_700_000)).toBeNull();
  });
});
