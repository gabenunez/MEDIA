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

it("keeps column alignment when focus scaling changes neighboring bounds", () => {
  const items = [
    box(0, 0, 200, 140), box(210, 0, 200, 140), box(420, 0, 200, 140),
    box(0, 152, 200, 140), box(210, 152, 200, 140), box(420, 152, 200, 140),
    box(0, 304, 200, 140), box(210, 304, 200, 140),
  ];
  // Focused cards render at scale(1); resting neighbors render around scale(.96).
  items[0].getBoundingClientRect = () => new DOMRect(0, 0, 200, 140);
  items[1].getBoundingClientRect = () => new DOMRect(214, 2.8, 192, 134.4);
  items[2].getBoundingClientRect = () => new DOMRect(424, 2.8, 192, 134.4);
  items[3].getBoundingClientRect = () => new DOMRect(4, 154.8, 192, 134.4);
  items[4].getBoundingClientRect = () => new DOMRect(214, 154.8, 192, 134.4);
  items[5].getBoundingClientRect = () => new DOMRect(424, 154.8, 192, 134.4);
  items[6].getBoundingClientRect = () => new DOMRect(4, 306.8, 192, 134.4);
  items[7].getBoundingClientRect = () => new DOMRect(214, 306.8, 192, 134.4);

  expect(tvGridNeighbor(items, items[0], "down")).toBe(items[3]);
  expect(tvGridNeighbor(items, items[0], "right")).toBe(items[1]);
  expect(tvGridNeighbor(items, items[7], "up")).toBe(items[4]);
  expect(tvGridNeighbor(items, items[5], "down")).toBe(items[7]);
});
