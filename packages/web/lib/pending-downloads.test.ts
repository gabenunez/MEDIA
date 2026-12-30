import { describe, expect, it } from "vitest";
import type { PendingDownload } from "@media-app/shared";
import {
  formatBytes,
  groupPendingDownloads,
  pendingDownloadDetail,
  pendingDownloadLabel,
  pendingDownloadTile,
  summarizePendingDownloads,
  tvDownloadStatusPlacement,
} from "./pending-downloads";

function download(overrides: Partial<PendingDownload>): PendingDownload {
  return {
    id: overrides.id ?? "one",
    kind: "movie",
    title: "Movie",
    fileName: "Movie.mkv",
    size: 1024,
    state: "downloading",
    lastActivityAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("pending download presentation", () => {
  it("groups episodes from one series into a single status line", () => {
    const items = [
      download({ id: "e1", kind: "episode", title: "The Office", season: 2, episode: 1, size: 1.5 * 1024 ** 3 }),
      download({ id: "e2", kind: "episode", title: "The Office", season: 2, episode: 2, size: 1.5 * 1024 ** 3 }),
    ];

    const groups = groupPendingDownloads(items);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      label: "The Office · 2 episodes",
      stateLabel: "Downloading",
      sizeLabel: "3.0 GB",
    });
    expect(summarizePendingDownloads(items)).toMatchObject({
      count: 2,
      statusLabel: "Downloading",
      primaryLabel: "The Office · 2 episodes",
      extraCount: 0,
    });
  });

  it("reports mixed states as in progress and preserves remaining movie groups", () => {
    const summary = summarizePendingDownloads([
      download({ id: "m1", title: "Dune", year: 2021, state: "downloading", size: 1024 ** 3 }),
      download({ id: "m2", title: "Arrival", year: 2016, state: "finishing", size: 512 * 1024 ** 2 }),
    ]);

    expect(summary).toMatchObject({
      count: 2,
      statusLabel: "In progress",
      primaryLabel: "Dune (2021) · Arrival (2016)",
      extraCount: 0,
      totalSizeLabel: "1.5 GB",
    });
  });

  it("uses the ribbon on Home and media pages and the inline header on collections", () => {
    expect(tvDownloadStatusPlacement("/")).toBe("ribbon");
    expect(tvDownloadStatusPlacement("/media/3/")).toBe("ribbon");
    expect(tvDownloadStatusPlacement("/browse/")).toBe("inline");
    expect(tvDownloadStatusPlacement("/library/2/")).toBe("inline");
    expect(tvDownloadStatusPlacement("/favorites/movie/")).toBe("inline");
    expect(tvDownloadStatusPlacement("/search/")).toBe("inline");
    expect(tvDownloadStatusPlacement("/settings/")).toBe("inline");
    expect(tvDownloadStatusPlacement("/watch/movie/1/")).toBe("hidden");
  });

  it("formats individual episode and movie labels", () => {
    expect(pendingDownloadLabel(download({
      kind: "episode",
      title: "Severance",
      season: 2,
      episode: 4,
    }))).toBe("Severance · S02E04");
    expect(pendingDownloadLabel(download({ title: "Arrival", year: 2016 }))).toBe("Arrival (2016)");
    expect(formatBytes(512)).toBe("512 B");
  });

  it("builds stable non-linkable catalog tiles with download status", () => {
    const episode = download({
      id: "episode-1",
      kind: "episode",
      title: "The Office",
      season: 2,
      episode: 4,
      libraryId: 7,
      posterPath: "/api/images/w500_office.jpg",
      backdropPath: "/api/images/w1280_office.jpg",
      state: "unpacking",
    });

    const tile = pendingDownloadTile(episode);
    expect(tile).toMatchObject({
      libraryId: 7,
      title: "The Office",
      type: "tv",
      posterPath: "/api/images/w500_office.jpg",
      backdropPath: "/api/images/w1280_office.jpg",
      pendingDownload: episode,
    });
    expect(tile.id).toBeLessThan(0);
    expect(pendingDownloadTile(episode).id).toBe(tile.id);
    expect(pendingDownloadDetail(episode)).toBe("S02E04 · Unpacking");
    expect(pendingDownloadDetail(download({ year: 2021, state: "downloading" }))).toBe("2021 · Downloading");
  });
});
