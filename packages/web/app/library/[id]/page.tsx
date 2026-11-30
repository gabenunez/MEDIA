import type { Metadata } from "next";
import { Suspense } from "react";
import { pageMetadataTitle } from "@/lib/document-title";
import { PosterGridLoadingSkeleton } from "@/lib/route-loading";
import { LibraryView } from "@/components/catalog/library-view";

export const metadata: Metadata = {
  title: pageMetadataTitle("Library"),
};

export default function LibraryDetailPage() {
  return (
    <Suspense fallback={<PosterGridLoadingSkeleton />}>
      <LibraryView />
    </Suspense>
  );
}
