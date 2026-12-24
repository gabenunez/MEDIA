import { Info, Play } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { MediaImage } from "@/components/media-image";
import { MediaArtPlaceholder } from "@/components/lazy-media-art-placeholder";
import { MediaTitle } from "@/components/media-title";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import type { TvHomeSpotlightData } from "@/lib/tv-home-spotlight";
import { TV_HERO_IMAGE_QUALITY, TV_UHD_HERO_MEDIA } from "@/lib/tv-image";
import { api } from "@/lib/api";
import { hasAndroidUhdDisplay } from "@/lib/android-bridge";
import { cn } from "@/lib/utils";
import { rememberMediaType } from "@/lib/media-type-hints";
import { useWebHdArtwork } from "@/lib/use-web-hd-artwork";

export function TvHomeSpotlight({ featured, tv }: { featured: TvHomeSpotlightData; tv: boolean }) {
  const [nativeUhd, setNativeUhd] = useState(false);
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const webHd = useWebHdArtwork();
  useLayoutEffect(() => setNativeUhd(tv && hasAndroidUhdDisplay()), [tv]);

  const backdropPath = (tv && featured.seriesBackdropPath) || featured.backdropPath;
  const path = backdropPath || featured.posterPath;
  const art = api.imageUrl(path, {
    hd: webHd ? "original" : true,
  });
  const displayedArt = art && failedArt !== art ? art : null;
  const original = tv ? api.imageUrl(path, { hd: "original" }) : null;
  const ActionIcon = featured.detailsHref ? Play : Info;
  const rememberType = () => rememberMediaType(featured.mediaId, featured.mediaType);

  return (
    <section className="tv-home-spotlight" data-tv-spotlight-no-art={displayedArt ? undefined : ""} aria-labelledby="tv-home-spotlight-title">
      <div className="tv-home-spotlight-art" aria-hidden="true">
        {displayedArt ? (
          <div className={cn("tv-home-spotlight-image", !backdropPath && "tv-home-spotlight-poster")}>
            {tv ? (
              <picture>
                {original !== displayedArt && original && <source media={nativeUhd ? undefined : TV_UHD_HERO_MEDIA} srcSet={original} />}
                {/* The local artwork route supplies the requested resolution directly. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={displayedArt} alt="" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" onError={() => setFailedArt(displayedArt)} />
              </picture>
            ) : (
              <MediaImage
                src={displayedArt}
                fill
                priority
                quality={TV_HERO_IMAGE_QUALITY}
                sizes={backdropPath ? "100vw" : "43vw"}
                className="object-cover"
                onError={() => setFailedArt(displayedArt)}
              />
            )}
          </div>
        ) : (
          <MediaArtPlaceholder variant="hero" seed={featured.mediaId} mediaType={featured.mediaType} />
        )}
      </div>
      <div data-tv-whole-row="" className="tv-home-spotlight-copy">
        <p className="tv-home-spotlight-eyebrow">
          {featured.progress ? "Pick up where you left off" : featured.heading}
        </p>
        <MediaTitle
          key={`${featured.mediaId}:${featured.heading}:${tv}`}
          id="tv-home-spotlight-title"
          title={featured.title}
          logoPath={tv ? undefined : featured.logoPath}
          logoDataUrl={featured.logoDataUrl}
          logoSize={featured.logoSize}
          fitLogoToDevicePixels={tv}
          logoSlotClassName="[--title-logo-height:clamp(5rem,13vh,12rem)] [--title-logo-width:32rem]"
        />
        <div className="tv-home-spotlight-context">
          {featured.subtitle && <p className="tv-home-spotlight-subtitle">{featured.subtitle}</p>}
          <p className="tv-home-spotlight-meta">
            {featured.year && <span>{featured.year}</span>}
            <span>{featured.kind}</span>
            {featured.progress && <strong>{featured.progress.timeLeft}</strong>}
          </p>
        </div>
        <div data-tv-row="" data-tv-content-row="" data-tv-wrap-nav="" className="tv-home-spotlight-actions">
          <TvFocusLink
            href={featured.href}
            onMouseEnter={rememberType}
            onFocus={rememberType}
            onClick={rememberType}
            className="tv-home-spotlight-action tv-home-primary-action"
            data-tv-video-item=""
            aria-label={`${featured.action}: ${featured.title}`}
          >
            <ActionIcon aria-hidden="true" className={featured.detailsHref ? "fill-current" : undefined} />
            {featured.action}
          </TvFocusLink>
          {featured.detailsHref && (
            <TvFocusLink
              href={featured.detailsHref}
              onMouseEnter={rememberType}
              onFocus={rememberType}
              onClick={rememberType}
              className="tv-home-spotlight-action"
            >
              <Info aria-hidden="true" />
              Details
            </TvFocusLink>
          )}
        </div>
      </div>
    </section>
  );
}
