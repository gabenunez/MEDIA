import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import { getContainerMediaFolders, isContainerInstall } from "./utils/container.js";
import {
  parseHardwareAccelerationBackend,
  type AppConfig,
  type HardwareAccelerationBackend,
  type LibraryConfig,
} from "@media-app/shared";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getProjectRoot(): string {
  return path.resolve(__dirname, "../..");
}

function configCandidates(): string[] {
  const candidates: string[] = [];
  let dir = process.cwd();

  for (let i = 0; i < 6; i++) {
    candidates.push(path.join(dir, "config.yaml"));
    candidates.push(path.join(dir, "config.yml"));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const projectRoot = getProjectRoot();
  candidates.push(path.join(projectRoot, "config.yaml"));
  candidates.push(path.join(projectRoot, "config.yml"));
  candidates.push(path.join(projectRoot, "..", "config.yaml"));

  return candidates;
}

export function normalizeConfig(raw: AppConfig, configDir: string): AppConfig {
  const config = { ...raw };

  if (!config.server) {
    config.server = { port: 1818, host: "0.0.0.0" };
  }
  if (!config.metadata) {
    config.metadata = { tmdb_api_key: "", language: "en-US" };
  }
  if (!config.metadata.language) {
    config.metadata.language = "en-US";
  }
  if (!config.transcoding) {
    config.transcoding = {
      enabled: true,
      hls_segment_duration: 6,
      cache_dir: "./data/transcode-cache",
    };
  }
  config.transcoding.hardware_acceleration =
    parseHardwareAccelerationBackend(config.transcoding.hardware_acceleration) ?? "auto";
  if (!config.data_dir) {
    config.data_dir = "./data";
  }
  if (!config.libraries) {
    config.libraries = [];
  }
  if (!config.auth) {
    config.auth = {};
  }
  config.updates = {
    include_beta: Boolean(config.updates?.include_beta),
  };
  if (!config.subtitles) {
    config.subtitles = { opensubtitles_api_key: "", wyzie_api_key: "" };
  }
  if (config.subtitles.opensubtitles_api_key === undefined) {
    config.subtitles.opensubtitles_api_key = "";
  }
  if (config.subtitles.wyzie_api_key === undefined) {
    config.subtitles.wyzie_api_key = "";
  }

  config.data_dir = path.resolve(configDir, config.data_dir);
  config.transcoding.cache_dir = path.resolve(
    configDir,
    config.transcoding.cache_dir,
  );

  for (const lib of config.libraries) {
    if (!path.isAbsolute(lib.path)) {
      lib.path = path.resolve(configDir, lib.path);
    }
  }

  if (config.downloads_dir && !path.isAbsolute(config.downloads_dir)) {
    config.downloads_dir = path.resolve(configDir, config.downloads_dir);
  }

  fs.mkdirSync(config.data_dir, { recursive: true });
  fs.mkdirSync(path.join(config.data_dir, "profile-avatars"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(config.data_dir, "cache", "images"), {
    recursive: true,
  });
  fs.mkdirSync(config.transcoding.cache_dir, { recursive: true });

  return config;
}

function toRelative(configDir: string, absolutePath: string): string {
  const rel = path.relative(configDir, absolutePath);
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    return rel.startsWith(".") ? rel : `./${rel}`;
  }
  return absolutePath;
}

export function ensureConfigExists(): string {
  const existing = configCandidates().find((p) => fs.existsSync(p));
  if (existing) return existing;

  const configPath = path.join(getProjectRoot(), "config.yaml");
  const defaultConfig = `# MEDIA! media server — settings can be managed in the web UI at /settings
server:
  port: 1818
  host: 0.0.0.0

libraries: []

metadata:
  tmdb_api_key: ""
  language: en-US

transcoding:
  enabled: true
  hls_segment_duration: 6
  hardware_acceleration: auto
  cache_dir: ./data/transcode-cache

updates:
  include_beta: false

data_dir: ./data
`;

  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, defaultConfig, { encoding: "utf-8", mode: 0o600 });
  return configPath;
}

export class ConfigManager {
  private config!: AppConfig;
  readonly configPath: string;
  readonly configDir: string;

  constructor() {
    this.configPath = ensureConfigExists();
    this.configDir = path.dirname(this.configPath);
    try {
      fs.chmodSync(this.configPath, 0o600);
    } catch {
      // Best effort on filesystems without POSIX modes.
    }
    this.reload();
  }

  reload(): AppConfig {
    const raw = fs.readFileSync(this.configPath, "utf-8");
    this.config = normalizeConfig(yaml.load(raw) as AppConfig, this.configDir);
    return this.config;
  }

  get(): AppConfig {
    return this.config;
  }

  setLibraries(libraries: LibraryConfig[]): void {
    this.config.libraries = libraries.map((lib) => ({
      ...lib,
      path: path.resolve(lib.path),
    }));
    this.save();
  }

  setTmdbApiKey(apiKey: string): void {
    this.config.metadata.tmdb_api_key = apiKey.trim();
    this.save();
  }

  setFanartApiKey(apiKey: string): void {
    this.config.metadata.fanart_api_key = apiKey.trim();
    this.save();
  }

  setOpenSubtitlesApiKey(apiKey: string): void {
    if (!this.config.subtitles) {
      this.config.subtitles = {};
    }
    this.config.subtitles.opensubtitles_api_key = apiKey.trim();
    this.save();
  }

  setWyzieApiKey(apiKey: string): void {
    if (!this.config.subtitles) {
      this.config.subtitles = {};
    }
    this.config.subtitles.wyzie_api_key = apiKey.trim();
    this.save();
  }

  setPasswordHash(passwordHash: string): void {
    if (!this.config.auth) {
      this.config.auth = {};
    }
    this.config.auth.password_hash = passwordHash;
    this.save();
  }

  clearPasswordHash(): void {
    if (!this.config.auth) {
      this.config.auth = {};
    }
    this.config.auth.password_hash = "";
    this.save();
  }

  setPublicPrefix(prefix: string): void {
    const trimmed = prefix.trim().replace(/\/+$/, "");
    if (!this.config.server) {
      this.config.server = { port: 1818, host: "0.0.0.0" };
    }
    if (!trimmed) {
      delete this.config.server.public_prefix;
    } else {
      this.config.server.public_prefix = trimmed.startsWith("/")
        ? trimmed
        : `/${trimmed}`;
    }
    this.save();
  }

  setIncludeBetaReleases(includeBeta: boolean): void {
    this.config.updates = { include_beta: includeBeta };
    this.save();
  }

  setDownloadsDir(folderPath: string | null): void {
    if (!folderPath?.trim()) {
      delete this.config.downloads_dir;
    } else {
      this.config.downloads_dir = path.resolve(folderPath.trim());
    }
    this.save();
  }

  setHardwareAcceleration(
    backend: HardwareAccelerationBackend,
    device?: string | null,
  ): void {
    this.config.transcoding.hardware_acceleration = backend;
    if (device?.trim()) this.config.transcoding.hardware_device = device.trim();
    else delete this.config.transcoding.hardware_device;
    this.save();
  }

  save(): void {
    const payload = {
      server: {
        port: this.config.server.port,
        host: this.config.server.host,
        ...(this.config.server.public_prefix
          ? { public_prefix: this.config.server.public_prefix }
          : {}),
      },
      libraries: this.config.libraries.map((lib) => ({
        name: lib.name,
        type: lib.type,
        path: lib.path,
      })),
      metadata: this.config.metadata,
      subtitles: {
        opensubtitles_api_key:
          this.config.subtitles?.opensubtitles_api_key ?? "",
        wyzie_api_key: this.config.subtitles?.wyzie_api_key ?? "",
      },
      transcoding: {
        ...this.config.transcoding,
        cache_dir: toRelative(
          this.configDir,
          this.config.transcoding.cache_dir,
        ),
      },
      data_dir: toRelative(this.configDir, this.config.data_dir),
      ...(this.config.downloads_dir
        ? { downloads_dir: this.config.downloads_dir }
        : {}),
      auth: {
        password_hash: this.config.auth?.password_hash ?? "",
      },
      updates: {
        include_beta: Boolean(this.config.updates?.include_beta),
      },
    };

    fs.writeFileSync(this.configPath, yaml.dump(payload, { lineWidth: 120 }), {
      encoding: "utf-8",
      mode: 0o600,
    });
    try {
      fs.chmodSync(this.configPath, 0o600);
    } catch {
      // Best effort on filesystems without POSIX modes.
    }
    this.reload();
  }
}

export function loadConfig(): AppConfig {
  return new ConfigManager().get();
}

function isSqliteDatabase(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, "r");
    const header = Buffer.alloc(16);
    const bytes = fs.readSync(fd, header, 0, header.length, 0);
    fs.closeSync(fd);
    return bytes === 16 && header.toString("utf8") === "SQLite format 3\0";
  } catch {
    return false;
  }
}

/** Use media.db and migrate a single existing SQLite file from an older name. */
export function getDbPath(config: AppConfig): string {
  const target = path.join(config.data_dir, "media.db");
  if (fs.existsSync(target)) return target;

  try {
    const candidates = fs.readdirSync(config.data_dir)
      .filter((name) => name.endsWith(".db") && !name.endsWith(".bak"))
      .map((name) => path.join(config.data_dir, name))
      .filter((file) => fs.statSync(file).isFile() && isSqliteDatabase(file));
    if (candidates.length === 1) {
      const [source] = candidates;
      fs.renameSync(source, target);
      for (const suffix of ["-wal", "-shm"]) {
        if (fs.existsSync(`${source}${suffix}`)) {
          fs.renameSync(`${source}${suffix}`, `${target}${suffix}`);
        }
      }
    }
  } catch {
    // Leave initialization to SQLite when the data directory is unavailable.
  }

  return target;
}

export function getWebOutPath(): string {
  const candidates = [
    path.resolve(process.cwd(), "packages/web/out"),
    path.resolve(process.cwd(), "../web/out"),
    path.resolve(process.cwd(), "out"),
    path.resolve(process.cwd(), "../../web/out"),
    path.join(getProjectRoot(), "../web/out"),
  ];

  return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
}

export function getDefaultBrowsePath(): string {
  return os.homedir();
}

export function getBrowseShortcuts(): Array<{ label: string; path: string }> {
  const shortcuts: Array<{ label: string; path: string }> = [];
  const add = (label: string, shortcutPath: string) => {
    if (!shortcutPath || shortcuts.some((entry) => entry.path === shortcutPath)) return;
    shortcuts.push({ label, path: shortcutPath });
  };

  if (isContainerInstall()) {
    for (const folder of getContainerMediaFolders()) add(folder.label, folder.path);
  } else {
    add("Home", os.homedir());
  }

  if (process.platform === "darwin" && fs.existsSync("/Volumes")) {
    add("Volumes", "/Volumes");
  }

  if (process.platform === "win32") {
    for (const drive of "CDEFGHIJKLMNOPQRSTUVWXYZ") {
      const drivePath = `${drive}:\\`;
      try {
        if (fs.existsSync(drivePath)) add(`${drive}:`, drivePath);
      } catch {
        // ignore inaccessible drives
      }
    }
  } else if (fs.existsSync("/media")) {
    add("Media", "/media");
    if (isContainerInstall() && fs.existsSync("/mnt")) add("Mounted drives", "/mnt");
  }

  add("Root", process.platform === "win32" ? "C:\\" : "/");
  return shortcuts;
}
