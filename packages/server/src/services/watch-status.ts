import { and, inArray } from "drizzle-orm";
import type { DatabaseInstance } from "../db/index.js";
import {
  mediaItems,
  movieFiles,
  profileTitleExclusions,
  tvEpisodes,
  tvSeasons,
  watchProgress,
} from "../db/schema.js";
import { listContinueWatching, type ContinueWatchingEntry } from "./home-rows.js";
import { profileAllowsMedia, type ProfileRecord } from "./profiles.js";
import type { PlaybackPresenceSession, PlaybackPresenceState } from "./playback-presence.js";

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
  playbackState: PlaybackPresenceState | null;
  presenceUpdatedAt: string | null;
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

type OpenPlaybackPresence = {
  profileId: number;
  itemType: "movie" | "episode";
  itemId: number;
  state: PlaybackPresenceState;
  lastSeenAtMs: number;
};

function playbackPresenceKey(
  profileId: number,
  itemType: "movie" | "episode",
  itemId: number,
): string {
  return `${profileId}:${itemType}:${itemId}`;
}

/**
 * Open watch pages do not always have a saved progress row yet. Resolve those
 * sessions directly so a newly opened title still appears while paused.
 */
async function loadOpenPlaybackEntries(
  db: DatabaseInstance,
  presenceByKey: Map<string, OpenPlaybackPresence>,
  existingKeys: Set<string>,
  profiles: ProfileRecord[],
): Promise<Array<ContinueWatchingEntry & { profile: WatchStatusProfile }>> {
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const missing = [...presenceByKey.entries()]
    .filter(([key, session]) => !existingKeys.has(key) && profileById.has(session.profileId))
    .map(([, session]) => session);
  if (missing.length === 0) return [];

  const movieIds = [...new Set(
    missing.filter((session) => session.itemType === "movie").map((session) => session.itemId),
  )];
  const episodeIds = [...new Set(
    missing.filter((session) => session.itemType === "episode").map((session) => session.itemId),
  )];
  const profileIds = [...new Set(missing.map((session) => session.profileId))];

  const [movies, episodes, exclusions, progressRows] = await Promise.all([
    movieIds.length > 0
      ? db.query.movieFiles.findMany({ where: inArray(movieFiles.id, movieIds) })
      : Promise.resolve([]),
    episodeIds.length > 0
      ? db.query.tvEpisodes.findMany({ where: inArray(tvEpisodes.id, episodeIds) })
      : Promise.resolve([]),
    db.query.profileTitleExclusions.findMany({
      where: inArray(profileTitleExclusions.profileId, profileIds),
    }),
    db.query.watchProgress.findMany({
      where: and(
        inArray(watchProgress.profileId, profileIds),
        inArray(watchProgress.itemId, [...new Set([...movieIds, ...episodeIds])]),
      ),
    }),
  ]);

  const seasonIds = [...new Set(episodes.map((episode) => episode.seasonId))];
  const seasons = seasonIds.length > 0
    ? await db.query.tvSeasons.findMany({ where: inArray(tvSeasons.id, seasonIds) })
    : [];
  const mediaIds = [...new Set([
    ...movies.map((file) => file.mediaItemId),
    ...seasons.map((season) => season.mediaItemId),
  ])];
  const mediaRows = mediaIds.length > 0
    ? await db.query.mediaItems.findMany({ where: inArray(mediaItems.id, mediaIds) })
    : [];

  const movieById = new Map(movies.map((file) => [file.id, file]));
  const episodeById = new Map(episodes.map((episode) => [episode.id, episode]));
  const seasonById = new Map(seasons.map((season) => [season.id, season]));
  const mediaById = new Map(mediaRows.map((media) => [media.id, media]));
  const excludedByProfile = new Map<number, Set<number>>();
  for (const row of exclusions) {
    let excluded = excludedByProfile.get(row.profileId);
    if (!excluded) {
      excluded = new Set<number>();
      excludedByProfile.set(row.profileId, excluded);
    }
    excluded.add(row.mediaItemId);
  }
  const progressByKey = new Map(
    progressRows.map((row) => [
      `${row.profileId}:${row.itemType}:${row.itemId}`,
      row,
    ]),
  );

  const entries: Array<ContinueWatchingEntry & { profile: WatchStatusProfile }> = [];
  let syntheticId = -1;
  for (const session of missing) {
    const profile = profileById.get(session.profileId);
    if (!profile) continue;
    const progress = progressByKey.get(
      playbackPresenceKey(session.profileId, session.itemType, session.itemId),
    );
    const excludedIds = excludedByProfile.get(profile.id) ?? new Set<number>();

    if (session.itemType === "movie") {
      const file = movieById.get(session.itemId);
      const media = file ? mediaById.get(file.mediaItemId) : undefined;
      if (!file || !media || !profileAllowsMedia(profile, media, excludedIds)) continue;
      const durationMs = progress?.durationMs ?? file.durationMs ?? 1;
      const positionMs = progress?.positionMs ?? 0;
      entries.push({
        id: progress?.id ?? syntheticId--,
        itemType: "movie",
        itemId: file.id,
        mediaId: media.id,
        title: media.title,
        posterPath: media.posterPath,
        backdropPath: media.backdropPath,
        year: media.year,
        positionMs,
        durationMs,
        percent: Math.min(100, (positionMs / durationMs) * 100),
        profile: toWatchProfile(profile),
      });
      continue;
    }

    const episode = episodeById.get(session.itemId);
    const season = episode ? seasonById.get(episode.seasonId) : undefined;
    const media = season ? mediaById.get(season.mediaItemId) : undefined;
    if (!episode || !season || !media || !profileAllowsMedia(profile, media, excludedIds)) {
      continue;
    }
    const durationMs = progress?.durationMs ?? episode.durationMs ?? 1;
    const positionMs = progress?.positionMs ?? 0;
    entries.push({
      id: progress?.id ?? syntheticId--,
      itemType: "episode",
      itemId: episode.id,
      mediaId: media.id,
      title: media.title,
      subtitle: `S${season.seasonNumber}E${episode.episodeNumber} · ${episode.title}`,
      posterPath: episode.stillPath ?? media.posterPath,
      backdropPath: episode.stillPath ?? media.backdropPath,
      seriesBackdropPath: media.backdropPath,
      year: media.year,
      positionMs,
      durationMs,
      percent: Math.min(100, (positionMs / durationMs) * 100),
      profile: toWatchProfile(profile),
    });
  }
  return entries;
}

/** Open and recently active playback across profiles, newest first. */
export async function listWatchStatus(
  db: DatabaseInstance,
  profiles: ProfileRecord[],
  options: {
    profilesIncluded: boolean;
    perProfileLimit?: number;
    activeWithinMs?: number;
    nowMs?: number;
    openSessions?: PlaybackPresenceSession[];
  },
): Promise<WatchStatusSnapshot> {
  const perProfileLimit = Math.min(100, Math.max(1, options.perProfileLimit ?? 100));
  const activityWindowMs = Math.max(1, options.activeWithinMs ?? 30_000);
  const nowMs = options.nowMs ?? Date.now();
  const activeCutoff = nowMs - activityWindowMs;
  const presenceByKey = new Map<string, OpenPlaybackPresence>();
  for (const session of options.openSessions ?? []) {
    const key = playbackPresenceKey(session.profileId, session.itemType, session.itemId);
    const existing = presenceByKey.get(key);
    if (
      !existing ||
      session.lastSeenAtMs > existing.lastSeenAtMs ||
      (session.lastSeenAtMs === existing.lastSeenAtMs && session.state === "playing")
    ) {
      presenceByKey.set(key, {
        profileId: session.profileId,
        itemType: session.itemType,
        itemId: session.itemId,
        state: session.state,
        lastSeenAtMs: session.lastSeenAtMs,
      });
    }
  }
  const batches = await Promise.all(
    profiles.map(async (profile) => {
      const { items } = await listContinueWatching(db, {
        page: 1,
        limit: perProfileLimit,
        exactTotal: false,
        updatedAfterMs: activeCutoff,
        profile,
      });
      const publicProfile = toWatchProfile(profile);
      return items.map((item) => ({ ...item, profile: publicProfile }));
    }),
  );

  const progressRowsByProfile = batches.flat();
  const existingKeys = new Set(
    progressRowsByProfile.map((item) =>
      playbackPresenceKey(item.profile.id, item.itemType, item.itemId),
    ),
  );
  const openPlaybackRows = await loadOpenPlaybackEntries(
    db,
    presenceByKey,
    existingKeys,
    profiles,
  );
  const rows = [...progressRowsByProfile, ...openPlaybackRows];
  const progressIds = [...new Set(rows.map((item) => item.id).filter((id) => id > 0))];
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
    .map((item) => {
      const updatedAt = updatedAtById.get(item.id) ?? null;
      const presence = presenceByKey.get(
        playbackPresenceKey(item.profile.id, item.itemType, item.itemId),
      );
      return {
        ...item,
        updatedAt,
        playbackState: presence?.state ?? null,
        presenceUpdatedAt: presence ? new Date(presence.lastSeenAtMs).toISOString() : null,
      };
    })
    .filter((item) => {
      if (item.playbackState) return true;
      const updatedAt = item.updatedAt ? Date.parse(item.updatedAt) : Number.NaN;
      return Number.isFinite(updatedAt) && updatedAt >= activeCutoff && updatedAt <= nowMs + 60_000;
    })
    .sort((left, right) => {
      const leftPresence = left.presenceUpdatedAt ? Date.parse(left.presenceUpdatedAt) : 0;
      const rightPresence = right.presenceUpdatedAt ? Date.parse(right.presenceUpdatedAt) : 0;
      if (leftPresence !== rightPresence) return rightPresence - leftPresence;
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
