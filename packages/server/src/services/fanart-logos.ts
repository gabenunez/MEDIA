import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { AppConfig } from "@media-app/shared";
import PQueue from "p-queue";
import sharp from "sharp";
import type { MediaItem } from "../db/schema.js";
import { prepareReadableLogo } from "./logo-readability.js";
import type { MetadataService } from "./metadata.js";

const FANART_API = "https://webservice.fanart.tv/v3";
const ASSET_HOSTS = new Set(["assets.fanart.tv", "fanart.tv", "www.fanart.tv"]);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const MAX_LOGO_PIXELS = 4_000_000;
const NO_LOGO_RETRY_MS = 60 * 60 * 1000;
const ERROR_RETRY_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 5000;

type Logo = { url?: string; lang?: string; likes?: string };
type Fanart = Partial<Record<"hdmovielogo" | "movielogo" | "hdtvlogo" | "clearlogo", Logo[]>>;
type LogoItem = Pick<MediaItem, "type" | "tmdbId">;

function selectLogo(data: Fanart, type: LogoItem["type"], language: string): URL | undefined {
  const groups = type === "movie"
    ? [data.hdmovielogo, data.movielogo]
    : [data.hdtvlogo, data.clearlogo];
  // Fanart exposes likes, but no per-image download counts. Prefer HD on tied likes.
  const logos = groups.flatMap((group) => Array.isArray(group) ? group : []);
  const preferredLanguages = new Set(["en", language, ""]);
  for (const preferred of preferredLanguages) {
    const candidates = logos.filter((logo) => {
      if (typeof logo?.url !== "string") return false;
      const lang = typeof logo.lang === "string" ? logo.lang.toLowerCase() : "";
      return (lang === "00" ? "" : lang) === preferred;
    });
    candidates.sort((a, b) => (Number(b.likes) || 0) - (Number(a.likes) || 0));
    for (const candidate of candidates) {
      try {
        const url = new URL(candidate.url ?? "");
        if (
          !ASSET_HOSTS.has(url.hostname) || url.port || url.username || url.password ||
          (url.protocol !== "http:" && url.protocol !== "https:")
        ) continue;
        // Fanart v3 can return HTTP image links.
        url.protocol = "https:";
        return url;
      } catch {
        // Ignore invalid image links.
      }
    }
  }
}

/** Crop only fully transparent edges so shadows and antialiasing stay intact. */
async function trimLogo(image: Buffer): Promise<Buffer | null> {
  const { data, info: { width, height } } = await sharp(image, { limitInputPixels: MAX_LOGO_PIXELS })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = y;
    }
  }

  if (right < 0) return null;
  const cropWidth = right - left + 1;
  const cropHeight = bottom - top + 1;
  if (cropWidth === width && cropHeight === height) return image;

  return sharp(data, { raw: { width, height, channels: 4 } })
    .extract({ left, top, width: cropWidth, height: cropHeight })
    .png()
    .toBuffer();
}

async function downloadLogo(url: URL): Promise<Buffer | null> {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Fanart logo download failed");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_LOGO_BYTES) throw new Error("Fanart logo exceeds size limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  const image = Buffer.concat(chunks, length);
  if (!image.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error("Fanart logo is not a PNG");
  }
  return trimLogo(image);
}

export class FanartLogoService {
  private readonly cacheDir: string;
  private readonly inFlight = new Map<string, Promise<boolean>>();
  private readonly retryAfter = new Map<string, number>();
  private readonly downloads = new PQueue({ concurrency: 4 });

  constructor(
    private readonly config: AppConfig,
    private readonly metadata: Pick<MetadataService, "getTvdbId">,
  ) {
    this.cacheDir = path.join(config.data_dir, "cache", "logos");
  }

  get configured(): boolean {
    return Boolean(this.apiKey);
  }

  private get apiKey(): string | undefined {
    const key = this.config.metadata?.fanart_api_key?.trim();
    return key === "YOUR_KEY_HERE" ? undefined : key;
  }

  private get language(): string {
    return this.config.metadata.language?.toLowerCase().match(/^[a-z]{2,3}(?=-|$)/)?.[0] ?? "en";
  }

  private cacheKey({ type, tmdbId }: LogoItem, language = this.language): string {
    return `v2-${type}-${tmdbId}-${language}`;
  }

  private trimmedPath(cacheKey: string): string {
    return path.join(this.cacheDir, `${cacheKey}-trimmed.png`);
  }

  private presentationPath(cacheKey: string): string {
    return path.join(this.cacheDir, `${cacheKey}-readable-v1.png`);
  }

  private isCached(file: string): Promise<boolean> {
    return fs.stat(file).then((stat) => stat.isFile(), () => false);
  }

  async hasCachedLogo(item: LogoItem): Promise<boolean> {
    if (!this.configured || !item.tmdbId) return false;
    return this.isCached(this.presentationPath(this.cacheKey(item)));
  }

  async readCachedLogo(item: LogoItem): Promise<Buffer | null> {
    if (!this.configured || !item.tmdbId) return null;
    return fs.readFile(this.presentationPath(this.cacheKey(item))).catch(() => null);
  }

  /** Populate the disk cache during ingest. Returns true when a new logo is saved. */
  async syncLogo({ type, tmdbId }: LogoItem): Promise<boolean> {
    const apiKey = this.apiKey;
    if (!apiKey || !tmdbId) return false;

    const language = this.language;
    const cacheKey = this.cacheKey({ type, tmdbId }, language);
    const presentationPath = this.presentationPath(cacheKey);
    const rejectedPath = `${presentationPath}.rejected`;
    if ((await Promise.all([this.isCached(presentationPath), this.isCached(rejectedPath)])).some(Boolean)) {
      return false;
    }

    // A newly configured key should retry even if the previous key failed.
    const requestKey = `${cacheKey}-${createHash("sha256").update(apiKey).digest("hex")}`;
    if ((this.retryAfter.get(requestKey) ?? 0) > Date.now()) return false;
    const pending = this.inFlight.get(requestKey);
    if (pending) return pending;

    const task = this.downloads.add(async () => {
      // Previously scanned logos can be checked without a trip to Fanart.tv.
      const trimmedPath = this.trimmedPath(cacheKey);
      const cached = await fs.readFile(trimmedPath).catch(() => null);
      let prepared = cached ? await prepareReadableLogo(cached, MAX_LOGO_PIXELS).catch(() => undefined) : undefined;
      if (prepared === undefined) {
        const original = await fs.readFile(path.join(this.cacheDir, `${cacheKey}.png`)).catch(() => null);
        const trimmed = original ? await trimLogo(original).catch(() => null) : null;
        const image = trimmed ?? await this.fetchLogo(type, tmdbId, language, apiKey);
        if (!image) {
          this.rememberMiss(requestKey, NO_LOGO_RETRY_MS);
          return false;
        }
        prepared = await prepareReadableLogo(image, MAX_LOGO_PIXELS);
        await this.writeCacheFile(trimmedPath, image);
      }

      if (prepared) await this.writeCacheFile(presentationPath, prepared);
      else await this.writeCacheFile(rejectedPath, Buffer.alloc(0));
      return true;
    })
      .then((saved) => saved === true, () => {
        this.rememberMiss(requestKey, ERROR_RETRY_MS);
        return false;
      })
      .finally(() => this.inFlight.delete(requestKey));
    this.inFlight.set(requestKey, task);
    return task;
  }

  private rememberMiss(key: string, retryMs: number): void {
    this.retryAfter.delete(key);
    if (this.retryAfter.size >= 4096) {
      const oldest = this.retryAfter.keys().next().value;
      if (oldest !== undefined) this.retryAfter.delete(oldest);
    }
    this.retryAfter.set(key, Date.now() + retryMs);
  }

  private async fetchLogo(
    type: LogoItem["type"],
    tmdbId: number,
    language: string,
    apiKey: string,
  ): Promise<Buffer | null> {
    const fanartId = type === "movie" ? tmdbId : await this.metadata.getTvdbId(tmdbId);
    if (!fanartId) return null;
    const url = new URL(`${FANART_API}/${type === "movie" ? "movies" : "tv"}/${fanartId}`);
    url.searchParams.set("api_key", apiKey);
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Fanart lookup failed");

    const logo = selectLogo(await response.json() as Fanart, type, language);
    return logo ? downloadLogo(logo) : null;
  }

  private async writeCacheFile(cachePath: string, image: Buffer): Promise<void> {
    const temporaryPath = `${cachePath}.${randomUUID()}.tmp`;
    await fs.mkdir(this.cacheDir, { recursive: true });
    try {
      await fs.writeFile(temporaryPath, image);
      await fs.rename(temporaryPath, cachePath);
    } finally {
      await fs.rm(temporaryPath, { force: true });
    }
  }
}
