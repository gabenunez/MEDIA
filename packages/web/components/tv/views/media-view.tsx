"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMediaRouteId } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import { Check, Play } from "lucide-react";
import { TV_HERO_IMAGE_QUALITY, TV_LIST_IMAGE_QUALITY, tvImageUrl } from "@/lib/tv-image";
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
import { episodeStatusLabel, getPlaybackButtonLabel, canResumePlayback } from "@/lib/utils";
import { isWatchCompleted } from "@media-app/shared";
import { resolveNextEpisodeTarget } from "@/lib/playback-utils";
import { useDocumentTitle } from "@/lib/use-document-title";
import { focusEpisodeItem, focusFirstContentItem, focusMediaPlayItem, focusTvItem, revealTvContentStart } from "@/lib/tv-focus";
import { cn } from "@/lib/utils";
import { MediaImage } from "@/components/media-image";
import { MediaTitle } from "@/components/media-title";
import { invalidateApiCache } from "@/lib/api-cache";
import { api } from "@/lib/api";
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
  const season = seasons.find(({ id }) => id === selectedSeasonId) ?? seasons[0];
  const episodeListRef = useRef<HTMLDivElement>(null);
  const seasonSwitchRef = useRef<HTMLButtonElement | null>(null);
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
  const initialFocusRef = useRef<{ seasonId: number | null; episodeId: number | null } | null>(null);
  const initializedMediaIdRef = useRef<number | null>(null);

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
    // API refreshes replace the media object. Do not steal focus after the
    // viewer selects Favorite, a season, or any other media-page control.
    if (serverShell || initializedMediaIdRef.current === media.id) return;
    if (media.type === "tv" && !media.seasons?.length) return;

    initializedMediaIdRef.current = media.id;
    const target = media.type === "tv" ? resolveNextEpisodeTarget(media.seasons ?? []) : null;
    const seasonId = media.seasons?.[target?.seasonIndex ?? 0]?.id ?? null;
    initialFocusRef.current = { seasonId, episodeId: target?.episodeId ?? null };
    setSelectedSeasonId(seasonId);
  }, [media.id, media.type, media.seasons, serverShell]);

  useLayoutEffect(() => {
    const seasonButton = seasonSwitchRef.current;
    if (!seasonButton) return;
    seasonSwitchRef.current = null;

    // A short season can fit with the title header after replacing a longer list.
    const lastEpisode = episodeListRef.current?.lastElementChild as HTMLElement | null;
    revealTvContentStart(lastEpisode ?? seasonButton);
  }, [season?.id]);

  useEffect(() => {
    const pending = initialFocusRef.current;
    if (!pending || pending.seasonId !== (season?.id ?? null)) return;
    // Wait for the selected season to render and the route scroll reset to run.
    const frame = requestAnimationFrame(() => {
      initialFocusRef.current = null;
      markTvBootContentReady();
      if (media.type === "movie" && focusMediaPlayItem()) return;
      if (pending.episodeId != null && focusEpisodeItem(pending.episodeId)) {
        return;
      }
      focusFirstContentItem();
    });
    return () => cancelAnimationFrame(frame);
  }, [media.id, media.type, media.seasons, season?.id]);

  const backdropUrl = tvImageUrl(media.backdropPath, { hd: true });
  const posterUrl = tvImageUrl(media.posterPath, { hd: true });
  const episodes = season?.episodes ?? [];
  const watchedEpisodeCount = episodes.filter((ep) =>
    isWatchCompleted(
      ep.watchProgress?.positionMs,
      ep.watchProgress?.durationMs ?? ep.durationMs,
    ),
  ).length;
  const movieFile = media.files?.[0];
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
  const typeLabel = media.type === "movie" ? "Movie" : "Series";
  const metaLabel = [typeLabel, media.year].filter(Boolean).join(" · ");
  const showRelated = !serverShell && related.length > 0;
  const showThemeWaveform = media.hasThemeMusic && (includeTheme || serverShell);
  const needsMatch = Boolean(media.needsMatch) || !media.tmdbId;

  const page = (
    <div className="tv-media-page" data-tv-series={showSeasons ? "" : undefined}>
      <section
        className="relative mb-4 overflow-hidden"
        data-tv-media-no-backdrop={backdropUrl ? undefined : ""}
      >
        <div className="tv-media-hero" aria-hidden="true">
          {backdropUrl ? (
            <MediaImage
              src={backdropUrl}
              alt=""
              fill
              priority
              quality={TV_HERO_IMAGE_QUALITY}
              sizes="100vw"
              className="object-cover"
            />
          ) : (
            <div className="signal-grid absolute inset-0" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-background/25" />
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/55 to-transparent" />
          {showThemeWaveform && (
            <ThemeMusicWaveform
              showPeakMarks={false}
              className="absolute inset-x-0 bottom-0 h-16 w-full [mask-image:linear-gradient(to_top,black_15%,transparent)]"
            />
          )}
        </div>

        <div data-tv-whole-row="" className="relative z-10 tv-media-gutter">
          <div className="flex items-start gap-4">
            <div className="tv-media-poster shrink-0">
              {posterUrl ? (
                <MediaImage
                  src={posterUrl}
                  alt=""
                  width={112}
                  height={168}
                  priority
                  quality={TV_HERO_IMAGE_QUALITY}
                  sizes={showSeasons ? "clamp(5rem, 17.5vh, 7rem)" : "7rem"}
                  className="aspect-[2/3] w-full rounded-md poster-shadow"
                />
              ) : (
                <div className="signal-grid aspect-[2/3] w-full rounded-md bg-muted" />
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col">
              <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-primary">
                {metaLabel}
              </p>
              <MediaTitle
                key={`${media.id}:${media.tmdbId ?? ""}`}
                title={media.title}
                logoPath={media.logoPath}
                logoDataUrl={media.logoDataUrl}
                className="tv-media-title mb-2"
                textClassName="line-clamp-2"
                logoSlotClassName="[--title-logo-height:var(--tv-media-logo-height,5rem)] [--title-logo-width:20rem]"
              />
              {media.overview && (
                <p className="tv-media-overview mb-3 line-clamp-2 max-w-3xl">
                  {media.overview}
                </p>
              )}

              {needsMatch && (
                <p className="mb-2 text-xs text-amber-100/85">
                  Unmatched — pick the correct listing below.
                </p>
              )}
              <div
                data-tv-row=""
                data-tv-content-row=""
                data-tv-wrap-nav=""
                className="tv-media-actions flex flex-wrap items-center py-0.5"
              >
                {media.type === "movie" && movieFile && (
                  <>
                    <TvFocusLink
                      href={routes.watch("movie", movieFile.id, media.id)}
                      data-tv-media-play=""
                      className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 text-primary-foreground"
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
                  </>
                )}
                <TvFavoriteButton
                  mediaId={media.id}
                  initialFavorite={media.isFavorite}
                  className="!gap-2 !px-4 !py-2 !text-sm"
                />
                <TvWatchedButton
                  watched={watched}
                  saving={savingWatched}
                  onToggle={() => void toggleWatched()}
                />
                <TvFocusButton
                  ref={matchButton}
                  onClick={() => setFixMatchOpen(true)}
                  className="rounded-lg px-4 text-muted-foreground"
                >
                  {needsMatch ? "Match title" : "Wrong match?"}
                </TvFocusButton>
              </div>
              <p role="status" className={watchedSaveError ? "mt-2 text-sm text-amber-100" : "sr-only"}>
                {watchedSaveError && "Couldn’t update watched status. Try again."}
              </p>
            </div>
          </div>
        </div>
      </section>

      {showSeasons && (
        <section>
          <div data-tv-scroll-anchor="" className="tv-media-gutter tv-media-season-picker">
            <TvSectionHeading>Seasons</TvSectionHeading>
            <div
              data-tv-row=""
              data-tv-content-row=""
              data-tv-scroll-row=""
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
                  {option.name ?? `Season ${option.seasonNumber}`}
                </TvFocusButton>
              ))}
            </div>
          </div>

          <div className="tv-media-gutter">
            <div data-tv-whole-row="">
              <TvSectionHeading
                meta={episodes.length > 0 ? (
                  <>
                    {episodes.length} total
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
            </div>
            <div
              ref={episodeListRef}
              data-tv-row=""
              data-tv-content-row=""
              data-tv-vertical=""
              data-tv-whole-list=""
              className="flex flex-col gap-2"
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
                    className="tv-media-episode flex min-w-0 flex-1 items-center gap-4 px-3 py-1"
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
                        sizes="clamp(5.5rem, 16vh, 8.5rem)"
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
          </div>
        </section>
      )}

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
