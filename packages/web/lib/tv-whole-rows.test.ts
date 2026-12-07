import { afterEach, expect, it } from "vitest";
import { installTvWholeRows } from "./tv-whole-rows";

function place(element: Element, left: number, top: number, width: number, height: number) {
  element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  Object.defineProperties(element, { clientWidth: { value: width }, clientHeight: { value: height } });
}

function viewport(markup: string) {
  document.body.innerHTML = `<main data-tv-scroll-viewport>${markup}</main>`;
  const main = document.querySelector("main")!;
  place(main, 0, 0, 500, 500);
  return main;
}

afterEach(() => document.body.replaceChildren());

it("hides incomplete shelves and tiles without slicing the visible shelf", () => {
  const main = viewport(`
    <section data-tv-shelf>Cut-off shelf</section>
    <section data-tv-shelf><div data-tv-scroll-row><a></a><a></a><a></a></div></section>`);
  const [cutoff, visible] = main.querySelectorAll("section");
  place(cutoff, 0, -100, 500, 160);
  place(visible, 0, 80, 500, 160);
  const carousel = main.querySelector<HTMLElement>("[data-tv-scroll-row]")!;
  place(carousel, 0, 100, 500, 136);
  Object.defineProperty(carousel, "scrollWidth", { value: 640 });
  place(carousel.children[0], -70, 104, 180, 125);
  place(carousel.children[1], 120, 104, 180, 125);
  place(carousel.children[2], 310, 104, 240, 125);

  const stop = installTvWholeRows(main);
  try {
    expect(cutoff.hasAttribute("data-tv-awaiting-room")).toBe(true);
    expect(visible.hasAttribute("data-tv-awaiting-room")).toBe(false);
    expect([...carousel.children].map((tile) => tile.hasAttribute("data-tv-awaiting-room"))).toEqual([true, false, true]);
  } finally { stop(); }
});

it("keeps all tiles in a grid row offscreen until its tallest tile fits", () => {
  const main = viewport(`<div data-tv-grid><div></div><div></div><div></div><div></div></div>`);
  const grid = main.querySelector<HTMLElement>("[data-tv-grid]")!;
  place(grid, 20, 80, 460, 500);
  place(grid.children[0], 20, 80, 220, 190);
  place(grid.children[1], 260, 80, 220, 200);
  place(grid.children[2], 20, 300, 220, 195);
  place(grid.children[3], 260, 300, 220, 220);

  const stop = installTvWholeRows(main);
  try {
    expect([...grid.children].map((tile) => tile.hasAttribute("data-tv-awaiting-room"))).toEqual([false, false, true, true]);
  } finally { stop(); }
});

it("uses the open menu's scroll edges rather than the page edges", () => {
  const main = viewport(`<aside data-tv-scroll-viewport><ul data-tv-whole-list><li></li><li></li><li></li></ul></aside>`);
  const menu = main.querySelector("aside")!;
  const options = menu.querySelector("ul")!;
  place(menu, 170, 120, 330, 260);
  place(options, 190, 85, 290, 310);
  place(options.children[0], 190, 85, 290, 105);
  place(options.children[1], 190, 200, 290, 105);
  place(options.children[2], 190, 315, 290, 80);

  const stop = installTvWholeRows(main);
  try {
    expect([...options.children].map((option) => option.hasAttribute("data-tv-awaiting-room"))).toEqual([true, false, true]);
  } finally { stop(); }
});
