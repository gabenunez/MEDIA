import type { FastifyInstance } from "fastify";
import { and, eq, ne, sql } from "drizzle-orm";
import {
  DEFAULT_PROFILE_LANGUAGE,
  PROFILE_AVATAR_COLORS,
  PROFILE_AVATAR_MAX_BYTES,
  PROFILE_AVATAR_MIME_TYPES,
  normalizeLanguageCode,
  normalizeMovieRating,
  normalizeTvRating,
  type AppConfig,
  type ProfileAvatarColor,
} from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import {
  favorites,
  mediaItems,
  profileTitleExclusions,
  profileWatchedItems,
  profiles,
  watchProgress,
} from "../db/schema.js";
import { hashPassword, verifyPassword } from "../services/auth.js";
import {
  DEFAULT_PROFILE_ID,
  ProfileService,
  profileAllowsMedia,
  toPublicProfile,
} from "../services/profiles.js";
import { searchCatalog } from "../services/catalog-search.js";
import { ProfileAvatarService } from "../services/profile-avatars.js";
import { revalidateCatalog } from "../services/page-revalidate.js";
import { sendError } from "./util.js";
import {
  LoginRateLimiter,
  loginClientKey,
  loginLockoutMessage,
} from "../services/login-rate-limit.js";

const PROFILE_NAME_MAX = 40;
const PROFILE_PIN_PATTERN = /^\d{4,8}$/;
const AVATAR_COLORS = new Set<string>(PROFILE_AVATAR_COLORS);

function isOwnerProfile(profile: { id: number }): boolean {
  return profile.id === DEFAULT_PROFILE_ID;
}

interface ProfileBody {
  name?: unknown;
  avatarColor?: unknown;
  defaultLanguage?: unknown;
  isChild?: unknown;
  movieRatingLimit?: unknown;
  tvRatingLimit?: unknown;
  hideUnrated?: unknown;
  pin?: unknown;
  verifyPin?: unknown;
  removePin?: unknown;
}

function parseName(value: unknown): string {
  if (typeof value !== "string") throw new Error("Profile name is required");
  const name = value.trim();
  if (!name) throw new Error("Profile name is required");
  if (name.length > PROFILE_NAME_MAX) {
    throw new Error(`Profile name must be ${PROFILE_NAME_MAX} characters or fewer`);
  }
  return name;
}

function parseBoolean(value: unknown, field: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new Error(`${field} must be a boolean`);
  return value;
}

function parseDefaultLanguage(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  const normalized = typeof value === "string" ? normalizeLanguageCode(value) : null;
  if (!normalized) throw new Error("Default language is invalid");
  return normalized;
}

function parseMovieLimit(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  const normalized = typeof value === "string" ? normalizeMovieRating(value) : null;
  if (!normalized) throw new Error("Movie rating limit is invalid");
  return normalized;
}

function parseTvLimit(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  const normalized = typeof value === "string" ? normalizeTvRating(value) : null;
  if (!normalized) throw new Error("TV rating limit is invalid");
  return normalized;
}

function parsePin(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !PROFILE_PIN_PATTERN.test(value.trim())) {
    throw new Error("Profile PIN must be 4 to 8 digits");
  }
  return value.trim();
}

function verifyActorPin(
  actor: { pinHash: string | null },
  value: unknown,
):
  | { ok: true }
  | { ok: false; status: number; body: { error: string; pinRequired?: boolean } } {
  if (!actor.pinHash) return { ok: true };
  const candidate = Array.isArray(value) ? value[0] : value;
  const pin = typeof candidate === "string" ? candidate.trim() : "";
  if (!pin) {
    return { ok: false, status: 403, body: { error: "PIN required", pinRequired: true } };
  }
  if (!verifyPassword(pin, actor.pinHash)) {
    return { ok: false, status: 401, body: { error: "Incorrect PIN" } };
  }
  return { ok: true };
}

function parseAvatarColor(value: unknown, fallback: ProfileAvatarColor): ProfileAvatarColor {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !AVATAR_COLORS.has(value)) {
    throw new Error("Avatar color is invalid");
  }
  return value as ProfileAvatarColor;
}

async function ensureUniqueName(
  db: DatabaseInstance,
  name: string,
  excludeId?: number,
): Promise<void> {
  const nameMatches = sql`lower(${profiles.name}) = lower(${name})`;
  const existing = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      excludeId
        ? and(eq(profiles.isConfigured, true), nameMatches, ne(profiles.id, excludeId))
        : and(eq(profiles.isConfigured, true), nameMatches),
    )
    .limit(1)
    .then((rows) => rows[0]);
  if (existing) throw new Error("A profile with that name already exists");
}

async function adultCount(db: DatabaseInstance): Promise<number> {
  const row = await db
    .select({ count: sql<number>`count(*)` })
    .from(profiles)
    .where(eq(profiles.isChild, false))
    .then((rows) => rows[0]);
  return Number(row?.count ?? 0);
}

export async function profileRoutes(
  app: FastifyInstance,
  db: DatabaseInstance,
  config: AppConfig,
) {
  const profileService = new ProfileService(db, config.data_dir);
  const avatarService = new ProfileAvatarService(config.data_dir);
  const pinAttempts = new LoginRateLimiter(Date.now, 5, 15 * 60 * 1000);

  const clearMissingAvatars = async () => {
    const records = await profileService.listRecords();
    await Promise.all(
      records
        .filter((profile) => profile.avatarPath && !avatarService.isAvailable(profile.avatarPath))
        .map((profile) => db.update(profiles)
          .set({ avatarPath: null, updatedAt: new Date() })
          .where(eq(profiles.id, profile.id))),
    );
  };

  await clearMissingAvatars();

  app.addContentTypeParser(
    [...PROFILE_AVATAR_MIME_TYPES],
    { parseAs: "buffer", bodyLimit: PROFILE_AVATAR_MAX_BYTES },
    (_request, body, done) => done(null, body),
  );

  const requireAdult = async (request: Parameters<ProfileService["current"]>[0]) => {
    const actor = await profileService.current(request);
    return actor.isChild ? null : actor;
  };

  function verifyProfilePin(
    request: Parameters<ProfileService["current"]>[0],
    reply: { header: (name: string, value: string) => unknown; status: (code: number) => { send: (body: unknown) => unknown } },
    profile: { id: number; pinHash: string | null },
    value: unknown,
  ): boolean {
    if (!profile.pinHash) return true;

    const key = `profile-pin:${profile.id}:${loginClientKey(request.ip)}`;
    const gate = pinAttempts.check(key);
    if (gate.blocked) {
      reply.header("Retry-After", String(gate.retryAfterSeconds));
      reply.status(429).send({ error: loginLockoutMessage(gate.retryAfterSeconds) });
      return false;
    }

    const pinCheck = verifyActorPin(profile, value);
    if (pinCheck.ok) {
      pinAttempts.recordSuccess(key);
      return true;
    }
    if (pinCheck.status === 401) {
      const failure = pinAttempts.recordFailure(key);
      if (failure.blocked) {
        reply.header("Retry-After", String(failure.retryAfterSeconds));
        reply.status(429).send({ error: loginLockoutMessage(failure.retryAfterSeconds) });
        return false;
      }
    }
    reply.status(pinCheck.status).send(pinCheck.body);
    return false;
  }

  app.get("/api/profiles", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    await clearMissingAvatars();
    const list = await profileService.listSummaries();
    const current = list.length > 0 ? await profileService.current(request) : null;
    return {
      profiles: list,
      currentProfileId: current?.id ?? null,
      selected: profileService.isSelected(request, current),
    };
  });

  app.get<{ Params: { id: string } }>("/api/profiles/:id", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!(await requireAdult(request))) {
      return reply.status(403).send({ error: "Adult profile required" });
    }
    const id = Number.parseInt(request.params.id, 10);
    const profile = Number.isFinite(id) ? await profileService.get(id) : null;
    if (!profile?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
    return profileService.detail(profile);
  });

  app.post<{ Body: ProfileBody }>("/api/profiles", async (request, reply) => {
    const actor = await requireAdult(request);
    if (!actor) return reply.status(403).send({ error: "Adult profile required" });

    try {
      const body = request.body ?? {};
      const name = parseName(body.name);
      const isChild = parseBoolean(body.isChild, "isChild", false);
      const existingColors = new Set((await profileService.listRecords()).map((profile) => profile.avatarColor));
      const fallbackColor = PROFILE_AVATAR_COLORS.find((color) => !existingColors.has(color)) ?? "cyan";
      const avatarColor = parseAvatarColor(body.avatarColor, fallbackColor);
      const defaultLanguage = parseDefaultLanguage(body.defaultLanguage, DEFAULT_PROFILE_LANGUAGE);
      const movieRatingLimit = parseMovieLimit(body.movieRatingLimit, isChild ? "PG" : "NC-17");
      const tvRatingLimit = parseTvLimit(body.tvRatingLimit, isChild ? "TV-PG" : "TV-MA");
      const hideUnrated = parseBoolean(body.hideUnrated, "hideUnrated", isChild);
      const pin = parsePin(body.pin);
      const firstSetup = !(await profileService.hasConfiguredProfiles());

      if (firstSetup && isChild) {
        return reply.status(400).send({ error: "Create an adult profile first. You can add child accounts next." });
      }
      if (!firstSetup && !isOwnerProfile(actor) && !isChild) {
        return reply.status(403).send({ error: "Only the owner can create adult profiles" });
      }
      if (!verifyProfilePin(request, reply, actor, body.verifyPin)) return;
      await ensureUniqueName(db, name);

      const pinHash = pin ? hashPassword(pin) : null;
      if (firstSetup) {
        const fallbackProfile = await profileService.get(DEFAULT_PROFILE_ID);
        if (fallbackProfile && !fallbackProfile.isConfigured) {
          const [updated] = await db
            .update(profiles)
            .set({
              name,
              avatarColor,
              defaultLanguage,
              isChild: false,
              movieRatingLimit,
              tvRatingLimit,
              hideUnrated,
              pinHash,
              isConfigured: true,
              updatedAt: new Date(),
            })
            .where(and(eq(profiles.id, fallbackProfile.id), eq(profiles.isConfigured, false)))
            .returning();
          if (updated) {
            reply.header("Set-Cookie", profileService.cookieFor(updated.id, request.protocol === "https"));
            void revalidateCatalog();
            return { success: true, profile: await profileService.detail(updated) };
          }
        }
      }

      const [created] = await db
        .insert(profiles)
        .values({
          name,
          avatarColor,
          defaultLanguage,
          isChild,
          movieRatingLimit,
          tvRatingLimit,
          hideUnrated,
          pinHash,
          isConfigured: true,
          updatedAt: new Date(),
        })
        .returning();

      if (firstSetup || !profileService.isSelected(request, actor)) {
        reply.header("Set-Cookie", profileService.cookieFor(created.id, request.protocol === "https"));
      }
      void revalidateCatalog();
      return { success: true, profile: await profileService.detail(created) };
    } catch (err) {
      return sendError(reply, 400, err, "Could not create profile");
    }
  });

  app.patch<{ Params: { id: string }; Body: ProfileBody }>(
    "/api/profiles/:id",
    async (request, reply) => {
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });

      const id = Number.parseInt(request.params.id, 10);
      const existing = Number.isFinite(id) ? await profileService.get(id) : null;
      if (!existing?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
      const actorIsOwner = isOwnerProfile(actor);
      const editingSelf = existing.id === actor.id;
      if (!existing.isChild && !actorIsOwner && !editingSelf) {
        return reply.status(403).send({ error: "Only the owner can modify other adult profiles" });
      }
      if (!verifyProfilePin(request, reply, actor, request.body?.verifyPin)) return;

      try {
        const body = request.body ?? {};
        const name = body.name === undefined ? existing.name : parseName(body.name);
        if (name !== existing.name) await ensureUniqueName(db, name, existing.id);
        const isChild = parseBoolean(body.isChild, "isChild", existing.isChild);
        const movieRatingLimit = parseMovieLimit(body.movieRatingLimit, existing.movieRatingLimit);
        const tvRatingLimit = parseTvLimit(body.tvRatingLimit, existing.tvRatingLimit);
        const hideUnrated = parseBoolean(body.hideUnrated, "hideUnrated", existing.hideUnrated);
        const avatarColor = parseAvatarColor(body.avatarColor, existing.avatarColor as ProfileAvatarColor);
        const defaultLanguage = parseDefaultLanguage(body.defaultLanguage, existing.defaultLanguage);
        const pin = parsePin(body.pin);
        const removePin = parseBoolean(body.removePin, "removePin", false);
        const selfAdultLimited = !actorIsOwner && !existing.isChild && editingSelf;

        if (isOwnerProfile(existing) && isChild) {
          return reply.status(400).send({ error: "The owner profile must remain an adult profile" });
        }
        if (!actorIsOwner && existing.isChild && !isChild) {
          return reply.status(403).send({ error: "Only the owner can make a child profile an adult profile" });
        }
        if (selfAdultLimited && (
          isChild !== existing.isChild ||
          movieRatingLimit !== existing.movieRatingLimit ||
          tvRatingLimit !== existing.tvRatingLimit ||
          hideUnrated !== existing.hideUnrated ||
          avatarColor !== existing.avatarColor ||
          pin !== undefined ||
          removePin
        )) {
          return reply.status(403).send({ error: "Adults can only change their own name, language, and profile picture" });
        }
        if (!existing.isChild && isChild && (await adultCount(db)) <= 1) {
          return reply.status(400).send({ error: "Keep at least one adult profile" });
        }

        const pinHash = removePin ? null : pin ? hashPassword(pin) : existing.pinHash;
        const [updated] = await db
          .update(profiles)
          .set({
            name,
            avatarColor,
            defaultLanguage,
            isChild,
            movieRatingLimit,
            tvRatingLimit,
            hideUnrated,
            pinHash,
            updatedAt: new Date(),
          })
          .where(eq(profiles.id, existing.id))
          .returning();

        void revalidateCatalog();
        return { success: true, profile: await profileService.detail(updated) };
      } catch (err) {
        return sendError(reply, 400, err, "Could not update profile");
      }
    },
  );

  app.delete<{ Params: { id: string } }>("/api/profiles/:id", async (request, reply) => {
    const actor = await requireAdult(request);
    if (!actor) return reply.status(403).send({ error: "Adult profile required" });

    const id = Number.parseInt(request.params.id, 10);
    const existing = Number.isFinite(id) ? await profileService.get(id) : null;
    if (!existing?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
    if (!existing.isChild && !isOwnerProfile(actor)) {
      return reply.status(403).send({ error: "Only the owner can delete adult profiles" });
    }
    if (existing.id === 1) {
      return reply.status(400).send({ error: "The owner profile cannot be deleted" });
    }
    if (existing.id === actor.id) {
      return reply.status(400).send({ error: "Switch to another profile before deleting this one" });
    }
    if (!existing.isChild && (await adultCount(db)) <= 1) {
      return reply.status(400).send({ error: "Keep at least one adult profile" });
    }

    db.transaction((tx) => {
      tx.delete(watchProgress).where(eq(watchProgress.profileId, existing.id)).run();
      tx.delete(favorites).where(eq(favorites.profileId, existing.id)).run();
      tx.delete(profileTitleExclusions)
        .where(eq(profileTitleExclusions.profileId, existing.id))
        .run();
      tx.delete(profileWatchedItems)
        .where(eq(profileWatchedItems.profileId, existing.id))
        .run();
      tx.delete(profiles).where(eq(profiles.id, existing.id)).run();
    });
    avatarService.delete(existing.avatarPath);
    void revalidateCatalog();
    return { success: true };
  });

  app.put<{ Params: { id: string }; Body: Buffer }>(
    "/api/profiles/:id/avatar",
    { bodyLimit: PROFILE_AVATAR_MAX_BYTES },
    async (request, reply) => {
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });

      const id = Number.parseInt(request.params.id, 10);
      const existing = Number.isFinite(id) ? await profileService.get(id) : null;
      if (!existing?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
      if (!existing.isChild && !isOwnerProfile(actor) && existing.id !== actor.id) {
        return reply.status(403).send({ error: "Only the owner can modify other adult profiles" });
      }

      if (!verifyProfilePin(request, reply, actor, request.headers["x-profile-pin"])) return;

      const contentType = String(request.headers["content-type"] ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      if (!(PROFILE_AVATAR_MIME_TYPES as readonly string[]).includes(contentType)) {
        return reply.status(415).send({ error: "Upload a JPG, PNG, WebP, or GIF image." });
      }

      const buffer = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      let avatarPath: string;
      try {
        avatarPath = await avatarService.save(existing.id, buffer);
      } catch (err) {
        return sendError(reply, 400, err, "Could not process image");
      }

      try {
        const [updated] = await db
          .update(profiles)
          .set({ avatarPath, updatedAt: new Date() })
          .where(eq(profiles.id, existing.id))
          .returning();
        avatarService.delete(existing.avatarPath);
        return { success: true, profile: await profileService.detail(updated) };
      } catch (err) {
        avatarService.delete(avatarPath);
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/profiles/:id/avatar",
    async (request, reply) => {
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });

      const id = Number.parseInt(request.params.id, 10);
      const existing = Number.isFinite(id) ? await profileService.get(id) : null;
      if (!existing?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
      if (!existing.isChild && !isOwnerProfile(actor) && existing.id !== actor.id) {
        return reply.status(403).send({ error: "Only the owner can modify other adult profiles" });
      }

      if (!verifyProfilePin(request, reply, actor, request.headers["x-profile-pin"])) return;

      const [updated] = await db
        .update(profiles)
        .set({ avatarPath: null, updatedAt: new Date() })
        .where(eq(profiles.id, existing.id))
        .returning();
      avatarService.delete(existing.avatarPath);
      return { success: true, profile: await profileService.detail(updated) };
    },
  );

  app.post<{ Params: { id: string }; Body: { pin?: unknown } }>(
    "/api/profiles/:id/switch",
    async (request, reply) => {
      const id = Number.parseInt(request.params.id, 10);
      const target = Number.isFinite(id) ? await profileService.get(id) : null;
      if (!target?.isConfigured) return reply.status(404).send({ error: "Profile not found" });

      if (!verifyProfilePin(request, reply, target, request.body?.pin)) return;

      reply.header("Set-Cookie", profileService.cookieFor(target.id, request.protocol === "https"));
      reply.header("Cache-Control", "no-store");
      return { success: true, profile: toPublicProfile(target) };
    },
  );

  app.put<{ Params: { id: string }; Body: { mediaItemId?: unknown } }>(
    "/api/profiles/:id/exclusions",
    async (request, reply) => {
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });
      const profileId = Number.parseInt(request.params.id, 10);
      const mediaItemId = Number(request.body?.mediaItemId);
      if (!Number.isFinite(profileId) || !Number.isSafeInteger(mediaItemId) || mediaItemId <= 0) {
        return reply.status(400).send({ error: "profile id and mediaItemId are required" });
      }
      const [profile, media] = await Promise.all([
        profileService.get(profileId),
        db.query.mediaItems.findFirst({ where: eq(mediaItems.id, mediaItemId) }),
      ]);
      if (!profile?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
      if (!profile.isChild && !isOwnerProfile(actor)) {
        return reply.status(403).send({ error: "Only the owner can modify adult profiles" });
      }
      if (!media) return reply.status(404).send({ error: "Title not found" });

      await db
        .insert(profileTitleExclusions)
        .values({ profileId, mediaItemId })
        .onConflictDoNothing();
      void revalidateCatalog();
      return { success: true, profile: await profileService.detail(profile) };
    },
  );

  app.delete<{ Params: { id: string; mediaItemId: string } }>(
    "/api/profiles/:id/exclusions/:mediaItemId",
    async (request, reply) => {
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });
      const profileId = Number.parseInt(request.params.id, 10);
      const mediaItemId = Number.parseInt(request.params.mediaItemId, 10);
      const profile = Number.isFinite(profileId) ? await profileService.get(profileId) : null;
      if (!profile?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
      if (!profile.isChild && !isOwnerProfile(actor)) {
        return reply.status(403).send({ error: "Only the owner can modify adult profiles" });
      }

      await db
        .delete(profileTitleExclusions)
        .where(
          and(
            eq(profileTitleExclusions.profileId, profileId),
            eq(profileTitleExclusions.mediaItemId, mediaItemId),
          ),
        );
      void revalidateCatalog();
      return { success: true, profile: await profileService.detail(profile) };
    },
  );

  app.get<{ Params: { id: string }; Querystring: { q?: string } }>(
    "/api/profiles/:id/exclusions/search",
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });
      const profileId = Number.parseInt(request.params.id, 10);
      const profile = Number.isFinite(profileId) ? await profileService.get(profileId) : null;
      if (!profile?.isConfigured) return reply.status(404).send({ error: "Profile not found" });
      const query = request.query.q?.trim() ?? "";
      if (!query) return { results: [] };
      const [results, excluded] = await Promise.all([
        searchCatalog(db, query),
        profileService.excludedMediaIds(profile.id),
      ]);
      return {
        results: results.map((item) => ({
          ...item,
          excluded: excluded.has(item.id),
          allowedByRating: profileAllowsMedia(profile, item, new Set<number>()),
        })),
      };
    },
  );
}
