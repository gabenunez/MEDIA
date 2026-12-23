import { eq, sql } from "drizzle-orm";
import type { DatabaseInstance } from "../db/index.js";
import { libraries, mediaItems } from "../db/schema.js";
import { profileVisibilitySql, type ProfileRecord } from "./profiles.js";

export async function getLibraryItemCounts(
  db: DatabaseInstance,
  profile?: ProfileRecord,
): Promise<Map<number, number>> {
  const visibleWhere = profile ? profileVisibilitySql(profile) : undefined;
  const rows = await db
    .select({
      libraryId: mediaItems.libraryId,
      count: sql<number>`count(*)`,
    })
    .from(mediaItems)
    .where(visibleWhere)
    .groupBy(mediaItems.libraryId);

  return new Map(rows.map((row) => [row.libraryId, row.count]));
}

export async function listLibrariesWithCounts(
  db: DatabaseInstance,
  profile?: ProfileRecord,
) {
  const [librariesList, counts] = await Promise.all([
    db.query.libraries.findMany(),
    getLibraryItemCounts(db, profile),
  ]);

  return librariesList.map((lib) => ({
    id: lib.id,
    name: lib.name,
    type: lib.type,
    path: profile?.isChild ? "" : lib.path,
    itemCount: counts.get(lib.id) ?? 0,
    lastScannedAt: lib.lastScannedAt?.toISOString() ?? null,
  }));
}
