import { History, Info, Play, Sparkles } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { MediaBang } from "@/components/media-icon";
import { MediaImage } from "@/components/media-image";
import { MediaTitle } from "@/components/media-title";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import type { TvHomeSpotlightData } from "@/lib/tv-home-spotlight";
import { TV_HERO_IMAGE_QUALITY } from "@/lib/tv-image";
import { api } from "@/lib/api";
import { hasAndroidUhdDisplay } from "@/lib/android-bridge";
import { cn } from "@/lib/utils";

// At about 2560 device pixels across, the 76%-wide image already exceeds the HD backdrop tier.
const UHD_HERO_MEDIA = [
  "(min-width: 2560px)",
  "(min-width: 1700px) and (min-resolution: 1.5dppx)",
  "(min-width: 1280px) and (min-resolution: 2dppx)",
  "(min-width: 850px) and (min-resolution: 3dppx)",
].join(", ");

export function TvHomeSpotlight({ featured, tv }: { featured: TvHomeSpotlightData; tv: boolean }) {
  const [nativeUhd, setNativeUhd] = useState(false);
  useLayoutEffect(() => setNativeUhd(tv && hasAndroidUhdDisplay()), [tv]);

  const backdropPath = (tv && featured.seriesBackdropPath) || featured.backdropPath;
  const path = backdropPath || featured.posterPath;
  const art = api.imageUrl(path, { hd: tv });
  const original = tv ? api.imageUrl(path, { hd: "original" }) : null;
  const EyeIcon = featured.detailsHref ? History : Sparkles;
  const ActionIcon = featured.detailsHref ? Play : Info;

  return (
    <section className="tv-home-spotlight" data-tv-spotlight-no-art={art ? undefined : ""} aria-labelledby="tv-home-spotlight-title">
      <div className="tv-home-spotlight-art" aria-hidden="true">
        {art && (
          <div className={cn("tv-home-spotlight-image", !backdropPath && "tv-home-spotlight-poster")}>
            {tv ? (
              <picture>
                {original !== art && original && <source media={nativeUhd ? undefined : UHD_HERO_MEDIA} srcSet={original} />}
                {/* The local artwork route supplies the requested resolution directly. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={art} alt="" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
              </picture>
            ) : (
              <MediaImage
                src={art}
                fill
                priority
                quality={TV_HERO_IMAGE_QUALITY}
                sizes={backdropPath ? "76vw" : "43vw"}
                className="object-cover"
              />
            )}
          </div>
        )}
      </div>
      <div data-tv-whole-row="" className="tv-home-spotlight-copy">
        <p className="tv-home-spotlight-wordmark">
          MEDIA<MediaBang />
        </p>
        <p className="tv-home-spotlight-eyebrow">
          <EyeIcon aria-hidden="true" />
          {featured.heading}
        </p>
        <MediaTitle
          key={`${featured.mediaId}:${featured.heading}:${tv}`}
          id="tv-home-spotlight-title"
          title={featured.title}
          logoPath={featured.logoPath}
          logoDataUrl={featured.logoDataUrl}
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
        {featured.progress && (
          <progress
            className="tv-home-spotlight-progress"
            value={featured.progress.percent}
            max={100}
            aria-label="Playback progress"
          />
        )}
        <div data-tv-row="" data-tv-content-row="" data-tv-wrap-nav="" className="tv-home-spotlight-actions">
          <TvFocusLink
            href={featured.href}
            className="tv-home-spotlight-action bg-primary text-primary-foreground"
            data-tv-video-item=""
            aria-label={`${featured.action}: ${featured.title}`}
          >
            <ActionIcon aria-hidden="true" className={featured.detailsHref ? "fill-current" : undefined} />
            {featured.action}
          </TvFocusLink>
          {featured.detailsHref && (
            <TvFocusLink href={featured.detailsHref} className="tv-home-spotlight-action">
              Details
            </TvFocusLink>
          )}
        </div>
      </div>
    </section>
  );
}
