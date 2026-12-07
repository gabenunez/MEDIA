import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { focusTvItem } from "@/lib/tv-focus";
import { TvSpatialNav } from "./tv-spatial-nav";

it("reveals the top on Up from the first shelf when the spotlight has one action", () => {
  document.body.innerHTML = `
    <div id="nav"></div>
    <main data-tv-scroll-viewport>
      <div data-tv-row data-tv-content-row><button data-tv-item>Details</button></div>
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
    const [details, title] = main.querySelectorAll("button");
    Object.defineProperty(main, "clientHeight", { value: 500 });
    main.getBoundingClientRect = () => new DOMRect(0, 0, 640, 500);
    details.getBoundingClientRect = () => new DOMRect(30, 190 - main.scrollTop, 100, 48);
    shelf.getBoundingClientRect = () => new DOMRect(0, 260 - main.scrollTop, 640, 280);

    focusTvItem(details);
    details.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(document.activeElement).toBe(title);
    expect(main.scrollTop).toBe(40);

    clock.mockReturnValue(200);
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(document.activeElement).toBe(details);
    expect(main.scrollTop).toBe(0);
  } finally {
    root.unmount();
    clock.mockRestore();
    document.body.replaceChildren();
  }
});
