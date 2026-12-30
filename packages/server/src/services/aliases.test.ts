import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ConfigManager } from "../config.js";
import type { ScannerService } from "./scanner.js";
import {
  AliasService,
  DOWNLOAD_STABLE_MS,
  isCompletedDownload,
  isJunkDownloadName,
  isUnderIncompleteDir,
  padSeason,
  sanitizeFolderName,
  suggestedAliasPath,
  type AliasLibrary,
} from "./aliases.js";

const libraries: AliasLibrary[] = [
  { id: 1, name: "Movies", type: "movies", path: "/media/Movies" },
  { id: 2, name: "TV", type: "tv", path: "/media/TV Shows" },
];

describe("alias helpers", () => {
  it("skips samples and incomplete downloads", () => {
    expect(isJunkDownloadName("Movie.SAMPLE.mkv")).toBe(true);
    expect(isJunkDownloadName("show.s01e01.sample.mkv")).toBe(true);
    expect(isJunkDownloadName("Movie.mkv.part")).toBe(true);
    expect(isJunkDownloadName("Dune.2021.2160p.mkv")).toBe(false);
  });

  it("sanitizes folder names", () => {
    expect(sanitizeFolderName("Foo/Bar")).toBe("Foo Bar");
    expect(sanitizeFolderName("  ")).toBe("Unknown");
  });

  it("pads season folders", () => {
    expect(padSeason(1)).toBe("01");
    expect(padSeason(12)).toBe("12");
  });
});

describe("isUnderIncompleteDir", () => {
  const root = "/downloads";

  it("flags files inside an incomplete folder", () => {
    expect(
      isUnderIncompleteDir("/downloads/incomplete/show.s01e01.mkv", root),
    ).toBe(true);
    expect(
      isUnderIncompleteDir("/downloads/.incomplete/show.s01e01.mkv", root),
    ).toBe(true);
    expect(
      isUnderIncompleteDir("/downloads/_unpack_/show.s01e01.mkv", root),
    ).toBe(true);
  });

  it("allows files in a normal completed folder", () => {
    expect(
      isUnderIncompleteDir("/downloads/Dance Moms S01/show.s01e01.mkv", root),
    ).toBe(false);
  });
});

describe("isCompletedDownload", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alias-complete-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("treats a settled, fully-written file as complete", () => {
    const file = path.join(tmpDir, "show.s01e01.mkv");
    fs.writeFileSync(file, "video");
    const stat = fs.statSync(file);
    const now = stat.mtimeMs + DOWNLOAD_STABLE_MS + 1000;
    expect(isCompletedDownload(file, stat, now)).toBe(true);
  });

  it("skips a file still being written (recent mtime)", () => {
    const file = path.join(tmpDir, "show.s01e01.mkv");
    fs.writeFileSync(file, "video");
    const stat = fs.statSync(file);
    // "now" is essentially the write time, so it is within the stable window.
    expect(isCompletedDownload(file, stat, stat.mtimeMs)).toBe(false);
  });

  it("skips a file with a sibling incomplete marker", () => {
    const file = path.join(tmpDir, "show.s01e01.mkv");
    fs.writeFileSync(file, "video");
    fs.writeFileSync(`${file}.part`, "");
    const stat = fs.statSync(file);
    const now = stat.mtimeMs + DOWNLOAD_STABLE_MS + 1000;
    expect(isCompletedDownload(file, stat, now)).toBe(false);
  });

  it("skips a zero-byte placeholder", () => {
    const file = path.join(tmpDir, "show.s01e01.mkv");
    fs.writeFileSync(file, "");
    const stat = fs.statSync(file);
    const now = stat.mtimeMs + DOWNLOAD_STABLE_MS + 1000;
    expect(isCompletedDownload(file, stat, now)).toBe(false);
  });
});

describe("suggestedAliasPath", () => {
  it("places movies under Title (Year)", () => {
    const result = suggestedAliasPath(
      "/downloads/Dune.2021.2160p.BluRay.x265.mkv",
      libraries,
    );
    expect(result).toMatchObject({
      kind: "movie",
      title: "Dune",
      year: 2021,
      libraryId: 1,
      libraryName: "Movies",
    });
    expect(result?.aliasPath).toBe(
      path.join("/media/Movies", "Dune (2021)", "Dune.2021.2160p.BluRay.x265.mkv"),
    );
  });

  it("places episodes under Show/Season NN", () => {
    const result = suggestedAliasPath(
      "/downloads/The.Office.S02E01.HDTV.x264.mkv",
      libraries,
    );
    expect(result).toMatchObject({
      kind: "episode",
      title: "The Office",
      season: 2,
      episode: 1,
      libraryId: 2,
      libraryName: "TV",
    });
    expect(result?.aliasPath).toBe(
      path.join(
        "/media/TV Shows",
        "The Office",
        "Season 02",
        "The.Office.S02E01.HDTV.x264.mkv",
      ),
    );
  });

  it("keeps paired-episode files in the TV library", () => {
    const result = suggestedAliasPath(
      "/downloads/SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
      libraries,
    );
    expect(result).toMatchObject({
      kind: "episode",
      title: "SpongeBob SquarePants",
      season: 1,
      episode: 4,
      libraryId: 2,
      libraryName: "TV",
    });
    expect(result?.aliasPath).toBe(
      path.join(
        "/media/TV Shows",
        "SpongeBob SquarePants",
        "Season 01",
        "SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
      ),
    );
  });

  it("returns null when the matching library type is missing", () => {
    expect(
      suggestedAliasPath("/downloads/The.Office.S02E01.mkv", [libraries[0]]),
    ).toBeNull();
  });
});

describe("AliasService automatic download promotion", () => {
  let root: string;
  let downloads: string;
  let movieLibrary: string;
  let tvLibrary: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "alias-auto-"));
    downloads = path.join(root, "downloads");
    movieLibrary = path.join(root, "Movies");
    tvLibrary = path.join(root, "TV Shows");
    fs.mkdirSync(downloads, { recursive: true });
    fs.mkdirSync(movieLibrary, { recursive: true });
    fs.mkdirSync(tvLibrary, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function write(relativePath: string, size = 24): string {
    const file = path.join(downloads, relativePath);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.alloc(size, 1));
    return file;
  }

  it("promotes paired-episode names to TV instead of Movies", async () => {
    const now = Date.now() + 60_000;
    const settledTime = new Date(now - DOWNLOAD_STABLE_MS - 5_000);
    const episode = write(
      "SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
    );
    fs.utimesSync(episode, settledTime, settledTime);

    const scheduleScan = vi.fn();
    const scheduleFileImports = vi.fn();
    const scanner = { scheduleScan, scheduleFileImports } as unknown as ScannerService;
    const configManager = {
      get: () => ({ downloads_dir: downloads }),
    } as unknown as ConfigManager;
    const service = new AliasService(configManager, scanner, async () => [
      { id: 1, name: "Movies", type: "movies", path: movieLibrary },
      { id: 2, name: "TV", type: "tv", path: tvLibrary },
    ]);

    const result = await service.importCompletedDownloads(now);

    const alias = path.join(
      tvLibrary,
      "SpongeBob SquarePants",
      "Season 01",
      path.basename(episode),
    );
    expect(result).toMatchObject({
      created: 1,
      failed: [],
      scannedLibraries: [2],
      incomplete: 0,
    });
    expect(fs.realpathSync(alias)).toBe(fs.realpathSync(episode));
    expect(fs.readdirSync(movieLibrary)).toEqual([]);
    expect(scheduleFileImports).toHaveBeenCalledWith(2, [alias]);
  });

  it("links settled files, queues only the new imports, and leaves active files as pending", async () => {
    const now = Date.now() + 60_000;
    const settledTime = new Date(now - DOWNLOAD_STABLE_MS - 5_000);
    const activeTime = new Date(now - 2_000);

    const episode = write("The.Office.S02E01.HDTV.mkv");
    fs.utimesSync(episode, settledTime, settledTime);

    const movieWithMarker = write("Dune.2021.2160p.mkv");
    const marker = `${movieWithMarker}.part`;
    fs.writeFileSync(marker, "still downloading");
    fs.utimesSync(movieWithMarker, settledTime, settledTime);
    fs.utimesSync(marker, settledTime, settledTime);

    const active = write("Arrival.2016.mkv");
    fs.utimesSync(active, activeTime, activeTime);

    const scheduleScan = vi.fn();
    const scheduleFileImports = vi.fn();
    const scanner = { scheduleScan, scheduleFileImports } as unknown as ScannerService;
    const configManager = {
      get: () => ({ downloads_dir: downloads }),
    } as unknown as ConfigManager;
    const service = new AliasService(configManager, scanner, async () => [
      { id: 1, name: "Movies", type: "movies", path: movieLibrary },
      { id: 2, name: "TV", type: "tv", path: tvLibrary },
    ]);

    const first = await service.importCompletedDownloads(now);

    expect(first).toMatchObject({
      created: 1,
      failed: [],
      scannedLibraries: [2],
      incomplete: 2,
    });
    const alias = path.join(tvLibrary, "The Office", "Season 02", path.basename(episode));
    expect(scheduleScan).not.toHaveBeenCalled();
    expect(scheduleFileImports).toHaveBeenCalledTimes(1);
    expect(scheduleFileImports).toHaveBeenCalledWith(2, [alias]);
    expect(fs.realpathSync(alias)).toBe(fs.realpathSync(episode));
    expect(fs.existsSync(path.join(movieLibrary, "Dune (2021)", path.basename(movieWithMarker)))).toBe(false);
    expect(fs.existsSync(path.join(movieLibrary, "Arrival (2016)", path.basename(active)))).toBe(false);

    const second = await service.importCompletedDownloads(now);
    expect(second).toMatchObject({
      created: 0,
      failed: [],
      scannedLibraries: [],
      alreadyAliased: 1,
      incomplete: 2,
    });
    expect(scheduleScan).not.toHaveBeenCalled();
    expect(scheduleFileImports).toHaveBeenCalledTimes(1);
  });
});
