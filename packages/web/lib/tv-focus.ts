/** Shared TV focus helpers for spatial nav and page views. */

const VIEWPORT = "[data-tv-scroll-viewport]";
const PIXEL_TOLERANCE = 1;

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

function gridRowBounds(el: HTMLElement, grid: HTMLElement) {
  let tile = el;
  while (tile.parentElement && tile.parentElement !== grid) tile = tile.parentElement;
  const { top, bottom } = tile.getBoundingClientRect();
  let rowBottom = bottom;
  for (const direction of ["previousElementSibling", "nextElementSibling"] as const) {
    for (let sibling = tile[direction]; sibling; sibling = sibling[direction]) {
      const rect = sibling.getBoundingClientRect();
      if (Math.abs(rect.top - top) > PIXEL_TOLERANCE) break;
      rowBottom = Math.max(rowBottom, rect.bottom);
    }
  }
  return { top, bottom: rowBottom };
}

function verticalRowBounds(el: HTMLElement) {
  const grid = el.closest<HTMLElement>("[data-tv-grid]");
  if (grid) return gridRowBounds(el, grid);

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

function alignTvVerticalRow(el: HTMLElement, viewport: HTMLElement) {
  if (!viewport.clientHeight) return;
  const view = tvViewportEdges(viewport);
  let row = verticalRowBounds(el);
  // A shelf or grid row can be taller than a small/zoomed viewport.
  if (row.bottom - row.top > viewport.clientHeight) row = el.getBoundingClientRect();
  const style = getComputedStyle(viewport);
  const inset = parseFloat(row.top < view.top ? style.paddingTop : style.paddingBottom) || 0;
  const offset = revealOffset(row.top, row.bottom, view.top, view.bottom, inset);
  if (offset) viewport.scrollTop += offset;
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

export function revealTvItem(el: HTMLElement) {
  const horizontal = el.closest<HTMLElement>("[data-tv-scroll-row]:not([data-tv-vertical])");
  if (horizontal) alignTvHorizontalTile(el, horizontal);

  const viewport = el.closest<HTMLElement>(VIEWPORT);
  const menu = el.closest("[data-tv-watch-menu]");
  // A menu may live inside main without having a scrollable body. Its
  // controls should never move the page underneath the overlay.
  if (viewport && (!menu || menu.contains(viewport))) alignTvVerticalRow(el, viewport);
}

export function focusTvItem(el: HTMLElement) {
  el.focus({ preventScroll: true });
  if (el.ownerDocument.activeElement !== el) return;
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
