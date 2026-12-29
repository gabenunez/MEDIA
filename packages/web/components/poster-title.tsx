import { cn } from "@/lib/utils";

export function PosterTitle({
  title,
  className,
  wrap = false,
}: {
  title: string;
  className?: string;
  wrap?: boolean;
}) {
  return (
    <p className={cn("poster-title relative", className)}>
      <span className={cn("poster-title-label", wrap ? "poster-title-label-wrap" : "block truncate")}>
        {title}
      </span>
      <span className="poster-title-marquee" aria-hidden="true">
        <span className="poster-title-marquee-text">{title}</span>
      </span>
    </p>
  );
}

export function measurePosterTitleMarquee(card: HTMLAnchorElement) {
  const title = card.querySelector<HTMLElement>(".poster-title");
  const label = title?.querySelector<HTMLElement>(".poster-title-label");
  const text = title?.querySelector<HTMLElement>(".poster-title-marquee-text");
  if (!title || !label || !text) return;

  // Measure the idle layout, so a TV title that fits on two lines stays still.
  const clipped = label.scrollWidth > label.clientWidth || label.scrollHeight > label.clientHeight;
  const overflow = clipped && label.clientWidth > 0
    ? text.getBoundingClientRect().width - label.getBoundingClientRect().width
    : 0;
  title.toggleAttribute("data-title-overflow", overflow > 0);
  if (overflow > 0) {
    title.style.setProperty("--poster-title-shift", `${-overflow}px`);
    title.style.setProperty("--poster-title-duration", `${Math.max(2, overflow / 40 + 0.8)}s`);
  }
}
