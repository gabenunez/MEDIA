import { inArray } from "drizzle-orm";
import type { DatabaseInstance } from "../db/index.js";
import { watchProgress } from "../db/schema.js";
import { listContinueWatching, type ContinueWatchingEntry } from "./home-rows.js";
import type { ProfileRecord } from "./profiles.js";

export interface WatchStatusProfile {
  id: number;
  name: string;
  avatarColor: string;
  avatarPath: string | null;
  isChild: boolean;
}

export interface WatchStatusItem extends ContinueWatchingEntry {
  profile: WatchStatusProfile;
  updatedAt: string | null;
}

export interface WatchStatusSnapshot {
  profilesIncluded: boolean;
  activityWindowMs: number;
  items: WatchStatusItem[];
}

function toWatchProfile(profile: ProfileRecord): WatchStatusProfile {
  return {
    id: profile.id,
    name: profile.name,
    avatarColor: profile.avatarColor,
    avatarPath: profile.avatarPath ?? null,
    isChild: profile.isChild,
  };
}

/** Active playback progress across profiles, newest first. */
export async function listWatchStatus(
  db: DatabaseInstance,
  profiles: ProfileRecord[],
  options: {
    profilesIncluded: boolean;
    perProfileLimit?: number;
    activeWithinMs?: number;
    nowMs?: number;
  },
): Promise<WatchStatusSnapshot> {
  const perProfileLimit = Math.min(100, Math.max(1, options.perProfileLimit ?? 100));
  const activityWindowMs = Math.max(1, options.activeWithinMs ?? 30_000);
  const nowMs = options.nowMs ?? Date.now();
  const activeCutoff = nowMs - activityWindowMs;
  const batches = await Promise.all(
    profiles.map(async (profile) => {
      const { items } = await listContinueWatching(db, {
        page: 1,
        limit: perProfileLimit,
        exactTotal: false,
        profile,
      });
      const publicProfile = toWatchProfile(profile);
      return items.map((item) => ({ ...item, profile: publicProfile }));
    }),
  );

  const rows = batches.flat();
  const progressIds = [...new Set(rows.map((item) => item.id))];
  const progressRows = progressIds.length > 0
    ? await db.query.watchProgress.findMany({
        columns: { id: true, updatedAt: true },
        where: inArray(watchProgress.id, progressIds),
      })
    : [];
  const updatedAtById = new Map(
    progressRows.map((row) => [row.id, row.updatedAt.toISOString()]),
  );

  const items: WatchStatusItem[] = rows
    .map((item) => ({
      ...item,
      updatedAt: updatedAtById.get(item.id) ?? null,
    }))
    .filter((item) => {
      const updatedAt = item.updatedAt ? Date.parse(item.updatedAt) : Number.NaN;
      return Number.isFinite(updatedAt) && updatedAt >= activeCutoff && updatedAt <= nowMs + 60_000;
    })
    .sort((left, right) => {
      const leftAt = left.updatedAt ? Date.parse(left.updatedAt) : 0;
      const rightAt = right.updatedAt ? Date.parse(right.updatedAt) : 0;
      return rightAt - leftAt || right.id - left.id;
    });

  return {
    profilesIncluded: options.profilesIncluded,
    activityWindowMs,
    items,
  };
}
