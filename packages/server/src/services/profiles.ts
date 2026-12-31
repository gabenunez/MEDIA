import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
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

export function isOwnerProfile(profile: { id: number } | null | undefined): boolean {
  return profile?.id === DEFAULT_PROFILE_ID;
}
const PROFILE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const PROFILE_SECRET_FILENAME = "profile_secret";
const PROFILE_SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

interface ParsedProfileCookie {
  id: number;
  signed: boolean;
}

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
  defaultLanguage: string;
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

function readProfileSecret(secretPath: string): Buffer | null {
  try {
    const existing = fs.readFileSync(secretPath, "utf-8").trim();
    if (!/^[a-f0-9]{64}$/i.test(existing)) return null;
    try {
      fs.chmodSync(secretPath, 0o600);
    } catch {
      // Best effort on filesystems without POSIX modes.
    }
    return Buffer.from(existing, "hex");
  } catch {
    return null;
  }
}

function loadOrCreateProfileSecret(dataDir?: string): Buffer | null {
  if (!dataDir) return null;
  const secretPath = path.join(dataDir, PROFILE_SECRET_FILENAME);
  const existing = readProfileSecret(secretPath);
  if (existing) return existing;

  fs.mkdirSync(dataDir, { recursive: true });
  const secret = crypto.randomBytes(32);
  const temporary = path.join(
    dataDir,
    `${PROFILE_SECRET_FILENAME}.${crypto.randomBytes(8).toString("hex")}.tmp`,
  );
  fs.writeFileSync(temporary, secret.toString("hex"), { mode: 0o600, flag: "wx" });
  try {
    fs.renameSync(temporary, secretPath);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  try {
    fs.chmodSync(secretPath, 0o600);
  } catch {
    // Best effort on filesystems without POSIX modes.
  }
  return secret;
}

function profileSignature(profileId: number, secret: Buffer): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`media-profile:v1\0${profileId}`)
    .digest("base64url");
}

export function profileCookieValue(profileId: number, secret: Buffer): string {
  return `${profileId}.${profileSignature(profileId, secret)}`;
}

function readProfileCookie(
  request: FastifyRequest,
  secret: Buffer | null,
): ParsedProfileCookie | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName !== PROFILE_COOKIE) continue;
    let value: string;
    try {
      value = decodeURIComponent(rest.join("="));
    } catch {
      return null;
    }
    if (/^[1-9]\d{0,9}$/.test(value)) {
      const id = Number.parseInt(value, 10);
      return Number.isSafeInteger(id) && id > 0 ? { id, signed: false } : null;
    }
    const match = /^([1-9]\d{0,9})\.([A-Za-z0-9_-]{43})$/.exec(value);
    if (!match || !secret) return null;
    const id = Number.parseInt(match[1]!, 10);
    const signature = match[2]!;
    if (!Number.isSafeInteger(id) || id <= 0 || !PROFILE_SIGNATURE_PATTERN.test(signature)) {
      return null;
    }
    const expected = profileSignature(id, secret);
    const actualBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (
      actualBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(actualBuffer, expectedBuffer)
    ) {
      return null;
    }
    return { id, signed: true };
  }
  return null;
}

export function profileCookie(
  profileId: number,
  secure = false,
  secret: Buffer | null = null,
): string {
  const value = secret ? profileCookieValue(profileId, secret) : String(profileId);
  return `${PROFILE_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${PROFILE_COOKIE_MAX_AGE_SECONDS}${secure ? "; Secure" : ""}`;
}

function leastPrivilegedProfile(configured: ProfileRecord[]): ProfileRecord | null {
  if (configured.length === 0) return null;
  return [...configured].sort((left, right) => {
    if (left.isChild !== right.isChild) return left.isChild ? -1 : 1;
    if (left.isChild && right.isChild) {
      if (left.hideUnrated !== right.hideUnrated) return left.hideUnrated ? -1 : 1;
      const movie = movieRatingRank(left.movieRatingLimit) - movieRatingRank(right.movieRatingLimit);
      if (movie !== 0) return movie;
      const tv = tvRatingRank(left.tvRatingLimit) - tvRatingRank(right.tvRatingLimit);
      if (tv !== 0) return tv;
    }
    const owner = (profile: ProfileRecord) => profile.id === DEFAULT_PROFILE_ID ? 1 : 0;
    return owner(left) - owner(right) || left.id - right.id;
  })[0] ?? null;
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
    defaultLanguage: profile.defaultLanguage,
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
  private readonly signingSecret: Buffer | null;

  constructor(private readonly db: DatabaseInstance, dataDir?: string) {
    this.signingSecret = loadOrCreateProfileSecret(dataDir);
  }

  isSelected(
    request: FastifyRequest,
    profile?: Pick<ProfileRecord, "id" | "pinHash"> | null,
  ): boolean {
    const cookie = readProfileCookie(request, this.signingSecret);
    if (!cookie) return false;
    if (cookie.signed) return !profile || profile.id === cookie.id;
    return Boolean(profile && profile.id === cookie.id && !profile.pinHash);
  }

  cookieFor(profileId: number, secure = false): string {
    return profileCookie(profileId, secure, this.signingSecret);
  }

  async get(profileId: number): Promise<ProfileRecord | null> {
    return (
      (await this.db.query.profiles.findFirst({
        where: eq(profiles.id, profileId),
      })) ?? null
    );
  }

  async current(request: FastifyRequest): Promise<ProfileRecord> {
    const cookie = readProfileCookie(request, this.signingSecret);
    const requestedProfile = cookie ? await this.get(cookie.id) : null;
    if (
      requestedProfile?.isConfigured &&
      (cookie?.signed || !requestedProfile.pinHash)
    ) {
      return requestedProfile;
    }

    const configured = await this.db.query.profiles.findMany({
      where: eq(profiles.isConfigured, true),
      orderBy: [profiles.id],
    });
    const fallbackConfigured = leastPrivilegedProfile(configured);
    if (fallbackConfigured) return fallbackConfigured;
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
