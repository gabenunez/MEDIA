const EPISODE_ROW = ":scope > [data-tv-episode-row]";
const NEXT_EPISODE = "[data-tv-episode-next]";
const BASE_ROW_HEIGHT = "--tv-episode-row-base-height";
const FITTED_ROW_HEIGHT = "--tv-episode-row-height";

export interface TvEpisodeListLayout {
  visibleRows: number;
  stride: number;
}

function pixels(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cssPixels(value: string, list: HTMLElement): number {
  const trimmed = value.trim();
  const number = Number.parseFloat(trimmed);
  if (!Number.isFinite(number)) return 0;
  if (trimmed.endsWith("rem")) {
    const rootFontSize = Number.parseFloat(
      getComputedStyle(list.ownerDocument.documentElement).fontSize,
    ) || 16;
    return number * rootFontSize;
  }
  if (trimmed.endsWith("px")) return number;
  return 0;
}

function episodeRows(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(EPISODE_ROW));
}

/**
 * Fit the TV episode viewport to a whole number of rows. This keeps every
 * visible row complete and makes one-row D-pad moves land exactly one stride
 * apart, without blank bands from hidden partial rows.
 */
export function fitTvEpisodeList(list: HTMLElement): TvEpisodeListLayout | null {
  const split = list.closest<HTMLElement>("[data-tv-media-split]");
  if (!split || getComputedStyle(split).display !== "grid") {
    list.style.removeProperty("height");
    list.style.removeProperty("flex");
    list.style.removeProperty(FITTED_ROW_HEIGHT);
    return null;
  }

  const section = list.closest<HTMLElement>("[data-tv-media-episodes]");
  const header = section?.querySelector<HTMLElement>(":scope > .tv-media-episode-header");
  const rows = episodeRows(list);
  const firstRow = rows[0];
  if (!section || !header || !firstRow) return null;

  const listStyle = getComputedStyle(list);
  const sectionStyle = getComputedStyle(section);
  const paddingTop = pixels(listStyle.paddingTop);
  const paddingBottom = pixels(listStyle.paddingBottom);
  const gap = pixels(listStyle.rowGap) || pixels(listStyle.columnGap);
  const baseRowHeight =
    cssPixels(getComputedStyle(section).getPropertyValue(BASE_ROW_HEIGHT), list) ||
    firstRow.getBoundingClientRect().height;
  const available =
    section.clientHeight -
    pixels(sectionStyle.paddingTop) -
    pixels(sectionStyle.paddingBottom) -
    header.getBoundingClientRect().height;
  if (available <= 0 || baseRowHeight <= 0) return null;

  const baseStride = baseRowHeight + gap;
  const rowCapacity = Math.max(
    1,
    Math.floor((available - paddingTop - paddingBottom + gap) / baseStride),
  );
  const visibleRows = Math.min(rows.length, rowCapacity);
  const fillViewport = rows.length >= rowCapacity;
  const rowHeight = fillViewport
    ? Math.max(
        baseRowHeight,
        Math.floor(
          (available - paddingTop - paddingBottom - (visibleRows - 1) * gap) /
            visibleRows,
        ),
      )
    : baseRowHeight;
  const height = Math.ceil(
    paddingTop +
      paddingBottom +
      visibleRows * rowHeight +
      Math.max(0, visibleRows - 1) * gap,
  );

  list.style.flex = "0 0 auto";
  list.style.height = `${height}px`;
  if (fillViewport) {
    list.style.setProperty(FITTED_ROW_HEIGHT, `${rowHeight}px`);
  } else {
    list.style.removeProperty(FITTED_ROW_HEIGHT);
  }
  return { visibleRows, stride: rowHeight + gap };
}

/** Start a TV season with the next episode in view, aligned to a whole row. */
export function revealNextTvEpisode(
  list: HTMLElement,
  layout: TvEpisodeListLayout,
): boolean {
  const rows = episodeRows(list);
  const nextIndex = rows.findIndex(
    (row) => row.matches(NEXT_EPISODE) || Boolean(row.querySelector(NEXT_EPISODE)),
  );
  if (nextIndex < 0) return false;

  const maxStart = Math.max(0, rows.length - layout.visibleRows);
  const start = nextIndex < layout.visibleRows
    ? 0
    : Math.min(nextIndex, maxStart);
  list.scrollTop = Math.round(start * layout.stride);
  return true;
}

/** Keep the current row window aligned after a resize without moving focus. */
export function keepTvEpisodeListAligned(
  list: HTMLElement,
  layout: TvEpisodeListLayout,
) {
  const rows = episodeRows(list);
  if (!rows.length) return;

  const maxStart = Math.max(0, rows.length - layout.visibleRows);
  const active = list.ownerDocument.activeElement;
  const activeRow = active instanceof Element
    ? active.closest<HTMLElement>("[data-tv-episode-row]")
    : null;
  const activeIndex = activeRow && list.contains(activeRow)
    ? rows.indexOf(activeRow)
    : -1;

  let start = Math.min(maxStart, Math.max(0, Math.round(list.scrollTop / layout.stride)));
  if (activeIndex >= 0) {
    if (activeIndex < start) start = activeIndex;
    else if (activeIndex >= start + layout.visibleRows) {
      start = activeIndex - layout.visibleRows + 1;
    }
    start = Math.min(maxStart, Math.max(0, start));
  }

  list.scrollTop = Math.round(start * layout.stride);
}
