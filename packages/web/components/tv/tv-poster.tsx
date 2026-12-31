"use client";

import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { TV_LIST_IMAGE_QUALITY, tvImageUrl } from "@/lib/tv-image";
import { routes } from "@/lib/routes";
import type { MediaItem } from "@/lib/api";
import Link from "next/link";
import { tvPosterLinkClassName } from "@/components/tv/tv-focus-link";
import { prefetchPosterFocus } from "@/lib/prefetch-artwork";
import { cn } from "@/lib/utils";
import { useTvMode } from "@/lib/tv-mode";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { measurePosterTitleMarquee, PosterTitle } from "@/components/poster-title";
import { measureTvMarqueeShift } from "@/lib/tv-marquee";
import { useHighResolutionArtwork } from "@/lib/use-web-hd-artwork";
import {
  PENDING_DOWNLOAD_STATE_LABELS,
  pendingDownloadDetail,
} from "@/lib/pending-downloads";

interface TvPosterProps {
  item: MediaItem;
  href?: string;
  className?: string;
  progress?: number;
  subtitle?: string;
  /** Next.js priority decode — use for the first visible tiles only. */
  priority?: boolean;
  /** Catalog grids use larger posters; the home spotlight shelf uses wide artwork. */
  layout?: "row" | "grid" | "landscape";
  homeShelf?: boolean;
  onOpen?: (mediaId: number) => void;
}

export const TvPoster = memo(function TvPoster({
  item,
  href,
  className,
  progress,
  subtitle,
  priority = false,
  layout = "row",
  homeShelf = false,
  onOpen,
}: TvPosterProps) {
  const router = useRouter();
  const landscape = layout === "landscape";
  const linkHref = href ?? routes.media(item.id);
  const pending = item.pendingDownload;
  const pendingDisplay = item.pendingDownloadDisplay;
  const onTv = useTvMode();
  const onTvHome = onTv && homeShelf;
  // Every card uses the larger cache tier on UHD so browser/WebView scaling
  // never enlarges a 500px poster to the physical size of its rendered tile.
  const hd = useHighResolutionArtwork();
  const imageUrl = tvImageUrl(landscape ? item.backdropPath ?? item.posterPath : item.posterPath, { hd });
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl && failedImageUrl !== imageUrl);
  const inGrid = layout === "grid";
  const useTitleMarquee = onTv || item.type === "movie";
  const pendingDetail = pendingDisplay?.detail ??
    (pending ? pendingDownloadDetail(pending) : undefined);
  const pendingStateLabel = pendingDisplay?.stateLabel ??
    (pending ? PENDING_DOWNLOAD_STATE_LABELS[pending.state] : undefined);
  const detail = pendingDetail ?? subtitle ?? (inGrid
    ? [item.year, item.type === "movie" ? "Movie" : "TV"].filter(Boolean).join(" · ")
    : undefined);
  const accessibleName = [item.title, pendingDetail ?? detail, progress !== undefined && progress > 0
    ? `${Math.min(100, Math.round(progress))}% watched`
    : undefined].filter(Boolean).join(", ");
  // Android TV WebView often never loads lazy images inside horizontal rows/grids.
  // Keep eager decode on TV, but only mark the first few tiles as priority.
  const loading = onTv || priority ? ("eager" as const) : ("lazy" as const);
  const subtitleRef = useRef<HTMLParagraphElement>(null);
  const [marqueeShiftPx, setMarqueeShiftPx] = useState(0);

  const measureSubtitleMarquee = useCallback(() => {
    const el = subtitleRef.current;
    const inner = el?.firstElementChild;
    if (!el) {
      setMarqueeShiftPx(0);
      return;
    }
    const textEl = inner instanceof HTMLElement ? inner : el;
    setMarqueeShiftPx(measureTvMarqueeShift(el, textEl));
  }, []);

  useEffect(() => {
    setMarqueeShiftPx(0);
  }, [subtitle]);

  const warmNavigation = useCallback((event: SyntheticEvent<HTMLAnchorElement>) => {
    if (useTitleMarquee) measurePosterTitleMarquee(event.currentTarget);
    prefetchPosterFocus(item, router, linkHref);
    if (!inGrid && subtitle) measureSubtitleMarquee();
  }, [inGrid, item, linkHref, measureSubtitleMarquee, router, subtitle, useTitleMarquee]);

  const artwork = (
    <div className={cn(
      "tv-poster-art relative overflow-hidden bg-muted",
      inGrid ? "rounded-xl" : "rounded-lg",
    )}>
      {showImage ? (
        <MediaImage
          src={imageUrl}
          alt=""
          fill
          data-tv-artwork=""
          priority={priority}
          loading={loading}
          quality={TV_LIST_IMAGE_QUALITY}
          sizes={
            !onTv
              ? landscape
                ? "(max-width: 704px) 11rem, (max-width: 1216px) 25vw, 19rem"
                : "(max-width: 640px) 42vw, 10rem"
              : onTvHome
              ? landscape ? "(max-width: 500px) 44vw, 31vw" : "(max-width: 500px) 24vw, 20vw"
              : landscape
              ? "(min-width: 3570px) 58rem, (min-width: 740px) 26vw, 12rem"
              : inGrid
              ? "(min-width: 1920px) 11rem, 9rem"
              : "(min-width: 3200px) and (min-height: 1600px) 11rem, (min-width: 1920px) 7.5rem, 7rem"
          }
          className="object-cover"
          onError={() => setFailedImageUrl(imageUrl ?? null)}
        />
      ) : (
        <MediaArtPlaceholder
          variant={landscape ? "landscape" : "poster"}
          seed={item.id}
          mediaType={item.type}
        />
      )}

      {pending ? (
        <>
          <div className="tv-pending-download-scrim" aria-hidden="true" />
          <span className="tv-pending-download-badge">
            <LoaderCircle className="size-3 motion-safe:animate-spin" aria-hidden="true" />
            {pendingStateLabel}
          </span>
          <span className="tv-pending-download-progress" aria-hidden="true">
            <span />
          </span>
        </>
      ) : null}

      {progress !== undefined && progress > 0 && (
        <div className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-white/25",
          inGrid ? "h-1.5" : "h-1",
        )}>
          <div
            className={cn(
              "h-full bg-accent",
              progress >= 99.5 ? "w-full" : "rounded-r-full",
            )}
            style={{ width: `${Math.min(100, progress)}%` }}
          />
        </div>
      )}
    </div>
  );
  const widthClass = inGrid
    ? "min-w-0 w-full"
    : landscape
      ? "tv-landscape-link"
      : "w-[var(--tv-poster-width,7rem)]";

  if (pending) {
    return (
      <div data-tv-poster-layout={layout} className={cn("tv-poster-tile shrink-0", className)}>
        <div
          data-tv-pending-download={pendingDisplay?.id ?? pending.id}
          role="img"
          aria-label={accessibleName}
          className={cn("tv-pending-download block cursor-default", widthClass)}
        >
          {artwork}
          <p className={cn("tv-poster-title text-muted-foreground", inGrid ? "tv-catalog-title" : "line-clamp-2 leading-snug")}>
            {item.title}
          </p>
          {inGrid ? (
            <p className="tv-catalog-meta text-muted-foreground">{pendingDetail}</p>
          ) : (
            <p className="tv-poster-subtitle text-sm text-muted-foreground">{pendingDetail}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div data-tv-poster-layout={layout} className={cn("tv-poster-tile shrink-0", className)}>
      <Link
        href={linkHref}
        prefetch={!onTv}
        data-tv-item=""
        data-tv-video-item=""
        data-tv-media-id={item.id}
        tabIndex={0}
        className={cn(
          tvPosterLinkClassName,
          useTitleMarquee && "poster-title-link",
          widthClass,
        )}
        aria-label={accessibleName}
        onMouseEnter={warmNavigation}
        onFocus={warmNavigation}
        onClick={warmNavigation}
        onNavigate={onOpen ? () => onOpen(item.id) : undefined}
      >
        {artwork}
        {useTitleMarquee ? (
          <PosterTitle
            title={item.title}
            className={cn("tv-poster-title text-muted-foreground", !inGrid && "leading-snug")}
            wrap={!onTv}
          />
        ) : (
          <p className={cn("tv-poster-title text-muted-foreground", inGrid ? "tv-catalog-title" : "line-clamp-2 leading-snug")}>
            {item.title}
          </p>
        )}
        {inGrid && detail ? (
          <p className="tv-catalog-meta text-muted-foreground">{detail}</p>
        ) : subtitle ? (
          <p
            ref={subtitleRef}
            className="tv-poster-subtitle text-sm text-muted-foreground"
            data-tv-marquee={marqueeShiftPx < 0 ? "" : undefined}
            style={
              marqueeShiftPx < 0
                ? ({ "--tv-marquee-shift": `${marqueeShiftPx}px` } as CSSProperties)
                : undefined
            }
          >
            <span className="tv-poster-subtitle-text">{subtitle}</span>
          </p>
        ) : null}
      </Link>
    </div>
  );
});
