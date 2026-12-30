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

describe("loadTvSeasonsWithEpisodes metadata alignment", () => {
  it("repairs shifted episode titles and stills without exposing file paths", async () => {
    const fixture = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    const { db, sqlite } = fixture;
    const pathFor = (episode: number, title: string) =>
      `/media/TV Shows/Elena Of Avalor/Season 01/Elena.Of.Avalor.S01E${String(episode).padStart(2, "0")}.${title}.AAC2.0.1080p.WEBRip.x265-PoF.mkv`;
    try {
      db.insert(libraries).values({ id: 1, name: "TV", type: "tv", path: "/media/tv" }).run();
      db.insert(mediaItems).values({ id: 361, libraryId: 1, title: "Elena Of Avalor", type: "tv" }).run();
      db.insert(tvSeasons).values({ id: 1, mediaItemId: 361, seasonNumber: 1 }).run();
      db.insert(tvEpisodes).values([
        {
          id: 6738,
          seasonId: 1,
          episodeNumber: 18,
          title: "King of the Carnaval",
          overview: "carnaval overview",
          stillPath: "/api/images/tmdb-18.jpg",
          filePath: pathFor(18, "My.Fair.Naomi"),
        },
        {
          id: 6736,
          seasonId: 1,
          episodeNumber: 19,
          title: "My Fair Naomi",
          overview: "naomi overview",
          stillPath: "/api/images/tmdb-19.jpg",
          filePath: pathFor(19, "Spirit.Monkey.Business"),
        },
        {
          id: 6720,
          seasonId: 1,
          episodeNumber: 20,
          title: "Spirit Monkey Business",
          overview: "spirit overview",
          stillPath: "/api/images/tmdb-20.jpg",
          filePath: pathFor(20, "Wizard-in-Training"),
        },
      ]).run();

      const [season] = await loadTvSeasonsWithEpisodes(db, 361, { profileId: 1 });
      expect(season?.episodes[0]).toMatchObject({
        id: 6738,
        episodeNumber: 18,
        title: "My Fair Naomi",
        overview: "naomi overview",
        stillPath: "/api/images/tmdb-19.jpg",
      });
      expect(season?.episodes[1]).toMatchObject({
        id: 6736,
        episodeNumber: 19,
        title: "Spirit Monkey Business",
        overview: "spirit overview",
        stillPath: "/api/images/tmdb-20.jpg",
      });
      expect(season?.episodes[2]).toMatchObject({
        id: 6720,
        episodeNumber: 20,
        title: "Wizard in Training",
        overview: null,
        stillPath: null,
      });
      expect(season?.episodes[0]).not.toHaveProperty("filePath");

      const [slimSeason] = await loadTvSeasonsWithEpisodes(db, 361, {
        profileId: 1,
        slim: true,
      });
      expect(slimSeason?.episodes[0]).toMatchObject({ title: "My Fair Naomi" });
      expect(slimSeason?.episodes[0]).not.toHaveProperty("overview");
      expect(slimSeason?.episodes[0]).not.toHaveProperty("filePath");
    } finally {
      sqlite.close();
    }
  });
});
