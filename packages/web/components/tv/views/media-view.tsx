"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMediaRouteId } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import { ArrowLeft, Check, Ellipsis, Music2, Play, ScanSearch, VolumeX } from "lucide-react";
import { TV_HERO_IMAGE_QUALITY, TV_LIST_IMAGE_QUALITY, TV_UHD_HERO_MEDIA, tvImageUrl } from "@/lib/tv-image";
import { routes } from "@/lib/routes";
import {
  TvFocusButton,
  TvFocusLink,
} from "@/components/tv/tv-focus-link";
import { TvFavoriteButton } from "@/components/tv/tv-favorite-button";
import { TvWatchedButton } from "@/components/tv/tv-watched-button";
import { TvWatchMenuList, TvWatchSideSheet } from "@/components/tv/tv-watch-settings-menu";
import { TvPlaybackOptions } from "@/components/tv/tv-playback-options";
import { TvEpisodeActions } from "@/components/tv/tv-episode-actions";
import { DirectDownloadButton } from "@/components/direct-download-button";
import { WebEpisodeActionSheet } from "@/components/web-episode-action-sheet";
import { WebSeasonPicker } from "@/components/web-season-picker";
import { TvSectionHeading } from "@/components/tv/tv-page-header";
import { TvPoster } from "@/components/tv/tv-poster";
import { TvRow, tvScrollRowClassName } from "@/components/tv/tv-row";
import { ThemeMusicProvider, useThemeMusic } from "@/components/theme-music-player";
import { useThemeMusicSettings } from "@/components/theme-music-settings";
import { FixMatchDialog } from "@/components/fix-match-dialog";
import { episodeStatusLabel, formatWatchLength, canResumePlayback } from "@/lib/utils";
import { isWatchCompleted } from "@media-app/shared";
import { resolveNextEpisodeTarget } from "@/lib/playback-utils";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusFirstContentItem, focusMediaPlayItem, focusTvItem, resetTvScrollPosition, revealTvContentStart } from "@/lib/tv-focus";
import {
  fitTvEpisodeList,
  keepTvEpisodeListAligned,
  revealNextTvEpisode,
} from "@/lib/tv-episode-list";
import { cn } from "@/lib/utils";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { MediaTitle } from "@/components/media-title";
import { invalidateApiCache } from "@/lib/api-cache";
import { api } from "@/lib/api";
import { hasAndroidUhdDisplay } from "@/lib/android-bridge";
import { useHighResolutionArtwork, useWebHdArtwork } from "@/lib/use-web-hd-artwork";
import type { MediaItem } from "@/lib/api";
import type { MediaDetail, MediaEpisode } from "@/app/media/types";
import { useMediaPageData } from "@/lib/use-media-page-data";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { TvMediaPageSkeleton } from "@/lib/route-loading";
import { registerTvCatalogDialogBack } from "@/lib/tv-back";
import {
  buildEpisodeSpriteFrame,
  buildEpisodeSpriteFrameForDuration,
} from "@/lib/episode-sprite-still";
import { useSeekThumbnails } from "@/lib/use-seek-thumbnails";

export function EpisodeSpriteArtwork({
  episodeId,
  episodeNumber,
  durationMs,
  priority,
}: {
  episodeId: number;
  episodeNumber: number;
  durationMs?: number | null;
  priority: boolean;
}) {
  const immediateFrame = useMemo(
    () =>
      buildEpisodeSpriteFrameForDuration(
        api.thumbnailSpriteUrl(episodeId, "episode", "sprite"),
        durationMs,
        episodeId,
      ),
    [durationMs, episodeId],
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const immediateUsable = Boolean(immediateFrame && failedSrc !== immediateFrame.src);
  // A duration-derived grid is enough to request the cached sprite on the
  // first paint. Only fall back to the VTT polling hook if that request misses.
  const { thumbnails } = useSeekThumbnails(
    episodeId,
    "episode",
    !immediateUsable,
  );
  const resolvedFrame = useMemo(
    () =>
      thumbnails
        ? buildEpisodeSpriteFrame(
            thumbnails.spriteUrl,
            thumbnails.cues,
            episodeId,
          )
        : null,
    [episodeId, thumbnails],
  );

  const resolvedUsable = Boolean(resolvedFrame && failedSrc !== resolvedFrame.src);
  const frame = immediateUsable
    ? immediateFrame
    : resolvedUsable
      ? resolvedFrame
      : null;

  if (!frame) {
    return (
      <div className="relative h-full w-full">
        <MediaArtPlaceholder variant="landscape" seed={episodeId} mediaType="tv" />
        <span className="absolute inset-0 z-[3] flex items-center justify-center font-mono text-base font-bold text-white/80 drop-shadow">
          {String(episodeNumber).padStart(2, "0")}
        </span>
      </div>
    );
  }

  return (
    <img
      src={frame.src}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      className="pointer-events-none absolute max-w-none select-none"
      style={{
        width: `${frame.columns * 100}%`,
        height: `${frame.rows * 100}%`,
        left: `${-frame.column * 100}%`,
        top: `${-frame.row * 100}%`,
      }}
      onError={() => {
        setFailedSrc(frame.src);
      }}
    />
  );
}

function EpisodeStillArtwork({
  episodeId,
  episodeNumber,
  durationMs,
  stillPath,
  priority,
}: {
  episodeId: number;
  episodeNumber: number;
  durationMs?: number | null;
  stillPath?: string | null;
  priority: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const hd = useHighResolutionArtwork();
  const src = stillPath ? tvImageUrl(stillPath, { hd }) : null;
  if (!src || failed === src) {
    return (
      <EpisodeSpriteArtwork
        episodeId={episodeId}
        episodeNumber={episodeNumber}
        durationMs={durationMs}
        priority={priority}
      />
    );
  }
  return (
    <MediaImage
      src={src}
      alt=""
      fill
      // Only eagerly load the handful above the fold; lazy-load
      // the rest so navigating to a long season doesn't decode
      // every still at once (slow on TV WebViews).
      priority={priority}
      loading={priority ? "eager" : "lazy"}
      quality={TV_LIST_IMAGE_QUALITY}
      sizes="(min-width: 1200px) and (min-height: 675px) clamp(8rem, 22vh, 10rem), clamp(5.5rem, 29vh, 8rem)"
      className="object-cover"
      onError={() => setFailed(src)}
    />
  );
}

function ThemeMusicPageControl() {
  const { isPlaying, requestPlay } = useThemeMusic();
  const { enabled, toggle } = useThemeMusicSettings();
  const action = !enabled ? "Unmute" : isPlaying ? "Mute" : "Play";
  const label = !enabled
    ? "Unmute theme music"
    : isPlaying
      ? "Mute theme music"
      : "Play theme music";

  return (
    <TvFocusButton
      variant="chip"
      aria-label={label}
      onClick={() => {
        if (!enabled || isPlaying) toggle();
        else requestPlay();
      }}
      className={cn(
        "tv-media-theme-control",
        !enabled && "is-muted",
      )}
    >
      <span className="tv-media-theme-icon" aria-hidden="true">
        {enabled ? <Music2 /> : <VolumeX />}
      </span>
      <span className="tv-media-theme-label">Theme music</span>
      <span className="tv-media-theme-separator" aria-hidden="true">·</span>
      <span className="tv-media-theme-action">{action}</span>
    </TvFocusButton>
  );
}

export function TvMediaView({
  media: mediaProp,
  mediaId: mediaIdProp,
  initialMedia,
}: {
  media?: MediaDetail;
  mediaId?: number;
  initialMedia?: Record<string, unknown>;
} = {}) {
  if (mediaProp) {
    return <TvMediaViewContent media={mediaProp} serverShell />;
  }

  const hasResolvedId = mediaIdProp != null && Number.isFinite(mediaIdProp);
  if (!hasResolvedId) {
    return <TvMediaViewLegacy />;
  }

  return (
    <TvMediaViewResolved
      key={mediaIdProp}
      mediaId={mediaIdProp}
      initialMedia={initialMedia}
    />
  );
}

/** Shared Tonight detail layout for the desktop web experience. */
export function MediaDetailView({
  media,
  related = [],
  includeDocumentTitle = false,
  includeTheme = false,
}: {
  media: MediaDetail;
  related?: MediaItem[];
  includeDocumentTitle?: boolean;
  includeTheme?: boolean;
}) {
  return (
    <TvMediaViewContent
      media={media}
      related={related}
      includeDocumentTitle={includeDocumentTitle}
      includeTheme={includeTheme}
      web
    />
  );
}

function TvMediaViewLegacy() {
  const isClient = useIsClient();
  const mediaId = useMediaRouteId();

  useMarkTvBootReadyWhen(isClient);

  if (!mediaId || Number.isNaN(mediaId)) {
    if (!isClient) return <TvMediaPageSkeleton />;

    return (
      <div className="tv-ui tv-media-gutter py-16 text-center">
        <p className="text-xl text-muted-foreground">Invalid media</p>
      </div>
    );
  }

  return <TvMediaViewResolved key={mediaId} mediaId={mediaId} />;
}

function TvMediaViewResolved({
  mediaId,
  initialMedia,
}: {
  mediaId: number;
  initialMedia?: Record<string, unknown>;
}) {
  // TV episode list never renders episode overviews — request the slim payload
  // (omits them) so long series load fast.
  const { media: mediaRecord, related, missing } = useMediaPageData(
    mediaId,
    initialMedia,
    { slim: true },
  );
  const media = (mediaRecord ?? initialMedia) as unknown as MediaDetail | null;

  useMarkTvBootReadyWhen(true);

  if (missing) {
    return (
      <div className="tv-ui tv-media-gutter py-16 text-center">
        <p className="text-xl text-muted-foreground">Title not found</p>
      </div>
    );
  }

  if (!media) return <TvMediaPageSkeleton />;

  return (
    <TvMediaViewContent
      media={media}
      related={related}
      includeDocumentTitle
      includeTheme
    />
  );
}

function TvMediaViewContent({
  media,
  related = [],
  serverShell = false,
  web = false,
  includeDocumentTitle = false,
  includeTheme = false,
}: {
  media: MediaDetail;
  related?: MediaItem[];
  serverShell?: boolean;
  web?: boolean;
  includeDocumentTitle?: boolean;
  includeTheme?: boolean;
}) {
  const [selectedSeasonId, setSelectedSeasonId] = useState<number | null>(null);
  const seasons = media.seasons ?? [];
  const showSeasons = media.type === "tv" && seasons.length > 0;
  const nextTarget = useMemo(() => resolveNextEpisodeTarget(media.seasons ?? []), [media.seasons]);
  const nextSeason = nextTarget ? seasons[nextTarget.seasonIndex] : undefined;
  const nextEpisode = nextSeason?.episodes.find(({ id }) => id === nextTarget?.episodeId);
  const season = seasons.find(({ id }) => id === selectedSeasonId) ?? nextSeason ?? seasons[0];
  const episodes = season?.episodes ?? [];
  const movieFile = media.files?.[0];
  const episodeListRef = useRef<HTMLDivElement>(null);
  const episodeSectionRef = useRef<HTMLElement>(null);
  const seasonSwitchRef = useRef<HTMLButtonElement | null>(null);
  const [nativeUhd, setNativeUhd] = useState(false);
  const webHd = useWebHdArtwork();
  const [failedArtwork, setFailedArtwork] = useState<Set<string>>(() => new Set());
  const markArtworkFailed = useCallback((url: string | null) => {
    if (!url) return;
    setFailedArtwork((current) => {
      if (current.has(url)) return current;
      const next = new Set(current);
      next.add(url);
      return next;
    });
  }, []);
  useLayoutEffect(() => setNativeUhd(hasAndroidUhdDisplay()), []);
  useEffect(() => {
    setFailedArtwork(new Set());
  }, [media.id]);
  const [titleMenu, setTitleMenu] = useState<"more" | "match" | null>(null);
  const [episodeActionMenuId, setEpisodeActionMenuId] = useState<number | null>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const moreMenu = useRef<HTMLElement>(null);
  const refocusMatch = useRef(false);
  const closeMore = useCallback(() => {
    setTitleMenu(null);
    requestAnimationFrame(() => {
      if (moreButton.current?.isConnected) focusTvItem(moreButton.current);
    });
  }, []);
  const closeEpisodeActionMenu = useCallback(() => {
    setEpisodeActionMenuId(null);
  }, []);
  const closeFixMatch = useCallback(() => {
    refocusMatch.current = true;
    setTitleMenu("more");
  }, []);
  useLayoutEffect(() => {
    if (titleMenu !== "more") return;
    const selector = refocusMatch.current ? "[data-tv-match-title]" : "[data-tv-item]";
    refocusMatch.current = false;
    const item = moreMenu.current?.querySelector<HTMLElement>(selector);
    if (item) focusTvItem(item);
    return registerTvCatalogDialogBack(closeMore);
  }, [closeMore, titleMenu]);
  useEffect(() => {
    setEpisodeActionMenuId(null);
  }, [media.id, season?.id]);
  const [watchedOverride, setWatchedOverride] = useState<boolean | null>(null);
  const [savingWatched, setSavingWatched] = useState(false);
  const [watchedSaveError, setWatchedSaveError] = useState(false);
  const watched = watchedOverride ?? Boolean(media.watchedAt);

  async function toggleWatched() {
    if (savingWatched) return;
    const next = !watched;
    setSavingWatched(true);
    setWatchedSaveError(false);
    try {
      await api.setMediaWatched(media.id, next);
      setWatchedOverride(next);
    } catch {
      setWatchedSaveError(true);
    } finally {
      setSavingWatched(false);
    }
  }

  // Optimistic per-episode watched overrides so marking an episode updates its
  // check badge / status immediately, before the server data refreshes.
  const [episodeWatchedOverrides, setEpisodeWatchedOverrides] = useState<
    Record<number, boolean>
  >({});
  const episodeIsWatched = useCallback((episode: MediaEpisode) =>
    episodeWatchedOverrides[episode.id] ?? isWatchCompleted(
      episode.watchProgress?.positionMs,
      episode.watchProgress?.durationMs ?? episode.durationMs,
    ),
  [episodeWatchedOverrides]);
  const fullyWatchedSeasonIds = useMemo(() => new Set(
    seasons
      .filter((option) =>
        option.episodes.length > 0 && option.episodes.every(episodeIsWatched),
      )
      .map((option) => option.id),
  ), [episodeIsWatched, seasons]);
  const initializedMediaIdRef = useRef<number | null>(null);
  const initializedEpisodeScrollRef = useRef<number | null>(null);

  // Next can keep the media page mounted but hidden while the player is open.
  // Reclaim focus when that page is shown again, without stealing it during
  // data refreshes while the page is visible.
  useLayoutEffect(() => () => {
    initializedMediaIdRef.current = null;
    initializedEpisodeScrollRef.current = null;
  }, []);

  // One shared handler for every episode's mark-watched toggle, so the rows can
  // stay cheap stateless components. Optimistic, with rollback on failure.
  const toggleEpisodeWatched = useCallback(
    (episodeId: number, nextWatched: boolean, durationMs?: number | null) => {
      setEpisodeWatchedOverrides((prev) => ({ ...prev, [episodeId]: nextWatched }));
      const duration = durationMs && durationMs > 0 ? durationMs : undefined;
      void api
        .saveProgress(
          {
            itemType: "episode",
            itemId: episodeId,
            // positionMs === durationMs reads as completed; 0 clears it.
            positionMs: nextWatched ? (duration ?? 1) : 0,
            durationMs: duration,
          },
          { mediaId: media.id },
        )
        .catch((err) => {
          console.warn("Failed to update episode watched state", err);
          setEpisodeWatchedOverrides((prev) => ({
            ...prev,
            [episodeId]: !nextWatched,
          }));
        });
    },
    [media.id],
  );

  useMarkTvBootReadyWhen(true);

  useDocumentTitle(includeDocumentTitle ? media.title : null);

  useLayoutEffect(() => {
    const seasonButton = seasonSwitchRef.current;
    if (!seasonButton) return;
    seasonSwitchRef.current = null;

    const split = seasonButton.closest("[data-tv-media-split]");
    const viewport = seasonButton.closest<HTMLElement>("[data-tv-scroll-viewport]");
    if (split && getComputedStyle(split).display === "grid") {
      if (viewport) resetTvScrollPosition(viewport);
      if (episodeListRef.current) resetTvScrollPosition(episodeListRef.current);
      return;
    }
    const lastEpisode = episodeListRef.current?.lastElementChild as HTMLElement | null;
    revealTvContentStart(lastEpisode ?? seasonButton);
  }, [season?.id]);

  useLayoutEffect(() => {
    if (web || !showSeasons) return;
    const list = episodeListRef.current;
    const section = episodeSectionRef.current;
    if (!list || !section) return;

    const apply = () => {
      const layout = fitTvEpisodeList(list);
      if (!layout) return;
      if (initializedEpisodeScrollRef.current !== media.id) {
        revealNextTvEpisode(list, layout);
        initializedEpisodeScrollRef.current = media.id;
      } else {
        keepTvEpisodeListAligned(list, layout);
      }
    };

    apply();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => apply());
    observer.observe(section);
    return () => observer.disconnect();
  }, [episodes.length, media.id, nextEpisode?.id, season?.id, showSeasons, web]);

  useEffect(() => {
    // Data refreshes must not grab focus from the current control. The primary
    // action keeps Resume one press away without scrolling past earlier episodes.
    if (serverShell || web || initializedMediaIdRef.current === media.id) return;
    const frame = requestAnimationFrame(() => {
      initializedMediaIdRef.current = media.id;
      markTvBootContentReady();
      if (!focusMediaPlayItem()) focusFirstContentItem();
    });
    return () => cancelAnimationFrame(frame);
  }, [media.id, serverShell, web, nextEpisode?.id, movieFile?.id]);

  const heroHd = web && webHd ? "original" : true;
  const backdropUrl = tvImageUrl(media.backdropPath, { hd: heroHd });
  const posterUrl = tvImageUrl(media.posterPath, { hd: heroHd });
  const rawBackdrop = backdropUrl ?? (showSeasons ? posterUrl : null);
  const backdrop = rawBackdrop && !failedArtwork.has(rawBackdrop) ? rawBackdrop : null;
  const posterAvailable = posterUrl && !failedArtwork.has(posterUrl) ? posterUrl : null;
  const originalBackdrop = api.imageUrl(media.backdropPath, { hd: "original" });
  const watchedEpisodeCount = episodes.filter(episodeIsWatched).length;
  const movieDuration = media.watchProgress?.durationMs ?? movieFile?.durationMs;
  const moviePosition = media.watchProgress?.positionMs;
  const movieCanResume = Boolean(
    movieFile &&
      canResumePlayback(
        watched ? null : moviePosition,
        movieDuration,
      ),
  );
  const actionEpisode = episodeActionMenuId != null
    ? episodes.find((episode) => episode.id === episodeActionMenuId)
    : undefined;
  const actionEpisodeDurationMs =
    actionEpisode?.watchProgress?.durationMs ?? actionEpisode?.durationMs;
  const actionEpisodeWatched = actionEpisode
    ? episodeIsWatched(actionEpisode)
    : false;
  const actionEpisodeCanRestart = Boolean(
    actionEpisode &&
      canResumePlayback(
        actionEpisode.watchProgress?.positionMs,
        actionEpisodeDurationMs,
      ) &&
      !actionEpisodeWatched,
  );
  const isMovie = media.type === "movie";
  const seriesLabel = seasons.length > 0 ? `${seasons.length} ${seasons.length === 1 ? "season" : "seasons"}` : null;
  const metaLabel = [
    media.year,
    isMovie && movieFile?.durationMs ? formatWatchLength(movieFile.durationMs) : seriesLabel,
  ].filter(Boolean).join(" · ");
  const nextDuration = nextEpisode?.watchProgress?.durationMs ?? nextEpisode?.durationMs;
  const episodeCanResume = nextEpisode && canResumePlayback(
    nextEpisode.watchProgress?.positionMs,
    nextDuration,
  );
  const showRelated = (web || !serverShell) && related.length > 0;
  const showThemeControl = includeTheme && media.hasThemeMusic;
  const needsMatch = Boolean(media.needsMatch) || !media.tmdbId;

  const movieProgress = movieCanResume && moviePosition && movieDuration
    ? { percent: moviePosition / movieDuration * 100, label: episodeStatusLabel(moviePosition, movieDuration, true) }
    : null;
  const artwork = (
    <div className="tv-media-hero" data-tv-media-poster-art={!backdropUrl && backdrop ? "" : undefined} data-tv-media-art-fallback={!backdrop ? "" : undefined} aria-hidden="true">
      {backdrop && originalBackdrop && originalBackdrop !== backdrop ? (
        <picture>
          <source media={nativeUhd ? undefined : TV_UHD_HERO_MEDIA} srcSet={originalBackdrop} />
          {/* The artwork endpoint serves the original without resizing. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={backdrop} alt="" fetchPriority="high" className="tv-media-background absolute inset-0 h-full w-full object-cover" onError={() => markArtworkFailed(backdrop)} />
        </picture>
      ) : backdrop ? (
        <MediaImage
          src={backdrop}
          alt=""
          fill
          priority
          quality={TV_HERO_IMAGE_QUALITY}
          sizes={backdropUrl ? "100vw" : "48vw"}
          className="tv-media-background object-cover"
          onError={() => markArtworkFailed(backdrop)}
        />
      ) : (
        <MediaArtPlaceholder variant="hero" seed={media.id} mediaType={media.type} />
      )}
      <div className="tv-media-scrim absolute inset-0" />
    </div>
  );

  const page = (
    <div
      className="tv-media-page"
      data-web-media-page={web ? "" : undefined}
      data-tv-movie-page={isMovie ? "" : undefined}
      data-tv-series-page={showSeasons ? "" : undefined}
      data-tv-series-related={showRelated ? "" : undefined}
    >
      <div className={showSeasons ? "tv-media-split" : "tv-media-cinema"} data-tv-media-split={showSeasons ? "" : undefined} inert={titleMenu != null}>
        {showSeasons && artwork}
        <section
          className="tv-media-header"
          data-tv-media-summary={showSeasons ? "" : undefined}
          data-tv-media-no-backdrop={backdrop ? undefined : ""}
        >
          {!showSeasons && artwork}

          <div data-tv-whole-row="" className="tv-media-header-copy relative z-10">
            <div className="tv-media-identity flex items-start gap-4">
              {!backdrop && posterUrl && (
                <div className="tv-media-poster shrink-0">
                  {posterAvailable ? (
                    <MediaImage
                      src={posterAvailable}
                      alt=""
                      width={112}
                      height={168}
                      priority
                      quality={TV_HERO_IMAGE_QUALITY}
                      sizes="7rem"
                      className="aspect-[2/3] w-full rounded-xl poster-shadow"
                      onError={() => markArtworkFailed(posterUrl)}
                    />
                  ) : (
                    <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl poster-shadow">
                      <MediaArtPlaceholder variant="poster" seed={media.id} mediaType={media.type} />
                    </div>
                  )}
                </div>
              )}

              <div className="flex min-w-0 flex-1 flex-col">
                <p className="tv-media-eyebrow">{isMovie ? "Movie" : "Series"}</p>
                <MediaTitle
                  key={`${media.id}:${media.tmdbId ?? ""}`}
                  title={media.title}
                  logoPath={media.logoPath}
                  fitLogoToDevicePixels={!web}
                  className="tv-media-title mb-2"
                  textClassName="line-clamp-2"
                  logoSlotClassName="[--title-logo-height:var(--tv-media-logo-height)] [--title-logo-width:100%]"
                />
                {metaLabel && <p className="tv-media-facts">{metaLabel}</p>}
                {media.overview && (
                  <p className="tv-media-overview mb-3">
                    {media.overview}
                  </p>
                )}

                {needsMatch && (
                  <p className="mb-2 text-xs text-accent/90">
                    Unmatched — choose Match title in More.
                  </p>
                )}
              </div>
            </div>
            {nextEpisode && nextSeason && (
              <p className="tv-media-next">
                <strong>{nextEpisode.title || `Episode ${nextEpisode.episodeNumber}`}</strong>
                <span>S{nextSeason.seasonNumber} E{nextEpisode.episodeNumber}
                  {nextDuration ? ` · ${episodeStatusLabel(nextEpisode.watchProgress?.positionMs, nextDuration, Boolean(episodeCanResume))}` : ""}
                </span>
              </p>
            )}
            <div
              data-tv-row=""
              data-tv-content-row=""
              data-tv-wrap-nav=""
              className="tv-media-actions"
            >
              {isMovie && movieFile && (
                <TvFocusLink
                  href={routes.watch("movie", movieFile.id, media.id)}
                  data-tv-media-play=""
                  className="tv-media-play inline-flex items-center gap-2"
                >
                  <Play aria-hidden="true" className="h-4 w-4 fill-current" />
                  {watched ? "Play again" : movieCanResume ? "Resume" : "Play"}
                </TvFocusLink>
              )}
              {nextEpisode && nextSeason && (
                <TvFocusLink
                  href={routes.watch("episode", nextEpisode.id, media.id)}
                  data-tv-media-play=""
                  aria-label={`${episodeCanResume ? "Resume" : "Play"} season ${nextSeason.seasonNumber}, episode ${nextEpisode.episodeNumber}`}
                  className="tv-media-play inline-flex items-center gap-2"
                >
                  <Play aria-hidden="true" className="h-4 w-4 shrink-0 fill-current" />
                  {episodeCanResume ? "Resume" : "Play"}
                </TvFocusLink>
              )}
              <TvFavoriteButton mediaId={media.id} initialFavorite={media.isFavorite} />
              <div className="tv-media-more-stack flex flex-col items-start gap-2 self-start">
                <TvFocusButton
                  ref={moreButton}
                  onClick={() => setTitleMenu("more")}
                  aria-haspopup="dialog"
                  aria-expanded={titleMenu === "more"}
                  className="inline-flex items-center justify-center gap-2"
                >
                  <Ellipsis aria-hidden="true" className="size-5" /> More
                </TvFocusButton>
                {showThemeControl && <ThemeMusicPageControl />}
              </div>
            </div>
            {movieProgress && (
              <div className="tv-media-progress">
                <progress max={100} value={movieProgress.percent} aria-label="Playback progress" />
                <span>{movieProgress.label}</span>
              </div>
            )}
          </div>
        </section>

        {showSeasons && (
          <section
            ref={episodeSectionRef}
            className="tv-media-episodes"
            data-tv-media-episodes=""
            aria-labelledby="tv-media-episode-heading"
          >
            <header className="tv-media-episode-header">
              <TvSectionHeading
                id="tv-media-episode-heading"
                meta={episodes.length > 0 ? (
                  <>
                    {episodes.length} {episodes.length === 1 ? "episode" : "episodes"}
                    {watchedEpisodeCount > 0 ? (
                      <span className="text-accent">
                        {watchedEpisodeCount === episodes.length
                          ? " · All watched"
                          : ` · ${watchedEpisodeCount} watched`}
                      </span>
                    ) : null}
                  </>
                ) : undefined}
              >
                Episodes
              </TvSectionHeading>
              {web ? (
                <WebSeasonPicker
                  seasons={seasons}
                  selectedSeasonId={season?.id ?? null}
                  completedSeasonIds={fullyWatchedSeasonIds}
                  onSelect={(option, button) => {
                    if (option.id === season?.id) return;
                    seasonSwitchRef.current = button;
                    setSelectedSeasonId(option.id);
                  }}
                />
              ) : (
                <div
                  data-tv-row=""
                  data-tv-content-row=""
                  data-tv-scroll-row=""
                  data-tv-media-seasons=""
                  role="group"
                  aria-label="Seasons"
                  className={cn(tvScrollRowClassName, "tv-media-season-row")}
                >
                  {seasons.map((option) => (
                    <TvFocusButton
                      key={option.id}
                      variant="chip"
                      selected={season?.id === option.id}
                      onClick={(event) => {
                        if (option.id === season?.id) return;
                        seasonSwitchRef.current = event.currentTarget;
                        setSelectedSeasonId(option.id);
                      }}
                      className="px-4 py-2 text-sm"
                    >
                      <span className="block truncate">{option.name ?? `Season ${option.seasonNumber}`}</span>
                    </TvFocusButton>
                  ))}
                </div>
              )}
            </header>

            {episodes.length ? (
              <div
                ref={episodeListRef}
                data-tv-scroll-viewport=""
                data-tv-row=""
                data-tv-content-row=""
                data-tv-vertical=""
                data-tv-whole-list=""
                className="tv-media-episode-list flex flex-col gap-2"
              >
                {episodes.map((ep, episodeIndex) => {
                  const episodeDurationMs = ep.watchProgress?.durationMs ?? ep.durationMs;
                  const episodeCanResume = canResumePlayback(
                    ep.watchProgress?.positionMs,
                    episodeDurationMs,
                  );
                  const progressPct =
                    episodeCanResume && episodeDurationMs
                      ? Math.min(
                          100,
                          ((ep.watchProgress?.positionMs ?? 0) / episodeDurationMs) * 100,
                        )
                      : 0;
                  const episodeWatched = episodeIsWatched(ep);
                  const timeLeft = episodeCanResume && !episodeWatched
                    ? episodeStatusLabel(ep.watchProgress?.positionMs, episodeDurationMs, true)
                    : null;

                  return (
                    <div
                      key={ep.id}
                      data-tv-episode-row=""
                      className="flex items-center gap-1"
                    >
                      <TvFocusLink
                        href={routes.watch("episode", ep.id, media.id)}
                        variant="card"
                        data-tv-episode-id={ep.id}
                        data-tv-episode-play=""
                        data-tv-episode-next={ep.id === nextEpisode?.id ? "" : undefined}
                        className="tv-media-episode flex min-w-0 flex-1 items-center"
                      >
                      <div className="tv-episode-still relative shrink-0 overflow-hidden rounded-lg bg-muted">
                        <EpisodeStillArtwork
                          episodeId={ep.id}
                          episodeNumber={ep.episodeNumber}
                          durationMs={ep.durationMs}
                          stillPath={ep.stillPath}
                          priority={episodeIndex < 5}
                        />
                        {!episodeWatched && progressPct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/55" aria-hidden="true">
                            <div className="h-full bg-primary" style={{ width: `${progressPct}%` }} />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="tv-media-episode-title truncate">{ep.title ?? `Episode ${ep.episodeNumber}`}</p>
                        <p className="tv-media-episode-meta text-muted-foreground">
                          E{String(ep.episodeNumber).padStart(2, "0")}
                          {episodeDurationMs ? ` · ${formatWatchLength(episodeDurationMs)}` : ""}
                        </p>
                      </div>
                      {(episodeWatched || timeLeft) && (
                        <span className="tv-media-episode-status">
                          {episodeWatched ? <><Check aria-hidden="true" /> Watched</> : timeLeft}
                        </span>
                      )}
                      {web && !episodeWatched && progressPct > 0 && (
                        <span className="tv-media-episode-progress" aria-hidden="true">
                          <span style={{ width: `${progressPct}%` }} />
                        </span>
                      )}
                    </TvFocusLink>
                    <TvEpisodeActions
                      fileId={ep.id}
                      mediaId={media.id}
                      watched={episodeWatched}
                      episodeNumber={ep.episodeNumber}
                      canRestart={episodeCanResume && !episodeWatched}
                      interactive={web}
                      onToggleWatched={() =>
                        toggleEpisodeWatched(ep.id, !episodeWatched, episodeDurationMs)
                      }
                    />
                    {web && (
                      <button
                        type="button"
                        className="tv-episode-overflow"
                        aria-label={`More actions for episode ${ep.episodeNumber}`}
                        aria-haspopup="dialog"
                        aria-expanded={episodeActionMenuId === ep.id}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setEpisodeActionMenuId((current) =>
                            current === ep.id ? null : ep.id,
                          );
                        }}
                      >
                        <Ellipsis aria-hidden="true" className="tv-episode-overflow-icon" />
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            ) : <p className="tv-media-episode-empty text-muted-foreground">No episodes in this season.</p>}
          </section>
        )}
      </div>

      {showRelated && (
        <div className="tv-media-related" data-tv-movie-related={isMovie ? "" : undefined} inert={titleMenu != null}>
          <TvRow title={isMovie ? "More from your library" : "More series in your library"} prefetchItems={related}>
            {related.map((item) => (
              <TvPoster key={item.id} item={item} layout={isMovie ? "landscape" : "row"} />
            ))}
          </TvRow>
        </div>
      )}

      {titleMenu === "more" && (
        <TvWatchSideSheet className="tv-media-more-sheet" onDismiss={web ? closeMore : undefined}>
          <aside
            ref={moreMenu}
            data-tv-watch-menu=""
            role="dialog"
            aria-modal="true"
            aria-label="More options"
            className="tv-media-more flex h-full min-h-0 flex-col"
            onKeyDown={(event) => {
              if (event.key === "Escape") { event.preventDefault(); closeMore(); }
            }}
          >
            <h2 className="tv-media-more-title">More options</h2>
            <div data-tv-scroll-viewport="" className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
              <TvWatchMenuList className="gap-2">
                {movieCanResume && movieFile && (
                  <TvPlaybackOptions type="movie" fileId={movieFile.id} mediaId={media.id} onNavigate={() => setTitleMenu(null)} />
                )}
                <TvWatchedButton watched={watched} saving={savingWatched} onToggle={() => void toggleWatched()} />
                {web && movieFile && (
                  <DirectDownloadButton
                    fileId={movieFile.id}
                    type="movie"
                    label="Download movie"
                    aria-label="Download movie"
                    data-tv-item=""
                    className="tv-media-more-download"
                    onClick={closeMore}
                  />
                )}
                <TvFocusButton data-tv-match-title="" onClick={() => setTitleMenu("match")}>
                  <ScanSearch aria-hidden="true" className="size-5" /> Match title
                </TvFocusButton>
                <TvFocusButton onClick={closeMore}>
                  <ArrowLeft aria-hidden="true" className="size-5" /> Back
                </TvFocusButton>
              </TvWatchMenuList>
              {watchedSaveError && <p role="status" className="mt-2 text-sm text-accent">Couldn’t update watched status. Try again.</p>}
            </div>
          </aside>
        </TvWatchSideSheet>
      )}
      {web && actionEpisode && season && (
        <WebEpisodeActionSheet
          fileId={actionEpisode.id}
          mediaId={media.id}
          seasonNumber={season.seasonNumber}
          episodeNumber={actionEpisode.episodeNumber}
          episodeTitle={actionEpisode.title ?? `Episode ${actionEpisode.episodeNumber}`}
          watched={actionEpisodeWatched}
          canRestart={actionEpisodeCanRestart}
          onToggleWatched={() =>
            toggleEpisodeWatched(
              actionEpisode.id,
              !actionEpisodeWatched,
              actionEpisodeDurationMs,
            )
          }
          onClose={closeEpisodeActionMenu}
        />
      )}
      <FixMatchDialog
        open={titleMenu === "match"}
        onClose={closeFixMatch}
        mediaId={media.id}
        mediaType={media.type}
        initialTitle={media.title}
        initialYear={media.year}
        currentImdbId={media.imdbId}
        currentTmdbId={media.tmdbId}
        tv={!web}
        onMatched={() => {
          invalidateApiCache(`media:${media.id}`);
          window.location.assign(window.location.pathname + window.location.search);
        }}
      />
    </div>
  );

  if (includeTheme && media.hasThemeMusic) {
    return <ThemeMusicProvider mediaId={media.id}>{page}</ThemeMusicProvider>;
  }

  return page;
}
