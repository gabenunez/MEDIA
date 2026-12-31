import { describe, expect, it } from "vitest";
import type { PendingDownload } from "@media-app/shared";
import {
  formatBytes,
  groupPendingDownloads,
  pendingDownloadDetail,
  pendingDownloadLabel,
  pendingDownloadTile,
  pendingDownloadTiles,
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

  it("counts overflow by series instead of by pending episode file", () => {
    const summary = summarizePendingDownloads([
      download({ id: "office-1", kind: "episode", title: "The Office", episode: 1 }),
      download({ id: "office-2", kind: "episode", title: "The Office", episode: 2 }),
      download({ id: "severance-1", kind: "episode", title: "Severance", episode: 1 }),
      download({ id: "severance-2", kind: "episode", title: "Severance", episode: 2 }),
      download({ id: "office-uk-1", kind: "episode", title: "The Office UK", episode: 1 }),
    ]);

    expect(summary.extraCount).toBe(1);
    expect(summary.primaryLabel).toBe("The Office · 2 episodes · Severance · 2 episodes");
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

  it("condenses multiple episodes of one series into one stable catalog tile", () => {
    const items = [
      download({
        id: "e1",
        kind: "episode",
        title: "The Office",
        season: 2,
        episode: 1,
        libraryId: 2,
        state: "downloading",
      }),
      download({
        id: "e2",
        kind: "episode",
        title: "The Office",
        season: 2,
        episode: 2,
        libraryId: 2,
        state: "finishing",
        posterPath: "/api/images/w500_office.jpg",
      }),
    ];

    const tiles = pendingDownloadTiles(items);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({
      libraryId: 2,
      title: "The Office",
      type: "tv",
      posterPath: "/api/images/w500_office.jpg",
      pendingDownloadDisplay: {
        id: "episode:the office",
        stateLabel: "In progress",
        detail: "2 episodes · In progress",
      },
    });
    expect(tiles[0].id).toBeLessThan(0);
    expect(tiles[0].id).toBe(pendingDownloadTiles([...items].reverse())[0].id);
  });

  it("keeps movies separate while grouping each TV series", () => {
    const tiles = pendingDownloadTiles([
      download({ id: "m1", title: "Dune", year: 2021 }),
      download({ id: "tv1", kind: "episode", title: "Severance", season: 2, episode: 1 }),
      download({ id: "tv2", kind: "episode", title: "Severance", season: 2, episode: 2 }),
      download({ id: "tv3", kind: "episode", title: "The Office", season: 2, episode: 1 }),
    ]);

    expect(tiles.map((tile) => tile.title)).toEqual(["Dune", "Severance", "The Office"]);
    expect(tiles.map((tile) => tile.pendingDownloadDisplay?.detail)).toEqual([
      undefined,
      "2 episodes · Downloading",
      undefined,
    ]);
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
