/** Shared TV focus helpers for spatial nav and page views. */

const VIEWPORT = "[data-tv-scroll-viewport]";
const PIXEL_TOLERANCE = 1;
const HOME_FOCUS_BOTTOM_CLEARANCE = 8;

let tvFocusedElement: HTMLElement | null = null;
let lastTvFocus: HTMLElement | null = null;

/** Sync focus ring attribute without scanning the whole document. */
export function syncTvFocusedAttribute(el: HTMLElement) {
  if (tvFocusedElement && tvFocusedElement !== el) {
    tvFocusedElement.removeAttribute("data-tv-focused");
  }
  tvFocusedElement = lastTvFocus = el;
  if (!el.hasAttribute("data-tv-focused")) el.setAttribute("data-tv-focused", "");
}

/** Keep recovery separate from what is visibly focused (for example, on a focus sink). */
export function clearTvFocusedAttribute(expected?: HTMLElement) {
  if (expected && tvFocusedElement !== expected) return;
  tvFocusedElement?.removeAttribute("data-tv-focused");
  tvFocusedElement = null;
}

export function getLastTvFocus() {
  return lastTvFocus?.isConnected ? lastTvFocus : null;
}

export function tvViewportEdges(viewport: HTMLElement) {
  const rect = viewport.getBoundingClientRect();
  const top = rect.top + viewport.clientTop;
  const left = rect.left + viewport.clientLeft;
  return { top, bottom: top + viewport.clientHeight, left, right: left + viewport.clientWidth };
}

/** A sticky season picker covers episode rows, but only in its own column. */
export function tvContentViewportEdges(
  viewport: HTMLElement,
  content: HTMLElement,
  edges = tvViewportEdges(viewport),
) {
  const header = content.closest("[data-tv-sticky-region]")
    ?.querySelector<HTMLElement>(":scope > [data-tv-sticky-header]");
  if (!header || header.contains(content) || header.closest(VIEWPORT) !== viewport) return edges;
  const style = getComputedStyle(header);
  if (style.position !== "sticky") return edges;

  const { top, bottom } = header.getBoundingClientRect();
  const pinnedTop = edges.top + (parseFloat(getComputedStyle(viewport).paddingTop) || 0) + (parseFloat(style.top) || 0);
  if (top > pinnedTop + PIXEL_TOLERANCE || bottom <= edges.top || bottom >= edges.bottom) return edges;
  return { ...edges, top: bottom };
}

function gridTile(el: HTMLElement, grid: HTMLElement) {
  let tile = el;
  while (tile.parentElement && tile.parentElement !== grid) tile = tile.parentElement;
  return tile;
}

function gridRowBounds(tile: Element) {
  const { top, bottom } = tile.getBoundingClientRect();
  const row = { top, bottom, before: tile.previousElementSibling, after: tile.nextElementSibling };
  while (row.before) {
    const rect = row.before.getBoundingClientRect();
    if (Math.abs(rect.top - top) > PIXEL_TOLERANCE) break;
    row.bottom = Math.max(row.bottom, rect.bottom);
    row.before = row.before.previousElementSibling;
  }
  while (row.after) {
    const rect = row.after.getBoundingClientRect();
    if (Math.abs(rect.top - top) > PIXEL_TOLERANCE) break;
    row.bottom = Math.max(row.bottom, rect.bottom);
    row.after = row.after.nextElementSibling;
  }
  return row;
}

function verticalRowBounds(el: HTMLElement) {
  const grid = el.closest<HTMLElement>("[data-tv-grid]");
  if (grid) return gridRowBounds(gridTile(el, grid));

  const list = el.closest("[data-tv-whole-list]");
  if (list) {
    let item = el;
    while (item.parentElement && item.parentElement !== list) item = item.parentElement;
    return item.getBoundingClientRect();
  }
  const section = el.closest<HTMLElement>("[data-tv-whole-row], [data-tv-scroll-anchor], [data-tv-shelf], [data-tv-episode-row], [data-tv-subtitle-track-row], [data-tv-pagination]");
  const row = el.closest<HTMLElement>("[data-tv-row]");
  return (section ?? (row?.hasAttribute("data-tv-scroll-row") ? row : el)).getBoundingClientRect();
}

/** Reveal the clipped edge with the smallest move. Let the scroll range clamp at the ends. */
function revealOffset(start: number, end: number, viewStart: number, viewEnd: number, inset: number) {
  const before = start < viewStart - PIXEL_TOLERANCE;
  const after = end > viewEnd + PIXEL_TOLERANCE;
  if (before === after) return 0; // Fully visible, or already fills the viewport.

  const room = viewEnd - viewStart - (end - start);
  if (room < 0) {
    // For an oversized target, reveal its nearest edge, like scrollIntoView(nearest).
    return before ? Math.ceil(end - viewEnd) : Math.floor(start - viewStart);
  }
  const padding = Math.min(inset, room);
  return before ? Math.floor(start - viewStart - padding) : Math.ceil(end - viewEnd + padding);
}

/** Keep the rows on the side focus came from and center the complete set.
 * The same set lands at the same height when scrolling in either direction. */
function gridScrollOffset(
  target: ReturnType<typeof gridRowBounds>,
  view: ReturnType<typeof tvViewportEdges>,
  offset: number,
) {
  const direction = offset > 0 ? "before" : "after";
  let min = Math.ceil(target.bottom - view.bottom);
  let max = Math.floor(target.top - view.top);
  let includesNeighbor = false;
  for (let tile = target[direction]; tile;) {
    const row = gridRowBounds(tile);
    const nextMin = Math.max(min, Math.ceil(row.bottom - view.bottom));
    const nextMax = Math.min(max, Math.floor(row.top - view.top));
    if (nextMin > nextMax) break;
    includesNeighbor = true;
    min = nextMin;
    max = nextMax;
    tile = row[direction];
  }
  return includesNeighbor ? Math.round((min + max) / 2) : offset;
}

/** If scrolling down would only trim a Home shelf's transparent bottom padding,
 * keep the previous shelf at the leading inset instead. Never scroll farther
 * than needed to reveal the focused control. */
function homeShelfScroll(
  el: HTMLElement,
  viewport: HTMLElement,
  viewTop: number,
  offset: number,
  inset: number,
): number | null {
  if (offset <= 0) return null;
  const shelf = el.closest<HTMLElement>("[data-tv-home-shelf]");
  const home = shelf?.parentElement;
  if (!shelf || !home?.classList.contains("tv-home-page")) return null;

  const previous = shelf.previousElementSibling;
  if (!(previous instanceof HTMLElement) || !previous.matches("[data-tv-home-shelf]")) return null;

  const current = viewport.scrollTop;
  const previousTop = previous.getBoundingClientRect().top - viewTop + current;
  const aligned = Math.max(current, Math.floor(previousTop - inset));
  const normal = current + offset;
  if (aligned >= normal) return null;

  // The focused control must still be whole with comfortable space below it.
  // Only the shelf's trailing padding may extend past that clearance.
  const focus = el.getBoundingClientRect();
  const focusTop = focus.top - viewTop + current;
  const focusBottom = focus.bottom - viewTop + current;
  const fitsWithClearance = (scroll: number) =>
    focusTop >= scroll && focusBottom - scroll <= viewport.clientHeight - HOME_FOCUS_BOTTOM_CLEARANCE;
  if (fitsWithClearance(aligned)) return aligned;

  // On a short viewport, sacrificing a few pixels of the leading inset can
  // preserve the focused control's bottom clearance without clipping the
  // previous shelf's heading. Never use that compromise to overscroll.
  const compromise = Math.min(normal, Math.ceil(focusBottom - (viewport.clientHeight - HOME_FOCUS_BOTTOM_CLEARANCE)));
  if (compromise < normal && previousTop - compromise >= -PIXEL_TOLERANCE && fitsWithClearance(compromise)) return compromise;
  return null;
}

function alignTvVerticalRow(el: HTMLElement, viewport: HTMLElement) {
  if (!viewport.clientHeight) return;
  const view = tvContentViewportEdges(viewport, el);
  const grid = el.closest<HTMLElement>("[data-tv-grid]");
  const gridRow = grid && gridRowBounds(gridTile(el, grid));
  let row = gridRow ?? verticalRowBounds(el);
  // A shelf or grid row can be taller than a small/zoomed viewport.
  if (row.bottom - row.top > view.bottom - view.top) row = el.getBoundingClientRect();
  const style = getComputedStyle(viewport);
  const inset = parseFloat(row.top < view.top ? style.paddingTop : style.paddingBottom) || 0;
  const offset = revealOffset(row.top, row.bottom, view.top, view.bottom, inset);
  if (offset) {
    if (gridRow && row === gridRow) {
      viewport.scrollTop += gridScrollOffset(gridRow, view, offset);
      return;
    }
    const leadingInset = parseFloat(style.paddingTop) || 0;
    viewport.scrollTop = homeShelfScroll(el, viewport, view.top, offset, leadingInset) ?? viewport.scrollTop + offset;
  }
}

function alignTvHorizontalTile(el: HTMLElement, row: HTMLElement) {
  if (!row.clientWidth) return;
  const view = tvViewportEdges(row);
  const tile = el.getBoundingClientRect();
  const style = getComputedStyle(row);
  const inset = parseFloat(tile.left < view.left ? style.paddingLeft : style.paddingRight) || 0;
  const offset = revealOffset(tile.left, tile.right, view.left, view.right, inset);
  if (offset) row.scrollLeft += offset;
}

export function resetTvScrollPosition(viewport: HTMLElement) {
  viewport.scrollTop = 0;
}

/** Reveal the page header only when the focused row fits on the first screen. */
export function revealTvContentStart(el: HTMLElement): boolean {
  const viewport = el.closest<HTMLElement>(VIEWPORT);
  if (!viewport?.matches("main") || viewport.scrollTop === 0) return false;
  if (verticalRowBounds(el).bottom + viewport.scrollTop > tvViewportEdges(viewport).bottom + PIXEL_TOLERANCE) {
    return false;
  }
  resetTvScrollPosition(viewport);
  return true;
}

function revealTvSeriesEpisodeHeader(el: HTMLElement) {
  const episodes = el.closest("[data-tv-media-episodes]");
  if (!episodes) return;
  const split = episodes.closest<HTMLElement>("[data-tv-media-split]");
  if (!split) return;
  const viewport = split.closest<HTMLElement>(VIEWPORT);
  if (!viewport?.scrollTop) return;
  if (getComputedStyle(split).display !== "grid") return;
  resetTvScrollPosition(viewport);
}

export function revealTvItem(el: HTMLElement) {
  revealTvSeriesEpisodeHeader(el);

  const horizontal = el.closest<HTMLElement>("[data-tv-scroll-row]:not([data-tv-vertical])");
  if (horizontal) alignTvHorizontalTile(el, horizontal);

  const menu = el.closest("[data-tv-watch-menu]");
  // A menu may live inside main without having a scrollable body. Its
  // controls should never move the page underneath the overlay.
  for (let viewport = el.closest<HTMLElement>(VIEWPORT); viewport; viewport = viewport.parentElement?.closest<HTMLElement>(VIEWPORT) ?? null) {
    if (!menu || menu.contains(viewport)) alignTvVerticalRow(el, viewport);
  }
}

function canUseVisualFocusFallback(el: HTMLElement) {
  if (!el.isConnected || !el.hasAttribute("data-tv-item")) return false;
  if (el.tabIndex < 0 || el.matches(":disabled, [aria-disabled='true']")) return false;
  if (el.closest("[hidden], [inert], [aria-hidden='true']")) return false;
  // Android TV WebView can refuse DOM focus while the JS remote layer owns the
  // visual focus state. Keep hidden retained routes from receiving that state.
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

export function focusTvItem(el: HTMLElement) {
  el.focus({ preventScroll: true });
  const domFocused = el.ownerDocument.activeElement === el;
  if (!domFocused && !canUseVisualFocusFallback(el)) return;
  syncTvFocusedAttribute(el);
  revealTvItem(el);
}

/** Focus a TV episode row by file id. Returns false if the row is not in the DOM. */
export function focusEpisodeItem(episodeId: number): boolean {
  const main = document.querySelector("main");
  if (!main) return false;
  const item = main.querySelector<HTMLElement>(
    `[data-tv-item][data-tv-episode-id="${episodeId}"]`,
  );
  if (!item) return false;
  focusTvItem(item);
  return true;
}

/** Focus the primary Play action on a TV media detail page. */
export function focusMediaPlayItem(): boolean {
  const main = document.querySelector("main");
  if (!main) return false;
  const item = main.querySelector<HTMLElement>("[data-tv-media-play]");
  if (!item) return false;
  focusTvItem(item);
  return true;
}

/** Focus the first focusable item inside main content (skips side nav and page chrome). */
export function focusFirstContentItem() {
  const main = document.querySelector("main");
  if (!main) return;

  const posterRow =
    main.querySelector<HTMLElement>("[data-tv-grid]") ??
    main.querySelector<HTMLElement>("[data-tv-scroll-row]");
  const posterItem = posterRow?.querySelector<HTMLElement>("[data-tv-item]");
  if (posterItem) {
    focusTvItem(posterItem);
    return;
  }

  const item = main.querySelector<HTMLElement>("[data-tv-item]");
  if (item) focusTvItem(item);
}

/** Focus the first item in the topmost content row. */
export function focusPrimaryContentItem() {
  const main = document.querySelector("main");
  if (!main) return;
  const row = main.querySelector<HTMLElement>("[data-tv-content-row]");
  const item = row?.querySelector<HTMLElement>("[data-tv-item]");
  if (item) focusTvItem(item);
}

/** Focus the first actual video tile on the TV home page, not a browse card. */
export function focusFirstHomeVideoItem(): boolean {
  const main = document.querySelector("main");
  if (!main) return false;
  const item = main.querySelector<HTMLElement>("[data-tv-video-item]");
  if (!item) return false;
  focusTvItem(item);
  return true;
}

/** Focus the password field (or Unlock) on the TV login overlay. */
export function focusLoginGateItem(): boolean {
  const item = document.querySelector<HTMLElement>(
    "[data-tv-login-gate] [data-tv-item]",
  );
  if (!item) return false;
  focusTvItem(item);
  return true;
}

export function getTvMenuEntryItem(root: HTMLElement) {
  const items = Array.from(root.querySelectorAll<HTMLElement>("[data-tv-item]")).filter(
    (item) => item.tabIndex >= 0 && !item.matches(":disabled, [aria-disabled='true']") &&
      !item.closest("[hidden], [inert], [aria-hidden='true']"),
  );
  return (
    (root.hasAttribute("data-tv-prefer-selected")
      ? items.find((item) => item.hasAttribute("data-tv-selected"))
      : undefined) ??
    items.find((item) => item.closest("[data-tv-content-row]")) ??
    items[0]
  );
}

/** Focus the menu's current value when it opens, or its first selectable item. */
export function focusFirstWatchMenuItem(panel?: ParentNode | null) {
  const root =
    panel instanceof HTMLElement
      ? panel
      : document.querySelector<HTMLElement>("[data-tv-watch-menu]");
  if (!root) return false;

  const first = getTvMenuEntryItem(root);
  if (!first) return false;
  focusTvItem(first);
  return true;
}
