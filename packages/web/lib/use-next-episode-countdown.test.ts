import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaybackMediaDetail } from "./playback-utils";

vi.mock("@/lib/api", () => ({
  api: {
    getStreamInfo: vi.fn(async () => {
      throw new Error("prefetch disabled in test");
    }),
    streamUrl: vi.fn(() => "/api/stream/next"),
  },
}));

vi.mock("@/lib/client-capabilities", () => ({
  detectClientCapabilities: vi.fn(async () => ({})),
}));

vi.mock("@/lib/prefetch-artwork", () => ({
  preloadNextEpisodeArtwork: vi.fn(),
}));

import {
  useNextEpisodeCountdown,
  type NextEpisodeCountdownState,
} from "./use-next-episode-countdown";

type HookResult = ReturnType<typeof useNextEpisodeCountdown>;

const media: PlaybackMediaDetail = {
  id: 7,
  title: "Test Show",
  seasons: [{
    seasonNumber: 1,
    episodes: [
      { id: 10, episodeNumber: 1, title: "One", stillPath: "/one.jpg" },
      { id: 11, episodeNumber: 2, title: "Two", stillPath: "/two.jpg" },
      { id: 12, episodeNumber: 3, title: "Three", stillPath: "/three.jpg" },
    ],
  }],
};

describe("useNextEpisodeCountdown targeting", () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: HookResult;
  let onNavigate: ReturnType<typeof vi.fn<(href: string) => void>>;
  let onFinished: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    onNavigate = vi.fn<(href: string) => void>();
    onFinished = vi.fn<() => void>();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function Harness(props: {
    fileId: number;
    media: PlaybackMediaDetail;
    mediaId?: string | null;
  }) {
    latest = useNextEpisodeCountdown({
      type: "episode",
      fileId: props.fileId,
      mediaId: props.mediaId === undefined ? "7" : props.mediaId,
      media: props.media,
      onNavigate,
      onFinished,
    });
    return null;
  }

  async function render(props: {
    fileId: number;
    media: PlaybackMediaDetail;
    mediaId?: string | null;
  }) {
    await act(async () => {
      root.render(createElement(Harness, props));
    });
  }

  it("skips duplicate rows for the same episode number when auto-advancing", async () => {
    const duplicated: PlaybackMediaDetail = {
      ...media,
      seasons: [{
        seasonNumber: 1,
        episodes: [
          { id: 10, episodeNumber: 1, title: "One" },
          { id: 11, episodeNumber: 1, title: "One duplicate" },
          { id: 12, episodeNumber: 2, title: "Two" },
          { id: 13, episodeNumber: 3, title: "Three" },
        ],
      }],
    };

    await render({ fileId: 10, media: duplicated });
    await act(async () => latest.notifyPlaybackEnded());
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("/watch/episode/12/?media=7&start=0");

    await act(async () => latest.notifyPlaybackEnded());
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("drops the previous episode preview immediately when the route changes", async () => {
    await render({ fileId: 10, media });
    await act(async () => latest.syncPlaybackProgress(590, 600));
    expect(latest.countdown).toMatchObject({
      episode: { id: 11 },
      sourceEpisodeId: 10,
    });

    await render({ fileId: 11, media });
    expect(latest.countdown).toBeNull();

    await act(async () => latest.syncPlaybackProgress(590, 600));
    expect(latest.countdown).toMatchObject({
      episode: { id: 12 },
      sourceEpisodeId: 11,
    });

    await act(async () => latest.playNextEpisodeNow());
    expect(onNavigate).toHaveBeenCalledWith("/watch/episode/12/?media=7&start=0");
  });

  it("never shows or navigates to a preview that no longer matches the canonical next episode", async () => {
    await render({ fileId: 10, media });
    await act(async () => latest.syncPlaybackProgress(590, 600));
    const firstPreview = latest.countdown as NextEpisodeCountdownState;
    expect(firstPreview.episode.id).toBe(11);

    const reordered: PlaybackMediaDetail = {
      ...media,
      seasons: [{
        seasonNumber: 1,
        episodes: [
          { id: 10, episodeNumber: 1, title: "One" },
          { id: 13, episodeNumber: 3, title: "Three" },
          { id: 11, episodeNumber: 2, title: "Two" },
        ],
      }],
    };
    await render({ fileId: 10, media: reordered });
    await act(async () => latest.syncPlaybackProgress(590, 600));
    expect(latest.countdown?.episode.id).toBe(11);
    expect(latest.countdown?.episode.title).toBe("Two");
  });
});
