import { TvPoster } from "@/components/tv/tv-poster";
import type { ContinueWatchingItem } from "@/lib/api";
import { routes } from "@/lib/routes";

export function ContinuePoster({ item, layout, priority }: {
  item: ContinueWatchingItem;
  layout?: "row" | "grid";
  priority?: boolean;
}) {
  return (
    <TvPoster
      item={{
        id: item.mediaId,
        libraryId: 0,
        title: item.title,
        type: item.itemType === "movie" ? "movie" : "tv",
        year: item.year,
        posterPath: item.posterPath,
        backdropPath: item.backdropPath,
      }}
      href={routes.watch(item.itemType, item.itemId, item.mediaId)}
      layout={layout}
      priority={priority}
      progress={item.percent}
      subtitle={item.subtitle}
    />
  );
}
