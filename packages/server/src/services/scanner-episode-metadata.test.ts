import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations } from "../db/index.js";
import { libraries, mediaItems, tvEpisodes, tvSeasons } from "../db/schema.js";
import type { FanartArtworkService } from "./fanart-artwork.js";
import type { MetadataService } from "./metadata.js";
import { ScannerService } from "./scanner.js";
import type { SubtitleService } from "./subtitles.js";
import type { ThemeService } from "./themes.js";

vi.mock("./page-revalidate.js", () => ({
  revalidateCatalog: vi.fn(),
  revalidateMediaPage: vi.fn(),
}));

const epPath = (episode: number, title: string) =>
  `/media/tv/Elena Of Avalor/Season 01/Elena.Of.Avalor.S01E${String(episode).padStart(2, "0")}.${title}.AAC2.0.1080p.WEBRip.x265-PoF.mkv`;

describe("Scanner episode metadata alignment", () => {
  it("uses release titles when a metadata refresh aligns shifted episodes", async () => {
    const fixture = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    const { db, sqlite } = fixture;
    try {
      db.insert(libraries).values({ id: 1, name: "TV", type: "tv", path: "/media/tv" }).run();
      db.insert(mediaItems).values({
        id: 361,
        libraryId: 1,
        title: "Elena Of Avalor",
        type: "tv",
      }).run();
      db.insert(tvSeasons).values({ id: 1, mediaItemId: 361, seasonNumber: 1 }).run();
      db.insert(tvEpisodes).values([
        {
          id: 6738,
          seasonId: 1,
          episodeNumber: 18,
          title: "King of the Carnaval",
          overview: "wrong",
          stillPath: "/api/images/tmdb-18.jpg",
          filePath: epPath(18, "My.Fair.Naomi"),
        },
        {
          id: 6736,
          seasonId: 1,
          episodeNumber: 19,
          title: "My Fair Naomi",
          overview: "naomi",
          stillPath: "/api/images/tmdb-19.jpg",
          filePath: epPath(19, "Spirit.Monkey.Business"),
        },
        {
          id: 6720,
          seasonId: 1,
          episodeNumber: 20,
          title: "Spirit Monkey Business",
          overview: "spirit",
          stillPath: "/api/images/tmdb-20.jpg",
          filePath: epPath(20, "Wizard-in-Training"),
        },
      ]).run();

      const getTvDetails = vi.fn(async () => ({
        id: 900,
        name: "Elena Of Avalor",
        original_name: "Elena Of Avalor",
        overview: "show",
        first_air_date: "2016-07-22",
        poster_path: "/poster.jpg",
        backdrop_path: "/backdrop.jpg",
        genres: [],
        vote_average: 7,
        external_ids: { imdb_id: "tt4529112" },
      }));
      const getTvSeason = vi.fn(async () => ({
        poster_path: "/season.jpg",
        overview: "season",
        air_date: "2016-07-22",
        name: "Season 1",
        episodes: [
          { episode_number: 18, name: "King of the Carnaval", overview: "carnaval", still_path: "/18.jpg" },
          { episode_number: 19, name: "My Fair Naomi", overview: "naomi", still_path: "/19.jpg" },
          { episode_number: 20, name: "Spirit Monkey Business", overview: "spirit", still_path: "/20.jpg" },
        ],
      }));
      const cachePoster = vi.fn(async (path?: string | null) =>
        path ? `/api/images/${path.replace(/^\//, "")}` : null);
      const metadata = {
        isConfigured: () => true,
        getTvDetails,
        getTvSeason,
        cachePoster,
        cacheBackdrop: vi.fn(async () => "/api/images/backdrop.jpg"),
      } as unknown as MetadataService;
      const fanart = {
        syncArtwork: vi.fn(async () => ({ changed: false })),
      } as unknown as FanartArtworkService;
      const themes = {
        syncForMediaItem: vi.fn(async () => undefined),
      } as unknown as ThemeService;
      const scanner = new ScannerService(
        db,
        {} as ConfigManager,
        metadata,
        {} as SubtitleService,
        themes,
        fanart,
      );

      expect(await scanner.applyManualMatch(361, 900)).not.toBeNull();

      const s18 = await db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, 6738) });
      const s19 = await db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, 6736) });
      const s20 = await db.query.tvEpisodes.findFirst({ where: eq(tvEpisodes.id, 6720) });
      expect(s18).toMatchObject({
        title: "My Fair Naomi",
        overview: "naomi",
        stillPath: "/api/images/19.jpg",
      });
      expect(s19).toMatchObject({
        title: "Spirit Monkey Business",
        overview: "spirit",
        stillPath: "/api/images/20.jpg",
      });
      expect(s20).toMatchObject({
        title: "Wizard in Training",
        overview: null,
        stillPath: null,
      });
    } finally {
      sqlite.close();
    }
  });
});
