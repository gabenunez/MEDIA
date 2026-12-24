import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import { getBrowseShortcuts, getDbPath, normalizeConfig } from "./config.js";

const dirs: string[] = [];

function rawConfig(): AppConfig {
  return {
    server: { port: 8096, host: "0.0.0.0" },
    metadata: { tmdb_api_key: "", language: "en-US" },
    transcoding: { enabled: true, hls_segment_duration: 6, cache_dir: "./cache" },
    data_dir: "./data",
    libraries: [],
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("transcoding configuration", () => {
  it("defaults legacy configs to automatic hardware acceleration", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-config-"));
    dirs.push(dir);
    const config = normalizeConfig(rawConfig(), dir);
    expect(config.transcoding.hardware_acceleration).toBe("auto");
    expect(config.transcoding.hardware_device).toBeUndefined();
  });

  it("preserves a valid backend and VAAPI render device", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-config-"));
    dirs.push(dir);
    const raw = rawConfig();
    raw.transcoding.hardware_acceleration = "vaapi";
    raw.transcoding.hardware_device = "/dev/dri/renderD129";
    const config = normalizeConfig(raw, dir);
    expect(config.transcoding.hardware_acceleration).toBe("vaapi");
    expect(config.transcoding.hardware_device).toBe("/dev/dri/renderD129");
  });

  it("falls back to automatic detection for an unknown backend", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-config-"));
    dirs.push(dir);
    const raw = rawConfig();
    raw.transcoding.hardware_acceleration = "cuda" as never;
    expect(normalizeConfig(raw, dir).transcoding.hardware_acceleration).toBe("auto");
  });
});

describe("update configuration", () => {
  it("keeps beta releases disabled for legacy configs", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-config-"));
    dirs.push(dir);
    expect(normalizeConfig(rawConfig(), dir).updates?.include_beta).toBe(false);
  });

  it("preserves an explicit beta release opt-in", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-config-"));
    dirs.push(dir);
    const raw = { ...rawConfig(), updates: { include_beta: true } };
    expect(normalizeConfig(raw, dir).updates?.include_beta).toBe(true);
  });
});

describe("browse shortcuts", () => {
  it("replaces the container home shortcut with shared library paths", () => {
    vi.stubEnv("MEDIA_CONTAINER", "1");
    const shortcuts = getBrowseShortcuts();
    expect(shortcuts.some((shortcut) => shortcut.label === "Home")).toBe(false);
    expect(shortcuts.at(-1)).toEqual({ label: "Root", path: "/" });
  });

  it("keeps Home for native installs", () => {
    vi.stubEnv("MEDIA_CONTAINER", "0");
    expect(getBrowseShortcuts()[0]).toMatchObject({ label: "Home" });
  });
});

describe("database path migration", () => {
  it("moves an existing SQLite database to media.db", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-db-"));
    dirs.push(dir);
    const oldPath = path.join(dir, "legacy-media.db");
    fs.writeFileSync(oldPath, Buffer.concat([
      Buffer.from("SQLite format 3\0", "binary"),
      Buffer.alloc(32),
    ]));
    fs.writeFileSync(`${oldPath}-wal`, "wal");
    fs.writeFileSync(`${oldPath}-shm`, "shm");

    const config = normalizeConfig({ ...rawConfig(), data_dir: dir }, dir);
    expect(getDbPath(config)).toBe(path.join(dir, "media.db"));
    expect(fs.existsSync(path.join(dir, "media.db"))).toBe(true);
    expect(fs.existsSync(`${path.join(dir, "media.db")}-wal`)).toBe(true);
    expect(fs.existsSync(`${path.join(dir, "media.db")}-shm`)).toBe(true);
    expect(fs.existsSync(oldPath)).toBe(false);
  });
});
