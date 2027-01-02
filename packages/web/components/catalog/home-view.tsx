"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { Heart, Layers, Play, Sparkles } from "lucide-react";
import { useAuth } from "@/components/auth-gate";
import { useOptionalProfiles } from "@/components/profile-provider";
import { FirstViewing } from "@/components/catalog/first-viewing";
import { ContinuePoster } from "@/components/catalog/continue-poster";
import { routes } from "@/lib/routes";
import { HomeLoadingSkeleton } from "@/lib/route-loading";
import { TvHomeSpotlight } from "@/components/tv/tv-home-spotlight";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvPoster } from "@/components/tv/tv-poster";
import { TvRow } from "@/components/tv/tv-row";
import { TvBrowseCard } from "@/components/tv/tv-see-all-tile";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusFirstHomeVideoItem, focusPrimaryContentItem } from "@/lib/tv-focus";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { LibraryIcon } from "@/components/navbar";
import { preloadPosterList } from "@/lib/prefetch-artwork";
import { usableHomeSeed, useLiveHomeData } from "@/lib/use-live-home-data";
import { useTvMode } from "@/lib/tv-mode";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { selectTvHomeSpotlight } from "@/lib/tv-home-spotlight";
import { withBasePath } from "@/lib/base-path";
import type { HomeData } from "@/lib/server-api";
import { useOptionalScanStatus } from "@/components/scan-status-provider";
import { pendingDownloadTiles } from "@/lib/pending-downloads";
import { countLabel, titleCountLabel } from "@/lib/pluralize";

const welcomeSeenKey = `media:welcome-seen:${withBasePath("/")}`;
const firstViewingKey = `media:first-viewing:${withBasePath("/")}`;
const profileSetupSkippedKey = `media:profile-setup-skipped:${withBasePath("/")}`;
const profileDraftKey = `media:profile-draft:${withBasePath("/")}`;
const libraryDraftKey = `media:library-draft:${withBasePath("/")}`;
const keysSeenKey = `media:onboarding-keys-seen:${withBasePath("/")}`;

type OnboardingStep = "welcome" | "profiles" | "library" | "scan" | "keys" | "ready";

export function shouldShowProfileSetup(input: {
  isTv: boolean;
  unlocked: boolean;
  hasData: boolean;
  hasContent: boolean;
  isScanning: boolean;
  libraryCount: number;
  profileCount: number | null;
  profileSetupSkipped: boolean;
}): boolean {
  return !input.isTv &&
    input.unlocked &&
    input.hasData &&
    !input.hasContent &&
    !input.isScanning &&
    input.libraryCount === 0 &&
    input.profileCount === 0 &&
    !input.profileSetupSkipped;
}

function readSessionFlag(key: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function shouldShowWelcome(input: {
  showProfileSetup: boolean;
  welcomeSeen: boolean;
}): boolean {
  return input.showProfileSetup && !input.welcomeSeen;
}

export function HomeView({ initialData = null }: { initialData?: HomeData | null }) {
  useDocumentTitle("Home");
  const isTv = useTvMode();
  const { loading: authLoading, required, authenticated } = useAuth();
  const profileContext = useOptionalProfiles();
  const scanStatus = useOptionalScanStatus();
  const pendingDownloads = scanStatus?.pendingDownloads ?? [];
  const unlocked = !authLoading && (!required || authenticated);
  const usableInitialData = usableHomeSeed(
    initialData,
    profileContext?.currentProfile?.id,
  );
  const { data, loaded, settled, status, isScanning, refreshAfterLibraryChange } = useLiveHomeData(usableInitialData);
  const catalogConfirmed = settled ?? loaded;
  const [showBrowseRow, setShowBrowseRow] = useState(false);
  const [welcomeSeen, setWelcomeSeen] = useState(() => !isTv && readSessionFlag(welcomeSeenKey));
  const [firstViewing, setFirstViewing] = useState(() => !isTv && readSessionFlag(firstViewingKey));
  const [profileSetupSkipped, setProfileSetupSkipped] = useState(
    () => !isTv && readSessionFlag(profileSetupSkippedKey),
  );
  const [keysSeen, setKeysSeen] = useState(() => !isTv && readSessionFlag(keysSeenKey));
  const [homeEntering, setHomeEntering] = useState(false);
  const [stepOverride, setStepOverride] = useState<OnboardingStep | null>(null);
  const continueWatching = data?.continueWatching ?? [];
  const recentlyAdded = data?.recentlyAdded ?? [];
  const favorites = data?.favorites ?? [];
  const pendingTiles = pendingDownloadTiles(pendingDownloads);
  const pendingByLibrary = new Map<number, number>();
  for (const item of pendingTiles) {
    if (item.libraryId == null) continue;
    pendingByLibrary.set(item.libraryId, (pendingByLibrary.get(item.libraryId) ?? 0) + 1);
  }
  const libraries = (data?.libraries ?? []).map((library) => {
    const live = status?.libraries.find((entry) => entry.id === library.id);
    const base = live ? { ...library, itemCount: live.itemCount } : library;
    return { ...base, itemCount: (base.itemCount ?? 0) + (pendingByLibrary.get(library.id) ?? 0) };
  });
  const decks = data?.decks ?? [];
  const resume = continueWatching[0];
  const spotlightLogoPath = data?.spotlightLogoPath ?? data?.nextEpisodeLogoPath;
  const spotlightLogoDataUrl = data?.spotlightLogoDataUrl ?? data?.nextEpisodeLogoDataUrl;
  const spotlightLogoSize = data?.spotlightLogoSize ?? data?.nextEpisodeLogoSize;
  const spotlight = selectTvHomeSpotlight(
    resume, recentlyAdded[0], favorites[0],
    spotlightLogoPath, spotlightLogoDataUrl, spotlightLogoSize,
  );
  const freshTitles = recentlyAdded.filter((item) => item.id !== spotlight?.mediaId);
  const moreToContinue = continueWatching.slice(1);
  const favoriteTitles = resume || recentlyAdded.length ? favorites : favorites.slice(1);

  const continueFromWelcome = () => {
    setWelcomeSeen(true);
    setStepOverride("profiles");
    try {
      sessionStorage.setItem(welcomeSeenKey, "1");
    } catch {
      // The in-memory state still prevents replay for this page visit.
    }
  };

  const backToWelcome = () => {
    setWelcomeSeen(false);
    setStepOverride("welcome");
    try {
      sessionStorage.removeItem(welcomeSeenKey);
    } catch {
      // The in-memory state still allows Back for this page visit.
    }
  };

  const backToProfiles = () => {
    setProfileSetupSkipped(false);
    setStepOverride("profiles");
    try {
      sessionStorage.removeItem(profileSetupSkippedKey);
    } catch {
      // The in-memory state still allows Back for this page visit.
    }
  };

  const continueToLibrary = (_profile?: unknown) => {
    setProfileSetupSkipped(false);
    setStepOverride("library");
    try {
      sessionStorage.removeItem(profileSetupSkippedKey);
    } catch {
      // Navigation still advances for this page visit.
    }
  };

  const changeFirstViewing = (active: boolean) => {
    setFirstViewing(active);
    try {
      if (active) sessionStorage.setItem(firstViewingKey, "1");
      else sessionStorage.removeItem(firstViewingKey);
    } catch {
      // Storage only lets setup resume after navigating away or reloading.
    }
  };

  const skipProfileSetup = () => {
    setProfileSetupSkipped(true);
    setStepOverride("library");
    try {
      sessionStorage.setItem(profileSetupSkippedKey, "1");
    } catch {
      // The current onboarding flow still advances without storage.
    }
  };

  const continueFromKeys = () => {
    setKeysSeen(true);
    setStepOverride("ready");
    try {
      sessionStorage.setItem(keysSeenKey, "1");
    } catch {
      // The in-memory state still advances for this page visit.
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
    if (!homeEntering) return;
    const timer = window.setTimeout(() => setHomeEntering(false), 700);
    return () => window.clearTimeout(timer);
  }, [homeEntering]);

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
    return <HomeLoadingSkeleton />;
  }

  const hasContent =
    continueWatching.length > 0 ||
    recentlyAdded.length > 0 ||
    favorites.length > 0 ||
    pendingDownloads.length > 0 ||
    libraries.length > 0 ||
    decks.length > 0;
  const liveLibraries = status
    ? status.libraries.map((library) => ({
        ...library,
        itemCount: library.itemCount + (pendingByLibrary.get(library.id) ?? 0),
      }))
    : libraries;
  const firstRunSetup = !isTv && unlocked && data != null && !hasContent && !isScanning && liveLibraries.length === 0;
  const showProfileSetup = shouldShowProfileSetup({
    isTv,
    unlocked,
    hasData: data != null,
    hasContent,
    isScanning,
    libraryCount: liveLibraries.length,
    profileCount: profileContext ? profileContext.profiles.length : null,
    profileSetupSkipped,
  });
  const showFirstLibrary = firstRunSetup && !showProfileSetup;
  const showWelcome = shouldShowWelcome({ showProfileSetup, welcomeSeen });
  const showEmptyLibrary =
    !isTv &&
    data != null &&
    catalogConfirmed &&
    !spotlight &&
    liveLibraries.every((lib) => !lib.itemCount);
  const naturalStep: OnboardingStep | null = showWelcome
    ? "welcome"
    : showProfileSetup
      ? "profiles"
      : !catalogConfirmed
        ? null
        : firstViewing && spotlight
          ? keysSeen ? "ready" : "keys"
          : firstViewing && !showFirstLibrary
            ? "scan"
            : showFirstLibrary
              ? "library"
              : null;
  const onboardingStep = stepOverride ?? naturalStep;

  if (unlocked && !isTv) {
    const dismiss = () => {
      setHomeEntering(true);
      setStepOverride(null);
      changeFirstViewing(false);
    };
    if (onboardingStep === "welcome") {
      return <FirstViewing key="welcome" stage="welcome" onContinue={continueFromWelcome} />;
    }
    if (onboardingStep === "profiles") {
      return (
        <FirstViewing
          key="profiles"
          stage="profiles"
          draftStorageKey={profileDraftKey}
          onBack={backToWelcome}
          onContinue={continueToLibrary}
          onSkip={skipProfileSetup}
        />
      );
    }
    if (onboardingStep === "library") {
      return (
        <FirstViewing
          key="library"
          stage="library"
          draftStorageKey={libraryDraftKey}
          libraries={libraries}
          onBack={backToProfiles}
          onLibrarySaved={async () => {
            changeFirstViewing(true);
            setStepOverride("scan");
            await refreshAfterLibraryChange();
            setStepOverride(null);
          }}
        />
      );
    }
    if (onboardingStep === "keys") {
      return (
        <FirstViewing
          key="keys"
          stage="keys"
          onBack={() => setStepOverride("library")}
          onContinue={continueFromKeys}
          onKeySaved={async () => {
            await refreshAfterLibraryChange();
          }}
        />
      );
    }
    if (onboardingStep === "ready") {
      return (
        <FirstViewing
          key="ready"
          stage="ready"
          title={spotlight!.title}
          onBack={() => setStepOverride("keys")}
          onDismiss={dismiss}
        />
      );
    }
    if (onboardingStep === "scan") {
      const empty = !isScanning && liveLibraries.some((lib) => lib.lastScannedAt) && showEmptyLibrary;
      return (
        <FirstViewing
          key="scan"
          stage="scan"
          empty={empty}
          onBack={() => setStepOverride("library")}
          onDismiss={dismiss}
        />
      );
    }
  }

  const hasRenderableContent =
    Boolean(spotlight) ||
    pendingTiles.length > 0 ||
    continueWatching.length > 0 ||
    recentlyAdded.length > 0 ||
    favorites.length > 0 ||
    decks.length > 0 ||
    libraries.some((library) => (library.itemCount ?? 0) > 0);
  if (data == null || (!catalogConfirmed && !hasRenderableContent)) {
    return <HomeLoadingSkeleton />;
  }

  // Keep the first TV shelf stable when a scan adds titles. The hero already
  // covers the most recent watch, so only show the shelf if there is more.
  const continueFirst = moreToContinue.length > 0;
  const previewShelf = pendingTiles.length
    ? "pending"
    : moreToContinue.length
      ? "continue"
      : freshTitles.length
        ? "fresh"
        : "favorites";

  const pendingShelf = pendingTiles.length > 0 ? (
    <TvRow
      key="pending"
      title="Downloading now"
      homeShelf
      className="tv-home-preview-shelf tv-home-downloading-shelf"
    >
      {pendingTiles.map((item, index) => (
        <TvPoster key={`pending-${item.id}`} item={item} layout="landscape" priority={index < 3} homeShelf />
      ))}
    </TvRow>
  ) : null;

  const freshShelf = freshTitles.length > 0 ? (
    <TvRow
      key="fresh"
      title="Fresh from your library"
      homeShelf
      className={previewShelf === "fresh" ? "tv-home-preview-shelf" : undefined}
      seeAllHref={routes.recentlyAdded()}
      seeAllLabel="Recently Added"
      seeAllLayout={previewShelf !== "fresh" ? "poster" : "landscape"}
      prefetchItems={freshTitles}
    >
      {freshTitles.map((item, index) => (
        <TvPoster key={item.id} item={item} layout={previewShelf !== "fresh" ? "row" : "landscape"} priority={index < 3} homeShelf />
      ))}
    </TvRow>
  ) : null;
  const continueShelf = moreToContinue.length > 0 ? (
    <TvRow
      key="continue"
      title="Continue Watching"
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
        <ContinuePoster key={item.id} item={item} layout="landscape" showTimeLeft homeShelf />
      ))}
    </TvRow>
  ) : null;
  const hasTitleShelf = Boolean(pendingShelf || freshShelf || continueShelf || favoriteTitles.length);

  return (
    <div className="tv-home-page" data-home-enter={homeEntering ? "true" : undefined}>
      {spotlight && <TvHomeSpotlight featured={spotlight} tv={isTv} />}
      {!spotlight && <h1 className="sr-only">MEDIA!</h1>}

      {pendingShelf}
      {continueFirst
        ? [continueShelf, freshShelf]
        : [freshShelf, continueShelf]}

      {favoriteTitles.length > 0 && (
        <TvRow
          title="Favorites"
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
          recentlyAdded.length > 0 ||
          pendingTiles.length > 0) && (
        <TvRow title="Browse" className="tv-home-browse-shelf" homeShelf>
          {continueWatching.length > 0 && (
            <TvBrowseCard
              href={routes.continueWatching()}
              title="Continue Watching"
              detail={`${continueWatching.length} in progress`}
              icon={
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 text-accent">
                  <Play className="h-4 w-4 fill-current" />
                </div>
              }
            />
          )}
          {(recentlyAdded.length > 0 || pendingTiles.length > 0) && (
            <TvBrowseCard
              href={routes.recentlyAdded()}
              title="Recently Added"
              detail={countLabel(recentlyAdded.length + pendingTiles.length, "new title", "new titles")}
              icon={
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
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
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Heart className="h-4 w-4" />
              </div>
            }
          />
          <TvBrowseCard
            href={routes.browse()}
            title="All collections"
            detail="Libraries & decks"
            icon={
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Layers className="h-4 w-4" />
              </div>
            }
          />
          {decks.map((deck) => (
            <TvBrowseCard
              key={`deck-${deck.id}`}
              href={routes.deck(deck.id)}
              title={deck.name}
              detail={[titleCountLabel(deck.itemCount ?? 0), ...(!isTv ? deck.libraryNames : [])].join(" · ")}
            />
          ))}
          {libraries.map((lib) => (
            <TvBrowseCard
              key={`library-${lib.id}`}
              href={routes.library(lib.id)}
              title={lib.name}
              detail={titleCountLabel(lib.itemCount ?? 0)}
              icon={
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <LibraryIcon type={lib.type} />
                </div>
              }
            />
          ))}
        </TvRow>
      )}

      {!isScanning && data != null && catalogConfirmed && (isTv ? !hasContent : showEmptyLibrary) && (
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
          <TvFocusLink href={isTv ? routes.settings() : routes.settingsSection("media-libraries")} className="inline-flex min-h-11 items-center px-4 font-semibold">
            Open settings
          </TvFocusLink>
        </div>
      )}
    </div>
  );
}
