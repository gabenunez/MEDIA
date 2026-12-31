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

function weakResultsForFile(fileId: number, count: number): SubtitleSearchResult[] {
  return Array.from({ length: count }, (_, index) => ({
    ...weakResults[index % weakResults.length]!,
    id: `weak-${fileId}-${index}`,
    fileId: 100 + index,
    release: `Dance.Moms.A.New.Era.S01E06.Option.${index + 1}`,
    fileName: `Dance.Moms.A.New.Era.S01E06.Option.${index + 1}.srt`,
    downloadToken: `weak-token-${fileId}-${index}`,
  }));
}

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

      const scroller = container.querySelector<HTMLElement>(".tv-subtitle-search-results")!;
      expect(scroller.hasAttribute("data-tv-scroll-viewport")).toBe(true);
      expect(scroller.hasAttribute("data-tv-whole-list")).toBe(false);
      const resultList = scroller.querySelector<HTMLElement>(".tv-subtitle-search-list")!;
      expect(resultList.hasAttribute("data-tv-whole-list")).toBe(false);
      expect(resultList.className).toContain("gap-1.5");
      const resultButtons = container.querySelectorAll<HTMLButtonElement>(".tv-subtitle-search-result");
      expect(resultList.children).toHaveLength(2);
      expect([...resultList.children]).toEqual([...resultButtons]);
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

  it("renders every returned weak option and resets the list after another Search", async () => {
    const initialResults = weakResultsForFile(4588, 10);
    const refreshedResults = weakResultsForFile(4589, 3);
    mocks.searchSubtitles
      .mockResolvedValueOnce({
        results: initialResults,
        context: {
          title: "Dance Moms: A New Era",
          type: "episode",
          seasonNumber: 1,
          episodeNumber: 6,
        },
      })
      .mockResolvedValueOnce({
        results: refreshedResults,
        context: {
          title: "Dance Moms: A New Era",
          type: "episode",
          seasonNumber: 1,
          episodeNumber: 6,
        },
      });

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4588,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          onDownloaded: vi.fn(),
          tv: true,
        }));
        await Promise.resolve();
      });

      const resultButtons = () => container.querySelectorAll<HTMLButtonElement>(
        ".tv-subtitle-search-result",
      );
      await vi.waitFor(() => expect(resultButtons()).toHaveLength(10));
      expect(container.textContent).toContain("No strong match found · 10 options available");
      expect([...resultButtons()].every((button) => !button.disabled)).toBe(true);

      const scroller = container.querySelector<HTMLElement>(".tv-subtitle-search-results")!;
      scroller.scrollTop = 480;
      const searchButton = [...container.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent?.trim() === "Search");
      expect(searchButton).not.toBeUndefined();

      await act(async () => searchButton?.click());
      await vi.waitFor(() => expect(resultButtons()).toHaveLength(3));

      expect(container.textContent).toContain("No strong match found · 3 options available");
      expect(container.textContent).toContain("Option.1");
      expect(container.textContent).toContain("Option.3");
      expect([...resultButtons()].every((button) => !button.disabled)).toBe(true);
      expect(scroller.scrollTop).toBe(0);
      expect(mocks.searchSubtitles).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("focuses and reveals results without waiting for animation frames", async () => {
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    mocks.searchSubtitles.mockResolvedValue({
      results: weakResults,
      context: {
        title: "Dance Moms: A New Era",
        type: "episode",
        seasonNumber: 1,
        episodeNumber: 7,
      },
    });

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4589,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          onDownloaded: vi.fn(),
          tv: true,
        }));
        await Promise.resolve();
        await Promise.resolve();
      });

      await vi.waitFor(() => {
        expect(container.querySelectorAll(".tv-subtitle-search-result")).toHaveLength(2);
      });
      const resultButtons = container.querySelectorAll<HTMLButtonElement>(
        ".tv-subtitle-search-result",
      );
      expect(mocks.focusTvItem).toHaveBeenCalledWith(resultButtons[0]);
      expect(container.querySelector<HTMLElement>(".tv-subtitle-search-results")?.scrollTop).toBe(0);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("uses the profile language for subtitle search by default", async () => {
    mocks.searchSubtitles.mockResolvedValue({ results: weakResults });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4588,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          defaultLanguage: "pt-BR",
          onDownloaded: vi.fn(),
          tv: true,
        }));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(mocks.searchSubtitles).toHaveBeenCalledWith(4588, "episode", "pt");
      });
      const languageButton = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Subtitle language: Portuguese"]',
      );
      expect(languageButton).not.toBeNull();
      expect(languageButton?.textContent).toContain("Portuguese");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("searches immediately when the user selects another language on web", async () => {
    mocks.searchSubtitles.mockResolvedValue({ results: weakResults });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4588,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          defaultLanguage: "en",
          onDownloaded: vi.fn(),
        }));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(mocks.searchSubtitles).toHaveBeenCalledWith(4588, "episode", "en");
      });
      const select = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Subtitle language"]',
      )!;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setter?.call(select, "es");
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await vi.waitFor(() => {
        expect(mocks.searchSubtitles).toHaveBeenLastCalledWith(4588, "episode", "es");
      });
      expect(select.selectedOptions[0]?.textContent).toBe("Spanish");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("filters initial results to the selected language", async () => {
    mocks.searchSubtitles.mockResolvedValue({
      results: [
        ...weakResults,
        {
          ...weakResults[0]!,
          id: "french-option",
          language: "fr",
          release: "Option française",
          fileName: "Option.francaise.srt",
          downloadToken: "french-token",
        },
      ],
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4588,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          defaultLanguage: "en",
          onDownloaded: vi.fn(),
          tv: true,
        }));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(container.querySelectorAll(".tv-subtitle-search-result")).toHaveLength(2);
      });
      expect(container.textContent).not.toContain("Option française");
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("lets Android TV users choose a language with the D-pad picker", async () => {
    mocks.searchSubtitles.mockResolvedValue({ results: weakResults });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(SubtitleSearchDialog, {
          open: true,
          onClose: vi.fn(),
          fileId: 4588,
          type: "episode",
          opensubtitlesConfigured: true,
          wyzieConfigured: true,
          defaultLanguage: "en",
          onDownloaded: vi.fn(),
          tv: true,
        }));
        await Promise.resolve();
      });
      await vi.waitFor(() => {
        expect(mocks.searchSubtitles).toHaveBeenCalledWith(4588, "episode", "en");
      });

      const trigger = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Subtitle language: English"]',
      )!;
      await act(async () => trigger.click());
      const options = [
        ...container.querySelectorAll<HTMLButtonElement>(".tv-subtitle-language-option"),
      ];
      expect(options).toHaveLength(31);
      expect(options.find((option) => option.textContent?.trim() === "Spanish")).toBeDefined();

      const spanish = options.find((option) => option.textContent?.trim() === "Spanish")!;
      await act(async () => spanish.click());
      await vi.waitFor(() => {
        expect(mocks.searchSubtitles).toHaveBeenLastCalledWith(4588, "episode", "es");
      });
      expect(container.querySelector(
        'button[aria-label="Subtitle language: Spanish"]',
      )).not.toBeNull();
      expect(container.querySelector(".tv-subtitle-language-grid")).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("keeps newer results when an earlier search fails after the dialog reopens", async () => {
    let rejectEarlier!: (reason?: unknown) => void;
    mocks.searchSubtitles
      .mockImplementationOnce(() => new Promise((_, reject) => {
        rejectEarlier = reject;
      }))
      .mockResolvedValueOnce({
        results: weakResults,
        context: {
          title: "Dance Moms: A New Era",
          type: "episode",
          seasonNumber: 1,
          episodeNumber: 4,
        },
      });

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const render = (open: boolean) => act(async () => {
      root.render(createElement(SubtitleSearchDialog, {
        open,
        onClose: vi.fn(),
        fileId: 4588,
        type: "episode",
        opensubtitlesConfigured: true,
        wyzieConfigured: true,
        onDownloaded: vi.fn(),
        tv: true,
      }));
      await Promise.resolve();
    });
    try {
      await render(true);
      await vi.waitFor(() => expect(mocks.searchSubtitles).toHaveBeenCalledTimes(1));
      await render(false);
      await render(true);
      await vi.waitFor(() => expect(mocks.searchSubtitles).toHaveBeenCalledTimes(2));

      const resultButtons = () => container.querySelectorAll<HTMLButtonElement>(
        ".tv-subtitle-search-result",
      );
      await vi.waitFor(() => expect(resultButtons()).toHaveLength(2));

      await act(async () => {
        rejectEarlier(new Error("Earlier search failed"));
        await Promise.resolve();
      });
      expect(resultButtons()).toHaveLength(2);
      expect(container.textContent).not.toContain("Earlier search failed");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
