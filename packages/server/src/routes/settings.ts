import type { FastifyInstance } from "fastify";
import {
  normalizePublicPrefix,
  parseHardwareAccelerationBackend,
  type LibraryScanResult,
} from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import type { ConfigManager } from "../config.js";
import type { ScannerService } from "../services/scanner.js";
import type { MetadataService } from "../services/metadata.js";
import type { ThemeService } from "../services/themes.js";
import { getBrowseShortcuts } from "../config.js";
import { getContainerMediaFolders, isContainerInstall } from "../utils/container.js";
import { browseDirectory, validateLibraryPath } from "../utils/paths.js";
import {
  checkFfmpegAvailable,
  getTranscodeSessionReport,
  isTranscodeInProgress,
  stopAllHlsSessions,
  stopHlsSession,
} from "../utils/ffmpeg.js";
import { getLibraryItemCounts } from "../services/library-stats.js";
import { ProfileService } from "../services/profiles.js";
import { listWatchStatus } from "../services/watch-status.js";
import { playbackPresenceTracker } from "../services/playback-presence.js";
import { libraries, scanJobs } from "../db/schema.js";
import { eq, inArray, max } from "drizzle-orm";
import {
  createDeck,
  updateDeck,
  deleteDeck,
  listDecksWithCounts,
  resolveDeckPaths,
} from "../services/decks.js";
import {
  detectPlexLibraryDatabase,
  importPlexWatchProgress,
  previewPlexImport,
} from "../services/plex-import.js";
import { AliasService } from "../services/aliases.js";
import { scheduleServerRestart } from "../services/restart.js";
import { errorMessage } from "./util.js";
import {
  getHardwareAcceleration,
  resetHardwareAccelerationState,
} from "../utils/hardware-acceleration.js";
import {
  shouldValidateApiKey,
  validateFanartApiKey,
  validateOpenSubtitlesApiKey,
  validateTmdbApiKey,
  validateWyzieApiKey,
} from "../services/api-key-validation.js";

/** Report whether an API key is set (not the placeholder) and its masked preview. */
function maskApiKey(raw?: string | null): { configured: boolean; preview: string } {
  const key = raw?.trim() ?? "";
  const configured = Boolean(key && key !== "YOUR_KEY_HERE");
  const preview = configured
    ? `${key.slice(0, 4)}${"•".repeat(Math.max(0, key.length - 8))}${key.slice(-4)}`
    : "";
  return { configured, preview };
}

function normalizePublicPrefixInput(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new Error("public_prefix must be a string");
  }
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (
    !/^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/.test(trimmed) ||
    trimmed.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error("public_prefix must start with /");
  }
  return normalizePublicPrefix(trimmed);
}

export async function settingsRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  configManager: ConfigManager,
  scanner: ScannerService,
  metadata: MetadataService,
  themes: ThemeService,
  sharedAliases?: AliasService,
) {
  const profileService = new ProfileService(db);
  async function requireAdult(
    request: Parameters<ProfileService["current"]>[0],
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ): Promise<boolean> {
    const actor = await profileService.current(request);
    if (!actor.isChild) return true;
    reply.status(403).send({ error: "Adult profile required" });
    return false;
  }

  const aliases = sharedAliases ?? new AliasService(configManager, scanner, async () => {
    const rows = await db.query.libraries.findMany();
    return rows.map((lib) => ({
      id: lib.id,
      name: lib.name,
      type: lib.type,
      path: lib.path,
    }));
  });

  app.get("/api/settings", async (_request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const config = configManager.get();
    const ffmpegAvailable = await checkFfmpegAvailable();
    const [allLibraries, counts, latestJobs] = await Promise.all([
      db.query.libraries.findMany(),
      getLibraryItemCounts(db),
      db.select({
        libraryId: scanJobs.libraryId,
        status: scanJobs.status,
        message: scanJobs.message,
        completedAt: scanJobs.completedAt,
      }).from(scanJobs).where(inArray(scanJobs.id, db.select({ id: max(scanJobs.id) })
        .from(scanJobs)
        .where(inArray(scanJobs.status, ["completed", "failed"]))
        .groupBy(scanJobs.libraryId))),
    ]);
    const scanResults = new Map<number, LibraryScanResult>();
    for (const { libraryId, status, message, completedAt } of latestJobs) {
      if (status === "completed" || status === "failed") {
        scanResults.set(libraryId, {
          status, message: status === "failed" && !/^Scan failed(?: while |: )/.test(message ?? "")
            ? "Scan failed." : message,
          completedAt: completedAt?.toISOString() ?? null,
        });
      }
    }

    const libraryDetails = allLibraries.map((lib) => ({
      id: lib.id,
      name: lib.name,
      type: lib.type,
      path: lib.path,
      itemCount: counts.get(lib.id) ?? 0,
      lastScannedAt: lib.lastScannedAt?.toISOString() ?? null,
      scanResult: scanResults.get(lib.id) ?? null,
      pathExists: validateLibraryPath(lib.path).valid,
    }));

    const tmdb = maskApiKey(config.metadata.tmdb_api_key);
    const fanart = maskApiKey(config.metadata.fanart_api_key);
    const opensubtitles = maskApiKey(config.subtitles?.opensubtitles_api_key);
    const wyzie = maskApiKey(config.subtitles?.wyzie_api_key);
    const hardwareAcceleration = await getHardwareAcceleration(config.transcoding);

    return {
      ffmpegAvailable,
      hardwareAcceleration,
      libraries: libraryDetails,
      decks: await listDecksWithCounts(db),
      passwordConfigured: Boolean(config.auth?.password_hash?.trim()),
      publicPrefix: config.server.public_prefix ?? "",
      downloadsDir: config.downloads_dir ?? "",
      updates: {
        includeBetaReleases: config.updates?.include_beta === true,
      },
      metadata: {
        tmdbConfigured: tmdb.configured,
        tmdbApiKeyPreview: tmdb.preview,
        fanartConfigured: fanart.configured,
        fanartApiKeyPreview: fanart.preview,
        language: config.metadata.language,
      },
      subtitles: {
        opensubtitlesConfigured: opensubtitles.configured,
        opensubtitlesApiKeyPreview: opensubtitles.preview,
        wyzieConfigured: wyzie.configured,
        wyzieApiKeyPreview: wyzie.preview,
      },
      browseShortcuts: getBrowseShortcuts(),
    };
  });

  app.put<{ Body: { public_prefix?: string } }>(
    "/api/settings/server",
    async (request, reply) => {
      if (request.body?.public_prefix === undefined) {
        return reply.status(400).send({ error: "public_prefix is required" });
      }

      try {
        const nextPrefix = normalizePublicPrefixInput(request.body.public_prefix);
        const previousPrefix = configManager.get().server.public_prefix ?? "";
        const prefixChanged = previousPrefix !== nextPrefix;

        configManager.setPublicPrefix(nextPrefix);
        scheduleServerRestart({ rebuild: prefixChanged });

        return {
          success: true,
          restarting: true,
          rebuild: prefixChanged,
        };
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Invalid public_prefix"),
        });
      }
    },
  );

  app.put<{ Body: { include_beta_releases?: unknown } }>(
    "/api/settings/updates",
    async (request, reply) => {
      const includeBeta = request.body?.include_beta_releases;
      if (typeof includeBeta !== "boolean") {
        return reply.status(400).send({ error: "include_beta_releases must be a boolean" });
      }
      configManager.setIncludeBetaReleases(includeBeta);
      return { success: true, includeBetaReleases: includeBeta };
    },
  );

  app.put<{
    Body: {
      hardware_acceleration?: unknown;
      hardware_device?: unknown;
    };
  }>("/api/settings/transcoding", async (request, reply) => {
    const backend = parseHardwareAccelerationBackend(request.body?.hardware_acceleration);
    if (!backend) {
      return reply.status(400).send({ error: "Invalid hardware acceleration backend" });
    }
    const rawDevice = request.body?.hardware_device;
    if (rawDevice !== undefined && rawDevice !== null && typeof rawDevice !== "string") {
      return reply.status(400).send({ error: "hardware_device must be a string" });
    }
    const device = typeof rawDevice === "string" ? rawDevice.trim() : "";
    if (device && (device.length > 256 || !/^[A-Za-z0-9_./:-]+$/.test(device))) {
      return reply.status(400).send({ error: "Invalid hardware device path" });
    }
    configManager.setHardwareAcceleration(backend, device || null);
    resetHardwareAccelerationState();
    return {
      success: true,
      hardwareAcceleration: await getHardwareAcceleration(configManager.get().transcoding),
    };
  });

  app.get("/api/settings/transcode-sessions", async () => {
    return getTranscodeSessionReport();
  });

  app.get("/api/settings/playback-activity", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const actor = await profileService.current(request);
    if (actor.isChild) {
      return reply.status(403).send({ error: "Adult profile required" });
    }

    const configuredProfiles = await profileService.listRecords();
    const profilesIncluded = configuredProfiles.length > 0;
    const profilesToList = profilesIncluded ? configuredProfiles : [actor];
    const transcodeSessions = getTranscodeSessionReport();
    const watchStatus = await listWatchStatus(db, profilesToList, {
      profilesIncluded,
      activeWithinMs: 30_000,
      openSessions: playbackPresenceTracker.list(),
    });

    return {
      watchStatus,
      transcodeSessions,
    };
  });


  app.delete<{ Params: { id: string } }>(
    "/api/settings/transcode-sessions/:id",
    async (request, reply) => {
      const { id } = request.params;
      if (!/^[a-z0-9-]{1,160}$/.test(id)) {
        return reply.status(400).send({ error: "Invalid transcode session id" });
      }
      if (!isTranscodeInProgress(id)) {
        return reply.status(404).send({ error: "Transcode session is not active" });
      }
      stopHlsSession(id, "Stopped from settings");
      return { success: true, report: getTranscodeSessionReport() };
    },
  );

  app.post("/api/settings/transcode-sessions/stop-all", async () => {
    stopAllHlsSessions("Stopped from settings");
    return { success: true, report: getTranscodeSessionReport() };
  });

  app.put<{ Body: { path?: string } }>(
    "/api/settings/downloads",
    async (request, reply) => {
      const folderPath = request.body?.path?.trim() ?? "";
      if (!folderPath) {
        configManager.setDownloadsDir(null);
        return { success: true, downloadsDir: "" };
      }
      const validation = validateLibraryPath(folderPath);
      if (!validation.valid || !validation.resolvedPath) {
        return reply.status(400).send({
          error: validation.error ?? "Download folder is not readable",
        });
      }
      configManager.setDownloadsDir(validation.resolvedPath);
      return { success: true, downloadsDir: validation.resolvedPath };
    },
  );

  app.post<{ Body: { path?: string } }>(
    "/api/settings/aliases/scan",
    async (request, reply) => {
      try {
        return await aliases.scan(request.body?.path);
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Failed to scan for missing aliases"),
        });
      }
    },
  );

  app.post<{ Body: { sourcePaths?: string[] } }>(
    "/api/settings/aliases",
    async (request, reply) => {
      const sourcePaths = request.body?.sourcePaths;
      if (!Array.isArray(sourcePaths) || sourcePaths.length === 0) {
        return reply.status(400).send({ error: "Select at least one file" });
      }
      try {
        return await aliases.create(sourcePaths);
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Failed to create aliases"),
        });
      }
    },
  );

  app.get("/api/library-environment", async (request, reply) => {
    if (!(await requireAdult(request, reply))) return;
    const container = isContainerInstall();
    return {
      container,
      mediaFolders: container ? getContainerMediaFolders() : [],
    };
  });

  app.get<{ Querystring: { path?: string } }>("/api/browse", async (request, reply) => {
    if (!(await requireAdult(request, reply))) return;
    return browseDirectory(request.query.path);
  });

  app.post<{ Body: { path?: string; libraryId?: number; scope?: "library" | "deck" } }>(
    "/api/browse/validate",
    async (request, reply) => {
      if (!(await requireAdult(request, reply))) return;
      const folderPath = request.body?.path;
      if (!folderPath) {
        return reply.status(400).send({ valid: false, error: "Path is required" });
      }

      const scope = request.body?.scope ?? (request.body?.libraryId !== undefined ? "deck" : "library");

      if (scope === "deck") {
        return validateLibraryPath(folderPath);
      }

      return validateLibraryPath(folderPath);
    },
  );

  app.post<{ Body: { name: string; paths: string[]; sortOrder?: number } }>(
    "/api/decks",
    async (request, reply) => {
      const { name, paths, sortOrder } = request.body;

      if (!name?.trim()) {
        return reply.status(400).send({ error: "Deck name is required" });
      }
      if (!paths?.length) {
        return reply.status(400).send({ error: "At least one folder path is required" });
      }

      try {
        const deck = await createDeck(db, { name, paths, sortOrder });
        return {
          success: true,
          deck: {
            id: deck.id,
            name: deck.name,
            paths: JSON.parse(deck.paths) as string[],
            sortOrder: deck.sortOrder,
          },
        };
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Failed to create deck"),
        });
      }
    },
  );

  app.patch<{
    Params: { id: string };
    Body: { name?: string; paths?: string[]; sortOrder?: number };
  }>("/api/decks/:id", async (request, reply) => {
    const deckId = parseInt(request.params.id, 10);
    const { name, paths, sortOrder } = request.body;

    try {
      const deck = await updateDeck(db, deckId, { name, paths, sortOrder });
      return {
        success: true,
        deck: {
          id: deck.id,
          name: deck.name,
          paths: JSON.parse(deck.paths) as string[],
          sortOrder: deck.sortOrder,
        },
      };
    } catch (err) {
      return reply.status(400).send({
        error: errorMessage(err, "Failed to update deck"),
      });
    }
  });

  app.delete<{ Params: { id: string } }>("/api/decks/:id", async (request, reply) => {
    const deckId = parseInt(request.params.id, 10);
    try {
      await deleteDeck(db, deckId);
      return { success: true };
    } catch (err) {
      return reply.status(400).send({
        error: errorMessage(err, "Failed to delete deck"),
      });
    }
  });

  app.post<{ Body: { paths: string[] } }>(
    "/api/decks/validate-paths",
    async (request, reply) => {
      const result = await resolveDeckPaths(db, request.body?.paths ?? []);
      if (!result.valid) {
        return reply.status(400).send(result);
      }
      return result;
    },
  );

  app.post<{
    Body: { name: string; type: "movies" | "tv"; path: string; scan?: boolean };
  }>("/api/libraries", async (request, reply) => {
    const { name, type, path: folderPath } = request.body;

    if (!name?.trim()) {
      return reply.status(400).send({ error: "Library name is required" });
    }
    if (type !== "movies" && type !== "tv") {
      return reply.status(400).send({ error: "Library type must be movies or tv" });
    }

    const validation = validateLibraryPath(folderPath);
    if (!validation.valid || !validation.resolvedPath) {
      return reply.status(400).send({ error: validation.error ?? "Invalid path" });
    }

    try {
      const lib = await scanner.createLibrary({
        name: name.trim(),
        type,
        path: validation.resolvedPath,
      });
      return { success: true, library: lib };
    } catch (err) {
      return reply.status(400).send({
        error: errorMessage(err, "Failed to create library"),
      });
    }
  });

  app.patch<{
    Params: { id: string };
    Body: { name?: string; type?: "movies" | "tv"; path?: string };
  }>("/api/libraries/:id", async (request, reply) => {
    const libraryId = parseInt(request.params.id, 10);
    const { name, type, path: folderPath } = request.body;

    let resolvedPath: string | undefined;
    if (folderPath !== undefined) {
      const validation = validateLibraryPath(folderPath);
      if (!validation.valid || !validation.resolvedPath) {
        return reply.status(400).send({ error: validation.error ?? "Invalid path" });
      }
      resolvedPath = validation.resolvedPath;
    }

    if (type !== undefined && type !== "movies" && type !== "tv") {
      return reply.status(400).send({ error: "Library type must be movies or tv" });
    }

    try {
      const lib = await scanner.updateLibrary(libraryId, {
        name,
        type,
        path: resolvedPath,
      });
      return { success: true, library: lib };
    } catch (err) {
      return reply.status(400).send({
        error: errorMessage(err, "Failed to update library"),
      });
    }
  });

  app.delete<{ Params: { id: string } }>(
    "/api/libraries/:id",
    async (request, reply) => {
      const libraryId = parseInt(request.params.id, 10);
      try {
        await scanner.deleteLibrary(libraryId);
        return { success: true };
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Failed to delete library"),
        });
      }
    },
  );

  app.put<{ Body: { opensubtitles_api_key?: string; wyzie_api_key?: string } }>(
    "/api/settings/subtitles",
    async (request, reply) => {
      const osKey = request.body?.opensubtitles_api_key;
      const wyzieKey = request.body?.wyzie_api_key;
      if (osKey === undefined && wyzieKey === undefined) {
        return reply.status(400).send({
          error: "opensubtitles_api_key or wyzie_api_key is required",
        });
      }
      if (
        (osKey !== undefined && typeof osKey !== "string") ||
        (wyzieKey !== undefined && typeof wyzieKey !== "string")
      ) {
        return reply.status(400).send({ error: "API keys must be strings" });
      }

      try {
        if (osKey !== undefined && shouldValidateApiKey(osKey)) {
          await validateOpenSubtitlesApiKey(osKey);
        }
        if (wyzieKey !== undefined && shouldValidateApiKey(wyzieKey)) {
          await validateWyzieApiKey(wyzieKey);
        }
      } catch (err) {
        return reply.status(400).send({ error: errorMessage(err, "Invalid subtitle API key") });
      }

      if (osKey !== undefined) {
        configManager.setOpenSubtitlesApiKey(osKey);
      }
      if (wyzieKey !== undefined) {
        configManager.setWyzieApiKey(wyzieKey);
      }

      const subtitles = configManager.get().subtitles;
      const osTrimmed = (osKey ?? subtitles?.opensubtitles_api_key ?? "").trim();
      const wyzieTrimmed = (wyzieKey ?? subtitles?.wyzie_api_key ?? "").trim();

      return {
        success: true,
        opensubtitlesConfigured: Boolean(osTrimmed && osTrimmed !== "YOUR_KEY_HERE"),
        wyzieConfigured: Boolean(wyzieTrimmed && wyzieTrimmed !== "YOUR_KEY_HERE"),
      };
    },
  );

  app.put<{ Body: { fanart_api_key?: string } }>(
    "/api/settings/fanart",
    async (request, reply) => {
      const apiKey = request.body?.fanart_api_key;
      if (apiKey === undefined) {
        return reply.status(400).send({ error: "fanart_api_key is required" });
      }
      if (typeof apiKey !== "string") {
        return reply.status(400).send({ error: "fanart_api_key must be a string" });
      }

      if (shouldValidateApiKey(apiKey)) {
        try {
          await validateFanartApiKey(apiKey);
        } catch (err) {
          return reply.status(400).send({ error: errorMessage(err, "Invalid fanart.tv API key") });
        }
      }

      configManager.setFanartApiKey(apiKey);
      const trimmed = apiKey.trim();
      const configured = Boolean(trimmed && trimmed !== "YOUR_KEY_HERE");

      let themesSynced = 0;
      if (configured) {
        const allLibraries = await db.query.libraries.findMany();
        for (const lib of allLibraries) {
          await themes.syncThemesForLibrary(lib.id);
          themesSynced += 1;
        }
      }

      return { success: true, fanartConfigured: configured, themesSynced };
    },
  );

  app.put<{ Body: { tmdb_api_key?: string } }>(
    "/api/settings/metadata",
    async (request, reply) => {
      const apiKey = request.body?.tmdb_api_key;
      if (apiKey === undefined) {
        return reply.status(400).send({ error: "tmdb_api_key is required" });
      }
      if (typeof apiKey !== "string") {
        return reply.status(400).send({ error: "tmdb_api_key must be a string" });
      }

      if (shouldValidateApiKey(apiKey)) {
        try {
          await validateTmdbApiKey(apiKey);
        } catch (err) {
          return reply.status(400).send({ error: errorMessage(err, "Invalid TMDB API key") });
        }
      }

      metadata.setApiKey(apiKey);

      const refresh = metadata.isConfigured()
        ? await scanner.refreshMetadata()
        : { updated: 0, skipped: 0 };

      return {
        success: true,
        tmdbConfigured: metadata.isConfigured(),
        metadataRefresh: refresh,
      };
    },
  );

  app.post("/api/metadata/refresh", async (_request, reply) => {
    if (!metadata.isConfigured()) {
      return reply.status(400).send({ error: "TMDB API key is not configured" });
    }

    const result = await scanner.refreshMetadata();
    return { success: true, ...result };
  });

  app.get<{ Querystring: { path?: string } }>(
    "/api/settings/plex-import",
    async (request) => {
      return previewPlexImport(db, request.query.path);
    },
  );

  app.post<{ Body: { plexDbPath?: string; overwrite?: boolean } }>(
    "/api/settings/plex-import",
    async (request, reply) => {
      const customPath = request.body?.plexDbPath?.trim();
      if (customPath) {
        const detection = await detectPlexLibraryDatabase(customPath);
        if (!detection.detected) {
          return reply.status(400).send({
            error: "The provided path is not a readable Plex library database.",
          });
        }
      }

      try {
        const result = await importPlexWatchProgress(db, {
          plexDbPath: customPath || undefined,
          overwrite: request.body?.overwrite ?? false,
        });
        return result;
      } catch (err) {
        return reply.status(400).send({
          error: errorMessage(err, "Plex import failed"),
        });
      }
    },
  );
}
