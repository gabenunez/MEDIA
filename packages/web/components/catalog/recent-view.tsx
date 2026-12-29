"use client";

import { api, type MediaItem } from "@/lib/api";
import type { PaginatedPageData } from "@/lib/server-api";
import { routes } from "@/lib/routes";
import { CatalogList } from "@/components/catalog/catalog-list";
import { TvPoster } from "@/components/tv/tv-poster";
import { useDocumentTitle } from "@/lib/use-document-title";
import { useOptionalScanStatus } from "@/components/scan-status-provider";
import { pendingDownloadTile } from "@/lib/pending-downloads";
import { titleCountLabel } from "@/lib/pluralize";

export function RecentView({ initialPage }: { initialPage?: PaginatedPageData<MediaItem> | null }) {
  useDocumentTitle("Recently Added");
  const scanStatus = useOptionalScanStatus();
  const pendingDownloads = scanStatus?.pendingDownloads ?? [];
  return (
    <CatalogList
      title="Recently Added"
      initialPage={initialPage}
      leadingItems={pendingDownloads.map(pendingDownloadTile)}
      loadPage={api.getRecentlyAdded}
      describe={(total) => total ? titleCountLabel(total) : undefined}
      empty="Nothing here yet."
      emptyAction={{ href: routes.settingsSection("media-libraries"), label: "Open settings" }}
      renderItem={(item, index) => <TvPoster key={item.id} item={item} layout="grid" priority={index < 8} />}
    />
  );
}
