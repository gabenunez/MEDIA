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
