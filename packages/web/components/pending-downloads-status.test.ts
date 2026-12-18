import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PendingDownload } from "@media-app/shared";
import { PendingDownloadsStatus } from "./pending-downloads-status";

const episodes: PendingDownload[] = [
  {
    id: "e1",
    kind: "episode",
    title: "The Office",
    season: 2,
    episode: 1,
    fileName: "The.Office.S02E01.mkv",
    size: 1.5 * 1024 ** 3,
    state: "downloading",
    lastActivityAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "e2",
    kind: "episode",
    title: "The Office",
    season: 2,
    episode: 2,
    fileName: "The.Office.S02E02.mkv",
    size: 1.5 * 1024 ** 3,
    state: "downloading",
    lastActivityAt: "2026-01-01T00:00:00.000Z",
  },
];

describe("PendingDownloadsStatus", () => {
  it("shows series progress in the web strip", () => {
    const html = renderToStaticMarkup(createElement(PendingDownloadsStatus, { items: episodes }));
    expect(html).toContain("The Office · 2 episodes");
    expect(html).toContain("Downloading · 3.0 GB");
    expect(html).toContain('role="status"');
  });

  it("keeps the TV ribbon outside the D-pad focus graph", () => {
    const html = renderToStaticMarkup(createElement(PendingDownloadsStatus, {
      items: episodes,
      variant: "tv",
    }));
    expect(html).toContain("tv-pending-downloads");
    expect(html).toContain("The Office · 2 episodes");
    expect(html).toContain("Downloading · 3.0 GB");
    expect(html).not.toContain("data-tv-item");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });
});
