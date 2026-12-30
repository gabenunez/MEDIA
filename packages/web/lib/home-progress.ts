import { isWatchCompleted } from "@media-app/shared";
import type { ContinueWatchingItem, HomeData } from "./api";
import {
  markApiCacheStale,
  peekApiCache,
  updateApiCache,
} from "./api-cache";
import {
  orderedSeriesEpisodes,
  type PlaybackMediaDetail,
  type TvEpisodeSummary,
} from "./playback-utils";

export type HomeProgressMedia = PlaybackMediaDetail & {
  type?: "movie" | "tv";
  year?: number | null;
  logoPath?: string | null;
  logoDataUrl?: string | null;
  logoSize?: { width: number; height: number } | null;
};

export interface HomeProgressContext {
  type: "movie" | "episode";
  fileId: number;
  mediaId: number;
  positionMs: number;
  durationMs?: number | null;
  completed?: boolean;
  media?: HomeProgressMedia | null;
  title?: string | null;
  posterPath?: string | null;
  backdropPath?: string | null;
}

type EpisodeWithProgress = TvEpisodeSummary & {
  watchProgress?: { positionMs: number; durationMs?: number | null } | null;
};

function episodeSubtitle(episode: TvEpisodeSummary, seasonNumber: number): string {
  const name = episode.title?.trim() || `Episode ${episode.episodeNumber}`;
  return `S${seasonNumber}E${episode.episodeNumber} · ${name}`;
}

function episodeContext(
  media: HomeProgressMedia | null | undefined,
  fileId: number,
): { episode: EpisodeWithProgress; seasonNumber: number } | null {
  for (const season of media?.seasons ?? []) {
    const episode = season.episodes.find((entry) => entry.id === fileId);
    if (episode) return { episode: episode as EpisodeWithProgress, seasonNumber: season.seasonNumber };
  }
  return null;
}

function nextPlayableEpisode(
  media: HomeProgressMedia,
  currentFileId: number,
): { episode: EpisodeWithProgress; seasonNumber: number; positionMs: number; durationMs: number } | null {
  const ordered = orderedSeriesEpisodes(media.seasons ?? [])
    .map((entry) => ({
      ...entry,
      episode: entry.episode as EpisodeWithProgress,
    }));
  const current = ordered.find((entry) => entry.episode.id === currentFileId);
  if (!current) return null;

  for (const entry of ordered) {
    if (
      entry.seasonNumber < current.seasonNumber ||
      (entry.seasonNumber === current.seasonNumber &&
        entry.episode.episodeNumber <= current.episode.episodeNumber)
    ) {
      continue;
    }
    const progress = entry.episode.watchProgress;
    const durationMs = progress?.durationMs ?? entry.episode.durationMs ?? 1;
    const positionMs = progress?.positionMs ?? 0;
    if (isWatchCompleted(positionMs, durationMs)) continue;
    return { ...entry, positionMs, durationMs };
  }
  return null;
}

function spotlightMediaId(data: HomeData): number | null {
  return data.continueWatching[0]?.mediaId ?? data.recentlyAdded[0]?.id ?? data.favorites[0]?.id ?? null;
}

function progressForNewSpotlight(
  data: HomeData,
  previousMediaId: number | null,
  context: HomeProgressContext,
) {
  const nextMediaId = spotlightMediaId(data);
  if (nextMediaId === previousMediaId) return data;

  const media = context.media && (context.media.id ?? context.mediaId) === nextMediaId
    ? context.media
    : nextMediaId != null
      ? peekApiCache<HomeProgressMedia>(`media:${nextMediaId}`, { allowStale: true })
      : null;
  const logoPath = media?.logoPath ?? null;
  const logoDataUrl = media?.logoDataUrl ?? null;
  const logoSize = media?.logoSize ?? null;
  return {
    ...data,
    spotlightLogoPath: logoPath,
    spotlightLogoDataUrl: logoDataUrl,
    spotlightLogoSize: logoSize,
    nextEpisodeLogoPath: logoPath,
    nextEpisodeLogoDataUrl: logoDataUrl,
    nextEpisodeLogoSize: logoSize,
  };
}

/** Patch the Continue Watching spotlight immediately from the player's progress state. */
export function applyHomeProgress(data: HomeData, context: HomeProgressContext): HomeData {
  const mediaId = context.mediaId || context.media?.id;
  if (!mediaId) return data;
  const media = context.media;
  const sameItem = context.type === "episode"
    ? (item: ContinueWatchingItem) => item.itemType === "episode" && item.mediaId === mediaId
    : (item: ContinueWatchingItem) =>
        item.itemType === "movie" && (item.itemId === context.fileId || item.mediaId === mediaId);
  const existing = data.continueWatching.find(sameItem);
  const current = context.type === "episode" ? episodeContext(media, context.fileId) : null;
  const durationMs = Math.max(
    1,
    context.durationMs ?? current?.episode.durationMs ?? existing?.durationMs ?? 0,
  );
  const completed = Boolean(context.completed) || isWatchCompleted(context.positionMs, durationMs);

  let entry: ContinueWatchingItem | null = null;
  if (context.type === "movie") {
    if (!completed) {
      entry = {
        id: existing?.id ?? -mediaId,
        itemType: "movie",
        itemId: context.fileId,
        mediaId,
        title: media?.title ?? context.title ?? existing?.title ?? "Untitled",
        posterPath: media?.posterPath ?? context.posterPath ?? existing?.posterPath ?? null,
        backdropPath: media?.backdropPath ?? context.backdropPath ?? existing?.backdropPath ?? null,
        year: media?.year ?? existing?.year ?? null,
        positionMs: context.positionMs,
        durationMs,
        percent: Math.min(100, (context.positionMs / durationMs) * 100),
      };
    }
  } else {
    if (completed) {
      const next = media ? nextPlayableEpisode(media, context.fileId) : null;
      if (next) {
        entry = {
          id: existing?.id ?? -mediaId,
          itemType: "episode",
          itemId: next.episode.id,
          mediaId,
          title: media?.title ?? existing?.title ?? context.title ?? "Untitled",
          subtitle: episodeSubtitle(next.episode, next.seasonNumber),
          posterPath: next.episode.stillPath ?? media?.posterPath ?? existing?.posterPath ?? null,
          backdropPath: next.episode.stillPath ?? media?.backdropPath ?? existing?.backdropPath ?? null,
          seriesBackdropPath: media?.backdropPath ?? existing?.seriesBackdropPath ?? null,
          year: media?.year ?? existing?.year ?? null,
          positionMs: next.positionMs,
          durationMs: next.durationMs,
          percent: Math.min(100, (next.positionMs / next.durationMs) * 100),
        };
      }
    } else if (current || existing?.itemId === context.fileId) {
      const episode = current?.episode;
      entry = {
        id: existing?.id ?? -mediaId,
        itemType: "episode",
        itemId: context.fileId,
        mediaId,
        title: media?.title ?? existing?.title ?? context.title ?? "Untitled",
        subtitle: current
          ? episodeSubtitle(episode!, current.seasonNumber)
          : existing?.subtitle,
        posterPath: episode?.stillPath ?? media?.posterPath ?? existing?.posterPath ?? null,
        backdropPath: episode?.stillPath ?? media?.backdropPath ?? existing?.backdropPath ?? null,
        seriesBackdropPath: media?.backdropPath ?? existing?.seriesBackdropPath ?? null,
        year: media?.year ?? existing?.year ?? null,
        positionMs: context.positionMs,
        durationMs,
        percent: Math.min(100, (context.positionMs / durationMs) * 100),
      };
    }
  }

  if (!entry && !existing) return data;

  const previousSpotlight = spotlightMediaId(data);
  const remaining = data.continueWatching.filter((item) => !sameItem(item));
  const continueWatching = entry ? [entry, ...remaining].slice(0, 12) : remaining;
  const latest = continueWatching[0] ?? null;
  const nextData: HomeData = {
    ...data,
    continueWatching,
    recentPlay: latest
      ? { type: latest.itemType, fileId: latest.itemId, mediaId: latest.mediaId }
      : null,
    tvShelfPriority: "continueWatching",
  };
  return progressForNewSpotlight(nextData, previousSpotlight, context);
}

let pendingContext: HomeProgressContext | null = null;
let progressRevision = 0;
const pendingSaves = new Set<Promise<unknown>>();

/** Apply the player's latest state to Home before the navigation paints. */
export function recordOptimisticHomeProgress(context: HomeProgressContext): void {
  pendingContext = context;
  progressRevision += 1;
  updateApiCache<HomeData>("home", (current) => applyHomeProgress(current, context));
  markApiCacheStale("home");
}

export function trackHomeProgressSave<T>(promise: Promise<T>): Promise<T> {
  const settled = promise.then(
    () => undefined,
    () => undefined,
  ).finally(() => {
    pendingSaves.delete(settled);
  });
  pendingSaves.add(settled);
  return promise;
}

/** Wait for in-flight progress writes so a Home refresh cannot read stale DB state. */
export async function settleHomeProgressSaves(): Promise<number> {
  while (pendingSaves.size) {
    await Promise.all([...pendingSaves]);
  }
  return progressRevision;
}

export function reconcileServerHomeProgress(data: HomeData, revisionAtStart: number): HomeData {
  if (revisionAtStart === progressRevision) {
    pendingContext = null;
    return data;
  }
  return pendingContext ? applyHomeProgress(data, pendingContext) : data;
}

export function applyPendingHomeProgress(data: HomeData | null): HomeData | null {
  if (!data || !pendingContext) return data;
  return applyHomeProgress(data, pendingContext);
}

export function hasPendingHomeProgress(): boolean {
  return pendingContext !== null;
}

export function clearPendingHomeProgress(): void {
  pendingContext = null;
  progressRevision += 1;
}

export function resetHomeProgressForTests(): void {
  pendingContext = null;
  progressRevision = 0;
  pendingSaves.clear();
}
