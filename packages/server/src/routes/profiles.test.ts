import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "@media-app/shared";
import { eq } from "drizzle-orm";
import { runMigrations, type DatabaseInstance } from "../db/index.js";
import {
  libraries,
  mediaItems,
  movieFiles,
  profiles,
  watchProgress,
} from "../db/schema.js";
import type { FanartArtworkService } from "../services/fanart-artwork.js";
import type { MetadataService } from "../services/metadata.js";
import type { ScannerService } from "../services/scanner.js";
import type { ThemeService } from "../services/themes.js";
import { hashPassword } from "../services/auth.js";
import { playbackPresenceTracker } from "../services/playback-presence.js";
import { ProfileService } from "../services/profiles.js";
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
    playbackPresenceTracker.clear();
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

    app = await startTestApp();
  });

  async function startTestApp() {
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

    const instance = Fastify();
    await apiRoutes(
      instance,
      db,
      config,
      {} as ScannerService,
      metadata,
      themes,
      fanart,
    );
    return instance;
  }

  afterEach(async () => {
    playbackPresenceTracker.clear();
    await app.close();
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function configureMainProfile() {
    db.update(profiles).set({ isConfigured: true }).where(eq(profiles.id, 1)).run();
  }

  function profileCookieHeader(profileId: number): string {
    return new ProfileService(db, dir).cookieFor(profileId).split(";")[0]!;
  }

  it("seeds a hidden fallback profile and migrates existing library data to it", async () => {
    const main = await db.query.profiles.findFirst({ where: eq(profiles.id, 1) });
    expect(main).toMatchObject({
      name: "Main",
      defaultLanguage: "en",
      isChild: false,
      isConfigured: false,
    });
  });

  it("hides profiles until setup and adopts the fallback profile on first creation", async () => {
    db.insert(watchProgress).values({
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      positionMs: 5_000,
      durationMs: 60_000,
    }).run();

    const before = await app.inject({ method: "GET", url: "/api/profiles" });
    expect(before.json()).toEqual({
      profiles: [],
      currentProfileId: null,
      selected: false,
    });

    const library = await app.inject({ method: "GET", url: "/api/search?q=Movie" });
    expect(library.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
      "PG Movie",
      "R Movie",
      "Unrated Movie",
    ]);

    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      payload: {
        name: "Gabe",
        avatarColor: "amber",
        defaultLanguage: "pt-BR",
        isChild: false,
      },
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().profile).toMatchObject({
      id: 1,
      name: "Gabe",
      avatarColor: "amber",
      defaultLanguage: "pt",
      isChild: false,
    });
    expect(await db.query.profiles.findFirst({ where: eq(profiles.id, 1) })).toMatchObject({
      name: "Gabe",
      isConfigured: true,
    });
    expect(await db.query.watchProgress.findMany()).toMatchObject([{ profileId: 1, positionMs: 5_000 }]);

    const after = await app.inject({ method: "GET", url: "/api/profiles" });
    expect(after.json().profiles.map((profile: { name: string }) => profile.name)).toEqual(["Gabe"]);
    expect(after.json().currentProfileId).toBe(1);
  });

  it("requires an adult profile for the first setup", async () => {
    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      payload: { name: "Maya", isChild: true, movieRatingLimit: "PG", tvRatingLimit: "TV-PG" },
    });
    expect(created.statusCode).toBe(400);
    expect(created.json().error).toContain("Create an adult profile first");
    expect(await db.query.profiles.findFirst({ where: eq(profiles.id, 1) })).toMatchObject({
      isConfigured: false,
    });
  });

  it("marks profile-scoped Home and media payloads with the active profile", async () => {
    configureMainProfile();
    db.insert(profiles).values({
      id: 2,
      name: "Maya",
      avatarColor: "rose",
      isChild: true,
      movieRatingLimit: "G",
      tvRatingLimit: "TV-Y",
      hideUnrated: true,
    }).run();

    const ownerHome = await app.inject({
      method: "GET",
      url: "/api/home",
      headers: { cookie: profileCookieHeader(1) },
    });
    const childHome = await app.inject({
      method: "GET",
      url: "/api/home",
      headers: { cookie: profileCookieHeader(2) },
    });
    const childMedia = await app.inject({
      method: "GET",
      url: "/api/media/1",
      headers: { cookie: profileCookieHeader(2) },
    });

    expect(ownerHome.json().profileId).toBe(1);
    expect(childHome.json().profileId).toBe(2);
    expect(childMedia.json().profileId).toBe(2);
  });

  it("protects the owner and limits other adults to managing kids profiles", async () => {
    configureMainProfile();
    db.insert(profiles).values([
      { id: 2, name: "Bella", avatarColor: "rose", isChild: false },
      { id: 3, name: "Kennedy", avatarColor: "violet", isChild: true },
    ]).run();

    const ownerHeaders = { cookie: "media_profile=1" };
    const ownerRename = await app.inject({
      method: "PATCH",
      url: "/api/profiles/1",
      headers: ownerHeaders,
      payload: { name: "Gabe" },
    });
    expect(ownerRename.statusCode).toBe(200);

    const ownerToChild = await app.inject({
      method: "PATCH",
      url: "/api/profiles/1",
      headers: ownerHeaders,
      payload: { isChild: true },
    });
    expect(ownerToChild.statusCode).toBe(400);
    expect(ownerToChild.json().error).toContain("owner profile must remain an adult");

    const ownerEditsAdult = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: ownerHeaders,
      payload: { name: "Bella Rose" },
    });
    expect(ownerEditsAdult.statusCode).toBe(200);

    const adultEditsOwner = await app.inject({
      method: "PATCH",
      url: "/api/profiles/1",
      headers: { cookie: "media_profile=2" },
      payload: { name: "Not allowed" },
    });
    expect(adultEditsOwner.statusCode).toBe(403);

    const adultEditsSelf = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: { cookie: "media_profile=2" },
      payload: { name: "Bella Self" },
    });
    expect(adultEditsSelf.statusCode).toBe(200);
    expect(adultEditsSelf.json().profile.name).toBe("Bella Self");

    const adultEditsSelfLanguage = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: { cookie: "media_profile=2" },
      payload: { defaultLanguage: "es-MX" },
    });
    expect(adultEditsSelfLanguage.statusCode).toBe(200);
    expect(adultEditsSelfLanguage.json().profile.defaultLanguage).toBe("es");

    const adultEditsSelfColor = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: { cookie: "media_profile=2" },
      payload: { avatarColor: "violet" },
    });
    expect(adultEditsSelfColor.statusCode).toBe(403);
    expect(adultEditsSelfColor.json().error).toContain("name, language, and profile picture");

    const invalidLanguage = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: ownerHeaders,
      payload: { defaultLanguage: "not-a-language" },
    });
    expect(invalidLanguage.statusCode).toBe(400);
    expect(invalidLanguage.json().error).toContain("Default language is invalid");

    const adultDemotesSelf = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: { cookie: "media_profile=2" },
      payload: { isChild: true },
    });
    expect(adultDemotesSelf.statusCode).toBe(403);

    const adultEditsChild = await app.inject({
      method: "PATCH",
      url: "/api/profiles/3",
      headers: { cookie: "media_profile=2" },
      payload: { name: "Ken" },
    });
    expect(adultEditsChild.statusCode).toBe(200);

    const adultPromotesChild = await app.inject({
      method: "PATCH",
      url: "/api/profiles/3",
      headers: { cookie: "media_profile=2" },
      payload: { isChild: false },
    });
    expect(adultPromotesChild.statusCode).toBe(403);

    const adultCreatesAdult = await app.inject({
      method: "POST",
      url: "/api/profiles",
      headers: { cookie: "media_profile=2" },
      payload: { name: "Another Adult", isChild: false },
    });
    expect(adultCreatesAdult.statusCode).toBe(403);

    const adultCreatesChild = await app.inject({
      method: "POST",
      url: "/api/profiles",
      headers: { cookie: "media_profile=2" },
      payload: { name: "Another Kid", isChild: true },
    });
    expect(adultCreatesChild.statusCode).toBe(200);

    const adultModifiesOwnerExclusions = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/exclusions",
      headers: { cookie: "media_profile=2" },
      payload: { mediaItemId: 1 },
    });
    expect(adultModifiesOwnerExclusions.statusCode).toBe(403);

    const adultModifiesChildExclusions = await app.inject({
      method: "PUT",
      url: "/api/profiles/3/exclusions",
      headers: { cookie: "media_profile=2" },
      payload: { mediaItemId: 1 },
    });
    expect(adultModifiesChildExclusions.statusCode).toBe(200);

    const adultDeletesOwner = await app.inject({
      method: "DELETE",
      url: "/api/profiles/1",
      headers: { cookie: "media_profile=2" },
    });
    expect(adultDeletesOwner.statusCode).toBe(403);
  });

  it("lets a non-owner adult change their own profile picture but not other adult pictures", async () => {
    configureMainProfile();
    db.insert(profiles).values({
      id: 2,
      name: "Bella",
      avatarColor: "rose",
      isChild: false,
    }).run();
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#a855f7" },
    }).png().toBuffer();

    const ownUpload = await app.inject({
      method: "PUT",
      url: "/api/profiles/2/avatar",
      headers: { "content-type": "image/png", cookie: "media_profile=2" },
      payload: png,
    });
    expect(ownUpload.statusCode).toBe(200);
    expect(ownUpload.json().profile.avatarPath).toMatch(/^\/api\/images\/profile-avatar-2-/);

    const ownRemove = await app.inject({
      method: "DELETE",
      url: "/api/profiles/2/avatar",
      headers: { cookie: "media_profile=2" },
    });
    expect(ownRemove.statusCode).toBe(200);
    expect(ownRemove.json().profile.avatarPath).toBeNull();

    const ownerUpload = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png", cookie: "media_profile=2" },
      payload: png,
    });
    expect(ownerUpload.statusCode).toBe(403);
  });

  it("requires the active profile PIN before creating or saving profiles", async () => {
    configureMainProfile();
    db.update(profiles)
      .set({ pinHash: hashPassword("1234") })
      .where(eq(profiles.id, 1))
      .run();
    db.insert(profiles).values({
      id: 2,
      name: "Bella",
      avatarColor: "rose",
      isChild: false,
    }).run();
    const ownerHeaders = { cookie: profileCookieHeader(1) };

    const missingPin = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: ownerHeaders,
      payload: { name: "Bella Rose" },
    });
    expect(missingPin.statusCode).toBe(403);
    expect(missingPin.json()).toMatchObject({ pinRequired: true });

    const wrongPin = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: ownerHeaders,
      payload: { name: "Bella Rose", verifyPin: "0000" },
    });
    expect(wrongPin.statusCode).toBe(401);
    expect(wrongPin.json().error).toBe("Incorrect PIN");

    const saved = await app.inject({
      method: "PATCH",
      url: "/api/profiles/2",
      headers: ownerHeaders,
      payload: { name: "Bella Rose", verifyPin: "1234" },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().profile.name).toBe("Bella Rose");

    const createWithoutPin = await app.inject({
      method: "POST",
      url: "/api/profiles",
      headers: ownerHeaders,
      payload: { name: "Theo", isChild: true },
    });
    expect(createWithoutPin.statusCode).toBe(403);
    expect(createWithoutPin.json()).toMatchObject({ pinRequired: true });

    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      headers: ownerHeaders,
      payload: { name: "Theo", isChild: true, verifyPin: "1234" },
    });
    expect(created.statusCode).toBe(200);
  });

  it("uploads, optimizes, replaces, and removes custom profile pictures", async () => {
    configureMainProfile();
    const red = await sharp({
      create: { width: 120, height: 80, channels: 3, background: "#ef4444" },
    }).png().toBuffer();

    const uploaded = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png" },
      payload: red,
    });
    expect(uploaded.statusCode).toBe(200);
    const firstPath = uploaded.json().profile.avatarPath as string;
    expect(firstPath).toMatch(/^\/api\/images\/profile-avatar-1-.+\.webp$/);

    const firstFile = path.join(dir, "profile-avatars", path.basename(firstPath));
    expect(fs.existsSync(firstFile)).toBe(true);
    const served = await app.inject({ method: "GET", url: firstPath });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toContain("image/webp");
    expect(await sharp(served.rawPayload).metadata()).toMatchObject({
      format: "webp",
      width: 512,
      height: 512,
    });
    expect((await app.inject({ method: "GET", url: "/api/profiles" })).json().profiles[0].avatarPath)
      .toBe(firstPath);

    const blue = await sharp({
      create: { width: 80, height: 120, channels: 3, background: "#3b82f6" },
    }).png().toBuffer();
    const replaced = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png" },
      payload: blue,
    });
    expect(replaced.statusCode).toBe(200);
    const secondPath = replaced.json().profile.avatarPath as string;
    const secondFile = path.join(dir, "profile-avatars", path.basename(secondPath));
    expect(secondPath).not.toBe(firstPath);
    expect(fs.existsSync(firstFile)).toBe(false);
    expect(fs.existsSync(secondFile)).toBe(true);

    const removed = await app.inject({
      method: "DELETE",
      url: "/api/profiles/1/avatar",
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().profile.avatarPath).toBeNull();
    expect(fs.existsSync(secondFile)).toBe(false);
  });

  it("keeps uploaded profile pictures through restarts and cache cleanup", async () => {
    configureMainProfile();
    const png = await sharp({
      create: { width: 96, height: 96, channels: 3, background: "#14b8a6" },
    }).png().toBuffer();
    const uploaded = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png" },
      payload: png,
    });
    expect(uploaded.statusCode).toBe(200);
    const avatarPath = uploaded.json().profile.avatarPath as string;
    const durableFile = path.join(dir, "profile-avatars", path.basename(avatarPath));
    expect(fs.existsSync(durableFile)).toBe(true);

    fs.rmSync(path.join(dir, "cache"), { recursive: true, force: true });
    await app.close();
    app = await startTestApp();

    const served = await app.inject({ method: "GET", url: avatarPath });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toContain("image/webp");
    expect(fs.existsSync(durableFile)).toBe(true);
  });

  it("migrates legacy cached profile pictures on startup and keeps serving them", async () => {
    configureMainProfile();
    const filename = "profile-avatar-1-legacy.webp";
    const legacyDir = path.join(dir, "cache", "images");
    fs.mkdirSync(legacyDir, { recursive: true });
    const legacyFile = path.join(legacyDir, filename);
    await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#f97316" },
    }).webp().toFile(legacyFile);
    db.update(profiles)
      .set({ avatarPath: `/api/images/${filename}` })
      .where(eq(profiles.id, 1))
      .run();

    const beforeRestart = await app.inject({ method: "GET", url: `/api/images/${filename}` });
    expect(beforeRestart.statusCode).toBe(200);

    await app.close();
    app = await startTestApp();

    const durableFile = path.join(dir, "profile-avatars", filename);
    expect(fs.existsSync(durableFile)).toBe(true);
    expect(fs.existsSync(legacyFile)).toBe(false);
    const afterRestart = await app.inject({ method: "GET", url: `/api/images/${filename}` });
    expect(afterRestart.statusCode).toBe(200);
    expect(afterRestart.headers["content-type"]).toContain("image/webp");
  });

  it("clears missing profile picture references instead of returning broken URLs", async () => {
    configureMainProfile();
    const missingPath = "/api/images/profile-avatar-1-missing.webp";
    db.update(profiles)
      .set({ avatarPath: missingPath })
      .where(eq(profiles.id, 1))
      .run();

    const listed = await app.inject({ method: "GET", url: "/api/profiles" });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().profiles[0].avatarPath).toBeNull();

    const detail = await app.inject({ method: "GET", url: "/api/profiles/1" });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().avatarPath).toBeNull();
  });

  it("stores uploaded profile pictures losslessly", async () => {
    configureMainProfile();
    const width = 512;
    const height = 512;
    const raw = Buffer.alloc(width * height * 3);
    for (let index = 0; index < raw.length; index++) raw[index] = (index * 37) % 256;
    const png = await sharp(raw, {
      raw: { width, height, channels: 3 },
    }).png().toBuffer();

    const uploaded = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png" },
      payload: png,
    });
    expect(uploaded.statusCode).toBe(200);
    const served = await app.inject({
      method: "GET",
      url: uploaded.json().profile.avatarPath,
    });
    expect(served.statusCode).toBe(200);
    expect(Buffer.compare(raw, await sharp(served.rawPayload).raw().toBuffer())).toBe(0);
  });

  it("requires PIN verification and valid image data for avatar changes", async () => {
    configureMainProfile();
    db.update(profiles)
      .set({ pinHash: hashPassword("4321") })
      .where(eq(profiles.id, 1))
      .run();
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#22c55e" },
    }).png().toBuffer();

    const invalid = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png", "x-profile-pin": "4321" },
      payload: Buffer.from("not an image"),
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error).toContain("valid JPG, PNG, WebP, or GIF");

    const missingPin = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png" },
      payload: png,
    });
    expect(missingPin.statusCode).toBe(403);
    expect(missingPin.json()).toMatchObject({ pinRequired: true });

    const wrongPin = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png", "x-profile-pin": "0000" },
      payload: png,
    });
    expect(wrongPin.statusCode).toBe(401);

    const uploaded = await app.inject({
      method: "PUT",
      url: "/api/profiles/1/avatar",
      headers: { "content-type": "image/png", "x-profile-pin": "4321" },
      payload: png,
    });
    expect(uploaded.statusCode).toBe(200);

    const removeWithoutPin = await app.inject({
      method: "DELETE",
      url: "/api/profiles/1/avatar",
    });
    expect(removeWithoutPin.statusCode).toBe(403);
  });

  it("creates a child profile with a chosen color, rating limits, PIN, and title exclusions", async () => {
    configureMainProfile();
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
      headers: { cookie: "media_profile=1" },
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

  it("requires a signed cookie to enter a PIN-protected profile and defaults safely", async () => {
    configureMainProfile();
    db.update(profiles)
      .set({ pinHash: hashPassword("1234") })
      .where(eq(profiles.id, 1))
      .run();
    db.insert(profiles).values({
      id: 2,
      name: "Maya",
      avatarColor: "amber",
      isChild: true,
      movieRatingLimit: "G",
      tvRatingLimit: "TV-Y",
      hideUnrated: true,
    }).run();

    const unsignedOwner = await app.inject({
      method: "GET",
      url: "/api/search?q=Movie",
      headers: { cookie: "media_profile=1" },
    });
    expect(unsignedOwner.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
    ]);

    const tampered = await app.inject({
      method: "GET",
      url: "/api/search?q=Movie",
      headers: { cookie: `media_profile=1.${"A".repeat(43)}` },
    });
    expect(tampered.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
    ]);

    const beforeChoice = await app.inject({ method: "GET", url: "/api/profiles" });
    expect(beforeChoice.json()).toMatchObject({
      currentProfileId: 2,
      selected: false,
    });

    const switched = await app.inject({
      method: "POST",
      url: "/api/profiles/1/switch",
      payload: { pin: "1234" },
    });
    expect(switched.statusCode).toBe(200);
    const signedCookie = String(switched.headers["set-cookie"]).split(";")[0]!;
    expect(signedCookie).toMatch(/^media_profile=1\.[A-Za-z0-9_-]{43}$/);

    const ownerSearch = await app.inject({
      method: "GET",
      url: "/api/search?q=Movie",
      headers: { cookie: signedCookie },
    });
    expect(ownerSearch.json().results.map((item: { title: string }) => item.title)).toEqual([
      "G Movie",
      "PG Movie",
      "R Movie",
      "Unrated Movie",
    ]);

    const selected = await app.inject({
      method: "GET",
      url: "/api/profiles",
      headers: { cookie: signedCookie },
    });
    expect(selected.json()).toMatchObject({ currentProfileId: 1, selected: true });
    if (process.platform !== "win32") {
      expect(fs.statSync(path.join(dir, "profile_secret")).mode & 0o777).toBe(0o600);
    }
  });

  it("shows unrated titles when the child profile turns off hide-unrated", async () => {
    configureMainProfile();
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
    configureMainProfile();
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

  it("rate limits profile PIN guessing and still accepts other clients", async () => {
    configureMainProfile();
    const created = await app.inject({
      method: "POST",
      url: "/api/profiles",
      payload: { name: "Teen", avatarColor: "violet", isChild: true, pin: "2468" },
    });
    const id = created.json().profile.id as number;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await app.inject({
        method: "POST",
        url: `/api/profiles/${id}/switch`,
        remoteAddress: "203.0.113.50",
        payload: { pin: "0000" },
      });
      expect(wrong.statusCode).toBe(attempt === 4 ? 429 : 401);
    }

    const locked = await app.inject({
      method: "POST",
      url: `/api/profiles/${id}/switch`,
      remoteAddress: "203.0.113.50",
      payload: { pin: "2468" },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.headers["retry-after"]).toBeDefined();

    const otherClient = await app.inject({
      method: "POST",
      url: `/api/profiles/${id}/switch`,
      remoteAddress: "203.0.113.51",
      payload: { pin: "2468" },
    });
    expect(otherClient.statusCode).toBe(200);
  });

  it("scopes watch progress and favorites to the active profile", async () => {
    configureMainProfile();
    db.insert(profiles).values({
      id: 2,
      name: "Maya",
      avatarColor: "amber",
      isChild: true,
      movieRatingLimit: "G",
      tvRatingLimit: "TV-Y",
      hideUnrated: true,
    }).run();

    const ownerHeaders = { cookie: "media_profile=1" };
    const saveMain = await app.inject({
      method: "POST",
      url: "/api/watch-progress",
      headers: ownerHeaders,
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

    const mainMedia = await app.inject({ method: "GET", url: "/api/media/1", headers: ownerHeaders });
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
      headers: ownerHeaders,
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
    const mainFavorites = await app.inject({ method: "GET", url: "/api/favorites", headers: ownerHeaders });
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

  it("tracks open playback per profile and validates device heartbeats", async () => {
    configureMainProfile();
    db.insert(profiles).values({
      id: 2,
      name: "Maya",
      avatarColor: "amber",
      isChild: true,
      movieRatingLimit: "G",
      tvRatingLimit: "TV-Y",
      hideUnrated: true,
    }).run();

    const ownerHeaders = { cookie: "media_profile=1" };
    const ownerPaused = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/owner-session-123",
      headers: ownerHeaders,
      payload: { itemType: "movie", itemId: 10, state: "paused" },
    });
    expect(ownerPaused.statusCode).toBe(200);
    expect(playbackPresenceTracker.list()).toMatchObject([{
      sessionId: "owner-session-123",
      profileId: 1,
      itemType: "movie",
      itemId: 10,
      state: "paused",
    }]);

    const childPlaying = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/child-session-456",
      headers: { cookie: "media_profile=2" },
      payload: { itemType: "movie", itemId: 10, state: "playing" },
    });
    expect(childPlaying.statusCode).toBe(200);

    const wrongProfileUpdate = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/child-session-456",
      headers: ownerHeaders,
      payload: { itemType: "movie", itemId: 10, state: "paused" },
    });
    expect(wrongProfileUpdate.statusCode).toBe(409);

    const wrongProfileClose = await app.inject({
      method: "DELETE",
      url: "/api/playback-presence/child-session-456",
      headers: ownerHeaders,
    });
    expect(wrongProfileClose.statusCode).toBe(200);
    expect(wrongProfileClose.json()).toEqual({ success: true, closed: false });
    expect(playbackPresenceTracker.list().map((session) => session.sessionId)).toContain(
      "child-session-456",
    );

    const childClose = await app.inject({
      method: "DELETE",
      url: "/api/playback-presence/child-session-456",
      headers: { cookie: "media_profile=2" },
    });
    expect(childClose.statusCode).toBe(200);
    expect(childClose.json()).toEqual({ success: true, closed: true });

    const blockedFile = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/blocked-session-789",
      headers: { cookie: "media_profile=2" },
      payload: { itemType: "movie", itemId: 30, state: "playing" },
    });
    expect(blockedFile.statusCode).toBe(404);

    const missingFile = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/missing-session-789",
      payload: { itemType: "movie", itemId: 999, state: "playing" },
    });
    expect(missingFile.statusCode).toBe(404);

    const invalidState = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/valid-session-123",
      payload: { itemType: "movie", itemId: 10, state: "buffering" },
    });
    expect(invalidState.statusCode).toBe(400);

    const invalidSessionId = await app.inject({
      method: "PUT",
      url: "/api/playback-presence/bad%20id",
      payload: { itemType: "movie", itemId: 10, state: "playing" },
    });
    expect(invalidSessionId.statusCode).toBe(400);
  });

  it("keeps child accounts from changing profiles or exclusions", async () => {
    configureMainProfile();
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
