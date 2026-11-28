"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { Heart, History, Layers, Loader2, Play, Sparkles } from "lucide-react";
import { useAuth } from "@/components/auth-gate";
import { routes } from "@/lib/routes";
import { TvHomeSpotlight } from "@/components/tv/tv-home-spotlight";
import { TvPoster } from "@/components/tv/tv-poster";
import { TvRow, tvScrollRowClassName } from "@/components/tv/tv-row";
import { TvBrowseCard } from "@/components/tv/tv-see-all-tile";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusFirstHomeVideoItem, focusPrimaryContentItem } from "@/lib/tv-focus";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { LibraryIcon } from "@/components/navbar";
import { preloadPosterList } from "@/lib/prefetch-artwork";
import { useLiveHomeData } from "@/lib/use-live-home-data";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { selectTvHomeSpotlight } from "@/lib/tv-home-spotlight";
import type { HomeData } from "@/lib/server-api";

export function TvHomeView({ initialData = null }: { initialData?: HomeData | null }) {
  useDocumentTitle("Home");
  const { loading: authLoading, required, authenticated } = useAuth();
  const unlocked = !authLoading && (!required || authenticated);
  const { data, loaded } = useLiveHomeData(initialData);
  const [showBrowseRow, setShowBrowseRow] = useState(false);
  const continueWatching = data?.continueWatching ?? [];
  const recentlyAdded = data?.recentlyAdded ?? [];
  const favorites = data?.favorites ?? [];
  const libraries = data?.libraries ?? [];
  const decks = data?.decks ?? [];
  const resume = continueWatching[0];
  const spotlight = selectTvHomeSpotlight(resume, recentlyAdded[0], favorites[0]);
  const freshTitles = recentlyAdded.filter((item) => item.id !== spotlight?.mediaId);
  const moreToContinue = continueWatching.slice(1);
  const favoriteTitles = resume || recentlyAdded.length ? favorites : favorites.slice(1);

  // Once auth unlocks, the Home rows or spinner can paint immediately even
  // on a full reload. Don't wait for the TV startup shell's fallback timer.
  useMarkTvBootReadyWhen(unlocked);
  useLayoutEffect(() => {
    if (unlocked) markTvBootContentReady();
  }, [unlocked]);

  useEffect(() => {
    if (!loaded) return;
    const seed =
      continueWatching.length > 0
        ? continueWatching.map((item) => ({
            id: item.mediaId,
            posterPath: item.posterPath,
            backdropPath: item.posterPath,
          }))
        : recentlyAdded;
    preloadPosterList(seed, 8);
  }, [loaded, continueWatching, recentlyAdded]);

  useEffect(() => {
    if (!loaded) return;
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback
        : (cb: IdleRequestCallback) =>
            window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 0 }), 1);
    const cancel =
      typeof window.cancelIdleCallback === "function"
        ? window.cancelIdleCallback
        : window.clearTimeout;
    const handle = idle(() => setShowBrowseRow(true), { timeout: 180 });
    return () => cancel(handle as number);
  }, [loaded]);

  useEffect(() => {
    // Wait until auth unlocks — focusing while LoginGate is open loses the
    // race to password autoFocus, then unmount dumps focus onto the sidebar.
    if (!loaded || !unlocked) return;
    requestAnimationFrame(() => {
      // The spotlight action comes first so Select can resume in one press.
      if (!focusFirstHomeVideoItem()) focusPrimaryContentItem();
    });
  }, [loaded, unlocked]);

  if (!loaded) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-primary" />
      </div>
    );
  }

  const hasContent =
    continueWatching.length > 0 ||
    recentlyAdded.length > 0 ||
    favorites.length > 0 ||
    libraries.length > 0 ||
    decks.length > 0;

  return (
    <div>
      {spotlight && <TvHomeSpotlight featured={spotlight} />}

      {freshTitles.length > 0 && (
        <TvRow
          title="Fresh from your library"
          className="tv-home-fresh-row"
          seeAllHref={routes.recentlyAdded()}
          seeAllLabel="Recently Added"
          seeAllDetail="Full list"
        >
          {freshTitles.map((item, index) => (
            <TvPoster key={item.id} item={item} layout="landscape" priority={index < 3} />
          ))}
        </TvRow>
      )}

      {moreToContinue.length > 0 && (
        <TvRow
          title="Continue Watching"
          icon={<History className="h-full w-full" />}
          seeAllHref={routes.continueWatching()}
          seeAllLabel="Continue Watching"
          seeAllDetail="All in progress"
          prefetchItems={moreToContinue.map((item) => ({
            id: item.mediaId,
            posterPath: item.posterPath,
            backdropPath: item.backdropPath,
          }))}
        >
          {moreToContinue.map((item) => (
            <TvPoster
              key={item.id}
              item={{
                id: item.mediaId,
                libraryId: 0,
                title: item.title,
                type: item.itemType === "movie" ? "movie" : "tv",
                posterPath: item.posterPath,
                backdropPath: item.backdropPath,
              }}
                href={
                  item.itemType === "movie"
                    ? routes.watch("movie", item.itemId, item.mediaId)
                    : routes.watch("episode", item.itemId, item.mediaId)
                }
              progress={item.percent}
              subtitle={item.subtitle}
            />
          ))}
        </TvRow>
      )}

      {favoriteTitles.length > 0 && (
        <TvRow
          title="Favorites"
          icon={<Heart className="h-full w-full fill-current" />}
          seeAllHref={routes.favorites()}
          seeAllLabel="Favorites"
          seeAllDetail={`${favorites.length}+ saved`}
          prefetchItems={favoriteTitles}
        >
          {favoriteTitles.map((item) => (
            <TvPoster key={item.id} item={item} />
          ))}
        </TvRow>
      )}

      {showBrowseRow &&
        (decks.length > 0 ||
          libraries.length > 0 ||
          continueWatching.length > 0 ||
          recentlyAdded.length > 0) && (
        <section className="tv-row-section">
          <h2>Browse</h2>
          <div
            data-tv-row=""
            data-tv-content-row=""
            data-tv-scroll-row=""
            className={tvScrollRowClassName}
          >
            {continueWatching.length > 0 && (
              <TvBrowseCard
                href={routes.continueWatching()}
                title="Continue Watching"
                detail={`${continueWatching.length} in progress`}
                icon={
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-accent/15 text-accent">
                    <Play className="h-4 w-4 fill-current" />
                  </div>
                }
              />
            )}
            {recentlyAdded.length > 0 && (
              <TvBrowseCard
                href={routes.recentlyAdded()}
                title="Recently Added"
                detail={`${recentlyAdded.length} new titles`}
                icon={
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Sparkles className="h-4 w-4" />
                  </div>
                }
              />
            )}
            <TvBrowseCard
              href={routes.favorites()}
              title="Favorites"
              detail={`${favorites.length} saved`}
              icon={
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Heart className="h-4 w-4" />
                </div>
              }
            />
            <TvBrowseCard
              href={routes.browse()}
              title="All collections"
              detail="Libraries & decks"
              icon={
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Layers className="h-4 w-4" />
                </div>
              }
            />
            {decks.map((deck) => (
              <TvBrowseCard
                key={`deck-${deck.id}`}
                href={routes.deck(deck.id)}
                title={deck.name}
                detail={`${deck.itemCount ?? 0} titles`}
              />
            ))}
            {libraries.map((lib) => (
              <TvBrowseCard
                key={`library-${lib.id}`}
                href={routes.library(lib.id)}
                title={lib.name}
                detail={`${lib.itemCount ?? 0} titles`}
                icon={
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <LibraryIcon type={lib.type} />
                  </div>
                }
              />
            ))}
          </div>
        </section>
      )}

      {!hasContent && (
        <div className="mx-auto max-w-xl px-8 py-20 text-center">
          <h2 className="mb-2 text-2xl font-bold">No media yet</h2>
          <p className="text-base text-muted-foreground">
            Add libraries on the desktop site, then come back here to browse.
          </p>
        </div>
      )}
    </div>
  );
}
