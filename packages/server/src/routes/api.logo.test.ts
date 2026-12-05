import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppConfig } from "@media-app/shared";
import Fastify from "fastify";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations } from "../db/index.js";
import { libraries, mediaItems, movieFiles, tvEpisodes, tvSeasons, watchProgress } from "../db/schema.js";
import { FanartLogoService } from "../services/fanart-logos.js";
import type { MetadataService } from "../services/metadata.js";
import { revalidateCatalog } from "../services/page-revalidate.js";
import { ScannerService } from "../services/scanner.js";
import { SubtitleService } from "../services/subtitles.js";
import type { ThemeService } from "../services/themes.js";
import { apiRoutes } from "./api.js";

vi.mock("../utils/ffmpeg.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../utils/ffmpeg.js")>(),
  probeFile: vi.fn(async () => null),
}));
vi.mock("../services/page-revalidate.js", () => ({ revalidateCatalog: vi.fn(), revalidateMediaPage: vi.fn() }));

const asset = (name: string) => `https://assets.fanart.tv/fanart/${name}.png`;

describe("clear title logos", () => {
  let app: ReturnType<typeof Fastify>;
  let scanner: ScannerService;
  let cleanup: () => Promise<void>;
  let config: AppConfig;
  let png: Buffer;
  let padded: Buffer;
  const getTvdbId = vi.fn(async () => 9988);
  const fetchMock = vi.fn<typeof fetch>();

  beforeAll(async () => {
    png = await sharp({ create: { width: 2, height: 2, channels: 3, background: "#456" } }).png().toBuffer();
    const pixels = Buffer.alloc(8 * 6 * 4);
    // Hidden RGB in the padding should not affect the crop.
    for (let i = 0; i < pixels.length; i += 4) pixels[i] = 255;
    pixels.set([40, 80, 120, 1], (1 * 8 + 3) * 4);
    pixels.set([0, 40, 90, 255], (2 * 8 + 5) * 4);
    padded = await sharp(pixels, { raw: { width: 8, height: 6, channels: 4 } }).png().toBuffer();
  });

  beforeEach(async () => {
    vi.mocked(revalidateCatalog).mockReset();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media-logo-route-"));
    const { db, sqlite } = runMigrations(":memory:", fileURLToPath(new URL("../../drizzle", import.meta.url)));
    config = { data_dir: dir, metadata: { language: "fr-CA", fanart_api_key: "test-key" } } as AppConfig;
    const movies = path.join(dir, "movies");
    const tv = path.join(dir, "tv");
    const missing = path.join(dir, "missing");
    db.insert(libraries).values([
      { id: 1, name: "Movies", type: "movies", path: movies },
      { id: 2, name: "TV", type: "tv", path: tv },
      { id: 3, name: "Other movies", type: "movies", path: missing },
    ]).run();
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", tmdbId: 36685, title: "The Rocky Horror Picture Show" },
      { id: 2, libraryId: 2, type: "tv", tmdbId: 733, title: "Example Show" },
      { id: 3, libraryId: 3, type: "movie", tmdbId: 50, title: "No logo" },
    ]).run();
    const moviePath = path.join(movies, "The Rocky Horror Picture Show.mkv");
    const otherPath = path.join(missing, "No logo.mkv");
    const pilotPath = path.join(tv, "Example Show", "Season 01", "S01E01.mkv");
    const nextPath = path.join(tv, "Example Show", "Season 01", "S01E02.mkv");
    for (const file of [moviePath, otherPath, pilotPath, nextPath]) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, "video fixture");
    }
    db.insert(movieFiles).values([
      { mediaItemId: 1, filePath: moviePath },
      { mediaItemId: 3, filePath: otherPath },
    ]).run();
    db.insert(tvSeasons).values({ id: 20, mediaItemId: 2, seasonNumber: 1 }).run();
    const durationMs = 30 * 60_000;
    db.insert(tvEpisodes).values([
      { id: 21, seasonId: 20, episodeNumber: 1, filePath: pilotPath, durationMs },
      { id: 22, seasonId: 20, episodeNumber: 2, filePath: nextPath, durationMs },
    ]).run();
    db.insert(watchProgress).values({ itemType: "episode", itemId: 21, positionMs: durationMs, durationMs }).run();

    app = Fastify();
    cleanup = async () => {
      await app.close();
      sqlite.close();
      await fs.rm(dir, { recursive: true, force: true });
    };
    const metadata = {
      isConfigured: () => true,
      getTvdbId,
    } as unknown as MetadataService;
    const themes = {
      hasThemeMusic: () => false,
      shouldAttemptSync: () => false,
      syncThemesForLibrary: vi.fn(),
    } as unknown as ThemeService;
    const logos = new FanartLogoService(config, metadata);
    scanner = new ScannerService(db, { get: () => config } as ConfigManager, metadata, new SubtitleService(db, config), themes, logos);
    await apiRoutes(app, db, config, scanner, metadata, themes, logos);
    fetchMock.mockReset();
    getTvdbId.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await cleanup();
  });

  it("prefers English over the configured locale and replaces the prior cached choice", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "movie-36685-fr.png"), png);

    expect((await app.inject("/api/media/1")).json().logoPath).toBeNull();
    expect((await app.inject("/api/media/1/logo")).statusCode).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock
      .mockResolvedValueOnce(Response.json({
        hdmovielogo: [{ lang: "fr", likes: "99", url: asset("french-hd") }],
        movielogo: [{ lang: "en", likes: "2", url: asset("english").replace("https:", "http:") }],
      }))
      .mockResolvedValueOnce(new Response(new Uint8Array(padded)));
    vi.mocked(revalidateCatalog).mockImplementationOnce(async () => {
      expect(scanner.getActiveScan()?.libraryId).toBe(1);
      expect((await app.inject("/api/media/1")).json().logoPath).toBe("/api/media/1/logo");
    });
    await scanner.scanLibrary(1);
    expect(scanner.getActiveScan()).toBeNull();
    expect(revalidateCatalog).toHaveBeenCalledWith({ refreshLogoPages: true });
    const detail = (await app.inject("/api/media/1")).json();
    const first = await app.inject(detail.logoPath);
    const second = await app.inject(detail.logoPath);
    expect(first.statusCode).toBe(200);
    expect(first.headers["content-type"]).toBe("image/png");
    expect(await sharp(first.rawPayload).metadata()).toMatchObject({ width: 3, height: 2 });
    expect(second.rawPayload).toEqual(first.rawPayload);
    await scanner.scanLibrary(1);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key",
      asset("english"),
    ]);
    expect(getTvdbId).not.toHaveBeenCalled();
  });

  it("trims cached padding without refetching or removing faint visible pixels", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr.png"), padded);

    await scanner.scanLibrary(1);
    const response = await app.inject("/api/media/1/logo");
    expect(response.statusCode).toBe(200);
    const { data, info } = await sharp(response.rawPayload).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 3, height: 2, channels: 4 });
    expect([...data.filter((_, i) => i % 4 === 3)]).toEqual([1, 0, 0, 0, 0, 255]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the most liked English series logo for the next episode, across resolutions", async () => {
    config.metadata.language = "en-US";
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "tv-733-en.png"), png);

    fetchMock
      .mockResolvedValueOnce(Response.json({
        hdtvlogo: [
          { lang: "en", likes: "100", url: "https://example.com/invalid.png" },
          { lang: "en", likes: "10", url: asset("series-logo") },
        ],
        clearlogo: [{ lang: "en", likes: "99", url: asset("series-legacy") }],
      }))
      .mockResolvedValueOnce(new Response(new Uint8Array(png)));
    expect((await app.inject("/api/home")).json().nextEpisodeLogoPath).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    await scanner.scanLibrary(2);
    const home = (await app.inject("/api/home")).json();
    expect(home.continueWatching[0]).toMatchObject({ mediaId: 2, itemId: 22, positionMs: 0 });
    const detail = (await app.inject("/api/media/2?slim=1")).json();
    expect(home.nextEpisodeLogoPath).toBe(detail.logoPath);
    expect((await app.inject(home.nextEpisodeLogoPath)).rawPayload).toEqual(png);
    expect(getTvdbId).toHaveBeenCalledWith(733);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/tv/9988?api_key=test-key",
      asset("series-legacy"),
    ]);
  });

  it("treats missing logos as optional and skips Fanart altogether without a key", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ movieposter: [{ url: asset("poster") }] }));
    await scanner.scanLibrary(3);
    await scanner.scanLibrary(3);
    expect((await app.inject("/api/media/3")).json().logoPath).toBeNull();
    for (let i = 0; i < 2; i++) {
      const response = await app.inject("/api/media/3/logo");
      expect(response.statusCode).toBe(204);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
    config.metadata.fanart_api_key = "";
    await scanner.scanLibrary(1);
    expect((await app.inject("/api/media/1")).json().logoPath).toBeNull();
    expect((await app.inject("/api/home")).json().nextEpisodeLogoPath).toBeNull();
    expect((await app.inject("/api/media/1/logo")).statusCode).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
