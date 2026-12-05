import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppConfig } from "@media-app/shared";
import Fastify from "fastify";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/index.js";
import { libraries, mediaItems, tvEpisodes, tvSeasons, watchProgress } from "../db/schema.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { apiRoutes } from "./api.js";

const asset = (name: string) => `https://assets.fanart.tv/fanart/${name}.png`;

describe("clear title logos", () => {
  let app: ReturnType<typeof Fastify>;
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
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media-logo-route-"));
    const { db, sqlite } = runMigrations(":memory:", fileURLToPath(new URL("../../drizzle", import.meta.url)));
    config = { data_dir: dir, metadata: { language: "fr-CA", fanart_api_key: "test-key" } } as AppConfig;
    db.insert(libraries).values([
      { id: 1, name: "Movies", type: "movies", path: path.join(dir, "movies") },
      { id: 2, name: "TV", type: "tv", path: path.join(dir, "tv") },
    ]).run();
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", tmdbId: 36685, title: "The Rocky Horror Picture Show" },
      { id: 2, libraryId: 2, type: "tv", tmdbId: 733, title: "Example Show" },
      { id: 3, libraryId: 1, type: "movie", tmdbId: 50, title: "No logo" },
    ]).run();
    db.insert(tvSeasons).values({ id: 20, mediaItemId: 2, seasonNumber: 1 }).run();
    const durationMs = 30 * 60_000;
    db.insert(tvEpisodes).values([
      { id: 21, seasonId: 20, episodeNumber: 1, filePath: "pilot.mkv", durationMs },
      { id: 22, seasonId: 20, episodeNumber: 2, filePath: "next.mkv", durationMs },
    ]).run();
    db.insert(watchProgress).values({ itemType: "episode", itemId: 21, positionMs: durationMs, durationMs }).run();

    app = Fastify();
    cleanup = async () => {
      await app.close();
      sqlite.close();
      await fs.rm(dir, { recursive: true, force: true });
    };
    await apiRoutes(app, db, config, {} as ScannerService, {
      isConfigured: () => true,
      getTvdbId,
    } as unknown as MetadataService, {
      hasThemeMusic: () => false,
      shouldAttemptSync: () => false,
    } as unknown as ThemeService);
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

    fetchMock
      .mockResolvedValueOnce(Response.json({
        hdmovielogo: [{ lang: "fr", likes: "99", url: asset("french-hd") }],
        movielogo: [{ lang: "en", likes: "2", url: asset("english").replace("https:", "http:") }],
      }))
      .mockResolvedValueOnce(new Response(new Uint8Array(padded)));
    const detail = (await app.inject("/api/media/1")).json();
    const first = await app.inject(detail.logoPath);
    const second = await app.inject(detail.logoPath);
    expect(first.statusCode).toBe(200);
    expect(first.headers["content-type"]).toBe("image/png");
    expect(await sharp(first.rawPayload).metadata()).toMatchObject({ width: 3, height: 2 });
    expect(second.rawPayload).toEqual(first.rawPayload);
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
    for (let i = 0; i < 2; i++) {
      const response = await app.inject("/api/media/3/logo");
      expect(response.statusCode).toBe(204);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
    config.metadata.fanart_api_key = "";
    expect((await app.inject("/api/media/1")).json().logoPath).toBeNull();
    expect((await app.inject("/api/home")).json().nextEpisodeLogoPath).toBeNull();
    expect((await app.inject("/api/media/1/logo")).statusCode).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
