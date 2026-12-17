import { TvPoster } from "@/components/tv/tv-poster";
import type { ContinueWatchingItem } from "@/lib/api";
import { routes } from "@/lib/routes";

export function ContinuePoster({ item, layout, priority, inlineEpisode = false, homeShelf = false }: {
  item: ContinueWatchingItem;
  layout?: "row" | "grid" | "landscape";
  priority?: boolean;
  inlineEpisode?: boolean;
  homeShelf?: boolean;
}) {
  const episodeInTitle = (inlineEpisode || layout === "landscape") && item.subtitle;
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
      homeShelf={homeShelf}
      priority={priority}
      progress={item.percent}
      subtitle={episodeInTitle ? undefined : item.subtitle}
    />
  );
}
