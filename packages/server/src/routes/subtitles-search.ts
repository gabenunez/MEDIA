import fs from "node:fs";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { normalizeLanguageCode } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import type { ConfigManager } from "../config.js";
import type { SubtitleService } from "../services/subtitles.js";
import { ProfileService } from "../services/profiles.js";
import {
  SubtitleDownloadGrantStore,
  type SubtitleDownloadProvider,
} from "../services/subtitle-download-grants.js";
import { OpenSubtitlesService } from "../services/opensubtitles.js";
import { computeOpenSubtitlesHash } from "../utils/opensubtitles-hash.js";
import { WyzieService } from "../services/wyzie.js";
import { mergeSubtitleSearchResults } from "../utils/subtitle-search-merge.js";
import { rankSubtitleSearchResults } from "../utils/subtitle-match.js";
import { assessSubtitleTiming } from "../utils/subtitle-timing.js";
import { probeFile } from "../utils/ffmpeg.js";
import {
  mediaItems,
  movieFiles,
  subtitles,
  tvEpisodes,
  tvSeasons,
} from "../db/schema.js";
import { errorMessage } from "./util.js";

type SubtitleProvider = SubtitleDownloadProvider;

function parsePositiveId(value: string | number | undefined): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseMediaType(value: unknown): "movie" | "episode" | null {
  return value === "movie" || value === "episode" ? value : null;
}

const SEARCH_RETRY_DELAY_MS = 250;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retry one transient provider call before surfacing a partial outage. */
async function retryProviderSearch<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch {
    await wait(SEARCH_RETRY_DELAY_MS);
    return operation();
  }
}

async function resolvePlaybackContext(
  db: DatabaseInstance,
  fileId: number,
  type: "movie" | "episode",
) {
  if (type === "movie") {
    const file = await db.query.movieFiles.findFirst({
      where: eq(movieFiles.id, fileId),
    });
    if (!file) return null;

    const media = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, file.mediaItemId),
    });

    return {
      filePath: file.filePath,
      movieFileId: file.id,
      durationMs: file.durationMs ?? null,
      title: media?.title ?? "",
      year: media?.year ?? null,
      tmdbId: media?.tmdbId ?? null,
      imdbId: media?.imdbId ?? null,
      type: "movie" as const,
    };
  }

  const episode = await db.query.tvEpisodes.findFirst({
    where: eq(tvEpisodes.id, fileId),
  });
  if (!episode) return null;

  const season = await db.query.tvSeasons.findFirst({
    where: eq(tvSeasons.id, episode.seasonId),
  });
  if (!season) return null;

  const media = await db.query.mediaItems.findFirst({
    where: eq(mediaItems.id, season.mediaItemId),
  });

  return {
    filePath: episode.filePath,
    episodeId: episode.id,
    durationMs: episode.durationMs ?? null,
    title: media?.title ?? "",
    year: media?.year ?? null,
    tmdbId: media?.tmdbId ?? null,
    imdbId: media?.imdbId ?? null,
    seasonNumber: season.seasonNumber,
    episodeNumber: episode.episodeNumber,
    type: "episode" as const,
  };
}

function imdbIdToOpenSubtitlesNumber(imdbId: string | null | undefined): number | undefined {
  if (!imdbId) return undefined;
  const digits = imdbId.replace(/^tt/i, "");
  const n = parseInt(digits, 10);
  return Number.isFinite(n) ? n : undefined;
}

export async function subtitleSearchRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  configManager: ConfigManager,
  subtitleService: SubtitleService,
) {
  const openSubtitles = new OpenSubtitlesService(configManager);
  const wyzie = new WyzieService(configManager);
  const profiles = new ProfileService(db, configManager.get().data_dir);
  const downloadGrants = new SubtitleDownloadGrantStore();

  async function canAccessFile(
    request: Parameters<ProfileService["current"]>[0],
    fileId: number,
    type: "movie" | "episode",
  ): Promise<boolean> {
    const profile = await profiles.current(request);
    return profiles.canAccessFile(profile, fileId, type);
  }

  async function canAccessSubtitle(
    request: Parameters<ProfileService["current"]>[0],
    subtitle: typeof subtitles.$inferSelect,
  ): Promise<boolean> {
    const fileId = subtitle.movieFileId ?? subtitle.episodeId;
    if (!fileId) return false;
    return canAccessFile(
      request,
      fileId,
      subtitle.movieFileId != null ? "movie" : "episode",
    );
  }

  app.get<{ Querystring: { fileId?: string; type?: "movie" | "episode" } }>(
    "/api/subtitles/list",
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const fileId = parsePositiveId(request.query.fileId);
      const type = parseMediaType(request.query.type ?? "movie");
      if (!fileId || !type) {
        return reply.status(400).send({ error: "fileId and a valid type are required" });
      }
      if (!(await canAccessFile(request, fileId, type))) {
        return reply.status(404).send({ error: "File not found" });
      }

      const tracks =
        type === "movie"
          ? await subtitleService.listForMovieFile(fileId)
          : await subtitleService.listForEpisode(fileId);

      return {
        tracks,
        opensubtitlesConfigured: openSubtitles.isConfigured(),
        wyzieConfigured: wyzie.isConfigured(),
      };
    },
  );

  app.get<{
    Querystring: {
      fileId?: string;
      type?: "movie" | "episode";
      languages?: string;
    };
  }>("/api/subtitles/search", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const fileId = parsePositiveId(request.query.fileId);
    const type = parseMediaType(request.query.type ?? "movie");

    if (!fileId || !type) {
      return reply.status(400).send({ error: "fileId and a valid type are required" });
    }
    if (!(await canAccessFile(request, fileId, type))) {
      return reply.status(404).send({ error: "File not found" });
    }
    const currentProfile = await profiles.current(request);
    const rawLanguages = (
      request.query.languages?.trim() ||
      currentProfile.defaultLanguage ||
      "en"
    ).slice(0, 80);
    const selectedLanguages = new Set(
      rawLanguages
        .split(",")
        .map((language) => normalizeLanguageCode(language))
        .filter((language): language is NonNullable<typeof language> => language !== null),
    );
    const languages = selectedLanguages.size > 0
      ? [...selectedLanguages].join(",")
      : rawLanguages;

    const osConfigured = openSubtitles.isConfigured();
    const wyzieConfigured = wyzie.isConfigured();
    if (!osConfigured && !wyzieConfigured) {
      return reply.status(400).send({
        error: "Add an OpenSubtitles or Wyzie API key in Settings to search online subtitles",
      });
    }

    const context = await resolvePlaybackContext(db, fileId, type);
    if (!context || !fs.existsSync(context.filePath)) {
      return reply.status(404).send({ error: "File not found" });
    }

    type ProviderResult = {
      id: string;
      fileId: number;
      language: string;
      release: string;
      downloadCount: number;
      hearingImpaired: boolean;
      fileName: string;
      fps?: number;
      uploader?: string;
      fileHashMatch?: boolean;
      provider: SubtitleProvider;
      url?: string;
      sourceLabel: string;
    };
    const searches: Array<{
      provider: SubtitleProvider;
      run: () => Promise<ProviderResult[]>;
    }> = [];

    if (osConfigured) {
      searches.push({
        provider: "opensubtitles",
        run: async () => {
          const { hash, size } = computeOpenSubtitlesHash(context.filePath);
          const imdbId = imdbIdToOpenSubtitlesNumber(context.imdbId);
          const shared = {
            languages,
            type: context.type,
            seasonNumber: context.seasonNumber,
            episodeNumber: context.episodeNumber,
          } as const;

          // Hash and identity filters are ANDed by OpenSubtitles, so a unique
          // rip hash can hide an otherwise-correct IMDb/TMDB result. Try the
          // sync-accurate hash first, then fall back to title identity.
          let results = await openSubtitles.search({
            movieHash: hash,
            movieByteSize: size,
            ...shared,
          });
          const fileHashMatch = results.length > 0;

          if (!fileHashMatch) {
            results = await openSubtitles.search({
              query: context.title,
              tmdbId: context.tmdbId ?? undefined,
              imdbId,
              ...shared,
            });
          }

          return results.map((result) => ({
            ...result,
            fileHashMatch: fileHashMatch || undefined,
            provider: "opensubtitles" as const,
            sourceLabel: "OpenSubtitles",
          }));
        },
      });
    }

    if (wyzieConfigured) {
      searches.push({
        provider: "wyzie",
        run: async () => wyzie.search({
          imdbId: context.imdbId,
          tmdbId: context.tmdbId,
          seasonNumber: context.seasonNumber,
          episodeNumber: context.episodeNumber,
          languages,
        }),
      });
    }

    const settled = await Promise.allSettled(
      searches.map((search) => retryProviderSearch(search.run)),
    );
    const groups: ProviderResult[][] = [];
    const outcomes = settled.map((result, index) => {
      const provider = searches[index]!.provider;
      if (result.status === "fulfilled") {
        groups.push(result.value);
        return { provider, ok: true, results: result.value.length };
      }
      return {
        provider,
        ok: false,
        results: 0,
        error: errorMessage(result.reason, "Search failed"),
      };
    });
    const failed = outcomes.filter((outcome) => !outcome.ok);
    const firstError = settled.find((result) => result.status === "rejected")?.reason;

    request.log.info(
      {
        fileId,
        type,
        languages,
        providers: outcomes,
        resultCount: groups.reduce((total, group) => total + group.length, 0),
      },
      "Subtitle search completed",
    );

    const merged = mergeSubtitleSearchResults(groups);
    if (merged.length === 0 && firstError) {
      return reply.status(400).send({
        error: errorMessage(
          firstError,
          failed.map((outcome) => outcome.provider).join(", ") + " subtitle search failed",
        ),
      });
    }

    const profile = await profiles.current(request);
    const videoProbe = merged.length ? await probeFile(context.filePath).catch(() => null) : null;
    const matchingLanguage = merged.filter((result) => {
      const code = normalizeLanguageCode(result.language);
      return code !== null && selectedLanguages.has(code);
    });
    const results = rankSubtitleSearchResults(matchingLanguage, {
      filePath: context.filePath,
      fps: videoProbe?.fps,
    }).map((result) => {
      const provider = result.provider ?? "opensubtitles";
      const downloadToken = downloadGrants.issue({
        profileId: profile.id,
        provider,
        targetFileId: fileId,
        targetType: type,
        sourceFileId: provider === "opensubtitles" ? result.fileId : undefined,
        sourceUrl: provider === "wyzie" ? result.url : undefined,
        sourceId: result.id,
        language: result.language,
        release: result.release,
      });
      const { url: _privateDownloadUrl, ...publicResult } = result;
      return { ...publicResult, downloadToken };
    });

    return {
      results,
      context: {
        title: context.title,
        year: context.year,
        type: context.type,
        seasonNumber: context.seasonNumber,
        episodeNumber: context.episodeNumber,
      },
    };
  });

  app.post<{
    Body: {
      fileId: number;
      type: "movie" | "episode";
      provider?: SubtitleProvider;
      downloadToken: string;
    };
  }>("/api/subtitles/download", async (request, reply) => {
    const { fileId, type, provider, downloadToken } = request.body ?? {};
    const parsedFileId = parsePositiveId(fileId);
    const parsedType = parseMediaType(type);
    if (
      !parsedFileId ||
      !parsedType ||
      typeof downloadToken !== "string" ||
      (provider !== undefined && provider !== "opensubtitles" && provider !== "wyzie")
    ) {
      return reply.status(400).send({ error: "Invalid download request" });
    }
    if (!(await canAccessFile(request, parsedFileId, parsedType))) {
      return reply.status(404).send({ error: "File not found" });
    }

    const profile = await profiles.current(request);
    const grant = downloadGrants.take(downloadToken, {
      profileId: profile.id,
      provider,
      targetFileId: parsedFileId,
      targetType: parsedType,
    });
    if (!grant) {
      return reply.status(400).send({
        error: "This subtitle option expired. Search again to refresh it.",
      });
    }

    const context = await resolvePlaybackContext(db, parsedFileId, parsedType);
    if (!context || !fs.existsSync(context.filePath)) {
      return reply.status(404).send({ error: "File not found" });
    }

    // A subtitle's own length is only knowable after download. Compare its
    // last cue with the video runtime so gross mismatches can be called out.
    const videoDurationMs =
      context.durationMs ??
      (await probeFile(context.filePath).catch(() => null))?.durationMs ??
      null;

    if (grant.provider === "wyzie") {
      if (!grant.sourceUrl) {
        return reply.status(400).send({ error: "Invalid download request" });
      }
      if (!wyzie.isConfigured()) {
        return reply.status(400).send({
          error: "Wyzie API key is not configured — add one in Settings",
        });
      }

      let content: string;
      try {
        ({ content } = await wyzie.downloadSubtitleFile(grant.sourceUrl));
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Failed to download subtitle file"),
        });
      }

      try {
        const track = await subtitleService.attachWyzieDownload({
          movieFileId: context.movieFileId,
          episodeId: context.episodeId,
          wyzieId: grant.sourceId,
          language: grant.language,
          release: grant.release,
          rawContent: content,
        });
        return {
          success: true,
          track,
          timing: assessSubtitleTiming(content, videoDurationMs),
        };
      } catch (err) {
        const message = errorMessage(err, "Failed to save subtitle");
        if (message.includes("no dialogue") || message.includes("persist")) {
          return reply.status(400).send({ error: message });
        }
        throw err;
      }
    }

    if (!grant.sourceFileId || !openSubtitles.isConfigured()) {
      return reply.status(400).send({
        error: "OpenSubtitles API key is not configured — add one in Settings",
      });
    }

    let content: string;
    try {
      ({ content } = await openSubtitles.downloadSubtitleFile(grant.sourceFileId));
    } catch (err) {
      const message = errorMessage(err, "Failed to download subtitle file");
      return reply.status(400).send({ error: message });
    }

    try {
      const track = await subtitleService.attachOpenSubtitlesDownload({
        movieFileId: context.movieFileId,
        episodeId: context.episodeId,
        opensubtitlesFileId: grant.sourceFileId,
        language: grant.language,
        release: grant.release,
        rawContent: content,
      });
      return {
        success: true,
        track,
        timing: assessSubtitleTiming(content, videoDurationMs),
      };
    } catch (err) {
      const message = errorMessage(err, "Failed to save subtitle");
      if (message.includes("no dialogue") || message.includes("persist")) {
        return reply.status(400).send({ error: message });
      }
      throw err;
    }
  });

  app.delete<{ Params: { id: string } }>(
    "/api/subtitles/:id",
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (!id) return reply.status(400).send({ error: "Invalid subtitle id" });
      const subtitle = await db.query.subtitles.findFirst({
        where: eq(subtitles.id, id),
      });
      if (!subtitle || !(await canAccessSubtitle(request, subtitle))) {
        return reply.status(404).send({ error: "Subtitle not found" });
      }

      await subtitleService.deleteSubtitle(id);
      return { success: true };
    },
  );
}
