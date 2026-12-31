import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import mime from "mime-types";
import type { AppConfig, PlaybackMarker } from "@media-app/shared";
import { clientSupportsAudioCodec, clientSupportsVideoCodec, getAvailableQualities, isBrowserDirectPlayAudioSupported, isBrowserDirectPlayVideoSupported, isHlsVideoCopySupported, parseClientCapabilities, parseHlsQuality, parseTranscodeQuality, pickTranscodeQualityForPlayback, resolveClientPlaybackMode, resolveNativeTvPlaybackMode } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import type { SubtitleService } from "../services/subtitles.js";
import type { AuthService } from "../services/auth.js";
import type { ThumbnailBackfill } from "../services/thumbnail-backfill.js";
import { PlaybackMarkerDetector, playbackMarkersAnalyzed } from "../services/playback-marker-detector.js";
import { markersFromChapters, mergePlaybackMarkers } from "../services/playback-marker-analysis.js";
import { parseHttpRange } from "../utils/http-range.js";
import { attachmentContentDisposition } from "../utils/content-disposition.js";
import { subtitleHasContent } from "../utils/subtitle-content.js";
import { shiftVttByOffset, shiftVttTimestamps } from "@media-app/shared";
import {
  mediaItems,
  movieFiles,
  playbackMarkers,
  tvEpisodes,
  tvSeasons,
  subtitles,
  watchProgress,
} from "../db/schema.js";
import { and, eq } from "drizzle-orm";
import {
  annotateHlsSession,
  beginHlsPlaylistRequest,
  cancelScheduledHlsSessionStop,
  endHlsPlaylistRequest,
  markHlsSessionActive,
  startHlsTranscodeWithFallback,
  startHlsRemux,
  resolveHlsSession,
  generateHlsPlaylist,
  parseHlsSegmentIndex,
  isTranscodeInProgress,
  isTranscodeComplete,
  waitForFirstSegment,
  waitForHlsSegment,
  prepareHlsResume,
  getHlsSession,
  scheduleStopTranscodeSessionsForFile,
  stopTranscodeSessionsForFile,
  touchHlsSessionPlaylist,
  probeFile,
  stopHlsSession,
  isHlsSessionOwnedByOtherProcess,
  recordHlsServedSegment,
  type BurnSubtitleInput,
} from "../utils/ffmpeg.js";
import { getCachedThumbnailPaths, thumbnailCacheDir } from "../utils/thumbnails.js";
import { createStreamSessionId } from "../utils/stream-session.js";
import { subtitleTrackDescriptor } from "../services/subtitles.js";
import { ProfileService } from "../services/profiles.js";
import { createReadaheadStream } from "../utils/readahead-stream.js";
import { getHardwareAcceleration } from "../utils/hardware-acceleration.js";
import { getCastBaseUrl, toAbsoluteUrl } from "../utils/network.js";
import { applyCastCorsHeaders } from "../utils/http-security.js";
import {
  matchConditionalGet,
  setStrongEtag,
  strongEtagForSize,
  strongEtagForString,
} from "../utils/http-cache.js";

interface StreamParams {
  fileId: string;
}

interface StreamQuery {
  type?: "movie" | "episode";
  transcode?: string;
  quality?: string;
  audio?: string;
  cast?: string;
  base?: string;
  start?: string;
  castToken?: string;
  caps?: string;
  burn?: string;
  download?: string;
}

interface StreamStopBody {
  type?: "movie" | "episode";
}

type StreamFile = {
  filePath: string;
  id: number;
  durationMs?: number | null;
  fileMtimeMs?: number | null;
  width?: number | null;
  height?: number | null;
  videoCodec?: string | null;
  audioCodec?: string | null;
  markersAnalyzedMtimeMs?: number | null;
  markersAnalyzerVersion?: number | null;
  markersIntroAnalyzedMtimeMs?: number | null;
  markersIntroAnalyzerVersion?: number | null;
};

/** Per disk read for progressive/direct playback. Smaller reads refill the
 * readahead buffer more smoothly on a contended disk than one large blocking
 * read would. */
const STREAM_READ_CHUNK_BYTES = 1024 * 1024;
/** Bytes buffered ahead of the client per direct-play stream. Absorbs transient
 * disk stalls on shared storage so the player's buffer doesn't drain to a
 * stutter. Bounded so concurrent streams can't balloon memory. */
const STREAM_READAHEAD_BYTES = 16 * 1024 * 1024;

function parseStartSeconds(value?: string): number {
  if (!value) return 0;
  const parsed = parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function parseStreamFileId(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseStreamType(value: unknown): "movie" | "episode" | null {
  if (value === undefined) return "movie";
  return value === "movie" || value === "episode" ? value : null;
}

function parseAudioTrackIndex(value?: string): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function setMediaCorsHeaders(_request: FastifyRequest, reply: FastifyReply): void {
  // Chromecast's default receiver requires `*` without credentials. Reflecting
  // Origin + Allow-Credentials: true makes the TV abort before fetching media.
  applyCastCorsHeaders(reply);
}

export async function streamRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  config: AppConfig,
  thumbnailBackfill: ThumbnailBackfill,
  fanart: FanartArtworkService,
  auth?: AuthService,
  markerDetector?: PlaybackMarkerDetector,
  hasWatchParty?: (type: "movie" | "episode", fileId: number) => boolean,
) {
  const profiles = new ProfileService(db, config.data_dir);
  async function canAccessRequestFile(
    request: FastifyRequest,
    fileId: number,
    type: "movie" | "episode",
  ): Promise<boolean> {
    const profile = await profiles.current(request);
    return profiles.canAccessFile(profile, fileId, type);
  }

  async function canAccessStreamMedia(
    request: FastifyRequest<{ Querystring: StreamQuery }>,
    fileId: number,
    type: "movie" | "episode",
  ): Promise<boolean> {
    const castToken = request.query.castToken;
    if (castToken) {
      return Boolean(auth?.verifyCastToken(castToken, request.url));
    }
    return canAccessRequestFile(request, fileId, type);
  }

  function trackStream(request: FastifyRequest, reply: FastifyReply): void {
    if (request.method === "HEAD") return;
    const finishThumbnails = thumbnailBackfill.beginStream();
    const finishMarkers = markerDetector?.beginStream();
    const finish = () => {
      finishThumbnails();
      finishMarkers?.();
    };
    reply.raw.once("finish", finish);
    reply.raw.once("close", finish);
  }

  function readPlaybackMarkers(fileType: "movie" | "episode", fileId: number): PlaybackMarker[] {
    return db.select().from(playbackMarkers)
      .where(and(
        eq(playbackMarkers.fileType, fileType),
        eq(playbackMarkers.fileId, fileId),
      ))
      .all()
      .map((marker) => ({
        kind: marker.kind,
        startMs: marker.startMs,
        endMs: marker.endMs,
        skipToMs: marker.skipToMs,
        confidence: marker.confidence,
        source: marker.source,
      }));
  }

  app.post<{ Body: { sessionId?: string; active?: boolean } }>(
    "/api/stream/activity",
    async (request, reply) => {
      const { sessionId, active } = request.body ?? {};
      if (typeof sessionId !== "string" || !/^[a-f0-9]{32}$/.test(sessionId) ||
          typeof active !== "boolean") {
        return reply.status(400).send({ error: "Invalid playback activity" });
      }
      thumbnailBackfill.setPlaybackActive(sessionId, active);
      markerDetector?.setPlaybackActive(sessionId, active);
      return reply.status(204).send();
    },
  );

  async function resolveFile(
    fileId: number,
    type: "movie" | "episode",
  ): Promise<StreamFile | null> {
    if (type === "movie") {
      const file = await db.query.movieFiles.findFirst({
        where: eq(movieFiles.id, fileId),
      });
      return file
        ? {
            filePath: file.filePath,
            id: file.id,
            durationMs: file.durationMs,
            fileMtimeMs: file.fileMtimeMs,
            width: file.width,
            height: file.height,
            videoCodec: file.videoCodec,
            audioCodec: file.audioCodec,
            markersAnalyzedMtimeMs: file.markersAnalyzedMtimeMs,
            markersAnalyzerVersion: file.markersAnalyzerVersion,
          }
        : null;
    }

    const episode = await db.query.tvEpisodes.findFirst({
      where: eq(tvEpisodes.id, fileId),
    });
    return episode
      ? {
          filePath: episode.filePath,
          id: episode.id,
          durationMs: episode.durationMs,
          fileMtimeMs: episode.fileMtimeMs,
          width: episode.width,
          height: episode.height,
          videoCodec: episode.videoCodec,
          audioCodec: episode.audioCodec,
          markersAnalyzedMtimeMs: episode.markersAnalyzedMtimeMs,
          markersAnalyzerVersion: episode.markersAnalyzerVersion,
          markersIntroAnalyzedMtimeMs: episode.markersIntroAnalyzedMtimeMs,
          markersIntroAnalyzerVersion: episode.markersIntroAnalyzerVersion,
        }
      : null;
  }

  function hasCompleteStreamMetadata(file: StreamFile): boolean {
    return (
      file.durationMs != null &&
      file.durationMs > 0 &&
      file.height != null &&
      file.height > 0 &&
      file.width != null &&
      file.width > 0 &&
      Boolean(file.videoCodec) &&
      Boolean(file.audioCodec)
    );
  }

  async function resolveStreamMetadata(
    file: StreamFile,
    probeIn?: Awaited<ReturnType<typeof probeFile>>,
  ): Promise<{
    height: number | null;
    width: number | null;
    durationMs: number | null;
    videoCodec: string | null;
    audioCodec: string | null;
    bitrate: number | null;
    fps: number | null;
  }> {
    if (hasCompleteStreamMetadata(file)) {
      return {
        height: file.height ?? null,
        width: file.width ?? null,
        durationMs: file.durationMs ?? null,
        videoCodec: file.videoCodec ?? null,
        audioCodec: file.audioCodec ?? null,
        bitrate: null,
        fps: null,
      };
    }

    const probe = probeIn ?? (await probeFile(file.filePath));
    return {
      height: file.height ?? probe?.height ?? null,
      width: file.width ?? probe?.width ?? null,
      durationMs: file.durationMs ?? probe?.durationMs ?? null,
      videoCodec: file.videoCodec ?? probe?.videoCodec ?? null,
      audioCodec: file.audioCodec ?? probe?.audioCodec ?? null,
      bitrate: probe?.bitrate ?? null,
      fps: probe?.fps ?? null,
    };
  }

  async function resolvePlaybackTitle(
    fileId: number,
    type: "movie" | "episode",
  ): Promise<{ title: string; episodeLabel: string | null }> {
    if (type === "movie") {
      const row = await db
        .select({ title: mediaItems.title })
        .from(movieFiles)
        .innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id))
        .where(eq(movieFiles.id, fileId))
        .limit(1)
        .then((rows) => rows[0]);
      return { title: row?.title ?? `Movie ${fileId}`, episodeLabel: null };
    }
    const row = await db
      .select({
        title: mediaItems.title,
        episodeTitle: tvEpisodes.title,
        seasonNumber: tvSeasons.seasonNumber,
        episodeNumber: tvEpisodes.episodeNumber,
      })
      .from(tvEpisodes)
      .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
      .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id))
      .where(eq(tvEpisodes.id, fileId))
      .limit(1)
      .then((rows) => rows[0]);
    const episodeLabel = row
      ? `S${String(row.seasonNumber).padStart(2, "0")}E${String(row.episodeNumber).padStart(2, "0")}${row.episodeTitle ? ` · ${row.episodeTitle}` : ""}`
      : null;
    return { title: row?.title ?? `Episode ${fileId}`, episodeLabel };
  }

  async function resolveBurnSubtitle(
    fileId: number,
    type: "movie" | "episode",
    subtitleId: number,
  ): Promise<{ input: BurnSubtitleInput; label: string } | null> {
    const row = await db.query.subtitles.findFirst({
      where: eq(subtitles.id, subtitleId),
    });
    if (!row) return null;
    const owned = type === "movie"
      ? row.movieFileId === fileId
      : row.episodeId === fileId;
    if (!owned) return null;
    const descriptor = subtitleTrackDescriptor(row);
    if (descriptor.kind !== "bitmap") {
      throw new Error("Only bitmap subtitles can be burned into the video");
    }
    if (row.source === "embedded") {
      if (descriptor.streamIndex == null) {
        throw new Error("Embedded subtitle stream index is missing");
      }
      return {
        input: { streamIndex: descriptor.streamIndex },
        label: row.label ?? `Embedded ${descriptor.streamIndex}`,
      };
    }
    if (!fs.existsSync(row.pathOrIndex)) {
      throw new Error("Subtitle file is missing");
    }
    return {
      input: { filePath: row.pathOrIndex },
      label: row.label ?? descriptor.codec.toUpperCase(),
    };
  }

  async function resolvePlaybackArtwork(
    fileId: number,
    type: "movie" | "episode",
  ): Promise<{ posterPath: string | null; previewPath: string | null; mediaId: number | null }> {
    const fields = {
      posterPath: mediaItems.posterPath,
      backdropPath: mediaItems.backdropPath,
      tmdbId: mediaItems.tmdbId,
      mediaId: mediaItems.id,
    };
    if (type === "movie") {
      const row = await db
        .select(fields)
        .from(movieFiles)
        .innerJoin(mediaItems, eq(movieFiles.mediaItemId, mediaItems.id))
        .where(eq(movieFiles.id, fileId))
        .limit(1)
        .then((rows) => rows[0]);

      return {
        posterPath: row?.posterPath ?? null,
        previewPath: (row ? await fanart.playbackBackdropPath({ type: "movie", tmdbId: row.tmdbId }) : null)
          ?? row?.backdropPath ?? null,
        mediaId: row?.mediaId ?? null,
      };
    }

    const row = await db
      .select({
        ...fields,
        stillPath: tvEpisodes.stillPath,
      })
      .from(tvEpisodes)
      .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
      .innerJoin(mediaItems, eq(tvSeasons.mediaItemId, mediaItems.id))
      .where(eq(tvEpisodes.id, fileId))
      .limit(1)
      .then((rows) => rows[0]);

    return {
      posterPath: row?.stillPath ?? row?.posterPath ?? null,
      previewPath: row?.stillPath
        ?? (row ? await fanart.playbackBackdropPath({ type: "tv", tmdbId: row.tmdbId }) : null)
        ?? row?.backdropPath ?? null,
      mediaId: row?.mediaId ?? null,
    };
  }

  app.get<{ Params: StreamParams; Querystring: StreamQuery }>(
    "/api/stream/:fileId/info",
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      const file = await resolveFile(fileId, type);

      if (!file || !fs.existsSync(file.filePath)) {
        return reply.status(404).send({ error: "File not found" });
      }
      const profile = await profiles.current(request);
      if (!(await profiles.canAccessFile(profile, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }

      let stats: fs.Stats | null = null;
      try {
        stats = fs.statSync(file.filePath);
      } catch {
        return reply.status(404).send({ error: "File not found" });
      }

      let isSymlink = false;
      try {
        isSymlink = fs.lstatSync(file.filePath).isSymbolicLink();
      } catch {
        isSymlink = false;
      }

      let symlinkTarget: string | null = null;
      if (isSymlink) {
        try {
          const link = fs.readlinkSync(file.filePath);
          symlinkTarget = path.isAbsolute(link)
            ? link
            : path.resolve(path.dirname(file.filePath), link);
        } catch {
          symlinkTarget = null;
        }
      }

      const ext = path.extname(file.filePath);
      const mimeType = mime.lookup(ext) || "application/octet-stream";

      // Probe once — metadata + dynamic range come from the same ffprobe.
      // Avoid double ffprobe (metadata then probe) which magnifies load on seek storms.
      const probe = await probeFile(file.filePath, { includeChapters: true });
      const metadata = await resolveStreamMetadata(file, probe);
      const clientCapabilities = parseClientCapabilities(request.query.caps);

      const [artwork, progress] = await Promise.all([
        resolvePlaybackArtwork(fileId, type),
        db.query.watchProgress.findFirst({
          where: and(
            eq(watchProgress.profileId, profile.id),
            eq(watchProgress.itemType, type),
            eq(watchProgress.itemId, fileId),
          ),
        }),
      ]);

      const hardwareAcceleration = await getHardwareAcceleration(config.transcoding);
      const transcode4KSupported = hardwareAcceleration.supports4K;
      const availableQualities = getAvailableQualities(metadata.height, metadata.width)
        .filter((quality) => quality !== "2160p" || transcode4KSupported);
      const thumbDir = thumbnailCacheDir(config.transcoding.cache_dir, type, fileId);
      const thumbCached = getCachedThumbnailPaths(thumbDir, file.fileMtimeMs);
      const markersAnalyzed = playbackMarkersAnalyzed(file);
      if (!markersAnalyzed) markerDetector?.request(type, fileId);
      const markers = mergePlaybackMarkers(
        readPlaybackMarkers(type, fileId),
        markersFromChapters(probe?.chapters, metadata.durationMs ?? 0),
      );

      return {
        id: file.id,
        type,
        mimeType,
        fileSize: stats.size,
        fileName: path.basename(file.filePath),
        isSymlink,
        symlinkTarget,
        width: metadata.width,
        height: metadata.height,
        durationMs: metadata.durationMs,
        videoCodec: metadata.videoCodec,
        audioCodec: metadata.audioCodec,
        audioStreamIndex: probe?.audioStreamIndex ?? null,
        audioTracks: probe?.audioTracks ?? [],
        bitrate: metadata.bitrate ?? probe?.bitrate ?? null,
        fps: metadata.fps ?? probe?.fps ?? null,
        availableQualities,
        transcodingEnabled: config.transcoding.enabled,
        transcode4KSupported,
        directPlayAudioSupported: clientCapabilities
          ? clientSupportsAudioCodec(clientCapabilities, metadata.audioCodec)
          : isBrowserDirectPlayAudioSupported(metadata.audioCodec),
        directPlayVideoSupported: clientCapabilities
          ? clientSupportsVideoCodec(clientCapabilities, metadata.videoCodec, metadata.height)
          : isBrowserDirectPlayVideoSupported(metadata.videoCodec),
        originalPlaybackMode: resolveClientPlaybackMode({
          capabilities: clientCapabilities,
          audioCodec: metadata.audioCodec,
          videoCodec: metadata.videoCodec,
          transcodingEnabled: config.transcoding.enabled,
          fileName: path.basename(file.filePath),
          sourceHeight: metadata.height,
        }),
        capabilitiesApplied: Boolean(clientCapabilities),
        nativeTvPlaybackMode: resolveNativeTvPlaybackMode({
          audioCodec: metadata.audioCodec,
          videoCodec: metadata.videoCodec,
          transcodingEnabled: config.transcoding.enabled,
          dolbyVision: probe?.dynamicRange?.dolbyVision ?? false,
        }),
        dynamicRange: probe?.dynamicRange ?? null,
        chapters: probe?.chapters ?? [],
        markers,
        markersAnalyzed,
        thumbnailsReady: Boolean(thumbCached),
        posterPath: artwork.posterPath,
        previewPath: artwork.previewPath,
        mediaId: artwork.mediaId,
        watchProgress: progress
          ? {
              positionMs: progress.positionMs,
              durationMs: progress.durationMs,
            }
          : null,
        // Device-side players (AirPlay) fetch manifests and segments without
        // the browser's session cookie. Scope a short-lived media token to
        // this file so native HLS/progressive playback can authenticate.
        airPlayToken: auth?.createCastToken({ fileId, mediaType: type }) ?? null,
      };
    },
  );

  app.post<{ Params: StreamParams; Body: StreamStopBody }>(
    "/api/stream/:fileId/stop",
    async (request, reply) => {
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.body?.type);
      if (!fileId || !type) {
        return reply.status(400).send({ error: "Invalid stream request" });
      }
      if (!(await canAccessRequestFile(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }
      // A file-wide close can otherwise stop an encoder another viewer needs.
      if (!hasWatchParty?.(type, fileId)) {
        scheduleStopTranscodeSessionsForFile(config.transcoding.cache_dir, type, fileId);
      }
      return { success: true };
    },
  );

  app.get<{ Params: StreamParams; Querystring: StreamQuery }>(
    "/api/stream/:fileId/thumbnails/thumbs.vtt",
    async (request, reply) => {
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      const file = await resolveFile(fileId, type);

      if (!file || !fs.existsSync(file.filePath)) {
        return reply.status(404).send({ error: "File not found" });
      }
      if (!(await canAccessRequestFile(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }

      const thumbDir = thumbnailCacheDir(config.transcoding.cache_dir, type, fileId);
      const cached = getCachedThumbnailPaths(thumbDir, file.fileMtimeMs);

      if (cached) {
        reply.header("Content-Type", "text/vtt");
        reply.header("Cache-Control", "private, max-age=86400");
        return reply.send(fs.readFileSync(cached.vttPath, "utf-8"));
      }

      thumbnailBackfill.request({ ...file, type });
      const generating = thumbnailBackfill.isGenerating(type, fileId);
      return reply
        .status(202)
        .header("Cache-Control", "no-store")
        .header("Retry-After", generating ? "3" : "30")
        .send({ status: generating ? "generating" : "queued" });
    },
  );

  app.get<{ Params: StreamParams & { sprite: string }; Querystring: StreamQuery }>(
    "/api/stream/:fileId/thumbnails/:sprite",
    async (request, reply) => {
      // `sprite` resolves whichever encoded sprite is cached. The explicit
      // .jpg and .webp URLs remain for playback scrubbers that inspect the VTT.
      if (!["sprite", "sprite.jpg", "sprite.webp"].includes(request.params.sprite)) {
        return reply.status(404).send({ error: "Unknown thumbnail sprite" });
      }
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      const file = await resolveFile(fileId, type);

      if (!file || !fs.existsSync(file.filePath)) {
        return reply.status(404).send({ error: "File not found" });
      }
      if (!(await canAccessRequestFile(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }

      const thumbDir = thumbnailCacheDir(config.transcoding.cache_dir, type, fileId);
      const cached = getCachedThumbnailPaths(thumbDir, file.fileMtimeMs);

      if (!cached) {
        return reply.status(404).send({ error: "Thumbnails not ready" });
      }

      reply.header("Content-Type", cached.spritePath.endsWith(".webp") ? "image/webp" : "image/jpeg");
      reply.header("Cache-Control", "private, max-age=86400");
      return reply.send(fs.createReadStream(cached.spritePath));
    },
  );

  app.get<{ Params: StreamParams; Querystring: StreamQuery }>(
    "/api/stream/:fileId/markers",
    async (request, reply) => {
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      const file = await resolveFile(fileId, type);
      if (!file || !fs.existsSync(file.filePath)) {
        return reply.status(404).send({ error: "File not found" });
      }
      if (!(await canAccessRequestFile(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }
      const analyzed = playbackMarkersAnalyzed(file);
      if (!analyzed) markerDetector?.request(type, fileId);
      return reply.header("Cache-Control", "no-store").send({
        markers: readPlaybackMarkers(type, fileId),
        analyzed,
      });
    },
  );

  app.get<{ Params: StreamParams; Querystring: StreamQuery }>(
    "/api/stream/:fileId",
    async (request, reply) => {
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      const file = await resolveFile(fileId, type);

      if (!file || !fs.existsSync(file.filePath)) {
        return reply.status(404).send({ error: "File not found" });
      }
      if (!(await canAccessStreamMedia(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }

      const stats = (() => {
        try {
          return fs.statSync(file.filePath);
        } catch {
          return null;
        }
      })();
      if (!stats) {
        return reply.status(404).send({ error: "File not found" });
      }
      const download = request.query.download === "1";
      if (download) {
        reply.header(
          "Content-Disposition",
          attachmentContentDisposition(path.basename(file.filePath)),
        );
        reply.header("Cache-Control", "private, no-store");
      } else {
        reply.header("Cache-Control", "private, max-age=3600");
      }
      const etag = strongEtagForSize(stats.size, stats.mtimeMs);
      if (!download) trackStream(request, reply);
      setStrongEtag(reply, etag);
      if (matchConditionalGet(request, reply, etag)) return;

      const ext = path.extname(file.filePath);
      const mimeType = mime.lookup(ext) || "video/mp4";
      const range = request.headers.range;

      if (range) {
        const parsed = parseHttpRange(range, stats.size);

        if (!parsed) {
          setMediaCorsHeaders(request, reply);
          return reply
            .status(416)
            .header("Content-Range", `bytes */${stats.size}`)
            .send({ error: "Invalid range" });
        }

        const { start, end } = parsed;
        const chunkSize = end - start + 1;

        setMediaCorsHeaders(request, reply);
        reply
          .status(206)
          .header("Content-Range", `bytes ${start}-${end}/${stats.size}`)
          .header("Accept-Ranges", "bytes")
          .header("Content-Length", chunkSize)
          .header("Content-Type", mimeType);

        return reply.send(
          createReadaheadStream(file.filePath, {
            start,
            end,
            chunkBytes: STREAM_READ_CHUNK_BYTES,
            readaheadBytes: STREAM_READAHEAD_BYTES,
          }),
        );
      }

      setMediaCorsHeaders(request, reply);
      reply
        .header("Content-Length", stats.size)
        .header("Content-Type", mimeType)
        .header("Accept-Ranges", "bytes");

      return reply.send(
        createReadaheadStream(file.filePath, {
          chunkBytes: STREAM_READ_CHUNK_BYTES,
          readaheadBytes: STREAM_READAHEAD_BYTES,
        }),
      );
    },
  );

  app.get<{ Params: StreamParams; Querystring: StreamQuery }>(
    "/api/stream/:fileId/hls/master.m3u8",
    async (request, reply) => {
      if (!config.transcoding.enabled) {
        return reply.status(400).send({ error: "Transcoding disabled" });
      }

      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      let hlsQuality = parseHlsQuality(request.query.quality) ?? "720p";
      const requestedAudioTrack = parseAudioTrackIndex(request.query.audio);
      const burnSubtitleId = parseAudioTrackIndex(request.query.burn);
      const file = await resolveFile(fileId, type);

      if (!file || !fs.existsSync(file.filePath)) {
        return reply.status(404).send({ error: "File not found" });
      }
      if (!(await canAccessStreamMedia(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }

      trackStream(request, reply);
      const probe = await probeFile(file.filePath);
      const metadata = await resolveStreamMetadata(file, probe);
      const sourceHeight = file.height ?? probe?.height ?? null;
      const selectedAudioStream = requestedAudioTrack != null
        ? probe?.audioTracks.find((track) => track.index === requestedAudioTrack)
        : undefined;
      const audioStreamIndex = selectedAudioStream?.streamIndex ?? probe?.audioStreamIndex;
      let burnedSubtitle: { input: BurnSubtitleInput; label: string } | null = null;
      if (burnSubtitleId != null) {
        try {
          burnedSubtitle = await resolveBurnSubtitle(fileId, type, burnSubtitleId);
        } catch (err) {
          return reply.status(400).send({
            error: err instanceof Error ? err.message : "Invalid subtitle selection",
          });
        }
        if (!burnedSubtitle) {
          return reply.status(404).send({ error: "Subtitle track not found" });
        }
        if (hlsQuality === "remux") {
          hlsQuality = pickTranscodeQualityForPlayback(
            getAvailableQualities(metadata.height, metadata.width),
            metadata.height,
            metadata.width,
          );
        }
      }

      if (hlsQuality !== "remux" && !parseTranscodeQuality(hlsQuality)) {
        return reply.status(400).send({
          error: `${hlsQuality} is not a valid transcode quality`,
        });
      }
      if (
        hlsQuality === "2160p" &&
        !(await getHardwareAcceleration(config.transcoding)).supports4K
      ) {
        return reply.status(422).send({
          error: "4K transcoding requires a 4K-capable hardware encoder",
        });
      }

      const startSeconds = parseStartSeconds(request.query.start);
      const sessionId = createStreamSessionId(
        type,
        fileId,
        hlsQuality,
        startSeconds,
        requestedAudioTrack,
        burnSubtitleId,
      );
      const outputDir = path.join(config.transcoding.cache_dir, sessionId);

      beginHlsPlaylistRequest(sessionId);
      let playlistRequestReleased = false;
      const releasePlaylistRequest = () => {
        if (playlistRequestReleased) return;
        playlistRequestReleased = true;
        endHlsPlaylistRequest(sessionId);
      };
      reply.raw.once("finish", releasePlaylistRequest);
      reply.raw.once("close", releasePlaylistRequest);

      cancelScheduledHlsSessionStop(sessionId);
      stopTranscodeSessionsForFile(
        config.transcoding.cache_dir,
        type,
        fileId,
        sessionId,
      );

      const videoCodec = metadata.videoCodec ?? probe?.videoCodec ?? null;
      if (hlsQuality === "remux" && !isHlsVideoCopySupported(videoCodec)) {
        return reply.status(400).send({
          error: "Remux is not supported for this video codec",
        });
      }

      const sourceDurationSeconds =
        probe?.durationMs && probe.durationMs > 0 ? probe.durationMs / 1000 : 0;

      const ownedByOtherProcess = isHlsSessionOwnedByOtherProcess(outputDir);
      let session = resolveHlsSession(sessionId, outputDir, startSeconds);
      if (!session && ownedByOtherProcess) {
        await waitForFirstSegment(outputDir, 5_000, 1);
        session = resolveHlsSession(sessionId, outputDir, startSeconds);
        if (!session) {
          return reply
            .status(503)
            .header("Retry-After", "1")
            .send({ error: "Playlist not ready" });
        }
      }

      // A session can exist on disk but its ffmpeg is no longer running (it was
      // killed, crashed, or the server restarted). If that transcode did NOT
      // reach the true end of the source, resume it — otherwise the client
      // would poll a frozen partial playlist forever. This is the core fix for
      // "plays the first ~20s then stalls": a SIGTERM'd transcode must never be
      // treated as finished.
      const deadButIncomplete =
        !!session &&
        !ownedByOtherProcess &&
        !isTranscodeInProgress(sessionId) &&
        !isTranscodeComplete(outputDir, sourceDurationSeconds);

      if (!session || deadButIncomplete) {
        const lastServed = session?.lastServedSegmentIndex ?? -1;
        const isResume = deadButIncomplete;
        // Continue the same segment sequence. A fresh clear resets the
        // playlist under a client that is still requesting the old index.
        const resume = isResume ? prepareHlsResume(outputDir) : null;
        // New sessions normally wait for 2 segments so the buffer starts
        // comfortably. Bitmap burn-in is much slower than copy/remux, so it
        // starts from the first verified segment and gets a longer startup budget.
        const minSegments = isResume || burnedSubtitle ? 1 : 2;
        let ready = true;
        if (hlsQuality === "remux") {
          const remuxSession = startHlsRemux(
            sessionId,
            file.filePath,
            outputDir,
            config.transcoding.hls_segment_duration,
            startSeconds,
            metadata.videoCodec,
            audioStreamIndex,
            resume,
          );
          session = remuxSession;
          ready = await waitForFirstSegment(
            outputDir,
            90_000,
            minSegments,
            () => remuxSession.process == null || remuxSession.process.exitCode === null,
          );
        } else {
          const started = await startHlsTranscodeWithFallback({
            sessionId,
            filePath: file.filePath,
            outputDir,
            segmentDuration: config.transcoding.hls_segment_duration,
            quality: hlsQuality,
            sourceHeight,
            startSeconds,
            audioStreamIndex,
            dynamicRange: probe?.dynamicRange,
            resume,
            transcoding: config.transcoding,
            timeoutMs: burnedSubtitle ? 180_000 : 90_000,
            minSegments,
            allowHardware: !isResume || hlsQuality === "2160p",
            requireHardware: hlsQuality === "2160p",
            burnSubtitle: burnedSubtitle?.input ?? null,
          });
          if (!started.session) {
            request.log.error(
              { sessionId, reason: started.fallbackReason },
              "4K hardware transcode unavailable",
            );
            return reply.status(422).send({
              error: started.fallbackReason ?? "4K transcoding requires a 4K-capable hardware encoder",
            });
          }
          session = started.session;
          ready = started.ready;
        }
        session.lastServedSegmentIndex = lastServed;
        if (!ready) {
          const logPath = path.join(outputDir, "ffmpeg.log");
          const logTail = fs.existsSync(logPath)
            ? fs.readFileSync(logPath, "utf-8").slice(-2000)
            : "";
          stopHlsSession(sessionId);
          request.log.error({ sessionId, logTail }, "Transcoding failed to start");
          if (hlsQuality === "2160p") {
            return reply.status(422).send({
              error: "4K hardware transcoding failed; CPU fallback is disabled for 4K",
            });
          }
          return reply.status(500).send({ error: "Transcoding failed to start" });
        }
      }

      touchHlsSessionPlaylist(sessionId);
      const playbackTitle = await resolvePlaybackTitle(fileId, type);
      const preferredAudio = selectedAudioStream ??
        probe?.audioTracks.find((track) => track.streamIndex === probe?.audioStreamIndex) ??
        probe?.audioTracks.find((track) => track.isDefault) ??
        probe?.audioTracks[0];
      const audioTrackLabel = preferredAudio
        ? [preferredAudio.language, preferredAudio.title, preferredAudio.codec]
            .filter(Boolean)
            .join(" · ")
        : null;
      annotateHlsSession(sessionId, {
        mediaType: type,
        fileId,
        title: playbackTitle.title,
        episodeLabel: playbackTitle.episodeLabel,
        audioTrackIndex: requestedAudioTrack ?? preferredAudio?.index ?? null,
        audioTrackLabel,
        burnedSubtitleId: burnSubtitleId,
        burnedSubtitleLabel: burnedSubtitle?.label ?? null,
        startSeconds,
        sourceDurationSeconds: sourceDurationSeconds > 0 ? sourceDurationSeconds : null,
      });
      if (isTranscodeInProgress(sessionId)) {
        markHlsSessionActive(sessionId);
      }

      let inProgress = isTranscodeInProgress(sessionId) || ownedByOtherProcess;
      let playlist = generateHlsPlaylist(
        outputDir,
        config.transcoding.hls_segment_duration,
        inProgress,
        session.lastServedSegmentIndex,
        sourceDurationSeconds,
      );

      // The playlist file can be caught mid-flush by ffmpeg (empty/partial).
      // While the session is still encoding, briefly retry instead of killing
      // a healthy transcode.
      if (!playlist && inProgress) {
        const ready = await waitForFirstSegment(outputDir, 3_000, 1);
        if (ready) {
          inProgress =
            isTranscodeInProgress(sessionId) ||
            isHlsSessionOwnedByOtherProcess(outputDir);
          playlist = generateHlsPlaylist(
            outputDir,
            config.transcoding.hls_segment_duration,
            inProgress,
            session.lastServedSegmentIndex,
            sourceDurationSeconds,
          );
        }
      }

      if (!playlist) {
        // Don't kill a live, actively-serving session just because we caught
        // the playlist file mid-flush — that would freeze playback. Only fail
        // hard when there's genuinely no session running.
        if (!inProgress) {
          stopHlsSession(sessionId);
          return reply.status(500).send({ error: "Transcoding failed to start" });
        }
        return reply.status(503).header("Retry-After", "1").send({ error: "Playlist not ready" });
      }

      const useAbsolute = request.query.cast === "1";
      const baseUrl = useAbsolute
        ? (request.query.base
            ? request.query.base
            : getCastBaseUrl(request, config))
        : "";
      const castToken = request.query.castToken;
      const tokenSuffix = castToken
        ? `&castToken=${encodeURIComponent(castToken)}`
        : "";
      const audioSuffix = requestedAudioTrack != null
        ? `&audio=${requestedAudioTrack}`
        : "";
      const burnSuffix = burnSubtitleId != null
        ? `&burn=${burnSubtitleId}`
        : "";

      const rewritten = playlist.replace(
        /segment_\d+\.ts/g,
        (match) => {
          const query = `type=${type}&quality=${hlsQuality}&start=${Math.floor(startSeconds)}${audioSuffix}${burnSuffix}${tokenSuffix}`;
          if (useAbsolute) {
            // castBase already includes public_prefix when configured.
            return toAbsoluteUrl(
              baseUrl,
              `/api/stream/${fileId}/hls/${match}?${query}`,
            );
          }
          // Prefer relative URIs so reverse-proxy prefixes on the playlist URL
          // (e.g. /media-app/api/stream/.../master.m3u8) carry through to segments.
          // Absolute /api/stream/... paths bypass the proxy and 404 at the site root.
          return `${match}?${query}`;
        },
      );

      const etag = strongEtagForString(rewritten);
      setStrongEtag(reply, etag);
      // Do not 304 during in-progress (growing) playlist — client needs fresh manifest,
      // but we still include ETag for post-complete caching.
      if (!inProgress && matchConditionalGet(request, reply, etag)) return;

      setMediaCorsHeaders(request, reply);
      reply.header("Content-Type", "application/vnd.apple.mpegurl");
      reply.header("Cache-Control", "private, no-store");
      return reply.send(rewritten);
    },
  );

  app.get<{ Params: { fileId: string; segment: string }; Querystring: StreamQuery }>(
    "/api/stream/:fileId/hls/:segment",
    async (request, reply) => {
      const fileId = parseStreamFileId(request.params.fileId);
      const type = parseStreamType(request.query.type);
      if (!fileId || !type) return reply.status(400).send({ error: "Invalid stream request" });
      if (!(await canAccessStreamMedia(request, fileId, type))) {
        return reply.status(404).send({ error: "Segment not found" });
      }
      const quality = parseHlsQuality(request.query.quality) ?? "720p";
      const startSeconds = parseStartSeconds(request.query.start);
      const audioTrackIndex = parseAudioTrackIndex(request.query.audio);
      const burnSubtitleId = parseAudioTrackIndex(request.query.burn);
      const sessionId = createStreamSessionId(
        type,
        fileId,
        quality,
        startSeconds,
        audioTrackIndex,
        burnSubtitleId,
      );
      const outputDir = path.join(config.transcoding.cache_dir, sessionId);

      const segmentName = request.params.segment;
      if (!/^segment_\d+\.ts$/.test(segmentName)) {
        return reply.status(400).send({ error: "Invalid segment name" });
      }

      let session =
        getHlsSession(sessionId) ??
        resolveHlsSession(sessionId, outputDir, startSeconds);
      if (!session && isHlsSessionOwnedByOtherProcess(outputDir)) {
        await waitForHlsSegment(outputDir, segmentName, 20_000);
        session = resolveHlsSession(sessionId, outputDir, startSeconds);
      }
      if (!session) {
        return reply.status(404).send({ error: "HLS session not found" });
      }

      trackStream(request, reply);
      const servedIndex = parseHlsSegmentIndex(segmentName);
      session.lastServedSegmentIndex = Math.max(session.lastServedSegmentIndex, servedIndex);
      recordHlsServedSegment(session.outputDir, servedIndex);
      const ownedByOtherProcess = isHlsSessionOwnedByOtherProcess(session.outputDir);
      const encoding = isTranscodeInProgress(sessionId) || ownedByOtherProcess;

      const segmentPath = path.join(session.outputDir, segmentName);
      let segmentStats: fs.Stats | null = null;
      try {
        segmentStats = fs.statSync(segmentPath);
      } catch {
        segmentStats = null;
      }

      if (!segmentStats || segmentStats.size === 0) {
        if (encoding) {
          // Stay under the reverse-proxy cutoff. A 30s hang is turned into
          // HTTP 500, and ExoPlayer treats the third media 500 as fatal.
          const ready = await waitForHlsSegment(session.outputDir, segmentName, 20_000);
          if (!ready) {
            if (isTranscodeInProgress(sessionId) || isHlsSessionOwnedByOtherProcess(session.outputDir)) {
              return reply
                .status(503)
                .header("Retry-After", "1")
                .send({ error: "Segment not ready" });
            }
            return reply.status(404).send({ error: "Segment not found" });
          }
          try {
            segmentStats = fs.statSync(segmentPath);
          } catch {
            return reply.status(404).send({ error: "Segment not found" });
          }
          if (segmentStats.size === 0) {
            return reply.status(404).send({ error: "Segment not found" });
          }
        } else {
          return reply.status(404).send({ error: "Segment not found" });
        }
      }

      {
        const etag = strongEtagForSize(segmentStats.size, segmentStats.mtimeMs);
        setStrongEtag(reply, etag);
        if (
          !encoding &&
          matchConditionalGet(request, reply, etag)
        ) {
          return;
        }
      }

      setMediaCorsHeaders(request, reply);
      reply.header("Content-Type", "video/mp2t");
      if (!isTranscodeInProgress(sessionId) && !isHlsSessionOwnedByOtherProcess(session.outputDir)) {
        reply.header("Cache-Control", "private, max-age=31536000, immutable");
      }
      return reply.send(fs.createReadStream(segmentPath));
    },
  );
}

export async function subtitleRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  subtitleService: SubtitleService,
  auth?: AuthService,
  dataDir?: string,
) {
  const profiles = new ProfileService(db, dataDir);
  app.get<{
    Params: { id: string };
    Querystring: { offset?: string; sync?: string; castToken?: string };
  }>(
    "/api/subtitles/:id",
    async (request, reply) => {
      const id = parseStreamFileId(request.params.id);
      if (!id) return reply.status(400).send({ error: "Invalid subtitle id" });
      // Fractional seconds (ms precision) keep native HLS cues aligned after resume.
      const rawOffset = Number.parseFloat(request.query.offset ?? "0");
      const offsetSeconds =
        Number.isFinite(rawOffset) && rawOffset > 0 ? Math.round(rawOffset * 1000) / 1000 : 0;
      const rawSync = Number.parseFloat(request.query.sync ?? "0");
      const syncSeconds = Number.isFinite(rawSync) ? Math.round(rawSync * 10) / 10 : 0;
      const subtitle = await db.query.subtitles.findFirst({
        where: eq(subtitles.id, id),
      });

      if (!subtitle) {
        return reply.status(404).send({ error: "Subtitle not found" });
      }

      if (request.query.castToken) {
        if (!auth?.verifyCastToken(request.query.castToken, request.url)) {
          return reply.status(404).send({ error: "Subtitle not found" });
        }
      } else {
        const fileId = subtitle.movieFileId ?? subtitle.episodeId;
        const fileType = subtitle.movieFileId != null ? "movie" : "episode";
        const profile = await profiles.current(request);
        if (!fileId || !(await profiles.canAccessFile(profile, fileId, fileType))) {
          return reply.status(404).send({ error: "Subtitle not found" });
        }
      }

      const descriptor = subtitleTrackDescriptor(subtitle);
      if (descriptor.kind === "bitmap") {
        return reply.status(409).send({
          error: "Bitmap subtitles require video burn-in",
          codec: descriptor.codec,
          kind: descriptor.kind,
        });
      }
      try {
        const content = await subtitleService.getSubtitleContent(subtitle);
        if (!subtitleHasContent(content)) {
          await subtitleService.deleteSubtitle(id);
          return reply.status(404).send({ error: "Subtitle has no content" });
        }
        let body = offsetSeconds > 0 ? shiftVttByOffset(content, offsetSeconds) : content;
        if (syncSeconds !== 0) body = shiftVttTimestamps(body, syncSeconds);
        if (!subtitleHasContent(body)) {
          return reply.status(404).send({ error: "Subtitle has no content" });
        }
        setMediaCorsHeaders(request, reply);
        reply.header("Content-Type", "text/vtt");
        reply.header("Cache-Control", "private, no-store");
        return body;
      } catch {
        return reply.status(500).send({ error: "Failed to read subtitle" });
      }
    },
  );
}
