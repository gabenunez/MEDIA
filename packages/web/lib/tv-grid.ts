/** Geometry shared by large TV grids and their D-pad navigation. */
const ROW_TOLERANCE = 2;

function centerX(rect: DOMRect) {
  return rect.left + rect.width / 2;
}

export function tvGridNeighbor(
  items: HTMLElement[],
  active: HTMLElement,
  direction: "left" | "right" | "up" | "down",
): HTMLElement | undefined {
  const index = items.indexOf(active);
  if (index < 0) return;

  const current = active.getBoundingClientRect();
  const step = direction === "left" || direction === "up" ? -1 : 1;
  if (direction === "left" || direction === "right") {
    const next = items[index + step];
    if (next && Math.abs(next.getBoundingClientRect().top - current.top) <= ROW_TOLERANCE) return next;
    return;
  }

  let rowTop: number | undefined;
  let closest: HTMLElement | undefined;
  let distance = Infinity;
  for (let i = index + step; i >= 0 && i < items.length; i += step) {
    const rect = items[i].getBoundingClientRect();
    if (rowTop === undefined && Math.abs(rect.top - current.top) <= ROW_TOLERANCE) continue;
    rowTop ??= rect.top;
    if (Math.abs(rect.top - rowTop) > ROW_TOLERANCE) break;
    const delta = Math.abs(centerX(rect) - centerX(current));
    if (delta < distance) {
      closest = items[i];
      distance = delta;
    }
  }
  return closest;
}

export function tvGridLastRowItem(items: HTMLElement[], from: HTMLElement): HTMLElement | undefined {
  const last = items.at(-1);
  if (!last) return;
  const rowTop = last.getBoundingClientRect().top;
  const x = centerX(from.getBoundingClientRect());
  let closest = last;
  let distance = Infinity;
  for (let i = items.length - 1; i >= 0; i--) {
    const rect = items[i].getBoundingClientRect();
    if (Math.abs(rect.top - rowTop) > ROW_TOLERANCE) break;
    const delta = Math.abs(centerX(rect) - x);
    if (delta < distance) {
      closest = items[i];
      distance = delta;
    }
  }
  return closest;
}

/** Visually clip the incomplete rows at either edge without changing layout or focus order. */
export function tvGridClipInsets(grid: HTMLElement, viewport: HTMLElement) {
  const bounds = grid.getBoundingClientRect();
  const viewTop = viewport.getBoundingClientRect().top + viewport.clientTop;
  const viewBottom = viewTop + viewport.clientHeight;
  let top = 0;
  let bottom = 0;
  let row: { top: number; bottom: number } | undefined;
  const flush = () => {
    if (!row || row.bottom - row.top > viewport.clientHeight) return;
    if (row.top < viewTop - 1 && row.bottom > viewTop) {
      top = Math.ceil(row.bottom - bounds.top);
    }
    if (row.top < viewBottom && row.bottom > viewBottom + 1) {
      bottom = Math.ceil(bounds.bottom - row.top);
    }
  };
  for (const tile of grid.children) {
    const rect = tile.getBoundingClientRect();
    if (!rect.height) continue;
    if (!row || Math.abs(rect.top - row.top) > ROW_TOLERANCE) {
      flush();
      if (rect.top >= viewBottom) return { top, bottom };
      row = { top: rect.top, bottom: rect.bottom };
    } else {
      row.bottom = Math.max(row.bottom, rect.bottom);
    }
  }
  flush();
  return { top, bottom };
}
