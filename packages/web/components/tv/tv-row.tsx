"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { MediaItem } from "@/lib/api";
import { prefetchCarouselPosters } from "@/lib/prefetch-artwork";
import { cn } from "@/lib/utils";
import { TvSectionHeading } from "@/components/tv/tv-page-header";
import { TvSeeAllTile } from "@/components/tv/tv-see-all-tile";
import { useTvMode } from "@/lib/tv-mode";
import { tvGridClipInsets } from "@/lib/tv-grid";
import { focusTvItem } from "@/lib/tv-focus";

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
  const rowId = useId();
  const isTv = useTvMode();
  const shelfRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ before: false, after: false });

  useEffect(() => {
    if (!isTv) return;
    const shelf = shelfRef.current;
    const row = rowRef.current;
    if (!shelf || !row) return;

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
  }, [isTv]);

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

  return (
    <section
      ref={shelfRef}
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
      <div
        id={rowId}
        ref={rowRef}
        data-tv-row=""
        data-tv-content-row=""
        data-tv-scroll-row=""
        className={cn("tv-scroll-row flex overflow-x-auto", isTv && "scrollbar-hide")}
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
  const isTv = useTvMode();
  const ownRef = useRef<HTMLDivElement>(null);
  const gridRef = ref ?? ownRef;

  useLayoutEffect(() => {
    const grid = gridRef.current;
    const viewport = isTv ? grid?.closest<HTMLElement>("[data-tv-scroll-viewport]") : null;
    if (!grid || !viewport) return;

    let frame = 0;
    let resized = false;
    const update = () => {
      frame = 0;
      if (resized) {
        resized = false;
        const focused = grid.querySelector<HTMLElement>("[data-tv-item][data-tv-focused]");
        if (focused) focusTvItem(focused);
      }
      const { top, bottom } = tvGridClipInsets(grid, viewport);
      grid.style.clipPath = top || bottom ? `inset(${top}px -1rem ${bottom}px)` : "";
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    viewport.addEventListener("scroll", schedule, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      resized = true;
      schedule();
    });
    resize?.observe(grid);
    resize?.observe(viewport);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", schedule);
      resize?.disconnect();
      grid.style.removeProperty("clip-path");
    };
  }, [children, gridRef, isTv]);

  return (
    <div
      ref={gridRef}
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
