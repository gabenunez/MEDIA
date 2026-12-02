import { describe, expect, it } from "vitest";
import {
  canResumePlayback,
  episodeStatusLabel,
  getPlaybackButtonLabel,
  resolveWatchInitialResumeSeconds,
} from "./utils";

describe("canResumePlayback", () => {
  it("requires progress past the opening and before the credits", () => {
    expect(canResumePlayback(null, 3_600_000)).toBe(false);
    expect(canResumePlayback(0, 3_600_000)).toBe(false);
    expect(canResumePlayback(60_000, 3_600_000)).toBe(false);
    expect(canResumePlayback(72_001, 3_600_000)).toBe(true);
    expect(canResumePlayback(600_000, 3_600_000)).toBe(true);
    expect(canResumePlayback(3_420_000, 3_600_000)).toBe(false);
  });

  it("does not resume a movie left in the credits", () => {
    const durationMs = 120 * 60_000;
    expect(canResumePlayback(durationMs - 8 * 60_000, durationMs)).toBe(false);
    expect(canResumePlayback(60 * 60_000, durationMs)).toBe(true);
  });
});

describe("episodeStatusLabel", () => {
  it("shows time left for an in-progress episode", () => {
    const durationMs = 42 * 60_000;
    const positionMs = (32 * 60 + 34) * 1000;
    expect(episodeStatusLabel(positionMs, durationMs, true)).toBe("9 min left");
  });

  it("shows the runtime when playback has not started", () => {
    expect(episodeStatusLabel(0, 42 * 60_000, false)).toBe("42 min");
    expect(episodeStatusLabel(null, null, false)).toBe("Play");
  });
});

describe("getPlaybackButtonLabel", () => {
  it("labels resume when progress is in the window", () => {
    expect(getPlaybackButtonLabel(600_000, 3_600_000)).toBe("Resume at 10:00");
    expect(getPlaybackButtonLabel(0, 3_600_000)).toBe("Play");
  });
});

describe("resolveWatchInitialResumeSeconds", () => {
  it("starts from zero when fromStart is set", () => {
    expect(
      resolveWatchInitialResumeSeconds({
        fromStart: true,
        routeStartSeconds: Number.NaN,
        positionMs: 600_000,
        durationMs: 3_600_000,
      }),
    ).toBe(0);
  });

  it("honors cast start seconds over saved progress", () => {
    expect(
      resolveWatchInitialResumeSeconds({
        fromStart: false,
        routeStartSeconds: 120,
        positionMs: 600_000,
        durationMs: 3_600_000,
      }),
    ).toBe(120);
  });

  it("resumes within the saved progress window", () => {
    expect(
      resolveWatchInitialResumeSeconds({
        fromStart: false,
        routeStartSeconds: Number.NaN,
        positionMs: 600_000,
        durationMs: 3_600_000,
      }),
    ).toBe(600);
  });

  it("fromStart wins over a cast start offset", () => {
    expect(
      resolveWatchInitialResumeSeconds({
        fromStart: true,
        routeStartSeconds: 120,
        positionMs: 600_000,
        durationMs: 3_600_000,
      }),
    ).toBe(0);
  });
});
