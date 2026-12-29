import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubtitleSearchResult } from "@/lib/api";
import { SubtitleSearchDialog } from "./subtitle-search-dialog";

const mocks = vi.hoisted(() => ({
  searchSubtitles: vi.fn(),
  downloadSubtitle: vi.fn(),
  focusTvItem: vi.fn(),
  focusFirstWatchMenuItem: vi.fn(() => true),
}));

vi.mock("@/lib/api", () => ({
  api: {
    searchSubtitles: mocks.searchSubtitles,
    downloadSubtitle: mocks.downloadSubtitle,
  },
}));

vi.mock("@/lib/tv-focus", () => ({
  focusTvItem: mocks.focusTvItem,
  focusFirstWatchMenuItem: mocks.focusFirstWatchMenuItem,
}));

const weakResults: SubtitleSearchResult[] = [
  {
    id: "weak-1",
    fileId: 101,
    language: "en",
    release: "Dance.Moms.A.New.Era.S01E04.HULU.WEB.h264-EDITH.en[cc]",
    downloadCount: 12,
    hearingImpaired: true,
    fileName: "Dance.Moms.A.New.Era.S01E04.HULU.WEB.h264-EDITH.en[cc].srt",
    provider: "wyzie",
    sourceLabel: "Wyzie · OpenSubtitles",
    downloadToken: "weak-token-1",
    matchConfidence: "unverified",
    matchScore: 0,
    matchReasons: [],
  },
  {
    id: "weak-2",
    fileId: 202,
    language: "en",
    release: "English",
    downloadCount: 8,
    hearingImpaired: false,
    fileName: "English.srt",
    provider: "opensubtitles",
    sourceLabel: "OpenSubtitles",
    downloadToken: "weak-token-2",
    matchConfidence: "mismatch",
    matchScore: -10,
    matchReasons: ["Frame rate differs: subtitle 25 fps, video 23.976 fps"],
  },
];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.searchSubtitles.mockReset();
  mocks.downloadSubtitle.mockReset();
  mocks.focusTvItem.mockReset();
  mocks.focusFirstWatchMenuItem.mockClear();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("SubtitleSearchDialog TV fallback", () => {
  it("shows weak results under No strong match found and makes them selectable", async () => {
    mocks.searchSubtitles.mockResolvedValue({
      results: weakResults,
      context: {
        title: "Dance Moms: A New Era",
        type: "episode",
        seasonNumber: 1,
        episodeNumber: 4,
      },
    });
    mocks.downloadSubtitle.mockResolvedValue({
      track: {
        id: 51,
        language: "English",
        label: "English",
        source: "wyzie",
      },
      timing: null,
    });
    const onDownloaded = vi.fn();

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4585,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          onDownloaded,
          tv: true,
        }));
        await Promise.resolve();
      });

      await vi.waitFor(() => {
        expect(container.textContent).toContain("No strong match found");
      });
      expect(container.textContent).toContain("Dance.Moms.A.New.Era.S01E04.HULU.WEB.h264-EDITH.en[cc]");
      expect(container.textContent).toContain("Unverified");
      expect(container.textContent).toContain("Frame rate differs");

      const resultButtons = container.querySelectorAll<HTMLButtonElement>(".tv-subtitle-search-result");
      expect(resultButtons).toHaveLength(2);
      await vi.waitFor(() => {
        expect(mocks.focusTvItem).toHaveBeenCalledWith(resultButtons[0]);
      });

      await act(async () => resultButtons[0]?.click());
      await vi.waitFor(() => expect(onDownloaded).toHaveBeenCalledTimes(1));
      expect(mocks.downloadSubtitle).toHaveBeenCalledWith({
        fileId: 4585,
        type: "episode",
        provider: "wyzie",
        downloadToken: "weak-token-1",
      });
    } finally {
      await act(async () => root.unmount());
    }
  });
});
