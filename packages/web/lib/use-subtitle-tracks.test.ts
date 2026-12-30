import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubtitleTrack } from "./watch-helpers";
import { useSubtitleTracks } from "./use-subtitle-tracks";

const mocks = vi.hoisted(() => ({
  listSubtitles: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    listSubtitles: mocks.listSubtitles,
    subtitleUrl: (id: number) => `/api/subtitles/${id}.vtt`,
  },
}));

vi.mock("@/lib/web-subtitle-attach", () => ({
  attachPreparedWebSubtitle: vi.fn(() => "blob:subtitle"),
  clearSubtitleVttCache: vi.fn(),
  clearWebSubtitleTracksFromVideo: vi.fn(),
  evictSubtitleVttCache: vi.fn(),
  installWebSubtitleVideoListeners: vi.fn(() => vi.fn()),
  prefetchSubtitleTracks: vi.fn(),
  prefetchSubtitleVtt: vi.fn(),
  prepareWebSubtitleVtt: vi.fn(async () => ({ ok: false as const, error: "not attached" })),
  refreshWebSubtitleCues: vi.fn(),
  subscribeWebPlaybackSourceReady: vi.fn(() => vi.fn()),
}));

type HookValue = ReturnType<typeof useSubtitleTracks>;

function Harness({ onValue }: { onValue: (value: HookValue) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const value = useSubtitleTracks(318, "movie", videoRef, 0, 0, { attachToVideo: false });
  onValue(value);
  return createElement("div", null, `${value.activeSubtitle ?? "off"}:${value.subtitles.length}`);
}

const embedded: SubtitleTrack = {
  id: 10,
  language: "English",
  label: "Embedded English",
  source: "embedded",
  codec: "subrip",
  kind: "text",
  styled: false,
  streamIndex: 2,
};

const downloaded: SubtitleTrack = {
  id: 51,
  language: "English",
  label: "The Hunger Games-Sunrise on the Reaping 2026",
  source: "wyzie",
  codec: "vtt",
  kind: "text",
  styled: false,
  streamIndex: null,
};

describe("useSubtitleTracks downloaded selection", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.listSubtitles.mockReset();
  });

  afterEach(() => {
    document.body.replaceChildren();
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("selects a downloaded track immediately and keeps it through a stale list response", async () => {
    mocks.listSubtitles.mockResolvedValueOnce({
      tracks: [embedded],
      opensubtitlesConfigured: true,
      wyzieConfigured: true,
    });
    let releaseRefresh!: (value: {
      tracks: SubtitleTrack[];
      opensubtitlesConfigured: boolean;
      wyzieConfigured: boolean;
    }) => void;
    mocks.listSubtitles.mockImplementationOnce(() => new Promise((resolve) => {
      releaseRefresh = resolve;
    }));

    let latest!: HookValue;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(Harness, { onValue: (value) => { latest = value; } }));
      });
      await vi.waitFor(() => expect(latest.subtitles).toHaveLength(1));
      await act(async () => latest.selectSubtitle(embedded.id));
      expect(latest.activeSubtitle).toBe(embedded.id);

      await act(async () => {
        void latest.refreshSubtitles(downloaded);
        await Promise.resolve();
      });
      expect(latest.activeSubtitle).toBe(downloaded.id);
      expect(latest.subtitles.some((track) => track.id === downloaded.id)).toBe(true);

      await act(async () => {
        releaseRefresh({
          tracks: [embedded],
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
        });
        await Promise.resolve();
      });
      expect(latest.activeSubtitle).toBe(downloaded.id);
      expect(latest.subtitles.some((track) => track.id === downloaded.id)).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
