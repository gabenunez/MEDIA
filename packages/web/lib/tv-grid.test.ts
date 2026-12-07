import { expect, it } from "vitest";
import { tvGridEdgeRowItem, tvGridNeighbor } from "./tv-grid";

function box(left: number, top: number, width: number, height: number) {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  return el;
}

it("navigates into a short final row instead of skipping straight to pagination", () => {
  const items = [
    box(0, 0, 100, 200), box(110, 0, 100, 200), box(220, 0, 100, 200),
    box(0, 220, 100, 200), box(110, 220, 100, 200),
  ];
  expect(tvGridNeighbor(items, items[2], "down")).toBe(items[4]);
  expect(tvGridNeighbor(items, items[4], "up")).toBe(items[1]);
  expect(tvGridNeighbor(items, items[2], "right")).toBeUndefined();
  expect(tvGridNeighbor(items, items[3], "left")).toBeUndefined();
  expect(tvGridEdgeRowItem(items, box(245, 460, 80, 48), "last")).toBe(items[4]);
  expect(tvGridEdgeRowItem(items, box(245, -60, 80, 48), "first")).toBe(items[2]);
});
