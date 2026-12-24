import type { FastifyInstance } from "fastify";
import type { ConfigManager } from "../config.js";
import {
  checkForUpdates,
  dismissUpdateFailure,
  getUpdateProgress,
  isUpdateInProgress,
  prepareUpdateApply,
  triggerUpdate,
} from "../services/updates.js";
import { errorMessage } from "./util.js";

export async function updateRoutes(app: FastifyInstance, configManager: ConfigManager) {
  app.get("/api/updates/progress", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return {
      updateInProgress: isUpdateInProgress(),
      progress: getUpdateProgress(),
    };
  });

  app.post("/api/updates/dismiss", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return {
      success: true,
      dismissed: dismissUpdateFailure(),
    };
  });

  app.get<{ Querystring: { force?: string } }>("/api/updates/check", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const force = request.query.force === "1";
    return checkForUpdates(force, {
      includeBetaReleases: configManager.get().updates?.include_beta === true,
    });
  });

  app.post<{ Body: { releaseTag?: string } }>(
    "/api/updates/apply",
    async (request, reply) => {
      try {
        const { releaseTag, installDir } = await prepareUpdateApply(
          request.body?.releaseTag,
          configManager.get().updates?.include_beta === true,
        );
        triggerUpdate(releaseTag, installDir);

        return {
          success: true,
          message: "Update started. MEDIA! will stay online while the new release is built and promoted.",
          releaseTag,
        };
      } catch (err) {
        const message = errorMessage(err, "Failed to start update");
        const statusCode =
          message === "An update is already in progress"
            ? 409
            : message === "You are already on the latest release" ||
                message === "No release available to install" ||
                message === "Invalid release tag" ||
                message === "In-app updates are not supported on this install"
              ? 400
              : 400;

        return reply.status(statusCode).send({ error: message });
      }
    },
  );
}
