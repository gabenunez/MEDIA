"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import dynamic from "next/dynamic";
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
import { withBasePath } from "@/lib/base-path";
import type { HomeData } from "@/lib/server-api";

const FirstViewing = dynamic(() => import("./first-viewing").then((mod) => mod.FirstViewing));
const firstViewingKey = `media:first-viewing:${withBasePath("/")}`;

export function HomeView({ initialData = null }: { initialData?: HomeData | null }) {
  useDocumentTitle("Home");
  const isTv = useTvMode();
  const { loading: authLoading, required, authenticated } = useAuth();
  const unlocked = !authLoading && (!required || authenticated);
  const { data, loaded, status, activeScan, isScanning, refreshAfterLibraryChange } = useLiveHomeData(initialData);
  const [showBrowseRow, setShowBrowseRow] = useState(false);
  const [firstViewing, setFirstViewing] = useState(false);
  const continueWatching = data?.continueWatching ?? [];
  const recentlyAdded = data?.recentlyAdded ?? [];
  const favorites = data?.favorites ?? [];
  const libraries = (data?.libraries ?? []).map((library) => {
    const live = status?.libraries.find((entry) => entry.id === library.id);
    return live ? { ...library, itemCount: live.itemCount } : library;
  });
  const decks = data?.decks ?? [];
  const resume = continueWatching[0];
  const spotlight = selectTvHomeSpotlight(
    resume, recentlyAdded[0], favorites[0], data?.nextEpisodeLogoPath, data?.nextEpisodeLogoDataUrl,
    data?.nextEpisodeLogoSize,
  );
  const freshTitles = recentlyAdded.filter((item) => item.id !== spotlight?.mediaId);
  const moreToContinue = continueWatching.slice(1);
  const favoriteTitles = resume || recentlyAdded.length ? favorites : favorites.slice(1);

  useEffect(() => {
    if (isTv) return;
    try {
      setFirstViewing(sessionStorage.getItem(firstViewingKey) === "1");
    } catch {
      // Setup still works in the current view when storage is blocked.
    }
  }, [isTv]);

  const changeFirstViewing = (active: boolean) => {
    setFirstViewing(active);
    try {
      if (active) sessionStorage.setItem(firstViewingKey, "1");
      else sessionStorage.removeItem(firstViewingKey);
    } catch {
      // Storage only lets setup resume after navigating away or reloading.
    }
  };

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
  const liveLibraries = status?.libraries ?? libraries;
  const showFirstLibrary = !isTv && unlocked && data != null && !hasContent && !isScanning && liveLibraries.length === 0;
  const showMetadataTip = Boolean(spotlight) && data?.tmdbConfigured === false;
  const showEmptyLibrary = !isTv && !spotlight && liveLibraries.every((lib) => !lib.itemCount);

  if (unlocked && !isTv) {
    const dismiss = () => changeFirstViewing(false);
    if (firstViewing && spotlight) {
      return <FirstViewing key="ready" stage="ready" title={spotlight.title} href={spotlight.href} tmdbConfigured={data?.tmdbConfigured === true} onDismiss={dismiss} />;
    }
    if (firstViewing && !showFirstLibrary) {
      const empty = !isScanning && liveLibraries.some((lib) => lib.lastScannedAt) && showEmptyLibrary;
      return <FirstViewing key="scan" stage="scan" scan={activeScan} empty={empty} onDismiss={dismiss} />;
    }
    if (showFirstLibrary) {
      return (
        <FirstViewing
          key="library"
          stage="library"
          onLibrarySaved={async () => {
            changeFirstViewing(true);
            await refreshAfterLibraryChange();
          }}
          onDismiss={dismiss}
        />
      );
    }
  }

  // Keep the first TV shelf stable when a scan adds titles. The hero already
  // covers the most recent watch, so only show the shelf if there is more.
  const continueFirst = isTv ? moreToContinue.length > 0 : data?.tvShelfPriority === "continueWatching";
  const previewShelf = !isTv ? null : moreToContinue.length ? "continue" : freshTitles.length ? "fresh" : "favorites";

  const freshShelf = freshTitles.length > 0 ? (
    <TvRow
      key="fresh"
      title="Fresh from your library"
      icon={isTv ? undefined : <Sparkles />}
      homeShelf
      className={previewShelf === "fresh" ? "tv-home-preview-shelf" : undefined}
      seeAllHref={routes.recentlyAdded()}
      seeAllLabel="Recently Added"
      seeAllLayout={isTv && previewShelf !== "fresh" ? "poster" : "landscape"}
      prefetchItems={freshTitles}
    >
      {freshTitles.map((item, index) => (
        <TvPoster key={item.id} item={item} layout={isTv && previewShelf !== "fresh" ? "row" : "landscape"} priority={index < 3} homeShelf />
      ))}
    </TvRow>
  ) : null;
  const continueShelf = moreToContinue.length > 0 ? (
    <TvRow
      key="continue"
      title="Continue Watching"
      icon={isTv ? undefined : <History />}
      homeShelf
      className={previewShelf === "continue" ? "tv-home-preview-shelf" : undefined}
      seeAllHref={routes.continueWatching()}
      seeAllLabel="Continue Watching"
      seeAllLayout={previewShelf === "continue" ? "landscape" : "poster"}
      prefetchItems={moreToContinue.map((item) => ({
        id: item.mediaId,
        posterPath: item.posterPath,
        backdropPath: item.backdropPath,
      }))}
    >
      {moreToContinue.map((item) => (
        <ContinuePoster key={item.id} item={item} layout={isTv ? "landscape" : "row"} showTimeLeft={isTv} homeShelf />
      ))}
    </TvRow>
  ) : null;
  const hasTitleShelf = Boolean(freshShelf || continueShelf || favoriteTitles.length);

  return (
    <div className="tv-home-page">
      {spotlight && <TvHomeSpotlight featured={spotlight} tv={isTv} />}
      {!spotlight && <h1 className="sr-only">MEDIA!</h1>}

      {!isTv && (isScanning || showMetadataTip) && (
        <div className="catalog-home-notices mb-5 space-y-3">
          {activeScan ? (
            <ScanProgressBanner scan={activeScan} className="max-w-2xl" />
          ) : isScanning ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Scan in progress
            </p>
          ) : null}
          {showMetadataTip && (
            <p className="max-w-2xl rounded-lg border border-border/80 bg-card/65 p-3 text-sm text-muted-foreground">
              Want posters and descriptions? Add a TMDB key in <TvFocusLink href={routes.apiKeys()} className="font-semibold text-foreground underline">API key settings</TvFocusLink>.
            </p>
          )}
        </div>
      )}

      {continueFirst
        ? [continueShelf, freshShelf]
        : [freshShelf, continueShelf]}

      {favoriteTitles.length > 0 && (
        <TvRow
          title="Favorites"
          icon={isTv ? undefined : <Heart className="fill-current" />}
          homeShelf
          className={previewShelf === "favorites" ? "tv-home-preview-shelf" : undefined}
          seeAllHref={routes.favorites()}
          seeAllLabel="Favorites"
          seeAllLayout={previewShelf === "favorites" ? "landscape" : "poster"}
          prefetchItems={favoriteTitles}
        >
          {favoriteTitles.map((item) => (
            <TvPoster key={item.id} item={item} layout={previewShelf === "favorites" ? "landscape" : "row"} homeShelf />
          ))}
        </TvRow>
      )}

      {(!isTv || showBrowseRow || !hasTitleShelf) &&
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

      {!isScanning && (isTv ? !hasContent : showEmptyLibrary) && (
        <div
          data-tv-row=""
          data-tv-content-row=""
          className={isTv ? "tv-home-empty py-4" : "mx-auto max-w-xl px-8 py-20 text-center"}
        >
          <h2 className={isTv ? "tv-section-heading" : "tv-section-heading justify-center"}>No media yet</h2>
          <p className="mb-4 text-base text-muted-foreground">
            {liveLibraries.length
              ? "Check that your library folders contain videos, then scan again in Settings."
              : "Add a movie or TV folder in Settings to start a scan."}
          </p>
          <TvFocusLink href={routes.settings()} className="inline-flex min-h-11 items-center px-4 font-semibold">
            Open settings
          </TvFocusLink>
        </div>
      )}
    </div>
  );
}
