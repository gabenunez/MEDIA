import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../db/index.js";
import {
  libraries,
  mediaItems,
  profiles,
  tvEpisodes,
  tvSeasons,
  watchProgress,
} from "../db/schema.js";
import {
  consolidateSeasonsByNumber,
  loadTvSeasonsWithEpisodes,
} from "./media-detail.js";

describe("consolidateSeasonsByNumber", () => {
  it("shows one season chip when the same season number was stored more than once", () => {
    const seasons = consolidateSeasonsByNumber([
      {
        id: 1,
        seasonNumber: 1,
        name: "Season 1",
        overview: null,
        posterPath: null,
        airDate: null,
        episodes: [{ id: 10, episodeNumber: 1 }],
      },
      {
        id: 6,
        seasonNumber: 6,
        name: "Season 6",
        overview: null,
        posterPath: null,
        airDate: null,
        episodes: [{ id: 20, episodeNumber: 1 }],
      },
      {
        id: 7,
        seasonNumber: 6,
        name: "Season 6",
        overview: "second half",
        posterPath: "/s6.jpg",
        airDate: null,
        episodes: [{ id: 21, episodeNumber: 8 }],
      },
      {
        id: 8,
        seasonNumber: 6,
        name: "Season 6",
        overview: null,
        posterPath: null,
        airDate: null,
        episodes: [{ id: 22, episodeNumber: 3 }],
      },
      {
        id: 9,
        seasonNumber: 6,
        name: "Season 6",
        overview: null,
        posterPath: null,
        airDate: null,
        episodes: [{ id: 23, episodeNumber: 15 }],
      },
    ]);

    expect(seasons.map((season) => season.name)).toEqual(["Season 1", "Season 6"]);
    expect(seasons[1]?.episodes.map((episode) => episode.episodeNumber)).toEqual([
      1, 3, 8, 15,
    ]);
    expect(seasons[1]?.posterPath).toBe("/s6.jpg");
    expect(seasons[1]?.overview).toBe("second half");
  });
});

describe("loadTvSeasonsWithEpisodes progress", () => {
  it("only applies watch progress from the active profile", async () => {
    const fixture = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    const { db, sqlite } = fixture;
    try {
      db.insert(profiles).values({ id: 2, name: "Other", isConfigured: true }).run();
      db.insert(libraries).values({
        id: 1, name: "TV", type: "tv", path: "/media/tv",
      }).run();
      db.insert(mediaItems).values({
        id: 1, libraryId: 1, title: "House", type: "tv",
      }).run();
      db.insert(tvSeasons).values({
        id: 1, mediaItemId: 1, seasonNumber: 1,
      }).run();
      db.insert(tvEpisodes).values([
        { id: 1, seasonId: 1, episodeNumber: 1, filePath: "/media/e1.mkv", durationMs: 1000 },
        { id: 2, seasonId: 1, episodeNumber: 2, filePath: "/media/e2.mkv", durationMs: 1000 },
      ]).run();
      db.insert(watchProgress).values([
        { profileId: 1, itemType: "episode", itemId: 1, positionMs: 1000, durationMs: 1000 },
        { profileId: 2, itemType: "episode", itemId: 2, positionMs: 1000, durationMs: 1000 },
      ]).run();

      const seasons = await loadTvSeasonsWithEpisodes(db, 1, { profileId: 1 });
      expect(seasons[0]?.episodes[0]?.watchProgress).toMatchObject({ positionMs: 1000 });
      expect(seasons[0]?.episodes[1]?.watchProgress).toBeNull();
    } finally {
      sqlite.close();
    }
  });
});
