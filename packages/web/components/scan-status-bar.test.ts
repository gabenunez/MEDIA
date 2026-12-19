import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveLibraryScan, PendingDownload } from "@media-app/shared";
import { ScanStatusBar } from "./scan-status-bar";

const state = vi.hoisted(() => ({
  pathname: "/browse",
  activeScan: null as ActiveLibraryScan | null,
  pendingDownloads: [] as PendingDownload[],
}));

vi.mock("next/navigation", () => ({ usePathname: () => state.pathname }));
vi.mock("@/components/scan-status-provider", () => ({
  useScanStatus: () => ({
    activeScan: state.activeScan,
    pendingDownloads: state.pendingDownloads,
  }),
}));

describe("ScanStatusBar", () => {
  beforeEach(() => {
    state.pathname = "/browse";
    state.activeScan = {
      libraryId: 1,
      libraryName: "Movies",
      progress: 42.4,
      status: "running",
      phase: "import",
      message: "Checking video files · 3 of 10",
    };
    state.pendingDownloads = [{
      id: "bear-s03e04",
      kind: "episode",
      title: "The Bear",
      fileName: "The.Bear.S03E04.mkv",
      season: 3,
      episode: 4,
      size: 1_000_000_000,
      state: "downloading",
      lastActivityAt: "2026-12-18T00:00:00.000Z",
    }];
  });

  it("keeps library scan progress on web without showing server download status", () => {
    const html = renderToStaticMarkup(createElement(ScanStatusBar));

    expect(html).toContain("Movies");
    expect(html).toContain("Scanning · 42%");
    expect(html).not.toContain("The Bear");
    expect(html).not.toContain("Downloading");
  });
});
