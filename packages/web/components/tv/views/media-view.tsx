"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMediaRouteId } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import { Check, CheckCircle2, Play } from "lucide-react";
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
import { focusEpisodeItem, focusFirstContentItem, focusMediaPlayItem } from "@/lib/tv-focus";
import { cn } from "@/lib/utils";
import { MediaImage } from "@/components/media-image";
import { MediaTitle } from "@/components/media-title";
import { invalidateApiCache } from "@/lib/api-cache";
import { api } from "@/lib/api";
import type { MediaItem } from "@/lib/api";
import type { MediaDetail } from "@/app/media/types";
import { useMediaPageData } from "@/lib/use-media-page-data";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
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
  const [selectedSeason, setSelectedSeason] = useState(0);
  const [fixMatchOpen, setFixMatchOpen] = useState(false);
  const [watched, setWatched] = useState(Boolean(media.watchedAt));
  // Optimistic per-episode watched overrides so marking an episode updates its
  // check badge / status immediately, before the server data refreshes.
  const [episodeWatchedOverrides, setEpisodeWatchedOverrides] = useState<
    Record<number, boolean>
  >({});
  const nextEpisodeIdRef = useRef<number | null>(null);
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

  useEffect(() => {
    // API refreshes replace the media object. Do not steal focus after the
    // viewer selects Favorite, a season, or any other media-page control.
    if (initializedMediaIdRef.current === media.id) return;
    if (media.type === "tv" && !media.seasons?.length) return;

    initializedMediaIdRef.current = media.id;
    let nextEpisodeId: number | null = null;
    if (media.type === "tv" && media.seasons?.length) {
      const target = resolveNextEpisodeTarget(media.seasons);
      setSelectedSeason(target?.seasonIndex ?? 0);
      nextEpisodeId = target?.episodeId ?? null;
      nextEpisodeIdRef.current = nextEpisodeId;
    } else {
      setSelectedSeason(0);
      nextEpisodeIdRef.current = null;
    }

    requestAnimationFrame(() => {
      if (media.type === "movie" && focusMediaPlayItem()) return;
      if (media.type === "tv" && nextEpisodeId != null && focusEpisodeItem(nextEpisodeId)) {
        return;
      }
      focusFirstContentItem();
    });
  }, [media.id, media.type, media.seasons]);

  const backdropUrl = tvImageUrl(media.backdropPath, { hd: true });
  const posterUrl = tvImageUrl(media.posterPath, { hd: true });
  const seasons = media.seasons ?? [];
  const episodes = seasons[selectedSeason]?.episodes ?? [];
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
    <div className="tv-media-page">
      <section
        className="relative mb-4 overflow-hidden"
        data-tv-scroll-anchor=""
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

        <div className="relative z-10 tv-media-gutter">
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
                  sizes="7rem"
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
                logoSlotClassName="[--title-logo-height:5rem] [--title-logo-width:20rem]"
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
              {watched && (
                <div className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Already watched
                </div>
              )}

              <div
                data-tv-row=""
                data-tv-content-row=""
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
                  mediaId={media.id}
                  initialWatched={watched}
                  className="!gap-2 !px-4 !py-2 !text-sm"
                  onChange={setWatched}
                />
                {needsMatch && (
                  <TvFocusButton
                    onClick={() => setFixMatchOpen(true)}
                    className="rounded-lg px-4 text-muted-foreground"
                  >
                    Match title
                  </TvFocusButton>
                )}
              </div>
              {!needsMatch && (
                <div
                  data-tv-row=""
                  data-tv-content-row=""
                  className="mt-1"
                >
                  <TvFocusButton
                    onClick={() => setFixMatchOpen(true)}
                    className="!min-h-0 !px-1 !py-1 text-xs text-muted-foreground/60"
                  >
                    Wrong match?
                  </TvFocusButton>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {media.type === "tv" && seasons.length > 0 && (
        <section>
          <div className="tv-media-gutter">
            <TvSectionHeading>Seasons</TvSectionHeading>
          </div>
          <div
            data-tv-row=""
            data-tv-content-row=""
            data-tv-scroll-row=""
            className={cn(tvScrollRowClassName, "tv-media-season-row mb-3")}
          >
            {seasons.map((season, idx) => (
              <TvFocusButton
                key={season.id}
                variant="chip"
                selected={selectedSeason === idx}
                onClick={() => setSelectedSeason(idx)}
                className="px-4 py-2 text-sm"
              >
                {season.name ?? `Season ${season.seasonNumber}`}
              </TvFocusButton>
            ))}
          </div>

          <div className="tv-media-gutter">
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
            <div
              data-tv-row=""
              data-tv-content-row=""
              data-tv-vertical=""
              className="flex flex-col gap-1.5"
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
                    className="tv-media-episode flex min-w-0 flex-1 items-center gap-4 px-3 py-2"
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
                        sizes="8.5rem"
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
        onClose={() => setFixMatchOpen(false)}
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
