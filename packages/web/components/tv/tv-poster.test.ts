import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PendingDownload } from "@media-app/shared";
import { pendingDownloadTile, pendingDownloadTiles } from "@/lib/pending-downloads";
import { TvPoster } from "./tv-poster";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

describe("TvPoster pending downloads", () => {
  it("renders a visible non-focusable card with state and no media link", () => {
    const pending: PendingDownload = {
      id: "download-1",
      kind: "episode",
      title: "The Office",
      season: 2,
      episode: 4,
      libraryId: 2,
      posterPath: "/api/images/w500_office.jpg",
      backdropPath: "/api/images/w1280_office.jpg",
      fileName: "The.Office.S02E04.mkv",
      size: 2 * 1024 ** 3,
      state: "downloading",
      lastActivityAt: "2026-01-01T00:00:00.000Z",
    };
    const html = renderToStaticMarkup(createElement(TvPoster, {
      item: pendingDownloadTile(pending),
      layout: "grid",
    }));

    expect(html).toContain("data-tv-pending-download=\"download-1\"");
    expect(html).toContain("The Office");
    expect(html).toContain("S02E04 · Downloading");
    expect(html).toContain("/api/images/w500_office.jpg");
    expect(html).toContain("tv-pending-download-progress");
    expect(html).not.toContain("data-tv-item");
    expect(html).not.toContain("href=");
  });

  it("renders one series card with its episode count and combined state", () => {
    const episodes: PendingDownload[] = [1, 2, 3].map((episode) => ({
      id: `download-${episode}`,
      kind: "episode",
      title: "The Office",
      season: 2,
      episode,
      libraryId: 2,
      posterPath: "/api/images/w500_office.jpg",
      fileName: `The.Office.S02E0${episode}.mkv`,
      size: 1024 ** 3,
      state: "downloading",
      lastActivityAt: "2026-01-01T00:00:00.000Z",
    }));
    const html = renderToStaticMarkup(createElement(TvPoster, {
      item: pendingDownloadTiles(episodes)[0],
      layout: "grid",
    }));

    expect(html).toContain('data-tv-pending-download="episode:the office"');
    expect(html).toContain("3 episodes · Downloading");
    expect(html).not.toContain("S02E01 · Downloading");
    expect(html).not.toContain("data-tv-item");
  });
});
