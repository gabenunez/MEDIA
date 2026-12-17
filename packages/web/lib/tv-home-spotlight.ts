import type { ContinueWatchingItem, MediaItem } from "@/lib/api";
import { routes } from "@/lib/routes";
import { canResumePlayback, formatWatchLength } from "@/lib/utils";

export function selectTvHomeSpotlight(
  inProgress: ContinueWatchingItem | undefined,
  latest: MediaItem | undefined,
  favorite: MediaItem | undefined,
  nextEpisodeLogoPath?: string | null,
  nextEpisodeLogoDataUrl?: string | null,
  nextEpisodeLogoSize?: { width: number; height: number } | null,
) {
  if (inProgress) {
    const episode = inProgress.itemType === "episode";
    const { positionMs, durationMs } = inProgress;
    const canResume = canResumePlayback(positionMs, durationMs);
    const nextEpisode = episode && !canResume;
    const progress = canResume && durationMs
      ? {
          percent: (positionMs / durationMs) * 100,
          timeLeft: `${formatWatchLength(durationMs - positionMs)} left`,
        }
      : null;

    return {
      mediaId: inProgress.mediaId,
      title: inProgress.title,
      year: inProgress.year,
      posterPath: inProgress.posterPath,
      backdropPath: inProgress.backdropPath,
      seriesBackdropPath: inProgress.seriesBackdropPath,
      logoPath: nextEpisode ? nextEpisodeLogoPath : null,
      logoDataUrl: nextEpisode ? nextEpisodeLogoDataUrl : null,
      logoSize: nextEpisode ? nextEpisodeLogoSize : null,
      subtitle: inProgress.subtitle,
      kind: episode ? "Series" : "Movie",
      heading: nextEpisode ? "Next episode" : "Continue watching",
      action: canResume ? "Resume" : episode ? "Play episode" : "Play",
      href: routes.watch(inProgress.itemType, inProgress.itemId, inProgress.mediaId),
      detailsHref: routes.media(inProgress.mediaId),
      progress,
    };
  }

  const item = latest ?? favorite;
  if (!item) return null;
  return {
    mediaId: item.id,
    title: item.title,
    year: item.year,
    posterPath: item.posterPath,
    backdropPath: item.backdropPath,
    seriesBackdropPath: null,
    logoPath: null,
    logoDataUrl: null,
    logoSize: null,
    subtitle: null,
    kind: item.type === "tv" ? "Series" : "Movie",
    heading: latest ? "Recently added" : "From your favorites",
    action: "View title",
    href: routes.media(item.id),
    detailsHref: null,
    progress: null,
  };
}

export type TvHomeSpotlightData = NonNullable<ReturnType<typeof selectTvHomeSpotlight>>;
