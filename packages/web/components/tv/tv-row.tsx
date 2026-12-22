"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { MediaItem } from "@/lib/api";
import { prefetchCarouselPosters } from "@/lib/prefetch-artwork";
import { cn } from "@/lib/utils";
import { TvSectionHeading } from "@/components/tv/tv-page-header";
import { TvSeeAllTile } from "@/components/tv/tv-see-all-tile";
import { useTvMode } from "@/lib/tv-mode";

const tvScrollRowClassName =
  "tv-scroll-row scrollbar-hide flex overflow-x-auto";

interface TvRowProps {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  homeShelf?: boolean;
  seeAllHref?: string;
  seeAllLabel?: string;
  seeAllDetail?: string;
  seeAllLayout?: "poster" | "landscape";
  /** Poster metadata aligned with row children (excluding the see-all tile). */
  prefetchItems?: ReadonlyArray<Pick<MediaItem, "id" | "posterPath" | "backdropPath">>;
}

export function TvRow({
  title,
  icon,
  children,
  className,
  homeShelf = false,
  seeAllHref,
  seeAllLabel = "See all",
  seeAllDetail,
  seeAllLayout,
  prefetchItems,
}: TvRowProps) {
  const headingId = useId();
  const rowId = useId();
  const isTv = useTvMode();
  const rowRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ before: false, after: false });

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    if (isTv && !prefetchItems?.length) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      if (!isTv) {
        const before = row.scrollLeft > 1;
        const after = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
        setOverflow((current) =>
          current.before === before && current.after === after ? current : { before, after },
        );
      }
      if (prefetchItems?.length) prefetchCarouselPosters(row, prefetchItems);
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };

    schedule();
    const resize = !isTv && typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resize?.observe(row);
    if (row.lastElementChild) resize?.observe(row.lastElementChild);
    row.addEventListener("scroll", schedule, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      row.removeEventListener("scroll", schedule);
    };
  }, [children, isTv, prefetchItems]);

  function scrollShelf(direction: -1 | 1) {
    const row = rowRef.current;
    if (!row || !(direction < 0 ? overflow.before : overflow.after)) return;
    row.scrollBy({
      left: direction * row.clientWidth * 0.8,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }

  const scrollRow = (
    <div
      id={rowId}
      ref={rowRef}
      data-tv-row=""
      data-tv-content-row=""
      data-tv-scroll-row=""
      className={tvScrollRowClassName}
      onPointerEnter={prefetchItems?.length
        ? (event) => prefetchCarouselPosters(event.currentTarget, prefetchItems)
        : undefined}
    >
      {children}
      {isTv && seeAllHref ? (
        <TvSeeAllTile
          href={seeAllHref}
          label={seeAllLabel}
          detail={seeAllDetail}
          layout={seeAllLayout}
        />
      ) : null}
    </div>
  );

  return (
    <section
      className={cn("tv-row-section", className)}
      aria-labelledby={headingId}
      data-tv-shelf=""
      data-tv-home-shelf={homeShelf ? "" : undefined}
    >
      <TvSectionHeading id={headingId} icon={icon}>{title}</TvSectionHeading>
      {!isTv && (seeAllHref || overflow.before || overflow.after) && (
        <div className="catalog-shelf-controls">
          {seeAllHref && (
            <Link href={seeAllHref} aria-label={`View all: ${seeAllLabel}`} className="catalog-view-all">
              View all
            </Link>
          )}
          {(overflow.before || overflow.after) && (
            <>
              <button type="button" aria-label={`Scroll ${title} left`} aria-controls={rowId}
                aria-disabled={!overflow.before} onClick={() => scrollShelf(-1)}>
                <ChevronLeft aria-hidden="true" />
              </button>
              <button type="button" aria-label={`Scroll ${title} right`} aria-controls={rowId}
                aria-disabled={!overflow.after} onClick={() => scrollShelf(1)}>
                <ChevronRight aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}
      {isTv ? scrollRow : (
          <div
            className="catalog-shelf-scroll-shell"
            data-overflow-after={overflow.after ? "" : undefined}
          >
            {scrollRow}
          </div>
      )}
    </section>
  );
}

interface TvGridProps {
  children: ReactNode;
  className?: string;
  ref?: RefObject<HTMLDivElement | null>;
  browse?: boolean;
}

export function TvGrid({ children, className, ref, browse }: TvGridProps) {
  return (
    <div
      ref={ref}
      data-tv-row=""
      data-tv-content-row=""
      data-tv-grid=""
      data-tv-browse-grid={browse ? "" : undefined}
      className={cn("grid", className)}
    >
      {children}
    </div>
  );
}

export { tvScrollRowClassName };
