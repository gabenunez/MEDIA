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
import { carouselFitLayout, carouselPageScrollLeft } from "@/lib/tv-carousel";

const tvScrollRowClassName =
  "tv-scroll-row scrollbar-hide flex overflow-x-auto";

function carouselItems(row: HTMLElement): HTMLElement[] {
  return Array.from(row.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.getBoundingClientRect().width > 0,
  );
}

function hostContentWidth(row: HTMLElement): number {
  const host = row.parentElement;
  const rowStyle = getComputedStyle(row);
  if (!host) return row.getBoundingClientRect().width;
  const style = getComputedStyle(host);
  return Math.max(
    0,
    host.getBoundingClientRect().width -
      (parseFloat(style.paddingLeft) || 0) -
      (parseFloat(style.paddingRight) || 0) -
      (parseFloat(rowStyle.marginLeft) || 0) -
      (parseFloat(rowStyle.marginRight) || 0),
  );
}

function carouselMeasurements(row: HTMLElement) {
  const items = carouselItems(row);
  if (!items.length) return null;
  const style = getComputedStyle(row);
  const paddingStart = parseFloat(style.paddingLeft) || 0;
  const paddingEnd = parseFloat(style.paddingRight) || 0;
  const gap = parseFloat(style.columnGap) || parseFloat(style.gap) || 0;
  const first = items[0]!.getBoundingClientRect();
  const second = items[1]?.getBoundingClientRect();
  const cardWidth = Math.max(1, first.width);
  const stride = second ? Math.max(1, second.left - first.left) : cardWidth + gap;
  return { items, paddingStart, paddingEnd, gap, cardWidth, stride };
}

function fitCarouselRow(row: HTMLElement): void {
  const measurements = carouselMeasurements(row);
  if (!measurements) return;
  const layout = carouselFitLayout({
    availableWidth: hostContentWidth(row),
    paddingStart: measurements.paddingStart,
    paddingEnd: measurements.paddingEnd,
    cardWidth: measurements.cardWidth,
    gap: measurements.gap,
    itemCount: measurements.items.length,
    fitCards: true,
  });

  for (const item of measurements.items) {
    const fillTarget = item.matches("a")
      ? item
      : item.querySelector<HTMLElement>(":scope > a");
    item.style.removeProperty("width");
    if (layout.fittedCardWidth != null) {
      if (fillTarget) fillTarget.style.width = `${layout.fittedCardWidth}px`;
      else item.style.width = `${layout.fittedCardWidth}px`;
    } else {
      fillTarget?.style.removeProperty("width");
    }
  }

  const currentWidth = row.getBoundingClientRect().width;
  if (Math.abs(currentWidth - layout.rowWidth) > 0.5) {
    if (layout.rowWidth >= hostContentWidth(row) - 0.5) row.style.removeProperty("width");
    else row.style.width = `${layout.rowWidth}px`;
  } else if (layout.rowWidth >= hostContentWidth(row) - 0.5) {
    row.style.removeProperty("width");
  }
}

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

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const fit = () => fitCarouselRow(row);
    fit();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", fit);
      return () => window.removeEventListener("resize", fit);
    }
    const observer = new ResizeObserver(fit);
    if (row.parentElement) observer.observe(row.parentElement);
    observer.observe(row);
    if (row.firstElementChild instanceof HTMLElement) observer.observe(row.firstElementChild);
    if (row.lastElementChild instanceof HTMLElement) observer.observe(row.lastElementChild);
    return () => observer.disconnect();
  }, [children, isTv]);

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
    const measurements = carouselMeasurements(row);
    if (!measurements) return;
    const innerWidth = Math.max(
      0,
      row.clientWidth - measurements.paddingStart - measurements.paddingEnd,
    );
    const visibleCount = Math.max(
      1,
      Math.round((innerWidth + measurements.gap) / measurements.stride),
    );
    const left = carouselPageScrollLeft({
      scrollLeft: row.scrollLeft,
      stride: measurements.stride,
      visibleCount,
      itemCount: measurements.items.length,
      maxScroll: Math.max(0, row.scrollWidth - row.clientWidth),
      direction,
    });
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    if (typeof row.scrollTo === "function") row.scrollTo({ left, behavior });
    else row.scrollLeft = left;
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
