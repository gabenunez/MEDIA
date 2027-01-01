import type { FastifyInstance } from "fastify";
import type { ConfigManager } from "../config.js";
import type { DatabaseInstance } from "../db/index.js";
import { isOwnerProfile, ProfileService } from "../services/profiles.js";
import {
  checkForUpdates,
  dismissUpdateFailure,
  getUpdateProgress,
  isUpdateInProgress,
  prepareUpdateApply,
  triggerUpdate,
} from "../services/updates.js";
import { errorMessage } from "./util.js";

export async function updateRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  configManager: ConfigManager,
) {
  const profileService = new ProfileService(db, configManager.get().data_dir);

  async function requireOwner(
    request: Parameters<ProfileService["current"]>[0],
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ): Promise<boolean> {
    const actor = await profileService.current(request);
    if (isOwnerProfile(actor)) return true;
    reply.status(403).send({ error: "Only the server owner can manage server updates" });
    return false;
  }

  app.get("/api/updates/progress", async (request, reply) => {
    if (!(await requireOwner(request, reply))) return;
    reply.header("Cache-Control", "no-store");
    return {
      updateInProgress: isUpdateInProgress(),
      progress: getUpdateProgress(),
    };
  });

  app.post("/api/updates/dismiss", async (request, reply) => {
    if (!(await requireOwner(request, reply))) return;
    reply.header("Cache-Control", "no-store");
    return {
      success: true,
      dismissed: dismissUpdateFailure(),
    };
  });

  app.get<{ Querystring: { force?: string } }>("/api/updates/check", async (request, reply) => {
    if (!(await requireOwner(request, reply))) return;
    reply.header("Cache-Control", "no-store");
    const force = request.query.force === "1";
    return checkForUpdates(force, {
      includeBetaReleases: configManager.get().updates?.include_beta === true,
    });
  });

  app.post<{ Body: { releaseTag?: string } }>(
    "/api/updates/apply",
    async (request, reply) => {
      if (!(await requireOwner(request, reply))) return;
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
