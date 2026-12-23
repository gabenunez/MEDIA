import { cn } from "@/lib/utils";

type MediaArtVariant = "hero" | "poster" | "landscape";

function seedHash(seed: number, mediaType?: "movie" | "tv") {
  const magnitude = Math.abs(Math.trunc(seed)) || 1;
  return magnitude + (mediaType === "tv" ? 2 : 0);
}

/**
 * Generated fallback art for missing or failed posters, backdrops, and stills.
 * The shapes are inline SVG and every color comes from CSS variables, so no
 * image assets are needed and the same art recolors cleanly across themes.
 */
export function MediaArtPlaceholder({
  seed,
  variant = "landscape",
  mediaType,
  className,
}: {
  seed: number;
  variant?: MediaArtVariant;
  mediaType?: "movie" | "tv";
  className?: string;
}) {
  const hash = seedHash(seed, mediaType);
  const palette = variant === "hero" ? 0 : (hash - 1) % 6;
  const pattern = variant === "hero" ? 0 : (hash * 5 + Math.floor(hash / 2)) % 4;

  return (
    <div
      className={cn("media-art-placeholder", `media-art-placeholder-${variant}`, className)}
      data-art-palette={palette}
      data-art-pattern={pattern}
      aria-hidden="true"
    >
      {variant === "hero" ? (
        <svg
          className="media-art-placeholder-svg"
          viewBox="0 0 600 300"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          <defs>
            <radialGradient id="media-art-orb-gradient" cx="36%" cy="30%" r="74%">
              <stop offset="0%" className="art-stop-orb-light" />
              <stop offset="54%" className="art-stop-orb" />
              <stop offset="100%" className="art-stop-orb-edge" />
            </radialGradient>
          </defs>
          <rect x="336" y="0" width="154" height="300" rx="48" className="art-fill-panel" />
          <g className="art-stroke-grid" strokeWidth="1.6" opacity=".9" fill="none">
            <path d="M60 0V300M140 0V300M220 0V300M300 0V300M380 0V300M460 0V300M540 0V300" />
            <path d="M0 36H600M0 112H600M0 188H600M0 264H600" />
          </g>
          <circle cx="452" cy="126" r="68" fill="url(#media-art-orb-gradient)" opacity=".8" />
          <circle cx="452" cy="126" r="84" className="art-stroke-orb" strokeWidth="1.5" opacity=".34" />
        </svg>
      ) : (
        <svg
          className="media-art-placeholder-svg"
          viewBox="0 0 300 300"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          {pattern === 0 ? (
            <>
              <circle cx="168" cy="132" r="116" className="art-stroke-glow" strokeWidth="2.5" opacity=".24" />
              <circle cx="168" cy="132" r="88" className="art-stroke-glow" strokeWidth="3" opacity=".38" />
              <circle cx="168" cy="132" r="60" className="art-stroke-glow" strokeWidth="3.5" opacity=".55" />
              <circle cx="168" cy="132" r="34" className="art-fill-accent" opacity=".92" />
              <path d="M0 224 Q72 184 150 220 Q224 256 300 208 V300 H0 Z" className="art-fill-to" opacity=".78" />
              <path d="M0 236 Q72 196 150 232 Q224 268 300 220" className="art-stroke-ink" strokeWidth="1.5" opacity=".3" fill="none" />
            </>
          ) : pattern === 1 ? (
            <>
              <circle cx="190" cy="108" r="72" className="art-fill-glow" opacity=".24" />
              <circle cx="190" cy="108" r="50" className="art-fill-accent" opacity=".88" />
              <circle cx="190" cy="108" r="64" className="art-stroke-orb" strokeWidth="2" opacity=".32" />
              <path d="M0 244 Q82 194 150 228 Q222 266 300 218 V300 H0 Z" className="art-fill-to" opacity=".82" />
              <path d="M84 44 Q150 18 216 44" className="art-stroke-ink" strokeWidth="2" opacity=".32" fill="none" />
              <circle cx="74" cy="86" r="20" className="art-fill-accent" opacity=".2" />
            </>
          ) : pattern === 2 ? (
            <>
              <circle cx="156" cy="110" r="46" className="art-fill-accent" opacity=".42" />
              <circle cx="156" cy="110" r="64" className="art-stroke-ink" strokeWidth="2" opacity=".25" />
              <path d="M0 252 Q78 180 146 236 Q212 290 300 200 V300 H0 Z" className="art-fill-to" opacity=".88" />
              <path d="M56 300 Q88 184 148 122" className="art-stroke-ink" strokeWidth="4" opacity=".68" strokeLinecap="round" fill="none" />
              <path d="M214 300 Q186 190 136 126" className="art-stroke-glow" strokeWidth="3.5" opacity=".55" strokeLinecap="round" fill="none" />
              <circle cx="236" cy="82" r="26" className="art-fill-orb" opacity=".42" />
            </>
          ) : (
            <>
              <rect x="-64" y="72" width="430" height="62" rx="31" className="art-fill-glow" opacity=".16" transform="rotate(-18 150 150)" />
              <rect x="-64" y="150" width="430" height="36" rx="18" className="art-fill-accent" opacity=".26" transform="rotate(-18 150 150)" />
              <circle cx="208" cy="94" r="42" className="art-fill-orb" opacity=".8" />
              <circle cx="208" cy="94" r="58" className="art-stroke-ink" strokeWidth="2" opacity=".3" />
              <circle cx="78" cy="236" r="28" className="art-fill-accent" opacity=".22" />
            </>
          )}
        </svg>
      )}
    </div>
  );
}
