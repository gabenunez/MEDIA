import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PendingDownload } from "@media-app/shared";
import { AliasManager } from "./alias-manager";

const scanState = vi.hoisted(() => ({ pendingDownloads: [] as PendingDownload[] }));

vi.mock("@/components/scan-status-provider", () => ({
  useScanStatus: () => scanState,
}));

describe("AliasManager pending download summary", () => {
  it("shows one row for multiple episodes of the same series", () => {
    scanState.pendingDownloads = [1, 2, 3].map((episode) => ({
      id: `office-${episode}`,
      kind: "episode",
      title: "The Office",
      season: 2,
      episode,
      libraryId: 2,
      fileName: `The.Office.S02E0${episode}.mkv`,
      size: 1024 ** 3,
      state: "downloading",
      lastActivityAt: "2026-01-01T00:00:00.000Z",
    }));
    try {
      const html = renderToStaticMarkup(createElement(AliasManager, {
        initialPath: "/downloads",
      }));
      expect(html).toContain("1 download card");
      expect(html).toContain("3 media files");
      expect(html).toContain("The Office · 3 episodes");
      expect(html).toContain("Downloading");
      expect(html).toContain("3.0 GB");
      expect(html).not.toContain("The.Office.S02E01.mkv");
    } finally {
      scanState.pendingDownloads = [];
    }
  });
});
