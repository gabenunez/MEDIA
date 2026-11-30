"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { Check, Play } from "lucide-react";
import { api } from "@/lib/api";
import { routes } from "@/lib/routes";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { TvSectionHeading } from "@/components/tv/tv-page-header";
import { OfflineDownloadButton } from "@/components/offline-download-button";
import { cn, formatDuration, getPlaybackButtonLabel, canResumePlayback } from "@/lib/utils";
import { isWatchCompleted } from "@media-app/shared";
import { resolveActiveSeasonIndex } from "@/lib/playback-utils";
import { MediaImage } from "@/components/media-image";
import { PlaybackOptionsMenu } from "@/components/playback-options-menu";
import type { MediaDetail } from "./types";

export function MediaDesktopSeasons({ media }: { media: MediaDetail }) {
  const [selectedSeason, setSelectedSeason] = useState(0);
  const headingId = useId();

  useEffect(() => {
    if (media.type === "tv" && media.seasons?.length) {
      setSelectedSeason(resolveActiveSeasonIndex(media.seasons));
    } else {
      setSelectedSeason(0);
    }
  }, [media]);

  if (media.type !== "tv" || !media.seasons?.length) return null;

  return (
    <section aria-labelledby={headingId} className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <TvSectionHeading id={headingId}>Episodes</TvSectionHeading>
      <div role="group" aria-label="Seasons" className="mb-4 flex gap-2 overflow-x-auto p-1">
        {media.seasons.map((season, idx) => (
          <TvFocusButton
            key={season.id}
            variant="chip"
            selected={selectedSeason === idx}
            aria-pressed={selectedSeason === idx}
            className="min-h-10 whitespace-nowrap px-3 text-sm"
            onClick={() => setSelectedSeason(idx)}
          >
            {season.name ?? `Season ${season.seasonNumber}`}
          </TvFocusButton>
        ))}
      </div>

      {(() => {
        const episodes = media.seasons[selectedSeason]?.episodes ?? [];
        const watchedCount = episodes.filter((ep) =>
          isWatchCompleted(
            ep.watchProgress?.positionMs,
            ep.watchProgress?.durationMs ?? ep.durationMs,
          ),
        ).length;
        if (episodes.length === 0) return null;
        const allWatched = watchedCount === episodes.length;
        return (
          <p
            className={cn(
              "mb-4 flex items-center gap-1.5 text-sm",
              allWatched ? "text-accent" : "text-muted-foreground",
            )}
          >
            {allWatched && <Check className="h-4 w-4" />}
            {watchedCount} of {episodes.length} watched
          </p>
        );
      })()}

      <div className="space-y-3">
        {media.seasons[selectedSeason]?.episodes.map((ep) => {
          const episodeDurationMs = ep.watchProgress?.durationMs ?? ep.durationMs;
          const episodeActionLabel = getPlaybackButtonLabel(
            ep.watchProgress?.positionMs,
            episodeDurationMs,
          );
          const episodeCanResume = canResumePlayback(
            ep.watchProgress?.positionMs,
            episodeDurationMs,
          );
          const episodeWatched = isWatchCompleted(
            ep.watchProgress?.positionMs,
            episodeDurationMs,
          );

          return (
            <div
              key={ep.id}
              className="group relative flex items-center gap-4 overflow-visible rounded-md border border-border/80 bg-card/70 p-3 transition-all hover:border-primary/50 hover:bg-card sm:p-4"
            >
              <div className="absolute inset-y-0 left-0 w-1 rounded-l-md bg-primary/0 transition-colors group-hover:bg-primary" />
              <Link
                href={routes.watch("episode", ep.id, media.id)}
                className="relative flex min-w-0 flex-1 items-center gap-4"
                aria-label={`${episodeActionLabel}: Episode ${ep.episodeNumber}, ${ep.title}`}
              >
                <div className="relative flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                  {ep.stillPath ? (
                    <MediaImage
                      src={api.imageUrl(ep.stillPath)}
                      alt=""
                      fill
                      sizes="7rem"
                      className="object-cover"
                    />
                  ) : (
                    <span className="font-mono text-2xl font-bold text-muted-foreground">
                      {String(ep.episodeNumber).padStart(2, "0")}
                    </span>
                  )}
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play className="h-8 w-8 fill-white text-white" />
                  </div>
                  {episodeWatched ? (
                    <div className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-sm">
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </div>
                  ) : (
                    episodeCanResume &&
                    episodeDurationMs && (
                      <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/30">
                        <div
                          className="h-full bg-accent"
                          style={{
                            width: `${Math.min(100, ((ep.watchProgress?.positionMs ?? 0) / episodeDurationMs) * 100)}%`,
                          }}
                        />
                      </div>
                    )
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className={cn("font-medium", episodeWatched && "text-muted-foreground")}>
                    <span className="mr-2 font-mono text-xs text-primary">
                      E{String(ep.episodeNumber).padStart(2, "0")}
                    </span>
                    {ep.title}
                  </p>
                  {ep.overview && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                      {ep.overview}
                    </p>
                  )}
                </div>
                <span
                  className={cn(
                    "hidden shrink-0 font-mono text-xs sm:inline",
                    episodeWatched ? "text-accent" : "text-muted-foreground",
                  )}
                >
                  {episodeWatched
                    ? "Watched"
                    : episodeActionLabel === "Play" && ep.durationMs
                      ? formatDuration(ep.durationMs)
                      : episodeActionLabel}
                </span>
              </Link>
              <div className="relative z-10 flex shrink-0 flex-col items-end gap-2">
                {episodeCanResume && (
                  <PlaybackOptionsMenu type="episode" fileId={ep.id} mediaId={media.id} />
                )}
                <OfflineDownloadButton fileId={ep.id} type="episode" size="sm" />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
