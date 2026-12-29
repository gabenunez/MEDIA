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
const MAX_INLINE_LOGO_BYTES = 32 * 1024;
const MAX_LOGO_CANDIDATES_PER_LANGUAGE = 4;
const COMPACT_LOGO_RATIO = 1.5;
const MAX_BACKDROP_BYTES = 12 * 1024 * 1024;
const MAX_BACKDROP_PIXELS = 16_000_000;
const NO_ARTWORK_RETRY_MS = 60 * 60 * 1000;
const ERROR_RETRY_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 5000;

type FanartImage = { url?: string; lang?: string; likes?: string };
type Fanart = Partial<Record<
  "hdmovielogo" | "movielogo" | "hdtvlogo" | "clearlogo" |
  "moviebackground" | "movie4kbackground" | "showbackground",
  FanartImage[]
>>;
type ArtworkItem = Pick<MediaItem, "type" | "tmdbId">;
type LogoSource = { image: Buffer; aspectRatio: number };
type PreparedLogo = LogoSource & { presentation: Buffer | null };
type AssetOutcome = "cached" | "saved" | "unavailable" | "unreadable" | "deferred" | "failed";
type AssetSync = { outcome: AssetOutcome; changed?: boolean };
type MissOutcome = "unavailable" | "deferred";
export type ArtworkSyncResult = {
  changed: boolean;
  searched: boolean;
  logo: AssetOutcome;
  backdrop: AssetOutcome;
};

function* rankedImageGroups(groups: Array<FanartImage[] | undefined>, languages: string[]): Generator<URL[]> {
  const images = groups.flatMap((group) => Array.isArray(group) ? group : []);
  const seen = new Set<string>();
  for (const preferred of new Set(languages)) {
    const candidates = images.filter((image) => {
      if (typeof image?.url !== "string") return false;
      const lang = typeof image.lang === "string" ? image.lang.toLowerCase() : "";
      return (lang === "00" ? "" : lang) === preferred;
    });
    candidates.sort((a, b) => (Number(b.likes) || 0) - (Number(a.likes) || 0));
    const urls: URL[] = [];
    for (const candidate of candidates) {
      try {
        const url = new URL(candidate.url ?? "");
        if (
          !ASSET_HOSTS.has(url.hostname) || url.port || url.username || url.password ||
          (url.protocol !== "http:" && url.protocol !== "https:")
        ) continue;
        // Fanart v3 can return HTTP image links.
        url.protocol = "https:";
        if (seen.has(url.href)) continue;
        seen.add(url.href);
        urls.push(url);
      } catch {
        // Ignore invalid image links.
      }
    }
    if (urls.length) yield urls;
  }
}

function selectImage(groups: Array<FanartImage[] | undefined>, languages: string[]): URL | undefined {
  for (const [url] of rankedImageGroups(groups, languages)) return url;
}

/** Crop only fully transparent edges so shadows and antialiasing stay intact. */
async function trimLogo(image: Buffer): Promise<LogoSource | null> {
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
  return {
    image: cropWidth === width && cropHeight === height ? image :
      await sharp(data, { raw: { width, height, channels: 4 } })
        .extract({ left, top, width: cropWidth, height: cropHeight }).png().toBuffer(),
    aspectRatio: cropWidth / cropHeight,
  };
}

async function chooseLogo(
  groups: Array<FanartImage[] | undefined>,
  languages: string[],
): Promise<PreparedLogo | undefined> {
  let unreadable: PreparedLogo | undefined;
  let failed = false;
  for (const urls of rankedImageGroups(groups, languages)) {
    let best: PreparedLogo | undefined;
    // Fanart does not describe the visible bounds. Inspect only the most
    // popular candidates per language to keep scan traffic bounded.
    for (const url of urls.slice(0, MAX_LOGO_CANDIDATES_PER_LANGUAGE)) {
      try {
        const downloaded = await downloadImage(url, MAX_LOGO_BYTES);
        if (!downloaded.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
          throw new Error("Fanart logo is not a PNG");
        }
        const source = await trimLogo(downloaded);
        if (!source || (best && source.aspectRatio <= best.aspectRatio)) continue;
        const presentation = await prepareReadableLogo(source.image, MAX_LOGO_PIXELS);
        if (presentation) best = { ...source, presentation };
        else unreadable ??= { ...source, presentation: null };
      } catch {
        failed = true;
      }
    }
    if (best) return best;
  }
  if (failed) throw new Error("Could not check Fanart clear logos");
  return unreadable;
}

function isFanartAssetUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    (host === "fanart.tv" || host.endsWith(".fanart.tv"))
  );
}

async function downloadImage(url: URL, maxBytes: number): Promise<Buffer> {
  if (!isFanartAssetUrl(url)) throw new Error("Fanart image host is not allowed");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Fanart image download failed");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("Fanart image exceeds size limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  return Buffer.concat(chunks, length);
}

export class FanartArtworkService {
  private readonly cacheDir: string;
  private readonly imagesDir: string;
  private readonly inFlight = new Map<string, Promise<ArtworkSyncResult>>();
  private readonly inlineInFlight = new Map<string, Promise<Buffer | null>>();
  private readonly inlinePresentation = new Map<string, {
    dataUrl: string | null;
    inlineSize?: { width: number; height: number } | null;
  }>();
  private readonly misses = new Map<string, { retryAfter: number; outcome: MissOutcome }>();
  private readonly downloads = new PQueue({ concurrency: 4 });

  constructor(
    private readonly config: AppConfig,
    private readonly metadata: Pick<MetadataService, "getTvdbId">,
  ) {
    this.cacheDir = path.join(config.data_dir, "cache", "logos");
    this.imagesDir = path.join(config.data_dir, "cache", "images");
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

  private cacheKey({ type, tmdbId }: ArtworkItem, language = this.language): string {
    return `v2-${type}-${tmdbId}-${language}`;
  }

  private trimmedPath(cacheKey: string): string {
    return path.join(this.cacheDir, `${cacheKey}-trimmed.png`);
  }

  private presentationPath(cacheKey: string, version = 5): string {
    return path.join(this.cacheDir, `${cacheKey}-readable-v${version}.png`);
  }

  private legacyPresentationPaths(cacheKey: string): string[] {
    return [4, 3, 2, 1].map((version) => this.presentationPath(cacheKey, version));
  }

  private inlineLogoPath(presentationPath: string): string {
    return `${presentationPath}.inline-v1.webp`;
  }

  private backdropFilename(cacheKey: string): string {
    const hash = createHash("sha256").update(`fanart-playback-v1:${cacheKey}`).digest("hex");
    return `fanart-${hash}.jpg`;
  }

  private isCached(file: string): Promise<boolean> {
    return fs.stat(file).then((stat) => stat.isFile(), () => false);
  }

  private async cachedLogoFile(item: ArtworkItem): Promise<string | null> {
    if (!this.configured || !item.tmdbId) return null;
    const key = this.cacheKey(item);
    const current = this.presentationPath(key);
    const [hasNew, rejected] = await Promise.all([this.isCached(current), this.isCached(`${current}.rejected`)]);
    if (hasNew) return current;
    if (rejected) return null;
    const legacy = this.legacyPresentationPaths(key);
    const old = (await Promise.all(legacy.map(async (file) => await this.isCached(file) ? file : null))).find(Boolean);
    if (old) return old;

    // Until the next scan, existing artwork without a rejection can still be
    // served directly from disk, without a remote lookup.
    const trimmed = this.trimmedPath(key);
    const [hasTrimmed, ...rejections] = await Promise.all([
      this.isCached(trimmed), ...legacy.map((file) => this.isCached(`${file}.rejected`)),
    ]);
    return hasTrimmed && !rejections.some(Boolean) ? trimmed : null;
  }

  private rememberInlinePresentation(
    inlinePath: string,
    value: { dataUrl: string | null; inlineSize?: { width: number; height: number } | null },
  ) {
    if (this.inlinePresentation.size >= 256) {
      const oldest = this.inlinePresentation.keys().next().value;
      if (oldest !== undefined) this.inlinePresentation.delete(oldest);
    }
    this.inlinePresentation.set(inlinePath, value);
  }

  async cachedLogo(item: ArtworkItem, options?: { prepareInline?: boolean }) {
    const file = await this.cachedLogoFile(item);
    if (!file) return null;
    const inlinePath = this.inlineLogoPath(file);
    const cached = this.inlinePresentation.get(inlinePath);
    if (cached) {
      if (!options?.prepareInline) return { dataUrl: cached.dataUrl, inlineSize: null };
      if (cached.inlineSize !== undefined) {
        return {
          dataUrl: cached.inlineSize ? cached.dataUrl : null,
          inlineSize: cached.inlineSize,
        };
      }
    }

    let compact: Buffer | null = cached?.dataUrl === null
      ? null
      : await fs.readFile(inlinePath).catch(() => null);
    if (!compact && options?.prepareInline) {
      // Existing libraries may have the full logo but no compact copy. Repair
      // the single Home logo from the local cache, never from Fanart on load.
      let pending = this.inlineInFlight.get(file);
      if (!pending) {
        pending = this.syncInlineLogo(file)
          .then(() => fs.readFile(inlinePath))
          .catch(() => null)
          .finally(() => this.inlineInFlight.delete(file));
        this.inlineInFlight.set(file, pending);
      }
      compact = await pending;
    }
    if (!compact?.length) {
      // A non-Home read must not cache a miss: Home can still repair a compact
      // copy from the existing trimmed logo on its next request.
      if (options?.prepareInline) {
        this.rememberInlinePresentation(inlinePath, { dataUrl: null, inlineSize: null });
      }
      return { dataUrl: null, inlineSize: null };
    }
    if (compact.length > MAX_INLINE_LOGO_BYTES) {
      this.rememberInlinePresentation(inlinePath, { dataUrl: null, inlineSize: null });
      return { dataUrl: null, inlineSize: null };
    }

    const dataUrl = cached?.dataUrl ?? `data:image/webp;base64,${compact.toString("base64")}`;
    if (!options?.prepareInline) {
      this.rememberInlinePresentation(inlinePath, { dataUrl, inlineSize: cached?.inlineSize });
      return { dataUrl, inlineSize: null };
    }

    const inlineSize = cached?.inlineSize ?? await sharp(compact, { limitInputPixels: MAX_LOGO_PIXELS }).metadata()
      .then(({ format, width, height }) => format === "webp" && width && height ? { width, height } : null)
      .catch(() => null);
    this.rememberInlinePresentation(inlinePath, { dataUrl, inlineSize });
    return { dataUrl: inlineSize ? dataUrl : null, inlineSize };
  }

  async readCachedLogo(item: ArtworkItem): Promise<Buffer | null> {
    const file = await this.cachedLogoFile(item);
    return file ? fs.readFile(file).catch(() => null) : null;
  }

  async playbackBackdropPath(item: ArtworkItem): Promise<string | null> {
    if (!this.configured || !item.tmdbId) return null;
    const filename = this.backdropFilename(this.cacheKey(item));
    return await this.isCached(path.join(this.imagesDir, filename)) ? `/api/images/${filename}` : null;
  }

  /** Fetch missing assets during ingest, sharing one Fanart lookup per title. */
  async syncArtwork({ type, tmdbId }: ArtworkItem): Promise<ArtworkSyncResult> {
    const apiKey = this.apiKey;
    if (!apiKey || !tmdbId) {
      return { changed: false, searched: false, logo: "unavailable", backdrop: "unavailable" };
    }

    const language = this.language;
    const cacheKey = this.cacheKey({ type, tmdbId }, language);
    const presentationPath = this.presentationPath(cacheKey);
    const inlinePath = this.inlineLogoPath(presentationPath);
    const rejectedPath = `${presentationPath}.rejected`;
    const backdropPath = path.join(this.imagesDir, this.backdropFilename(cacheKey));
    const requestKey = `${cacheKey}-${createHash("sha256").update(apiKey).digest("hex")}`;
    // Older presentations can still be read until a scan softens their backing.
    const [logoCached, compactCached, logoRejected, backdropCached] = await Promise.all(
      [presentationPath, inlinePath, rejectedPath, backdropPath]
        .map((file) => this.isCached(file)),
    );
    const logoKey = `${requestKey}:logo`;
    const backdropKey = `${requestKey}:backdrop`;
    const existingLogo = logoCached ? (compactCached ? "cached" : this.recentMiss(logoKey)) :
      logoRejected ? "unreadable" : this.recentMiss(logoKey);
    const existingBackdrop = backdropCached ? "cached" : this.recentMiss(backdropKey);
    if (existingLogo && existingBackdrop) {
      return { changed: false, searched: false, logo: existingLogo, backdrop: existingBackdrop };
    }
    const pending = this.inFlight.get(requestKey);
    if (pending) return pending;

    const task = this.downloads.add<ArtworkSyncResult>(async () => {
      let searched = false;
      let fanart: Promise<Fanart | null> | undefined;
      const getFanart = () => fanart ??= this.fetchFanart(type, tmdbId, apiKey, () => { searched = true; });
      const [logo, backdrop]: [AssetSync, AssetSync] = await Promise.all([
        existingLogo
          ? { outcome: existingLogo }
          : this.attempt(logoKey, () => logoCached
            ? this.syncInlineLogo(presentationPath)
            : this.syncLogo(cacheKey, type, language, getFanart)),
        existingBackdrop ? { outcome: existingBackdrop } : this.attempt(backdropKey, async () => {
          const data = await getFanart();
          if (!data) return { outcome: "unavailable" };
          const url = selectImage(
            type === "movie" ? [data.moviebackground, data.movie4kbackground] : [data.showbackground],
            ["", "en", language],
          );
          if (!url) return { outcome: "unavailable" };
          const source = sharp(await downloadImage(url, MAX_BACKDROP_BYTES), { limitInputPixels: MAX_BACKDROP_PIXELS });
          const { format, autoOrient } = await source.metadata();
          if (!["jpeg", "png", "webp"].includes(format ?? "") || autoOrient.width <= autoOrient.height) {
            return { outcome: "unavailable" };
          }
          const image = await source.autoOrient()
            .resize({ width: 1920, height: 1080, fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 84 })
            .toBuffer();
          await this.writeCacheFile(backdropPath, image);
          return { outcome: "saved", changed: true };
        }),
      ]);
      return {
        changed: Boolean(logo.changed || backdrop.changed),
        searched,
        logo: logo.outcome,
        backdrop: backdrop.outcome,
      };
    }, { throwOnTimeout: true }).finally(() => this.inFlight.delete(requestKey));
    this.inFlight.set(requestKey, task);
    return task;
  }

  private async syncLogo(
    cacheKey: string,
    type: ArtworkItem["type"],
    language: string,
    getFanart: () => Promise<Fanart | null>,
  ): Promise<AssetSync> {
    const trimmedPath = this.trimmedPath(cacheKey);
    const cached = await fs.readFile(trimmedPath).catch(() => null);
    let source: LogoSource | null = null;
    if (cached) {
      source = await sharp(cached, { limitInputPixels: MAX_LOGO_PIXELS }).metadata()
        .then(({ width, height }) => ({ image: cached, aspectRatio: width / height }), () => null);
    }
    if (!source) {
      const original = await fs.readFile(path.join(this.cacheDir, `${cacheKey}.png`)).catch(() => null);
      source = original ? await trimLogo(original).catch(() => null) : null;
    }
    let selected: PreparedLogo | undefined;
    if (source) {
      const presentation = await prepareReadableLogo(source.image, MAX_LOGO_PIXELS).catch(() => undefined);
      if (presentation !== undefined) selected = { ...source, presentation };
    }
    // Reconsider tall or compact artwork once when upgrading cached logos.
    // Keep a readable cached logo if Fanart cannot offer a wider replacement.
    const reconsiderShape = selected && selected.aspectRatio < COMPACT_LOGO_RATIO &&
      !await this.isCached(this.presentationPath(cacheKey, 4)); // v4 already ranks by shape.
    if (!selected?.presentation || reconsiderShape) {
      try {
        const data = await getFanart();
        if (data) {
          const candidate = await chooseLogo(
            type === "movie" ? [data.hdmovielogo, data.movielogo] : [data.hdtvlogo, data.clearlogo],
            ["en", language, ""],
          );
          if (candidate && (!selected?.presentation ||
            (candidate.presentation && candidate.aspectRatio > selected.aspectRatio))) selected = candidate;
        }
      } catch (err) {
        if (!selected?.presentation) throw err;
      }
    }
    if (!selected) return { outcome: "unavailable" };
    if (selected.image !== cached) await this.writeCacheFile(trimmedPath, selected.image);

    const presentationPath = this.presentationPath(cacheKey);
    if (selected.presentation) {
      await this.writeCacheFile(presentationPath, selected.presentation);
      // The PNG remains usable even if its optional compact variant fails.
      await this.writeInlineLogo(presentationPath, selected.presentation).catch(() => {});
    } else {
      await this.writeCacheFile(`${presentationPath}.rejected`, Buffer.alloc(0));
    }
    return { outcome: selected.presentation ? "saved" : "unreadable", changed: true };
  }

  private async syncInlineLogo(presentationPath: string): Promise<AssetSync> {
    const image = await fs.readFile(presentationPath);
    return { outcome: "cached", changed: await this.writeInlineLogo(presentationPath, image) };
  }

  private async writeInlineLogo(presentationPath: string, image: Buffer): Promise<boolean> {
    const source = sharp(image, { limitInputPixels: MAX_LOGO_PIXELS * 2 });
    const destination = this.inlineLogoPath(presentationPath);
    // Preparing this during scans keeps the first paint within one response
    // without attaching large original PNGs to the catalog payload.
    for (const width of [1024, 768, 512]) {
      const compact = await source.clone()
        .resize({ width, height: Math.round(width / 3), fit: "inside", withoutEnlargement: true })
        .webp({ quality: 84, alphaQuality: 95 })
        .toBuffer();
      if (compact.length <= MAX_INLINE_LOGO_BYTES) {
        await this.writeCacheFile(destination, compact);
        this.inlinePresentation.delete(destination);
        return true;
      }
    }
    // Record that this logo needs the normal endpoint rather than re-encoding on every scan.
    await this.writeCacheFile(destination, Buffer.alloc(0));
    this.inlinePresentation.delete(destination);
    return false;
  }

  private recentMiss(key: string): MissOutcome | undefined {
    const miss = this.misses.get(key);
    return miss && miss.retryAfter > Date.now() ? miss.outcome : undefined;
  }

  private async attempt(key: string, write: () => Promise<AssetSync>): Promise<AssetSync> {
    try {
      const result = await write();
      if (!result.changed && result.outcome === "unavailable") this.rememberMiss(key, "unavailable", NO_ARTWORK_RETRY_MS);
      return result;
    } catch {
      this.rememberMiss(key, "deferred", ERROR_RETRY_MS);
      return { outcome: "failed" };
    }
  }

  private rememberMiss(key: string, outcome: MissOutcome, retryMs: number): void {
    this.misses.delete(key);
    if (this.misses.size >= 4096) {
      const oldest = this.misses.keys().next().value;
      if (oldest !== undefined) this.misses.delete(oldest);
    }
    this.misses.set(key, { outcome, retryAfter: Date.now() + retryMs });
  }

  private async fetchFanart(
    type: ArtworkItem["type"],
    tmdbId: number,
    apiKey: string,
    onSearch: () => void,
  ): Promise<Fanart | null> {
    const fanartId = type === "movie" ? tmdbId : await this.metadata.getTvdbId(tmdbId);
    if (!fanartId) return null;
    const url = new URL(`${FANART_API}/${type === "movie" ? "movies" : "tv"}/${fanartId}`);
    url.searchParams.set("api_key", apiKey);
    onSearch();
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Fanart lookup failed");
    return await response.json() as Fanart;
  }

  private async writeCacheFile(cachePath: string, image: Buffer): Promise<void> {
    const temporaryPath = `${cachePath}.${randomUUID()}.tmp`;
    await fs.mkdir(path.dirname(cachePath), { recursive: true });
    try {
      await fs.writeFile(temporaryPath, image);
      await fs.rename(temporaryPath, cachePath);
    } finally {
      await fs.rm(temporaryPath, { force: true });
    }
  }
}
