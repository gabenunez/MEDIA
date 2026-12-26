"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { api } from "@/lib/api";
import { tvImageUrl } from "@/lib/tv-image";
import { NEXT_EPISODE_COUNTDOWN_SECONDS } from "@/lib/playback-utils";
import { PLAYBACK_IMAGE_QUALITY, PLAYBACK_IMAGE_WIDTH } from "@/lib/next-image-url";
import { cn } from "@/lib/utils";
import { usePreloadedImage } from "@/lib/use-preloaded-image";
import type { NextEpisodeCountdownState } from "@/lib/use-next-episode-countdown";

interface NextEpisodeCountdownOverlayProps {
  countdown: NextEpisodeCountdownState;
  label: string;
  onCancel: () => void;
  onPlayNow: () => void;
  tv?: boolean;
  seriesTitle?: string | null;
  fallbackArt?: string | null;
}

/** Circular progress loader overlaid on the next-episode still. */
function CountdownLoader({
  secondsLeft,
  total,
  size,
}: {
  secondsLeft: number;
  total: number;
  size: "tv" | "desktop";
}) {
  const r = 28;
  const c = 2 * Math.PI * r;
  const progress = Math.max(0, Math.min(1, secondsLeft / total));
  const dim = size === "tv" ? "h-11 w-11" : "h-12 w-12";

  return (
    <div className={cn("relative shrink-0 text-primary", dim)} aria-hidden="true">
      <svg viewBox="0 0 68 68" className="h-full w-full -rotate-90">
        <circle
          cx="34"
          cy="34"
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="4"
        />
        <circle
          cx="34"
          cy="34"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          className="transition-[stroke-dashoffset] duration-1000 ease-linear"
        />
      </svg>
      <span
        className={cn(
          "absolute inset-0 flex items-center justify-center font-semibold tabular-nums text-white",
          size === "tv" ? "text-base" : "text-lg",
        )}
      >
        {secondsLeft}
      </span>
    </div>
  );
}

function PreviewStill({
  url,
  ready,
  className,
  sizes,
  quality,
  eager,
  onError,
}: {
  url: string;
  ready: boolean;
  className?: string;
  sizes: string;
  quality: number;
  eager?: boolean;
  onError?: () => void;
}) {
  return (
    <MediaImage
      src={url}
      alt=""
      fill
      priority
      loading={eager ? "eager" : undefined}
      quality={quality}
      sizes={sizes}
      className={cn(
        "object-cover transition-opacity duration-200",
        ready ? "opacity-100" : "opacity-0",
        className,
      )}
      onError={onError}
    />
  );
}

/**
 * Inline “up next” card — bottom-right over the playing/ended frame.
 * Auto-advances; Play now starts immediately; Cancel dismisses the prompt.
 */
export function NextEpisodeCountdownOverlay({
  countdown,
  label,
  onCancel,
  onPlayNow,
  tv = false,
  seriesTitle: _seriesTitle,
  fallbackArt,
}: NextEpisodeCountdownOverlayProps) {
  void _seriesTitle;

  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const previewPath = countdown.episode.stillPath ?? fallbackArt ?? null;
  const previewUrl = tv
    ? tvImageUrl(previewPath, { hd: true })
    : api.imageUrl(previewPath, { hd: true });
  const showPreview = Boolean(previewUrl && failedPreview !== previewUrl);
  const previewReady = usePreloadedImage(
    previewUrl,
    PLAYBACK_IMAGE_WIDTH,
    PLAYBACK_IMAGE_QUALITY,
  );
  const secondsLeft = countdown.secondsLeft;
  const statusText = secondsLeft === null
    ? "Next episode"
    : `Next episode playing in ${secondsLeft} ${secondsLeft === 1 ? "second" : "seconds"}`;

  const actions = tv ? (
    <div
      data-tv-row=""
      data-tv-content-row=""
      className="flex items-center gap-2"
    >
      <TvFocusButton
        data-tv-next-play=""
        onClick={onPlayNow}
        className="min-w-0 flex-1 whitespace-nowrap rounded-lg bg-primary px-2 py-2.5 text-sm font-semibold text-primary-foreground"
      >
        Play now
      </TvFocusButton>
      <TvFocusButton
        data-tv-next-cancel=""
        onClick={onCancel}
        className="min-w-0 flex-1 whitespace-nowrap rounded-lg px-2 py-2.5 text-sm font-semibold text-white"
      >
        Cancel
      </TvFocusButton>
    </div>
  ) : (
    <div className="flex flex-col gap-2">
      <Button
        autoFocus
        onClick={onPlayNow}
        className="w-full rounded-lg px-4 py-2.5 font-semibold"
      >
        Play now
      </Button>
      <Button
        variant="outline"
        onClick={onCancel}
        className="w-full rounded-lg border-white/20 bg-black/80 px-4 py-2.5 font-semibold text-white hover:bg-white/10"
      >
        Cancel
      </Button>
    </div>
  );

  const preview = (
    <div
      data-tv-watch-next-preview=""
      className="relative aspect-video w-full overflow-hidden rounded-xl border-2 border-white/20 bg-neutral-950"
    >
      {showPreview ? (
        <PreviewStill
          url={previewUrl!}
          ready={previewReady}
          eager={tv}
          quality={PLAYBACK_IMAGE_QUALITY}
          sizes={tv ? "32vw" : "20rem"}
          onError={() => setFailedPreview(previewUrl)}
        />
      ) : (
        <div className="relative h-full w-full">
          <MediaArtPlaceholder
            variant="landscape"
            seed={countdown.episode.id}
            mediaType="tv"
          />
          {!tv && (
            <span className="absolute inset-0 z-[3] flex items-center justify-center font-mono text-3xl font-bold text-white/75 drop-shadow">
              {String(countdown.episode.episodeNumber).padStart(2, "0")}
            </span>
          )}
        </div>
      )}

      {/* Solid scrim — no backdrop-blur (Android TV WebView). */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/55 to-black/15" />

      {secondsLeft !== null && (
        <div className="pointer-events-none absolute right-3 top-3">
          <CountdownLoader
            secondsLeft={secondsLeft}
            total={NEXT_EPISODE_COUNTDOWN_SECONDS}
            size={tv ? "tv" : "desktop"}
          />
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 p-3.5 pt-10">
        <p
          className={cn(
            "font-semibold leading-snug text-white",
            tv ? "text-base" : "text-sm",
          )}
          aria-live={tv ? undefined : "polite"}
        >
          {tv ? "Next episode" : statusText}
        </p>
        {tv && secondsLeft !== null && (
          <span className="sr-only" aria-live="polite">{statusText}</span>
        )}
        <p
          className={cn(
            "mt-1 truncate text-white/75",
            tv ? "text-sm" : "text-xs",
          )}
        >
          {label}
        </p>
        {secondsLeft !== null && (
          <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full bg-primary transition-[width] duration-1000 ease-linear"
              style={{ width: `${(secondsLeft / NEXT_EPISODE_COUNTDOWN_SECONDS) * 100}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );

  const card = (
    <div className="flex flex-col gap-3">
      {preview}
      {actions}
    </div>
  );

  if (tv) {
    return (
      <div
        data-tv-watch-next-episode=""
        role="dialog"
        aria-label="Next episode"
        className="pointer-events-none absolute bottom-10 right-10 z-30 w-[min(22rem,32vw)] animate-tv-next-episode-in"
      >
        <div className="pointer-events-auto">{card}</div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Next episode"
      className="pointer-events-none absolute bottom-8 right-8 z-30 w-[min(20rem,38vw)] animate-tv-next-episode-in"
    >
      <div className="pointer-events-auto">{card}</div>
    </div>
  );
}
