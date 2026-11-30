import { cacheLife, cacheTag } from "next/cache";
import { HOME_CATALOG_CACHE_TAG, mediaPageCacheTag } from "@media-app/shared";
import { mediaCacheLife } from "@/lib/catalog-cache";
import { MediaRow } from "@/components/media-row";
import { fetchRelatedMedia } from "@/lib/server-api";
import type { MediaItem } from "@/lib/api";

export async function MediaRelatedServer({
  mediaId,
  mediaType,
}: {
  mediaId: number;
  mediaType: "movie" | "tv";
}) {
  try {
    return await CachedRelated({ mediaId, mediaType });
  } catch {
    return null;
  }
}

async function CachedRelated({
  mediaId,
  mediaType,
}: {
  mediaId: number;
  mediaType: "movie" | "tv";
}) {
  "use cache";
  cacheLife(mediaCacheLife);
  cacheTag(mediaPageCacheTag(mediaId));
  cacheTag(HOME_CATALOG_CACHE_TAG);
  const items = (await fetchRelatedMedia(mediaId)) as unknown as MediaItem[];
  if (!items.length) return null;

  const title =
    mediaType === "movie"
      ? "More films in your library"
      : "More series in your library";

  return <div className="related-catalog-row"><MediaRow title={title} items={items} /></div>;
}
