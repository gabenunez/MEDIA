import { TvPoster } from "@/components/tv/tv-poster";
import type { ContinueWatchingItem } from "@/lib/api";
import { routes } from "@/lib/routes";
import { canResumePlayback, formatWatchLength } from "@/lib/utils";

export function ContinuePoster({ item, layout, priority, homeShelf = false, showTimeLeft = false, fillArtwork = false }: {
  item: ContinueWatchingItem;
  layout?: "row" | "grid" | "landscape";
  priority?: boolean;
  homeShelf?: boolean;
  showTimeLeft?: boolean;
  fillArtwork?: boolean;
}) {
  const episodeInTitle = !showTimeLeft && layout === "landscape" && item.subtitle;
  const timeLeft = showTimeLeft && canResumePlayback(item.positionMs, item.durationMs) && item.durationMs
    ? `${formatWatchLength(item.durationMs - item.positionMs)} left`
    : undefined;
  const episode = timeLeft ? item.subtitle?.split(" · ")[0] : item.subtitle;
  const caption = showTimeLeft ? [episode, timeLeft].filter(Boolean).join(" · ") || undefined : item.subtitle;
  return (
    <TvPoster
      item={{
        id: item.mediaId,
        libraryId: 0,
        title: episodeInTitle ? `${item.title} · ${item.subtitle}` : item.title,
        type: item.itemType === "movie" ? "movie" : "tv",
        year: item.year,
        posterPath: item.posterPath,
        backdropPath: item.backdropPath,
      }}
      href={routes.watch(item.itemType, item.itemId, item.mediaId)}
      layout={layout}
      artworkFit={fillArtwork ? "cover" : "contain"}
      homeShelf={homeShelf}
      priority={priority}
      progress={item.percent}
      subtitle={episodeInTitle ? undefined : caption}
    />
  );
}
