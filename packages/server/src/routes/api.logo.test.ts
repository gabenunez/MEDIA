import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppConfig } from "@media-app/shared";
import Fastify from "fastify";
import sharp from "sharp";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles, tvEpisodes, tvSeasons, watchProgress } from "../db/schema.js";
import { FanartArtworkService } from "../services/fanart-artwork.js";
import { MetadataService } from "../services/metadata.js";
import { revalidateCatalog } from "../services/page-revalidate.js";
import { ScannerService } from "../services/scanner.js";
import { PendingDownloadsService } from "../services/pending-downloads.js";
import { SubtitleService } from "../services/subtitles.js";
import type { ThemeService } from "../services/themes.js";
import type { ThumbnailBackfill } from "../services/thumbnail-backfill.js";
import { apiRoutes } from "./api.js";
import { settingsRoutes } from "./settings.js";
import { streamRoutes } from "./stream.js";

vi.mock("../utils/ffmpeg.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../utils/ffmpeg.js")>(),
  probeFile: vi.fn(async () => null),
  checkFfmpegAvailable: vi.fn(async () => true),
}));
vi.mock("../services/page-revalidate.js", () => ({ revalidateCatalog: vi.fn(), revalidateMediaPage: vi.fn() }));

const asset = (name: string) => `https://assets.fanart.tv/fanart/${name}.png`;
const ARTWORK_TEST_TIMEOUT_MS = 20_000;
const ARTWORK_STATUS_WAIT_MS = 15_000;

function holdLookup() {
  let finish!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { finish = resolve; });
  return { response, finish };
}

function logoFixture(color: number | [number, number, number] | ((x: number) => number), alpha = 255, padding = 0) {
  const width = 100 + 2 * padding;
  const height = 40 + 2 * padding;
  // Transparent pixels may carry arbitrary RGB; they should not affect contrast.
  const pixels = Buffer.alloc(width * height * 4).fill(Buffer.from([255, 0, 0, 0]));
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 100; x++) {
      if (x >= 24 && x < 38 || x >= 62 && x < 76) continue;
      const opacity = x === 99 && y === 39 ? 1 : alpha;
      const ink = typeof color === "function" ? color(x) : color;
      const rgb = typeof ink === "number" ? [ink, ink, ink] : ink;
      pixels.set([...rgb, opacity], ((y + padding) * width + x + padding) * 4);
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

async function logoPixel(image: Buffer, x: number, y = 20) {
  const source = sharp(image);
  const { width } = await source.metadata();
  const pad = (width - 100) / 2;
  const data = await source.extract({ left: x + pad, top: y + pad, width: 1, height: 1 }).raw().toBuffer();
  return [...data];
}

describe("Fanart artwork", { timeout: ARTWORK_TEST_TIMEOUT_MS }, () => {
  let app: ReturnType<typeof Fastify>;
  let scanner: ScannerService;
  let db: DatabaseInstance;
  let cleanup: () => Promise<void>;
  let config: AppConfig;
  let png: Buffer;
  let padded: Buffer;
  let backdrop: Buffer;
  const getTvdbId = vi.fn(async () => 9988);
  const fetchMock = vi.fn<typeof fetch>();

  beforeAll(async () => {
    [png, padded] = await Promise.all([logoFixture(19), logoFixture(240, 255, 8)]);
    backdrop = await sharp({ create: { width: 2048, height: 1152, channels: 3, background: "#385a7c" } })
      .jpeg().toBuffer();
  });

  beforeEach(async () => {
    vi.mocked(revalidateCatalog).mockReset();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "media-logo-route-"));
    const fixture = runMigrations(":memory:", fileURLToPath(new URL("../../drizzle", import.meta.url)));
    db = fixture.db;
    config = {
      data_dir: dir,
      server: {},
      metadata: { language: "fr-CA", fanart_api_key: "test-key" },
      transcoding: { enabled: true, hls_segment_duration: 6, cache_dir: path.join(dir, "transcode") },
    } as AppConfig;
    const movies = path.join(dir, "movies");
    const tv = path.join(dir, "tv");
    const missing = path.join(dir, "missing");
    db.insert(libraries).values([
      { id: 1, name: "Movies", type: "movies", path: movies },
      { id: 2, name: "TV", type: "tv", path: tv },
      { id: 3, name: "Other movies", type: "movies", path: missing },
    ]).run();
    db.insert(mediaItems).values([
      {
        id: 1, libraryId: 1, type: "movie", tmdbId: 36685, title: "The Rocky Horror Picture Show",
        posterPath: "/api/images/movie-poster.jpg", backdropPath: "/api/images/movie-backdrop.jpg",
      },
      {
        id: 2, libraryId: 2, type: "tv", tmdbId: 733, title: "Example Show",
        posterPath: "/api/images/show-poster.jpg", backdropPath: "/api/images/show-backdrop.jpg",
      },
      { id: 3, libraryId: 3, type: "movie", tmdbId: 50, title: "No logo", posterPath: "/api/images/other-poster.jpg" },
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
      { id: 21, seasonId: 20, episodeNumber: 1, filePath: pilotPath, durationMs, stillPath: "/api/images/pilot-still.jpg" },
      { id: 22, seasonId: 20, episodeNumber: 2, filePath: nextPath, durationMs },
    ]).run();
    db.insert(watchProgress).values({ itemType: "episode", itemId: 21, positionMs: durationMs, durationMs }).run();

    app = Fastify();
    cleanup = async () => {
      await app.close();
      fixture.sqlite.close();
      await fs.rm(dir, { recursive: true, force: true });
    };
    const metadata = {
      isConfigured: () => true,
      getTvdbId,
      getMovieDetails: vi.fn(async () => null),
      getTvDetails: vi.fn(async () => null),
      cacheImage: MetadataService.prototype.cacheImage,
      imageCacheDir: path.join(dir, "cache", "images"),
      resolveHdImageFilename: MetadataService.prototype.resolveHdImageFilename,
    } as unknown as MetadataService;
    const themes = {
      hasThemeMusic: () => false,
      shouldAttemptSync: () => false,
      syncThemesForLibrary: vi.fn(),
    } as unknown as ThemeService;
    const logos = new FanartArtworkService(config, metadata);
    const manager = { get: () => config } as ConfigManager;
    scanner = new ScannerService(db, manager, metadata, new SubtitleService(db, config), themes, logos);
    const pendingDownloads = new PendingDownloadsService(manager);
    await apiRoutes(app, db, config, scanner, metadata, themes, logos, pendingDownloads);
    await settingsRoutes(app, db, manager, scanner, metadata, themes);
    await streamRoutes(app, db, config, {} as ThumbnailBackfill, logos);
    fetchMock.mockReset();
    getTvdbId.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await cleanup();
  });

  it("includes live pending downloads in the status response", async () => {
    const incoming = path.join(config.data_dir, "incoming");
    await fs.mkdir(incoming, { recursive: true });
    await fs.writeFile(path.join(incoming, "Arrival.2016.mkv.part"), "partial video");
    config.downloads_dir = incoming;

    const response = await app.inject("/api/status");

    expect(response.statusCode).toBe(200);
    expect(response.json().pendingDownloads).toEqual([
      expect.objectContaining({
        kind: "movie",
        title: "Arrival",
        year: 2016,
        fileName: "Arrival.2016.mkv",
        state: "downloading",
      }),
    ]);
  });

  it("serves the original hero backdrop and caches it, falling back to HD if the original is unavailable", async () => {
    const original = await sharp({ create: { width: 3840, height: 2160, channels: 3, background: "#385a7c" } })
      .jpeg().toBuffer();
    await fs.mkdir(path.join(config.data_dir, "cache", "images"), { recursive: true });
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/original/hero.jpg")) return new Response(new Uint8Array(original));
      if (url.endsWith("/w1920/fallback.jpg")) return new Response(new Uint8Array(backdrop));
      return new Response(null, { status: 404 });
    });
    const uhd = await app.inject("/api/images/w1280_hero.jpg?hd=original");
    expect(uhd.statusCode).toBe(200);
    expect(await sharp(uhd.rawPayload).metadata()).toMatchObject({ width: 3840, height: 2160 });
    await app.inject("/api/images/w1280_hero.jpg?hd=original");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const fallback = await app.inject("/api/images/w1280_fallback.jpg?hd=original");
    expect(fallback.statusCode).toBe(200);
    expect(fallback.rawPayload).toEqual(backdrop);
    expect(fallback.headers["cache-control"]).toBe("public, max-age=300");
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
      expect(scanner.getActiveScans()[0]).toMatchObject({ libraryId: 1, phase: "catalog" });
      expect((await app.inject("/api/media/1")).json().logoPath).toBe("/api/media/1/logo");
    });
    await scanner.scanLibrary(1);
    expect(scanner.getActiveScans()).toEqual([]);
    expect(revalidateCatalog).toHaveBeenCalledWith({ refreshArtworkPages: true });
    const detail = (await app.inject("/api/media/1")).json();
    const first = await app.inject(detail.logoPath);
    const second = await app.inject(detail.logoPath);
    expect(first.statusCode).toBe(200);
    expect(first.headers["content-type"]).toBe("image/png");
    expect(await logoPixel(first.rawPayload, 15)).toEqual([240, 240, 240, 255]);
    expect((await logoPixel(first.rawPayload, 31))[3]).toBe(0);
    const shadow = await logoPixel(first.rawPayload, -1);
    expect(shadow.slice(0, 3)).toEqual([11, 16, 23]);
    expect(shadow[3]).toBeGreaterThan(60);
    expect(shadow[3]).toBeLessThan(200);
    expect((await logoPixel(first.rawPayload, -3))[3]).toBeLessThan(shadow[3]);
    expect(second.rawPayload).toEqual(first.rawPayload);
    await scanner.scanLibrary(1);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key",
      asset("english"),
    ]);
    expect(getTvdbId).not.toHaveBeenCalled();
  });

  it("reports concurrent scans and distinguishes new artwork, misses, cached images, and provider failures", async () => {
    const secondMovie = path.join(config.data_dir, "movies", "Slow lookup.mkv");
    await fs.writeFile(secondMovie, "video fixture");
    db.insert(mediaItems).values({
      id: 4, libraryId: 1, type: "movie", tmdbId: 1234, title: "Slow lookup",
    }).run();
    db.insert(movieFiles).values({ mediaItemId: 4, filePath: secondMovie }).run();
    const slowLookup = holdLookup();
    const tvLookup = holdLookup();
    fetchMock.mockImplementation(async (target) => {
      const url = new URL(String(target));
      if (url.pathname.endsWith("/movies/36685")) {
        return Response.json({
          hdmovielogo: [{ lang: "en", url: asset("english") }],
          moviebackground: [{ lang: "00", url: asset("landscape") }],
        });
      }
      if (url.pathname.endsWith("/movies/1234")) return slowLookup.response;
      if (url.pathname.endsWith("/movies/50")) return new Response(null, { status: 404 });
      if (url.pathname.endsWith("/tv/9988")) return tvLookup.response;
      if (url.href === asset("english")) return new Response(new Uint8Array(png));
      if (url.href === asset("landscape")) return new Response(new Uint8Array(backdrop));
      throw new Error(`Unexpected request to ${url.pathname}`);
    });

    const scans = Promise.all([scanner.scanLibrary(1), scanner.scanLibrary(2), scanner.scanLibrary(3)]);
    try {
      await vi.waitFor(
        async () => {
          const response = (await app.inject("/api/status")).json();
          expect(response.activeScans).toEqual(expect.arrayContaining([
            expect.objectContaining({
              libraryId: 1,
              phase: "fanart",
              progress: 91,
              message: expect.stringContaining("1 of 2 titles"),
              detail: "1 search · 1 logo saved · 1 background saved",
            }),
            expect.objectContaining({ libraryId: 2, phase: "fanart", progress: 85, message: expect.stringContaining("0 of 1 titles") }),
          ]));
          expect(response.activeScans).toContainEqual(response.activeScan);
        },
        { timeout: ARTWORK_STATUS_WAIT_MS },
      );
    } finally {
      slowLookup.finish(new Response(null, { status: 404 }));
      tvLookup.finish(new Response(null, { status: 503 }));
      await scans;
    }

    const scanResults = async () => (await app.inject("/api/settings")).json().libraries.map(
      (lib: { scanResult: unknown }) => lib.scanResult,
    );
    const results = await scanResults();
    expect(results[0]).toMatchObject({
      status: "completed",
      message: expect.stringContaining("2 searches · 1 logo saved · 1 background saved · 2 images unavailable"),
    });
    expect(results[1].message).toContain("1 search · 2 image checks failed");
    expect(results[2].message).toContain("1 search · 2 images unavailable");
    expect((await app.inject("/api/status")).json()).toMatchObject({ activeScans: [], activeScan: null, pendingDownloads: [] });

    fetchMock.mockClear();
    await Promise.all([scanner.scanLibrary(1), scanner.scanLibrary(2), scanner.scanLibrary(3)]);
    expect(fetchMock).not.toHaveBeenCalled();
    const rescanned = await scanResults();
    expect(rescanned[0].message).toContain("0 searches · 2 images already cached");
    expect(rescanned[1].message).toContain("0 searches · 2 image retries deferred");
    expect(rescanned[2].message).toContain("0 searches · 2 images unavailable");
  });

  it("persists a useful scan result when Fanart is disabled or the folder is unavailable", async () => {
    config.metadata.fanart_api_key = "";
    await scanner.scanLibrary(1);
    expect((await app.inject("/api/settings")).json().libraries[0].scanResult).toMatchObject({
      status: "completed",
      message: "Scan complete: 1 file checked. Fanart skipped: no API key configured.",
    });
    await fs.rm(path.join(config.data_dir, "movies"), { recursive: true });
    await expect(scanner.scanLibrary(1)).rejects.toThrow("Library path is unavailable");
    expect((await app.inject("/api/settings")).json().libraries[0].scanResult).toMatchObject({
      status: "failed",
      message: "Scan failed: the library folder is unavailable.",
    });
  });

  it("trims cached padding without refetching or removing faint visible pixels", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr.png"), padded);
    fetchMock.mockResolvedValueOnce(Response.json({})); // No additional playback backdrop.

    await scanner.scanLibrary(1);
    const response = await app.inject("/api/media/1/logo");
    expect(response.statusCode).toBe(200);
    const trimmed = path.join(cacheDir, "v2-movie-36685-fr-trimmed.png");
    const { data, info } = await sharp(trimmed).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 100, height: 40, channels: 4 });
    expect(data.at(-1)).toBe(1);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key",
    ]);
  });

  it("adds a compact first-paint logo to existing scans without fetching the logo again", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr-readable-v5.png"), png);
    const mediaUrl = "/api/media/1";
    expect((await app.inject(mediaUrl)).json()).toMatchObject({
      logoPath: "/api/media/1/logo",
      logoDataUrl: null,
    });

    fetchMock.mockResolvedValueOnce(Response.json({})); // Missing playback background only.
    await scanner.scanLibrary(1);
    const result = await app.inject(mediaUrl);
    const { logoPath, logoDataUrl } = result.json();
    expect(result.headers["cache-control"]).toBe("private, no-store");
    expect(logoPath).toBe("/api/media/1/logo");
    expect(logoDataUrl).toMatch(/^data:image\/webp;base64,/);
    const compact = Buffer.from(logoDataUrl.split(",")[1], "base64");
    expect(compact.length).toBeLessThanOrEqual(32 * 1024);
    expect(await sharp(compact).metadata()).toMatchObject({ format: "webp", hasAlpha: true });
    expect(revalidateCatalog).toHaveBeenCalledWith({ refreshArtworkPages: true });
    await scanner.scanLibrary(1);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key",
    ]);
  });

  it("upgrades an existing opaque presentation from the cached transparent logo on the next scan", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    const boxed = await sharp({
      create: { width: 106, height: 46, channels: 4, background: "#0b1017" },
    }).png().toBuffer();
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr-readable-v2.png"), boxed);
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr-trimmed.png"), png);
    expect((await app.inject("/api/media/1/logo")).rawPayload).toEqual(boxed);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(Response.json({})); // One check for a missing player background.
    await scanner.scanLibrary(1);
    const updated = (await app.inject("/api/media/1/logo")).rawPayload;
    expect(updated).not.toEqual(boxed);
    expect((await logoPixel(updated, 31))[3]).toBe(0);
    expect(await logoPixel(updated, 15)).toEqual([19, 19, 19, 255]);
    expect(revalidateCatalog).toHaveBeenCalledWith({ refreshArtworkPages: true });
    await scanner.scanLibrary(1);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key",
    ]);
  });

  it("prefers a readable wide English logo by its visible shape and replaces taller cached artwork", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    const cached = await sharp(png).resize(60, 80, { fit: "fill" }).png().toBuffer();
    const trimmedPath = path.join(cacheDir, "v2-movie-36685-fr-trimmed.png");
    await fs.writeFile(trimmedPath, cached);
    const paddedTall = await sharp(cached).extend({
      left: 160, right: 160, top: 0, bottom: 0, background: "transparent",
    }).png().toBuffer();
    const wide = await sharp(png).resize(150, 40, { fit: "fill" }).png().toBuffer();
    const unreadable = await sharp({ create: { width: 200, height: 40, channels: 4, background: "white" } })
      .png().toBuffer();

    const metadataUrl = "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key";
    fetchMock.mockImplementation(async (input) => {
      switch (String(input)) {
        case metadataUrl: return Response.json({ hdmovielogo: [
          { lang: "en", likes: "200", url: asset("padded-tall") },
          { lang: "en", likes: "20", url: asset("opaque-wide") },
          { lang: "en", likes: "2", url: asset("wide") },
          { lang: "fr", likes: "300", url: asset("french") },
        ] });
        case asset("padded-tall"): return new Response(new Uint8Array(paddedTall));
        case asset("opaque-wide"): return new Response(new Uint8Array(unreadable));
        case asset("wide"): return new Response(new Uint8Array(wide));
        default: throw new Error("Unexpected request");
      }
    });

    expect((await app.inject("/api/media/1/logo")).rawPayload).toEqual(cached);
    await scanner.scanLibrary(1);
    expect(await fs.readFile(trimmedPath)).toEqual(wide);
    expect((await app.inject("/api/media/1/logo")).statusCode).toBe(200);
    await scanner.scanLibrary(1);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      metadataUrl, asset("padded-tall"), asset("opaque-wide"), asset("wide"),
    ]);
  });

  it("replaces the cached glow around midtone olive lettering with a dark shadow", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    const olive: [number, number, number] = [80, 86, 52];
    const cached = await logoFixture(olive);
    const previous = await sharp(cached)
      .extend({ left: 3, right: 3, top: 3, bottom: 3, background: "#f7f5ef" })
      .png().toBuffer();
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr-readable-v4.png"), previous);
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr-trimmed.png"), cached);
    const logoUrl = "/api/media/1/logo";
    expect((await app.inject(logoUrl)).rawPayload).toEqual(previous);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(Response.json({})); // Missing playback background only.
    await scanner.scanLibrary(1);
    const updated = (await app.inject(logoUrl)).rawPayload;
    const ink = await logoPixel(updated, 15);
    expect(ink[0]).toBeGreaterThan(olive[0]);
    expect(ink[0]).toBeLessThanOrEqual(olive[0] * 1.2);
    expect(ink[1]).toBeGreaterThan(ink[0]);
    expect(ink[2]).toBeLessThan(ink[0]);
    expect(await logoPixel(updated, 31)).toEqual([0, 0, 0, 0]);
    const shadow = await logoPixel(updated, -1);
    expect(shadow.slice(0, 3)).toEqual([11, 16, 23]);
    expect(shadow[3]).toBeGreaterThan(0);
    const { logoDataUrl } = (await app.inject("/api/media/1")).json();
    const compact = Buffer.from(logoDataUrl.split(",")[1], "base64");
    // The new first-paint WebP also uses the dark treatment.
    const compactShadow = await logoPixel(compact, -1);
    expect(Math.max(...compactShadow.slice(0, 3))).toBeLessThan(35);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("caches a textless movie background and serves it as the player preview, keeping poster metadata", async () => {
    const infoUrl = "/api/stream/1/info?type=movie";
    expect((await app.inject(infoUrl)).json()).toMatchObject({
      previewPath: "/api/images/movie-backdrop.jpg",
      posterPath: "/api/images/movie-poster.jpg",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    const metadataUrl = "https://webservice.fanart.tv/v3/movies/36685?api_key=test-key";
    fetchMock.mockImplementation(async (input) => {
      switch (String(input)) {
        case metadataUrl: return Response.json({
          hdmovielogo: [{ lang: "en", url: asset("movie-logo") }],
          moviebackground: [
            { lang: "en", likes: "50", url: asset("english-background") },
            { lang: "00", likes: "5", url: asset("textless-background") },
          ],
        });
        case asset("textless-background"): return new Response(new Uint8Array(backdrop));
        case asset("movie-logo"): return new Response(new Uint8Array(png));
        default: throw new Error("Unexpected request");
      }
    });
    await scanner.scanLibrary(1);
    await scanner.scanLibrary(1);
    const info = (await app.inject(infoUrl)).json();
    const detail = (await app.inject("/api/media/1")).json();
    expect(info.previewPath).toMatch(/^\/api\/images\/fanart-[a-f0-9]+\.jpg$/);
    expect(detail.fanartBackdropPath).toBe(info.previewPath);
    expect(info.posterPath).toBe("/api/images/movie-poster.jpg");
    const preview = await app.inject(`${info.previewPath}?hd=1`);
    expect(preview.statusCode).toBe(200);
    expect(await sharp(preview.rawPayload).metadata()).toMatchObject({ width: 1920, height: 1080, format: "jpeg" });
    expect(fetchMock.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      metadataUrl, asset("textless-background"), asset("movie-logo"),
    ].sort());
  });

  it("uses the most liked English series logo for the next episode, across resolutions", async () => {
    config.metadata.language = "en-US";
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "tv-733-en.png"), png);

    const tvUrl = "https://webservice.fanart.tv/v3/tv/9988?api_key=test-key";
    fetchMock.mockImplementation(async (input) => {
      if (String(input) === asset("series-background")) return new Response(new Uint8Array(backdrop));
      if (String(input) === asset("series-legacy")) return new Response(new Uint8Array(png));
      if (String(input) === asset("series-logo")) return new Response(new Uint8Array(padded));
      if (String(input) !== tvUrl) throw new Error("Unexpected request");
      return Response.json({
        hdtvlogo: [
          { lang: "en", likes: "100", url: "https://example.com/invalid.png" },
          { lang: "en", likes: "10", url: asset("series-logo") },
        ],
        clearlogo: [{ lang: "en", likes: "99", url: asset("series-legacy") }],
        showbackground: [{ lang: "00", url: asset("series-background") }],
      });
    });
    expect((await app.inject("/api/home")).json()).toMatchObject({
      nextEpisodeLogoPath: null,
      spotlightLogoPath: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    await scanner.scanLibrary(2);
    const home = (await app.inject("/api/home")).json();
    expect(home.continueWatching[0]).toMatchObject({ mediaId: 2, itemId: 22, positionMs: 0 });
    const detail = (await app.inject("/api/media/2?slim=1")).json();
    expect(home.nextEpisodeLogoPath).toBe(detail.logoPath);
    expect(home.nextEpisodeLogoDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(home.nextEpisodeLogoDataUrl).toBe(detail.logoDataUrl);
    expect(home.spotlightLogoPath).toBe(detail.logoPath);
    expect(home.spotlightLogoDataUrl).toBe(detail.logoDataUrl);
    const image = await app.inject(home.nextEpisodeLogoPath);
    expect(image.statusCode).toBe(200);
    expect((await logoPixel(image.rawPayload, 31))[3]).toBe(0);
    const rim = await logoPixel(image.rawPayload, -1);
    expect(rim[0]).toBeGreaterThan(100);
    expect(Math.max(...rim.slice(0, 3))).toBeLessThan(200);
    expect(rim[3]).toBeGreaterThan(100);
    expect(rim[3]).toBeLessThan(220);
    expect((await logoPixel(image.rawPayload, -3))[0]).toBeLessThan(40);
    expect((await app.inject("/api/stream/21/info?type=episode")).json().previewPath)
      .toBe("/api/images/pilot-still.jpg");
    expect((await app.inject("/api/stream/22/info?type=episode")).json()).toMatchObject({
      previewPath: detail.fanartBackdropPath,
      posterPath: "/api/images/show-poster.jpg",
    });
    expect(getTvdbId).toHaveBeenCalledWith(733);
    expect(fetchMock.mock.calls.map(([url]) => String(url)).sort())
      .toEqual([tvUrl, asset("series-legacy"), asset("series-logo"), asset("series-background")].sort());
  });

  it("prepares a clear logo when the spotlight is a resumable episode", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-tv-733-fr-trimmed.png"), png);
    db.update(watchProgress)
      .set({ positionMs: 15 * 60_000 })
      .where(and(eq(watchProgress.itemType, "episode"), eq(watchProgress.itemId, 21)))
      .run();

    const home = (await app.inject("/api/home")).json();

    expect(home.continueWatching[0]).toMatchObject({
      itemType: "episode",
      mediaId: 2,
      itemId: 21,
      positionMs: 15 * 60_000,
    });
    expect(home.spotlightLogoPath).toBe("/api/media/2/logo");
    expect(home.spotlightLogoDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(home.spotlightLogoSize).toEqual(expect.objectContaining({
      width: expect.any(Number),
      height: expect.any(Number),
    }));
    expect(home.nextEpisodeLogoPath).toBeNull();
    expect(home.nextEpisodeLogoDataUrl).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("embeds a previously trimmed Home logo without waiting for a scan or contacting Fanart", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-tv-733-fr-trimmed.png"), png);

    expect((await app.inject("/api/media/2?slim=1")).json()).toMatchObject({
      logoPath: "/api/media/2/logo", logoDataUrl: null,
    });
    const [first, second] = await Promise.all([app.inject("/api/home"), app.inject("/api/home")]);
    const home = first.json();
    expect(home.nextEpisodeLogoPath).toBe("/api/media/2/logo");
    expect(home.nextEpisodeLogoDataUrl).toMatch(/^data:image\/webp;base64,/);
    expect(second.json().nextEpisodeLogoDataUrl).toBe(home.nextEpisodeLogoDataUrl);
    expect(home.spotlightLogoPath).toBe("/api/media/2/logo");
    expect(home.spotlightLogoDataUrl).toBe(home.nextEpisodeLogoDataUrl);
    const compact = Buffer.from(home.nextEpisodeLogoDataUrl.split(",")[1], "base64");
    expect(compact.length).toBeLessThanOrEqual(32 * 1024);
    const { format, width, height } = await sharp(compact).metadata();
    expect(format).toBe("webp");
    expect(home.nextEpisodeLogoSize).toEqual({ width, height });
    const response = await app.inject("/api/media/2/logo");
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toEqual(png);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechecks a previous contrast rejection and outlines mixed TV lettering without removing it", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-tv-733-fr-trimmed.png"), await logoFixture((x) => x < 50 ? 19 : 240));
    await fs.writeFile(path.join(cacheDir, "v2-tv-733-fr-readable-v1.png.rejected"), "");
    fetchMock.mockResolvedValueOnce(Response.json({})); // No separate playback backdrop.

    expect((await app.inject("/api/media/2?slim=1")).json().logoPath).toBeNull();
    await scanner.scanLibrary(2);
    expect((await app.inject("/api/media/2?slim=1")).json().logoPath).toBe("/api/media/2/logo");
    expect((await app.inject("/api/home")).json().nextEpisodeLogoPath).toBe("/api/media/2/logo");
    const response = await app.inject("/api/media/2/logo");
    expect(response.statusCode).toBe(200);
    expect((await logoPixel(response.rawPayload, -1))[0]).toBeGreaterThan(100);
    expect((await logoPixel(response.rawPayload, -1))[0]).toBeLessThan(200);
    expect((await logoPixel(response.rawPayload, 31))[3]).toBe(0);
    expect(await logoPixel(response.rawPayload, 15)).toEqual([19, 19, 19, 255]);
    expect(await logoPixel(response.rawPayload, 85)).toEqual([240, 240, 240, 255]);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webservice.fanart.tv/v3/tv/9988?api_key=test-key",
    ]);
  });

  it("keeps the text title when existing artwork is too faint on either backing", async () => {
    const cacheDir = path.join(config.data_dir, "cache", "logos");
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, "v2-movie-36685-fr-trimmed.png"), await logoFixture(240, 35));
    fetchMock.mockResolvedValueOnce(Response.json({}));

    await scanner.scanLibrary(1);
    const detail = (await app.inject("/api/media/1")).json();
    expect(detail).toMatchObject({ title: "The Rocky Horror Picture Show", logoPath: null });
    expect((await app.inject("/api/media/1/logo")).statusCode).toBe(204);
    await scanner.scanLibrary(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { libraries: settingsLibraries } = (await app.inject("/api/settings")).json();
    expect(settingsLibraries[0].scanResult.message).toContain("1 logo skipped for readability");
  });

  it("treats missing logos as optional and skips Fanart altogether without a key", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ movieposter: [{ url: asset("poster") }] }));
    await scanner.scanLibrary(3);
    await scanner.scanLibrary(3);
    expect((await app.inject("/api/media/3")).json().logoPath).toBeNull();
    expect((await app.inject("/api/stream/2/info?type=movie")).json()).toMatchObject({
      previewPath: null,
      posterPath: "/api/images/other-poster.jpg",
    });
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
