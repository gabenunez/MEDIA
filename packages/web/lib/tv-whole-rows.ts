import { tvContentViewportEdges, tvViewportEdges } from "./tv-focus";

const VIEWPORT = "[data-tv-scroll-viewport]";
const ATOMIC = "[data-tv-whole-row], [data-tv-shelf], [data-tv-scroll-anchor], [data-tv-pagination]";
const LIST = "[data-tv-grid], [data-tv-whole-list]";
const CAROUSEL = "[data-tv-scroll-row]:not([data-tv-vertical])";
const HIDDEN = "data-tv-awaiting-room";
const TOLERANCE = 1;
const MIN_PREVIEW_PX = 24;
const HOME_ART_LIMIT = "--tv-home-shelf-art-limit";
const HOME_HERO_HEIGHT = "--tv-home-landing-hero-height";
const HOME_HERO_EXTRA = "--tv-home-hero-extra";

type HomeLanding = {
  page: HTMLElement;
  firstShelf: HTMLElement;
  artwork: HTMLElement;
  viewport: HTMLElement;
  hero: HTMLElement | null;
  copy: HTMLElement | null;
};

function setPixels(element: HTMLElement, property: string, pixels: number) {
  const value = `${pixels}px`;
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
}

function clearHomeLanding({ page }: HomeLanding) {
  for (const property of [HOME_ART_LIMIT, HOME_HERO_HEIGHT, HOME_HERO_EXTRA]) {
    page.style.removeProperty(property);
  }
}

function fitHomeLanding({ page, firstShelf, artwork, viewport, hero, copy }: HomeLanding) {
  const shelf = firstShelf.getBoundingClientRect();
  const art = artwork.getBoundingClientRect();
  if (!shelf.height || !art.height || !viewport.clientHeight) return;

  const edges = tvViewportEdges(viewport);
  const bottomPadding = parseFloat(getComputedStyle(viewport).paddingBottom) || 2;
  const bottom = edges.bottom - viewport.scrollTop - bottomPadding;
  const shelfChrome = shelf.height - art.height;
  if (!hero || !copy) {
    setPixels(page, HOME_ART_LIMIT, Math.max(64, Math.floor(bottom - shelf.top - shelfChrome)));
    return;
  }

  const heroBox = hero.getBoundingClientRect();
  const heroStyle = getComputedStyle(hero);
  const naturalHeight = Math.ceil(copy.getBoundingClientRect().height +
    (parseFloat(heroStyle.paddingTop) || 0) + (parseFloat(heroStyle.paddingBottom) || 0));
  const available = bottom - heroBox.top;
  const shelfGap = shelf.top - heroBox.bottom;
  setPixels(page, HOME_ART_LIMIT, Math.max(64, Math.floor(available - naturalHeight - shelfGap - shelfChrome)));

  // Leave room for one complete shelf and give the rest to the featured title.
  const shelfHeight = firstShelf.getBoundingClientRect().height;
  const heroHeight = Math.max(naturalHeight, Math.floor(available - shelfGap - shelfHeight));
  setPixels(page, HOME_HERO_HEIGHT, heroHeight);
  setPixels(page, HOME_HERO_EXTRA, heroHeight - naturalHeight);
}

interface Span { start: number; end: number }

function crossesEdge({ start, end }: Span, view: Span, mustFit = true) {
  return (!mustFit || end - start <= view.end - view.start + TOLERANCE) &&
    start < view.end && end > view.start &&
    (start < view.start - TOLERANCE || end > view.end + TOLERANCE);
}

/** Intersect a nested scroll area with its ancestor viewport so rows hidden by
 * the page's own scroll are also treated as crossing an edge. */
function visibleContentViewport(
  viewport: HTMLElement,
  content: HTMLElement,
  raw: ReturnType<typeof tvViewportEdges>,
) {
  let view = tvContentViewportEdges(viewport, content, raw);
  const documentRoot = viewport.ownerDocument.documentElement;
  for (let ancestor = viewport.parentElement; ancestor && ancestor !== documentRoot; ancestor = ancestor.parentElement) {
    const style = getComputedStyle(ancestor);
    if (!ancestor.hasAttribute("data-tv-scroll-viewport") &&
      !["hidden", "clip", "auto", "scroll"].includes(style.overflowY)) continue;
    const rect = ancestor.getBoundingClientRect();
    const top = rect.top + ancestor.clientTop;
    const bottom = top + ancestor.clientHeight;
    view = { ...view, top: Math.max(view.top, top), bottom: Math.min(view.bottom, bottom) };
    if (view.bottom <= view.top) return view;
  }
  return view;
}

function showsHomeShelfPreview(element: HTMLElement, rect: DOMRect, view: ReturnType<typeof tvViewportEdges>) {
  if (!element.hasAttribute("data-tv-home-shelf") || rect.top < view.top ||
      element.contains(element.ownerDocument.activeElement)) return false;
  const row = element.querySelector(":scope > [data-tv-scroll-row]");
  // Keep enough room for the heading and a useful strip of the next shelf.
  return !!row && view.bottom - row.getBoundingClientRect().top >= MIN_PREVIEW_PX;
}

function* rows(children: HTMLCollection, horizontal: boolean, grid: boolean) {
  let row: { span: Span; items: Element[] } | undefined;
  for (const child of children) {
    const rect = child.getBoundingClientRect();
    const start = horizontal ? rect.left : rect.top;
    const end = horizontal ? rect.right : rect.bottom;
    if (end <= start) continue;
    if (grid && row && Math.abs(row.span.start - start) <= TOLERANCE) {
      row.span.end = Math.max(row.span.end, end);
      row.items.push(child);
      continue;
    }
    if (row) yield row;
    row = { span: { start, end }, items: [child] };
  }
  if (row) yield row;
}

/** Keep rows intact for focus navigation and show previews at browsing edges. */
export function installTvWholeRows(root: HTMLElement) {
  let frame = 0;
  let groups: Array<{ element: HTMLElement; viewport: HTMLElement; list: boolean; horizontal: boolean }> = [];
  let hidden = new Set<Element>();
  let homeLanding: HomeLanding | null = null;

  const update = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const next = new Set<Element>();
    const edges = new Map<HTMLElement, ReturnType<typeof tvViewportEdges>>();
    const focused = root.ownerDocument.activeElement;
    for (const { element, viewport, list, horizontal } of groups) {
      if (!edges.has(viewport)) edges.set(viewport, tvViewportEdges(viewport));
      const rawEdges = edges.get(viewport)!;
      const view = horizontal ? rawEdges : visibleContentViewport(viewport, element, rawEdges);
      const rect = element.getBoundingClientRect();
      if (rect.bottom <= view.top || rect.top >= view.bottom) continue;
      if (!list) {
        // A Home shelf leaving through the top stays visible as it scrolls
        // away. Hiding it would leave a gap above the next shelf.
        const leavingHome = rect.top < view.top - TOLERANCE &&
          element.matches(".tv-home-page > [data-tv-home-shelf]");
        if (!leavingHome && !element.contains(focused) &&
          !showsHomeShelfPreview(element, rect, view)) {
          const viewSpan = { start: view.top, end: view.bottom };
          const elementSpan = { start: rect.top, end: rect.bottom };
          const elementFits = rect.bottom - rect.top <= view.bottom - view.top + TOLERANCE;
          const itemCrossesEdge = !elementFits &&
            [...element.querySelectorAll<HTMLElement>("[data-tv-item]")].some((item) => {
              const itemRect = item.getBoundingClientRect();
              return crossesEdge({ start: itemRect.top, end: itemRect.bottom }, viewSpan, false);
            });
          if (crossesEdge(elementSpan, viewSpan) || itemCrossesEdge) next.add(element);
        }
        continue;
      }
      const bounds = horizontal ? { start: view.left, end: view.right } : { start: view.top, end: view.bottom };
      if (horizontal && element.scrollWidth <= element.clientWidth) continue;
      const grid = element.hasAttribute("data-tv-grid");
      for (const { span, items } of rows(element.children, horizontal, grid)) {
        if (span.start >= bounds.end) break;
        if (!crossesEdge(span, bounds, false)) continue;
        // Keep rows whole while browsing. A focused row stays visible until
        // navigation reveals it completely, so focus is never cropped.
        if (items.some((item) => item.contains(focused))) continue;
        for (const item of items) next.add(item);
      }
    }
    for (const element of hidden) if (!next.has(element)) element.removeAttribute(HIDDEN);
    for (const element of next) if (!hidden.has(element)) element.setAttribute(HIDDEN, "");
    hidden = next;
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  const layoutChanged = () => {
    if (homeLanding) fitHomeLanding(homeLanding);
    update();
  };
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(layoutChanged) : null;
  const refresh = () => {
    groups = [];
    const observed = new Set<Element>([root, ...root.children]);
    const page = root.querySelector<HTMLElement>(".tv-home-page");
    const firstShelf = page?.querySelector<HTMLElement>(":scope > [data-tv-home-shelf]");
    const artwork = firstShelf?.querySelector<HTMLElement>(".tv-poster-art");
    const homeViewport = firstShelf?.closest<HTMLElement>(VIEWPORT);
    const hero = page?.querySelector<HTMLElement>(":scope > .tv-home-spotlight") ?? null;
    const copy = hero?.querySelector<HTMLElement>(".tv-home-spotlight-copy") ?? null;
    const nextLanding = page && firstShelf && artwork && homeViewport
      ? { page, firstShelf, artwork, viewport: homeViewport, hero, copy }
      : null;
    if (homeLanding && (homeLanding.page !== nextLanding?.page || homeLanding.hero !== hero)) clearHomeLanding(homeLanding);
    homeLanding = nextLanding;
    for (const element of root.querySelectorAll<HTMLElement>(`${ATOMIC}, ${LIST}, ${CAROUSEL}`)) {
      const horizontal = element.matches(CAROUSEL) && !element.matches(LIST);
      // Secondary Home shelves can preview the next poster. The landing shelf
      // shows complete cards even after the first horizontal move.
      if (horizontal && element.closest("[data-tv-home-shelf]:not(.tv-home-browse-shelf, .tv-home-preview-shelf)")) continue;
      const viewport = horizontal ? element : element.closest<HTMLElement>(VIEWPORT);
      if (!viewport) continue;
      groups.push({ element, viewport, list: horizontal || element.matches(LIST), horizontal });
      observed.add(element);
      observed.add(viewport);
    }
    resize?.disconnect();
    for (const element of observed) resize?.observe(element);
  };

  const mutations = new MutationObserver(() => {
    refresh();
    // New route and list children must have their row visibility before paint.
    layoutChanged();
  });
  mutations.observe(root, { childList: true, subtree: true });
  // Programmatic TV focus can land while a newly inserted row is still marked
  // awaiting room. Re-evaluate immediately so the focused row is never invisible.
  root.addEventListener("focusin", update, true);
  root.addEventListener("scroll", schedule, { capture: true, passive: true });
  refresh();
  layoutChanged();
  return () => {
    cancelAnimationFrame(frame);
    mutations.disconnect();
    resize?.disconnect();
    root.removeEventListener("focusin", update, true);
    root.removeEventListener("scroll", schedule, true);
    if (homeLanding) clearHomeLanding(homeLanding);
    for (const element of hidden) element.removeAttribute(HIDDEN);
  };
}
