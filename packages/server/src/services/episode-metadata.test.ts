import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../db/index.js";
import { libraries, mediaItems, tvEpisodes, tvSeasons } from "../db/schema.js";
import {
  chooseTmdbEpisodeMetadata,
  episodeTitleFromFilePath,
  reconcileStoredTvEpisodeMetadata,
  resolveStoredEpisodeMetadataByFile,
  type StoredEpisodeMetadataSource,
} from "./episode-metadata.js";

const elenaPath = (episode: number, title: string) =>
  `/media/TV Shows/Elena Of Avalor/Season 01/Elena.Of.Avalor.S01E${String(episode).padStart(2, "0")}.${title}.AAC2.0.1080p.WEBRip.x265-PoF.mkv`;

describe("episode metadata alignment", () => {
  it("extracts the release episode title from a real library path", () => {
    expect(episodeTitleFromFilePath(
      elenaPath(18, "My.Fair.Naomi"),
    )).toBe("My Fair Naomi");
    expect(episodeTitleFromFilePath(
      elenaPath(20, "Wizard-in-Training"),
    )).toBe("Wizard in Training");
  });

  it("selects the TMDB entry by matching release title instead of the shifted number", () => {
    const episodes = [
      { episode_number: 10, name: "The Scepter of Light", still_path: "/10.jpg" },
      { episode_number: 11, name: "Elena and the Secret of Avalor", still_path: "/11.jpg" },
      { episode_number: 12, name: "Navidad", still_path: "/12.jpg" },
      { episode_number: 18, name: "King of the Carnaval", still_path: "/18.jpg" },
      { episode_number: 19, name: "My Fair Naomi", still_path: "/19.jpg" },
      { episode_number: 20, name: "Spirit Monkey Business", still_path: "/20.jpg" },
      { episode_number: 25, name: "Blockheads", still_path: "/25.jpg" },
    ];

    expect(chooseTmdbEpisodeMetadata(episodes, 11, "Navidad")?.episode_number).toBe(12);
    expect(chooseTmdbEpisodeMetadata(episodes, 18, "My Fair Naomi")?.episode_number).toBe(19);
    expect(chooseTmdbEpisodeMetadata(episodes, 19, "Spirit Monkey Business")?.episode_number).toBe(20);
    expect(chooseTmdbEpisodeMetadata(episodes, 25, "Masks of Magic")).toBeUndefined();
  });

  it("keeps number-based matching when the filename has no episode title", () => {
    const episodes = [
      { episode_number: 1, name: "Pilot", still_path: "/1.jpg" },
      { episode_number: 2, name: "Second", still_path: "/2.jpg" },
    ];
    expect(chooseTmdbEpisodeMetadata(episodes, 2, undefined)?.episode_number).toBe(2);
  });

  it("does not confuse a short title with a longer word that starts the same way", () => {
    const episodes = [{ episode_number: 1, name: "Homecoming", still_path: "/1.jpg" }];
    expect(chooseTmdbEpisodeMetadata(episodes, 1, "Home")).toBeUndefined();
  });

  it("keeps stored metadata when minor release-title wording differences agree", () => {
    const rows: StoredEpisodeMetadataSource[] = [{
      id: 1,
      seasonId: 1,
      title: "Pilot",
      overview: "pilot overview",
      stillPath: "/pilot.jpg",
      filePath: "/media/tv/Show/Season 01/Show.S01E01.The.Pilot.1080p.WEB-DL.mkv",
    }];
    expect(resolveStoredEpisodeMetadataByFile(rows).get(1)).toEqual({
      title: "Pilot",
      overview: "pilot overview",
      stillPath: "/pilot.jpg",
    });
  });

  it("repairs already-shifted rows using the title/still pair stored together", () => {
    const rows: StoredEpisodeMetadataSource[] = [
      {
        id: 1,
        seasonId: 1,
        title: "Elena and the Secret of Avalor",
        overview: "special overview",
        stillPath: "/tmdb-11.jpg",
        filePath: elenaPath(11, "Navidad"),
      },
      {
        id: 2,
        seasonId: 1,
        title: "Navidad",
        overview: "navidad overview",
        stillPath: "/tmdb-12.jpg",
        filePath: elenaPath(12, "Olaball"),
      },
      {
        id: 3,
        seasonId: 1,
        title: "Olaball",
        overview: "olaball overview",
        stillPath: "/tmdb-13.jpg",
        filePath: elenaPath(13, "Flight.of.the.Jaquins"),
      },
      {
        id: 4,
        seasonId: 1,
        title: "Flight of the Jaquins",
        overview: "jaquins overview",
        stillPath: "/tmdb-14.jpg",
        filePath: elenaPath(14, "Crystal.in.the.Rough"),
      },
      {
        id: 5,
        seasonId: 1,
        title: "Blockheads",
        overview: "blockheads overview",
        stillPath: "/tmdb-25.jpg",
        filePath: elenaPath(25, "Masks.of.Magic"),
      },
    ];

    const resolved = resolveStoredEpisodeMetadataByFile(rows);
    expect(resolved.get(1)).toEqual({
      title: "Navidad",
      overview: "navidad overview",
      stillPath: "/tmdb-12.jpg",
    });
    expect(resolved.get(2)).toEqual({
      title: "Olaball",
      overview: "olaball overview",
      stillPath: "/tmdb-13.jpg",
    });
    expect(resolved.get(3)).toEqual({
      title: "Flight of the Jaquins",
      overview: "jaquins overview",
      stillPath: "/tmdb-14.jpg",
    });
    expect(resolved.get(4)).toEqual({
      title: "Crystal in the Rough",
      overview: null,
      stillPath: null,
    });
    expect(resolved.get(5)).toEqual({
      title: "Masks of Magic",
      overview: null,
      stillPath: null,
    });
  });

  it("persists alignment once during startup repair", async () => {
    const fixture = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    const { db, sqlite } = fixture;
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
          overview: "carnaval",
          stillPath: "/tmdb-18.jpg",
          filePath: elenaPath(18, "My.Fair.Naomi"),
        },
        {
          id: 6736,
          seasonId: 1,
          episodeNumber: 19,
          title: "My Fair Naomi",
          overview: "naomi",
          stillPath: "/tmdb-19.jpg",
          filePath: elenaPath(19, "Spirit.Monkey.Business"),
        },
        {
          id: 6720,
          seasonId: 1,
          episodeNumber: 20,
          title: "Spirit Monkey Business",
          overview: "spirit",
          stillPath: "/tmdb-20.jpg",
          filePath: elenaPath(20, "Wizard-in-Training"),
        },
      ]).run();

      expect(reconcileStoredTvEpisodeMetadata(db, 1)).toBe(3);
      expect(reconcileStoredTvEpisodeMetadata(db, 1)).toBe(0);

      const repaired = await db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, 6736) });
      expect(repaired).toMatchObject({
        title: "Spirit Monkey Business",
        overview: "spirit",
        stillPath: "/tmdb-20.jpg",
      });
    } finally {
      sqlite.close();
    }
  });
});
