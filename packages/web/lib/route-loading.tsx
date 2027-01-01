"use client";

import { useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { parseMediaId } from "@media-app/shared";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { useTvMode } from "@/lib/tv-mode";
import { useBrowserPathname } from "@/lib/use-browser-pathname";
import { stripBasePath } from "@/lib/base-path";
import { peekMediaType, type MediaLoadingType } from "@/lib/media-type-hints";

function RouteLoading({ children }: { children: ReactNode }) {
  const isTvMode = useTvMode();

  // A slow catalog fetch must not leave the TV body hidden until the 15s
  // boot cap. The skeleton itself is the ready state.
  useLayoutEffect(() => {
    markTvBootContentReady();
  }, []);

  if (isTvMode) {
    // Use the same skeleton language on TV instead of switching to a spinner.
    return (
      <div
        data-tv-route-loading=""
        className="relative min-h-full bg-background"
        role="status"
        aria-label="Loading"
      >
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] bg-background" role="status" aria-label="Loading">
      {children}
    </div>
  );
}

function LoadingBackLink() {
  const isTv = useTvMode();
  if (isTv) return null;
  return <Skeleton className="mb-3 h-4 w-20 rounded-md" />;
}

function CatalogHeadingSkeleton({ titleWidth = "w-52" }: { titleWidth?: string }) {
  return (
    <header className="mb-6">
      <LoadingBackLink />
      <Skeleton className={`h-11 ${titleWidth} rounded-xl sm:h-12`} />
      <Skeleton className="mt-2 h-4 w-36 rounded-md" />
    </header>
  );
}

function HomeShelfSkeleton({ landscape }: { landscape: boolean }) {
  const count = landscape ? 4 : 6;
  return (
    <section
      className={`tv-row-section${landscape ? " tv-home-preview-shelf" : ""}`}
      data-tv-home-shelf=""
      aria-hidden="true"
    >
      <div className="tv-section-heading">
        <Skeleton className="h-7 w-56 rounded-lg" />
      </div>
      <div className="tv-scroll-row flex" style={{ overflow: "hidden" }}>
        {Array.from({ length: count }).map((_, index) => (
          <div
            key={index}
            className="tv-poster-tile shrink-0"
            style={{ width: landscape ? "var(--tv-home-card-width)" : "var(--tv-poster-width)" }}
          >
            <Skeleton className={`w-full rounded-xl ${landscape ? "aspect-video" : "aspect-[2/3]"}`} />
            <Skeleton className="mt-2 h-4 w-4/5 rounded-md" />
            <Skeleton className="mt-1.5 h-3 w-1/2 rounded-md" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function HomeLoadingSkeleton() {
  return (
    <RouteLoading>
      <div className="tv-home-page" aria-hidden="true">
        <section className="tv-home-spotlight">
          <div className="tv-home-spotlight-art">
            <div className="tv-home-spotlight-image">
              <Skeleton className="h-full w-full rounded-none" />
            </div>
          </div>
          <div className="tv-home-spotlight-copy">
            <Skeleton className="mb-3 h-3 w-52 rounded-md" />
            <Skeleton className="h-[clamp(2.6rem,min(5vw,8vh),5.5rem)] w-[min(82%,42rem)] rounded-xl" />
            <div className="mt-4 flex flex-wrap gap-3">
              <Skeleton className="h-4 w-14 rounded-md" />
              <Skeleton className="h-4 w-20 rounded-md" />
              <Skeleton className="h-4 w-32 rounded-md" />
            </div>
            <div className="mt-6 flex gap-3">
              <Skeleton className="h-12 w-36 rounded-lg" />
              <Skeleton className="h-12 w-28 rounded-lg" />
            </div>
          </div>
        </section>
        <HomeShelfSkeleton landscape />
        <HomeShelfSkeleton landscape={false} />
      </div>
    </RouteLoading>
  );
}

function AppHeaderSkeleton() {
  return (
    <div className="sticky top-0 z-50 border-b border-border/60 bg-background" aria-hidden="true">
      <div className="web-page-container web-page-gutter flex h-16 items-center gap-3 sm:h-[4.5rem] sm:gap-4">
        <Skeleton className="h-8 w-32 rounded-lg" />
        <Skeleton className="ml-auto hidden h-10 w-56 rounded-xl md:block" />
        <Skeleton className="h-9 w-20 rounded-xl" />
        <Skeleton className="h-10 w-10 rounded-xl" />
      </div>
    </div>
  );
}

function LoginLoadingSkeleton() {
  return (
    <div className="grid min-h-screen place-items-center bg-background px-4" aria-hidden="true">
      <div className="w-full max-w-sm rounded-2xl bg-card p-6 shadow-2xl ring-1 ring-border/70">
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-36 rounded-lg" />
          <Skeleton className="h-4 w-28 rounded-md" />
        </div>
        <div className="mt-6 space-y-4">
          <Skeleton className="h-11 w-full rounded-xl" />
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

function ProfileChooserLoadingSkeleton() {
  return (
    <RouteLoading>
      <div className="mx-auto flex min-h-[80vh] w-full max-w-6xl flex-col items-center justify-center px-5 py-8" aria-hidden="true">
        <Skeleton className="h-3 w-20 rounded-md" />
        <Skeleton className="mt-3 h-12 w-72 max-w-full rounded-xl" />
        <div className="mt-9 flex flex-wrap justify-center gap-4">
          {[0, 1, 2].map((card) => (
            <Skeleton key={card} className="h-56 w-40 rounded-3xl" />
          ))}
        </div>
      </div>
    </RouteLoading>
  );
}

function subscribeToWindowPathname() {
  return () => {};
}

function useWindowPathname() {
  return useSyncExternalStore(
    subscribeToWindowPathname,
    () => stripBasePath(window.location.pathname),
    () => "/",
  );
}

export function routeLoadingSkeleton(pathname: string) {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/login") return <LoginLoadingSkeleton />;
  if (normalized === "/") return <HomeLoadingSkeleton />;
  if (normalized === "/settings" || normalized.startsWith("/settings/")) {
    return <SettingsLoadingSkeleton />;
  }
  if (normalized === "/browse" || normalized.startsWith("/browse/")) {
    return <BrowseLoadingSkeleton />;
  }
  if (normalized === "/search" || normalized.startsWith("/search/")) {
    return <SearchLoadingSkeleton />;
  }
  if (normalized === "/watch" || normalized.startsWith("/watch/")) {
    return <WatchLoadingSkeleton />;
  }
  if (normalized === "/media" || normalized.startsWith("/media/")) {
    return <MediaLoadingSkeleton />;
  }
  if (normalized === "/profiles" || normalized.startsWith("/profiles/")) {
    return <ProfileChooserLoadingSkeleton />;
  }
  return <PosterGridLoadingSkeleton />;
}

/** First-paint skeleton shown while auth and profile state resolve. */
export function AppLoadingScreen({ label = "Loading" }: { label?: string } = {}) {
  const pathname = useWindowPathname();
  const isTvMode = useTvMode();
  const normalized = pathname.replace(/\/+$/, "") || "/";
  const content = routeLoadingSkeleton(normalized);

  if (isTvMode) {
    return (
      <div
        data-app-loading-screen=""
        className="tv-ui fixed inset-0 z-[200] overflow-hidden bg-background"
        role="status"
        aria-label={label}
      >
        {content}
      </div>
    );
  }

  return (
    <div
      data-app-loading-screen=""
      className="fixed inset-0 z-[200] overflow-y-auto bg-background"
      role="status"
      aria-label={label}
    >
      {normalized === "/login" || normalized.startsWith("/watch") ? (
        <div className="catalog-ui min-h-full">{content}</div>
      ) : (
        <div className="min-h-full bg-background">
          <AppHeaderSkeleton />
          <main className="catalog-ui">{content}</main>
        </div>
      )}
    </div>
  );
}

export function CatalogGridCardsSkeleton({ count = 14 }: { count?: number }) {
  return (
    <div data-tv-grid="" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="tv-poster-tile min-w-0">
          <Skeleton className="aspect-[2/3] w-full rounded-xl" />
          <Skeleton className="mt-2 h-4 w-4/5 rounded-md" />
          <Skeleton className="mt-2 h-3 w-1/2 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function PosterGridLoadingSkeleton() {
  return (
    <RouteLoading>
      <div className="tv-page tv-collection-page" aria-hidden="true">
        <CatalogHeadingSkeleton />
        <CatalogGridCardsSkeleton />
      </div>
    </RouteLoading>
  );
}

export function BrowseCardsSkeleton() {
  return (
    <div data-tv-grid="" data-tv-browse-grid="" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="flex min-h-[7rem] flex-col justify-end gap-2 rounded-xl bg-card p-4">
          <Skeleton className="mb-1 h-10 w-10 rounded-lg" />
          <Skeleton className="h-4 w-3/5 rounded-md" />
          <Skeleton className="h-3 w-4/5 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function BrowseLoadingSkeleton() {
  return (
    <RouteLoading>
      <div className="tv-page" aria-hidden="true">
        <CatalogHeadingSkeleton titleWidth="w-40" />
        <BrowseCardsSkeleton />
      </div>
    </RouteLoading>
  );
}

export function WatchLoadingSkeleton() {
  const isTvMode = useTvMode();

  useLayoutEffect(() => {
    markTvBootContentReady();
  }, []);

  // Full-bleed black cover — must sit above the TV rail so media→watch does not
  // flash a padded centered card while the sidebar width changes.
  if (isTvMode) {
    return (
      <div
        data-tv-route-loading=""
        data-tv-watch-loading=""
        className="fixed inset-0 z-40 flex items-center justify-center bg-black"
        role="status"
        aria-label="Loading"
      >
        <Loader2 className="h-9 w-9 animate-spin text-primary" aria-hidden />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-black" role="status" aria-label="Loading">
      <div className="absolute inset-x-5 bottom-8 space-y-5 sm:inset-x-10" aria-hidden="true">
        <Skeleton className="h-1.5 w-full rounded-full bg-white/10" />
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-full bg-white/10" />
            <Skeleton className="h-12 w-12 rounded-full bg-white/10" />
            <Skeleton className="h-14 w-14 rounded-full bg-white/10" />
            <Skeleton className="h-12 w-12 rounded-full bg-white/10" />
          </div>
          <div className="hidden items-center gap-3 sm:flex">
            <Skeleton className="h-12 w-12 rounded-full bg-white/10" />
            <Skeleton className="h-12 w-12 rounded-full bg-white/10" />
            <Skeleton className="h-12 w-32 rounded-full bg-white/10" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function SettingsCardsSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Skeleton className="h-3 w-24 rounded-md" />
          <Skeleton className="mt-2 h-10 w-40 rounded-xl" />
        </div>
        <Skeleton className="h-7 w-44 rounded-full" />
      </header>
      <div className="flex min-h-[52px] items-center gap-2 rounded-2xl bg-card/80 p-1.5 ring-1 ring-border/50">
        {[88, 82, 104, 86, 72].map((width, index) => (
          <Skeleton
            key={width}
            className="h-10 rounded-xl"
            style={{ width: `${width}px`, opacity: index === 0 ? 1 : 0.55 }}
          />
        ))}
        <Skeleton className="ml-auto hidden h-9 w-[205px] rounded-xl md:block" />
      </div>
      <div>
        <Skeleton className="h-7 w-32 rounded-lg" />
        <Skeleton className="mt-2 h-4 w-80 max-w-full rounded-md" />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(310px,0.82fr)]">
        {[4, 3].map((lines, cardIndex) => (
          <Card key={cardIndex} className={cardIndex === 0 ? "min-h-[10rem]" : "min-h-[8rem]"}>
            <CardContent className="space-y-3 p-4 sm:p-5">
              <Skeleton className="h-6 w-44 rounded-md" />
              <Skeleton className="h-4 w-64 max-w-full rounded-md" />
              {Array.from({ length: lines }).map((_, line) => (
                <Skeleton key={line} className="h-12 w-full rounded-xl" />
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function SettingsLoadingSkeleton() {
  const isTv = useTvMode();
  return (
    <RouteLoading>
      {isTv ? (
        <div className="tv-page tv-library-settings-page" aria-hidden="true">
          <header className="mb-6">
            <Skeleton className="h-11 w-44 rounded-xl" />
            <Skeleton className="mt-3 h-4 w-52 rounded-md" />
          </header>
          <div className="tv-settings-stack">
            <div className="tv-settings-scan-hero">
              <span className="tv-settings-scan-copy">
                <Skeleton className="h-3 w-24 rounded-md" />
                <Skeleton className="mt-2 h-5 w-52 rounded-md" />
                <Skeleton className="mt-2 h-4 w-72 max-w-full rounded-md" />
              </span>
              <Skeleton className="h-11 w-28 rounded-xl" />
            </div>
            <div className="tv-settings-library-grid">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="tv-settings-library-card">
                  <span className="tv-library-card-head">
                    <Skeleton className="h-9 w-9 rounded-xl" />
                    <span className="tv-library-card-copy">
                      <Skeleton className="h-4 w-32 rounded-md" />
                      <Skeleton className="mt-2 h-3 w-44 max-w-full rounded-md" />
                    </span>
                  </span>
                  <Skeleton className="h-3 w-56 max-w-full rounded-md" />
                </div>
              ))}
            </div>
            <div className="tv-settings-utility-row">
              <Skeleton className="h-10 w-36 rounded-xl" />
              <Skeleton className="h-10 w-36 rounded-xl" />
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-[72rem] px-4 py-6 sm:px-6 sm:py-8">
          <SettingsCardsSkeleton />
        </div>
      )}
    </RouteLoading>
  );
}

export function SearchLoadingSkeleton() {
  return (
    <RouteLoading>
      <div className="tv-page" aria-hidden="true">
        <header className="mb-6">
          <Skeleton className="h-11 w-44 rounded-xl sm:h-12" />
        </header>
        <div className="flex max-w-3xl flex-wrap items-center gap-2 sm:gap-3">
          <Skeleton className="h-14 min-w-0 flex-[1_1_20rem] rounded-xl" />
          <Skeleton className="h-14 w-28 rounded-lg" />
        </div>
      </div>
    </RouteLoading>
  );
}

function MovieMediaLoadingVisual() {
  return (
    <div className="tv-media-page" data-tv-movie-page="" aria-hidden="true">
      <div className="tv-media-cinema">
        <section className="tv-media-header">
          <div className="tv-media-hero bg-muted/25">
            <div className="tv-media-scrim absolute inset-0" />
          </div>
          <div className="tv-media-header-copy relative z-10">
            <div className="tv-media-identity">
              <div className="min-w-0 flex-1">
                <Skeleton className="mb-2 h-3 w-16 rounded-md" />
                <Skeleton className="mb-3 h-[clamp(2.8rem,min(6vw,11vh),6rem)] w-[min(92%,30rem)] rounded-xl" />
                <div className="mb-4 flex flex-wrap gap-3">
                  <Skeleton className="h-4 w-14 rounded-md" />
                  <Skeleton className="h-4 w-24 rounded-md" />
                  <Skeleton className="h-4 w-20 rounded-md" />
                </div>
                <Skeleton className="mb-2 h-4 w-full max-w-lg rounded-md" />
                <Skeleton className="mb-2 h-4 w-[90%] max-w-md rounded-md" />
                <Skeleton className="mb-5 h-4 w-3/4 max-w-sm rounded-md" />
                <div className="flex flex-wrap gap-2">
                  <Skeleton className="h-12 w-32 rounded-lg" />
                  <Skeleton className="h-12 w-28 rounded-lg" />
                  <Skeleton className="h-12 w-24 rounded-lg" />
                </div>
                <Skeleton className="mt-4 h-10 w-44 rounded-full" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function SeriesMediaLoadingVisual() {
  return (
    <div className="tv-media-page" data-tv-series-page="" aria-hidden="true">
      <div className="tv-media-split">
        <div className="tv-media-hero bg-muted/25">
          <div className="tv-media-scrim absolute inset-0" />
        </div>
        <section className="tv-media-header">
          <div className="tv-media-header-copy relative z-10">
            <Skeleton className="mb-2 h-3 w-24 rounded-md" />
            <Skeleton className="mb-3 h-[clamp(2.4rem,min(4.8vw,9vh),4.5rem)] w-[min(90%,24rem)] rounded-xl" />
            <div className="mb-4 flex flex-wrap gap-3">
              <Skeleton className="h-4 w-14 rounded-md" />
              <Skeleton className="h-4 w-24 rounded-md" />
              <Skeleton className="h-4 w-20 rounded-md" />
            </div>
            <Skeleton className="mb-2 h-4 w-full max-w-md rounded-md" />
            <Skeleton className="mb-2 h-4 w-[92%] max-w-sm rounded-md" />
            <Skeleton className="mb-4 h-4 w-3/4 max-w-xs rounded-md" />
            <Skeleton className="mb-2 h-5 w-52 rounded-md" />
            <Skeleton className="mb-4 h-4 w-40 rounded-md" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-11 w-28 rounded-lg" />
              <Skeleton className="h-11 w-32 rounded-lg" />
              <Skeleton className="h-11 w-24 rounded-lg" />
            </div>
          </div>
        </section>
        <section className="tv-media-episodes">
          <header className="tv-media-episode-header">
            <div className="mb-3 flex flex-wrap items-baseline gap-3">
              <Skeleton className="h-8 w-36 rounded-lg" />
              <Skeleton className="h-4 w-48 rounded-md" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-10 w-24 rounded-lg" />
              <Skeleton className="h-10 w-28 rounded-lg" />
              <Skeleton className="h-10 w-24 rounded-lg" />
            </div>
          </header>
          <div className="tv-media-episode-list flex flex-col gap-2" style={{ overflow: "hidden" }}>
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="flex min-h-20 items-center gap-4 rounded-lg bg-card px-3">
                <Skeleton className="tv-episode-still shrink-0 rounded-md" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/2 rounded-md" />
                  <Skeleton className="h-3 w-1/4 rounded-md" />
                </div>
                <Skeleton className="hidden h-4 w-20 rounded-md sm:block" />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function MediaLoadingVisual({ mediaType }: { mediaType: MediaLoadingType }) {
  return mediaType === "movie"
    ? <MovieMediaLoadingVisual />
    : <SeriesMediaLoadingVisual />;
}

function useMediaLoadingType(mediaType?: MediaLoadingType): MediaLoadingType {
  const pathname = useBrowserPathname();
  const mediaId = parseMediaId(pathname);
  return mediaType ?? peekMediaType(mediaId) ?? "tv";
}

/** Shared media layout while a title page is still loading. */
export function TvMediaPageSkeleton({
  mediaType,
}: {
  mediaType?: MediaLoadingType;
} = {}) {
  const resolvedType = useMediaLoadingType(mediaType);

  useLayoutEffect(() => {
    markTvBootContentReady();
  }, []);

  return (
    <div data-tv-route-loading="" role="status" aria-label="Loading">
      <MediaLoadingVisual mediaType={resolvedType} />
    </div>
  );
}

export function MediaLoadingSkeleton({
  mediaType,
}: {
  mediaType?: MediaLoadingType;
} = {}) {
  const resolvedType = useMediaLoadingType(mediaType);

  // Desktop skeleton and TV page skeleton are both in the HTML. The TV class
  // on <html> picks the shared layout before paint.
  useLayoutEffect(() => {
    markTvBootContentReady();
  }, []);

  return (
    <>
      <div data-tv-only>
        <TvMediaPageSkeleton mediaType={resolvedType} />
      </div>
      <div data-web-only>
        <RouteLoading>
          <MediaLoadingVisual mediaType={resolvedType} />
        </RouteLoading>
      </div>
    </>
  );
}
