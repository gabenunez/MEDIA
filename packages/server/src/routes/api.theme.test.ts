import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AppConfig } from "@media-app/shared";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/index.js";
import { libraries, mediaItems } from "../db/schema.js";
import { FanartArtworkService } from "../services/fanart-artwork.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { apiRoutes } from "./api.js";

describe("media theme audio", () => {
  const syncTheme = vi.fn(async () => null);
  let app: FastifyInstance;
  let closeDb: () => void;
  let dir: string;

  beforeEach(async () => {
    syncTheme.mockClear();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-theme-route-"));
    const { db, sqlite } = runMigrations(":memory:", fileURLToPath(new URL("../../drizzle", import.meta.url)));
    closeDb = () => sqlite.close();
    const themePath = path.join(dir, "theme.mp3");
    fs.writeFileSync(themePath, "cached theme audio");
    db.insert(libraries).values({ id: 1, name: "Movies", path: dir, type: "movies" }).run();
    db.insert(mediaItems).values([
      { id: 303, libraryId: 1, type: "movie", title: "No theme" },
      { id: 304, libraryId: 1, type: "movie", title: "Theme available", themePath },
      { id: 305, libraryId: 1, type: "movie", title: "Theme removed", themePath: path.join(dir, "missing.mp3") },
    ]).run();

    app = Fastify();
    const config = { data_dir: dir } as AppConfig;
    const metadata = {} as MetadataService;
    await apiRoutes(app, db, config, {} as ScannerService, metadata, {
      mimeTypeForPath: () => "audio/mpeg",
      shouldAttemptSync: () => true,
      syncForMediaItem: syncTheme,
    } as unknown as ThemeService, new FanartArtworkService(config, metadata));
  });

  afterEach(async () => {
    await app.close();
    closeDb();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("treats an unavailable or removed theme as optional and checks again in the background", async () => {
    for (const id of [303, 305]) {
      const response = await app.inject(`/api/media/${id}/theme`);
      expect(response.statusCode).toBe(204);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body).toBe("");
      expect(syncTheme).toHaveBeenCalledWith(expect.objectContaining({ id }));
    }
  });

  it("streams cached audio and reserves a 404 for an unknown title", async () => {
    const audio = await app.inject("/api/media/304/theme");
    expect(audio.statusCode).toBe(200);
    expect(audio.headers["content-type"]).toBe("audio/mpeg");
    expect(audio.body).toBe("cached theme audio");
    expect((await app.inject("/api/media/999/theme")).statusCode).toBe(404);
    expect(syncTheme).not.toHaveBeenCalled();
  });
});
