import type { Metadata } from "next";
import { Suspense } from "react";
import { pageMetadataTitle } from "@/lib/document-title";
import { PosterGridLoadingSkeleton } from "@/lib/route-loading";
import { ContinueView } from "@/components/catalog/continue-view";

export const metadata: Metadata = {
  title: pageMetadataTitle("Continue Watching"),
};

export default function ContinueWatchingPage() {
  return (
    <Suspense fallback={<PosterGridLoadingSkeleton />}>
      <ContinueView initialPage={null} />
    </Suspense>
  );
}
