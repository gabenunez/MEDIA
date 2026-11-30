"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { Heart, History, Layers, Loader2, Play, Sparkles } from "lucide-react";
import { useAuth } from "@/components/auth-gate";
import { ScanProgressBanner } from "@/components/scan-progress";
import { ContinuePoster } from "@/components/catalog/continue-poster";
import { routes } from "@/lib/routes";
import { TvHomeSpotlight } from "@/components/tv/tv-home-spotlight";
import { TvPageLoading } from "@/components/tv/tv-page-header";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvPoster } from "@/components/tv/tv-poster";
import { TvRow } from "@/components/tv/tv-row";
import { TvBrowseCard } from "@/components/tv/tv-see-all-tile";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusFirstHomeVideoItem, focusPrimaryContentItem } from "@/lib/tv-focus";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { LibraryIcon } from "@/components/navbar";
import { preloadPosterList } from "@/lib/prefetch-artwork";
import { useLiveHomeData } from "@/lib/use-live-home-data";
import { useTvMode } from "@/lib/tv-mode";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { selectTvHomeSpotlight } from "@/lib/tv-home-spotlight";
import type { HomeData } from "@/lib/server-api";

export function HomeView({ initialData = null }: { initialData?: HomeData | null }) {
  useDocumentTitle("Home");
  const isTv = useTvMode();
  const { loading: authLoading, required, authenticated } = useAuth();
  const unlocked = !authLoading && (!required || authenticated);
  const { data, loaded, status, activeScan, isScanning } = useLiveHomeData(initialData);
  const [showBrowseRow, setShowBrowseRow] = useState(false);
  const continueWatching = data?.continueWatching ?? [];
  const recentlyAdded = data?.recentlyAdded ?? [];
  const favorites = data?.favorites ?? [];
  const libraries = (data?.libraries ?? []).map((library) => {
    const live = status?.libraries.find((entry) => entry.id === library.id);
    return live ? { ...library, itemCount: live.itemCount } : library;
  });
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
    if (!isTv || !loaded) return;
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
  }, [isTv, loaded]);

  useEffect(() => {
    // Wait until auth unlocks — focusing while LoginGate is open loses the
    // race to password autoFocus, then unmount dumps focus onto the sidebar.
    if (!isTv || !loaded || !unlocked) return;
    const frame = requestAnimationFrame(() => {
      // The spotlight action comes first so Select can resume in one press.
      if (!focusFirstHomeVideoItem()) focusPrimaryContentItem();
    });
    return () => cancelAnimationFrame(frame);
  }, [isTv, loaded, unlocked]);

  if (!loaded) {
    return <TvPageLoading />;
  }

  const hasContent =
    continueWatching.length > 0 ||
    recentlyAdded.length > 0 ||
    favorites.length > 0 ||
    libraries.length > 0 ||
    decks.length > 0;

  const freshShelf = freshTitles.length > 0 ? (
    <TvRow
      key="fresh"
      title="Fresh from your library"
      icon={<Sparkles />}
      homeShelf
      seeAllHref={routes.recentlyAdded()}
      seeAllLabel="Recently Added"
      seeAllLayout="landscape"
      prefetchItems={freshTitles}
    >
      {freshTitles.map((item, index) => (
        <TvPoster key={item.id} item={item} layout="landscape" priority={index < 3} />
      ))}
    </TvRow>
  ) : null;
  const continueShelf = moreToContinue.length > 0 ? (
    <TvRow
      key="continue"
      title="Continue Watching"
      icon={<History />}
      homeShelf
      seeAllHref={routes.continueWatching()}
      seeAllLabel="Continue Watching"
      prefetchItems={moreToContinue.map((item) => ({
        id: item.mediaId,
        posterPath: item.posterPath,
        backdropPath: item.backdropPath,
      }))}
    >
      {moreToContinue.map((item) => (
        <ContinuePoster key={item.id} item={item} />
      ))}
    </TvRow>
  ) : null;

  return (
    <div className="tv-home-page">
      {spotlight && <TvHomeSpotlight featured={spotlight} />}
      {!spotlight && <h1 className="sr-only">MEDIA!</h1>}

      {!isTv && (isScanning || data?.tmdbConfigured === false) && (
        <div className="catalog-home-notices mb-5 space-y-3">
          {activeScan ? (
            <ScanProgressBanner scan={activeScan} className="max-w-2xl" />
          ) : isScanning ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Scan in progress
            </p>
          ) : null}
          {data?.tmdbConfigured === false && (
            <p className="max-w-2xl rounded-lg border border-amber-400/35 bg-amber-400/10 p-3 text-sm text-amber-100">
              Add a TMDB key in <TvFocusLink href={routes.settings()} className="font-semibold underline">Settings</TvFocusLink> to load posters and metadata.
            </p>
          )}
        </div>
      )}

      {data?.tvShelfPriority === "continueWatching"
        ? [continueShelf, freshShelf]
        : [freshShelf, continueShelf]}

      {favoriteTitles.length > 0 && (
        <TvRow
          title="Favorites"
          icon={<Heart className="fill-current" />}
          homeShelf
          seeAllHref={routes.favorites()}
          seeAllLabel="Favorites"
          prefetchItems={favoriteTitles}
        >
          {favoriteTitles.map((item) => (
            <TvPoster key={item.id} item={item} />
          ))}
        </TvRow>
      )}

      {(!isTv || showBrowseRow) &&
        (decks.length > 0 ||
          libraries.length > 0 ||
          continueWatching.length > 0 ||
          recentlyAdded.length > 0) && (
        <TvRow title="Browse" icon={<Layers />} className="tv-home-browse-shelf" homeShelf>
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
              detail={[`${deck.itemCount ?? 0} titles`, ...(!isTv ? deck.libraryNames : [])].join(" · ")}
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
        </TvRow>
      )}

      {(!hasContent || (!isTv && !spotlight && !isScanning)) && (
        <div className="mx-auto max-w-xl px-8 py-20 text-center">
          <h2 className="tv-section-heading justify-center">No media yet</h2>
          <p className="mb-4 text-base text-muted-foreground">
            Add movie and TV folders in Settings, then scan them into MEDIA!.
          </p>
          <TvFocusLink href={routes.settings()} className="inline-flex min-h-11 items-center px-4 font-semibold">
            Open settings
          </TvFocusLink>
        </div>
      )}
    </div>
  );
}
