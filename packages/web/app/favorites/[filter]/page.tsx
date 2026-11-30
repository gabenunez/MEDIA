import type { Metadata } from "next";
import { Suspense } from "react";
import { pageMetadataTitle } from "@/lib/document-title";
import { PosterGridLoadingSkeleton } from "@/lib/route-loading";
import { FavoritesView } from "@/components/catalog/favorites-view";

export const metadata: Metadata = {
  title: pageMetadataTitle("Favorites"),
};

export default function FavoritesFilterPage() {
  return (
    <Suspense fallback={<PosterGridLoadingSkeleton />}>
      <FavoritesView initialPage={null} />
    </Suspense>
  );
}
