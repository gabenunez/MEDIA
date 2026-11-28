"use client";

import { useCallback, useEffect, useId, useRef, type PointerEvent, type ReactNode, type Ref } from "react";
import type { MediaItem } from "@/lib/api";
import { prefetchCarouselPosters } from "@/lib/prefetch-artwork";
import { cn } from "@/lib/utils";
import { TvSectionHeading } from "@/components/tv/tv-page-header";
import { TvSeeAllTile } from "@/components/tv/tv-see-all-tile";

const tvScrollRowClassName =
  "tv-scroll-row scrollbar-hide flex overflow-x-auto";
const SHELF_PREVIEW_HEIGHT_PX = 64;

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
  const shelfRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const prefetchRowPosters = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!prefetchItems?.length) return;
      prefetchCarouselPosters(event.currentTarget, prefetchItems);
    },
    [prefetchItems],
  );

  useEffect(() => {
    const shelf = shelfRef.current;
    const row = rowRef.current;
    if (!homeShelf || !shelf || !row) return;

    const main = shelf.closest("main");
    const attribute = "data-tv-shelf-title-visible";
    if (!main || typeof IntersectionObserver !== "function") {
      shelf.setAttribute(attribute, "");
      return () => shelf.removeAttribute(attribute);
    }

    // Observe the row instead of an individual card so scrolling sideways
    // never affects the heading. Require some art below it before revealing it.
    const observer = new IntersectionObserver(([entry]) => {
      shelf.toggleAttribute(attribute, entry?.isIntersecting === true);
    }, { root: main, rootMargin: `0px 0px -${SHELF_PREVIEW_HEIGHT_PX}px 0px` });
    observer.observe(row);
    return () => {
      observer.disconnect();
      shelf.removeAttribute(attribute);
    };
  }, [homeShelf]);

  useEffect(() => {
    if (!prefetchItems?.length) return;
    const row = rowRef.current;
    if (!row) return;

    let frame = 0;
    const warm = () => {
      frame = 0;
      prefetchCarouselPosters(row, prefetchItems);
    };
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(warm);
    };

    const mount = requestAnimationFrame(warm);
    row.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(mount);
      if (frame) cancelAnimationFrame(frame);
      row.removeEventListener("scroll", onScroll);
    };
  }, [prefetchItems]);

  return (
    <section
      ref={shelfRef}
      className={cn("tv-row-section", className)}
      aria-labelledby={headingId}
      data-tv-home-shelf={homeShelf ? "" : undefined}
    >
      <TvSectionHeading id={headingId} icon={icon}>{title}</TvSectionHeading>
      <div
        ref={rowRef}
        data-tv-row=""
        data-tv-content-row=""
        data-tv-scroll-row=""
        className={tvScrollRowClassName}
        onPointerEnter={prefetchItems?.length ? prefetchRowPosters : undefined}
      >
        {children}
        {seeAllHref ? (
          <TvSeeAllTile
            href={seeAllHref}
            label={seeAllLabel}
            detail={seeAllDetail}
            layout={seeAllLayout}
          />
        ) : null}
      </div>
    </section>
  );
}

interface TvGridProps {
  children: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function TvGrid({ children, className, ref }: TvGridProps) {
  return (
    <div
      ref={ref}
      data-tv-row=""
      data-tv-content-row=""
      data-tv-grid=""
      className={cn("grid", className)}
    >
      {children}
    </div>
  );
}

export { tvScrollRowClassName };
