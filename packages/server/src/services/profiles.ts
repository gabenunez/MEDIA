import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import {
  MOVIE_RATINGS,
  PROFILE_COOKIE,
  TV_RATINGS,
  movieRatingRank,
  profileAllowsContentRating,
  tvRatingRank,
} from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import {
  mediaItems,
  movieFiles,
  profileTitleExclusions,
  profileWatchedItems,
  profiles,
  tvEpisodes,
  tvSeasons,
} from "../db/schema.js";
export const DEFAULT_PROFILE_ID = 1;
const PROFILE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export type ProfileRecord = typeof profiles.$inferSelect;

export interface ProfileStats {
  totalTitles: number;
  visibleTitles: number;
  hiddenTitles: number;
  hiddenByRating: number;
  handPickedExclusions: number;
}

export interface ProfileExclusionView {
  id: number;
  title: string;
  year: number | null;
  type: "movie" | "tv";
  posterPath: string | null;
  contentRating: string | null;
  addedAt: string;
}

export interface PublicProfile {
  id: number;
  name: string;
  avatarColor: string;
  avatarPath: string | null;
  isChild: boolean;
  movieRatingLimit: string;
  tvRatingLimit: string;
  hideUnrated: boolean;
  hasPin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileSummary extends PublicProfile {
  totalTitleCount: number;
  visibleTitleCount: number;
  stats: ProfileStats;
}

export interface ProfileDetail extends ProfileSummary {
  exclusions: ProfileExclusionView[];
}

function readProfileCookie(request: FastifyRequest): number | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName !== PROFILE_COOKIE) continue;
    try {
      const parsed = Number.parseInt(decodeURIComponent(rest.join("=")), 10);
      return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function profileCookie(profileId: number, secure = false): string {
  return `${PROFILE_COOKIE}=${profileId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${PROFILE_COOKIE_MAX_AGE_SECONDS}${secure ? "; Secure" : ""}`;
}

export function profileRatingSql(profile: ProfileRecord): SQL | undefined {
  if (!profile.isChild) return undefined;

  const conditions: SQL[] = [];
  if (profile.hideUnrated) {
    conditions.push(isNotNull(mediaItems.contentRating));
  }

  const movieLimit = movieRatingRank(profile.movieRatingLimit);
  const tvLimit = tvRatingRank(profile.tvRatingLimit);
  const blockedMovies = MOVIE_RATINGS.filter((_, index) => index > movieLimit);
  const blockedTv = TV_RATINGS.filter((_, index) => index > tvLimit);
  const blocked: SQL[] = [];

  if (blockedMovies.length > 0) {
    blocked.push(
      and(
        eq(mediaItems.type, "movie"),
        inArray(mediaItems.contentRating, [...blockedMovies]),
      )!,
    );
  }
  if (blockedTv.length > 0) {
    blocked.push(
      and(
        eq(mediaItems.type, "tv"),
        inArray(mediaItems.contentRating, [...blockedTv]),
      )!,
    );
  }
  if (blocked.length > 0) {
    const blockedCondition = or(...blocked)!;
    conditions.push(
      profile.hideUnrated
        ? not(blockedCondition)
        : or(isNull(mediaItems.contentRating), not(blockedCondition))!,
    );
  }

  return conditions.length > 0 ? and(...conditions) : undefined;
}

export function profileExclusionSql(profileId: number): SQL {
  return sql`not exists (
    select 1 from profile_title_exclusions as profile_exclusion
    where profile_exclusion.profile_id = ${profileId}
      and profile_exclusion.media_item_id = ${mediaItems.id}
  )`;
}

export function profileVisibilitySql(profile: ProfileRecord): SQL | undefined {
  const rating = profileRatingSql(profile);
  const exclusions = profileExclusionSql(profile.id);
  return rating ? and(rating, exclusions) : exclusions;
}

export function profileAllowsMedia(
  profile: ProfileRecord,
  media: { id: number; type: "movie" | "tv"; contentRating?: string | null },
  excludedIds: Set<number>,
): boolean {
  if (excludedIds.has(media.id)) return false;
  if (!profile.isChild) return true;
  return profileAllowsContentRating(profile, media.type, media.contentRating);
}

export async function getProfileWatchedAt(
  db: DatabaseInstance,
  profileId: number,
  mediaItemId: number,
): Promise<Date | null> {
  const row = await db.query.profileWatchedItems.findFirst({
    where: and(
      eq(profileWatchedItems.profileId, profileId),
      eq(profileWatchedItems.mediaItemId, mediaItemId),
    ),
  });
  return row?.watchedAt ?? null;
}

export async function setProfileWatched(
  db: DatabaseInstance,
  profileId: number,
  mediaItemId: number,
  watched: boolean,
): Promise<Date | null> {
  if (!watched) {
    await db
      .delete(profileWatchedItems)
      .where(
        and(
          eq(profileWatchedItems.profileId, profileId),
          eq(profileWatchedItems.mediaItemId, mediaItemId),
        ),
      );
    return null;
  }

  const watchedAt = new Date();
  const existing = await db.query.profileWatchedItems.findFirst({
    where: and(
      eq(profileWatchedItems.profileId, profileId),
      eq(profileWatchedItems.mediaItemId, mediaItemId),
    ),
  });
  if (existing) {
    await db
      .update(profileWatchedItems)
      .set({ watchedAt })
      .where(eq(profileWatchedItems.id, existing.id));
  } else {
    await db
      .insert(profileWatchedItems)
      .values({ profileId, mediaItemId, watchedAt });
  }
  return watchedAt;
}

export function toPublicProfile(profile: ProfileRecord): PublicProfile {
  return {
    id: profile.id,
    name: profile.name,
    avatarColor: profile.avatarColor,
    avatarPath: profile.avatarPath ?? null,
    isChild: profile.isChild,
    movieRatingLimit: profile.movieRatingLimit,
    tvRatingLimit: profile.tvRatingLimit,
    hideUnrated: profile.hideUnrated,
    hasPin: Boolean(profile.pinHash),
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export class ProfileService {
  constructor(private readonly db: DatabaseInstance) {}

  isSelected(request: FastifyRequest): boolean {
    return readProfileCookie(request) !== null;
  }

  cookieFor(profileId: number, secure = false): string {
    return profileCookie(profileId, secure);
  }

  async get(profileId: number): Promise<ProfileRecord | null> {
    return (
      (await this.db.query.profiles.findFirst({
        where: eq(profiles.id, profileId),
      })) ?? null
    );
  }

  async current(request: FastifyRequest): Promise<ProfileRecord> {
    const requested = readProfileCookie(request);
    const requestedProfile = requested !== null ? await this.get(requested) : null;
    if (requestedProfile?.isConfigured) return requestedProfile;

    const configured = await this.db.query.profiles.findFirst({
      where: eq(profiles.isConfigured, true),
      orderBy: [profiles.id],
    });
    if (configured) return configured;
    if (requestedProfile) return requestedProfile;

    const fallback = await this.get(DEFAULT_PROFILE_ID);
    if (fallback) return fallback;
    const anyProfile = await this.db.query.profiles.findFirst({
      orderBy: [profiles.id],
    });
    if (anyProfile) return anyProfile;
    throw new Error("No profiles exist");
  }

  async hasConfiguredProfiles(): Promise<boolean> {
    const row = await this.db.query.profiles.findFirst({
      columns: { id: true },
      where: eq(profiles.isConfigured, true),
    });
    return Boolean(row);
  }

  async listRecords(): Promise<ProfileRecord[]> {
    return this.db.query.profiles.findMany({
      where: eq(profiles.isConfigured, true),
      orderBy: [profiles.id],
    });
  }

  async stats(profile: ProfileRecord): Promise<ProfileStats> {
    const totalResult = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(mediaItems);
    const totalTitles = Number(totalResult[0]?.count ?? 0);

    let allowedByRating = totalTitles;
    if (profile.isChild) {
      const ratingWhere = profileRatingSql(profile);
      if (ratingWhere) {
        const ratingResult = await this.db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(ratingWhere);
        allowedByRating = Number(ratingResult[0]?.count ?? 0);
      }
    }

    const visibilityWhere = profileVisibilitySql(profile);
    const visibleResult = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(mediaItems)
      .where(visibilityWhere);
    const visibleTitles = Number(visibleResult[0]?.count ?? 0);

    return {
      totalTitles,
      visibleTitles,
      hiddenTitles: Math.max(0, totalTitles - visibleTitles),
      hiddenByRating: Math.max(0, totalTitles - allowedByRating),
      handPickedExclusions: Math.max(0, allowedByRating - visibleTitles),
    };
  }

  async exclusions(profileId: number): Promise<ProfileExclusionView[]> {
    const rows = await this.db
      .select({
        id: mediaItems.id,
        title: mediaItems.title,
        year: mediaItems.year,
        type: mediaItems.type,
        posterPath: mediaItems.posterPath,
        contentRating: mediaItems.contentRating,
        addedAt: profileTitleExclusions.createdAt,
      })
      .from(profileTitleExclusions)
      .innerJoin(mediaItems, eq(profileTitleExclusions.mediaItemId, mediaItems.id))
      .where(eq(profileTitleExclusions.profileId, profileId))
      .orderBy(desc(profileTitleExclusions.createdAt), desc(mediaItems.title));

    return rows.map((row) => ({
      ...row,
      addedAt: row.addedAt.toISOString(),
    }));
  }

  async summary(profile: ProfileRecord): Promise<ProfileSummary> {
    const stats = await this.stats(profile);
    return {
      ...toPublicProfile(profile),
      totalTitleCount: stats.totalTitles,
      visibleTitleCount: stats.visibleTitles,
      stats,
    };
  }

  async listSummaries(): Promise<ProfileSummary[]> {
    const records = await this.listRecords();
    return Promise.all(records.map((profile) => this.summary(profile)));
  }

  async detail(profile: ProfileRecord): Promise<ProfileDetail> {
    const [summary, exclusions] = await Promise.all([
      this.summary(profile),
      this.exclusions(profile.id),
    ]);
    return { ...summary, exclusions };
  }

  async excludedMediaIds(profileId: number): Promise<Set<number>> {
    const rows = await this.db
      .select({ mediaItemId: profileTitleExclusions.mediaItemId })
      .from(profileTitleExclusions)
      .where(eq(profileTitleExclusions.profileId, profileId));
    return new Set(rows.map((row) => row.mediaItemId));
  }

  async isMediaVisible(
    profile: ProfileRecord,
    media: { id: number; type: "movie" | "tv"; contentRating?: string | null },
  ): Promise<boolean> {
    if (!profile.isChild) {
      const row = await this.db.query.profileTitleExclusions.findFirst({
        where: and(
          eq(profileTitleExclusions.profileId, profile.id),
          eq(profileTitleExclusions.mediaItemId, media.id),
        ),
      });
      return !row;
    }
    const excluded = await this.db.query.profileTitleExclusions.findFirst({
      where: and(
        eq(profileTitleExclusions.profileId, profile.id),
        eq(profileTitleExclusions.mediaItemId, media.id),
      ),
    });
    if (excluded) return false;
    return profileAllowsContentRating(profile, media.type, media.contentRating);
  }

  async canAccessMedia(profile: ProfileRecord, mediaId: number): Promise<boolean> {
    const item = await this.db.query.mediaItems.findFirst({
      columns: { id: true, type: true, contentRating: true },
      where: eq(mediaItems.id, mediaId),
    });
    if (!item) return false;
    return this.isMediaVisible(profile, item);
  }

  async getFileMediaId(
    fileId: number,
    type: "movie" | "episode",
  ): Promise<number | null> {
    if (type === "movie") {
      const row = await this.db
        .select({ mediaId: movieFiles.mediaItemId })
        .from(movieFiles)
        .where(eq(movieFiles.id, fileId))
        .limit(1)
        .then((rows) => rows[0]);
      return row?.mediaId ?? null;
    } else {
      const row = await this.db
        .select({ mediaId: tvSeasons.mediaItemId })
        .from(tvEpisodes)
        .innerJoin(tvSeasons, eq(tvEpisodes.seasonId, tvSeasons.id))
        .where(eq(tvEpisodes.id, fileId))
        .limit(1)
        .then((rows) => rows[0]);
      return row?.mediaId ?? null;
    }
  }

  async canAccessFile(
    profile: ProfileRecord,
    fileId: number,
    type: "movie" | "episode",
  ): Promise<boolean> {
    const mediaId = await this.getFileMediaId(fileId, type);
    return mediaId != null ? this.canAccessMedia(profile, mediaId) : false;
  }
}
