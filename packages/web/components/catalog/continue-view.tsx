"use client";

import { api, type ContinueWatchingItem } from "@/lib/api";
import type { PaginatedPageData } from "@/lib/server-api";
import { routes } from "@/lib/routes";
import { CatalogList } from "@/components/catalog/catalog-list";
import { ContinuePoster } from "@/components/catalog/continue-poster";
import { useDocumentTitle } from "@/lib/use-document-title";

export function ContinueView({
  initialPage,
}: {
  initialPage?: PaginatedPageData<ContinueWatchingItem> | null;
}) {
  useDocumentTitle("Continue Watching");
  return (
    <CatalogList
      title="Continue Watching"
      initialPage={initialPage}
      loadPage={api.getContinueWatching}
      describe={(total) => total ? `${total} in progress` : undefined}
      empty="Nothing in progress yet."
      emptyAction={{ href: routes.home(), label: "Browse home" }}
      renderItem={(item, index) => <ContinuePoster key={item.id} item={item} layout="grid" priority={index < 8} fillArtwork />}
    />
  );
}
