import { afterEach, expect, it } from "vitest";
import { focusTvItem } from "./tv-focus";

function mount(markup: string) {
  document.body.innerHTML = markup;
  return document.body.firstElementChild as HTMLElement;
}

function place(el: Element, bounds: () => [number, number, number?, number?]) {
  el.getBoundingClientRect = () => {
    const [top, height, left = 0, width = 640] = bounds();
    return new DOMRect(left, top, width, height);
  };
}

function screen(el: HTMLElement, height: number, scrollHeight: number, top = 0) {
  place(el, () => [top, height]);
  Object.defineProperties(el, {
    clientHeight: { value: height },
    clientWidth: { value: 640 },
    scrollHeight: { get: () => scrollHeight + (parseFloat(el.style.getPropertyValue("--tv-scroll-tail")) || 0) },
  });
}

afterEach(() => { document.body.replaceChildren(); });

it("keeps Home still across visible shelves and jumps to the next complete shelf at the edge", () => {
  const main = mount(`<main data-tv-scroll-viewport>
    <section data-tv-shelf><button>One</button></section>
    <section data-tv-shelf><button>Two</button></section>
    <section data-tv-shelf><button>Three</button></section>
  </main>`);
  screen(main, 500, 650);
  const rows = [...main.querySelectorAll("section")];
  const buttons = [...main.querySelectorAll("button")];
  for (const [i, top] of [80, 265, 450].entries()) {
    place(rows[i], () => [top - main.scrollTop, 180]);
  }
  focusTvItem(buttons[0]);
  focusTvItem(buttons[1]);
  expect(document.activeElement).toBe(buttons[1]);
  expect(main.scrollTop).toBe(0);
  focusTvItem(buttons[2]);
  expect(main.scrollTop).toBe(450);
  expect(main.style.getPropertyValue("--tv-scroll-tail")).toBe("300px");
  focusTvItem(buttons[1]);
  expect(main.scrollTop).toBe(0);
  expect(main.style.getPropertyValue("--tv-scroll-tail")).toBe("");
});

it("aligns the full grid row even when the focused card is shorter than its neighbors", () => {
  const main = mount(`<main data-tv-scroll-viewport><div data-tv-grid>
    <article><button>One</button></article><article><button>Two</button></article>
    <article><button>Three</button></article><article><button>Four</button></article>
  </div></main>`);
  screen(main, 500, 900);
  const tiles = [...main.querySelectorAll("article")];
  for (const [i, [top, height]] of [[40, 170], [40, 180], [390, 98], [390, 130]].entries()) {
    place(tiles[i], () => [top - main.scrollTop, height]);
  }
  const target = tiles[2].querySelector("button")!;
  focusTvItem(target);
  expect(document.activeElement).toBe(target);
  expect(main.scrollTop).toBe(390);
});

it("keeps visible carousel tiles still and aligns the next tile when crossing the horizontal edge", () => {
  const main = mount(`<main data-tv-scroll-viewport>
    <section data-tv-shelf><div data-tv-scroll-row><button>One</button><button>Two</button></div></section>
  </main>`);
  screen(main, 500, 650);
  const shelf = main.querySelector("section")!;
  place(shelf, () => [80 - main.scrollTop, 180]);
  const row = main.querySelector<HTMLElement>("[data-tv-scroll-row]")!;
  screen(row, 160, 160, 100);
  const [one, two] = [...row.querySelectorAll("button")];
  place(one, () => [100, 140, 525 - row.scrollLeft, 108]);
  place(two, () => [100, 140, 645 - row.scrollLeft, 108]);
  focusTvItem(one);
  expect(row.scrollLeft).toBe(0);
  focusTvItem(two);
  expect(row.scrollLeft).toBe(645);
  expect(main.scrollTop).toBe(0);
});

it("scrolls a long menu by whole options independently from the catalog", () => {
  const main = mount(`<main data-tv-scroll-viewport>
    <aside data-tv-watch-menu>
      <button>Close</button>
      <div data-tv-scroll-viewport data-tv-row data-tv-vertical><button>One</button><button>Two</button></div>
    </aside>
  </main>`);
  screen(main, 600, 950);
  const options = main.querySelector<HTMLElement>("[data-tv-vertical]")!;
  screen(options, 240, 400, 60);
  main.scrollTop = 120;
  const [close, one, two] = [...main.querySelectorAll("button")];
  place(one, () => [70 - options.scrollTop, 80]);
  place(two, () => [235 - options.scrollTop, 80]);
  focusTvItem(one);
  expect(options.scrollTop).toBe(0);
  focusTvItem(two);
  expect(options.scrollTop).toBe(175);
  focusTvItem(close);
  expect(main.scrollTop).toBe(120);
  expect(options.scrollTop).toBe(175);
});
