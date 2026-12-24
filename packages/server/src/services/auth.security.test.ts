import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ConfigManager } from "../config.js";
import { runMigrations } from "../db/index.js";
import { isCastMediaPath, AuthService } from "./auth.js";

describe("cast token scope", () => {
  let dir: string;
  let auth: AuthService;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-cast-auth-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    sqlite = migrated.sqlite;
    const config = {
      get: () => ({
        data_dir: dir,
        server: {},
        auth: {},
        metadata: { tmdb_api_key: "", language: "en-US" },
        subtitles: {},
        updates: { include_beta: false },
      }),
    } as unknown as ConfigManager;
    auth = new AuthService(config, migrated.db);
  });

  afterEach(() => {
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("binds stream grants to the file and media type and keeps them off control routes", () => {
    const token = auth.createCastToken({ fileId: 12, mediaType: "episode", subtitleId: 7 });
    expect(auth.verifyCastToken(token, "/api/stream/12?type=episode")).toBe(true);
    expect(auth.verifyCastToken(token, "/api/stream/12/hls/master.m3u8?type=episode")).toBe(true);
    expect(auth.verifyCastToken(token, "/api/stream/12?type=movie")).toBe(false);
    expect(auth.verifyCastToken(token, "/api/stream/13?type=episode")).toBe(false);
    expect(auth.verifyCastToken(token, "/api/stream/12/info?type=episode")).toBe(false);
    expect(auth.verifyCastToken(token, "/api/subtitles/7?castToken=x")).toBe(true);
    expect(auth.verifyCastToken(token, "/api/subtitles/8")).toBe(false);
  });

  it("limits cast media paths to stream bytes and subtitle content", () => {
    expect(isCastMediaPath("/api/stream/12")).toBe(true);
    expect(isCastMediaPath("/api/stream/12/hls/master.m3u8")).toBe(true);
    expect(isCastMediaPath("/api/stream/12/hls/segment_0.ts")).toBe(true);
    expect(isCastMediaPath("/api/stream/12/info")).toBe(false);
    expect(isCastMediaPath("/api/stream/12/stop")).toBe(false);
    expect(isCastMediaPath("/api/subtitles/7")).toBe(true);
  });
});
