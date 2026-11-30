import type { Metadata } from "next";
import { Suspense } from "react";
import { pageMetadataTitle } from "@/lib/document-title";
import { PosterGridLoadingSkeleton } from "@/lib/route-loading";
import { LibraryView } from "@/components/catalog/library-view";

export const metadata: Metadata = {
  title: pageMetadataTitle("Deck"),
};

export default function DeckDetailPage() {
  return (
    <Suspense fallback={<PosterGridLoadingSkeleton />}>
      <LibraryView />
    </Suspense>
  );
}
