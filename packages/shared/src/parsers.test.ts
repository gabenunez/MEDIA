import { describe, expect, it } from "vitest";
import {
  getFileExtension,
  isExcludedFromVideoProbe,
  isUnknownVideoCandidate,
  isVideoFile,
  parseMovieFilename,
} from "./parsers/movie.js";
import {
  extractShowFolder,
  parseEpisodeFilename,
  parseEpisodeFromPath,
  resolveShowDirectory,
} from "./parsers/tv.js";

describe("parseMovieFilename", () => {
  it("extracts title and year from common release names", () => {
    expect(parseMovieFilename("The Matrix (1999).mkv")).toEqual({
      title: "The Matrix",
      year: 1999,
      rawFilename: "The Matrix (1999).mkv",
    });
  });

  it("strips quality tags from the title", () => {
    expect(parseMovieFilename("Dune.2021.2160p.BluRay.x265.mkv")).toEqual({
      title: "Dune",
      year: 2021,
      rawFilename: "Dune.2021.2160p.BluRay.x265.mkv",
    });
  });

  it("keeps years that are part of the title when a release year follows", () => {
    expect(parseMovieFilename("Blade Runner 2049 (2017).mkv")).toMatchObject({
      title: "Blade Runner 2049", year: 2017,
    });
  });
});

describe("file type helpers", () => {
  it("detects video and excluded extensions", () => {
    expect(isVideoFile("movie.mkv")).toBe(true);
    expect(getFileExtension("movie.MKV")).toBe(".mkv");
    expect(isExcludedFromVideoProbe("poster.jpg")).toBe(true);
  });

  it("flags large unknown files as probe candidates", () => {
    expect(isUnknownVideoCandidate("sample.dat", 2 * 1024 * 1024)).toBe(true);
    expect(isUnknownVideoCandidate("sample.dat", 1000)).toBe(false);
    expect(isUnknownVideoCandidate("sample.nfo", 2 * 1024 * 1024)).toBe(false);
  });
});

describe("parseEpisodeFromPath", () => {
  const libraryRoot = "/media/tv";

  it("parses standard SxxExx filenames", () => {
    expect(
      parseEpisodeFromPath(
        "/media/tv/Breaking Bad/Season 01/Breaking.Bad.S01E02.mkv",
        libraryRoot,
      ),
    ).toEqual({
      showName: "Breaking Bad",
      season: 1,
      episode: 2,
      rawFilename: "Breaking.Bad.S01E02.mkv",
      filePath: "/media/tv/Breaking Bad/Season 01/Breaking.Bad.S01E02.mkv",
    });
  });

  it("keeps the show identity separate from the release episode title", () => {
    expect(
      parseEpisodeFromPath(
        "/media/tv/Elena Of Avalor/Season 01/Elena.Of.Avalor.S01E18.My.Fair.Naomi.AAC2.0.1080p.WEBRip.x265-PoF.mkv",
        libraryRoot,
      ),
    ).toMatchObject({
      showName: "Elena Of Avalor",
      season: 1,
      episode: 18,
      episodeTitle: "My Fair Naomi",
    });
  });

  it("groups paired episodes under their show and strips the full marker", () => {
    expect(
      parseEpisodeFromPath(
        "/media/tv/SpongeBob SquarePants/Season 01/SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
        libraryRoot,
      ),
    ).toMatchObject({
      showName: "SpongeBob SquarePants",
      season: 1,
      episode: 4,
      episodeTitle: "Bubblestand Ripped Pants",
    });
  });

  it("returns null when no episode number is found", () => {
    expect(
      parseEpisodeFromPath("/media/tv/Breaking Bad/Season 01/pilot.mkv", libraryRoot),
    ).toBeNull();
  });

  it.each([
    "Little Women (2017)/Season 01/Little.Women.S01E02.mkv",
    "Little Women [2017]/Little.Women.S01E02.mkv",
    "Little Women/Little.Women.2017.S01E02.mkv",
    "Little.Women.2017.S01E02.mkv",
  ])("preserves the premiere year in %s", (relativePath) => {
    expect(parseEpisodeFromPath(`${libraryRoot}/${relativePath}`, libraryRoot)).toMatchObject({
      showName: "Little Women", showYear: 2017, season: 1, episode: 2,
    });
  });
});

describe("parseEpisodeFilename", () => {
  it("parses torrent-style SxxExx names without library folders", () => {
    expect(parseEpisodeFilename("The.Office.S02E01.HDTV.x264.mkv")).toEqual({
      showName: "The Office",
      season: 2,
      episode: 1,
    });
  });

  it.each([
    ["SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv", 1, 4],
    ["SpongeBob SquarePants S01E04-E05 Bubblestand - Ripped Pants.mkv", 1, 4],
    ["SpongeBob SquarePants S01E04-05 Bubblestand - Ripped Pants.mkv", 1, 4],
    ["SpongeBob SquarePants S01E01-E02-E03 Help Wanted.mkv", 1, 1],
    ["SpongeBob SquarePants 1x04x05 Bubblestand - Ripped Pants.mkv", 1, 4],
  ])("parses multi-episode filename %s", (filename, season, episode) => {
    expect(parseEpisodeFilename(filename)).toMatchObject({
      showName: "SpongeBob SquarePants",
      season,
      episode,
    });
  });

  it("does not treat a trailing quality token as another episode", () => {
    expect(parseEpisodeFilename("Show S01E04.1080p.mkv")).toMatchObject({
      showName: "Show",
      season: 1,
      episode: 4,
    });
  });

  it("returns null for movies", () => {
    expect(parseEpisodeFilename("Dune.2021.2160p.BluRay.x265.mkv")).toBeNull();
  });
});

describe("show path helpers", () => {
  const libraryRoot = "/media/tv";

  it("extracts show folder names", () => {
    expect(
      extractShowFolder(
        "/media/tv/The Office/Season 2/The.Office.S02E01.mkv",
        libraryRoot,
      ),
    ).toBe("The Office");
  });

  it("resolves show directory paths", () => {
    expect(
      resolveShowDirectory(
        "/media/tv/The Office/Season 2/The.Office.S02E01.mkv",
        libraryRoot,
      ),
    ).toBe("/media/tv/The Office");
  });
});
