import { TvPoster } from "@/components/tv/tv-poster";
import { TvRow } from "@/components/tv/tv-row";
import type { MediaItem } from "@/lib/api";

export function MediaRow({ title, items }: { title: string; items: MediaItem[] }) {
  if (!items.length) return null;
  return (
    <TvRow title={title} prefetchItems={items}>
      {items.map((item) => <TvPoster key={item.id} item={item} />)}
    </TvRow>
  );
}
