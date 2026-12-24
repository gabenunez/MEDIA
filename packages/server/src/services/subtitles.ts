import fs from "node:fs";
import path from "node:path";
import { eq, and, or } from "drizzle-orm";
import {
  convertAssToVtt,
  convertSrtToVtt,
  convertSubtitleToVtt,
  isBitmapSubtitleCodec,
  isOnlineSubtitleSource,
  isStyledSubtitleCodec,
  isSubtitleFile,
  normalizeSubtitleCodec,
  subtitleCodecFromPath,
  subtitleKindForCodec,
} from "@media-app/shared";
import type { AppConfig } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import { subtitles, movieFiles, tvEpisodes } from "../db/schema.js";
import {
  extractEmbeddedSubtitle,
  type ProbeResult,
} from "../utils/ffmpeg.js";
import { subtitleHasContent } from "../utils/subtitle-content.js";
import { saveSubtitleOneAtATime } from "./subtitle-save-queue.js";

/** Avoid loading a multi-megabyte sidecar into memory for every episode at once. */
const MAX_SUBTITLE_TEXT_BYTES = 8 * 1024 * 1024;

function readSubtitleText(filePath: string): string | null {
  try {
    const size = fs.statSync(filePath).size;
    if (size > MAX_SUBTITLE_TEXT_BYTES) {
      console.warn(`Skipping oversized subtitle (${size} bytes): ${filePath}`);
      return null;
    }
    return fs.readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}

const LANGUAGE_MAP: Record<string, string> = {
  en: "English",
  eng: "English",
  es: "Spanish",
  spa: "Spanish",
  fr: "French",
  fre: "French",
  fra: "French",
  de: "German",
  ger: "German",
  deu: "German",
  it: "Italian",
  ita: "Italian",
  ja: "Japanese",
  jpn: "Japanese",
  ko: "Korean",
  kor: "Korean",
  pt: "Portuguese",
  por: "Portuguese",
  ru: "Russian",
  rus: "Russian",
  zh: "Chinese",
  zho: "Chinese",
  chi: "Chinese",
};

function parseSubtitleLanguage(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  const parts = base.split(".");
  if (parts.length >= 2) {
    const langPart = parts[parts.length - 1].toLowerCase();
    return LANGUAGE_MAP[langPart] ?? langPart;
  }
  return "Unknown";
}

function displayLanguage(code: string): string {
  return LANGUAGE_MAP[code.toLowerCase()] ?? code;
}

export interface EmbeddedSubtitleLocation {
  streamIndex: number;
  codec: string | null;
  kind: "text" | "bitmap";
}

export function parseEmbeddedSubtitleLocation(
  cachePath: string,
): EmbeddedSubtitleLocation | null {
  const versioned = cachePath.match(
    /_sub_(\d+)\.([a-z0-9_]+)\.(vtt|bitmap)$/i,
  );
  if (versioned) {
    const codec = normalizeSubtitleCodec(versioned[2]);
    return {
      streamIndex: parseInt(versioned[1]!, 10),
      codec,
      kind: versioned[3]!.toLowerCase() === "bitmap"
        ? "bitmap"
        : subtitleKindForCodec(codec),
    };
  }
  const legacy = cachePath.match(/_sub_(\d+)\.vtt$/i);
  if (legacy) {
    return {
      streamIndex: parseInt(legacy[1]!, 10),
      codec: null,
      kind: "text",
    };
  }
  return null;
}

export function subtitleTrackDescriptor(
  subtitle: Pick<typeof subtitles.$inferSelect, "source" | "pathOrIndex">,
) {
  if (subtitle.source === "embedded") {
    const embedded = parseEmbeddedSubtitleLocation(subtitle.pathOrIndex);
    const codec = embedded?.codec ?? "webvtt";
    return {
      codec,
      kind: embedded?.kind ?? "text" as const,
      styled: isStyledSubtitleCodec(codec),
      streamIndex: embedded?.streamIndex ?? null,
    };
  }

  const codec = subtitleCodecFromPath(subtitle.pathOrIndex) ?? "webvtt";
  return {
    codec,
    kind: subtitleKindForCodec(codec),
    styled: isStyledSubtitleCodec(codec),
    streamIndex: null,
  };
}

function embeddedCachePath(
  type: "movie" | "episode",
  fileId: number,
  streamIndex: number,
  codec: string | null,
): { path: string; kind: "text" | "bitmap" } {
  const normalized = normalizeSubtitleCodec(codec) ?? "embedded";
  const safeCodec = normalized.replace(/[^a-z0-9]+/g, "_").slice(0, 40) || "embedded";
  const kind = subtitleKindForCodec(normalized);
  return {
    kind,
    path: `${type}_${fileId}_sub_${streamIndex}.${safeCodec}.${kind === "bitmap" ? "bitmap" : "vtt"}`,
  };
}

export function subtitleToTrack(subtitle: typeof subtitles.$inferSelect) {
  const descriptor = subtitleTrackDescriptor(subtitle);
  return {
    id: subtitle.id,
    language: subtitle.language,
    label: subtitle.label,
    source: subtitle.source,
    codec: descriptor.codec,
    kind: descriptor.kind,
    styled: descriptor.styled,
    streamIndex: descriptor.streamIndex,
  };
}

export class SubtitleService {
  private cacheDir: string;

  constructor(
    private db: DatabaseInstance,
    config: AppConfig,
  ) {
    const configuredCacheDir = path.join(config.data_dir, "cache", "subtitles");
    fs.mkdirSync(configuredCacheDir, { recursive: true });
    // Release directories expose data through symlinks. Store canonical paths
    // in SQLite so cleanup cannot treat durable files as stray after a deploy.
    this.cacheDir = fs.realpathSync(configuredCacheDir);
  }

  async discoverForMovieFile(
    movieFileId: number,
    filePath: string,
    probe: ProbeResult | null,
  ): Promise<void> {
    await this.db
      .delete(subtitles)
      .where(
        and(
          eq(subtitles.movieFileId, movieFileId),
          or(
            eq(subtitles.source, "external"),
            eq(subtitles.source, "embedded"),
          ),
        ),
      );

    await this.discoverExternal(filePath, { movieFileId });
    if (probe) {
      await this.discoverEmbedded(movieFileId, "movie", filePath, probe);
    }
  }

  async discoverForEpisode(
    episodeId: number,
    filePath: string,
    probe: ProbeResult | null,
  ): Promise<void> {
    await this.db
      .delete(subtitles)
      .where(
        and(
          eq(subtitles.episodeId, episodeId),
          or(
            eq(subtitles.source, "external"),
            eq(subtitles.source, "embedded"),
          ),
        ),
      );

    await this.discoverExternal(filePath, { episodeId });
    if (probe) {
      await this.discoverEmbedded(episodeId, "episode", filePath, probe);
    }
  }

  async listForMovieFile(movieFileId: number) {
    const rows = await this.db.query.subtitles.findMany({
      where: eq(subtitles.movieFileId, movieFileId),
    });
    return this.filterTracksWithContent(rows);
  }

  async listForEpisode(episodeId: number) {
    const rows = await this.db.query.subtitles.findMany({
      where: eq(subtitles.episodeId, episodeId),
    });
    return this.filterTracksWithContent(rows);
  }

  private async filterTracksWithContent(
    rows: Array<typeof subtitles.$inferSelect>,
  ) {
    const tracks = [];

    for (const row of rows) {
      if (await this.rowHasContent(row)) {
        tracks.push(subtitleToTrack(row));
      } else if (!isOnlineSubtitleSource(row.source)) {
        await this.deleteSubtitle(row.id);
      }
    }

    return tracks;
  }

  private async rowHasContent(
    subtitle: typeof subtitles.$inferSelect,
  ): Promise<boolean> {
    const descriptor = subtitleTrackDescriptor(subtitle);
    if (descriptor.kind === "bitmap") {
      if (subtitle.source === "embedded") return descriptor.streamIndex != null;
      return fs.existsSync(subtitle.pathOrIndex);
    }
    try {
      const content = await this.getSubtitleContent(subtitle);
      return subtitleHasContent(content);
    } catch {
      return false;
    }
  }

  async attachOpenSubtitlesDownload(params: {
    movieFileId?: number;
    episodeId?: number;
    opensubtitlesFileId: number;
    language: string;
    release: string;
    rawContent: string;
  }) {
    return this.attachOnlineDownload({
      movieFileId: params.movieFileId,
      episodeId: params.episodeId,
      cacheKey: `os_${params.movieFileId ?? params.episodeId}_${params.opensubtitlesFileId}`,
      language: params.language,
      release: params.release,
      rawContent: params.rawContent,
      source: "opensubtitles",
    });
  }

  async attachWyzieDownload(params: {
    movieFileId?: number;
    episodeId?: number;
    wyzieId: string;
    language: string;
    release: string;
    rawContent: string;
  }) {
    const safeId = params.wyzieId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
    return this.attachOnlineDownload({
      movieFileId: params.movieFileId,
      episodeId: params.episodeId,
      cacheKey: `wyzie_${params.movieFileId ?? params.episodeId}_${safeId || "sub"}`,
      language: params.language,
      release: params.release,
      rawContent: params.rawContent,
      source: "wyzie",
    });
  }

  private async attachOnlineDownload(params: {
    movieFileId?: number;
    episodeId?: number;
    cacheKey: string;
    language: string;
    release: string;
    rawContent: string;
    source: "opensubtitles" | "wyzie";
  }) {
    return saveSubtitleOneAtATime(() => this.writeOnlineSubtitle(params));
  }

  private async writeOnlineSubtitle(params: {
    movieFileId?: number;
    episodeId?: number;
    cacheKey: string;
    language: string;
    release: string;
    rawContent: string;
    source: "opensubtitles" | "wyzie";
  }) {
    const cachePath = path.join(this.cacheDir, `${params.cacheKey}.vtt`);

    const existing = await this.db.query.subtitles.findFirst({
      where: and(
        params.movieFileId
          ? eq(subtitles.movieFileId, params.movieFileId)
          : eq(subtitles.episodeId, params.episodeId!),
        eq(subtitles.source, params.source),
        eq(subtitles.pathOrIndex, cachePath),
      ),
    });

    if (existing && fs.existsSync(existing.pathOrIndex)) {
      return this.finishOnlineSubtitle(existing, params.movieFileId, params.episodeId);
    }

    const vtt = params.rawContent.trimStart().startsWith("WEBVTT")
      ? params.rawContent
      : this.convertSrtToVtt(params.rawContent);

    if (!subtitleHasContent(vtt)) {
      throw new Error("Subtitle file has no dialogue");
    }

    fs.writeFileSync(cachePath, vtt, "utf-8");

    let persistedContent: string;
    try {
      persistedContent = fs.readFileSync(cachePath, "utf-8");
    } catch {
      this.removeCacheFile(cachePath);
      throw new Error("Failed to persist subtitle file");
    }

    if (!subtitleHasContent(persistedContent)) {
      this.removeCacheFile(cachePath);
      throw new Error("Subtitle file has no dialogue");
    }

    if (existing) {
      return this.finishOnlineSubtitle(existing, params.movieFileId, params.episodeId);
    }

    try {
      const [row] = await this.db
        .insert(subtitles)
        .values({
          movieFileId: params.movieFileId ?? null,
          episodeId: params.episodeId ?? null,
          language: displayLanguage(params.language),
          label: params.release,
          source: params.source,
          pathOrIndex: cachePath,
        })
        .returning();

      return this.finishOnlineSubtitle(row, params.movieFileId, params.episodeId);
    } catch (err) {
      this.removeCacheFile(cachePath);
      throw err;
    }
  }

  /** A newly saved download replaces any other online subtitle for that file. */
  private async finishOnlineSubtitle(
    kept: typeof subtitles.$inferSelect,
    movieFileId?: number,
    episodeId?: number,
  ) {
    await this.retainOnlyOnlineSubtitle(kept.id, movieFileId, episodeId);
    return subtitleToTrack(kept);
  }

  private async retainOnlyOnlineSubtitle(
    keptId: number,
    movieFileId?: number,
    episodeId?: number,
  ): Promise<void> {
    const owner = movieFileId
      ? eq(subtitles.movieFileId, movieFileId)
      : eq(subtitles.episodeId, episodeId!);
    const rows = await this.db.query.subtitles.findMany({
      where: and(
        owner,
        or(eq(subtitles.source, "opensubtitles"), eq(subtitles.source, "wyzie")),
      ),
    });

    for (const row of rows) {
      if (row.id === keptId) continue;
      await this.deleteSubtitle(row.id);
    }
  }

  private canonicalPath(filePath: string): string {
    const resolved = path.resolve(filePath);
    try {
      return fs.realpathSync(resolved);
    } catch {
      try {
        return path.join(fs.realpathSync(path.dirname(resolved)), path.basename(resolved));
      } catch {
        return resolved;
      }
    }
  }

  private removeCacheFile(cachePath: string): void {
    if (!fs.existsSync(cachePath)) return;
    try {
      fs.unlinkSync(cachePath);
    } catch {
      // ignore cleanup errors
    }
  }

  /**
   * True when a subtitle's file lives in our managed cache (embedded
   * extractions and online downloads) and is therefore ours to delete.
   * External sidecar subs point at the user's own files next to the video
   * and must never be unlinked.
   */
  private isManagedCacheFile(subtitle: typeof subtitles.$inferSelect): boolean {
    if (subtitle.source === "external") return false;
    const resolved = this.canonicalPath(subtitle.pathOrIndex);
    return resolved.startsWith(this.canonicalPath(this.cacheDir) + path.sep);
  }

  async deleteSubtitle(id: number): Promise<void> {
    const subtitle = await this.db.query.subtitles.findFirst({
      where: eq(subtitles.id, id),
    });
    if (!subtitle) return;

    if (this.isManagedCacheFile(subtitle)) {
      this.removeCacheFile(this.canonicalPath(subtitle.pathOrIndex));
    }

    await this.db.delete(subtitles).where(eq(subtitles.id, id));
  }

  private async discoverExternal(
    videoPath: string,
    ids: { movieFileId?: number; episodeId?: number },
  ): Promise<void> {
    const dir = path.dirname(videoPath);
    const base = path.basename(videoPath, path.extname(videoPath));

    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!isSubtitleFile(entry)) continue;

      const entryBase = path.basename(entry, path.extname(entry));
      if (
        entryBase !== base &&
        !entryBase.startsWith(`${base}.`) &&
        !entryBase.startsWith(`${base}_`)
      ) {
        continue;
      }

      const ext = path.extname(entry).toLowerCase();
      const fullPath = path.join(dir, entry);
      const codec = subtitleCodecFromPath(entry);

      // A text `.sub` next to a VobSub `.idx` is part of the bitmap pair, not
      // a second subtitle track. The `.idx` pass below registers the pair.
      if (ext === ".sub" && fs.existsSync(`${fullPath.slice(0, -4)}.idx`)) {
        continue;
      }

      if (ext === ".idx") {
        if (!fs.existsSync(`${fullPath.slice(0, -4)}.sub`)) continue;
      }
      if (isBitmapSubtitleCodec(codec)) {
        try {
          if (fs.statSync(fullPath).size === 0) continue;
        } catch {
          continue;
        }
        await this.db.insert(subtitles).values({
          movieFileId: ids.movieFileId ?? null,
          episodeId: ids.episodeId ?? null,
          language: parseSubtitleLanguage(entry),
          label: entry,
          source: "external",
          pathOrIndex: fullPath,
        });
        continue;
      }

      const raw = readSubtitleText(fullPath);
      if (raw == null) continue;
      const content = convertSubtitleToVtt(raw, entry);
      if (!subtitleHasContent(content)) continue;

      await this.db.insert(subtitles).values({
        movieFileId: ids.movieFileId ?? null,
        episodeId: ids.episodeId ?? null,
        language: parseSubtitleLanguage(entry),
        label: entry,
        source: "external",
        pathOrIndex: fullPath,
      });
    }
  }

  private async extractTextSubtitleToCache(
    videoPath: string,
    streamIndex: number,
    codec: string | null,
    cachePath: string,
  ): Promise<void> {
    const normalized = normalizeSubtitleCodec(codec);
    const styled = normalized === "ass" || normalized === "ssa";
    const temporary = `${cachePath}.source${styled ? ".ass" : ".srt"}`;
    try {
      await extractEmbeddedSubtitle(videoPath, streamIndex, temporary);
      const raw = readSubtitleText(temporary);
      if (raw == null) throw new Error("Extracted subtitle is empty");
      const vtt = styled ? convertAssToVtt(raw) : convertSrtToVtt(raw);
      fs.writeFileSync(cachePath, vtt, "utf-8");
    } finally {
      if (fs.existsSync(temporary)) {
        try {
          fs.unlinkSync(temporary);
        } catch {
          // ignore cleanup errors
        }
      }
    }
  }

  private async discoverEmbedded(
    fileId: number,
    type: "movie" | "episode",
    filePath: string,
    probe: ProbeResult,
  ): Promise<void> {
    for (const stream of probe.subtitleStreams) {
      const location = embeddedCachePath(type, fileId, stream.index, stream.codec ?? null);
      const cachePath = path.join(this.cacheDir, location.path);

      try {
        if (location.kind === "text") {
          if (!fs.existsSync(cachePath)) {
            const legacyPath = path.join(
              this.cacheDir,
              `${type}_${fileId}_sub_${stream.index}.vtt`,
            );
            if (fs.existsSync(legacyPath)) {
              fs.renameSync(legacyPath, cachePath);
            } else {
              await this.extractTextSubtitleToCache(
                filePath,
                stream.index,
                stream.codec ?? null,
                cachePath,
              );
            }
          }

          const content = readSubtitleText(cachePath);
          if (content == null || !subtitleHasContent(content)) {
            if (fs.existsSync(cachePath)) {
              try {
                fs.unlinkSync(cachePath);
              } catch {
                // ignore cleanup errors
              }
            }
            continue;
          }
        }

        await this.db.insert(subtitles).values({
          movieFileId: type === "movie" ? fileId : null,
          episodeId: type === "episode" ? fileId : null,
          language: stream.language
            ? (LANGUAGE_MAP[stream.language.toLowerCase()] ?? stream.language)
            : "Embedded",
          label: stream.title ?? `Embedded ${stream.index}`,
          source: "embedded",
          pathOrIndex: cachePath,
        });
      } catch {
        // Skip failed registrations
      }
    }
  }

  private async ensureEmbeddedExtracted(
    subtitle: typeof subtitles.$inferSelect,
  ): Promise<void> {
    const cachePath = subtitle.pathOrIndex;
    if (fs.existsSync(cachePath)) return;

    const location = parseEmbeddedSubtitleLocation(cachePath);
    if (!location || location.kind === "bitmap") {
      throw new Error("Bitmap subtitle requires FFmpeg burn-in");
    }

    let videoPath: string | undefined;
    if (subtitle.movieFileId) {
      const file = await this.db.query.movieFiles.findFirst({
        where: eq(movieFiles.id, subtitle.movieFileId),
      });
      videoPath = file?.filePath;
    } else if (subtitle.episodeId) {
      const episode = await this.db.query.tvEpisodes.findFirst({
        where: eq(tvEpisodes.id, subtitle.episodeId),
      });
      videoPath = episode?.filePath;
    }

    if (!videoPath) {
      throw new Error("Video file not found for embedded subtitle");
    }

    await this.extractTextSubtitleToCache(
      videoPath,
      location.streamIndex,
      location.codec,
      cachePath,
    );
  }

  /**
   * Delete every subtitle (DB row + managed cache file) belonging to a video
   * that is being removed. Call this *before* the owning movieFile/episode row
   * is deleted — the FK cascade would otherwise drop the rows and orphan their
   * cached .vtt files on disk.
   */
  async removeForOwner(ids: {
    movieFileId?: number;
    episodeId?: number;
  }): Promise<void> {
    const owner =
      ids.movieFileId != null
        ? eq(subtitles.movieFileId, ids.movieFileId)
        : ids.episodeId != null
          ? eq(subtitles.episodeId, ids.episodeId)
          : null;
    if (!owner) return;

    const rows = await this.db.query.subtitles.findMany({ where: owner });
    for (const row of rows) {
      await this.deleteSubtitle(row.id);
    }
  }

  /**
   * Sweep away subtitles that are no longer associated with an existing video:
   *  - DB rows whose owning movieFile/episode is gone (with their cache files)
   *  - cache files on disk not referenced by any remaining subtitle row
   * Safe to run at startup and after scans; external sidecar files are never
   * touched because their paths live outside the managed cache dir.
   */
  async pruneOrphanedSubtitles(): Promise<number> {
    const all = await this.db.query.subtitles.findMany();

    const movieIds = new Set(
      (await this.db.query.movieFiles.findMany({ columns: { id: true } })).map(
        (m) => m.id,
      ),
    );
    const episodeIds = new Set(
      (await this.db.query.tvEpisodes.findMany({ columns: { id: true } })).map(
        (e) => e.id,
      ),
    );

    let removed = 0;
    const referenced = new Set<string>();

    for (const row of all) {
      const orphaned =
        (row.movieFileId != null && !movieIds.has(row.movieFileId)) ||
        (row.episodeId != null && !episodeIds.has(row.episodeId)) ||
        (row.movieFileId == null && row.episodeId == null);

      if (orphaned) {
        await this.deleteSubtitle(row.id);
        removed++;
      } else {
        referenced.add(this.canonicalPath(row.pathOrIndex));
      }
    }

    // Remove managed cache files no row points at anymore (e.g. left behind by
    // a crash, or by an earlier version that didn't clean embedded files).
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(this.cacheDir);
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      const full = path.resolve(this.cacheDir, entry);
      if (!referenced.has(full)) {
        this.removeCacheFile(full);
      }
    }

    return removed;
  }

  convertSrtToVtt(srtContent: string): string {
    return convertSrtToVtt(srtContent);
  }

  async getSubtitleContent(subtitle: typeof subtitles.$inferSelect): Promise<string> {
    const filePath = subtitle.pathOrIndex;
    const descriptor = subtitleTrackDescriptor(subtitle);
    if (descriptor.kind === "bitmap") {
      throw new Error("Bitmap subtitles are rendered by the video player");
    }

    if (subtitle.source === "embedded") {
      await this.ensureEmbeddedExtracted(subtitle);
      return fs.readFileSync(filePath, "utf-8");
    }

    if (filePath.toLowerCase().endsWith(".vtt")) {
      return fs.readFileSync(filePath, "utf-8");
    }

    const content = fs.readFileSync(filePath, "utf-8");
    return convertSubtitleToVtt(content, filePath);
  }
}
