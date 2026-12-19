import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AppConfig } from "@media-app/shared";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems, movieFiles, subtitles } from "../db/schema.js";
import { SubtitleService } from "../services/subtitles.js";
import { subtitleRoutes } from "./stream.js";

describe("bitmap subtitle content endpoint", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;
  let subtitleId: number;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-bitmap-route-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    db.insert(libraries).values({ id: 1, name: "Movies", path: dir, type: "movies" }).run();
    db.insert(mediaItems).values({ id: 1, libraryId: 1, title: "Cover", type: "movie" }).run();
    db.insert(movieFiles).values({ id: 1, mediaItemId: 1, filePath: path.join(dir, "Cover.mkv") }).run();
    const inserted = db.insert(subtitles).values({
      movieFileId: 1,
      episodeId: null,
      language: "English",
      label: "English PGS",
      source: "embedded",
      pathOrIndex: "movie_1_sub_4.hdmv_pgs_subtitle.bitmap",
    }).returning().get();
    subtitleId = inserted.id;
    const service = new SubtitleService(db, { data_dir: dir } as AppConfig);
    app = Fastify();
    await subtitleRoutes(app, db, service);
  });

  afterEach(async () => {
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("explains that bitmap subtitles use burn-in instead of returning a VTT 500", async () => {
    const response = await app.inject(`/api/subtitles/${subtitleId}`);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: "Bitmap subtitles require video burn-in",
      codec: "hdmv_pgs_subtitle",
      kind: "bitmap",
    });
  });
});
