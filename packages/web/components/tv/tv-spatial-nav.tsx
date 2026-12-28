"use client";

import {
  clearTvFocusedAttribute,
  focusFirstContentItem,
  focusFirstHomeVideoItem,
  focusLoginGateItem,
  focusTvItem,
  getLastTvFocus,
  resetTvScrollPosition,
  revealTvContentStart,
  revealTvItem,
  syncTvFocusedAttribute,
  tvViewportEdges,
} from "@/lib/tv-focus";
import {
  collapseSubtitleTrackActions,
  tryMoveSubtitleTrackActions,
} from "@/lib/tv-subtitle-track-row";
import {
  collapseEpisodeActions,
  tryMoveEpisodeActions,
} from "@/lib/tv-episode-row";
import { tryAdjustSubtitleSync } from "@/lib/tv-subtitle-sync-nav";
import { tvGridEdgeRowItem, tvGridNeighbor } from "@/lib/tv-grid";
import {
  dispatchWatchRemoteKey,
  getWatchPlayerFocusedItem,
  isWatchChromeFocusTarget,
  isWatchPlayerChromeVisible,
  isWatchTextInputKeyTarget,
  resolveWatchMenuDpadTarget,
  shouldRetargetWatchMenuDpad,
  spatialNavShouldDeferToWatchPlayer,
} from "@/lib/tv-watch-remote";
import { spatialNavShouldHandleWatchArrow } from "@/lib/tv-watch-player";
import {
  closeTvSideNav,
  dismissTvSideNav,
  openTvSideNav,
  rememberTvContentFocus,
  syncTvSideNavToFocus,
} from "@/lib/tv-side-nav";
import { useEffect, type ReactNode } from "react";

const NAV_COOLDOWN_MS = 50;
const NAV_REPEAT_COOLDOWN_MS = 32;
/** No throttle when holding left/right across a poster row. */
const NAV_SCROLL_ROW_REPEAT_COOLDOWN_MS = 0;
const CONTENT_ROWS_CACHE_MS = 48;

let contentRowsCache: HTMLElement[] | null = null;
let contentRowsCacheAt = 0;
const mediaColumnFocus = new WeakMap<HTMLElement, { summary?: HTMLElement; episodes?: HTMLElement }>();
const movieShelfReturn = new WeakMap<HTMLElement, HTMLElement>();

function invalidateContentRowsCache() {
  contentRowsCache = null;
  contentRowsCacheAt = 0;
}

function isTvFocusable(el: HTMLElement) {
  if (el.hasAttribute("disabled") || el.tabIndex === -1) return false;
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest("[inert]")) return false;
  // Android TV WebView checkVisibility is unreliable for absolute player
  // popovers that overflow the transport chrome — attribute checks are enough.
  if (el.closest("[data-tv-watch-menu]")) {
    return el.style.display !== "none" && el.style.visibility !== "hidden";
  }
  // Prefer Chromium checkVisibility — avoids offsetParent layout thrash on every D-pad tick.
  // Do not pass checkOpacity: scroll-row neighbors can be opacity-composited while clipped
  // and still need to receive focus so the first Right press advances.
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ checkVisibilityCSS: true });
  }
  return el.style.display !== "none" && el.style.visibility !== "hidden";
}

function getRowItems(row: Element) {
  return Array.from(row.querySelectorAll<HTMLElement>("[data-tv-item]")).filter(isTvFocusable);
}

/** Android TV WebView can drop activeElement to body while visual focus stays put. */
function getConnectionOverlayFocus(
  overlay: HTMLElement,
  active: HTMLElement | null,
): HTMLElement | null {
  if (active && overlay.contains(active) && active.hasAttribute("data-tv-item")) return active;
  return (
    overlay.querySelector<HTMLElement>("[data-tv-item][data-tv-focused]") ??
    overlay.querySelector<HTMLElement>("[data-tv-connection-primary]") ??
    overlay.querySelector<HTMLElement>("[data-tv-item]")
  );
}

function getContentRows() {
  const now = performance.now();
  if (contentRowsCache && now - contentRowsCacheAt < CONTENT_ROWS_CACHE_MS) {
    return contentRowsCache;
  }
  const main = document.querySelector("main");
  if (!main) {
    contentRowsCache = [];
    contentRowsCacheAt = now;
    return contentRowsCache;
  }
  contentRowsCache = Array.from(main.querySelectorAll<HTMLElement>("[data-tv-content-row]"));
  contentRowsCacheAt = now;
  return contentRowsCache;
}

function isRenderedFocusTrap(trap: HTMLElement): boolean {
  if (!trap.isConnected || trap.hidden) return false;
  if (trap.closest("[inert]") || trap.closest("[aria-hidden='true']")) return false;
  for (let node: HTMLElement | null = trap; node; node = node.parentElement) {
    if (node.hidden || node.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(node);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    ) {
      return false;
    }
  }
  return true;
}

function getActiveFocusTrap() {
  const traps = Array.from(
    document.querySelectorAll<HTMLElement>("[data-tv-focus-trap]"),
  );
  for (let i = traps.length - 1; i >= 0; i -= 1) {
    const trap = traps[i];
    if (isRenderedFocusTrap(trap)) return trap;
  }
  return null;
}

function getFirstTrapFocus(trap: HTMLElement) {
  const lastFocused = getLastTvFocus();
  if (lastFocused && trap.contains(lastFocused) && isTvFocusable(lastFocused)) {
    return lastFocused;
  }
  const trapRows = Array.from(
    trap.querySelectorAll<HTMLElement>("[data-tv-content-row]"),
  );
  for (const trapRow of trapRows) {
    const first = getRowItems(trapRow)[0];
    if (first) return first;
  }
  return getRowItems(trap)[0] ?? null;
}

function getScopedContentRows(active: HTMLElement) {
  const watchMenu = active.closest<HTMLElement>("[data-tv-watch-menu]");
  if (watchMenu) {
    return Array.from(
      watchMenu.querySelectorAll<HTMLElement>("[data-tv-content-row]"),
    );
  }
  const trap = active.closest<HTMLElement>("[data-tv-focus-trap]");
  if (trap) {
    return Array.from(
      trap.querySelectorAll<HTMLElement>("[data-tv-content-row]"),
    );
  }
  return getContentRows();
}

function getNavRow() {
  return document.querySelector<HTMLElement>("[data-tv-nav-row]");
}

function isScrollRow(row: Element) {
  return (
    row.hasAttribute("data-tv-scroll-row") &&
    !row.hasAttribute("data-tv-grid") &&
    !row.hasAttribute("data-tv-vertical")
  );
}

function isFlowGrid(row: Element) {
  return row.hasAttribute("data-tv-grid") || row.hasAttribute("data-tv-flow-grid");
}

function focusItem(el: HTMLElement) {
  focusTvItem(el);
}

function moveInGridRow(
  active: HTMLElement,
  direction: "left" | "right" | "up" | "down",
) {
  const candidate = active.closest<HTMLElement>("[data-tv-row]");
  if (!candidate || !isFlowGrid(candidate)) return false;
  const row = candidate;

  const next = tvGridNeighbor(getRowItems(row), active, direction);
  if (!next) return false;
  focusItem(next);
  return true;
}

function findNextByGeometry(
  active: HTMLElement,
  direction: "left" | "right" | "up" | "down",
): HTMLElement | null {
  const container = active.closest("[data-tv-row]");
  if (!container) return null;

  const items = getRowItems(container);
  const rect = active.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const stayOnLine = container.hasAttribute("data-tv-wrap-nav") && (direction === "left" || direction === "right");

  let best: { el: HTMLElement; score: number } | null = null;

  for (const item of items) {
    if (item === active) continue;
    const r = item.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (stayOnLine && Math.abs(cy - centerY) >= Math.min(rect.height, r.height) / 2) continue;

    if (direction === "right" && cx <= centerX + 4) continue;
    if (direction === "left" && cx >= centerX - 4) continue;
    if (direction === "down" && cy <= centerY + 4) continue;
    if (direction === "up" && cy >= centerY - 4) continue;

    const primary =
      direction === "left" || direction === "right"
        ? Math.abs(cx - centerX)
        : Math.abs(cy - centerY);
    const secondary =
      direction === "left" || direction === "right"
        ? Math.abs(cy - centerY)
        : Math.abs(cx - centerX);
    const score = primary + secondary * 3;

    if (!best || score < best.score) best = { el: item, score };
  }

  return best?.el ?? null;
}

function getAdjacentScrollRowItem(
  active: HTMLElement,
  direction: "left" | "right",
): HTMLElement | null {
  const tile = active.closest(".tv-poster-tile");
  if (tile?.parentElement) {
    let sibling: Element | null =
      direction === "right" ? tile.nextElementSibling : tile.previousElementSibling;
    while (sibling) {
      const item =
        sibling instanceof HTMLElement && sibling.hasAttribute("data-tv-item")
          ? sibling
          : sibling.querySelector<HTMLElement>("[data-tv-item]");
      if (item && isTvFocusable(item)) return item;
      sibling =
        direction === "right" ? sibling.nextElementSibling : sibling.previousElementSibling;
    }
    return null;
  }

  let sibling: Element | null =
    direction === "right" ? active.nextElementSibling : active.previousElementSibling;
  while (sibling) {
    if (sibling instanceof HTMLElement && sibling.hasAttribute("data-tv-item")) {
      if (isTvFocusable(sibling)) return sibling;
    } else {
      const item = sibling.querySelector<HTMLElement>("[data-tv-item]");
      if (item && isTvFocusable(item)) return item;
    }
    sibling =
      direction === "right" ? sibling.nextElementSibling : sibling.previousElementSibling;
  }

  return null;
}

function moveInScrollRow(active: HTMLElement, direction: "left" | "right") {
  const row = active.closest("[data-tv-row]");
  if (!row || !isScrollRow(row)) return false;

  const next = getAdjacentScrollRowItem(active, direction);
  if (!next) {
    return false;
  }

  focusItem(next);
  return true;
}

function moveInWatchMenu(active: HTMLElement, direction: "up" | "down") {
  const watchMenu = active.closest<HTMLElement>("[data-tv-watch-menu]");
  if (!watchMenu) return false;

  const header = watchMenu.querySelector<HTMLElement>("[data-tv-watch-menu-header]");
  const contentRows = Array.from(
    watchMenu.querySelectorAll<HTMLElement>("[data-tv-content-row]"),
  );

  if (direction === "down" && header?.contains(active)) {
    for (const row of contentRows) {
      const first = getRowItems(row)[0];
      if (first) {
        focusItem(first);
        return true;
      }
    }
    return false;
  }

  if (direction === "up" && contentRows.length > 0) {
    const first = contentRows.map((row) => getRowItems(row)[0]).find(Boolean);
    if (first === active) {
      const back = header?.querySelector<HTMLElement>("[data-tv-item]");
      if (back) {
        focusItem(back);
        return true;
      }
    }
  }

  return false;
}

function moveInVerticalRow(active: HTMLElement, direction: "up" | "down") {
  const row = active.closest("[data-tv-row][data-tv-vertical]");
  if (!row) return false;

  const items = getRowItems(row);
  const index = items.indexOf(active);
  if (index === -1) return false;

  if (direction === "down" && index < items.length - 1) {
    focusItem(items[index + 1]);
    return true;
  }

  if (direction === "up" && index > 0) {
    const next = items[index - 1];
    focusItem(next);
    if (index === 1 && row.hasAttribute("data-tv-return-top")) {
      revealTvContentStart(next);
    }
    return true;
  }

  return false;
}

function focusNavFromContent(active: HTMLElement) {
  if (!openTvSideNav()) return false;

  const navRow = getNavRow();
  if (!navRow) {
    closeTvSideNav();
    return false;
  }

  const navItems = getRowItems(navRow);
  if (!navItems.length) {
    closeTvSideNav();
    return false;
  }

  rememberTvContentFocus(active);
  focusItem(navItems.find((item) => item.hasAttribute("data-tv-nav-active")) ?? navItems[0]);
  return true;
}

function mediaSplitLayout(item: HTMLElement) {
  const split = item.closest<HTMLElement>("[data-tv-media-split]");
  return split && getComputedStyle(split).display === "grid" ? split : null;
}

function rememberMediaColumnFocus(item: HTMLElement) {
  const split = item.closest<HTMLElement>("[data-tv-media-split]");
  if (!split) return;
  const memory = mediaColumnFocus.get(split) ?? {};
  if (item.closest("[data-tv-media-summary]")) memory.summary = item;
  if (item.hasAttribute("data-tv-episode-play")) {
    memory.episodes = item;
  }
  mediaColumnFocus.set(split, memory);
}

function moveBetweenMediaColumns(active: HTMLElement, direction: "left" | "right") {
  const split = mediaSplitLayout(active);
  if (!split) return false;
  const summary = split.querySelector<HTMLElement>("[data-tv-media-summary]");
  const episodes = split.querySelector<HTMLElement>("[data-tv-media-episodes]");
  if (!summary || !episodes) return false;
  if (direction === "left" && !episodes.contains(active)) return false;
  if (direction === "right" && !summary.contains(active)) return false;

  const memory = mediaColumnFocus.get(split);
  const targetPanel = direction === "left" ? summary : episodes;
  const candidates = direction === "left"
    ? [memory?.summary, summary.querySelector<HTMLElement>("[data-tv-media-play]")]
    : [memory?.episodes, episodes.querySelector<HTMLElement>("[data-tv-episode-next]"),
      episodes.querySelector<HTMLElement>("[data-tv-episode-play]"),
      episodes.querySelector<HTMLElement>("[data-tv-media-seasons] [data-tv-selected]")];
  const target = candidates.find((item) => item && targetPanel.contains(item) && isTvFocusable(item)) ??
    getRowItems(targetPanel)[0];
  if (!target) return false;
  focusItem(target);
  return true;
}

function moveHorizontal(active: HTMLElement, direction: "left" | "right") {
  const row = active.closest("[data-tv-row]");
  if (!row) return false;

  const inWatchMenu = Boolean(active.closest("[data-tv-watch-menu]"));
  const inNav = row.hasAttribute("data-tv-nav-row");
  const trapped = Boolean(active.closest("[data-tv-focus-trap]"));

  if (inNav && direction === "right" && row.hasAttribute("data-tv-vertical")) {
    return dismissTvSideNav();
  }

  if (!inNav && isFlowGrid(row)) {
    if (moveInGridRow(active, direction)) return true;
    return direction === "left" && !inWatchMenu && !trapped && focusNavFromContent(active);
  }

  if (!inNav && isScrollRow(row)) {
    if (moveInScrollRow(active, direction)) return true;
    if (moveBetweenMediaColumns(active, direction)) return true;
    if (direction === "left" && !inWatchMenu && !trapped) return focusNavFromContent(active);
    return false;
  }

  if (direction === "left" && active.hasAttribute("data-tv-episode-play") &&
      moveBetweenMediaColumns(active, direction)) return true;
  const next = findNextByGeometry(active, direction);
  if (next) {
    focusItem(next);
    return true;
  }

  if (moveBetweenMediaColumns(active, direction)) return true;

  if (!inNav && direction === "left" && !inWatchMenu && !trapped) {
    return focusNavFromContent(active);
  }

  return false;
}

function itemEnteringRow(row: HTMLElement, items: HTMLElement[], active: HTMLElement, direction: "up" | "down") {
  if (row.hasAttribute("data-tv-media-seasons") || row.hasAttribute("data-tv-watch-tabs")) {
    return items.find((item) =>
      item.hasAttribute("data-tv-selected") || item.hasAttribute("data-tv-watch-tab-active"),
    ) ?? items[0];
  }
  if (isFlowGrid(row)) {
    return tvGridEdgeRowItem(items, active, direction === "down" ? "first" : "last");
  }
  if (row.hasAttribute("data-tv-vertical")) {
    return direction === "down" ? items[0] : items.at(-1);
  }

  const from = active.getBoundingClientRect();
  const x = from.left + from.width / 2;
  const viewport = isScrollRow(row) && row.clientWidth ? tvViewportEdges(row) : null;
  let best: HTMLElement | undefined;
  let bestClipped = true;
  let distance = Infinity;
  for (const item of items) {
    const rect = item.getBoundingClientRect();
    const clipped = viewport != null && (rect.left < viewport.left - 1 || rect.right > viewport.right + 1);
    const delta = Math.abs(rect.left + rect.width / 2 - x);
    // Enter a shelf where it is already visible, even if it was scrolled sideways.
    if ((bestClipped && !clipped) || (clipped === bestClipped && delta < distance)) {
      best = item;
      bestClipped = clipped;
      distance = delta;
    }
  }
  return best;
}

function moveVertical(active: HTMLElement, direction: "up" | "down") {
  const watchMenu = active.closest("[data-tv-watch-menu]");
  if (watchMenu && moveInWatchMenu(active, direction)) return true;
  // Subtitle track rows nest their own data-tv-row for the Remove action.
  // Walk the parent vertical list so Up/Down still move between tracks.
  if (watchMenu && moveInVerticalRow(active, direction)) return true;

  const contentRows = getScopedContentRows(active);
  const activeRow = active.closest("[data-tv-row]");
  if (!activeRow) return false;

  const inNav = activeRow.hasAttribute("data-tv-nav-row");
  const contentRow = active.closest<HTMLElement>("[data-tv-content-row]");
  const contentIndex = contentRow ? contentRows.indexOf(contentRow) : -1;

  if (inNav) {
    const next = findNextByGeometry(active, direction);
    if (next) {
      focusItem(next);
      return true;
    }
    if (direction === "down" && !activeRow.hasAttribute("data-tv-vertical")) {
      return dismissTvSideNav();
    }
    return false;
  }

  if (!watchMenu && activeRow.hasAttribute("data-tv-vertical")) {
    if (moveInVerticalRow(active, direction)) return true;
  }

  if (isFlowGrid(activeRow)) {
    if (moveInGridRow(active, direction)) return true;
  }

  if (activeRow.hasAttribute("data-tv-wrap-nav")) {
    const next = findNextByGeometry(active, direction);
    if (next) {
      focusItem(next);
      return true;
    }
  }

  if (contentIndex < 0) return false;
  const revealHeader = direction === "up" && !watchMenu && !isWatchPlayerActive();
  const moviePage = active.closest<HTMLElement>("[data-tv-movie-page]");
  const step = direction === "down" ? 1 : -1;
  for (let i = contentIndex + step; i >= 0 && i < contentRows.length; i += step) {
    const row = contentRows[i];
    const items = getRowItems(row);
    if (!items.length) continue;
    const split = activeRow.hasAttribute("data-tv-media-seasons") && direction === "down"
      ? mediaSplitLayout(active) : null;
    const remembered = split ? mediaColumnFocus.get(split)?.episodes
      : moviePage && revealHeader && active.closest("[data-tv-movie-related]")
        ? movieShelfReturn.get(moviePage) : null;
    const next = remembered && items.includes(remembered)
      ? remembered : itemEnteringRow(row, items, active, direction);
    if (!next) continue;
    if (moviePage && direction === "down" && row.closest("[data-tv-movie-related]")) {
      movieShelfReturn.set(moviePage, active);
    }
    // Up from the season bar is an intentional return to the split page's start.
    if (revealHeader && activeRow.hasAttribute("data-tv-media-seasons") && mediaSplitLayout(active)) {
      const viewport = active.closest<HTMLElement>("[data-tv-scroll-viewport]");
      if (viewport) resetTvScrollPosition(viewport);
    }
    focusItem(next);
    const isTopAction = items.length === 1 || row.closest(".tv-home-spotlight") || moviePage;
    if (revealHeader && isTopAction && !contentRows.slice(0, i).some((earlier) => getRowItems(earlier).length)) {
      revealTvContentStart(next);
    }
    return true;
  }

  if (active.closest("[data-tv-focus-trap]")) return false;
  const split = revealHeader && active.closest("[data-tv-media-summary]") ? mediaSplitLayout(active) : null;
  if (split) {
    const viewport = active.closest<HTMLElement>("[data-tv-scroll-viewport]");
    if (viewport?.scrollTop) {
      // From a deep episode, Left then Up reaches the pinned season picker.
      const selected = split.querySelector<HTMLElement>("[data-tv-media-seasons] [data-tv-selected]");
      if (selected && isTvFocusable(selected)) {
        focusItem(selected);
        return true;
      }
      resetTvScrollPosition(viewport);
      revealTvItem(active);
      return true;
    }
  }
  return revealHeader && revealTvContentStart(active);
}

function isWatchPlayerActive() {
  // Route flag only. A leftover native-video attribute swallows Enter on posters.
  return document.documentElement.hasAttribute("data-tv-watch-active");
}

export function TvSpatialNav({ children }: { children: ReactNode }) {
  useEffect(() => {
    let lastMoveAt = 0;

    function resolveTvItem(): HTMLElement | null {
      const connectionOverlay = document.querySelector<HTMLElement>(
        "[data-tv-connection-overlay]",
      );
      if (connectionOverlay) {
        const focused = getConnectionOverlayFocus(
          connectionOverlay,
          document.activeElement as HTMLElement | null,
        );
        if (focused) focusItem(focused);
        return focused;
      }

      const loginGate = document.querySelector<HTMLElement>("[data-tv-login-gate]");
      if (loginGate) {
        focusLoginGateItem();
        const focused = document.activeElement as HTMLElement | null;
        return focused?.closest("[data-tv-login-gate]") &&
          focused.hasAttribute("data-tv-item")
          ? focused
          : null;
      }

      const trap = getActiveFocusTrap();
      if (trap) {
        const first = getFirstTrapFocus(trap);
        if (first) focusItem(first);
        return first;
      }

      const lastFocused = getLastTvFocus();
      if (lastFocused && isTvFocusable(lastFocused)) {
        focusItem(lastFocused);
        return lastFocused;
      }
      if (focusFirstHomeVideoItem()) {
        const focused = document.activeElement as HTMLElement | null;
        return focused?.hasAttribute("data-tv-item") ? focused : null;
      }
      focusFirstContentItem();
      const focused = document.activeElement as HTMLElement | null;
      return focused?.hasAttribute("data-tv-item") ? focused : null;
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && dismissTvSideNav()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const isEnter =
        e.key === "Enter" || e.key === "NumpadEnter" || e.key === "Select";
      const isArrow =
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown";

      if (!isEnter && !isArrow) return;

      const connectionOverlay = document.querySelector<HTMLElement>(
        "[data-tv-connection-overlay]",
      );
      const loginGate = document.querySelector<HTMLElement>("[data-tv-login-gate]");
      let active =
        getWatchPlayerFocusedItem() ?? (document.activeElement as HTMLElement | null);

      // An outage overlay owns every remote press while visible. Android TV
      // WebView can leave activeElement on body while the visual focus lives on
      // an overlay button, so resolve that visual focus before acting.
      if (connectionOverlay) {
        e.preventDefault();
        e.stopPropagation();
        const activeInside = Boolean(
          active?.hasAttribute("data-tv-item") && connectionOverlay.contains(active),
        );
        const overlayFocus = activeInside
          ? active
          : connectionOverlay.querySelector<HTMLElement>("[data-tv-item][data-tv-focused]");
        if (!overlayFocus) {
          const primary = connectionOverlay.querySelector<HTMLElement>(
            "[data-tv-connection-primary]",
          );
          if (primary) focusItem(primary);
          return;
        }
        active = overlayFocus;
        if (isEnter) {
          if (overlayFocus.tagName === "BUTTON" || overlayFocus.tagName === "A") {
            overlayFocus.click();
          }
          return;
        }
        const direction =
          e.key === "ArrowLeft" ? "left" :
          e.key === "ArrowRight" ? "right" :
          e.key === "ArrowUp" ? "up" : "down";
        const next = findNextByGeometry(active, direction) ?? active;
        focusItem(next);
        return;
      }

      // Capture-phase + stopPropagation so Android TV WebView native spatial
      // nav cannot steal the first D-pad press (felt like needing a double tap).
      if (loginGate && !active?.closest("[data-tv-login-gate]")) {
        e.preventDefault();
        e.stopPropagation();
        focusLoginGateItem();
        return;
      }

      // Overlays such as the profile picker and PIN dialog own D-pad input
      // while mounted, even if focus was left on the page behind them.
      const focusTrap = getActiveFocusTrap();
      if (focusTrap && (!(active instanceof HTMLElement) || !focusTrap.contains(active))) {
        e.preventDefault();
        e.stopPropagation();
        const first = getFirstTrapFocus(focusTrap);
        if (first) focusItem(first);
        return;
      }

      // The TV search editor owns its keys while the system keyboard is open.
      if (active?.hasAttribute("data-tv-search-input")) return;

      // Player D-pad is owned by watch-view. Catalog geometry used to steal
      // Left/Right from the transport bar into the hidden side nav.
      // Native injects onto window; stopImmediatePropagation so watch-view's
      // bubble listener cannot handle the same keydown twice.
      // Open subtitle/quality/search sheets retarget onto the menu even if the
      // opener button still has the focus ring.
      const menuTarget = resolveWatchMenuDpadTarget(
        active instanceof HTMLElement ? active : null,
      );
      active = menuTarget.active;
      const inWatchMenu = menuTarget.inWatchMenu;
      const chromeVisible = isWatchPlayerChromeVisible();
      // Hidden chrome: do not treat a leftover input or submenu as owning D-pad.
      // Up/Down must reach watch-view so the transport bar can come back.
      if (
        chromeVisible &&
        (isWatchTextInputKeyTarget(e.target) ||
          isWatchTextInputKeyTarget(document.activeElement))
      ) {
        return;
      }

      if (
        shouldRetargetWatchMenuDpad({
          chromeVisible,
          inWatchMenu,
          retargeted: menuTarget.retargeted,
        }) &&
        active?.hasAttribute("data-tv-item")
      ) {
        focusItem(active);
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }
      if (
        spatialNavShouldDeferToWatchPlayer({
          watchPlayerActive: isWatchPlayerActive(),
          inWatchMenu,
          chromeVisible,
        }) &&
        (isArrow || (isEnter && !inWatchMenu && !isWatchChromeFocusTarget(active)))
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        dispatchWatchRemoteKey(e.key, e);
        return;
      }

      if (!active?.hasAttribute("data-tv-item")) {
        e.preventDefault();
        e.stopPropagation();
        active = resolveTvItem();
        // Enter only restores focus; arrows continue into a real move below.
        if (!active || isEnter) return;
      }

      if (isEnter) {
        // Scrubber OK must reach watch-view so the preview position commits.
        // Clicking the button here used to only re-reveal chrome.
        if (active.hasAttribute("data-tv-watch-scrub")) {
          return;
        }
        if (
          active.hasAttribute("data-tv-item") &&
          (active.tagName === "BUTTON" || active.tagName === "A")
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (inWatchMenu) e.stopImmediatePropagation();
          active.click();
        }
        return;
      }

      if (
        isWatchPlayerActive() &&
        !spatialNavShouldHandleWatchArrow({
          watchPlayerActive: true,
          focusOnScrub: active.hasAttribute("data-tv-watch-scrub"),
          inWatchMenu,
          inWatchControls: Boolean(active.closest("[data-tv-watch-controls]")),
          key: e.key,
        })
      ) {
        return;
      }

      const row = active.closest("[data-tv-row]");
      if (!row) return;

      e.preventDefault();
      e.stopPropagation();
      if (inWatchMenu) e.stopImmediatePropagation();

      // Timing stays focused: Left shows cues earlier, Right shows them later.
      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        tryAdjustSubtitleSync(active, e.key === "ArrowLeft" ? "left" : "right", {
          repeat: e.repeat,
        })
      ) {
        return;
      }

      const now = performance.now();
      const horizontalScrollRow =
        isScrollRow(row) && (e.key === "ArrowLeft" || e.key === "ArrowRight");
      const cooldown = e.repeat
        ? horizontalScrollRow
          ? NAV_SCROLL_ROW_REPEAT_COOLDOWN_MS
          : NAV_REPEAT_COOLDOWN_MS
        : NAV_COOLDOWN_MS;
      if (now - lastMoveAt < cooldown) return;
      lastMoveAt = now;

      // Row list can change after vertical moves; keep cache fresh for the next tick.
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        invalidateContentRowsCache();
      }

      if (e.key === "ArrowRight") {
        const subtitleTarget = tryMoveSubtitleTrackActions(active, "right");
        if (subtitleTarget) {
          focusItem(subtitleTarget);
          return;
        }
        const episodeTarget = tryMoveEpisodeActions(active, "right");
        if (episodeTarget) {
          focusItem(episodeTarget);
          return;
        }
        moveHorizontal(active, "right");
        return;
      }

      if (e.key === "ArrowLeft") {
        const subtitleTarget = tryMoveSubtitleTrackActions(active, "left");
        if (subtitleTarget) {
          focusItem(subtitleTarget);
          return;
        }
        const episodeTarget = tryMoveEpisodeActions(active, "left");
        if (episodeTarget) {
          focusItem(episodeTarget);
          return;
        }
        moveHorizontal(active, "left");
        return;
      }

      collapseSubtitleTrackActions();
      collapseEpisodeActions();
      // Collapsing a focused row action returns focus to its episode or track.
      const current = document.activeElement;
      const target = !isTvFocusable(active) && current instanceof HTMLElement && current.hasAttribute("data-tv-item")
        ? current : active;
      moveVertical(target, e.key === "ArrowDown" ? "down" : "up");
    }

    function onFocusIn(e: FocusEvent) {
      const target = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[data-tv-item]") : null;
      if (!target) {
        clearTvFocusedAttribute();
        syncTvSideNavToFocus(null);
        return;
      }
      syncTvFocusedAttribute(target);
      rememberMediaColumnFocus(target);
      syncTvSideNavToFocus(target);
    }

    function onFocusOut(e: FocusEvent) {
      const target = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[data-tv-item]") : null;
      if (!target || e.relatedTarget) return;
      queueMicrotask(() => {
        if (!document.activeElement?.closest("[data-tv-item]")) clearTvFocusedAttribute(target);
      });
    }

    function onResize() {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.matches("main[data-tv-scroll-viewport] [data-tv-item]")) {
        revealTvItem(active);
      }
    }

    // Capture before WebView default focus movement.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onResize);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      invalidateContentRowsCache();
      closeTvSideNav();
    };
  }, []);

  return <>{children}</>;
}
