import { and, desc, eq, sql } from "drizzle-orm";
import type { MediaType } from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import { favorites, mediaItems } from "../db/schema.js";
import type { TileMediaItem } from "./media-list.js";
import {
  DEFAULT_PROFILE_ID,
  profileVisibilitySql,
  type ProfileRecord,
} from "./profiles.js";

/** The mediaItems columns list tiles need — mirrors TILE_COLUMNS for the
 * lower-level select() joins used here. */
const tileSelect = {
  id: mediaItems.id,
  libraryId: mediaItems.libraryId,
  title: mediaItems.title,
  year: mediaItems.year,
  posterPath: mediaItems.posterPath,
  backdropPath: mediaItems.backdropPath,
  type: mediaItems.type,
  contentRating: mediaItems.contentRating,
} as const;

export async function isFavorite(
  db: DatabaseInstance,
  profileId: number,
  mediaItemId: number,
): Promise<boolean> {
  const row = await db.query.favorites.findFirst({
    where: and(
      eq(favorites.profileId, profileId),
      eq(favorites.mediaItemId, mediaItemId),
    ),
  });
  return Boolean(row);
}

export async function addFavorite(
  db: DatabaseInstance,
  profileId: number,
  mediaItemId: number,
): Promise<void> {
  const item = await db.query.mediaItems.findFirst({
    where: eq(mediaItems.id, mediaItemId),
  });
  if (!item) {
    throw new Error("Media item not found");
  }

  const existing = await db.query.favorites.findFirst({
    where: and(
      eq(favorites.profileId, profileId),
      eq(favorites.mediaItemId, mediaItemId),
    ),
  });
  if (existing) return;

  await db.insert(favorites).values({ profileId, mediaItemId });
}

export async function removeFavorite(
  db: DatabaseInstance,
  profileId: number,
  mediaItemId: number,
): Promise<void> {
  await db
    .delete(favorites)
    .where(
      and(
        eq(favorites.profileId, profileId),
        eq(favorites.mediaItemId, mediaItemId),
      ),
    );
}

export async function listFavorites(
  db: DatabaseInstance,
  options: {
    page?: number;
    limit?: number;
    type?: MediaType;
    profile?: ProfileRecord;
  } = {},
): Promise<{
  items: TileMediaItem[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}> {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(100, Math.max(1, options.limit ?? 48));
  const offset = (page - 1) * limit;
  const profileId = options.profile?.id ?? DEFAULT_PROFILE_ID;

  const conditions = [eq(favorites.profileId, profileId)];
  if (options.type) {
    conditions.push(eq(mediaItems.type, options.type));
  }
  if (options.profile) {
    const visibility = profileVisibilitySql(options.profile);
    if (visibility) conditions.push(visibility);
  }
  const whereClause = and(...conditions);

  const [items, totalResult] = await Promise.all([
    db
      .select(tileSelect)
      .from(favorites)
      .innerJoin(mediaItems, eq(favorites.mediaItemId, mediaItems.id))
      .where(whereClause)
      .orderBy(desc(favorites.createdAt), desc(favorites.id))
      .limit(limit)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)` })
      .from(favorites)
      .innerJoin(mediaItems, eq(favorites.mediaItemId, mediaItems.id))
      .where(whereClause),
  ]);

  const total = totalResult[0]?.count ?? 0;

  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export async function listRecentFavorites(
  db: DatabaseInstance,
  limit = 12,
  profile?: ProfileRecord,
): Promise<TileMediaItem[]> {
  const profileId = profile?.id ?? DEFAULT_PROFILE_ID;
  const conditions = [eq(favorites.profileId, profileId)];
  if (profile) {
    const visibility = profileVisibilitySql(profile);
    if (visibility) conditions.push(visibility);
  }
  return db
    .select(tileSelect)
    .from(favorites)
    .innerJoin(mediaItems, eq(favorites.mediaItemId, mediaItems.id))
    .where(and(...conditions))
    .orderBy(desc(favorites.createdAt), desc(favorites.id))
    .limit(limit);
}
