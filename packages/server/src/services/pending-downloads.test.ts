import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ConfigManager } from "../config.js";
import { DOWNLOAD_STABLE_MS } from "./download-files.js";
import {
  assignPendingDownloadLibraries,
  PendingDownloadsService,
} from "./pending-downloads.js";

function managerFor(root: string | undefined): ConfigManager {
  return {
    get: () => ({ downloads_dir: root }),
  } as unknown as ConfigManager;
}

describe("PendingDownloadsService", () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "pending-downloads-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function write(relativePath: string, size = 12): string {
    const file = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(size, 1));
    return file;
  }

  it("reports marker files with readable metadata and never exposes an absolute path", async () => {
    write("Dune.2021.2160p.mkv.part", 64);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    const items = await service.list();

    expect(items).toEqual([
      expect.objectContaining({
        kind: "movie",
        title: "Dune",
        year: 2021,
        fileName: "Dune.2021.2160p.mkv",
        size: 64,
        state: "downloading",
      }),
    ]);
    expect(JSON.stringify(items)).not.toContain(root);
  });

  it("deduplicates a video and its sibling marker and keeps the largest size", async () => {
    write("The.Office.S02E01.HDTV.mkv", 10);
    write("The.Office.S02E01.HDTV.mkv.part", 25);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    const items = await service.list();

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "episode",
      title: "The Office",
      season: 2,
      episode: 1,
      fileName: "The.Office.S02E01.HDTV.mkv",
      size: 25,
      state: "downloading",
    });
  });

  it("includes hidden incomplete folders, distinguishes unpacking, and ignores failed or sample files", async () => {
    write(".incomplete/Movie.2024.mkv", 30);
    write("_unpack_/Archive.2020.mkv", 40);
    write(".failed/Broken.2023.mkv", 50);
    write("Movie.2024/Sample/Movie.2024.sample.mkv", 5);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    const items = await service.list();

    expect(items.map((item) => ({
      title: item.title,
      state: item.state,
    }))).toEqual(expect.arrayContaining([
      { title: "Movie", state: "downloading" },
      { title: "Archive", state: "unpacking" },
    ]));
    expect(items).toHaveLength(2);
    expect(items.some((item) => item.title === "Broken")).toBe(false);
  });

  it("shows an actively written file as downloading, then finishing once it settles", async () => {
    const file = write("Recent.Movie.2024.mkv", 80);
    const stat = fs.statSync(file);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    expect(await service.list(stat.mtimeMs)).toEqual([
      expect.objectContaining({ title: "Recent Movie", state: "downloading" }),
    ]);
    expect(await service.list(stat.mtimeMs + 3_000)).toEqual([
      expect.objectContaining({ title: "Recent Movie", state: "finishing" }),
    ]);
    expect(await service.list(stat.mtimeMs + DOWNLOAD_STABLE_MS + 1_000)).toEqual([]);
  });

  it("keeps an unstable final file in downloading while its size changes", async () => {
    const file = write("Growing.Movie.2024.mkv", 80);
    const stat = fs.statSync(file);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    expect(await service.list(stat.mtimeMs)).toEqual([
      expect.objectContaining({ state: "downloading" }),
    ]);
    fs.appendFileSync(file, Buffer.alloc(40, 2));
    fs.utimesSync(file, stat.atime, new Date(stat.mtimeMs + 1_000));
    expect(await service.list(stat.mtimeMs + 3_000)).toEqual([
      expect.objectContaining({ size: 120, state: "downloading" }),
    ]);
  });

  it("parses episodes from their show and season folders when the filename has no episode tag", async () => {
    write("The.Office/Season 02/Episode 3.mkv.part", 14);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    expect(await service.list()).toEqual([
      expect.objectContaining({
        kind: "episode",
        title: "The Office",
        season: 2,
        episode: 3,
      }),
    ]);
  });

  it("refreshes after the download completes and clears stale cache entries", async () => {
    const marker = write("Cleanup.Test.2022.mkv.part", 20);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 0 });

    expect(await service.list()).toHaveLength(1);
    fs.rmSync(marker);
    expect(await service.list()).toEqual([]);
  });

  it("briefly caches scans and invalidates when the configured folder changes", async () => {
    write("First.Movie.2020.mkv.part", 10);
    const service = new PendingDownloadsService(managerFor(root), { cacheTtlMs: 5_000 });
    const first = await service.list(1_000);
    write("Second.Movie.2021.mkv.part", 10);
    expect(await service.list(2_000)).toHaveLength(first.length);

    const other = fs.mkdtempSync(path.join(os.tmpdir(), "pending-downloads-other-"));
    try {
      fs.writeFileSync(path.join(other, "Third.Movie.2023.mkv.part"), "video");
      const switched = new PendingDownloadsService(managerFor(other), { cacheTtlMs: 5_000 });
      expect(await switched.list(1_000)).toEqual([
        expect.objectContaining({ title: "Third Movie", year: 2023 }),
      ]);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });

  it("returns an empty list when no readable download folder is configured", async () => {
    const unconfigured = new PendingDownloadsService(managerFor(undefined), { cacheTtlMs: 0 });
    expect(await unconfigured.list()).toEqual([]);

    const missing = new PendingDownloadsService(managerFor(path.join(root, "missing")), { cacheTtlMs: 0 });
    expect(await missing.list()).toEqual([]);
  });
});

describe("assignPendingDownloadLibraries", () => {
  it("maps movies and episodes to their first matching library", () => {
    const items = [
      {
        id: "m1",
        kind: "movie" as const,
        title: "Arrival",
        year: 2016,
        fileName: "Arrival.2016.mkv",
        size: 10,
        state: "downloading" as const,
        lastActivityAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "e1",
        kind: "episode" as const,
        title: "The Office",
        season: 2,
        episode: 1,
        fileName: "The.Office.S02E01.mkv",
        size: 12,
        state: "finishing" as const,
        lastActivityAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    const assigned = assignPendingDownloadLibraries(items, [
      { id: 8, type: "tv" },
      { id: 3, type: "movies" },
      { id: 9, type: "movies" },
    ]);

    expect(assigned.map((item) => [item.id, item.libraryId])).toEqual([
      ["m1", 3],
      ["e1", 8],
    ]);
    expect(assignPendingDownloadLibraries(items, [{ id: 8, type: "tv" }])[0].libraryId).toBeNull();
  });
});
