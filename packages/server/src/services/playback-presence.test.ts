import { describe, expect, it } from "vitest";
import {
  PLAYBACK_PRESENCE_TTL_MS,
  PlaybackPresenceTracker,
} from "./playback-presence.js";

describe("PlaybackPresenceTracker", () => {
  it("tracks heartbeats, state changes, and newest sessions first", () => {
    const tracker = new PlaybackPresenceTracker();
    tracker.heartbeat({
      sessionId: "session-paused",
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      state: "paused",
      nowMs: 1_000,
    });
    tracker.heartbeat({
      sessionId: "session-playing",
      profileId: 2,
      itemType: "episode",
      itemId: 22,
      state: "playing",
      nowMs: 2_000,
    });
    tracker.heartbeat({
      sessionId: "session-paused",
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      state: "playing",
      nowMs: 3_000,
    });

    expect(tracker.list(4_000)).toEqual([
      expect.objectContaining({
        sessionId: "session-paused",
        profileId: 1,
        state: "playing",
        lastSeenAtMs: 3_000,
      }),
      expect.objectContaining({
        sessionId: "session-playing",
        profileId: 2,
        state: "playing",
        lastSeenAtMs: 2_000,
      }),
    ]);
  });

  it("does not let one profile overwrite or close another profile's session", () => {
    const tracker = new PlaybackPresenceTracker();
    tracker.heartbeat({
      sessionId: "shared-session-id",
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      state: "paused",
      nowMs: 1_000,
    });

    expect(
      tracker.heartbeat({
        sessionId: "shared-session-id",
        profileId: 2,
        itemType: "movie",
        itemId: 10,
        state: "playing",
        nowMs: 2_000,
      }),
    ).toBeNull();
    expect(tracker.close("shared-session-id", 2)).toBe(false);
    expect(tracker.list(2_000)).toEqual([
      expect.objectContaining({ profileId: 1, state: "paused" }),
    ]);
    expect(tracker.close("shared-session-id", 1)).toBe(true);
    expect(tracker.list(2_000)).toEqual([]);
  });

  it("rejects a late heartbeat after its close request has already arrived", () => {
    const tracker = new PlaybackPresenceTracker();
    expect(tracker.close("raced-session", 1)).toBe(false);
    expect(
      tracker.heartbeat({
        sessionId: "raced-session",
        profileId: 1,
        itemType: "movie",
        itemId: 10,
        state: "playing",
        nowMs: 1_000,
      }),
    ).toBeNull();
    expect(tracker.list(1_000)).toEqual([]);
  });

  it("expires abandoned sessions without waiting for a close request", () => {
    const tracker = new PlaybackPresenceTracker(PLAYBACK_PRESENCE_TTL_MS);
    tracker.heartbeat({
      sessionId: "session-abandoned",
      profileId: 1,
      itemType: "episode",
      itemId: 9,
      state: "paused",
      nowMs: 10_000,
    });

    expect(tracker.list(10_000 + PLAYBACK_PRESENCE_TTL_MS)).toHaveLength(1);
    expect(tracker.list(10_001 + PLAYBACK_PRESENCE_TTL_MS)).toEqual([]);
  });

  it("clears every open session", () => {
    const tracker = new PlaybackPresenceTracker();
    tracker.heartbeat({
      sessionId: "session-one",
      profileId: 1,
      itemType: "movie",
      itemId: 1,
      state: "paused",
    });
    tracker.clear();
    expect(tracker.list()).toEqual([]);
  });
});
