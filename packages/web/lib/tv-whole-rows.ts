import { tvViewportEdges } from "./tv-focus";

const VIEWPORT = "[data-tv-scroll-viewport]";
const ATOMIC = "[data-tv-whole-row], [data-tv-shelf], [data-tv-scroll-anchor], [data-tv-pagination]";
const LIST = "[data-tv-grid], [data-tv-whole-list]";
const CAROUSEL = "[data-tv-scroll-row]:not([data-tv-vertical])";
const HIDDEN = "data-tv-awaiting-room";
const TOLERANCE = 1;

interface Span { start: number; end: number }

function crossesEdge({ start, end }: Span, view: Span) {
  return end - start <= view.end - view.start + TOLERANCE &&
    start < view.end && end > view.start &&
    (start < view.start - TOLERANCE || end > view.end + TOLERANCE);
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

/** Paint each shelf, grid row, and menu choice as a unit. Keep its layout box
 * and focus target intact so the next remote press can bring it into view. */
export function installTvWholeRows(root: HTMLElement) {
  let frame = 0;
  let groups: Array<{ element: HTMLElement; viewport: HTMLElement; list: boolean; horizontal: boolean }> = [];
  let hidden = new Set<Element>();

  const update = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const next = new Set<Element>();
    const edges = new Map<HTMLElement, ReturnType<typeof tvViewportEdges>>();
    for (const { element, viewport, list, horizontal } of groups) {
      if (!edges.has(viewport)) edges.set(viewport, tvViewportEdges(viewport));
      const view = edges.get(viewport)!;
      const rect = element.getBoundingClientRect();
      if (rect.bottom <= view.top || rect.top >= view.bottom) continue;
      if (!list) {
        if (crossesEdge({ start: rect.top, end: rect.bottom }, { start: view.top, end: view.bottom })) next.add(element);
        continue;
      }
      const bounds = horizontal ? { start: view.left, end: view.right } : { start: view.top, end: view.bottom };
      if (horizontal && element.scrollWidth <= element.clientWidth) continue;
      for (const { span, items } of rows(element.children, horizontal, element.hasAttribute("data-tv-grid"))) {
        if (span.start >= bounds.end) break;
        if (crossesEdge(span, bounds)) for (const item of items) next.add(item);
      }
    }
    for (const element of hidden) if (!next.has(element)) element.removeAttribute(HIDDEN);
    for (const element of next) if (!hidden.has(element)) element.setAttribute(HIDDEN, "");
    hidden = next;
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  const resize = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
  const refresh = () => {
    groups = [];
    const observed = new Set<Element>([root, ...root.children]);
    for (const element of root.querySelectorAll<HTMLElement>(`${ATOMIC}, ${LIST}, ${CAROUSEL}`)) {
      const horizontal = element.matches(CAROUSEL) && !element.matches(LIST);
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
    update();
  });
  mutations.observe(root, { childList: true, subtree: true });
  root.addEventListener("scroll", schedule, { capture: true, passive: true });
  refresh();
  update();
  return () => {
    cancelAnimationFrame(frame);
    mutations.disconnect();
    resize?.disconnect();
    root.removeEventListener("scroll", schedule, true);
    for (const element of hidden) element.removeAttribute(HIDDEN);
  };
}
