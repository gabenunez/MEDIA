import { expect, it } from "vitest";
import { tvGridClipInsets, tvGridLastRowItem, tvGridNeighbor } from "./tv-grid";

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
  expect(tvGridLastRowItem(items, box(245, 460, 80, 48))).toBe(items[4]);
});

it("hides only incomplete grid rows and accounts for the tallest tile", () => {
  const grid = box(50, -150, 400, 900);
  grid.append(
    box(50, -150, 190, 180), box(250, -150, 190, 200),
    box(50, 80, 190, 200), box(250, 80, 190, 200),
    box(50, 310, 190, 160), box(250, 310, 190, 205),
    box(50, 545, 190, 205),
  );
  const viewport = box(0, 0, 500, 500);
  Object.defineProperty(viewport, "clientHeight", { value: 500 });
  expect(tvGridClipInsets(grid, viewport)).toEqual({ top: 200, bottom: 440 });
});
