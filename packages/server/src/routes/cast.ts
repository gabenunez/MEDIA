import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { AppConfig } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import { eq } from "drizzle-orm";
import { movieFiles, subtitles, tvEpisodes } from "../db/schema.js";
import {
  startHlsTranscodeWithFallback,
  resolveHlsSession,
  generateHlsPlaylist,
  isTranscodeInProgress,
  waitForFirstSegment,
  checkFfmpegAvailable,
  probeFile,
  canDirectCast,
  stopTranscodeSessionsForFile,
  stopHlsSession,
} from "../utils/ffmpeg.js";
import { createStreamSessionId } from "../utils/stream-session.js";
import { appendQueryParam, getCastBaseUrl, toAbsoluteUrl } from "../utils/network.js";
import type { AuthService } from "../services/auth.js";
import { ProfileService } from "../services/profiles.js";
import {
  consumePendingTvCast,
  getTvPresenceLabel,
  isTvPresent,
  queueTvCast,
  recordTvPresence,
  type TvCastRequest,
} from "../services/tv-cast.js";

export async function castRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  config: AppConfig,
  auth: AuthService,
) {
  const profiles = new ProfileService(db, config.data_dir);

  function requireSessionToken(request: Parameters<typeof auth.getSessionToken>[0]) {
    return auth.getSessionToken(request);
  }

  app.post<{ Body: { label?: string } }>("/api/cast/tv/heartbeat", async (request, reply) => {
    const sessionToken = requireSessionToken(request);
    if (!sessionToken || !auth.verifySessionToken(sessionToken)) {
      return reply.status(401).send({ error: "Authentication required" });
    }

    const rawLabel = request.body?.label;
    const label = typeof rawLabel === "string"
      ? rawLabel.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80)
      : "";
    recordTvPresence(sessionToken, label || "MEDIA! TV");
    return { success: true };
  });

  app.get("/api/cast/tv/status", async (request, reply) => {
    const sessionToken = requireSessionToken(request);
    if (!sessionToken || !auth.verifySessionToken(sessionToken)) {
      return reply.status(401).send({ error: "Authentication required" });
    }

    const available = isTvPresent(sessionToken);
    return {
      available,
      label: available ? getTvPresenceLabel(sessionToken) : null,
    };
  });

  app.post<{ Body: TvCastRequest }>("/api/cast/tv/send", async (request, reply) => {
    const sessionToken = requireSessionToken(request);
    if (!sessionToken || !auth.verifySessionToken(sessionToken)) {
      return reply.status(401).send({ error: "Authentication required" });
    }

    const { fileId, type } = request.body ?? {};
    if (
      typeof fileId !== "number" ||
      !Number.isSafeInteger(fileId) ||
      fileId <= 0 ||
      (type !== "movie" && type !== "episode")
    ) {
      return reply.status(400).send({ error: "Invalid TV cast request" });
    }

    if (!isTvPresent(sessionToken)) {
      return reply.status(409).send({ error: "MEDIA! TV is not active on your account" });
    }
    const profile = await profiles.current(request);
    if (!(await profiles.canAccessFile(profile, fileId, type))) {
      return reply.status(404).send({ error: "Not found" });
    }

    queueTvCast(sessionToken, {
      fileId,
      type,
      title: typeof request.body.title === "string" ? request.body.title.slice(0, 240) : undefined,
      posterPath: typeof request.body.posterPath === "string" ? request.body.posterPath.slice(0, 512) : null,
      mediaId: typeof request.body.mediaId === "string" ? request.body.mediaId.slice(0, 32) : null,
      startTimeMs:
        typeof request.body.startTimeMs === "number" &&
        Number.isFinite(request.body.startTimeMs)
          ? Math.max(0, request.body.startTimeMs)
          : undefined,
    });
    return { success: true };
  });

  app.get("/api/cast/tv/pending", async (request, reply) => {
    const sessionToken = requireSessionToken(request);
    if (!sessionToken || !auth.verifySessionToken(sessionToken)) {
      return reply.status(401).send({ error: "Authentication required" });
    }

    recordTvPresence(sessionToken);
    const pending = consumePendingTvCast(sessionToken);
    return { pending };
  });

  app.get("/api/cast/config", async (request) => {
    const castBase = getCastBaseUrl(request, config);
    return {
      requestBaseUrl: castBase,
      lanBaseUrl: castBase,
      castBaseUrl: castBase,
      transcodingEnabled: config.transcoding.enabled,
    };
  });

  app.post<{
    Body: {
      fileId: number;
      type: "movie" | "episode";
      subtitleId?: number;
      title?: string;
      posterPath?: string | null;
      startTimeMs?: number;
      senderOrigin?: string;
    };
  }>("/api/cast/prepare", async (request, reply) => {
    const { fileId, type, subtitleId, title, posterPath, startTimeMs, senderOrigin } =
      request.body;

    if (
      typeof fileId !== "number" ||
      !Number.isSafeInteger(fileId) ||
      fileId <= 0 ||
      (type !== "movie" && type !== "episode")
    ) {
      return reply.status(400).send({ error: "Invalid cast request" });
    }
    if (
      subtitleId !== undefined &&
      (typeof subtitleId !== "number" || !Number.isSafeInteger(subtitleId) || subtitleId <= 0)
    ) {
      return reply.status(400).send({ error: "Invalid subtitle selection" });
    }

    let filePath: string | null = null;
    if (type === "movie") {
      const file = await db.query.movieFiles.findFirst({
        where: eq(movieFiles.id, fileId),
      });
      filePath = file?.filePath ?? null;
    } else {
      const episode = await db.query.tvEpisodes.findFirst({
        where: eq(tvEpisodes.id, fileId),
      });
      filePath = episode?.filePath ?? null;
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return reply.status(404).send({ error: "File not found" });
    }
    const profile = await profiles.current(request);
    if (!(await profiles.canAccessFile(profile, fileId, type))) {
      return reply.status(404).send({ error: "File not found" });
    }

    if (subtitleId !== undefined) {
      const subtitle = await db.query.subtitles.findFirst({
        where: eq(subtitles.id, subtitleId),
      });
      const belongsToFile = Boolean(
        subtitle &&
          (type === "movie"
            ? subtitle.movieFileId === fileId
            : subtitle.episodeId === fileId),
      );
      if (!belongsToFile) {
        return reply.status(404).send({ error: "Subtitle track not found" });
      }
    }

    const castBase = getCastBaseUrl(request, config, senderOrigin);
    const castToken = auth.createCastToken({
      fileId,
      mediaType: type,
      subtitleId,
    });
    const startSeconds = startTimeMs ? Math.max(0, Math.floor(startTimeMs / 1000)) : 0;
    const probe = await probeFile(filePath);

    let contentUrl: string;
    let contentType: string;

    if (canDirectCast(filePath, probe)) {
      contentUrl = appendQueryParam(
        toAbsoluteUrl(castBase, `/api/stream/${fileId}?type=${type}`),
        "castToken",
        castToken,
      );
      contentType = "video/mp4";
    } else {
      const ffmpegAvailable = await checkFfmpegAvailable();
      if (!ffmpegAvailable || !config.transcoding.enabled) {
        return reply.status(400).send({
          error: "Chromecast requires FFmpeg transcoding for this file format",
        });
      }

      const castQuality = "720p" as const;
      const sessionId = createStreamSessionId(type, fileId, castQuality, startSeconds);
      const outputDir = path.join(config.transcoding.cache_dir, sessionId);
      const sourceHeight = probe?.height ?? null;

      stopTranscodeSessionsForFile(
        config.transcoding.cache_dir,
        type,
        fileId,
        sessionId,
      );

      let session = resolveHlsSession(sessionId, outputDir, startSeconds);
      let ready: boolean;
      if (!session) {
        const started = await startHlsTranscodeWithFallback({
          sessionId,
          filePath,
          outputDir,
          segmentDuration: config.transcoding.hls_segment_duration,
          quality: castQuality,
          sourceHeight,
          startSeconds,
          audioStreamIndex: probe?.audioStreamIndex,
          dynamicRange: probe?.dynamicRange,
          transcoding: config.transcoding,
          timeoutMs: 90_000,
          minSegments: 2,
        });
        if (!started.session) {
          return reply.status(500).send({
            error: "Transcoding failed to start — try casting again in a moment",
          });
        }
        session = started.session;
        ready = started.ready;
      } else {
        const existingSession = session;
        ready = await waitForFirstSegment(
          outputDir,
          90_000,
          2,
          () => existingSession.process == null || existingSession.process.exitCode === null,
        );
      }
      if (!ready) {
        stopHlsSession(sessionId);
        return reply.status(500).send({
          error: "Transcoding failed to start — try casting again in a moment",
        });
      }

      const inProgress = isTranscodeInProgress(sessionId);
      const playlist = generateHlsPlaylist(
        outputDir,
        config.transcoding.hls_segment_duration,
        inProgress,
        session.lastServedSegmentIndex,
      );
      if (!playlist) {
        stopHlsSession(sessionId);
        return reply.status(500).send({
          error: "Transcoding failed to start — try casting again in a moment",
        });
      }

      const masterPath = `/api/stream/${fileId}/hls/master.m3u8?type=${type}&quality=${castQuality}&start=${startSeconds}&cast=1&base=${encodeURIComponent(castBase)}&castToken=${encodeURIComponent(castToken)}`;
      contentUrl = toAbsoluteUrl(castBase, masterPath);
      contentType = "application/vnd.apple.mpegurl";
    }

    let subtitleUrl: string | null = null;
    if (subtitleId) {
      subtitleUrl = appendQueryParam(
        toAbsoluteUrl(castBase, `/api/subtitles/${subtitleId}`),
        "castToken",
        castToken,
      );
    }

    let posterUrl: string | null = null;
    if (posterPath) {
      posterUrl = posterPath.startsWith("http")
        ? posterPath
        : toAbsoluteUrl(castBase, posterPath);
    }

    request.log.info(
      {
        castBase,
        contentUrl: contentUrl.replace(/castToken=[^&]+/g, "castToken=REDACTED"),
      },
      "cast prepare",
    );

    const durationSeconds =
      probe?.durationMs && probe.durationMs > 0
        ? probe.durationMs / 1000
        : null;

    return {
      contentUrl,
      contentType,
      title: title ?? path.basename(filePath),
      durationSeconds,
      posterUrl,
      subtitleUrl,
      startTime: startSeconds,
      castBaseUrl: castBase,
    };
  });
}
