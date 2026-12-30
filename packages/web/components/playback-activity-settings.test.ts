import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscodeSessionSnapshot } from "@media-app/shared";
import type { PlaybackActivitySnapshot } from "@/lib/api";
import {
  PlaybackActivitySettings,
  playbackActivityPollDelayMs,
} from "./playback-activity-settings";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const mocks = vi.hoisted(() => ({
  getPlaybackActivity: vi.fn(),
  stopTranscodeSession: vi.fn(),
  stopAllTranscodeSessions: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    getPlaybackActivity: mocks.getPlaybackActivity,
    stopTranscodeSession: mocks.stopTranscodeSession,
    stopAllTranscodeSessions: mocks.stopAllTranscodeSessions,
    imageUrl: (path?: string | null) => path ?? null,
  },
}));

function transcodeSession(
  overrides: Partial<TranscodeSessionSnapshot>,
): TranscodeSessionSnapshot {
  return {
    id: "movie-10-720p-0",
    phase: "active",
    kind: "transcode",
    quality: "720p",
    encoder: "libx264",
    hardwareAccelerated: false,
    hardwareBackend: null,
    fallbackReason: null,
    stopReason: null,
    mediaType: "movie",
    fileId: 10,
    title: "Owner Movie",
    episodeLabel: null,
    audioTrackIndex: null,
    audioTrackLabel: null,
    burnedSubtitleId: null,
    burnedSubtitleLabel: null,
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    endedAt: null,
    lastAccessAt: new Date().toISOString(),
    startSeconds: 0,
    sourceDurationSeconds: 3_600,
    producedSeconds: 600,
    progressPercent: 33,
    segmentsProduced: 20,
    lastServedSegmentIndex: 18,
    processAlive: true,
    ...overrides,
  };
}

const now = Date.now();
const snapshot: PlaybackActivitySnapshot = {
  watchStatus: {
    profilesIncluded: true,
    activityWindowMs: 30_000,
    items: [
      {
        id: 1,
        profile: {
          id: 1,
          name: "Gabe",
          avatarColor: "cyan",
          avatarPath: null,
          isChild: false,
        },
        itemType: "movie",
        itemId: 10,
        mediaId: 1,
        title: "Owner Movie",
        posterPath: "/api/images/owner.jpg",
        year: 2026,
        positionMs: 30 * 60_000,
        durationMs: 60 * 60_000,
        percent: 50,
        updatedAt: new Date(now - 5_000).toISOString(),
        playbackState: "playing",
        presenceUpdatedAt: new Date(now - 5_000).toISOString(),
      },
      {
        id: 2,
        profile: {
          id: 3,
          name: "Maya",
          avatarColor: "violet",
          avatarPath: null,
          isChild: true,
        },
        itemType: "episode",
        itemId: 22,
        mediaId: 2,
        title: "Remux Show",
        subtitle: "S1E2 · Next Episode",
        posterPath: "/api/images/remux.jpg",
        year: 2025,
        positionMs: 45 * 60_000,
        durationMs: 60 * 60_000,
        percent: 75,
        updatedAt: new Date(now - 2_000).toISOString(),
        playbackState: "paused",
        presenceUpdatedAt: new Date(now - 2_000).toISOString(),
      },
      {
        id: 3,
        profile: {
          id: 2,
          name: "Sam",
          avatarColor: "amber",
          avatarPath: null,
          isChild: false,
        },
        itemType: "episode",
        itemId: 23,
        mediaId: 3,
        title: "Next Episode Show",
        subtitle: "S2E1 · Fresh Start",
        posterPath: null,
        year: 2024,
        positionMs: 0,
        durationMs: 45 * 60_000,
        percent: 0,
        updatedAt: new Date(now - 1_000).toISOString(),
        playbackState: null,
        presenceUpdatedAt: null,
      },
    ],
  },
  transcodeSessions: {
    sessions: [
      transcodeSession({}),
      transcodeSession({
        id: "episode-22-1080p-0",
        kind: "remux",
        quality: "1080p",
        encoder: "copy",
        mediaType: "episode",
        fileId: 22,
        title: "Remux Show",
        episodeLabel: "S1E2 · Next Episode",
        progressPercent: 60,
      }),
    ],
    activeCount: 2,
    hardwareActiveCount: 0,
    limit: 4,
  },
};

beforeEach(() => {
  mocks.getPlaybackActivity.mockReset().mockResolvedValue(snapshot);
  mocks.stopTranscodeSession.mockReset().mockResolvedValue({ success: true, report: snapshot.transcodeSessions });
  mocks.stopAllTranscodeSessions.mockReset().mockResolvedValue({ success: true, report: snapshot.transcodeSessions });
});

afterEach(() => {
  document.body.innerHTML = "";
});

async function renderPlaybackActivity(active = true) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(PlaybackActivitySettings, { active }));
    await Promise.resolve();
  });
  if (active) await vi.waitFor(() => expect(container.textContent).toContain("Owner Movie"));
  return { container, root };
}

describe("playbackActivityPollDelayMs", () => {
  it("polls quickly for open playback and backs off while idle", () => {
    expect(playbackActivityPollDelayMs(snapshot)).toBe(3_000);
    expect(playbackActivityPollDelayMs({
      watchStatus: { ...snapshot.watchStatus, items: [] },
      transcodeSessions: { ...snapshot.transcodeSessions, sessions: [] },
    })).toBe(8_000);
    expect(playbackActivityPollDelayMs(null)).toBe(8_000);
  });
});

describe("PlaybackActivitySettings", () => {

  it("does not poll while its hidden settings tab is inactive", async () => {
    const { container, root } = await renderPlaybackActivity(false);
    try {
      expect(mocks.getPlaybackActivity).not.toHaveBeenCalled();
      await act(async () => {
        root.render(createElement(PlaybackActivitySettings, { active: true }));
        await Promise.resolve();
      });
      await vi.waitFor(() => expect(mocks.getPlaybackActivity).toHaveBeenCalledOnce());
      expect(container.textContent).toContain("Owner Movie");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("combines watch progress with profile and explicit transcoding status", async () => {
    const { container, root } = await renderPlaybackActivity();
    try {
      expect(container.textContent).toContain("Open playback");
      expect(container.textContent).toContain("3 open");
      expect(container.textContent).toContain("1 playing");
      expect(container.textContent).toContain("1 paused");
      expect(container.textContent).toContain("Gabe");
      expect(container.textContent).toContain("Maya");
      expect(container.textContent).toContain("Sam");
      expect(container.textContent).toContain("Transcoding");
      expect(container.textContent).toContain("Remuxing · not transcoding");
      expect(container.textContent).toContain("Not transcoding");
      expect(container.textContent).toContain("Playing");
      expect(container.textContent).toContain("Paused");
      expect(container.textContent).toContain("Seen just now");
      expect(container.textContent).toContain("50% watched · 30 min left");
      expect(container.textContent).toContain("75% watched · 15 min left");
      expect(container.textContent).toContain("Next episode ready");
      expect(container.textContent).toContain("1 transcoding");
      expect(container.textContent).toContain("1 remuxing");
      expect(container.querySelectorAll('[role="progressbar"][aria-label^="Watch progress"]')).toHaveLength(3);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("hides profile labels when profiles are not configured", async () => {
    mocks.getPlaybackActivity.mockResolvedValue({
      ...snapshot,
      watchStatus: {
        ...snapshot.watchStatus,
        profilesIncluded: false,
        items: [snapshot.watchStatus.items[0]!],
      },
    });
    const { container, root } = await renderPlaybackActivity();
    try {
      expect(container.textContent).not.toContain("Gabe");
      expect(container.textContent).toContain("Owner Movie");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("keeps stop controls for matching active sessions", async () => {
    const { container, root } = await renderPlaybackActivity();
    try {
      const stop = [...container.querySelectorAll("button")]
        .find((button) => button.textContent?.trim() === "Stop");
      expect(stop).toBeTruthy();
      await act(async () => stop?.click());
      expect(mocks.stopTranscodeSession).toHaveBeenCalledWith("movie-10-720p-0");
      expect(mocks.getPlaybackActivity).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
