"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { MediaSeason } from "@/app/media/types";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { tvScrollRowClassName } from "@/components/tv/tv-row";
import { carouselFitLayout, carouselPageScrollLeft } from "@/lib/tv-carousel";
import { cn } from "@/lib/utils";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function scrollElementTo(row: HTMLElement, left: number, behavior: ScrollBehavior) {
  if (typeof row.scrollTo === "function") {
    row.scrollTo({ left, behavior });
    return;
  }
  row.scrollLeft = left;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Web season navigation: an accessible arrow-driven strip around the existing
 * horizontal season chips. TV keeps its own D-pad row untouched.
 */
export function WebSeasonPicker({
  seasons,
  selectedSeasonId,
  completedSeasonIds,
  onSelect,
  className,
}: {
  seasons: readonly MediaSeason[];
  selectedSeasonId: number | null;
  completedSeasonIds?: ReadonlySet<number>;
  onSelect: (season: MediaSeason, button: HTMLButtonElement) => void;
  className?: string;
}) {
  const rowId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const pageLayoutRef = useRef<{ visibleCount: number; stride: number } | null>(null);
  const [overflow, setOverflow] = useState({ before: false, after: false });
  const activeSeasonId = selectedSeasonId ?? seasons[0]?.id ?? null;
  const hasOverflow = overflow.before || overflow.after;

  // Size season pills to an exact number of whole pills per page. This keeps
  // the rightmost pill from appearing cut off between the navigation arrows.
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const fit = () => {
      const buttons = Array.from(
        row.querySelectorAll<HTMLElement>("[data-web-season-option]"),
      );
      if (!buttons.length) return;
      for (const button of buttons) button.style.removeProperty("width");
      const rowWidth = row.clientWidth;
      const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
      const widest = Math.max(...buttons.map((button) => button.getBoundingClientRect().width));
      if (rowWidth <= 0 || widest <= 0) {
        pageLayoutRef.current = null;
        return;
      }
      const layout = carouselFitLayout({
        availableWidth: rowWidth,
        paddingStart: 0,
        paddingEnd: 0,
        cardWidth: widest,
        gap,
        itemCount: buttons.length,
        fitCards: true,
      });
      if (layout.fittedCardWidth != null) {
        for (const button of buttons) button.style.width = `${layout.fittedCardWidth}px`;
      }
      pageLayoutRef.current = {
        visibleCount: layout.visibleCount,
        stride: (layout.fittedCardWidth ?? widest) + gap,
      };
      const selectedIndex = buttons.findIndex((button) => button.hasAttribute("data-tv-selected"));
      if (selectedIndex >= 0) {
        const maxStart = Math.max(0, buttons.length - layout.visibleCount);
        const pageStart = Math.floor(selectedIndex / layout.visibleCount) * layout.visibleCount;
        row.scrollLeft = Math.min(pageStart, maxStart) * pageLayoutRef.current.stride;
      }
    };
    fit();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    resize?.observe(row);
    window.addEventListener("resize", fit);
    return () => {
      resize?.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [seasons]);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const before = row.scrollLeft > 1;
      const after = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
      setOverflow((current) =>
        current.before === before && current.after === after ? current : { before, after },
      );
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(update);
    };

    schedule();
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resize?.observe(row);
    if (row.lastElementChild) resize?.observe(row.lastElementChild);
    row.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      row.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [seasons]);

  useEffect(() => {
    if (activeSeasonId == null) return;
    const row = rowRef.current;
    if (!row) return;
    const frame = requestAnimationFrame(() => {
      const selected = row.querySelector<HTMLElement>("[data-tv-selected]");
      if (!selected) return;
      const buttons = Array.from(row.querySelectorAll<HTMLElement>("[data-web-season-option]"));
      const selectedIndex = buttons.indexOf(selected);
      const layout = pageLayoutRef.current;
      if (layout && selectedIndex >= 0) {
        const maxStart = Math.max(0, buttons.length - layout.visibleCount);
        const pageStart = Math.floor(selectedIndex / layout.visibleCount) * layout.visibleCount;
        const target = Math.min(pageStart, maxStart) * layout.stride;
        scrollElementTo(row, target, prefersReducedMotion() ? "auto" : "smooth");
        return;
      }
      const rowRect = row.getBoundingClientRect();
      const itemRect = selected.getBoundingClientRect();
      if (rowRect.width <= 0 || itemRect.width <= 0) return;
      const itemLeft = itemRect.left - rowRect.left + row.scrollLeft;
      const itemRight = itemLeft + itemRect.width;
      const padding = 12;
      if (
        itemLeft < row.scrollLeft + padding ||
        itemRight > row.scrollLeft + row.clientWidth - padding
      ) {
        const target = clamp(
          itemLeft - (row.clientWidth - itemRect.width) / 2,
          0,
          Math.max(0, row.scrollWidth - row.clientWidth),
        );
        scrollElementTo(row, target, prefersReducedMotion() ? "auto" : "smooth");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeSeasonId, seasons.length]);

  const scrollSeasons = (direction: -1 | 1) => {
    const row = rowRef.current;
    if (!row) return;
    if (direction < 0 ? !overflow.before : !overflow.after) return;
    const layout = pageLayoutRef.current;
    const left = layout
      ? carouselPageScrollLeft({
          scrollLeft: row.scrollLeft,
          stride: layout.stride,
          visibleCount: layout.visibleCount,
          itemCount: seasons.length,
          maxScroll: Math.max(0, row.scrollWidth - row.clientWidth),
          direction,
        })
      : row.scrollLeft + direction * Math.round(Math.max(160, row.clientWidth * 0.72));
    scrollElementTo(
      row,
      left,
      prefersReducedMotion() ? "auto" : "smooth",
    );
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const row = rowRef.current;
    if (!row) return;
    const buttons = Array.from(
      row.querySelectorAll<HTMLButtonElement>("[data-web-season-option]"),
    );
    if (buttons.length === 0) return;
    const active = document.activeElement;
    const current = active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1;
    if (current < 0) return;
    let next = current;
    if (event.key === "ArrowLeft") next = Math.max(0, current - 1);
    else if (event.key === "ArrowRight") next = Math.min(buttons.length - 1, current + 1);
    else if (event.key === "Home") next = 0;
    else next = buttons.length - 1;
    event.preventDefault();
    if (next === current) return;
    const target = buttons[next]!;
    target.focus();
    if (target.getAttribute("aria-pressed") !== "true") target.click();
  };

  return (
    <div className={cn("web-season-picker", className)} data-web-season-picker="">
      {hasOverflow ? (
        <button
          type="button"
          className="web-season-arrow"
          aria-label="Previous seasons"
          aria-controls={rowId}
          disabled={!overflow.before}
          onClick={() => scrollSeasons(-1)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : null}
      <div
        ref={rowRef}
        id={rowId}
        role="group"
        aria-label="Seasons"
        data-web-season-row=""
        className={cn(tvScrollRowClassName, "tv-media-season-row", "web-season-row")}
        onKeyDown={handleKeyDown}
      >
        {seasons.map((option) => {
          const completed = completedSeasonIds?.has(option.id) ?? false;
          const label = option.name ?? `Season ${option.seasonNumber}`;
          return (
            <TvFocusButton
              key={option.id}
              variant="chip"
              selected={activeSeasonId === option.id}
              completed={completed}
              aria-label={completed ? `${label}, fully watched` : undefined}
              data-web-season-option=""
              onClick={(event) => {
                if (option.id === activeSeasonId) return;
                onSelect(option, event.currentTarget);
              }}
              className="px-4 py-2 text-sm"
            >
              <span className="block truncate">{label}</span>
            </TvFocusButton>
          );
        })}
      </div>
      {hasOverflow ? (
        <button
          type="button"
          className="web-season-arrow"
          aria-label="Next seasons"
          aria-controls={rowId}
          disabled={!overflow.after}
          onClick={() => scrollSeasons(1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
