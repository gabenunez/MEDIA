import { afterEach, expect, it, vi } from "vitest";
import { focusFirstWatchMenuItem, focusTvItem, revealTvContentStart } from "./tv-focus";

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
  let scrollTop = 0;
  Object.defineProperties(el, {
    clientHeight: { value: height },
    clientWidth: { value: 640 },
    scrollHeight: { value: scrollHeight },
    scrollTop: {
      get: () => scrollTop,
      set: (value: number) => { scrollTop = Math.max(0, Math.min(value, scrollHeight - height)); },
    },
  });
}

afterEach(() => { document.body.replaceChildren(); });

it("starts at the selected menu choice only when it can receive focus", () => {
  const menu = mount(`<aside data-tv-prefer-selected>
    <button data-tv-item>Back</button>
    <div data-tv-content-row>
      <button data-tv-item>Off</button>
      <div hidden><button data-tv-item data-tv-selected>Hidden</button></div>
      <button data-tv-item data-tv-selected disabled>Unavailable</button>
      <button data-tv-item data-tv-selected aria-disabled="true">Pending</button>
      <button data-tv-item data-tv-selected>English</button>
    </div>
  </aside>`);
  const [, off, , , , english] = menu.querySelectorAll("button");
  expect(focusFirstWatchMenuItem(menu)).toBe(true);
  expect(document.activeElement).toBe(english);
  english.disabled = true;
  expect(focusFirstWatchMenuItem(menu)).toBe(true);
  expect(document.activeElement).toBe(off);
});

it("keeps visual TV focus when Android WebView refuses DOM focus", () => {
  const main = mount(`<main>
    <button data-tv-item>Skip theme</button>
    <div style="display: none"><button data-tv-item>Hidden route action</button></div>
  </main>`);
  const [visible, hidden] = main.querySelectorAll("button");
  const focus = vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(() => {});
  try {
    focusTvItem(visible);
    expect(document.activeElement).not.toBe(visible);
    expect(visible.hasAttribute("data-tv-focused")).toBe(true);

    focusTvItem(hidden);
    expect(hidden.hasAttribute("data-tv-focused")).toBe(false);
    expect(document.querySelectorAll("[data-tv-focused]")).toHaveLength(1);
  } finally {
    focus.mockRestore();
  }
});

it("reveals just the clipped end of a standard shelf and keeps the previous shelf in sight", () => {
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
  expect(main.scrollTop).toBe(130);
  focusTvItem(buttons[1]);
  expect(main.scrollTop).toBe(130);
  focusTvItem(buttons[0]);
  expect(main.scrollTop).toBe(80);
  expect(revealTvContentStart(buttons[0])).toBe(true);
  expect(main.scrollTop).toBe(0);
});

it.each([360, 540])("checks the last episode before restoring the title at %d CSS pixels", (height) => {
  const main = mount(`<main data-tv-scroll-viewport>
    <div data-tv-scroll-anchor><button>Season 2</button></div>
    <div data-tv-whole-list><div data-tv-episode-row><button>Last episode</button></div></div>
  </main>`);
  const season = main.querySelector("button")!;
  const lastEpisode = main.querySelector<HTMLElement>("[data-tv-episode-row]")!;
  place(lastEpisode, () => [454 - main.scrollTop, 62]);

  screen(main, height, 850);
  main.scrollTop = 154;
  season.focus();

  const fits = height === 540;
  expect(revealTvContentStart(lastEpisode)).toBe(fits);
  expect(main.scrollTop).toBe(fits ? 0 : 154);
  expect(document.activeElement).toBe(season);
});

it.each([360, 540])("reveals an episode below the pinned season picker at %d CSS pixels", (height) => {
  const main = mount(`<main data-tv-scroll-viewport style="padding-top: 9px">
    <section data-tv-sticky-region>
      <header data-tv-sticky-header data-tv-scroll-anchor style="position: sticky"><button>Season 2</button></header>
      <div data-tv-whole-list><div data-tv-episode-row><button>Episode</button></div></div>
    </section>
  </main>`);
  screen(main, height, 900);
  place(main.querySelector("header")!, () => [9, 84]);
  place(main.querySelector("[data-tv-episode-row]")!, () => [200 - main.scrollTop, 54]);
  const [season, episode] = main.querySelectorAll("button");
  main.scrollTop = 150;

  focusTvItem(season);
  expect(main.scrollTop).toBe(150);
  focusTvItem(episode);
  expect(main.scrollTop).toBe(98);
  focusTvItem(episode);
  expect(main.scrollTop).toBe(98);
});

it("scrolls Home shelves only far enough to reveal the focused shelf", () => {
  const main = mount(`<main data-tv-scroll-viewport style="padding-top: 9px; padding-bottom: 13px"><div class="tv-home-page">
    <section data-tv-home-shelf data-tv-shelf><button>Continue Watching</button></section>
    <section data-tv-home-shelf data-tv-shelf><button>Fresh from your library</button></section>
    <section data-tv-home-shelf data-tv-shelf><button>Favorites</button></section>
    <section data-tv-home-shelf data-tv-shelf><button>Browse</button></section>
  </div></main>`);
  screen(main, 540, 1320);
  const shelves = [...main.querySelectorAll("section")];
  for (const [i, [top, height]] of [[319, 207], [539, 307], [859, 307], [1179, 90]].entries()) {
    place(shelves[i], () => [top - main.scrollTop, height]);
  }
  const buttons = [...main.querySelectorAll("button")];
  for (const [i, [top, height]] of [[349, 170], [569, 270], [889, 270], [1209, 60]].entries()) {
    place(buttons[i], () => [top - main.scrollTop, height]);
  }

  focusTvItem(buttons[0]);
  expect(main.scrollTop).toBe(0);
  // A small trim to the row's bottom padding leaves both shelves whole and
  // keeps the first shelf at the same leading inset as the list.
  focusTvItem(buttons[1]);
  expect(main.scrollTop).toBe(310);
  // Favorites cannot fit beside Fresh, so reveal just that shelf. Packing
  // Browse in as well would pull the page much farther down than needed.
  focusTvItem(buttons[2]);
  expect(main.scrollTop).toBe(639);
  focusTvItem(buttons[3]);
  expect(main.scrollTop).toBe(742);

  focusTvItem(buttons[2]);
  expect(main.scrollTop).toBe(742);
  focusTvItem(buttons[1]);
  expect(main.scrollTop).toBe(530);
  focusTvItem(buttons[0]);
  expect(main.scrollTop).toBe(310);
});

it.each([[279, 316], [285, 319]])(
  "balances Home leading inset and bottom clearance for a tall focused card (%d)",
  (height, expectedScroll) => {
    const main = mount(`<main data-tv-scroll-viewport style="padding-top: 9px; padding-bottom: 13px"><div class="tv-home-page">
      <section data-tv-home-shelf data-tv-shelf><button>Continue Watching</button></section>
      <section data-tv-home-shelf data-tv-shelf><button>Fresh from your library</button></section>
    </div></main>`);
    screen(main, 540, 1100);
    const shelves = [...main.querySelectorAll("section")];
    place(shelves[0], () => [319 - main.scrollTop, 207]);
    place(shelves[1], () => [539 - main.scrollTop, 307]);
    const fresh = main.querySelectorAll("button")[1];
    place(fresh, () => [569 - main.scrollTop, height]);

    focusTvItem(fresh);
    expect(main.scrollTop).toBe(expectedScroll);
    expect(fresh.getBoundingClientRect().bottom).toBeLessThanOrEqual(540);
  },
);

it("keeps bottom clearance on a short Home viewport without clipping the previous heading", () => {
  const main = mount(`<main data-tv-scroll-viewport style="padding-top: 8.8px; padding-bottom: 12.8px"><div class="tv-home-page">
    <section data-tv-home-shelf data-tv-shelf><button>Favorites</button></section>
    <section data-tv-home-shelf data-tv-shelf><button>Browse</button></section>
  </div></main>`);
  screen(main, 304, 842);
  const [favorites, browse] = main.querySelectorAll("section");
  place(favorites, () => [515.84 - main.scrollTop, 199.08]);
  place(browse, () => [727.72 - main.scrollTop, 88.88]);
  const target = browse.querySelector("button")!;
  place(target, () => [754.91 - main.scrollTop, 56.89]);
  main.scrollTop = 424;

  focusTvItem(target);
  expect(main.scrollTop).toBe(516);
  expect(favorites.getBoundingClientRect().top).toBeGreaterThanOrEqual(-1);
  expect(target.getBoundingClientRect().bottom).toBeLessThanOrEqual(296);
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
  expect(main.scrollTop).toBe(30);
});

it("centers the same pair of whole grid rows when scrolling in either direction", () => {
  const main = mount(`<main data-tv-scroll-viewport style="padding-top: 9px; padding-bottom: 13px">
    <div data-tv-grid><article><button>One</button></article><article><button>Two</button></article></div>
  </main>`);
  screen(main, 540, 700);
  const [first, second] = main.querySelectorAll("article");
  place(first, () => [116 - main.scrollTop, 257]);
  place(second, () => [389 - main.scrollTop, 257]);

  focusTvItem(second.querySelector("button")!);
  expect(main.scrollTop).toBe(111);
  expect(first.getBoundingClientRect().top).toBe(5);
  expect(second.getBoundingClientRect().bottom).toBeLessThanOrEqual(540);

  focusTvItem(first.querySelector("button")!);
  expect(main.scrollTop).toBe(111);

  main.scrollTop = 160;
  focusTvItem(first.querySelector("button")!);
  expect(main.scrollTop).toBe(111);
});

it("preserves nearby carousel tiles when revealing a clipped tile in either direction", () => {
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
  expect(row.scrollLeft).toBe(113);
  focusTvItem(one);
  expect(row.scrollLeft).toBe(113);
  expect(main.scrollTop).toBe(0);
});

it("reveals a clipped option in a long menu independently from the catalog", () => {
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
  expect(options.scrollTop).toBe(15);
  focusTvItem(close);
  expect(main.scrollTop).toBe(120);
  expect(options.scrollTop).toBe(15);
});

it("reveals an episode through both its list and the page when returning from related titles", () => {
  const main = mount(`<main data-tv-scroll-viewport>
    <div data-tv-scroll-viewport data-tv-row data-tv-vertical data-tv-whole-list>
      <div data-tv-episode-row><button>Episode 1</button></div>
      <div data-tv-episode-row><button>Episode 2</button></div>
      <div data-tv-episode-row><button>Episode 3</button></div>
      <div data-tv-episode-row><button>Episode 4</button></div>
    </div>
    <section data-tv-shelf><div data-tv-scroll-row><button>Related</button></div></section>
  </main>`);
  screen(main, 500, 900);
  const episodes = main.querySelector<HTMLElement>("[data-tv-vertical]")!;
  screen(episodes, 300, 600, 110);
  place(episodes, () => [110 - main.scrollTop, 300]);
  const rows = [...episodes.querySelectorAll("[data-tv-episode-row]")];
  for (const [i, row] of rows.entries()) {
    place(row, () => [110 + [10, 120, 230, 340][i] - episodes.scrollTop - main.scrollTop, 80]);
  }
  const buttons = [...episodes.querySelectorAll("button")];

  focusTvItem(buttons[2]);
  expect(episodes.scrollTop).toBe(10);
  expect(main.scrollTop).toBe(0);

  main.scrollTop = 350;
  focusTvItem(buttons[3]);
  expect(episodes.scrollTop).toBe(120);
  expect(main.scrollTop).toBe(330);
  expect(rows[3].getBoundingClientRect().top).toBe(0);
  expect(rows[3].getBoundingClientRect().bottom).toBeLessThanOrEqual(500);
});

it("brings the series episode header back when focus returns to the episode list", () => {
  const main = mount(`<main data-tv-scroll-viewport>
    <div data-tv-media-split style="display: grid">
      <section data-tv-media-summary><button data-tv-item>Play</button></section>
      <section data-tv-media-episodes>
        <header class="tv-media-episode-header"><button data-tv-item>Season 2</button></header>
        <div data-tv-scroll-viewport data-tv-row data-tv-content-row data-tv-vertical data-tv-whole-list>
          <div data-tv-episode-row><button data-tv-item>Episode 1</button></div>
          <div data-tv-episode-row><button data-tv-item>Episode 2</button></div>
          <div data-tv-episode-row><button data-tv-item>Episode 3</button></div>
        </div>
      </section>
    </div>
    <section data-tv-shelf><button data-tv-item>Related</button></section>
  </main>`);
  screen(main, 540, 900);
  const episodes = main.querySelector<HTMLElement>("[data-tv-vertical]")!;
  screen(episodes, 300, 600, 110);
  place(episodes, () => [110 - main.scrollTop, 300]);
  const rows = [...episodes.querySelectorAll("[data-tv-episode-row]")];
  rows.forEach((row, index) => {
    place(row, () => [118 + index * 89 - episodes.scrollTop - main.scrollTop, 78]);
  });
  const episode = rows[1].querySelector("button")!;

  main.scrollTop = 180;
  focusTvItem(episode);

  expect(document.activeElement).toBe(episode);
  expect(main.scrollTop).toBe(0);
  expect(episodes.scrollTop).toBe(0);
});

it("clamps to the content end on pagination and does not reset a deep target to the top", () => {
  const main = mount(`<main data-tv-scroll-viewport style="padding-bottom: 12px">
    <nav data-tv-row data-tv-pagination><button>Next</button></nav>
  </main>`);
  screen(main, 500, 700);
  const next = main.querySelector("button")!;
  place(main.querySelector("nav")!, () => [650 - main.scrollTop, 48]);
  place(next, () => [650 - main.scrollTop, 48]);
  focusTvItem(next);
  expect(main.scrollTop).toBe(200);
  expect(revealTvContentStart(next)).toBe(false);
});
