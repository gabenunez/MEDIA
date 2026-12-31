import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { eq, desc, sql, and, ne } from "drizzle-orm";
import { canResumePlayback, type AppConfig } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import type { ScannerService } from "../services/scanner.js";
import type { MetadataService } from "../services/metadata.js";
import type { ThemeService } from "../services/themes.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import type { PendingDownloadsService } from "../services/pending-downloads.js";
import { assignPendingDownloadLibraries } from "../services/pending-downloads.js";
import {
  listDecksWithCounts,
  getDeckItems,
  parseDeckPaths,
  inferDeckTypes,
  countDeckItems,
} from "../services/decks.js";
import {
  addFavorite,
  isFavorite,
  listFavorites,
  listRecentFavorites,
  removeFavorite,
} from "../services/favorites.js";
import {
  getTvHomeShelfPriority,
  listContinueWatching,
  listRecentlyAdded,
} from "../services/home-rows.js";
import { playbackPresenceTracker } from "../services/playback-presence.js";
import { applyCastCorsHeaders } from "../utils/http-security.js";
import {
  ProfileService,
  getProfileWatchedAt,
  profileVisibilitySql,
  setProfileWatched,
} from "../services/profiles.js";
import { profileRoutes } from "./profiles.js";
import { listLibrariesWithCounts, getLibraryItemCounts } from "../services/library-stats.js";
import { loadTvSeasonsWithEpisodes } from "../services/media-detail.js";
import { TILE_COLUMNS } from "../services/media-list.js";
import { searchCatalog } from "../services/catalog-search.js";
import {
  revalidateCatalog,
  revalidateMediaPage,
  revalidateWatchProgress,
} from "../services/page-revalidate.js";
import { checkFfmpegAvailable } from "../utils/ffmpeg.js";
import { errorMessage, parsePagination } from "./util.js";
import { getCurrentVersion } from "../services/updates.js";
import { resolveProfileAvatarFile } from "../services/profile-avatars.js";
import {
  libraries,
  mediaItems,
  movieFiles,
  watchProgress,
  subtitles,
  libraryDecks,
} from "../db/schema.js";

/** Coalesce nearby saves and expire only reads that show playback progress. */
let watchProgressRevalidateTimer: NodeJS.Timeout | null = null;
function scheduleWatchProgressRevalidation(): void {
  if (watchProgressRevalidateTimer) return;
  watchProgressRevalidateTimer = setTimeout(() => {
    watchProgressRevalidateTimer = null;
    void revalidateWatchProgress();
  }, 250);
  watchProgressRevalidateTimer.unref?.();
}

function parseGenreSet(genres: string | null | undefined): Set<string> {
  if (!genres?.trim()) return new Set();
  return new Set(
    genres
      .split(",")
      .map((genre) => genre.trim().toLowerCase())
      .filter(Boolean),
  );
}

function genreOverlapScore(
  left: string | null | undefined,
  right: string | null | undefined,
): number {
  const leftGenres = parseGenreSet(left);
  const rightGenres = parseGenreSet(right);
  if (!leftGenres.size || !rightGenres.size) return 0;

  let overlap = 0;
  for (const genre of leftGenres) {
    if (rightGenres.has(genre)) overlap++;
  }
  return overlap;
}

export async function apiRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  config: AppConfig,
  scanner: ScannerService,
  metadata: MetadataService,
  themes: ThemeService,
  fanart: FanartArtworkService,
  pendingDownloads?: PendingDownloadsService,
) {
  const profiles = new ProfileService(db, config.data_dir);
  await profileRoutes(app, db, config);

  const logoFor = async (item: { id: number; type: "movie" | "tv"; tmdbId: number | null }) => {
    const cached = await fanart.cachedLogo(item);
    return {
      logoPath: cached ? `/api/media/${item.id}/logo` : null,
      logoDataUrl: cached?.dataUrl ?? null,
    };
  };

  // Always public — used by start-prod / Docker healthchecks without a session.
  app.get("/api/health", { logLevel: "warn" }, async () => ({
    ok: true,
    version: getCurrentVersion(),
    releaseId: process.env.MEDIA_RELEASE_ID || null,
  }));

  app.get("/api/status", async (request) => {
    const profile = await profiles.current(request);
    const [ffmpegAvailable, libraryStats, pendingDownloadItems] = await Promise.all([
      checkFfmpegAvailable(),
      listLibrariesWithCounts(db, profile),
      pendingDownloads ? pendingDownloads.list() : Promise.resolve([]),
    ]);

    const activeScans = scanner.getActiveScans();

    return {
      ffmpegAvailable,
      tmdbConfigured: metadata.isConfigured(),
      libraries: libraryStats,
      activeScan: activeScans[0] ?? null,
      activeScans,
      // Pending titles have no maturity rating yet, so only adult profiles see them.
      pendingDownloads: profile.isChild
        ? []
        : assignPendingDownloadLibraries(pendingDownloadItems, libraryStats),
    };
  });

  app.get<{ Querystring: { page?: string; limit?: string; type?: string } }>(
    "/api/favorites",
    async (request) => {
      const profile = await profiles.current(request);
      const { page, limit } = parsePagination(request.query);
      const type =
        request.query.type === "movie" || request.query.type === "tv"
          ? request.query.type
          : undefined;

      return listFavorites(db, { page, limit, type, profile });
    },
  );

  app.post<{ Body: { mediaItemId?: number } }>("/api/favorites", async (request, reply) => {
    const mediaItemId = request.body?.mediaItemId;
    if (!mediaItemId || !Number.isFinite(mediaItemId)) {
      return reply.status(400).send({ error: "mediaItemId is required" });
    }
    const profile = await profiles.current(request);
    if (!(await profiles.canAccessMedia(profile, mediaItemId))) {
      return reply.status(404).send({ error: "Not found" });
    }

    try {
      await addFavorite(db, profile.id, mediaItemId);
      void revalidateCatalog();
      return { success: true };
    } catch (err) {
      const message = errorMessage(err, "Failed to add favorite");
      if (message === "Media item not found") {
        return reply.status(404).send({ error: message });
      }
      throw err;
    }
  });

  app.delete<{ Params: { mediaItemId: string } }>(
    "/api/favorites/:mediaItemId",
    async (request) => {
      const profile = await profiles.current(request);
      const mediaItemId = parseInt(request.params.mediaItemId, 10);
      await removeFavorite(db, profile.id, mediaItemId);
      void revalidateCatalog();
      return { success: true };
    },
  );

  app.get("/api/decks", async (request) => {
    const profile = await profiles.current(request);
    return listDecksWithCounts(db, profile);
  });

  app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
    "/api/decks/:id/items",
    async (request, reply) => {
      const profile = await profiles.current(request);
      const deckId = parseInt(request.params.id, 10);
      const { page, limit } = parsePagination(request.query);

      const deck = await db.query.libraryDecks.findFirst({
        where: eq(libraryDecks.id, deckId),
      });
      if (!deck) return reply.status(404).send({ error: "Deck not found" });

      const paths = parseDeckPaths(deck.paths);
      return getDeckItems(db, paths, page, limit, profile);
    },
  );

  app.get<{ Params: { id: string } }>("/api/decks/:id", async (request, reply) => {
    const deckId = parseInt(request.params.id, 10);
    const deck = await db.query.libraryDecks.findFirst({
      where: eq(libraryDecks.id, deckId),
    });
    if (!deck) return reply.status(404).send({ error: "Deck not found" });

    const profile = await profiles.current(request);
    const paths = parseDeckPaths(deck.paths);
    const allLibraries = await db.query.libraries.findMany();
    const itemCount = await countDeckItems(db, paths, profile);

    return {
      id: deck.id,
      name: deck.name,
      paths: profile.isChild ? [] : paths,
      sortOrder: deck.sortOrder,
      itemCount,
      types: inferDeckTypes(paths, allLibraries),
      createdAt: deck.createdAt.toISOString(),
    };
  });

  app.get("/api/libraries", async (request) => {
    const profile = await profiles.current(request);
    const [allLibraries, counts] = await Promise.all([
      db.query.libraries.findMany(),
      getLibraryItemCounts(db, profile),
    ]);
    return allLibraries.map((lib) => ({
      ...lib,
      path: profile.isChild ? "" : lib.path,
      itemCount: counts.get(lib.id) ?? 0,
      lastScannedAt: lib.lastScannedAt?.toISOString() ?? null,
    }));
  });

  app.get<{ Params: { id: string }; Querystring: { page?: string; limit?: string } }>(
    "/api/libraries/:id/items",
    async (request) => {
      const profile = await profiles.current(request);
      const visibility = profileVisibilitySql(profile);
      const libraryId = parseInt(request.params.id, 10);
      const { page, limit } = parsePagination(request.query);
      const offset = (page - 1) * limit;

      const libraryFilter = visibility
        ? and(eq(mediaItems.libraryId, libraryId), visibility)
        : eq(mediaItems.libraryId, libraryId);
      const [items, total] = await Promise.all([
        db.query.mediaItems.findMany({
          columns: TILE_COLUMNS,
          where: libraryFilter,
          orderBy: [desc(mediaItems.updatedAt)],
          limit,
          offset,
        }),
        db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(libraryFilter),
      ]);

      return {
        items,
        page,
        limit,
        total: total[0]?.count ?? 0,
        totalPages: Math.ceil((total[0]?.count ?? 0) / limit),
      };
    },
  );

  app.get("/api/media/ids", async (request) => {
    const profile = await profiles.current(request);
    const rows = await db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(profileVisibilitySql(profile))
      .orderBy(desc(mediaItems.updatedAt));
    return { ids: rows.map((row) => row.id) };
  });

  app.get<{ Params: { id: string } }>("/api/media/:id/theme", async (request, reply) => {
    const id = parseInt(request.params.id, 10);
    const item = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, id),
    });

    if (!item) {
      return reply.status(404).send({ error: "Not found" });
    }
    const profile = await profiles.current(request);
    if (!(await profiles.isMediaVisible(profile, item))) {
      return reply.status(404).send({ error: "Not found" });
    }

    reply.header("Cache-Control", "private, no-store");
    if (item.themePath) {
      try {
        const file = await fs.promises.open(item.themePath, "r");
        return reply.type(themes.mimeTypeForPath(item.themePath)).send(file.createReadStream());
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }

    // Theme music is optional. A cached detail page might still point here
    // after a theme is removed; let background discovery run without a 404.
    if (themes.shouldAttemptSync(item)) {
      void themes.syncForMediaItem(item);
    }
    return reply.header("Cache-Control", "no-store").status(204).send();
  });

  app.get<{ Params: { id: string } }>("/api/media/:id/logo", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const id = Number(request.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return reply.status(400).send({ error: "Invalid media id" });
    }
    const item = await db.query.mediaItems.findFirst({
      columns: { id: true, type: true, tmdbId: true, contentRating: true },
      where: eq(mediaItems.id, id),
    });
    if (!item) return reply.status(404).send({ error: "Not found" });
    const profile = await profiles.current(request);
    if (!(await profiles.isMediaVisible(profile, item))) {
      return reply.status(404).send({ error: "Not found" });
    }

    const image = await fanart.readCachedLogo(item);
    return image ? reply.type("image/png").send(image) : reply.status(204).send();
  });

  app.patch<{
    Params: { id: string };
    Body: { watched?: boolean };
  }>("/api/media/:id/watched", async (request, reply) => {
    const mediaId = parseInt(request.params.id, 10);
    if (!Number.isFinite(mediaId)) {
      return reply.status(400).send({ error: "Invalid media id" });
    }

    const watched = request.body?.watched === true;
    const item = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, mediaId),
    });
    if (!item) return reply.status(404).send({ error: "Not found" });
    const profile = await profiles.current(request);
    if (!(await profiles.isMediaVisible(profile, item))) {
      return reply.status(404).send({ error: "Not found" });
    }

    const watchedAt = await setProfileWatched(db, profile.id, mediaId, watched);

    // Refresh this title's RSC page and the catalog (continue-watching/watched
    // state feeds the home rows).
    void revalidateMediaPage(mediaId);

    return { success: true, watched, watchedAt: watchedAt?.toISOString() ?? null };
  });

  app.get<{ Params: { id: string }; Querystring: { slim?: string } }>(
    "/api/media/:id",
    async (request, reply) => {
    const id = parseInt(request.params.id, 10);
    const slim = request.query.slim === "1" || request.query.slim === "true";
    reply.header("Cache-Control", "private, no-store");
    const item = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, id),
    });

    if (!item) return reply.status(404).send({ error: "Not found" });
    const profile = await profiles.current(request);
    if (!(await profiles.isMediaVisible(profile, item))) {
      return reply.status(404).send({ error: "Not found" });
    }

    const [logo, fanartBackdropPath, profileWatchedAt] = await Promise.all([
      logoFor(item),
      fanart.playbackBackdropPath(item),
      getProfileWatchedAt(db, profile.id, id),
    ]);
    const hasThemeMusic = themes.hasThemeMusic(item);
    if (!hasThemeMusic && themes.shouldAttemptSync(item)) {
      void themes.syncForMediaItem(item);
    }
    const favoritePromise = isFavorite(db, profile.id, id);

    if (item.type === "movie") {
      const files = await db.query.movieFiles.findMany({
        where: eq(movieFiles.mediaItemId, id),
      });
      const fileId = files[0]?.id;
      const [subs, progress, favorite] = await Promise.all([
        fileId
          ? db.query.subtitles.findMany({
              where: eq(subtitles.movieFileId, fileId),
            })
          : Promise.resolve([]),
        fileId
          ? db.query.watchProgress.findFirst({
              where: and(
                eq(watchProgress.profileId, profile.id),
                eq(watchProgress.itemType, "movie"),
                eq(watchProgress.itemId, fileId),
              ),
            })
          : Promise.resolve(undefined),
        favoritePromise,
      ]);

      return {
        ...item,
        profileId: profile.id,
        watchedAt: profileWatchedAt?.toISOString() ?? null,
        files,
        subtitles: subs,
        watchProgress: progress ?? null,
        isFavorite: favorite,
        hasThemeMusic,
        ...logo,
        fanartBackdropPath,
      };
    }

    const [seasonsWithEpisodes, favorite] = await Promise.all([
      loadTvSeasonsWithEpisodes(db, id, { slim, profileId: profile.id }),
      favoritePromise,
    ]);

    return {
      ...item,
      profileId: profile.id,
      watchedAt: profileWatchedAt?.toISOString() ?? null,
      seasons: seasonsWithEpisodes,
      isFavorite: favorite,
      hasThemeMusic,
      ...logo,
      fanartBackdropPath,
    };
    },
  );

  app.get<{ Params: { id: string } }>("/api/media/:id/related", async (request, reply) => {
    const id = parseInt(request.params.id, 10);
    const item = await db.query.mediaItems.findFirst({
      columns: { id: true, libraryId: true, type: true, genres: true },
      where: eq(mediaItems.id, id),
    });

    if (!item) {
      return reply.status(404).send({ error: "Not found" });
    }

    const profile = await profiles.current(request);
    if (!(await profiles.isMediaVisible(profile, item))) {
      return reply.status(404).send({ error: "Not found" });
    }
    const visibility = profileVisibilitySql(profile);
    // Fetch genres/rating only to score/sort; they are not sent to the client.
    const candidates = await db.query.mediaItems.findMany({
      columns: { ...TILE_COLUMNS, genres: true, rating: true },
      where: and(
        eq(mediaItems.libraryId, item.libraryId),
        eq(mediaItems.type, item.type),
        ne(mediaItems.id, id),
        visibility,
      ),
      orderBy: [desc(mediaItems.rating)],
      limit: 80,
    });

    const items = candidates
      .map((candidate) => ({
        candidate,
        score: genreOverlapScore(item.genres, candidate.genres),
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.candidate.rating ?? 0) - (a.candidate.rating ?? 0);
      })
      .slice(0, 12)
      // Drop the scoring-only fields from the response — tiles don't use them.
      .map(({ candidate: { genres: _g, rating: _r, ...tile } }) => tile);

    return { items };
  });

  app.get<{ Querystring: { q?: string; mode?: string } }>("/api/search", async (request) => {
    const profile = await profiles.current(request);
    const { q, mode } = request.query;
    return {
      results: await searchCatalog(
        db,
        q ?? "",
        mode === "tv" ? mode : undefined,
        profile,
      ),
    };
  });

  app.get<{ Querystring: { page?: string; limit?: string } }>(
    "/api/continue-watching",
    async (request) => {
      const profile = await profiles.current(request);
      const { page, limit } = parsePagination(request.query);
      // Only walk enough progress rows to fill the requested page, instead of
      // materializing every watch-progress row to compute an exact total.
      return listContinueWatching(db, { page, limit, exactTotal: false, profile });
    },
  );

  app.get<{ Querystring: { page?: string; limit?: string } }>(
    "/api/recent",
    async (request) => {
      const profile = await profiles.current(request);
      const { page, limit } = parsePagination(request.query);
      return listRecentlyAdded(db, { page, limit, profile });
    },
  );

  app.get("/api/home", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const profile = await profiles.current(request);
    const [
      { items: continueItems },
      { items: recent },
      librariesWithCounts,
      decks,
      favoritesList,
    ] = await Promise.all([
      listContinueWatching(db, { page: 1, limit: 12, exactTotal: false, profile }),
      listRecentlyAdded(db, { page: 1, limit: 12, includeTotal: false, profile }),
      listLibrariesWithCounts(db, profile),
      listDecksWithCounts(db, profile),
      listRecentFavorites(db, 12, profile),
    ]);
    const latestContinue = continueItems[0] ?? null;
    const recentPlay = latestContinue
      ? {
          type: latestContinue.itemType,
          fileId: latestContinue.itemId,
          mediaId: latestContinue.mediaId,
        }
      : null;
    const nextEpisodeSpotlight = latestContinue?.itemType === "episode" &&
      !canResumePlayback(latestContinue.positionMs, latestContinue.durationMs);
    const spotlightMediaId = latestContinue?.mediaId ?? recent[0]?.id ?? favoritesList[0]?.id ?? null;
    const spotlightItem = fanart.configured && spotlightMediaId
      ? await db.query.mediaItems.findFirst({
          columns: { id: true, type: true, tmdbId: true },
          where: eq(mediaItems.id, spotlightMediaId),
        })
      : null;
    const logo = spotlightItem ? await fanart.cachedLogo(spotlightItem, { prepareInline: true }) : null;
    const spotlightLogoPath = logo && spotlightItem ? `/api/media/${spotlightItem.id}/logo` : null;
    const spotlightLogoDataUrl = logo?.dataUrl ?? null;
    const spotlightLogoSize = logo?.inlineSize ?? null;

    return {
      profileId: profile.id,
      continueWatching: continueItems,
      recentlyAdded: recent,
      favorites: favoritesList,
      libraries: librariesWithCounts,
      decks,
      tmdbConfigured: metadata.isConfigured(),
      recentPlay,
      spotlightLogoPath,
      spotlightLogoDataUrl,
      spotlightLogoSize,
      // Kept for older web clients during rolling updates.
      nextEpisodeLogoPath: nextEpisodeSpotlight ? spotlightLogoPath : null,
      nextEpisodeLogoDataUrl: nextEpisodeSpotlight ? spotlightLogoDataUrl : null,
      nextEpisodeLogoSize: nextEpisodeSpotlight ? spotlightLogoSize : null,
      tvShelfPriority: getTvHomeShelfPriority(db, profile),
    };
  });

  app.post<{ Params: { id: string } }>(
    "/api/libraries/:id/scan",
    async (request, reply) => {
      const libraryId = parseInt(request.params.id, 10);
      const lib = await db.query.libraries.findFirst({
        where: eq(libraries.id, libraryId),
      });
      if (!lib) {
        return reply.status(404).send({ error: "Library not found" });
      }
      scanner.scheduleScan(libraryId, { reconcileEmpty: true });
      return { success: true, message: "Scan started" };
    },
  );

  app.get<{
    Querystring: {
      q?: string;
      year?: string;
      type?: "movie" | "tv";
    };
  }>("/api/metadata/search", async (request, reply) => {
    if (!metadata.isConfigured()) {
      return reply.status(400).send({
        error: "TMDB API key is not configured — add one in Settings",
      });
    }

    const q = request.query.q?.trim() ?? "";
    if (!q) {
      return reply.status(400).send({ error: "q is required" });
    }

    const type = request.query.type === "tv" ? "tv" : "movie";
    const yearRaw = request.query.year?.trim();
    const year = yearRaw ? parseInt(yearRaw, 10) : undefined;

    const results = await metadata.searchCandidates({
      query: q,
      year: year && Number.isFinite(year) ? year : undefined,
      type,
    });

    return { results };
  });

  app.post<{
    Params: { id: string };
    Body: { tmdbId?: number };
  }>("/api/media/:id/match", async (request, reply) => {
    if (!metadata.isConfigured()) {
      return reply.status(400).send({
        error: "TMDB API key is not configured — add one in Settings",
      });
    }

    const mediaId = parseInt(request.params.id, 10);
    const tmdbId = request.body?.tmdbId;
    if (!Number.isFinite(mediaId) || !tmdbId || !Number.isFinite(tmdbId)) {
      return reply.status(400).send({ error: "media id and tmdbId are required" });
    }

    const item = await db.query.mediaItems.findFirst({
      where: eq(mediaItems.id, mediaId),
    });
    if (!item) {
      return reply.status(404).send({ error: "Not found" });
    }

    try {
      const updated = await scanner.applyManualMatch(mediaId, tmdbId);
      if (!updated) {
        return reply.status(404).send({ error: "TMDB listing not found" });
      }
      return { success: true, item: updated };
    } catch (err) {
      return reply.status(400).send({
        error: errorMessage(err, "Could not apply metadata match"),
      });
    }
  });

  app.post<{
    Body: {
      itemType: "movie" | "episode";
      itemId: number;
      positionMs: number;
      durationMs?: number;
    };
  }>("/api/watch-progress", async (request, reply) => {
    const { itemType, itemId, positionMs, durationMs } = request.body ?? {};
    if (
      (itemType !== "movie" && itemType !== "episode") ||
      typeof itemId !== "number" ||
      !Number.isSafeInteger(itemId) ||
      itemId <= 0 ||
      typeof positionMs !== "number" ||
      !Number.isFinite(positionMs) ||
      positionMs < 0 ||
      positionMs > 7 * 24 * 60 * 60 * 1000 ||
      (durationMs !== undefined &&
        (typeof durationMs !== "number" ||
          !Number.isFinite(durationMs) ||
          durationMs <= 0 ||
          durationMs > 7 * 24 * 60 * 60 * 1000))
    ) {
      return reply.status(400).send({ error: "Invalid watch progress" });
    }
    const profile = await profiles.current(request);
    if (!(await profiles.canAccessFile(profile, itemId, itemType))) {
      return reply.status(404).send({ error: "Not found" });
    }

    const existing = await db.query.watchProgress.findFirst({
      where: and(
        eq(watchProgress.profileId, profile.id),
        eq(watchProgress.itemType, itemType),
        eq(watchProgress.itemId, itemId),
      ),
    });

    if (existing) {
      await db
        .update(watchProgress)
        .set({ positionMs, durationMs, updatedAt: new Date() })
        .where(eq(watchProgress.id, existing.id));
      scheduleWatchProgressRevalidation();
      return { success: true, id: existing.id };
    }

    const [row] = await db
      .insert(watchProgress)
      .values({ profileId: profile.id, itemType, itemId, positionMs, durationMs })
      .returning();

    scheduleWatchProgressRevalidation();
    return { success: true, id: row.id };
  });

  app.put<{
    Params: { sessionId: string };
    Body: {
      itemType?: unknown;
      itemId?: unknown;
      state?: unknown;
    };
  }>("/api/playback-presence/:sessionId", async (request, reply) => {
    const { sessionId } = request.params;
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(sessionId)) {
      return reply.status(400).send({ error: "Invalid playback session id" });
    }
    const itemType = request.body?.itemType;
    if (itemType !== "movie" && itemType !== "episode") {
      return reply.status(400).send({ error: "itemType must be movie or episode" });
    }
    const itemId = request.body?.itemId;
    if (
      typeof itemId !== "number" ||
      !Number.isSafeInteger(itemId) ||
      itemId <= 0
    ) {
      return reply.status(400).send({ error: "itemId must be a positive integer" });
    }
    const state = request.body?.state;
    if (state !== "playing" && state !== "paused") {
      return reply.status(400).send({ error: "state must be playing or paused" });
    }

    const profile = await profiles.current(request);
    if (!(await profiles.canAccessFile(profile, itemId, itemType))) {
      return reply.status(404).send({ error: "Not found" });
    }

    const session = playbackPresenceTracker.heartbeat({
      sessionId,
      profileId: profile.id,
      itemType,
      itemId,
      state,
    });
    if (!session) {
      return reply.status(409).send({ error: "Playback session was closed or belongs to another viewer" });
    }
    return { success: true };
  });

  app.delete<{ Params: { sessionId: string } }>(
    "/api/playback-presence/:sessionId",
    async (request, reply) => {
      const { sessionId } = request.params;
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(sessionId)) {
        return reply.status(400).send({ error: "Invalid playback session id" });
      }
      const profile = await profiles.current(request);
      const closed = playbackPresenceTracker.close(sessionId, profile.id);
      return { success: true, closed };
    },
  );

  app.get<{ Params: { filename: string }; Querystring: { hd?: string } }>(
    "/api/images/:filename",
    async (request, reply) => {
      let { filename } = request.params;
      if (!isSafeImageFilename(filename)) {
        return reply.status(400).send({ error: "Invalid image" });
      }
      const preferOriginal = request.query.hd === "original";
      if (request.query.hd === "1" || preferOriginal) {
        filename = await metadata.resolveHdImageFilename(filename, preferOriginal);
        if (!isSafeImageFilename(filename)) {
          return reply.status(400).send({ error: "Invalid image" });
        }
      }
      const imagePath = resolveProfileAvatarFile(config.data_dir, filename) ??
        path.join(config.data_dir, "cache", "images", filename);

      if (!fs.existsSync(imagePath)) {
        return reply.status(404).send({ error: "Image not found" });
      }

      const ext = path.extname(filename);
      applyCastCorsHeaders(reply);
      reply.header("Content-Type", mimeLookup(ext) || "image/jpeg");
      // Retry an unavailable original on later visits instead of caching its fallback for a day.
      const temporaryFallback = preferOriginal && !filename.startsWith("original_") &&
        /^(w\d+)_/.test(request.params.filename);
      reply.header("Cache-Control", temporaryFallback ? "public, max-age=300" : "public, max-age=86400");
      return reply.send(fs.createReadStream(imagePath));
    },
  );
}

function isSafeImageFilename(filename: string): boolean {
  return (
    filename.length > 0 &&
    filename.length <= 255 &&
    filename === path.basename(filename) &&
    filename !== "." &&
    filename !== ".." &&
    !filename.includes("\0") &&
    /\.(?:jpe?g|png|webp)$/i.test(filename)
  );
}

function mimeLookup(ext: string): string | false {
  const map: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  return map[ext.toLowerCase()] ?? false;
}
