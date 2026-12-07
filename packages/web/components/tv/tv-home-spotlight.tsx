import { History, Info, Play, Sparkles } from "lucide-react";
import { MediaBang } from "@/components/media-icon";
import { MediaImage } from "@/components/media-image";
import { MediaTitle } from "@/components/media-title";
import { TvFocusLink } from "@/components/tv/tv-focus-link";
import type { TvHomeSpotlightData } from "@/lib/tv-home-spotlight";
import { TV_HERO_IMAGE_QUALITY, tvImageUrl } from "@/lib/tv-image";
import { cn } from "@/lib/utils";

export function TvHomeSpotlight({ featured }: { featured: TvHomeSpotlightData }) {
  const backdrop = tvImageUrl(featured.backdropPath, { hd: true });
  const art = backdrop ?? tvImageUrl(featured.posterPath, { hd: true });
  const EyeIcon = featured.detailsHref ? History : Sparkles;
  const ActionIcon = featured.detailsHref ? Play : Info;

  return (
    <section className="tv-home-spotlight" data-tv-spotlight-no-art={art ? undefined : ""} aria-labelledby="tv-home-spotlight-title">
      <div className="tv-home-spotlight-art" aria-hidden="true">
        {art && (
          <div className={cn("tv-home-spotlight-image", !backdrop && "tv-home-spotlight-poster")}>
            <MediaImage
              src={art}
              fill
              priority
              quality={TV_HERO_IMAGE_QUALITY}
              sizes={backdrop ? "76vw" : "43vw"}
              className="object-cover"
            />
          </div>
        )}
      </div>
      <div className="tv-home-spotlight-copy">
        <p className="tv-home-spotlight-wordmark">
          MEDIA<MediaBang />
        </p>
        <p className="tv-home-spotlight-eyebrow">
          <EyeIcon aria-hidden="true" />
          {featured.heading}
        </p>
        <MediaTitle
          key={`${featured.mediaId}:${featured.heading}`}
          id="tv-home-spotlight-title"
          title={featured.title}
          logoPath={featured.logoPath}
          logoDataUrl={featured.logoDataUrl}
          logoSlotClassName="[--title-logo-height:clamp(5rem,13vh,12rem)] [--title-logo-width:32rem]"
        />
        {featured.subtitle && <p className="tv-home-spotlight-subtitle">{featured.subtitle}</p>}
        <p className="tv-home-spotlight-meta">
          {featured.year && <span>{featured.year}</span>}
          <span>{featured.kind}</span>
          {featured.progress && <strong>{featured.progress.timeLeft}</strong>}
        </p>
        {featured.progress && (
          <progress
            className="tv-home-spotlight-progress"
            value={featured.progress.percent}
            max={100}
            aria-label="Playback progress"
          />
        )}
        <div data-tv-row="" data-tv-content-row="" className="tv-home-spotlight-actions">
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
