import type { FastifyInstance } from "fastify";
import { and, eq, ne, sql } from "drizzle-orm";
import {
  PROFILE_AVATAR_COLORS,
  normalizeMovieRating,
  normalizeTvRating,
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
  ProfileService,
  profileAllowsMedia,
  toPublicProfile,
} from "../services/profiles.js";
import { searchCatalog } from "../services/catalog-search.js";
import { revalidateCatalog } from "../services/page-revalidate.js";
import { errorMessage } from "./util.js";

const PROFILE_NAME_MAX = 40;
const PROFILE_PIN_PATTERN = /^\d{4,8}$/;
const AVATAR_COLORS = new Set<string>(PROFILE_AVATAR_COLORS);

interface ProfileBody {
  name?: unknown;
  avatarColor?: unknown;
  isChild?: unknown;
  movieRatingLimit?: unknown;
  tvRatingLimit?: unknown;
  hideUnrated?: unknown;
  pin?: unknown;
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
  const existing = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      excludeId
        ? and(sql`lower(${profiles.name}) = lower(${name})`, ne(profiles.id, excludeId))
        : sql`lower(${profiles.name}) = lower(${name})`,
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
) {
  const profileService = new ProfileService(db);

  const requireAdult = async (request: Parameters<ProfileService["current"]>[0]) => {
    const actor = await profileService.current(request);
    return actor.isChild ? null : actor;
  };

  app.get("/api/profiles", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const [list, current] = await Promise.all([
      profileService.listSummaries(),
      profileService.current(request),
    ]);
    return {
      profiles: list,
      currentProfileId: current.id,
      selected: profileService.isSelected(request),
    };
  });

  app.get<{ Params: { id: string } }>("/api/profiles/:id", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!(await requireAdult(request))) {
      return reply.status(403).send({ error: "Adult profile required" });
    }
    const id = Number.parseInt(request.params.id, 10);
    const profile = Number.isFinite(id) ? await profileService.get(id) : null;
    if (!profile) return reply.status(404).send({ error: "Profile not found" });
    return profileService.detail(profile);
  });

  app.post<{ Body: ProfileBody }>("/api/profiles", async (request, reply) => {
    const actor = await requireAdult(request);
    if (!actor) return reply.status(403).send({ error: "Adult profile required" });

    try {
      const body = request.body ?? {};
      const name = parseName(body.name);
      await ensureUniqueName(db, name);
      const isChild = parseBoolean(body.isChild, "isChild", false);
      const existingColors = new Set((await profileService.listRecords()).map((profile) => profile.avatarColor));
      const fallbackColor = PROFILE_AVATAR_COLORS.find((color) => !existingColors.has(color)) ?? "cyan";
      const avatarColor = parseAvatarColor(body.avatarColor, fallbackColor);
      const movieRatingLimit = parseMovieLimit(body.movieRatingLimit, isChild ? "PG" : "NC-17");
      const tvRatingLimit = parseTvLimit(body.tvRatingLimit, isChild ? "TV-PG" : "TV-MA");
      const hideUnrated = parseBoolean(body.hideUnrated, "hideUnrated", isChild);
      const pin = parsePin(body.pin);

      const [created] = await db
        .insert(profiles)
        .values({
          name,
          avatarColor,
          isChild,
          movieRatingLimit,
          tvRatingLimit,
          hideUnrated,
          pinHash: pin ? hashPassword(pin) : null,
          updatedAt: new Date(),
        })
        .returning();

      if (!profileService.isSelected(request)) {
        reply.header("Set-Cookie", profileService.cookieFor(actor.id));
      }
      void revalidateCatalog();
      return { success: true, profile: await profileService.detail(created) };
    } catch (err) {
      return reply.status(400).send({ error: errorMessage(err, "Could not create profile") });
    }
  });

  app.patch<{ Params: { id: string }; Body: ProfileBody }>(
    "/api/profiles/:id",
    async (request, reply) => {
      const actor = await requireAdult(request);
      if (!actor) return reply.status(403).send({ error: "Adult profile required" });

      const id = Number.parseInt(request.params.id, 10);
      const existing = Number.isFinite(id) ? await profileService.get(id) : null;
      if (!existing) return reply.status(404).send({ error: "Profile not found" });

      try {
        const body = request.body ?? {};
        const name = body.name === undefined ? existing.name : parseName(body.name);
        if (name !== existing.name) await ensureUniqueName(db, name, existing.id);
        const isChild = parseBoolean(body.isChild, "isChild", existing.isChild);
        const movieRatingLimit = parseMovieLimit(body.movieRatingLimit, existing.movieRatingLimit);
        const tvRatingLimit = parseTvLimit(body.tvRatingLimit, existing.tvRatingLimit);
        const hideUnrated = parseBoolean(body.hideUnrated, "hideUnrated", existing.hideUnrated);
        const avatarColor = parseAvatarColor(body.avatarColor, existing.avatarColor as ProfileAvatarColor);
        const pin = parsePin(body.pin);
        const removePin = parseBoolean(body.removePin, "removePin", false);

        if (!existing.isChild && isChild && (await adultCount(db)) <= 1) {
          return reply.status(400).send({ error: "Keep at least one adult profile" });
        }

        const pinHash = removePin ? null : pin ? hashPassword(pin) : existing.pinHash;
        const [updated] = await db
          .update(profiles)
          .set({
            name,
            avatarColor,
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
        return reply.status(400).send({ error: errorMessage(err, "Could not update profile") });
      }
    },
  );

  app.delete<{ Params: { id: string } }>("/api/profiles/:id", async (request, reply) => {
    const actor = await requireAdult(request);
    if (!actor) return reply.status(403).send({ error: "Adult profile required" });

    const id = Number.parseInt(request.params.id, 10);
    const existing = Number.isFinite(id) ? await profileService.get(id) : null;
    if (!existing) return reply.status(404).send({ error: "Profile not found" });
    if (existing.id === 1) {
      return reply.status(400).send({ error: "The main profile cannot be deleted" });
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
    void revalidateCatalog();
    return { success: true };
  });

  app.post<{ Params: { id: string }; Body: { pin?: unknown } }>(
    "/api/profiles/:id/switch",
    async (request, reply) => {
      const id = Number.parseInt(request.params.id, 10);
      const target = Number.isFinite(id) ? await profileService.get(id) : null;
      if (!target) return reply.status(404).send({ error: "Profile not found" });

      const pin = typeof request.body?.pin === "string" ? request.body.pin.trim() : "";
      if (target.pinHash) {
        if (!pin) {
          return reply.status(403).send({ error: "PIN required", pinRequired: true });
        }
        if (!verifyPassword(pin, target.pinHash)) {
          return reply.status(401).send({ error: "Incorrect PIN" });
        }
      }

      reply.header("Set-Cookie", profileService.cookieFor(target.id));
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
      if (!profile) return reply.status(404).send({ error: "Profile not found" });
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
      if (!profile) return reply.status(404).send({ error: "Profile not found" });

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
      if (!profile) return reply.status(404).send({ error: "Profile not found" });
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
