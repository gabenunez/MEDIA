import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import { eq } from "drizzle-orm";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import {
  favorites,
  libraries,
  mediaItems,
  movieFiles,
  profileTitleExclusions,
  profiles,
  watchProgress,
} from "../db/schema.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { apiRoutes } from "./api.js";

vi.mock("../services/page-revalidate.js", () => ({
  revalidateCatalog: vi.fn(),
  revalidateMediaPage: vi.fn(),
  revalidateWatchProgress: vi.fn(),
}));

describe("user profiles", () => {
  let app: ReturnType<typeof Fastify>;
  let db: DatabaseInstance;
  let sqlite: ReturnType<typeof runMigrations>["sqlite"];
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-profiles-"));
    const fixture = runMigrations(
      ":memory:",
      fileURLToPath(new URL("../../drizzle", import.meta.url)),
    );
    db = fixture.db;
    sqlite = fixture.sqlite;

    db.insert(libraries).values({ id: 1, name: "Movies", path: dir, type: "movies" }).run();
    db.insert(mediaItems).values([
      { id: 1, libraryId: 1, type: "movie", title: "G Movie", contentRating: "G" },
      { id: 2, libraryId: 1, type: "movie", title: "PG Movie", contentRating: "PG" },
      { id: 3, libraryId: 1, type: "movie", title: "R Movie", contentRating: "R" },
      { id: 4, libraryId: 1, type: "movie", title: "Unrated Movie" },
      { id: 5, libraryId: 1, type: "tv", title: "TV-PG Show", contentRating: "TV-PG" },
      { id: 6, libraryId: 1, type: "tv", title: "TV-MA Show", contentRating: "TV-MA" },
    ]).run();
    db.insert(movieFiles).values(
      [1, 2, 3, 4].map((mediaItemId) => ({
        id: mediaItemId * 10,
        mediaItemId,
        filePath: path.join(dir, `${mediaItemId}.mkv`),
      })),
    ).run();

    const config = { data_dir: dir } as AppConfig;
    const metadata = { isConfigured: () => false } as MetadataService;
    const themes = {
      mimeTypeForPath: () => "audio/mpeg",
      shouldAttemptSync: () => false,
      hasThemeMusic: () => false,
    } as unknown as ThemeService;
    const fanart = {
      configured: false,
      cachedLogo: async () => null,
      readCachedLogo: async () => null,
      playbackBackdropPath: async () => null,
    } as unknown as FanartArtworkService;

    app = Fastify();
    await apiRoutes(
      app,
      db,
      config,
      {} as ScannerService,
      metadata,
      themes,
      fanart,
    );
  });

  afterEach(async () => {
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("seeds a main profile and migrates existing library data to it", async () => {
    const main = await db.query.profiles.findFirst({ where: eq(profiles.id, 1) });
    expect(main).toMatchObject({ name: "Main", isChild: false });
  });

  it("creates a child profile with a chosen color, rating limits, PIN, and title exclusions", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      payload: {
        name: "Maya",
        avatarColor: "rose",
        isChild: true,
        movieRatingLimit: "PG",
        tvRatingLimit: "TV-PG",
        hideUnrated: true,
        pin: "1234",
      },
    });
    expect(created.statusCode).toBe(200);
    const profile = created.json().profile;
    expect(profile).toMatchObject({
      name: "Maya",
      avatarColor: "rose",
      isChild: true,
      hasPin: true,
      movieRatingLimit: "PG",
      tvRatingLimit: "TV-PG",
    });
    expect(JSON.stringify(created.json())).not.toContain("pinHash");

    const listed = await app.inject({ method: "GET", url: "/api/profiles" });
    expect(listed.headers["cache-control"]).toContain("no-store");
    expect(listed.json().profiles.map((profile: { name: string }) => profile.name)).toContain("Maya");

    const allowedSearch = await app.inject({
      method: "GET",
      url: "/api/search?q=Movie",
      headers: { cookie: "media_profile=2" },
    });
    expect(allowedSearch.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
      "PG Movie",
    ]);

    const blockedDetail = await app.inject({
      method: "GET",
      url: "/api/media/3",
      headers: { cookie: "media_profile=2" },
    });
    expect(blockedDetail.statusCode).toBe(404);

    const hidden = await app.inject({
      method: "PUT",
      url: "/api/profiles/2/exclusions",
      payload: { mediaItemId: 2 },
    });
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json().profile.exclusions.map((item: { id: number }) => item.id)).toEqual([2]);
    expect(hidden.json().profile.stats).toMatchObject({
      visibleTitles: 2,
      hiddenByRating: 3,
      handPickedExclusions: 1,
    });

    const afterHide = await app.inject({
      method: "GET",
      url: "/api/search?q=Movie",
      headers: { cookie: "media_profile=2" },
    });
    expect(afterHide.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
    ]);
  });

  it("shows unrated titles when the child profile turns off hide-unrated", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      payload: {
        name: "Unrated Allowed",
        avatarColor: "sky",
        isChild: true,
        movieRatingLimit: "PG",
        tvRatingLimit: "TV-PG",
        hideUnrated: false,
      },
    });
    expect(created.statusCode).toBe(200);
    const id = created.json().profile.id as number;
    const response = await app.inject({
      method: "GET",
      url: "/api/search?q=Movie",
      headers: { cookie: `media_profile=${id}` },
    });
    expect(response.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
      "PG Movie",
      "Unrated Movie",
    ]);
  });

  it("requires the profile PIN to switch and stores the chosen profile cookie", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      payload: { name: "Teen", avatarColor: "violet", isChild: true, pin: "2468" },
    });
    const id = created.json().profile.id as number;

    const missing = await app.inject({
      method: "POST",
      url: `/api/profiles/${id}/switch`,
      payload: {},
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.json()).toMatchObject({ pinRequired: true });

    const wrong = await app.inject({
      method: "POST",
      url: `/api/profiles/${id}/switch`,
      payload: { pin: "0000" },
    });
    expect(wrong.statusCode).toBe(401);

    const ok = await app.inject({
      method: "POST",
      url: `/api/profiles/${id}/switch`,
      payload: { pin: "2468" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["set-cookie"]).toContain(`media_profile=${id}`);
  });

  it("scopes watch progress and favorites to the active profile", async () => {
    db.insert(profiles).values({
      id: 2,
      name: "Maya",
      avatarColor: "amber",
      isChild: true,
      movieRatingLimit: "G",
      tvRatingLimit: "TV-Y",
      hideUnrated: true,
    }).run();

    const saveMain = await app.inject({
      method: "POST",
      url: "/api/watch-progress",
      payload: { itemType: "movie", itemId: 10, positionMs: 5_000, durationMs: 60_000 },
    });
    expect(saveMain.statusCode).toBe(200);
    const saveChild = await app.inject({
      method: "POST",
      url: "/api/watch-progress",
      headers: { cookie: "media_profile=2" },
      payload: { itemType: "movie", itemId: 10, positionMs: 9_000, durationMs: 60_000 },
    });
    expect(saveChild.statusCode).toBe(200);

    const mainMedia = await app.inject({ method: "GET", url: "/api/media/1" });
    const childMedia = await app.inject({
      method: "GET",
      url: "/api/media/1",
      headers: { cookie: "media_profile=2" },
    });
    expect(mainMedia.json().watchProgress.positionMs).toBe(5_000);
    expect(childMedia.json().watchProgress.positionMs).toBe(9_000);

    const blockedProgress = await app.inject({
      method: "POST",
      url: "/api/watch-progress",
      headers: { cookie: "media_profile=2" },
      payload: { itemType: "movie", itemId: 30, positionMs: 9_000, durationMs: 60_000 },
    });
    expect(blockedProgress.statusCode).toBe(404);

    await app.inject({
      method: "POST",
      url: "/api/favorites",
      payload: { mediaItemId: 2 },
    });
    const childFavorites = await app.inject({
      method: "GET",
      url: "/api/favorites",
      headers: { cookie: "media_profile=2" },
    });
    expect(childFavorites.json().items).toEqual([]);

    await app.inject({
      method: "POST",
      url: "/api/favorites",
      headers: { cookie: "media_profile=2" },
      payload: { mediaItemId: 1 },
    });
    const mainFavorites = await app.inject({ method: "GET", url: "/api/favorites" });
    const childFavoritesAfter = await app.inject({
      method: "GET",
      url: "/api/favorites",
      headers: { cookie: "media_profile=2" },
    });
    expect(mainFavorites.json().items.map((item: { id: number }) => item.id)).toEqual([2]);
    expect(childFavoritesAfter.json().items.map((item: { id: number }) => item.id)).toEqual([1]);

    expect(await db.query.watchProgress.findMany()).toHaveLength(2);
    expect(await db.query.favorites.findMany()).toHaveLength(2);
  });

  it("keeps child accounts from changing profiles or exclusions", async () => {
    db.insert(profiles).values({
      id: 2,
      name: "Maya",
      avatarColor: "amber",
      isChild: true,
    }).run();
    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      headers: { cookie: "media_profile=2" },
      payload: { name: "Blocked" },
    });
    expect(created.statusCode).toBe(403);

    const exclusion = await app.inject({
      method: "PUT",
      url: "/api/profiles/2/exclusions",
      headers: { cookie: "media_profile=2" },
      payload: { mediaItemId: 1 },
    });
    expect(exclusion.statusCode).toBe(403);
    expect(await db.query.profileTitleExclusions.findMany()).toHaveLength(0);
  });
});
