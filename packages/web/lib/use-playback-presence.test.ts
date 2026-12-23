import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaybackPresenceState } from "@/lib/api";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const mocks = vi.hoisted(() => ({
  updatePlaybackPresence: vi.fn(),
  clearPlaybackPresence: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    updatePlaybackPresence: mocks.updatePlaybackPresence,
    clearPlaybackPresence: mocks.clearPlaybackPresence,
  },
}));

import {
  PLAYBACK_PRESENCE_HEARTBEAT_MS,
  usePlaybackPresence,
} from "./use-playback-presence";

interface ProbeProps {
  enabled?: boolean;
  itemType?: "movie" | "episode";
  itemId?: number;
  state?: PlaybackPresenceState;
}

function Probe({
  enabled = true,
  itemType = "movie",
  itemId = 10,
  state = "paused",
}: ProbeProps) {
  usePlaybackPresence({ enabled, itemType, itemId, state });
  return null;
}

async function renderProbe(initial: ProbeProps) {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(Probe, initial));
    await Promise.resolve();
  });
  return {
    root,
    rerender: async (next: ProbeProps) => {
      await act(async () => {
        root.render(createElement(Probe, next));
        await Promise.resolve();
      });
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.updatePlaybackPresence.mockReset().mockResolvedValue({ success: true });
  mocks.clearPlaybackPresence.mockReset().mockResolvedValue({ success: true, closed: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("usePlaybackPresence", () => {
  it("reports paused immediately, changes state with the same session, and heartbeats", async () => {
    const { root, rerender } = await renderProbe({ state: "paused" });
    try {
      expect(mocks.updatePlaybackPresence).toHaveBeenCalledTimes(1);
      const [sessionId, initial] = mocks.updatePlaybackPresence.mock.calls[0]!;
      expect(sessionId).toMatch(/^[a-f0-9]{32}$/);
      expect(initial).toEqual({ itemType: "movie", itemId: 10, state: "paused" });

      await rerender({ state: "playing" });
      expect(mocks.updatePlaybackPresence).toHaveBeenCalledTimes(2);
      expect(mocks.updatePlaybackPresence.mock.calls[1]).toEqual([
        sessionId,
        { itemType: "movie", itemId: 10, state: "playing" },
      ]);
      expect(mocks.clearPlaybackPresence).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(PLAYBACK_PRESENCE_HEARTBEAT_MS);
      });
      expect(mocks.updatePlaybackPresence).toHaveBeenCalledTimes(3);
      expect(mocks.updatePlaybackPresence.mock.calls[2]).toEqual([
        sessionId,
        { itemType: "movie", itemId: 10, state: "playing" },
      ]);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("closes on pagehide, reopens on pageshow, and closes on unmount", async () => {
    const { root } = await renderProbe({ state: "paused" });
    try {
      const [sessionId] = mocks.updatePlaybackPresence.mock.calls[0]!;
      await act(async () => {
        window.dispatchEvent(new Event("pagehide"));
      });
      expect(mocks.clearPlaybackPresence).toHaveBeenCalledWith(sessionId);

      await act(async () => {
        window.dispatchEvent(new Event("pageshow"));
      });
      expect(mocks.updatePlaybackPresence).toHaveBeenCalledTimes(2);
      const [restoredSessionId, restoredPayload] = mocks.updatePlaybackPresence.mock.calls[1]!;
      expect(restoredSessionId).not.toBe(sessionId);
      expect(restoredPayload).toEqual({ itemType: "movie", itemId: 10, state: "paused" });
    } finally {
      await act(async () => root.unmount());
    }
    expect(mocks.clearPlaybackPresence).toHaveBeenCalledTimes(2);
    expect(mocks.clearPlaybackPresence.mock.calls[1]?.[0]).toBe(
      mocks.updatePlaybackPresence.mock.calls[1]?.[0],
    );
  });

  it("does nothing while playback is not ready", async () => {
    const { root, rerender } = await renderProbe({ enabled: false });
    try {
      expect(mocks.updatePlaybackPresence).not.toHaveBeenCalled();
      await rerender({ enabled: true, state: "playing", itemId: 12 });
      expect(mocks.updatePlaybackPresence).toHaveBeenCalledWith(
        expect.stringMatching(/^[a-f0-9]{32}$/),
        { itemType: "movie", itemId: 12, state: "playing" },
      );
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("closes the old session before reporting a different item", async () => {
    const { root, rerender } = await renderProbe({ itemType: "movie", itemId: 10 });
    try {
      const [firstSessionId] = mocks.updatePlaybackPresence.mock.calls[0]!;
      await rerender({ itemType: "episode", itemId: 22, state: "playing" });
      expect(mocks.clearPlaybackPresence).toHaveBeenCalledWith(firstSessionId);
      const [secondSessionId, secondPayload] = mocks.updatePlaybackPresence.mock.calls[1]!;
      expect(secondSessionId).not.toBe(firstSessionId);
      expect(secondPayload).toEqual({ itemType: "episode", itemId: 22, state: "playing" });
    } finally {
      await act(async () => root.unmount());
    }
  });
});
