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
  const pattern = variant === "hero" ? 0 : [0, 1, 2, 0, 2, 1][(hash - 1) % 6];

  return (
    <div
      className={cn("media-art-placeholder", `media-art-placeholder-${variant}`, className)}
      data-tv-artwork=""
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
            <linearGradient id="media-art-orb-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" className="art-stop-orb-edge" />
              <stop offset="52%" className="art-stop-orb" />
              <stop offset="100%" className="art-stop-orb-light" />
            </linearGradient>
            <linearGradient id="media-art-orb-shade-gradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" className="art-stop-orb-shade" />
              <stop offset="100%" className="art-stop-orb-shade-clear" />
            </linearGradient>
            <clipPath id="media-art-orb-clip">
              <circle cx="429" cy="127.6" r="42.5" />
            </clipPath>
          </defs>
          <rect x="359" y="-30" width="188" height="268" rx="28" className="art-fill-panel" />
          <g className="art-stroke-grid" strokeWidth="1.4" fill="none">
            <path d="M40-20V320M93-20V320M146-20V320M200-20V320M253-20V320M306-20V320M360-20V320M413-20V320M466-20V320M520-20V320M573-20V320" />
            <path d="M-10 25.6H610M-10 55.6H610M-10 85.6H610M-10 115.6H610M-10 145.6H610M-10 175.6H610M-10 205.6H610M-10 235.6H610M-10 265.6H610" />
          </g>
          <circle cx="429" cy="127.6" r="42.5" fill="url(#media-art-orb-gradient)" opacity=".88" />
          <g clipPath="url(#media-art-orb-clip)">
            <rect x="386" y="83.6" width="86" height="44" fill="url(#media-art-orb-shade-gradient)" />
          </g>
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
              <g className="art-stroke-glow" strokeWidth="3" fill="none">
                <circle cx="185" cy="133" r="44" opacity=".62" />
                <circle cx="185" cy="133" r="63" opacity=".58" />
                <circle cx="185" cy="133" r="83" opacity=".52" />
                <circle cx="185" cy="133" r="103" opacity=".46" />
                <circle cx="185" cy="133" r="123" opacity=".4" />
                <circle cx="185" cy="133" r="143" opacity=".34" />
              </g>
              <circle cx="185" cy="133" r="33" className="art-fill-accent" />
              <path d="M0 198C54 187 108 196 158 208C208 219 252 193 300 170V300H0Z" className="art-fill-to" opacity=".94" />
              <path d="M0 206C58 196 110 204 158 216C210 228 254 202 300 180" className="art-stroke-ink" strokeWidth="1.4" opacity=".22" fill="none" />
            </>
          ) : pattern === 1 ? (
            <>
              <circle cx="203" cy="136" r="84" className="art-fill-glow" opacity=".1" />
              <circle cx="203" cy="136" r="68" className="art-fill-accent" opacity=".96" />
              <circle cx="203" cy="136" r="86" className="art-stroke-glow" strokeWidth="1.4" opacity=".28" fill="none" />
              <path d="M0 220C64 196 116 191 174 181C225 172 262 168 300 156V300H0Z" className="art-fill-to" opacity=".95" />
              <path d="M0 228C66 207 120 201 176 191C228 182 264 177 300 165" className="art-stroke-ink" strokeWidth="1.4" opacity=".18" fill="none" />
            </>
          ) : (
            <>
              <circle cx="176" cy="119" r="74" className="art-fill-glow" opacity=".1" />
              <circle cx="176" cy="119" r="62" className="art-fill-orb" opacity=".58" />
              <circle cx="176" cy="119" r="74" className="art-stroke-ink" strokeWidth="1.5" opacity=".2" fill="none" />
              <path d="M0 230C43 215 77 218 104 200C128 183 150 180 176 186C212 194 250 202 300 158V300H0Z" className="art-fill-to" opacity=".94" />
              <path d="M25 300C53 209 94 141 144 72" className="art-stroke-ink" strokeWidth="3.6" opacity=".58" fill="none" />
              <path d="M202 300C182 207 184 119 206 27" className="art-stroke-glow" strokeWidth="3.2" opacity=".52" fill="none" />
            </>
          )}
        </svg>
      )}
    </div>
  );
}
