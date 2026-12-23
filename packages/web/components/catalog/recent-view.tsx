"use client";

import { api, type MediaItem } from "@/lib/api";
import type { PaginatedPageData } from "@/lib/server-api";
import { routes } from "@/lib/routes";
import { CatalogList } from "@/components/catalog/catalog-list";
import { TvPoster } from "@/components/tv/tv-poster";
import { useDocumentTitle } from "@/lib/use-document-title";

export function RecentView({ initialPage }: { initialPage?: PaginatedPageData<MediaItem> | null }) {
  useDocumentTitle("Recently Added");
  return (
    <CatalogList
      title="Recently Added"
      initialPage={initialPage}
      loadPage={api.getRecentlyAdded}
      describe={(total) => total ? `${total} titles` : undefined}
      empty="Nothing here yet."
      emptyAction={{ href: routes.settingsSection("media-libraries"), label: "Open settings" }}
      renderItem={(item, index) => <TvPoster key={item.id} item={item} layout="grid" priority={index < 8} />}
    />
  );
}
