/** Shared TV focus helpers for spatial nav and page views. */

const VIEWPORT = "[data-tv-scroll-viewport]";
const TAIL = "--tv-scroll-tail";
const PIXEL_TOLERANCE = 1;
const earlierScreens = new WeakMap<HTMLElement, number[]>();

let tvFocusedElement: HTMLElement | null = null;

/** Sync focus ring attribute without scanning the whole document. */
export function syncTvFocusedAttribute(el: HTMLElement) {
  if (tvFocusedElement && tvFocusedElement !== el) {
    tvFocusedElement.removeAttribute("data-tv-focused");
  }
  tvFocusedElement = el;
  el.setAttribute("data-tv-focused", "");
}

function viewportEdges(viewport: HTMLElement) {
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

  const section = el.closest<HTMLElement>("[data-tv-scroll-anchor], [data-tv-shelf], [data-tv-episode-row], [data-tv-subtitle-track-row]");
  const row = el.closest<HTMLElement>("[data-tv-row]");
  if (row?.hasAttribute("data-tv-pagination")) {
    const grid = row.previousElementSibling?.querySelector<HTMLElement>("[data-tv-grid]");
    if (grid?.lastElementChild instanceof HTMLElement) {
      // Keep the last row in sight while selecting Previous or Next.
      return { top: gridRowBounds(grid.lastElementChild, grid).top, bottom: row.getBoundingClientRect().bottom };
    }
  }
  return (section ?? (row?.hasAttribute("data-tv-vertical") ? el : row ?? el)).getBoundingClientRect();
}

function alignTvVerticalRow(el: HTMLElement, viewport: HTMLElement) {
  if (!viewport.clientHeight) return;
  const view = viewportEdges(viewport);
  let row = verticalRowBounds(el);
  // A small viewport or a zoomed layout may not fit the whole section.
  if (row.bottom - row.top > viewport.clientHeight) row = el.getBoundingClientRect();
  if (row.top >= view.top - PIXEL_TOLERANCE && row.bottom <= view.bottom + PIXEL_TOLERANCE) return;
  if (row.bottom - row.top > viewport.clientHeight && row.top >= view.top - PIXEL_TOLERANCE &&
      row.top <= view.top + PIXEL_TOLERANCE) return;

  const padding = parseFloat(getComputedStyle(viewport).paddingTop) || 0;
  const inset = Math.min(padding, Math.max(0, viewport.clientHeight - (row.bottom - row.top)));
  const current = viewport.scrollTop;
  const rowTop = current + row.top - view.top;
  const rowBottom = current + row.bottom - view.top;
  let top = Math.max(0, Math.floor(rowTop - inset));
  const stops = earlierScreens.get(viewport) ?? [];
  if (row.top < view.top) {
    // Up should bring back the previous screen when it still fits the row.
    for (let i = stops.length - 1; i >= 0; i--) {
      const stop = stops[i];
      if (rowTop >= stop - PIXEL_TOLERANCE && rowBottom <= stop + viewport.clientHeight + PIXEL_TOLERANCE) {
        top = stop;
        break;
      }
    }
    while (stops.length && stops[stops.length - 1] >= top) stops.pop();
  }
  if (top === current) return;
  if (top === 0) {
    resetTvScrollPosition(viewport);
    return;
  }
  if (top > current && stops[stops.length - 1] !== current) {
    stops.push(current);
    earlierScreens.set(viewport, stops);
  }

  // Make the last row align like every other row. Otherwise native clamping
  // near the end can turn a row jump into a few pixels of partial scrolling.
  const missingTail = top + viewport.clientHeight - viewport.scrollHeight;
  if (missingTail > 0) {
    const tail = parseFloat(viewport.style.getPropertyValue(TAIL)) || 0;
    viewport.style.setProperty(TAIL, `${tail + missingTail}px`);
  }
  viewport.scrollTop = top;
}

function alignTvHorizontalTile(el: HTMLElement, row: HTMLElement) {
  const view = viewportEdges(row);
  const tile = el.getBoundingClientRect();
  if (tile.left >= view.left - PIXEL_TOLERANCE && tile.right <= view.right + PIXEL_TOLERANCE) return;

  const padding = parseFloat(getComputedStyle(row).paddingLeft) || 0;
  const inset = Math.min(padding, Math.max(0, row.clientWidth - tile.width));
  row.scrollLeft = Math.max(0, Math.floor(row.scrollLeft + tile.left - view.left - inset));
}

export function resetTvScrollPosition(viewport: HTMLElement) {
  viewport.scrollTop = 0;
  viewport.style.removeProperty(TAIL);
  earlierScreens.delete(viewport);
}

/** Reveal the page header only when the focused row fits on the first screen. */
export function revealTvContentStart(el: HTMLElement): boolean {
  const viewport = el.closest<HTMLElement>(VIEWPORT);
  if (!viewport?.matches("main") || viewport.scrollTop === 0) return false;
  if (verticalRowBounds(el).bottom + viewport.scrollTop > viewportEdges(viewport).bottom + PIXEL_TOLERANCE) {
    return false;
  }
  resetTvScrollPosition(viewport);
  return true;
}

export function focusTvItem(el: HTMLElement) {
  syncTvFocusedAttribute(el);
  el.focus({ preventScroll: true });

  const horizontal = el.closest<HTMLElement>("[data-tv-scroll-row]:not([data-tv-vertical])");
  if (horizontal) alignTvHorizontalTile(el, horizontal);

  const viewport = el.closest<HTMLElement>(VIEWPORT);
  const menu = el.closest("[data-tv-watch-menu]");
  // A menu may live inside main without having a scrollable body. Its
  // controls should never move the page underneath the overlay.
  if (viewport && (!menu || menu.contains(viewport))) alignTvVerticalRow(el, viewport);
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

/** Focus the first selectable row inside a watch settings / subtitle panel. */
export function focusFirstWatchMenuItem(panel?: ParentNode | null) {
  const root =
    panel instanceof HTMLElement
      ? panel
      : document.querySelector<HTMLElement>("[data-tv-watch-menu]");
  if (!root) return false;

  const first = root.querySelector<HTMLElement>("[data-tv-content-row] [data-tv-item]");
  if (!first) return false;
  focusTvItem(first);
  return true;
}
