import { describe, expect, it } from "vitest";
import { partyPlaybackCorrection, projectedPartyPosition, type TimedWatchParty } from "./watch-party";

describe("watch party synchronization", () => {
  it("uses local elapsed time rather than comparing browser and server clocks", () => {
    const room: TimedWatchParty = {
      receivedAt: 2_000,
      estimatedTransitSeconds: 0.1,
      snapshot: {
        id: "party", type: "movie", fileId: 1, mediaId: 1, title: "Movie",
        hostConnected: true, playing: true, positionSeconds: 30,
      },
    };
    expect(projectedPartyPosition(room, 3_500)).toBeCloseTo(31.6);
    expect(projectedPartyPosition(room, 15_000)).toBeCloseTo(34.1);
    expect(projectedPartyPosition({ ...room, snapshot: { ...room.snapshot, playing: false } }, 3_500)).toBe(30);
  });

  it("adjusts playback rate for small drift and seeks for larger jumps or a paused host", () => {
    expect(partyPlaybackCorrection(0.1, true)).toEqual({ seek: false, rate: 1 });
    expect(partyPlaybackCorrection(0.6, true)).toEqual({ seek: false, rate: 1.05 });
    expect(partyPlaybackCorrection(-0.6, true)).toEqual({ seek: false, rate: 0.95 });
    expect(partyPlaybackCorrection(10, true)).toEqual({ seek: true, rate: 1 });
    expect(partyPlaybackCorrection(-0.6, false)).toEqual({ seek: true, rate: 1 });
  });
});
