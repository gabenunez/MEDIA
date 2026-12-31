import { afterEach, expect, it } from "vitest";
import { installTvWholeRows } from "./tv-whole-rows";

function place(element: Element, left: number, top: number, width: number, height: number) {
  element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  Object.defineProperties(element, {
    clientWidth: { configurable: true, value: width },
    clientHeight: { configurable: true, value: height },
  });
}

function viewport(markup: string) {
  document.body.innerHTML = `<main data-tv-scroll-viewport>${markup}</main>`;
  const main = document.querySelector("main")!;
  place(main, 0, 0, 500, 500);
  return main;
}

afterEach(() => document.body.replaceChildren());

it("fits the first Home shelf below the hero instead of hiding it when a poster row is slightly too tall", () => {
  const main = viewport(`<div class="tv-home-page">
    <section data-tv-shelf data-tv-home-shelf><h2>Continue Watching</h2><div class="tv-poster-art"></div></section>
    <section data-tv-shelf data-tv-home-shelf><h2>Fresh from your library</h2></section>
  </div>`);
  const [first, later] = main.querySelectorAll<HTMLElement>("[data-tv-home-shelf]");
  const page = first.parentElement!;
  const artwork = first.querySelector(".tv-poster-art")!;
  const artLimit = "--tv-home-shelf-art-limit";
  const artHeight = () => Math.min(168, parseFloat(page.style.getPropertyValue(artLimit)) || Infinity);
  first.getBoundingClientRect = () => new DOMRect(0, 284 - main.scrollTop, 500, 64 + artHeight());
  artwork.getBoundingClientRect = () => new DOMRect(20, 318 - main.scrollTop, 112, artHeight());
  place(later, 0, 520, 500, 150);
  expect(first.getBoundingClientRect().bottom).toBe(516);

  const stop = installTvWholeRows(main);
  try {
    expect(page.style.getPropertyValue(artLimit)).toBe("150px");
    expect(first.getBoundingClientRect().bottom).toBe(498);
    expect(first.hasAttribute("data-tv-awaiting-room")).toBe(false);
    expect(later.style.getPropertyValue(artLimit)).toBe("");
  } finally { stop(); }
  expect(page.style.getPropertyValue(artLimit)).toBe("");
});

it("uses spare landing space for the hero while leaving the first media shelf whole", () => {
  const main = viewport(`<div class="tv-home-page">
    <section class="tv-home-spotlight" style="padding: 10px"><div class="tv-home-spotlight-copy"></div></section>
    <section data-tv-home-shelf data-tv-shelf><div class="tv-poster-art"></div></section>
    <section data-tv-home-shelf data-tv-shelf></section>
  </div>`);
  const page = main.firstElementChild as HTMLElement;
  const [hero, first, second] = page.children;
  const heroHeight = () => parseFloat(page.style.getPropertyValue("--tv-home-landing-hero-height")) || 250;
  hero.getBoundingClientRect = () => new DOMRect(0, 0, 500, heroHeight());
  first.getBoundingClientRect = () => new DOMRect(0, heroHeight(), 500, 150);
  second.getBoundingClientRect = () => new DOMRect(0, heroHeight() + 160, 500, 150);
  place(hero.firstElementChild!, 0, 10, 400, 220);
  place(first.firstElementChild!, 0, 270, 178, 100);

  const stop = installTvWholeRows(main);
  try {
    expect(heroHeight()).toBe(348);
    expect(first.getBoundingClientRect().bottom).toBe(498);
    expect(first.hasAttribute("data-tv-awaiting-room")).toBe(false);
  } finally { stop(); }
});

it.each(["", "data-tv-home-shelf"])("keeps shelves whole and applies the edge treatment for %j", (homeShelf) => {
  const main = viewport(`
    <section data-tv-shelf>Cut-off shelf</section>
    <section data-tv-shelf ${homeShelf}><div data-tv-scroll-row><a></a><a></a><a></a></div></section>`);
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
    expect([...carousel.children].map((tile) => tile.hasAttribute("data-tv-awaiting-room"))).toEqual([!homeShelf, false, !homeShelf]);
  } finally { stop(); }
});

it("lets Home shelves leave through the top edge without hiding them", () => {
  const main = viewport(`<div class="tv-home-page">
    <section data-tv-home-shelf data-tv-shelf><h2>Fresh</h2></section>
    <section data-tv-home-shelf data-tv-shelf><h2>Favorites</h2></section>
    <section data-tv-home-shelf data-tv-shelf><h2>Browse</h2></section>
  </div>`);
  const [leaving, visible, entering] = main.querySelectorAll("section");
  place(leaving, 0, -140, 500, 230);
  place(visible, 0, 180, 500, 250);
  place(entering, 0, 430, 500, 90);

  const stop = installTvWholeRows(main);
  try {
    expect(leaving.hasAttribute("data-tv-awaiting-room")).toBe(false);
    expect(visible.hasAttribute("data-tv-awaiting-room")).toBe(false);
    expect(entering.hasAttribute("data-tv-awaiting-room")).toBe(true);
  } finally { stop(); }
});

it("keeps a Home shelf visible while it contains focus", () => {
  const main = viewport(`<div class="tv-home-page">
    <section data-tv-home-shelf data-tv-shelf><button>Focused card</button></section>
  </div>`);
  const shelf = main.querySelector("section")!;
  place(shelf, 0, 430, 500, 180);
  shelf.querySelector("button")!.focus();

  const stop = installTvWholeRows(main);
  try {
    expect(shelf.hasAttribute("data-tv-awaiting-room")).toBe(false);
  } finally { stop(); }
});

it("hides episode rows as they leave the top of their own scroll area", () => {
  const main = viewport(`<div class="tv-media-episode-list" data-tv-scroll-viewport data-tv-row data-tv-content-row data-tv-vertical data-tv-whole-list>
    <div data-tv-episode-row><button>Episode 1</button></div>
    <div data-tv-episode-row><button>Episode 2</button></div>
    <div data-tv-episode-row><button>Episode 3</button></div>
  </div>`);
  const list = main.querySelector<HTMLElement>(".tv-media-episode-list")!;
  place(list, 0, 100, 500, 300);
  const rows = [...list.querySelectorAll("[data-tv-episode-row]")];
  place(rows[0], 0, 79, 490, 80);
  place(rows[1], 0, 167, 490, 80);
  place(rows[2], 0, 255, 490, 80);

  const stop = installTvWholeRows(main);
  try {
    expect(rows.map((row) => row.hasAttribute("data-tv-awaiting-room"))).toEqual([true, false, false]);
  } finally { stop(); }
});

it("hides episode row slivers clipped by a scrolled parent viewport", () => {
  const main = viewport(`
    <section class="tv-media-split">
      <div class="tv-media-episode-list" data-tv-scroll-viewport data-tv-row data-tv-content-row data-tv-vertical data-tv-whole-list>
        <div data-tv-episode-row><button>Episode 8</button></div>
        <div data-tv-episode-row><button>Episode 9</button></div>
        <div data-tv-episode-row><button>Episode 10</button></div>
      </div>
    </section>
    <section data-tv-shelf><button>Related series</button></section>
  `);
  const list = main.querySelector<HTMLElement>(".tv-media-episode-list")!;
  place(list, 320, -120, 320, 380);
  const rows = [...list.querySelectorAll("[data-tv-episode-row]")];
  place(rows[0], 320, -46, 320, 78);
  place(rows[1], 320, 38, 320, 78);
  place(rows[2], 320, 122, 320, 78);

  const stop = installTvWholeRows(main);
  try {
    expect(rows.map((row) => row.hasAttribute("data-tv-awaiting-room"))).toEqual([true, false, false]);
  } finally { stop(); }
});

it("hides an oversized summary row when one of its controls is partially clipped", () => {
  const main = viewport(`<div data-tv-whole-row class="summary"><a href="#" data-tv-item>Resume</a><button data-tv-item>Favorite</button></div>`);
  place(main, 0, 0, 500, 304);
  const summary = main.querySelector<HTMLElement>(".summary")!;
  place(summary, 24, -244, 240, 310);
  place(summary.children[0], 28, -38, 232, 39);
  place(summary.children[1], 28, 7, 232, 40);

  const stop = installTvWholeRows(main);
  try {
    expect(summary.hasAttribute("data-tv-awaiting-room")).toBe(true);
  } finally { stop(); }
});

it("keeps an oversized summary row whose controls are all whole", () => {
  const main = viewport(`<div data-tv-whole-row class="summary"><a href="#" data-tv-item>Resume</a><button data-tv-item>Favorite</button></div>`);
  place(main, 0, 0, 500, 304);
  const summary = main.querySelector<HTMLElement>(".summary")!;
  place(summary, 24, 6, 240, 310);
  place(summary.children[0], 28, 212, 232, 39);
  place(summary.children[1], 28, 257, 232, 40);

  const stop = installTvWholeRows(main);
  try {
    expect(summary.hasAttribute("data-tv-awaiting-room")).toBe(false);
  } finally { stop(); }
});

it.each([[300, false, true], [300, true, false], [490, false, true]])(
  "hides a partial grid row unless it contains focus (%d, %s)",
  (top, focused, hidden) => {
    const main = viewport(`<div data-tv-grid><div></div><div></div><div><button>Title</button></div><div></div></div>`);
    const grid = main.querySelector<HTMLElement>("[data-tv-grid]")!;
    place(grid, 20, 80, 460, 500);
    place(grid.children[0], 20, 80, 220, 190);
    place(grid.children[1], 260, 80, 220, 200);
    place(grid.children[2], 20, top, 220, 195);
    place(grid.children[3], 260, top, 220, 220);
    if (focused) grid.querySelector("button")!.focus();

    const stop = installTvWholeRows(main);
    try {
      expect([...grid.children].map((tile) => tile.hasAttribute("data-tv-awaiting-room"))).toEqual([false, false, hidden, hidden]);
    } finally { stop(); }
  },
);

it.each([[420, false], [472, true], [-40, true]])(
  "only previews Home shelves at the bottom when enough artwork fits (%d)",
  (top, hidden) => {
    const main = viewport(`<section data-tv-home-shelf data-tv-shelf>
      <h2>Favorites</h2><div data-tv-scroll-row></div>
    </section>`);
    const shelf = main.querySelector("section")!;
    place(shelf, 0, top, 500, 200);
    place(shelf.querySelector("div")!, 0, top + 30, 500, 170);
    const stop = installTvWholeRows(main);
    try {
      expect(shelf.hasAttribute("data-tv-awaiting-room")).toBe(hidden);
    } finally { stop(); }
  },
);

it("removes awaiting-room immediately when programmatic TV focus lands on a clipped item", () => {
  const main = viewport(`<div data-tv-scroll-viewport data-tv-row data-tv-content-row data-tv-vertical data-tv-whole-list>
    <button data-tv-item>First result</button>
    <button data-tv-item>Second result</button>
    <button data-tv-item>Third result</button>
  </div>`);
  const options = main.querySelector("[data-tv-whole-list]")!;
  place(options, 0, 0, 500, 420);
  place(options.children[0], 24, -40, 452, 160);
  place(options.children[1], 24, 130, 452, 160);
  place(options.children[2], 24, 300, 452, 160);

  const stop = installTvWholeRows(main);
  try {
    const first = options.children[0] as HTMLElement;
    expect(first.hasAttribute("data-tv-awaiting-room")).toBe(true);
    first.focus();
    expect(first.hasAttribute("data-tv-awaiting-room")).toBe(false);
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
