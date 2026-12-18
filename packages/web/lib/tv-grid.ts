/** Geometry shared by large TV grids and their D-pad navigation. */
const ROW_TOLERANCE = 2;

function centerX(rect: DOMRect) {
  return rect.left + rect.width / 2;
}

/** Scale transforms around the center, so center Y survives focus scaling while top does not. */
function centerY(rect: DOMRect) {
  return rect.top + rect.height / 2;
}

export function tvGridNeighbor(
  items: HTMLElement[],
  active: HTMLElement,
  direction: "left" | "right" | "up" | "down",
): HTMLElement | undefined {
  const index = items.indexOf(active);
  if (index < 0) return;

  const current = active.getBoundingClientRect();
  const currentY = centerY(current);
  const step = direction === "left" || direction === "up" ? -1 : 1;
  if (direction === "left" || direction === "right") {
    const next = items[index + step];
    if (next && Math.abs(centerY(next.getBoundingClientRect()) - currentY) <= ROW_TOLERANCE) return next;
    return;
  }

  let rowCenter: number | undefined;
  let closest: HTMLElement | undefined;
  let distance = Infinity;
  for (let i = index + step; i >= 0 && i < items.length; i += step) {
    const rect = items[i].getBoundingClientRect();
    const y = centerY(rect);
    if (rowCenter === undefined && Math.abs(y - currentY) <= ROW_TOLERANCE) continue;
    rowCenter ??= y;
    if (Math.abs(y - rowCenter) > ROW_TOLERANCE) break;
    const delta = Math.abs(centerX(rect) - centerX(current));
    if (delta < distance) {
      closest = items[i];
      distance = delta;
    }
  }
  return closest;
}

export function tvGridEdgeRowItem(items: HTMLElement[], from: HTMLElement, edge: "first" | "last"): HTMLElement | undefined {
  const index = edge === "first" ? 0 : items.length - 1;
  const step = edge === "first" ? 1 : -1;
  const first = items[index];
  if (!first) return;
  const rowTop = first.getBoundingClientRect().top;
  const x = centerX(from.getBoundingClientRect());
  let closest = first;
  let distance = Infinity;
  for (let i = index; i >= 0 && i < items.length; i += step) {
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
