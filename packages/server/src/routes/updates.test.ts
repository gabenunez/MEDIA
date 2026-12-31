import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import type { ConfigManager } from "../config.js";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import { profiles } from "../db/schema.js";
import { updateRoutes } from "./updates.js";

const mocks = vi.hoisted(() => ({
  checkForUpdates: vi.fn(),
  dismissUpdateFailure: vi.fn(),
  getUpdateProgress: vi.fn(),
  isUpdateInProgress: vi.fn(),
  prepareUpdateApply: vi.fn(),
  triggerUpdate: vi.fn(),
}));

vi.mock("../services/updates.js", () => ({
  checkForUpdates: mocks.checkForUpdates,
  dismissUpdateFailure: mocks.dismissUpdateFailure,
  getUpdateProgress: mocks.getUpdateProgress,
  isUpdateInProgress: mocks.isUpdateInProgress,
  prepareUpdateApply: mocks.prepareUpdateApply,
  triggerUpdate: mocks.triggerUpdate,
}));

describe("server update route authorization", () => {
  let app: FastifyInstance;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-update-routes-"));
    const migrated = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = migrated.db;
    sqlite = migrated.sqlite;
    db.update(profiles).set({ isConfigured: true, name: "Owner" })
      .where(eq(profiles.id, 1)).run();
    db.insert(profiles).values({
      id: 2,
      name: "Child",
      avatarColor: "amber",
      isChild: true,
      movieRatingLimit: "PG",
      tvRatingLimit: "TV-PG",
    }).run();
    db.insert(profiles).values({
      id: 3,
      name: "Adult",
      avatarColor: "cyan",
      isChild: false,
    }).run();

    const config = {
      data_dir: dir,
      updates: { include_beta: false },
    } as AppConfig;
    const configManager = { get: () => config } as ConfigManager;
    app = Fastify();
    await updateRoutes(app, db, configManager);

    mocks.checkForUpdates.mockReset().mockResolvedValue({ latestVersion: "1.2.0" });
    mocks.dismissUpdateFailure.mockReset().mockReturnValue(true);
    mocks.getUpdateProgress.mockReset().mockReturnValue(null);
    mocks.isUpdateInProgress.mockReset().mockReturnValue(false);
    mocks.prepareUpdateApply.mockReset().mockResolvedValue({
      releaseTag: "v1.2.0",
      installDir: dir,
    });
    mocks.triggerUpdate.mockReset();
  });

  afterEach(async () => {
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ["a non-owner adult", 3],
    ["a kids profile", 2],
  ])("blocks %s from every server update endpoint", async (_label, profileId) => {
    const headers = { cookie: `media_profile=${profileId}` };
    const requests = [
      { method: "GET" as const, url: "/api/updates/check" },
      { method: "GET" as const, url: "/api/updates/progress" },
      { method: "POST" as const, url: "/api/updates/dismiss" },
      { method: "POST" as const, url: "/api/updates/apply", payload: { releaseTag: "v1.2.0" } },
    ];

    for (const request of requests) {
      const response = await app.inject({ ...request, headers });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: "Only the server owner can manage server updates",
      });
    }

    expect(mocks.checkForUpdates).not.toHaveBeenCalled();
    expect(mocks.dismissUpdateFailure).not.toHaveBeenCalled();
    expect(mocks.prepareUpdateApply).not.toHaveBeenCalled();
    expect(mocks.triggerUpdate).not.toHaveBeenCalled();
  });

  it("lets the owner check, monitor, dismiss, and apply server updates", async () => {
    const headers = { cookie: "media_profile=1" };

    const check = await app.inject({ method: "GET", url: "/api/updates/check?force=1", headers });
    expect(check.statusCode).toBe(200);
    expect(mocks.checkForUpdates).toHaveBeenCalledWith(true, { includeBetaReleases: false });

    const progress = await app.inject({ method: "GET", url: "/api/updates/progress", headers });
    expect(progress.statusCode).toBe(200);
    expect(progress.json()).toEqual({ updateInProgress: false, progress: null });

    const dismiss = await app.inject({ method: "POST", url: "/api/updates/dismiss", headers });
    expect(dismiss.statusCode).toBe(200);
    expect(dismiss.json()).toEqual({ success: true, dismissed: true });

    const apply = await app.inject({
      method: "POST",
      url: "/api/updates/apply",
      headers,
      payload: { releaseTag: "v1.2.0" },
    });
    expect(apply.statusCode).toBe(200);
    expect(mocks.prepareUpdateApply).toHaveBeenCalledWith("v1.2.0", false);
    expect(mocks.triggerUpdate).toHaveBeenCalledWith("v1.2.0", dir);
  });
});
