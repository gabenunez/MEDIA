import type { Metadata } from "next";
import { pageMetadataTitle } from "@/lib/document-title";
import { Suspense } from "react";
import { LibraryView } from "@/components/catalog/library-view";
import { PosterGridLoadingSkeleton } from "@/lib/route-loading";

export const metadata: Metadata = {
  title: pageMetadataTitle("Decks"),
};

export default function DeckPage() {
  return (
    <Suspense fallback={<PosterGridLoadingSkeleton />}>
      <LibraryView />
    </Suspense>
  );
}
