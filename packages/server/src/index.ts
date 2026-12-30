import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import compress from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import { getDbPath, getWebOutPath, ConfigManager } from "./config.js";
import { runMigrations } from "./db/index.js";
import { MetadataService } from "./services/metadata.js";
import { SubtitleService } from "./services/subtitles.js";
import { ThemeService } from "./services/themes.js";
import { FanartArtworkService } from "./services/fanart-artwork.js";
import { ScannerService } from "./services/scanner.js";
import { PendingDownloadsService } from "./services/pending-downloads.js";
import { AliasService } from "./services/aliases.js";
import { DownloadAutoImportService } from "./services/download-auto-import.js";
import { ThumbnailBackfill } from "./services/thumbnail-backfill.js";
import { PlaybackMarkerDetector } from "./services/playback-marker-detector.js";
import { IntroDbClient } from "./services/introdb.js";
import { apiRoutes } from "./routes/api.js";
import { streamRoutes, subtitleRoutes } from "./routes/stream.js";
import { subtitleSearchRoutes } from "./routes/subtitles-search.js";
import { settingsRoutes } from "./routes/settings.js";
import { castRoutes } from "./routes/cast.js";
import { AuthService, isCastMediaPath, isInternalMediaApiRequest, isPublicPath } from "./services/auth.js";
import { authRoutes } from "./routes/auth.js";
import { updateRoutes } from "./routes/updates.js";
import { backgroundJobRoutes } from "./routes/background-jobs.js";
import { watchPartyRoutes } from "./routes/watch-parties.js";
import { resolveLegacyRouteRedirect, resolveSpaIndexFile } from "@media-app/shared";
import {
  pruneStaleTranscodeCache,
  killOrphanFfmpegInCache,
  stopAllHlsSessions,
} from "./utils/ffmpeg.js";
import { TRUSTED_PROXIES, listenHost } from "./utils/network.js";
import {
  applyCastCorsHeaders,
  applySecurityHeaders,
  isCrossSiteWrite,
  redactSensitiveUrl,
} from "./utils/http-security.js";
import { getHardwareAcceleration } from "./utils/hardware-acceleration.js";
import { ProfileService } from "./services/profiles.js";
import { isSlotActive } from "./services/runtime-activity.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  process.on("unhandledRejection", (reason) => {
    console.error(
      "Unhandled rejection — keeping MEDIA! running:",
      reason instanceof Error ? (reason.stack ?? reason.message) : reason,
    );
  });

  const configManager = new ConfigManager();
  const config = configManager.get();
  const dbPath = getDbPath(config);
  const migrationsFolder = path.resolve(__dirname, "../drizzle");

  const { db } = runMigrations(dbPath, migrationsFolder);

  const metadata = new MetadataService(configManager);
  const subtitles = new SubtitleService(db, config);
  const themes = new ThemeService(db, configManager, metadata);
  const fanart = new FanartArtworkService(config, metadata);
  const auth = new AuthService(configManager, db);
  const profiles = new ProfileService(db);

  const app = Fastify({
    trustProxy: TRUSTED_PROXIES,
    logger: {
      serializers: {
        req(request) {
          return {
            method: request.method,
            url: redactSensitiveUrl(request.url),
            host: request.headers.host,
            remoteAddress: request.socket?.remoteAddress,
            remotePort: request.socket?.remotePort,
          };
        },
      },
    },
  });
  let markerDetector!: PlaybackMarkerDetector;
  const thumbnailBackfill = new ThumbnailBackfill(db, config.transcoding.cache_dir, {
    onError: (err) => app.log.error(err, "Thumbnail backfill failed"),
    // Let requested marker work run between thumbnail jobs instead of waiting
    // for a large thumbnail backlog to drain completely.
    isOtherBackgroundWorkBusy: () => markerDetector?.isBusy() ?? false,
  });
  markerDetector = new PlaybackMarkerDetector(db, {
    onError: (err) => app.log.error(err, "Playback marker detection failed"),
    isOtherBackgroundWorkBusy: () => thumbnailBackfill.isBusy(),
    introDb: new IntroDbClient(),
  });
  const scanner = new ScannerService(db, configManager, metadata, subtitles, themes, fanart,
    () => thumbnailBackfill.refreshLibraryQueue());
  const pendingDownloads = new PendingDownloadsService(configManager, { metadata });
  const aliases = new AliasService(configManager, scanner, async () => {
    const rows = await db.query.libraries.findMany();
    return rows.map((library) => ({
      id: library.id,
      name: library.name,
      type: library.type,
      path: library.path,
    }));
  });
  const downloadAutoImport = new DownloadAutoImportService(aliases, {
    onImported: (result) => {
      app.log.info(
        {
          created: result.created,
          failed: result.failed.length,
          libraries: result.scannedLibraries,
        },
        "Automatically linked finished downloads",
      );
    },
    onError: (err) => app.log.error(err, "Automatic download import sweep failed"),
  });

  // Compress catalog/API JSON over the LAN — payloads like /api/home and
  // /api/recent shrink ~65-70%. Only text-ish content types are compressed, so
  // video/HLS/image streams (video/mp4, video/mp2t, image/*, octet-stream) are
  // left untouched and range requests keep working. Skip tiny bodies.
  await app.register(compress, {
    global: true,
    threshold: 1024,
    encodings: ["br", "gzip", "deflate"],
  });

  app.addHook("onRequest", async (request, reply) => {
    const pathname = request.url.split("?")[0] ?? request.url;
    applySecurityHeaders(reply, request.protocol === "https");

    if (request.method === "OPTIONS") {
      // Only media endpoints need cross-origin access for Cast/AirPlay.
      if (isCastMediaPath(pathname) || pathname.startsWith("/api/images/")) {
        applyCastCorsHeaders(reply);
        return reply.status(204).send();
      }
      return reply.status(405).send({ error: "Method not allowed" });
    }

    if (isCrossSiteWrite(request)) {
      return reply.status(403).send({ error: "Cross-site request blocked" });
    }

    const passwordRequired = auth.isPasswordRequired();

    if (!passwordRequired || isPublicPath(pathname, passwordRequired)) {
      return;
    }

    // Next.js SSR/ISR uses x-media-internal — allow only that token, not all localhost.
    if (isInternalMediaApiRequest(pathname, request.headers)) {
      return;
    }

    if (passwordRequired && isCastMediaPath(pathname)) {
      const castToken = new URL(
        request.url,
        `http://${request.headers.host ?? "localhost"}`,
      ).searchParams.get("castToken");
      if (castToken && auth.verifyCastToken(castToken, request.url)) {
        return;
      }
    }

    if (!auth.isAuthenticated(request)) {
      if (pathname.startsWith("/api/")) {
        return reply.status(401).send({ error: "Authentication required" });
      }
    }
  });

  const isChildBlockedApiPath = (pathname: string, method: string): boolean => {
    if (pathname === "/api/updates/apply" || pathname === "/api/updates/progress") return true;
    if (pathname === "/api/background-jobs") return true;
    if (pathname.startsWith("/api/settings")) return true;
    if (pathname.startsWith("/api/metadata/")) return true;
    if (/^\/api\/profiles\/\d+\/switch$/.test(pathname)) return false;
    if (/^\/api\/profiles(?:\/\d+)?(?:\/|$)/.test(pathname) && method !== "GET") return true;
    if (/^\/api\/profiles\/\d+\/exclusions/.test(pathname)) return true;
    if (/^\/api\/media\/\d+\/match$/.test(pathname) && method === "POST") return true;
    if (/^\/api\/libraries(?:\/|$)/.test(pathname) && method !== "GET") return true;
    if (/^\/api\/decks(?:\/|$)/.test(pathname) && method !== "GET") return true;
    return false;
  };

  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "OPTIONS") return;
    const pathname = request.url.split("?")[0] ?? request.url;
    if (!isChildBlockedApiPath(pathname, request.method)) return;
    const current = await profiles.current(request);
    if (current.isChild) {
      return reply.status(403).send({ error: "Adult profile required" });
    }
  });

  // Redirect legacy query-param URLs to path-based routes (bookmarks, TV cast).
  app.addHook("onRequest", async (request, reply) => {
    const url = new URL(request.url, "http://localhost");
    const redirect = resolveLegacyRouteRedirect(url.pathname, url.search);
    if (redirect) {
      return reply.redirect(redirect);
    }
  });

  await authRoutes(app, auth, configManager);
  const hasWatchParty = await watchPartyRoutes(app, db);
  await apiRoutes(app, db, config, scanner, metadata, themes, fanart, pendingDownloads);
  await settingsRoutes(app, db, configManager, scanner, metadata, themes, aliases);
  await updateRoutes(app, configManager);
  await backgroundJobRoutes(app, markerDetector, thumbnailBackfill);
  await castRoutes(app, db, config, auth);
  await streamRoutes(app, db, config, thumbnailBackfill, fanart, auth, markerDetector, hasWatchParty);
  await subtitleSearchRoutes(app, db, configManager, subtitles);
  await subtitleRoutes(app, db, subtitles, auth);

  const apiOnly = process.env.MEDIA_API_ONLY === "1";
  const webOut = getWebOutPath();
  if (!apiOnly && webOut && fs.existsSync(webOut)) {
    await app.register(fastifyStatic, {
      root: webOut,
      prefix: "/",
      redirect: false,
      // @fastify/static 10+ passes the Fastify reply (not the raw response).
      setHeaders: (reply, filePath) => {
        if (filePath.includes(`${path.sep}_next${path.sep}static${path.sep}`)) {
          reply.header("Cache-Control", "public, max-age=31536000, immutable");
          return;
        }
        if (filePath.endsWith(`${path.sep}sw.js`)) {
          reply.header("Cache-Control", "no-cache, no-store, must-revalidate");
          return;
        }
        if (filePath.endsWith(`${path.sep}index.html`)) {
          reply.header("Cache-Control", "no-cache");
        }
      },
    });

    app.setNotFoundHandler((request, reply) => {
      const pathname = request.url.split("?")[0] ?? request.url;
      if (pathname.startsWith("/api/")) {
        return reply.status(404).send({ error: "Not found" });
      }

      const spaFile = resolveSpaIndexFile(pathname);
      if (spaFile) {
        return reply.sendFile(spaFile);
      }

      return reply.sendFile("index.html");
    });
  }

  const activeStateFile = process.env.MEDIA_ACTIVE_STATE_FILE || null;
  const activeSlot = process.env.MEDIA_SLOT || null;
  let backgroundStarted = false;
  let cacheCleanupTimer: NodeJS.Timeout | null = null;
  let activityTimer: NodeJS.Timeout | null = null;

  const startBackgroundWork = () => {
    if (process.env.MEDIA_PRERENDER_BUILD === "1" || backgroundStarted) return;
    backgroundStarted = true;
    thumbnailBackfill.start();
    markerDetector.start();
    downloadAutoImport.start();
    void getHardwareAcceleration(config.transcoding).then((report) => {
      app.log.info({ hardwareEncoding: report }, "Video encoding capabilities");
    }).catch((err) => {
      app.log.warn(err, "Hardware encoder detection failed; using CPU encoding");
    });
    scanner.initializeLibraries().catch((err) => {
      app.log.error(err, "Failed to initialize libraries");
    });

    const killed = killOrphanFfmpegInCache(config.transcoding.cache_dir);
    if (killed > 0) {
      app.log.info({ killed }, "Killed orphan FFmpeg transcode processes");
    }
    const removed = pruneStaleTranscodeCache(config.transcoding.cache_dir, 30 * 60 * 1000);
    if (removed > 0) {
      app.log.info({ removed }, "Pruned stale transcode cache directories");
    }
    cacheCleanupTimer = setInterval(() => {
      try {
        const count = pruneStaleTranscodeCache(config.transcoding.cache_dir, 60 * 60 * 1000);
        if (count > 0) {
          app.log.info({ removed: count }, "Pruned stale transcode cache directories");
        }
      } catch (err) {
        app.log.error(err, "Failed to prune stale transcode cache");
      }
    }, 60 * 60 * 1000);
    cacheCleanupTimer.unref();
  };

  const stopBackgroundWork = () => {
    if (!backgroundStarted) return;
    backgroundStarted = false;
    thumbnailBackfill.stop();
    markerDetector.stop();
    downloadAutoImport.stop();
    scanner.pauseBackgroundWork();
    if (cacheCleanupTimer) {
      clearInterval(cacheCleanupTimer);
      cacheCleanupTimer = null;
    }
  };

  const syncBackgroundActivity = () => {
    const active = isSlotActive({ stateFile: activeStateFile, slot: activeSlot });
    if (active) startBackgroundWork();
    else stopBackgroundWork();
  };

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down MEDIA! server");
    if (activityTimer) clearInterval(activityTimer);
    stopBackgroundWork();
    stopAllHlsSessions("Server shutting down", { preserveOutput: true });
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));

  const { port: configPort } = config.server;
  const port = apiOnly
    ? parseInt(process.env.MEDIA_INTERNAL_API_PORT ?? String(configPort + 1), 10)
    : configPort;
  const host = listenHost(config.server.host, apiOnly);
  await app.listen({ port, host });
  if (process.env.MEDIA_PRERENDER_BUILD !== "1") {
    syncBackgroundActivity();
    if (activeStateFile && activeSlot) {
      activityTimer = setInterval(syncBackgroundActivity, 1_000);
      activityTimer.unref();
    }
  }

  if (apiOnly) {
    console.log(`\n🎬 MEDIA! API running at http://${host}:${port}\n`);
  } else {
    console.log(`\n🎬 MEDIA! media server running at http://localhost:${port}\n`);
  }
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
