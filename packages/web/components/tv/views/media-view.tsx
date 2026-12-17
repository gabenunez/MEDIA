"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMediaRouteId } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import { Check, Play, ScanSearch } from "lucide-react";
import { TV_HERO_IMAGE_QUALITY, TV_LIST_IMAGE_QUALITY, TV_UHD_HERO_MEDIA, tvImageUrl } from "@/lib/tv-image";
import { routes } from "@/lib/routes";
import { TvFocusButton, TvFocusLink } from "@/components/tv/tv-focus-link";
import { TvFavoriteButton } from "@/components/tv/tv-favorite-button";
import { TvWatchedButton } from "@/components/tv/tv-watched-button";
import { TvPlaybackOptions } from "@/components/tv/tv-playback-options";
import { TvEpisodeActions } from "@/components/tv/tv-episode-actions";
import { TvSectionHeading } from "@/components/tv/tv-page-header";
import { TvPoster } from "@/components/tv/tv-poster";
import { TvRow, tvScrollRowClassName } from "@/components/tv/tv-row";
import { ThemeMusicProvider, ThemeMusicWaveform } from "@/components/theme-music-player";
import { FixMatchDialog } from "@/components/fix-match-dialog";
import { episodeStatusLabel, formatWatchLength, getPlaybackButtonLabel, canResumePlayback } from "@/lib/utils";
import { isWatchCompleted } from "@media-app/shared";
import { resolveNextEpisodeTarget } from "@/lib/playback-utils";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusFirstContentItem, focusMediaPlayItem, focusTvItem, resetTvScrollPosition, revealTvContentStart } from "@/lib/tv-focus";
import { cn } from "@/lib/utils";
import { MediaImage } from "@/components/media-image";
import { MediaTitle } from "@/components/media-title";
import { invalidateApiCache } from "@/lib/api-cache";
import { api } from "@/lib/api";
import { hasAndroidUhdDisplay } from "@/lib/android-bridge";
import type { MediaItem } from "@/lib/api";
import type { MediaDetail } from "@/app/media/types";
import { useMediaPageData } from "@/lib/use-media-page-data";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { TvMediaPageSkeleton } from "@/lib/route-loading";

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
  includeDocumentTitle = false,
  includeTheme = false,
}: {
  media: MediaDetail;
  related?: MediaItem[];
  serverShell?: boolean;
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
  const movieFile = media.files?.[0];
  const episodeListRef = useRef<HTMLDivElement>(null);
  const seasonSwitchRef = useRef<HTMLButtonElement | null>(null);
  const [nativeUhd, setNativeUhd] = useState(false);
  useLayoutEffect(() => setNativeUhd(hasAndroidUhdDisplay()), []);
  const [fixMatchOpen, setFixMatchOpen] = useState(false);
  const matchButton = useRef<HTMLButtonElement>(null);
  const closeFixMatch = useCallback(() => {
    setFixMatchOpen(false);
    requestAnimationFrame(() => {
      if (matchButton.current?.isConnected) focusTvItem(matchButton.current);
    });
  }, []);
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
  const initializedMediaIdRef = useRef<number | null>(null);

  // Next can keep the media page mounted but hidden while the player is open.
  // Reclaim focus when that page is shown again, without stealing it during
  // data refreshes while the page is visible.
  useLayoutEffect(() => () => {
    initializedMediaIdRef.current = null;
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
    if (viewport && split && getComputedStyle(split).display === "grid") {
      resetTvScrollPosition(viewport);
      return;
    }
    const lastEpisode = episodeListRef.current?.lastElementChild as HTMLElement | null;
    revealTvContentStart(lastEpisode ?? seasonButton);
  }, [season?.id]);

  useEffect(() => {
    // Data refreshes must not grab focus from the current control. The primary
    // action keeps Resume one press away without scrolling past earlier episodes.
    if (serverShell || initializedMediaIdRef.current === media.id) return;
    const frame = requestAnimationFrame(() => {
      initializedMediaIdRef.current = media.id;
      markTvBootContentReady();
      if (!focusMediaPlayItem()) focusFirstContentItem();
    });
    return () => cancelAnimationFrame(frame);
  }, [media.id, serverShell, nextEpisode?.id, movieFile?.id]);

  const backdropUrl = tvImageUrl(media.backdropPath, { hd: true });
  const posterUrl = tvImageUrl(media.posterPath, { hd: true });
  const backdrop = backdropUrl ?? (showSeasons ? posterUrl : null);
  const originalBackdrop = !showSeasons ? api.imageUrl(media.backdropPath, { hd: "original" }) : null;
  const episodes = season?.episodes ?? [];
  const watchedEpisodeCount = episodes.filter((ep) =>
    episodeWatchedOverrides[ep.id] ?? isWatchCompleted(
      ep.watchProgress?.positionMs,
      ep.watchProgress?.durationMs ?? ep.durationMs,
    ),
  ).length;
  const moviePlaybackLabel = movieFile
    ? getPlaybackButtonLabel(
        watched ? null : media.watchProgress?.positionMs,
        media.watchProgress?.durationMs ?? movieFile.durationMs,
      )
    : "Play";
  const movieCanResume = Boolean(
    movieFile &&
      canResumePlayback(
        watched ? null : media.watchProgress?.positionMs,
        media.watchProgress?.durationMs ?? movieFile?.durationMs,
      ),
  );
  const seriesLabel = seasons.length === 0 ? "Series" : `${seasons.length} ${seasons.length === 1 ? "season" : "seasons"}`;
  const metaLabel = [
    media.type === "movie" ? "Movie" : seriesLabel,
    media.year,
    movieFile?.durationMs ? formatWatchLength(movieFile.durationMs) : null,
  ].filter(Boolean).join(" · ");
  const episodeCanResume = nextEpisode && canResumePlayback(
    nextEpisode.watchProgress?.positionMs,
    nextEpisode.watchProgress?.durationMs ?? nextEpisode.durationMs,
  );
  const showRelated = !serverShell && related.length > 0;
  const showThemeWaveform = media.hasThemeMusic && (includeTheme || serverShell);
  const needsMatch = Boolean(media.needsMatch) || !media.tmdbId;

  const page = (
    <div className="tv-media-page">
      <div className={showSeasons ? "tv-media-split" : "tv-media-cinema"} data-tv-media-split={showSeasons ? "" : undefined}>
        <section
          className="tv-media-header"
          data-tv-media-summary={showSeasons ? "" : undefined}
          data-tv-media-no-backdrop={backdrop ? undefined : ""}
        >
          <div className="tv-media-hero" aria-hidden="true">
            {backdrop && originalBackdrop && originalBackdrop !== backdrop ? (
              <picture>
                <source media={nativeUhd ? undefined : TV_UHD_HERO_MEDIA} srcSet={originalBackdrop} />
                {/* The artwork endpoint serves the original without resizing. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={backdrop} alt="" fetchPriority="high" className="tv-media-background absolute inset-0 h-full w-full object-cover" />
              </picture>
            ) : backdrop ? (
              <MediaImage
                src={backdrop}
                alt=""
                fill
                priority
                quality={TV_HERO_IMAGE_QUALITY}
                sizes={showSeasons ? "(min-width: 1200px) and (min-height: 275px) 25rem, (min-width: 600px) and (min-height: 275px) 36vw, 100vw" : "100vw"}
                className="tv-media-background object-cover"
              />
            ) : (
              <div className="signal-grid absolute inset-0" />
            )}
            <div className="tv-media-scrim absolute inset-0" />
            {showThemeWaveform && (
              <ThemeMusicWaveform
                showPeakMarks={false}
                className="absolute inset-x-0 bottom-0 h-16 w-full [mask-image:linear-gradient(to_top,black_15%,transparent)]"
              />
            )}
          </div>

          <div data-tv-whole-row="" className="tv-media-header-copy relative z-10">
            <div className="tv-media-identity flex items-start gap-4">
              {!backdrop && posterUrl && (
                <div className="tv-media-poster shrink-0">
                  <MediaImage
                    src={posterUrl}
                    alt=""
                    width={112}
                    height={168}
                    priority
                    quality={TV_HERO_IMAGE_QUALITY}
                    sizes="7rem"
                    className="aspect-[2/3] w-full rounded-md poster-shadow"
                  />
                </div>
              )}

              <div className="flex min-w-0 flex-1 flex-col">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-primary">
                  {metaLabel}
                </p>
                <MediaTitle
                  key={`${media.id}:${media.tmdbId ?? ""}`}
                  title={media.title}
                  logoPath={media.logoPath}
                  fitLogoToDevicePixels
                  className="tv-media-title mb-2"
                  textClassName="line-clamp-2"
                  logoSlotClassName="[--title-logo-height:var(--tv-media-logo-height)] [--title-logo-width:100%]"
                />
                {media.overview && (
                  <p className="tv-media-overview mb-3">
                    {media.overview}
                  </p>
                )}

                {needsMatch && (
                  <p className="mb-2 text-xs text-amber-100/85">
                    Unmatched — pick the correct listing below.
                  </p>
                )}
              </div>
            </div>
            <div
              data-tv-row=""
              data-tv-content-row=""
              data-tv-wrap-nav=""
              className="tv-media-actions"
            >
              {media.type === "movie" && movieFile && (
                <div className="tv-media-playback-actions">
                  <TvFocusLink
                    href={routes.watch("movie", movieFile.id, media.id)}
                    data-tv-media-play=""
                    className="tv-media-play inline-flex items-center gap-2 bg-primary text-primary-foreground"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {watched ? "Play again" : moviePlaybackLabel}
                  </TvFocusLink>
                  {movieCanResume && !watched && (
                    <TvPlaybackOptions
                      type="movie"
                      fileId={movieFile.id}
                      mediaId={media.id}
                    />
                  )}
                </div>
              )}
              {nextEpisode && nextSeason && (
                <TvFocusLink
                  href={routes.watch("episode", nextEpisode.id, media.id)}
                  data-tv-media-play=""
                  aria-label={`${episodeCanResume ? "Resume" : "Play"} season ${nextSeason.seasonNumber}, episode ${nextEpisode.episodeNumber}`}
                  className="tv-media-play inline-flex items-center gap-2 bg-primary text-primary-foreground"
                >
                  <Play aria-hidden="true" className="h-4 w-4 shrink-0 fill-current" />
                  {episodeCanResume ? "Resume" : "Play"} S{nextSeason.seasonNumber} E{nextEpisode.episodeNumber}
                </TvFocusLink>
              )}
              <div className="tv-media-secondary-actions">
                <TvFavoriteButton
                  mediaId={media.id}
                  initialFavorite={media.isFavorite}
                  compact={showSeasons}
                />
                <TvWatchedButton
                  watched={watched}
                  saving={savingWatched}
                  onToggle={() => void toggleWatched()}
                  compact={showSeasons}
                />
                <TvFocusButton
                  ref={matchButton}
                  onClick={() => setFixMatchOpen(true)}
                  aria-label={needsMatch ? "Match title" : "Wrong match?"}
                  title={showSeasons ? (needsMatch ? "Match title" : "Wrong match?") : undefined}
                  className="inline-flex items-center justify-center text-muted-foreground"
                >
                  {showSeasons ? (
                    <><ScanSearch aria-hidden="true" className="h-5 w-5" /> Match</>
                  ) : needsMatch ? "Match title" : "Wrong match?"}
                </TvFocusButton>
              </div>
            </div>
            <p role="status" className={watchedSaveError ? "mt-2 text-sm text-amber-100" : "sr-only"}>
              {watchedSaveError && "Couldn’t update watched status. Try again."}
            </p>
          </div>
        </section>

        {showSeasons && (
          <section className="tv-media-episodes" data-tv-media-episodes="" data-tv-sticky-region="" aria-labelledby="tv-media-episode-heading">
            <header className="tv-media-episode-header" data-tv-sticky-header="" data-tv-scroll-anchor="">
              <TvSectionHeading
                id="tv-media-episode-heading"
                meta={episodes.length > 0 ? (
                  <>
                    {season?.name ?? `Season ${season?.seasonNumber}`} · {episodes.length} total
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
            </header>

            {episodes.length ? (
              <div
                ref={episodeListRef}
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
                  const episodeWatched =
                    episodeWatchedOverrides[ep.id] ??
                    isWatchCompleted(ep.watchProgress?.positionMs, episodeDurationMs);
                  const statusLabel = episodeWatched
                    ? "Watched"
                    : episodeStatusLabel(
                        ep.watchProgress?.positionMs,
                        episodeDurationMs,
                        episodeCanResume,
                      );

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
                      <div className="tv-episode-still relative shrink-0 overflow-hidden rounded-md bg-muted">
                        {ep.stillPath ? (
                          <MediaImage
                            src={tvImageUrl(ep.stillPath)}
                            alt=""
                            fill
                            // Only eagerly load the handful above the fold; lazy-load
                            // the rest so navigating to a long season doesn't decode
                            // every still at once (slow on TV WebViews).
                            priority={episodeIndex < 5}
                            loading={episodeIndex < 5 ? "eager" : "lazy"}
                            quality={TV_LIST_IMAGE_QUALITY}
                            sizes="(min-width: 1200px) and (min-height: 675px) clamp(8rem, 22vh, 10rem), clamp(5.5rem, 29vh, 8rem)"
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center font-mono text-base font-bold text-muted-foreground">
                            {String(ep.episodeNumber).padStart(2, "0")}
                          </div>
                        )}
                        {episodeWatched ? (
                          <div className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-foreground shadow">
                            <Check className="h-4 w-4" strokeWidth={3} />
                          </div>
                        ) : (
                          progressPct > 0 && (
                            <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/55">
                              <div className="h-full bg-accent" style={{ width: `${progressPct}%` }} />
                            </div>
                          )
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "tv-media-episode-title truncate",
                            episodeWatched && "text-muted-foreground",
                          )}
                        >
                          <span className="mr-2 font-mono text-primary">
                            E{String(ep.episodeNumber).padStart(2, "0")}
                          </span>
                          {ep.title ?? `Episode ${ep.episodeNumber}`}
                        </p>
                        <p
                          className={cn(
                            "tv-media-episode-meta",
                            episodeCanResume || episodeWatched
                              ? "text-accent"
                              : "text-muted-foreground",
                          )}
                        >
                          {statusLabel}
                        </p>
                      </div>
                    </TvFocusLink>
                    <TvEpisodeActions
                      fileId={ep.id}
                      mediaId={media.id}
                      watched={episodeWatched}
                      canRestart={episodeCanResume && !episodeWatched}
                      onToggleWatched={() =>
                        toggleEpisodeWatched(ep.id, !episodeWatched, episodeDurationMs)
                      }
                    />
                  </div>
                  );
                })}
              </div>
            ) : <p className="tv-media-episode-empty text-muted-foreground">No episodes in this season.</p>}
          </section>
        )}
      </div>

      {showRelated && (
        <TvRow
          title={
            media.type === "movie"
              ? "More films in your library"
              : "More series in your library"
          }
          className="mt-4"
          prefetchItems={related}
        >
          {related.map((item) => (
            <TvPoster key={item.id} item={item} />
          ))}
        </TvRow>
      )}

      <FixMatchDialog
        open={fixMatchOpen}
        onClose={closeFixMatch}
        mediaId={media.id}
        mediaType={media.type}
        initialTitle={media.title}
        initialYear={media.year}
        currentImdbId={media.imdbId}
        currentTmdbId={media.tmdbId}
        tv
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
