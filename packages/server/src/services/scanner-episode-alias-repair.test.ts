import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppConfig } from "@media-app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles } from "../db/schema.js";
import { probeFile } from "../utils/ffmpeg.js";
import { FanartArtworkService } from "./fanart-artwork.js";
import { MetadataService } from "./metadata.js";
import { ScannerService } from "./scanner.js";
import { SubtitleService } from "./subtitles.js";
import { ThemeService } from "./themes.js";

vi.mock("../utils/ffmpeg.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../utils/ffmpeg.js")>(),
  probeFile: vi.fn(),
}));
vi.mock("./page-revalidate.js", () => ({
  revalidateCatalog: vi.fn(),
  revalidateMediaPage: vi.fn(),
}));

const migrations = fileURLToPath(new URL("../../drizzle", import.meta.url));

describe("Scanner repair of misclassified episode aliases", () => {
  let root: string;
  let downloads: string;
  let movieLibrary: string;
  let db: DatabaseInstance;
  let closeDb: () => void;
  let scanner: ScannerService;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "scanner-episode-alias-"));
    downloads = path.join(root, "downloads");
    movieLibrary = path.join(root, "Movies");
    fs.mkdirSync(downloads, { recursive: true });
    fs.mkdirSync(movieLibrary, { recursive: true });

    const fixture = runMigrations(":memory:", migrations);
    db = fixture.db;
    closeDb = () => fixture.sqlite.close();
    const config = {
      data_dir: root,
      downloads_dir: downloads,
      metadata: { tmdb_api_key: "" },
    } as AppConfig;
    const manager = { get: () => config } as ConfigManager;
    const metadata = new MetadataService(manager);
    const themes = new ThemeService(db, manager, metadata);
    vi.spyOn(themes, "syncThemesForLibrary").mockResolvedValue(undefined);
    vi.mocked(probeFile).mockResolvedValue({
      durationMs: 1_200_000,
      videoCodec: "h264",
      audioCodec: "aac",
      width: 1920,
      height: 1080,
      audioTracks: [],
      dynamicRange: {
        dolbyVision: false,
        dolbyVisionProfile: null,
        hdr10: false,
        hlg: false,
      },
      subtitleStreams: [],
    });
    scanner = new ScannerService(
      db,
      manager,
      metadata,
      new SubtitleService(db, config),
      themes,
      new FanartArtworkService(config, metadata),
    );
    db.insert(libraries).values({
      id: 1,
      name: "Movies",
      type: "movies",
      path: movieLibrary,
    }).run();
  });

  afterEach(() => {
    scanner.stopWatcher(1);
    vi.restoreAllMocks();
    closeDb();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("removes app-created episode symlinks from Movies and prunes their rows", async () => {
    const source = path.join(
      downloads,
      "SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
    );
    fs.writeFileSync(source, "video");
    const alias = path.join(
      movieLibrary,
      "SpongeBob SquarePants S01E04E05 Bubblestand Ripped Pants",
      path.basename(source),
    );
    fs.mkdirSync(path.dirname(alias), { recursive: true });
    fs.symlinkSync(source, alias);

    db.insert(mediaItems).values({
      id: 1,
      libraryId: 1,
      title: "SpongeBob SquarePants S01E04E05 Bubblestand Ripped Pants",
      type: "movie",
    }).run();
    db.insert(movieFiles).values({
      mediaItemId: 1,
      filePath: alias,
      fileSize: 5,
    }).run();

    await scanner.scanLibrary(1);

    expect(fs.existsSync(alias)).toBe(false);
    expect(await db.query.movieFiles.findMany()).toHaveLength(0);
    expect(await db.query.mediaItems.findMany()).toHaveLength(0);
  });

  it("keeps an unrelated episode-named symlink outside the download folder", async () => {
    const external = path.join(root, "external");
    fs.mkdirSync(external, { recursive: true });
    const source = path.join(
      external,
      "SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
    );
    fs.writeFileSync(source, "video");
    const alias = path.join(movieLibrary, path.basename(source));
    fs.symlinkSync(source, alias);

    await scanner.scanLibrary(1);

    expect(fs.existsSync(alias)).toBe(true);
    expect(await db.query.movieFiles.findMany()).toHaveLength(1);
  });

  it("keeps a regular episode-named file that was placed in Movies directly", async () => {
    const filePath = path.join(
      movieLibrary,
      "SpongeBob SquarePants S01E04E05 Bubblestand - Ripped Pants.mkv",
    );
    fs.writeFileSync(filePath, "video");

    await scanner.scanLibrary(1);

    expect(fs.existsSync(filePath)).toBe(true);
    expect(await db.query.movieFiles.findMany()).toHaveLength(1);
  });
});
