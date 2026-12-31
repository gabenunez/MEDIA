import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { cacheLife, cacheTag } from "next/cache";
import { HOME_CATALOG_CACHE_TAG, WATCH_PROGRESS_CACHE_TAG } from "@media-app/shared";
import { catalogCacheLife, skipCatalogPrerender } from "@/lib/catalog-cache";
import { HomeView } from "@/components/catalog/home-view";
import { HomeLoadingSkeleton } from "@/lib/route-loading";
import { pageMetadataTitle } from "@/lib/document-title";
import { fetchHome } from "@/lib/server-api";
import { requestProfileCookie } from "@/lib/server-profile";

export const metadata: Metadata = {
  title: pageMetadataTitle("Home"),
};

export default function HomePage() {
  return (
    <Suspense fallback={<HomeLoadingSkeleton />}>
      <HomePageContent />
    </Suspense>
  );
}

async function HomePageContent() {
  // A build without the prerender API cannot fill this cache. Stay dynamic
  // so that empty result is not baked into the static shell.
  if (skipCatalogPrerender()) {
    await connection();
    return <HomeView initialData={null} />;
  }
  const profileCookie = await requestProfileCookie();
  try {
    return await CachedHome(profileCookie);
  } catch {
    await connection();
    return <HomeView initialData={null} />;
  }
}

async function CachedHome(profileCookie: string | undefined) {
  "use cache";
  cacheLife(catalogCacheLife);
  cacheTag(HOME_CATALOG_CACHE_TAG);
  cacheTag(WATCH_PROGRESS_CACHE_TAG);
  const { data } = await fetchHome(profileCookie);
  // Throw so a down API is not stored for the cache lifetime.
  if (!data) throw new Error("home unavailable");
  return <HomeView initialData={data} />;
}
