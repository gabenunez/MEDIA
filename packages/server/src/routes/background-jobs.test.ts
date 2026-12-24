import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import type { BackgroundJobsSnapshot } from "@media-app/shared";
import type { PlaybackMarkerDetector } from "../services/playback-marker-detector.js";
import type { ThumbnailBackfill } from "../services/thumbnail-backfill.js";
import { backgroundJobRoutes } from "./background-jobs.js";

describe("background jobs route", () => {
  it("returns live marker and preview progress without caching", async () => {
    const snapshot: BackgroundJobsSnapshot = {
      playbackMarkers: {
        status: "running",
        current: {
          job: "movie-credits",
          label: "Dune: Part Two (2024)",
          stage: "Analyzing audio",
        },
        introDbLookups: { completed: 6, total: 40 },
        movieCredits: { completed: 4, total: 10 },
        episodeCredits: { completed: 20, total: 30 },
        seasonIntros: { completed: 18, total: 30 },
      },
      timelinePreviews: {
        status: "complete",
        completed: 40,
        total: 40,
        current: null,
      },
    };
    const app = Fastify();
    const markerDetector = {
      getProgress: vi.fn().mockResolvedValue(snapshot.playbackMarkers),
    };
    const thumbnailBackfill = {
      getProgress: vi.fn().mockResolvedValue(snapshot.timelinePreviews),
    };
    await backgroundJobRoutes(
      app,
      markerDetector as unknown as PlaybackMarkerDetector,
      thumbnailBackfill as unknown as ThumbnailBackfill,
    );

    try {
      const response = await app.inject("/api/background-jobs");
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json()).toEqual(snapshot);
      expect(markerDetector.getProgress).toHaveBeenCalledTimes(1);
      expect(thumbnailBackfill.getProgress).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
});
