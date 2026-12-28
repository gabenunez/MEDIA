import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { focusTvItem } from "@/lib/tv-focus";
import { TvSpatialNav } from "./tv-spatial-nav";

it("marks only actual remote focus and remembers where to return from a focus sink", () => {
  document.body.innerHTML = `<div id="nav"></div><main>
    <div data-tv-row data-tv-content-row>
      <button data-tv-item>First</button>
      <button data-tv-item>Second</button>
      <button data-tv-item disabled>Unavailable</button>
    </div>
    <div id="sink" tabindex="-1"></div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const [first, second, unavailable] = document.querySelectorAll("button");
    const sink = document.querySelector<HTMLElement>("#sink")!;
    const marked = () => [...document.querySelectorAll("[data-tv-focused]")];
    first.focus();
    expect(marked()).toEqual([first]);
    second.focus();
    expect(marked()).toEqual([second]);
    focusTvItem(unavailable);
    expect(marked()).toEqual([second]);
    sink.focus();
    expect(marked()).toEqual([]);
    sink.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(document.activeElement).toBe(second);
    expect(marked()).toEqual([second]);
  } finally {
    root.unmount();
    document.body.replaceChildren();
  }
});

it("ignores a hidden retained route focus trap and keeps the visible action usable", () => {
  document.body.innerHTML = `<div id="nav"></div><main>
    <div data-tv-focus-trap style="display: none"><button data-tv-item>Hidden profile</button></div>
    <div data-tv-row data-tv-content-row><a id="watch" href="/media/1/" data-tv-item>View title</a></div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const watch = document.querySelector<HTMLAnchorElement>("#watch")!;
    const click = vi.fn((event: MouseEvent) => event.preventDefault());
    watch.addEventListener("click", click);
    focusTvItem(watch);

    watch.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(click).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(watch);
  } finally {
    root.unmount();
    document.body.replaceChildren();
  }
});

it.each([false, true])("reveals the top on Up from the first shelf (second Home action: %s)", (multipleActions) => {
  document.body.innerHTML = `
    <div id="nav"></div>
    <main data-tv-scroll-viewport>
      <div class="${multipleActions ? "tv-home-spotlight" : ""}" data-tv-row data-tv-content-row>
        <button id="play" data-tv-item>Play</button>
        ${multipleActions ? '<button id="details" data-tv-item>Details</button>' : ""}
      </div>
      <section data-tv-shelf><div data-tv-row data-tv-content-row data-tv-scroll-row>
        <button data-tv-item>First title</button>
      </div></section>
    </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const main = document.querySelector("main")!;
    const shelf = main.querySelector("section")!;
    const play = main.querySelector<HTMLButtonElement>("#play")!;
    const details = main.querySelector<HTMLButtonElement>("#details");
    const title = shelf.querySelector("button")!;
    Object.defineProperty(main, "clientHeight", { value: 500 });
    main.getBoundingClientRect = () => new DOMRect(0, 0, 640, 500);
    play.getBoundingClientRect = () => new DOMRect(30, 190 - main.scrollTop, 100, 48);
    if (details) details.getBoundingClientRect = () => new DOMRect(160, 190 - main.scrollTop, 100, 48);
    title.getBoundingClientRect = () => new DOMRect(30, 260 - main.scrollTop, 100, 200);
    shelf.getBoundingClientRect = () => new DOMRect(0, 260 - main.scrollTop, 640, 280);

    focusTvItem(play);
    play.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(title);
    expect(main.scrollTop).toBe(40);

    clock.mockReturnValue(200);
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(play);
    expect(main.scrollTop).toBe(0);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("moves Down to a wrapped title action before leaving for the next shelf", () => {
  document.body.innerHTML = `<div id="nav"></div><main>
    <div data-tv-row data-tv-content-row data-tv-wrap-nav>
      <button data-tv-item>Play</button><button data-tv-item>Watched</button><button data-tv-item>Fix match</button>
    </div>
    <div data-tv-row data-tv-content-row><button data-tv-item>Related title</button></div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const [play, watched, match, related] = document.querySelectorAll("button");
    play.getBoundingClientRect = () => new DOMRect(50, 100, 100, 44);
    watched.getBoundingClientRect = () => new DOMRect(170, 100, 140, 44);
    match.getBoundingClientRect = () => new DOMRect(50, 155, 140, 44);
    watched.focus();
    watched.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(match);
    clock.mockReturnValue(200);
    match.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(related);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("reveals the whole movie shelf on Down and restores the originating control on Up", () => {
  document.body.innerHTML = `<div id="nav"></div><main data-tv-scroll-viewport>
    <div data-tv-movie-page>
      <div data-tv-whole-row>
        <div data-tv-row data-tv-content-row data-tv-wrap-nav>
          <button data-tv-item>Resume</button><button data-tv-item>More</button>
        </div>
      </div>
      <div data-tv-movie-related><section data-tv-shelf>
        <div data-tv-row data-tv-content-row><button data-tv-item>Related title</button></div>
      </section></div>
    </div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 100));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const main = document.querySelector("main")!;
    const [resume, more, related] = document.querySelectorAll("button");
    Object.defineProperty(main, "clientHeight", { value: 480 });
    main.getBoundingClientRect = () => new DOMRect(0, 0, 854, 480);
    main.querySelector("[data-tv-whole-row]")!.getBoundingClientRect = () => new DOMRect(48, 80 - main.scrollTop, 380, 220);
    main.querySelector("section")!.getBoundingClientRect = () => new DOMRect(0, 490 - main.scrollTop, 854, 190);
    resume.getBoundingClientRect = () => new DOMRect(48, 200 - main.scrollTop, 110, 44);
    more.getBoundingClientRect = () => new DOMRect(296, 200 - main.scrollTop, 86, 44);
    related.getBoundingClientRect = () => new DOMRect(48, 527 - main.scrollTop, 200, 140);

    focusTvItem(more);
    expect(main.scrollTop).toBe(0);
    more.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(related);
    expect(main.scrollTop).toBe(200);
    related.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(more);
    expect(main.scrollTop).toBe(0);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("crosses the split view without losing the episode or changing seasons on focus", () => {
  document.body.innerHTML = `<div id="nav"></div><main data-tv-scroll-viewport>
    <div data-tv-media-split style="display:grid">
      <section data-tv-media-summary data-tv-row data-tv-content-row data-tv-wrap-nav>
        <button data-tv-item data-tv-media-play>Resume</button>
      </section>
      <section data-tv-media-episodes>
        <div data-tv-row data-tv-content-row data-tv-scroll-row data-tv-media-seasons>
          <button data-tv-item>Season 1</button><button data-tv-item data-tv-selected>Season 2</button>
        </div>
        <div data-tv-row data-tv-content-row data-tv-vertical>
          <div data-tv-episode-row><button data-tv-item data-tv-episode-play data-tv-episode-next>Episode 1</button></div>
          <div data-tv-episode-row>
            <button data-tv-item data-tv-episode-play>Episode 2</button>
            <button data-tv-item data-tv-episode-action tabindex="-1" aria-hidden="true">Watched</button>
          </div>
        </div>
      </section>
    </div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 100));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const [resume, season1, season2, first, second, watched] = document.querySelectorAll("button");
    const main = document.querySelector("main")!;
    const input = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    resume.focus();
    input("ArrowRight");
    expect(document.activeElement).toBe(first);
    input("ArrowDown");
    expect(document.activeElement).toBe(second);
    input("ArrowRight");
    expect(document.activeElement).toBe(watched);
    input("ArrowLeft");
    expect(document.activeElement).toBe(second);
    input("ArrowLeft");
    expect(document.activeElement).toBe(resume);
    input("ArrowRight");
    expect(document.activeElement).toBe(second);
    main.scrollTop = 180;
    input("ArrowLeft");
    input("ArrowUp");
    expect(document.activeElement).toBe(season2);
    expect(main.scrollTop).toBe(180);
    input("ArrowDown");
    expect(document.activeElement).toBe(second);
    input("ArrowUp");
    input("ArrowUp");
    expect(document.activeElement).toBe(season2);
    input("ArrowLeft");
    expect(document.activeElement).toBe(season1);
    expect(season2.hasAttribute("data-tv-selected")).toBe(true);
    expect(document.querySelectorAll("[data-tv-focused]")).toHaveLength(1);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("moves Down from More to the theme control stacked beneath it", () => {
  document.body.innerHTML = `<div id="nav"></div><main>
    <div data-tv-row data-tv-content-row data-tv-wrap-nav>
      <button id="play" data-tv-item>Play</button>
      <button id="favorite" data-tv-item>Favorite</button>
      <div class="tv-media-more-stack">
        <button id="more" data-tv-item>More</button>
        <button id="theme" data-tv-item>Theme music</button>
      </div>
    </div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 100));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const more = document.querySelector<HTMLButtonElement>("#more")!;
    const theme = document.querySelector<HTMLButtonElement>("#theme")!;
    const favorite = document.querySelector<HTMLButtonElement>("#favorite")!;
    document.querySelector<HTMLButtonElement>("#play")!.getBoundingClientRect =
      () => new DOMRect(40, 200, 110, 44);
    favorite.getBoundingClientRect = () => new DOMRect(160, 200, 160, 44);
    more.getBoundingClientRect = () => new DOMRect(330, 200, 120, 44);
    theme.getBoundingClientRect = () => new DOMRect(330, 256, 280, 44);

    focusTvItem(more);
    more.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(theme);
    theme.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(more);
    more.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(document.activeElement).toBe(favorite);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("returns Up from watch drawer options to the active tab", () => {
  document.body.innerHTML = `<div id="nav"></div>
    <div data-tv-watch-menu data-tv-prefer-selected>
      <div data-tv-row data-tv-content-row data-tv-wrap-nav data-tv-watch-tabs>
        <button data-tv-item data-tv-watch-tab-active>Audio</button>
        <button data-tv-item>Subtitles</button>
        <button data-tv-item>Appearance</button>
      </div>
      <div data-tv-row data-tv-content-row data-tv-vertical>
        <button data-tv-item data-tv-selected>English</button>
        <button data-tv-item>Spanish</button>
      </div>
    </div>`;
  const root = createRoot(document.querySelector("#nav")!);
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 100));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const [audio, subtitles, appearance, english, spanish] = document.querySelectorAll("button");
    audio.getBoundingClientRect = () => new DOMRect(20, 20, 100, 44);
    subtitles.getBoundingClientRect = () => new DOMRect(132, 20, 110, 44);
    appearance.getBoundingClientRect = () => new DOMRect(254, 20, 130, 44);
    english.getBoundingClientRect = () => new DOMRect(20, 90, 650, 44);
    spanish.getBoundingClientRect = () => new DOMRect(20, 144, 650, 44);

    focusTvItem(spanish);
    spanish.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(english);
    english.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(audio);
    expect(document.activeElement).not.toBe(subtitles);
    expect(document.activeElement).not.toBe(appearance);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("returns to the page header when Up reaches the first row of a marked vertical list", () => {
  document.body.innerHTML = `<div id="nav"></div><main data-tv-scroll-viewport>
    <header style="height:80px">Settings</header>
    <div data-tv-row data-tv-content-row data-tv-vertical data-tv-whole-list data-tv-return-top>
      <button data-tv-item>Scan all</button>
      <button data-tv-item>Movies</button>
      <button data-tv-item>TV Shows</button>
    </div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const main = document.querySelector("main")!;
    const [scanAll, movies, tvShows] = document.querySelectorAll("button");
    Object.defineProperty(main, "clientHeight", { value: 360 });
    main.getBoundingClientRect = () => new DOMRect(0, 0, 640, 360);
    main.scrollTop = 100;
    scanAll.getBoundingClientRect = () => new DOMRect(24, 70 - main.scrollTop, 592, 52);
    movies.getBoundingClientRect = () => new DOMRect(24, 130 - main.scrollTop, 592, 52);
    tvShows.getBoundingClientRect = () => new DOMRect(24, 190 - main.scrollTop, 592, 52);

    focusTvItem(movies);
    main.scrollTop = 100;
    movies.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(scanAll);
    expect(main.scrollTop).toBe(0);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("moves remote focus through the server-unavailable overlay and traps it there", () => {
  document.body.innerHTML = `<div id="nav"></div>
    <aside data-tv-rail><div data-tv-row data-tv-nav-row data-tv-vertical>
      <a id="home" data-tv-item href="#">Home</a>
    </div></aside>
    <main><button id="old" data-tv-item>Old content</button></main>
    <div data-tv-connection-overlay>
      <div data-tv-row data-tv-wrap-nav>
        <button data-tv-item data-tv-connection-primary>Try again</button>
        <button id="server" data-tv-item>Server settings</button>
      </div>
    </div>`;
  const root = createRoot(document.querySelector("#nav")!);
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  const key = (target: Element, name: string) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const old = document.querySelector<HTMLButtonElement>("#old")!;
    const retry = document.querySelector<HTMLButtonElement>("[data-tv-connection-primary]")!;
    const server = document.querySelector<HTMLButtonElement>("#server")!;
    const home = document.querySelector<HTMLAnchorElement>("#home")!;
    const clicked = vi.fn();
    retry.addEventListener("click", clicked);
    retry.getBoundingClientRect = () => new DOMRect(40, 40, 100, 44);
    server.getBoundingClientRect = () => new DOMRect(164, 40, 164, 44);
    document.body.tabIndex = -1;
    focusTvItem(old);

    key(old, "ArrowRight");
    expect(document.activeElement).toBe(retry);

    // Android TV WebView can fall back to body while the visual ring stays on
    // a button. Right/Left must continue from that visible overlay control.
    document.body.focus();
    retry.setAttribute("data-tv-focused", "");
    key(retry, "ArrowRight");
    expect(document.activeElement).toBe(server);

    document.body.focus();
    server.setAttribute("data-tv-focused", "");
    key(server, "ArrowLeft");
    expect(document.activeElement).toBe(retry);

    // Left at the first overlay action must never open the hidden catalog rail.
    document.body.focus();
    retry.setAttribute("data-tv-focused", "");
    key(retry, "ArrowLeft");
    expect(document.activeElement).toBe(retry);
    expect(document.activeElement).not.toBe(home);

    key(retry, "Enter");
    expect(clicked).toHaveBeenCalledOnce();
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("moves through a wrapped TV profile grid without escaping to surrounding chrome", () => {
  document.body.innerHTML = `<div id="nav"></div>
    <aside data-tv-rail><div data-tv-row data-tv-nav-row data-tv-vertical>
      <button id="nav-home" data-tv-item>Home</button>
    </div></aside>
    <main>
      <div data-tv-row data-tv-content-row><button id="background" data-tv-item>Background action</button></div>
      <div data-profile-chooser data-tv-focus-trap>
        <div data-profile-grid data-tv-row data-tv-content-row data-tv-flow-grid>
          <button id="profile-1" data-tv-item>Main</button>
          <button id="profile-2" data-tv-item>Maya</button>
          <button id="profile-3" data-tv-item>Alex</button>
          <button id="profile-4" data-tv-item>Sam</button>
          <button id="profile-5" data-tv-item>Riley</button>
          <button id="profile-6" data-tv-item>Guest</button>
        </div>
      </div>
    </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 100));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const profiles = [...document.querySelectorAll<HTMLButtonElement>("#profile-1, #profile-2, #profile-3, #profile-4, #profile-5, #profile-6")];
    const [navHome, background] = document.querySelectorAll<HTMLButtonElement>("aside button, #background");
    navHome.getBoundingClientRect = () => new DOMRect(0, 160, 96, 44);
    background.getBoundingClientRect = () => new DOMRect(160, 40, 180, 44);
    profiles.forEach((button, index) => {
      const column = index % 3;
      const row = Math.floor(index / 3);
      button.getBoundingClientRect = () =>
        new DOMRect(40 + column * 170, 220 + row * 180, 140, 150);
    });
    const key = (name: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      );

    focusTvItem(profiles[1]);
    key("ArrowDown");
    expect(document.activeElement).toBe(profiles[4]);
    key("ArrowUp");
    expect(document.activeElement).toBe(profiles[1]);
    key("ArrowUp");
    expect(document.activeElement).toBe(profiles[1]);
    expect(document.activeElement).not.toBe(background);
    expect(document.activeElement).not.toBe(navHome);
    key("ArrowLeft");
    expect(document.activeElement).toBe(profiles[0]);
    key("ArrowLeft");
    expect(document.activeElement).toBe(profiles[0]);
    expect(document.activeElement).not.toBe(navHome);
    key("ArrowRight");
    expect(document.activeElement).toBe(profiles[1]);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});

it("keeps D-pad focus inside the innermost TV profile PIN dialog", () => {
  document.body.innerHTML = `<div id="nav"></div><main>
    <div data-tv-row data-tv-content-row><button id="background" data-tv-item>Background action</button></div>
    <div data-tv-focus-trap>
      <div data-profile-grid data-tv-row data-tv-content-row data-tv-flow-grid>
        <button id="profile" data-tv-item>Maya</button>
      </div>
      <form data-tv-row data-tv-content-row data-tv-flow-grid data-tv-focus-trap>
        <input id="pin" data-tv-item aria-label="PIN" />
        <button id="cancel" type="button" data-tv-item>Cancel</button>
        <button id="unlock" type="submit" data-tv-item>Unlock</button>
      </form>
    </div>
  </main>`;
  const root = createRoot(document.querySelector("#nav")!);
  let time = 100;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 100));
  try {
    flushSync(() => root.render(createElement(TvSpatialNav, { children: null })));
    const background = document.querySelector<HTMLButtonElement>("#background")!;
    const profile = document.querySelector<HTMLButtonElement>("#profile")!;
    const pin = document.querySelector<HTMLInputElement>("#pin")!;
    const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
    const unlock = document.querySelector<HTMLButtonElement>("#unlock")!;
    background.getBoundingClientRect = () => new DOMRect(40, 40, 180, 44);
    profile.getBoundingClientRect = () => new DOMRect(40, 120, 140, 150);
    pin.getBoundingClientRect = () => new DOMRect(100, 220, 300, 48);
    cancel.getBoundingClientRect = () => new DOMRect(270, 300, 80, 40);
    unlock.getBoundingClientRect = () => new DOMRect(360, 300, 90, 40);
    const key = (name: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      );

    focusTvItem(background);
    key("ArrowDown");
    expect(document.activeElement).toBe(pin);
    key("ArrowDown");
    expect(document.activeElement).toBe(cancel);
    key("ArrowRight");
    expect(document.activeElement).toBe(unlock);
    key("ArrowUp");
    expect(document.activeElement).toBe(pin);
    key("ArrowUp");
    expect(document.activeElement).toBe(pin);
    expect(document.activeElement).not.toBe(profile);
    expect(document.activeElement).not.toBe(background);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});
