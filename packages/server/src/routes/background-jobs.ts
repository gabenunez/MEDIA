import type { FastifyInstance } from "fastify";
import type { BackgroundJobsSnapshot } from "@media-app/shared";
import type { PlaybackMarkerDetector } from "../services/playback-marker-detector.js";
import type { ThumbnailBackfill } from "../services/thumbnail-backfill.js";

export async function backgroundJobRoutes(
  app: FastifyInstance,
  markerDetector: PlaybackMarkerDetector,
  thumbnailBackfill: ThumbnailBackfill,
) {
  app.get("/api/background-jobs", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    const [playbackMarkers, timelinePreviews] = await Promise.all([
      markerDetector.getProgress(),
      thumbnailBackfill.getProgress(),
    ]);
    return { playbackMarkers, timelinePreviews } satisfies BackgroundJobsSnapshot;
  });
}
